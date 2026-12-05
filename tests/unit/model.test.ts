import { describe, expect, it } from 'vitest';
import type { LabelItem, RouteItem } from '../../src/model';
import {
  addItem,
  createLayer,
  createProject,
  findItem,
  moveItemToLayer,
  moveLayer,
  newLabel,
  newRegion,
  newRoute,
  parseArea,
  parseProject,
  parseProjectFile,
  removeItem,
  removeLayer,
  serializeProjectFile,
  targetLayerFor,
} from '../../src/model';
import { History } from '../../src/history';
import { slugify } from '../../src/dom';

const route = () => newRoute([{ u: 0.1, v: 0.5 }, { u: 0.2, v: 0.4 }]);
const region = () => newRegion([{ u: 0.1, v: 0.1 }, { u: 0.2, v: 0.1 }, { u: 0.2, v: 0.2 }]);

describe('project and layers', () => {
  it('starts with continent, region, route and name layers', () => {
    const p = createProject();
    expect(p.layers.map((l) => [l.name, l.type])).toEqual([
      ['Continentes', 'regions'],
      ['Regiones', 'regions'],
      ['Rutas', 'routes'],
      ['Nombres', 'labels'],
    ]);
    expect(p.settings.radiusKm).toBe(6371);
  });

  it('puts items into the preferred layer only when the type matches', () => {
    const p = createProject();
    const continents = p.layers[0];
    const names = p.layers[3];
    const r = region();
    expect(addItem(p, r, continents.id)).toBe(continents);
    // A label cannot go into a region layer → falls back to the top-most label layer.
    const l = newLabel(0.5, 0.5, 'Eldoria');
    expect(addItem(p, l, continents.id)).toBe(names);
    expect(findItem(p, l.id)?.layer).toBe(names);
  });

  it('creates a layer when none of the right type exists', () => {
    const p = createProject();
    p.layers = p.layers.filter((l) => l.type !== 'routes');
    const layer = targetLayerFor(p, 'route');
    expect(layer.type).toBe('routes');
    expect(p.layers).toContain(layer);
  });

  it('reorders, removes and moves between layers', () => {
    const p = createProject();
    const [a, b] = p.layers;
    expect(moveLayer(p, a.id, 1)).toBe(true);
    expect(p.layers[1]).toBe(a);
    expect(moveLayer(p, p.layers[0].id, -1)).toBe(false);
    const r = region();
    addItem(p, r, b.id);
    expect(moveItemToLayer(p, r.id, a.id)).toBe(true);
    expect(findItem(p, r.id)?.layer).toBe(a);
    expect(moveItemToLayer(p, r.id, p.layers[3].id)).toBe(false); // labels layer
    expect(removeItem(p, r.id)).toBe(true);
    expect(findItem(p, r.id)).toBeNull();
    expect(removeLayer(p, a.id)).toBe(true);
    expect(p.layers).toHaveLength(3);
  });

  it('label presets style continents and cities differently', () => {
    const c = newLabel(0, 0, 'Norland', 'continent');
    const city = newLabel(0, 0, 'Villa', 'city');
    expect(c.uppercase).toBe(true);
    expect(c.size).toBeGreaterThan(city.size);
    expect(city.marker).toBe('dot');
  });
});

describe('serialisation', () => {
  it('round-trips a project file with every item kind', () => {
    const p = createProject('Aerth');
    addItem(p, newLabel(0.3, 0.4, 'Capital', 'capital'));
    addItem(p, route());
    addItem(p, region());
    p.layers.push(createLayer('labels', 'Extra'));
    p.settings.unit = 'custom';
    p.settings.customUnitName = 'leguas élficas';
    const text = serializeProjectFile(p, 'data:image/png;base64,AAAA', null);
    const back = parseProjectFile(text);
    expect(back.project).toEqual(p);
    expect(back.image).toBe('data:image/png;base64,AAAA');
  });

  it('sanitises bad input', () => {
    const p = parseProject({
      name: 'X',
      layers: [
        {
          type: 'routes',
          items: [
            { kind: 'route', points: [{ u: 0, v: 0 }] }, // too few points → dropped
            { kind: 'label', text: 'wrong layer' }, // wrong kind → dropped
            { kind: 'route', points: [{ u: 0, v: 0 }, { u: 'x', v: 1 }, { u: 1, v: 1 }], dash: 'wavy' },
          ],
        },
        { type: 'nonsense', opacity: 7 },
      ],
      settings: { radiusKm: -5 },
    });
    expect(p.layers[0].items).toHaveLength(1);
    const r = p.layers[0].items[0];
    expect(r.kind === 'route' && r.points.length).toBe(2);
    expect(r.kind === 'route' && r.dash).toBe('dashed');
    expect(p.layers[1].type).toBe('labels');
    expect(p.layers[1].opacity).toBe(1);
    expect(p.settings.radiusKm).toBe(6371);
  });

  it('rejects files that are not projects', () => {
    expect(() => parseProjectFile('not json')).toThrow(/JSON/);
    expect(() => parseProjectFile('{"app":"other"}')).toThrow(/proyecto/);
    expect(() => parseProject({ foo: 1 })).toThrow();
  });

  it('ignores non-image data URLs', () => {
    const text = JSON.stringify({ app: 'globe-map-editor', project: createProject(), image: 'javascript:alert(1)', seed: 3 });
    const f = parseProjectFile(text);
    expect(f.image).toBeNull();
    expect(f.seed).toBe(3);
  });
});

