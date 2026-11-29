import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { paintShader } from "../paint";
import { buildBoy } from "../boy";

// The yard at Rustwater, as the game is played: one painting seen from high above, and a small boy
// who walks about in it. (Felix, 2026-11-29, with four painted scenes seen from above: "i want to
// game play to look like this. and we can have minigames you jump into if yo uwant a more zoomed in
// view".)
//
// A place is a painting (art/paint/, painted by Grok from a description) and a few lines here that
// say what the painting cannot: where the ground is, how big a person is at the top and at the
// bottom of it, where the sun is, and which spots lead somewhere. The boy is the only thing drawn
// by the machine; everything else that moves (cloud shadow, dust, the lamp in the doorway, the
// wobble of every line) is there to keep a painting from being a still.
//
// All places are measured in the painting's own dots, from its top left corner, y downward.

const W = 1792, H = 1008;
const K = W / 1400; // the places below were read off a copy 1400 dots wide
type Dot = [number, number];
const scaled = (pts: Dot[]): Dot[] => pts.map(([x, y]) => [x * K, y * K]);

// where there is ground to stand on: the yard itself, and the ramp up the scrap hill
const GROUND: Dot[][] = [
  scaled([[395, 138], [480, 128], [560, 200], [640, 252], [700, 277], [800, 258], [880, 238], [935, 212], [985, 214], [1008, 244], [990, 292], [890, 300], [892, 384], [975, 408], [1045, 404], [1040, 445], [1062, 505], [1040, 572], [1062, 640], [1160, 700], [1150, 772], [980, 762], [900, 700], [880, 642], [760, 612], [600, 622], [540, 680], [470, 760], [330, 770], [300, 700], [330, 620], [400, 540], [470, 480], [530, 350], [470, 250], [400, 190]]),
  scaled([[392, 548], [484, 478], [252, 282], [203, 303]]), // (its foot reaches well into the yard, so there is no gap to cross)
];
// spots that lead somewhere: step onto one and you are taken there
const DOORS: { at: Dot; reach: number; to: string; glow: [number, number, number] }[] = [
  { at: [955 * K, 224 * K], reach: 34 * K, to: "/rustwater/", glow: [1.0, 0.72, 0.3] }, // the workshop: the bench, close up
  { at: [438 * K, 146 * K], reach: 34 * K, to: "/rustwater/woods/", glow: [0.75, 1.0, 0.7] }, // under the old highway: the road out
];
const START: Dot = [700 * K, 470 * K];
const TILT = THREE.MathUtils.degToRad(50); // how steeply the painting looks down on the ground
const TALL = 92; // how tall a boy is in the middle of the painting, in its dots
const size = (y: number): number => 0.86 + 0.3 * (y / H); // nearer the bottom is nearer the eye
const SUN = new THREE.Vector3(-0.55, 0.55, 0.63).normalize(); // upper left, as painted

const canvas = document.getElementById("view") as HTMLCanvasElement;
const coarse = matchMedia("(pointer: coarse)").matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.NoToneMapping; // a painting's colours are its own
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -500, 500);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: coarse ? 2 : 4 }));
composer.addPass(new RenderPass(scene, camera));
const glow = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.07, 0.9, 0.78);
composer.addPass(glow);
// the painting is already brushwork: the last pass only bends its lines, softens it and frames it
const paint = new ShaderPass(new THREE.ShaderMaterial(paintShader(1)));
paint.uniforms.wobble.value = 1.4;
paint.uniforms.soft.value = 0.28;
composer.addPass(paint);
composer.addPass(new OutputPass());

// a thing at painting dot (x, y) is at (x, -y) here, with what is nearer the eye given a larger z
const put = (o: THREE.Object3D, x: number, y: number, z: number): void => void o.position.set(x, -y, z);

// ---- the painting ----
const picture = new THREE.TextureLoader().load("/rustwater/yard/yard.jpg", () => document.body.classList.add("ready"));
picture.colorSpace = THREE.SRGBColorSpace;
picture.anisotropy = 4;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: picture }));
put(ground, W / 2, H / 2, 0);
scene.add(ground);

