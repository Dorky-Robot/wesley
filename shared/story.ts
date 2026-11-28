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

export interface Chapter {
  title: string;
  arrive: string[]; // told by the fire the first time he lands
  beats: string[]; // one per page found on the island, in order
  warden: Warden;
}

export interface Story {
  id: string;
  title: string;
  keeper: string;
  spark: string;
  shadow: string;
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

/** Every line that is spoken, with who speaks it: what gets a voice ahead of time. */
export function spokenLines(story: Story): Array<{ who: string; text: string }> {
  const out: Array<{ who: string; text: string }> = [];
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
