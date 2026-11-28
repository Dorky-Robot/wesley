import type { EchoSpec } from "../../shared/challenges";
import { type MiniCtx, type MiniGame, FONT, GOLD, INK, PANEL, SOFT, button, inside, wrap } from "./host";

// An Echo's memories, as four cards on a table. They are out of order; he
// taps two to swap them until the row reads first to last, then asks the
// Echo. Cards already in the right place light up, and the Echo gives a
// hint in their own voice, so a wrong try narrows it down instead of
// starting over.

export function memoryGame(ctx: MiniCtx, spec: EchoSpec): MiniGame {
  const { g } = ctx;
  const e = spec.echo;
  // row[k] is which card lies in place k; a card's step is spec.shown[card]
  const row = spec.shown.map((_, i) => i);
  let picked = -1;
  let tries = 0;
  let checked = false;
  let finished = false;
  let note = "Tap two cards to swap them. Put them in order, first on the left.";
  let noteGood = true;
  let shake = 0;
  let boxes: Array<{ x: number; y: number; w: number; h: number }> = [];
  let ask: ReturnType<typeof button> | null = null;
  const right = (k: number) => spec.shown[row[k]!] === k;

  const tapCard = (k: number) => {
    if (finished) return;
    checked = false;
    if (picked < 0) picked = k;
    else if (picked === k) picked = -1;
    else {
      [row[picked], row[k]] = [row[k]!, row[picked]!];
      picked = -1;
      ctx.audio.play("flip");
    }
  };
  const check = () => {
    if (finished) return;
    checked = true;
    if (row.every((_, k) => right(k))) {
      finished = true;
      note = "Yes! That is how it went. I remember now.";
      noteGood = true;
      ctx.audio.play("right");
      setTimeout(() => ctx.done({ order: row.slice(), tries }), 1500);
    } else {
      tries++;
      shake = 0.5;
      const n = row.filter((_, k) => right(k)).length;
      note = `${n === 0 ? "None of them is in its place yet." : n === 1 ? "One of them is right where it belongs." : `${n} of them are right where they belong.`} ${e.memory.why}`;
      noteGood = false;
      ctx.audio.play("wrong");
    }
  };

  return {
    tap(x, y) {
      const k = boxes.findIndex((b) => inside(b, x, y));
      if (k >= 0) return tapCard(k);
      if (inside(ask, x, y)) check();
    },
    key(k, down) {
      if (!down) return;
      const n = Number(k);
      if (n >= 1 && n <= row.length) tapCard(n - 1);
      if (k === "Enter" || k === " ") check();
    },
    debug() {
      return { row: row.slice(), steps: row.map((c) => spec.shown[c]!), cards: boxes.map((b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })), ask: ask && { x: ask.x + ask.w / 2, y: ask.y + ask.h / 2 }, finished, tries, note };
    },
    frame(dt, t) {
      const { w, h } = ctx;
      shake = Math.max(0, shake - dt);
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#0b0f1f");
      bg.addColorStop(1, "#1b1528");
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.textAlign = "center";
      g.textBaseline = "middle";

      // the Echo, glowing faintly at the head of the table
      const hue = e.hue * 360;
      const px = w * 0.5;
      const py = h * 0.13;
      const pr = Math.min(46, h * 0.07);
      const halo = g.createRadialGradient(px, py, pr * 0.4, px, py, pr * 3);
      halo.addColorStop(0, `hsla(${hue},80%,70%,${0.5 + Math.sin(t * 2.4) * 0.12})`);
      halo.addColorStop(1, `hsla(${hue},80%,70%,0)`);
      g.fillStyle = halo;
      g.fillRect(px - pr * 3, py - pr * 3, pr * 6, pr * 6);
      g.fillStyle = `hsl(${hue},70%,72%)`;
      g.beginPath();
      g.arc(px, py, pr, 0, Math.PI * 2);
      g.fill();
      g.font = `800 ${Math.min(22, w * 0.036)}px ${FONT}`;
      g.fillStyle = GOLD;
      g.fillText(e.who, px, py + pr + 20);
      g.font = `700 13px ${FONT}`;
      g.fillStyle = SOFT;
      g.fillText(e.where, px, py + pr + 42);
      g.font = `700 ${Math.min(21, w * 0.034)}px ${FONT}`;
      g.fillStyle = INK;
      wrap(g, e.memory.ask, px, py + pr + 74, w * 0.84, 26);

      // the four cards
      const n = row.length;
      const gap = Math.min(18, w * 0.02);
      const cw = Math.min(220, (w * 0.92 - gap * (n - 1)) / n);
      const ch = Math.min(h * 0.26, cw * 0.95);
      const x0 = w / 2 - (cw * n + gap * (n - 1)) / 2;
      const cy = h * 0.52;
      boxes = row.map((_, k) => ({ x: x0 + k * (cw + gap), y: cy - ch / 2, w: cw, h: ch }));
      boxes.forEach((b, k) => {
        const good = checked && right(k);
        const bad = checked && !right(k);
        const lift = picked === k ? -12 : 0;
        const jig = bad && shake > 0 ? Math.sin(t * 50 + k) * shake * 10 : 0;
        g.fillStyle = good || finished ? "#1f5a34" : "#f4ead0";
        g.beginPath();
        g.roundRect(b.x + jig, b.y + lift, b.w, b.h, 14);
        g.fill();
        g.lineWidth = picked === k ? 5 : 3;
        g.strokeStyle = picked === k ? GOLD : good || finished ? "#9dffb0" : bad ? "#ff8a7a" : "rgba(0,0,0,0.25)";
        g.stroke();
        g.fillStyle = good || finished ? "#d6ffd9" : "#33261a";
        g.font = `800 ${Math.min(20, cw * 0.115)}px ${FONT}`;
        wrap(g, e.memory.steps[spec.shown[row[k]!]!]!, b.x + b.w / 2 + jig, b.y + b.h * 0.42 + lift, b.w * 0.86, Math.min(24, cw * 0.14));
        // its place in the row
        g.fillStyle = SOFT;
        g.font = `800 15px ${FONT}`;
        g.fillText(["first", "second", "third", "last"][k] ?? String(k + 1), b.x + b.w / 2, b.y + b.h + 20);
      });

      if (!finished) ask = button(g, `Ask ${e.who.split(",")[0]}`, w / 2 - 130, h * 0.74, 260, 58, { size: 21 });
      g.fillStyle = PANEL;
      g.beginPath();
      g.roundRect(w * 0.06, h * 0.87, w * 0.88, h * 0.11, 14);
      g.fill();
      g.font = `700 ${Math.min(18, w * 0.03)}px ${FONT}`;
      g.fillStyle = noteGood ? INK : "#ffd9d2";
      wrap(g, note, w / 2, h * 0.87 + Math.min(22, h * 0.032), w * 0.82, 21);
    },
  };
}
