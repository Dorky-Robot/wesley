import type { EchoSpec } from "../../shared/challenges";
import { type MiniCtx, type MiniGame, FONT, INK, PANEL, button, inside, wrap } from "./host";

// An Echo's memory, as a strip of film with its four frames fallen out. He
// puts the pictures back on the strip and runs it. Where a frame is in the
// wrong place the film jumps there, that frame and the ones after it fall
// back to the table, and the Echo says why. When it runs clean it plays
// through as a tiny film, with the Echo telling what happened.
//
// It used to be four cards of words, swapped until they read right (Felix,
// 2026-11-28: "the games still feel lame. like the fixing the order. maybe
// instead of words they are interactive sorting games or mini video
// lessons"). Every step now has a picture; the words are its caption.

type Box = { x: number; y: number; w: number; h: number };

/** One step's picture: an emoji, a swatch of color, or a short number. */
export function drawIcon(g: CanvasRenderingContext2D, icon: string | undefined, x: number, y: number, size: number): void {
  if (!icon) return;
  if (icon.startsWith("#")) {
    g.fillStyle = icon;
    g.strokeStyle = "rgba(0,0,0,0.35)";
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(x - size * 0.5, y - size * 0.5, size, size, size * 0.18);
    g.fill();
    g.stroke();
    return;
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  // a number is drawn as a number; anything else is a picture
  const digits = /^[0-9]+$/.test(icon);
  g.font = digits ? `900 ${size * 0.8}px ${FONT}` : `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  g.fillStyle = "#33261a";
  g.fillText(icon, x, y + size * 0.06);
}

export function memoryGame(ctx: MiniCtx, spec: EchoSpec): MiniGame {
  const { g } = ctx;
  const e = spec.echo;
  const n = spec.shown.length;
  const icons = e.memory.icons ?? [];
  // slot[k] is which card lies in frame k of the strip, or -1; a card's step is spec.shown[card]
  const slot: number[] = Array(n).fill(-1);
  let tries = 0;
  let note = "Tap a picture to put it on the film, first on the left. Tap a frame to take it back.";
  let noteGood = true;
  // running the film: which frame the light is on, and whether it ran clean
  let run: { at: number; t: number; bad: number } | null = null;
  let finished = false;
  let show = 0; // seconds into the finished film
  let shake = 0;
  let frames: Box[] = [];
  let tray: Array<Box | null> = [];
  let play: Box | null = null;
  const stepIn = (k: number) => (slot[k]! >= 0 ? spec.shown[slot[k]!]! : -1);
  const placed = (card: number) => slot.includes(card);

  const tapCard = (card: number) => {
    if (finished || run || placed(card)) return;
    const k = slot.indexOf(-1);
    if (k < 0) return;
    slot[k] = card;
    ctx.audio.play("flip");
  };
  const tapFrame = (k: number) => {
    if (finished || run || slot[k]! < 0) return;
    slot[k] = -1;
    ctx.audio.play("flip");
  };
  const start = () => {
    if (finished || run || slot.includes(-1)) return;
    const bad = slot.findIndex((_, k) => stepIn(k) !== k);
    run = { at: 0, t: 0, bad };
  };

  return {
    tap(x, y) {
      const c = tray.findIndex((b) => !!b && inside(b, x, y));
      if (c >= 0) return tapCard(c);
      const k = frames.findIndex((b) => inside(b, x, y));
      if (k >= 0) return tapFrame(k);
      if (inside(play, x, y)) start();
    },
    key(k, down) {
      if (!down) return;
      const i = Number(k);
      if (i >= 1 && i <= n) tapCard(i - 1);
      if (k === "Enter" || k === " ") start();
    },
    debug() {
      const mid = (b: Box | null) => b && { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      return {
        steps: slot.map((_, k) => stepIn(k)),
        // where each card lies on the table (null once it is on the film), and which step it carries
        cards: tray.map(mid), carries: spec.shown.slice(), frames: frames.map(mid), ask: mid(play),
        full: !slot.includes(-1), running: !!run, finished, tries, note,
      };
    },
    frame(dt, t) {
      const { w, h } = ctx;
      shake = Math.max(0, shake - dt);
      // ---- the film, running ----
      if (run) {
        run.t += dt;
        if (run.t > 0.55) {
          run.t = 0;
          if (run.at === run.bad) {
            // it jumps here: this frame and every one after it falls back to the table
            for (let k = run.bad; k < n; k++) slot[k] = -1;
            tries++;
            shake = 0.6;
            note = `The film jumps at picture ${run.bad + 1}. ${e.memory.why}`;
            noteGood = false;
            ctx.audio.play("wrong");
            ctx.audio.speak(e.memory.why);
            run = null;
          } else if (run.at === n - 1) {
            run = null;
            finished = true;
            // the `why` is a hint for a wrong try (often a question): a clean run gets the film told back instead
            note = `Yes! That is how it went: ${e.memory.steps.join(", then ").toLowerCase()}. I remember now.`;
            noteGood = true;
            ctx.audio.play("right");
            setTimeout(() => ctx.done({ order: slot.slice(), tries }), 4400);
          } else {
            run.at++;
            ctx.audio.play("talk");
          }
        }
      }
      if (finished) show += dt;

      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#0b0f1f");
      bg.addColorStop(1, "#1b1528");
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.textAlign = "center";
      g.textBaseline = "middle";

      // the Echo, and what they ask
      const hue = e.hue * 360;
      const pr = Math.min(30, h * 0.045);
      const py = h * 0.07;
      const halo = g.createRadialGradient(w / 2, py, pr * 0.4, w / 2, py, pr * 3);
      halo.addColorStop(0, `hsla(${hue},80%,70%,${0.5 + Math.sin(t * 2.4) * 0.12})`);
      halo.addColorStop(1, `hsla(${hue},80%,70%,0)`);
      g.fillStyle = halo;
      g.fillRect(w / 2 - pr * 3, py - pr * 3, pr * 6, pr * 6);
      g.fillStyle = `hsl(${hue},70%,72%)`;
      g.beginPath();
      g.arc(w / 2, py, pr, 0, Math.PI * 2);
      g.fill();
      g.font = `700 ${Math.min(20, w * 0.034)}px ${FONT}`;
      g.fillStyle = INK;
      wrap(g, e.memory.ask, w / 2, py + pr + 22, w * 0.86, 24);

      // ---- the strip: four frames between two rows of sprocket holes ----
      const gap = Math.min(14, w * 0.018);
      const fw = Math.min(210, (w * 0.94 - gap * (n + 1)) / n);
      // two rows of pictures have to fit between what the Echo asks and what they say below
      const fh = Math.min(fw * 0.92, (h * 0.875 - h * 0.3 - 54) / 2);
      const sw = fw * n + gap * (n + 1);
      const sx = w / 2 - sw / 2;
      const sy = h * 0.3;
      const jig = shake > 0 ? Math.sin(t * 60) * shake * 9 : 0;
      g.fillStyle = "#16130f";
      g.beginPath();
      g.roundRect(sx + jig, sy - 16, sw, fh + 32, 8);
      g.fill();
      g.fillStyle = "#0b0f1f";
      for (let i = 0; i < n * 4; i++) {
        const hx = sx + jig + 8 + (i + 0.5) * ((sw - 16) / (n * 4));
        g.fillRect(hx - 5, sy - 12, 10, 7);
        g.fillRect(hx - 5, sy + fh + 5, 10, 7);
      }
      frames = slot.map((_, k) => ({ x: sx + gap + k * (fw + gap), y: sy, w: fw, h: fh }));
      const picture = (b: Box, card: number, lit: "good" | "bad" | "" = "", lift = 0) => {
        const step = spec.shown[card]!;
        g.fillStyle = lit === "good" ? "#dff7e2" : "#f4ead0";
        g.beginPath();
        g.roundRect(b.x, b.y + lift, b.w, b.h, 10);
        g.fill();
        g.lineWidth = lit ? 5 : 2;
        g.strokeStyle = lit === "good" ? "#3fbf5f" : lit === "bad" ? "#ff6b5a" : "rgba(0,0,0,0.25)";
        g.stroke();
        drawIcon(g, icons[step], b.x + b.w / 2, b.y + lift + b.h * 0.4, Math.min(b.w, b.h) * 0.46);
        g.fillStyle = "#33261a";
        g.font = `800 ${Math.max(11, Math.min(17, b.w * 0.095))}px ${FONT}`;
        g.textAlign = "center";
        wrap(g, e.memory.steps[step]!, b.x + b.w / 2, b.y + lift + b.h * 0.8, b.w * 0.9, Math.max(13, Math.min(19, b.w * 0.105)));
      };
      frames.forEach((b, k) => {
        const fb = { ...b, x: b.x + jig };
        if (slot[k]! < 0) {
          g.fillStyle = "rgba(255,255,255,0.05)";
          g.beginPath();
          g.roundRect(fb.x, fb.y, fb.w, fb.h, 10);
          g.fill();
          g.setLineDash([8, 8]);
          g.strokeStyle = "rgba(255,255,255,0.25)";
          g.lineWidth = 2;
          g.stroke();
          g.setLineDash([]);
          g.fillStyle = "rgba(255,255,255,0.3)";
          g.font = `900 ${fb.h * 0.36}px ${FONT}`;
          g.fillText(String(k + 1), fb.x + fb.w / 2, fb.y + fb.h / 2);
        } else {
          const lit = finished ? "good" : run ? (k < run.at ? "good" : k === run.at ? (k === run.bad && run.t > 0.3 ? "bad" : "good") : "") : "";
          // the finished film lifts each frame in turn, like a light passing behind it
          const lift = finished && Math.floor(show / 1.1) % n === k ? -10 : 0;
          picture(fb, slot[k]!, lit, lift);
        }
      });

      // ---- the table: the pictures still to place ----
      const ty = sy + fh + 44;
      tray = spec.shown.map((_, c) => (placed(c) ? null : { x: sx + gap + c * (fw + gap), y: ty, w: fw, h: fh }));
      tray.forEach((b, c) => {
        if (b) picture(b, c, "", Math.sin(t * 2 + c) * 3);
      });
      const full = !slot.includes(-1);
      play = full && !finished && !run ? button(g, "▶  Run the film", w / 2 - 140, ty + fh * 0.3, 280, 62, { size: 22 }) : null;

      g.fillStyle = PANEL;
      g.beginPath();
      g.roundRect(w * 0.05, h * 0.875, w * 0.9, h * 0.11, 14);
      g.fill();
      g.font = `700 ${Math.min(17, w * 0.028)}px ${FONT}`;
      g.fillStyle = noteGood ? (finished ? "#9dffb0" : INK) : "#ffd9d2";
      wrap(g, note, w / 2, h * 0.875 + Math.min(22, h * 0.03), w * 0.84, 20);
    },
  };
}
