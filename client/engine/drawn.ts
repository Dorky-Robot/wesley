import * as THREE from "three";
import { heightAt, siteAt, FLOOR, type WorldDef } from "../../shared/world";
import { ISO } from "./gfx";

// The Deep, redrawn. (Felix, 2026-11-29: "let's go back to the /rustwater/drawn concept. but port
// the style of it to the existing game dungeoun structure. maybe thats the way to go since we can
// give people poweru ups that 'redraws' the scene and what not. as you master more and more it
// becomes more powerful".)
//
// How the world is drawn is something he earns. It begins as a pencil sketch on paper, and each
// redraw he wins draws it again, better: inked, then painted, then grown over with brush-stroke
// leaves, then lit. A redraw sweeps out from where he stands as a ring, so he sees the old world
// become the new one.

export const REDRAWS = [
  { name: "Pencil", says: "The world is a sketch. Fight on, and you will draw it better." },
  { name: "Ink", says: "A new redraw: Ink! Every edge is drawn in bold." },
  { name: "Paint", says: "A new redraw: Paint! Colour floods back into the world." },
  { name: "Leaves", says: "A new redraw: Leaves! The Deep grows over in brush strokes." },
  { name: "Glow", says: "A new redraw: Glow! Every light in the Deep blooms." },
] as const;

/** What each redraw asks of the last pass: how strong the line, how much colour, how much brush, how much glow. */
const LOOKS: [number, number, number, number][] = [
  [1.0, 0.0, 0.0, 0.0],
  [1.0, 0.24, 0.0, 0.0],
  [0.8, 1.0, 1.0, 0.0],
  [0.7, 1.0, 1.0, 0.1],
  [0.6, 1.0, 1.0, 0.45],
];
export const lookOf = (tier: number): THREE.Vector4 => new THREE.Vector4(...LOOKS[Math.max(0, Math.min(LOOKS.length - 1, tier))]!);

