import { Rng } from "./rng";
import { type Mastery, type Pick, level, mathAsk, mathPick, need } from "./curriculum";
import type { Echo, Pack } from "./content";
import type { SiteDef, Subject } from "./world";

// One concept carries every lesson: a Challenge. It is a place in the world
// with a spec (what was generated for it) and a state (how far the players
// have got). None of them is a quiz (Felix, 2026-11-28: "its too boring …
// going through the story line requires actual problem solving and
// reasoning that a 3rd grader should have"). Each is something he works out
// and then does with his body:
//
//   stones   a number maze: find a path across, stepping only on stones that fit the rule
//   targets  shoot four totems in the right order (smallest to largest, first to last)
//   mirrors  turn mirrors so a beam of light bounces onto the crystal, at real angles
//   flow     choose a cart's speed for each second so the distance adds up (the integral, alive)
//   echo     walk a person's scattered memories back into order
//   mixing   mix paint at a bench until the statue has its colors back   (a game he steps into)
//   race     a cart race against a Murk, with a gate of answers every stretch  (a game he steps into)
//
// The Echo's memories are also a game he steps into: cards to put in order.
//
// Everything here is plain data and pure functions, so the server and an
// offline browser run exactly the same rules.

export interface MazeCell { label: string; ok: boolean; note: string }
export interface StonesSpec { kind: "stones"; rule: string; cells: MazeCell[]; skill: string; why: string }
export interface StonesState { lit: number[]; broken: number[] }

/** steps are in the right order; shown[i] says which step totem (or plate) i carries */
export interface OrderSpec { kind: "targets"; prompt: string; steps: string[]; shown: number[]; skill: string; why: string; icons?: string[] }
export interface OrderState { next: number; done: number[] }

/** A lamp, mirrors that turn, and a crystal to light. Angles are real: nothing snaps to a grid. */
export interface MirrorsSpec {
  kind: "mirrors";
  lamp: { x: number; z: number };
  aim: number; // the direction the lamp shines, radians
  mirrors: Array<{ x: number; z: number }>;
  crystal: { x: number; z: number };
}
/** each mirror's turn, in steps of MIRRORS.step degrees */
export interface MirrorsState { turn: number[] }

/** Calculus without the symbols: choose a speed for each second so the distance adds up to the gap. */
/**
 * The ratchet door: a bolt on a notched rail, thrown along it by stepping on stones. Each stone throws
 * it its own fixed length; it has to come to rest exactly in the lock. Too far and it strikes the end
 * and springs back; a broken notch will not hold it. Nothing is written on it: no numbers, no sums.
 * What he is doing is finding which equal jumps land where (multiples, and what divides what), by
 * trying. Felix, 2026-11-28: "the challenges are too obviously homework problem. I want it to be
 * invisible ... first principles and just be fun interactively".
 */
export interface RatchetSpec { kind: "ratchet"; target: number; pads: number[]; broken: number[] }
export interface RatchetState { at: number; used: number[] }
export const RATCHET = { spacing: 3.6, touch: 1.5, z: 5 };
/** where each throwing stone stands; one past the last is the stone that pulls the bolt back */
export function ratchetPos(i: number, count: number): { x: number; z: number } {
  return { x: (i - count / 2) * RATCHET.spacing, z: RATCHET.z };
}
/** Where a throw from `at` leaves the bolt: in a notch, or back at the start with the reason. */
export function ratchetThrow(spec: RatchetSpec, at: number, pad: number): { at: number; why: "ok" | "over" | "broken" } {
  const to = at + pad;
  if (to > spec.target) return { at: 0, why: "over" };
  if (spec.broken.includes(to)) return { at: 0, why: "broken" };
  return { at: to, why: "ok" };
}
/** The fewest throws that land it in the lock, as the stones to step on, or null if none can. */
export function ratchetWay(spec: RatchetSpec): number[] | null {
  const from = new Map<number, { prev: number; pad: number }>([[0, { prev: -1, pad: -1 }]]);
  const queue = [0];
  while (queue.length) {
    const at = queue.shift()!;
    if (at === spec.target) {
      const way: number[] = [];
      for (let k = at; k > 0; k = from.get(k)!.prev) way.unshift(from.get(k)!.pad);
      return way;
    }
    spec.pads.forEach((p, i) => {
      const next = ratchetThrow(spec, at, p);
      if (next.why === "ok" && !from.has(next.at)) {
        from.set(next.at, { prev: at, pad: i });
        queue.push(next.at);
      }
    });
  }
  return null;
}

export interface FlowSpec { kind: "flow"; gap: number; seconds: number; max: number }
export interface FlowState { bars: number[] }

