import { Rng } from "./rng";

// What Wesley is learning, as skills, and how well he knows each one.
// Grades 3 to 4 (Felix, 2026-11-28). A skill is a short dotted name; a
// profile's mastery counts right and wrong answers per skill, and every
// generator leans toward the skills he knows least.

export interface SkillRecord {
  right: number;
  wrong: number;
  streak: number;
}
export type Mastery = Record<string, SkillRecord>;

/** One question with one right answer, however the world chooses to ask it. */
export interface Pick {
  skill: string;
  prompt: string;
  options: string[];
  correct: number;
  why: string; // shown after a miss, so a wrong answer still teaches
}

export function record(m: Mastery, skill: string, right: boolean): void {
  const r = (m[skill] ??= { right: 0, wrong: 0, streak: 0 });
  if (right) {
    r.right++;
    r.streak++;
  } else {
    r.wrong++;
    r.streak = 0;
  }
}

/** 0 = new, 1 = getting it, 2 = knows it */
export function level(m: Mastery, skill: string): 0 | 1 | 2 {
  const r = m[skill];
  if (!r) return 0;
  if (r.streak >= 6 || (r.right >= 10 && r.right > r.wrong * 4)) return 2;
  if (r.streak >= 3 || r.right >= 5) return 1;
  return 0;
}

/** How much a skill wants practice: unknown and recently missed come first. */
export function need(m: Mastery, skill: string): number {
  const r = m[skill];
  if (!r) return 3;
  return 0.4 + 2.6 / (1 + r.streak) + Math.min(2, r.wrong * 0.25);
}

const fmt = (n: number) => n.toLocaleString("en-US");

function options(rng: Rng, answer: number, near: number[], count: number): { options: string[]; correct: number } {
  const seen = new Set<number>([answer]);
  const wrong: number[] = [];
  for (const n of rng.shuffle(near)) {
    if (n > 0 && !seen.has(n)) {
      seen.add(n);
      wrong.push(n);
    }
    if (wrong.length === count - 1) break;
  }
  for (let bump = 1; wrong.length < count - 1; bump++) {
    for (const n of [answer + bump, answer - bump]) {
      if (n > 0 && !seen.has(n) && wrong.length < count - 1) {
        seen.add(n);
        wrong.push(n);
      }
    }
  }
  const all = rng.shuffle([answer, ...wrong]);
  return { options: all.map(fmt), correct: all.indexOf(answer) };
}

type Maker = (rng: Rng, lvl: 0 | 1 | 2, count: number) => Omit<Pick, "skill">;

const TABLES_BY_LEVEL = [
  [2, 3, 4, 5, 10],
  [3, 4, 6, 7, 8, 9],
  [6, 7, 8, 9, 11, 12],
] as const;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

