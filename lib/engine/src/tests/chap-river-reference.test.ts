import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { computeHydraulics, DEFAULT_HYDRAULIC } from "../hydraulics/index.js";

const fixture = JSON.parse(readFileSync(
  new URL("../../../../tests/golden/field-references/chap-river.json", import.meta.url),
  "utf8",
));

it("reproduces the Chap River area–velocity discharge to its reported precision", () => {
  const record = fixture.manning;
  const result = computeHydraulics({
    ...DEFAULT_HYDRAULIC,
    crossSectionPoints: undefined,
    crossSectionalArea: record.areaM2,
    perimeter: record.perimeterM,
    slope: record.slopeDenominator,
    rugosity: record.roughness,
    dischargeMethod: "manning",
  });
  assert.equal(Number(result.velocityManning.toFixed(2)), record.printedVelocityMps);
  assert.ok(Math.abs(result.dischargeManning - record.printedDischargeM3ps) < 0.05,
    "the report rounds its survey and flow inputs");
});

it("reproduces the Chap River flood level from the separately reported afflux case", () => {
  const record = fixture.afflux;
  // Supply the reported aggregate obstruction and velocity as equivalent inputs.
  // The test isolates the afflux arithmetic from the historic pier geometry.
  const flowDepth = 1;
  const slope = DEFAULT_HYDRAULIC.slope;
  const perimeter = 100;
  const result = computeHydraulics({
    ...DEFAULT_HYDRAULIC,
    crossSectionPoints: undefined,
    crossSectionalArea: record.unobstructedAreaM2,
    perimeter,
    slope,
    rugosity: (record.unobstructedAreaM2 / perimeter) ** (2 / 3) /
      (Math.sqrt(slope) * record.velocityMps),
    numPiers: 1,
    pierWidth: (record.unobstructedAreaM2 - record.obstructedAreaM2) / flowDepth,
    numAbutments: 0,
    hfl: record.hflM,
    avgRiverBedLevel: record.hflM - flowDepth,
    sofitLevel: record.hflM,
  });
  assert.equal(Number(result.affluxFloodLevel.toFixed(2)), record.printedFloodLevelM);
  assert.notEqual(Number(result.afflux.toFixed(3)), record.conflictingPrintedAffluxM);
});
