import { describe, expect, it } from "vitest";
import { Rng } from "../shared/rng";
import { generateWorld, heightAt, walkable, roomAt, SITE_RADIUS } from "../shared/world";
import { MATH_SKILLS, mathPick, record, level, type Mastery } from "../shared/curriculum";
import { validatePack, type Pack } from "../shared/content";
import { generate, traceBeam, mixName, dip, recipe, stoneAt, stoneCenter, mazeSolvable, takeStep, flowFault, STONES, MIRRORS, type MirrorsSpec, type MirrorsState } from "../shared/challenges";
import core from "../content/core-1.json";

const pack = core as Pack;

describe("a level of the Deep", () => {
  it("is the same for everyone who has the seed", () => {
    const a = generateWorld(1234, 0);
    const b = generateWorld(1234, 0);
    expect(Array.from(a.heights)).toEqual(Array.from(b.heights));
    expect(a.sites).toEqual(b.sites);
    expect(a.props.length).toBe(b.props.length);
    expect(generateWorld(1234, 1).sites).not.toEqual(a.sites);
  });

  it("is one road of five locked rooms to a Warden's hall, with three rooms off to the side", () => {
    for (const seed of [1, 77, 20261128, 99999]) {
      for (let realm = 0; realm < 5; realm++) {
        const w = generateWorld(seed, realm);
        expect(w.sites.length, `seed ${seed} depth ${realm}`).toBe(8);
        expect(w.sites.filter((s) => s.main).map((s) => s.order).sort()).toEqual([0, 1, 2, 3, 4]);
        expect(w.doors.length).toBe(5);
        expect(w.rooms.filter((r) => r.kind === "camp").length).toBe(1);
        expect(w.rooms.filter((r) => r.kind === "warden").length).toBe(1);
        expect(w.camps.length).toBeGreaterThanOrEqual(20);
        expect(walkable(w, w.spawn.x, w.spawn.z)).toBe(true);
        expect(roomAt(w, w.arena.x, w.arena.z)?.kind).toBe("warden");
        for (const s of w.sites) {
          // open floor across the whole mechanism
          for (let a = 0; a < 8; a++) expect(walkable(w, s.x + Math.cos(a) * (SITE_RADIUS - 1), s.z + Math.sin(a) * (SITE_RADIUS - 1))).toBe(true);
          expect(heightAt(w, s.x, s.z)).toBeCloseTo(s.y, 5);
        }
        // every door stands in a corridor, not in a room or a wall
        for (const d of w.doors) {
          expect(walkable(w, d.x, d.z)).toBe(true);
          expect(roomAt(w, d.x, d.z)).toBeNull();
        }
        // monsters stand on floor
        for (const c of w.camps) expect(walkable(w, c.x, c.z), `camp at ${c.x},${c.z}`).toBe(true);
        expect(new Set(w.sites.map((s) => s.subject))).toEqual(new Set(["math", "science", "history", "art"]));
      }
    }
  });

  it("can be walked from the camp to every room and to the stairs, and has walls", () => {
    const w = generateWorld(20261128, 0);
    const step = 2;
    const key = (x: number, z: number) => `${x},${z}`;
    const seen = new Set<string>([key(w.spawn.x, w.spawn.z)]);
    const queue = [[w.spawn.x, w.spawn.z]];
    while (queue.length) {
      const [x, z] = queue.pop()!;
      for (const [dx, dz] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const nx = x! + dx!;
        const nz = z! + dz!;
        if (seen.has(key(nx, nz)) || !walkable(w, nx, nz)) continue;
        seen.add(key(nx, nz));
        queue.push([nx, nz]);
      }
    }
    for (const s of w.sites) expect(seen.has(key(s.x, s.z)), `site ${s.key}`).toBe(true);
    expect(seen.has(key(w.gate.x, Math.round(w.gate.z / 2) * 2))).toBe(true);
    // most of the level is not floor: it is a dungeon, not a field
    expect(seen.size * 4).toBeLessThan(w.size * w.size * 0.3);
  });
});

