import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { paintShader } from "../paint";

// The road out of Rustwater, as an illustration that can be walked through.
//
// Felix, 2026-11-29, with three frames of a painted autumn wood and the game they came from: "i really
// wnat it to look like an illustration. is blender the wrong tool? should we render everythign in
// something like like three.js?" This is the answer made as a picture. Nothing here was modelled
// anywhere else and nothing is lit the way a real thing is lit. The look comes from five decisions:
//
//  1. Leaves, grass and litter are brush strokes: small flat cards that face the eye, each one dab of
//     one colour. There is no leaf smaller than a stroke.
//  2. Colour has a soft edge: a thing has a light colour and a shade colour and melts from one to the
//     other, as paint does. Shade leans to plum, light to yellow and rust.
//  3. Light is painted once, from above, into one picture of the ground (where the sun falls, the long
//     shadow of every trunk). Everything asks that picture whether it stands in sun.
//  4. Distance is haze. Things far off go pale and warm, which is what gives a painting its depth.
//  5. The painter's pass (../paint.ts) goes over the finished frame.
//
// And nothing in it is straight or still. (Felix, on reading that list: "i can be computed, it just
// feels softer and flowy, not straight and precise. we can you diffusion filters on the camera to do
// this softeness from time to time".) Trunks bend and swell, shadows waver, wind passes through the
// strokes in gusts, every line is bent a little by the last pass, and a diffusion filter comes up
// over the picture when he looks toward the sun and when he stands still.
//
// The wood has no edge: trees, strokes and light all repeat every TILE metres around whoever is looking.

const TILE = 120; // trees and the picture of the light repeat this often
const NEAR = 40; // ground strokes repeat this often, so they are thick underfoot
const SUN = new THREE.Vector3(-0.38, 0.4, -0.84).normalize(); // low, ahead and a little left: he walks into the light
const HAZE = new THREE.Color(0.97, 0.89, 0.67);

const canvas = document.getElementById("view") as HTMLCanvasElement;
const coarse = matchMedia("(pointer: coarse)").matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.NoToneMapping; // the colours are chosen: nothing may shift them
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = HAZE.clone().convertSRGBToLinear();
const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 400);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: coarse ? 2 : 4 }));
composer.addPass(new RenderPass(scene, camera));
// the diffusion filter's glow: whatever is bright spreads, smoothly, into what is beside it. Its strength is set every frame.
const glow = new UnrealBloomPass(new THREE.Vector2(4, 4), 0, 0.9, 0.74);
composer.addPass(glow);
const paint = new ShaderPass(new THREE.ShaderMaterial(paintShader(coarse ? 2 : 3)));
composer.addPass(paint);
composer.addPass(new OutputPass());

// ---- a little arithmetic that is the same every time, so the wood is the same wood on every visit ----
let seed = 20261129;
const rnd = (): number => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const between = (a: number, b: number): number => a + (b - a) * rnd();
const wrap = (v: number, period: number): number => ((((v + period / 2) % period) + period) % period) - period / 2;

// ---- the trees ----
type Tree = { x: number; z: number; r: number; h: number; s: number };
const trees: Tree[] = [];
for (let tries = 0; trees.length < 250 && tries < 9000; tries++) {
  const x = between(-TILE / 2, TILE / 2), z = between(-TILE / 2, TILE / 2);
  if (Math.abs(x) < 2.6) continue; // the old road runs down the middle
  if (trees.some((t) => Math.hypot(wrap(t.x - x, TILE), wrap(t.z - z, TILE)) < 3.2)) continue;
  trees.push({ x, z, r: between(0.16, 0.42), h: between(11, 18), s: rnd() });
}

