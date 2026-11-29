import { Rng } from "./rng";
import { type WorldDef, type SiteDef, ROOM_HALF, SITE_RADIUS, generateWorld, moveOnWorld, walkable } from "./world";
import { CAR, carOf } from "./cars";
import { blowOf, chargeOf, maxHpOf, mendOf, pierceOf, pullOf, ramOf, rangeOf, safeOf, settle, skillOf, sweepOf, volleyOf, whyNot } from "./skills";
import { type Pick, mathAsk, mathPick, record } from "./curriculum";
import type { Pack } from "./content";
import {
  type EchoSpec, type MirrorsSpec, type MirrorsState, type MixingSpec, type MixingState, type OrderSpec, type OrderState,
  type Spec, type State, type StonesSpec, type StonesState,
  FLOW, MIRRORS, RACE, STONES, TARGETS, isMini,
  type FlowSpec, type FlowState, type RaceSpec, type RatchetSpec, type RatchetState, RATCHET, ratchetPos, ratchetThrow, flowFault, flowPos, generate, mixName, pageFor, stoneAt, takeStep, targetPos, traceBeam,
} from "./challenges";
import {
  type BossView, type ClientMsg, type DropView, type EnemyView, type PlayerView, type Profile, type ServerMsg, type SiteView,
  ARROW_RANGE, ARROW_SPEED, Anim, SHOT_GAP, SHOW_MAX, SWING_GAP, cleanName, levelOf,
} from "./protocol";

// A room is one realm with the people in it: it owns the Murks, the
// challenges and what drops on the ground. The server runs rooms for
// everyone; a browser with no connection runs one for itself.

type Send = (msg: ServerMsg) => void;

interface Player {
  id: string;
  profile: Profile;
  send: Send;
  x: number;
  z: number;
  yaw: number;
  anim: number;
  hp: number;
  brush: string[];
  cam: boolean;
  mic: boolean;
  safe: number; // seconds of not being hurt again
  swingAt: number;
  shotAt: number;
  tile: string;
  tried: Set<string>; // answers already counted once, so a retry is not counted twice
  car: string; // the car he is in, or ""
  charge: number; // its battery, 0 to 1
  rolling: number; // seconds since he was last seen moving fast enough to ram
  mendIn: number; // seconds until his lantern mends him again
  showAt: number; // when he last sent a picture of his activity
  pointAt: number; // when he last pointed at someone's
  watching: string; // whose activity he has open large, or ""
  thumbAt: Map<string, number>; // when he was last sent a small picture of each other player's activity
  at?: { x: number; z: number }; // where to put him when he comes back in (see join)
}

interface Enemy extends EnemyView {
  camp: number;
  hx: number;
  hz: number;
  timer: number;
  target: string;
  vx: number;
  vz: number;
  deadFor: number;
  homing: boolean; // walked too far from camp: goes home before it will chase again
  ramIn: number; // seconds until a car can ram it again
}

interface Boss {
  x: number;
  z: number;
  yaw: number;
  hp: number;
  st: number;
  shield: boolean;
  pick: Pick;
  claim: string; // the pick, worded as the shield asks it
  out: number[];
  spin: number; // the orbs circle it
  timer: number;
  rest: number; // seconds until it may slam again
  dazedHits: number;
  alone: number; // seconds with nobody near who needs it
  tried: Set<string>;
  helpers: Set<string>; // friends who joined the fight by striking it: fair game for a slam
}

export const BOSS = { hp: 9, perShield: 3, orbit: 3.4, orbR: 0.95, bodyR: 1.9, slamR: 5.2, dazed: 7, leash: 11 };

interface Arrow { id: number; by: string; x: number; z: number; dx: number; dz: number; left: number; pierce: number; through: number }
interface Drop extends DropView { value: number; ttl: number }
interface SiteRt { def: SiteDef; spec: Spec | null; state: State | null; solved: boolean; solvedFor: number; round: number }

export interface RoomHooks {
  /** a profile changed and should be kept */
  save(profile: Profile): void;
}

const SWORD_REACH = 2.7;
/**
 * Is a point inside the room a mechanism stands in? The room's walls are the edge. (The first rule was
 * a circle of 20 around the mechanism, which reached through the wall into the corridor: stragglers out
 * there, unseen, kept the lock asleep, and Felix could not work an Echo's stones.)
 */
export function inLockRoom(site: { x: number; z: number }, x: number, z: number): boolean {
  return Math.abs(x - site.x) <= ROOM_HALF + 1 && Math.abs(z - site.z) <= ROOM_HALF + 1;
}
const KIND = {
  mote: { hp: 1, speed: 4.5, reach: 1.5, hurt: 1, windup: 0.4, sees: 14, body: 0.6, xp: 2 },
  murk: { hp: 2, speed: 3.5, reach: 1.8, hurt: 1, windup: 0.5, sees: 13, body: 0.95, xp: 4 },
  brute: { hp: 6, speed: 2.7, reach: 2.3, hurt: 2, windup: 0.75, sees: 16, body: 1.3, xp: 12 },
} as const;
const WAKE = 48; // a site is generated when someone comes this close
const round2 = (n: number) => Math.round(n * 100) / 100;

export class Room {
  readonly world: WorldDef;
  readonly players = new Map<string, Player>();
  private sites: SiteRt[];
  private enemies: Enemy[] = [];
  private arrows: Arrow[] = [];
  private drops: Drop[] = [];
  private boss: Boss | null = null;
  private ids = 1;
  private rng: Rng;
  private snapIn = 0;
  private dirty = new Set<string>();
  private saveIn = 0;

  constructor(readonly seed: number, readonly realm: number, private pack: Pack, private hooks: RoomHooks, private online: boolean, rngSeed = Date.now()) {
    this.world = generateWorld(seed, realm);
    this.rng = new Rng(rngSeed >>> 0);
    this.sites = this.world.sites.map((def) => ({ def, spec: null, state: null, solved: false, solvedFor: 0, round: 0 }));
    // Packs: mostly motes, which fall to one blow and come in swarms; Murks among them; a brute leads the big ones.
    this.world.camps.forEach((c, ci) => {
      for (let n = 0; n < c.count; n++) {
        const a = (n / c.count) * Math.PI * 2;
        const kind: Enemy["kind"] = n === 0 && c.count >= 4 && ci % 3 === 0 ? "brute" : n % 3 === 1 ? "murk" : "mote";
        const hx = c.x + Math.cos(a) * 2.6;
        const hz = c.z + Math.sin(a) * 2.6;
        this.enemies.push({
          id: this.ids++, kind, x: hx, z: hz, yaw: a, st: 0, hp: this.toughness(kind),
          camp: ci, hx, hz, timer: this.rng.range(0, 2), target: "", vx: 0, vz: 0, deadFor: 0, homing: false, ramIn: 0,
        });
      }
    });
  }

  /** How many blows each kind takes; everything is a little tougher two levels further down. */
  private toughness(kind: Enemy["kind"]): number {
    return KIND[kind].hp + Math.floor(this.realm / 2);
  }

