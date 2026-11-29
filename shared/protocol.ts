import type { Mastery } from "./curriculum";
import type { PageInfo, Spec, State } from "./challenges";

// The messages between a player and a room. The same messages travel over a
// WebSocket to the server and, offline, straight into a room in the browser.

export interface Profile {
  id: string;
  name: string;
  hue: number; // cloak color, 0..1
  coins: number;
  pages: Record<string, PageInfo>; // by site key
  mastery: Mastery;
  echoes: string[]; // ids of the Echoes already helped
  realm: number; // where they are
  unlocked: number; // the furthest realm they may travel to
  defeated: number;
  xp: number;
  /** ids of the cars he has bought (`shared/cars.ts`) */
  cars: string[];
  /** the one he drives */
  car: string;
  /** ids of what he has learned in the two trees (`shared/skills.ts`) */
  skills: string[];
  updated: number;
}

/** the most characters one shared picture may be: it has to fit the socket's 64 KB message, with room to spare */
export const SHOW_MAX = 56_000;

export const MAX_HP = 6; // three hearts, in halves: what a new Mapkeeper starts with

/** Killing things makes him stronger: the level a pile of experience is worth. */
export function levelOf(xp: number): number {
  let n = 1;
  while (xp >= 15 * (n + 1) * n) n++;
  return n;
}
/** how much experience the next level takes in all */
export const xpFor = (level: number): number => 15 * level * (level - 1);
/** a heart more every second level */
export const maxHpAt = (level: number): number => Math.min(14, MAX_HP + 2 * Math.floor((level - 1) / 2));
export const ARROW_SPEED = 30;
export const ARROW_RANGE = 34;
export const SHOT_GAP = 0.38; // seconds between arrows
export const SWING_GAP = 0.26;

export const Anim = { idle: 0, run: 1, swing: 2, draw: 3, roll: 4, down: 5 } as const;

export interface PlayerView {
  id: string;
  name: string;
  hue: number;
  x: number;
  z: number;
  yaw: number;
  anim: number;
  hp: number;
  max: number;
  level: number;
  /** the car he is driving right now, or "" on foot */
  car: string;
  /** how full its battery is, 0 to 1 */
  charge: number;
  brush: string[];
  cam: boolean;
  mic: boolean;
}

export interface EnemyView {
  id: number;
  kind: "mote" | "murk" | "brute";
  x: number;
  z: number;
  yaw: number;
  st: number; // 0 idle, 1 chase, 2 windup, 3 strike, 4 hurt, 5 dead
  hp: number;
}

/** The Warden at the gate: what everyone needs to draw it. */
export interface BossView {
  x: number;
  z: number;
  yaw: number;
  hp: number;
  max: number;
  /** 0 idle, 1 chasing, 2 winding up a slam, 3 slamming, 4 shield down and dazed, 5 beaten */
  st: number;
  shield: boolean;
  claim: string; // what its shield is asking
  orbs: Array<{ label: string; out: boolean; x: number; z: number }>;
}

export interface DropView { id: number; kind: "coin" | "heart"; x: number; z: number }

export interface SiteView { index: number; spec: Spec; state: State; solved: boolean }

export type ClientMsg =
  | { t: "move"; x: number; z: number; yaw: number; anim: number }
  | { t: "swing"; x: number; z: number; yaw: number }
  | { t: "shoot"; x: number; z: number; yaw: number }
  | { t: "mini"; site: number; result: unknown }
  | { t: "buy"; car: string }
  | { t: "ride"; car: string } // "" to get out
  | { t: "honk" }
  | { t: "learn"; id: string }
  // what is on my screen while I am in a game or a lesson, for the others to watch: a small picture, a few times a second
  | { t: "show"; title: string; frame: string | null; caption?: string }
  // "look here": a watcher points at a spot on someone's activity (x and y are fractions of the picture)
  | { t: "point"; to: string; x: number; y: number }
  // whose activity I have opened to watch large ("" for nobody): only a watcher is sent the full stream of pictures
  | { t: "watch"; who: string }
  | { t: "chat"; text: string }
  | { t: "rtc"; to: string; data: unknown }
  | { t: "media"; cam: boolean; mic: boolean }
  | { t: "travel"; realm: number }
  | { t: "look"; name: string; hue: number };