// ---- the light, painted once from above: white where the sun reaches the ground ----
const LIGHT = 1024;
const lightCanvas = document.createElement("canvas");
lightCanvas.width = lightCanvas.height = LIGHT;
{
  const g = lightCanvas.getContext("2d")!;
  const px = LIGHT / TILE;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, LIGHT, LIGHT);
  const everywhere = (draw: () => void): void => {
    for (const ox of [-LIGHT, 0, LIGHT]) for (const oy of [-LIGHT, 0, LIGHT]) {
      g.save();
      g.translate(ox, oy);
      draw();
      g.restore();
    }
  };
  // the crowns above: big soft patches of shade, with sun between them
  // (about half the ground is left in sun: a wood that is all shade is a brown picture)
  for (let k = 0; k < 150; k++) {
    const x = rnd() * LIGHT, y = rnd() * LIGHT, r = between(3.0, 7.0) * px;
    everywhere(() => {
      const blot = g.createRadialGradient(x, y, r * 0.25, x, y, r);
      blot.addColorStop(0, "rgba(0,0,0,0.55)");
      blot.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = blot;
      g.beginPath();
      g.ellipse(x, y, r * 1.5, r, -0.5, 0, Math.PI * 2);
      g.fill();
    });
  }
  // each trunk throws one long shadow, away from the sun
  const away = new THREE.Vector2(-SUN.x, -SUN.z).normalize();
  for (const t of trees) {
    const x = (t.x + TILE / 2) * px, y = (t.z + TILE / 2) * px;
    const long = Math.min(t.h * 2.1, 27) * px, wide = t.r * 2.6 * px;
    everywhere(() => {
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(away.y, away.x));
      const fall = g.createLinearGradient(0, 0, long, 0);
      fall.addColorStop(0, "rgba(0,0,0,0.9)");
      fall.addColorStop(0.7, "rgba(0,0,0,0.65)");
      fall.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = fall;
      // a shadow thrown across leaves is never a ruled line: it wavers the way its trunk does
      const sway = (k: number): number => Math.sin(k * 5.1 + t.s * 30) * wide * 1.1 * k;
      g.beginPath();
      g.moveTo(0, -wide);
      for (let k = 1; k <= 10; k++) g.lineTo((long * k) / 10, -wide * (1 + 1.2 * (k / 10)) + sway(k / 10));
      for (let k = 10; k >= 1; k--) g.lineTo((long * k) / 10, wide * (1 + 1.2 * (k / 10)) + sway(k / 10));
      g.lineTo(0, wide);
      g.fill();
      g.restore();
    });
  }
}
const lightData = lightCanvas.getContext("2d")!.getImageData(0, 0, LIGHT, LIGHT).data;
const sunAt = (x: number, z: number): number => {
  const u = Math.floor((((x / TILE + 0.5) % 1) + 1) % 1 * LIGHT), v = Math.floor((((z / TILE + 0.5) % 1) + 1) % 1 * LIGHT);
  return lightData[(v * LIGHT + u) * 4] / 255;
};
const lightMap = new THREE.CanvasTexture(lightCanvas);
lightMap.flipY = false;
lightMap.wrapS = lightMap.wrapT = THREE.RepeatWrapping;
lightMap.colorSpace = THREE.NoColorSpace;

// ---- the brush: four strokes on one sheet (a dab, a tuft of grass, a leaf, a blot) ----
const brushCanvas = document.createElement("canvas");
brushCanvas.width = brushCanvas.height = 512;
{
  const g = brushCanvas.getContext("2d")!;
  const cell = (cx: number, cy: number, draw: () => void): void => {
    g.save();
    g.translate(cx * 256 + 128, cy * 256 + 128);
    draw();
    g.restore();
  };
  // a loaded brush dragged a short way: many hairs, each its own strength, thin at both ends
  const stroke = (len: number, wide: number, hairs: number, bend = 0): void => {
    for (let k = 0; k < hairs; k++) {
      const off = (k / (hairs - 1) - 0.5) * wide;
      const tone = 190 + Math.floor(rnd() * 65);
      g.strokeStyle = `rgba(${tone},${tone},${tone},${0.75 + rnd() * 0.25})`;
      g.lineWidth = (wide / hairs) * 1.9;
      g.lineCap = "round";
      const a = -len / 2 + rnd() * len * 0.14, b = len / 2 - rnd() * len * 0.14;
      const thin = 1 - Math.abs(off / (wide / 2)) * 0.35;
      g.beginPath();
      g.moveTo(a * thin, off);
      g.quadraticCurveTo(0, off + bend, b * thin, off);
      g.stroke();
    }
  };
  cell(0, 0, () => stroke(210, 92, 16, 10));
  cell(1, 0, () => {
    for (let k = 0; k < 9; k++) {
      g.save();
      g.translate((k - 4) * 15 + between(-5, 5), 118);
      g.rotate(-Math.PI / 2 + (k - 4) * 0.13 + between(-0.12, 0.12));
      g.translate(between(70, 112), 0);
      stroke(between(150, 215), 13, 4, between(-10, 10));
      g.restore();
    }
  });
  cell(0, 1, () => {
    g.rotate(0.5);
    for (let k = 0; k < 12; k++) {
      const off = (k / 11 - 0.5) * 84, half = Math.sqrt(Math.max(0, 1 - (off / 46) ** 2)) * 104;
      const tone = 195 + Math.floor(rnd() * 60);
      g.strokeStyle = `rgba(${tone},${tone},${tone},0.95)`;
      g.lineWidth = 11;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(-half, off);
      g.lineTo(half, off * 0.7);
      g.stroke();
    }
  });
  cell(1, 1, () => {
    for (let k = 0; k < 5; k++) {
      g.save();
      g.rotate(between(0, Math.PI));
      g.translate(between(-24, 24), between(-24, 24));
      stroke(between(95, 150), between(50, 80), 10, 0);
      g.restore();
    }
  });
}
const brush = new THREE.CanvasTexture(brushCanvas);
brush.colorSpace = THREE.NoColorSpace;
brush.anisotropy = 4;

