import type { Pick } from "./curriculum";
import type { Subject } from "./world";

// A content pack is what Claude writes ahead of time: things to put in order,
// people to help, and the questions a Warden's shield is made of, for
// Wesley's grade, checked before they enter the game. Nothing
// is made up live in front of him (Felix, 2026-11-28: "Claude writes quests
// ahead"). validatePack is the gate every pack passes, hand-written or not.

export interface PackPick extends Pick {
  subject: Subject;
}

/** Four things that happen in a fixed order, for him to put right. */
export interface PackOrder {
  subject: Subject;
  skill: string;
  prompt: string; // "The life of a butterfly, first to last"
  steps: string[]; // exactly four, in the right order
  why: string;
  /** a picture for each step (see EchoMemory.icons) */
  icons?: string[];
}

export interface EchoMemory {
  ask: string; // what the Echo wants walked back into order
  steps: string[]; // exactly four, in the right order
  why: string; // said when he gets it wrong: a hint, in the Echo's voice
  /** a picture for each step: an emoji, a color written "#rrggbb", or a short number. So he sorts pictures, not only words. */
  icons?: string[];
}

export interface Echo {
  id: string;
  subject: Subject;
  skill: string;
  who: string; // "Nefer, a stone-hauler"
  where: string; // "Egypt, about 4,500 years ago"
  hue: number; // 0..1, the Echo's glow
  intro: string[];
  memory: EchoMemory;
  gift: { name: string; fact: string }; // what lands in the Atlas
}

export interface Pack {
  id: string;
  grade: string;
  picks: PackPick[]; // one right answer among four: what a Warden's shield is made of
  orders: PackOrder[];
  echoes: Echo[];
}

const SUBJECTS = ["math", "science", "history", "art"];
const str = (v: unknown, max: number) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

/** Four different steps, each short enough to be painted on a stone. */
function steps(list: unknown, at: string): string[] {
  if (!Array.isArray(list) || list.length !== 4) return [`${at}: needs exactly 4 steps`];
  const errs: string[] = [];
  if (list.some((x) => !str(x, 24))) errs.push(`${at}: a step is empty or over 24 characters`);
  if (new Set(list.map((x) => String(x).toLowerCase())).size !== 4) errs.push(`${at}: steps repeat`);
  return errs;
}

/** Pictures are optional, but when a set has them it has one for every step, and no two alike. */
function icons(list: unknown, of: unknown, at: string): string[] {
  if (list === undefined) return [];
  const n = Array.isArray(of) ? of.length : 0;
  if (!Array.isArray(list) || list.length !== n || list.some((i) => typeof i !== "string" || !i || i.length > 12)) return [`${at}: icons must be one short picture for each step`];
  return new Set(list).size === list.length ? [] : [`${at}: two steps have the same picture`];
}

export function validatePack(pack: unknown): string[] {
  const errs: string[] = [];
  const p = pack as Pack;
  if (!p || typeof p !== "object") return ["pack is not an object"];
  if (!str(p.id, 60)) errs.push("pack.id missing");
  if (!Array.isArray(p.picks)) errs.push("pack.picks missing");
  if (!Array.isArray(p.echoes)) errs.push("pack.echoes missing");
  if (!Array.isArray(p.orders)) errs.push("pack.orders missing");
  if (errs.length) return errs;

  p.picks.forEach((q, i) => {
    const at = `picks[${i}]`;
    if (!SUBJECTS.includes(q.subject)) errs.push(`${at}: subject`);
    if (!str(q.skill, 40) || !/^[a-z]+(\.[a-z0-9]+)+$/.test(q.skill)) errs.push(`${at}: skill must look like sci.light`);
    if (!str(q.prompt, 90)) errs.push(`${at}: prompt missing or over 90 characters`);
    if (!str(q.why, 200)) errs.push(`${at}: why missing or over 200 characters`);
    if (!Array.isArray(q.options) || q.options.length !== 4) errs.push(`${at}: needs exactly 4 options`);
    else {
      if (q.options.some((o) => !str(o, 22))) errs.push(`${at}: an option is empty or over 22 characters (it is painted on a target)`);
      if (new Set(q.options.map((o) => String(o).toLowerCase())).size !== 4) errs.push(`${at}: options repeat`);
    }
    if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct > 3) errs.push(`${at}: correct must be 0..3`);
  });

  p.orders.forEach((o, i) => {
    const at = `orders[${i}]`;
    if (!SUBJECTS.includes(o.subject)) errs.push(`${at}: subject`);
    if (!str(o.skill, 40) || !/^[a-z]+(\.[a-z0-9]+)+$/.test(o.skill)) errs.push(`${at}: skill must look like sci.life`);
    if (!str(o.prompt, 60)) errs.push(`${at}: prompt missing or over 60 characters`);
    if (!str(o.why, 220)) errs.push(`${at}: why missing or over 220 characters`);
    errs.push(...steps(o.steps, at), ...icons(o.icons, o.steps, at));
  });

  const ids = new Set<string>();
  p.echoes.forEach((e, i) => {
    const at = `echoes[${i}]`;
    if (!str(e.id, 40) || !/^[a-z0-9-]+$/.test(e.id)) errs.push(`${at}: id`);
    else if (ids.has(e.id)) errs.push(`${at}: id ${e.id} repeats`);
    ids.add(e.id);
    if (!SUBJECTS.includes(e.subject)) errs.push(`${at}: subject`);
    if (!str(e.skill, 40)) errs.push(`${at}: skill`);
    if (!str(e.who, 60) || !str(e.where, 80)) errs.push(`${at}: who/where`);
    if (typeof e.hue !== "number" || e.hue < 0 || e.hue > 1) errs.push(`${at}: hue must be 0..1`);
    if (!Array.isArray(e.intro) || e.intro.length < 1 || e.intro.length > 4 || e.intro.some((l) => !str(l, 220))) {
      errs.push(`${at}: intro needs 1 to 4 lines of at most 220 characters`);
    }
    const m = e.memory;
    if (!m || !str(m.ask, 120) || !str(m.why, 220)) errs.push(`${at}: memory needs an ask and a why`);
    else errs.push(...steps(m.steps, `${at}.memory`), ...icons(m.icons, m.steps, `${at}.memory`));
    if (!e.gift || !str(e.gift.name, 50) || !str(e.gift.fact, 240)) errs.push(`${at}: gift`);
  });
  return errs;
}

export function mergePacks(packs: Pack[]): Pack {
  const seen = new Set<string>();
  const out: Pack = { id: packs.map((p) => p.id).join("+"), grade: packs[0]?.grade ?? "", picks: [], orders: [], echoes: [] };
  for (const p of packs) {
    out.picks.push(...p.picks);
    out.orders.push(...p.orders);
    for (const e of p.echoes) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      out.echoes.push(e);
    }
  }
  return out;
}
