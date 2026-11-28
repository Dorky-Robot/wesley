import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Pack } from "../shared/content";
import { type Story, spokenLines, voiceKey } from "../shared/story";

// Every spoken line gets its voice here, once, ahead of time, with ElevenLabs
// (Felix, 2026-11-28: "we also have access to elevenlabs"). Nothing is
// voiced while anyone plays: the game only plays files this script made.
// A line is filed under a hash of its words, so only a changed line costs
// again.
//
//   npx tsx scripts/voice.ts            # voice whatever is missing, list what it cost
//   npx tsx scripts/voice.ts --music    # also make the music, if it is missing
//   npx tsx scripts/voice.ts --dry      # only say what would be made
//
// The key is a file on the box, never in the repo: ~/.config/wesley/elevenlabs.key

const VOICES: Record<string, string> = {
  George: "JBFqnCBsd6RMkjVDRZzb", Jessica: "cgSgspJ2msm6clMCkdW9", Lily: "pFZP5JQG7iQjIQuC4Bku", Alice: "Xb7hH8MSUJpSbSDYk0k2",
  Bill: "pqHfZKP75CvOlQylNhV4", Callum: "N2lVS1w4EtoT3dr4eOWO", Matilda: "XrExE9yKIg1WjnnlVkGX", Liam: "TX3LPaxmHKxFdv7VOQHJ",
  Sarah: "EXAVITQu4vr4xnSDxMaL", Eric: "cjVigY5qzO86Huf0OWal", Brian: "nPczCjzI2devNBz1zQrb", Roger: "CwhRBWXzGAHq8TQ4Fs17",
  Will: "bIHbv24MWmeRgasZH58o", River: "SAz9YHcvj6GT2YYXdXww", Chris: "iP95p4xoKVk53GoZ742B", Harry: "SOYHLrjzK2X1ezoPC6cr",
  Daniel: "onwK4e9ZLuTAKqWW03F9", Laura: "FGY2WhTYpPnrIDTdsKH5",
};
// who speaks with which voice; an Echo not listed here gets River
const CAST: Record<string, string> = {
  Bento: "George", Ember: "Jessica", "The Gray Keeper": "Lily",
  "egypt-hauler": "Callum", "egypt-scribe": "Matilda", "greece-runner": "Liam", "rome-engineer": "Sarah", "china-paper": "Eric",
  "maya-skywatcher": "Brian", "mali-trader": "Roger", "us-printer": "Will", "longhouse-builder": "River", "fossil-hunter": "Alice",
  "old-drip": "Chris", "wave-printer": "Bill", "cave-painter": "Harry", "inca-quipu-keeper": "River", "monet-painter": "Daniel", "kahlo-painter": "Laura",
};
const MUSIC: Record<string, { seconds: number; prompt: string }> = {
  explore: { seconds: 96, prompt: "Instrumental score for exploring a mysterious island at night in a children's adventure game. Gentle and full of wonder: soft kalimba and harp melody, warm low strings, a distant flute, light shimmering bells, slow steady pulse around 84 BPM. Curious and a little magical, never scary, never busy. Loops smoothly: begins and ends on the same quiet chord. No vocals." },
  warden: { seconds: 64, prompt: "Instrumental boss battle music for a children's adventure game. Driving but playful: taiko-style drums, pizzicato strings, bold brass stabs, a fast marimba ostinato, around 132 BPM. Exciting and heroic, a little mischievous, not dark or frightening. Loops smoothly. No vocals." },
};

const dry = process.argv.includes("--dry");
const keyFile = join(homedir(), ".config/wesley/elevenlabs.key");
const key = existsSync(keyFile) ? (readFileSync(keyFile, "utf8").match(/ELEVENLABS_API_KEY=(\S+)/)?.[1] ?? "") : "";
if (!key && !dry) {
  console.error(`no key at ${keyFile}`);
  process.exit(1);
}

const story = JSON.parse(readFileSync("content/story.json", "utf8")) as Story;
const lines: Array<{ voice: string; text: string }> = spokenLines(story).map((l) => ({ voice: CAST[l.who] ?? "River", text: l.text }));
for (const f of readdirSync("content").filter((n) => n.startsWith("core-"))) {
  const pack = JSON.parse(readFileSync(join("content", f), "utf8")) as Pack;
  for (const e of pack.echoes) for (const text of [...e.intro, e.memory.ask, e.memory.why]) lines.push({ voice: CAST[e.id] ?? "River", text });
}

mkdirSync("public/voice", { recursive: true });
mkdirSync("public/music", { recursive: true });
let made = 0;
let chars = 0;
const have: string[] = [];
for (const l of lines) {
  const k = voiceKey(l.text);
  const file = `public/voice/${k}.mp3`;
  if (existsSync(file)) {
    have.push(k);
    continue;
  }
  chars += l.text.length;
  if (dry) continue;
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICES[l.voice]}?output_format=mp3_44100_64`, {
    method: "POST", headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ text: l.text, model_id: "eleven_multilingual_v2", voice_settings: { stability: 0.42, similarity_boost: 0.75, style: 0.35, use_speaker_boost: true } }),
  });
  if (!r.ok) {
    console.error(`voice: ${r.status} for "${l.text.slice(0, 40)}…": ${(await r.text()).slice(0, 160)}`);
    continue;
  }
  writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  have.push(k);
  made++;
}
// a line nobody says any more does not keep its file
const keep = new Set(lines.map((l) => `${voiceKey(l.text)}.mp3`));
let dropped = 0;
if (!dry) {
  for (const f of readdirSync("public/voice")) {
    if (!keep.has(f)) {
      unlinkSync(join("public/voice", f));
      dropped++;
    }
  }
}
if (dropped) console.log(`removed ${dropped} voices for lines that are gone`);
// the game asks this list before it asks for a file, so a line never voiced is simply silent
writeFileSync("client/voice.json", `${JSON.stringify([...new Set(have)].sort())}\n`);
console.log(dry ? `would voice ${lines.length - have.length} lines, ${chars} characters` : `voiced ${made} new lines (${chars} characters); ${have.length} of ${lines.length} lines have a voice`);

if (process.argv.includes("--music")) {
  for (const [name, m] of Object.entries(MUSIC)) {
    const file = `public/music/${name}.mp3`;
    if (existsSync(file) || dry) {
      console.log(`music: ${name} ${existsSync(file) ? "is there" : "would be made"}`);
      continue;
    }
    const r = await fetch("https://api.elevenlabs.io/v1/music", {
      method: "POST", headers: { "xi-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: m.prompt, music_length_ms: m.seconds * 1000, force_instrumental: true }),
    });
    if (!r.ok) {
      console.error(`music: ${r.status} for ${name}: ${(await r.text()).slice(0, 200)}`);
      continue;
    }
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    console.log(`music: made ${file}`);
  }
}