// ---- words every shader here shares ----
const COMMON = /* glsl */ `
  uniform sampler2D lightMap;
  uniform vec3 eye;
  uniform float time;
  const float TILE = ${TILE.toFixed(1)};
  const vec3 SUN = vec3(${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)}, ${SUN.z.toFixed(4)});
  const vec3 HAZE = vec3(${HAZE.r.toFixed(3)}, ${HAZE.g.toFixed(3)}, ${HAZE.b.toFixed(3)});
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float sunOn(vec2 xz) { return texture2D(lightMap, xz / TILE + 0.5).r; }
  // what paint does in shade: darker, and toward plum
  vec3 shade(vec3 c) { return c * vec3(0.44, 0.30, 0.40) + vec3(0.035, 0.0, 0.05); }
  // far things go pale and warm, and paler still toward the sun
  vec3 far(vec3 c, vec3 world) {
    vec3 to = world - eye;
    float d = length(to);
    float glow = pow(max(dot(to / d, SUN), 0.0), 3.0);
    return mix(c, mix(HAZE, vec3(1.0, 0.97, 0.84), glow), (1.0 - exp(-d / 46.0)) * 0.96);
  }
  // colours are written as they should look; the screen's curve is undone here, once
  vec4 done(vec3 c) { return vec4(pow(max(c, 0.0), vec3(2.2)), 1.0); }
`;
const shared = { lightMap: { value: lightMap }, eye: { value: new THREE.Vector3() }, time: { value: 0 } };

// ---- the ground: sun and shade, yellow and plum, with the old road down the middle ----
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(420, 420).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `varying vec3 vWorld; void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz;
        float broad = noise(p * 0.22), fine = noise(p * vec2(1.3, 3.4) + 7.0), fleck = noise(p * 5.0);
        vec3 light = mix(vec3(0.96, 0.74, 0.22), vec3(0.99, 0.87, 0.40), broad);
        light = mix(light, vec3(0.90, 0.50, 0.17), smoothstep(0.55, 0.80, fine) * 0.7);
        light = mix(light, vec3(0.74, 0.76, 0.30), smoothstep(0.72, 0.9, noise(p * 0.5 + 31.0)) * 0.6);
        vec3 dark = mix(vec3(0.40, 0.17, 0.17), vec3(0.28, 0.15, 0.26), broad);
        float road = smoothstep(2.3, 1.2, abs(mod(p.x + TILE * 0.5, TILE) - TILE * 0.5) + (fine - 0.5) * 1.2);
        light = mix(light, vec3(0.93, 0.80, 0.58), road * 0.75);
        dark = mix(dark, vec3(0.42, 0.26, 0.30), road * 0.6);
        float lit = smoothstep(0.36, 0.60, sunOn(p) + (fine - 0.5) * 0.22 + (fleck - 0.5) * 0.10);
        gl_FragColor = done(far(mix(dark, light, lit) * (0.94 + 0.12 * fleck), vWorld));
      }`,
  }),
);
ground.frustumCulled = false;
scene.add(ground);

