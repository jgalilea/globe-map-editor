import * as THREE from 'three';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { DEG } from './geo';
import { cameraDistance, gifPlan } from './gif-plan';
import { BASE_SPIN, buildGlobeScene, type GlobeSettings } from './views/globe';

export interface GifOptions {
  /** Output width and height in pixels. */
  size: number;
  fps: number;
  /** Rotation speed, degrees per second. Negative spins the other way. */
  speed: number;
  /** Axial tilt in degrees. */
  tilt: number;
  /** Camera elevation above the equator, in degrees. */
  elevation: number;
}

export async function createGlobeGif(
  composite: HTMLCanvasElement,
  look: GlobeSettings,
  opts: GifOptions,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const size = Math.round(Math.max(64, Math.min(1024, opts.size)));
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
  const d = cameraDistance(35);
  camera.position.set(0, d * Math.sin(opts.elevation * DEG), d * Math.cos(opts.elevation * DEG));
  camera.lookAt(0, 0, 0);
  const texture = new THREE.CanvasTexture(composite);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const globe = buildGlobeScene(texture, camera);
  globe.apply({ ...look, tilt: opts.tilt });

  const grab = document.createElement('canvas');
  grab.width = size;
  grab.height = size;
  const gctx = grab.getContext('2d', { willReadFrequently: true })!;
  const plan = gifPlan(opts.speed, opts.fps);
  const gif = GIFEncoder();
  try {
    for (let i = 0; i < plan.frames; i++) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      globe.spinGroup.rotation.y = BASE_SPIN + i * plan.stepDeg * DEG;
      renderer.render(globe.scene, camera);
      gctx.clearRect(0, 0, size, size);
      gctx.drawImage(renderer.domElement, 0, 0, size, size);
      const { data } = gctx.getImageData(0, 0, size, size);
      const palette = quantize(data, 256);
      const index = applyPalette(data, palette);
      gif.writeFrame(index, size, size, { palette, delay: plan.delayMs, repeat: 0 });
      onProgress?.(i + 1, plan.frames);
      await new Promise((r) => setTimeout(r, 0));
    }
    gif.finish();
    return new Blob([gif.bytes().slice()], { type: 'image/gif' });
  } finally {
    globe.dispose();
    texture.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
