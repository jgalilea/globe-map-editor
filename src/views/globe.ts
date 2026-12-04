import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { UV, XY } from '../geo';
import { DEG, sphereToUV, uvToSphere } from '../geo';
import type { Bounds, MapView, OverlayDrawer } from './types';

export interface GlobeSettings {
  /** Axial tilt in degrees. */
  tilt: number;
  /** Auto-rotation speed in degrees per second. */
  spinSpeed: number;
  autoRotate: boolean;
  lighting: boolean;
  atmosphere: boolean;
  atmosphereColor: string;
  stars: boolean;
  background: string;
  /** Compass and N/S pole marks on the interactive view. */
  showNorth: boolean;
  /** Rotation axis through the poles (north half coloured). */
  showAxis: boolean;
  axisColor: string;
}

export function defaultGlobeSettings(): GlobeSettings {
  return {
    tilt: 23.5,
    spinSpeed: 12,
    autoRotate: false,
    lighting: true,
    atmosphere: true,
    atmosphereColor: '#6fb3ff',
    stars: true,
    background: '#05070d',
    showNorth: true,
    showAxis: false,
    axisColor: '#ff5a4f',
  };
}

/** Initial spin so that longitude 0 (map centre) faces the camera. */
export const BASE_SPIN = -Math.PI / 2;

/**
 * Pixels drawn per CSS pixel. Phones and tablets have dense screens (2–3×) but modest GPUs:
 * 1.5× keeps the globe turning smoothly and still looks sharp. Desktops go up to 2×.
 */
function globePixelRatio(): number {
  const max = window.matchMedia('(pointer: coarse)').matches ? 1.5 : 2;
  return Math.min(max, window.devicePixelRatio || 1);
}

/** The planet in its own space: the ray is intersected with it exactly. */
const UNIT_SPHERE = new THREE.Sphere(new THREE.Vector3(), 1);

/**
 * Orbit controls that move the camera once per frame while a finger or the mouse drags.
 * OrbitControls calls update() on every pointer event, so the camera moved whenever an event
 * arrived: a frame with two events jumped, a frame with none stood still. During a gesture the
 * events now only add up the motion, and the globe's loop applies it with step(), where the
 * damping evens it out. Outside a gesture update() works as usual (reset view, tests).
 */
class FrameOrbitControls extends OrbitControls {
  private dragging = false;

  constructor(camera: THREE.Camera, element: HTMLElement) {
    super(camera, element);
    this.addEventListener('start', () => (this.dragging = true));
    this.addEventListener('end', () => (this.dragging = false));
  }

  override update(deltaTime?: number | null): boolean {
    return this.dragging ? false : super.update(deltaTime);
  }

  /** Moves the camera for this frame: quickly towards the finger, then gliding to a stop. */
  step(): boolean {
    this.dampingFactor = this.dragging ? 0.25 : 0.12;
    return super.update();
  }
}

export interface GlobeScene {
  scene: THREE.Scene;
  tiltGroup: THREE.Group;
  spinGroup: THREE.Group;
  sphere: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  apply(settings: GlobeSettings): void;
  dispose(): void;
}

function makeStars(): THREE.Points {
  const n = 1800;
  const pos = new Float32Array(n * 3);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const z = rnd() * 2 - 1;
    const t = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z) * 60;
    pos[i * 3] = Math.cos(t) * r;
    pos[i * 3 + 1] = z * 60;
    pos[i * 3 + 2] = Math.sin(t) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.18, sizeAttenuation: true }));
}

