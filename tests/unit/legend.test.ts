import { describe, expect, it } from 'vitest';
import { addItem, createProject, newLabel, newRegion, newRoute } from '../../src/model';
import { legendEntries } from '../../src/render';

const square = (u: number) => [{ u, v: 0.1 }, { u: u + 0.1, v: 0.1 }, { u: u + 0.1, v: 0.2 }];

describe('leyenda', () => {
  it('una entrada por símbolo, estilo de ruta y color de región; los nombres sin símbolo no cuentan', () => {
    const p = createProject();
    addItem(p, newLabel(0.1, 0.1, 'Aldmere', 'capital'));
    addItem(p, newLabel(0.2, 0.1, 'Brisa', 'city'));
    addItem(p, newLabel(0.3, 0.1, 'Torreón', 'city'));
    addItem(p, newLabel(0.4, 0.1, 'Mar', 'sea'));
    const castle = newLabel(0.5, 0.1, 'Fuerte', 'city');
    castle.marker = 'castle';
    addItem(p, castle);
    addItem(p, newRoute(square(0.1), 'Camino Real'));
    addItem(p, newRegion(square(0.3), 'Reino del Este'));
    const e = legendEntries(p);
    expect(e.map((x) => x.auto)).toEqual(['Capital', 'Ciudad', 'Castillo', 'Camino Real', 'Reino del Este']);
  });

  it('varias rutas o regiones con el mismo estilo toman el nombre de su capa', () => {
    const p = createProject();
    addItem(p, newRoute(square(0.1), 'A'));
    addItem(p, newRoute(square(0.2), 'B'));
    expect(legendEntries(p).map((x) => x.auto)).toEqual(['Rutas']);
  });

  it('respeta lo que cambia el usuario y deja fuera las capas ocultas', () => {
    const p = createProject();
    addItem(p, newLabel(0.1, 0.1, 'Aldmere', 'capital'));
    addItem(p, newRoute(square(0.1), 'Camino'));
    p.settings.legend.entries['marker:star:#1e1e1e'] = { text: 'Capitales', hidden: true };
    const e = legendEntries(p);
    expect(e[0]).toMatchObject({ label: 'Capitales', hidden: true, auto: 'Capital' });
    p.layers.find((l) => l.type === 'routes')!.visible = false;
    expect(legendEntries(p)).toHaveLength(1);
  });
});