  get empty(): boolean {
    return this.players.size === 0;
  }

  // ---- people coming and going ----

  /** Where someone on this level is standing, for the hub to remember when they drop. */
  where(id: string): { x: number; z: number } | null {
    const p = this.players.get(id);
    return p ? { x: p.x, z: p.z } : null;
  }

  join(profile: Profile, send: Send, at?: { x: number; z: number }): void {
    const w = this.world;
    const p: Player = {
      id: profile.id, profile, send,
      x: w.spawn.x + this.rng.range(-2, 2), z: w.spawn.z + 4 + this.rng.range(-1, 1), yaw: Math.PI, anim: 0,
      hp: maxHpOf(profile), brush: [], cam: false, mic: false, safe: 2, swingAt: 0, shotAt: 0, tile: "", tried: new Set(), car: "", charge: 1, rolling: 0, mendIn: 0, showAt: 0, pointAt: 0, watching: "", thumbAt: new Map(),
    };
    // Someone whose connection dropped and came back is put where he was, not back at the camp fire:
    // he may be in the middle of a lock on the far side of the level.
    if (at && walkable(w, at.x, at.z)) {
      p.x = at.x;
      p.z = at.z;
    }
    profile.realm = this.realm;
    profile.cars ??= [];
    settle(profile);
    profile.car ??= "";
    this.players.set(p.id, p);
    this.wakeSites(p);
    send({
      t: "welcome", you: p.id, profile, seed: this.seed, realm: this.realm, online: this.online,
      players: [...this.players.values()].map(view),
      sites: this.sites.filter((s) => s.spec).map(siteView),
      enemies: this.enemies.map(enemyView),
      drops: this.drops.map(dropView),
      boss: this.bossView(),
    });
    this.broadcast({ t: "join", player: view(p) }, p.id);
  }

  /** The freshest copy of someone's progress, if they are in this room. */
  profileOf(id: string): Profile | null {
    return this.players.get(id)?.profile ?? null;
  }

  leave(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.hooks.save(p.profile);
    this.broadcast({ t: "leave", id });
    // whoever they were watching has one watcher fewer; whoever was watching them is watching nobody
    this.tellWatched(p.watching);
    for (const q of this.players.values()) if (q.watching === id) q.watching = "";
  }

  /** Tell someone how many have their activity open large. */
  private tellWatched(id: string): void {
    const host = this.players.get(id);
    if (!host) return;
    let n = 0;
    for (const q of this.players.values()) if (q.watching === id) n++;
    host.send({ t: "watched", n });
  }

  /** Tell everyone on this level something from outside the room (the hub: someone took the stairs). */
  notify(msg: ServerMsg, except?: string): void {
    this.broadcast(msg, except);
  }

  private broadcast(msg: ServerMsg, except?: string): void {
    for (const p of this.players.values()) if (p.id !== except) p.send(msg);
  }

  private touch(p: Player): void {
    p.profile.updated = Date.now();
    this.dirty.add(p.id);
    p.send({ t: "profile", profile: p.profile });
  }

  // ---- what a player tells the room ----

