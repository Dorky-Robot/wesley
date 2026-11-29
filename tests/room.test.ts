import { describe, expect, it } from "vitest";
import { Hub } from "../shared/hub";
import { Room } from "../shared/room";
import { newProfile, type ClientMsg, type Profile, type ServerMsg, MAX_HP } from "../shared/protocol";
import { MIRRORS, banner, generate, raceThrow, ratchetPos, ratchetThrow, ratchetWay, targetPos, flowFault, flowPos, recipe, traceBeam, type Spec, type State } from "../shared/challenges";
import { Rng } from "../shared/rng";
import type { Pack } from "../shared/content";
import type { SiteKind } from "../shared/world";
import core from "../content/core-1.json";

const pack = core as Pack;

function seat(room: Room, name: string) {
  const profile = newProfile(name, name);
  const got: ServerMsg[] = [];
  room.join(profile, (m) => got.push(m));
  const sites = new Map<number, { spec: Spec; state: State; solved: boolean }>();
  const pump = () => {
    for (const m of got.splice(0)) {
      if (m.t === "welcome") m.sites.forEach((s) => sites.set(s.index, s));
      if (m.t === "site") sites.set(m.site.index, m.site);
      if (m.t === "zap") at = { x: m.x, z: m.z };
      seen.push(m);
    }
  };
  const seen: ServerMsg[] = [];
  let at = { x: 0, z: 0 };
  const walkTo = (x: number, z: number) => {
    // the room refuses leaps, so walk
    for (let guard = 0; guard < 400; guard++) {
      const dx = x - at.x;
      const dz = z - at.z;
      const d = Math.hypot(dx, dz);
      const step = Math.min(d, 6);
      if (d > 0.001) at = { x: at.x + (dx / d) * step, z: at.z + (dz / d) * step };
      room.handle(name, { t: "move", x: at.x, z: at.z, yaw: Math.atan2(dx, dz), anim: 1 });
      room.tick(0.1);
      pump();
      if (d <= 6) return;
    }
  };
  const first = got.find((m) => m.t === "welcome")!;
  if (first.t === "welcome") {
    const me = first.players.find((p) => p.id === name)!;
    at = { x: me.x, z: me.z };
  }
  pump();
  return { profile, seen, sites, walkTo, pump, send: (m: ClientMsg) => { room.handle(name, m); room.tick(0.05); pump(); }, where: () => at };
}

/** A room with one kind of mechanism to try. Its monsters are sent away, so the test is about the mechanism. */
function roomWith(kind: SiteKind, seed = 20261128) {
  const room = new Room(seed, 0, pack, { save() {} }, false, 42);
  (room as unknown as { enemies: unknown[] }).enemies = [];
  const def = room.world.sites.find((s) => s.kind === kind)!;
  return { room, def };
}

