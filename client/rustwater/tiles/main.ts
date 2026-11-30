import * as THREE from "three";
import { buildTile, TILE, type Built, type Block } from "./tile";
import { buildBoy } from "../boy";
import type { Paint } from "../boy";

// The tile world: a floating island for every square of the grid. Walk to an edge, solve a small
// challenge, and the next tile rises into place. Solved tiles stay (localStorage now, server later).
// (Felix, 2026-11-29: "procedurally generate the tiles and you expand your world by solving one tile
// at a time. we store the procedurally generated blocks of the map so they become fully explorable".)

const SEED = 20261129;
const STORE = "rustwater.tiles";
const GHOST_Y = -14;       // where an unsolved tile waits, below the world
const RISE_SPEED = 0.012;  // how fast a tile rises into place (0 → 1 per frame, eased)

// ---- occlusion fade: things between the camera and the boy go see-through ----
const boyNdc = new THREE.Vector3();
const boyNdcUniform = { value: boyNdc };

const patchOcclusion = (mat: THREE.Material): void => {
  if (mat instanceof THREE.MeshStandardMaterial) mat.alphaHash = true;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uBoyNdc = boyNdcUniform;
    shader.vertexShader = shader.vertexShader.replace(
      "void main() {",
      "varying vec3 vOccNdc;\nvoid main() {",
    );
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      "#include <project_vertex>\nvOccNdc = gl_Position.xyz / gl_Position.w;",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "void main() {",
      "uniform vec3 uBoyNdc;\nvarying vec3 vOccNdc;\nvoid main() {",
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <alphahash_fragment>",
      `{
        float _sd = length(vOccNdc.xy - uBoyNdc.xy);
        float _inFront = step(vOccNdc.z, uBoyNdc.z - 0.001);
        float _near = 1.0 - smoothstep(0.03, 0.11, _sd);
        diffuseColor.a *= 1.0 - _inFront * _near * 0.92;
      }
      #include <alphahash_fragment>`,
    );
  };
  mat.needsUpdate = true;
};

// ---- state ----
type Cell = { i: number; j: number; built: Built; solved: boolean; rising: number };
const cells = new Map<string, Cell>();
const key = (i: number, j: number): string => `${i},${j}`;
const saved = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(STORE) || "[]")); } catch { return new Set(); }
};
const save = (): void => {
  const won: string[] = [];
  for (const [k, c] of cells) if (c.solved) won.push(k);
  localStorage.setItem(STORE, JSON.stringify(won));
};

// ---- renderer ----
const canvas = document.getElementById("view") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.75;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x06100f);
scene.fog = new THREE.FogExp2(0x081614, 0.012);

// ---- camera: isometric from above, the way Felix asked ----
const frustum = 24;
let aspect = innerWidth / innerHeight;
const camera = new THREE.OrthographicCamera(-frustum * aspect / 2, frustum * aspect / 2, frustum / 2, -frustum / 2, 0.1, 200);
const ISO = Math.PI / 4, TILT = Math.atan(1 / Math.sqrt(2)); // true isometric
const camArm = 60;
const camDir = new THREE.Vector3(Math.sin(ISO) * Math.cos(TILT), Math.sin(TILT), Math.cos(ISO) * Math.cos(TILT)).normalize();
const camTarget = new THREE.Vector3(0, 0, 0);
const setCam = (): void => {
  camera.position.copy(camTarget).addScaledVector(camDir, camArm);
  camera.lookAt(camTarget);
};
setCam();

// ---- light: night with warm lamps ----
const ambient = new THREE.AmbientLight(0x1a2a40, 1.6);
scene.add(ambient);
const moon = new THREE.DirectionalLight(0x667799, 0.6);
moon.position.set(-20, 40, -10);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
const s = 50;
moon.shadow.camera.left = -s;
moon.shadow.camera.right = s;
moon.shadow.camera.top = s;
moon.shadow.camera.bottom = -s;
moon.shadow.camera.near = 1;
moon.shadow.camera.far = 120;
scene.add(moon, moon.target);

// ---- the boy ----
const boyGroup = new THREE.Group();
scene.add(boyGroup);
const flat: Paint = (r: number, g: number, b: number) =>
  new THREE.MeshStandardMaterial({ color: new THREE.Color(r, g, b), roughness: 0.8 });
buildBoy(boyGroup, flat);
boyGroup.position.set(0, 0.3, 0);
let boyAngle = 0; // facing direction (radians, 0 = +Z)
const boySpeed = 5.5; // metres per second

