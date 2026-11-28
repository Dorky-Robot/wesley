import { describe, expect, it } from "vitest";
import { Rng } from "../shared/rng";
import { generateWorld, heightAt, walkable, SITE_RADIUS } from "../shared/world";
import { MATH_SKILLS, mathPick, record, level, type Mastery } from "../shared/curriculum";
import { validatePack, type Pack } from "../shared/content";
import { generate, traceBeam, mixName, dip, recipe, stoneAt, stoneCenter, type MirrorsSpec, type MirrorsState } from "../shared/challenges";
import core from "../content/core-1.json";

const pack = core as Pack;

describe("the world", () => {
  it("is the same island for everyone who has the seed", () => {
    const a = generateWorld(1234, 0);
    const b = generateWorld(1234, 0);
    expect(Array.from(a.heights.slice(0, 500))).toEqual(Array.from(b.heights.slice(0, 500)));
    expect(a.sites).toEqual(b.sites);
    expect(a.props.length).toBe(b.props.length);
    expect(generateWorld(1234, 1).sites).not.toEqual(a.sites);
  });

  it("has eight reachable sites, a village and camps in every realm of several seeds", () => {
    for (const seed of [1, 77, 20261128, 99999]) {
      for (let realm = 0; realm < 4; realm++) {
        const w = generateWorld(seed, realm);
        expect(w.sites.length, `seed ${seed} realm ${realm}`).toBe(8);
        expect(w.camps.length).toBeGreaterThanOrEqual(3);
        expect(walkable(w, w.spawn.x, w.spawn.z)).toBe(true);
        for (const s of w.sites) {
          // flat, dry ground across the whole site
          for (let a = 0; a < 8; a++) {
            const x = s.x + Math.cos(a) * (SITE_RADIUS - 1);
            const z = s.z + Math.sin(a) * (SITE_RADIUS - 1);
            expect(Math.abs(heightAt(w, x, z) - s.y)).toBeLessThan(0.35);
            expect(heightAt(w, x, z)).toBeGreaterThan(0.5);
          }
        }
        expect(new Set(w.sites.map((s) => s.subject))).toEqual(new Set(["math", "science", "history", "art"]));
      }
    }
  });

  it("can be walked from the village to every site", () => {
    const w = generateWorld(20261128, 0);
    const step = 2;
    const key = (x: number, z: number) => `${Math.round(x / step)},${Math.round(z / step)}`;
    const seen = new Set<string>([key(w.spawn.x, w.spawn.z)]);
    const queue = [[Math.round(w.spawn.x / step) * step, Math.round(w.spawn.z / step) * step]];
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
    bad.echoes[0]!.questions[0]!.correct = 9;
    expect(validatePack(bad).length).toBe(2);
  });
  it("covers science, art and history for the totems and has Echoes to meet", () => {
    for (const subject of ["science", "art", "history"]) expect(pack.picks.filter((p) => p.subject === subject).length).toBeGreaterThanOrEqual(9);
    expect(pack.echoes.length).toBeGreaterThanOrEqual(12);
  });
});

describe("challenges", () => {
  const ctx = (seed: number) => ({ rng: new Rng(seed), mastery: {}, pack, metEchoes: [] as string[] });

  it("mirror puzzles start unsolved and can always be solved", () => {
    for (let seed = 1; seed < 300; seed++) {
      const { spec, state } = generate({ kind: "mirrors", subject: "science" }, ctx(seed)) as { spec: MirrorsSpec; state: MirrorsState };
      expect(traceBeam(spec, state).hit).toBe(false);
      let solvable = false;
      for (let mask = 0; mask < 1 << spec.mirrors.length; mask++) {
        const orient = spec.mirrors.map((_, i) => (mask >> i) & 1);
        if (traceBeam(spec, { orient }).hit) {
          solvable = true;
          break;
        }
      }
      expect(solvable, `seed ${seed}`).toBe(true);
    }
  });

  it("rune paths ask five different questions on one skill", () => {
    for (let seed = 1; seed < 100; seed++) {
      const { spec } = generate({ kind: "stones", subject: "math" }, ctx(seed));
      if (spec.kind !== "stones") throw new Error("kind");
      expect(spec.rows.length).toBe(5);
      expect(new Set(spec.rows.map((r) => r.prompt + r.options.join())).size).toBe(5);
    }
  });

  it("stones map to the tile under your feet", () => {
    for (let c = 0; c < 3; c++) for (let r = 0; r < 5; r++) {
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
