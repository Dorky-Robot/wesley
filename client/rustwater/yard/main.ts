import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { paintShader } from "../paint";
import { buildBoy } from "../boy";
import { chapterOne, type World, type Actor } from "./story";

// Rustwater as it is played: paintings seen from high above, and a small boy who walks about in
// them. (Felix, 2026-11-29, with four painted scenes seen from above: "i want to game play to look
// like this. and we can have minigames you jump into if yo uwant a more zoomed in view". And of a
// version that followed the boy from behind: "i dont like this version. just make it orthogonal
// view exacept whe we go into the mini games".)
//
// A place is a painting (art/paint/, painted by Grok from a description) and a few lines here that
// say what the painting cannot: where the ground is, where the sun is, and which spots lead
// somewhere, to another place or into a nearer view. The boy is the only thing drawn by the
// machine; everything else that moves (cloud shadow, dust, a lamp, the wobble of every line) is
// there to keep a painting from being a still.
//
// All spots are measured in the painting's own dots, from its top left corner, y downward.

const W = 1792, H = 1008;
const K = W / 1400; // the spots below were read off a copy 1400 dots wide
type Dot = [number, number];
const scaled = (pts: Dot[]): Dot[] => pts.map(([x, y]) => [x * K, y * K]);
type Door = { at: Dot; reach: number; glow: [number, number, number]; place?: string; arrive?: Dot; page?: string };
type Place = { picture: string; ground: Dot[][]; doors: Door[]; start: Dot; wander: Dot[]; lamp?: Dot; arrivals?: Record<string, Dot> };

const PLACES: Record<string, Place> = {
  // the scrapyard, where the game begins
  yard: {
    picture: "/rustwater/yard/yard.jpg",
    ground: [
      scaled([[395, 138], [480, 128], [560, 200], [640, 252], [700, 277], [800, 258], [880, 238], [935, 212], [985, 214], [1008, 244], [990, 292], [890, 300], [892, 384], [975, 408], [1045, 404], [1040, 445], [1062, 505], [1040, 572], [1062, 640], [1160, 700], [1150, 772], [980, 762], [900, 700], [880, 642], [760, 612], [600, 622], [540, 680], [470, 760], [330, 770], [300, 700], [330, 620], [400, 540], [470, 480], [530, 350], [470, 250], [400, 190]]),
      scaled([[392, 548], [484, 478], [252, 282], [203, 303]]), // the ramp up the scrap hill (its foot reaches well into the yard, so there is no gap to cross)
    ],
    doors: [
      { at: [955 * K, 224 * K], reach: 34 * K, glow: [1.0, 0.72, 0.3], page: "/rustwater/" }, // the workshop: the bench, close up
      { at: [438 * K, 146 * K], reach: 34 * K, glow: [0.75, 1.0, 0.7], place: "road", arrive: [668 * K, 690 * K] }, // under the old highway: the road out
    ],
    start: [700 * K, 470 * K],
    wander: scaled([[820, 520], [560, 420], [700, 330], [940, 470], [620, 560]]),
    lamp: [948 * K, 190 * K],
    arrivals: { workshop: [942 * K, 268 * K] }, // where he stands on coming back out of the bench: on the apron in front of the door
  },
  // the old highway out of town, through the autumn wood
  road: {
    picture: "/rustwater/yard/road.jpg",
    ground: [
      scaled([[628, 0], [800, 0], [802, 110], [792, 210], [803, 310], [822, 385], [835, 440], [835, 500], [852, 600], [870, 700], [882, 787], [455, 787], [450, 690], [472, 585], [500, 480], [522, 400], [556, 300], [580, 180], [602, 80]]),
      scaled([[815, 440], [900, 418], [1005, 430], [1045, 452], [1030, 492], [900, 500], [820, 505]]), // the slab over the stream
      scaled([[1085, 278], [1125, 292], [1085, 318], [1055, 355], [1052, 395], [1085, 418], [1150, 445], [1215, 495], [1275, 530], [1335, 565], [1325, 600], [1255, 570], [1190, 535], [1130, 485], [1060, 455], [1022, 470], [1005, 430], [1008, 350], [1040, 305]]), // the footpath to the tree
    ],
    doors: [{ at: [668 * K, 758 * K], reach: 34 * K, glow: [1.0, 0.82, 0.5], place: "yard", arrive: [445 * K, 215 * K] }], // back down the road into town
    start: [668 * K, 690 * K],
    wander: scaled([[680, 500], [700, 300], [640, 620], [930, 462], [1080, 440]]),
  },
};
const TILT = THREE.MathUtils.degToRad(50); // how steeply the paintings look down on the ground
const TALL = 92; // how tall a boy is in the middle of a painting, in its dots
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

