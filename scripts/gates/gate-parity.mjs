#!/usr/bin/env -S tsx
// gate:parity — W02 real verifier (replaces the NOT-IMPLEMENTED stub).
//
// CONTRACT (unchanged): exit 0 = PASS, 1 = FAIL, 2 = NOT IMPLEMENTED
//                       last stdout line = "GATE gate-parity: PASS|FAIL <n> assertions"
//                       writes scripts/gates/.out/gate-parity.json
//
// What it does — the eleven requirements of the W02 instruction §6.4:
//   1. load authoritative golden fixtures      -> tests/golden/parity/*.json
//   2. validate fixture schemas                -> validateFixture()
//   3. run the canonical engine                -> lib/engine/src/calculate.ts
//   4. compare actual vs expected              -> values (rtol) + statuses (exact)
//   5. enforce justified tolerances            -> tolerance.numeric_rtol must be
//                                                 > 0, <= CEILING, and justified
//   6. reject missing required outputs         -> REQUIRED_OUTPUTS present & finite
//   7. reject nonfinite values                 -> Number.isFinite on both sides
//   8. reject mismatched units                 -> fixture.units[k] === engine unit
//   9. detect unexpected result changes        -> inputFingerprint equality
//  10. deterministic machine-readable evidence -> .out/gate-parity.json + digest
//  11. nonzero exit on failure                 -> process.exit(1)
//
// It also refuses to let the gate be greened by mislabelling: a fixture that
// declares `oracleBasis: "INDEPENDENT-ORACLE"` must name an oracleRef that
// exists on disk, and a self-generated fixture's approvalStatus must say so.
// True parity against corpus/oracle/GOLDEN-ORACLE.json is a W02A deliverable;
// until it exists every fixture here is a self-generated regression lock and
// is labelled as such, so this gate can never imply independent verification.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { calculate, ENGINE_VERSION } from "../../lib/engine/src/calculate.js";

const GATE_NAME = "gate-parity";
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, ".out");

// --fixtures <dir> lets a caller point at a controlled fixture set (used to
// demonstrate RED with a deliberately invalid fixture) without touching the
// tracked corpus.
const argv = process.argv.slice(2);
const fixturesArg = argv.indexOf("--fixtures");
const fixtureOverride =
  (fixturesArg !== -1 ? argv[fixturesArg + 1] : undefined) ??
  process.env.PARITY_FIXTURES_DIR;
const FIXTURES_DIR = fixtureOverride ?? join(HERE, "../../tests/golden/parity");

const EXPECTED_SCHEMA = "parity-fixture.v1";
const INTERMEDIATES = [
  "designUDL", "maximumMoment", "maximumShear", "bendingStress",
  "liveLoadDeflection", "deflectionLimit", "shearStress",
];
const CHECKS = [
  "bendingUtilisation", "deflectionCheck", "shearCheck",
  "governingUtilisation", "adjustedGoverningUtilisation",
];
const REQUIRED_OUTPUTS = [...INTERMEDIATES, ...CHECKS];
const ORACLE_BASES = ["SELF-GENERATED-REGRESSION", "INDEPENDENT-ORACLE"];
// The tightest tolerance we will accept without a written justification is
// 1e-3. Anything looser is how a parity gate is quietly turned into a no-op.
const RTOL_CEILING = 1e-3;

const assertions = [];
const is = (ok, label, detail = "") => {
  assertions.push({ ok: !!ok, label, detail: detail || label });
  return ok;
};

const finite = (v) => typeof v === "number" && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const close = (a, e, rtol) => {
  if (!finite(a) || !finite(e)) return false;
  const tol = Math.abs(e) * rtol + Number.MIN_VALUE;
  return Math.abs(a - e) <= tol;
};

