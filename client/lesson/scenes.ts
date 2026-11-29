// The moving pictures under Bento's lessons, one scene for each kind of lock.
// A scene draws what a line is about (step 0, 1, 2 …) and then, at step -1,
// the turn that is the child's own: something to tap until it is right.
// Everything is drawn in the size it is given, so a phone held upright and a
// wide tablet both get the whole picture.

export interface Scene {
  /** step: which line is being said, or -1 for his turn. t: seconds since that began. */
  draw(g: CanvasRenderingContext2D, w: number, h: number, step: number, t: number): void;
  tap(x: number, y: number, w: number, h: number): void;
  done(): boolean;
  /** where to tap next to get on with his turn, as fractions of the picture (for the proof), or null when it is done */
  hint(): { x: number; y: number } | null;
}

const INK = "#f6ead2";
const SOFT = "#b7a688";
const GOLD = "#ffb454";
const BLUE = "#7fd8ff";
const GREEN = "#9dffb0";
const FONT = 'ui-rounded, "SF Pro Rounded", "Trebuchet MS", system-ui, sans-serif';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (v: number) => {
  const x = clamp(v);
  return x * x * (3 - 2 * x);
};
const size = (w: number, h: number, k = 1) => Math.round(clamp(Math.min(w, h * 1.4) * 0.042, 13, 30) * k);