// ---- trunks: plum, streaked with violet, with one warm edge where the sun catches them ----
{
  const one = new THREE.CylinderGeometry(1, 1, 1, 10, 14, true).translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = one.index;
  g.setAttribute("position", one.getAttribute("position"));
  g.setAttribute("normal", one.getAttribute("normal"));
  g.setAttribute("tree", new THREE.InstancedBufferAttribute(new Float32Array(trees.flatMap((t) => [t.x, t.z, t.r, t.h])), 4));
  g.setAttribute("seed", new THREE.InstancedBufferAttribute(new Float32Array(trees.map((t) => t.s)), 1));
  g.instanceCount = trees.length;
  const trunks = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: COMMON + /* glsl */ `
      attribute vec4 tree; attribute float seed;
      varying vec3 vWorld; varying vec3 vN; varying float vUp; varying float vSeed; varying float vFoot;
      void main() {
        vec3 p = position;
        // no trunk is straight or even: it swells and narrows as it climbs, and leans two ways at once
        p.xz *= tree.z * (1.3 - 0.55 * position.y) * (1.0 + 0.22 * sin(position.y * 9.0 + seed * 50.0));
        p.y *= tree.w;
        p.x += (sin(position.y * 3.1 + seed * 20.0) * 0.55 + sin(position.y * 7.0 + seed * 7.0) * 0.12) * position.y;
        p.z += sin(position.y * 2.3 + seed * 33.0) * 0.45 * position.y;
        vec2 foot = mod(tree.xy - eye.xz + TILE * 0.5, TILE) - TILE * 0.5 + eye.xz;
        p.xz *= smoothstep(TILE * 0.5, TILE * 0.5 - 8.0, length(foot - eye.xz));   // a trunk thins away before it steps round
        vWorld = vec3(foot.x + p.x, p.y, foot.y + p.z);
        vN = normalize(vec3(normal.x, 0.0, normal.z)); vUp = p.y; vSeed = seed; vFoot = sunOn(foot);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec3 vWorld; varying vec3 vN; varying float vUp; varying float vSeed; varying float vFoot;
      void main() {
        float round_ = atan(vN.z, vN.x);
        float streak = noise(vec2(round_ * 2.6 + vSeed * 40.0, vUp * 0.32));
        float thin = noise(vec2(round_ * 7.0 + vSeed * 13.0, vUp * 0.9));
        vec3 bark = mix(vec3(0.22, 0.15, 0.27), vec3(0.36, 0.29, 0.55), smoothstep(0.52, 0.70, streak));
        bark = mix(bark, vec3(0.13, 0.09, 0.15), smoothstep(0.62, 0.8, thin) * 0.7);
        float catches = smoothstep(0.30, 0.62, dot(vN, normalize(vec3(SUN.x, 0.0, SUN.z))) + (streak - 0.5) * 0.7);
        vec3 c = mix(bark, mix(vec3(0.97, 0.66, 0.30), vec3(0.99, 0.84, 0.50), thin), catches * 0.92);
        c += vec3(0.30, 0.15, 0.03) * smoothstep(2.4, 0.0, vUp) * vFoot;      // the bright ground lights the foot of the tree
        gl_FragColor = done(far(c, vWorld));
      }`,
  }));
  trunks.frustumCulled = false;
  scene.add(trunks);
}

