import { Rng } from "./rng";
import { type Mastery, level, need } from "./curriculum";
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
//   scale    light the stones whose numbers add up to exactly the target
//   targets  shoot four totems in the right order (smallest to largest, first to last)
//   mirrors  strike mirrors to bounce a beam of light onto the crystal
//   echo     walk a person's scattered memories back into order
//   mixing   mix paint on his blade and give the statue its color back
//
// Everything here is plain data and pure functions, so the server and an
// offline browser run exactly the same rules.

export interface MazeCell { label: string; ok: boolean; note: string }
export interface StonesSpec { kind: "stones"; rule: string; cells: MazeCell[]; skill: string; why: string }
export interface StonesState { lit: number[]; broken: number[] }

export interface ScaleSpec { kind: "scale"; target: number; plates: number[]; skill: string }
export interface ScaleState { on: number[] }

/** steps are in the right order; shown[i] says which step totem (or plate) i carries */
export interface OrderSpec { kind: "targets"; prompt: string; steps: string[]; shown: number[]; skill: string; why: string }
export interface OrderState { next: number; done: number[] }

export interface MirrorsSpec {
  kind: "mirrors";
  n: number;
  source: { i: number; j: number; dx: number; dz: number };
  crystal: { i: number; j: number };
  mirrors: Array<{ i: number; j: number }>;
}
export interface MirrorsState { orient: number[] }

export interface EchoSpec { kind: "echo"; echo: Echo; shown: number[] }
export type EchoState = OrderState;

export interface MixRound { want: string; ask: string; skill: string }
export interface MixingSpec { kind: "mixing"; paints: string[]; rounds: MixRound[] }
export interface MixingState { round: number }

export type Spec = StonesSpec | ScaleSpec | OrderSpec | MirrorsSpec | EchoSpec | MixingSpec;
export type State = StonesState | ScaleState | OrderState | MirrorsState | MixingState;

export interface PageInfo { title: string; subject: Subject; fact: string }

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

export const SCALE = { ring: 6.6, touch: 1.5 };
export function platePos(i: number, count: number): { x: number; z: number } {
  const a = -Math.PI / 2 + ((i + 0.5) / count) * Math.PI * 2;
  return { x: Math.cos(a) * SCALE.ring, z: Math.sin(a) * SCALE.ring };
}

export const TARGETS = { z: -7.5, spread: 4.2, radius: 1.25, standZ: 6 };
export function targetPos(i: number, count: number): { x: number; z: number } {
  return { x: (i - (count - 1) / 2) * TARGETS.spread, z: TARGETS.z + Math.abs(i - (count - 1) / 2) * 0.9 };
}