describe("a room", () => {
  it("opens the ratchet door when the bolt is thrown exactly into the lock, and costs nothing when it is not", () => {
    const { room, def } = roomWith("ratchet");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 11);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "ratchet") throw new Error("kind");
    const n = spec.pads.length;
    const step = (i: number) => {
      const q = ratchetPos(i, n);
      p.walkTo(def.x + q.x, def.z + q.z + 3.5);
      p.walkTo(def.x + q.x, def.z + q.z);
      p.walkTo(def.x + q.x, def.z + q.z + 3.5);
    };
    const at = () => (p.sites.get(def.index)!.state as { at: number }).at;
    // one throw moves it by that stone's own length, every time
    step(0);
    expect(at()).toBe(ratchetThrow(spec, 0, spec.pads[0]!).at);
    // and the stone at the end takes it back
    step(n);
    expect(at()).toBe(0);
    // the smallest throw up to one short of a full run, then a bigger one: past the lock, and it springs back
    const small = spec.pads.indexOf(Math.min(...spec.pads));
    const big = spec.pads.indexOf(Math.max(...spec.pads));
    let guard = 0;
    while (ratchetThrow(spec, at(), spec.pads[small]!).why === "ok" && at() + spec.pads[small]! < spec.target && guard++ < 20) step(small);
    const before = at();
    step(big);
    if (before + spec.pads[big]! > spec.target) {
      expect(at()).toBe(0);
      expect(p.seen.some((m) => m.t === "say" && !m.good && /Too far! The bolt struck the end/.test(m.text))).toBe(true);
    }
    expect(p.sites.get(def.index)!.solved).toBe(false);
    // the shortest way lands it, and the page says how without ever having asked a sum
    step(n);
    for (const i of ratchetWay(spec)!) step(i);
    expect(p.sites.get(def.index)!.solved).toBe(true);
    const page = p.seen.find((m) => m.t === "page");
    expect(page && page.t === "page" && page.first).toBe(true);
    expect(p.profile.pages[def.key]!.title).toBe("The Ratchet Door");
    expect(p.profile.pages[def.key]!.formal).toMatch(/= \d+$/);
  });

  it("makes every ratchet door one that can be opened, never in one step, with nothing written on it", () => {
    for (let seed = 1; seed < 300; seed++) {
      for (const right of [0, 3, 9]) {
        const { spec } = generate({ kind: "ratchet", subject: "math" }, { rng: new Rng(seed), mastery: { "math.multiples": { right, wrong: 0, streak: right } }, pack, metEchoes: [] });
        if (spec.kind !== "ratchet") throw new Error("kind");
        const way = ratchetWay(spec);
        expect(way && way.length >= 2, `seed ${seed}: ${spec.pads} to ${spec.target}, broken ${spec.broken}`).toBe(true);
        expect(new Set(spec.pads).size).toBe(spec.pads.length);
        expect(banner(spec, { at: 0, used: [] })).not.toMatch(/[0-9×=+]/);
      }
    }
  });

  it("opens the totem range to arrows shot in the right order, and resets on a wrong one", () => {
    const { room, def } = roomWith("targets");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 6);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "targets") throw new Error("kind");
    const shootAt = (i: number) => {
      const t = targetPos(i, 4);
      const here = p.where();
      p.send({ t: "shoot", x: here.x, z: here.z, yaw: Math.atan2(def.x + t.x - here.x, def.z + t.z - here.z) });
      for (let k = 0; k < 20; k++) room.tick(0.05);
      p.pump();
      const until = Date.now() + 400;
      while (Date.now() < until);
    };
    const order = [0, 1, 2, 3].map((step) => spec.shown.indexOf(step));
    shootAt(order[0]!);
    shootAt(order[2]!);
    expect(p.seen.some((m) => m.t === "say" && !m.good)).toBe(true);
    expect(p.sites.get(def.index)!.state).toEqual({ next: 0, done: [] });
    for (const i of order) shootAt(i);
    expect(p.sites.get(def.index)!.solved).toBe(true);
    expect(p.profile.pages[def.key]!.title).toBe("The Totem Range");
  });

  it("lights the crystal when the mirrors are struck around to the right angles", () => {
    const { room, def } = roomWith("mirrors");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 11);
    const site = p.sites.get(def.index)!;
    if (site.spec.kind !== "mirrors") throw new Error("kind");
    const spec = site.spec;
    const steps = 180 / MIRRORS.step;
    let goal: number[] = [];
    for (let n = 0; n < steps ** spec.mirrors.length && !goal.length; n++) {
      const turn = spec.mirrors.map((_, i) => Math.floor(n / steps ** i) % steps);
      if (traceBeam(spec, { turn }).hit) goal = turn;
    }
    for (let i = spec.mirrors.length - 1; i >= 0; i--) {
      const m = spec.mirrors[i]!;
      p.walkTo(def.x + m.x, def.z + m.z + 1.4);
      const here = p.where();
      for (let guard = 0; guard < steps; guard++) {
        const now = p.sites.get(def.index)!;
        if (now.solved || (now.state as { turn: number[] }).turn[i] === goal[i]) break;
        const until = Date.now() + 280;
        while (Date.now() < until);
        p.send({ t: "swing", x: here.x, z: here.z, yaw: Math.PI });
      }
    }
    expect(p.sites.get(def.index)!.solved).toBe(true);
    expect(p.profile.pages[def.key]!.formal).toMatch(/angle in = angle out/);
  });

  it("carries the rolling bridge across when he sends a plan that adds up, and says how far off any other plan is", () => {
    const { room, def } = roomWith("flow");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 11);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "flow") throw new Error("kind");
    const press = (i: number, times: number) => {
      const q = flowPos(i, spec.seconds);
      for (let n = 0; n < times; n++) {
        p.walkTo(def.x + q.x, def.z + q.z + 3.5);
        p.walkTo(def.x + q.x, def.z + q.z);
        p.walkTo(def.x + q.x, def.z + q.z + 3.5);
      }
    };
    const roll = () => {
      const q = flowPos(spec.seconds, spec.seconds);
      p.walkTo(def.x + q.x, def.z + q.z + 3.5);
      p.walkTo(def.x + q.x, def.z + q.z);
      p.walkTo(def.x + q.x, def.z + q.z + 3.5);
    };
    const bars = () => (p.sites.get(def.index)!.state as { bars: number[] }).bars;
    const said = (re: RegExp) => p.seen.some((m) => m.t === "say" && !m.good && re.test(m.text));
    // nothing set: the cart goes nowhere, and says so
    roll();
    expect(said(/stopped where it started/)).toBe(true);
    // a plan that adds up opens nothing until he sends the cart: the numbers alone are not a key
    press(0, spec.max);
    press(1, spec.gap - spec.max);
    expect(bars().reduce((a, b) => a + b, 0)).toBe(spec.gap);
    expect(p.sites.get(def.index)!.solved).toBe(false);
    // one too many, sent: too far, with how far
    press(2, 1);
    roll();
    expect(said(/1 too far/)).toBe(true);
    expect(p.sites.get(def.index)!.solved).toBe(false);
    // one too few, sent: short, with how short
    press(2, spec.max - 1 + 1); // around to 0
    press(1, spec.max + 1 - 1); // one less
    expect(bars().reduce((a, b) => a + b, 0)).toBe(spec.gap - 1);
    roll();
    expect(said(/1 short/)).toBe(true);
    // and any plan that adds up, however sudden, carries it across
    press(3, 1);
    expect(bars().reduce((a, b) => a + b, 0)).toBe(spec.gap);
    roll();
    expect(p.sites.get(def.index)!.solved).toBe(true);
    expect(p.profile.pages[def.key]!.title).toBe("The Rolling Bridge");
    expect(p.profile.pages[def.key]!.formal).toContain("∫");
  });

  it("opens the paint bench's lock only for mixes that really make the colors asked for", () => {
    const { room, def } = roomWith("mixing");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 6);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "mixing") throw new Error("kind");
    p.send({ t: "mini", site: def.index, result: { mixes: spec.rounds.map(() => ["red"]), tries: 0 } });
    expect(p.sites.get(def.index)!.solved, "one paint is not orange, green and purple").toBe(false);
    p.send({ t: "mini", site: def.index, result: { mixes: spec.rounds.map((r) => recipe(r.want)), tries: 1 } });
    expect(p.sites.get(def.index)!.solved).toBe(true);
    expect(p.profile.pages[def.key]!.title).toBe("The Gray Statue");
    // he needed a second try at each of the three, so this visit does not count as knowing it yet
    expect(p.profile.mastery["art.mix.secondary"]).toEqual({ right: 0, wrong: 3, streak: 0 });
  });

  it("opens an Echo's lock only when the cards are in the true order", () => {
    const { room, def } = roomWith("echo");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 2);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "echo") throw new Error("kind");
    p.send({ t: "mini", site: def.index, result: { order: [0, 1, 2, 3], tries: 0 } });
    expect(p.sites.get(def.index)!.solved, "the cards as they were dealt are never in order").toBe(false);
    const order = [0, 1, 2, 3].map((step) => spec.shown.indexOf(step));
    p.send({ t: "mini", site: def.index, result: { order, tries: 0 } });
    expect(p.sites.get(def.index)!.solved).toBe(true);
    expect(p.profile.echoes).toEqual([spec.echo.id]);
    expect(p.profile.pages[def.key]!.title).toBe(spec.echo.gift.name);
  });

  it("opens the Lantern Run's lock only for a race won with enough clean jumps, and not from across the level", () => {
    const { room, def } = roomWith("race");
    const p = seat(room, "wes");
    // every run has six gaps, each with three different ramps and a way across in some gear; nothing on it is a sum
    for (let seed = 1; seed < 200; seed++) {
      const made = generate({ kind: "race", subject: "math" }, { rng: new Rng(seed), mastery: {}, pack, metEchoes: [] });
      if (made.spec.kind !== "race") throw new Error("kind");
      expect(made.spec.jumps.length).toBe(6);
      for (const j of made.spec.jumps) {
        expect(new Set(j.ramps).size).toBe(3);
        expect([0, 1, 2].some((lane) => [1, 2, 3].some((gear) => raceThrow(j, lane, gear) === j.gap)), `seed ${seed}: ${j.ramps} over ${j.gap}`).toBe(true);
      }
      expect(banner(made.spec, made.state)).not.toMatch(/[0-9×=?]/);
    }
    // from the camp, far away, a result is not believed (the lock is not even awake yet)
    p.send({ t: "mini", site: def.index, result: { throws: [0, 0, 0, 0, 0, 0], won: true } });
    expect(p.sites.get(def.index)?.solved ?? false).toBe(false);
    p.walkTo(def.x, def.z + 6);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "race") throw new Error("kind");
    const clean = spec.jumps.map((j) => j.gap);
    const short = spec.jumps.map((j) => j.gap - 1);
    p.send({ t: "mini", site: def.index, result: { throws: clean, won: false } });
    expect(p.sites.get(def.index)!.solved, "clean jumps but a lost race").toBe(false);
    p.send({ t: "mini", site: def.index, result: { throws: short, won: true } });
    expect(p.sites.get(def.index)!.solved, "a claim to have won with every jump short").toBe(false);
    // a straggler walks in as he crosses the line: the race he won is still won
    const foes = (room as unknown as { enemies: Array<Record<string, unknown>> }).enemies;
    foes.push({ id: 9999, kind: "mote", x: def.x + 10, z: def.z + 10, hx: def.x + 10, hz: def.z + 10, yaw: 0, st: 0, hp: 1, camp: 0, timer: 9, target: "", vx: 0, vz: 0, deadFor: 0, homing: false, ramIn: 0 });
    p.send({ t: "mini", site: def.index, result: { throws: [...clean.slice(0, 4), ...short.slice(4)], won: true } });
    expect(p.sites.get(def.index)!.solved).toBe(true);
    expect(p.profile.pages[def.key]!.title).toBe("The Lantern Run");
  });

  it("is full of things that come for him, fall to his sword, make him stronger, and stay out of the camp", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 7);
    const p = seat(room, "wes");
    const first = [...p.seen].reverse().find((m) => m.t === "welcome");
    if (first?.t !== "welcome") throw new Error("no welcome");
    expect(first.enemies.length).toBeGreaterThan(50);
    expect(new Set(first.enemies.map((e) => e.kind))).toEqual(new Set(["mote", "murk", "brute"]));
    const camp = room.world.camps[0]!;
    p.walkTo(camp.x + 5, camp.z);
    for (let i = 0; i < 120; i++) room.tick(0.05);
    p.pump();
    expect(p.seen.some((m) => m.t === "hurt" || (m.t === "zap" && m.why === "fainted"))).toBe(true);
    let struck = 0;
    for (let i = 0; i < 400 && struck < 3; i++) {
      const here = p.where();
      const snap = [...p.seen].reverse().find((m) => m.t === "snap");
      const e = snap && snap.t === "snap" ? snap.enemies.filter((x) => x.st !== 5).sort((a, b) => Math.hypot(a.x - here.x, a.z - here.z) - Math.hypot(b.x - here.x, b.z - here.z))[0] : undefined;
      if (!e) break;
      if (Math.hypot(e.x - here.x, e.z - here.z) > 2.2) p.walkTo(e.x + 1, e.z);
      const at = p.where();
      const yaw = Math.atan2(e.x - at.x, e.z - at.z);
      const until = Date.now() + 270;
      while (Date.now() < until);
      p.send({ t: "swing", x: at.x, z: at.z, yaw });
      struck = p.seen.filter((m) => m.t === "struck" && m.dead).length;
    }
    expect(struck).toBeGreaterThanOrEqual(3);
    expect(p.profile.defeated).toBeGreaterThanOrEqual(3);
    expect(p.profile.xp).toBeGreaterThan(0);
    // the camp stays safe
    p.walkTo(room.world.spawn.x + 3, room.world.spawn.z + 3);
    for (let i = 0; i < 300; i++) room.tick(0.05);
    p.pump();
    const last = [...p.seen].reverse().find((m) => m.t === "snap");
    if (last?.t !== "snap") throw new Error("no snap");
    for (const e of last.enemies) expect(Math.max(Math.abs(e.x - room.world.spawn.x), Math.abs(e.z - room.world.spawn.z))).toBeGreaterThan(16);
  });

  it("keeps a lock asleep only for what is alive inside its room, and what is inside comes for him", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 11);
    const def = room.world.sites.find((s) => s.kind === "echo")!;
    const foes = (room as unknown as { enemies: Array<{ x: number; z: number; hx: number; hz: number; st: number; kind: string; hp: number }> }).enemies;
    const asleep = () => (room as unknown as { asleep(s: unknown): boolean; sites: Array<{ def: { index: number } }> }).asleep((room as unknown as { sites: Array<{ def: { index: number } }> }).sites[def.index]);
    const inRoom = foes.filter((e) => Math.abs(e.hx - def.x) <= 17 && Math.abs(e.hz - def.z) <= 17);
    expect(inRoom.length).toBeGreaterThan(3);
    expect(asleep()).toBe(true);
    // everything in the room dies; a straggler stands in the corridor, 19 steps from the middle, through the wall
    for (const e of inRoom) e.st = 5;
    const straggler = foes.find((e) => e.st !== 5)!;
    straggler.x = straggler.hx = def.x + 19;
    straggler.z = straggler.hz = def.z;
    expect(asleep(), "a monster out in the corridor does not keep the lock asleep").toBe(false);
    // one left in the far corner of the room: the lock sleeps, and it does not hide there, it comes
    const last = inRoom[0]!;
    Object.assign(last, { st: 0, hp: 1, x: def.x + 14, z: def.z + 14, hx: def.x + 14, hz: def.z + 14 });
    expect(asleep()).toBe(true);
    const p = seat(room, "wes");
    const me = (room as unknown as { players: Map<string, { x: number; z: number }> }).players.get("wes")!;
    me.x = def.x - 13;
    me.z = def.z - 13;
    room.handle("wes", { t: "move", x: me.x, z: me.z, yaw: 0, anim: 0 });
    const before = Math.hypot(last.x - me.x, last.z - me.z);
    expect(before).toBeGreaterThan(30);
    for (let i = 0; i < 60; i++) room.tick(0.05);
    p.pump();
    expect(Math.hypot(last.x - me.x, last.z - me.z), "it crossed the room toward him").toBeLessThan(before - 8);
  });

  it("makes him stronger as he fights: a level is a point to spend, and every second one a heart", async () => {
    const { levelOf, maxHpAt, xpFor } = await import("../shared/protocol");
    expect(levelOf(0)).toBe(1);
    expect(levelOf(xpFor(2))).toBe(2);
    expect(levelOf(xpFor(5) - 1)).toBe(4);
    expect([1, 2, 3, 5].map(maxHpAt)).toEqual([6, 6, 8, 10]);
  });
});

