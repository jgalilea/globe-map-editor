import { describe, expect, it } from 'vitest';
import { fbm, generatePlanetPixels, valueNoise3 } from '../../src/procedural';
import { gifPlan, cameraDistance, MAX_GIF_FRAMES } from '../../src/gif-plan';

describe('procedural planet', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const a = generatePlanetPixels(64, 32, 1);
    const b = generatePlanetPixels(64, 32, 1);
    const c = generatePlanetPixels(64, 32, 2);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(a.length).toBe(64 * 32 * 4);
  });

  it('wraps seamlessly at the antimeridian', () => {
    const w = 256;
    const h = 128;
    const px = generatePlanetPixels(w, h, 5);
    let diff = 0;
    for (let y = 0; y < h; y++) {
      const left = (y * w) * 4;
      const right = (y * w + w - 1) * 4;
      diff += Math.abs(px[left] - px[right]) + Math.abs(px[left + 1] - px[right + 1]) + Math.abs(px[left + 2] - px[right + 2]);
    }
    expect(diff / h).toBeLessThan(30);
  });

  it('has both land and sea', () => {
    const px = generatePlanetPixels(128, 64, 7);
    let water = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 2] > px[i + 1] && px[i + 2] > px[i]) water++;
    const ratio = water / (px.length / 4);
    expect(ratio).toBeGreaterThan(0.15);
    expect(ratio).toBeLessThan(0.95);
  });

  it('has no white haze at the poles', () => {
    const w = 128;
    const h = 64;
    const px = generatePlanetPixels(w, h, 7);
    for (const y of [0, h - 1]) {
      let white = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (px[i] > 225 && px[i + 1] > 225 && px[i + 2] > 225) white++;
      }
      expect(white / w).toBeLessThan(0.5);
    }
  });

  it('noise stays in range', () => {
    for (let i = 0; i < 200; i++) {
      const v = valueNoise3(i * 0.37, i * 0.11, -i * 0.23, 9);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      const f = fbm(i * 0.1, 0.5, i * 0.07, 3);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
    }
  });
});

describe('GIF planning', () => {
  it('plans one seamless turn', () => {
    const p = gifPlan(30, 15);
    expect(p.frames).toBe(180);
    expect(p.stepDeg * p.frames).toBeCloseTo(360);
    expect(p.delayMs).toBe(67);
  });

  it('supports reverse spin and caps the frame count', () => {
    expect(gifPlan(-45, 10).stepDeg).toBeLessThan(0);
    expect(gifPlan(1, 30).frames).toBe(MAX_GIF_FRAMES);
    expect(gifPlan(0, 10).frames).toBeGreaterThan(1);
  });

  it('camera distance grows as the field of view narrows', () => {
    expect(cameraDistance(20)).toBeGreaterThan(cameraDistance(40));
  });
});
