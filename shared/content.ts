import type { Pick } from "./curriculum";
import type { Subject } from "./world";

// A content pack is what Claude writes ahead of time: questions and
// characters for Wesley's grade, checked before they enter the game. Nothing
// is made up live in front of him (Felix, 2026-11-28: "Claude writes quests
// ahead"). validatePack is the gate every pack passes, hand-written or not.

export interface PackPick extends Pick {
  subject: Subject;
}

export interface EchoQuestion {
  ask: string;
  choices: string[];
  correct: number;
  replies: string[]; // what the Echo says to each choice; a wrong one explains
}

export interface Echo {
  id: string;
  subject: Subject;
  skill: string;
  who: string; // "Nefer, a stone-hauler"
  where: string; // "Egypt, about 4,500 years ago"
  hue: number; // 0..1, the Echo's glow
  intro: string[];
  questions: EchoQuestion[];
  gift: { name: string; fact: string }; // what lands in the Atlas
}

export interface Pack {
  id: string;
  grade: string;
  picks: PackPick[];
  echoes: Echo[];
}

const SUBJECTS = ["math", "science", "history", "art"];
const str = (v: unknown, max: number) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

export function validatePack(pack: unknown): string[] {
  const errs: string[] = [];
  const p = pack as Pack;
  if (!p || typeof p !== "object") return ["pack is not an object"];
  if (!str(p.id, 60)) errs.push("pack.id missing");
  if (!Array.isArray(p.picks)) errs.push("pack.picks missing");
  if (!Array.isArray(p.echoes)) errs.push("pack.echoes missing");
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
    if (!Array.isArray(e.questions) || e.questions.length < 1 || e.questions.length > 3) errs.push(`${at}: needs 1 to 3 questions`);
    else {
      e.questions.forEach((q, k) => {
        const qa = `${at}.questions[${k}]`;
        if (!str(q.ask, 220)) errs.push(`${qa}: ask`);
        if (!Array.isArray(q.choices) || q.choices.length < 2 || q.choices.length > 4 || q.choices.some((c) => !str(c, 80))) {
          errs.push(`${qa}: needs 2 to 4 choices of at most 80 characters`);
        } else {
          if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= q.choices.length) errs.push(`${qa}: correct out of range`);
          if (!Array.isArray(q.replies) || q.replies.length !== q.choices.length || q.replies.some((r) => !str(r, 260))) {
            errs.push(`${qa}: needs one reply per choice`);
          }
        }
      });
    }
    if (!e.gift || !str(e.gift.name, 50) || !str(e.gift.fact, 240)) errs.push(`${at}: gift`);
  });
  return errs;
}

export function mergePacks(packs: Pack[]): Pack {
  const seen = new Set<string>();
  const out: Pack = { id: packs.map((p) => p.id).join("+"), grade: packs[0]?.grade ?? "", picks: [], echoes: [] };
  for (const p of packs) {
    out.picks.push(...p.picks);
    for (const e of p.echoes) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      out.echoes.push(e);
    }
  }
  return out;
}
