import { type MixingSpec, PAINT_HEX, mixName, recipe } from "../../shared/challenges";
import { type MiniCtx, type MiniGame, FONT, GOLD, INK, PANEL, SOFT, button, inside, wrap } from "./host";

// The paint bench. The Hush has drained a statue gray; it asks for a color,
// and he mixes it: tap a jar to tip it into the bowl, watch what the mix
// becomes, and brush it on when it is right. He can see every mix before he
// commits, so finding out that red and blue make purple is something he
// does, not something he is told.

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

export function paintGame(ctx: MiniCtx, spec: MixingSpec): MiniGame {
  const { g } = ctx;
  let round = 0;
  let bowl: string[] = [];
  let tries = 0;
  let note = "Tap a jar to tip it into the bowl. Two paints make a new color.";
  let noteGood = true;
  let shake = 0;
  let glow = 0;
  let finished = false;
  const mixes: string[][] = [];
  const painted: string[] = [];
  let jars: Array<{ name: string; x: number; y: number; r: number }> = [];
  let brush: ReturnType<typeof button> | null = null;
  let empty: ReturnType<typeof button> | null = null;

  const tip = (name: string) => {
    if (bowl.includes(name)) return;
    bowl = bowl.length >= 2 ? [name] : [...bowl, name];
    ctx.audio.play("flip");
    note = bowl.length === 2 ? `${bowl[0]} and ${bowl[1]} make ${mixName(bowl) === "nothing" ? "mud" : mixName(bowl)}.` : `That is ${name}. Add another, or brush it on.`;
    noteGood = true;
  };
  const apply = () => {
    const want = spec.rounds[round]!;
    if (!bowl.length) {
      note = "The bowl is empty. Tap a jar first.";
      noteGood = false;
      return;
    }
    const made = mixName(bowl);
    if (made === want.want) {
      mixes[round] = bowl.slice();
      painted.push(want.want);
      glow = 1;
      ctx.audio.play("right");
      note = `${bowl.join(" and ")} make ${made}!`.replace(/^./, (c) => c.toUpperCase());
      noteGood = true;
      bowl = [];
      round++;
      if (round >= spec.rounds.length) {
        finished = true;
        setTimeout(() => ctx.done({ mixes, tries }), 1300);
      }
    } else {
      tries++;
      shake = 0.5;
      ctx.audio.play("wrong");
      const need = recipe(want.want);
      note = `That is ${made === "nothing" ? "mud" : made}, not what it asked for. ${need.length > 1 ? `Empty the bowl and try again. One of the paints you need is ${need[0]}.` : `It wants plain ${want.want}.`}`;
      noteGood = false;
    }
  };

  return {
    tap(x, y) {
      if (finished) return;
      for (const j of jars) if (Math.hypot(x - j.x, y - j.y) < j.r * 1.15) return tip(j.name);
      if (inside(brush, x, y)) return apply();
      if (inside(empty, x, y)) {
        bowl = [];
        note = "Bowl emptied.";
        noteGood = true;
      }
    },
    key(k, down) {
      if (!down || finished) return;
      const n = Number(k);
      if (n >= 1 && n <= spec.paints.length) tip(spec.paints[n - 1]!);
      if (k === "Enter" || k === " ") apply();
      if (k === "Backspace") bowl = [];
    },
    debug() {
      return { round, want: spec.rounds[round]?.want ?? null, bowl: bowl.slice(), jars: jars.map((j) => ({ name: j.name, x: j.x, y: j.y })), brush: brush && { x: brush.x + brush.w / 2, y: brush.y + brush.h / 2 }, empty: empty && { x: empty.x + empty.w / 2, y: empty.y + empty.h / 2 }, finished, note };
    },
    frame(dt, t) {
      const { w, h } = ctx;
      shake = Math.max(0, shake - dt);
      glow = Math.max(0, glow - dt * 0.8);
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#0b0f1f");
      bg.addColorStop(1, "#191630");
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.textAlign = "center";
      g.textBaseline = "middle";

      // ---- the statue, on the left: three parts, gray until painted ----
      const sx = w * 0.26 + (shake > 0 ? Math.sin(t * 60) * shake * 14 : 0);
      const sy = h * 0.47;
      const u = Math.min(w * 0.11, h * 0.14);
      const part = (i: number) => (painted[i] ? hex(PAINT_HEX[painted[i]!]!) : "#8f8c95");
      if (glow > 0) {
        const halo = g.createRadialGradient(sx, sy, u, sx, sy, u * 4.4);
        halo.addColorStop(0, `rgba(255,220,140,${glow * 0.5})`);
        halo.addColorStop(1, "rgba(255,220,140,0)");
        g.fillStyle = halo;
        g.fillRect(0, 0, w, h);
      }
      g.fillStyle = "#4a4856";
      g.beginPath();
      g.roundRect(sx - u * 1.5, sy + u * 1.75, u * 3, u * 0.5, 8);
      g.fill();
      g.fillStyle = part(2); // arms
      g.beginPath();
      g.roundRect(sx - u * 1.55, sy - u * 0.5, u * 0.55, u * 1.7, 10);
      g.roundRect(sx + u * 1.0, sy - u * 0.5, u * 0.55, u * 1.7, 10);
      g.fill();
      g.fillStyle = part(0); // body
      g.beginPath();
      g.moveTo(sx - u * 0.85, sy - u * 0.7);
      g.lineTo(sx + u * 0.85, sy - u * 0.7);
      g.lineTo(sx + u * 1.15, sy + u * 1.75);
      g.lineTo(sx - u * 1.15, sy + u * 1.75);
      g.fill();
      g.fillStyle = part(1); // head
      g.beginPath();
      g.arc(sx, sy - u * 1.35, u * 0.72, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "rgba(10,12,24,0.75)";
      g.beginPath();
      g.arc(sx - u * 0.25, sy - u * 1.4, u * 0.09, 0, Math.PI * 2);
      g.arc(sx + u * 0.25, sy - u * 1.4, u * 0.09, 0, Math.PI * 2);
      g.fill();

      // what it is asking for
      const want = spec.rounds[Math.min(round, spec.rounds.length - 1)]!;
      g.font = `800 ${Math.min(30, w * 0.048)}px ${FONT}`;
      g.fillStyle = finished ? "#9dffb0" : GOLD;
      wrap(g, finished ? "Thank you. I remember my colors." : want.ask, w * 0.5, h * 0.08, w * 0.9, 36);
      g.font = `700 14px ${FONT}`;
      g.fillStyle = SOFT;
      g.fillText(`${Math.min(round + 1, spec.rounds.length)} of ${spec.rounds.length}`, sx, sy + u * 2.6);

      // ---- the bowl, in the middle of the bench ----
      const bx = w * 0.66;
      const by = h * 0.42;
      const br = Math.min(w * 0.11, h * 0.15);
      const made = mixName(bowl);
      g.fillStyle = "#2a2838";
      g.beginPath();
      g.ellipse(bx, by + br * 0.25, br * 1.25, br * 0.95, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = bowl.length ? hex(PAINT_HEX[made] ?? PAINT_HEX.nothing!) : "#1a1826";
      g.beginPath();
      g.ellipse(bx, by, br, br * 0.62, 0, 0, Math.PI * 2);
      g.fill();
      g.font = `800 ${Math.min(22, w * 0.036)}px ${FONT}`;
      g.fillStyle = INK;
      g.fillText(bowl.length ? (bowl.length === 2 ? `${bowl[0]} + ${bowl[1]} = ${made === "nothing" ? "mud" : made}` : bowl[0]!) : "empty bowl", bx, by + br * 1.5);

      // ---- the jars ----
      const n = spec.paints.length;
      const jr = Math.min(w * 0.06, h * 0.085, 52);
      const span = Math.min(w * 0.6, n * jr * 2.9);
      jars = spec.paints.map((name, i) => ({ name, x: bx - span / 2 + (span / (n - 1 || 1)) * i, y: h * 0.74, r: jr }));
      for (const j of jars) {
        const inBowl = bowl.includes(j.name);
        g.fillStyle = "#3a3848";
        g.beginPath();
        g.roundRect(j.x - j.r, j.y - j.r * 0.7, j.r * 2, j.r * 1.9, 12);
        g.fill();
        g.fillStyle = hex(PAINT_HEX[j.name]!);
        g.beginPath();
        g.ellipse(j.x, j.y - j.r * 0.7, j.r, j.r * 0.4, 0, 0, Math.PI * 2);
        g.fill();
        if (inBowl) {
          g.strokeStyle = GOLD;
          g.lineWidth = 4;
          g.beginPath();
          g.roundRect(j.x - j.r - 5, j.y - j.r * 1.2, j.r * 2 + 10, j.r * 2.5, 14);
          g.stroke();
        }
        g.font = `800 ${Math.min(18, j.r * 0.42)}px ${FONT}`;
        g.fillStyle = INK;
        g.fillText(j.name, j.x, j.y + j.r * 1.6);
      }

      // ---- the two buttons, and what just happened ----
      if (!finished) {
        brush = button(g, "Brush it on", bx - 150, h * 0.55, 180, 54, { size: 20 });
        empty = button(g, "Empty", bx + 44, h * 0.55, 106, 54, { fill: "rgba(255,255,255,0.12)", ink: INK, size: 18 });
      }
      g.fillStyle = PANEL;
      g.beginPath();
      g.roundRect(w * 0.06, h * 0.88, w * 0.88, h * 0.1, 14);
      g.fill();
      g.font = `700 ${Math.min(19, w * 0.032)}px ${FONT}`;
      g.fillStyle = noteGood ? INK : "#ffd9d2";
      wrap(g, note, w / 2, h * 0.88 + Math.min(24, h * 0.035), w * 0.82, 22);
    },
  };
}
