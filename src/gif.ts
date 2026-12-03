import * as THREE from 'three';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { DEG } from './geo';
import { cameraDistance, gifPlan } from './gif-plan';
import { BASE_SPIN, buildGlobeScene, type GlobeScene, type GlobeSettings } from './views/globe';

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

export interface OffscreenGlobe {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  globe: GlobeScene;
  /** Renders and returns the WebGL canvas. */
  render(): HTMLCanvasElement;
  dispose(): void;
}

/** A separate renderer for exports, independent of the (possibly hidden) interactive view. */
export function createOffscreenGlobe(composite: HTMLCanvasElement, look: GlobeSettings, size: number): OffscreenGlobe {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
  camera.position.set(0, 0, cameraDistance(35));
  camera.lookAt(0, 0, 0);
  const texture = new THREE.CanvasTexture(composite);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const globe = buildGlobeScene(texture, camera);
  globe.apply(look);
  return {
    renderer,
    camera,
    globe,
    render() {
      renderer.render(globe.scene, camera);
      return renderer.domElement;
    },
    dispose() {
      globe.dispose();
      texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

export interface GlobeView3D {
  /** Camera position relative to the planet centre. */
  camera: { x: number; y: number; z: number };
  spin: number;
}

/** Still image of the planet as PNG data URL, independent of which view is on screen. */
export function renderGlobePng(composite: HTMLCanvasElement, look: GlobeSettings, size: number, view?: GlobeView3D): string {
  const off = createOffscreenGlobe(composite, look, size);
  try {
    if (view) {
      off.camera.position.set(view.camera.x, view.camera.y, view.camera.z);
      off.camera.lookAt(0, 0, 0);
      off.globe.spinGroup.rotation.y = view.spin;
    }
    return off.render().toDataURL('image/png');
  } finally {
    off.dispose();
  }
}

export async function createGlobeGif(
  composite: HTMLCanvasElement,
  look: GlobeSettings,
  opts: GifOptions,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const size = Math.round(Math.max(64, Math.min(1024, opts.size)));
  const off = createOffscreenGlobe(composite, { ...look, tilt: opts.tilt }, size);
  const d = cameraDistance(35);
  off.camera.position.set(0, d * Math.sin(opts.elevation * DEG), d * Math.cos(opts.elevation * DEG));
  off.camera.lookAt(0, 0, 0);
  const grab = document.createElement('canvas');
  grab.width = size;
  grab.height = size;
  const gctx = grab.getContext('2d', { willReadFrequently: true })!;
  const plan = gifPlan(opts.speed, opts.fps);
  const gif = GIFEncoder();
  try {
    for (let i = 0; i < plan.frames; i++) {
      if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
      off.globe.spinGroup.rotation.y = BASE_SPIN + i * plan.stepDeg * DEG;
      gctx.clearRect(0, 0, size, size);
      gctx.drawImage(off.render(), 0, 0, size, size);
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
    off.dispose();
  }
}
