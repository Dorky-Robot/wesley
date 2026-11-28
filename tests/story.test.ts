import { expect, it } from "vitest";
import { type Story, beatFor, chapterFor, crewFor, lineFor, spokenLines, storySoFar, validateStory } from "../shared/story";
import { generateWorld } from "../shared/world";
import story from "../content/story.json";

const s = story as Story;

it("the storyline has a beat for every page on every island, and opens the gate on the right one", () => {
  const w = generateWorld(1, 0);
  expect(validateStory(s, w.sites.length, w.pagesToLeave)).toEqual([]);
});

it("the story unfolds by how many pages he has found, not by where he went", () => {
  expect(beatFor(s, 0, 1)).toMatch(/^Ha! The door opened/);
  expect(beatFor(s, 0, 5)).toMatch(/gate/);
  expect(beatFor(s, 0, 9)).toBeNull();
  expect(chapterFor(s, 3).title).toBe("The First Question");
  expect(chapterFor(s, 0).title).toBe("The Lens Grinder");
  expect(chapterFor(s, 40).title).toBe("The Unfinished Map");
  const told = storySoFar(s, new Map([[1, 2], [0, 5]]));
  expect(told.length).toBe(7);
  expect(told[0]!.chapter).toBe("The Lens Grinder");
  expect(told[6]!.text).toMatch(/page from a notebook/);
  expect(chapterFor(s, 2).warden.ponder.choices.length).toBe(3);
  expect(chapterFor(s, 0).warden.name).toBe("Tally");
  const lines = spokenLines(s);
  expect(lines.filter((l) => l.who === "The Gray Keeper").length).toBe(10);
  expect(lines.filter((l) => l.who === "Bento").length).toBeGreaterThan(30);
  expect(new Set(lines.map((l) => l.text)).size).toBe(lines.length);
});

it("calls whoever is playing by their own name, and has a voice ready for each of them", () => {
  expect(s.names).toEqual(["Wesley", "Avery", "Sara", "Emma", "Jacob", "Art", "Carol"]);
  const hello = chapterFor(s, 0).arrive[0]!;
  expect(lineFor(s, hello, "Wesley")).toMatch(/^There you are, Wesley\./);
  expect(lineFor(s, hello, "carol b")).toMatch(/^There you are, Carol\./);
  expect(lineFor(s, hello, "Dad")).toMatch(/^There you are, Mapkeeper\./);
  // nobody races themself
  expect(crewFor(s, "Wesley")).toEqual(["Avery", "Sara", "Emma", "Jacob", "Art", "Carol"]);
  expect(crewFor(s, "Dad").length).toBe(7);
  const spoken = new Set(spokenLines(s).map((l) => l.text));
  for (const who of [...s.names, "Dad"]) expect(spoken.has(lineFor(s, hello, who))).toBe(true);
  expect([...spoken].some((t) => t.includes("{"))).toBe(false);
});
