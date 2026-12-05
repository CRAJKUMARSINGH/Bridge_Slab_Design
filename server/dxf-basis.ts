import { deckSlabThicknessOf } from '../bridge-excel-generator/input-contract';
import type { ProjectInput } from '../bridge-excel-generator/types';

export class DrawingInputError extends Error {}
const tolerance = 0.0005; // half a millimetre at the issued RL precision
export function resolveDrawingBasis(p: ProjectInput) {
  function requireMatch(field: string, supplied: number | undefined, expected: number) {
    if (!Number.isFinite(expected) || (supplied !== undefined && (!Number.isFinite(supplied) || Math.abs(supplied - expected) > tolerance)))
      throw new DrawingInputError(`${field}: supplied ${supplied} m, expected ${expected.toFixed(3)} m for this general arrangement`);
  }
  if (!Number.isInteger(p.numberOfSpans) || p.numberOfSpans < 1 || !Number.isFinite(p.spanLength) || p.spanLength <= 0) throw new DrawingInputError('Positive equal spans required');
  if (p.numberOfPiers !== p.numberOfSpans - 1) throw new DrawingInputError(`numberOfPiers: ${p.numberOfSpans} spans require ${p.numberOfSpans - 1} interior supports, received ${p.numberOfPiers}`);
  const length = p.numberOfSpans * p.spanLength;
  requireMatch('totalLength',p.totalLength,length);
  const kerb = p.kerbWidth ?? 0.45, edge = p.edgeWidth ?? 0;
  if (![kerb,edge,p.carriageWidth].every(Number.isFinite) || kerb <= 0 || edge < 0 || p.carriageWidth <= 0) throw new DrawingInputError('Invalid kerbWidth, edgeWidth or carriageWidth');
  const width = p.carriageWidth + 2*(kerb+edge);
  requireMatch('bridgeWidth (clear + 2 x (kerb + edge))',p.bridgeWidth,width);
  const coat = 0.075, thickness = deckSlabThicknessOf(p);
  const top = p.rtl-coat, soffit = top-thickness;
  requireMatch('deckSoffitLevel (RTL - coat - slab)',p.deckSoffitLevel,soffit);
  requireMatch('hydraulics.soffitLevel',p.hydraulics?.soffitLevel,soffit);
  requireMatch('hydraulics.hfl',p.hydraulics?.hfl,p.hfl);
  if (!Number.isFinite(p.dwl)) throw new DrawingInputError('Finite project DWL required');
  const otherDwl = p.hydraulics?.designWaterLevel;
  const afflux = p.hydraulics?.afflux;
  let floodWithAfflux: number | undefined;
  let affluxReviewNote: string | undefined;
  if (afflux !== undefined) {
    if (otherDwl === undefined) throw new DrawingInputError('Calculated afflux requires a hydraulic flood level');
    requireMatch('hydraulic flood level (HFL + afflux)', otherDwl, p.hfl + afflux);
    if (afflux < 0) {
      affluxReviewNote = `REVIEW: CALCULATED AFFLUX ${afflux.toFixed(3)} m IS NEGATIVE`;
    } else {
      floodWithAfflux = otherDwl;
    }
  }
  const dwlNote = afflux === undefined && otherDwl !== undefined && Math.abs(otherDwl-p.dwl)>tolerance ? `REVIEW DWL CONFLICT: hydraulic ${otherDwl.toFixed(3)} m; plotted project ${p.dwl.toFixed(3)} m` : '';
  const required = p.hydraulics?.requiredFreeboardAboveHfl ?? p.freeboardAboveHfl;
  return {length,width,kerb,edge,coat,thickness,top,soffit,hfl:p.hfl,dwl:p.dwl,dwlNote,required,aboveHfl:soffit-p.hfl,aboveDwl:soffit-p.dwl,floodWithAfflux,affluxReviewNote};
}
