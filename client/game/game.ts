import * as THREE from "three";
import { type SiteDef, type WorldDef, SITE_RADIUS, generateWorld, heightAt, moveOnWorld, realmName, siteAt } from "../../shared/world";
import { type EchoSpec, type MirrorsSpec, type MixingSpec, type OrderSpec, type OrderState, type RaceSpec, type StonesState, ECHO, banner, targetPos } from "../../shared/challenges";
import { type BossView, type DropView, type EnemyView, type PlayerView, type Profile, type ServerMsg, type SiteView, ARROW_RANGE, ARROW_SPEED, Anim, MAX_HP, SHOT_GAP, levelOf, xpFor } from "../../shared/protocol";
import { lanternOf, skillOf, volleyOf } from "../../shared/skills";
import type { PageInfo } from "../../shared/challenges";
import { type Story, beatFor, chapterFor, crewFor, lineFor, storySoFar } from "../../shared/story";
import { type CarDef, CARS, GARAGE, carOf } from "../../shared/cars";
import storyJson from "../../content/story.json";
import { type Gfx, SCREEN_RIGHT, SCREEN_UP, disposeTree } from "../engine/gfx";
import { type Level, buildLevel } from "../engine/deep";
import { buildStrokes, REDRAWS } from "../engine/drawn";
import { type CarModel, type EchoModel, type Hero, type Murk, type WardenModel, makeArrow, makeCar, makeEcho, makeHero, makeMurk, makeWarden } from "../engine/models";
import type { Audio } from "../audio";
import type { Link } from "../net";
import { keepProfile } from "../net";
import type { Hud } from "../ui/hud";
import type { Media } from "../rtc/media";
import { inLockRoom } from "../../shared/room";
import { MiniHost } from "../mini/host";
import { LessonHost } from "../lesson/host";
import { Sharer } from "./share";
import { Film } from "./film";
import { addPing, pingList } from "./pings";
import { report } from "../oops";
import { raceGame } from "../mini/race";
import { paintGame } from "../mini/paint";
import { memoryGame } from "../mini/memory";
import { Fx } from "./fx";
import type { Input } from "./input";
import { SUBJECT_HEX, SUBJECT_NAME, SitePlace } from "./sites";

// The game as the player sees it: it draws what the room says is true, moves
// the player's own body, and turns taps and keys into messages for the room.

interface Other { view: PlayerView; hero: Hero; x: number; z: number; yaw: number; swing: number; bubble: string; bubbleFor: number; face: THREE.Mesh | null; ride: { id: string; model: CarModel } | null }
interface Foe { view: EnemyView; model: Murk; x: number; z: number; yaw: number }
interface Shot { id: number | null; mesh: THREE.Group; x: number; z: number; dx: number; dz: number; left: number }

const story = storyJson as Story;

const lerpAngle = (a: number, b: number, k: number) => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
};

export class Game {
  link: Link | null = null;
  media: Media | null = null;
  profile: Profile | null = null;
  private world: WorldDef | null = null;
  private land = new THREE.Group();
  private things = new THREE.Group();
  private fx = new Fx();
  private freeze = 0;
  private mini: MiniHost;
  private lessons: LessonHost;
  private lessonSeen = "";
  private sharer = new Sharer();
  private film: Film;
  private followWho = "";
  /** the cut scene running in the world itself, if one is */
  private cine: { t: number; x: number; z: number; y: number; hex: number; waves: number; done: () => void } | null = null;
  private sleepers: { site: SitePlace; foes: Foe[] } | null = null;
  private level: Level | null = null;
  private keeper: EchoModel | null = null;
  private sites: SitePlace[] = [];
  private solid: Array<{ x: number; z: number; r: number }> = [];
  private others = new Map<string, Other>();
  private foes = new Map<number, Foe>();
  private drops = new Map<number, THREE.Mesh>();
  private shots: Shot[] = [];
  private boss: { view: BossView; model: WardenModel; x: number; z: number } | null = null;
  private aim: THREE.Mesh;
  private hero: Hero;
  private me = { id: "", x: 0, y: 0, z: 0, yaw: Math.PI, hp: MAX_HP, max: MAX_HP, level: 1, brush: [] as string[], swing: 0, draw: 0, fire: false, shotCd: 0, dash: 0, dashCd: 0, dashX: 0, dashZ: 0, moving: 0, anim: 0, down: 0, car: "", charge: 1, rev: 0 };
  private t = 0;
  private last = 0;
  private moveIn = 0;
  private mapIn = 0;
  private pendingPage: (() => void) | null = null;
  /** pages that arrived while something else had the screen: each waits its turn (see frame) */
  private pagesWaiting: Array<() => void> = [];
  private act: (() => void) | null = null;
  private started = false;
  /** his cars, built once each and parked out of sight until he drives one */
  private rides = new Map<string, CarModel>();
  private showroom: Array<{ car: CarDef; mine: CarModel; ghost: CarModel }> = [];

