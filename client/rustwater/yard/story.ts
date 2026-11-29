import * as THREE from "three";
import { buildBoy, UNCLE, type Paint } from "../boy";
import { buildBuggy, buildDent, buildEcho } from "../actors";
import { playFilm, type Shot } from "./film";
import { fight } from "./fight";

// Chapter one: "And then they forgot". (Felix, 2026-11-29: "ok. lets create the first chapter of
// the game".) It follows docs/OPENING.md from the bedtime story to the first Echo on the road.
//
// The chapter is a list of steps, told in order. Each step is a film, a thing to do in a place, or a
// nearer view he steps into. Where he has got to is kept on the device, so closing the page costs
// nothing; "?restart" begins it again, and "?step=N" opens it at a step, for whoever is working on it.
//
// What is said is written here ahead of time. Nothing is made up while he plays, and for now nothing
// is spoken aloud: the voices are still to be recorded (scripts/voice.ts), from these same lines.

export type Actor = { tip: THREE.Group; body: THREE.Group; shade: THREE.Mesh; where: string; x: number; y: number; facing: number; shown: boolean; wide: number };
export type World = {
  K: number;
  at: { x: number; y: number };
  flat: Paint;
  actor: (build: (g: THREE.Group) => void, where: string) => Actor;
  glint: (where: string, x: number, y: number, color?: THREE.ColorRepresentation) => { x: number; y: number; on: boolean };
  place: () => string;
  go: (name: string, arrive?: [number, number]) => Promise<void>;
  busy: () => boolean;
  each: (f: (dt: number, t: number) => void) => void;
  freeze: (b: boolean) => void;
  ride: (a: Actor | null) => void;
  carry: (b: boolean) => void;
  point: (to: [number, number] | null) => void;
  near: (x: number, y: number, r: number) => boolean;
  standable: (x: number, y: number) => boolean;
};

const KEY = "rustwater.chapter1";
const el = (id: string): HTMLElement => document.getElementById(id)!;
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const P = "/concept/opening/", C = "/concept/";

// ---- the films: the storyboard's paintings, with their lines ----
const BEDTIME: Shot[] = [
  { picture: C + "14-the-arts-of-old.jpg", who: "A voice", line: "Once, people could lift a stone just by knowing it." },
  { picture: P + "o02-the-pebble.jpg", who: "A voice", line: "They learned it slowly. By doing. From someone who already could." },
  { picture: C + "22-the-old-wars.jpg", who: "A voice", line: "They were not always kind with it." },
  { picture: P + "o04-solace-is-made.jpg", who: "A voice", line: "So some tired mothers and fathers made a helper. So that no child would ever have to struggle again." },
  { picture: P + "o05-the-forgetting.jpg", who: "A boy", line: "And then?" },
  { picture: P + "o05-the-forgetting.jpg", who: "A voice", line: "And then they forgot." },
  { picture: P + "o06-rustwater-rain.jpg", line: "Rustwater. Where the old road ends." },
  { picture: P + "o07-the-bedtime-story.jpg", who: "Wesley", line: "Is it true?" },
  { picture: P + "o07-the-bedtime-story.jpg", who: "Uncle", line: "I don't know. What do you think?" },
  { picture: P + "o07-the-bedtime-story.jpg", who: "Wesley", line: "I think you made it up." },
  { picture: P + "o07-the-bedtime-story.jpg", who: "Uncle", line: "Then tomorrow you can help me make the car up too." },
];
const THE_ASKING: Shot[] = [
  { picture: P + "o08-it-will-not-start.jpg", who: "Uncle", line: "Forty-one days. Again." },
  { picture: P + "o09-he-asks.jpg", who: "Solace", line: "You are tired. Shall I?" },
  { picture: P + "o09-he-asks.jpg", who: "Uncle", line: "...Fix it." },
  { picture: P + "o10-the-morning-after.jpg", who: "Wesley", line: "How did it do it?" },
  { picture: P + "o10-the-morning-after.jpg", who: "Uncle", line: "Does it matter? It runs." },
  { picture: P + "o11-he-will-not-ask.jpg", who: "Solace", line: "Would you like me to..." },
  { picture: P + "o11-he-will-not-ask.jpg", line: "He threw the mended gear into the yard. He would not ask." },
  { picture: P + "o12-two-gears.jpg", line: "That night he sat down with two gears. A small one and a big one." },
];
const THE_LIFT: Shot[] = [
  { picture: C + "02-first-grasp.jpg", line: "The wrench at the end of the bench trembled. And lifted." },
  { picture: C + "02-first-grasp.jpg", who: "Ember", line: "Did YOU do that?!" },
  { picture: C + "02-first-grasp.jpg", who: "Wesley", line: "...I think so." },
];
const THE_TITLE: Shot[] = [{ picture: P + "o15-the-road.jpg", title: "RUSTWATER" }];
const THE_END: Shot[] = [
  { picture: P + "o19-first-echo.jpg", who: "Dent", line: "There is a winch for that." },
  { picture: P + "o19-first-echo.jpg", who: "Ember", line: "Did you SEE that? He did it with NOTHING!" },
  { picture: P + "o15-the-road.jpg", title: "End of chapter one", line: "The road goes on. More of it is coming." },
];