export interface EchoSpec { kind: "echo"; echo: Echo; shown: number[] }
export type EchoState = OrderState;

export interface MixRound { want: string; ask: string; skill: string }
export interface MixingSpec { kind: "mixing"; paints: string[]; rounds: MixRound[] }
export interface MixingState { round: number }

/**
 * A cart race against a Murk, played as a game of its own. Gates stand across the three lanes,
 * each carrying an answer; the right gate is a burst of speed, a wrong one a stall.
 */
/**
 * The Lantern Run. The track is broken by gaps; before each gap every lane has a ramp, and the three
 * ramps are different lengths. How far the car flies is the ramp's length times the gear it is in, and
 * he sees where that lands before he commits: a ghost of the jump is drawn ahead of him. Nothing is
 * asked and nothing is written: he picks a ramp and a gear until the ghost lands on the far side, and
 * finds for himself that gear 3 on a ramp of 2 carries as far as gear 2 on a ramp of 3. (The gates
 * used to carry sums, "3 x 2 = ?", with three answers to drive through: a quiz at speed.)
 */
export interface RaceJump { gap: number; ramps: number[] }
export interface RaceSpec { kind: "race"; jumps: RaceJump[] }
export interface RaceState { won: boolean }
export const RACE = { gates: 6, needRight: 4, gears: 3 };
/** how far a jump carries: the ramp's length, taken once for each gear */
export const raceThrow = (jump: RaceJump, lane: number, gear: number): number => (jump.ramps[lane] ?? 0) * gear;

/** Some locks are worked in the room. These are stepped into and played. */
export const MINI_KINDS = ["race", "mixing", "echo"] as const;
export const isMini = (kind: string): boolean => (MINI_KINDS as readonly string[]).includes(kind);

export type Spec = RatchetSpec | RaceSpec | StonesSpec | FlowSpec | OrderSpec | MirrorsSpec | EchoSpec | MixingSpec;
export type State = RatchetState | RaceState | StonesState | FlowState | OrderState | MirrorsState | MixingState;

/** A page of the Atlas. `formal` is how a mathematician or scientist writes down what he just did. */
export interface PageInfo { title: string; subject: Subject; fact: string; formal?: string }

// ---- where things stand inside a site, in the site's own coordinates ----

export const STONES = { cols: 5, rows: 5, tile: 2.4, startZ: 8.4 };
export function stoneCenter(c: number, r: number): { x: number; z: number } {
  return { x: (c - 2) * STONES.tile, z: (2 - r) * STONES.tile };
}
export function stoneAt(x: number, z: number): { c: number; r: number } | null {
  const c = Math.floor(x / STONES.tile + 2.5);
  const r = Math.floor(2.5 - z / STONES.tile);
  if (c < 0 || c >= STONES.cols || r < 0 || r >= STONES.rows) return null;
  return { c, r };
}

export const TARGETS = { z: -7.5, spread: 4.2, radius: 1.25, standZ: 6 };
export function targetPos(i: number, count: number): { x: number; z: number } {
  return { x: (i - (count - 1) / 2) * TARGETS.spread, z: TARGETS.z + Math.abs(i - (count - 1) / 2) * 0.9 };
}

export const MIRRORS = { step: 15, half: 1.5, crystal: 1.0, reach: 26 };

export const FLOW = { spacing: 3.4, touch: 1.5, z: 4.5 };
/** where the stone for each second stands; one past the last second is the stone that sends the cart */
export function flowPos(i: number, count: number): { x: number; z: number } {
  return { x: (i - (count - 1) / 2) * FLOW.spacing, z: FLOW.z };
}

export const ECHO = { x: 0, z: -5.5, talk: 4.4, touch: 1.6 };
/** the four memory stones laid out before an Echo */
export function memoryPos(i: number): { x: number; z: number } {
  return { x: (i - 1.5) * 4.4, z: 2.6 - Math.abs(i - 1.5) * 1.3 };
}

export const MIXING = { ring: 8.2, touch: 1.7, statue: 1.5 };
export function fountainPos(i: number, count: number): { x: number; z: number } {
  const a = Math.PI / 2 + (i / count) * Math.PI * 2;
  return { x: Math.cos(a) * MIXING.ring, z: Math.sin(a) * MIXING.ring };
}

// ---- paint ----

export const PAINT_HEX: Record<string, number> = {
  red: 0xe5392f, yellow: 0xf7d21e, blue: 0x2f62e0, white: 0xf7f4ea, black: 0x2a2730,
  orange: 0xf58a1f, green: 0x3fae49, purple: 0x8a42c9,
  pink: 0xf79ab2, "light blue": 0x8fc4f5, "pale yellow": 0xfaf0a6,
  maroon: 0x7a1f24, navy: 0x1c2d6b, olive: 0x7c7a26, gray: 0x8e8c92,
  nothing: 0xb9b6ae,
};