  constructor(private gfx: Gfx, private hud: Hud, private input: Input, private audio: Audio) {
    gfx.scene.add(this.land, this.things, this.fx.group);
    this.hero = makeHero(0.58);
    gfx.scene.add(this.hero.root);
    this.aim = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
    this.aim.rotation.x = -Math.PI / 2;
    this.aim.visible = false;
    const holder = new THREE.Group();
    holder.add(this.aim);
    holder.name = "aim";
    gfx.scene.add(holder);

    hud.onChat = (text) => this.link?.send({ t: "chat", text });
    hud.onLook = (name, hue) => this.link?.send({ t: "look", name, hue });
    hud.onTyping = (typing) => (input.typing = typing);
    hud.onAtlas = () => this.openAtlas();
    hud.onCar = () => this.toggleCar();
    hud.trees.onLearn = (id) => this.link?.send({ t: "learn", id });
    hud.watch.onPoint = (to, x, y) => this.link?.send({ t: "point", to, x, y });
    hud.watch.onWatch = (who) => this.link?.send({ t: "watch", who });
    hud.onLesson = (kind) => {
      const lesson = story.lessons?.[kind];
      if (!lesson || this.lessons.active || this.mini.active) return;
      hud.closeAtlas();
      this.audio.hush();
      // a lesson played again is already his: being interrupted must not un-tell any lesson
      this.lessonSeen = "";
      this.lessons.open(kind, lesson, () => {});
    };
    this.mini = new MiniHost(audio);
    this.lessons = new LessonHost(audio, story.keeper);
    this.film = new Film(audio);
    input.onKey = (k) => this.film.key(k) || this.cineKey(k) || this.lessons.key(k) || this.mini.key(k, true) || hud.key(k);
    document.getElementById("cine-next")!.onclick = () => this.endCine();
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.last = performance.now();
    const loop = (now: number) => {
      // one bad frame must not be the last one: the game goes on, and the fault is reported
      try {
        this.frame(now);
      } catch (e) {
        report(e);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // ---- building a level ----

  private strokes: THREE.Group | null = null;
  private redrawKnown = false;
  /** Which redraw a level has earned him: one more with each level, up to the last. "?redraw=N" fixes it, for whoever is looking at one. */
  private redrawFor(level: number): number {
    const fixed = new URLSearchParams(location.search).get("redraw");
    return fixed !== null ? Math.max(0, Math.min(REDRAWS.length - 1, Number(fixed) || 0)) : Math.max(0, Math.min(REDRAWS.length - 1, level - 1));
  }
  private setRedraw(tier: number, sweep: boolean): void {
    this.gfx.setRedraw(tier, sweep);
    if (this.strokes) this.strokes.visible = tier >= 3;
  }

  private build(seed: number, realm: number): void {
    for (const c of [...this.land.children]) disposeTree(c);
    this.sites = [];
    const world = generateWorld(seed, realm);
    this.world = world;
    this.gfx.setPalette(world.palette);
    this.level = buildLevel(world, this.gfx.px);
    const strokes = buildStrokes(world);
    strokes.visible = this.gfx.redraw >= 3;
    this.level.group.add(strokes);
    this.strokes = strokes;
    this.land.add(this.level.group);
    this.sites = world.sites.map((def) => new SitePlace(def));
    for (const s of this.sites) this.land.add(s.group);
    // the keeper of the village fire, who knows where to go next
    this.keeper = makeEcho(0.12);
    this.keeper.root.position.set(world.spawn.x + 3.2, world.spawn.y, world.spawn.z - 1.5);
    this.land.add(this.keeper.root);
    this.buildGarage(world);
    this.hud.setWorld(world);
    this.resolid();
  }

  /** The garage by the camp fire: the cars he asked for, in a row, each waiting to be his. */
  private buildGarage(world: WorldDef): void {
    const g = new THREE.Group();
    const gx = world.spawn.x + GARAGE.x;
    const floor = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.1, 11.4), new THREE.MeshStandardMaterial({ color: 0x1a1d2a, roughness: 0.5, metalness: 0.4 }));
    floor.position.set(gx, world.spawn.y + 0.05, world.spawn.z + (GARAGE.z[0] + GARAGE.z[3]) / 2);
    floor.receiveShadow = true;
    g.add(floor);
    // a strip of light along the open side, the way a showroom floor is edged
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 11.4), new THREE.MeshStandardMaterial({ color: 0x9fd8ff, emissive: 0x9fd8ff, emissiveIntensity: 2.2 }));
    strip.position.set(gx + 2.8, world.spawn.y + 0.07, floor.position.z);
    g.add(strip);
    this.showroom = CARS.map((car, i) => {
      const mine = makeCar(car);
      const ghost = makeCar(car, true);
      for (const m of [mine, ghost]) {
        m.root.position.set(gx, world.spawn.y + 0.1, world.spawn.z + GARAGE.z[i]!);
        m.root.rotation.y = Math.PI / 2;
        g.add(m.root);
      }
      return { car, mine, ghost };
    });
    this.land.add(g);
    this.dressGarage();
  }

  private dressGarage(): void {
    const owned = this.profile?.cars ?? [];
    for (const s of this.showroom) {
      // the one he is out driving is not also parked
      s.mine.root.visible = owned.includes(s.car.id) && this.me.car !== s.car.id;
      s.ghost.root.visible = !owned.includes(s.car.id);
    }
  }

  /** Everything that stands in the way, besides trees and rocks. */
  private resolid(): void {
    const w = this.world!;
    const solid = [
      { x: w.spawn.x, z: w.spawn.z, r: 1.0 }, { x: w.spawn.x + 3.2, z: w.spawn.z - 1.5, r: 0.7 },
      { x: w.gate.x - 2.1, z: w.gate.z, r: 0.65 }, { x: w.gate.x + 2.1, z: w.gate.z, r: 0.65 },
    ];
    for (const gz of GARAGE.z) for (const dx of [-0.9, 0.9]) solid.push({ x: w.spawn.x + GARAGE.x + dx, z: w.spawn.z + gz, r: 1.0 });
    for (const s of this.sites) {
      const { x, z } = s.def;
      const spec = s.view?.spec;
      if (!spec) continue;
      if (spec.kind === "echo") solid.push({ x: x + ECHO.x, z: z + ECHO.z, r: 0.8 }, { x: x + ECHO.x - 1.3, z: z + ECHO.z + 3.4, r: 1.3 }, { x: x + ECHO.x + 1.3, z: z + ECHO.z + 3.4, r: 1.3 });
      if (spec.kind === "mixing") solid.push({ x, z: z - 2, r: 1.7 }, { x: x - 1.4, z: z + 3, r: 1.3 }, { x: x + 1.4, z: z + 3, r: 1.3 });
      if (spec.kind === "race") solid.push({ x, z: z + 3, r: 1.5 }, { x: x - 2.6, z: z - 1.5, r: 0.4 }, { x: x + 2.6, z: z - 1.5, r: 0.4 });
      if (spec.kind === "targets") {
        const n = spec.shown.length;
        for (let i = 0; i < n; i++) {
          const p = targetPos(i, n);
          solid.push({ x: x + p.x, z: z + p.z, r: 0.5 });
        }
      }
      if (spec.kind === "mirrors") {
        for (const m of spec.mirrors) solid.push({ x: x + m.x, z: z + m.z, r: 0.5 });
        solid.push({ x: x + spec.crystal.x, z: z + spec.crystal.z, r: 0.7 }, { x: x + spec.lamp.x, z: z + spec.lamp.z, r: 0.6 });
      }
    }
    this.solid = solid;
  }

  // ---- what the room tells us ----

  onMessage(m: ServerMsg): void {
    switch (m.t) {
      case "welcome": {
        this.setProfile(m.profile, m.seed);
        if (!this.world || this.world.seed !== m.seed || this.world.realm !== m.realm) this.build(m.seed, m.realm);
        for (const c of [...this.things.children]) disposeTree(c);
        this.others.clear();
        this.foes.clear();
        this.drops.clear();
        this.shots = [];
        this.me.id = m.you;
        const mine = m.players.find((p) => p.id === m.you)!;
        Object.assign(this.me, { x: mine.x, z: mine.z, yaw: mine.yaw, hp: mine.hp, brush: mine.brush, swing: 0, draw: 0, dash: 0, car: mine.car, charge: mine.charge });
        this.me.y = heightAt(this.world!, mine.x, mine.z);
        this.gfx.snapTo(mine.x, this.me.y, mine.z);
        for (const s of m.sites) this.siteChanged(s);
        this.syncPlayers(m.players);
        // Whoever was on the last level is not here: their calls end, and ours are announced afresh.
        this.peopleChanged();
        if (this.media) this.link?.send({ t: "media", cam: this.media.cam, mic: this.media.mic });
        this.syncFoes(m.enemies);
        this.syncDrops(m.drops);
        this.boss = null;
        this.syncBoss(m.boss);
        this.hud.title(this.world!.name);
        this.hud.setNet(m.online ? null : "Playing offline. Your progress will be saved here.");
        this.hud.showCallTools(m.online);
        this.closeTalk();
        // a new level: an offer to follow someone from the old one no longer points anywhere
        this.hud.follow(null);
        // and the room he has just come into knows of nobody watching anybody
        this.hud.watch.reset();
        this.sharer.watchers = 0;
        this.intro();
        return;
      }
      case "snap":
        this.syncPlayers(m.players);
        this.syncFoes(m.enemies);
        this.syncDrops(m.drops);
        this.syncBoss(m.boss);
        return;
      case "boss":
        return this.bossEvent(m.ev, m.x, m.z);
      case "join":
        // the friend he could have followed has come back to him: there is nowhere to follow them to
        if (m.player.id === this.followWho) this.hud.follow(null);
        this.syncPlayers([m.player], true);
        return;
      case "leave":
        this.hud.watch.forget(m.id);
        this.dropOther(m.id);
        this.peopleChanged();
        return;
      case "site":
        return this.siteChanged(m.site);
      case "zap":
        this.me.x = m.x;
        this.me.z = m.z;
        this.me.draw = 0;
        this.me.brush = [];
        this.gfx.flash = 1;
        this.gfx.snapTo(m.x, this.me.y, m.z);
        this.audio.play("zap");
        if (m.why === "fainted") this.hud.say("You fainted. The village fire brought you back.", false);
        return;
      case "hurt": {
        // a cut scene gives way to a fight too, and what it was leading to comes straight up
        if (this.cine) this.endCine(true);
        // A lesson gives way to a fight: it closes, the page it was holding comes up, and because he
        // did not get to finish it, it is told again the next time that kind of lock opens.
        if (this.lessons.active) {
          if (this.lessonSeen) localStorage.removeItem(this.lessonSeen);
          this.lessons.close();
        }
        // and nobody goes on watching a friend while something is biting them
        if (this.hud.watch.open) this.hud.watch.close();
        if (this.mini.active) {
          // something found him while he was busy: back to the room, sword out
          this.mini.close(false);
          this.hud.say("Something found you! Deal with it first.", false, story.spark);
        }
        this.me.hp = m.hp;
        this.hud.flash();
        this.gfx.jolt(0.9);
        this.audio.play("hurt");
        const d = Math.hypot(this.me.x - m.x, this.me.z - m.z) || 1;
        this.me.dash = 0.12;
        this.me.dashX = ((this.me.x - m.x) / d) * 0.7;
        this.me.dashZ = ((this.me.z - m.z) / d) * 0.7;
        return;
      }
      case "struck": {
        const y = heightAt(this.world!, m.x, m.z) + 0.8;
        this.fx.burst(m.x, y, m.z, m.dead ? 0xb9a6ff : 0xffffff, m.dead ? 26 : 9);
        if (m.dead) this.fx.ring(m.x, y - 0.8, m.z, 0xb9a6ff, 5);
        this.audio.play(m.dead ? "poof" : "hit");
        if (m.by === this.me.id) {
          // a hit should be felt: the world holds its breath for an instant, then jolts
          this.freeze = m.dead ? 0.09 : 0.055;
          this.gfx.jolt(m.dead ? 0.7 : 0.35);
        }
        return;
      }
      case "arrow": {
        if (m.by === this.me.id) {
          const mine = this.shots.find((s) => s.id === null);
          if (mine) mine.id = m.id;
          return;
        }
        this.addShot(m.id, m.x, m.z, m.yaw);
        return;
      }
      case "arrowEnd": {
        const s = this.shots.find((x) => x.id === m.id);
        if (s) {
          s.left = 0;
          if (m.hit) this.fx.burst(m.x, s.mesh.position.y, m.z, 0xfff1a0, 6, 3);
        }
        return;
      }
      case "swung": {
        const o = this.others.get(m.by);
        if (o) o.swing = 0.3;
        return;
      }
      case "say": {
        this.audio.play(m.good ? "right" : "wrong");
        this.hud.say(m.text, m.good, m.who);
        return;
      }
      case "page": {
        const site = this.sites.find((s) => s.def.key === m.key);
        if (site && this.world) {
          this.fx.ring(site.def.x, site.def.y, site.def.z, SUBJECT_HEX[site.def.subject]);
          this.fx.burst(site.def.x, site.def.y + 2, site.def.z, 0xffe08a, 40, 8);
        }
        // The story moves on with every new page on this level, whichever room it came from.
        const counts = this.world && m.first && m.key.startsWith(`r${this.world.realm}s`);
        const nth = counts ? this.pagesHere() + (this.profile?.pages[m.key] ? 0 : 1) : 0;
        const written = nth && this.world ? beatFor(story, this.world.realm, nth) : null;
        const beat = written ? this.tell(written) : null;
        let toldInScene = false;
        const show = () => {
          this.audio.play("page");
          const left = this.world ? this.world.pagesToLeave - Math.max(nth, this.pagesHere()) : 0;
          const mine = m.unlocked ? "A Warden has woken at the gate!" : counts && left > 0 ? `${left} more to reach the gate` : "";
          // one adventure: a lock a friend opened elsewhere on the level is his too, and he is told so
          const more = m.near ? mine : `A friend opened this one. It is yours too.${mine ? `  ${mine}` : ""}`;
          // The page Wren wrote about it is there to read if he wants it, and in the Atlas afterwards.
          // It is never made to stand between him and the next room (Felix, 2026-11-28: "avoid the
          // formalities that just lead to bordem and memorization").
          // from now on it is also in the Atlas, under Bento's lessons, whether he reads it today or not
          if (m.near && lesson && LessonHost.has(kind)) localStorage.setItem(seen, "1");
          const read = m.near && lesson && LessonHost.has(kind) ? {
            label: "Read Wren's page about it  ▸",
            pick: () => {
              localStorage.setItem(seen, "1");
              this.lessonSeen = "";
              this.audio.hush();
              this.lessons.open(kind, lesson, () => {});
            },
          } : null;
          this.hud.pageCard(m.page as PageInfo, m.first, m.coins, more, beat ? { who: story.spark, text: beat } : null, read);
          // said once: if the cut scene told it, the card only shows it
          if (beat && !toldInScene) this.audio.speak(beat);
        };
        // The first time a kind of lock opens, Bento says what the idea behind it is, and gives him a
        // turn of his own; the page comes after. Once for each kind: a lecture heard twice is a chore.
        const kind = site?.def.kind ?? "";
        const lesson = story.lessons?.[kind];
        const seen = `wesley.lesson.${this.profile?.id}.${kind}`;
        // Every lock he opens himself gets its cut scene first: the Hush lets go of the room, and the
        // story moves on a beat (Felix, 2026-11-28: "epic cut scene with each mission to push the
        // story line"). A lock a friend opened elsewhere, or one opened again, goes straight on.
        const go = () => {
          if (!m.first || !m.near || !site) return show();
          toldInScene = !!beat;
          this.startCine(site, (m.page as PageInfo).title, counts ? `Page ${nth} of ${this.world!.sites.length}` : (story.cine?.open ?? ""), beat ?? this.tell(story.cine?.lifts ?? ""), show);
        };
        // One thing on the screen at a time: a page that arrives during a talk, a cut scene, a lesson or
        // another page's card waits until that is over (a friend may open a lock while his is playing).
        if (this.hud.talking) this.pendingPage = go;
        else if (this.cine || this.lessons.active || this.hud.busy) this.pagesWaiting.push(go);
        else go();
        return;
      }
      case "pickup": {
        this.audio.play("coin");
        this.floatAt(m.kind === "coin" ? "+coin" : "+heart", m.x, m.z, m.kind === "coin" ? "#ffe08a" : "#ff8a8a");
        // the first coin he ever picks up: tell him what coins are for
        if (m.kind === "coin" && !(this.profile?.cars ?? []).length) this.once("garage", story.garage.hint);
        return;
      }
      case "profile":
        return this.setProfile(m.profile, this.world?.seed ?? 0);
      case "level": {
        this.gfx.flash = 0.7;
        this.gfx.jolt(0.8);
        this.fx.ring(this.me.x, this.me.y, this.me.z, 0xffe08a, 9);
        this.fx.burst(this.me.x, this.me.y + 1.5, this.me.z, 0xffe08a, 46, 9);
        this.audio.play("page");
        this.hud.title(`Level ${m.level}`);
        const gain = `A skill point! Tap the star to spend it.${m.level % 2 === 1 ? " And you gained a heart!" : ""}`;
        // a level may also win him a redraw: the world is drawn again, better, from where he stands
        const won = this.redrawFor(m.level);
        if (won > this.gfx.redraw) {
          this.setRedraw(won, true);
          this.hud.title(`${REDRAWS[won]!.name}!`);
          this.hud.say(`${REDRAWS[won]!.says} ${gain}`, true, story.spark);
        } else this.hud.say(gain, true, story.spark);
        return;
      }
      case "chat": {
        this.hud.chatLine(m.name, m.text);
        this.audio.play("talk");
        const o = this.others.get(m.from);
        if (o) {
          o.bubble = m.text.length > 42 ? `${m.text.slice(0, 40)}…` : m.text;
          o.bubbleFor = 5;
        }
        return;
      }
      case "rtc": {
        const o = this.others.get(m.from);
        void this.media?.onSignal(m.from, o?.view.name ?? "Friend", m.data as never);
        return;
      }
      case "ride": {
        this.me.car = m.car;
        this.me.rev = 0.4;
        this.dressGarage();
        if (m.why === "in") {
          this.audio.play("car");
          this.fx.ring(this.me.x, this.me.y, this.me.z, 0x9fd8ff, 4);
        } else if (m.why === "empty") this.spark(story.garage.empty, false);
        else if (m.why === "lock") this.spark(story.garage.lock, false);
        else if (m.why === "out") this.audio.play("flip");
        return;
      }
      case "bought": {
        const car = carOf(m.car)!;
        this.gfx.flash = 0.6;
        this.audio.play("page");
        this.hud.title(car.name);
        this.fx.burst(this.me.x, this.me.y + 1.5, this.me.z, car.body, 50, 9);
        this.closeTalk();
        this.spark(story.garage.bought, true);
        return;
      }
      case "show":
        return this.hud.watch.update(m.from, m.name, m.title, m.frame, m.caption);
      case "point":
        // a friend pointing at my game or lesson: it is drawn on the activity, where I am looking
        // A friend watching my game or lesson tapped it. I see where, under their name, and the tap
        // counts as if it were mine (Felix, 2026-11-28: "I cant tap to help him"): they can place a
        // picture on the film, pick a lane, add a row. They cannot press Next or Done for me.
        if (m.to === this.me.id && (this.mini.active || this.lessons.active)) {
          addPing(m.x, m.y, m.name);
          this.audio.play("talk");
          if (this.lessons.active) this.lessons.tapAt(m.x, m.y);
          else this.mini.tapAt(m.x, m.y);
        }
        return;
      case "watched":
        this.sharer.watchers = m.n;
        return;
      case "went": {
        if (!this.world) return;
        const where = realmName(this.world.seed, m.realm);
        this.hud.say(`${m.name} took the stairs to ${where}.`, true);
        this.followWho = m.id;
        this.hud.follow(`Go with ${m.name}  ▸`, () => this.link?.send({ t: "travel", realm: m.realm }));
        return;
      }
      case "learned": {
        const s = skillOf(m.id)!;
        this.gfx.flash = 0.6;
        this.audio.play("page");
        this.hud.title(s.name);
        this.fx.ring(this.me.x, this.me.y, this.me.z, s.tree === "skill" ? 0xffe08a : 0x9fd8ff, 8);
        this.fx.burst(this.me.x, this.me.y + 1.5, this.me.z, s.tree === "skill" ? 0xffe08a : 0x9fd8ff, 44, 9);
        return;
      }
      case "honk": {
        const o = this.others.get(m.by);
        if (o && Math.hypot(o.x - this.me.x, o.z - this.me.z) < 40) this.audio.play("honk");
        return;
      }
      case "rammed":
        this.fx.ring(m.x, this.me.y, m.z, 0xffffff, 3);
        return;
      case "full":
        this.hud.say("That level is full right now. Try again in a little while.", false);
        return;
      case "bye":
        return; // the connection closes next, and says why
    }
  }

  private setProfile(p: Profile, seed: number): void {
    this.profile = p;
    this.hero.setHue(p.hue);
    if (seed) keepProfile(p, seed);
    for (const s of this.sites) s.collected = !!p.pages[s.def.key];
    this.dressGarage();
    this.hud.setTrees(p);
    this.level?.setGateOpen(!!this.world && p.unlocked > this.world.realm);
  }

  private pagesHere(): number {
    if (!this.profile || !this.world) return 0;
    return Object.keys(this.profile.pages).filter((k) => k.startsWith(`r${this.world!.realm}s`)).length;
  }

  private siteChanged(v: SiteView): void {
    const s = this.sites[v.index];
    if (!s) return;
    const before = s.view;
    s.update(v);
    s.collected = !!this.profile?.pages[s.def.key];
    if (!before || before.spec !== v.spec) this.resolid();
    if (!before || v.solved) return;
    // each kind of progress has its own small sound
    const n = (x: SiteView): number => {
      const st = x.state as { lit?: number[]; done?: number[]; on?: number[]; broken?: number[] };
      return (st.lit?.length ?? 0) + (st.done?.length ?? 0) + (st.on?.length ?? 0);
    };
    if (v.spec.kind === "mirrors" && JSON.stringify(before.state) !== JSON.stringify(v.state)) this.audio.play("flip");
    else if (before.spec === v.spec || JSON.stringify(before.spec) === JSON.stringify(v.spec)) {
      if (n(v) > n(before)) this.audio.play("right");
      if ((v.state as StonesState).broken?.length > ((before.state as StonesState).broken?.length ?? 0)) this.gfx.jolt(0.5);
    }
  }

  // ---- other people, Murks, coins ----

  private peopleChanged(): void {
    this.media?.setPeople([...this.others.values()].map((o) => ({ id: o.view.id, name: o.view.name })));
  }

  private dropOther(id: string): void {
    const o = this.others.get(id);
    if (!o) return;
    disposeTree(o.hero.root);
    if (o.ride) disposeTree(o.ride.model.root);
    this.others.delete(id);
  }

  private syncPlayers(list: PlayerView[], partial = false): void {
    let changed = false;
    const seen = new Set<string>();
    for (const v of list) {
      if (v.id === this.me.id) {
        this.me.hp = v.hp;
        this.me.max = v.max;
        this.me.level = v.level;
        // (the first he hears of his own level, on coming in: the world is drawn as he has earned, with no ceremony)
        if (!this.redrawKnown) {
          this.redrawKnown = true;
          this.setRedraw(this.redrawFor(v.level), false);
        }
        this.me.brush = v.brush;
        this.me.charge = v.charge;
        if (this.me.car !== v.car) {
          this.me.car = v.car;
          this.dressGarage();
        }
        continue;
      }
      seen.add(v.id);
      let o = this.others.get(v.id);
      if (!o) {
        const hero = makeHero(v.hue);
        hero.setHue(v.hue);
        this.things.add(hero.root);
        o = { view: v, hero, x: v.x, z: v.z, yaw: v.yaw, swing: 0, bubble: "", bubbleFor: 0, face: null, ride: null };
        this.others.set(v.id, o);
        changed = true;
      } else if (o.view.name !== v.name || o.view.hue !== v.hue) {
        o.hero.setHue(v.hue);
        changed = true;
      }
      o.view = v;
      o.hero.setBrush(v.brush);
    }
    if (!partial) {
      for (const id of [...this.others.keys()]) {
        if (!seen.has(id)) {
          this.dropOther(id);
          changed = true;
        }
      }
    }
    if (changed) this.peopleChanged();
  }

  private syncFoes(list: EnemyView[]): void {
    for (const v of list) {
      let f = this.foes.get(v.id);
      if (!f) {
        const model = makeMurk(v.kind);
        this.things.add(model.root);
        f = { view: v, model, x: v.x, z: v.z, yaw: v.yaw };
        this.foes.set(v.id, f);
      }
      // a Murk that comes back appears at home, it does not slide there
      if (f.view.st === 5 && v.st !== 5) {
        f.x = v.x;
        f.z = v.z;
      }
      f.view = v;
    }
  }

  private syncDrops(list: DropView[]): void {
    const seen = new Set<number>();
    for (const d of list) {
      seen.add(d.id);
      if (this.drops.has(d.id)) continue;
      const mesh = d.kind === "coin"
        ? new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 14), new THREE.MeshStandardMaterial({ color: 0xffd24a, metalness: 0.7, roughness: 0.25, emissive: 0x6b4a00 }))
        : new THREE.Mesh(new THREE.OctahedronGeometry(0.34), new THREE.MeshStandardMaterial({ color: 0xf25a5a, emissive: 0x7a1010, roughness: 0.3 }));
      if (d.kind === "coin") mesh.rotation.x = Math.PI / 2;
      mesh.position.set(d.x, heightAt(this.world!, d.x, d.z) + 0.7, d.z);
      mesh.castShadow = true;
      this.things.add(mesh);
      this.drops.set(d.id, mesh);
    }
    for (const [id, mesh] of this.drops) {
      if (seen.has(id)) continue;
      disposeTree(mesh);
      this.drops.delete(id);
    }
  }

  private addShot(id: number | null, x: number, z: number, yaw: number): void {
    const mesh = makeArrow();
    mesh.rotation.y = yaw;
    this.things.add(mesh);
    this.shots.push({ id, mesh, x, z, dx: Math.sin(yaw), dz: Math.cos(yaw), left: ARROW_RANGE });
  }

  private syncBoss(v: BossView | null): void {
    if (!v) {
      if (this.boss) {
        for (const o of this.boss.model.orbs) disposeTree(o);
        disposeTree(this.boss.model.root);
        this.boss = null;
      }
      return;
    }
    if (!this.boss) {
      const model = makeWarden();
      this.things.add(model.root, ...model.orbs);
      this.boss = { view: v, model, x: v.x, z: v.z };
    }
    this.boss.view = v;
  }

  private bossEvent(ev: string, x: number, z: number): void {
    const w = this.world;
    if (!w) return;
    const y = heightAt(w, x, z);
    const told = chapterFor(story, w.realm).warden;
    // every line as this player hears it: with their own name in it
    const warden = {
      ...told, taunt: this.tell(told.taunt), fall: this.tell(told.fall), after: this.tell(told.after),
      ponder: { ask: this.tell(told.ponder.ask), choices: told.ponder.choices.map((c) => ({ say: c.say, reply: this.tell(c.reply) })) },
    };
    const mine = (this.profile?.unlocked ?? 0) <= w.realm;
    switch (ev) {
      case "wake":
        this.gfx.jolt(1.2);
        this.fx.ring(x, y, z, 0xb9a6ff, 9);
        this.fx.burst(x, y + 2, z, 0xb9a6ff, 40, 9);
        this.audio.play("poof");
        this.hud.title(warden.name);
        this.hud.say(warden.taunt, false, story.shadow);
        this.audio.speak(warden.taunt);
        return;
      case "windup":
        this.fx.ring(x, y, z, 0xff5a48, 4.2);
        this.audio.play("wrong");
        return;
      case "slam":
        this.gfx.jolt(1.3);
        this.fx.ring(x, y, z, 0xff5a48, 6);
        this.fx.burst(x, y + 0.5, z, 0xff8a7a, 24, 8);
        this.audio.play("hit");
        return;
      case "stun":
        this.gfx.flash = 0.6;
        this.fx.burst(x, y + 2, z, 0x7fd8ff, 34, 9);
        this.audio.play("right");
        this.hud.say("Its shield is down! Strike it now!", true, story.spark);
        return;
      case "hit":
        this.freeze = 0.08;
        this.gfx.jolt(0.6);
        this.fx.burst(x, y + 1.6, z, 0xffffff, 14, 7);
        this.audio.play("hit");
        return;
      case "wrong":
        this.gfx.jolt(0.4);
        return;
      case "shield":
        this.audio.play("flip");
        return;
      case "down": {
        this.freeze = 0.25;
        this.gfx.jolt(1.6);
        this.gfx.flash = 1;
        this.fx.ring(x, y, z, 0xffe08a, 14);
        this.fx.burst(x, y + 2, z, 0xffe08a, 70, 11);
        this.audio.play("page");
        if (!mine) return;
        // the voice in the fog, then the spark: the plot turns here
        const lines: Array<[string, string, number]> = [[story.shadow, warden.fall, 0.72], [story.spark, warden.after, 0.08]];
        let i = 0;
        // then the keeper's question. Every answer is a real one, and he takes each seriously.
        const ponder = () => {
          this.audio.speak(warden.ponder.ask);
          this.hud.dialog(story.keeper, "A question with no wrong answer", 0.12, warden.ponder.ask, warden.ponder.choices.map((c) => ({
            label: c.say,
            pick: () => {
              this.audio.speak(c.reply);
              this.hud.dialog(story.keeper, "A question with no wrong answer", 0.12, c.reply, [{ label: "To the stairs!", next: true, pick: () => this.closeTalk() }]);
            },
          })));
        };
        const show = () => {
          this.audio.speak(lines[i]![1]);
          this.hud.dialog(lines[i]![0], warden.title, lines[i]![2], lines[i]![1], [{
            label: "Next", next: true,
            pick: () => (++i < lines.length ? show() : ponder()),
          }]);
        };
        setTimeout(show, 1400);
        return;
      }
    }
  }

  private floatAt(text: string, x: number, z: number, color: string): void {
    if (!this.world) return;
    const at = this.gfx.toScreen(x, heightAt(this.world, x, z) + 1.6, z);
    this.hud.floater(text, at.x, at.y, color);
  }

  // ---- talking ----

  /** The first time he reaches a level, the fire tells that chapter's opening. */
  private intro(): void {
    const p = this.profile!;
    const w = this.world!;
    const seen = `wesley.arrived.${p.id}.${w.realm}`;
    if (this.pagesHere() > 0 || localStorage.getItem(seen)) return;
    const chapter = chapterFor(story, w.realm);
    let lines = chapter.arrive.map((l) => this.tell(l));
    // The level's film, if it has one, comes first, with one of the arriving lines told over it; the
    // rest are said by the fire afterwards. With no connection the film is skipped and nothing is lost.
    const film = this.link?.online ? chapter.film : undefined;
    const over = film ? lines[film.over] : undefined;
    if (film && over) lines = lines.filter((_, k) => k !== film.over);
    if (w.realm === 0) {
      lines.push(this.input.touch
        ? "Tap the sword to swing. Hold the bow to aim and let go to shoot. The arrow button beside it dashes. Open five locks and the last hall is yours."
        : "Space swings your sword. Hold K to aim your bow and let go to shoot. Shift dashes. Open five locks and the last hall is yours.");
    }
    let i = 0;
    const show = () => {
      this.audio.speak(lines[i]!);
      this.hud.dialog(story.keeper, chapter.title, 0.12, lines[i]!, [{
        label: i < lines.length - 1 ? "Next" : "Let's go!", next: true,
        pick: () => {
          this.audio.play("talk");
          if (++i < lines.length) return show();
          localStorage.setItem(seen, "1");
          this.audio.hush();
          this.hud.closeDialog();
        },
      }]);
    };
    if (film && over) this.film.play(film.name, story.keeper, over, show);
    else show();
  }

  // ---- the cut scene when a lock opens ----

  private startCine(site: SitePlace, title: string, kicker: string, line: string, done: () => void): void {
    const $ = (id: string) => document.getElementById(id)!;
    this.cine = { t: 0, x: site.def.x, z: site.def.z, y: site.def.y, hex: SUBJECT_HEX[site.def.subject], waves: 0, done };
    $("cine-kicker").textContent = kicker;
    $("cine-title").textContent = title;
    $("cine-who").textContent = story.spark;
    $("cine-text").textContent = line;
    $("cine").hidden = false;
    document.body.classList.add("cine");
    this.audio.hush();
    this.audio.play("page");
    this.audio.speak(line);
  }

  /** `now`: end it even if it has only just begun (a fight has started) */
  private endCine(now = false): void {
    const c = this.cine;
    // otherwise not before the bars have closed and the title has been read
    if (!c || (!now && c.t < 1.1)) return;
    this.cine = null;
    document.getElementById("cine")!.hidden = true;
    document.body.classList.remove("cine");
    this.audio.hush();
    c.done();
  }

  /** returns true when the key was the cut scene's */
  private cineKey(k: string): boolean {
    if (!this.cine) return false;
    if (k === "Enter" || k === " " || k === "e" || k === "Escape") this.endCine();
    return true;
  }

  /** A line of the story as this player hears it. */
  private tell(text: string): string {
    return lineFor(story, text, this.profile?.name ?? "");
  }

  /** The spark says something, out loud. */
  private spark(text: string, good: boolean): void {
    const line = this.tell(text);
    this.hud.say(line, good, story.spark);
    this.audio.speak(line);
  }

  /** Something she says only the first time. */
  private once(what: string, text: string): void {
    const key = `wesley.said.${this.profile?.id}.${what}`;
    if (this.hud.talking || this.mini.active || localStorage.getItem(key)) return;
    localStorage.setItem(key, "1");
    this.spark(text, true);
  }

  /** Who is waiting at this level's race: one of his crew, a different one each time the lock changes. */
  private rivalFor(spec: RaceSpec): { name: string; car: CarDef } {
    const crew = crewFor(story, this.profile?.name ?? "");
    const n = spec.jumps.reduce((a, j) => a + j.gap * 7 + j.ramps[0]!, (this.world?.realm ?? 0) * 3);
    return { name: crew[n % crew.length]!, car: CARS[n % 3]! };
  }

  private toggleCar(): void {
    const p = this.profile;
    if (!p || this.hud.busy || this.mini.active) return;
    if (this.me.car) return void this.link?.send({ t: "ride", car: "" });
    const car = carOf(p.car) ?? carOf(p.cars?.[0]);
    if (car) this.link?.send({ t: "ride", car: car.id });
  }

  private garageTalk(): void {
    const p = this.profile!;
    const coins = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "coin" : "coins"}`;
    this.audio.speak(story.garage.keeper);
    this.hud.dialog(story.keeper, `The garage · you have ${coins(p.coins)}`, 0.12, story.garage.keeper, [
      ...CARS.map((car) => (p.cars ?? []).includes(car.id)
        ? { label: `Drive the ${car.name}`, pick: () => { this.closeTalk(); this.link?.send({ t: "ride", car: car.id }); } }
        : { label: `${car.name} · ${coins(car.price)} · ${car.blurb}`, pick: () => { this.audio.play("talk"); this.link?.send({ t: "buy", car: car.id }); } }),
      { label: "Not now", quiet: true, pick: () => this.closeTalk() },
    ]);
  }

  private keeperTalk(): void {
    const w = this.world!;
    const left = w.pagesToLeave - this.pagesHere();
    const text = left > 0
      ? `${left} more ${left === 1 ? "page" : "pages"} and the Warden will come out to stop you. Follow the red needle to the next lock. And remember: when something blocks your way, do not get angry at it. Get curious about it.`
      : (this.profile?.unlocked ?? 0) > w.realm
        ? "The stairs are open. Go down whenever you like. I will be at the next fire before you. Lens grinders travel light."
        : "The Warden is waiting in the last hall. Its shield is a question. Find the answer that fits and the shield falls.";
    this.hud.dialog(story.keeper, "A lens grinder, keeping the fire", 0.12, text, [{ label: `Thanks, ${story.keeper}`, next: true, pick: () => this.hud.closeDialog() }]);
  }

  private gateTalk(): void {
    const w = this.world!;
    const p = this.profile!;
    const choices = [];
    for (let r = 0; r <= p.unlocked; r++) {
      if (r === w.realm) continue;
      choices.push({ label: `${r > w.realm ? "Down" : "Up"} to ${realmName(w.seed, r)}`, pick: () => { this.hud.closeDialog(); this.gfx.flash = 1; this.link?.send({ t: "travel", realm: r }); } });
    }
    choices.push({ label: "Stay here", next: true, pick: () => this.hud.closeDialog() });
    this.hud.dialog("The Stairs", w.name, 0.5, choices.length > 1 ? "Where to, Mapkeeper?" : "", choices);
  }

  /** Talking to an Echo: who they are, and what they need walked back into order. */
  private startTalk(site: SitePlace): void {
    const e = (site.view!.spec as EchoSpec).echo;
    const lines = [...e.intro, e.memory.ask];
    let i = 0;
    this.audio.play("talk");
    const show = () => {
      this.audio.speak(lines[i]!);
      this.hud.dialog(e.who, e.where, e.hue, lines[i]!, [{
        label: i < lines.length - 1 ? "Next" : "I will help", next: true,
        pick: () => {
          this.audio.play("talk");
          if (++i < lines.length) return show();
          this.closeTalk();
          this.openMini(site);
        },
      }]);
    };
    show();
  }

  /** Step into a lock that is a game of its own. What comes out goes to the room, which decides. */
  private openMini(site: SitePlace): void {
    const spec = site.view?.spec;
    if (!spec || this.mini.active) return;
    const send = (result: unknown) => this.link?.send({ t: "mini", site: site.def.index, result });
    this.audio.play("flip");
    if (spec.kind === "race") {
      const p = this.profile;
      const mine = p && (p.cars ?? []).includes(p.car) ? carOf(p.car) : null;
      this.mini.open("The Lantern Run", (ctx) => raceGame(ctx, spec as RaceSpec, { car: mine, rival: this.rivalFor(spec as RaceSpec) }), send);
    }
    else if (spec.kind === "mixing") this.mini.open("The Paint Bench", (ctx) => paintGame(ctx, spec as MixingSpec), send);
    else if (spec.kind === "echo") this.mini.open((spec as EchoSpec).echo.who, (ctx) => memoryGame(ctx, spec as EchoSpec), send);
  }

  private closeTalk(): void {
    this.audio.hush();
    this.hud.closeDialog();
    const show = this.pendingPage;
    this.pendingPage = null;
    show?.();
  }

  private openAtlas(): void {
    if (!this.world || !this.profile) return;
    if (this.hud.atlasOpen) return this.hud.closeAtlas();
    const perRealm = new Map<number, number>();
    for (const k of Object.keys(this.profile.pages)) {
      const r = /^r(\d+)s/.exec(k);
      if (r) perRealm.set(Number(r[1]), (perRealm.get(Number(r[1])) ?? 0) + 1);
    }
    this.hud.setLessons(Object.entries(story.lessons ?? {}).filter(([kind]) => localStorage.getItem(`wesley.lesson.${this.profile!.id}.${kind}`)).map(([kind, l]) => ({ kind, title: l.title })));
        this.hud.openAtlas(this.world, this.profile, this.me, [...this.others.values()].map((o) => ({ x: o.x, z: o.z, hue: o.view.hue })), storySoFar(story, perRealm).map((b) => ({ ...b, text: this.tell(b.text) })));
  }

  // ---- the player's own body ----

  /** Where to go next: the first lock on the road he has not opened; after those, the nearest room left. */
  private nearestBlank(): SiteDef | null {
    let best: SiteDef | null = null;
    let score = Infinity;
    for (const s of this.sites) {
      if (s.collected) continue;
      const k = s.def.main ? s.def.order : 100 + Math.hypot(s.def.x - this.me.x, s.def.z - this.me.z);
      if (k < score) {
        score = k;
        best = s.def;
      }
    }
    return best;
  }

  /** Is a door shut for him? It opens when its room's mechanism is solved, and stays open for anyone who has that page. */
  private shut(site: number): boolean {
    const s = this.sites[site];
    return !!s && !s.collected && !s.view?.solved;
  }

  /** What an arrow let go now would most likely be meant for. */
  private aimTarget(): { x: number; z: number } | null {
    const me = this.me;
    let best: { x: number; z: number } | null = null;
    let score = 0.75;
    const consider = (x: number, z: number, range: number) => {
      const dx = x - me.x;
      const dz = z - me.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.5) return;
      let off = Math.abs(((Math.atan2(dx, dz) - me.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      off += d * 0.008;
      if (off < score) {
        score = off;
        best = { x, z };
      }
    };
    for (const f of this.foes.values()) if (f.view.st !== 5) consider(f.x, f.z, 26);
    const b = this.boss?.view;
    if (b && b.st !== 5) {
      if (b.shield) b.orbs.forEach((o) => !o.out && consider(o.x, o.z, 30));
      else consider(b.x, b.z, 30);
    }
    const site = this.world ? siteAt(this.world, me.x, me.z, 3) : null;
    const place = site ? this.sites[site.index] : null;
    const v = place?.view;
    if (place && v && !v.solved) {
      if (v.spec.kind === "targets") {
        const spec = v.spec as OrderSpec;
        const st = v.state as OrderState;
        const n = spec.shown.length;
        for (let i = 0; i < n; i++) {
          if (st.done.includes(i)) continue;
          const p = targetPos(i, n);
          consider(place.def.x + p.x, place.def.z + p.z, 30);
        }
      } else if (v.spec.kind === "mirrors") {
        const spec = v.spec as MirrorsSpec;
        for (const m of spec.mirrors) consider(place.def.x + m.x, place.def.z + m.z, 30);
      }
    }
    return best;
  }

  private control(dt: number, paused: boolean): void {
    const me = this.me;
    const w = this.world!;
    const inp = this.input;
    me.swing = Math.max(0, me.swing - dt);
    me.dashCd = Math.max(0, me.dashCd - dt);
    // The stick speaks in screen directions; the camera looks across the world at an angle.
    const sx = paused ? 0 : inp.moveX;
    const sy = paused ? 0 : -inp.moveZ;
    const mx = sx * SCREEN_RIGHT.x + sy * SCREEN_UP.x;
    const mz = sx * SCREEN_RIGHT.z + sy * SCREEN_UP.z;
    const pushing = Math.hypot(mx, mz);
    let wantYaw = pushing > 0.12 ? Math.atan2(mx, mz) : me.yaw;
    // In a car there is no sword and no bow: the sword button is the horn, and the car itself is the weapon.
    const car = carOf(me.car);
    if (car) {
      inp.take("bowUp");
      inp.take("dash");
      me.draw = 0;
      me.fire = false;
      if (inp.take("swing") && !paused) {
        this.audio.play("honk");
        this.link?.send({ t: "honk" });
      }
      // it pulls away quickly, the way an electric car does
      me.rev += ((pushing > 0.12 ? 1 : 0.4) - me.rev) * Math.min(1, dt * 5);
    }

    // the bow: hold to aim, let go to shoot
    const bowUp = inp.take("bowUp");
    if (!paused && !car && inp.bowHeld && me.swing <= 0) me.draw += dt;
    if (bowUp && me.draw > 0) me.fire = true;
    if (me.fire && !inp.bowHeld) me.draw += dt;
    if (!inp.bowHeld && !me.fire) me.draw = 0;
    const drawing = me.draw > 0;
    const target = drawing ? this.aimTarget() : null;
    if (target) wantYaw = Math.atan2(target.x - me.x, target.z - me.z);
    me.shotCd = Math.max(0, me.shotCd - dt);
    if (me.fire && me.draw >= 0.22 && me.shotCd <= 0) {
      me.shotCd = SHOT_GAP + 0.06; // the room refuses arrows closer together than SHOT_GAP
      if (target) me.yaw = wantYaw;
      this.link?.send({ t: "move", x: me.x, z: me.z, yaw: me.yaw, anim: Anim.draw });
      this.link?.send({ t: "shoot", x: me.x, z: me.z, yaw: me.yaw });
      const n = this.profile ? volleyOf(this.profile) : 1;
      for (let k = 0; k < n; k++) this.addShot(null, me.x, me.z, me.yaw + (k - (n - 1) / 2) * 0.2);
      this.audio.play("bow");
      me.fire = false;
      me.draw = 0;
    }

    if (!paused && inp.take("swing") && me.swing <= 0 && !drawing) {
      // turn to the nearest Murk if one is close: a child's thumb is not a mouse
      let near: Foe | null = null;
      let nd = 4.2;
      for (const f of this.foes.values()) {
        const d = Math.hypot(f.x - me.x, f.z - me.z);
        if (f.view.st !== 5 && d < nd) {
          nd = d;
          near = f;
        }
      }
      if (near) me.yaw = wantYaw = Math.atan2(near.x - me.x, near.z - me.z);
      me.swing = 0.3;
      this.link?.send({ t: "move", x: me.x, z: me.z, yaw: me.yaw, anim: Anim.swing });
      this.link?.send({ t: "swing", x: me.x, z: me.z, yaw: me.yaw });
      this.fx.slash(me.x, me.y, me.z, me.yaw, me.brush.length ? 0xffffff : 0xffffff);
      this.audio.play("swing");
    }
    if (!paused && inp.take("dash") && me.dashCd <= 0 && !drawing) {
      me.dash = 0.28;
      me.dashCd = 0.85;
      const dx = pushing > 0.12 ? mx / pushing : Math.sin(me.yaw);
      const dz = pushing > 0.12 ? mz / pushing : Math.cos(me.yaw);
      me.dashX = dx;
      me.dashZ = dz;
    }
    if (!paused && inp.take("act")) this.act?.();
    if (paused) inp.clear();

    const wet = me.y < 0.05;
    let vx = 0;
    let vz = 0;
    if (me.dash > 0) {
      me.dash -= dt;
      vx = me.dashX * 16;
      vz = me.dashZ * 16;
    } else if (pushing > 0.12) {
      const speed = 6.8 * (car ? car.speed * me.rev : 1) * (drawing ? 0.3 : 1) * (me.swing > 0 ? 0.5 : 1) * (wet ? 0.62 : 1);
      vx = mx * speed;
      vz = mz * speed;
    }
    me.yaw = lerpAngle(me.yaw, wantYaw, dt * (car ? 9 : 16));
    let p = moveOnWorld(w, me.x, me.z, vx * dt, vz * dt, car ? 0.8 : 0.45);
    for (const s of this.solid) {
      const ox = p.x - s.x;
      const oz = p.z - s.z;
      const min = s.r + 0.45;
      const d2 = ox * ox + oz * oz;
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        p = { x: s.x + (ox / d) * min, z: s.z + (oz / d) * min };
      }
    }
    // a shut door is a wall across its corridor
    for (const d of w.doors) {
      if (!this.shut(d.site)) continue;
      const across = d.along === "x" ? p.z - d.z : p.x - d.x;
      const along = d.along === "x" ? p.x - d.x : p.z - d.z;
      const was = d.along === "x" ? me.x - d.x : me.z - d.z;
      if (Math.abs(across) < 5 && (Math.abs(along) < 0.9 || Math.sign(along) !== Math.sign(was || along))) {
        const keep = (Math.sign(was) || 1) * 0.9;
        if (d.along === "x") p = { x: d.x + keep, z: p.z };
        else p = { x: p.x, z: d.z + keep };
      }
    }
    me.moving += ((Math.hypot(p.x - me.x, p.z - me.z) > 0.002 ? 1 : 0) - me.moving) * Math.min(1, dt * 12);
    me.x = p.x;
    me.z = p.z;
    const ground = Math.max(heightAt(w, me.x, me.z), -0.35);
    me.y += (ground - me.y) * Math.min(1, dt * 18);
    me.anim = drawing ? Anim.draw : me.swing > 0 ? Anim.swing : me.dash > 0.05 ? Anim.roll : me.moving > 0.4 ? Anim.run : Anim.idle;

    this.moveIn -= dt;
    if (this.moveIn <= 0) {
      this.moveIn = 0.075;
      this.link?.send({ t: "move", x: Math.round(me.x * 100) / 100, z: Math.round(me.z * 100) / 100, yaw: Math.round(me.yaw * 100) / 100, anim: me.anim });
    }

    // his car, when he is in it: he is inside, so only the car is drawn
    for (const [id, m] of this.rides) m.root.visible = id === me.car;
    this.hero.root.visible = !car;
    if (car) {
      let ride = this.rides.get(car.id);
      if (!ride) {
        ride = makeCar(car);
        this.rides.set(car.id, ride);
        this.gfx.scene.add(ride.root);
      }
      ride.root.position.set(me.x, me.y, me.z);
      ride.root.rotation.y = me.yaw;
      ride.pose(this.t, me.moving);
    }
    this.hero.root.position.set(me.x, me.y, me.z);
    this.hero.root.rotation.y = me.yaw;
    this.hero.setBrush(me.brush);
    const action = me.anim === Anim.swing ? 1 - me.swing / 0.3 : me.anim === Anim.draw ? me.draw / 0.3 : me.anim === Anim.roll ? 1 - me.dash / 0.28 : 0;
    this.hero.pose(me.anim, this.t, me.moving, action);

    // the aiming line
    const holder = this.aim.parent!;
    this.aim.visible = drawing;
    if (drawing) {
      const len = target ? Math.hypot(target.x - me.x, target.z - me.z) : 16;
      holder.position.set(me.x, me.y + 0.25, me.z);
      holder.rotation.y = me.yaw;
      this.aim.scale.set(1, len, 1);
      this.aim.position.z = len / 2;
      (this.aim.material as THREE.MeshBasicMaterial).color.setHex(target ? 0xfff1a0 : 0xffffff);
    }
  }

  private context(): void {
    const me = this.me;
    const w = this.world!;
    this.act = null;
    let label: string | null = null;
    const site = siteAt(w, me.x, me.z, 2);
    const place = site ? this.sites[site.index] : null;
    const v = place?.view;
    // a lock that is a game of its own: walk up to it and step in (once the room is quiet)
    const here = this.sites.find((s) => inLockRoom(s.def, me.x, me.z));
    const hv = here?.view;
    const quiet = here ? ![...this.foes.values()].some((f) => f.view.st !== 5 && inLockRoom(here.def, f.x, f.z)) : false;
    const nearTo = (dx: number, dz: number, r: number) => !!here && Math.hypot(here.def.x + dx - me.x, here.def.z + dz - me.z) < r;
    if (here && hv && !hv.solved && quiet && hv.spec.kind === "echo" && nearTo(ECHO.x, ECHO.z + 2, 5.2)) {
      label = `Help ${(hv.spec as EchoSpec).echo.who.split(",")[0]} remember`;
      this.act = () => this.startTalk(here);
    } else if (here && hv && !hv.solved && quiet && hv.spec.kind === "mixing" && nearTo(0, 3, 4.6)) {
      label = "Mix paint for the statue";
      this.act = () => this.openMini(here);
    } else if (here && hv && !hv.solved && quiet && hv.spec.kind === "race" && nearTo(0, 3, 4.6)) {
      label = `Race ${this.rivalFor(hv.spec as RaceSpec).name}!`;
      this.act = () => this.openMini(here);
    } else if (Math.hypot(w.spawn.x + 3.2 - me.x, w.spawn.z - 1.5 - me.z) < 3.4) {
      label = `Talk to ${story.keeper}`;
      this.act = () => this.keeperTalk();
    } else if (Math.hypot(w.spawn.x + GARAGE.door.x - me.x, w.spawn.z + GARAGE.door.z - me.z) < GARAGE.reach) {
      label = "Open the garage";
      this.act = () => this.garageTalk();
    } else if (Math.hypot(w.gate.x - me.x, w.gate.z - me.z) < 3.6) {
      const open = (this.profile?.unlocked ?? 0) > 0;
      const here = this.pagesHere();
      label = open ? "Take the stairs" : "The stairs are shut";
      this.act = open
        ? () => this.gateTalk()
        : () => this.hud.say(here >= w.pagesToLeave ? "The Warden will not let you through. Find the orb that answers its shield." : `The stairs are guarded. Bring ${w.pagesToLeave} pages and the Warden will come out to stop you. You have ${here}.`, false);
    }
    this.hud.setAction(this.hud.busy || this.mini.active ? null : label);
    // someone from his crew is waiting at the race: say so the first time he walks in on it
    if (here && hv && !hv.solved && hv.spec.kind === "race") this.once(`rival.${w.realm}`, story.garage.rival);
    const mine = carOf(this.profile?.car) ?? carOf(this.profile?.cars?.[0]);
    this.hud.setCar(mine && (this.profile?.cars ?? []).length ? { name: mine.name, charge: me.charge, driving: !!me.car } : null);

    // the banner: what this room is asking. While anything in it lives, its lock sleeps, and that is said
    // plainly, with every one of them marked, so he is never left wondering why nothing happens.
    const room = this.sites.find((s) => inLockRoom(s.def, me.x, me.z));
    const alive = room && room.view && !room.view.solved
      ? [...this.foes.values()].filter((f) => f.view.st !== 5 && inLockRoom(room.def, f.x, f.z))
      : [];
    this.sleepers = alive.length ? { site: room!, foes: alive } : null;
    if (this.sleepers) {
      this.hud.setBanner(`The lock sleeps while anything in this room is alive.  ${alive.length} left`);
    } else if (place && v) {
      this.hud.setBanner(v.solved ? (place.collected ? "This place remembers. Come back later for something new." : null) : banner(v.spec, v.state));
    } else this.hud.setBanner(null);
  }

  // ---- one frame ----

  private frame(now: number): void {
    const real = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    // hit-stop: for a few hundredths of a second after a hit lands, time nearly stands still
    this.freeze = Math.max(0, this.freeze - real);
    const dt = this.freeze > 0 ? real * 0.06 : real;
    this.t += dt;
    const t = this.t;
    this.input.update();
    // A room in this browser only speaks when ticked, so tick before anything waits on it.
    this.link?.tick(real);
    if (!this.world || !this.profile) {
      this.gfx.render(t, real);
      return;
    }
    const w = this.world;
    this.control(dt, this.hud.busy || this.mini.active || this.lessons.active || !!this.cine || this.film.active);
    this.context();

    const k = 1 - Math.exp(-dt * 12);
    for (const o of this.others.values()) {
      const dist = Math.hypot(o.view.x - o.x, o.view.z - o.z);
      if (dist > 15) {
        o.x = o.view.x;
        o.z = o.view.z;
      }
      o.x += (o.view.x - o.x) * k;
      o.z += (o.view.z - o.z) * k;
      o.yaw = lerpAngle(o.yaw, o.view.yaw, dt * 12);
      o.swing = Math.max(0, o.swing - dt);
      o.hero.root.position.set(o.x, Math.max(heightAt(w, o.x, o.z), -0.35), o.z);
      o.hero.root.rotation.y = o.yaw;
      const anim = o.swing > 0 ? Anim.swing : o.view.anim === Anim.swing ? Anim.idle : o.view.anim;
      o.hero.pose(anim, t + o.x, dist > 0.04 ? 1 : 0, anim === Anim.swing ? 1 - o.swing / 0.3 : 0.8);
      const oy = o.hero.root.position.y;
      // a friend in a car is drawn as the car
      if ((o.ride?.id ?? "") !== o.view.car) {
        if (o.ride) disposeTree(o.ride.model.root);
        const def = carOf(o.view.car);
        o.ride = def ? { id: def.id, model: makeCar(def) } : null;
        if (o.ride) this.things.add(o.ride.model.root);
      }
      o.hero.root.visible = !o.ride;
      if (o.ride) {
        o.ride.model.root.position.set(o.x, oy, o.z);
        o.ride.model.root.rotation.y = o.yaw;
        o.ride.model.pose(t, dist > 0.04 ? 1 : 0);
      }
      this.gfx.label(o.view.name, o.x, oy + 2.5, o.z, { size: 0.55, color: "#ffe2b0" });
      if (o.bubble && (o.bubbleFor -= dt) > 0) this.gfx.label(o.bubble, o.x, oy + 3.4, o.z, { size: 0.6, color: "#fff", bg: "rgba(8,12,24,0.88)" });
      // a friend's camera rides above their head
      const video = this.media?.videoOf(o.view.id) ?? null;
      if (video && !o.face) {
        const tex = new THREE.VideoTexture(video);
        tex.colorSpace = THREE.SRGBColorSpace;
        o.face = new THREE.Mesh(new THREE.CircleGeometry(0.62, 28), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
        o.face.position.y = 3.3;
        o.hero.root.add(o.face);
      } else if (!video && o.face) {
        disposeTree(o.face);
        o.face = null;
      }
      if (o.face) o.face.quaternion.copy(o.hero.root.quaternion).invert().multiply(this.gfx.camera.quaternion);
      this.media?.setDistance(o.view.id, Math.hypot(o.x - this.me.x, o.z - this.me.z));
    }
    for (const f of this.foes.values()) {
      f.x += (f.view.x - f.x) * k;
      f.z += (f.view.z - f.z) * k;
      f.yaw = lerpAngle(f.yaw, f.view.yaw, dt * 10);
      f.model.root.position.set(f.x, heightAt(w, f.x, f.z), f.z);
      f.model.root.rotation.y = f.yaw;
      f.model.pose(f.view.st, t + f.view.id, dt);
    }
    const boss = this.boss;
    if (boss) {
      const v = boss.view;
      boss.x += (v.x - boss.x) * k;
      boss.z += (v.z - boss.z) * k;
      const by = heightAt(w, boss.x, boss.z);
      boss.model.root.position.set(boss.x, by, boss.z);
      boss.model.root.rotation.y = v.yaw;
      boss.model.pose(v.st, v.shield, t, dt);
      boss.model.orbs.forEach((orb, i) => {
        const o = v.orbs[i];
        orb.visible = !!o && v.shield && v.st !== 5;
        if (!o) return;
        orb.position.set(o.x, by + 1.5 + Math.sin(t * 3 + i) * 0.2, o.z);
        const m = orb.material as THREE.MeshStandardMaterial;
        m.emissiveIntensity = o.out ? 0.05 : 1.6;
        m.color.setHex(o.out ? 0x3a3a44 : 0xffd27a);
        if (orb.visible) this.gfx.label(o.label, o.x, by + 2.9, o.z, { size: 0.85, color: "#fff", bg: "rgba(20,26,48,0.92)", alpha: o.out ? 0.3 : 1 });
      });
      if (v.st !== 5) {
        if (v.shield) this.gfx.label(v.claim, boss.x, by + 6.4, boss.z, { size: 1.05, color: "#ffe2b0", bg: "rgba(8,12,24,0.9)" });
        this.gfx.glow({ x: boss.x, y: by + 3, z: boss.z, color: v.shield ? 0x7fd8ff : 0xffe08a, power: 7, reach: 18 });
      }
      const warden = chapterFor(story, w.realm).warden;
      this.hud.setBoss(v.st === 5 ? null : { name: warden.name, title: warden.title, hp: v.hp, max: v.max });
    } else this.hud.setBoss(null);
    this.audio.track(boss && boss.view.st !== 5 ? "warden" : "explore");
    for (const mesh of this.drops.values()) {
      mesh.rotation.z += dt * 3;
      mesh.rotation.y += dt * 2;
    }
    for (const s of this.shots) {
      const step = ARROW_SPEED * dt;
      s.x += s.dx * step;
      s.z += s.dz * step;
      s.left -= step;
      s.mesh.position.set(s.x, heightAt(w, s.x, s.z) + 1.15, s.z);
      if (s.left <= 0) disposeTree(s.mesh);
    }
    this.shots = this.shots.filter((s) => s.left > 0);
    for (const s of this.sites) s.tick(t, dt, Math.hypot(s.def.x - this.me.x, s.def.z - this.me.z), this.gfx);
    this.fx.tick(dt);
    this.level?.tick(t);
    this.level?.doors.forEach((d, i) => (d.visible = this.shut(w.doors[i]!.site)));
    this.keeper?.tick(t, true);
    this.audio.music(dt);

    // In a site the camera pulls back and frames the whole puzzle, not just the player.
    const here = siteAt(w, this.me.x, this.me.z, 1);
    const inSite = !!here;
    const tall = innerHeight > innerWidth;
    let cx = here ? this.me.x + (here.x - this.me.x) * 0.6 : this.me.x;
    let cz = here ? this.me.z + (here.z - this.me.z) * 0.6 : this.me.z;
    let span = inSite ? 30 : 18;
    // a Warden fight is framed like a puzzle: both of them on screen
    const foe = this.boss && this.boss.view.st !== 5 ? this.boss : null;
    const far = foe ? Math.hypot(foe.x - this.me.x, foe.z - this.me.z) : 99;
    if (foe && far < 40) {
      cx = this.me.x + (foe.x - this.me.x) * 0.5;
      cz = this.me.z + (foe.z - this.me.z) * 0.5;
      span = Math.max(24, Math.min(40, far * 1.25 + 12));
    }
    const cine = this.cine;
    if (cine) {
      // The camera leaves him and rises over the room that has just been won back; rings of its color
      // roll out from the lock, one after another, and the mist goes with them.
      cine.t += real;
      const k = Math.min(1, cine.t / 2.6);
      const ease = k * k * (3 - 2 * k);
      cx += (cine.x - cx) * ease;
      cz += (cine.z - cz) * ease;
      span = span + (46 - span) * ease;
      if (cine.waves < 4 && cine.t > 0.35 + cine.waves * 0.75) {
        this.fx.ring(cine.x, cine.y, cine.z, cine.hex, 12 + cine.waves * 9);
        this.fx.burst(cine.x, cine.y + 2 + cine.waves, cine.z, cine.waves % 2 ? 0xffe08a : cine.hex, 26, 9);
        if (cine.waves === 0) this.gfx.jolt(0.8);
        cine.waves++;
      }
      // it waits for him to go on, but not for ever
      if (cine.t > 45) this.endCine(true);
    }
    this.gfx.look(cx, this.me.y + 1, cz, span * (tall ? 1.3 : 1), real);
    if (this.level) {
      const buf = this.gfx.renderer.getDrawingBufferSize(new THREE.Vector2());
      const at = new THREE.Vector3(this.me.x, this.me.y + 1, this.me.z);
      this.level.hole.depth.value = -at.clone().applyMatrix4(this.gfx.camera.matrixWorldInverse).z;
      at.project(this.gfx.camera);
      this.level.hole.at.set((at.x * 0.5 + 0.5) * buf.x, (at.y * 0.5 + 0.5) * buf.y);
      this.level.hole.radius.value = buf.y * 0.13;
    }

    const lantern = lanternOf(this.profile);
    // light: his lantern, the camp fire, the nearest braziers. And where the Hush has been pushed back.
    const flick = 1 + Math.sin(t * 13) * 0.05 + Math.sin(t * 7.3) * 0.04;
    const fire = new THREE.Color().setRGB(...w.palette.flame, THREE.SRGBColorSpace).getHex();
    this.gfx.glow({ x: this.me.x, y: this.me.y + 2.4, z: this.me.z, color: 0xffb060, power: 9 * flick * (lantern > 1 ? 1.25 : 1), reach: 22 * lantern });
    this.gfx.glow({ x: w.spawn.x, y: w.spawn.y + 1.6, z: w.spawn.z, color: fire, power: 9 * flick, reach: 26 });
    for (const f of this.level?.flames ?? []) {
      if (Math.abs(f.x - this.me.x) < 34 && Math.abs(f.z - this.me.z) < 34) this.gfx.glow({ x: f.x, y: this.me.y + 2.6, z: f.z, color: fire, power: 5 * flick, reach: 15 });
    }
    const gateOpen = this.profile.unlocked > w.realm;
    if (gateOpen) this.gfx.glow({ x: w.gate.x, y: w.gate.y + 2.5, z: w.gate.z, color: 0x7fe8ff, power: 6, reach: 16 });
    for (const o of this.others.values()) this.gfx.glow({ x: o.x, y: this.me.y + 2.4, z: o.z, color: 0xffb060, power: 6, reach: 18 });
    const gx = w.spawn.x + GARAGE.x;
    if (Math.abs(gx - this.me.x) < 34 && Math.abs(w.spawn.z - 7 - this.me.z) < 34) {
      this.gfx.glow({ x: gx + 1.5, y: w.spawn.y + 3.2, z: w.spawn.z + GARAGE.door.z, color: 0xbfe4ff, power: 6, reach: 15 });
      this.gfx.label("GARAGE", gx - 1.5, w.spawn.y + 5.4, w.spawn.z + GARAGE.z[0] - 2.5, { size: 0.95, color: "#bfe4ff", bg: "rgba(8,12,24,0.9)" });
      const owned = this.profile.cars ?? [];
      this.showroom.forEach((s, i) => {
        const has = owned.includes(s.car.id);
        const price = `${s.car.price.toLocaleString("en-US")} ${s.car.price === 1 ? "coin" : "coins"}`;
        this.gfx.label(has ? `${s.car.name} · yours` : `${s.car.name} · ${price}`, gx, w.spawn.y + 2.5, w.spawn.z + GARAGE.z[i]!, { size: 0.5, color: has ? "#9dffb0" : this.profile!.coins >= s.car.price ? "#ffe08a" : "#b7a688" });
      });
    }
    this.gfx.clearing({ x: this.me.x, z: this.me.z, r: 13 * lantern, k: 0.94 });
    for (const o of this.others.values()) this.gfx.clearing({ x: o.x, z: o.z, r: 11, k: 0.9 });
    this.gfx.clearing({ x: w.spawn.x, z: w.spawn.z, r: 26, k: 1 });
    for (const s of this.sites) {
      const d = Math.hypot(s.def.x - this.me.x, s.def.z - this.me.z);
      // a room he has put right stays bright; the one he is working in is lit enough to think by
      // in its cut scene the clearing grows out from the lock; afterwards it is simply there
      const grow = cine && s.def.x === cine.x && s.def.z === cine.z ? Math.min(1, cine.t / 3) : 1;
      if (s.collected) this.gfx.clearing({ x: s.def.x, z: s.def.z, r: 28 * grow * (2 - grow), k: 1 });
      else if (d < 24) this.gfx.clearing({ x: s.def.x, z: s.def.z, r: 25, k: 0.95 });
    }

    // a sleeping lock says so where he is looking, and every monster keeping it asleep wears a mark
    if (this.sleepers) {
      const sd = this.sleepers.site.def;
      this.gfx.label(`asleep · ${this.sleepers.foes.length} left`, sd.x, sd.y + 3.4, sd.z, { size: 0.8, color: "#ff8a7a", bg: "rgba(8,12,24,0.9)" });
      for (const f of this.sleepers.foes) this.gfx.label("▼", f.x, heightAt(w, f.x, f.z) + 2.6 + Math.sin(t * 6) * 0.15, f.z, { size: 0.8, color: "#ff8a7a" });
    }

    // the top of the screen
    const xp = this.profile.xp ?? 0;
    const lv = levelOf(xp);
    this.hud.setStats(this.me.hp, this.me.max, this.profile.coins, this.pagesHere(), w.sites.length, this.me.brush, lv, (xp - xpFor(lv)) / (xpFor(lv + 1) - xpFor(lv)));
    const next = this.nearestBlank();
    if (this.sleepers) {
      // the needle turns to whatever is left alive in the room
      const f = this.sleepers.foes.slice().sort((a, b) => Math.hypot(a.x - this.me.x, a.z - this.me.z) - Math.hypot(b.x - this.me.x, b.z - this.me.z))[0]!;
      const dx = f.x - this.me.x;
      const dz = f.z - this.me.z;
      this.hud.setCompass(Math.atan2(dx * SCREEN_RIGHT.x + dz * SCREEN_RIGHT.z, dx * SCREEN_UP.x + dz * SCREEN_UP.z), `${this.sleepers.foes.length} left here`);
    } else if (next && !inSite) {
      const dx = next.x - this.me.x;
      const dz = next.z - this.me.z;
      // which way that is on the screen, not on the map: the camera is turned
      const sx = dx * SCREEN_RIGHT.x + dz * SCREEN_RIGHT.z;
      const sy = dx * SCREEN_UP.x + dz * SCREEN_UP.z;
      this.hud.setCompass(Math.atan2(sx, sy), `${next.main ? "Next lock" : "Side room"} · ${SUBJECT_NAME[next.subject]}`);
    } else if (!next && this.profile.unlocked <= w.realm && !inSite) {
      const dx = w.arena.x - this.me.x;
      const dz = w.arena.z - this.me.z;
      this.hud.setCompass(Math.atan2(dx * SCREEN_RIGHT.x + dz * SCREEN_RIGHT.z, dx * SCREEN_UP.x + dz * SCREEN_UP.z), "The Warden");
    } else this.hud.setCompass(null, "");
    this.mapIn -= dt;
    if (this.mapIn <= 0) {
      this.mapIn = 0.2;
      this.hud.drawMap(document.getElementById("minimap") as HTMLCanvasElement, w, this.profile, this.me, [...this.others.values()].map((o) => ({ x: o.x, z: o.z, hue: o.view.hue })), false);
    }
    this.hud.tick(real);
    this.gfx.render(t, real);
    if (this.pagesWaiting.length && !this.cine && !this.lessons.active && !this.mini.active && !this.hud.busy) this.pagesWaiting.shift()!();
    this.mini.frame(real);
    this.lessons.frame(real);
    // whatever activity is on my screen, the others on the level may watch
    this.sharer.tick(real, this.lessons.shown ?? this.mini.shown, this.others.size > 0, (msg) => this.link?.send(msg));
  }

  /** For proofs: where things are, so a test can play the game like a person would. */
  debug() {
    return {
      me: { ...this.me },
      world: this.world ? { realm: this.world.realm, name: this.world.name, spawn: this.world.spawn, gate: this.world.gate, arena: this.world.arena, doors: this.world.doors.map((d) => ({ ...d, shut: this.shut(d.site) })) } : null,
      sites: this.sites.map((s) => ({ ...s.def, view: s.view, collected: s.collected })),
      foes: [...this.foes.values()].map((f) => ({ ...f.view })),
      boss: this.boss ? { ...this.boss.view } : null,
      others: [...this.others.values()].map((o) => ({ ...o.view, hasFace: !!o.face })),
      profile: this.profile,
      talking: this.hud.talking,
      mini: this.mini.active,
      lesson: this.lessons.active,
      cine: !!this.cine,
      film: this.film.debug(),
      view: this.gfx.viewHeight,
      redraw: { tier: this.gfx.redraw, name: REDRAWS[this.gfx.redraw]!.name, strokes: !!this.strokes?.visible },
      watching: this.hud.watch.who,
      pings: pingList(),
      garage: this.world ? { x: this.world.spawn.x + GARAGE.door.x, z: this.world.spawn.z + GARAGE.door.z } : null,
    };
  }
}