export type ServerMsg =
  | { t: "welcome"; you: string; profile: Profile; seed: number; realm: number; players: PlayerView[]; sites: SiteView[]; enemies: EnemyView[]; drops: DropView[]; boss: BossView | null; online: boolean }
  | { t: "snap"; players: PlayerView[]; enemies: EnemyView[]; drops: DropView[]; boss: BossView | null }
  | { t: "boss"; ev: "wake" | "windup" | "slam" | "stun" | "hit" | "wrong" | "shield" | "down"; x: number; z: number }
  | { t: "join"; player: PlayerView }
  | { t: "leave"; id: string }
  | { t: "site"; site: SiteView }
  | { t: "zap"; x: number; z: number; why: "fell" | "fainted" }
  | { t: "hurt"; hp: number; x: number; z: number }
  | { t: "struck"; enemy: number; x: number; z: number; dead: boolean; by: string }
  | { t: "arrow"; id: number; by: string; x: number; z: number; yaw: number }
  | { t: "arrowEnd"; id: number; x: number; z: number; hit: boolean }
  | { t: "swung"; by: string }
  | { t: "say"; site: number; text: string; good: boolean; who?: string }
  /** near: he was at the lock when it opened (false: a friend opened it elsewhere on the level, and it is his too) */
  | { t: "page"; key: string; page: PageInfo; first: boolean; coins: number; unlocked: boolean; near: boolean }
  | { t: "pickup"; kind: "coin" | "heart"; x: number; z: number }
  | { t: "profile"; profile: Profile }
  | { t: "chat"; from: string; name: string; text: string }
  | { t: "rtc"; from: string; data: unknown }
  | { t: "level"; level: number }
  | { t: "ride"; car: string; why: "in" | "out" | "empty" | "lock" | "down" }
  | { t: "bought"; car: string }
  | { t: "learned"; id: string }
  | { t: "show"; from: string; name: string; title: string; frame: string | null; caption: string }
  | { t: "point"; from: string; name: string; to: string; x: number; y: number }
  // how many people have my activity open large: I send pictures often only while someone does
  | { t: "watched"; n: number }
  // someone took the stairs: the others may go with them
  | { t: "went"; id: string; name: string; realm: number }
  | { t: "honk"; by: string }
  | { t: "rammed"; x: number; z: number }
  | { t: "full" }
  | { t: "bye"; why: "elsewhere" | "revoked" };

export function newProfile(id: string, name: string): Profile {
  return { id, name, hue: 0.58, coins: 0, pages: {}, mastery: {}, echoes: [], realm: 0, unlocked: 0, defeated: 0, xp: 0, cars: [], car: "", skills: [], updated: Date.now() };
}

export function cleanName(name: unknown): string {
  return String(name ?? "").replace(/[^\p{L}\p{N} '\-]/gu, "").trim().slice(0, 16) || "Traveler";
}

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((c) => typeof c === "string").slice(0, 40) : []);
const carsOf = (p: Profile): string[] => listOf(p.cars).slice(0, 16);

/** Two copies of one player's progress (this device's and the server's): keep everything either one has. */
export function mergeProfiles(a: Profile, b: Profile): Profile {
  const newer = a.updated >= b.updated ? a : b;
  const mastery: Mastery = {};
  for (const k of new Set([...Object.keys(a.mastery), ...Object.keys(b.mastery)])) {
    const x = a.mastery[k];
    const y = b.mastery[k];
    mastery[k] = !x ? y! : !y ? x : x.right + x.wrong >= y.right + y.wrong ? x : y;
  }
  return {
    ...newer,
    coins: Math.max(a.coins, b.coins),
    pages: { ...b.pages, ...a.pages },
    mastery,
    echoes: [...new Set([...a.echoes, ...b.echoes])],
    unlocked: Math.max(a.unlocked, b.unlocked),
    defeated: Math.max(a.defeated, b.defeated),
    xp: Math.max(a.xp ?? 0, b.xp ?? 0),
    // a car bought on either copy is his; coins take the larger pile, so a car is never paid for twice
    cars: [...new Set([...carsOf(a), ...carsOf(b)])],
    // what was learned on either copy is kept here; the room then drops whatever his points do not pay for (`settle`)
    skills: [...new Set([...listOf(a.skills), ...listOf(b.skills)])],
    car: [newer.car, a.car, b.car].find((c) => typeof c === "string" && c) ?? "",
  };
}