function backdrop(g: CanvasRenderingContext2D, w: number, h: number): void {
  const sky = g.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h * 0.45, Math.max(w, h) * 0.75);
  sky.addColorStop(0, "#1c2444");
  sky.addColorStop(1, "#070a16");
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  // the faint squared paper of a workshop notebook
  g.strokeStyle = "rgba(255,255,255,0.035)";
  g.lineWidth = 1;
  const s = Math.max(22, Math.round(Math.min(w, h) / 16));
  g.beginPath();
  for (let x = (w / 2) % s; x < w; x += s) {
    g.moveTo(x, 0);
    g.lineTo(x, h);
  }
  for (let y = (h / 2) % s; y < h; y += s) {
    g.moveTo(0, y);
    g.lineTo(w, y);
  }
  g.stroke();
  // It is a page of the Atlas: a border of old paper with a line of gold inside it, and a flourish in
  // each corner, around the picture that has come alive in the middle.
  const m = Math.max(8, Math.min(w, h) * 0.022);
  g.strokeStyle = "#d9c9a3";
  g.lineWidth = m;
  g.strokeRect(m / 2, m / 2, w - m, h - m);
  g.strokeStyle = "rgba(60,40,15,0.55)";
  g.lineWidth = 1;
  g.strokeRect(m, m, w - m * 2, h - m * 2);
  g.strokeStyle = "#c9972f";
  g.lineWidth = 2;
  g.strokeRect(m * 1.7, m * 1.7, w - m * 3.4, h - m * 3.4);
  g.fillStyle = "#c9972f";
  for (const [cx, cy] of [[m * 1.7, m * 1.7], [w - m * 1.7, m * 1.7], [m * 1.7, h - m * 1.7], [w - m * 1.7, h - m * 1.7]] as const) {
    g.beginPath();
    g.moveTo(cx, cy - m * 0.9);
    g.lineTo(cx + m * 0.9, cy);
    g.lineTo(cx, cy + m * 0.9);
    g.lineTo(cx - m * 0.9, cy);
    g.fill();
  }
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, px: number, color = INK, align: CanvasTextAlign = "center"): void {
  g.font = `800 ${px}px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(s, x, y);
}

function glow(g: CanvasRenderingContext2D, color: string, blur: number, fn: () => void): void {
  g.save();
  g.shadowColor = color;
  g.shadowBlur = blur;
  fn();
  g.restore();
}

/** "Tap here" for his turn: a ring that breathes. */
function nudge(g: CanvasRenderingContext2D, x: number, y: number, r: number, t: number): void {
  g.strokeStyle = `rgba(157,255,176,${0.35 + 0.35 * Math.sin(t * 5)})`;
  g.lineWidth = 3;
  g.beginPath();
  g.arc(x, y, r * (1 + 0.08 * Math.sin(t * 5)), 0, Math.PI * 2);
  g.stroke();
}

// ---- the rolling bridge: distance is speed added up over time ----

function flowScene(): Scene {
  const plan = [1, 3, 2, 1];
  const mine = [1, 1, 1];
  const WANT = 6;
  const TOP = 4;
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  // where his three columns stand, as fractions, so a tap and the picture agree
  const col = (i: number) => 0.3 + i * 0.2;
  return {
    draw(g, w, h, step, t) {
      backdrop(g, w, h);
      const c = Math.min(w * 0.11, h * 0.115);
      const base = h * 0.66;
      const px = size(w, h);
      const square = (x: number, y: number, fill: string, edge = "rgba(0,0,0,0.35)") => {
        g.fillStyle = fill;
        g.fillRect(x + 1.5, y + 1.5, c - 3, c - 3);
        g.strokeStyle = edge;
        g.lineWidth = 1.5;
        g.strokeRect(x + 1.5, y + 1.5, c - 3, c - 3);
      };
      if (step === -1) {
        const total = sum(mine);
        mine.forEach((v, i) => {
          const x = w * col(i) - c / 2;
          for (let k = 0; k < TOP; k++) square(x, base - (k + 1) * c, k < v ? GOLD : "rgba(255,255,255,0.05)", k < v ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.12)");
          text(g, String(v), x + c / 2, base + px * 1.1, px * 1.1, v ? GOLD : SOFT);
          text(g, `second ${i + 1}`, x + c / 2, base + px * 2.4, px * 0.62, SOFT);
          if (total < WANT) nudge(g, x + c / 2, base - c * 2, c * 0.9, t + i);
        });
        text(g, `${mine.join(" + ")} = ${total}`, w / 2, h * 0.1, px * 1.5, total === WANT ? GREEN : INK);
        text(g, `the cart must roll ${WANT}`, w / 2, h * 0.1 + px * 1.7, px * 0.75, SOFT);
        return;
      }
      const x0 = w / 2 - (plan.length * c) / 2;
      // the rail under the stack, and the cart running the plan over and over
      const loop = t % 6;
      const rolled = plan.reduce((d, v, i) => d + v * clamp(loop - i), 0);
      const railY = h * 0.86;
      const unit = (w * 0.7) / 8;
      g.strokeStyle = "rgba(255,255,255,0.25)";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(w * 0.15, railY);
      g.lineTo(w * 0.85, railY);
      g.stroke();
      for (let k = 0; k <= 8; k++) {
        g.fillStyle = k === 7 ? BLUE : "rgba(255,255,255,0.3)";
        g.fillRect(w * 0.15 + k * unit - 1, railY - 7, 2, 14);
      }
      text(g, "7", w * 0.15 + 7 * unit, railY + px * 0.95, px * 0.7, BLUE);
      glow(g, GOLD, 14, () => {
        g.fillStyle = GOLD;
        g.fillRect(w * 0.15 + rolled * unit - c * 0.22, railY - c * 0.42, c * 0.44, c * 0.36);
      });
      if (step === 2) {
        // thinner and thinner slices of the same hill: the stack becomes the space under a curve
        const hill = (x: number) => ((7 * Math.PI) / 8) * Math.sin((Math.PI * x) / 4);
        const stage = Math.min(4, Math.floor(t / 1.6));
        const n = 4 * 2 ** stage;
        const smooth = t > 8;
        g.fillStyle = smooth ? "rgba(255,180,84,0.85)" : "rgba(255,180,84,0.7)";
        if (smooth) {
          g.beginPath();
          g.moveTo(x0, base);
          for (let i = 0; i <= 80; i++) g.lineTo(x0 + (i / 80) * 4 * c, base - hill((i / 80) * 4) * c);
          g.lineTo(x0 + 4 * c, base);
          g.fill();
        } else {
          for (let i = 0; i < n; i++) {
            const a = (i / n) * 4;
            const bw = (4 * c) / n;
            const bh = hill(a + 2 / n) * c;
            g.fillRect(x0 + i * bw + 0.5, base - bh, bw - 1, bh);
          }
        }
        g.strokeStyle = INK;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x0 - 8, base);
        g.lineTo(x0 + 4 * c + 8, base);
        g.stroke();
        text(g, smooth ? "distance = the space under the hill" : `${n} slices`, w / 2, h * 0.12, px * 0.85, SOFT);
        if (t > 5) glow(g, GOLD, 16, () => text(g, "d = ∫ v dt", w / 2, h * 0.12 + px * 1.9, px * 1.7, GOLD));
        text(g, "time →", x0 + 4 * c + 12, base + px * 0.9, px * 0.6, SOFT, "left");
        text(g, "speed ↑", x0 - 12, base - 3 * c, px * 0.6, SOFT, "right");
        return;
      }
      // the stack: one column for each second, as tall as that second's speed
      let n = 0;
      plan.forEach((v, i) => {
        const x = x0 + i * c;
        const shown = step === 0 ? v * ease(loop - i) : v;
        for (let k = 0; k < v; k++) {
          n++;
          if (k + 1 > shown + 0.01) continue;
          const lit = step === 1 && n <= Math.floor(t * 2.2);
          square(x, base - (k + 1) * c, lit || step === 0 ? GOLD : "rgba(255,180,84,0.35)");
          if (step === 1 && lit) text(g, String(n), x + c / 2, base - (k + 0.5) * c, px * 0.8, "#2b1d08");
        }
        text(g, String(v), x + c / 2, base + px * 1.0, px, GOLD);
        text(g, `second ${i + 1}`, x + c / 2, base + px * 2.1, px * 0.58, SOFT);
      });
      if (step === 1) {
        const counted = Math.min(7, Math.floor(t * 2.2));
        text(g, counted >= 7 ? "1 + 3 + 2 + 1 = 7 steps" : `${counted}`, w / 2, h * 0.12, px * 1.5, counted >= 7 ? GREEN : INK);
      } else text(g, "speed, second by second", w / 2, h * 0.12, px * 0.9, SOFT);
    },
    tap(x, _y, w) {
      let best = 0;
      mine.forEach((_, i) => {
        if (Math.abs(x / w - col(i)) < Math.abs(x / w - col(best))) best = i;
      });
      if (Math.abs(x / w - col(best)) > 0.1) return;
      mine[best] = mine[best]! >= TOP ? 0 : mine[best]! + 1;
    },
    done: () => sum(mine) === WANT,
    hint() {
      if (sum(mine) === WANT) return null;
      // more squares if he is short; past six, bring the tallest column around to zero
      const i = sum(mine) < WANT ? mine.findIndex((v) => v < TOP) : mine.indexOf(Math.max(...mine));
      return { x: col(Math.max(0, i)), y: 0.45 };
    },
  };
}

// ---- the hall of light: angle in equals angle out ----

function mirrorScene(): Scene {
  const WANT = 10;
  let tilt = -25; // degrees the mirror is turned, in fives
  const rad = (d: number) => (d * Math.PI) / 180;
  /** which way light leaves a mirror tilted by `deg`, coming in along (dx, dy) */
  const bounce = (deg: number, dx: number, dy: number) => {
    const nx = Math.sin(rad(deg));
    const ny = -Math.cos(rad(deg));
    const k = 2 * (dx * nx + dy * ny);
    return { x: dx - k * nx, y: dy - k * ny };
  };
  const place = (w: number, h: number) => {
    const m = { x: w * 0.5, y: h * 0.66 };
    const lamp = { x: w * 0.16, y: h * 0.2 };
    const len = Math.hypot(m.x - lamp.x, m.y - lamp.y);
    const d = { x: (m.x - lamp.x) / len, y: (m.y - lamp.y) / len };
    const reach = Math.min(w, h) * 0.5;
    const to = bounce(WANT, d.x, d.y);
    return { m, lamp, d, reach, gem: { x: m.x + to.x * reach, y: m.y + to.y * reach } };
  };
  const mirror = (g: CanvasRenderingContext2D, x: number, y: number, deg: number, half: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(rad(deg));
    g.fillStyle = "#3a4466";
    g.fillRect(-half, 2, half * 2, 9);
    glow(g, BLUE, 12, () => {
      g.fillStyle = "#cfefff";
      g.fillRect(-half, -3, half * 2, 5);
    });
    g.restore();
  };
  const beam = (g: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number, k = 1) => {
    glow(g, "#ffe9a8", 16, () => {
      g.strokeStyle = "#fff3c4";
      g.lineWidth = 4;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(ax, ay);
      g.lineTo(ax + (bx - ax) * k, ay + (by - ay) * k);
      g.stroke();
    });
  };
  return {
    draw(g, w, h, step, t) {
      backdrop(g, w, h);
      const px = size(w, h);
      if (step === -1) {
        const p = place(w, h);
        const out = bounce(tilt, p.d.x, p.d.y);
        const hit = tilt === WANT;
        // the gem it has to reach
        glow(g, hit ? GREEN : "#b9a6ff", hit ? 30 : 14, () => {
          g.fillStyle = hit ? GREEN : "#b9a6ff";
          g.beginPath();
          g.moveTo(p.gem.x, p.gem.y - 16);
          g.lineTo(p.gem.x + 13, p.gem.y);
          g.lineTo(p.gem.x, p.gem.y + 16);
          g.lineTo(p.gem.x - 13, p.gem.y);
          g.fill();
        });
        g.fillStyle = "#ffd27a";
        g.beginPath();
        g.arc(p.lamp.x, p.lamp.y, 11, 0, Math.PI * 2);
        g.fill();
        beam(g, p.lamp.x, p.lamp.y, p.m.x, p.m.y);
        beam(g, p.m.x, p.m.y, p.m.x + out.x * p.reach * (hit ? 1 : 1.25), p.m.y + out.y * p.reach * (hit ? 1 : 1.25));
        mirror(g, p.m.x, p.m.y, tilt, w * 0.1);
        // the two arrows that turn it
        for (const side of [-1, 1]) {
          const bx = w * (0.5 + side * 0.3);
          const by = h * 0.88;
          g.fillStyle = "rgba(255,255,255,0.1)";
          g.beginPath();
          g.arc(bx, by, px * 1.5, 0, Math.PI * 2);
          g.fill();
          text(g, side < 0 ? "↺" : "↻", bx, by, px * 1.7, INK);
          if (!hit && Math.sign(WANT - tilt) === side) nudge(g, bx, by, px * 1.7, t);
        }
        return;
      }
      const m = { x: w * 0.5, y: h * 0.7 };
      const reach = Math.min(w * 0.42, h * 0.52);
      if (step === 0) {
        // light, minding its own business in a straight line
        const y = h * 0.42;
        beam(g, w * 0.08, y, w * 0.92, y, clamp((t % 3) / 1.6));
        text(g, "a straight line, until something turns it", w / 2, h * 0.16, px * 0.85, SOFT);
        return;
      }
      // angle in, angle out: first one angle held still, then the angle swung to and fro
      const a = step === 1 ? 40 : 42 + 26 * Math.sin(t * 0.9);
      const inn = { x: -Math.sin(rad(a)), y: -Math.cos(rad(a)) };
      const out = { x: Math.sin(rad(a)), y: -Math.cos(rad(a)) };
      const grow = step === 1 ? t / 1.2 : 2;
      mirror(g, m.x, m.y, 0, w * 0.22);
      // the line standing straight up from the glass
      g.setLineDash([7, 7]);
      g.strokeStyle = "rgba(255,255,255,0.5)";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(m.x, m.y);
      g.lineTo(m.x, m.y - reach * 1.05);
      g.stroke();
      g.setLineDash([]);
      beam(g, m.x + inn.x * reach, m.y + inn.y * reach, m.x, m.y, clamp(grow));
      if (grow > 1) beam(g, m.x, m.y, m.x + out.x * reach, m.y + out.y * reach, clamp(grow - 1));
      if (grow > 1.6) {
        const r = reach * 0.34;
        for (const side of [-1, 1]) {
          g.strokeStyle = side < 0 ? GOLD : BLUE;
          g.lineWidth = 4;
          g.beginPath();
          g.arc(m.x, m.y, r, -Math.PI / 2, -Math.PI / 2 + side * rad(a), side < 0);
          g.stroke();
          const mid = rad(a) / 2;
          text(g, `${Math.round(a)}°`, m.x + side * Math.sin(mid) * r * 1.55, m.y - Math.cos(mid) * r * 1.55, px * 1.05, side < 0 ? GOLD : BLUE);
        }
        text(g, "angle in", m.x - reach * 0.75, m.y - reach * 1.05, px * 0.7, GOLD);
        text(g, "angle out", m.x + reach * 0.75, m.y - reach * 1.05, px * 0.7, BLUE);
      }
      if (step === 2) glow(g, GOLD, 14, () => text(g, "θ in = θ out", w / 2, h * 0.1, px * 1.5, GOLD));
    },
    tap(x, _y, w) {
      if (Math.abs(x / w - 0.5) < 0.08) return;
      tilt = clamp(tilt + (x < w / 2 ? -5 : 5), -40, 40);
    },
    done: () => tilt === WANT,
    hint: () => (tilt === WANT ? null : { x: tilt < WANT ? 0.8 : 0.2, y: 0.88 }),
  };
}

// ---- the number maze: multiples are jumps, and rows ----

function stonesScene(): Scene {
  let rows = 0;
  const WANT = 4;
  const dot = (g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  return {
    draw(g, w, h, step, t) {
      backdrop(g, w, h);
      const px = size(w, h);
      if (step === 0) {
        // jumps of three along a line: where they land are the multiples of three
        const y = h * 0.62;
        const x0 = w * 0.1;
        const unit = (w * 0.8) / 12;
        const at = (t * 1.1) % 5.5; // how many jumps so far
        g.strokeStyle = "rgba(255,255,255,0.3)";
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(x0, y);
        g.lineTo(x0 + 12 * unit, y);
        g.stroke();
        for (let k = 0; k <= 12; k++) {
          const landed = k > 0 && k % 3 === 0 && at >= k / 3;
          g.fillStyle = landed ? GOLD : "rgba(255,255,255,0.35)";
          g.fillRect(x0 + k * unit - 1.5, y - 8, 3, 16);
          text(g, String(k), x0 + k * unit, y + px * 1.2, px * (landed ? 1.1 : 0.7), landed ? GOLD : SOFT);
        }
        for (let j = 0; j < Math.min(4, Math.ceil(at)); j++) {
          const k = clamp(at - j);
          g.strokeStyle = BLUE;
          g.lineWidth = 3;
          g.beginPath();
          g.arc(x0 + (j * 3 + 1.5) * unit, y, 1.5 * unit, Math.PI, Math.PI + Math.PI * k);
          g.stroke();
        }
        const j = Math.min(3, Math.floor(at));
        const k = at >= 4 ? 1 : at - j;
        const hop = Math.PI * (1 - k);
        glow(g, GOLD, 16, () => dot(g, x0 + (j * 3 + 1.5) * unit + Math.cos(hop) * 1.5 * unit, y - Math.sin(hop) * 1.5 * unit, px * 0.45, GOLD));
        text(g, "jumps of 3", w / 2, h * 0.14, px * 0.9, SOFT);
        return;
      }
      const cols = step === 1 ? 4 : 5;
      const count = step === 1 ? 3 : rows;
      const gap = Math.min((w * 0.6) / cols, (h * 0.5) / Math.max(4, count + 0.5));
      const x0 = w / 2 - ((cols - 1) * gap) / 2;
      const y0 = h * 0.3;
      if (step === 1) {
        // three rows of four; then the same dots read as four columns of three
        const turned = t > 4.5;
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 4; c++) {
            if (!turned && t < r * 0.9 + c * 0.12) continue;
            dot(g, x0 + c * gap, y0 + r * gap, gap * 0.28, turned ? [GOLD, BLUE, GREEN, "#ff8a7a"][c]! : [GOLD, BLUE, GREEN][r]!);
          }
        }
        g.strokeStyle = "rgba(255,255,255,0.35)";
        g.lineWidth = 2;
        if (turned) for (let c = 0; c < 4; c++) g.strokeRect(x0 + c * gap - gap * 0.42, y0 - gap * 0.42, gap * 0.84, 2 * gap + gap * 0.84);
        else for (let r = 0; r < Math.min(3, Math.floor(t / 0.9)); r++) g.strokeRect(x0 - gap * 0.42, y0 + r * gap - gap * 0.42, 3 * gap + gap * 0.84, gap * 0.84);
        text(g, turned ? "4 rows of 3 = 12" : "3 rows of 4 = 12", w / 2, h * 0.12, px * 1.4, turned ? BLUE : GOLD);
        text(g, turned ? "4 × 3" : "3 × 4", w / 2, h * 0.12 + px * 1.8, px, SOFT);
        return;
      }
      for (let r = 0; r < rows; r++) for (let c = 0; c < 5; c++) dot(g, x0 + c * gap, y0 + r * gap, gap * 0.28, [GOLD, BLUE, GREEN, "#ff8a7a"][r % 4]!);
      text(g, rows ? `${rows} × 5 = ${rows * 5}` : "tap to add a row of 5", w / 2, h * 0.12, px * 1.4, rows === WANT ? GREEN : INK);
      text(g, "you need 20", w / 2, h * 0.12 + px * 1.7, px * 0.75, SOFT);
      if (rows < WANT) nudge(g, w / 2, y0 + rows * gap, gap * 0.6, t);
    },
    tap() {
      rows = rows >= WANT ? 0 : rows + 1;
    },
    done: () => rows === WANT,
    hint: () => (rows === WANT ? null : { x: 0.5, y: 0.5 }),
  };
}

// ---- the paint bench: three colors make the rest ----

function paintScene(): Scene {
  const PAINT = { red: "#e5484d", yellow: "#ffd23f", blue: "#3b82f6" } as const;
  type Name = keyof typeof PAINT;
  const MIX: Record<string, [string, string]> = { "red+yellow": ["orange", "#ff8a2a"], "blue+yellow": ["green", "#3fae49"], "blue+red": ["purple", "#8b5cf6"] };
  const names: Name[] = ["red", "yellow", "blue"];
  const mixOf = (a: string, b: string) => MIX[[a, b].sort().join("+")]!;
  let picked: Name[] = [];
  const blob = (g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, t: number) => {
    glow(g, color, 18, () => {
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(x, y, r * (1 + 0.04 * Math.sin(t * 3)), r * (1 - 0.04 * Math.sin(t * 3)), 0, 0, Math.PI * 2);
      g.fill();
    });
  };
  const potX = (i: number) => 0.24 + i * 0.26;
  return {
    draw(g, w, h, step, t) {
      backdrop(g, w, h);
      const px = size(w, h);
      const r = Math.min(w * 0.085, h * 0.11);
      if (step === 0) {
        names.forEach((n, i) => {
          blob(g, w * potX(i), h * 0.46, r * (1 + 0.1 * Math.sin(t * 2 + i * 2)), PAINT[n], t + i);
          text(g, n, w * potX(i), h * 0.46 + r * 1.7, px, PAINT[n]);
        });
        text(g, "the three primary colors", w / 2, h * 0.14, px * 0.95, SOFT);
        return;
      }
      if (step === 1) {
        // each pair in turn slides together and becomes something new
        const pairs: Array<[Name, Name]> = [["red", "yellow"], ["yellow", "blue"], ["blue", "red"]];
        const which = Math.floor(t / 3) % 3;
        const k = ease(((t % 3) - 0.3) / 1.1);
        const [a, b] = pairs[which]!;
        const [name, color] = mixOf(a, b);
        const cx = w / 2;
        const cy = h * 0.48;
        if (k < 1) {
          blob(g, cx - r * 2.4 * (1 - k), cy, r, PAINT[a], t);
          blob(g, cx + r * 2.4 * (1 - k), cy, r, PAINT[b], t + 1);
        } else blob(g, cx, cy, r * 1.35, color, t);
        text(g, `${a} + ${b}`, cx, h * 0.14, px * 1.2, INK);
        if (k >= 1) glow(g, color, 14, () => text(g, `= ${name}`, cx, cy + r * 2.2, px * 1.5, color));
        return;
      }
      names.forEach((n, i) => {
        const on = picked.includes(n);
        blob(g, w * potX(i), h * 0.34, r * (on ? 0.8 : 1), PAINT[n], t + i);
        text(g, n, w * potX(i), h * 0.34 + r * 1.6, px * 0.9, on ? SOFT : PAINT[n]);
        if (picked.length < 2 && !on && (n === "yellow" || n === "blue")) nudge(g, w * potX(i), h * 0.34, r * 1.25, t + i);
      });
      // the bowl, and what is in it
      const made = picked.length === 2 ? mixOf(picked[0]!, picked[1]!) : null;
      g.strokeStyle = "rgba(255,255,255,0.4)";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(w / 2, h * 0.74, r * 1.5, 0, Math.PI);
      g.stroke();
      if (picked.length) blob(g, w / 2, h * 0.76, r * 0.95, made ? made[1] : PAINT[picked[0]!], t);
      text(g, made ? `${picked[0]} + ${picked[1]} = ${made[0]}` : "make green", w / 2, h * 0.12, px * 1.3, made ? (made[0] === "green" ? GREEN : "#ffd9d2") : INK);
      if (made && made[0] !== "green") text(g, "not green yet. tap a paint again to take it out", w / 2, h * 0.12 + px * 1.6, px * 0.7, SOFT);
    },
    tap(x, y, w, h) {
      if (y > h * 0.6) return;
      let best = 0;
      names.forEach((_, i) => {
        if (Math.abs(x / w - potX(i)) < Math.abs(x / w - potX(best))) best = i;
      });
      const n = names[best]!;
      // a paint tapped again comes back out of the bowl
      if (picked.includes(n)) picked = picked.filter((p) => p !== n);
      else if (picked.length < 2) picked.push(n);
    },
    done: () => picked.length === 2 && mixOf(picked[0]!, picked[1]!)[0] === "green",
    hint() {
      if (picked.length === 2 && mixOf(picked[0]!, picked[1]!)[0] === "green") return null;
      const n: Name = picked.includes("red") ? "red" : picked.includes("yellow") ? "blue" : "yellow";
      return { x: potX(names.indexOf(n)), y: 0.34 };
    },
  };
}

// ---- the Lantern Run: multiplying is adding in a hurry ----

function raceScene(): Scene {
  let at = 0;
  let jumps = 0;
  const WANT = 10;
  const line = (g: CanvasRenderingContext2D, w: number, y: number, max: number, every: number, lit: (k: number) => boolean, px: number) => {
    const x0 = w * 0.1;
    const unit = (w * 0.8) / max;
    g.strokeStyle = "rgba(255,255,255,0.3)";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x0, y);
    g.lineTo(x0 + max * unit, y);
    g.stroke();
    for (let k = 0; k <= max; k++) {
      const big = k % every === 0;
      g.fillStyle = lit(k) ? GOLD : `rgba(255,255,255,${big ? 0.45 : 0.2})`;
      g.fillRect(x0 + k * unit - 1.5, y - (big ? 10 : 5), 3, big ? 20 : 10);
      if (big) text(g, String(k), x0 + k * unit, y + px * 1.3, px * (lit(k) ? 1.1 : 0.75), lit(k) ? GOLD : SOFT);
    }
    return { x0, unit };
  };
  const car = (g: CanvasRenderingContext2D, x: number, y: number, s: number) => {
    glow(g, "#ff6b6b", 14, () => {
      g.fillStyle = "#d8232e";
      g.beginPath();
      g.roundRect(x - s, y - s * 0.55, s * 2, s * 0.55, s * 0.15);
      g.roundRect(x - s * 0.55, y - s * 0.95, s * 1.1, s * 0.5, s * 0.2);
      g.fill();
    });
    g.fillStyle = "#15161c";
    g.beginPath();
    g.arc(x - s * 0.55, y, s * 0.24, 0, Math.PI * 2);
    g.arc(x + s * 0.55, y, s * 0.24, 0, Math.PI * 2);
    g.fill();
  };
  return {
    draw(g, w, h, step, t) {
      backdrop(g, w, h);
      const px = size(w, h);
      if (step === 0) {
        // three lots of four, sliding in one after another
        const c = Math.min(w * 0.05, h * 0.09);
        for (let grp = 0; grp < 3; grp++) {
          const k = ease(t - grp * 0.9);
          const gx = w / 2 + (grp - 1) * c * 5.4 + (1 - k) * w * 0.6;
          for (let i = 0; i < 4; i++) {
            g.fillStyle = [GOLD, BLUE, GREEN][grp]!;
            g.fillRect(gx - c * 2 + i * c + 2, h * 0.5, c - 4, c - 4);
          }
          if (k > 0.9) text(g, "4", gx, h * 0.5 + c * 1.9, px * 1.1, [GOLD, BLUE, GREEN][grp]!);
          if (grp < 2 && t > (grp + 1) * 0.9 + 0.6) text(g, "+", gx + c * 2.7, h * 0.5 + c * 1.9, px * 1.1, INK);
        }
        text(g, "3 × 4", w / 2, h * 0.16, px * 1.8, INK);
        if (t > 3.2) text(g, "= 4 + 4 + 4 = 12", w / 2, h * 0.16 + px * 2.2, px * 1.2, GREEN);
        return;
      }
      const y = h * 0.64;
      if (step === 1) {
        const hop = (t * 0.9) % 4.4; // jumps so far
        const done = Math.min(3, Math.floor(hop));
        const { x0, unit } = line(g, w, y, 12, 4, (k) => k > 0 && k % 4 === 0 && k / 4 <= done, px);
        const k = hop >= 3 ? 0 : hop - done;
        const arc = Math.PI * (1 - k);
        const cx = hop >= 3 ? x0 + 12 * unit : x0 + (done * 4 + 2) * unit + Math.cos(arc) * 2 * unit;
        const cy = hop >= 3 ? y - 14 : y - 14 - Math.sin(arc) * 2 * unit * 0.6;
        car(g, cx, cy, px * 0.9);
        text(g, "3 jumps of 4", w / 2, h * 0.16, px * 1.3, INK);
        if (hop >= 3) text(g, "3 × 4 = 12", w / 2, h * 0.16 + px * 1.9, px * 1.3, GREEN);
        return;
      }
      const { x0, unit } = line(g, w, y, 15, 5, (k) => k > 0 && k <= at && k % 5 === 0, px);
      car(g, x0 + at * unit, y - 14, px * 0.9);
      text(g, "2 × 5", w / 2, h * 0.14, px * 1.8, INK);
      text(g, jumps ? `${jumps} ${jumps === 1 ? "jump" : "jumps"} of 5 = ${at}` : "tap to jump 5", w / 2, h * 0.14 + px * 2.1, px, at === WANT ? GREEN : SOFT);
      if (at < WANT) nudge(g, x0 + (at + 5) * unit, y, px * 1.3, t);
    },
    tap() {
      if (at >= WANT) return;
      at += 5;
      jumps++;
    },
    done: () => at === WANT,
    hint: () => (at === WANT ? null : { x: 0.5, y: 0.5 }),
  };
}

/** by kind of lock */
export const SCENES: Record<string, () => Scene> = { flow: flowScene, mirrors: mirrorScene, ratchet: stonesScene, mixing: paintScene, race: raceScene };