describe("the two trees", () => {
  const inner = (room: Room) => room as unknown as { enemies: Array<Record<string, unknown>>; players: Map<string, { hp: number; x: number; z: number; yaw: number }> };

  it("spend levels on skills and pages on tech, one step at a time along a branch", async () => {
    const { xpFor } = await import("../shared/protocol");
    const { points, whyNot, maxHpOf, blowOf, volleyOf } = await import("../shared/skills");
    const room = new Room(20261128, 0, pack, { save() {} }, false, 42);
    inner(room).enemies = [];
    const w = seat(room, "wes");
    // nothing to spend yet, and he is told where points come from
    w.send({ t: "learn", id: "blade.heavy" });
    expect(w.profile.skills).toEqual([]);
    expect(w.seen.some((m) => m.t === "say" && /Every level you gain is a point/.test(m.text))).toBe(true);
    w.send({ t: "learn", id: "car.battery" });
    expect(w.seen.some((m) => m.t === "say" && /Every page you find is a point/.test(m.text))).toBe(true);
    // level 4 is three points
    w.profile.xp = xpFor(4);
    expect(points(w.profile, "skill")).toEqual({ earned: 3, spent: 0, left: 3 });
    w.send({ t: "learn", id: "blade.giant" }); // not before the two under it
    expect(w.profile.skills).toEqual([]);
    expect(whyNot(w.profile, "blade.giant")).toMatch(/Learn Wide Swing first/);
    w.send({ t: "learn", id: "blade.heavy" });
    w.send({ t: "learn", id: "blade.heavy" }); // twice costs once
    w.send({ t: "learn", id: "bow.three" });
    const hearts = maxHpOf(w.profile);
    const hp = inner(room).players.get("wes")!.hp;
    w.send({ t: "learn", id: "heart.one" });
    expect(w.profile.skills).toEqual(["blade.heavy", "bow.three", "heart.one"]);
    expect(points(w.profile, "skill").left).toBe(0);
    expect([blowOf(w.profile), volleyOf(w.profile), maxHpOf(w.profile)]).toEqual([2, 3, hearts + 2]);
    expect(inner(room).players.get("wes")!.hp).toBe(hp + 2); // the new heart arrives full
    w.send({ t: "learn", id: "blade.wide" }); // no points left
    expect(w.profile.skills.length).toBe(3);
    // pages are tech points, and levels do not buy tech
    expect(points(w.profile, "tech").left).toBe(0);
    w.profile.pages = { a: {} as never, b: {} as never, c: {} as never };
    w.send({ t: "learn", id: "car.battery" });
    w.send({ t: "learn", id: "car.charge" });
    w.send({ t: "learn", id: "lantern.bright" }); // three pages are spent
    expect(w.profile.skills.slice(3)).toEqual(["car.battery", "car.charge"]);
  });

  it("never leave him holding more than his points pay for, however two copies were merged", async () => {
    const { xpFor, mergeProfiles, newProfile } = await import("../shared/protocol");
    const a = { ...newProfile("wes", "wes"), xp: xpFor(2), skills: ["blade.heavy"] };
    const b = { ...newProfile("wes", "wes"), xp: xpFor(2), skills: ["bow.three", "blade.wide", "nonsense"] };
    const merged = mergeProfiles(a, b);
    expect(merged.skills.length).toBe(4);
    const room = new Room(20261128, 0, pack, { save() {} }, false, 42);
    room.join(merged, () => {});
    // one level, one point: the first thing learned stays, and nothing that needed what was dropped
    expect(merged.skills).toEqual(["blade.heavy"]);
  });

  it("change what his sword and his arrows do", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 42);
    const w = seat(room, "wes");
    const here = w.where();
    const foe = (id: number, dx: number, dz: number, hp: number) => ({ id, kind: "murk", x: here.x + dx, z: here.z + dz, yaw: 0, st: 0, hp, camp: 0, hx: here.x + dx, hz: here.z + dz, timer: 9, target: "", vx: 0, vz: 0, deadFor: 0, homing: false, ramIn: 0 });
    // one in front and one behind: a plain swing reaches only the first
    let front = foe(1, 2, 0, 9);
    let behind = foe(2, -2, 0, 9);
    inner(room).enemies = [front, behind];
    w.send({ t: "swing", x: here.x, z: here.z, yaw: Math.PI / 2 });
    expect([front.hp, behind.hp]).toEqual([8, 9]);
    w.profile.skills = ["blade.heavy", "blade.wide"];
    front = foe(1, 2, 0, 9);
    behind = foe(2, -2, 0, 9);
    inner(room).enemies = [front, behind];
    (inner(room).players.get("wes") as unknown as { swingAt: number }).swingAt = 0;
    w.send({ t: "swing", x: here.x, z: here.z, yaw: Math.PI / 2 });
    expect([front.hp, behind.hp]).toEqual([7, 7]); // harder, and all the way around
    // two in a line: a plain arrow stops in the first, a piercing one goes on into the second
    const near = foe(3, 3, 0, 9);
    const far = foe(4, 6, 0, 9);
    inner(room).enemies = [near, far];
    w.profile.skills = [];
    w.send({ t: "shoot", x: here.x, z: here.z, yaw: Math.PI / 2 });
    for (let i = 0; i < 20; i++) room.tick(0.05);
    expect([near.hp, far.hp]).toEqual([8, 9]);
    w.profile.skills = ["bow.pierce"];
    (inner(room).players.get("wes") as unknown as { shotAt: number }).shotAt = 0;
    near.st = far.st = 0;
    w.send({ t: "shoot", x: here.x, z: here.z, yaw: Math.PI / 2 });
    for (let i = 0; i < 20; i++) room.tick(0.05);
    expect([near.hp, far.hp]).toEqual([7, 8]);
  });
});