describe("math questions", () => {
  it("always have exactly one right answer among distinct options", () => {
    const rng = new Rng(5);
    for (const skill of MATH_SKILLS) {
      for (const lvl of [0, 1, 2]) {
        const m: Mastery = {};
        for (let i = 0; i < lvl * 5; i++) record(m, skill, true);
        expect(level(m, skill)).toBeGreaterThanOrEqual(Math.min(lvl, 1));
        for (let n = 0; n < 300; n++) {
          const count = n % 2 ? 3 : 4;
          const p = mathPick(rng, m, count, skill);
          expect(p.options.length, `${skill}: ${p.prompt}`).toBe(count);
          expect(new Set(p.options).size, `${skill}: ${p.prompt} ${p.options}`).toBe(count);
          expect(p.correct).toBeGreaterThanOrEqual(0);
          expect(p.why.length).toBeGreaterThan(5);
        }
      }
    }
  });

  it("gets its arithmetic right", () => {
    const rng = new Rng(11);
    const num = (s: string) => Number(s.replace(/,/g, ""));
    for (let n = 0; n < 500; n++) {
      const mul = mathPick(rng, {}, 4, "math.multiply");
      const [a, b] = mul.prompt.split(" × ").map(Number);
      expect(num(mul.options[mul.correct]!)).toBe(a! * b!);
      const div = mathPick(rng, {}, 4, "math.divide");
      const [c, d] = div.prompt.split(" ÷ ").map(Number);
      expect(num(div.options[div.correct]!)).toBe(c! / d!);
      const multiple = mathPick(rng, {}, 4, "math.multiples");
      const of = Number(multiple.prompt.match(/\d+/)![0]);
      multiple.options.forEach((o, i) => expect(num(o) % of === 0, multiple.prompt + o).toBe(i === multiple.correct));
      const add = mathPick(rng, {}, 4, "math.addsub");
      const m = add.prompt.match(/(\d+) ([+−]) (\d+)/)!;
      expect(num(add.options[add.correct]!)).toBe(m[2] === "+" ? Number(m[1]) + Number(m[3]) : Number(m[1]) - Number(m[3]));
      const round = mathPick(rng, {}, 4, "math.rounding");
      const r = round.prompt.match(/(\d+) rounded to the nearest (\d+)/)!;
      expect(num(round.options[round.correct]!)).toBe(Math.round(Number(r[1]) / Number(r[2])) * Number(r[2]));
      // no fraction option equals the right one by accident
      const frac = mathPick(rng, { "math.fractions": { right: 9, wrong: 0, streak: 9 } }, 4, "math.fractions");
      const val = (s: string) => Number(s.split("/")[0]) / Number(s.split("/")[1]);
      if (frac.prompt.startsWith("the same amount")) {
        const want = val(frac.prompt.replace("the same amount as ", ""));
        frac.options.forEach((o, i) => expect(Math.abs(val(o) - want) < 1e-9, frac.prompt + " " + o).toBe(i === frac.correct));
      } else {
        const best = Math.max(...frac.options.map(val));
        expect(val(frac.options[frac.correct]!)).toBe(best);
      }
    }
  });
});

describe("the content pack", () => {
  it("passes the gate", () => {
    expect(validatePack(pack)).toEqual([]);
  });
  it("is refused when a question is broken", () => {
    const bad = structuredClone(pack);
    bad.picks[0]!.options = ["a", "a", "b", "c"];
    bad.echoes[0]!.memory.steps = ["one", "two", "three"];
    // three steps with four pictures is two faults: the steps, and pictures that no longer match them
    expect(validatePack(bad).length).toBe(3);
    expect(validatePack(bad).some((e) => /icons must be one short picture for each step/.test(e))).toBe(true);
  });
  it("gives every step a picture of its own, so he sorts pictures and not only words", () => {
    for (const o of pack.orders) expect(new Set(o.icons).size, o.prompt).toBe(o.steps.length);
    for (const e of pack.echoes) expect(new Set(e.memory.icons).size, e.id).toBe(e.memory.steps.length);
    const twice = structuredClone(pack);
    twice.orders[0]!.icons = ["🥚", "🥚", "🌰", "🦋"];
    expect(validatePack(twice)).toEqual(["orders[0]: two steps have the same picture"]);
  });
  it("has things to put in order for science, art and history, and Echoes to meet", () => {
    for (const subject of ["science", "art", "history"]) {
      expect(pack.picks.filter((p) => p.subject === subject).length).toBeGreaterThanOrEqual(9);
      expect(pack.orders.filter((o) => o.subject === subject).length).toBeGreaterThanOrEqual(3);
    }
    expect(pack.echoes.length).toBeGreaterThanOrEqual(12);
  });
});