// ---- point lights near the boy (recycled as he moves) ----
const pointPool: THREE.PointLight[] = [];
for (let k = 0; k < 8; k++) {
  const p = new THREE.PointLight(0xcfe8ff, 2.5, 18, 1.4);
  p.visible = false;
  scene.add(p);
  pointPool.push(p);
}
const updateLights = (): void => {
  // gather every light within range, pick the nearest eight
  type Lit = { x: number; y: number; z: number; color: number; d: number };
  const near: Lit[] = [];
  const bx = boyGroup.position.x, bz = boyGroup.position.z;
  for (const c of cells.values()) {
    if (!c.solved && c.rising < 1) continue;
    for (const l of c.built.lights) {
      const d = Math.hypot(l.x - bx, l.z - bz);
      if (d < 24) near.push({ ...l, d });
    }
  }
  near.sort((a, b) => a.d - b.d);
  for (let k = 0; k < pointPool.length; k++) {
    const p = pointPool[k]!;
    if (k < near.length) {
      const l = near[k]!;
      p.position.set(l.x, l.y, l.z);
      p.color.set(l.color);
      p.visible = true;
    } else {
      p.visible = false;
    }
  }
};

// ---- tile management ----
const ensure = (i: number, j: number): Cell => {
  const k = key(i, j);
  let c = cells.get(k);
  if (c) return c;
  const built = buildTile(SEED, i, j);
  const solved = saved().has(k);
  built.group.position.y = solved ? 0 : GHOST_Y;
  // ghost tiles: dark and translucent
  if (!solved) {
    built.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const m = o.material as THREE.Material;
        if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshBasicMaterial) {
          m.transparent = true;
          m.opacity = 0.15;
        }
      }
    });
  }
  // shadows only on solved tiles
  built.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = solved; o.receiveShadow = solved; } });
  if (solved) built.group.traverse((o) => { if (o instanceof THREE.Mesh) patchOcclusion(o.material as THREE.Material); });
  scene.add(built.group);
  c = { i, j, built, solved, rising: solved ? 1 : 0 };
  cells.set(k, c);
  return c;
};
const ensureAround = (ci: number, cj: number): void => {
  for (let di = -1; di <= 1; di++)
    for (let dj = -1; dj <= 1; dj++)
      ensure(ci + di, cj + dj);
};
// solve (0,0) on first visit
const origin = key(0, 0);
if (!saved().has(origin)) { const s = saved(); s.add(origin); localStorage.setItem(STORE, JSON.stringify([...s])); }
ensureAround(0, 0);

// ---- keyboard ----
const keys: Record<string, boolean> = {};
addEventListener("keydown", (e) => { keys[e.key] = true; document.body.classList.add("touched"); });
addEventListener("keyup", (e) => { keys[e.key] = false; });
const dir = (): [number, number] => {
  let dx = 0, dz = 0;
  if (keys["ArrowUp"] || keys["w"] || keys["W"]) dz -= 1;
  if (keys["ArrowDown"] || keys["s"] || keys["S"]) dz += 1;
  if (keys["ArrowLeft"] || keys["a"] || keys["A"]) dx -= 1;
  if (keys["ArrowRight"] || keys["d"] || keys["D"]) dx += 1;
  if (!dx && !dz) return [0, 0];
  // remap to screen: isometric axes
  const len = Math.hypot(dx, dz);
  const nx = dx / len, nz = dz / len;
  // screen right → world (+x, +z); screen up → world (-x, +z) rotated by ISO
  const wx = (nx - nz) * Math.SQRT1_2, wz = (nx + nz) * Math.SQRT1_2;
  return [wx, wz];
};

// ---- collision ----
const blocked = (x: number, z: number, r: number): boolean => {
  for (const c of cells.values()) {
    if (!c.solved && c.rising < 1) continue;
    for (const b of c.built.blocks) {
      if (Math.hypot(b.x - x, b.z - z) < b.r + r) return true;
    }
  }
  return false;
};
// is the boy on solved ground?
const onGround = (x: number, z: number): boolean => {
  const ci = Math.round(x / TILE), cj = Math.round(z / TILE);
  const c = cells.get(key(ci, cj));
  if (!c || (!c.solved && c.rising < 1)) return false;
  const lx = x - ci * TILE, lz = z - cj * TILE;
  return Math.abs(lx) <= TILE / 2 && Math.abs(lz) <= TILE / 2;
};