describe("the Warden", () => {
  it("wakes at the gate after five pages, falls to right answers and a sword, and only then opens the gate", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 9);
    const profile = newProfile("wes", "Wesley");
    for (let i = 0; i < 5; i++) profile.pages[`r0s${i}`] = { title: "t", subject: "math", fact: "f" };
    const got: ServerMsg[] = [];
    room.join(profile, (m) => got.push(m));
    const boss = () => {
      const snap = [...got].reverse().find((m) => m.t === "snap");
      return snap?.t === "snap" ? snap.boss : null;
    };
    const run = (sec: number) => { for (let i = 0; i < sec * 20; i++) room.tick(0.05); };
    const wait = (ms: number) => { const until = Date.now() + ms; while (Date.now() < until); };
    (room as unknown as { enemies: unknown[] }).enemies = [];
    const me = (room as unknown as { players: Map<string, { x: number; z: number }> }).players.get("wes")!;
    run(0.5);
    expect(boss(), "nothing wakes while he is still at the camp").toBeNull();
    me.x = room.world.arena.x;
    me.z = room.world.arena.z + 12;
    run(0.5);
    expect(boss(), "the Warden rises when he reaches its hall with five pages").toBeTruthy();
    expect(profile.unlocked).toBe(0);
    expect(got.some((m) => m.t === "boss" && m.ev === "wake")).toBe(true);
    const at = (x: number, z: number, yaw: number) => {
      me.x = x;
      me.z = z;
      room.handle("wes", { t: "move", x, z, yaw, anim: 0 });
    };
    let guard = 0;
    while (boss() && boss()!.st !== 5 && guard++ < 40) {
      const b = boss()!;
      if (b.shield) {
        // shoot the orb that answers the shield: find it the way the room knows it
        const pick = (room as unknown as { boss: { pick: { correct: number }; out: number[] } }).boss.pick;
        if (guard === 1) {
          // first, a wrong orb: it goes dark, he is told why, and the Warden winds up
          const wrong = (pick.correct + 1) % b.orbs.length;
          const o = boss()!.orbs[wrong]!;
          at(o.x + 1.2, o.z, Math.atan2(-1, 0));
          wait(280);
          room.handle("wes", { t: "swing", x: o.x + 1.2, z: o.z, yaw: Math.atan2(-1, 0) });
          run(0.1);
          expect(boss()!.orbs[wrong]!.out).toBe(true);
          expect(got.some((m) => m.t === "say" && !m.good)).toBe(true);
          expect(got.some((m) => m.t === "boss" && m.ev === "windup")).toBe(true);
          run(2);
        }
        const o = boss()!.orbs[pick.correct]!;
        at(o.x + 1.2, o.z, Math.atan2(-1, 0));
        wait(280);
        room.handle("wes", { t: "swing", x: o.x + 1.2, z: o.z, yaw: Math.atan2(-1, 0) });
        run(0.1);
        expect(boss()!.shield, "the right orb breaks the shield").toBe(false);
      } else {
        at(b.x + 2.5, b.z, Math.atan2(-1, 0));
        wait(280);
        room.handle("wes", { t: "swing", x: b.x + 2.5, z: b.z, yaw: Math.atan2(-1, 0) });
        run(0.1);
      }
    }
    expect(got.some((m) => m.t === "boss" && m.ev === "down")).toBe(true);
    expect(profile.unlocked).toBe(1);
    expect(profile.coins).toBe(25);
    expect(profile.xp).toBe(60);
    run(5);
    expect(boss()).toBeNull();
    // and it does not come back for someone who has already won
    run(2);
    expect(boss()).toBeNull();
  });
});