describe("challenges", () => {
  const ctx = (seed: number) => ({ rng: new Rng(seed), mastery: {}, pack, metEchoes: [] as string[] });

  it("mirror puzzles start dark, can always be lit, and always bounce at equal angles", () => {
    const steps = 180 / MIRRORS.step;
    for (let seed = 1; seed < 200; seed++) {
      const mastery: Mastery = seed % 2 ? {} : { "sci.light": { right: 9, wrong: 0, streak: 9 } };
      const { spec, state } = generate({ kind: "mirrors", subject: "science" }, { ...ctx(seed), mastery }) as { spec: MirrorsSpec; state: MirrorsState };
      expect(spec.mirrors.length).toBe(seed % 2 ? 1 : 2);
      expect(traceBeam(spec, state).hit).toBe(false);
      let lit = 0;
      for (let n = 0; n < steps ** spec.mirrors.length; n++) {
        const turn = spec.mirrors.map((_, i) => Math.floor(n / steps ** i) % steps);
        const beam = traceBeam(spec, { turn });
        if (!beam.hit) continue;
        lit++;
        // the law of reflection, measured from the beam itself: the angle to the mirror is the same on both sides
        beam.bounces.forEach((b, k) => {
          const p0 = beam.points[k]!;
          const p2 = beam.points[k + 2]!;
          const a1 = Math.atan2(b.z - p0.z, b.x - p0.x);
          const a2 = Math.atan2(p2.z - b.z, p2.x - b.x);
          const m = spec.mirrors.findIndex((mm) => Math.hypot(mm.x - b.x, mm.z - b.z) <= MIRRORS.half + 0.01);
          const surface = turn[m]! * MIRRORS.step * (Math.PI / 180);
          const fold = (x: number) => Math.abs(((x % Math.PI) + Math.PI) % Math.PI);
          const inAngle = Math.min(fold(a1 - surface), Math.PI - fold(a1 - surface));
          const outAngle = Math.min(fold(a2 - surface), Math.PI - fold(a2 - surface));
          expect(Math.abs(inAngle - outAngle)).toBeLessThan(1e-6);
          expect(Math.abs(90 - (inAngle * 180) / Math.PI - b.angle)).toBeLessThanOrEqual(0.5);
        });
      }
      expect(lit, `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it("the rolling bridge opens for any plan that adds up, and tells apart too far and too short", () => {
    for (let seed = 1; seed < 200; seed++) {
      const { spec } = generate({ kind: "flow", subject: "math" }, ctx(seed));
      if (spec.kind !== "flow") throw new Error("kind");
      let found = 0;
      const total = (spec.max + 1) ** spec.seconds;
      for (let n = 0; n < total; n++) {
        const bars = Array.from({ length: spec.seconds }, (_, i) => Math.floor(n / (spec.max + 1) ** i) % (spec.max + 1));
        if (flowFault(spec, bars) === null) found++;
      }
      expect(found, `seed ${seed}: gap ${spec.gap}`).toBeGreaterThan(0);
    }
    const spec = { kind: "flow" as const, gap: 6, seconds: 4, max: 5 };
    expect(flowFault(spec, [1, 2, 2, 1])).toBeNull();
    // whatever adds up is across: there is no rule he cannot see
    expect(flowFault(spec, [0, 0, 1, 5])).toBeNull();
    expect(flowFault(spec, [3, 3, 0, 0])).toBeNull();
    expect(flowFault(spec, [1, 2, 3, 2])).toBe("long");
    expect(flowFault(spec, [1, 1, 1, 1])).toBe("short");
  });

  it("every number maze has a way across, and its stones tell the truth", () => {
    const value = (label: string): number => {
      const m = label.match(/^(\d+)([×÷+−])(\d+)$/);
      if (!m) return Number(label);
      const [a, b] = [Number(m[1]), Number(m[3])];
      return m[2] === "×" ? a * b : m[2] === "÷" ? a / b : m[2] === "+" ? a + b : a - b;
    };
    for (let seed = 1; seed < 400; seed++) {
      const { spec } = generate({ kind: "stones", subject: "math" }, ctx(seed));
      if (spec.kind !== "stones") throw new Error("kind");
      expect(spec.cells.length).toBe(STONES.cols * STONES.rows);
      expect(mazeSolvable(spec), `seed ${seed}: ${spec.rule}`).toBe(true);
      const multiple = spec.rule.match(/multiples of (\d+)/);
      const makes = spec.rule.match(/make (\d+)/);
      for (const cell of spec.cells) {
        const v = value(cell.label);
        const fits = multiple ? v % Number(multiple[1]) === 0 : v === Number(makes![1]);
        expect(fits, `seed ${seed}: ${spec.rule}: ${cell.label}`).toBe(cell.ok);
        if (!cell.ok) expect(cell.note.length).toBeGreaterThan(8);
      }
    }
  });

  it("things to put in order start out of order, and math orders really ascend", () => {
    const num = (label: string): number => {
      if (label.includes("×")) return label.split(" × ").map(Number).reduce((a, b) => a * b, 1);
      if (label.includes("/")) return Number(label.split("/")[0]) / Number(label.split("/")[1]);
      return Number(label.replace(/,/g, ""));
    };
    for (let seed = 1; seed < 300; seed++) {
      const lv = seed % 3;
      const mastery = Object.fromEntries(["math.compare", "math.fractions", "math.multiply"].map((k) => [k, { right: lv * 5, wrong: 0, streak: lv * 3 }]));
      const { spec } = generate({ kind: "targets", subject: "math" }, { ...ctx(seed), mastery });
      if (spec.kind !== "targets") throw new Error("kind");
      expect(spec.shown.slice().sort()).toEqual([0, 1, 2, 3]);
      expect(spec.shown).not.toEqual([0, 1, 2, 3]);
      const vals = spec.steps.map(num);
      for (let i = 1; i < 4; i++) expect(vals[i]!, `${spec.prompt}: ${spec.steps}`).toBeGreaterThan(vals[i - 1]!);
    }
    const sci = generate({ kind: "targets", subject: "science" }, ctx(3)).spec;
    expect(sci.kind === "targets" && pack.orders.some((o) => o.prompt === sci.prompt)).toBe(true);
  });

  it("a wrong step sends an ordering back to its start", () => {
    const st = { next: 0, done: [] as number[] };
    const shown = [2, 0, 3, 1];
    expect(takeStep(shown, st, 1)).toBe("right");
    expect(takeStep(shown, st, 1)).toBe("ignored");
    expect(takeStep(shown, st, 2)).toBe("wrong");
    expect(st).toEqual({ next: 0, done: [] });
    expect([1, 3, 0, 2].map((i) => takeStep(shown, st, i))).toEqual(["right", "right", "right", "done"]);
  });

  it("stones map to the tile under your feet", () => {
    for (let c = 0; c < STONES.cols; c++) for (let r = 0; r < STONES.rows; r++) {
      const p = stoneCenter(c, r);
      expect(stoneAt(p.x, p.z)).toEqual({ c, r });
    }
    expect(stoneAt(9, 0)).toBeNull();
  });

  it("paint mixes the way paint does", () => {
    expect(mixName(dip(dip([], "red"), "yellow"))).toBe("orange");
    expect(mixName(dip(dip([], "yellow"), "blue"))).toBe("green");
    expect(mixName(dip(dip([], "blue"), "red"))).toBe("purple");
    expect(dip(["red", "yellow"], "blue")).toEqual(["blue"]);
    expect(recipe("pink").sort()).toEqual(["red", "white"]);
    for (let seed = 1; seed < 50; seed++) {
      const { spec } = generate({ kind: "mixing", subject: "art" }, { ...ctx(seed), mastery: { "art.mix.secondary": { right: 9, wrong: 0, streak: 9 } } });
      if (spec.kind !== "mixing") throw new Error("kind");
      for (const r of spec.rounds) expect(recipe(r.want).every((c) => spec.paints.includes(c)), r.want).toBe(true);
    }
  });

  it("an Echo you have helped rarely comes back", () => {
    const met = pack.echoes.slice(1).map((e) => e.id);
    let first = 0;
    for (let seed = 1; seed < 200; seed++) {
      const { spec } = generate({ kind: "echo", subject: "history" }, { ...ctx(seed), metEchoes: met });
      if (spec.kind === "echo" && spec.echo.id === pack.echoes[0]!.id) first++;
    }
    expect(first).toBeGreaterThan(120);
  });
});