// ---- challenges: four visual games, one per tile (seeded so the same tile always gets the same kind) ----
const taskEl = document.getElementById("task")!;
const taskSay = document.getElementById("task-say")!;
const pileLeft = document.getElementById("pile-left") as HTMLCanvasElement;
const pileRight = document.getElementById("pile-right") as HTMLCanvasElement;
const trayEl = document.getElementById("tray")!;
const taskLeave = document.getElementById("task-leave")!;

type ChallengeKind = "pile" | "tower" | "stones" | "trail";
const CHALLENGE_KINDS: ChallengeKind[] = ["pile", "tower", "stones", "trail"];
const CHALLENGE_PROMPTS: Record<ChallengeKind, string> = {
  pile: "Pick the bigger pile",
  tower: "Pick the taller tower",
  stones: "Pick the heavier side",
  trail: "Pick the longer trail",
};
const challengeKind = (i: number, j: number): ChallengeKind => {
  const s = (SEED ^ Math.imul(i * 374761393 + j * 668265263, 1274126177)) >>> 0;
  return CHALLENGE_KINDS[s % CHALLENGE_KINDS.length]!;
};

type Challenge = { i: number; j: number; kind: ChallengeKind; left: number; right: number; score: number; need: number; done: boolean };
let challenge: Challenge | null = null;

const drawPile = (cvs: HTMLCanvasElement, n: number): void => {
  const ctx = cvs.getContext("2d")!;
  const w = cvs.width, h = cvs.height;
  ctx.clearRect(0, 0, w, h);
  let s = (Math.random() * 999 + 1) | 0;
  const rnd = (): number => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0), (s >>> 8) / 16777216);
  const r = Math.min(w, h) * 0.12;
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2, d = rnd() * (w / 2 - r * 1.5);
    const x = w / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `hsl(${150 + rnd() * 30}, ${50 + rnd() * 20}%, ${55 + rnd() * 20}%)`;
    ctx.fill();
  }
};
const drawTower = (cvs: HTMLCanvasElement, n: number): void => {
  const ctx = cvs.getContext("2d")!;
  const w = cvs.width, h = cvs.height;
  ctx.clearRect(0, 0, w, h);
  let s = (Math.random() * 999 + 1) | 0;
  const rnd = (): number => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0), (s >>> 8) / 16777216);
  const blockH = Math.min((h * 0.75) / n, h * 0.11);
  const baseY = h * 0.88;
  for (let k = 0; k < n; k++) {
    const bw = w * (0.3 + rnd() * 0.35);
    const x = (w - bw) / 2;
    const y = baseY - (k + 1) * blockH;
    ctx.fillStyle = `hsl(${30 + rnd() * 50}, ${50 + rnd() * 20}%, ${40 + rnd() * 25}%)`;
    ctx.beginPath();
    ctx.roundRect(x, y, bw, blockH - 3, 4);
    ctx.fill();
  }
};
const drawStones = (cvs: HTMLCanvasElement, n: number): void => {
  const ctx = cvs.getContext("2d")!;
  const w = cvs.width, h = cvs.height;
  ctx.clearRect(0, 0, w, h);
  let s = (Math.random() * 999 + 1) | 0;
  const rnd = (): number => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0), (s >>> 8) / 16777216);
  for (let k = 0; k < n; k++) {
    const r = Math.min(w, h) * (0.06 + rnd() * 0.1);
    const a = rnd() * Math.PI * 2, d = rnd() * (w / 2 - r * 2);
    const x = w / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = `hsl(${200 + rnd() * 40}, ${35 + rnd() * 20}%, ${50 + rnd() * 20}%)`;
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
};
const drawTrail = (cvs: HTMLCanvasElement, n: number): void => {
  const ctx = cvs.getContext("2d")!;
  const w = cvs.width, h = cvs.height;
  ctx.clearRect(0, 0, w, h);
  let s = (Math.random() * 999 + 1) | 0;
  const rnd = (): number => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0), (s >>> 8) / 16777216);
  const r = Math.min(w, h) * 0.045;
  const step = r * 3.2;
  let x = w / 2, y = h * 0.82;
  const pts: [number, number][] = [[x, y]];
  for (let k = 0; k < n; k++) {
    const angle = -Math.PI / 2 + (rnd() - 0.5) * Math.PI;
    x = Math.max(r * 3, Math.min(w - r * 3, x + Math.cos(angle) * step));
    y = Math.max(r * 3, Math.min(h - r * 3, y + Math.sin(angle) * step));
    pts.push([x, y]);
  }
  ctx.strokeStyle = `hsl(${260 + rnd() * 50}, 50%, 55%)`;
  ctx.lineWidth = r * 0.8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(pts[0]![0], pts[0]![1]);
  for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k]![0], pts[k]![1]);
  ctx.stroke();
  for (const [px, py] of pts) {
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = `hsl(${260 + rnd() * 50}, 55%, 65%)`;
    ctx.fill();
  }
};
const DRAW: Record<ChallengeKind, (cvs: HTMLCanvasElement, n: number) => void> = { pile: drawPile, tower: drawTower, stones: drawStones, trail: drawTrail };
const RANGES: Record<ChallengeKind, [number, number]> = { pile: [2, 9], tower: [3, 10], stones: [3, 8], trail: [4, 12] };

