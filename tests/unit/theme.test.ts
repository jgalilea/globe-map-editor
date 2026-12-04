import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/style.css', import.meta.url), 'utf8');

/** Custom properties declared in the first rule that starts with `selector`. */
function vars(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

describe('temas', () => {
  const dark = vars(':root');
  const light = vars(":root[data-theme='light']");
  const auto = vars(":root:not([data-theme='dark'])");

  it('el claro elegido y el claro automático son iguales', () => {
    expect(auto).toEqual(light);
  });

  it('el tema claro da valor a cada color del oscuro', () => {
    // Sizes are shared; every colour must have its light version.
    const shared = ['--radius', '--radius-sm', '--topbar-h'];
    const colours = Object.keys(dark).filter((k) => !shared.includes(k));
    expect(Object.keys(light).sort()).toEqual(colours.sort());
  });
});
