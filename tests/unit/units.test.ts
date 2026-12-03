import { describe, expect, it } from 'vitest';
import { formatArea, formatDistance, formatDuration, formatNumber, niceValue, resolveUnit, scaleBar, travelDays, UNITS } from '../../src/units';

describe('formatting', () => {
  it('formats numbers Spanish-style', () => {
    expect(formatNumber(1234567)).toBe('1.234.567');
    expect(formatNumber(1234.5, 1)).toBe('1.234,5');
    expect(formatNumber(-12.345, 2)).toBe('-12,35');
    expect(formatNumber(NaN)).toBe('—');
  });

  it('formats distances and areas in the chosen unit', () => {
    expect(formatDistance(1500, UNITS.km)).toBe('1.500 km');
    expect(formatDistance(1.609344 * 100, UNITS.mi)).toBe('100 mi');
    expect(formatDistance(5.5, UNITS.km)).toBe('5,50 km');
    expect(formatArea(2_000_000, UNITS.km)).toBe('2.000.000 km²');
  });

  it('formats travel durations', () => {
    expect(formatDuration(0.01)).toBe('14 min');
    expect(formatDuration(0.25)).toBe('6,0 h');
    expect(formatDuration(1)).toBe('1,0 día');
    expect(formatDuration(3.5)).toBe('3,5 días');
    expect(formatDuration(20)).toBe('20 días');
    expect(formatDuration(90)).toBe('3,0 meses');
    expect(formatDuration(Infinity)).toBe('—');
  });

  it('computes travel days', () => {
    expect(travelDays(300, 30)).toBe(10);
    expect(travelDays(300, 0)).toBe(Infinity);
  });
});

describe('units', () => {
  it('resolves custom units with a sane fallback', () => {
    expect(resolveUnit({ unit: 'custom', customUnitName: 'parasangas', customUnitKm: 5.6 })).toEqual({ name: 'parasangas', km: 5.6 });
    expect(resolveUnit({ unit: 'custom', customUnitName: ' ', customUnitKm: -1 })).toEqual({ name: 'u', km: 1 });
    expect(resolveUnit({ unit: 'mi', customUnitName: '', customUnitKm: 1 })).toBe(UNITS.mi);
  });
});

describe('scale bar', () => {
  it('picks 1/2/5 × 10ⁿ values', () => {
    expect(niceValue(7)).toBe(5);
    expect(niceValue(3.3)).toBe(2);
    expect(niceValue(1999)).toBe(1000);
    expect(niceValue(0.27)).toBeCloseTo(0.2);
  });

  it('bar length in pixels matches its label on the equator', () => {
    const W = 2048;
    const radius = 6371;
    const bar = scaleBar(W, radius, UNITS.km, 200);
    const kmPerPx = (2 * Math.PI * radius) / W;
    expect(bar.px * kmPerPx).toBeCloseTo(bar.value, 6);
    expect(bar.px).toBeLessThanOrEqual(200);
    expect(bar.px).toBeGreaterThan(80);
    expect(bar.label).toBe(`${formatNumber(bar.value)} km`);
  });
});