describe("the hub", () => {
  it("keeps the gate shut until five pages are found, then lets the player through", () => {
    const saved: Profile[] = [];
    const hub = new Hub(20261128, pack, { save: (p) => saved.push(structuredClone(p)) }, true);
    const profile = newProfile("wes", "Wesley");
    const got: ServerMsg[] = [];
    const s = hub.connect(profile, (m) => got.push(m))!;
    s.handle({ t: "travel", realm: 1 });
    expect(got.filter((m) => m.t === "welcome").length).toBe(1);
    profile.unlocked = 1;
    s.handle({ t: "travel", realm: 1 });
    const welcomes = got.filter((m) => m.t === "welcome");
    expect(welcomes.length).toBe(2);
    expect(welcomes[1]!.t === "welcome" && welcomes[1]!.realm).toBe(1);
    expect(hub.population).toBe(1);
    s.close();
    expect(hub.population).toBe(0);
    expect(saved.at(-1)!.realm).toBe(1);
  });

  it("gives a second connection the body and the progress of the first, and closes the first", () => {
    const saved: Profile[] = [];
    const hub = new Hub(1, pack, { save: (p) => saved.push(structuredClone(p)) }, true);
    const onDisk = newProfile("wes", "Wesley");
    let kicked = 0;
    const first = hub.connect(structuredClone(onDisk), () => {}, () => kicked++)!;
    // progress the first connection holds in memory and has not saved yet
    const live = (hub as unknown as { sessions: Map<string, { profile: Profile }> }).sessions.get("wes")!.profile;
    live.coins = 42;
    const got: ServerMsg[] = [];
    hub.connect(structuredClone(onDisk), (m) => got.push(m), () => {})!;
    expect(kicked).toBe(1);
    expect(hub.population).toBe(1);
    const welcome = got.find((m) => m.t === "welcome");
    expect(welcome?.t === "welcome" && welcome.profile.coins).toBe(42);
    // the first connection can no longer move the body
    first.handle({ t: "chat", text: "ghost" });
    expect(got.some((m) => m.t === "chat")).toBe(false);
  });

  it("carries chat and call signalling between two players, and nobody else", () => {
    const hub = new Hub(1, pack, { save() {} }, true);
    const a: ServerMsg[] = [];
    const b: ServerMsg[] = [];
    const sa = hub.connect(newProfile("a", "Ann"), (m) => a.push(m))!;
    hub.connect(newProfile("b", "Bo"), (m) => b.push(m))!;
    sa.handle({ t: "chat", text: "  hi   there  " });
    sa.handle({ t: "rtc", to: "b", data: { sdp: "x" } });
    sa.handle({ t: "rtc", to: "a", data: { sdp: "self" } });
    expect(b.find((m) => m.t === "chat")).toMatchObject({ from: "a", name: "Ann", text: "hi there" });
    expect(b.filter((m) => m.t === "rtc")).toEqual([{ t: "rtc", from: "a", data: { sdp: "x" } }]);
    expect(a.some((m) => m.t === "rtc")).toBe(false);
    expect(MAX_HP).toBe(6);
  });
});