const MIX: Record<string, string> = {
  "red+yellow": "orange", "blue+yellow": "green", "blue+red": "purple",
  "red+white": "pink", "blue+white": "light blue", "white+yellow": "pale yellow",
  "black+red": "maroon", "black+blue": "navy", "black+yellow": "olive", "black+white": "gray",
};

export function mixName(brush: string[]): string {
  if (brush.length === 0) return "nothing";
  if (brush.length === 1) return brush[0]!;
  return MIX[brush.slice().sort().join("+")] ?? "nothing";
}

export function recipe(color: string): string[] {
  for (const [k, v] of Object.entries(MIX)) if (v === color) return k.split("+");
  return [color];
}

/** Walking into a fountain: two paints mix, a third starts the blade over. */
export function dip(brush: string[], paint: string): string[] {
  if (brush.includes(paint)) return brush;
  if (brush.length >= 2) return [paint];
  return [...brush, paint];
}

const COMPLEMENT: Record<string, string> = { red: "green", blue: "orange", yellow: "purple" };

// ---- mirrors ----

const DEG = Math.PI / 180;

export interface Beam {
  points: Array<{ x: number; z: number }>;
  /** at each mirror the beam touched: where, and the angle it came in at (which is the angle it left at) */
  bounces: Array<{ x: number; z: number; angle: number }>;
  hit: boolean;
}

/** Follow the light: off each mirror at the angle it arrived, until it finds the crystal or leaves. */
export function traceBeam(spec: MirrorsSpec, state: MirrorsState): Beam {
  let ox = spec.lamp.x;
  let oz = spec.lamp.z;
  let dx = Math.cos(spec.aim);
  let dz = Math.sin(spec.aim);
  const beam: Beam = { points: [{ x: ox, z: oz }], bounces: [], hit: false };
  let last = -1;
  for (let bounce = 0; bounce < 6; bounce++) {
    let best = MIRRORS.reach;
    let which = -2;
    // the crystal: a circle
    const cx = spec.crystal.x - ox;
    const cz = spec.crystal.z - oz;
    const along = cx * dx + cz * dz;
    const off = Math.abs(cx * dz - cz * dx);
    if (along > 0 && off < MIRRORS.crystal && along < best) {
      best = along;
      which = -1;
    }
    // each mirror: a short line through its center
    spec.mirrors.forEach((m, i) => {
      if (i === last) return;
      const a = state.turn[i]! * MIRRORS.step * DEG;
      const ux = Math.cos(a);
      const uz = Math.sin(a);
      const det = dx * -uz - dz * -ux;
      if (Math.abs(det) < 1e-6) return; // edge on: the light slips past
      const px = m.x - ox;
      const pz = m.z - oz;
      const t = (px * -uz - pz * -ux) / det;
      const sAlong = (dx * pz - dz * px) / det;
      if (t > 0.05 && t < best && Math.abs(sAlong) <= MIRRORS.half) {
        best = t;
        which = i;
      }
    });
    ox += dx * best;
    oz += dz * best;
    beam.points.push({ x: ox, z: oz });
    if (which === -1) {
      beam.hit = true;
      return beam;
    }
    if (which < 0) return beam;
    const a = state.turn[which]! * MIRRORS.step * DEG;
    const nx = -Math.sin(a);
    const nz = Math.cos(a);
    const dot = dx * nx + dz * nz;
    beam.bounces.push({ x: ox, z: oz, angle: Math.round(Math.acos(Math.min(1, Math.abs(dot))) / DEG) });
    dx -= 2 * dot * nx;
    dz -= 2 * dot * nz;
    last = which;
  }
  return beam;
}