describe('history', () => {
  it('undoes and redoes snapshots', () => {
    const h = new History('a');
    expect(h.canUndo).toBe(false);
    h.push('b');
    h.push('c');
    expect(h.push('c')).toBe(false);
    expect(h.undo()).toBe('b');
    expect(h.undo()).toBe('a');
    expect(h.undo()).toBeNull();
    expect(h.redo()).toBe('b');
    h.push('d');
    expect(h.canRedo).toBe(false);
  });

  it('respects the size limit', () => {
    const h = new History('0', 3);
    for (let i = 1; i <= 10; i++) h.push(String(i));
    let n = 0;
    while (h.undo() !== null) n++;
    expect(n).toBe(3);
  });
});

describe('slugify', () => {
  it('builds safe file names', () => {
    expect(slugify('Reino de Ñandú: Año 3')).toBe('reino-de-nandu-ano-3');
    expect(slugify('***')).toBe('mapa');
  });
});

describe('límites al importar', () => {
  it('recorta textos, puntos y valores fuera de rango', () => {
    const many = Array.from({ length: 20_000 }, (_, i) => ({ u: i / 20_000, v: 2 }));
    const p = parseProject({
      name: 'n'.repeat(5000),
      layers: [
        { type: 'labels', items: [{ kind: 'label', text: 't'.repeat(5000), size: -5, u: 3.25, v: -1 }] },
        { type: 'routes', items: [{ kind: 'route', points: many, width: Infinity }] },
      ],
      settings: { radiusKm: 1e300 },
    });
    expect(p.name.length).toBe(200);
    const label = p.layers[0].items[0] as LabelItem;
    expect(label.text.length).toBe(500);
    expect(label.size).toBe(4);
    expect(label.u).toBeCloseTo(0.25);
    expect(label.v).toBe(0);
    const route = p.layers[1].items[0] as RouteItem;
    expect(route.points.length).toBe(5000);
    expect(route.points.every((q) => q.v === 1)).toBe(true);
    expect(route.width).toBe(newRoute([]).width);
    expect(p.settings.radiusKm).toBe(1e9);
  });

  it('solo acepta imágenes incrustadas en formatos de mapa de bits', () => {
    const file = (image: string) => parseProjectFile(JSON.stringify({ app: 'globe-map-editor', image, seed: 1, project: { layers: [] } })).image;
    expect(file('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(file('data:image/svg+xml;base64,AAAA')).toBeNull();
    expect(file('https://example.com/x.png')).toBeNull();
  });

  it('colores y fuentes: solo valores que no pueden llevar otro CSS (van al SVG exportado)', () => {
    const label = (extra: Record<string, unknown>) =>
      parseProject({ layers: [{ type: 'labels', items: [{ kind: 'label', u: 0.5, v: 0.5, text: 'A', ...extra }] }] }).layers[0].items[0] as LabelItem;
    const d = newLabel(0, 0);
    // What the app itself writes is kept.
    for (const color of ['#1a2b3c', '#abc', '#1a2b3c80', 'rgba(10, 20, 30, 0.5)', 'hsl(200 50% 40%)', 'white']) expect(label({ color }).color).toBe(color);
    for (const font of ['Georgia, serif', '"Cinzel", serif', "'Palatino Linotype', 'Book Antiqua', Palatino, serif"]) expect(label({ font }).font).toBe(font);
    // Anything that could close the value and add a property, or load something, is replaced.
    for (const color of ['red;background:url(https://evil.example/t)', 'url(x)', 'red" onload="x', 'expression(1)']) expect(label({ color }).color).toBe(d.color);
    for (const font of ['x;background:url(//evil.example/t)', 'a}b{color:red', 'Arial\\3b x']) expect(label({ font }).font).toBe(d.font);
    // Region, route, title and scale colours too.
    const p = parseProject({
      layers: [{ type: 'regions', items: [{ kind: 'region', points: [{ u: 0.1, v: 0.1 }, { u: 0.2, v: 0.1 }, { u: 0.2, v: 0.2 }], fill: 'url(#x)', stroke: '#123456', labelColor: ';' }] }],
      settings: { scaleColor: 'x:y', gridColor: '#fff', title: { color: 'a;b', background: '#000', font: 'x(y)' } },
    });
    const r = p.layers[0].items[0];
    expect(r.kind === 'region' && [r.fill, r.stroke, r.labelColor]).toEqual([newRegion([]).fill, '#123456', newRegion([]).labelColor]);
    expect(p.settings.scaleColor).toBe(createProject().settings.scaleColor);
    expect(p.settings.gridColor).toBe('#fff');
    expect([p.settings.title.color, p.settings.title.background, p.settings.title.font]).toEqual([createProject().settings.title.color, '#000', createProject().settings.title.font]);
  });
});

describe('zona para exportar', () => {
  it('se guarda con el proyecto y se valida al leerla', () => {
    const p = createProject();
    expect(p.settings.exportArea).toBeNull();
    p.settings.exportArea = { u0: 0.9, u1: 1.1, v0: 0.2, v1: 0.5 };
    expect(parseProject(JSON.stringify(p)).settings.exportArea).toEqual({ u0: 0.9, u1: 1.1, v0: 0.2, v1: 0.5 });
  });

  it('corrige zonas raras y descarta las vacías', () => {
    // Its start is brought into the first map width; at most one map wide and the map's height.
    expect(parseArea({ u0: 1.25, u1: 3, v0: -1, v1: 2 })).toEqual({ u0: 0.25, u1: 1.25, v0: 0, v1: 1 });
    expect(parseArea({ u0: 0.5, u1: 0.5, v0: 0.1, v1: 0.2 })).toBeNull();
    expect(parseArea({ u0: 0.2, u1: 0.5, v0: 0.4, v1: 0.3 })).toBeNull();
    expect(parseArea({ u0: 'a', u1: 1, v0: 0, v1: 1 })).toBeNull();
    expect(parseArea(null)).toBeNull();
  });

  // nameAlong and curve survive a save, and bad values are fixed.
  it('las curvas y el texto a lo largo de la ruta se guardan', () => {
    const p = createProject();
    const l = newLabel(0.5, 0.5);
    l.curve = 250;
    const r = newRoute([{ u: 0.1, v: 0.1 }, { u: 0.2, v: 0.2 }]);
    r.nameAlong = true;
    addItem(p, l);
    addItem(p, r);
    const back = parseProject(JSON.stringify(p));
    const items = back.layers.flatMap((x) => x.items);
    expect((items.find((i) => i.kind === 'label') as LabelItem).curve).toBe(100);
    expect((items.find((i) => i.kind === 'route') as RouteItem).nameAlong).toBe(true);
  });
});

describe('copiar estilo', () => {
  it('pasa el aspecto pero no el texto, el sitio ni el tipo de nombre', async () => {
    const { applyStyle, itemStyle, newLabel, newRegion } = await import('../../src/model');
    const a = newLabel(0.1, 0.2, 'Aldmere', 'capital');
    a.color = '#aa0000';
    a.size = 40;
    a.curve = 30;
    const b = newLabel(0.5, 0.6, 'Brisa', 'city');
    expect(applyStyle(b, itemStyle(a))).toBe(true);
    expect(b).toMatchObject({ text: 'Brisa', u: 0.5, v: 0.6, preset: 'city', color: '#aa0000', size: 40, curve: 30, marker: a.marker });
    expect(b.id).not.toBe(a.id);
    const r = newRegion([{ u: 0, v: 0 }, { u: 0.1, v: 0 }, { u: 0.1, v: 0.1 }], 'Reino');
    const before = JSON.stringify(r);
    expect(applyStyle(r, itemStyle(a))).toBe(false);
    expect(JSON.stringify(r)).toBe(before);
  });
});

describe('proyecto malicioso o corrupto', () => {
  it('se recorta deprisa: 50 000 puntos y textos de 100 000 caracteres', async () => {
    const { parseProjectFile } = await import('../../src/model');
    const huge = Array.from({ length: 50_000 }, (_, i) => ({ u: 0.1 + (0.8 * i) / 50_000, v: 0.5 + 0.2 * Math.sin(i / 500) }));
    const text = JSON.stringify({
      app: 'globe-map-editor',
      image: null,
      seed: 3,
      project: {
        name: 'x'.repeat(100_000),
        layers: [
          { type: 'labels', items: [{ kind: 'label', u: 0.5, v: 0.5, text: 'y'.repeat(100_000), size: 1e9, spacing: 1e9 }] },
          { type: 'routes', items: Array.from({ length: 20 }, () => ({ kind: 'route', points: huge, width: 1e9 })) },
        ],
        settings: { radiusKm: 1e300 },
      },
    });
    const t0 = performance.now();
    const file = parseProjectFile(text);
    const ms = performance.now() - t0;
    const routes = file.project.layers.find((l) => l.type === 'routes')!.items as Array<{ points: unknown[] }>;
    expect(routes.every((r) => r.points.length <= 5000)).toBe(true);
    expect(file.project.name.length).toBeLessThanOrEqual(200);
    // A million points in (about 40 MB of JSON): ~0.4 s when written; the limit leaves room for slow CI.
    expect(ms).toBeLessThan(3000);
  });
});