// a soft round blot, for everything here that has no edge: shadow, lamplight, cloud
const blot = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const fade = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  fade.addColorStop(0, "rgba(255,255,255,1)");
  fade.addColorStop(0.55, "rgba(255,255,255,0.5)");
  fade.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const soft = (color: THREE.ColorRepresentation, opacity: number, add = false): THREE.Mesh =>
  new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blot, color, transparent: true, opacity, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending }));

// ---- cloud shadow, drifting across: the one thing that tells you the light is alive ----
const clouds = [0, 1, 2].map((k) => {
  const m = soft(0x1a1026, 0.2);
  m.scale.set(900 + k * 260, 520 + k * 120, 1);
  scene.add(m);
  return { m, x: k * 900 - 400, y: 200 + k * 300, speed: 16 + k * 5 };
});
// ---- the lamp in the workshop, breathing ----
const lamp = soft(0xffa040, 0.35, true);
lamp.scale.set(230 * K, 150 * K, 1);
put(lamp, 948 * K, 190 * K, 3);
scene.add(lamp);
// ---- dust and seeds on the air ----
const MOTES = 70;
const motes = new Float32Array(MOTES * 3), drift = new Float32Array(MOTES);
for (let k = 0; k < MOTES; k++) {
  motes.set([Math.random() * W, -Math.random() * H, 30], k * 3);
  drift[k] = Math.random() * 100;
}
const air = new THREE.BufferGeometry();
air.setAttribute("position", new THREE.BufferAttribute(motes, 3));
scene.add(new THREE.Points(air, new THREE.PointsMaterial({ map: blot, color: 0xffe2a0, size: 7, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })));

// ---- the spots that lead somewhere: a ring on the ground, breathing ----
const rings = DOORS.map((d) => {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(...d.glow), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
  put(m, d.at[0], d.at[1], 2);
  scene.add(m);
  return m;
});

// ---- the boy: stood up on the painting and leaned back to the angle the painting looks down from ----
const lean = new THREE.Group(); // tips him toward the eye
const boy = new THREE.Group(); // turns him the way he walks
lean.rotation.x = TILT;
lean.add(boy);
scene.add(lean);
const inSun = { value: 1 };
const flat = (r: number, g: number, b: number): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms: { tint: { value: new THREE.Vector3(r, g, b) }, inSun },
    vertexShader: /* glsl */ `varying vec3 vN; void main() { vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; uniform float inSun; varying vec3 vN;
      const vec3 SUN = vec3(${SUN.x.toFixed(4)}, ${SUN.y.toFixed(4)}, ${SUN.z.toFixed(4)});
      void main() {
        vec3 n = normalize(vN);
        float facing = dot(n, SUN);
        // two tones and a soft edge between them, as the painting does it: warm light, violet shade
        vec3 shade = tint * vec3(0.50, 0.40, 0.58) + vec3(0.03, 0.01, 0.06);
        vec3 c = mix(shade, tint * vec3(1.08, 1.0, 0.86), smoothstep(-0.05, 0.35, facing) * inSun);
        c += vec3(0.35, 0.22, 0.08) * smoothstep(0.55, 0.9, facing) * inSun;   // the sun on his shoulder and hair
        gl_FragColor = vec4(pow(c, vec3(2.2)), 1.0);
      }`,
  });
const { legL, legR, armL, armR } = buildBoy(boy, flat);
const shadow = soft(0x1c0f22, 0.5);
scene.add(shadow);

// ---- where he may stand ----
const within = (p: Dot, poly: Dot[]): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const standable = (x: number, y: number): boolean => GROUND.some((g) => within([x, y], g));