const beginChallenge = (i: number, j: number): void => {
  const need = 3;
  const kind = challengeKind(i, j);
  const [lo, hi] = RANGES[kind];
  const left = lo + Math.floor(Math.random() * (hi - lo + 1));
  let right = lo + Math.floor(Math.random() * (hi - lo + 1));
  while (right === left) right = lo + Math.floor(Math.random() * (hi - lo + 1));
  challenge = { i, j, kind, left, right, score: 0, need, done: false };
  trayEl.textContent = "";
  taskSay.textContent = CHALLENGE_PROMPTS[kind];
  DRAW[kind](pileLeft, left);
  DRAW[kind](pileRight, right);
  taskEl.hidden = false;
  pileLeft.classList.remove("yes", "no");
  pileRight.classList.remove("yes", "no");
};
const nextRound = (): void => {
  if (!challenge) return;
  pileLeft.classList.remove("yes");
  pileRight.classList.remove("yes");
  const [lo, hi] = RANGES[challenge.kind];
  challenge.left = lo + Math.floor(Math.random() * (hi - lo + 1));
  challenge.right = lo + Math.floor(Math.random() * (hi - lo + 1));
  while (challenge.right === challenge.left) challenge.right = lo + Math.floor(Math.random() * (hi - lo + 1));
  DRAW[challenge.kind](pileLeft, challenge.left);
  DRAW[challenge.kind](pileRight, challenge.right);
};
const pick = (which: "left" | "right"): void => {
  if (!challenge || challenge.done) return;
  const chose = which === "left" ? challenge.left : challenge.right;
  const other = which === "left" ? challenge.right : challenge.left;
  const right = chose > other;
  const btn = which === "left" ? pileLeft : pileRight;
  if (right) {
    btn.classList.add("yes");
    challenge.score++;
    trayEl.textContent = "★".repeat(challenge.score);
    if (challenge.score >= challenge.need) {
      challenge.done = true;
      solveTile(challenge.i, challenge.j);
      setTimeout(() => { taskEl.hidden = true; challenge = null; }, 600);
      return;
    }
    setTimeout(nextRound, 500);
  } else {
    btn.classList.add("no");
    setTimeout(() => btn.classList.remove("no"), 400);
  }
};
pileLeft.addEventListener("pointerup", () => pick("left"));
pileRight.addEventListener("pointerup", () => pick("right"));
taskLeave.addEventListener("pointerup", () => { taskEl.hidden = true; challenge = null; });

const solveTile = (i: number, j: number): void => {
  const c = ensure(i, j);
  if (c.solved) return;
  c.solved = true;
  c.rising = 0;
  c.built.group.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const m = o.material as THREE.Material;
      if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshBasicMaterial) {
        m.transparent = false;
        m.opacity = 1;
      }
      o.castShadow = true;
      o.receiveShadow = true;
      patchOcclusion(m);
    }
  });
  save();
  ensureAround(i, j);
  updateCount();
};

// ---- HUD ----
const countEl = document.getElementById("count")!;
const sayEl = document.getElementById("say")!;
sayEl.textContent = "Arrow keys to walk";
const updateCount = (): void => {
  let n = 0;
  for (const c of cells.values()) if (c.solved) n++;
  countEl.textContent = `${n} tile${n === 1 ? "" : "s"} explored`;
};
updateCount();

// ---- Look button: reset camera behind the boy ----
document.getElementById("look")!.addEventListener("pointerup", () => {
  // just re-centre
  camTarget.set(boyGroup.position.x, 0, boyGroup.position.z);
  setCam();
});

