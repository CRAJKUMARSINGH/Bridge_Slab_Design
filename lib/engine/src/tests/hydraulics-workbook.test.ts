import assert from "node:assert/strict";
import { it } from "node:test";
import { computeHydraulics, DEFAULT_HYDRAULIC } from "../hydraulics/index.js";

it("uses clamped endpoint depths only for the workbook cross-section method", () => {
  const input = {
    ...DEFAULT_HYDRAULIC,
    hfl: 10,
    crossSectionPoints: [
      { chainage: 0, bedLevel: 12 },
      { chainage: 3, bedLevel: 6 },
    ],
  };

  const workbook = computeHydraulics({ ...input, crossSectionMethod: "workbook-clamped-depth" });
  assert.equal(workbook.computedArea, 6);
  assert.equal(workbook.computedPerimeter, 5);

  const survey = computeHydraulics(input);
  assert.equal(survey.computedArea, 0);
  assert.equal(survey.computedPerimeter, Math.sqrt(45));
});
