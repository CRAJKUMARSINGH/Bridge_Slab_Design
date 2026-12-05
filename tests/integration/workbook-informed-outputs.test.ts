import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { generateCompleteExcel } from '../../bridge-excel-generator/index';
import calculateCompleteDesign from '../../bridge-excel-generator/design-engine';
import { generateHTMLDesignReport } from '../../server/design-report';
import { generateDesignPDF } from '../../server/pdf-export';
import { generateComprehensivePDF } from '../../server/comprehensive-pdf-export';
import { mergeProjectInput } from '../../server/default-project-inputs';
import { projectInputBodySchema } from '../../server/project-input-zod';
import { generateFootingStressDiagramSheet } from '../../bridge-excel-generator/sheets/12-18-pier-remaining';

test('current project inputs reach the generated discharge, footing and bearing outputs', async () => {
  const parsed = projectInputBodySchema.parse({
    bridgeType: 'high-level',
    numberOfPiers: 2,
    empiricalDischarge: 1460.32,
    bearingReview: {
      widthMm: 220, lengthMm: 320, coverMm: 6, layerThicknessMm: 8,
      interiorLayers: 4, outerLayerThicknessMm: 4, shimThicknessMm: 3,
      minReactionKn: 164, maxReactionKn: 577, movementWidthMm: 2.5,
      movementLengthMm: 0, rotationWidthRad: 0.00202, rotationLengthRad: 0,
    },
  });
  const input = mergeProjectInput(parsed);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await generateCompleteExcel(input));
  const cells = (sheet: string) => {
    const values: unknown[] = [];
    book.getWorksheet(sheet)!.eachRow((row) => row.eachCell((cell) => values.push(cell.value)));
    return values;
  };
  for (const sheet of ['HYDRAULICS', 'afflux calculation']) {
    assert.ok(cells(sheet).includes('Empirical discharge comparison'));
    assert.ok(cells(sheet).includes(1460.32));
  }
  assert.ok(cells('Footing STRESS DIAGRAM').includes('Peak calculated pressure case'));
  const pier = cells('STABILITY CHECK FOR PIER');
  assert.ok(pier.includes('E) DIRECTIONAL WATER-CURRENT ACTIONS — REVIEW'));
  assert.ok(pier.includes('Total directional actions'));
  const bearingFormulas = cells('BEARING DETAILS').filter(
    (value): value is { formula: string; result: number } =>
      typeof value === 'object' && value !== null && 'formula' in value && 'result' in value,
  );
  assert.ok(bearingFormulas.some(({ formula, result }) => result === 64064 && /C\d+/.test(formula)));
  assert.ok(bearingFormulas.some(({ formula, result }) => result === 55 && /C\d+/.test(formula)));

  const calculated = { ...input, ...calculateCompleteDesign(input) };
  const html = await generateHTMLDesignReport(calculated);
  assert.match(html, /Empirical discharge comparison 1460\.32/);
  assert.match(html, /Peak calculated pressure case/);
  assert.match(html, /Effective loaded area 64064/);
  const pdf = (await generateDesignPDF(calculated)).toString('latin1');
  assert.match(pdf, /Project Calculation Review/);
  assert.match(pdf, /Effective loaded area 64064/);
  const comprehensive = (await generateComprehensivePDF(calculated)).toString('latin1');
  assert.match(comprehensive, /PROJECT CALCULATION REVIEW/);
  assert.match(comprehensive, /Effective loaded area 64064/);
});

test('footing worksheet flags a negative minimum pressure for contact review', async () => {
  const input = mergeProjectInput({ numberOfPiers: 2 });
  const calculated = calculateCompleteDesign(input);
  calculated.pier.footing.basePressure.min = -5;
  calculated.pier.footing.basePressure.distribution[0] = -5;
  const book = new ExcelJS.Workbook();
  await generateFootingStressDiagramSheet(book, { ...input, ...calculated });
  const status = book.getWorksheet('Footing STRESS DIAGRAM')!.getCell('E14');
  assert.equal(status.result, 'CONTACT REVIEW');
  assert.match(status.formula, /C14<0/);
});