// ---- finding the way: the ground laid out as squares, and the shortest run of squares between two of them ----
const CELL = 14;
const COLS = Math.ceil(W / CELL), ROWS = Math.ceil(H / CELL);
const open = new Uint8Array(COLS * ROWS);
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) open[r * COLS + c] = standable((c + 0.5) * CELL, (r + 0.5) * CELL) ? 1 : 0;
const clear = (a: Dot, b: Dot): boolean => {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6);
  for (let k = 1; k < n; k++) if (!standable(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n)) return false;
  return true;
};
/** The square of ground nearest a spot, which may be on a scrap heap or a roof. */
const nearest = (x: number, y: number): number => {
  const c0 = THREE.MathUtils.clamp(Math.floor(x / CELL), 0, COLS - 1), r0 = THREE.MathUtils.clamp(Math.floor(y / CELL), 0, ROWS - 1);
  let best = -1, bestD = Infinity;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (!open[r * COLS + c]) continue;
    const d = (c - c0) ** 2 + (r - r0) ** 2;
    if (d < bestD) (bestD = d), (best = r * COLS + c);
  }
  return best;
};
/** The way from where he stands to a spot: a few corners to walk to in turn, the last being the spot itself (or the ground nearest it). */
const wayTo = (from: Dot, to: Dot): Dot[] => {
  const end: Dot = standable(to[0], to[1]) ? to : (() => { const k = nearest(to[0], to[1]); return [((k % COLS) + 0.5) * CELL, (Math.floor(k / COLS) + 0.5) * CELL] as Dot; })();
  if (clear(from, end)) return [end];
  const a = nearest(from[0], from[1]), b = nearest(end[0], end[1]);
  const came = new Int32Array(COLS * ROWS).fill(-1);
  const queue = [a];
  came[a] = a;
  for (let q = 0; q < queue.length && came[b] === -1; q++) {
    const k = queue[q], c = k % COLS, r = Math.floor(k / COLS);
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const cc = c + dc, rr = r + dr, n = rr * COLS + cc;
      if (cc < 0 || rr < 0 || cc >= COLS || rr >= ROWS || !open[n] || came[n] !== -1) continue;
      if (dc && dr && (!open[r * COLS + cc] || !open[rr * COLS + c])) continue; // no squeezing between two corners
      came[n] = k;
      queue.push(n);
    }
  }
  if (came[b] === -1) return [];
  const squares: Dot[] = [end];
  for (let k = b; k !== a; k = came[k]) squares.push([((k % COLS) + 0.5) * CELL, (Math.floor(k / COLS) + 0.5) * CELL]);
  squares.reverse();
  // only the corners are kept: from each, he heads for the furthest one he can walk straight to
  const way: Dot[] = [];
  let here = from;
  for (let i = 0; i < squares.length; ) {
    let j = squares.length - 1;
    while (j > i && !clear(here, squares[j])) j--;
    way.push(squares[j]);
    here = squares[j];
    i = j + 1;
  }
  return way;
};

// "?mask" draws the edge of the ground over the painting, for whoever is marking out a new place
if (new URLSearchParams(location.search).has("mask")) {
  for (const g of GROUND) {
    const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(g.map(([x, y]) => new THREE.Vector3(x, -y, 40))), new THREE.LineBasicMaterial({ color: 0x40ffe0 }));
    scene.add(edge);
  }
}

// ---- the view: the painting fills the screen, a little closer than it need be, and follows him ----
let show = 1; // screen dots for each dot of the painting
const eye = { x: START[0], y: START[1] };
const resize = (): void => {
  const ratio = Math.min(devicePixelRatio || 1, coarse ? 1.5 : 2);
  const w = Math.round(innerWidth * ratio), h = Math.round(innerHeight * ratio);
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  glow.resolution.set(w, h);
  (paint.uniforms.px.value as THREE.Vector2).set(1 / w, 1 / h);
  paint.uniforms.brush.value = Math.max(1, h / 900);
  // wide screens see nearly all of it; a phone held upright sees a tall slice that moves with him
  show = Math.max(innerWidth / W, innerHeight / H) * (innerWidth > innerHeight ? 1.16 : 1.0);
};
addEventListener("resize", resize);
resize();
const toPainting = (cx: number, cy: number): Dot => [eye.x + (cx - innerWidth / 2) / show, eye.y + (cy - innerHeight / 2) / show];