/** Validate one fixture's shape. Returns a list of problems ([] = valid). */
function validateFixture(f) {
  const p = [];
  if (!isObj(f)) return ["not an object"];
  if (f._schema !== EXPECTED_SCHEMA) p.push(`_schema must be ${EXPECTED_SCHEMA}`);
  if (typeof f.id !== "string" || !f.id) p.push("id must be a non-empty string");
  if (typeof f.bridgeCode !== "string" || !f.bridgeCode) p.push("bridgeCode must be a non-empty string");
  if (typeof f.engineVersion !== "string" || !f.engineVersion) p.push("engineVersion must be a non-empty string");
  if (!isObj(f.designCodeProfile)) p.push("designCodeProfile must be an object");
  else for (const k of ["family", "edition", "status"])
    if (typeof f.designCodeProfile[k] !== "string" || !f.designCodeProfile[k])
      p.push(`designCodeProfile.${k} must be a non-empty string`);
  if (!ORACLE_BASES.includes(f.oracleBasis)) p.push(`oracleBasis must be one of ${ORACLE_BASES.join(" | ")}`);
  if (!isObj(f.inputs)) p.push("inputs must be an object");
  if (!isObj(f.units)) p.push("units must be an object");
  else for (const k of REQUIRED_OUTPUTS)
    if (typeof f.units[k] !== "string" || !f.units[k]) p.push(`units.${k} must be a non-empty string`);
  if (!isObj(f.tolerance)) p.push("tolerance must be an object");
  else {
    if (!finite(f.tolerance.numeric_rtol) || f.tolerance.numeric_rtol <= 0)
      p.push("tolerance.numeric_rtol must be a positive number");
    else if (f.tolerance.numeric_rtol > RTOL_CEILING)
      p.push(`tolerance.numeric_rtol ${f.tolerance.numeric_rtol} exceeds the ${RTOL_CEILING} ceiling`);
    if (typeof f.tolerance.justification !== "string" || !f.tolerance.justification.trim())
      p.push("tolerance.justification must explain why the tolerance is admissible");
    if (typeof f.tolerance.status !== "string" || !f.tolerance.status)
      p.push("tolerance.status must be a string");
  }
  if (!isObj(f.expected)) p.push("expected must be an object");
  else {
    if (typeof f.expected.inputFingerprint !== "string" || !f.expected.inputFingerprint)
      p.push("expected.inputFingerprint must be a non-empty string");
    if (!isObj(f.expected.values)) p.push("expected.values must be an object");
    else for (const k of REQUIRED_OUTPUTS)
      if (!finite(f.expected.values[k])) p.push(`expected.values.${k} must be a finite number`);
    if (!isObj(f.expected.statuses)) p.push("expected.statuses must be an object");
    else for (const k of CHECKS)
      if (typeof f.expected.statuses[k] !== "string" || !f.expected.statuses[k])
        p.push(`expected.statuses.${k} must be a non-empty string`);
    if (typeof f.expected.overallStatus !== "string" || !f.expected.overallStatus)
      p.push("expected.overallStatus must be a non-empty string");
    if (!Array.isArray(f.expected.failedChecks)) p.push("expected.failedChecks must be an array");
  }
  if (!isObj(f.sourceProvenance)) p.push("sourceProvenance must be an object");
  if (typeof f.verificationMethod !== "string" || !f.verificationMethod.trim())
    p.push("verificationMethod must be a non-empty string");
  if (typeof f.approvalStatus !== "string" || !f.approvalStatus.trim())
    p.push("approvalStatus must be a non-empty string");
  // Independence honesty: an INDEPENDENT-ORACLE claim needs a resolvable oracle,
  // and a self-generated fixture must admit that it is not independently verified.
  if (f.oracleBasis === "INDEPENDENT-ORACLE") {
    if (typeof f.oracleRef !== "string" || !f.oracleRef)
      p.push("oracleBasis INDEPENDENT-ORACLE requires a non-empty oracleRef");
    else if (!existsSync(f.oracleRef))
      p.push(`oracleRef does not exist on disk: ${f.oracleRef}`);
    if (/self/i.test(f.verificationMethod)) p.push("INDEPENDENT-ORACLE fixture must not describe a self-verification method");
  } else if (f.oracleBasis === "SELF-GENERATED-REGRESSION") {
    if (!/not independently verified/i.test(f.approvalStatus))
      p.push("SELF-GENERATED-REGRESSION fixture approvalStatus must contain 'NOT independently verified'");
  }
  return p;
}