function makeMirrors(rng: Rng, lvl: number): { spec: MirrorsSpec; state: MirrorsState } {
  const steps = 180 / MIRRORS.step;
  const count = lvl === 0 ? 1 : 2;
  for (let attempt = 0; attempt < 2000; attempt++) {
    const la = rng.range(0, Math.PI * 2);
    const lamp = { x: Math.cos(la) * 9.5, z: Math.sin(la) * 9.5 };
    const mirrors: Array<{ x: number; z: number }> = [];
    const solution: number[] = [];
    let from = lamp;
    let ok = true;
    let dir = 0;
    for (let k = 0; k < count && ok; k++) {
      // the first mirror sits somewhere across the floor; a second one sits along the first one's reflection
      const m = k === 0 ? { x: rng.range(-5, 5), z: rng.range(-5, 5) } : { x: from.x + Math.cos(dir) * rng.range(5, 8), z: from.z + Math.sin(dir) * rng.range(5, 8) };
      if (Math.hypot(m.x, m.z) > 9.5 || Math.hypot(m.x - lamp.x, m.z - lamp.z) < 5 || mirrors.some((o) => Math.hypot(o.x - m.x, o.z - m.z) < 4)) {
        ok = false;
        break;
      }
      const inDir = k === 0 ? Math.atan2(m.z - lamp.z, m.x - lamp.x) : dir;
      const turn = rng.int(0, steps - 1);
      const a = turn * MIRRORS.step * DEG;
      const nx = -Math.sin(a);
      const nz = Math.cos(a);
      const dot = Math.cos(inDir) * nx + Math.sin(inDir) * nz;
      const inc = Math.acos(Math.min(1, Math.abs(dot))) / DEG;
      if (inc < 15 || inc > 65) {
        ok = false;
        break;
      }
      mirrors.push(m);
      solution.push(turn);
      dir = Math.atan2(Math.sin(inDir) - 2 * dot * nz, Math.cos(inDir) - 2 * dot * nx);
      from = m;
    }
    if (!ok) continue;
    const far = rng.range(5.5, 8.5);
    const crystal = { x: from.x + Math.cos(dir) * far, z: from.z + Math.sin(dir) * far };
    if (Math.hypot(crystal.x, crystal.z) > 10.5 || Math.hypot(crystal.x - lamp.x, crystal.z - lamp.z) < 4) continue;
    if (mirrors.some((m) => Math.hypot(m.x - crystal.x, m.z - crystal.z) < 3.5)) continue;
    const spec: MirrorsSpec = { kind: "mirrors", lamp, aim: Math.atan2(mirrors[0]!.z - lamp.z, mirrors[0]!.x - lamp.x), mirrors, crystal };
    if (!traceBeam(spec, { turn: solution }).hit) continue;
    // turn them away from the answer, and make sure the crystal starts dark
    const turn = solution.map((t) => (t + rng.int(2, steps - 2)) % steps);
    if (traceBeam(spec, { turn }).hit) continue;
    return { spec, state: { turn } };
  }
  throw new Error("could not make a mirror puzzle");
}

// ---- the rolling bridge: speed, second by second ----

/**
 * Why a plan of speeds does not work yet, or null if it carries the bridge exactly across. The only rule
 * is the one on the screen: the speeds, second by second, add up to the gap. (There was a second rule,
 * that speed may change by only one each second. It was said once in a line that faded, and a plan
 * that plainly added up sat there shut: Felix, 2026-11-28, of 1 + 3 + 2 + 1 = 7 on a gap of 7:
 * "isnt' this solved?")
 */
export function flowFault(spec: FlowSpec, bars: number[]): "short" | "long" | null {
  const total = bars.reduce((a, b) => a + b, 0);
  return total > spec.gap ? "long" : total < spec.gap ? "short" : null;
}

function makeRatchet(rng: Rng, lvl: number): { spec: RatchetSpec; state: RatchetState } {
  for (;;) {
    // three stones with three different throws; the lock sits where one of them lands if it is used alone
    const pads = rng.shuffle([2, 3, 4, 5, 6]).slice(0, 3);
    const lead = rng.pick(pads);
    const target = lead * rng.int(3, lvl === 0 ? 4 : 5);
    if (target < 10 || target > 24) continue;
    // later on, a notch or two is broken, and on the very path the plain answer takes: now the throws have to be mixed
    const broken: number[] = [];
    if (lvl >= 1) {
      broken.push(lead * rng.int(1, target / lead - 1));
      if (lvl >= 2) {
        const other = rng.int(2, target - 1);
        if (!broken.includes(other)) broken.push(other);
      }
    }
    const spec: RatchetSpec = { kind: "ratchet", target, pads, broken: broken.sort((a, b) => a - b) };
    // it can be done, and never by one step on one stone
    const way = ratchetWay(spec);
    if (way && way.length >= 2) return { spec, state: { at: 0, used: [] } };
  }
}

function makeFlow(rng: Rng, lvl: number): { spec: FlowSpec; state: FlowState } {
  const seconds = lvl === 0 ? 4 : 5;
  const max = 5;
  for (;;) {
    const bars = [rng.int(0, 1)];
    while (bars.length < seconds) bars.push(Math.min(max, Math.max(0, bars[bars.length - 1]! + rng.pick([-1, 0, 1, 1]))));
    const gap = bars.reduce((a, b) => a + b, 0);
    if (gap >= seconds + 2) return { spec: { kind: "flow", gap, seconds, max }, state: { bars: bars.map(() => 0) } };
  }
}

// ---- the number maze ----