// ---- the place he is in: its painting, its ground, its doors ----
const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: 0xffffff }));
put(ground, W / 2, H / 2, 0);
scene.add(ground);
const pictures = new Map<string, THREE.Texture>();
const pictureOf = (name: string): Promise<THREE.Texture> =>
  new Promise((done, failed) => {
    const have = pictures.get(name);
    if (have) return done(have);
    new THREE.TextureLoader().load(PLACES[name].picture, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      pictures.set(name, t);
      done(t);
    }, undefined, failed);
  });
let place = "yard";
let here = PLACES[place];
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
// ---- a lamp in a doorway, breathing (a place that has one says where) ----
const lamp = soft(0xffa040, 0.35, true);
lamp.scale.set(230 * K, 150 * K, 1);
scene.add(lamp);
// ---- the spots that lead somewhere: a ring on the ground, breathing ----
let rings: THREE.Mesh[] = [];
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
// what he carries by mind: it hangs over his head and turns
const carried = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.06, 8, 16), flat(0.98, 0.78, 0.32));
carried.position.set(0, 1.95, 0);
carried.visible = false;
boy.add(carried);
const shadow = soft(0x1c0f22, 0.5);

// ---- the others who stand in the paintings: the story puts them there, each drawn like the boy ----
const metre = (y: number): number => (TALL * size(y)) / 1.13; // how many dots a metre is, that far up the painting
const cast: Actor[] = [];
const actor = (build: (g: THREE.Group) => void, where: string): Actor => {
  const tip = new THREE.Group(), body = new THREE.Group(), shade = soft(0x1c0f22, 0.45);
  tip.rotation.x = TILT;
  tip.add(body);
  build(body);
  scene.add(tip, shade);
  const a: Actor = { tip, body, shade, where, x: 0, y: 0, facing: Math.PI, shown: false, wide: 1 };
  cast.push(a);
  return a;
};
// things to find: a glint on the ground, breathing
const glints: { m: THREE.Mesh; where: string; x: number; y: number; on: boolean }[] = [];
const glint = (where: string, x: number, y: number, color: THREE.ColorRepresentation = 0xffe08a) => {
  const m = soft(color, 0.9, true);
  scene.add(m);
  const g = { m, where, x, y, on: true };
  glints.push(g);
  return g;
};
const ticks: ((dt: number, t: number) => void)[] = [];
let aim: Dot | null = null; // where the story wants him next: a beam of light stands on it, and an arrow at the screen's edge points to it
const beam = (() => {
  const c = document.createElement("canvas");
  c.width = 32;
  c.height = 128;
  const g = c.getContext("2d")!;
  const up = g.createLinearGradient(0, 128, 0, 0);
  up.addColorStop(0, "rgba(255,255,255,0.95)");
  up.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = up;
  g.fillRect(8, 0, 16, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0xfff0b0, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.visible = false;
  scene.add(m);
  return m;
})();
const arrow = document.getElementById("arrow") as HTMLElement;
let frozen = false; // a film or a fight is up: nothing here answers
let riding: Actor | null = null; // the car he is driving, if he is
const free = new URLSearchParams(location.search).has("free"); // no story: only the places, to walk about in
document.getElementById("say")!.hidden = !free; // roaming free he is told the keys; in the story he is told what to do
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
const standable = (x: number, y: number): boolean => x >= 0 && y >= 0 && x <= W && y <= H && here.ground.some((g) => within([x, y], g));

// ---- finding the way, for when he wanders by himself: the ground laid out as squares ----
const CELL = 14;
const COLS = Math.ceil(W / CELL), ROWS = Math.ceil(H / CELL);
const open = new Uint8Array(COLS * ROWS);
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


// ---- going into a place: its painting comes up, its ground is laid out, its doors are lit ----
const edges = new THREE.Group(); // "?mask" draws the edge of the ground, for whoever is marking out a new place
scene.add(edges);
const lay = (name: string): void => {
  place = name;
  here = PLACES[name];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) open[r * COLS + c] = standable((c + 0.5) * CELL, (r + 0.5) * CELL) ? 1 : 0;
  for (const r of rings) scene.remove(r);
  rings = here.doors.map((d) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(...d.glow), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    put(m, d.at[0], d.at[1], 2);
    scene.add(m);
    return m;
  });
  lamp.visible = !!here.lamp;
  if (here.lamp) put(lamp, here.lamp[0], here.lamp[1], 3);
  edges.clear();
  if (new URLSearchParams(location.search).has("mask")) for (const g of here.ground) edges.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(g.map(([x, y]) => new THREE.Vector3(x, -y, 40))), new THREE.LineBasicMaterial({ color: 0x40ffe0 })));
  history.replaceState(null, "", name === "yard" ? location.pathname + location.search : `${location.pathname}${location.search}#${name}`);
};

