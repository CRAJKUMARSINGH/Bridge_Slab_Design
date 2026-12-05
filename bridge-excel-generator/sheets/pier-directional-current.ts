import type { Worksheet } from 'exceljs';
import type { EnhancedProjectInput } from '../types';
import { addTableHeader, addTableRow, setCellValue } from '../utils';

type Sources = { bed: number; rtl: number; pierW: number; pierL: number; velocity: number; dragCd: number };

/**
 * Layout traced to STABILITY CHECK FOR PIER in Bengu (rows 76–159) and
 * revised Bedla (rows 84–167), with Bedach, Sisarama and Kherwara as controls.
 * Each moment uses its own direction's force. Bengu J131 and Bedla J139
 * illustrate why the archived transverse references cannot be copied directly.
 */
export function appendDirectionalCurrentReview(
  sheet: Worksheet, start: number, input: EnhancedProjectInput, source: Sources,
): void {
  const bed = start + 2;
  const flood = bed + 1;
  const velocity = bed + 2;
  const angle = bed + 3;
  const factor = bed + 4;
  const weight = bed + 5;
  const datum = bed + 6;
  const top = bed + 7;
  const soffit = bed + 8;
  const cap = bed + 9;
  const along = bed + 10;
  const across = bed + 11;
  const first = bed + 14;
  const b = (row: number) => 'B' + row;
  const field = (row: number, label: string, value: string | number | { formula: string; result?: number }, unit: string) =>
    addTableRow(sheet, row, [label, value, unit]);

  setCellValue(sheet, start, 1, 'E) DIRECTIONAL WATER-CURRENT ACTIONS — REVIEW');
  sheet.getCell(start, 1).font = { bold: true };
  sheet.mergeCells(start + 1, 1, start + 1, 14);
  setCellValue(sheet, start + 1, 1, 'Enter flow angle from the across-bridge axis and verify exposed widths, levels and drag coefficients. Bridge skew alone does not specify flow direction.');
  sheet.getCell(start + 1, 1).alignment = { wrapText: true };
  sheet.getRow(start + 1).height = 30;
  field(bed, 'Bed level', { formula: b(source.bed), result: input.bedLevel }, 'm RL');
  field(flood, 'Water level with afflux', { formula: "'afflux calculation'!C76", result: input.hydraulics?.designWaterLevel ?? input.hfl }, 'm RL');
  field(velocity, 'Mean velocity', { formula: b(source.velocity), result: input.hydraulics?.velocity ?? 0 }, 'm/s');
  field(angle, 'Flow angle from across-bridge axis', '', 'degrees: 0 across; 90 along');
  field(factor, 'Design / mean velocity multiplier', 1, 'Screening assumption');
  field(weight, 'Water unit weight', 9.81, 'kN/m³');
  field(datum, 'Moment reference level', input.foundationLevel, 'm RL');
  field(top, 'Deck top', { formula: b(source.rtl), result: input.rtl }, 'm RL');
  field(soffit, 'Deck soffit', input.deckSoffitLevel ?? input.hydraulics?.soffitLevel ?? '', 'm RL');
  field(cap, 'Pier cap underside', '', 'm RL');
  for (const [row, direction, trig] of [[along, 'along', 'SIN'], [across, 'across', 'COS']] as const) {
    field(row, 'Design velocity ' + direction + ' bridge', {
      formula: 'IF(AND(COUNT('+b(angle)+','+b(velocity)+','+b(factor)+')=3,'+
        b(factor)+'>0,'+b(velocity)+'>=0),'+b(velocity)+'*'+b(factor)+'*'+trig+'(RADIANS('+b(angle)+')),"")',
    }, 'm/s');
  }
  const link = (row: number) => ({ formula: 'IF(ISNUMBER('+b(row)+'),'+b(row)+',"")' });
  addTableHeader(sheet, first - 1, [
    'Component', 'Bottom RL', 'Top RL', 'Width for along flow', 'Width for across flow',
    'Cd along', 'Cd across', 'Wet height (m)', 'Arm (m)', 'Along force (kN)',
    'Across force (kN)', 'Along-force moment (kN·m)', 'Across-force moment (kN·m)', 'Input status',
  ]);
  const components = [
    ['Pier shaft', link(bed), link(cap), link(source.pierW), link(source.pierL), link(source.dragCd), link(source.dragCd)],
    ['Pier cap', link(cap), link(soffit), '', '', '', ''],
    ['Deck segment carried by pier', link(soffit), link(top), '', '', '', ''],
  ] as const;
  for (const [offset, values] of components.entries()) {
    const r = first + offset;
    const f = (expression: string) => ({ formula: expression.replaceAll('@', String(r)) });
    const force = (v: number, width: string, cd: string) => f(
      'IF(ISNUMBER(H@),IF(H@=0,0,IF(ISNUMBER('+b(v)+'),IF(ABS('+b(v)+')<1E-10,0,IF(AND(COUNT('+width+'@,'+cd+'@,'+b(weight)+')=3,'+width+'@>0,'+cd+'@>0,'+b(weight)+'>0),0.5*'+b(weight)+'*'+cd+'@*'+width+'@*H@*'+b(v)+'*ABS('+b(v)+'),"")),"")),"")',
    );
    addTableRow(sheet, r, [
      ...values,
      f('IF(AND(COUNT(B@:C@,'+b(flood)+','+b(bed)+')=4,C@>=B@),MAX(0,MIN(C@,'+b(flood)+')-MAX(B@,'+b(bed)+')),"")'),
      f('IF(ISNUMBER(H@),IF(H@=0,0,IF(ISNUMBER('+b(datum)+'),MAX(B@,'+b(bed)+')+H@/2-'+b(datum)+',"")),"")'),
      force(along, 'D', 'F'), force(across, 'E', 'G'),
      f('IF(COUNT(J@,I@)=2,J@*I@,"")'),
      f('IF(COUNT(K@,I@)=2,K@*I@,"")'),
      f('IF(COUNT(H@)=0,"Check levels",IF(H@=0,"Dry",IF(COUNT(J@:K@)=2,"Calculated","Enter flow / width / Cd")))'),
    ]);
  }
  const last = first + components.length - 1;
  setCellValue(sheet, last + 1, 1, 'Total directional actions');
  for (const column of ['J', 'K', 'L', 'M']) {
    const range = column + first + ':' + column + last;
    sheet.getCell(column + (last + 1)).value = {
      formula: 'IF(COUNT('+range+')='+components.length+',SUM('+range+'),"Incomplete")',
    };
  }
  sheet.mergeCells(last + 3, 1, last + 3, 14);
  setCellValue(sheet, last + 3, 1, 'Uniform current-pressure screening. Moments use the wet component centroid and selected reference level. The existing stability factors use their original load basis.');
  sheet.getCell(last + 3, 1).alignment = { wrapText: true };

  const levels = last + 6;
  addTableHeader(sheet, levels, ['Moment reference', 'RL (m)', 'Along-flow moment (kN·m)', 'Across-flow moment (kN·m)']);
  for (const [offset, [label, sourceRow]] of [['Foundation', datum], ['Bed', bed], ['Pier cap underside', cap]].entries()) {
    const row = levels + 1 + offset;
    const total = last + 1;
    const translate = (moment: string, force: string) => ({
      formula: `IF(COUNT(${moment}${total},${force}${total},B${row})=3,${moment}${total}+${force}${total}*($B$${datum}-B${row}),"")`,
    });
    addTableRow(sheet, row, [label, link(Number(sourceRow)), translate('L', 'J'), translate('M', 'K')]);
  }
}