const MATH: Record<string, Maker> = {
  "math.multiply": (rng, lvl, count) => {
    const a = rng.pick(TABLES_BY_LEVEL[lvl]);
    const b = rng.int(2, lvl === 0 ? 9 : 12);
    const ans = a * b;
    return {
      prompt: `${a} × ${b}`,
      ...options(rng, ans, [a * (b + 1), a * (b - 1), (a + 1) * b, (a - 1) * b, ans + 10, ans - 10], count),
      why: `${a} × ${b} = ${ans}. That is ${b} groups of ${a}.`,
    };
  },
  "math.divide": (rng, lvl, count) => {
    const a = rng.pick(TABLES_BY_LEVEL[lvl]);
    const b = rng.int(2, lvl === 0 ? 9 : 12);
    return {
      prompt: `${a * b} ÷ ${a}`,
      ...options(rng, b, [b + 1, b - 1, b + 2, a, b - 2], count),
      why: `${a * b} ÷ ${a} = ${b}, because ${a} × ${b} = ${a * b}.`,
    };
  },
  "math.multiples": (rng, lvl, count) => {
    const n = rng.pick(TABLES_BY_LEVEL[lvl]);
    const ans = n * rng.int(3, 12);
    const near: number[] = [];
    for (let d = -9; d <= 9; d++) if ((ans + d) % n !== 0) near.push(ans + d);
    return {
      prompt: `a multiple of ${n}`,
      ...options(rng, ans, near, count),
      why: `${ans} is a multiple of ${n}: ${n} × ${ans / n} = ${ans}.`,
    };
  },
  "math.patterns": (rng, lvl, count) => {
    const step = lvl === 0 ? rng.pick([2, 5, 10, 3]) : rng.pick([4, 6, 7, 8, 9, 25]);
    const start = step * rng.int(1, 6) + (lvl === 2 ? rng.int(1, 5) : 0);
    const down = lvl > 0 && rng.chance(0.3);
    const seq = [0, 1, 2, 3].map((i) => (down ? start + step * (6 - i) : start + step * i));
    const ans = down ? start + step * 2 : start + step * 4;
    return {
      prompt: `${seq.join(", ")}, ?`,
      ...options(rng, ans, [ans + 1, ans - 1, ans + step, ans - step, ans + 2], count),
      why: `The pattern ${down ? "goes down" : "goes up"} by ${step} each time, so next is ${ans}.`,
    };
  },
  "math.addsub": (rng, lvl, count) => {
    const big = lvl === 0 ? 100 : lvl === 1 ? 500 : 1000;
    const a = rng.int(Math.floor(big / 5), big - 1);
    const b = rng.int(Math.floor(big / 10), Math.floor(big / 2));
    const add = rng.chance(0.5) || a <= b;
    const ans = add ? a + b : a - b;
    return {
      prompt: add ? `${a} + ${b}` : `${a} − ${b}`,
      ...options(rng, ans, [ans + 10, ans - 10, ans + 1, ans - 1, ans + 100, ans - 100, ans + 9], count),
      why: `${a} ${add ? "+" : "−"} ${b} = ${ans}.`,
    };
  },
  "math.rounding": (rng, lvl, count) => {
    const to = lvl === 0 ? 10 : rng.pick([10, 100]);
    let n = rng.int(to === 10 ? 12 : 120, to === 10 ? 98 : 980);
    if (n % to === 0) n += rng.int(1, to - 1);
    if (n % to === to / 2) n += 1; // a tie teaches nothing about "closer"
    const ans = Math.round(n / to) * to;
    return {
      prompt: `${n} rounded to the nearest ${to}`,
      ...options(rng, ans, [ans + to, ans - to, Math.floor(n / to) * to, Math.ceil(n / to) * to, ans + 2 * to], count),
      why: `${n} is closer to ${ans} than to ${ans === Math.floor(n / to) * to ? ans + to : ans - to}.`,
    };
  },
  "math.area": (rng, lvl, count) => {
    const w = rng.int(2, lvl === 0 ? 6 : 12);
    const h = rng.int(2, lvl === 0 ? 5 : 9);
    const perimeter = lvl > 0 && rng.chance(0.4);
    const ans = perimeter ? 2 * (w + h) : w * h;
    return {
      prompt: perimeter ? `the distance around a ${w} by ${h} field` : `the area of a ${w} by ${h} field`,
      ...options(rng, ans, [w * h, 2 * (w + h), w + h, ans + w, ans - h, ans + 2], count),
      why: perimeter
        ? `Around the edge: ${w} + ${h} + ${w} + ${h} = ${ans}.`
        : `Area is rows times columns: ${w} × ${h} = ${ans} squares.`,
    };
  },
  "math.fractions": (rng, lvl, count) => {
    if (lvl === 0 || rng.chance(0.4)) {
      // The biggest of several unit fractions: more slices, smaller slice.
      const dens = rng.shuffle([2, 3, 4, 5, 6, 8, 10, 12]).slice(0, count);
      const best = Math.min(...dens);
      return {
        prompt: "the biggest piece",
        options: dens.map((d) => `1/${d}`),
        correct: dens.indexOf(best),
        why: `1/${best} is biggest: cutting into fewer pieces makes each piece bigger.`,
      };
    }
    const [n, d] = rng.pick([[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [1, 5], [2, 5]] as const);
    const k = rng.int(2, lvl === 2 ? 6 : 4);
    const wrong: string[] = [];
    const seen = new Set<string>([`${n * k}/${d * k}`]);
    for (let guard = 0; wrong.length < count - 1 && guard < 200; guard++) {
      const wn = n * k + rng.int(-2, 2);
      const wd = d * k + rng.int(-2, 3);
      if (wn < 1 || wd <= wn || wn * d === wd * n || seen.has(`${wn}/${wd}`)) continue;
      seen.add(`${wn}/${wd}`);
      wrong.push(`${wn}/${wd}`);
    }
    const all = rng.shuffle([`${n * k}/${d * k}`, ...wrong]);
    return {
      prompt: `the same amount as ${n}/${d}`,
      options: all,
      correct: all.indexOf(`${n * k}/${d * k}`),
      why: `${n * k}/${d * k} = ${n}/${d}: multiply top and bottom of ${n}/${d} by ${k}.`,
    };
  },
  "math.placevalue": (rng, lvl, count) => {
    const digits = lvl === 0 ? 3 : 4;
    const ds = rng.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, digits);
    const n = Number(ds.join(""));
    const at = rng.int(0, digits - 1);
    const ans = ds[at]! * 10 ** (digits - 1 - at);
    const near = ds.map((_, i) => ds[at]! * 10 ** i).concat(ds[at]!, ds[at]! * 10 ** digits);
    return {
      prompt: `what the ${ds[at]} is worth in ${fmt(n)}`,
      ...options(rng, ans, near, count),
      why: `In ${fmt(n)} the ${ds[at]} sits in the ${["ones", "tens", "hundreds", "thousands"][digits - 1 - at]} place, so it is worth ${fmt(ans)}.`,
    };
  },
};

export const MATH_SKILLS = Object.keys(MATH);

export function mathPick(rng: Rng, mastery: Mastery, count: number, skill?: string): Pick {
  const s = skill ?? rng.weighted(MATH_SKILLS, (k) => need(mastery, k));
  const made = MATH[s]!(rng, level(mastery, s), count);
  return { skill: s, ...made };
}

/** The sign a math challenge hangs over a set of answers. */
export function mathAsk(p: Pick): string {
  return /^[a-z]/.test(p.prompt) ? `Find ${p.prompt}` : `${p.prompt} = ?`;
}

// The gcd helper keeps fraction makers honest in tests.
export const _gcd = gcd;