export const MIRRORS = { cell: 2.3, radius: 1.0 };
export function cellPos(n: number, i: number, j: number): { x: number; z: number } {
  return { x: (i - (n - 1) / 2) * MIRRORS.cell, z: (j - (n - 1) / 2) * MIRRORS.cell };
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

/** '/' is 0 and '\' is 1, seen from above with +z toward the viewer. */
export function reflect(orient: number, dx: number, dz: number): [number, number] {
  return orient === 0 ? [-dz, -dx] : [dz, dx];
}

export function traceBeam(spec: MirrorsSpec, state: MirrorsState): { cells: Array<{ i: number; j: number }>; hit: boolean } {
  let { i, j, dx, dz } = spec.source;
  const cells = [{ i, j }];
  for (let step = 0; step < 80; step++) {
    i += dx;
    j += dz;
    if (i < 0 || j < 0 || i >= spec.n || j >= spec.n) {
      cells.push({ i, j });
      return { cells, hit: false };
    }
    if (i === spec.crystal.i && j === spec.crystal.j) {
      cells.push({ i, j });
      return { cells, hit: true };
    }
    const m = spec.mirrors.findIndex((mm) => mm.i === i && mm.j === j);
    if (m >= 0) {
      cells.push({ i, j });
      [dx, dz] = reflect(state.orient[m]!, dx, dz);
    }
  }
  cells.push({ i, j });
  return { cells, hit: false };
}

function makeMirrors(rng: Rng, lvl: number): { spec: MirrorsSpec; state: MirrorsState } {
  const n = 5;
  for (let attempt = 0; attempt < 400; attempt++) {
    const turns = 2 + Math.min(2, lvl + (rng.chance(0.4) ? 1 : 0));
    const side = rng.int(0, 3);
    const along = rng.int(0, n - 1);
    const source =
      side === 0 ? { i: -1, j: along, dx: 1, dz: 0 }
      : side === 1 ? { i: n, j: along, dx: -1, dz: 0 }
      : side === 2 ? { i: along, j: -1, dx: 0, dz: 1 }
      : { i: along, j: n, dx: 0, dz: -1 };
    let { i, j, dx, dz } = source;
    const used = new Set<string>();
    const mirrors: Array<{ i: number; j: number }> = [];
    const solution: number[] = [];
    let ok = true;
    const run = (min: number): boolean => {
      let room = 0;
      for (let a = i + dx, b = j + dz; a >= 0 && b >= 0 && a < n && b < n; a += dx, b += dz) room++;
      if (room < min) return false;
      const len = rng.int(min, room);
      for (let s = 0; s < len; s++) {
        i += dx;
        j += dz;
        if (used.has(`${i},${j}`)) return false;
        used.add(`${i},${j}`);
      }
      return true;
    };
    for (let t = 0; t < turns && ok; t++) {
      ok = run(1);
      if (!ok) break;
      const o = rng.int(0, 1);
      const [ndx, ndz] = reflect(o, dx, dz);
      const ni = i + ndx;
      const nj = j + ndz;
      if (ni < 0 || nj < 0 || ni >= n || nj >= n) {
        ok = false;
        break;
      }
      mirrors.push({ i, j });
      solution.push(o);
      dx = ndx;
      dz = ndz;
    }
    if (!ok || !run(1)) continue;
    const crystal = { i, j };
    const decoys = rng.int(1, 2 + lvl);
    for (let d = 0, guard = 0; d < decoys && guard < 40; guard++) {
      const a = rng.int(0, n - 1);
      const b = rng.int(0, n - 1);
      if (used.has(`${a},${b}`)) continue;
      used.add(`${a},${b}`);
      mirrors.push({ i: a, j: b });
      solution.push(rng.int(0, 1));
      d++;
    }
    const spec: MirrorsSpec = { kind: "mirrors", n, source, crystal, mirrors };
    if (!traceBeam(spec, { orient: solution }).hit) continue;
    const orient = solution.slice();
    for (let k = 0; k < turns; k++) if (k === 0 || rng.chance(0.6)) orient[k] = 1 - orient[k]!;
    if (traceBeam(spec, { orient }).hit) continue;
    return { spec, state: { orient } };
  }
  throw new Error("could not make a mirror puzzle");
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

// ---- the sum stones ----

function makeScale(rng: Rng, mastery: Mastery): { spec: ScaleSpec; state: ScaleState } {
  const lvl = level(mastery, "math.addsub");
  const count = 6;
  const need_ = lvl === 0 ? 2 : 3;
  const max = lvl === 0 ? 12 : lvl === 1 ? 25 : 60;
  for (;;) {
    const plates: number[] = [];
    while (plates.length < count) {
      const v = rng.int(lvl === 0 ? 2 : 4, max);
      if (!plates.includes(v)) plates.push(v);
    }
    const chosen = rng.shuffle(plates).slice(0, need_);
    const target = chosen.reduce((a, b) => a + b, 0);
    // no single stone may be the answer by itself: that would be reading, not adding
    if (plates.includes(target)) continue;
    return { spec: { kind: "scale", target, plates, skill: "math.addsub" }, state: { on: [] } };
  }
}

export function scaleSum(spec: ScaleSpec, state: ScaleState): number {
  return state.on.reduce((a, i) => a + spec.plates[i]!, 0);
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
    case "scale":
      return makeScale(rng, mastery);
    case "targets": {
      const pool = ctx.pack.orders.filter((o) => o.subject === site.subject);
      if (site.subject === "math" || pool.length === 0) {
        return { spec: { kind: "targets", ...mathOrder(rng, mastery), shown: scramble(rng, 4) }, state: { next: 0, done: [] } };
      }
      const o = rng.weighted(pool, (q) => need(mastery, q.skill));
      return { spec: { kind: "targets", prompt: o.prompt, steps: o.steps, skill: o.skill, why: o.why, shown: scramble(rng, 4) }, state: { next: 0, done: [] } };
    }
    case "mirrors":
      return makeMirrors(rng, level(mastery, "sci.light"));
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
    case "scale": {
      const sum = scaleSum(spec, state as ScaleState);
      return `Light stones that add up to exactly ${spec.target}.  Now: ${sum}`;
    }
    case "targets":
      return `Shoot them in order: ${spec.prompt}.`;
    case "mirrors":
      return "Strike the mirrors to bounce the light onto the crystal.";
    case "echo":
      return `${spec.echo.memory.ask}`;
    case "mixing": {
      const s = state as MixingState;
      const r = spec.rounds[Math.min(s.round, spec.rounds.length - 1)]!;
      return `${r.ask}.  Walk through the paint, then strike the statue.`;
    }
  }
}

export function pageFor(spec: Spec, subject: Subject, rng: Rng): PageInfo {
  switch (spec.kind) {
    case "stones":
      return { title: "The Number Maze", subject, fact: spec.why };
    case "scale":
      return { title: "The Counting Stones", subject, fact: `There is often more than one way to make a number. Today you made ${spec.target} by adding.` };
    case "targets":
      return { title: "The Totem Range", subject, fact: `${spec.steps.join(", then ")}. ${spec.why}` };
    case "mirrors":
      return { title: "The Hall of Light", subject, fact: "Light travels in straight lines. When it hits a mirror it bounces off at the same angle it arrived. That is reflection." };
    case "echo":
      // an Echo's page belongs to what the Echo taught, whatever site they stood on
      return { title: spec.echo.gift.name, subject: spec.echo.subject, fact: spec.echo.gift.fact };
    case "mixing": {
      const r = rng.pick(spec.rounds);
      const parts = recipe(r.want);
      return {
        title: "The Gray Statue", subject,
        fact: r.skill === "art.complement"
          ? `Opposite colors on the color wheel are complements: red and green, blue and orange, yellow and purple. Side by side they make each other look brighter.`
          : `${parts.join(" and ").replace(/^./, (c) => c.toUpperCase())} make ${r.want}. Red, yellow and blue are the primary colors; white makes a tint and black makes a shade.`,
      };
    }
  }
}