const TABLES = [[2, 5, 10], [3, 4, 6], [6, 7, 8, 9]] as const;

/** A rule, and a way to make a stone that fits it and one that does not. */
function mazeRule(rng: Rng, mastery: Mastery): { skill: string; rule: string; why: string; yes(): MazeCell; no(): MazeCell } {
  const skill = rng.weighted(["math.multiples", "math.multiply", "math.addsub", "math.divide"], (k) => need(mastery, k));
  const lvl = level(mastery, skill);
  if (skill === "math.multiples") {
    const n = rng.pick(TABLES[lvl]);
    return {
      skill, rule: `Step only on multiples of ${n}`,
      why: `A multiple of ${n} is a number you land on when you count by ${n}s: ${n}, ${n * 2}, ${n * 3}, ${n * 4}…`,
      yes: () => ({ label: String(n * rng.int(2, 12)), ok: true, note: "" }),
      no: () => {
        const v = n * rng.int(2, 12) + rng.int(1, n - 1);
        return { label: String(v), ok: false, note: `${v} is not a multiple of ${n}. Counting by ${n}s you pass ${v - (v % n)} and then ${v - (v % n) + n}.` };
      },
    };
  }
  if (skill === "math.multiply") {
    const pairs: Array<[number, number]> = [];
    const max = lvl === 0 ? 6 : lvl === 1 ? 9 : 12;
    for (let a = 2; a <= max; a++) for (let b = a; b <= max; b++) pairs.push([a, b]);
    const byValue = new Map<number, Array<[number, number]>>();
    for (const p of pairs) byValue.set(p[0] * p[1], [...(byValue.get(p[0] * p[1]) ?? []), p]);
    const rich = [...byValue.entries()].filter(([, v]) => v.length >= 2);
    const [target, ways] = rng.pick(rich);
    return {
      skill, rule: `Step only on stones that make ${target}`,
      why: `Work each stone out. Only the ones that multiply to ${target} will hold.`,
      yes: () => {
        const [a, b] = rng.pick(ways);
        return { label: rng.chance(0.5) ? `${a}×${b}` : `${b}×${a}`, ok: true, note: "" };
      },
      no: () => {
        for (;;) {
          const [a, b] = rng.pick(pairs);
          if (a * b !== target && Math.abs(a * b - target) <= 12) return { label: `${a}×${b}`, ok: false, note: `${a} × ${b} = ${a * b}, not ${target}.` };
        }
      },
    };
  }
  if (skill === "math.divide") {
    const q = rng.int(2, lvl === 0 ? 6 : 9);
    const divs = lvl === 0 ? [2, 3, 4, 5] : [3, 4, 6, 7, 8, 9];
    return {
      skill, rule: `Step only on stones that make ${q}`,
      why: `Work each stone out. Dividing asks: how many groups? Only the ones that come to ${q} will hold.`,
      yes: () => {
        const d = rng.pick(divs);
        return { label: `${q * d}÷${d}`, ok: true, note: "" };
      },
      no: () => {
        const d = rng.pick(divs);
        const other = q + rng.pick([-2, -1, 1, 2]);
        const v = Math.max(1, other);
        return { label: `${v * d}÷${d}`, ok: false, note: `${v * d} ÷ ${d} = ${v}, not ${q}.` };
      },
    };
  }
  const target = rng.int(lvl === 0 ? 10 : 20, lvl === 0 ? 20 : lvl === 1 ? 60 : 100);
  return {
    skill, rule: `Step only on stones that make ${target}`,
    why: `Work each stone out. Only the ones that come to ${target} will hold.`,
    yes: () => {
      if (rng.chance(0.5)) {
        const a = rng.int(1, target - 1);
        return { label: `${a}+${target - a}`, ok: true, note: "" };
      }
      const b = rng.int(1, lvl === 0 ? 9 : 30);
      return { label: `${target + b}−${b}`, ok: true, note: "" };
    },
    no: () => {
      const off = rng.pick([-10, -2, -1, 1, 2, 10]);
      const v = target + off;
      if (rng.chance(0.5) && v > 2) {
        const a = rng.int(1, v - 1);
        return { label: `${a}+${v - a}`, ok: false, note: `${a} + ${v - a} = ${v}, not ${target}.` };
      }
      const b = rng.int(1, lvl === 0 ? 9 : 30);
      return { label: `${v + b}−${b}`, ok: false, note: `${v + b} − ${b} = ${v}, not ${target}.` };
    },
  };
}

