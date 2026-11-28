import { describe, expect, it } from "vitest";
import { Hub } from "../shared/hub";
import { Room } from "../shared/room";
import { newProfile, type ClientMsg, type Profile, type ServerMsg, MAX_HP } from "../shared/protocol";
import { STONES, stoneCenter, targetPos, cellPos, fountainPos, memoryPos, platePos, recipe, traceBeam, type Spec, type State } from "../shared/challenges";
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
  it("lets a player find the way across the number maze and earn the page", () => {
    const { room, def } = roomWith("stones");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + STONES.startZ);
    const site = p.sites.get(def.index)!;
    if (site.spec.kind !== "stones") throw new Error("kind");
    const cells = site.spec.cells;
    const { cols, rows } = STONES;
    // a wrong stone in the near row breaks, says why, and sends you back
    const wrong = cells.findIndex((c, i) => i < cols && !c.ok);
    const w = stoneCenter(wrong, 0);
    p.walkTo(def.x + w.x, def.z + w.z);
    expect(p.seen.some((m) => m.t === "say" && !m.good && m.text === cells[wrong]!.note)).toBe(true);
    expect(p.seen.some((m) => m.t === "zap")).toBe(true);
    expect((p.sites.get(def.index)!.state as { broken: number[] }).broken).toEqual([wrong]);
    // now walk a true path, found the way he would: stone to neighbouring stone
    const prev = new Map<number, number>();
    const queue = cells.map((c, i) => (i < cols && c.ok ? i : -1)).filter((i) => i >= 0);
    for (const i of queue) prev.set(i, -1);
    let end = -1;
    while (queue.length && end < 0) {
      const i = queue.shift()!;
      if (Math.floor(i / cols) === rows - 1) end = i;
      const c = i % cols;
      for (const n of [i + cols, i - cols, c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1]) {
        if (n >= 0 && n < cells.length && cells[n]!.ok && !prev.has(n)) {
          prev.set(n, i);
          queue.push(n);
        }
      }
    }
    const path: number[] = [];
    for (let i = end; i >= 0; i = prev.get(i)!) path.unshift(i);
    for (const i of path) {
      const c = stoneCenter(i % cols, Math.floor(i / cols));
      p.walkTo(def.x + c.x, def.z + c.z);
    }
    const page = p.seen.find((m) => m.t === "page");
    expect(page && page.t === "page" && page.first).toBe(true);
    expect(p.profile.pages[def.key]!.title).toBe("The Number Maze");
    // he got one wrong first, so this visit does not count as knowing it yet
    expect(p.profile.mastery[site.spec.skill]).toEqual({ right: 0, wrong: 1, streak: 0 });
  });

  it("opens when the lit stones add up to the target, and says so when they go over", () => {
    const { room, def } = roomWith("scale");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 11);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "scale") throw new Error("kind");
    const n = spec.plates.length;
    const step = (i: number) => {
      const q = platePos(i, n);
      p.walkTo(def.x + q.x * 1.6, def.z + q.z * 1.6);
      p.walkTo(def.x + q.x, def.z + q.z);
      p.walkTo(def.x + q.x * 1.6, def.z + q.z * 1.6);
    };
    // come at the ring from outside, so no stone is crossed by accident on the way in
    p.walkTo(def.x + 12, def.z);
    // light everything: far too much
    for (let i = 0; i < n; i++) step(i);
    expect(p.seen.some((m) => m.t === "say" && /too many/.test(m.text))).toBe(true);
    for (let i = 0; i < n; i++) step(i);
    expect((p.sites.get(def.index)!.state as { on: number[] }).on).toEqual([]);
    let answer: number[] = [];
    for (let mask = 1; mask < 1 << n; mask++) {
      const on = spec.plates.map((_, i) => i).filter((i) => (mask >> i) & 1);
      if (on.reduce((a, i) => a + spec.plates[i]!, 0) === spec.target) { answer = on; break; }
    }
    for (const i of answer) step(i);
    expect(p.sites.get(def.index)!.solved).toBe(true);
    expect(p.profile.pages[def.key]!.title).toBe("The Counting Stones");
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

  it("lets an Echo be helped by walking their memories into order, and a wrong step teaches", () => {
    const { room, def } = roomWith("echo");
    const p = seat(room, "wes");
    p.walkTo(def.x, def.z + 9);
    const spec = p.sites.get(def.index)!.spec;
    if (spec.kind !== "echo") throw new Error("kind");
    const stepOn = (i: number) => {
      const q = memoryPos(i);
      p.walkTo(def.x + q.x, def.z + q.z + 3.5);
      p.walkTo(def.x + q.x, def.z + q.z);
      p.walkTo(def.x + q.x, def.z + q.z + 3.5);
    };
    const order = [0, 1, 2, 3].map((step) => spec.shown.indexOf(step));
    stepOn(order[1]!);
    const hint = p.seen.find((m) => m.t === "say" && !m.good);
    expect(hint && hint.t === "say" && hint.who).toBe(spec.echo.who);
    for (const i of order) stepOn(i);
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
    run(0.5);
    expect(boss(), "the Warden rises when he is near the gate with five pages").toBeTruthy();
    expect(profile.unlocked).toBe(0);
    expect(got.some((m) => m.t === "boss" && m.ev === "wake")).toBe(true);
    const at = (x: number, z: number, yaw: number) => room.handle("wes", { t: "move", x, z, yaw, anim: 0 });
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