describe("his cars", () => {
  const inner = (room: Room) => room as unknown as { enemies: Array<Record<string, unknown>>; players: Map<string, { charge: number; car: string; x: number; z: number; hp: number }> };

  it("are bought at the garage by the camp fire, for the prices he asked for", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 42);
    inner(room).enemies = [];
    const w = seat(room, "wes");
    w.send({ t: "buy", car: "minivan" });
    expect(w.profile.cars).toEqual([]);
    expect(w.seen.some((m) => m.t === "say" && /costs 1 coin\. You need 1 more/.test(m.text))).toBe(true);
    w.profile.coins = 7;
    w.send({ t: "buy", car: "minivan" });
    w.send({ t: "buy", car: "tesla" });
    w.send({ t: "buy", car: "tesla" }); // twice costs once
    w.send({ t: "buy", car: "cybertruck" }); // 100 coins: not yet
    expect(w.profile.cars).toEqual(["minivan", "tesla"]);
    expect(w.profile.coins).toBe(0);
    expect(w.profile.car).toBe("tesla");
    // and nowhere else
    w.profile.coins = 500;
    const far = room.world.rooms.find((r) => r.kind === "side")!;
    const p = inner(room).players.get("wes")!;
    p.x = far.x;
    p.z = far.z;
    w.send({ t: "buy", car: "cybertruck" });
    expect(w.profile.cars).toEqual(["minivan", "tesla"]);
  });

  it("ram what they run into, run out of battery, and fill up again on foot", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 42);
    const w = seat(room, "wes");
    const here = w.where();
    w.send({ t: "ride", car: "tesla" }); // not his yet
    expect(inner(room).players.get("wes")!.car).toBe("");
    w.profile.cars = ["tesla"];
    w.send({ t: "ride", car: "tesla" });
    expect(w.seen.some((m) => m.t === "ride" && m.why === "in")).toBe(true);
    // a Murk parked in his way, well inside the camp so that nothing else joins in
    const murk = { id: 9001, kind: "murk", x: here.x + 3, z: here.z, yaw: 0, st: 0, hp: 2, camp: 0, hx: here.x + 3, hz: here.z, timer: 9, target: "", vx: 0, vz: 0, deadFor: 0, homing: false, ramIn: 0 };
    inner(room).enemies = [murk];
    w.send({ t: "swing", x: here.x, z: here.z, yaw: Math.PI / 2 }); // no sword from the driver's seat
    expect(murk.hp).toBe(2);
    w.send({ t: "move", x: here.x + 1.5, z: here.z, yaw: Math.PI / 2, anim: 1 });
    expect(murk.hp).toBe(1);
    expect(w.seen.some((m) => m.t === "rammed")).toBe(true);
    w.send({ t: "move", x: here.x + 2, z: here.z, yaw: Math.PI / 2, anim: 1 }); // too soon to ram the same one again
    expect(murk.hp).toBe(1);
    // standing still, a car hurts nothing
    for (let i = 0; i < 30; i++) room.tick(0.05);
    expect(murk.hp).toBe(1);
    // the battery
    inner(room).enemies = [];
    for (let i = 0; i < 1000 && inner(room).players.get("wes")!.car; i++) room.tick(0.1);
    w.pump();
    expect(inner(room).players.get("wes")!.car).toBe("");
    expect(w.seen.some((m) => m.t === "ride" && m.why === "empty")).toBe(true);
    w.send({ t: "ride", car: "tesla" });
    expect(inner(room).players.get("wes")!.car).toBe(""); // still empty
    for (let i = 0; i < 60; i++) room.tick(0.1); // by the fire it fills quickly
    w.send({ t: "ride", car: "tesla" });
    expect(inner(room).players.get("wes")!.car).toBe("tesla");
  });

  it("wait at the door of a lock that is awake: a mechanism is worked by hand", () => {
    const { room, def } = roomWith("ratchet");
    const w = seat(room, "wes");
    w.profile.cars = ["cybertruck"];
    w.walkTo(def.x - 12, def.z + 12);
    w.send({ t: "ride", car: "cybertruck" });
    expect(w.seen.some((m) => m.t === "ride" && m.why === "lock")).toBe(true);
    expect(inner(room).players.get("wes")!.car).toBe("");
  });

  it("the Cybertruck shrugs off a small hit", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 42);
    inner(room).enemies = [];
    const w = seat(room, "wes");
    w.profile.cars = ["cybertruck"];
    w.send({ t: "ride", car: "cybertruck" });
    const p = inner(room).players.get("wes")!;
    const hurtBy = (room as unknown as { hurtBy(p: unknown, dmg: number, x: number, z: number): void }).hurtBy.bind(room);
    hurtBy(p, 1, 0, 0);
    expect(p.hp).toBe(MAX_HP);
    hurtBy(p, 2, 0, 0);
    expect(p.hp).toBe(MAX_HP - 1);
  });
});