function makeMaze(rng: Rng, mastery: Mastery): { spec: StonesSpec; state: StonesState } {
  const { cols, rows } = STONES;
  const r = mazeRule(rng, mastery);
  // a path that wanders from the near row to the far one
  const onPath = new Set<number>();
  let c = rng.int(0, cols - 1);
  let row = 0;
  onPath.add(c);
  while (row < rows - 1) {
    const side = rng.chance(0.55) ? rng.pick([-1, 1]) : 0;
    const nc = c + side;
    if (side !== 0 && nc >= 0 && nc < cols && !onPath.has(row * cols + nc) && !onPath.has((row - 1) * cols + nc)) {
      c = nc;
    } else {
      row++;
    }
    onPath.add(row * cols + c);
  }
  const cells: MazeCell[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < cols * rows; i++) {
    let cell = onPath.has(i) ? r.yes() : r.no();
    // the same stone twice in a row teaches nothing; try for variety
    for (let guard = 0; seen.has(cell.label) && guard < 12; guard++) cell = onPath.has(i) ? r.yes() : r.no();
    seen.add(cell.label);
    cells.push(cell);
  }
  return { spec: { kind: "stones", rule: r.rule, cells, skill: r.skill, why: r.why }, state: { lit: [], broken: [] } };
}

/** Can the far row still be reached over stones that fit the rule? (for tests) */
export function mazeSolvable(spec: StonesSpec): boolean {
  const { cols, rows } = STONES;
  const seen = new Set<number>();
  const queue: number[] = [];
  for (let c = 0; c < cols; c++) if (spec.cells[c]!.ok) queue.push(c);
  while (queue.length) {
    const i = queue.pop()!;
    if (seen.has(i)) continue;
    seen.add(i);
    if (Math.floor(i / cols) === rows - 1) return true;
    const c = i % cols;
    for (const n of [i + cols, i - cols, c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1]) {
      if (n >= 0 && n < cols * rows && spec.cells[n]!.ok && !seen.has(n)) queue.push(n);
    }
  }
  return false;
}

// ---- putting things in order ----

function mathOrder(rng: Rng, mastery: Mastery): Omit<OrderSpec, "kind" | "shown"> {
  const skill = rng.weighted(["math.compare", "math.fractions", "math.multiply"], (k) => need(mastery, k));
  const lvl = level(mastery, skill);
  if (skill === "math.fractions") {
    if (lvl === 0) {
      const dens = rng.shuffle([2, 3, 4, 5, 6, 8, 10]).slice(0, 4).sort((a, b) => b - a);
      return { skill, prompt: "Smallest piece to biggest piece", steps: dens.map((d) => `1/${d}`), why: "With one piece of each, more cuts mean smaller pieces: 1/8 is smaller than 1/2." };
    }
    const d = rng.pick([6, 8, 10, 12]);
    const nums = rng.shuffle(Array.from({ length: d - 1 }, (_, i) => i + 1)).slice(0, 4).sort((a, b) => a - b);
    return { skill, prompt: "Smallest to biggest", steps: nums.map((n) => `${n}/${d}`), why: `All cut into ${d} pieces, so just count the pieces: more pieces is more.` };
  }
  if (skill === "math.multiply") {
    for (;;) {
      const max = lvl === 0 ? 6 : lvl === 1 ? 9 : 12;
      const items = Array.from({ length: 4 }, () => [rng.int(2, max), rng.int(2, max)] as const);
      const vals = items.map(([a, b]) => a * b);
      if (new Set(vals).size < 4) continue;
      const sorted = items.slice().sort((x, y) => x[0] * x[1] - y[0] * y[1]);
      return { skill, prompt: "Smallest answer to biggest", steps: sorted.map(([a, b]) => `${a} × ${b}`), why: sorted.map(([a, b]) => `${a} × ${b} = ${a * b}`).join(", ") + "." };
    }
  }
  const digits = lvl === 0 ? 2 : lvl === 1 ? 3 : 4;
  const lo = 10 ** (digits - 1);
  const vals = new Set<number>();
  const base = rng.int(lo, lo * 9);
  while (vals.size < 4) vals.add(lvl === 0 ? rng.int(lo, lo * 10 - 1) : base + rng.int(-lo / 2, lo / 2) + rng.int(0, 9));
  const sorted = [...vals].sort((a, b) => a - b);
  return { skill, prompt: "Smallest number to biggest", steps: sorted.map((v) => v.toLocaleString("en-US")), why: "Compare the digit farthest to the left first. If those match, look at the next one." };
}

/** One step taken toward an ordering: right, wrong, or the last one. */
export function takeStep(shown: number[], state: OrderState, i: number): "ignored" | "right" | "wrong" | "done" {
  if (state.done.includes(i)) return "ignored";
  if (shown[i] !== state.next) {
    state.done = [];
    state.next = 0;
    return "wrong";
  }
  state.done.push(i);
  state.next++;
  return state.next >= shown.length ? "done" : "right";
}

