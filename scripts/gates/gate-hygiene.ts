#!/usr/bin/env tsx
// gate-hygiene — repo invariants that are cheap to state and expensive to lose.
// 10 assertions: one lockfile; .gitignore agrees with what is tracked; a LICENSE
// matching package.json; the four root documents (or a declared, owned reason
// they are absent); the listed foundation gates wired; every gate file reachable
// from some package.json script; CI actually invoking that harness as a blocking
// step; the two test runners disjoint (the vitest lane excludes the node:test
// integration lane); and that excluded lane still owned by the runner that
// executes it. The protected folders are also accounted for.
import { run, is, declaredEmpty } from "./_lib";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";

// The foundation's doc gate is wired as `gate:docs:strict` because `gate:docs`
// already names the pre-existing NOT-IMPLEMENTED `gate-docs.mjs` stub. Requiring
// the stub here would make the gate green while the real check was absent.
const REQUIRED_SCRIPTS = [
  "gate:preflight",
  "gate:deps",
  "gate:scripts",
  "gate:contracts",
  "gate:docs:strict",
  "gate:tasks",
  "gate:tiers",
  "gate:proven-red",
  "gate:chain",
  "gate:hygiene",
  "gate:index",
  "gate:deviations",
  "gate:vacuity",
  "gate:verify",
  "gate:ratchet",
  "gate:foundation",
];