// ---- the view: the painting fills the screen, a little closer than it need be, and follows him ----
let show = 1; // screen dots for each dot of the painting
const eye = { x: here.start[0], y: here.start[1] };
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

// ---- his hands on it: the keyboard walks him (Felix, 2026-11-29: "love it. just make the movement
// with the keyboard instead though"). Arrow keys or W A S D; up is up the picture. A tap no longer
// sends him anywhere. A screen with no keyboard gets a thumb stick instead: hold anywhere and drag
// the way he should go, which is the same push in a direction that a key is.
const at = { x: here.start[0], y: here.start[1] };
let goal: Dot | null = null; // the next corner he is walking to, while he wanders by himself
let way: Dot[] = []; // and the corners after it
const send = (to: Dot): void => {
  way = wayTo([at.x, at.y], to);
  goal = way.shift() ?? null;
};
let touched = false;
const first = (): void => {
  if (touched) return;
  touched = true;
  goal = null;
  way = [];
  document.body.classList.add("touched");
};
const keys = new Set<string>();
const WALK = ["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"];
addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (!WALK.includes(k)) return;
  e.preventDefault(); // or the arrows scroll the page
  keys.add(k);
  first();
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => keys.clear()); // a key held while the window is left would walk him for ever
const stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 };
if (coarse) {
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
  document.getElementById("say")!.textContent = "Hold and drag to walk";
}

// ---- every frame ----
const clock = new THREE.Clock();
let facing = 0.6, stride = 0, pace = 0, walked = 0, leaving = "";
let idle = 0; // until someone takes hold he wanders, so the painting is never still
/** He is never left standing where there is no ground: a spot off it is moved to the nearest square of it.
 *  (On 11-29 the bench put him back inside the car's outline, where no step is allowed, and Felix was stuck.) */
