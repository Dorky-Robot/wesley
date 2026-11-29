import type { PageInfo } from "../../shared/challenges";
import { PAINT_HEX, mixName } from "../../shared/challenges";
import { level } from "../../shared/curriculum";
import type { Profile } from "../../shared/protocol";
import type { Subject, WorldDef } from "../../shared/world";
import { SUBJECT_HEX, SUBJECT_NAME } from "../game/sites";
import { Invites } from "./invites";
import { Trees } from "./trees";
import { Watch } from "./watch";

// Everything on the screen that is not the world: hearts, the banner, the
// little map, talking, and the Atlas book.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

const SKILL_NAMES: Record<string, string> = {
  "math.multiply": "Multiplying", "math.divide": "Dividing", "math.multiples": "Multiples", "math.patterns": "Number patterns",
  "math.addsub": "Adding and subtracting", "math.rounding": "Rounding", "math.area": "Area and perimeter",
  "math.fractions": "Fractions", "math.placevalue": "Place value",
  "sci.light": "Light and angles", "calc.accumulate": "Adding up change (calculus)", "math.compare": "Comparing numbers", "sci.matter": "States of matter", "sci.life": "Living things", "sci.forces": "Forces and machines",
  "sci.energy": "Energy", "sci.earth": "Earth", "sci.space": "Space",
  "art.mix.secondary": "Mixing colors", "art.mix.tint": "Tints and shades", "art.complement": "Opposite colors",
  "art.color": "Color", "art.elements": "Elements of art", "art.forms": "Kinds of art", "art.artists": "Artists",
  "hist.egypt": "Ancient Egypt", "hist.greece": "Ancient Greece", "hist.rome": "Ancient Rome", "hist.china": "Ancient China",
  "sci.weather": "Weather", "sci.plants": "Plants", "sci.circuits": "Circuits", "sci.body": "The human body",
  "hist.inca": "The Inca", "hist.vikings": "The Vikings", "art.monet": "Monet", "art.kahlo": "Frida Kahlo", "art.patterns": "Patterns",
  "hist.maya": "The Maya", "hist.mali": "The Mali Empire", "hist.us": "Early America", "hist.explore": "Maps and explorers",
};

export interface DialogChoice { label: string; pick(): void; next?: boolean; quiet?: boolean }

export class Hud {
  private sayTimer = 0;
  private bannerText = "";
  private titleTimer = 0;
  private mapImage: HTMLCanvasElement | null = null;
  private choices: DialogChoice[] = [];
  private installEvent: (Event & { prompt(): Promise<void> }) | null = null;
  onChat: (text: string) => void = () => {};
  onLook: (name: string, hue: number) => void = () => {};
  onTyping: (typing: boolean) => void = () => {};
  onAtlas: () => void = () => {};
  onCar: () => void = () => {};
  /** Called once the server has said this player may invite people: only then is there a button for it. */
  setAdmin(admin: boolean): void {
    $("tool-invite").hidden = !admin;
  }
  private invites = new Invites((typing) => this.onTyping(typing));
  readonly trees = new Trees();
  readonly watch = new Watch();
  /** asked to play one of Bento's lessons again */
  onLesson: (kind: string) => void = () => {};
  private followIn = 0;

  /** A friend took the stairs: offer to go with them, for a while. */
  follow(label: string | null, go: () => void = () => {}): void {
    const el = $("follow");
    el.hidden = !label;
    this.followIn = label ? 45 : 0;
    if (!label) return;
    el.textContent = label;
    el.onclick = () => {
      this.follow(null);
      go();
    };
  }