describe("one adventure, shared", () => {
  it("brings a newcomer to the level the others are on, and lets him follow them down the stairs", () => {
    const hub = new Hub(20261128, pack, { save() {} }, true);
    const wes = { ...newProfile("wes", "Wesley"), unlocked: 2, realm: 2 };
    const uncle = newProfile("uncle", "Uncle Felix"); // has opened nothing himself
    const got: Record<string, ServerMsg[]> = { wes: [], uncle: [] };
    const w = hub.connect(wes, (m) => got.wes!.push(m))!;
    const u = hub.connect(uncle, (m) => got.uncle!.push(m))!;
    const realmOf = (who: string) => [...got[who]!].reverse().find((m) => m.t === "welcome")!;
    expect((realmOf("wes") as { realm: number }).realm).toBe(2);
    expect((realmOf("uncle") as { realm: number }).realm).toBe(2); // with Wesley, not back on the first level
    // Wesley goes up a level: the one left behind is told where, and may go too
    w.handle({ t: "travel", realm: 1 });
    const went = got.uncle!.find((m) => m.t === "went");
    expect(went).toMatchObject({ id: "wes", name: "Wesley", realm: 1 });
    u.handle({ t: "travel", realm: 1 });
    expect((realmOf("uncle") as { realm: number }).realm).toBe(1);
    // but a level nobody is on, and he has not opened, stays shut to him
    u.handle({ t: "travel", realm: 2 });
    expect((realmOf("uncle") as { realm: number }).realm).toBe(1);
    w.close();
    u.close();
  });

  it("counts a lock opened by one for everyone on the level, and opens the stairs for the whole party", () => {
    const { room, def } = roomWith("flow");
    const a = seat(room, "wes");
    const b = seat(room, "uncle"); // stays by the camp fire, far from the bridge
    a.walkTo(def.x, def.z + 11);
    (room as unknown as { solve(s: unknown): void; sites: Array<{ def: { index: number } }> }).solve((room as unknown as { sites: Array<{ def: { index: number } }> }).sites.find((s) => s.def.index === def.index));
    a.pump();
    b.pump();
    const page = (who: typeof a) => who.seen.find((m) => m.t === "page") as { near: boolean; first: boolean } | undefined;
    expect(page(a)).toMatchObject({ near: true, first: true });
    expect(page(b)).toMatchObject({ near: false, first: true });
    expect(Object.keys(b.profile.pages)).toEqual([def.key]);
    // the Warden falls: the stairs are open for both, wherever each stood
    const r = room as unknown as { bossDown(b: unknown): void };
    r.bossDown({ st: 0, timer: 0, shield: true, x: def.x, z: def.z, helpers: new Set(), tried: new Set() });
    expect([a.profile.unlocked, b.profile.unlocked]).toEqual([1, 1]);
  });

  it("lets the others watch an activity and point at it, and passes on nothing that is not a small picture", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 42);
    (room as unknown as { enemies: unknown[] }).enemies = [];
    const a = seat(room, "wes");
    const b = seat(room, "uncle");
    const c = seat(room, "avery");
    const frame = `data:image/jpeg;base64,${"A".repeat(2000)}`;
    a.send({ t: "show", title: "The Lantern Run", frame, caption: "" });
    b.pump();
    c.pump();
    expect(b.seen.find((m) => m.t === "show")).toMatchObject({ from: "wes", name: "wes", title: "The Lantern Run", frame });
    expect(a.seen.some((m) => m.t === "show")).toBe(false); // not back to himself
    const before = b.seen.filter((m) => m.t === "show").length;
    a.send({ t: "show", title: "x", frame: "<script>" as never });
    a.send({ t: "show", title: "x", frame: `data:image/jpeg;base64,${"A".repeat(70_000)}` });
    b.pump();
    expect(b.seen.filter((m) => m.t === "show").length).toBe(before);
    // pointing reaches the one playing and everyone watching, with the pointer's name, kept inside the picture
    b.send({ t: "point", to: "wes", x: 0.25, y: 7 });
    a.pump();
    c.pump();
    expect(a.seen.find((m) => m.t === "point")).toMatchObject({ from: "uncle", x: 0.25, y: 1 });
    expect(c.seen.some((m) => m.t === "point")).toBe(true);
    // and the end of the activity is passed on too
    a.send({ t: "show", title: "The Lantern Run", frame: null });
    b.pump();
    expect(b.seen.filter((m) => m.t === "show").at(-1)).toMatchObject({ frame: null });
  });
});