// ---- strokes: everything that is leaf, grass or litter ----
// kind 0: stands on the ground. kind 1: hangs in a crown. kind 2: is falling.
type Dab = { x: number; y: number; z: number; w: number; h: number; turn: number; cell: number; c: [number, number, number]; kind: number };
const dabs: Dab[] = [];
const pick = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)];
const LITTER: [number, number, number][] = [[0.98, 0.80, 0.26], [0.99, 0.88, 0.42], [0.95, 0.62, 0.18], [0.90, 0.44, 0.16], [0.80, 0.30, 0.14]];
const GRASS: [number, number, number][] = [[0.98, 0.86, 0.34], [0.93, 0.76, 0.24], [0.78, 0.78, 0.30], [0.60, 0.70, 0.30]];
const CROWN: [number, number, number][] = [[0.98, 0.72, 0.20], [0.99, 0.84, 0.34], [0.94, 0.52, 0.16], [0.86, 0.32, 0.14], [0.72, 0.70, 0.26], [0.99, 0.90, 0.52]];
const groundDabs = coarse ? 9000 : 15000;
for (let k = 0; k < groundDabs; k++) {
  const x = between(-NEAR / 2, NEAR / 2), z = between(-NEAR / 2, NEAR / 2);
  const onRoad = Math.abs(x) < 1.7;
  if (onRoad && rnd() < 0.8) continue; // the road is worn nearly bare
  const tuft = rnd() < 0.3;
  if (tuft) dabs.push({ x, y: 0, z, w: between(0.45, 0.85), h: between(0.45, 0.95), turn: between(-0.25, 0.25), cell: 1, c: pick(GRASS), kind: 0 });
  else dabs.push({ x, y: between(0, 0.05), z, w: between(0.32, 0.62), h: between(0.14, 0.26), turn: between(-0.5, 0.5), cell: rnd() < 0.5 ? 0 : 2, c: pick(LITTER), kind: 0 });
}
// low plants, in clumps, some still green
for (let k = 0; k < 340; k++) {
  const cx = between(-TILE / 2, TILE / 2), cz = between(-TILE / 2, TILE / 2);
  if (Math.abs(cx) < 3) continue;
  const green = rnd() < 0.45;
  for (let n = 0; n < 12; n++) dabs.push({ x: cx + between(-0.6, 0.6), y: between(0.15, 1.3), z: cz + between(-0.6, 0.6), w: between(0.35, 0.6), h: between(0.2, 0.36), turn: between(0, 6.28), cell: 2, c: green ? pick([[0.62, 0.74, 0.30], [0.78, 0.82, 0.36], [0.45, 0.60, 0.28]]) : pick(CROWN), kind: 1 });
}
for (const t of trees) {
  const count = coarse ? 18 : 30;
  for (let n = 0; n < count; n++) {
    const a = between(0, 6.28), out = Math.sqrt(rnd()) * between(2.2, 4.6), up = t.h * between(0.52, 1.02);
    dabs.push({ x: t.x + Math.cos(a) * out, y: up, z: t.z + Math.sin(a) * out, w: between(1.2, 2.2), h: between(0.7, 1.3), turn: between(0, 6.28), cell: rnd() < 0.6 ? 3 : 0, c: pick(CROWN), kind: 1 });
  }
}
for (let k = 0; k < 260; k++) dabs.push({ x: between(-NEAR / 2, NEAR / 2), y: between(0, 13), z: between(-NEAR / 2, NEAR / 2), w: 0.26, h: 0.17, turn: between(0, 6.28), cell: 2, c: pick(CROWN), kind: 2 });
{
  const one = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = one.index;
  g.setAttribute("position", one.getAttribute("position"));
  g.setAttribute("uv", one.getAttribute("uv"));
  g.setAttribute("at", new THREE.InstancedBufferAttribute(new Float32Array(dabs.flatMap((d) => [d.x, d.y, d.z])), 3));
  g.setAttribute("shape", new THREE.InstancedBufferAttribute(new Float32Array(dabs.flatMap((d) => [d.w, d.h, d.turn, d.cell])), 4));
  g.setAttribute("tint", new THREE.InstancedBufferAttribute(new Float32Array(dabs.flatMap((d) => d.c)), 3));
  g.setAttribute("what", new THREE.InstancedBufferAttribute(new Float32Array(dabs.flatMap((d) => [d.kind, rnd()])), 2));
  g.instanceCount = dabs.length;
  const strokes = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { ...shared, brush: { value: brush } },
    side: THREE.DoubleSide,
    vertexShader: COMMON + /* glsl */ `
      attribute vec3 at; attribute vec4 shape; attribute vec3 tint; attribute vec2 what;
      varying vec2 vUv; varying vec3 vTint; varying vec3 vWorld; varying float vLit;
      void main() {
        float kind = what.x, r = what.y;
        float period = kind == 1.0 ? TILE : ${NEAR.toFixed(1)};
        vec3 p = at;
        float turn = shape.z;
        if (kind == 2.0) {                     // falling: down, and side to side, and over and over
          p.y = mod(at.y - time * (0.5 + r * 0.7), 13.0);
          p.x += sin(time * 1.1 + r * 40.0) * 0.9 + sin(time * 0.37 + r * 9.0) * 0.8;
          p.z += cos(time * 0.9 + r * 23.0) * 0.7;
          turn += time * (1.0 + r * 2.0);
        }
        p.xz = mod(p.xz - eye.xz + period * 0.5, period) - period * 0.5 + eye.xz;
        float dist = length(p.xz - eye.xz);
        float there = smoothstep(period * 0.5, period * 0.5 - 5.0, dist);   // a stroke shrinks away before it steps round
        vec3 side = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
        vec3 up = kind == 0.0 ? vec3(0.0, 1.0, 0.0) : normalize(vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]));
        vec2 q = position.xy;
        if (kind == 0.0) q.y += 0.5;           // what stands on the ground stands on its foot
        q *= shape.xy * there;
        q = vec2(q.x * cos(turn) - q.y * sin(turn), q.x * sin(turn) + q.y * cos(turn));
        // wind comes through in gusts, a wave that crosses the wood, and everything leans with it as it passes
        float gust = 0.5 + 0.5 * sin(dot(p.xz, vec2(0.11, 0.07)) - time * 0.9);
        gust *= gust;
        float sway = (sin(time * 1.5 + r * 30.0 + p.x * 0.4) * 0.5 + gust * 1.6) * (kind == 0.0 ? 0.11 * q.y : 0.13);
        vWorld = p + side * (q.x + sway) + up * q.y;
        // sun: the ground is asked; a crown is brighter on the sun's side of its tree and higher up
        vLit = kind == 0.0 ? sunOn(p.xz) : (kind == 1.0 ? 0.30 + 0.5 * r + 0.035 * (at.y - 6.0) : 0.9);
        vec2 cell = vec2(mod(shape.w, 2.0), 1.0 - floor(shape.w / 2.0));
        vUv = (cell + uv) * 0.5;
        vTint = tint * (0.86 + 0.28 * r);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform sampler2D brush;
      varying vec2 vUv; varying vec3 vTint; varying vec3 vWorld; varying float vLit;
      void main() {
        vec4 hair = texture2D(brush, vUv);
        if (hair.a < 0.42) discard;
        vec3 c = mix(shade(vTint), vTint, smoothstep(0.38, 0.62, vLit)) * (0.80 + 0.22 * hair.r);
        gl_FragColor = done(far(c, vWorld));
      }`,
  }));
  strokes.frustumCulled = false;
  scene.add(strokes);
}

