// The storyline is decided ahead of time and written once (Felix,
// 2026-11-28: "let him explore freely but shape the narrative to follow our
// predetermined storyline loosely", then "a really cool story line"). He may
// visit an island's places in any order; the story does not care which
// place, only how many pages he has brought back. The first page found on
// an island tells its first beat, the second its second, and so on, so the
// tale always unfolds in order. The fifth wakes the island's Warden.
//
// Three voices tell it: the keeper of the camp fire (arriving), the spark
// in his lantern (every beat), and a voice in the fog (at each Warden).
//
// The keeper is a lens grinder named Bento, and what he says is Spinoza's
// (Felix, 2026-11-28: "the whole plot could be the philosophical exploration
// of spinoza points of view of right or wrong and how it depends"): nothing
// is good or bad in itself, only for someone; everything strives to keep on
// being what it is; understand a thing instead of hating it; a fear you
// understand grows smaller; joy is growing. After each Warden he asks a
// question that has no wrong answer.

export interface Warden {
  name: string;
  title: string;
  taunt: string; // the voice in the fog, as the Warden rises
  fall: string; // the same voice, as it falls
  after: string; // the spark, afterwards
  /** What the keeper asks once it has fallen. There is no wrong answer: each one is met and turned over. */
  ponder: { ask: string; choices: Array<{ say: string; reply: string }> };
}

export interface Lesson {
  title: string;
  /** what he is said to have mastered at the end */
  skill: string;
  /** told one at a time, each with a moving picture */
  lines: string[];
  /** what he is asked to do himself */
  turn: string;
  /** said when he has done it */
  done: string;
}

export interface Chapter {
  title: string;
  arrive: string[]; // told by the fire the first time he lands
  /**
   * A film shown the first time he lands here, before anything is said by the fire: `name` is its file
   * in public/film (made in Blender by art/<name>.py), and `over` is which arriving line is told over it.
   */
  film?: { name: string; over: number };
  beats: string[]; // one per page found on the island, in order
  warden: Warden;
}

export interface Story {
  id: string;
  title: string;
  keeper: string;
  spark: string;
  shadow: string;
  /**
   * The people this game is for (Felix, 2026-11-28: "wesley, avery, sara, emma, jacob, art, carol are
   * the names you want ot use"). A line may say {name}: whoever is playing hears their own, and every
   * such line is voiced once for each of them. The others are the crew he races.
   */
  names: string[];
  /** what {name} becomes for a player who is not one of them */
  friend: string;
  /** what is said around the garage and his cars */
  garage: { keeper: string; hint: string; bought: string; empty: string; lock: string; rival: string };
  /**
   * What the keeper teaches the first time a kind of lock opens: a short cut scene that says the idea
   * more fully, and ends with something he has to do himself (Felix, 2026-11-28: "a mini lecture, but
   * deguised as a video game skills he needs to master to keep moving forward"). By kind of lock.
   */
  lessons: Record<string, Lesson>;
  /**
   * The cut scene when a lock opens: the Hush lets go of the room, and the spark tells the next beat
   * of the story over it. `lifts` is what she says when there is no new beat to tell; `open` is the
   * words under the page's name.
   */
  cine: { lifts: string; open: string };
  chapters: Chapter[]; // one per island, from the first
  beyond: Chapter; // every island after the written ones
}

export function chapterFor(story: Story, realm: number): Chapter {
  return story.chapters[realm] ?? story.beyond;
}

/** The beat told when the nth page (counting from 1) is found on an island. */
export function beatFor(story: Story, realm: number, nth: number): string | null {
  return chapterFor(story, realm).beats[nth - 1] ?? null;
}

/** Everything the story has told him so far, oldest first. */
export function storySoFar(story: Story, pagesByRealm: Map<number, number>): Array<{ chapter: string; text: string }> {
  const out: Array<{ chapter: string; text: string }> = [];
  for (const realm of [...pagesByRealm.keys()].sort((a, b) => a - b)) {
    const ch = chapterFor(story, realm);
    for (const text of ch.beats.slice(0, pagesByRealm.get(realm))) out.push({ chapter: ch.title, text });
  }
  return out;
}

/** The name the story knows a player by, if they are one of its people: "wesley f" is Wesley. */
export function knownName(story: Story, player: string): string | null {
  const first = player.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return story.names.find((n) => n.toLowerCase() === first) ?? null;
}

/** A line as this player hears it. */
export function lineFor(story: Story, text: string, player: string): string {
  return text.replaceAll("{name}", knownName(story, player) ?? story.friend);
}

/** Who he races: everyone the story knows, but never himself. */
export function crewFor(story: Story, player: string): string[] {
  const me = knownName(story, player);
  return story.names.filter((n) => n !== me);
}