/** The last pass over every frame: it turns what was drawn into a drawing. `reach` is how big a brush dab is, in dots. */
export function drawnShader(reach: number): THREE.ShaderMaterialParameters {
  return {
    // BRUSH is whether the brush is in use at all. A graphics chip may run both sides of an "if", so a brush
    // that is merely skipped is still paid for on every dot: four patches of the picture read for nothing.
    // (On 11-29 that loaded mac2019 enough to fail six steps of the ship's proof.) gfx.ts sets it with the redraw.
    defines: { REACH: reach, BRUSH: 0 },
    uniforms: {
      tDiffuse: { value: null },
      px: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
      size: { value: 1.0 }, // how big a dot of the drawing is, in dots of the screen
      time: { value: 0 },
      was: { value: lookOf(0) }, // the look before the last redraw
      now: { value: lookOf(0) }, // and after it
      sweep: { value: 2.0 }, // how far the ring of the redraw has got, in screen heights from the middle
    },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform vec2 px; uniform float size; uniform float time; uniform vec4 was; uniform vec4 now; uniform float sweep;
      varying vec2 vUv;
      vec2 at;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float wave(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      vec3 see(vec2 o) { return min(texture2D(tDiffuse, at + o * px * size).rgb, vec3(6.0)); }
      float tone(vec3 c) { float l = dot(c, vec3(0.3, 0.55, 0.15)); return l / (0.35 + l); }   // how light a thing looks, from 0 to 1
      void patch_(vec2 dir, out vec3 mean, out float spread) {
        vec3 sum = vec3(0.0), sq = vec3(0.0);
        for (int i = 0; i <= REACH; i++) for (int j = 0; j <= REACH; j++) { vec3 c = see(vec2(float(i), float(j)) * dir); sum += c; sq += c * c; }
        float n = float((REACH + 1) * (REACH + 1));
        mean = sum / n; vec3 v = abs(sq / n - mean * mean); spread = v.r + v.g + v.b;
      }
      void main() {
        // which look this dot is in: the new one inside the ring of the redraw, the old one outside it
        vec2 q = (vUv - 0.5) * vec2(px.y / px.x, 1.0);
        float edge = sweep - length(q) + (wave(vUv * 9.0) - 0.5) * 0.12;
        vec4 look = mix(was, now, smoothstep(0.0, 0.05, edge));
        float ring = smoothstep(0.07, 0.0, abs(edge)) * step(sweep, 1.6);
        // every line is bent a little, slowly, as a line drawn by hand is
        vec2 grid = vUv * vec2(px.y / px.x, 1.0) * 7.0;
        at = vUv + (vec2(wave(grid + time * 0.11), wave(grid + 31.7 - time * 0.09)) - 0.5) * px * size * 3.0;
        vec3 plain = see(vec2(0.0));
        // the brush: of four patches beside this dot, the evenest counts for most
        vec3 c = plain;
        #if BRUSH
        {
          vec3 m; float s; vec3 sum = vec3(0.0); float all = 0.0;
          for (int k = 0; k < 4; k++) {
            patch_(vec2(k == 0 || k == 2 ? -1.0 : 1.0, k < 2 ? -1.0 : 1.0), m, s);
            float w = 1.0 / (1e-4 + s * s * 4.0e3 + s);
            sum += m * w; all += w;
          }
          c = mix(plain, sum / all, look.z);
        }
        #endif
        // the pen: a line wherever light and dark meet
        // (four looks about this dot, not eight: the line is as good and costs half)
        float gx = tone(see(vec2(1.0, 0.0))) - tone(see(vec2(-1.0, 0.0))), gy = tone(see(vec2(0.0, 1.0))) - tone(see(vec2(0.0, -1.0)));
        float line = smoothstep(0.035, 0.13, length(vec2(gx, gy)));
        // the sketch: paper, shaded with pencil where the world is dark, and hatched where it is darkest
        float t = tone(plain);
        vec3 paper = vec3(0.80, 0.76, 0.66) * (0.93 + 0.07 * hash(floor(vUv / px / 2.0)));
        float hatch = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / (7.0 * size)));
        float cross_ = step(0.5, fract((gl_FragCoord.x - gl_FragCoord.y) / (7.0 * size)));
        // (dark enough to play in: he, the monsters and the walls must stand out from the paper)
        float shade = mix(0.2, 1.0, smoothstep(0.03, 0.62, t));
        shade *= mix(1.0, 0.72, (1.0 - hatch) * smoothstep(0.42, 0.15, t));
        shade *= mix(1.0, 0.72, (1.0 - cross_) * smoothstep(0.2, 0.05, t));
        vec3 sketch = paper * shade;
        // colour: none in pencil, a wash of it in ink, all of it in paint, and richer than life from there
        float lum = dot(c, vec3(0.3, 0.55, 0.15));
        // (painted, the Deep is lifted out of its night a little: a picture book is never as dark as a cellar)
        vec3 full = mix(vec3(lum), c, 1.25) * (1.0 + 0.35 * look.w);
        full = full * 1.25 + vec3(0.012, 0.012, 0.02);
        vec3 col = mix(sketch, mix(sketch * (0.55 + 1.6 * c / (0.25 + lum)), full, smoothstep(0.3, 1.0, look.y)), smoothstep(0.0, 0.3, look.y));
        col = mix(col, col * vec3(0.13, 0.09, 0.08), line * look.x);
        col += vec3(1.0, 0.9, 0.6) * ring * 0.9;           // the ring of the redraw itself, bright as wet paint
        col *= 0.97 + 0.06 * hash(floor(vUv / px / 2.0) + 7.0);
        gl_FragColor = vec4(max(col, 0.0), 1.0);
      }`,
  };
}

// ---- brush strokes on the floor: what the Leaves redraw grows ----
const brush = (() => {
  let made: THREE.CanvasTexture | null = null;
  return (): THREE.CanvasTexture => {
    if (made) return made;
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 128;
    const g = c.getContext("2d")!;
    let r = 7;
    const rnd = (): number => (r = (r * 9301 + 49297) % 233280) / 233280;
    // left half: one dab of a loaded brush; right half: a tuft of grass
    for (let k = 0; k < 13; k++) {
      const off = (k / 12 - 0.5) * 70, tone = 190 + Math.floor(rnd() * 65);
      g.strokeStyle = `rgb(${tone},${tone},${tone})`;
      g.lineWidth = 9;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(14 + rnd() * 12, 64 + off * 0.9);
      g.quadraticCurveTo(64, 64 + off + 8, 114 - rnd() * 12, 64 + off * 0.9);
      g.stroke();
    }
    for (let k = 0; k < 8; k++) {
      const tone = 190 + Math.floor(rnd() * 65);
      g.strokeStyle = `rgb(${tone},${tone},${tone})`;
      g.lineWidth = 7;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(192 + (k - 3.5) * 6, 126);
      g.quadraticCurveTo(192 + (k - 3.5) * 11, 70, 192 + (k - 3.5) * 15 + (rnd() - 0.5) * 10, 8 + rnd() * 40);
      g.stroke();
    }
    made = new THREE.CanvasTexture(c);
    made.colorSpace = THREE.SRGBColorSpace;
    return made;
  };
})();

/** Leaves lying on the floor of a level and tufts standing on it, each one stroke of one colour. Hidden until the Leaves redraw. */
export function buildStrokes(world: WorldDef): THREE.Group {
  const group = new THREE.Group();
  group.visible = false;
  let seed = world.seed * 31 + world.realm * 7 + 3;
  const rnd = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const trim = new THREE.Color(...world.palette.trim), flame = new THREE.Color(...world.palette.flame);
  const tints = [new THREE.Color(0.95, 0.72, 0.22), new THREE.Color(0.9, 0.48, 0.16), new THREE.Color(0.62, 0.72, 0.3), flame.clone().lerp(new THREE.Color(1, 0.9, 0.4), 0.4), trim.clone().lerp(new THREE.Color(0.6, 0.8, 0.4), 0.5)];
  const spots: { x: number; z: number; tuft: boolean }[] = [];
  const half = world.size / 2;
  for (let tries = 0; spots.length < 2600 && tries < 40000; tries++) {
    const x = (rnd() - 0.5) * world.size, z = (rnd() - 0.5) * world.size;
    if (Math.abs(x) > half - 1 || Math.abs(z) > half - 1 || heightAt(world, x, z) <= 0) continue;
    if (siteAt(world, x, z, 1)) continue; // a lock's own ground is kept clear: what he works there must be plain to see
    // they gather: thick in some patches of a room and bare in others, as leaves blow into corners
    if (Math.sin(x * 0.21 + 1.3) * Math.sin(z * 0.17 + 0.4) + rnd() * 0.5 < 0.25) continue;
    spots.push({ x, z, tuft: rnd() < 0.3 });
  }
  const make = (tuft: boolean): void => {
    const list = spots.filter((s) => s.tuft === tuft);
    const shape = new THREE.PlaneGeometry(1, 1);
    const uv = shape.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + (tuft ? 0.5 : 0)); // each kind has its half of the sheet
    if (tuft) shape.translate(0, 0.5, 0);
    else shape.rotateX(-Math.PI / 2);
    const paint = new THREE.MeshStandardMaterial({ map: brush(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, metalness: 0 });
    const many = new THREE.InstancedMesh(shape, paint, list.length);
    const m = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    list.forEach((s, i) => {
      const big = tuft ? 0.6 + rnd() * 0.6 : 0.45 + rnd() * 0.5;
      turn.setFromAxisAngle(up, tuft ? ISO.yaw + (rnd() - 0.5) * 0.5 : rnd() * Math.PI * 2); // a tuft faces the eye; a fallen leaf lies any way
      m.compose(new THREE.Vector3(s.x, FLOOR + 0.03 + rnd() * 0.03, s.z), turn, new THREE.Vector3(big, tuft ? big * (0.8 + rnd() * 0.6) : 1, tuft ? 1 : big * 0.45));
      many.setMatrixAt(i, m);
      many.setColorAt(i, tints[Math.floor(rnd() * tints.length)]!.clone().multiplyScalar(0.4 + rnd() * 0.3));
    });
    many.receiveShadow = true;
    many.frustumCulled = false;
    group.add(many);
  };
  make(false);
  make(true);
  return group;
}