/** Builds the planet scene. Shared by the interactive view and the GIF exporter. */
export function buildGlobeScene(texture: THREE.Texture, camera: THREE.Camera): GlobeScene {
  const scene = new THREE.Scene();
  const tiltGroup = new THREE.Group();
  const spinGroup = new THREE.Group();
  spinGroup.rotation.y = BASE_SPIN;
  scene.add(tiltGroup);
  tiltGroup.add(spinGroup);

  const geometry = new THREE.SphereGeometry(1, 128, 96);
  const lit = new THREE.MeshStandardMaterial({ map: texture, roughness: 1, metalness: 0 });
  const unlit = new THREE.MeshBasicMaterial({ map: texture });
  const sphere = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, lit);
  spinGroup.add(sphere);

  const atmoMat = new THREE.ShaderMaterial({
    uniforms: { glowColor: { value: new THREE.Color('#6fb3ff') } },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 glowColor;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        // Back faces: n·view is 0 at the outer rim and about -0.45 where it meets the planet.
        float t = smoothstep(0.0, 0.45, -dot(normalize(vNormal), normalize(vView)));
        float intensity = t * t;
        gl_FragColor = vec4(glowColor * intensity * 0.9, intensity);
      }`,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), atmoMat);
  atmosphere.scale.setScalar(1.12);
  scene.add(atmosphere);

  const stars = makeStars();
  scene.add(stars);

  // Rotation axis: lives in the tilt group, so it tilts with the planet but does not spin.
  const axis = new THREE.Group();
  const axisGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.45, 12);
  const northMat = new THREE.MeshBasicMaterial({ color: '#ff5a4f' });
  const southMat = new THREE.MeshBasicMaterial({ color: '#9fb3d1' });
  const tipGeo = new THREE.ConeGeometry(0.03, 0.09, 16);
  const north = new THREE.Mesh(axisGeo, northMat);
  north.position.y = 1 + 0.45 / 2 - 0.02;
  const tip = new THREE.Mesh(tipGeo, northMat);
  tip.position.y = 1.45;
  const south = new THREE.Mesh(axisGeo, southMat);
  south.position.y = -(1 + 0.45 / 2 - 0.02);
  axis.add(north, tip, south);
  axis.visible = false;
  tiltGroup.add(axis);

  const ambient = new THREE.AmbientLight(0xffffff, 0.55);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(-3, 2, 4);
  camera.add(sun);
  scene.add(camera);

  return {
    scene,
    tiltGroup,
    spinGroup,
    sphere,
    apply(s: GlobeSettings) {
      tiltGroup.rotation.z = -s.tilt * DEG;
      sphere.material = s.lighting ? lit : unlit;
      atmosphere.visible = s.atmosphere;
      atmoMat.uniforms.glowColor.value.set(s.atmosphereColor);
      stars.visible = s.stars;
      axis.visible = s.showAxis;
      northMat.color.set(s.axisColor);
      scene.background = new THREE.Color(s.background);
    },
    dispose() {
      geometry.dispose();
      lit.dispose();
      unlit.dispose();
      atmoMat.dispose();
      atmosphere.geometry.dispose();
      stars.geometry.dispose();
      (stars.material as THREE.Material).dispose();
      axisGeo.dispose();
      tipGeo.dispose();
      northMat.dispose();
      southMat.dispose();
      camera.remove(sun);
    },
  };
}

/** Vertical field of view of the globe camera on a wide view. */
const GLOBE_FOV = 35;

/**
 * Field of view for a view of this shape. On a tall view (a phone in portrait) the 35° go
 * across instead of up and down, so the globe fits the width as it fits the height of a wide
 * view, at the same zoom.
 */
export function fitFov(aspect: number): number {
  if (aspect >= 1) return GLOBE_FOV;
  const half = (GLOBE_FOV / 2) * (Math.PI / 180);
  return (2 * Math.atan(Math.tan(half) / aspect) * 180) / Math.PI;
}

export class GlobeView implements MapView {
  readonly kind = 'globe' as const;
  readonly element: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: FrameOrbitControls;
  readonly texture: THREE.CanvasTexture;
  readonly globe: GlobeScene;
  readonly settings: GlobeSettings = defaultGlobeSettings();
  private overlayCanvas: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D;
  private raycaster = new THREE.Raycaster();
  private toSphere = new THREE.Matrix4();
  private active = false;
  private frame = 0;
  /** Timestamp of the last frame drawn while animating; 0 when the loop is stopped. */
  private last = 0;
  /** Scale of the 2D overlay (marks, compass, selection): 2× at most, as it is redrawn every frame. */
  private overlayScale = 1;

  constructor(container: HTMLElement, composite: HTMLCanvasElement, private overlay: OverlayDrawer) {
    this.element = container;
    // No preserveDrawingBuffer: it costs a copy of every frame on phone GPUs, and snapshot()
    // reads the canvas right after drawing it, which works without it.
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(globePixelRatio());
    this.renderer.domElement.className = 'view-canvas';
    this.renderer.domElement.dataset.testid = 'globe-canvas';
    container.appendChild(this.renderer.domElement);

    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.className = 'view-canvas overlay';
    container.appendChild(this.overlayCanvas);
    this.overlayCtx = this.overlayCanvas.getContext('2d')!;

    this.camera = new THREE.PerspectiveCamera(GLOBE_FOV, 1, 0.05, 200);
    this.camera.position.set(0, 0, 3.6);

    this.texture = new THREE.CanvasTexture(composite);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.globe = buildGlobeScene(this.texture, this.camera);
    this.globe.apply(this.settings);

    this.controls = new FrameOrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.rotateSpeed = 0.55;
    this.controls.minDistance = 1.25;
    this.controls.maxDistance = 9;
    // Draw only when something changes (or the planet spins), not 60 times a second while idle.
    this.controls.addEventListener('start', () => {
      this.interacting = true;
      this.requestRender();
    });
    this.controls.addEventListener('end', () => {
      this.interacting = false;
      this.requestRender();
    });
    this.controls.addEventListener('change', () => this.requestRender());

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  get maxTextureSize(): number {
    return this.renderer.capabilities.maxTextureSize;
  }

  applySettings(partial: Partial<GlobeSettings>): void {
    Object.assign(this.settings, partial);
    this.globe.apply(this.settings);
    this.requestRender();
  }

  private resize(): void {
    const w = Math.max(1, this.element.clientWidth);
    const h = Math.max(1, this.element.clientHeight);
    // The screen density can change (browser zoom, another monitor).
    this.renderer.setPixelRatio(globePixelRatio());
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.overlayScale = Math.min(2, window.devicePixelRatio || 1);
    this.overlayCanvas.width = Math.round(w * this.overlayScale);
    this.overlayCanvas.height = Math.round(h * this.overlayScale);
    this.overlayCanvas.style.width = `${w}px`;
    this.overlayCanvas.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.fov = fitFov(w / h);
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  resetView(): void {
    this.camera.position.set(0, 0, 3.6);
    this.controls.target.set(0, 0, 0);
    this.globe.spinGroup.rotation.y = BASE_SPIN;
    this.controls.update();
    this.requestRender();
  }

  setActive(active: boolean): void {
    this.active = active;
    if (active) {
      this.resize();
      this.requestRender();
    } else if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.last = 0;
    }
  }

  private interacting = false;

  private loop = (time: number): void => {
    if (!this.active) {
      this.frame = 0;
      return;
    }
    // `frame` stays set until the end, so requestRender() is a no-op in here. controls.step()
    // fires 'change' whenever the camera moves: if that started a second loop, every frame of a
    // drag would add one more, and the globe would be drawn dozens of times per frame.
    // Steps measured with the frame's own timestamp, not with the moment this code happens to run:
    // every frame then turns the planet by an even amount, and the spin does not judder.
    const dt = this.last ? Math.min(0.1, Math.max(0, time - this.last) / 1000) : 0;
    this.last = time;
    if (this.settings.autoRotate) this.globe.spinGroup.rotation.y += this.settings.spinSpeed * DEG * dt;
    const moving = this.controls.step(); // true while damping is still easing the camera
    this.renderNow();
    const again = this.settings.autoRotate || moving || this.interacting;
    this.frame = again ? requestAnimationFrame(this.loop) : 0;
    if (!again) this.last = 0;
  };

  renderNow(): void {
    this.renderer.render(this.globe.scene, this.camera);
    const ctx = this.overlayCtx;
    const k = this.overlayScale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (this.settings.showNorth) this.drawNorth(ctx);
    this.overlay(ctx, this);
  }

  /** Screen direction of north (unit vector) and where the poles are, if visible. */
  northInfo(): { dir: XY | null; north: XY | null; south: XY | null } {
    const centre = this.globe.sphere.localToWorld(new THREE.Vector3(0, 0, 0)).project(this.camera);
    const poleWorld = this.globe.sphere.localToWorld(new THREE.Vector3(0, 1, 0));
    const pole = poleWorld.clone().project(this.camera);
    const dx = pole.x - centre.x;
    const dy = -(pole.y - centre.y) * (this.element.clientHeight / Math.max(1, this.element.clientWidth));
    const len = Math.hypot(dx, dy);
    return {
      dir: len < 1e-4 ? null : { x: dx / len, y: dy / len },
      north: this.uvToScreen({ u: 0.5, v: 0 }),
      south: this.uvToScreen({ u: 0.5, v: 1 }),
    };
  }

  private drawNorth(ctx: CanvasRenderingContext2D): void {
    const { dir, north, south } = this.northInfo();
    const mark = (p: XY | null, text: string, color: string) => {
      if (!p) return;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10,14,22,0.75)';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillText(text, p.x, p.y + 0.5);
    };
    ctx.save();
    mark(north, 'N', '#ff6b5f');
    mark(south, 'S', '#c9d6ea');
    // Compass in the bottom-left corner pointing to the north pole.
    const cx = 44;
    const cy = this.element.clientHeight - 44;
    const r = 28;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,14,22,0.75)';
    ctx.fill();
    ctx.strokeStyle = '#2a354c';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (dir) {
      const px = -dir.y;
      const py = dir.x;
      const w = 6;
      ctx.beginPath();
      ctx.moveTo(cx + dir.x * (r - 9), cy + dir.y * (r - 9));
      ctx.lineTo(cx + px * w, cy + py * w);
      ctx.lineTo(cx - px * w, cy - py * w);
      ctx.closePath();
      ctx.fillStyle = '#ff5a4f';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - dir.x * (r - 9), cy - dir.y * (r - 9));
      ctx.lineTo(cx + px * w, cy + py * w);
      ctx.lineTo(cx - px * w, cy - py * w);
      ctx.closePath();
      ctx.fillStyle = '#c9d6ea';
      ctx.fill();
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ff8a80';
      ctx.fillText('N', cx + dir.x * (r + 9), cy + dir.y * (r + 9));
    } else {
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ff8a80';
      ctx.fillText(north ? 'N' : 'S', cx, cy);
    }
    ctx.restore();
  }

  requestRender(): void {
    if (!this.active || this.frame) return;
    this.frame = requestAnimationFrame(this.loop);
  }

  textureChanged(): void {
    this.texture.needsUpdate = true;
    this.requestRender();
  }

  setNavigationEnabled(enabled: boolean): void {
    this.controls.enabled = enabled;
  }

  screenToUV(x: number, y: number): UV | null {
    const w = this.element.clientWidth;
    const h = this.element.clientHeight;
    const ndc = new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    // Runs on every pointer move: an exact unit sphere instead of testing the mesh's ~24,000
    // triangles, which took milliseconds on a phone.
    const sphere = this.globe.sphere;
    sphere.updateWorldMatrix(true, false);
    const ray = this.raycaster.ray.clone().applyMatrix4(this.toSphere.copy(sphere.matrixWorld).invert());
    const hit = ray.intersectSphere(UNIT_SPHERE, new THREE.Vector3());
    return hit ? sphereToUV(hit.x, hit.y, hit.z) : null;
  }

  copies(): number[] {
    return [0];
  }

  focus(b: Bounds): void {
    const cu = (b.u0 + b.u1) / 2;
    const cv = (b.v0 + b.v1) / 2;
    const s = uvToSphere({ u: cu, v: cv });
    this.globe.sphere.updateWorldMatrix(true, false);
    const dir = this.globe.sphere.localToWorld(new THREE.Vector3(s.x, s.y, s.z)).normalize();
    // Its size as an angle on the planet; closer for small things, never past the usual view.
    const lat = (0.5 - cv) * Math.PI;
    const angle = Math.max((b.u1 - b.u0) * 2 * Math.PI * Math.cos(lat), (b.v1 - b.v0) * Math.PI, 0.6);
    const dist = Math.min(3.6, Math.max(this.controls.minDistance + 0.1, 1 + angle * 2.2));
    this.camera.position.copy(dir.multiplyScalar(dist));
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.requestRender();
  }

  uvToScreen(p: UV): XY | null {
    const s = uvToSphere(p);
    this.globe.sphere.updateWorldMatrix(true, false);
    const world = this.globe.sphere.localToWorld(new THREE.Vector3(s.x, s.y, s.z));
    const toCam = this.camera.position.clone().sub(world);
    // world is also the outward normal (unit sphere at the origin).
    if (world.dot(toCam) <= 0) return null;
    const ndc = world.clone().project(this.camera);
    return {
      x: ((ndc.x + 1) / 2) * this.element.clientWidth,
      y: ((1 - ndc.y) / 2) * this.element.clientHeight,
    };
  }

  /** PNG data URL of the current globe view. */
  snapshot(): string {
    this.renderer.render(this.globe.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }
}