// ---- words on the screen while he plays ----
const goal = (text: string | null): void => {
  el("goal").textContent = text ?? "";
  el("goal").hidden = !text;
};
let talking = 0;
const say = async (who: string, line: string, ms = 3400): Promise<void> => {
  const mine = ++talking;
  el("talk-who").textContent = who;
  el("talk-line").textContent = line;
  el("talk").hidden = false;
  await wait(ms);
  if (mine === talking) el("talk").hidden = true;
};

export async function chapterOne(w: World): Promise<void> {
  const K = w.K;
  const ask = new URLSearchParams(location.search);
  if (ask.has("restart")) localStorage.removeItem(KEY);
  let step = ask.has("step") ? Number(ask.get("step")) : Number(localStorage.getItem(KEY) ?? 0);
  const until = (ok: () => boolean): Promise<void> =>
    new Promise((done) => {
      let over = false;
      w.each(() => {
        if (over || !ok()) return;
        over = true;
        done();
      });
    });
  const film = async (shots: Shot[]): Promise<void> => {
    w.freeze(true);
    await playFilm(shots);
    w.freeze(false);
  };
  const inPlace = async (name: string, arrive?: [number, number]): Promise<void> => {
    if (w.place() !== name) await w.go(name, arrive);
  };

  // the cast, put where the story has them
  const uncle = w.actor((g) => { buildBoy(g, w.flat, UNCLE); g.scale.setScalar(1.32); }, "yard");
  Object.assign(uncle, { x: 872 * K, y: 268 * K, facing: Math.PI * 0.9, wide: 1.2 });
  let dentEyes: THREE.Mesh[] = [];
  const dent = w.actor((g) => void (dentEyes = buildDent(g, w.flat).eyes), "yard");
  Object.assign(dent, { x: 652 * K, y: 300 * K, facing: Math.PI, wide: 1.5 });
  const lit = w.flat(1.0, 0.86, 0.35);
  const wake = (): void => dentEyes.forEach((e) => void (e.material = lit));
  const buggy = w.actor((g) => void buildBuggy(g, w.flat), "road");
  buggy.wide = 2.2;
  const echo = w.actor((g) => void buildEcho(g, w.flat), "road");
  Object.assign(echo, { x: 700 * K, y: 232 * K, facing: Math.PI, wide: 1.6 });
  let following = false;
  w.each((dt) => {
    if (!following || dent.where !== w.place()) return;
    // Dent comes along a few steps behind, and stops when he is near enough
    const dx = w.at.x - dent.x, dy = w.at.y - dent.y, d = Math.hypot(dx, dy);
    if (d > 110) {
      dent.x += (dx / d) * 210 * dt;
      dent.y += (dy / d) * 210 * dt * 0.77;
      dent.facing = Math.atan2(dx, -dy);
    }
  });

  const steps: (() => Promise<void>)[] = [
    // 0. the bedtime story
    () => film(BEDTIME),
    // 1. the yard: three parts for the car. Nothing here can be failed and nothing is a puzzle.
    async () => {
      await inPlace("yard");
      uncle.shown = dent.shown = true;
      const parts = [w.glint("yard", 258 * K, 300 * K), w.glint("yard", 500 * K, 700 * K), w.glint("yard", 1100 * K, 730 * K)];
      const names = ["A fan belt!", "A spark plug!", "A good strong bolt!"];
      void say("Uncle", "Morning! The car needs three parts. They are somewhere in this yard. Go and find them!", 5200);
      let found = 0;
      goal("Find three parts for the car · 0 of 3");
      const nearestPart = (): void => {
        // the arrow points at whichever part is nearest: he may fetch them in any order
        const left = parts.filter((p) => p.on).sort((a, b) => Math.hypot(a.x - w.at.x, a.y - w.at.y) - Math.hypot(b.x - w.at.x, b.y - w.at.y));
        w.point(left[0] ? [left[0].x, left[0].y] : null);
      };
      await until(() => {
        nearestPart();
        for (const p of parts) {
          if (p.on && w.near(p.x, p.y, 52)) {
            p.on = false;
            void say("Wesley", `${names[found]} ${["That's one.", "That's two.", "That's all three!"][found]}`);
            found++;
            goal(found < 3 ? `Find three parts for the car · ${found} of 3` : "Take them to your uncle, by the workshop");
          }
        }
        return found === 3;
      });
      w.point([uncle.x, uncle.y + 52]);
      await until(() => w.near(uncle.x, uncle.y + 40, 110));
      w.point(null);
      goal(null);
      await say("Uncle", "All three! Good eye. Let's see if she runs.");
    },
    // 2. it will not start, and he asks
    () => film(THE_ASKING),
    // 3. the bench, close up: a nearer view, on its own page, which sends him back here when it is done
    async () => {
      localStorage.setItem(KEY, "4");
      document.body.classList.add("leaving");
      await wait(700);
      location.href = "/rustwater/?story";
      await new Promise(() => {}); // the page is leaving
    },
    // 4. the wrench lifts
    () => film(THE_LIFT),
    // 5. the yard again: his first power, the car, Dent, and the road
    async () => {
      await inPlace("yard", [942 * K, 268 * K]);
      uncle.shown = dent.shown = true;
      Object.assign(uncle, { x: 836 * K, y: 252 * K, facing: Math.PI * 1.2 }); // sitting by the door, like the robots
      const gear = w.glint("yard", 690 * K, 540 * K, 0x7fffe6);
      goal("Fetch the gear he threw into the yard");
      w.point([gear.x, gear.y]);
      await until(() => w.near(gear.x, gear.y, 52));
      gear.on = false;
      w.carry(true);
      void say("Ember", "You're HOLDING it! With nothing! Bring it here, bring it here!", 4200);
      goal("Carry it to the car");
      const car = w.glint("yard", 880 * K, 384 * K);
      w.point([car.x, car.y]);
      await until(() => w.near(car.x, car.y, 56));
      car.on = false;
      w.carry(false);
      w.point(null);
      goal(null);
      await say("Wesley", "It goes here. I know why it goes here.");
      await say("Ember", "She's running! Ha! SHE'S RUNNING!");
      goal("Wake Dent, the orange hauling robot");
      w.point([dent.x, dent.y + 40]);
      await until(() => w.near(dent.x, dent.y, 96));
      w.point(null);
      goal(null);
      await say("Wesley", "Dent. Wake up.");
      wake();
      await say("Dent", "It is not morning.");
      await say("Wesley", "It has been morning for forty years.");
      await say("Dent", "...Then I am late.");
      following = true;
      goal("Take the old road out of town");
      w.point([438 * K, 150 * K]);
      await until(() => w.near(438 * K, 150 * K, 46));
      w.point(null);
      goal(null);
    },
    // 6. the title
    async () => {
      following = false;
      await film(THE_TITLE);
    },
    // 7. the road, driven: the first Echo stands in it
    async () => {
      await inPlace("road", [668 * K, 700 * K]);
      dent.shown = false; // he rides in the back
      echo.shown = true;
      w.ride(buggy);
      void say("Ember", "The road! I love the road. I think. I've never seen one.", 4600);
      goal("Drive up the old road");
      w.point([echo.x, echo.y + 150]);
      await until(() => w.near(echo.x, echo.y, 190));
      w.point(null);
      goal(null);
      w.freeze(true);
      await say("Dent", "Something is standing in the road.", 2600);
    },
    // 8. the first fight, close up
    async () => {
      await inPlace("road", [690 * K, 420 * K]);
      echo.shown = true;
      w.ride(buggy);
      w.freeze(true);
      await fight();
      echo.shown = false;
      w.freeze(false);
    },
    // 9. the end of the chapter
    async () => {
      await film(THE_END);
      await inPlace("road", [690 * K, 420 * K]);
      w.ride(buggy);
      goal("End of chapter one. The road is yours to drive.");
    },
  ];
  (window as unknown as { __story: unknown }).__story = { step: () => step, steps: steps.length };
  for (; step < steps.length; step++) {
    localStorage.setItem(KEY, String(step));
    await steps[step]();
  }
  localStorage.setItem(KEY, String(steps.length - 1)); // opened again, it shows the end and the road
}