function loadFixtures() {
  if (!existsSync(FIXTURES_DIR)) return { files: [], fixtures: [], loadErrors: [] };
  const files = readdirSync(FIXTURES_DIR).filter((n) => n.endsWith(".json")).sort();
  const fixtures = [];
  const loadErrors = [];
  for (const name of files) {
    const path = join(FIXTURES_DIR, name);
    try {
      fixtures.push({ name, path, data: JSON.parse(readFileSync(path, "utf8")) });
    } catch (e) {
      loadErrors.push(`${path}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { files, fixtures, loadErrors };
}

const results = [];
try {
  mkdirSync(OUT_DIR, { recursive: true });

  const { files, fixtures, loadErrors } = loadFixtures();

  // Requirement 1 + a non-vacuous corpus.
  is(files.length > 0, "authoritative golden fixtures were found", `no *.json in ${FIXTURES_DIR}`);
  is(loadErrors.length === 0, "every fixture parses as JSON", loadErrors.join("\n"));

  // Requirement 2 — schema validation, plus unique ids.
  const ids = [];
  for (const { name, data } of fixtures) {
    const problems = validateFixture(data);
    is(problems.length === 0, `schema ${name}`, problems.join("\n"));
    if (data && typeof data.id === "string") ids.push(data.id);
  }
  is(new Set(ids).size === ids.length, "fixture ids are unique", `duplicate ids in ${ids.join(", ")}`);
  is(fixtures.every((f) => f.data?.engineVersion === ENGINE_VERSION),
    "every fixture targets the running engine version",
    `ENGINE_VERSION ${ENGINE_VERSION}; fixtures must be re-frozen when the engine version changes`);

  // Requirements 3–9 per fixture.
  for (const { name, data } of fixtures) {
    if (validateFixture(data).length) continue; // schema failures already recorded
    const r = calculate(data.inputs);
    const rtol = data.tolerance.numeric_rtol;
    const perKey = {};

    for (const k of REQUIRED_OUTPUTS) {
      const actual = r[k]?.value;
      // 6. required output present  7. finite on both sides
      perKey[k] = finite(actual) && finite(data.expected.values[k]) && close(actual, data.expected.values[k], rtol);
      is(finite(actual), `${data.id}: ${k} is a finite engine output`, `engine returned ${actual}`);
      is(perKey[k], `${data.id}: ${k} within ${rtol}`,
        `expected ${data.expected.values[k]}, got ${actual}`);
      // 8. units must match
      is(r[k]?.unit === data.units[k], `${data.id}: ${k} unit`,
        `engine ${r[k]?.unit} != fixture ${data.units[k]}`);
    }

    for (const k of CHECKS)
      is(r[k]?.status === data.expected.statuses[k], `${data.id}: ${k} status`,
        `expected ${data.expected.statuses[k]}, got ${r[k]?.status}`);

    is(r.overallStatus === data.expected.overallStatus, `${data.id}: overallStatus`,
      `expected ${data.expected.overallStatus}, got ${r.overallStatus}`);

    // 9. unexpected change detector
    is(r.inputFingerprint === data.expected.inputFingerprint, `${data.id}: inputFingerprint`,
      `expected ${data.expected.inputFingerprint}, got ${r.inputFingerprint}`);

    const failed = [...r.failedChecks].sort().join(",");
    const expFailed = [...data.expected.failedChecks].sort().join(",");
    is(failed === expFailed, `${data.id}: failedChecks`,
      `expected [${expFailed}], got [${failed}]`);

    results.push({ id: data.id, bridgeCode: data.bridgeCode, oracleBasis: data.oracleBasis, pass: perKey });
  }
} catch (e) {
  is(false, "gate-parity executed without throwing", e instanceof Error ? e.message : String(e));
}

const failed = assertions.filter((a) => !a.ok);
const hydraulics = fixtureOverride === undefined ? await import("./hydraulics-parity.mjs") : undefined;
const pass = failed.length === 0 && (hydraulics?.hydraulicsParityPassed ?? true);
const assertionCount = assertions.length + (hydraulics?.hydraulicsAssertionCount ?? 0);

// 10. deterministic machine-readable evidence. The digest covers only the
// verdict data (ids + per-key booleans), not wall-clock, so two runs over the
// same tree produce the same digest.
const digestInput = JSON.stringify(
  results.map((r) => ({ id: r.id, pass: r.pass })).sort((a, b) => a.id.localeCompare(b.id)),
);
const evidenceDigest = createHash("sha256").update(digestInput).digest("hex");

const detail = failed.map((a) => a.detail).join("\n");
writeFileSync(
  join(OUT_DIR, `${GATE_NAME}.json`),
  JSON.stringify(
    {
      name: GATE_NAME,
      ts: new Date().toISOString(),
      commit: process.env.GITHUB_SHA ?? "local",
      pass,
      assertions: assertionCount,
      hydraulicsParityPassed: hydraulics?.hydraulicsParityPassed,
      fixturesDir: FIXTURES_DIR,
      fixtureCount: results.length,
      engineVersion: ENGINE_VERSION,
      evidenceDigest,
      detail,
      results,
    },
    null,
    2,
  ),
);

console.log(`  fixtures: ${results.length} (${results.map((r) => r.id).join(", ") || "none"})`);
console.log(`  engine version: ${ENGINE_VERSION}`);
console.log(`  evidence digest: ${evidenceDigest}`);
if (failed.length) console.log("  " + detail.split("\n").join("\n  "));
console.log(`GATE ${GATE_NAME}: ${pass ? "PASS" : "FAIL"} ${assertionCount} assertions`);
process.exit(pass ? 0 : 1);
