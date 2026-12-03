/**
 * Seeded procedural planet so the editor has something to show before an image is uploaded.
 * Noise is sampled on the sphere, so the map wraps seamlessly and the poles are not stretched.
 */

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 144665) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

export function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const zf = smooth(z - zi);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz, seed);
  const x00 = lerp(c(0, 0, 0), c(1, 0, 0), xf);
  const x10 = lerp(c(0, 1, 0), c(1, 1, 0), xf);
  const x01 = lerp(c(0, 0, 1), c(1, 0, 1), xf);
  const x11 = lerp(c(0, 1, 1), c(1, 1, 1), xf);
  return lerp(lerp(x00, x10, yf), lerp(x01, x11, yf), zf);
}

export function fbm(x: number, y: number, z: number, seed: number, octaves = 6): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise3(x * freq, y * freq, z * freq, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

type RGB = [number, number, number];

const STOPS: Array<[number, RGB]> = [
  [0.0, [14, 38, 74]],
  [0.44, [27, 74, 128]],
  [0.5, [58, 124, 171]],
  [0.515, [214, 199, 148]],
  [0.54, [104, 150, 74]],
  [0.62, [58, 110, 52]],
  [0.7, [120, 104, 78]],
  [0.78, [150, 140, 128]],
  [0.84, [240, 240, 245]],
  [1.0, [255, 255, 255]],
];

function ramp(h: number): RGB {
  for (let i = 1; i < STOPS.length; i++) {
    if (h <= STOPS[i][0]) {
      const [h0, c0] = STOPS[i - 1];
      const [h1, c1] = STOPS[i];
      const t = (h - h0) / (h1 - h0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

/** RGBA pixels of an equirectangular planet map. */
export function generatePlanetPixels(width: number, height: number, seed: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  const scale = 2.2;
  for (let y = 0; y < height; y++) {
    const theta = ((y + 0.5) / height) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const polar = Math.abs(cosT);
    for (let x = 0; x < width; x++) {
      const phi = ((x + 0.5) / width) * 2 * Math.PI;
      const px = -Math.cos(phi) * sinT;
      const pz = Math.sin(phi) * sinT;
      const py = cosT;
      // Domain warp for more organic coastlines.
      const w = fbm(px * 1.5 + 11, py * 1.5, pz * 1.5, seed + 99, 3) - 0.5;
      let h = fbm(px * scale + w, py * scale + w, pz * scale - w, seed);
      h = (h - 0.5) * 1.6 + 0.5;
      let [r, g, b] = ramp(Math.max(0, Math.min(1, h)));
      // Ice caps.
      if (polar > 0.9) {
        const t = Math.min(1, (polar - 0.9) / 0.06);
        r += (236 - r) * t;
        g += (244 - g) * t;
        b += (250 - b) * t;
      }
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return data;
}

export function generatePlanetCanvas(width: number, height: number, seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  img.data.set(generatePlanetPixels(width, height, seed));
  ctx.putImageData(img, 0, 0);
  return canvas;
}
