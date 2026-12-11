export type Unit = 'mm' | 'cm' | 'inch';

export const UNITS: readonly Unit[] = ['mm', 'cm', 'inch'];

export const UNIT_LABEL: Record<Unit, string> = {
  mm: 'mm',
  cm: 'cm',
  inch: 'in',
};

const MM_PER_UNIT: Record<Unit, number> = {
  mm: 1,
  cm: 10,
  inch: 25.4,
};

export interface UnitState {
  source: Unit;
  display: Unit;
}

export function isUnit(value: string): value is Unit {
  return value === 'mm' || value === 'cm' || value === 'inch';
}

export function conversionFactor(source: Unit, display: Unit): number {
  return MM_PER_UNIT[source] / MM_PER_UNIT[display];
}

export function formatSignificant(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const magnitude = Math.abs(value);
  if (magnitude >= 1e4) {
    return value.toPrecision(digits);
  }
  if (magnitude < 1e-4) {
    return value
      .toExponential(Math.max(0, digits - 1))
      .replace(/(\.\d*?)0+e/, '$1e')
      .replace(/\.e/, 'e');
  }
  const exponent = Math.floor(Math.log10(magnitude));
  const decimals = Math.min(12, Math.max(0, digits - 1 - exponent));
  const fixed = value.toFixed(decimals);
  return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
}

export function formatLength(rawValue: number, factor: number, display: Unit): string {
  return `${formatSignificant(rawValue * factor)} ${UNIT_LABEL[display]}`;
}

export function formatArea(rawValue: number, factor: number, display: Unit): string {
  return `${formatSignificant(rawValue * factor * factor)} ${UNIT_LABEL[display]}²`;
}

export function formatVolume(rawValue: number, factor: number, display: Unit): string {
  return `${formatSignificant(rawValue * factor * factor * factor)} ${UNIT_LABEL[display]}³`;
}

export function unitCaption(display: Unit): string {
  return UNIT_LABEL[display];
}