// ---- shafts of light between the trunks: pale, slanted, only just there ----
{
  const fade = document.createElement("canvas");
  fade.width = 64;
  fade.height = 256;
  const g = fade.getContext("2d")!;
  const across = g.createLinearGradient(0, 0, 64, 0);
  across.addColorStop(0, "rgba(255,255,255,0)");
  across.addColorStop(0.5, "rgba(255,255,255,1)");
  across.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = across;
  g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = "destination-in";
  const down = g.createLinearGradient(0, 0, 0, 256);
  down.addColorStop(0, "rgba(0,0,0,0.9)");
  down.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = down;
  g.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(fade);
  const shafts = new THREE.Group();
  for (let k = 0; k < 16; k++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(between(1.5, 4), 22), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.0, 0.93, 0.66), transparent: true, opacity: between(0.09, 0.17), blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(between(-26, 26), 9.5, between(-34, 6));
    m.rotation.set(0, between(-0.3, 0.3), Math.atan2(-SUN.x, SUN.y) * 0.9);
    shafts.add(m);
  }
  shafts.name = "shafts";
  scene.add(shafts);
}

// ---- the boy: a few plain shapes, coloured the way the rest is, lit along his edge by the sun ahead ----
const boy = new THREE.Group();
const lit = { value: 1 };
const flat = (r: number, g: number, b: number): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms: { ...shared, tint: { value: new THREE.Vector3(r, g, b) }, lit },
    vertexShader: /* glsl */ `varying vec3 vWorld; varying vec3 vN; void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`,
    fragmentShader: COMMON + /* glsl */ `
      uniform vec3 tint; uniform float lit;
      varying vec3 vWorld; varying vec3 vN;
      void main() {
        vec3 n = normalize(vN), see = normalize(eye - vWorld);
        float facing = dot(n, SUN);
        vec3 c = mix(shade(tint) * 1.25, tint, smoothstep(0.05, 0.30, facing) * lit);
        float edge = pow(1.0 - max(dot(n, see), 0.0), 2.2) * smoothstep(-0.5, 0.3, facing);
        c = mix(c, vec3(1.0, 0.86, 0.52), smoothstep(0.30, 0.55, edge) * (0.35 + 0.6 * lit));
        gl_FragColor = done(far(c, vWorld));
      }`,
  });
