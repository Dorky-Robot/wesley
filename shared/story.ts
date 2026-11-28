// The storyline is decided ahead of time and written once (Felix,
// 2026-11-28: "let him explore freely but shape the narrative to follow our
// predetermined storyline loosely"). He may visit an island's places in any
// order; the story does not care which place, only how many pages he has
// brought back. The first page found on an island tells its first beat, the
// second its second, and so on, so the tale always unfolds in order.

export interface Chapter {
  title: string;
  arrive: string[]; // told by the fire the first time he lands
  beats: string[]; // one per page found on the island, in order
}

export interface Story {
  id: string;
  title: string;
  teller: string;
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

export function validateStory(story: Story, pagesPerIsland: number, pagesToLeave: number): string[] {
  const errs: string[] = [];
  const check = (ch: Chapter, at: string) => {
    if (!ch.title || ch.title.length > 40) errs.push(`${at}: title`);
    if (!Array.isArray(ch.arrive) || ch.arrive.length < 1 || ch.arrive.length > 4) errs.push(`${at}: 1 to 4 arriving lines`);
    if (!Array.isArray(ch.beats) || ch.beats.length !== pagesPerIsland) errs.push(`${at}: needs exactly ${pagesPerIsland} beats, one per page`);
    for (const line of [...(ch.arrive ?? []), ...(ch.beats ?? [])]) {
      if (typeof line !== "string" || !line.trim() || line.length > 280) errs.push(`${at}: a line is empty or over 280 characters`);
    }
    // the beat that goes with the page that opens the gate must say so
    if (ch.beats?.[pagesToLeave - 1] && !/gate/i.test(ch.beats[pagesToLeave - 1]!)) errs.push(`${at}: beat ${pagesToLeave} must mention the gate opening`);
  };
  if (!story.teller) errs.push("teller missing");
  story.chapters.forEach((ch, i) => check(ch, `chapter ${i + 1}`));
  check(story.beyond, "beyond");
  return errs;
}