// ---- generation ----

export interface GenContext {
  rng: Rng;
  mastery: Mastery;
  pack: Pack;
  /** ids of echoes this player has already helped */
  metEchoes: string[];
}

/** A shuffle that never leaves things already in order: that would be no puzzle. */
function scramble(rng: Rng, n: number): number[] {
  for (;;) {
    const s = rng.shuffle(Array.from({ length: n }, (_, i) => i));
    if (s.some((v, i) => v !== i)) return s;
  }
}

export function generate(site: { kind: SiteDef["kind"]; subject: Subject }, ctx: GenContext): { spec: Spec; state: State } {
  const { rng, mastery } = ctx;
  switch (site.kind) {
    case "stones":
      return makeMaze(rng, mastery);
    case "ratchet":
      return makeRatchet(rng, level(mastery, "math.multiples"));
    case "targets": {
      const pool = ctx.pack.orders.filter((o) => o.subject === site.subject);
      if (site.subject === "math" || pool.length === 0) {
        return { spec: { kind: "targets", ...mathOrder(rng, mastery), shown: scramble(rng, 4) }, state: { next: 0, done: [] } };
      }
      const o = rng.weighted(pool, (q) => need(mastery, q.skill));
      return { spec: { kind: "targets", prompt: o.prompt, steps: o.steps, icons: o.icons, skill: o.skill, why: o.why, shown: scramble(rng, 4) }, state: { next: 0, done: [] } };
    }
    case "race": {
      // six gaps; before each, three ramps of three different lengths, and at least one way across
      const jumps: RaceJump[] = [];
      while (jumps.length < RACE.gates) {
        const ramps = rng.shuffle([1, 2, 3, 4]).slice(0, 3);
        const gap = rng.pick(ramps) * rng.int(1, RACE.gears);
        // not the same gap twice running, and never one a single glance settles (the shortest hop there is)
        if (gap < 2 || gap === jumps[jumps.length - 1]?.gap) continue;
        jumps.push({ gap, ramps });
      }
      return { spec: { kind: "race", jumps }, state: { won: false } };
    }
    case "mirrors":
      return makeMirrors(rng, level(mastery, "sci.light"));
    case "flow":
      return makeFlow(rng, level(mastery, "calc.accumulate"));
    case "echo": {
      const echo = rng.weighted(ctx.pack.echoes, (e) => (e.subject === site.subject ? 3 : 1) * (ctx.metEchoes.includes(e.id) ? 0.05 : 1));
      return { spec: { kind: "echo", echo, shown: scramble(rng, echo.memory.steps.length) }, state: { next: 0, done: [] } };
    }
    case "mixing": {
      const lv = level(mastery, "art.mix.secondary");
      const rounds: MixRound[] = [];
      const secondary = rng.shuffle(["orange", "green", "purple"]);
      if (lv === 0) {
        for (const c of secondary) rounds.push({ want: c, ask: `Paint me ${c.toUpperCase()}`, skill: "art.mix.secondary" });
      } else {
        rounds.push({ want: secondary[0]!, ask: `Paint me ${secondary[0]!.toUpperCase()}`, skill: "art.mix.secondary" });
        const tint = rng.pick(["pink", "light blue", "gray", "navy", "maroon"]);
        rounds.push({ want: tint, ask: `Paint me ${tint.toUpperCase()}`, skill: "art.mix.tint" });
        const base = rng.pick(["red", "blue", "yellow"]);
        rounds.push({ want: COMPLEMENT[base]!, ask: `Paint me the OPPOSITE of ${base.toUpperCase()} on the color wheel`, skill: "art.complement" });
      }
      const paints = lv === 0 ? ["red", "yellow", "blue"] : ["red", "yellow", "blue", "white", "black"];
      return { spec: { kind: "mixing", paints, rounds }, state: { round: 0 } };
    }
  }
}

// ---- what the banner says, and what the page remembers ----

export function banner(spec: Spec, state: State): string {
  switch (spec.kind) {
    case "stones":
      return `${spec.rule}. Find a way across.`;
    case "ratchet":
      return "Throw the bolt into the lock at the far end. Each stone throws it its own length.";
    case "targets":
      return `Shoot them in order: ${spec.prompt}.`;
    case "race":
      return "The Lantern Run: jump the gaps, and beat them to the far gate.";
    case "mirrors":
      return "Strike a mirror to turn it. Light leaves a mirror at the same angle it arrived.";
    case "flow": {
      const total = (state as FlowState).bars.reduce((a, b) => a + b, 0);
      return `Set the cart's speed for each second so it rolls exactly ${spec.gap} steps, then step on ROLL.  Now: ${total}`;
    }
    case "echo":
      return `${spec.echo.who} has forgotten something. Go and help.`;
    case "mixing": {
      const s = state as MixingState;
      const r = spec.rounds[Math.min(s.round, spec.rounds.length - 1)]!;
      return `The gray statue wants its colors back. Go to the paint bench.`;
    }
  }
}