/** Every line that is spoken, with who speaks it: what gets a voice ahead of time. */
export function spokenLines(story: Story): Array<{ who: string; text: string }> {
  const lines = writtenLines(story);
  const out: Array<{ who: string; text: string }> = [];
  for (const l of lines) {
    if (!l.text.includes("{name}")) out.push(l);
    else for (const n of [...story.names, story.friend]) out.push({ who: l.who, text: l.text.replaceAll("{name}", n) });
  }
  return out;
}

function writtenLines(story: Story): Array<{ who: string; text: string }> {
  const out: Array<{ who: string; text: string }> = [];
  out.push({ who: story.keeper, text: story.garage.keeper });
  for (const text of [story.garage.hint, story.garage.bought, story.garage.empty, story.garage.lock, story.garage.rival]) out.push({ who: story.spark, text });
  if (story.cine) out.push({ who: story.spark, text: story.cine.lifts });
  for (const l of Object.values(story.lessons ?? {})) for (const text of [...l.lines, l.turn, l.done]) out.push({ who: story.keeper, text });
  for (const ch of [...story.chapters, story.beyond]) {
    for (const text of ch.arrive) out.push({ who: story.keeper, text });
    for (const text of ch.beats) out.push({ who: story.spark, text });
    out.push({ who: story.shadow, text: ch.warden.taunt }, { who: story.shadow, text: ch.warden.fall }, { who: story.spark, text: ch.warden.after });
    out.push({ who: story.keeper, text: ch.warden.ponder.ask });
    for (const c of ch.warden.ponder.choices) out.push({ who: story.keeper, text: c.reply });
  }
  return out;
}

export function validateStory(story: Story, pagesPerIsland: number, pagesToLeave: number): string[] {
  const errs: string[] = [];
  const check = (ch: Chapter, at: string) => {
    if (!ch.title || ch.title.length > 40) errs.push(`${at}: title`);
    if (!Array.isArray(ch.arrive) || ch.arrive.length < 1 || ch.arrive.length > 4) errs.push(`${at}: 1 to 4 arriving lines`);
    if (!Array.isArray(ch.beats) || ch.beats.length !== pagesPerIsland) errs.push(`${at}: needs exactly ${pagesPerIsland} beats, one per page`);
    const w = ch.warden;
    if (!w || !w.name || !w.title) errs.push(`${at}: needs a Warden with a name and a title`);
    const pond = w?.ponder;
    if (!pond || !Array.isArray(pond.choices) || pond.choices.length < 2 || pond.choices.length > 3 || pond.choices.some((c) => !c.say || c.say.length > 60)) {
      errs.push(`${at}: the Warden's question needs 2 or 3 short answers, each with a reply`);
    }
    for (const line of [...(ch.arrive ?? []), ...(ch.beats ?? []), w?.taunt, w?.fall, w?.after, pond?.ask, ...(pond?.choices ?? []).map((c) => c.reply)]) {
      if (typeof line !== "string" || !line.trim() || line.length > 280) errs.push(`${at}: a line is empty or over 280 characters`);
    }
    // the beat that goes with the page that wakes the Warden must point him at the gate
    if (ch.beats?.[pagesToLeave - 1] && !/gate/i.test(ch.beats[pagesToLeave - 1]!)) errs.push(`${at}: beat ${pagesToLeave} must send him to the gate`);
  };
  if (!story.keeper || !story.spark || !story.shadow) errs.push("the three voices need names");
  if (!Array.isArray(story.names) || story.names.length < 1 || story.names.some((n) => !/^\p{L}{2,12}$/u.test(n)) || !story.friend) errs.push("names: one plain word each, and a word for everyone else");
  const g = story.garage;
  for (const k of ["keeper", "hint", "bought", "empty", "lock", "rival"] as const) if (typeof g?.[k] !== "string" || !g[k].trim() || g[k].length > 280) errs.push(`garage: ${k}`);
  if (!story.cine?.lifts || !story.cine?.open) errs.push("cine: what the spark says when the Hush lifts, and the words under a page's name");
  for (const [kind, l] of Object.entries(story.lessons ?? {})) {
    if (!l.title || !l.skill || !Array.isArray(l.lines) || l.lines.length < 1 || l.lines.length > 4) errs.push(`lesson ${kind}: a title, a skill and 1 to 4 lines`);
    for (const text of [...(l.lines ?? []), l.turn, l.done]) if (typeof text !== "string" || !text.trim() || text.length > 280) errs.push(`lesson ${kind}: a line is empty or over 280 characters`);
  }
  // the only blank a line may leave is {name}
  for (const l of writtenLines(story)) if (/[{}]/.test(l.text.replaceAll("{name}", ""))) errs.push(`a line has a blank that is not {name}: ${l.text.slice(0, 40)}`);
  story.chapters.forEach((ch, i) => check(ch, `chapter ${i + 1}`));
  check(story.beyond, "beyond");
  return errs;
}

/** The name a voiced line is filed under: the same in the script that voices it and the game that plays it. */
export function voiceKey(text: string): string {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0") + text.length.toString(16);
}