const part = (shape: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = boy): THREE.Mesh => {
  const m = new THREE.Mesh(shape, mat);
  m.position.set(x, y, z);
  to.add(m);
  return m;
};
const OVERALLS = flat(0.20, 0.36, 0.62), SHIRT = flat(0.80, 0.42, 0.20), SKIN = flat(0.86, 0.62, 0.45), HAIR = flat(0.20, 0.13, 0.11), BOOT = flat(0.30, 0.18, 0.14), BAG = flat(0.55, 0.34, 0.16);
part(new THREE.CapsuleGeometry(0.17, 0.26, 4, 12), OVERALLS, 0, 0.74, 0).scale.set(1, 1, 0.8);
part(new THREE.CapsuleGeometry(0.155, 0.10, 4, 12), SHIRT, 0, 0.98, 0).scale.set(1.05, 1, 0.8);
part(new THREE.SphereGeometry(0.15, 16, 12), SKIN, 0, 1.24, 0);
part(new THREE.SphereGeometry(0.175, 16, 12), HAIR, 0, 1.30, 0.03).scale.set(1.02, 0.86, 1.02);
part(new THREE.BoxGeometry(0.24, 0.24, 0.11), BAG, 0, 0.86, 0.16);
const limb = (x: number, y: number, len: number, wide: number, mat: THREE.Material, foot?: THREE.Material): THREE.Group => {
  const joint = new THREE.Group();
  joint.position.set(x, y, 0);
  part(new THREE.CapsuleGeometry(wide, len, 4, 8), mat, 0, -len / 2 - wide * 0.4, 0, joint);
  if (foot) part(new THREE.BoxGeometry(wide * 2.3, wide * 1.5, wide * 3.6), foot, 0, -len - wide * 1.2, -wide * 0.7, joint);
  boy.add(joint);
  return joint;
};
const legL = limb(-0.09, 0.56, 0.36, 0.07, OVERALLS, BOOT), legR = limb(0.09, 0.56, 0.36, 0.07, OVERALLS, BOOT);
const armL = limb(-0.215, 1.03, 0.30, 0.05, SHIRT), armR = limb(0.215, 1.03, 0.30, 0.05, SHIRT);
scene.add(boy);
// his shadow, long and toward us, since the sun is ahead
const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.10, 0.03, 0.07), transparent: true, opacity: 0.5, depthWrite: false }));
shadow.scale.set(0.5, 1, 2.6);
shadow.rotation.y = Math.atan2(-SUN.x, -SUN.z);
scene.add(shadow);

// ---- his hands on it: hold anywhere and drag the way he should go; arrow keys and W A S D too ----
const stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 };
const keys = new Set<string>();
let touched = false;
const first = (): void => {
  if (touched) return;
  touched = true;
  document.body.classList.add("touched");
};
canvas.addEventListener("pointerdown", (e) => {
  if (stick.id !== -1) return;
  Object.assign(stick, { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
  canvas.setPointerCapture(e.pointerId);
  first();
});
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerId !== stick.id) return;
  const reach = Math.min(innerWidth, innerHeight) * 0.16;
  stick.dx = THREE.MathUtils.clamp((e.clientX - stick.x) / reach, -1, 1);
  stick.dy = THREE.MathUtils.clamp((e.clientY - stick.y) / reach, -1, 1);
});
const letGo = (e: PointerEvent): void => {
  if (e.pointerId === stick.id) Object.assign(stick, { id: -1, dx: 0, dy: 0 });
};
canvas.addEventListener("pointerup", letGo);
canvas.addEventListener("pointercancel", letGo);
// Safari keeps a touch for itself (scroll, swipe back) unless the page claims it, touch by touch
canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
canvas.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
addEventListener("keydown", (e) => {
  keys.add(e.key.toLowerCase());
  first();
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));

const resize = (): void => {
  const ratio = Math.min(devicePixelRatio || 1, coarse ? 1.5 : 2);
  const w = Math.round(innerWidth * ratio), h = Math.round(innerHeight * ratio);
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  glow.resolution.set(w, h);
  (paint.uniforms.px.value as THREE.Vector2).set(1 / w, 1 / h);
  paint.uniforms.brush.value = Math.max(1, h / 900);
  paint.uniforms.wobble.value = 2.2;
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 62 : 46; // held upright, a phone sees a tall thin slice: widen it
  camera.updateProjectionMatrix();
};
addEventListener("resize", resize);
resize();

