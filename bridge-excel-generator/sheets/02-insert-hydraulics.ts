/**
 * SHEET 2: INSERT- HYDRAULICS
 * Section divider and linked hydraulic summary.
 */

import ExcelJS from 'exceljs';
import { ProjectInput } from '../types';
import { computeCrossSectionHydraulics, getHydraulicsTotalRow } from './04-hydraulics';

export async function generateInsertHydraulicsSheet(
  workbook: ExcelJS.Workbook,
  input: ProjectInput
): Promise<void> {
  const ws = workbook.addWorksheet('INSERT- HYDRAULICS');
  
  ws.getCell('A1').value = 'HYDRAULICS SECTION';
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: 'FF365070' } };
  ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  
  ws.getRow(1).height = 30;
  ws.getColumn(1).width = 50;
  ws.getColumn(2).width = 20;
  const total = getHydraulicsTotalRow(input.crossSectionData.length);
  const result = computeCrossSectionHydraulics(input);
  ws.getCell('A3').value = 'High flood level (m)';
  ws.getCell('B3').value = { formula: 'HYDRAULICS!F4', result: input.hfl };
  ws.getCell('A4').value = 'Flow area (m²)';
  ws.getCell('B4').value = { formula: `HYDRAULICS!F${total}`, result: result.area };
  ws.getCell('A5').value = 'Manning discharge (m³/s)';
  ws.getCell('B5').value = { formula: `HYDRAULICS!C${total + 8}`, result: result.discharge };
  
  console.log('✓ Sheet 2: INSERT- HYDRAULICS generated');
}