// ---- his hands on it: tap or hold where he should go ----
const at = { x: START[0], y: START[1] };
let goal: Dot | null = null; // the next corner he is walking to
let way: Dot[] = []; // and the corners after it
let wish: Dot | null = null; // the spot he was sent to, which may not be ground
let held = -1;
let asked = 0;
const send = (to: Dot): void => {
  wish = to;
  way = wayTo([at.x, at.y], to);
  goal = way.shift() ?? null;
};
let touched = false;
const aim = (e: PointerEvent): void => {
  // a finger dragged about asks many times a second: the way is worked out afresh a few times a second at most
  if (performance.now() - asked < 120 && e.type === "pointermove") return;
  asked = performance.now();
  send(toPainting(e.clientX, e.clientY));
  if (!touched) {
    touched = true;
    document.body.classList.add("touched");
  }
};
canvas.addEventListener("pointerdown", (e) => {
  held = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  aim(e);
});
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerId === held) aim(e);
});
const letGo = (e: PointerEvent): void => {
  if (e.pointerId === held) held = -1;
};
canvas.addEventListener("pointerup", letGo);
canvas.addEventListener("pointercancel", letGo);
// Safari keeps a touch for itself (scroll, swipe back) unless the page claims it, touch by touch
canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
canvas.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });

