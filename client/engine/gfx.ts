import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import type { Palette } from "../../shared/world";

// How the game looks (Felix, 2026-11-28: "the graphics is too crappy", with
// a reference he liked). The whole look comes from a few decisions made here:
//
//   - an isometric camera, so the world reads like a diorama
//   - the 3D scene drawn small and shown big with hard pixels: pixel art in 3D
//   - night: a cool moon, and warm lights that matter (his lantern, fires, crystals)
//   - glow on everything bright, a tilt-shift blur toward the screen's edges, grain
//   - the Hush: a gray mist that drains color from the world, and lifts
//     wherever he has put things right
//
// Words in the world (numbers on stones, names) are drawn on a second, sharp
// canvas on top, because a child has to be able to read them.

/** Palette colors are written the way a person picks them (sRGB); the renderer works in linear light. */
export const rgb = (c: [number, number, number]) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);

export const ISO = { yaw: Math.PI / 4, pitch: 0.66 }; // camera sits to the south-east, looking down
const S = Math.SQRT1_2;
/** On the ground: which way is "right" and "up" on the screen. */
export const SCREEN_RIGHT = { x: S, z: -S };
export const SCREEN_UP = { x: -S, z: -S };

export interface Glow { x: number; y: number; z: number; color: number; power: number; reach: number }
export interface Clearing { x: number; z: number; r: number; k: number }
interface Label { text: string; x: number; y: number; z: number; size: number; color: string; bg: string | null; alpha: number }