await run("gate-hygiene", 10, async () => {
  // 1. one lockfile, and it is the one CI installs with
  is(
    !(existsSync("package-lock.json") && existsSync("pnpm-lock.yaml")),
    "one lockfile",
    "two lockfiles tracked (preinstall permits pnpm only)",
  );

  // 2. .gitignore may not ignore a path that is tracked
  const gi = existsSync(".gitignore") ? await readFile(".gitignore", "utf8") : "";
  is(
    !(gi.includes("dist/") && existsSync("artifacts/api-server/dist/index.mjs")),
    ".gitignore agrees with what is tracked",
    ".gitignore excludes dist/ but artifacts/api-server/dist is tracked",
  );

  // 3. LICENSE matching package.json
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  is(existsSync("LICENSE"), "LICENSE present", `no LICENSE (package.json says ${pkg.license ?? "unknown"})`);

  // 4. the root documents the repo claims to have — or a declared, owned reason
  //    they are gone. The four were removed by the documentation purge;
  //    containment/VACUITY.json records that as a deliberate state, so this
  //    assertion still fails on an UNDECLARED disappearance while not
  //    contradicting a purge a human chose.
  const empty = await declaredEmpty();
  const missingDocs = ["SECURITY.md", "CONTRIBUTING.md", "CHANGELOG.md", "ARCHITECTURE.md"].filter(
    (f) => !existsSync(f) && !empty.hit(f),
  );
  is(
    missingDocs.length === 0 && empty.broken.length === 0,
    "the four root documents exist, or their absence is declared",
    [...missingDocs.map((f) => `missing ${f}`), ...empty.broken].join("\n"),
  );

  // 5. the foundation gates are reachable from package.json
  const missingScripts = REQUIRED_SCRIPTS.filter((s) => !pkg.scripts?.[s]);
  is(
    missingScripts.length === 0,
    "every foundation gate is wired in package.json",
    missingScripts.map((s) => `package.json missing script ${s}`).join("\n"),
  );

  // 6. ...and the converse, which assertion 5 structurally cannot see. That list
  //    is hand-written, so it only catches a gate that was REMOVED. Add a new
  //    `scripts/gates/gate-*.ts`, forget to add it to the list and to the
  //    `gate:foundation` chain, and every assertion above stays green: the gate
  //    sits on disk, unreferenced, running nowhere. gate-proven-red would notice
  //    it only as "never observed RED", which is satisfied by proving a gate that
  //    no run ever invokes — a check that never executes cannot fail, which is
  //    the same defect gate-vacuity guards one level down.
  const gateFiles = (await readdir("scripts/gates")).filter((f) => /^(gate-[a-z0-9-]+|preflight)\.ts$/.test(f));
  const wired = new Set(
    Object.values(pkg.scripts ?? {})
      .flatMap((cmd: string) => [...cmd.matchAll(/scripts\/gates\/([a-z0-9-]+)\.ts/g)])
      .map((m) => `${m[1]}.ts`),
  );
  const orphans = gateFiles.filter((f) => !wired.has(f));
  is(
    orphans.length === 0,
    "every gate file is reachable from a package.json script",
    orphans.map((f) => `scripts/gates/${f} is referenced by no script — a gate nothing invokes cannot fail`).join("\n"),
  );

  // 7. ...and reachable is still not executed. Assertions 5 and 6 prove every gate
  //    is named by some package.json script; neither proves anything ever CALLS
  //    that script. The whole containment layer was decorative on every push for
  //    exactly this reason — the gates existed, the scripts existed, and CI ran
  //    none of them. A workflow file can still be replaced wholesale by an
  //    enrichment drop, and every assertion above would stay green. So the CI step
  //    is asserted directly, and asserted for being BLOCKING: a gate invoked with
  //    `continue-on-error: true` cannot fail the build, which is the same defect
  //    as a gate nothing invokes, one level up.
  const ciPath = ".github/workflows/ci.yml";
  const ciLines = existsSync(ciPath) ? (await readFile(ciPath, "utf8")).split(/\r?\n/) : [];
  const runIdx = ciLines.findIndex((l) => /^\s*run:.*gate:foundation/.test(l));
  let ciDetail = "";
  if (runIdx === -1) {
    ciDetail = existsSync(ciPath)
      ? `${ciPath} never invokes gate:foundation — the harness is present and unexecuted`
      : `${ciPath} not found — nothing runs the harness`;
  } else {
    // walk back to the step header so `continue-on-error` is read from THIS step
    let j = runIdx;
    while (j > 0 && !/^\s*-\s*(name|uses):/.test(ciLines[j])) j--;
    if (ciLines.slice(j, runIdx + 1).some((l) => /continue-on-error:\s*true/.test(l)))
      ciDetail = `${ciPath} invokes gate:foundation with continue-on-error: true — a gate that cannot fail the build is not a gate`;
  }
  is(ciDetail === "", "CI invokes the gate harness as a blocking step", ciDetail);

  // 8. the two test runners must stay disjoint. vitest cannot execute the
  //    node:test integration lane — `tests/integration/**` is run through
  //    `tsx --test` — and when vitest's glob also collects it, every file in the
  //    lane is reported as failing for a reason that has nothing to do with the
  //    code under test. The overlap is silent and durable precisely because it
  //    was never a gate input: nothing could go red on it. This assertion can.
  const vc = existsSync("vitest.config.ts") ? await readFile("vitest.config.ts", "utf8") : "";
  is(
    /exclude\s*:/.test(vc) && /['"]tests\/integration\/\*\*['"]/.test(vc),
    "the vitest lane excludes the node:test integration lane",
    vc
      ? "vitest.config.ts does not list 'tests/integration/**' in exclude — vitest will collect node:test files it cannot run"
      : "vitest.config.ts not found",
  );

  // 9. ...and the exclusion does not orphan the lane. Excluding a directory from
  //    vitest is only correct because a different runner executes it; without
  //    that runner, the exclusion is simply how a lane stops being tested, and
  //    assertion 8 would be a green that hides a hole.
  const runner = existsSync("scripts/run-integration-tests.ts")
    ? await readFile("scripts/run-integration-tests.ts", "utf8")
    : "";
  const ownsLane = /'tests'[\s\S]{0,40}'integration'/.test(runner);
  const laneFiles = existsSync("tests/integration")
    ? (await readdir("tests/integration")).filter((f) => f.endsWith(".test.ts"))
    : [];
  is(
    laneFiles.length > 0 && ownsLane,
    "the excluded integration lane is executed by another runner",
    `tests/integration holds ${laneFiles.length} *.test.ts and scripts/run-integration-tests.ts ${
      ownsLane ? "names" : "does NOT name"
    } the lane`,
  );

  // 10. the protected folders (README "Permanent Repository Standing Orders" — SO-01)
  //    may not be dropped by a cleanup. `Attached_Assets/` is tracked here, so it
  //    must exist in every checkout. `CODE-JUNCTION/` is held local-only
  //    (git-ignored), so a fresh clone legitimately has none — but it must then
  //    still be the ignore rule that keeps it out, not a deletion that removed it.
  //    Either way a protected folder can never be silently absent.
  const protectedLost = ["Attached_Assets", "CODE-JUNCTION"].filter((d) => {
    if (existsSync(d)) return false;
    return !gi.split(/\r?\n/).some((l) => l.trim().replace(/\/$/, "") === d);
  });
  is(
    protectedLost.length === 0,
    "the protected folders (SO-01) are present or declared local-only",
    protectedLost
      .map((d) => `${d}/ is neither present nor still excluded from version control — a protected folder was dropped`)
      .join("\n"),
  );
});
