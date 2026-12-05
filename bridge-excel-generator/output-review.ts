import type { EnhancedProjectInput, ProjectInput } from './types';

export interface BearingReviewInput {
  widthMm: number;
  lengthMm: number;
  coverMm: number;
  layerThicknessMm: number;
  interiorLayers: number;
  outerLayerThicknessMm: number;
  shimThicknessMm: number;
  minReactionKn: number;
  maxReactionKn: number;
  movementWidthMm: number;
  movementLengthMm: number;
  rotationWidthRad: number;
  rotationLengthRad: number;
}

export type ReviewRow = [label: string, value: number | string, basis: string];

export function buildOutputReview(input: EnhancedProjectInput) {
  const sections = [
    { topic: 'Discharge and afflux', rows: dischargeReview(input) },
    { topic: 'Pier footing pressure', rows: footingReview(input) },
    ...(input.bridgeType === 'high-level' || input.bearingReview
      ? [{ topic: 'Elastomeric bearings', rows: bearingReview(input.bearingReview) }] : []),
  ];
  const rows = sections.flatMap(({ topic, rows: details }) => details.map(([label, value, basis]) => ({
    topic,
    projectEvidence: `${label} ${typeof value === 'number' ? Number(value.toPrecision(7)) : value}`,
    reviewAction: basis,
  })));
  if (input.bridgeType !== 'high-level') {
    rows.push({
      topic: 'Skew and deck anchorage',
      projectEvidence: Number.isFinite(input.skew) ? `Project skew ${input.skew!.toFixed(2)}°` : 'Project skew not supplied',
      reviewAction: 'Parasram reference for load placement. Confirm project current direction and anchorage actions.',
    });
  }
  return rows;
}

export function dischargeReview(input: Pick<ProjectInput, 'discharge' | 'empiricalDischarge' | 'hydraulics'>, calculated = input.hydraulics?.discharge): ReviewRow[] {
  const reference = (value: number | undefined) => Number.isFinite(value) ? value! : 'Unavailable';
  const supplied = Number.isFinite(input.empiricalDischarge) ? input.empiricalDischarge! : 'Not supplied';
  return [
    ['Manning discharge', reference(calculated), 'm³/s · calculated area × full-precision velocity'],
    ['Empirical discharge comparison', supplied, 'm³/s · supplied comparison'],
    ['Submitted project discharge', reference(input.discharge), 'm³/s · workbook scour flow input'],
    ['Afflux velocity basis', 'Full-precision Manning velocity', 'Sisarama source rounded velocity before deriving its separate afflux flow'],
  ];
}

export function footingReview(input: EnhancedProjectInput): ReviewRow[] {
  const pier = input.pier;
  if (!pier || input.numberOfPiers === 0) return [['Footing pressure', 'Unavailable', 'Bedla reference review applies when the project has a pier and calculated load cases']];
  const { length, width } = pier.footing;
  if (!(length > 0 && width > 0 && Number.isFinite(length * width))) {
    return [['Footing pressure', 'Review required', 'Positive finite footing dimensions required']];
  }
  const area = length * width;
  const modulus = area * width / 6;
  const cases = pier.loadCases.map((load) => {
    const average = load.verticalForce / area;
    const bending = Math.abs(load.moment) / modulus;
    return { name: load.description, max: average + bending, min: average - bending };
  }).filter(({ max, min }) => Number.isFinite(max) && Number.isFinite(min));
  if (!cases.length) return [['Footing pressure', 'Unavailable', 'No finite load cases']];
  const governing = cases.reduce((a, b) => b.max > a.max ? b : a);
  return [
    ['Footing screening basis', 'One-axis, full-contact pressure', 'Uses the width-axis section modulus. Confirm the moment axes and contact assumptions highlighted by the Bedla reference.'],
    ['Peak calculated pressure case', governing.name, 'Maximum among the calculated load cases'],
    ...cases.map(({ name, max, min }): ReviewRow => [
      name, max, `kN/m² peak · minimum ${min.toFixed(3)} kN/m²${max > input.sbc ? ' · peak exceeds submitted SBC' : ''}${min < 0 ? ' · loss-of-contact review required' : ''}`,
    ]),
  ];
}

export function bearingReview(input?: BearingReviewInput): ReviewRow[] {
  const missing: ReviewRow[] = [['Bearing detail', 'Project inputs required', 'Supply pad geometry, maximum and minimum reactions, movement and rotation at the bearing']];
  if (!input || Object.values(input).some((value) => !Number.isFinite(value))) return missing;
  const { widthMm, lengthMm, coverMm, layerThicknessMm, interiorLayers, outerLayerThicknessMm,
    shimThicknessMm, minReactionKn, maxReactionKn, movementWidthMm, movementLengthMm,
    rotationWidthRad, rotationLengthRad } = input;
  const width = widthMm - 2 * coverMm;
  const length = lengthMm - 2 * coverMm;
  if (!(width > 0 && length > 0 && coverMm >= 0 && layerThicknessMm > 0 &&
    interiorLayers > 0 && Number.isInteger(interiorLayers) && outerLayerThicknessMm >= 0 &&
    shimThicknessMm >= 0 && minReactionKn >= 0 && maxReactionKn >= minReactionKn)) return missing;
  const elastomer = interiorLayers * layerThicknessMm + 2 * outerLayerThicknessMm;
  const area = width * length;
  const rows: ReviewRow[] = [
    ['Overall stack thickness', elastomer + (interiorLayers + 1) * shimThicknessMm, 'mm · elastomer and shims'],
    ['Effective loaded area', area, 'mm² · plan area inside the side cover'],
    ['Interior layer shape factor', area / (2 * (width + length) * layerThicknessMm), 'dimensionless'],
    ['Minimum reaction compression stress', minReactionKn * 1000 / area, 'MPa'],
    ['Maximum reaction compression stress', maxReactionKn * 1000 / area, 'MPa'],
    ['Translation strain demand', Math.hypot(movementWidthMm, movementLengthMm) / elastomer, 'dimensionless · movement component only'],
    ['Combined rotation demand', Math.abs(rotationWidthRad) + Math.abs(rotationLengthRad) * length / width, 'rad · equivalent along effective width'],
  ];
  if (rows.some(([, value]) => !Number.isFinite(value))) return missing;
  return [...rows, ['Bearing acceptance', 'Engineering review required', 'Verify support actions, material properties, horizontal force and governing limits']];
}