  handle(id: string, msg: ClientMsg): void {
    const p = this.players.get(id);
    if (!p) return;
    switch (msg.t) {
      case "move": {
        if (![msg.x, msg.z, msg.yaw].every(Number.isFinite)) return;
        // A player moves themself; the room only refuses a leap.
        if (Math.hypot(msg.x - p.x, msg.z - p.z) > 12) {
          p.send({ t: "zap", x: p.x, z: p.z, why: "fell" });
          return;
        }
        // a car rams only while it is really rolling
        if (p.car && Math.hypot(msg.x - p.x, msg.z - p.z) > 0.22) p.rolling = 0.3;
        p.x = msg.x;
        p.z = msg.z;
        p.yaw = msg.yaw;
        p.anim = msg.anim | 0;
        return;
      }
      case "swing":
        if (p.car) return; // no sword from the driver's seat
        if (Number.isFinite(msg.yaw)) p.yaw = msg.yaw;
        return this.swing(p);
      case "buy":
        return this.buy(p, String(msg.car));
      case "ride":
        return this.ride(p, String(msg.car ?? ""));
      case "learn":
        return this.learn(p, String(msg.id));
      case "show": {
        // One adventure, shared: what he is doing in a game or a lesson, the others on the level may
        // watch (Felix, 2026-11-28: "there should be a way for us to all see the same activity so we
        // could help"). The room only passes the picture on; it must be a small JPEG and not too often.
        const now = Date.now();
        const frame = msg.frame === null ? null : typeof msg.frame === "string" && msg.frame.length <= SHOW_MAX && msg.frame.startsWith("data:image/jpeg;base64,") ? msg.frame : undefined;
        if (frame === undefined || (frame !== null && now - p.showAt < 110)) return;
        p.showAt = now;
        const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
        // Pictures are heavy, and a phone's connection is thin: the full stream goes only to whoever has
        // this activity open large. Everyone else gets one now and then, for the small live picture, and
        // always the word that it is over. (Sent to all, a few people in activities filled a slow
        // connection until the game's own messages were dropped: a finished lock that did not open.)
        const out: ServerMsg = { t: "show", from: p.id, name: p.profile.name, title: clip(msg.title, 60), frame, caption: clip(msg.caption, 300) };
        for (const q of this.players.values()) {
          if (q.id === p.id) continue;
          if (frame !== null && q.watching !== p.id) {
            // a little under the pace the browser sends them at, so one that comes a moment early still passes
            if (now - (q.thumbAt.get(p.id) ?? 0) < 2000) continue;
            q.thumbAt.set(p.id, now);
          }
          q.send(out);
        }
        return;
      }
      case "watch": {
        const who = String(msg.who ?? "");
        if (who === p.watching || who === p.id) return;
        const before = p.watching;
        p.watching = this.players.has(who) ? who : "";
        for (const id of [before, p.watching]) this.tellWatched(id);
        return;
      }
      case "point": {
        const to = this.players.get(String(msg.to));
        const now = Date.now();
        if (!to || to.id === p.id || now - p.pointAt < 150 || ![msg.x, msg.y].every(Number.isFinite)) return;
        p.pointAt = now;
        const unit = (v: number) => Math.min(1, Math.max(0, v));
        // the one who is playing sees it, and so does everyone watching with them
        this.broadcast({ t: "point", from: p.id, name: p.profile.name, to: to.id, x: unit(msg.x), y: unit(msg.y) }, p.id);
        return;
      }
      case "honk":
        if (p.car) this.broadcast({ t: "honk", by: p.id }, p.id);
        return;
      case "shoot": {
        const now = Date.now();
        if (p.car || now - p.shotAt < SHOT_GAP * 1000 || !Number.isFinite(msg.yaw)) return;
        p.shotAt = now;
        // from level 3 he looses three at once, fanned out
        const n = volleyOf(p.profile);
        for (let k = 0; k < n; k++) {
          const yaw = msg.yaw + (k - (n - 1) / 2) * 0.2;
          const a: Arrow = { id: this.ids++, by: p.id, x: p.x, z: p.z, dx: Math.sin(yaw), dz: Math.cos(yaw), left: ARROW_RANGE, pierce: pierceOf(p.profile), through: 0 };
          this.arrows.push(a);
          this.broadcast({ t: "arrow", id: a.id, by: p.id, x: round2(a.x), z: round2(a.z), yaw });
        }
        return;
      }
      case "mini":
        return this.mini(p, msg.site | 0, msg.result);
      case "chat": {
        const text = String(msg.text ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
        if (text) this.broadcast({ t: "chat", from: p.id, name: p.profile.name, text });
        return;
      }
      case "rtc": {
        const to = this.players.get(String(msg.to));
        if (to && to.id !== p.id) to.send({ t: "rtc", from: p.id, data: msg.data });
        return;
      }
      case "media":
        p.cam = !!msg.cam;
        p.mic = !!msg.mic;
        return;
      case "look":
        p.profile.name = cleanName(msg.name);
        p.profile.hue = Math.min(1, Math.max(0, Number(msg.hue) || 0));
        this.touch(p);
        this.broadcast({ t: "join", player: view(p) }, p.id);
        return;
      case "travel":
        return; // the hub moves people between rooms
    }
  }

  // ---- sites ----

  private local(s: SiteRt, x: number, z: number): { x: number; z: number } {
    return { x: x - s.def.x, z: z - s.def.z };
  }

  private wakeSites(p: Player): void {
    for (const s of this.sites) {
      if (s.spec && !(s.solved && s.solvedFor > 25)) continue;
      const d = Math.hypot(s.def.x - p.x, s.def.z - p.z);
      if (s.spec && s.solved) {
        // A solved site rests, then asks something new once everyone has stepped away.
        if ([...this.players.values()].some((q) => Math.hypot(s.def.x - q.x, s.def.z - q.z) < SITE_RADIUS + 6)) continue;
      }
      if (d > WAKE) continue;
      const made = generate(s.def, { rng: this.rng, mastery: p.profile.mastery, pack: this.pack, metEchoes: p.profile.echoes });
      s.spec = made.spec;
      s.state = made.state;
      s.solved = false;
      s.solvedFor = 0;
      s.round++;
      for (const q of this.players.values()) q.tried = new Set([...q.tried].filter((k) => !k.startsWith(`${s.def.index}:`)));
      this.broadcast({ t: "site", site: siteView(s) });
    }
  }

  private count(p: Player, s: SiteRt, what: string, skill: string, right: boolean): void {
    const key = `${s.def.index}:${what}`;
    if (p.tried.has(key)) return;
    p.tried.add(key);
    record(p.profile.mastery, skill, right);
    this.dirty.add(p.id);
  }

  private changed(s: SiteRt): void {
    this.broadcast({ t: "site", site: siteView(s) });
  }

  private solve(s: SiteRt): void {
    if (s.solved || !s.spec) return;
    s.solved = true;
    s.solvedFor = 0;
    this.changed(s);
    // One adventure: a lock opened by anyone is opened for everyone on the level, wherever they stand.
    // (It used to count only for those within a few steps of it.)
    for (const p of this.players.values()) {
      const near = Math.hypot(s.def.x - p.x, s.def.z - p.z) <= SITE_RADIUS + 7;
      const first = !p.profile.pages[s.def.key];
      // What was just done is what the card shows, also on a second visit.
      const page = pageFor(s.spec, s.def.subject, this.rng);
      const newEcho = s.spec.kind === "echo" && !p.profile.echoes.includes(s.spec.echo.id) ? s.spec.echo.id : "";
      if (newEcho) p.profile.echoes.push(newEcho);
      let unlocked = false;
      if (first) {
        p.profile.pages[s.def.key] = page;
        // Five pages do not open the gate by themselves any more: they wake its Warden (see stepBoss).
        unlocked = this.wantsBoss(p) && this.pagesHere(p) === this.world.pagesToLeave;
      } else if (newEcho) {
        // a new person met at a place already restored: their keepsake is kept, it just does not count toward the gate
        p.profile.pages[`x:${newEcho}`] = page;
      }
      const fresh = first || !!newEcho;
      const coins = fresh ? 10 : 4;
      p.profile.coins += coins;
      if (near) p.hp = this.maxHp(p);
      p.send({ t: "page", key: s.def.key, page, first: fresh, coins, unlocked, near });
      this.touch(p);
      this.hooks.save(p.profile); // a page is never left waiting for the next timed save
    }
  }

  /**
   * A mechanism sleeps while anything is still alive in its room: a fight should not
   * break stones or flip plates under his feet, and nobody can think with Murks on them.
   */
  private asleep(s: SiteRt): boolean {
    return this.enemies.some((e) => e.st !== 5 && inLockRoom(s.def, e.x, e.z));
  }

  private stepSites(p: Player): void {
    for (const s of this.sites) {
      if (!s.spec || !s.state || s.solved) continue;
      if (Math.hypot(s.def.x - p.x, s.def.z - p.z) > SITE_RADIUS) continue;
      if (this.asleep(s)) continue;
      const l = this.local(s, p.x, p.z);
      // which stone, plate or fountain is he standing on? Things happen on stepping on, not on standing.
      const on = (key: string): boolean => {
        const full = key ? `${s.def.index}:${key}` : "";
        if (full === p.tile) return false;
        p.tile = full;
        return !!key;
      };
      const nearest = (count: number, pos: (i: number) => { x: number; z: number }, reach: number): number => {
        for (let i = 0; i < count; i++) {
          const q = pos(i);
          if (Math.hypot(q.x - l.x, q.z - l.z) < reach) return i;
        }
        return -1;
      };
      if (s.spec.kind === "stones") {
        const spec = s.spec as StonesSpec;
        const st = s.state as StonesState;
        const t = stoneAt(l.x, l.z);
        if (!on(t ? `${t.c},${t.r}` : "") || !t) continue;
        const idx = t.r * STONES.cols + t.c;
        const cell = spec.cells[idx]!;
        const back = () => {
          p.x = s.def.x;
          p.z = s.def.z + STONES.startZ;
          p.tile = "";
          p.send({ t: "zap", x: p.x, z: p.z, why: "fell" });
        };
        // a stone only holds if he reached it across the maze: from the near row, or from a stone already lit
        const c = idx % STONES.cols;
        const reached = t.r === 0 || st.lit.includes(idx) ||
          [idx - STONES.cols, idx + STONES.cols, c > 0 ? idx - 1 : -1, c < STONES.cols - 1 ? idx + 1 : -1].some((n) => st.lit.includes(n));
        if (st.broken.includes(idx)) back();
        else if (!reached) {
          p.send({ t: "say", site: s.def.index, text: "The maze only holds if you cross it. Start from the near side and find a way over.", good: false });
          back();
        } else if (cell.ok) {
          if (!st.lit.includes(idx)) {
            st.lit.push(idx);
            this.changed(s);
          }
          if (t.r === STONES.rows - 1) {
            this.count(p, s, "maze", spec.skill, true);
            this.solve(s);
          }
        } else {
          this.count(p, s, "maze", spec.skill, false);
          st.broken.push(idx);
          this.changed(s);
          p.send({ t: "say", site: s.def.index, text: cell.note, good: false });
          back();
        }
      } else if (s.spec.kind === "ratchet") {
        const spec = s.spec as RatchetSpec;
        const st = s.state as RatchetState;
        // a stone for each throw, and after them the stone that pulls the bolt back
        const i = nearest(spec.pads.length + 1, (k) => ratchetPos(k, spec.pads.length), RATCHET.touch);
        if (!on(i >= 0 ? `pad${i}` : "")) continue;
        if (i === spec.pads.length) {
          st.at = 0;
          st.used = [];
          this.changed(s);
          continue;
        }
        const thrown = ratchetThrow(spec, st.at, spec.pads[i]!);
        st.used = thrown.why === "ok" ? [...st.used, i] : [];
        st.at = thrown.at;
        this.changed(s);
        if (thrown.why === "ok" && st.at === spec.target) {
          this.count(p, s, "ratchet", "math.multiples", true);
          this.solve(s);
        } else if (thrown.why !== "ok") {
          // trying is how it is worked out: it costs nothing, and says what happened, not what to do
          this.count(p, s, "ratchet", "math.multiples", false);
          p.send({ t: "say", site: s.def.index, good: false, text: thrown.why === "over" ? "Too far! The bolt struck the end and sprang all the way back." : "That notch is broken. It would not hold the bolt, and it slid back." });
        }
      } else if (s.spec.kind === "flow") {
        const spec = s.spec as FlowSpec;
        const st = s.state as FlowState;
        // one stone for each second, and after them the stone that sends the cart
        const i = nearest(spec.seconds + 1, (k) => flowPos(k, spec.seconds), FLOW.touch);
        if (!on(i >= 0 ? `second${i}` : "")) continue;
        if (i < spec.seconds) {
          // each step on a second's stone makes the cart one faster in that second; past the top it starts over
          st.bars[i] = st.bars[i]! >= spec.max ? 0 : st.bars[i]! + 1;
          this.changed(s);
          continue;
        }
        // He decides when the plan is ready. (It used to open by itself the moment the numbers fit,
        // which a child finds by stepping on stones until something happens.)
        const fault = flowFault(spec, st.bars);
        const total = st.bars.reduce((a, b) => a + b, 0);
        const steps = (n: number) => `${n} ${n === 1 ? "step" : "steps"}`;
        if (!fault) {
          this.count(p, s, "flow", "calc.accumulate", true);
          this.solve(s);
        } else {
          // walking across the stone with nothing set is not a wrong answer
          if (total > 0) this.count(p, s, "flow", "calc.accumulate", false);
          p.send({
            t: "say", site: s.def.index, good: false,
            text: fault === "long"
              ? `The cart rolled ${steps(total)}: ${total - spec.gap} too far. Step on a stone until its number comes back around to 0, then try again.`
              : `The cart rolled ${steps(total)} and stopped ${total === 0 ? "where it started" : `${spec.gap - total} short`}. Make it faster in one of the seconds, then roll again.`,
          });
        }
      }
    }
  }

  /** One step in putting four things in order, by arrow or by foot. */
  private order(s: SiteRt, shown: number[], i: number, p: Player, skill: string, why: string, who?: string): void {
    const st = s.state as OrderState;
    const got = takeStep(shown, st, i);
    if (got === "ignored") return;
    this.changed(s);
    if (got === "wrong") {
      this.count(p, s, "order", skill, false);
      p.send({ t: "say", site: s.def.index, text: `Not that one yet. ${why}`, good: false, who });
    } else if (got === "done") {
      this.count(p, s, "order", skill, true);
      this.solve(s);
    }
  }

  private swing(p: Player): void {
    const now = Date.now();
    if (now - p.swingAt < SWING_GAP * 1000) return;
    p.swingAt = now;
    this.broadcast({ t: "swung", by: p.id }, p.id);
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const inArc = (x: number, z: number, reach: number) => {
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.hypot(dx, dz);
      return d < reach && (d < 0.9 || (dx * fx + dz * fz) / d > 0.2);
    };
    // a wide swing reaches farther and takes in everything around him
    const sweep = sweepOf(p.profile);
    for (const e of this.enemies) {
      if (e.st === 5) continue;
      const reach = SWORD_REACH + sweep.reach + KIND[e.kind].body - 0.8;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      if (sweep.around ? Math.hypot(dx, dz) >= reach : !inArc(e.x, e.z, reach)) continue;
      // what is behind him is knocked away from him, not forward
      const d = Math.hypot(dx, dz) || 1;
      const back = sweep.around && (dx * fx + dz * fz) / d < 0.2;
      this.strike(e, p, blowOf(p.profile), back ? dx / d : fx, back ? dz / d : fz);
    }
    const b = this.boss;
    if (b && b.st !== 5) {
      if (b.shield) {
        for (let i = 0; i < b.pick.options.length; i++) {
          const o = this.orbPos(b, i);
          if (inArc(o.x, o.z, SWORD_REACH + BOSS.orbR)) {
            this.strikeOrb(b, i, p);
            break;
          }
        }
      } else if (inArc(b.x, b.z, SWORD_REACH + BOSS.bodyR)) this.strikeBoss(b, p);
    }
    for (const s of this.sites) {
      if (!s.spec || !s.state || s.solved) continue;
      if (Math.hypot(s.def.x - p.x, s.def.z - p.z) > SITE_RADIUS + 2) continue;
      if (this.asleep(s)) continue;
      const hit = (lx: number, lz: number, reach: number) => inArc(s.def.x + lx, s.def.z + lz, reach);
      if (s.spec.kind === "mirrors") {
        const spec = s.spec as MirrorsSpec;
        const i = spec.mirrors.findIndex((m) => hit(m.x, m.z, 2.6));
        if (i >= 0) this.flipMirror(s, i, p);
      } else if (s.spec.kind === "targets") {
        const spec = s.spec as OrderSpec;
        for (let i = 0; i < spec.shown.length; i++) {
          const t = targetPos(i, spec.shown.length);
          if (hit(t.x, t.z, 2.6)) {
            this.order(s, spec.shown, i, p, spec.skill, spec.why);
            break;
          }
        }
      }
    }
  }

  /** A blow turns a mirror one step. */
  private flipMirror(s: SiteRt, i: number, p: Player): void {
    const spec = s.spec as MirrorsSpec;
    const st = s.state as MirrorsState;
    st.turn[i] = (st.turn[i]! + 1) % (180 / MIRRORS.step);
    this.changed(s);
    if (traceBeam(spec, st).hit) {
      this.count(p, s, "solve", "sci.light", true);
      this.solve(s);
    }
  }

  // ---- the locks that are games of their own ----

  /**
   * He stepped into a game and came out with a result. The room checks it against the lock's own
   * spec: the browser plays the game, but the room decides whether the door opens.
   */
  private mini(p: Player, index: number, result: unknown): void {
    const s = this.sites[index];
    // Not refused for being asleep: he could only step in while the room was quiet, and a game he has
    // finished stays finished even if something wandered in as he did.
    if (!s || !s.spec || s.solved) return;
    if (Math.hypot(s.def.x - p.x, s.def.z - p.z) > SITE_RADIUS + 6) return;
    const r = (result ?? {}) as { answers?: unknown; won?: unknown; mixes?: unknown; order?: unknown; tries?: unknown };
    const tries = Number(r.tries) || 0;
    if (s.spec.kind === "race") {
      const spec = s.spec as RaceSpec;
      // how far each of his jumps carried: a clean one is exactly as far as the gap is wide
      const throws = Array.isArray((r as { throws?: unknown }).throws) ? ((r as { throws: unknown[] }).throws).slice(0, spec.jumps.length) : [];
      let right = 0;
      spec.jumps.forEach((j, i) => {
        if (typeof throws[i] !== "number") return;
        const ok = throws[i] === j.gap;
        if (ok) right++;
        this.count(p, s, `jump${i}`, "math.multiply", ok);
      });
      if (r.won === true && right >= RACE.needRight) this.solve(s);
    } else if (s.spec.kind === "mixing") {
      const spec = s.spec as MixingSpec;
      const mixes = Array.isArray(r.mixes) ? r.mixes : [];
      const ok = spec.rounds.every((round, i) => Array.isArray(mixes[i]) && mixName((mixes[i] as unknown[]).map(String).filter((c) => spec.paints.includes(c)).slice(0, 2)) === round.want);
      spec.rounds.forEach((round, i) => this.count(p, s, `round${i}`, round.skill, ok && tries === 0));
      if (ok) {
        (s.state as MixingState).round = spec.rounds.length;
        this.solve(s);
      }
    } else if (s.spec.kind === "echo") {
      const spec = s.spec as EchoSpec;
      const order = Array.isArray(r.order) ? r.order : [];
      // order[k] is which card he put in place k; shown[card] is the step that card carries
      const ok = order.length === spec.shown.length && order.every((card, k) => spec.shown[card as number] === k);
      this.count(p, s, "order", spec.echo.skill, ok && tries === 0);
      if (ok) this.solve(s);
    }
  }

  // ---- his cars ----

  /** The garage is by the camp fire, and that is the only place a car changes hands. */
  private buy(p: Player, id: string): void {
    const car = carOf(id);
    if (!car || p.profile.cars.includes(car.id)) return;
    if (!this.calm(p.x, p.z)) return void p.send({ t: "say", site: -1, text: "The garage is back by the camp fire.", good: false });
    if (p.profile.coins < car.price) {
      const short = car.price - p.profile.coins;
      return void p.send({ t: "say", site: -1, text: `The ${car.name} costs ${car.price.toLocaleString("en-US")} ${car.price === 1 ? "coin" : "coins"}. You need ${short.toLocaleString("en-US")} more.`, good: false });
    }
    p.profile.coins -= car.price;
    p.profile.cars.push(car.id);
    p.profile.car = car.id;
    p.charge = 1;
    this.touch(p);
    this.hooks.save(p.profile);
    p.send({ t: "bought", car: car.id });
  }

  /** A lock he has to work on foot, awake, in the room he is standing in. */
  private lockAfoot(p: Player): boolean {
    return this.sites.some((s) => !!s.spec && !s.solved && !isMini(s.spec.kind) && inLockRoom(s.def, p.x, p.z) && !this.asleep(s));
  }

  private ride(p: Player, id: string): void {
    if (!id) return void (p.car && this.out(p, "out"));
    const car = carOf(id);
    if (!car || !p.profile.cars.includes(car.id) || p.hp <= 0) return;
    if (this.lockAfoot(p)) return void p.send({ t: "ride", car: "", why: "lock" });
    if (p.charge < CAR.start) return void p.send({ t: "ride", car: "", why: "empty" });
    if (p.profile.car !== car.id) {
      p.profile.car = car.id;
      this.touch(p);
    }
    p.car = car.id;
    p.rolling = 0;
    p.send({ t: "ride", car: car.id, why: "in" });
  }

  private out(p: Player, why: "out" | "empty" | "lock" | "down"): void {
    p.car = "";
    p.send({ t: "ride", car: "", why });
  }

  /** The battery, and what the car runs into. */
  private stepCar(p: Player, dt: number): void {
    const car = carOf(p.car);
    if (!car) {
      p.charge = Math.min(1, p.charge + (dt * chargeOf(p.profile)) / (this.calm(p.x, p.z) ? CAR.refillAtCamp : CAR.refill));
      return;
    }
    p.rolling = Math.max(0, p.rolling - dt);
    p.charge = Math.max(0, p.charge - dt / (car.range * rangeOf(p.profile)));
    if (p.charge <= 0) return this.out(p, "empty");
    // a mechanism is worked by hand: the car waits while he does
    if (this.lockAfoot(p)) return this.out(p, "lock");
    if (p.rolling <= 0) return;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    for (const e of this.enemies) {
      if (e.st === 5 || e.ramIn > 0) continue;
      if (Math.hypot(e.x - p.x, e.z - p.z) > CAR.reach + KIND[e.kind].body) continue;
      e.ramIn = CAR.again;
      this.strike(e, p, car.ram + ramOf(p.profile), fx, fz);
      p.send({ t: "rammed", x: round2(e.x), z: round2(e.z) });
    }
  }

  // ---- growing stronger ----

  private level(p: Player): number {
    return levelOf(p.profile.xp ?? 0);
  }
  private maxHp(p: Player): number {
    return maxHpOf(p.profile);
  }

  /** Spend points on one thing in a tree. The room decides, so the same rule holds with or without a connection. */
  private learn(p: Player, id: string): void {
    const no = whyNot(p.profile, id);
    if (no) return void p.send({ t: "say", site: -1, text: no, good: false });
    const before = this.maxHp(p);
    p.profile.skills.push(id);
    // a new heart arrives full
    p.hp += this.maxHp(p) - before;
    this.touch(p);
    this.hooks.save(p.profile);
    p.send({ t: "learned", id: skillOf(id)!.id });
  }
  private earn(p: Player, xp: number): void {
    const before = this.level(p);
    p.profile.xp = (p.profile.xp ?? 0) + xp;
    const now = this.level(p);
    if (now > before) {
      p.hp = this.maxHp(p);
      p.send({ t: "level", level: now });
    }
    // told at once, so the bar under his level moves with every kill (it used to wait for the next coin)
    this.touch(p);
  }

  // ---- the Warden at the gate ----

  private pagesHere(p: Player): number {
    return Object.keys(p.profile.pages).filter((k) => k.startsWith(`r${this.realm}s`)).length;
  }

  /** Has this player earned the fight, and not yet won it? */
  private wantsBoss(p: Player): boolean {
    return p.profile.unlocked <= this.realm && this.pagesHere(p) >= this.world.pagesToLeave;
  }

  private arena(): { x: number; z: number } {
    return this.world.arena;
  }

  /** What the shield asks next: the island's own subjects, leaning toward what the nearest fighter knows least. */
  private bossPick(): { pick: Pick; claim: string } {
    const a = this.arena();
    const near = [...this.players.values()].sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
    const mastery = near?.profile.mastery ?? {};
    if (this.rng.chance(0.6) || this.pack.picks.length === 0) {
      const pick = mathPick(this.rng, mastery, 3);
      return { pick, claim: mathAsk(pick) };
    }
    const q = this.rng.pick(this.pack.picks);
    const order = this.rng.shuffle(q.options.map((_, i) => i));
    return { pick: { skill: q.skill, prompt: q.prompt, why: q.why, options: order.map((i) => q.options[i]!), correct: order.indexOf(q.correct) }, claim: q.prompt };
  }

  private orbPos(b: Boss, i: number): { x: number; z: number } {
    const a = b.spin + (i / b.pick.options.length) * Math.PI * 2;
    return { x: b.x + Math.cos(a) * BOSS.orbit, z: b.z + Math.sin(a) * BOSS.orbit };
  }

  private bossView(): BossView | null {
    const b = this.boss;
    if (!b) return null;
    return {
      x: round2(b.x), z: round2(b.z), yaw: round2(b.yaw), hp: b.hp, max: BOSS.hp, st: b.st, shield: b.shield,
      claim: b.claim,
      orbs: b.pick.options.map((label, i) => ({ label, out: b.out.includes(i), ...this.orbPos(b, i) })),
    };
  }

  private bossEvent(ev: "wake" | "windup" | "slam" | "stun" | "hit" | "wrong" | "shield" | "down"): void {
    if (this.boss) this.broadcast({ t: "boss", ev, x: round2(this.boss.x), z: round2(this.boss.z) });
  }

  private raiseShield(b: Boss): void {
    b.shield = true;
    Object.assign(b, this.bossPick());
    b.out = [];
    b.dazedHits = 0;
    b.tried.clear();
    b.st = 1;
    this.bossEvent("shield");
  }

  /** A blow or an arrow at an orb. */
  private strikeOrb(b: Boss, i: number, p: Player): void {
    if (!b.shield || b.out.includes(i) || b.st === 5) return;
    b.helpers.add(p.id);
    const first = !b.tried.has(p.id);
    b.tried.add(p.id);
    if (i === b.pick.correct) {
      if (first) record(p.profile.mastery, b.pick.skill, true);
      b.shield = false;
      b.st = 4;
      b.timer = BOSS.dazed;
      this.bossEvent("stun");
    } else {
      if (first) record(p.profile.mastery, b.pick.skill, false);
      b.out.push(i);
      p.send({ t: "say", site: -1, text: b.pick.why, good: false });
      this.bossEvent("wrong");
      // a wrong orb makes it angry at once
      if (b.st !== 2 && b.st !== 3) {
        b.st = 2;
        b.timer = 0.9;
        this.bossEvent("windup");
      }
    }
    this.dirty.add(p.id);
  }

  private strikeBoss(b: Boss, p: Player): void {
    if (b.shield || b.st !== 4) return;
    b.hp--;
    b.dazedHits++;
    this.bossEvent("hit");
    if (b.hp <= 0) return this.bossDown(b);
    if (b.dazedHits >= BOSS.perShield) this.raiseShield(b);
  }

  private bossDown(b: Boss): void {
    b.st = 5;
    b.timer = 4;
    b.shield = false;
    this.bossEvent("down");
    for (const p of this.players.values()) {
      // The stairs open for the whole party, whoever struck the last blow and wherever the others were.
      // A guest who came down with a friend is carried up to here too: it is one adventure, and the
      // levels between are ones the party has already been through.
      if (p.profile.unlocked > this.realm) continue;
      p.profile.unlocked = this.realm + 1;
      p.profile.coins += 25;
      this.earn(p, 60);
      p.hp = this.maxHp(p);
      this.touch(p);
      this.hooks.save(p.profile);
    }
  }

  private stepBoss(dt: number): void {
    const a = this.arena();
    const fighters = [...this.players.values()].filter((p) => this.wantsBoss(p) && Math.hypot(p.x - a.x, p.z - a.z) < 55);
    let b = this.boss;
    if (!b) {
      // it rises when someone who has earned the fight comes back toward the gate
      if (!fighters.some((p) => Math.hypot(p.x - a.x, p.z - a.z) < 26)) return;
      b = this.boss = {
        x: a.x, z: a.z, yaw: Math.PI, hp: BOSS.hp, st: 1, shield: true, ...this.bossPick(), out: [], spin: 0,
        timer: 0, rest: 3, dazedHits: 0, alone: 0, tried: new Set(), helpers: new Set(),
      };
      this.bossEvent("wake");
      return;
    }
    b.spin += dt * 0.55;
    if (b.st === 5) {
      b.timer -= dt;
      if (b.timer <= 0) this.boss = null;
      return;
    }
    b.alone = fighters.length ? 0 : b.alone + dt;
    if (b.alone > 20) {
      this.boss = null;
      return;
    }
    b.rest = Math.max(0, b.rest - dt);
    // Only those in the fight are chased or hurt: someone else may be talking by the fire a few steps away.
    const all = [...this.players.values()].filter((p) => this.wantsBoss(p) || b.helpers.has(p.id));
    const target = all.sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))[0];
    if (b.st === 4) {
      b.timer -= dt;
      if (b.timer <= 0) this.raiseShield(b);
      return;
    }
    if (b.st === 2) {
      b.timer -= dt;
      if (b.timer <= 0) {
        b.st = 3;
        b.timer = 0.5;
        b.rest = 4.5;
        this.bossEvent("slam");
        for (const p of all) {
          if (Math.hypot(p.x - b.x, p.z - b.z) < BOSS.slamR && p.safe <= 0) this.hurtBy(p, 1, b.x, b.z);
        }
      }
      return;
    }
    if (b.st === 3) {
      b.timer -= dt;
      if (b.timer <= 0) b.st = 1;
      return;
    }
    if (!target) return;
    const dx = target.x - b.x;
    const dz = target.z - b.z;
    const d = Math.hypot(dx, dz);
    b.yaw = Math.atan2(dx, dz);
    if (d < BOSS.slamR - 1.2 && b.rest <= 0) {
      b.st = 2;
      b.timer = 1.0;
      this.bossEvent("windup");
      return;
    }
    // it lumbers after whoever is nearest, but never far from its gate
    if (d > 2.6) {
      const nx = b.x + (dx / d) * 2.3 * dt;
      const nz = b.z + (dz / d) * 2.3 * dt;
      if (Math.hypot(nx - a.x, nz - a.z) < BOSS.leash) {
        b.x = nx;
        b.z = nz;
      }
    }
  }

  // ---- fighting ----

  private strike(e: Enemy, p: Player, dmg: number, fx: number, fz: number): void {
    e.hp -= dmg;
    e.vx = fx * 9;
    e.vz = fz * 9;
    e.target = p.id;
    if (Math.hypot(e.x - e.hx, e.z - e.hz) < 30) e.homing = false;
    if (e.hp <= 0) {
      e.st = 5;
      e.deadFor = 0;
      p.profile.defeated++;
      // fighting on foot is what fills the battery
      if (!p.car) p.charge = Math.min(1, p.charge + CAR.perKill);
      this.earn(p, KIND[e.kind].xp);
      const roll = this.rng.float();
      if (roll < 0.22 && [...this.players.values()].some((q) => q.hp < this.maxHp(q))) this.drop("heart", e.x, e.z, 2);
      else if (roll < 0.8) this.drop("coin", e.x, e.z, e.kind === "brute" ? 5 : this.rng.int(1, 3));
    } else {
      e.st = 4;
      e.timer = 0.3;
    }
    this.broadcast({ t: "struck", enemy: e.id, x: round2(e.x), z: round2(e.z), dead: e.hp <= 0, by: p.id });
  }

  private drop(kind: "coin" | "heart", x: number, z: number, value: number): void {
    this.drops.push({ id: this.ids++, kind, x: round2(x), z: round2(z), value, ttl: 40 });
  }

  /** Only the camp is safe: the fire keeps them out. Everywhere else they come for him. */
  private calm(x: number, z: number): boolean {
    const w = this.world;
    return Math.abs(w.spawn.x - x) < ROOM_HALF + 2 && Math.abs(w.spawn.z - z) < ROOM_HALF + 2;
  }

  /** Are a monster and a player inside the same mechanism's room? */
  private sameRoom(e: Enemy, p: Player): boolean {
    return this.world.sites.some((s) => inLockRoom(s, e.x, e.z) && inLockRoom(s, p.x, p.z));
  }

  private stepEnemy(e: Enemy, dt: number): void {
    if (e.st === 5) {
      e.deadFor += dt;
      if (e.deadFor > 45 && ![...this.players.values()].some((p) => Math.hypot(p.x - e.hx, p.z - e.hz) < 36)) {
        e.st = 0;
        e.hp = this.toughness(e.kind);
        e.x = e.hx;
        e.z = e.hz;
      }
      return;
    }
    // knockback bleeds off
    if (e.vx || e.vz) {
      const m = moveOnWorld(this.world, e.x, e.z, e.vx * dt, e.vz * dt, 0.6);
      if (!this.calm(m.x, m.z)) {
        e.x = m.x;
        e.z = m.z;
      }
      const k = Math.max(0, 1 - dt * 7);
      e.vx *= k;
      e.vz *= k;
      if (Math.abs(e.vx) + Math.abs(e.vz) < 0.3) e.vx = e.vz = 0;
    }
    if (e.st === 4) {
      e.timer -= dt;
      if (e.timer <= 0) e.st = 1;
      return;
    }
    if (e.homing && Math.hypot(e.x - e.hx, e.z - e.hz) < 6) e.homing = false;
    let target: Player | undefined = e.homing ? undefined : this.players.get(e.target);
    let best: number = KIND[e.kind].sees;
    if (!e.homing && (!target || target.hp <= 0)) {
      target = undefined;
      for (const p of this.players.values()) {
        // Nothing hides in a room he has walked into: whatever is in there with him comes for him.
        const d = this.sameRoom(e, p) ? 0.5 : Math.hypot(p.x - e.x, p.z - e.z);
        if (d < best && !this.calm(p.x, p.z)) {
          best = d;
          target = p;
        }
      }
      e.target = target?.id ?? "";
    }
    const speed = KIND[e.kind].speed;
    const reach = KIND[e.kind].reach;
    const goTo = (x: number, z: number, sp: number) => {
      const dx = x - e.x;
      const dz = z - e.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.05) return d;
      e.yaw = Math.atan2(dx, dz);
      let m = moveOnWorld(this.world, e.x, e.z, (dx / d) * sp * dt, (dz / d) * sp * dt, 0.6);
      // Walking straight at a pillar gets nowhere: it is pushed straight back. Step sideways around it.
      if (Math.hypot(m.x - e.x, m.z - e.z) < sp * dt * 0.3) {
        const side = e.id % 2 ? 1 : -1;
        m = moveOnWorld(this.world, e.x, e.z, (dz / d) * side * sp * dt, (-dx / d) * side * sp * dt, 0.6);
      }
      if (!this.calm(m.x, m.z)) {
        e.x = m.x;
        e.z = m.z;
      }
      return d;
    };
    if (target) {
      const d = Math.hypot(target.x - e.x, target.z - e.z);
      const far = Math.hypot(e.x - e.hx, e.z - e.hz) > 30;
      if (((d > 22 || far) && !this.sameRoom(e, target)) || this.calm(target.x, target.z)) {
        e.target = "";
        e.st = 0;
        e.homing = far;
        return;
      }
      if (e.st === 2) {
        e.timer -= dt;
        if (e.timer <= 0) {
          e.st = 3;
          e.timer = 0.9;
          if (d < reach + 0.7 && target.safe <= 0 && target.hp > 0) this.hurt(target, KIND[e.kind].hurt, e);
        }
        return;
      }
      if (e.st === 3) {
        e.timer -= dt;
        if (e.timer <= 0) e.st = 1;
        return;
      }
      e.st = 1;
      if (d < reach) {
        e.st = 2;
        e.timer = KIND[e.kind].windup;
        e.yaw = Math.atan2(target.x - e.x, target.z - e.z);
      } else goTo(target.x, target.z, speed);
      return;
    }
    // nobody to chase: drift home, then wander a little
    e.st = 0;
    const home = Math.hypot(e.x - e.hx, e.z - e.hz);
    if (home > 5) goTo(e.hx, e.hz, speed * 0.6);
    else {
      e.timer -= dt;
      if (e.timer <= 0) {
        e.timer = this.rng.range(1.5, 4);
        e.yaw = this.rng.range(0, Math.PI * 2);
      }
      if (e.timer > 1.2) goTo(e.x + Math.sin(e.yaw) * 2, e.z + Math.cos(e.yaw) * 2, 0.8);
    }
  }

  private hurt(p: Player, dmg: number, from: Enemy): void {
    this.hurtBy(p, dmg, from.x, from.z);
  }

  private hurtBy(p: Player, dmg: number, fx: number, fz: number): void {
    // steel takes the small hits for him
    dmg -= carOf(p.car)?.tough ?? 0;
    p.safe = safeOf(p.profile);
    if (dmg <= 0) return;
    p.hp = Math.max(0, p.hp - dmg);
    if (p.hp <= 0) {
      if (p.car) this.out(p, "down");
      // Fainting costs nothing but the walk back: this is a game for learning.
      // He wakes at the nearest place he has already put right, or at the camp fire.
      const w = this.world;
      let back = { x: w.spawn.x, z: w.spawn.z + 4 };
      let near = Infinity;
      for (const s of w.sites) {
        const d = Math.hypot(s.x - p.x, s.z - p.z);
        if (p.profile.pages[s.key] && d < near) {
          near = d;
          back = { x: s.x, z: s.z + SITE_RADIUS - 2 };
        }
      }
      p.hp = this.maxHp(p);
      p.x = back.x;
      p.z = back.z;
      p.safe = 4;
      p.send({ t: "zap", x: p.x, z: p.z, why: "fainted" });
      return;
    }
    p.send({ t: "hurt", hp: p.hp, x: round2(fx), z: round2(fz) });
  }

  private stepArrows(dt: number): void {
    for (const a of this.arrows) {
      let travel = ARROW_SPEED * dt;
      let hit = false;
      while (travel > 0 && a.left > 0 && !hit) {
        const step = Math.min(0.5, travel);
        travel -= step;
        a.left -= step;
        a.x += a.dx * step;
        a.z += a.dz * step;
        const p = this.players.get(a.by);
        for (const e of this.enemies) {
          if (e.st === 5) continue;
          if (Math.hypot(e.x - a.x, e.z - a.z) < KIND[e.kind].body) {
            if (a.through === e.id) continue; // it has already gone through this one
            if (p) this.strike(e, p, blowOf(p.profile), a.dx * 0.5, a.dz * 0.5);
            if (a.pierce > 0) {
              a.pierce--;
              a.through = e.id;
              continue;
            }
            hit = true;
            break;
          }
        }
        if (hit) break;
        const b = this.boss;
        if (b && b.st !== 5 && p) {
          if (b.shield) {
            for (let i = 0; i < b.pick.options.length && !hit; i++) {
              const o = this.orbPos(b, i);
              if (!b.out.includes(i) && Math.hypot(o.x - a.x, o.z - a.z) < BOSS.orbR) {
                this.strikeOrb(b, i, p);
                hit = true;
              }
            }
            // the shield itself stops arrows that find no orb
            if (!hit && Math.hypot(b.x - a.x, b.z - a.z) < BOSS.bodyR) hit = true;
          } else if (Math.hypot(b.x - a.x, b.z - a.z) < BOSS.bodyR) {
            this.strikeBoss(b, p);
            hit = true;
          }
          if (hit) break;
        }
        if (!walkable(this.world, a.x, a.z)) hit = true; // walls stop arrows
        for (const s of this.sites) {
          if (hit || !s.spec || !s.state || s.solved || !p) continue;
          if (Math.hypot(s.def.x - a.x, s.def.z - a.z) > SITE_RADIUS + 2 || this.asleep(s)) continue;
          const lx = a.x - s.def.x;
          const lz = a.z - s.def.z;
          if (s.spec.kind === "targets") {
            const spec = s.spec;
            for (let i = 0; i < spec.shown.length; i++) {
              const t = targetPos(i, spec.shown.length);
              if (Math.hypot(t.x - lx, t.z - lz) < TARGETS.radius) {
                this.order(s, spec.shown, i, p, spec.skill, spec.why);
                hit = true;
                break;
              }
            }
          } else if (s.spec.kind === "mirrors") {
            const i = s.spec.mirrors.findIndex((m) => Math.hypot(m.x - lx, m.z - lz) < MIRRORS.half);
            if (i >= 0) {
              this.flipMirror(s, i, p);
              hit = true;
            }
          }
        }
        if (hit) break;
        // trees and rocks stop arrows
        const m = moveOnWorld(this.world, a.x, a.z, 0, 0, 0.05);
        if (Math.hypot(m.x - a.x, m.z - a.z) > 0.01) hit = true;
      }
      if (hit || a.left <= 0) {
        a.left = -1;
        this.broadcast({ t: "arrowEnd", id: a.id, x: round2(a.x), z: round2(a.z), hit });
      }
    }
    this.arrows = this.arrows.filter((a) => a.left > 0);
  }

  // ---- the clock ----

  tick(dt: number): void {
    if (this.players.size === 0) return;
    for (const p of this.players.values()) {
      p.safe = Math.max(0, p.safe - dt);
      this.stepCar(p, dt);
      this.stepSites(p);
      const pull = Math.max(carOf(p.car)?.pull ?? 0, pullOf(p.profile));
      // a lantern that mends: half a heart every little while, whatever he is doing
      const mend = mendOf(p.profile);
      if (mend && p.hp > 0 && p.hp < this.maxHp(p)) {
        p.mendIn -= dt;
        if (p.mendIn <= 0) {
          p.mendIn = mend;
          p.hp++;
          p.send({ t: "pickup", kind: "heart", x: round2(p.x), z: round2(p.z) });
        }
      } else p.mendIn = mend;
      for (const d of this.drops) {
        if (d.ttl > 0 && Math.hypot(d.x - p.x, d.z - p.z) < pull) {
          d.ttl = 0;
          if (d.kind === "coin") p.profile.coins += d.value;
          else p.hp = Math.min(this.maxHp(p), p.hp + d.value);
          p.send({ t: "pickup", kind: d.kind, x: d.x, z: d.z });
          this.touch(p);
        }
      }
    }
    for (const s of this.sites) if (s.solved) s.solvedFor += dt;
    for (const e of this.enemies) {
      e.ramIn = Math.max(0, e.ramIn - dt);
      this.stepEnemy(e, dt);
    }
    this.stepBoss(dt);
    this.stepArrows(dt);
    for (const d of this.drops) d.ttl -= dt;
    this.drops = this.drops.filter((d) => d.ttl > 0);

    this.snapIn -= dt;
    if (this.snapIn <= 0) {
      this.snapIn = 0.1;
      for (const p of this.players.values()) this.wakeSites(p);
      const msg: ServerMsg = {
        t: "snap",
        players: [...this.players.values()].map(view),
        enemies: this.enemies.map(enemyView),
        drops: this.drops.map(dropView),
        boss: this.bossView(),
      };
      this.broadcast(msg);
    }
    this.saveIn -= dt;
    if (this.saveIn <= 0) {
      this.saveIn = 5;
      for (const id of this.dirty) {
        const p = this.players.get(id);
        if (p) this.hooks.save(p.profile);
      }
      this.dirty.clear();
    }
  }
}

function view(p: Player): PlayerView {
  return {
    id: p.id, name: p.profile.name, hue: p.profile.hue, x: round2(p.x), z: round2(p.z), yaw: round2(p.yaw),
    anim: p.anim, hp: p.hp, max: maxHpOf(p.profile), level: levelOf(p.profile.xp ?? 0), car: p.car, charge: round2(p.charge), brush: p.brush, cam: p.cam, mic: p.mic,
  };
}
function enemyView(e: Enemy): EnemyView {
  return { id: e.id, kind: e.kind, x: round2(e.x), z: round2(e.z), yaw: round2(e.yaw), st: e.st, hp: e.hp };
}
function dropView(d: Drop): DropView {
  return { id: d.id, kind: d.kind, x: d.x, z: d.z };
}
function siteView(s: SiteRt): SiteView {
  return { index: s.def.index, spec: s.spec!, state: s.state!, solved: s.solved };
}

export { Anim };
