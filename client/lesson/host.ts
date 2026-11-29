import type { Audio } from "../audio";
import type { Lesson } from "../../shared/story";
import { type Scene, SCENES } from "./scenes";
import { drawPings } from "../game/pings";

// Bento's workshop: the cut scene that plays the first time a kind of lock
// opens (Felix, 2026-11-28: "video cut scenes per mission complete that is
// fun but also educational. like explaining the equations more fully (like a
// mini lecture, but deguised as a video game skills he needs to master to
// keep moving forward)"). It is drawn here, not filmed: a picture that moves
// under each thing Bento says, in his voice, and at the end a turn that is
// the child's own. He goes on when he has done it.

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class LessonHost {
  private canvas = $<HTMLCanvasElement>("lesson-canvas");
  private g = this.canvas.getContext("2d")!;
  private scene: Scene | null = null;
  private lesson: Lesson | null = null;
  private step = 0;
  private t = 0; // seconds into this step
  private won = 0; // seconds since he did his turn, or 0
  private after: (() => void) | null = null;

  constructor(private audio: Audio, private keeper: string) {
    $("lesson-next").onclick = () => this.next();
    $("lesson-skip").onclick = () => this.close();
    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.scene || !this.lesson || this.step < this.lesson.lines.length || this.won) return;
      const r = this.canvas.getBoundingClientRect();
      this.scene.tap(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    });
  }

  get active(): boolean {
    return !!this.scene;
  }

  /** what is on the screen, for the others on the level to watch: the picture, and the line being said under it */
  get shown(): { canvas: HTMLCanvasElement; title: string; caption: string } | null {
    return this.scene && this.lesson ? { canvas: this.canvas, title: this.lesson.title, caption: this.line() } : null;
  }

  /** Is there a lesson for this kind of lock? */
  static has(kind: string): boolean {
    return kind in SCENES;
  }

  open(kind: string, lesson: Lesson, after: () => void): void {
    const make = SCENES[kind];
    if (!make) return after();
    this.scene = make();
    this.lesson = lesson;
    this.after = after;
    this.step = 0;
    this.t = 0;
    this.won = 0;
    $("lesson").hidden = false;
    $("lesson-title").textContent = `A page of the Atlas  ·  ${lesson.title}`;
    this.say();
    (window as unknown as { __lesson: unknown }).__lesson = { debug: () => ({ kind, step: this.step, turn: this.step >= lesson.lines.length, won: this.won > 0, hint: this.scene?.hint() ?? null }) };
  }

  /** Ends the scene, whether he finished it or skipped it, and goes on to what was waiting. */
  close(): void {
    if (!this.scene) return;
    this.scene = null;
    this.audio.hush();
    $("lesson").hidden = true;
    (window as unknown as { __lesson: unknown }).__lesson = null;
    const after = this.after;
    this.after = null;
    after?.();
  }

  private line(): string {
    const l = this.lesson!;
    return this.won ? l.done : this.step < l.lines.length ? l.lines[this.step]! : l.turn;
  }

  private say(): void {
    const l = this.lesson!;
    const text = this.line();
    $("lesson-who").textContent = this.keeper;
    $("lesson-text").textContent = text;
    this.audio.speak(text);
    const turn = this.step >= l.lines.length;
    $("lesson-next").hidden = turn && !this.won;
    $("lesson-next").textContent = this.won ? "Done" : "Next";
    $("lesson").classList.toggle("turn", turn && !this.won);
    $("lesson-stamp").hidden = !this.won;
    if (this.won) $("lesson-stamp").textContent = `Mastered: ${l.skill}`;
  }

  private next(): void {
    if (!this.scene || !this.lesson) return;
    if (this.won) return this.close();
    if (this.step >= this.lesson.lines.length) return;
    this.step++;
    this.t = 0;
    this.audio.play("talk");
    this.say();
  }

  /** A tap from a friend who is watching and helping: it counts in his turn, as his own would. */
  tapAt(x: number, y: number): void {
    if (!this.scene || !this.lesson || this.step < this.lesson.lines.length || this.won) return;
    const r = this.canvas.getBoundingClientRect();
    this.scene.tap(x * r.width, y * r.height, r.width, r.height);
  }

  /** returns true when the key was the lesson's */
  key(k: string): boolean {
    if (!this.scene) return false;
    if (k === "Enter" || k === " " || k === "e") this.next();
    else if (k === "Escape") this.close();
    return true;
  }

  frame(dt: number): void {
    const scene = this.scene;
    if (!scene || !this.lesson) return;
    this.t += dt;
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio, 2);
    if (this.canvas.width !== Math.round(r.width * dpr) || this.canvas.height !== Math.round(r.height * dpr)) {
      this.canvas.width = Math.round(r.width * dpr);
      this.canvas.height = Math.round(r.height * dpr);
    }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.g.clearRect(0, 0, r.width, r.height);
    const turn = this.step >= this.lesson.lines.length;
    scene.draw(this.g, r.width, r.height, turn ? -1 : this.step, this.t);
    drawPings(this.g, r.width, r.height, dt);
    if (turn && !this.won && scene.done()) {
      this.won = 0.001;
      this.audio.play("page");
      this.say();
    } else if (this.won) this.won += dt;
  }
}
