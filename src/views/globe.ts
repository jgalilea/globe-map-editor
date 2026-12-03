import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { UV, XY } from '../geo';
import { DEG, sphereToUV, uvToSphere } from '../geo';
import type { MapView, OverlayDrawer } from './types';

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
  };
}

/** Initial spin so that longitude 0 (map centre) faces the camera. */
export const BASE_SPIN = -Math.PI / 2;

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
      camera.remove(sun);
    },
  };
}

export class GlobeView implements MapView {
  readonly kind = 'globe' as const;
  readonly element: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly texture: THREE.CanvasTexture;
  readonly globe: GlobeScene;
  readonly settings: GlobeSettings = defaultGlobeSettings();
  private overlayCanvas: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D;
  private raycaster = new THREE.Raycaster();
  private active = false;
  private frame = 0;
  private last = 0;

  constructor(container: HTMLElement, composite: HTMLCanvasElement, private overlay: OverlayDrawer) {
    this.element = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.domElement.className = 'view-canvas';
    this.renderer.domElement.dataset.testid = 'globe-canvas';
    container.appendChild(this.renderer.domElement);

    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.className = 'view-canvas overlay';
    container.appendChild(this.overlayCanvas);
    this.overlayCtx = this.overlayCanvas.getContext('2d')!;

    this.camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
    this.camera.position.set(0, 0, 3.6);

    this.texture = new THREE.CanvasTexture(composite);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.globe = buildGlobeScene(this.texture, this.camera);
    this.globe.apply(this.settings);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.rotateSpeed = 0.55;
    this.controls.minDistance = 1.25;
    this.controls.maxDistance = 9;

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  get maxTextureSize(): number {
    return this.renderer.capabilities.maxTextureSize;
  }

  applySettings(partial: Partial<GlobeSettings>): void {
    Object.assign(this.settings, partial);
    this.globe.apply(this.settings);
  }

  private resize(): void {
    const w = Math.max(1, this.element.clientWidth);
    const h = Math.max(1, this.element.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const dpr = window.devicePixelRatio || 1;
    this.overlayCanvas.width = Math.round(w * dpr);
    this.overlayCanvas.height = Math.round(h * dpr);
    this.overlayCanvas.style.width = `${w}px`;
    this.overlayCanvas.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  resetView(): void {
    this.camera.position.set(0, 0, 3.6);
    this.controls.target.set(0, 0, 0);
    this.globe.spinGroup.rotation.y = BASE_SPIN;
    this.controls.update();
  }

  setActive(active: boolean): void {
    this.active = active;
    if (active) {
      this.resize();
      this.last = performance.now();
      this.loop();
    } else if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  private loop = (): void => {
    if (!this.active) return;
    this.frame = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.settings.autoRotate) this.globe.spinGroup.rotation.y += this.settings.spinSpeed * DEG * dt;
    this.controls.update();
    this.renderNow();
  };

  renderNow(): void {
    this.renderer.render(this.globe.scene, this.camera);
    const ctx = this.overlayCtx;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.overlay(ctx, this);
  }

  requestRender(): void {
    if (this.active && !this.frame) this.loop();
  }

  textureChanged(): void {
    this.texture.needsUpdate = true;
  }

  setNavigationEnabled(enabled: boolean): void {
    this.controls.enabled = enabled;
  }

  screenToUV(x: number, y: number): UV | null {
    const w = this.element.clientWidth;
    const h = this.element.clientHeight;
    const ndc = new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.globe.sphere, false)[0];
    if (!hit) return null;
    const local = this.globe.sphere.worldToLocal(hit.point.clone());
    return sphereToUV(local.x, local.y, local.z);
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
