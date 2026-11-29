import type { Audio } from "../audio";
import { drawPings } from "../game/pings";

// Some locks are games of their own. He walks up to one, steps in, and plays
// it on its own screen: a race, a paint bench, a row of cards. (Felix,
// 2026-11-28: "all the puzzle shouldn't be the same 'stage area' style. you
// can even make mini games that you go into and play interactively".) The
// host owns the screen and the input; each game only draws and decides.

export interface MiniCtx {
  g: CanvasRenderingContext2D;
  /** the size of the play area, in CSS pixels */
  w: number;
  h: number;
  audio: Audio;
  /** the game is won: hand the result to the room */
  done(result: unknown): void;
}

export interface MiniGame {
  frame(dt: number, t: number): void;
  tap?(x: number, y: number): void;
  key?(k: string, down: boolean): void;
  /** for the proof: where things are, so it can play like a person */
  debug(): unknown;
}

export const INK = "#f6ead2";
export const SOFT = "#b7a688";
export const GOLD = "#ffb454";
export const PANEL = "rgba(9,13,26,0.92)";
export const FONT = 'ui-rounded, "SF Pro Rounded", "Trebuchet MS", system-ui, sans-serif';

/** A rounded button drawn on the canvas; returns its box so a tap can be tested against it. */
export function button(g: CanvasRenderingContext2D, label: string, x: number, y: number, w: number, h: number, opts: { fill?: string; ink?: string; size?: number } = {}): { x: number; y: number; w: number; h: number } {
  g.fillStyle = opts.fill ?? GOLD;
  g.beginPath();
  g.roundRect(x, y, w, h, Math.min(16, h / 2.4));
  g.fill();
  g.fillStyle = opts.ink ?? "#2b1d08";
  g.font = `800 ${opts.size ?? Math.round(h * 0.42)}px ${FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, x + w / 2, y + h / 2 + 1);
  return { x, y, w, h };
}
export const inside = (b: { x: number; y: number; w: number; h: number } | null, x: number, y: number): boolean =>
  !!b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

/** Text that wraps, centered on x. Returns the y after the last line. */
export function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number): number {
  const words = text.split(" ");
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > maxWidth && line) {
      g.fillText(line, x, y);
      y += lineHeight;
      line = word;
    } else line = next;
  }
  if (line) g.fillText(line, x, y);
  return y + lineHeight;
}

export class MiniHost {
  private root = document.getElementById("mini")!;
  private canvas = document.getElementById("mini-canvas") as HTMLCanvasElement;
  private title = document.getElementById("mini-title")!;
  private game: MiniGame | null = null;
  private g = this.canvas.getContext("2d")!;
  private t = 0;
  private leave: (() => void) | null = null;
  private turn = 0;

  constructor(private audio: Audio) {
    document.getElementById("mini-leave")!.onclick = () => this.close(true);
    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.game?.tap) return;
      const r = this.canvas.getBoundingClientRect();
      this.game.tap(e.clientX - r.left, e.clientY - r.top);
    });
    addEventListener("resize", () => this.size());
  }

  get active(): boolean {
    return !!this.game;
  }

  /** what is on the screen, for the others on the level to watch */
  get shown(): { canvas: HTMLCanvasElement; title: string; caption: string } | null {
    return this.game ? { canvas: this.canvas, title: this.title.textContent ?? "", caption: "" } : null;
  }

  private size(): { w: number; h: number } {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio, 2);
    if (this.canvas.width !== Math.round(r.width * dpr) || this.canvas.height !== Math.round(r.height * dpr)) {
      this.canvas.width = Math.round(r.width * dpr);
      this.canvas.height = Math.round(r.height * dpr);
    }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w: r.width, h: r.height };
  }

  open(title: string, make: (ctx: MiniCtx) => MiniGame, onDone: (result: unknown) => void, onLeave?: () => void): void {
    this.root.hidden = false;
    this.title.textContent = title;
    this.t = 0;
    this.leave = onLeave ?? null;
    const { w, h } = this.size();
    const turn = ++this.turn;
    const ctx: MiniCtx = {
      g: this.g, w, h, audio: this.audio,
      done: (result) => {
        // a game that has already been left has nothing more to say
        if (turn !== this.turn || !this.game) return;
        onDone(result);
        this.close(false);
      },
    };
    this.game = make(ctx);
    (window as unknown as { __mini: unknown }).__mini = { debug: () => this.game?.debug() ?? null };
  }

  close(left: boolean): void {
    if (!this.game) return;
    this.game = null;
    this.turn++;
    this.root.hidden = true;
    (window as unknown as { __mini: unknown }).__mini = null;
    if (left) this.leave?.();
  }

  /** A tap from a friend who is watching and helping: x and y are fractions of the picture. */
  tapAt(x: number, y: number): void {
    if (!this.game?.tap) return;
    const r = this.canvas.getBoundingClientRect();
    this.game.tap(x * r.width, y * r.height);
  }

  /** returns true when the key was the game's */
  key(k: string, down: boolean): boolean {
    if (!this.game) return false;
    if (k === "Escape" && down) this.close(true);
    else this.game.key?.(k, down);
    return true;
  }

  frame(dt: number): void {
    if (!this.game) return;
    this.t += dt;
    const { w, h } = this.size();
    this.g.clearRect(0, 0, w, h);
    this.game.frame(dt, this.t);
    // where a friend who is watching has pointed
    drawPings(this.g, w, h, dt);
  }
}