  /** The lessons he has had, each a button that plays it again: for himself, or to show a friend. */
  setLessons(list: Array<{ kind: string; title: string }>): void {
    const box = $("atlas-lessons");
    box.replaceChildren();
    if (!list.length) box.innerHTML = `<p class="empty">Bento teaches one the first time each kind of lock opens.</p>`;
    for (const l of list) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.lesson = l.kind;
      b.textContent = `▶  ${l.title}`;
      b.onclick = () => this.onLesson(l.kind);
      box.appendChild(b);
    }
  }

  /** What he has learned and what he could: the number on the star is the points he has not spent. */
  setTrees(profile: Profile): void {
    const left = this.trees.set(profile);
    $("skills-badge").hidden = left === 0;
    $("skills-badge").textContent = String(left);
  }

  constructor() {
    $("atlas-close").onclick = () => this.closeAtlas();
    $("tool-atlas").onclick = () => this.onAtlas();
    $("car").onclick = () => this.onCar();
    $("tool-invite").onclick = () => this.invites.openPanel();
    $("tool-skills").onclick = () => (this.trees.open ? this.trees.close() : this.trees.show());
    $("minimap").onclick = () => this.onAtlas();
    $("tool-chat").onclick = () => this.openChat();
    const form = $<HTMLFormElement>("chatform");
    const input = $<HTMLInputElement>("chatinput");
    form.onsubmit = (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (text) this.onChat(text);
      input.value = "";
      this.closeChat();
    };
    input.onblur = () => this.closeChat();
    input.onkeydown = (e) => {
      if (e.key === "Escape") this.closeChat();
      e.stopPropagation();
    };
    $("pagecard-ok").onclick = () => ($("pagecard").hidden = true);
    addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      this.installEvent = e as Event & { prompt(): Promise<void> };
      $("me-install").hidden = false;
    });
    $("me-install").onclick = () => void this.installEvent?.prompt();
  }

  show(): void {
    $("hud").hidden = false;
  }

  // ---- the cover ----

  cover(text: string, play?: () => void): void {
    $("cover").classList.remove("gone");
    $("cover-text").textContent = text;
    const b = $("cover-play");
    b.hidden = !play;
    if (play) {
      b.onclick = () => {
        b.hidden = true;
        play();
      };
    }
  }
  uncover(): void {
    $("cover").classList.add("gone");
  }

  // ---- the top row ----

  setStats(hp: number, max: number, coins: number, pagesHere: number, pagesOnIsland: number, brush: string[], level: number, toNext: number): void {
    const hearts = $("hearts");
    let html = "";
    for (let i = 0; i < max / 2; i++) html += `<i class="${hp >= i * 2 + 2 ? "" : hp === i * 2 + 1 ? "half" : "empty"}"></i>`;
    if (hearts.innerHTML !== html) hearts.innerHTML = html;
    const lv = $("level").querySelector("b")!;
    if (lv.textContent !== `LV ${level}`) lv.textContent = `LV ${level}`;
    $("xp").style.width = `${Math.round(Math.min(1, Math.max(0, toNext)) * 100)}%`;
    const c = $("coins").querySelector("b")!;
    if (c.textContent !== String(coins)) c.textContent = String(coins);
    const p = $("pages").querySelector("b")!;
    const pt = `${pagesHere}/${pagesOnIsland}`;
    if (p.textContent !== pt) p.textContent = pt;
    const blade = $("blade");
    blade.hidden = brush.length === 0;
    if (brush.length) {
      const made = mixName(brush);
      const text = `${brush.map((b) => `<i style="background:${hex(PAINT_HEX[b]!)}"></i>`).join(" + ")}${brush.length > 1 ? ` = <i style="background:${hex(PAINT_HEX[made]!)}"></i> ${made}` : ` ${made}`}`;
      if (blade.innerHTML !== text) blade.innerHTML = text;
    }
  }

  setBanner(text: string | null): void {
    if (this.titleTimer > 0) return;
    const el = $("banner");
    const t = text ?? "";
    if (t === this.bannerText) return;
    this.bannerText = t;
    el.classList.remove("title");
    el.hidden = !t;
    el.textContent = t;
  }

  /** The island's name, large, for a few seconds on arrival. */
  title(text: string): void {
    const el = $("banner");
    el.hidden = false;
    el.classList.add("title");
    el.textContent = text;
    this.bannerText = "\u0000";
    this.titleTimer = 3.2;
  }

  setCompass(angle: number | null, text: string): void {
    const el = $("compass");
    el.hidden = angle === null;
    if (angle === null) return;
    $("needle").style.transform = `rotate(${angle}rad)`;
    const t = $("compass-text");
    if (t.textContent !== text) t.textContent = text;
  }

  /** The Warden's name and how much of it is left; null when there is no Warden. */
  setBoss(boss: { name: string; title: string; hp: number; max: number } | null): void {
    $("bossbar").hidden = !boss;
    if (!boss) return;
    if ($("boss-name").textContent !== boss.name) {
      $("boss-name").textContent = boss.name;
      $("boss-title").textContent = boss.title;
    }
    $("boss-hp").style.width = `${Math.max(0, (boss.hp / boss.max) * 100)}%`;
  }

  setNet(text: string | null): void {
    $("net").hidden = !text;
    if (text) $("net").textContent = text;
  }

  setTool(id: "cam" | "mic" | "sound", on: boolean): void {
    const b = $(`tool-${id}`);
    b.classList.toggle("on", on && id !== "sound");
    b.classList.toggle("off", !on && id === "sound");
  }
  onTool(id: "cam" | "mic" | "sound", fn: () => void): void {
    $(`tool-${id}`).onclick = fn;
  }
  /** Calls need other people: hide the buttons when playing alone and offline. */
  showCallTools(show: boolean): void {
    $("tool-cam").hidden = !show;
    $("tool-mic").hidden = !show;
    $("tool-chat").hidden = !show;
  }

  // ---- words ----

  say(text: string, good: boolean, who?: string): void {
    const el = $("say");
    el.hidden = false;
    el.classList.toggle("good", good);
    el.innerHTML = "";
    if (who) el.appendChild(Object.assign(document.createElement("b"), { textContent: who }));
    el.appendChild(document.createTextNode(text));
    // re-run the entrance so a second message is noticed
    el.style.animation = "none";
    void el.offsetWidth;
    el.style.animation = "";
    this.sayTimer = Math.min(9, 3 + text.length * 0.055);
  }

  setAction(label: string | null): void {
    const el = $("act");
    el.hidden = !label;
    if (label && el.dataset.label !== label) {
      el.dataset.label = label;
      el.innerHTML = `<kbd>E</kbd>${label}`;
    }
  }

  /** His car: the button that gets him in and out, and how much battery is left. */
  setCar(car: { name: string; charge: number; driving: boolean } | null): void {
    const el = $("car");
    el.hidden = !car;
    if (!car) return;
    const label = car.driving ? "Get out" : car.charge < 0.15 ? "Charging" : "Drive";
    if (el.dataset.label !== label) {
      el.dataset.label = label;
      $("car-label").textContent = label;
      el.title = `${car.name} (C)`;
    }
    el.classList.toggle("driving", car.driving);
    el.classList.toggle("low", car.charge < 0.15);
    $("car-charge").style.width = `${Math.round(car.charge * 100)}%`;
  }

  chatLine(name: string, text: string): void {
    const log = $("chatlog");
    const div = document.createElement("div");
    div.appendChild(Object.assign(document.createElement("b"), { textContent: name }));
    div.appendChild(document.createTextNode(text));
    log.appendChild(div);
    while (log.children.length > 6) log.firstElementChild!.remove();
    setTimeout(() => div.classList.add("old"), 9000);
    setTimeout(() => div.remove(), 10200);
  }
  openChat(): void {
    $("chatform").hidden = false;
    this.onTyping(true);
    $<HTMLInputElement>("chatinput").focus();
  }
  closeChat(): void {
    if ($("chatform").hidden) return;
    $("chatform").hidden = true;
    this.onTyping(false);
    $<HTMLInputElement>("chatinput").blur();
  }

  floater(text: string, sx: number, sy: number, color = "#fff"): void {
    const s = document.createElement("span");
    s.textContent = text;
    s.style.left = `${sx}px`;
    s.style.top = `${sy}px`;
    s.style.color = color;
    $("floaters").appendChild(s);
    setTimeout(() => s.remove(), 1300);
  }

  flash(white = false): void {
    const f = $("flash");
    f.classList.toggle("white", white);
    f.classList.add("on");
    requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove("on")));
  }

  // ---- talking ----

  get talking(): boolean {
    return !$("dialog").hidden;
  }
  get busy(): boolean {
    return this.talking || this.invites.open || this.trees.open || this.watch.open || !$("atlas").hidden || !$("pagecard").hidden || !$("chatform").hidden;
  }

  dialog(who: string, where: string, hue: number, text: string, choices: DialogChoice[]): void {
    $("dialog").hidden = false;
    $("dialog-who").textContent = who;
    $("dialog-where").textContent = where;
    $("dialog-face").style.background = `radial-gradient(circle at 35% 30%, hsl(${hue * 360} 80% 82%), hsl(${hue * 360} 65% 52%))`;
    $("dialog-text").textContent = text;
    const box = $("dialog-choices");
    box.innerHTML = "";
    this.choices = choices;
    choices.forEach((c, i) => {
      const b = document.createElement("button");
      if (c.next) b.className = "next";
      else if (c.quiet) b.className = "quiet";
      else b.appendChild(Object.assign(document.createElement("kbd"), { textContent: String(i + 1) }));
      b.appendChild(document.createTextNode(c.label));
      b.onclick = () => c.pick();
      box.appendChild(b);
    });
  }
  closeDialog(): void {
    $("dialog").hidden = true;
    this.choices = [];
  }

  /** Returns true when the key was for a dialog, the page card or the Atlas. */
  key(k: string): boolean {
    if (this.invites.open) {
      if (k === "Escape") this.invites.close();
      return true;
    }
    if (this.watch.open) {
      if (k === "Escape") this.watch.close();
      return true;
    }
    if (this.trees.open) {
      if (k === "Escape" || k === "p") this.trees.close();
      return true;
    }
    // P for points (K is the bow)
    if (k === "p" && !this.busy) {
      this.trees.show();
      return true;
    }
    if (!$("pagecard").hidden) {
      if (k === "Enter" || k === " " || k === "e" || k === "Escape") $("pagecard").hidden = true;
      return true;
    }
    if (this.talking) {
      const n = Number(k);
      const only = this.choices.length === 1 ? this.choices[0] : undefined;
      const leave = this.choices.find((c) => c.quiet);
      if (k === "Escape" && leave) leave.pick();
      else if (n >= 1 && this.choices[n - 1]?.quiet) return true;
      else
      if (only && (k === "Enter" || k === " " || k === "e")) only.pick();
      else if (n >= 1 && n <= this.choices.length) this.choices[n - 1]!.pick();
      return true;
    }
    if (!$("atlas").hidden) {
      if (k === "Escape" || k === "m") this.closeAtlas();
      return true;
    }
    if (k === "m") {
      this.onAtlas();
      return true;
    }
    if (k === "c") {
      this.onCar();
      return true;
    }
    if (k === "Enter" || k === "t") {
      if (!$("tool-chat").hidden) this.openChat();
      return true;
    }
    return false;
  }

  /** `read`: something more he may look at if he likes (the page Wren wrote about it), never something he must */
  pageCard(page: PageInfo, first: boolean, coins: number, more: string, beat: { who: string; text: string } | null = null, read: { label: string; pick: () => void } | null = null): void {
    // How it is written down is kept in the Atlas for whoever goes looking. It is not put in front of
    // him as the prize for opening a door: that is what made a lock read as homework.
    $("pagecard-formal").hidden = true;
    const more_ = $("pagecard-read");
    more_.hidden = !read;
    if (read) {
      more_.textContent = read.label;
      more_.onclick = () => {
        $("pagecard").hidden = true;
        read.pick();
      };
    }
    const story = $("pagecard-story");
    story.hidden = !beat;
    if (beat) {
      story.innerHTML = "";
      story.appendChild(Object.assign(document.createElement("b"), { textContent: beat.who }));
      story.appendChild(document.createTextNode(beat.text));
    }
    $("pagecard").hidden = false;
    const tag = $("pagecard-tag");
    tag.textContent = first ? "A page of the Atlas" : "Opened again";
    tag.style.background = hex(SUBJECT_HEX[page.subject]);
    $("pagecard-title").textContent = first ? page.title : "Well done!";
    $("pagecard-fact").textContent = page.fact;
    $("pagecard-more").textContent = `+${coins} coins${more ? `  ·  ${more}` : ""}`;
  }

  // ---- maps ----

  setWorld(world: WorldDef): void {
    const c = document.createElement("canvas");
    c.width = c.height = world.res;
    const g = c.getContext("2d")!;
    const img = g.createImageData(world.res, world.res);
    const p = world.palette;
    for (let k = 0; k < world.heights.length; k++) {
      // floor is stone, lit a little; everything else is the dark
      const on = world.heights[k]! > 0;
      const [r, gg, b] = on ? p.floor : p.dark;
      img.data[k * 4] = Math.pow(r, 1 / 2.2) * (on ? 215 : 255);
      img.data[k * 4 + 1] = Math.pow(gg, 1 / 2.2) * (on ? 215 : 255);
      img.data[k * 4 + 2] = Math.pow(b, 1 / 2.2) * (on ? 215 : 255);
      img.data[k * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.mapImage = c;
  }

  drawMap(canvas: HTMLCanvasElement, world: WorldDef, profile: Profile, me: { x: number; z: number; yaw: number }, others: Array<{ x: number; z: number; hue: number }>, big: boolean): void {
    if (!this.mapImage) return;
    const g = canvas.getContext("2d")!;
    const S = canvas.width;
    g.imageSmoothingEnabled = false;
    g.fillStyle = "#0a1226";
    g.fillRect(0, 0, S, S);
    // turned the way the screen is turned, so "up" on the map is "up" in the game
    g.save();
    g.translate(S / 2, S / 2);
    g.rotate(Math.PI / 4);
    g.scale(0.72, 0.72);
    g.translate(-S / 2, -S / 2);
    g.drawImage(this.mapImage, 0, 0, S, S);
    const to = (x: number, z: number): [number, number] => [((x + world.size / 2) / world.size) * S, ((z + world.size / 2) / world.size) * S];
    const dot = (x: number, z: number, r: number, fill: string, ring = "#fff") => {
      const [px, py] = to(x, z);
      g.beginPath();
      g.arc(px, py, r, 0, Math.PI * 2);
      g.fillStyle = fill;
      g.fill();
      g.lineWidth = big ? 3 : 2;
      g.strokeStyle = ring;
      g.stroke();
    };
    for (const s of world.sites) {
      const got = !!profile.pages[s.key];
      dot(s.x, s.z, big ? 13 : 6.5, got ? "#ffe08a" : hex(SUBJECT_HEX[s.subject]), got ? "#b8862b" : "#fff");
      if (big) {
        const [px, py] = to(s.x, s.z);
        g.fillStyle = got ? "#6b4a10" : "#fff";
        g.font = "900 15px ui-rounded, system-ui, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.save();
        g.translate(px, py);
        g.rotate(-Math.PI / 4);
        g.fillText(got ? "✓" : "?", 0, 1);
        g.restore();
      }
    }
    const [gx, gy] = to(world.gate.x, world.gate.z);
    g.fillStyle = profile.unlocked > world.realm ? "#7fe8ff" : "#d9d9de";
    g.strokeStyle = "#33261a";
    g.lineWidth = 2;
    g.beginPath();
    g.rect(gx - (big ? 8 : 4), gy - (big ? 10 : 5), big ? 16 : 8, big ? 20 : 10);
    g.fill();
    g.stroke();
    for (const o of others) dot(o.x, o.z, big ? 7 : 4, `hsl(${o.hue * 360} 62% 50%)`);
    const [mx, my] = to(me.x, me.z);
    g.save();
    g.translate(mx, my);
    g.rotate(Math.PI - me.yaw);
    g.beginPath();
    const a = big ? 13 : 8;
    g.moveTo(0, -a);
    g.lineTo(a * 0.7, a * 0.8);
    g.lineTo(0, a * 0.35);
    g.lineTo(-a * 0.7, a * 0.8);
    g.closePath();
    g.fillStyle = "#fff";
    g.strokeStyle = "#16233a";
    g.lineWidth = big ? 3 : 2;
    g.fill();
    g.stroke();
    g.restore();
    g.restore();
  }

  // ---- the Atlas ----

  get atlasOpen(): boolean {
    return !$("atlas").hidden;
  }

  openAtlas(world: WorldDef, profile: Profile, me: { x: number; z: number; yaw: number }, others: Array<{ x: number; z: number; hue: number }>, told: Array<{ chapter: string; text: string }> = []): void {
    const tale = $("atlas-story");
    tale.innerHTML = told.length ? "" : `<p class="empty">The story begins with your first page.</p>`;
    let chapter = "";
    for (const t of told) {
      if (t.chapter !== chapter) {
        chapter = t.chapter;
        tale.appendChild(Object.assign(document.createElement("h4"), { textContent: chapter }));
      }
      tale.appendChild(Object.assign(document.createElement("p"), { textContent: t.text }));
    }
    $("atlas").hidden = false;
    $("atlas-title").textContent = `The Lost Atlas  ·  ${world.name}`;
    this.drawMap($<HTMLCanvasElement>("atlas-map"), world, profile, me, others, true);
    const subjects: Subject[] = ["math", "science", "history", "art"];
    $("atlas-legend").innerHTML =
      subjects.map((s) => `<span><i style="background:${hex(SUBJECT_HEX[s])}"></i>${SUBJECT_NAME[s]}</span>`).join("") +
      `<span><i style="background:#ffe08a"></i>Page found</span>`;

    const pages = $("atlas-pages");
    pages.innerHTML = "";
    const keys = Object.keys(profile.pages).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    if (!keys.length) pages.innerHTML = `<p class="empty">Nothing yet. Follow the red needle to the first lock.</p>`;
    for (const k of keys) {
      const p = profile.pages[k]!;
      const div = document.createElement("div");
      div.className = "entry";
      div.style.borderLeftColor = hex(SUBJECT_HEX[p.subject]);
      div.appendChild(Object.assign(document.createElement("b"), { textContent: p.title }));
      div.appendChild(Object.assign(document.createElement("span"), { textContent: p.fact }));
      if (p.formal) div.appendChild(Object.assign(document.createElement("code"), { textContent: p.formal }));
      pages.appendChild(div);
    }

    const skills = $("atlas-skills");
    skills.innerHTML = "";
    const nameOf = (s: string) => SKILL_NAMES[s] ?? s.split(".").slice(1).join(" ").replace(/^./, (c) => c.toUpperCase());
    const names = Object.keys(profile.mastery).sort();
    if (!names.length) skills.innerHTML = `<p class="empty">Your skills will show up here as you use them.</p>`;
    for (const s of names) {
      const lv = level(profile.mastery, s);
      const row = document.createElement("div");
      row.className = "skill";
      row.innerHTML = `<span></span><em>${"★".repeat(lv + 1)}${"☆".repeat(2 - lv)}</em>`;
      row.firstElementChild!.textContent = nameOf(s);
      skills.appendChild(row);
    }

    const name = $<HTMLInputElement>("me-name");
    name.value = profile.name;
    let hue = profile.hue;
    const commit = () => this.onLook(name.value, hue);
    name.onchange = commit;
    name.onfocus = () => this.onTyping(true);
    name.onblur = () => this.onTyping(false);
    name.onkeydown = (e) => e.stopPropagation();
    const hues = $("me-hues");
    hues.innerHTML = "";
    for (const h of [0.0, 0.08, 0.14, 0.33, 0.48, 0.58, 0.72, 0.88]) {
      const b = document.createElement("button");
      b.style.background = `hsl(${h * 360} 62% 50%)`;
      b.classList.toggle("on", Math.abs(h - profile.hue) < 0.01);
      b.onclick = () => {
        hue = h;
        hues.querySelectorAll("button").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        commit();
      };
      hues.appendChild(b);
    }
  }
  closeAtlas(): void {
    $("atlas").hidden = true;
    this.onTyping(false);
  }

  tick(dt: number): void {
    this.watch.tick(dt);
    if (this.followIn > 0 && (this.followIn -= dt) <= 0) this.follow(null);
    if (this.sayTimer > 0) {
      this.sayTimer -= dt;
      if (this.sayTimer <= 0) $("say").hidden = true;
    }
    if (this.titleTimer > 0) {
      this.titleTimer -= dt;
      if (this.titleTimer <= 0) {
        this.bannerText = "\u0001";
        this.setBanner(null);
      }
    }
  }
}