describe("a thin connection", () => {
  it("is sent the full stream of an activity only while it is watching, and a small picture now and then otherwise", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 42);
    (room as unknown as { enemies: unknown[] }).enemies = [];
    const a = seat(room, "wes");
    const b = seat(room, "uncle");
    const frame = `data:image/jpeg;base64,${"A".repeat(500)}`;
    const shows = () => b.seen.filter((m) => m.t === "show" && m.frame !== null).length;
    const real = Date.now;
    let now = real();
    Date.now = () => now;
    try {
      // not watching: the first picture comes, the next few do not, and one comes again after a while
      for (let i = 0; i < 6; i++) {
        now += 250;
        a.send({ t: "show", title: "The Lantern Run", frame });
      }
      b.pump();
      expect(shows()).toBe(1);
      now += 2600;
      a.send({ t: "show", title: "The Lantern Run", frame });
      b.pump();
      expect(shows()).toBe(2);
      // watching: every picture, and the one playing is told someone is
      b.send({ t: "watch", who: "wes" });
      a.pump();
      expect(a.seen.filter((m) => m.t === "watched").at(-1)).toMatchObject({ n: 1 });
      for (let i = 0; i < 5; i++) {
        now += 250;
        a.send({ t: "show", title: "The Lantern Run", frame });
      }
      b.pump();
      expect(shows()).toBe(7);
      // the end of it always arrives, watching or not
      b.send({ t: "watch", who: "" });
      a.pump();
      expect(a.seen.filter((m) => m.t === "watched").at(-1)).toMatchObject({ n: 0 });
      a.send({ t: "show", title: "", frame: null });
      b.pump();
      expect(b.seen.filter((m) => m.t === "show").at(-1)).toMatchObject({ frame: null });
    } finally {
      Date.now = real;
    }
  });

  it("comes back where it stood when the connection drops, not at the camp fire", () => {
    const hub = new Hub(20261128, pack, { save() {} }, true);
    const wes = newProfile("wes", "Wesley");
    const got: ServerMsg[] = [];
    const first = hub.connect(wes, (m) => got.push(m))!;
    const start = (got.find((m) => m.t === "welcome") as { players: Array<{ x: number; z: number }> }).players[0]!;
    // he walks off toward the first lock, then the connection drops
    let at = { x: start.x, z: start.z };
    for (let i = 0; i < 6; i++) {
      at = { x: at.x, z: at.z - 2 };
      first.handle({ t: "move", x: at.x, z: at.z, yaw: 0, anim: 1 });
    }
    first.close();
    got.length = 0;
    const again = hub.connect(wes, (m) => got.push(m))!;
    const back = (got.find((m) => m.t === "welcome") as { players: Array<{ x: number; z: number }> }).players[0]!;
    expect(Math.hypot(back.x - at.x, back.z - at.z)).toBeLessThan(0.1);
    expect(Math.hypot(back.x - start.x, back.z - start.z)).toBeGreaterThan(8);
    again.close();
  });
});
