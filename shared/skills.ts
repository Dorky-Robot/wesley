import { type Profile, levelOf, maxHpAt } from "./protocol";

// Two trees, and what feeds each is the point (Felix, 2026-11-28: "let's add
// skills and tech trees to the characters").
//
//   Skills come from fighting: every level he gains is a point to spend on
//   his sword, his bow or his hearts.
//   Tech comes from learning: every page he finds is a point to spend on his
//   lantern or his car. What he works out at a lock is what makes his kit
//   better, so the thinking pays in the same coin as the fighting.
//
// Nothing here is given without his choosing it. Before the trees a level
// handed him three arrows at level 3 and a harder blow at 4 and 8; those are
// now things he picks. A heart every second level is still simply his.

export type Tree = "skill" | "tech";

export interface SkillDef {
  id: string;
  tree: Tree;
  branch: string;
  /** the one that must be learned first */
  needs: string | null;
  cost: number;
  name: string;
  /** what it does, in his words */
  blurb: string;
}

const row = (tree: Tree, branch: string, costs: number[], items: Array<[string, string, string]>): SkillDef[] =>
  items.map(([id, name, blurb], i) => ({ id, tree, branch, needs: i ? items[i - 1]![0] : null, cost: costs[i]!, name, blurb }));

export const BRANCH_NAME: Record<string, string> = { blade: "Sword", bow: "Bow", heart: "Heart", lantern: "Lantern", car: "Car" };

export const SKILLS: SkillDef[] = [
  ...row("skill", "blade", [1, 1, 2], [
    ["blade.heavy", "Heavy Blade", "Your sword hits twice as hard."],
    ["blade.wide", "Wide Swing", "Your swing reaches farther, and all the way around you."],
    ["blade.giant", "Giant Blade", "Your sword hits three times as hard."],
  ]),
  ...row("skill", "bow", [1, 1, 2], [
    ["bow.three", "Three Arrows", "Every shot is three arrows, fanned out."],
    ["bow.pierce", "Piercing Arrows", "An arrow flies on through the first thing it hits."],
    ["bow.five", "Five Arrows", "Every shot is five arrows."],
  ]),
  ...row("skill", "heart", [1, 1, 2], [
    ["heart.one", "Big Heart", "One more heart."],
    ["heart.cloak", "Thick Cloak", "After a hit, nothing can hurt you for twice as long."],
    ["heart.two", "Bigger Heart", "One more heart again."],
  ]),
  ...row("tech", "lantern", [1, 2, 3], [
    ["lantern.bright", "Bright Lantern", "Your lantern pushes the Hush back much farther."],
    ["lantern.magnet", "Coin Magnet", "Coins and hearts fly to you from far away."],
    ["lantern.glow", "Healing Glow", "Your lantern mends half a heart every little while."],
  ]),
  ...row("tech", "car", [1, 2, 3], [
    ["car.battery", "Big Battery", "Your car drives half again as long."],
    ["car.charge", "Fast Charge", "The battery fills twice as fast."],
    ["car.ram", "Ram Plate", "Your car hits harder."],
  ]),
];

export const skillOf = (id: string): SkillDef | null => SKILLS.find((s) => s.id === id) ?? null;
const learned = (p: Profile): string[] => (Array.isArray(p.skills) ? p.skills : []);
export const has = (p: Profile, id: string): boolean => learned(p).includes(id);

/** Points earned, spent and left in one tree. */
export function points(p: Profile, tree: Tree): { earned: number; spent: number; left: number } {
  const earned = tree === "skill" ? levelOf(p.xp ?? 0) - 1 : Object.keys(p.pages ?? {}).length;
  const spent = learned(p).reduce((a, id) => a + (skillOf(id)?.tree === tree ? skillOf(id)!.cost : 0), 0);
  return { earned, spent, left: Math.max(0, earned - spent) };
}

/** Why he cannot learn this yet, in words for him, or null if he can. */
export function whyNot(p: Profile, id: string): string | null {
  const s = skillOf(id);
  if (!s) return "There is no such thing to learn.";
  if (has(p, id)) return "You already know this.";
  if (s.needs && !has(p, s.needs)) return `Learn ${skillOf(s.needs)!.name} first.`;
  const left = points(p, s.tree).left;
  if (left < s.cost) {
    const more = s.cost - left;
    return s.tree === "skill"
      ? `This takes ${more} more ${more === 1 ? "point" : "points"}. Every level you gain is a point.`
      : `This takes ${more} more ${more === 1 ? "point" : "points"}. Every page you find is a point.`;
  }
  return null;
}

/**
 * Keep only what his points really pay for, in the order he learned it. Two copies of one player
 * (a tablet with no connection, and home) can each spend the same points on different things; merged,
 * he would hold both. The room calls this when he comes in, so he is never ahead of his points.
 */
export function settle(p: Profile): void {
  const kept: string[] = [];
  const spent: Record<Tree, number> = { skill: 0, tech: 0 };
  for (const id of learned(p)) {
    const s = skillOf(id);
    if (!s || kept.includes(id) || (s.needs && !kept.includes(s.needs))) continue;
    if (spent[s.tree] + s.cost > points({ ...p, skills: [] }, s.tree).earned) continue;
    spent[s.tree] += s.cost;
    kept.push(id);
  }
  p.skills = kept;
}

// ---- what the things he has learned do, asked by the room and the game ----

export const blowOf = (p: Profile): number => 1 + (has(p, "blade.heavy") ? 1 : 0) + (has(p, "blade.giant") ? 1 : 0);
export const volleyOf = (p: Profile): number => (has(p, "bow.five") ? 5 : has(p, "bow.three") ? 3 : 1);
export const pierceOf = (p: Profile): number => (has(p, "bow.pierce") ? 1 : 0);
/** how much farther the sword reaches, and whether it swings all the way around */
export const sweepOf = (p: Profile): { reach: number; around: boolean } => (has(p, "blade.wide") ? { reach: 1, around: true } : { reach: 0, around: false });
export const maxHpOf = (p: Profile): number => maxHpAt(levelOf(p.xp ?? 0)) + (has(p, "heart.one") ? 2 : 0) + (has(p, "heart.two") ? 2 : 0);
/** seconds nothing can hurt him after a hit */
export const safeOf = (p: Profile): number => (has(p, "heart.cloak") ? 2.2 : 1.1);
/** how far coins and hearts come to him on foot */
export const pullOf = (p: Profile): number => (has(p, "lantern.magnet") ? 5 : 1.5);
/** seconds between half hearts mended, or 0 */
export const mendOf = (p: Profile): number => (has(p, "lantern.glow") ? 12 : 0);
export const lanternOf = (p: Profile): number => (has(p, "lantern.bright") ? 1.6 : 1);
export const rangeOf = (p: Profile): number => (has(p, "car.battery") ? 1.5 : 1);
export const chargeOf = (p: Profile): number => (has(p, "car.charge") ? 2 : 1);
export const ramOf = (p: Profile): number => (has(p, "car.ram") ? 1 : 0);