// ---- edge detection: when the boy reaches a tile boundary, offer the challenge ----
let lastTile = key(0, 0);
let lastEnsured = key(0, 0);
const checkEdge = (): void => {
  const bx = boyGroup.position.x, bz = boyGroup.position.z;
  const ci = Math.round(bx / TILE), cj = Math.round(bz / TILE);
  const tk = key(ci, cj);
  if (tk !== lastTile) {
    lastTile = tk;
    const c = cells.get(tk);
    if (c && !c.solved && !challenge) {
      beginChallenge(ci, cj);
    }
  }
  // also check if near an unsolved neighbour
  const lx = bx - ci * TILE, lz = bz - cj * TILE;
  const edge = TILE / 2 - 1.2;
  if (!challenge) {
    if (lx > edge) { const n = cells.get(key(ci + 1, cj)); if (n && !n.solved) beginChallenge(ci + 1, cj); }
    if (lx < -edge) { const n = cells.get(key(ci - 1, cj)); if (n && !n.solved) beginChallenge(ci - 1, cj); }
    if (lz > edge) { const n = cells.get(key(ci, cj + 1)); if (n && !n.solved) beginChallenge(ci, cj + 1); }
    if (lz < -edge) { const n = cells.get(key(ci, cj - 1)); if (n && !n.solved) beginChallenge(ci, cj - 1); }
  }
};

// ---- resize ----
const resize = (): void => {
  const w = innerWidth, h = innerHeight;
  aspect = w / h;
  camera.left = -frustum * aspect / 2;
  camera.right = frustum * aspect / 2;
  camera.top = frustum / 2;
  camera.bottom = -frustum / 2;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
};
addEventListener("resize", resize);
resize();

// ---- loop ----
let prev = 0;
const loop = (now: number): void => {
  requestAnimationFrame(loop);
  const dt = Math.min((now - prev) / 1000, 0.05);
  prev = now;

  // move the boy
  if (!challenge) {
    const [dx, dz] = dir();
    if (dx || dz) {
      const nx = boyGroup.position.x + dx * boySpeed * dt;
      const nz = boyGroup.position.z + dz * boySpeed * dt;
      const r = 0.35;
      // only move if on ground and not blocked
      if (onGround(nx, nz) && !blocked(nx, nz, r)) {
        boyGroup.position.x = nx;
        boyGroup.position.z = nz;
        boyAngle = Math.atan2(dx, dz);
        boyGroup.rotation.y = boyAngle;
      } else if (onGround(nx, boyGroup.position.z) && !blocked(nx, boyGroup.position.z, r)) {
        boyGroup.position.x = nx;
        boyAngle = Math.atan2(dx, 0);
        boyGroup.rotation.y = boyAngle;
      } else if (onGround(boyGroup.position.x, nz) && !blocked(boyGroup.position.x, nz, r)) {
        boyGroup.position.z = nz;
        boyAngle = Math.atan2(0, dz);
        boyGroup.rotation.y = boyAngle;
      }
    }
  }

  // camera follows
  camTarget.lerp(new THREE.Vector3(boyGroup.position.x, 0, boyGroup.position.z), 3 * dt);
  setCam();

  // rising tiles
  for (const c of cells.values()) {
    if (c.solved && c.rising < 1) {
      c.rising = Math.min(1, c.rising + RISE_SPEED);
      const t = 1 - (1 - c.rising) ** 3; // ease out cubic
      c.built.group.position.y = GHOST_Y * (1 - t);
    }
  }

  checkEdge();
  updateLights();

  // update the boy's screen-space position so occluding geometry fades
  boyNdc.set(boyGroup.position.x, 1.0, boyGroup.position.z).project(camera);

  // ensure tiles around the boy (only when his tile changes)
  const ci = Math.round(boyGroup.position.x / TILE), cj = Math.round(boyGroup.position.z / TILE);
  const tk = key(ci, cj);
  if (tk !== lastEnsured) { lastEnsured = tk; ensureAround(ci, cj); }

  renderer.render(scene, camera);
};
requestAnimationFrame(loop);

// veil
requestAnimationFrame(() => document.body.classList.add("ready"));

// debug
(window as any).__tiles = {
  state: () => {
    const solved: string[] = [];
    for (const [k, c] of cells) if (c.solved) solved.push(k);
    return { boy: { x: boyGroup.position.x.toFixed(1), z: boyGroup.position.z.toFixed(1) }, solved, challenge: challenge ? { i: challenge.i, j: challenge.j, score: challenge.score } : null, cells: cells.size };
  },
  solve: (i: number, j: number) => solveTile(i, j),
  goto: (x: number, z: number) => { boyGroup.position.set(x, 0.3, z); },
};
