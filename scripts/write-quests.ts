import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Pack, validatePack } from "../shared/content";

// Claude writes quests ahead of time (Felix, 2026-11-28: "Claude writes
// quests ahead"). This asks Claude, on this box and on the Max plan, for a
// new content pack, and lets it into content/ only through three gates:
//
//   1. validatePack: the shape, the lengths, one right answer each
//   2. a second Claude pass that checks every fact and drops what it doubts
//   3. a person reads the file before it is committed
//
//   npx tsx scripts/write-quests.ts core-2 --echoes 6 --picks 18 --about "weather, the Inca, Monet"
//
// Nothing here runs while anyone plays.

const args = process.argv.slice(2);
const id = args[0];
const flag = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1]! : fallback;
};
if (!id || !/^[a-z0-9-]+$/.test(id)) {
  console.error('usage: tsx scripts/write-quests.ts <pack-id> [--echoes 6] [--picks 18] [--about "topics"] [--model sonnet]');
  process.exit(2);
}
const wantEchoes = Number(flag("echoes", "6"));
const wantPicks = Number(flag("picks", "18"));
const about = flag("about", "a spread across history, science and art that the existing packs do not cover yet");
const model = flag("model", "sonnet");

const existing: Pack[] = readdirSync("content").filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(join("content", f), "utf8")) as Pack);
if (existing.some((p) => p.id === id)) {
  console.error(`content/${id}.json already exists`);
  process.exit(2);
}
const core = existing[0]!;

function ask(prompt: string): string {
  // Always name the model: an unflagged `claude -p` picks the most expensive one.
  const res = spawnSync("claude", ["-p", "--model", model], { input: prompt, encoding: "utf8", cwd: "/tmp", timeout: 600_000, maxBuffer: 20_000_000 });
  if (res.status !== 0) throw new Error(`claude failed: ${(res.stderr || res.stdout || "").slice(0, 400)}`);
  return res.stdout;
}

function jsonIn(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < 0) throw new Error("no JSON in the answer");
  return JSON.parse(text.slice(start, end + 1));
}

const brief = `You are writing content for "The Lost Atlas", an adventure game for one boy in grades 3 to 4 (age 8 to 10).
In the game a gray fog called the Hush makes the world forget. He restores what was forgotten and earns pages of the Atlas.

Write a content pack as ONE JSON object and nothing else. Its TypeScript shape and rules:

${readFileSync("shared/content.ts", "utf8").split("const SUBJECTS")[0]}

Hard limits (the game refuses a pack that breaks one):
- picks: exactly 4 options each, every option at most 22 characters (it is painted on an archery target), prompt at most 90 characters, why at most 200. "correct" is the index of the right option. Vary where the right answer sits. subject is "science", "history" or "art" (math is generated elsewhere). skill looks like "sci.weather" or "hist.inca" or "art.artists".
- echoes: id is lowercase-with-dashes; 1 to 4 intro lines of at most 220 characters; 2 questions; each question has 3 choices of at most 80 characters and one reply per choice of at most 260 characters; hue is 0 to 1; gift.name at most 50 characters and gift.fact at most 240.

What makes it good:
- An Echo is a person (or, rarely, a thing) from a real time and place who has forgotten something they know well. They speak in the first person, warmly, with a little humor, in short sentences a 9-year-old can read aloud. The Hush is why they forgot.
- Every question is answered by thinking, not by trivia recall alone: the wrong choices are tempting but clearly wrong once you think.
- A reply to a WRONG choice never just says "no". It gives a hint or a reason, in the Echo's voice, without giving the answer away. A reply to the RIGHT choice adds one more true, vivid detail.
- gift.fact is the one thing he should remember: true, specific, and complete in itself.
- Every fact must be true and uncontroversial among historians and scientists. Use round, defensible numbers ("about 2,000 years ago"). When a real people or culture is shown, be respectful and accurate; do not invent personal names for members of living cultures, give them a role instead.
- No violence, death in detail, religion as doctrine, or anything frightening. Use plain words: no semicolons, no dashes for asides.
- For a pick, "why" teaches the idea in one or two sentences, so a miss still teaches.

Two examples from the existing pack, to match in voice and shape:
${JSON.stringify({ picks: core.picks.slice(0, 2), echoes: core.echoes.slice(0, 1) }, null, 1)}

Already covered, do not repeat these:
- Echoes: ${existing.flatMap((p) => p.echoes.map((e) => `${e.who} (${e.where})`)).join("; ")}
- Questions: ${existing.flatMap((p) => p.picks.map((q) => q.prompt)).join(" | ")}

Now write pack id "${id}", grade "3-4", with ${wantEchoes} echoes and ${wantPicks} picks, about: ${about}.
Spread the echoes across history, science and art. Return only the JSON object.`;

console.log(`asking ${model} for ${wantEchoes} echoes and ${wantPicks} questions…`);
let pack = jsonIn(ask(brief)) as Pack;
let errs = validatePack(pack);
if (errs.length) {
  console.log(`first draft broke ${errs.length} rules, asking for a fix…`);
  pack = jsonIn(ask(`${brief}\n\nYour last draft was refused for these reasons:\n${errs.join("\n")}\n\nHere it is:\n${JSON.stringify(pack)}\n\nReturn the whole corrected JSON object and nothing else.`)) as Pack;
  errs = validatePack(pack);
}
if (errs.length) {
  console.error(`REFUSED, nothing written:\n${errs.join("\n")}`);
  process.exit(1);
}

console.log("checking every fact with a second pass…");
const verdict = jsonIn(ask(`You are a careful fact checker for a children's educational game (grades 3 to 4).
Below is a content pack. Check every pick (its prompt, which option is marked correct, and its "why") and every echo (who and where, each question's correct choice, every reply, and the gift fact).
Flag an item if anything in it is false, disputed among experts, misleading to a child, has more than one defensible right answer, has no right answer, or is not suitable for a 9-year-old. Be strict: when in doubt, flag it.

Return ONLY a JSON object: {"picks": [{"index": 0, "problem": "…"}], "echoes": [{"id": "…", "problem": "…"}]} listing only the flagged items. Empty arrays if all is well.

${JSON.stringify(pack)}`)) as { picks: Array<{ index: number; problem: string }>; echoes: Array<{ id: string; problem: string }> };

const badPicks = new Map((verdict.picks ?? []).map((p) => [p.index, p.problem]));
const badEchoes = new Map((verdict.echoes ?? []).map((e) => [e.id, e.problem]));
for (const [i, why] of badPicks) console.log(`  dropped question "${pack.picks[i]?.prompt}": ${why}`);
for (const [eid, why] of badEchoes) console.log(`  dropped echo ${eid}: ${why}`);

const known = new Set(existing.flatMap((p) => [...p.picks.map((q) => q.prompt.toLowerCase()), ...p.echoes.map((e) => e.id)]));
const kept: Pack = {
  id, grade: "3-4",
  picks: pack.picks.filter((q, i) => !badPicks.has(i) && !known.has(q.prompt.toLowerCase())),
  echoes: pack.echoes.filter((e) => !badEchoes.has(e.id) && !known.has(e.id)),
};
const again = validatePack(kept);
if (again.length) {
  console.error(`REFUSED after checking, nothing written:\n${again.join("\n")}`);
  process.exit(1);
}
writeFileSync(join("content", `${id}.json`), `${JSON.stringify(kept, null, 2)}\n`);
console.log(`wrote content/${id}.json: ${kept.echoes.length} echoes, ${kept.picks.length} questions.`);
console.log("Read it before committing: the last gate is a person.");