const MAX_CLEAR = 12;
const POOL = 5;

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uOrigin: { value: new THREE.Vector2() },
    uRight: { value: new THREE.Vector2() },
    uUp: { value: new THREE.Vector2() },
    uClear: { value: Array.from({ length: MAX_CLEAR }, () => new THREE.Vector4()) },
    uHush: { value: new THREE.Color(0.2, 0.23, 0.32) },
    uFlash: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uRes;
    uniform vec2 uOrigin; uniform vec2 uRight; uniform vec2 uUp;
    uniform vec4 uClear[${MAX_CLEAR}]; uniform vec3 uHush; uniform float uFlash;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    void main(){
      // tilt-shift: sharp across the middle, soft toward the top and bottom
      float away = abs(vUv.y - 0.5);
      float blur = smoothstep(0.24, 0.5, away) * 2.6;
      vec2 px = blur / uRes;
      vec3 col = texture2D(tDiffuse, vUv).rgb * 0.28;
      col += texture2D(tDiffuse, vUv + vec2( px.x, 0.0)).rgb * 0.12;
      col += texture2D(tDiffuse, vUv + vec2(-px.x, 0.0)).rgb * 0.12;
      col += texture2D(tDiffuse, vUv + vec2(0.0,  px.y)).rgb * 0.12;
      col += texture2D(tDiffuse, vUv + vec2(0.0, -px.y)).rgb * 0.12;
      col += texture2D(tDiffuse, vUv + px * 0.7).rgb * 0.06;
      col += texture2D(tDiffuse, vUv - px * 0.7).rgb * 0.06;
      col += texture2D(tDiffuse, vUv + vec2(px.x, -px.y) * 0.7).rgb * 0.06;
      col += texture2D(tDiffuse, vUv + vec2(-px.x, px.y) * 0.7).rgb * 0.06;

      // where on the ground is this pixel? (the camera has no perspective, so this is a straight line)
      vec2 w = uOrigin + (vUv.x - 0.5) * uRight + (vUv.y - 0.5) * uUp;
      float clear = 0.0;
      for (int i = 0; i < ${MAX_CLEAR}; i++) {
        vec4 c = uClear[i];
        float wob = noise(w * 0.25 + uTime * 0.15) * 2.5;
        clear = max(clear, c.w * (1.0 - smoothstep(c.z * 0.62, c.z, distance(w, c.xy) + wob)));
      }
      // the Hush: no color, less light, and a slow mist
      float lum = dot(col, vec3(0.3, 0.55, 0.15));
      float mist = noise(w * 0.07 + vec2(uTime * 0.05, -uTime * 0.03)) * 0.6 + noise(w * 0.19 - uTime * 0.07) * 0.4;
      vec3 hushed = mix(vec3(lum) * uHush * 4.2 + uHush * 0.05, uHush * 0.5, mist * 0.22);
      col = mix(hushed, col * 1.12, clear);

      // a little warmth in the lights, a little blue in the dark
      col = mix(col, col * vec3(1.06, 1.0, 0.92), smoothstep(0.25, 1.0, lum));
      col = mix(col, col * vec3(0.9, 0.96, 1.12), 1.0 - smoothstep(0.0, 0.25, lum));
      float vig = smoothstep(1.05, 0.35, length((vUv - 0.5) * vec2(1.15, 1.0)));
      col *= mix(0.55, 1.0, vig);
      col += (hash(vUv * uRes + fract(uTime) * 91.0) - 0.5) * 0.012;
      col = mix(col, vec3(1.0), uFlash);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export class Gfx {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 1, 400);
  readonly moon = new THREE.DirectionalLight(0x9db8ff, 1.3);
  readonly hemi = new THREE.HemisphereLight(0x8fa6e8, 0x2a3350, 0.8);
  readonly high: boolean;
  /** how many world units fit down the screen */
  viewHeight = 26;
  flash = 0;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private final: ShaderPass;
  private pool: THREE.PointLight[] = [];
  private glows: Glow[] = [];
  private clearings: Clearing[] = [];
  private labels: Label[] = [];
  private pen: CanvasRenderingContext2D;
  private overlay: HTMLCanvasElement;
  private pixelH: number;
  private target = new THREE.Vector3();
  private shake = 0;
  readonly moonDir = new THREE.Vector3(-0.5, 0.8, 0.35).normalize();

  constructor(readonly canvas: HTMLCanvasElement) {
    const coarse = matchMedia("(pointer: coarse)").matches;
    const saved = localStorage.getItem("wesley.quality");
    this.high = saved ? saved === "high" : !coarse;
    this.pixelH = this.high ? 400 : 320;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    canvas.style.imageRendering = "pixelated";

    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(1024, 1024);
    const sc = this.moon.shadow.camera;
    sc.left = -34;
    sc.right = 34;
    sc.top = 34;
    sc.bottom = -34;
    sc.near = 1;
    sc.far = 180;
    this.moon.shadow.bias = -0.001;
    this.moon.shadow.normalBias = 0.06;
    this.scene.add(this.moon, this.moon.target, this.hemi);
    // A fixed handful of point lights, moved each frame to whatever glows nearest:
    // changing how many lights exist would rebuild every shader.
    for (let i = 0; i < POOL; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 1.3);
      this.pool.push(l);
      this.scene.add(l);
    }

    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.6, 0.5, 0.9);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.final);
    this.composer.addPass(new OutputPass());

    this.overlay = document.getElementById("labels") as HTMLCanvasElement;
    this.pen = this.overlay.getContext("2d")!;
    addEventListener("resize", () => this.resize());
    this.resize();
  }

  setPalette(p: Palette): void {
    this.scene.background = rgb(p.dark);
    this.scene.fog = null;
    this.hemi.color.copy(rgb(p.trim)).lerp(new THREE.Color(0.55, 0.62, 0.9), 0.6);
    this.hemi.groundColor.copy(rgb(p.floor)).multiplyScalar(0.25);
    (this.final.uniforms.uHush!.value as THREE.Color).copy(rgb(p.hush));
  }

  resize(): void {
    const w = innerWidth;
    const h = innerHeight;
    const tall = h > w;
    const ph = Math.round(this.pixelH * (tall ? 1.35 : 1));
    const pw = Math.max(2, Math.round((ph * w) / h));
    this.renderer.setSize(pw, ph, false);
    this.composer.setSize(pw, ph);
    (this.final.uniforms.uRes!.value as THREE.Vector2).set(pw, ph);
    const dpr = Math.min(devicePixelRatio, 2);
    this.overlay.width = Math.round(w * dpr);
    this.overlay.height = Math.round(h * dpr);
  }

  /** Look at a point on the ground, showing `viewHeight` units top to bottom. */
  look(x: number, y: number, z: number, viewHeight: number, dt: number): void {
    this.viewHeight += (viewHeight - this.viewHeight) * Math.min(1, dt * 3);
    if (this.target.lengthSq() === 0) this.target.set(x, y, z);
    this.target.lerp(new THREE.Vector3(x, y, z), 1 - Math.exp(-dt * 6));
    this.shake = Math.max(0, this.shake - dt * 3.2);
    const jx = (Math.random() - 0.5) * this.shake;
    const jy = (Math.random() - 0.5) * this.shake;
    const aspect = innerWidth / innerHeight;
    const half = this.viewHeight / 2;
    this.camera.top = half;
    this.camera.bottom = -half;
    this.camera.left = -half * aspect;
    this.camera.right = half * aspect;
    this.camera.updateProjectionMatrix();
    const d = 120;
    const ch = Math.cos(ISO.pitch) * d;
    this.camera.position.set(this.target.x + Math.sin(ISO.yaw) * ch + jx, this.target.y + Math.sin(ISO.pitch) * d + jy, this.target.z + Math.cos(ISO.yaw) * ch + jx);
    this.camera.lookAt(this.target.x + jx, this.target.y + jy, this.target.z + jx);
    this.moon.target.position.copy(this.target);
    this.moon.position.copy(this.target).addScaledVector(this.moonDir, 90);
    // what the last pass needs to find the ground under each pixel
    const u = this.final.uniforms;
    (u.uOrigin!.value as THREE.Vector2).set(this.target.x, this.target.z);
    (u.uRight!.value as THREE.Vector2).set(SCREEN_RIGHT.x, SCREEN_RIGHT.z).multiplyScalar(this.viewHeight * aspect);
    (u.uUp!.value as THREE.Vector2).set(SCREEN_UP.x, SCREEN_UP.z).multiplyScalar(this.viewHeight / Math.sin(ISO.pitch));
  }

  /** Jolt the camera: a hit landed, something big happened. */
  jolt(amount: number): void {
    this.shake = Math.min(1.6, Math.max(this.shake, amount));
  }

  snapTo(x: number, y: number, z: number): void {
    this.target.set(x, y, z);
  }

  // ---- things said once a frame ----

  glow(g: Glow): void {
    this.glows.push(g);
  }
  clearing(c: Clearing): void {
    this.clearings.push(c);
  }
  private frames = 0;
  private covered: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
    label(text: string, x: number, y: number, z: number, opts: { size?: number; color?: string; bg?: string | null; alpha?: number } = {}): void {
    this.labels.push({ text, x, y, z, size: opts.size ?? 1, color: opts.color ?? "#fff", bg: opts.bg === undefined ? null : opts.bg, alpha: opts.alpha ?? 1 });
  }

  /** Where a world point lands on the screen, in CSS pixels. */
  toScreen(x: number, y: number, z: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  }

  render(t: number, dt: number): void {
    // the brightest, nearest glows get the real lights
    const c = this.target;
    this.glows.sort((a, b) => b.power / (1 + Math.hypot(b.x - c.x, b.z - c.z)) - a.power / (1 + Math.hypot(a.x - c.x, a.z - c.z)));
    this.pool.forEach((l, i) => {
      const g = this.glows[i];
      if (!g) return void (l.intensity = 0);
      l.position.set(g.x, g.y, g.z);
      l.color.setHex(g.color);
      l.intensity = g.power;
      l.distance = g.reach;
    });
    this.glows.length = 0;

    const slots = this.final.uniforms.uClear!.value as THREE.Vector4[];
    this.clearings.sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - a.r - (Math.hypot(b.x - c.x, b.z - c.z) - b.r));
    slots.forEach((s, i) => {
      const z = this.clearings[i];
      if (z) s.set(z.x, z.z, z.r, z.k);
      else s.set(0, 0, 0, 0);
    });
    this.clearings.length = 0;
    this.final.uniforms.uTime!.value = t;
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.final.uniforms.uFlash!.value = this.flash * 0.7;
    this.composer.render();
    this.drawLabels();
  }

  private drawLabels(): void {
    const g = this.pen;
    const W = this.overlay.width;
    const H = this.overlay.height;
    g.clearRect(0, 0, W, H);
    const perUnit = H / this.viewHeight;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    const v = new THREE.Vector3();
    // Words in the world must not be written across the hearts, the coins or the map: on a phone held
    // upright those cover much of the top, and a price tag over the coin count reads as neither.
    if (this.frames++ % 20 === 0) {
      const k = W / innerWidth;
      this.covered = ["stats", "topright"].map((id) => {
        const r = document.getElementById(id)?.getBoundingClientRect();
        return r && r.width ? { x0: (r.left - 8) * k, x1: (r.right + 8) * k, y0: (r.top - 8) * k, y1: (r.bottom + 8) * k } : null;
      }).filter((r) => r !== null);
    }
    for (const l of this.labels) {
      v.set(l.x, l.y, l.z).project(this.camera);
      if (v.x < -1.2 || v.x > 1.2 || v.y < -1.2 || v.y > 1.2) continue;
      const sx = (v.x * 0.5 + 0.5) * W;
      const sy = (-v.y * 0.5 + 0.5) * H;
      const px = Math.max(11, l.size * perUnit);
      g.globalAlpha = this.covered.some((r) => sx > r.x0 && sx < r.x1 && sy > r.y0 && sy < r.y1) ? l.alpha * 0.1 : l.alpha;
      g.font = `800 ${px}px ui-rounded, "SF Pro Rounded", "Trebuchet MS", system-ui, sans-serif`;
      const lines = l.text.split("\n");
      if (l.bg) {
        const w = Math.max(...lines.map((s) => g.measureText(s).width)) + px * 0.9;
        const h = px * 1.25 * lines.length + px * 0.45;
        g.fillStyle = l.bg;
        g.beginPath();
        g.roundRect(sx - w / 2, sy - h / 2, w, h, px * 0.35);
        g.fill();
        g.lineWidth = Math.max(1.5, px * 0.07);
        g.strokeStyle = "rgba(255,190,110,0.55)";
        g.stroke();
      }
      lines.forEach((s, i) => {
        const y = sy + (i - (lines.length - 1) / 2) * px * 1.25;
        if (!l.bg) {
          g.lineWidth = px * 0.24;
          g.strokeStyle = "rgba(6,8,18,0.9)";
          g.strokeText(s, sx, y);
        }
        g.fillStyle = l.color;
        g.fillText(s, sx, y);
      });
    }
    g.globalAlpha = 1;
    this.labels.length = 0;
  }
}

/** A small repeating texture with hard pixels, drawn in code: stone, planks, grit. */
export function pixelTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat = 1): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  draw(g, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

/** Speckle a canvas: every pixel nudged lighter or darker, the way hand-placed pixels look. */
export function grit(g: CanvasRenderingContext2D, s: number, amount: number, seed = 1): void {
  const img = g.getImageData(0, 0, s, s);
  let r = seed * 9301 + 49297;
  for (let i = 0; i < img.data.length; i += 4) {
    r = (r * 9301 + 49297) % 233280;
    const k = 1 + (r / 233280 - 0.5) * amount;
    img.data[i] = Math.min(255, img.data[i]! * k);
    img.data[i + 1] = Math.min(255, img.data[i + 1]! * k);
    img.data[i + 2] = Math.min(255, img.data[i + 2]! * k);
  }
  g.putImageData(img, 0, 0);
}

export function disposeTree(o: THREE.Object3D): void {
  o.traverse((n) => {
    const m = n as THREE.Mesh;
    m.geometry?.dispose?.();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) mat.dispose?.();
  });
  o.removeFromParent();
}