export function pageFor(spec: Spec, subject: Subject, rng: Rng): PageInfo {
  switch (spec.kind) {
    case "stones":
      return { title: "The Number Maze", subject, fact: spec.why, formal: /multiples of (\d+)/.test(spec.rule) ? `multiples of n:  n × 1, n × 2, n × 3, …` : `different expressions, one value:  3 × 8 = 30 − 6 = 24` };
    case "ratchet": {
      // said afterwards, in the Atlas, for whoever wants it written down: the plainest way it could be done
      const even = spec.pads.find((p) => spec.target % p === 0 && !spec.broken.some((b) => b % p === 0 && b < spec.target));
      const way = (ratchetWay(spec) ?? []).map((i) => spec.pads[i]!);
      return {
        title: "The Ratchet Door", subject,
        fact: even
          ? `The same throw, again and again, always lands in the same places. ${spec.target / even} throws of ${even} carry the bolt ${spec.target} notches, right into the lock.`
          : `No single stone could do it alone: its throws kept missing the lock or landing on a broken notch. Mixing them did: ${way.join(", then ")}.`,
        formal: even ? `${spec.target / even} × ${even} = ${spec.target}` : `${way.join(" + ")} = ${spec.target}`,
      };
    }
    case "flow":
      return {
        title: "The Rolling Bridge", subject,
        fact: "Each second the cart rolls as many steps as its speed. Add those up and you have how far it went: the whole area under the speed graph.",
        formal: "distance = speed × time, added up over every moment:   d = ∫ v dt   (this is calculus: the integral)",
      };
    case "targets":
      return { title: "The Totem Range", subject, fact: `${spec.steps.join(", then ")}. ${spec.why}`, formal: /^[\d/ ,.×]+$/.test(spec.steps.join("")) ? spec.steps.join("  <  ") : spec.steps.join("  →  ") };
    case "race": {
      // for the Atlas: one gap that could be cleared two ways, if this run had one, else any of them
      const j = spec.jumps.find((q) => q.ramps.filter((r) => q.gap % r === 0 && q.gap / r <= RACE.gears).length > 1) ?? rng.pick(spec.jumps);
      const ways = j.ramps.filter((r) => j.gap % r === 0 && j.gap / r <= RACE.gears).map((r) => `gear ${j.gap / r} on a ramp of ${r}`);
      return {
        title: "The Lantern Run", subject,
        fact: `A longer ramp throws the car farther, and so does a higher gear. ${ways.length > 1 ? `${ways[0]![0]!.toUpperCase()}${ways[0]!.slice(1)} lands in the same place as ${ways[1]}.` : `${ways[0]![0]!.toUpperCase()}${ways[0]!.slice(1)} carried it ${j.gap} lengths.`}`,
        formal: ways.length > 1 ? `${j.gap / j.ramps.find((r) => j.gap % r === 0 && j.gap / r <= RACE.gears)!} × ${j.ramps.find((r) => j.gap % r === 0 && j.gap / r <= RACE.gears)} = ${j.gap}` : `${ways[0]!.replace("gear ", "").replace(" on a ramp of ", " × ")} = ${j.gap}`,
      };
    }
    case "mirrors":
      return {
        title: "The Hall of Light", subject,
        fact: "Light travels in straight lines. When it meets a mirror it leaves at the same angle it arrived. Turn the mirror and both angles change together.",
        formal: "the law of reflection:   angle in = angle out   (θᵢ = θᵣ)",
      };
    case "echo":
      // an Echo's page belongs to what the Echo taught, whatever room they stood in
      return { title: spec.echo.gift.name, subject: spec.echo.subject, fact: spec.echo.gift.fact, formal: spec.echo.memory.steps.join("  →  ") };
    case "mixing": {
      const r = rng.pick(spec.rounds);
      const parts = recipe(r.want);
      return {
        title: "The Gray Statue", subject,
        fact: r.skill === "art.complement"
          ? `Opposite colors on the color wheel are complements: red and green, blue and orange, yellow and purple. Side by side they make each other look brighter.`
          : `${parts.join(" and ").replace(/^./, (c) => c.toUpperCase())} make ${r.want}. Red, yellow and blue are the primary colors; white makes a tint and black makes a shade.`,
        formal: `${parts.join(" + ")} = ${r.want}`,
      };
    }
  }
}
