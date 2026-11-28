import { expect, it } from "vitest";
import { type Story, beatFor, chapterFor, spokenLines, storySoFar, validateStory } from "../shared/story";
import { generateWorld } from "../shared/world";
import story from "../content/story.json";

const s = story as Story;

it("the storyline has a beat for every page on every island, and opens the gate on the right one", () => {
  const w = generateWorld(1, 0);
  expect(validateStory(s, w.sites.length, w.pagesToLeave)).toEqual([]);
});

it("the story unfolds by how many pages he has found, not by where he went", () => {
  expect(beatFor(s, 0, 1)).toMatch(/^Ha! Did you see that/);
  expect(beatFor(s, 0, 5)).toMatch(/gate/);
  expect(beatFor(s, 0, 9)).toBeNull();
  expect(chapterFor(s, 3).title).toBe("The First Question");
  expect(chapterFor(s, 40).title).toBe("The Unfinished Map");
  const told = storySoFar(s, new Map([[1, 2], [0, 5]]));
  expect(told.length).toBe(7);
  expect(told[0]!.chapter).toBe("The Fire That Remembers");
  expect(told[6]!.text).toMatch(/page from a notebook/);
  expect(chapterFor(s, 0).warden.name).toBe("Tally");
  const lines = spokenLines(s);
  expect(lines.filter((l) => l.who === "The Gray Keeper").length).toBe(10);
  expect(new Set(lines.map((l) => l.text)).size).toBe(lines.length);
});
