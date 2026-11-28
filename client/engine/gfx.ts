import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import type { Palette } from "../../shared/world";

// The renderer, the light and the camera. Two quality levels: phones and
// tablets get no bloom and fewer pixels, because a smooth game matters more
// to a nine-year-old than a glow.

/** Palette colors are written the way a person picks them (sRGB); the renderer works in linear light. */
export const rgb = (c: [number, number, number]) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);

export class Gfx {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(46, 1, 0.5, 1200);
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.2);
  readonly hemi = new THREE.HemisphereLight(0xbfd8ff, 0x6b7a4a, 0.95);
  readonly high: boolean;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  readonly sunDir = new THREE.Vector3(-0.55, 0.78, 0.42).normalize();

  constructor(readonly canvas: HTMLCanvasElement) {
    const coarse = matchMedia("(pointer: coarse)").matches;
    const saved = localStorage.getItem("wesley.quality");
    this.high = saved ? saved === "high" : !coarse && (navigator.hardwareConcurrency ?? 4) >= 6;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.high ? 2 : 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.high ? 2048 : 1024, this.high ? 2048 : 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -38;
    sc.right = 38;
    sc.top = 38;
    sc.bottom = -38;
    sc.near = 1;
    sc.far = 160;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target, this.hemi);

    if (this.high) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      const target = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 4, type: THREE.HalfFloatType });
      this.composer = new EffectComposer(this.renderer, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.22, 0.6, 1.15);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    addEventListener("resize", () => this.resize());
    this.resize();
  }

  setPalette(p: Palette): void {
    const horizon = rgb(p.skyHorizon);
    this.scene.fog = new THREE.Fog(horizon, 110, 430);
    this.scene.background = horizon;
    this.sun.color.copy(rgb(p.sun));
    this.hemi.color.copy(rgb(p.skyTop)).lerp(new THREE.Color(1, 1, 1), 0.55);
    this.hemi.groundColor.copy(rgb(p.grass)).multiplyScalar(0.55);
  }

  /** Keep the shadow box around the player, so shadows stay sharp wherever they walk. */
  follow(x: number, y: number, z: number): void {
    this.sun.target.position.set(x, y, z);
    this.sun.position.set(x + this.sunDir.x * 80, y + this.sunDir.y * 80, z + this.sunDir.z * 80);
  }

  resize(): void {
    const w = innerWidth;
    const h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // On a tall phone, widen the view so the world is not a keyhole.
    this.camera.fov = w < h ? 60 : 46;
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
  }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}

/** Text painted on a canvas, for numbers on stones, names over heads and signs. */
export function textTexture(text: string, opts: { color?: string; bg?: string; size?: number; pad?: number; stroke?: string; round?: number } = {}): { tex: THREE.CanvasTexture; aspect: number } {
  const size = opts.size ?? 64;
  const pad = opts.pad ?? size * 0.35;
  const font = `800 ${size}px ui-rounded, "SF Pro Rounded", "Trebuchet MS", system-ui, sans-serif`;
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  g.font = font;
  const lines = text.split("\n");
  const w = Math.max(...lines.map((l) => g.measureText(l).width));
  c.width = Math.ceil(w + pad * 2);
  c.height = Math.ceil(size * 1.25 * lines.length + pad * 2);
  g.font = font;
  g.textAlign = "center";
  g.textBaseline = "middle";
  if (opts.bg) {
    g.fillStyle = opts.bg;
    const r = opts.round ?? size * 0.4;
    g.beginPath();
    g.roundRect(0, 0, c.width, c.height, r);
    g.fill();
  }
  lines.forEach((l, i) => {
    const y = pad + size * 1.25 * (i + 0.5);
    if (opts.stroke) {
      g.lineWidth = size * 0.16;
      g.lineJoin = "round";
      g.strokeStyle = opts.stroke;
      g.strokeText(l, c.width / 2, y);
    }
    g.fillStyle = opts.color ?? "#fff";
    g.fillText(l, c.width / 2, y);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: c.width / c.height };
}

/** A label that always faces the camera. `height` is in world units. */
export function makeSprite(text: string, height: number, opts: Parameters<typeof textTexture>[1] = {}): THREE.Sprite {
  const { tex, aspect } = textTexture(text, opts);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }));
  s.scale.set(height * aspect, height, 1);
  s.userData.text = text;
  return s;
}

export function setSprite(s: THREE.Sprite, text: string, height: number, opts: Parameters<typeof textTexture>[1] = {}): void {
  if (s.userData.text === text) return;
  s.material.map?.dispose();
  const { tex, aspect } = textTexture(text, opts);
  s.material.map = tex;
  s.material.needsUpdate = true;
  s.scale.set(height * aspect, height, 1);
  s.userData.text = text;
}

/** Text lying flat on the ground, readable from the south, where the camera stands. */
export function makeFloorText(text: string, height: number, opts: Parameters<typeof textTexture>[1] = {}): THREE.Mesh {
  const { tex, aspect } = textTexture(text, opts);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(height * aspect, height),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function disposeTree(o: THREE.Object3D): void {
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    m.geometry?.dispose?.();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      (mat as THREE.MeshBasicMaterial).map?.dispose?.();
      mat.dispose?.();
    }
  });
  o.removeFromParent();
}
