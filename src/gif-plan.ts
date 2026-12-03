import { DEG } from './geo';

export const MAX_GIF_FRAMES = 720;

/** Frames for one full, seamless turn. */
export function gifPlan(speed: number, fps: number): { frames: number; stepDeg: number; delayMs: number } {
  const s = Math.abs(speed) || 1;
  const f = Math.max(1, Math.min(60, fps));
  const frames = Math.max(2, Math.min(MAX_GIF_FRAMES, Math.round((360 / s) * f)));
  return { frames, stepDeg: (360 / frames) * Math.sign(speed || 1), delayMs: Math.round(1000 / f) };
}

/** Camera distance so the planet (with its atmosphere) fits the frame. */
export function cameraDistance(fovDeg: number, margin = 1.3): number {
  return margin / Math.tan((fovDeg / 2) * DEG);
}
