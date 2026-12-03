/** Units, number formatting and scale-bar maths. */
import { getLang, t } from './i18n';

export type UnitId = 'km' | 'mi' | 'leguas' | 'custom';

export interface UnitSettings {
  unit: UnitId;
  customUnitName: string;
  /** Kilometres in one custom unit. */
  customUnitKm: number;
}

export interface Unit {
  name: string;
  /** Kilometres per unit. */
  km: number;
}

export const UNITS: Record<Exclude<UnitId, 'custom'>, Unit> = {
  km: { name: 'km', km: 1 },
  mi: { name: 'mi', km: 1.609344 },
  leguas: { name: t('leguas'), km: 5.5727 },
};

export function resolveUnit(s: UnitSettings): Unit {
  if (s.unit === 'custom') {
    const km = Number.isFinite(s.customUnitKm) && s.customUnitKm > 0 ? s.customUnitKm : 1;
    return { name: s.customUnitName.trim() || 'u', km };
  }
  return UNITS[s.unit] ?? UNITS.km;
}

/**
 * Deterministic number formatting in the interface language: 12.345,6 in Spanish,
 * 12,345.6 in English.
 */
export function formatNumber(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return '—';
  const [group, point] = getLang() === 'en' ? [',', '.'] : ['.', ','];
  const neg = value < 0;
  const fixed = Math.abs(value).toFixed(decimals);
  const [int, frac] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return (neg ? '-' : '') + grouped + (frac ? point + frac : '');
}

function autoDecimals(v: number): number {
  const a = Math.abs(v);
  if (a >= 100) return 0;
  if (a >= 10) return 1;
  return 2;
}

export function formatDistance(km: number, unit: Unit): string {
  const v = km / unit.km;
  return `${formatNumber(v, autoDecimals(v))} ${unit.name}`;
}

export function formatArea(km2: number, unit: Unit): string {
  const v = km2 / (unit.km * unit.km);
  return `${formatNumber(v, autoDecimals(v))} ${unit.name}²`;
}

/** Formats a travel time given in days. */
export function formatDuration(days: number): string {
  if (!Number.isFinite(days) || days < 0) return '—';
  const hours = days * 24;
  if (hours < 1) return `${formatNumber(Math.max(1, Math.round(hours * 60)))} min`;
  if (days < 1) return `${formatNumber(hours, hours < 10 ? 1 : 0)} h`;
  if (days < 60) {
    const rounded = Number(days.toFixed(days < 10 ? 1 : 0));
    const d = formatNumber(days, days < 10 ? 1 : 0);
    return rounded === 1 ? t('{0} día', d) : t('{0} días', d);
  }
  const months = days / 30;
  return t('{0} meses', formatNumber(months, 1));
}

export interface TravelMode {
  id: string;
  name: string;
  /** Kilometres per day. */
  kmPerDay: number;
}

export const TRAVEL_MODES: TravelMode[] = [
  { id: 'walk', name: t('A pie'), kmPerDay: 30 },
  { id: 'horse', name: t('A caballo'), kmPerDay: 60 },
  { id: 'cart', name: t('Carreta'), kmPerDay: 25 },
  { id: 'ship', name: t('Barco de vela'), kmPerDay: 150 },
  { id: 'flight', name: t('Vuelo / dragón'), kmPerDay: 500 },
  { id: 'starship', name: t('Nave'), kmPerDay: 20000 },
  { id: 'custom', name: t('Personalizado'), kmPerDay: 40 },
];

export function travelDays(km: number, kmPerDay: number): number {
  if (!(kmPerDay > 0)) return Infinity;
  return km / kmPerDay;
}

/** Rounds down to a "nice" value: 1, 2 or 5 × 10ⁿ. */
export function niceValue(x: number): number {
  if (!(x > 0)) return 0;
  const exp = Math.floor(Math.log10(x));
  const base = 10 ** exp;
  const f = x / base;
  const nice = f >= 5 ? 5 : f >= 2 ? 2 : 1;
  return nice * base;
}

/**
 * Scale bar for a map whose full width (`mapWidthPx` pixels) spans the equator.
 * Returns the bar length in pixels and the value it represents in `unit`.
 */
export function scaleBar(
  mapWidthPx: number,
  radiusKm: number,
  unit: Unit,
  targetPx: number,
): { px: number; value: number; label: string } {
  const unitsPerPx = (2 * Math.PI * radiusKm) / unit.km / mapWidthPx;
  const value = niceValue(targetPx * unitsPerPx);
  const px = value / unitsPerPx;
  return { px, value, label: `${formatNumber(value, value < 1 ? 2 : 0)} ${unit.name}` };
}