const ground_ = (): void => {
  if (standable(at.x, at.y)) return;
  const k = nearest(at.x, at.y);
  if (k < 0) return;
  at.x = ((k % COLS) + 0.5) * CELL;
  at.y = (Math.floor(k / COLS) + 0.5) * CELL;
};
let busy = true; // between places, and until the first painting is up
let onDoor: Door | null = null; // the spot he is standing on: it does not take him again until he has stepped off it
const doorUnder = (): Door | null => here.doors.find((d) => Math.hypot(at.x - d.at[0], (at.y - d.at[1]) / Math.sin(TILT)) < d.reach * 0.8) ?? null;
/** Into another place: the picture closes, the new painting comes up, and he is standing where that door lets out. */
const go = async (name: string, arrive: Dot, first = false): Promise<void> => {
  busy = true;
  if (!first) document.body.classList.add("leaving");
  const [picture] = await Promise.all([pictureOf(name), new Promise((r) => setTimeout(r, first ? 0 : 700))]);
  lay(name);
  const paper = ground.material as THREE.MeshBasicMaterial;
  paper.map = picture;
  paper.needsUpdate = true;
  at.x = arrive[0];
  at.y = arrive[1];
  ground_();
  eye.x = at.x;
  eye.y = at.y;
  goal = null;
  way = [];
  pace = 0;
  onDoor = doorUnder();
  document.body.classList.remove("leaving");
  document.body.classList.add("ready");
  busy = false;
};
const frame = (): void => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;
  if (free && !touched && !goal && !busy) {
    idle -= dt;
    if (idle <= 0) {
      send(here.wander[Math.floor(Math.random() * here.wander.length)]);
      idle = 2.5;
    }
  }
  let want = 0;
  // the push he is given: a key is a whole push, the stick as much as it is leaned
  let mx = stick.dx, my = stick.dy;
  if (keys.has("arrowleft") || keys.has("a")) mx -= 1;
  if (keys.has("arrowright") || keys.has("d")) mx += 1;
  if (keys.has("arrowup") || keys.has("w")) my -= 1;
  if (keys.has("arrowdown") || keys.has("s")) my += 1;
  const push = Math.min(1, Math.hypot(mx, my));
  if (push > 0.1 && !leaving && !busy && !frozen) {
    want = push;
    const turn = Math.atan2(mx, -my) - facing;
    facing += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 12);
  } else if (goal && !leaving) {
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
  pace += (want * (riding ? 470 : 250) * size(at.y) - pace) * Math.min(1, dt * (riding ? 3 : 7)); // a car is faster, and slower to get going
  const sx = Math.sin(facing) * pace * dt, sy = -Math.cos(facing) * pace * dt * Math.sin(TILT);
  // a step onto ground is taken whole; if only part of it is ground he slides along the edge; if none, he stops
  if (!busy && !standable(at.x, at.y)) ground_(); // whatever put him off the ground, he is back on it
  if (standable(at.x + sx, at.y + sy)) (at.x += sx), (at.y += sy);
  else if (standable(at.x + sx, at.y)) at.x += sx;
  else if (standable(at.x, at.y + sy)) at.y += sy;
  else if (Math.hypot(sx, sy) > 0.01) {
    // straight on and along both walls are shut: he tries a little to either side, then more, and slides round
    for (const turn of [0.5, -0.5, 1.0, -1.0, 1.45, -1.45]) {
      const tx = sx * Math.cos(turn) - sy * Math.sin(turn), ty = sx * Math.sin(turn) + sy * Math.cos(turn);
      if (standable(at.x + tx, at.y + ty)) {
        at.x += tx;
        at.y += ty;
        break;
      }
    }
  }
  else if (goal) (goal = null), (way = []);
  walked += Math.hypot(sx, sy);
  stride += (pace / (TALL * size(at.y))) * dt * 4.2;
  const swing = Math.sin(stride) * Math.min(1, pace / 150);
  legL.rotation.x = swing * 0.8;
  legR.rotation.x = -swing * 0.8;
  armL.rotation.x = -swing * 0.65;
  armR.rotation.x = swing * 0.65;
  const big = (TALL * size(at.y)) / 1.13; // his height in the painting, for a boy 1.45 tall seen at this slant
  lean.scale.setScalar(big);
  put(lean, at.x, at.y, 10 + (at.y / H) * 300); // what stands lower in the painting is nearer the eye, and is drawn over what stands above
  lean.visible = !riding;
  carried.rotation.y += dt * 2.4;
  if (riding) Object.assign(riding, { x: at.x, y: at.y, facing, shown: true, where: place });
  for (const a of cast) {
    const here_ = a.shown && a.where === place;
    a.tip.visible = a.shade.visible = here_;
    if (!here_) continue;
    const m = metre(a.y);
    a.tip.scale.setScalar(m);
    put(a.tip, a.x, a.y, 10 + (a.y / H) * 300);
    a.body.rotation.y = -a.facing;
    a.shade.scale.set(m * 1.5 * a.wide, m * 0.6 * a.wide, 1);
    a.shade.rotation.z = -0.5;
    put(a.shade, a.x + m * 0.4, a.y + m * 0.2, 1);
    (a.shade.material as THREE.MeshBasicMaterial).opacity = 0.45 * inSun.value;
  }
  for (const g of glints) {
    g.m.visible = g.on && g.where === place;
    const beat = 1 + 0.25 * Math.sin(t * 4 + g.x);
    g.m.scale.set(70 * beat, 70 * beat * Math.sin(TILT), 1);
    put(g.m, g.x, g.y, 4);
  }
  for (const tick of ticks) tick(dt, t);
  // the beam on the spot, and the arrow when the spot is off the screen or a long way off
  beam.visible = !!aim && !frozen;
  let shown = false;
  if (aim && !frozen && !busy) {
    const tall = 150 + 14 * Math.sin(t * 3);
    beam.scale.set(60, tall, 1);
    put(beam, aim[0], aim[1] - tall / 2, 320);
    const sxp = (aim[0] - eye.x) * show + innerWidth / 2, syp = (aim[1] - eye.y) * show + innerHeight / 2;
    const off = sxp < 30 || syp < 70 || sxp > innerWidth - 30 || syp > innerHeight - 30;
    if (off) {
      const cx = innerWidth / 2, cy = innerHeight / 2, dx = sxp - cx, dy = syp - cy;
      const fit = Math.min((cx - 46) / Math.abs(dx || 1), (cy - 80) / Math.abs(dy || 1));
      arrow.style.left = `${cx + dx * fit}px`;
      arrow.style.top = `${cy + dy * fit}px`;
      arrow.style.transform = `translate(-50%, -50%) rotate(${Math.atan2(dy, dx) + Math.PI / 2}rad)`;
      shown = true;
    }
  }
  arrow.hidden = !shown;
  boy.position.y = Math.abs(Math.cos(stride)) * 0.03 * Math.min(1, pace / 150);
  boy.rotation.y = -facing;
  // his shadow lies down and to the right, away from the sun
  shadow.visible = !riding;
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
  here.doors.forEach((d, k) => {
    if (!rings[k]) return;
    const pulse = 1 + 0.08 * Math.sin(t * 2.4 + k);
    rings[k].scale.set(d.reach * pulse, d.reach * pulse * Math.sin(TILT), 1);
    (rings[k].material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.25 * Math.sin(t * 2.4 + k);
  });
  // Stepping onto a lit spot takes him through it: to another place, or into a nearer view. Only once
  // someone is walking him (while he wanders by himself he passes them by), and only on stepping onto
  // it: the spot he arrives on does not send him straight back.
  const under = doorUnder();
  if (!under) onDoor = null;
  else if (under !== onDoor && touched && !busy && !leaving && free) { // in the story a door opens when the story says so
    onDoor = under;
    if (under.place) void go(under.place, under.arrive ?? PLACES[under.place].start);
    else if (under.page) {
      leaving = under.page;
      document.body.classList.add("leaving");
      setTimeout(() => (location.href = leaving), 750);
    }
  }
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
// He begins in the yard. A nearer view sends him back to the spot outside its door ("#workshop"), and a
// page opened on a place's own name ("#road") begins there.
{
  const tag = location.hash.slice(1);
  const back = PLACES.yard.arrivals?.[tag];
  const begun = go(PLACES[tag] ? tag : "yard", back ?? (PLACES[tag] ?? PLACES.yard).start, true);
  // the story: chapter one, unless the address asks only for the places ("?free")
  const world: World = {
    K, at, flat, actor, glint,
    place: () => place,
    go: (name, arrive) => go(name, arrive ?? PLACES[name].start),
    busy: () => busy,
    each: (f) => void ticks.push(f),
    freeze: (b) => {
      frozen = b;
      keys.clear();
    },
    ride: (a) => {
      if (riding && !a) riding.shown = false;
      riding = a;
    },
    carry: (b) => void (carried.visible = b),
    point: (to) => void (aim = to),
    near: (x, y, r) => Math.hypot(at.x - x, (at.y - y) / Math.sin(TILT)) < r,
    standable,
  };
  if (!free) void begun.then(() => { first(); return chapterOne(world); });
}
// for the proof, and for whoever is looking over its shoulder
(window as unknown as { __yard: unknown }).__yard = {
  state: () => ({ place, x: at.x, y: at.y, walked, pace, touched, leaving, busy, aim }),
  // where a spot in the painting is on the screen, so a test can tap it
  screen: (x: number, y: number) => ({ x: (x - eye.x) * show + innerWidth / 2, y: (y - eye.y) * show + innerHeight / 2 }),
  doors: () => here.doors.map((d) => ({ x: d.at[0], y: d.at[1], to: d.place ?? d.page })),
  standable,
};