// ---- every frame ----
const clock = new THREE.Clock();
let facing = 0.6, stride = 0, pace = 0, walked = 0, leaving = "";
let idle = 0; // until someone takes hold he wanders, so the painting is never still
const WANDER: Dot[] = scaled([[820, 520], [560, 420], [700, 330], [940, 470], [620, 560]]);
const frame = (): void => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;
  if (!touched && !goal) {
    idle -= dt;
    if (idle <= 0) {
      send(WANDER[Math.floor(Math.random() * WANDER.length)]);
      idle = 2.5;
    }
  }
  let want = 0;
  if (goal && !leaving) {
    // on the ground a step up the picture is a longer step than it looks: the painting looks down at a slant
    const gx = goal[0] - at.x, gy = (goal[1] - at.y) / Math.sin(TILT);
    const far = Math.hypot(gx, gy);
    if (far < (way.length ? 16 : 6)) goal = way.shift() ?? null; // a corner is rounded; the last spot is walked right up to
    else {
      want = way.length ? 1 : Math.min(1, far / 40);
      const turn = Math.atan2(gx, -gy) - facing;
      facing += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 9);
    }
  }
  pace += (want * 250 * size(at.y) - pace) * Math.min(1, dt * 7);
  const sx = Math.sin(facing) * pace * dt, sy = -Math.cos(facing) * pace * dt * Math.sin(TILT);
  // a step onto ground is taken whole; if only part of it is ground he slides along the edge; if none, he stops
  if (standable(at.x + sx, at.y + sy)) (at.x += sx), (at.y += sy);
  else if (standable(at.x + sx, at.y)) at.x += sx;
  else if (standable(at.x, at.y + sy)) at.y += sy;
  else if (pace > 20 && held === -1) (goal = null), (way = []);
  walked += Math.hypot(sx, sy);
  stride += (pace / (TALL * size(at.y))) * dt * 4.2;
  const swing = Math.sin(stride) * Math.min(1, pace / 150);
  legL.rotation.x = swing * 0.8;
  legR.rotation.x = -swing * 0.8;
  armL.rotation.x = -swing * 0.65;
  armR.rotation.x = swing * 0.65;
  const big = (TALL * size(at.y)) / 1.13; // his height in the painting, for a boy 1.45 tall seen at this slant
  lean.scale.setScalar(big);
  put(lean, at.x, at.y, 10);
  boy.position.y = Math.abs(Math.cos(stride)) * 0.03 * Math.min(1, pace / 150);
  boy.rotation.y = -facing;
  // his shadow lies down and to the right, away from the sun
  shadow.scale.set(big * 1.25, big * 0.5, 1);
  shadow.rotation.z = -0.5;
  put(shadow, at.x + big * 0.42, at.y + big * 0.2, 1);
  // a cloud over him takes the sun off him too
  let shade = 0;
  for (const c of clouds) {
    c.x += c.speed * dt;
    if (c.x > W + 700) c.x = -700;
    put(c.m, c.x, c.y + Math.sin(t * 0.05 + c.speed) * 40, 20);
    const dx = (at.x - c.x) / (c.m.scale.x * 0.5), dy = (at.y - c.m.position.y * -1) / (c.m.scale.y * 0.5);
    shade = Math.max(shade, 1 - Math.min(1, Math.hypot(dx, dy)));
  }
  inSun.value += (1 - shade * 0.6 - inSun.value) * Math.min(1, dt * 3);
  (shadow.material as THREE.MeshBasicMaterial).opacity = 0.5 * inSun.value;
  (lamp.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.08 * Math.sin(t * 7.3) * Math.sin(t * 2.1);
  for (let k = 0; k < MOTES; k++) {
    motes[k * 3] += (8 + Math.sin(t * 0.6 + drift[k]) * 10) * dt;
    motes[k * 3 + 1] += Math.cos(t * 0.4 + drift[k]) * 6 * dt + 3 * dt;
    if (motes[k * 3] > W) motes[k * 3] = 0;
    if (motes[k * 3 + 1] > 0) motes[k * 3 + 1] = -H;
  }
  air.attributes.position.needsUpdate = true;
  DOORS.forEach((d, k) => {
    const pulse = 1 + 0.08 * Math.sin(t * 2.4 + k);
    rings[k].scale.set(d.reach * pulse, d.reach * pulse * Math.sin(TILT), 1);
    (rings[k].material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.25 * Math.sin(t * 2.4 + k);
    // stepping onto a spot he was sent to takes him there: the picture closes, and the nearer view opens
    // (only if he was sent there: walking past a door on the way somewhere else does not pull him in)
    const on = Math.hypot(at.x - d.at[0], (at.y - d.at[1]) / Math.sin(TILT)) < d.reach * 0.8;
    const meant = wish !== null && Math.hypot(wish[0] - d.at[0], (wish[1] - d.at[1]) / Math.sin(TILT)) < d.reach * 1.6;
    if (on && meant && touched && !leaving) {
      leaving = d.to;
      document.body.classList.add("leaving");
      setTimeout(() => (location.href = d.to), 750);
    }
  });
  // the eye follows him, slowly, and never looks past the edge of the painting; it breathes a little
  const zoom = show * (1 + 0.012 * Math.sin(t * 0.35));
  const halfW = innerWidth / zoom / 2, halfH = innerHeight / zoom / 2;
  eye.x += (THREE.MathUtils.clamp(at.x, halfW, W - halfW) - eye.x) * Math.min(1, dt * 2.2);
  eye.y += (THREE.MathUtils.clamp(at.y - TALL * 0.3, halfH, H - halfH) - eye.y) * Math.min(1, dt * 2.2);
  if (halfW * 2 >= W) eye.x = W / 2;
  if (halfH * 2 >= H) eye.y = H / 2;
  camera.left = -halfW;
  camera.right = halfW;
  camera.top = halfH;
  camera.bottom = -halfH;
  camera.position.set(eye.x, -eye.y, 100);
  camera.updateProjectionMatrix();
  paint.uniforms.time.value = t;
  composer.render();
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
// for the proof, and for whoever is looking over its shoulder
(window as unknown as { __yard: unknown }).__yard = {
  state: () => ({ x: at.x, y: at.y, walked, pace, touched, leaving }),
  // where a spot in the painting is on the screen, so a test can tap it
  screen: (x: number, y: number) => ({ x: (x - eye.x) * show + innerWidth / 2, y: (y - eye.y) * show + innerHeight / 2 }),
  doors: DOORS.map((d) => ({ x: d.at[0], y: d.at[1], to: d.to })),
  standable,
};