// ---- every frame ----
const clock = new THREE.Clock();
const at = new THREE.Vector3(0, 0, 0);
let heading = 0; // the way he faces, 0 being up the road
let look = 0; // the way the camera faces, which follows him slowly
let stride = 0, pace = 0, walked = 0;
let softness = 0.3; // how far the diffusion filter is up, 0 to 1
let asked: number | null = null; // set from outside to hold it at one strength
const frame = (): void => {
  const dt = Math.min(clock.getDelta(), 0.1);
  shared.time.value += dt;
  // where he is asked to go, as seen from behind him
  let mx = stick.dx, my = stick.dy;
  if (keys.has("arrowleft") || keys.has("a")) mx -= 1;
  if (keys.has("arrowright") || keys.has("d")) mx += 1;
  if (keys.has("arrowup") || keys.has("w")) my -= 1;
  if (keys.has("arrowdown") || keys.has("s")) my += 1;
  let push = Math.min(1, Math.hypot(mx, my));
  if (!touched) {
    // until someone takes hold, he walks up the road by himself, so the picture is never still
    push = 0.55;
    mx = Math.sin(shared.time.value * 0.25) * 0.12;
    my = -1;
  }
  if (push > 0.08) {
    const want = look + Math.atan2(mx, -my);
    let turn = want - heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    heading += turn * Math.min(1, dt * 7);
  }
  pace += ((push > 0.08 ? push * 3.4 : 0) - pace) * Math.min(1, dt * 6);
  at.x += Math.sin(heading) * pace * dt;
  at.z -= Math.cos(heading) * pace * dt;
  walked += pace * dt;
  // a trunk is solid
  for (const t of trees) {
    const dx = wrap(at.x - t.x, TILE), dz = wrap(at.z - t.z, TILE), d = Math.hypot(dx, dz), keep = t.r * 1.25 + 0.22;
    if (d < keep && d > 0.0001) {
      at.x += (dx / d) * (keep - d);
      at.z += (dz / d) * (keep - d);
    }
  }
  stride += pace * dt * 3.1;
  const swing = Math.sin(stride) * Math.min(1, pace / 2.2);
  legL.rotation.x = swing * 0.75;
  legR.rotation.x = -swing * 0.75;
  armL.rotation.x = -swing * 0.6;
  armR.rotation.x = swing * 0.6;
  boy.position.set(at.x, Math.abs(Math.cos(stride)) * 0.035 * Math.min(1, pace), at.z);
  boy.rotation.set(-0.06 * Math.min(1, pace / 3), -heading, 0, "YXZ");
  lit.value += (sunAt(at.x, at.z) - lit.value) * Math.min(1, dt * 8);
  shadow.position.set(at.x - SUN.x * 0.9, 0.03, at.z - SUN.z * 0.9);
  (shadow.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.4 * lit.value;
  // The camera stays behind him and comes round slowly, like someone following a few steps back, but
  // only as far as he is walking away from it. Walking across the picture does not turn it: if it did,
  // "right" would keep moving and he would walk in a circle (the proof caught exactly that).
  let lag = heading - look;
  lag = Math.atan2(Math.sin(lag), Math.cos(lag));
  look += lag * Math.max(0, Math.cos(lag)) ** 2 * Math.min(1, dt * 1.1) * Math.min(1, pace);
  const back = camera.aspect < 1 ? 6.4 : 5.0;
  camera.position.set(at.x - Math.sin(look) * back, 1.95, at.z + Math.cos(look) * back);
  camera.lookAt(at.x + Math.sin(look) * 3, 1.25, at.z - Math.cos(look) * 3);
  shared.eye.value.copy(camera.position);
  ground.position.set(camera.position.x, 0, camera.position.z);
  scene.getObjectByName("shafts")!.position.set(Math.round(at.x / 8) * 8, 0, Math.round(at.z / 8) * 8);
  // the diffusion filter: up when he looks into the sun, up when he stands still, down when he is busy walking
  const intoSun = Math.max(0, -Math.sin(look) * -SUN.x + -Math.cos(look) * SUN.z) ** 2;
  const want = asked ?? THREE.MathUtils.clamp(0.12 + 0.38 * intoSun + 0.25 * (1 - Math.min(1, pace / 2)), 0, 1);
  softness += (want - softness) * Math.min(1, dt * 0.8);
  paint.uniforms.soft.value = softness;
  glow.strength = softness * 0.17; // the picture is already bright: more than this and it whites out
  paint.uniforms.time.value = shared.time.value;
  composer.render();
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
document.body.classList.add("ready");
// for the proof, and for whoever is looking over its shoulder
(window as unknown as { __woods: unknown }).__woods = {
  state: () => ({ x: at.x, z: at.z, walked, pace, touched, soft: softness, strokes: dabs.length, trees: trees.length }),
  soften: (v: number | null) => (asked = v),
};
