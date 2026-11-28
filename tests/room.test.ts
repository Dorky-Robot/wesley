import { describe, expect, it } from "vitest";
import { Hub } from "../shared/hub";
import { Room } from "../shared/room";
import { newProfile, type ClientMsg, type Profile, type ServerMsg, MAX_HP } from "../shared/protocol";
import { STONES, stoneCenter, targetPos, cellPos, fountainPos, recipe, traceBeam, type Spec, type State } from "../shared/challenges";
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

function roomWith(kind: SiteKind, seed = 20261128) {
  const room = new Room(seed, 0, pack, { save() {} }, false, 42);
  const def = room.world.sites.find((s) => s.kind === kind)!;
  return { room, def };
}

describe("a room", () => {
  it("lets a player walk the rune path and earn the page", () => {
    const { room, def } = roomWith("stones");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + STONES.startZ);
    const site = p.sites.get(def.index)!;
    if (site.spec.kind !== "stones") throw new Error("kind");
    // step on a wrong stone first: it breaks, explains, and sends you back
    const wrong = (site.spec.rows[0]!.correct + 1) % 3;
    const w = stoneCenter(wrong, 0);
    p.walkTo(def.x + w.x, def.z + w.z);
    expect(p.seen.some((m) => m.t === "say" && !m.good)).toBe(true);
    expect(p.seen.some((m) => m.t === "zap")).toBe(true);
    expect((p.sites.get(def.index)!.state as { broken: number[] }).broken).toEqual([wrong]);
    site.spec.rows.forEach((row, r) => {
      const c = stoneCenter(row.correct, r);
      p.walkTo(def.x + c.x, def.z + c.z);
    });
    const page = p.seen.find((m) => m.t === "page");
    expect(page && page.t === "page" && page.first).toBe(true);
    expect(p.profile.pages[def.key]).toBeTruthy();
    expect(p.profile.coins).toBe(10);
    const skill = site.spec.rows[0]!.skill;
    expect(p.profile.mastery[skill]).toEqual({ right: 4, wrong: 1, streak: 4 });
  });

  it("opens the totem range to arrows", () => {
    const { room, def } = roomWith("targets");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 6);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "targets") throw new Error("kind");
    for (let round = 0; round < 3; round++) {
      const t = targetPos(spec.rounds[round]!.correct, 4);
      const here = p.where();
      p.send({ t: "shoot", x: here.x, z: here.z, yaw: Math.atan2(def.x + t.x - here.x, def.z + t.z - here.z) });
      for (let i = 0; i < 20; i++) room.tick(0.05);
      p.pump();
      // arrows have a cooldown measured on the wall clock
      const until = Date.now() + 400;
      while (Date.now() < until);
    }
    expect(p.sites.get(def.index)!.solved).toBe(true);
    expect(p.profile.pages[def.key]!.title).toBe("The Totem Range");
  });

  it("lights the crystal when the mirrors are struck into place", () => {
    const { room, def } = roomWith("mirrors");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 9);
    const site = p.sites.get(def.index)!;
    if (site.spec.kind !== "mirrors") throw new Error("kind");
    const spec = site.spec;
    let goal: number[] = [];
    for (let mask = 0; mask < 1 << spec.mirrors.length; mask++) {
      const orient = spec.mirrors.map((_, i) => (mask >> i) & 1);
      if (traceBeam(spec, { orient }).hit) { goal = orient; break; }
    }
    for (let i = 0; i < spec.mirrors.length; i++) {
      const cur = (p.sites.get(def.index)!.state as { orient: number[] }).orient;
      if (cur[i] === goal[i] || p.sites.get(def.index)!.solved) continue;
      const c = cellPos(spec.n, spec.mirrors[i]!.i, spec.mirrors[i]!.j);
      p.walkTo(def.x + c.x, def.z + c.z + 1.2);
      const here = p.where();
      room.handle("wes", { t: "move", x: here.x, z: here.z, yaw: Math.PI, anim: 0 });
      const until = Date.now() + 280;
      while (Date.now() < until);
      p.send({ t: "swing", x: here.x, z: here.z, yaw: Math.PI });
    }
    expect(p.sites.get(def.index)!.solved).toBe(true);
  });

  it("gives the statue its colors back", () => {
    const { room, def } = roomWith("mixing");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 11);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "mixing") throw new Error("kind");
    for (const r of spec.rounds) {
      for (const paint of recipe(r.want)) {
        const f = fountainPos(spec.paints.indexOf(paint), spec.paints.length);
        p.walkTo(def.x + f.x, def.z + f.z);
        p.walkTo(def.x + f.x * 0.5, def.z + f.z * 0.5);
      }
      p.walkTo(def.x, def.z + 2.5);
      const here = p.where();
      room.handle("wes", { t: "move", x: here.x, z: here.z, yaw: Math.PI, anim: 0 });
      const until = Date.now() + 280;
      while (Date.now() < until);
      p.send({ t: "swing", x: here.x, z: here.z, yaw: Math.PI });
    }
    expect(p.seen.filter((m) => m.t === "say" && m.good).length).toBe(3);
    expect(p.sites.get(def.index)!.solved).toBe(true);
  });

  it("lets an Echo be helped by talking, and a wrong answer teaches", () => {
    const { room, def } = roomWith("echo");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "echo") throw new Error("kind");
    const q0 = spec.echo.questions[0]!;
    p.send({ t: "answer", site: def.index, q: 0, choice: (q0.correct + 1) % q0.choices.length });
    expect(p.seen.some((m) => m.t === "say" && !m.good)).toBe(true);
    spec.echo.questions.forEach((q, i) => p.send({ t: "answer", site: def.index, q: i, choice: q.correct }));
    expect(p.sites.get(def.index)!.solved).toBe(true);
    expect(p.profile.echoes).toEqual([spec.echo.id]);
    expect(p.profile.pages[def.key]!.title).toBe(spec.echo.gift.name);
  });

  it("has Murks that hurt, can be beaten, and never come into a site", () => {
    const room = new Room(20261128, 0, pack, { save() {} }, false, 7);
    const p = seat(room, "wes");
    const camp = room.world.camps[0]!;
    p.walkTo(camp.x + 6, camp.z);
    for (let i = 0; i < 120; i++) { room.tick(0.05); }
    p.pump();
    expect(p.seen.some((m) => m.t === "hurt" || (m.t === "zap" && m.why === "fainted"))).toBe(true);
    let struck = 0;
    for (let i = 0; i < 400 && struck < 2; i++) {
      const here = p.where();
      const snap = [...p.seen].reverse().find((m) => m.t === "snap");
      const e = snap && snap.t === "snap" ? snap.enemies.filter((x) => x.st !== 5).sort((a, b) => Math.hypot(a.x - here.x, a.z - here.z) - Math.hypot(b.x - here.x, b.z - here.z))[0] : undefined;
      if (!e) break;
      const yaw = Math.atan2(e.x - here.x, e.z - here.z);
      room.handle("wes", { t: "move", x: here.x, z: here.z, yaw, anim: 0 });
      const until = Date.now() + 270;
      while (Date.now() < until);
      p.send({ t: "swing", x: here.x, z: here.z, yaw });
      struck = p.seen.filter((m) => m.t === "struck" && m.dead).length;
    }
    expect(struck).toBeGreaterThan(0);
    expect(p.profile.defeated).toBeGreaterThan(0);
    // sites stay calm
    const site = room.world.sites[0]!;
    p.walkTo(site.x, site.z);
    for (let i = 0; i < 200; i++) room.tick(0.05);
    p.pump();
    const last = [...p.seen].reverse().find((m) => m.t === "snap");
    if (last?.t !== "snap") throw new Error("no snap");
    for (const e of last.enemies) expect(Math.hypot(e.x - site.x, e.z - site.z)).toBeGreaterThan(13);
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
