import { Rng } from "./rng";
import { type Mastery, type Pick, level, mathAsk, mathPick, need } from "./curriculum";
import type { Echo, Pack } from "./content";
import type { SiteDef, Subject } from "./world";

// One concept carries every lesson: a Challenge. It is a place in the world
// with a spec (what was generated for it) and a state (how far the players
// have got). There are five ways of asking, and each can carry any skill:
//
//   stones   walk the rune path, stepping only on right answers
//   targets  shoot the totem that carries the right answer
//   mirrors  strike mirrors to bounce a beam of light onto the crystal
//   echo     help a person out of history remember what the Hush took
//   mixing   mix paint on your blade and give the statue its color back
//
// Everything here is plain data and pure functions, so the server and an
// offline browser run exactly the same rules.

export interface StonesSpec { kind: "stones"; rows: Pick[] }
export interface StonesState { lit: boolean[]; broken: number[] }

export interface TargetsSpec { kind: "targets"; rounds: Pick[]; math: boolean }
export interface TargetsState { round: number; out: number[] }

export interface MirrorsSpec {
  kind: "mirrors";
  n: number;
  source: { i: number; j: number; dx: number; dz: number };
  crystal: { i: number; j: number };
  mirrors: Array<{ i: number; j: number }>;
}
export interface MirrorsState { orient: number[] }

export interface EchoSpec { kind: "echo"; echo: Echo }
export interface EchoState { q: number }

export interface MixRound { want: string; ask: string; skill: string }
export interface MixingSpec { kind: "mixing"; paints: string[]; rounds: MixRound[] }
export interface MixingState { round: number }

export type Spec = StonesSpec | TargetsSpec | MirrorsSpec | EchoSpec | MixingSpec;
export type State = StonesState | TargetsState | MirrorsState | EchoState | MixingState;

export interface PageInfo { title: string; subject: Subject; fact: string }

// ---- where things stand inside a site, in the site's own coordinates ----

export const STONES = { cols: 3, rows: 5, tile: 2.6, startZ: 9.6, pageZ: -9.6 };
export function stoneCenter(c: number, r: number): { x: number; z: number } {
  return { x: (c - 1) * STONES.tile, z: (2 - r) * STONES.tile };
}
export function stoneAt(x: number, z: number): { c: number; r: number } | null {
  const c = Math.floor(x / STONES.tile + 1.5);
  const r = Math.floor(2.5 - z / STONES.tile);
  if (c < 0 || c >= STONES.cols || r < 0 || r >= STONES.rows) return null;
  return { c, r };
}

export const TARGETS = { z: -7.5, spread: 4.2, radius: 1.25, standZ: 6 };
export function targetPos(i: number, count: number): { x: number; z: number } {
  return { x: (i - (count - 1) / 2) * TARGETS.spread, z: TARGETS.z + Math.abs(i - (count - 1) / 2) * 0.9 };
}

export const MIRRORS = { cell: 2.3, radius: 1.0 };
export function cellPos(n: number, i: number, j: number): { x: number; z: number } {
  return { x: (i - (n - 1) / 2) * MIRRORS.cell, z: (j - (n - 1) / 2) * MIRRORS.cell };
}

export const ECHO = { x: 0, z: -3.5, talk: 4.2 };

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
      // how far can the beam go before the wall?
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
    // decoys, off the beam's path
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
    // scramble until the beam misses
    const orient = solution.slice();
    for (let k = 0; k < turns; k++) if (k === 0 || rng.chance(0.6)) orient[k] = 1 - orient[k]!;
    if (traceBeam(spec, { orient }).hit) continue;
    return { spec, state: { orient } };
  }
  throw new Error("could not make a mirror puzzle");
}

// ---- generation ----

export interface GenContext {
  rng: Rng;
  mastery: Mastery;
  pack: Pack;
  /** ids of echoes this player has already helped */
  metEchoes: string[];
}

function packPick(ctx: GenContext, subject: Subject, avoid: Set<string>): Pick {
  const pool = ctx.pack.picks.filter((p) => p.subject === subject && !avoid.has(p.prompt));
  const from = pool.length ? pool : ctx.pack.picks.filter((p) => p.subject === subject);
  const p = ctx.rng.weighted(from, (q) => need(ctx.mastery, q.skill));
  avoid.add(p.prompt);
  // shuffle so the right answer is not where it was last time
  const order = ctx.rng.shuffle(p.options.map((_, i) => i));
  return { skill: p.skill, prompt: p.prompt, why: p.why, options: order.map((i) => p.options[i]!), correct: order.indexOf(p.correct) };
}

export function generate(site: { kind: SiteDef["kind"]; subject: Subject }, ctx: GenContext): { spec: Spec; state: State } {
  const { rng, mastery } = ctx;
  switch (site.kind) {
    case "stones": {
      // One skill for the whole path, so five steps are five reps of one idea.
      const sig = (p: Pick) => `${p.prompt}|${p.options.join(",")}`;
      const first = mathPick(rng, mastery, 3);
      const rows = [first];
      const seen = new Set([sig(first)]);
      for (let guard = 0; rows.length < STONES.rows && guard < 200; guard++) {
        const p = mathPick(rng, mastery, 3, guard < 80 ? first.skill : undefined);
        if (seen.has(sig(p))) continue;
        seen.add(sig(p));
        rows.push(p);
      }
      return { spec: { kind: "stones", rows }, state: { lit: rows.map(() => false), broken: [] } };
    }
    case "targets": {
      const rounds: Pick[] = [];
      const avoid = new Set<string>();
      for (let r = 0; r < 3; r++) {
        if (site.subject === "math") {
          let p = mathPick(rng, mastery, 4);
          for (let guard = 0; avoid.has(p.prompt) && guard < 20; guard++) p = mathPick(rng, mastery, 4);
          avoid.add(p.prompt);
          rounds.push(p);
        } else rounds.push(packPick(ctx, site.subject, avoid));
      }
      return { spec: { kind: "targets", rounds, math: site.subject === "math" }, state: { round: 0, out: [] } };
    }
    case "mirrors":
      return makeMirrors(rng, level(mastery, "sci.light"));
    case "echo": {
      const pool = ctx.pack.echoes;
      const echo = rng.weighted(pool, (e) => (e.subject === site.subject ? 3 : 1) * (ctx.metEchoes.includes(e.id) ? 0.05 : 1));
      return { spec: { kind: "echo", echo }, state: { q: 0 } };
    }
    case "mixing": {
      const lv = Math.max(level(mastery, "art.mix.secondary"), 0);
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
    case "stones": {
      const s = state as StonesState;
      const next = s.lit.findIndex((l) => !l);
      if (next < 0) return "The path is whole again.";
      return `Step on the right stone.  Row ${next + 1}:  ${mathAsk(spec.rows[next]!)}`;
    }
    case "targets": {
      const s = state as TargetsState;
      const p = spec.rounds[Math.min(s.round, spec.rounds.length - 1)]!;
      return `Shoot the right totem (${Math.min(s.round + 1, spec.rounds.length)} of ${spec.rounds.length}):  ${spec.math ? mathAsk(p) : p.prompt}`;
    }
    case "mirrors":
      return "Strike the mirrors to bounce the light onto the crystal.";
    case "echo":
      return `${spec.echo.who} is fading. Talk to them.`;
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
      return { title: "The Rune Path", subject, fact: rng.pick(spec.rows).why };
    case "targets":
      return { title: "The Totem Range", subject, fact: rng.pick(spec.rounds).why };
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
