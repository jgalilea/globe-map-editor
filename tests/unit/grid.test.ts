import { describe, expect, it } from 'vitest';
import { degreeLabel, graticuleLines } from '../../src/render';
import { parseProject } from '../../src/model';

describe('cuadrícula', () => {
  it('líneas cada 30°: meridianos de borde a borde, paralelos sin los polos', () => {
    const { lons, lats } = graticuleLines(30);
    expect(lons).toEqual([-180, -150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150, 180]);
    expect(lats).toEqual([-60, -30, 0, 30, 60]);
  });

  it('con pasos que no dividen 90° sigue estando el ecuador', () => {
    expect(graticuleLines(20).lats).toEqual([-70, -50, -30, -10, 0, 10, 30, 50, 70]);
  });

  it('grados con su punto cardinal', () => {
    expect(degreeLabel(30, 'lat')).toBe('30°N');
    expect(degreeLabel(-45, 'lat')).toBe('45°S');
    expect(degreeLabel(90, 'lon')).toBe('90°E');
    expect(degreeLabel(0, 'lon')).toBe('0°');
    expect(degreeLabel(180, 'lon')).toBe('180°');
  });

  it('los ajustes raros del archivo se corrigen', () => {
    const p = parseProject({ version: 1, name: 'x', layers: [], settings: { grid: true, gridStep: 7, gridOpacity: 9 } });
    expect(p.settings.grid).toBe(true);
    expect(p.settings.gridStep).toBe(15);
    expect(p.settings.gridOpacity).toBe(1);
    expect(parseProject({ version: 1, name: 'x', layers: [] }).settings.grid).toBe(false);
  });
});
