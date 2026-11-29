import { type RaceSpec, RACE, raceThrow } from "../../shared/challenges";
import type { CarDef } from "../../shared/cars";
import { type MiniCtx, type MiniGame, FONT, GOLD, INK, PANEL, SOFT, button, inside, wrap } from "./host";

// The Lantern Run. A track that drops away into the Deep, and beside him one
// of his own crew, by name, who would very much like to win. He drives the
// car he chose in the garage; until he has one, an old mine cart. Every
// stretch the track is broken by a gap. Each lane has a ramp before it, and
// the three ramps are different lengths; the car also has three gears. How
// far it flies is the ramp taken once for each gear, and he is shown where
// that lands before he gets there: a ghost of the jump, drawn ahead. A jump
// that lands on the far lip is a burst of speed; short, and he drops into
// the gap; long, and he bounces in the rough. Rocks to swerve around, coins
// to scoop up. First through the far gate wins. Nothing on it is a sum.
//
// It is a racing game first (Wesley likes racing cars), drawn the old way: a
// flat road and things on it, each scaled by how far away it is.

const LANES = [-1, 0, 1];
const STRETCH = 170; // track between one gap and the next
const UNIT = 5; // how much track one length of ramp, in first gear, carries the car over
const BASE = 31;
const BOOST = 17;
const STALL = 15;

interface Thing { z: number; lane: number; kind: "rock" | "coin"; hit?: boolean }

/** What he drives and whom he races. */
export interface Ride { car: CarDef | null; rival: { name: string; car: CarDef } }

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

export function raceGame(ctx: MiniCtx, spec: RaceSpec, ride: Ride): MiniGame {
  const them = ride.rival.name;
  const { g } = ctx;
  const length = spec.jumps.length * STRETCH + 150;
  let s = 0; // how far down the rail
  let rival = 0;
  let x = 0; // where the cart is across the rail, -1..1
  let lane = 1; // which lane he is steering for (index into LANES)
  let boost = 0;
  let stall = 0;
  let next = 0; // the next row of gates
  let coins = 0;
  let over: "won" | "lost" | null = null;
  let countdown = 3.2;
  let note = "";
  let noteFor = 0;
  let noteGood = false;
  const throws: number[] = []; // how far each jump carried
  let gear = 1;
  /** in the air: where he left the ground, where he comes down, and what waits there */
  let air: { from: number; to: number; how: "clean" | "short" | "long"; lip: number } | null = null;
  let lever: Array<{ x: number; y: number; w: number; h: number }> = [];
  let again: ReturnType<typeof button> | null = null;
  let shake = 0;
  let short = false; // got there first, but with too few right gates
  // a gap begins where its ramps end, and is as wide as its count of lengths
  const rows = spec.jumps.map((jump, i) => ({ jump, z: 190 + i * STRETCH, passed: false }));
  const things: Thing[] = [];
  let seed = spec.jumps.reduce((a, q) => a + q.gap * 31 + q.ramps[0]!, 7);
  const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (let z = 90; z < length - 40; z += 26 + rnd() * 30) {
    // nothing on the run-up to a gap, in it, or where he comes down: that stretch is for choosing and flying
    if (rows.some((r) => r.z - z < 70 && r.z - z > -(r.jump.gap * UNIT + 30))) continue;
    things.push({ z, lane: Math.floor(rnd() * 3), kind: rnd() < 0.42 ? "rock" : "coin" });
  }

  const steer = (d: number) => (lane = Math.max(0, Math.min(2, lane + d)));
  const shift = (d: number) => (gear = Math.max(1, Math.min(RACE.gears, gear + d)));
  const reset = () => {
    s = rival = x = boost = stall = coins = next = 0;
    lane = 1;
    over = null;
    short = false;
    countdown = 3.2;
    throws.length = 0;
    gear = 1;
    air = null;
    for (const r of rows) r.passed = false;
    for (const t of things) t.hit = false;
  };

  return {
    key(k, down) {
      if (!down) return;
      if (k === "ArrowLeft" || k === "a") steer(-1);
      if (k === "ArrowRight" || k === "d") steer(1);
      if (k === "ArrowUp" || k === "w") shift(1);
      if (k === "ArrowDown" || k === "s") shift(-1);
      if (over === "lost" && (k === "Enter" || k === " ")) reset();
    },
    tap(px, py) {
      if (over === "lost") {
        if (inside(again, px, py)) reset();
        return;
      }
      // the gear stick, at the edge of the screen; anywhere else below the sky, a tap is the lane to drive in
      const g_ = lever.findIndex((b) => inside(b, px, py));
      if (g_ >= 0) return void (gear = RACE.gears - g_);
      if (px > ctx.w - 96) return;
      const third = Math.floor((px / (ctx.w - 96)) * 3);
      if (py > ctx.h * 0.35) lane = Math.max(0, Math.min(2, third));
    },
    debug() {
      const row = rows[next];
      const mid = (b?: { x: number; y: number; w: number; h: number }) => (b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : null);
      return {
        lane, gear, over, flying: !!air, s: Math.round(s), rival: Math.round(rival),
        next: row ? { index: next, gap: row.jump.gap, ramps: row.jump.ramps, ahead: Math.round(row.z - s) } : null,
        // where to tap for each gear, lowest first, so a proof can change gear the way a thumb does
        lever: [...lever].reverse().map(mid), throws: throws.slice(), coins, car: ride.car?.id ?? null, against: them,
      };
    },
    frame(dt, t) {
      const { w, h } = ctx;
      const horizon = h * 0.36;
      const road = Math.min(w * 0.46, h * 0.95); // half the rail's width where it meets the bottom of the screen
      const near = 13;
      const project = (lx: number, z: number) => {
        const k = near / Math.max(near, z + near);
        return { x: w / 2 + (lx - x * 0.5) * road * 0.62 * k * 2, y: horizon + (h - horizon) * k, k };
      };

      // ---- the race itself ----
      if (countdown > 0) countdown -= dt;
      else if (!over) {
        boost = Math.max(0, boost - dt);
        stall = Math.max(0, stall - dt);
        const speed = BASE + (boost > 0 ? BOOST : 0) - (stall > 0 ? STALL : 0);
        s += speed * dt;
        rival += (BASE + 2.4 + Math.sin(t * 0.7) * 1.5) * dt;
        const row = rows[next];
        if (row && !air && s >= row.z) {
          // off the end of the ramp: how far he flies was settled by the lane and the gear he arrived in
          row.passed = true;
          const far = raceThrow(row.jump, lane, gear);
          throws[next] = far;
          air = { from: row.z, to: row.z + far * UNIT, how: far === row.jump.gap ? "clean" : far < row.jump.gap ? "short" : "long", lip: row.z + row.jump.gap * UNIT };
          ctx.audio.play("swing");
          next++;
        }
        if (air && s >= air.to) {
          // down again. What happened is said; what to do about it is his to find.
          if (air.how === "clean") {
            boost = 2.2;
            note = "A clean jump!";
            noteGood = true;
            ctx.audio.play("right");
          } else if (air.how === "short") {
            // into the gap: he is set back on the track at its far side, having lost the time
            s = air.lip + 2;
            stall = 2.2;
            shake = 0.6;
            note = "Too short. The car dropped into the gap.";
            noteGood = false;
            ctx.audio.play("wrong");
          } else {
            stall = 1.3;
            shake = 0.4;
            note = "Too far. It flew past the landing and bounced in the rough.";
            noteGood = false;
            ctx.audio.play("hit");
          }
          noteFor = 2.6;
          air = null;
        }
        for (const th of things) {
          if (air || th.hit || Math.abs(th.z - s) > 1.6 || th.lane !== lane || Math.abs(x - LANES[lane]!) > 0.45) continue;
          th.hit = true;
          if (th.kind === "coin") {
            coins++;
            ctx.audio.play("coin");
          } else {
            stall = Math.max(stall, 1.0);
            shake = 0.4;
            ctx.audio.play("hit");
          }
        }
        if (s >= length || rival >= length) {
          const right = throws.filter((far, i) => far === spec.jumps[i]!.gap).length;
          // First through the gate is not enough: the lock wants clean jumps too, and the screen must agree
          // with the room about what a win is.
          short = s >= length && s >= rival && right < RACE.needRight;
          over = s >= length && s >= rival && !short ? "won" : "lost";
          if (over === "won") {
            ctx.audio.play("page");
            setTimeout(() => ctx.done({ throws: throws.slice(), won: true, coins, right }), 1500);
          } else ctx.audio.play("zap");
        }
      }
      x += (LANES[lane]! - x) * Math.min(1, dt * 9);
      shake = Math.max(0, shake - dt);
      noteFor = Math.max(0, noteFor - dt);

      // ---- the cave ----
      g.save();
      if (shake > 0) g.translate((Math.random() - 0.5) * shake * 14, (Math.random() - 0.5) * shake * 10);
      const sky = g.createLinearGradient(0, 0, 0, horizon);
      sky.addColorStop(0, "#05070f");
      sky.addColorStop(1, "#1a1730");
      g.fillStyle = sky;
      g.fillRect(-20, -20, w + 40, horizon + 20);
      g.fillStyle = "#0b0d1a";
      g.fillRect(-20, horizon, w + 40, h);
      // a far glow at the end of the tunnel
      const glow = g.createRadialGradient(w / 2, horizon, 4, w / 2, horizon, h * 0.4);
      glow.addColorStop(0, boost > 0 ? "rgba(255,210,120,0.55)" : "rgba(255,170,80,0.3)");
      glow.addColorStop(1, "rgba(255,170,80,0)");
      g.fillStyle = glow;
      g.fillRect(0, 0, w, h);

      // ---- the rail bed, far to near, striped so the speed can be felt ----
      const seg = 9;
      // the bands belong to the rail, not to the eye: they slide toward him as he rolls
      for (let i = 34; i >= 0; i--) {
        const zb = i * seg - (s % seg);
        const z = Math.max(0, zb);
        const a = project(0, zb + seg);
        const b = project(0, z);
        const wa = road * 0.62 * a.k * 2 * 1.6;
        const wb = road * 0.62 * b.k * 2 * 1.6;
        const band = Math.floor((s + zb + 0.01) / seg) % 2 === 0;
        g.fillStyle = band ? "#3a3f55" : "#33384c";
        g.beginPath();
        g.moveTo(a.x - wa, a.y);
        g.lineTo(a.x + wa, a.y);
        g.lineTo(b.x + wb, b.y);
        g.lineTo(b.x - wb, b.y);
        g.fill();
        // the edges, and the lines between the lanes
        g.fillStyle = band ? GOLD : "#6b4a1a";
        for (const side of [-1, 1]) {
          g.beginPath();
          g.moveTo(a.x + side * wa, a.y);
          g.lineTo(a.x + side * wa * 1.07, a.y);
          g.lineTo(b.x + side * wb * 1.07, b.y);
          g.lineTo(b.x + side * wb, b.y);
          g.fill();
        }
        if (band) {
          g.fillStyle = "rgba(255,255,255,0.22)";
          for (const lx of [-0.5, 0.5]) {
            const pa = project(lx, zb + seg);
            const pb = project(lx, z);
            g.beginPath();
            g.moveTo(pa.x - 2 * a.k * 6, pa.y);
            g.lineTo(pa.x + 2 * a.k * 6, pa.y);
            g.lineTo(pb.x + 2 * b.k * 6, pb.y);
            g.lineTo(pb.x - 2 * b.k * 6, pb.y);
            g.fill();
          }
        }
      }
      // torches down both walls
      for (let z = 300 - ((s % 40) + 40) % 40; z > 2; z -= 40) {
        for (const side of [-1, 1]) {
          const p = project(side * 2.1, z);
          const r = 46 * p.k;
          g.fillStyle = "#1c1a2c";
          g.fillRect(p.x - r * 0.12, p.y - r * 2.6, r * 0.24, r * 2.6);
          g.fillStyle = `rgba(255,${150 + Math.sin(t * 20 + z) * 40},60,0.95)`;
          g.beginPath();
          g.arc(p.x, p.y - r * 2.8, r * 0.36, 0, Math.PI * 2);
          g.fill();
        }
      }

      // ---- what is on the rail, far to near ----
      const draw: Array<{ z: number; paint(): void }> = [];
      // a band of the track from one distance to another, in one lane or right across
      const band = (z0: number, z1: number, lx: number, half: number, fill: string) => {
        const a = project(lx, Math.max(0, z1));
        const b = project(lx, Math.max(0, z0));
        const wa = road * 0.62 * a.k * 2 * half;
        const wb = road * 0.62 * b.k * 2 * half;
        g.fillStyle = fill;
        g.beginPath();
        g.moveTo(a.x - wa, a.y);
        g.lineTo(a.x + wa, a.y);
        g.lineTo(b.x + wb, b.y);
        g.lineTo(b.x - wb, b.y);
        g.fill();
      };
      for (const row of rows) {
        const z = row.z - s;
        const wide = row.jump.gap * UNIT;
        if (z + wide < -6 || z > 300) continue;
        draw.push({
          // painted as far away as its far side, so the car is drawn over it
          z: z + wide + 12, paint() {
            // the gap: the track simply is not there, and its far lip is lit where a clean jump comes down
            band(z, z + wide, 0, 1.72, "#04050b");
            band(z + wide, z + wide + 9, 0, 1.6, row.passed ? "rgba(70,210,110,0.5)" : "rgba(120,255,170,0.85)");
            // a ramp in each lane, as long as its length: the longer it is, the farther it throws
            row.jump.ramps.forEach((len, i) => {
              const back = z - len * 6;
              band(back, z, LANES[i]!, 0.42, i === lane && !row.passed ? "#c9862f" : "#7a5320");
              // one bright bar across it for each length, so three ramps can be told apart far off
              for (let k = 0; k < len; k++) band(back + k * 6 + 1.6, back + k * 6 + 3.6, LANES[i]!, 0.36, i === lane && !row.passed ? "#fff1c4" : "#e0b46a");
            });
          },
        });
        // the ghost of the jump he would make right now, in this lane and this gear: an arc of dots, and where it comes down
        if (row === rows[next] && !air && z > 2 && z < 250) {
          const far = raceThrow(row.jump, lane, gear) * UNIT;
          const good = far === wide;
          draw.push({
            z: -1, paint() {
              for (let k = 1; k <= 14; k++) {
                const f = k / 14;
                const p = project(LANES[lane]!, z + far * f);
                const lift = Math.sin(f * Math.PI) * 150 * p.k * Math.min(1.6, 0.6 + far / 40);
                g.fillStyle = good ? "rgba(140,255,180,0.9)" : "rgba(255,200,120,0.85)";
                g.beginPath();
                g.arc(p.x, p.y - lift, Math.max(1.5, 9 * p.k), 0, Math.PI * 2);
                g.fill();
              }
              const end = project(LANES[lane]!, z + far);
              g.strokeStyle = good ? "#8cffb4" : far < wide ? "#ff7a6a" : "#ffc878";
              g.lineWidth = Math.max(2, 9 * end.k);
              g.beginPath();
              g.ellipse(end.x, end.y, 70 * end.k, 20 * end.k, 0, 0, Math.PI * 2);
              g.stroke();
            },
          });
        }
      }
      for (const th of things) {
        const z = th.z - s;
        if (th.hit || z < -2 || z > 280) continue;
        draw.push({
          z, paint() {
            const p = project(LANES[th.lane]!, z);
            const r = 70 * p.k;
            if (th.kind === "coin") {
              g.fillStyle = "#ffd24a";
              g.beginPath();
              g.ellipse(p.x, p.y - r * 1.1, r * 0.5 * Math.abs(Math.cos(t * 5 + th.z)) + 1, r * 0.5, 0, 0, Math.PI * 2);
              g.fill();
            } else {
              g.fillStyle = "#5a5d70";
              g.beginPath();
              g.moveTo(p.x - r, p.y);
              g.lineTo(p.x - r * 0.5, p.y - r * 0.95);
              g.lineTo(p.x + r * 0.35, p.y - r * 1.15);
              g.lineTo(p.x + r, p.y);
              g.fill();
              g.fillStyle = "#74778c";
              g.beginPath();
              g.moveTo(p.x - r * 0.5, p.y - r * 0.95);
              g.lineTo(p.x + r * 0.35, p.y - r * 1.15);
              g.lineTo(p.x, p.y - r * 0.4);
              g.fill();
            }
          },
        });
      }
      const cart = (px: number, py: number, k: number, body: string, glowHex: string, rider: string) => {
        const r = 88 * k;
        g.fillStyle = "rgba(0,0,0,0.4)";
        g.beginPath();
        g.ellipse(px, py, r * 0.95, r * 0.2, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#23202e";
        g.beginPath();
        g.arc(px - r * 0.55, py - r * 0.12, r * 0.2, 0, Math.PI * 2);
        g.arc(px + r * 0.55, py - r * 0.12, r * 0.2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = body;
        g.beginPath();
        g.moveTo(px - r * 0.8, py - r * 0.85);
        g.lineTo(px + r * 0.8, py - r * 0.85);
        g.lineTo(px + r * 0.62, py - r * 0.18);
        g.lineTo(px - r * 0.62, py - r * 0.18);
        g.fill();
        g.fillStyle = rider;
        g.beginPath();
        g.arc(px, py - r * 1.12, r * 0.32, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = glowHex;
        g.beginPath();
        g.arc(px + r * 0.5, py - r * 0.98, r * 0.14, 0, Math.PI * 2);
        g.fill();
      };
      // a car from behind: its own outline, so a Cybertruck is a Cybertruck even this small
      const auto = (px: number, py: number, k: number, def: CarDef) => {
        const r = 88 * k;
        const body = hex(def.body);
        const tall = def.shape === "van" ? 1.25 : def.shape === "truck" ? 1.1 : def.shape === "racer" ? 0.62 : 0.8;
        g.fillStyle = "rgba(0,0,0,0.4)";
        g.beginPath();
        g.ellipse(px, py, r * 1.05, r * 0.2, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#15161c";
        g.fillRect(px - r * 0.92, py - r * 0.34, r * 0.3, r * 0.34);
        g.fillRect(px + r * 0.62, py - r * 0.34, r * 0.3, r * 0.34);
        g.fillStyle = body;
        g.beginPath();
        if (def.shape === "truck") {
          // flat steel and one sharp shoulder line
          g.moveTo(px - r * 0.95, py - r * 0.18);
          g.lineTo(px + r * 0.95, py - r * 0.18);
          g.lineTo(px + r * 0.95, py - r * 0.7);
          g.lineTo(px + r * 0.6, py - r * tall);
          g.lineTo(px - r * 0.6, py - r * tall);
          g.lineTo(px - r * 0.95, py - r * 0.7);
        } else {
          const top = def.shape === "van" ? 0.86 : 0.6;
          g.moveTo(px - r * 0.9, py - r * 0.16);
          g.lineTo(px + r * 0.9, py - r * 0.16);
          g.lineTo(px + r * 0.9, py - r * 0.55);
          g.lineTo(px + r * top, py - r * tall);
          g.lineTo(px - r * top, py - r * tall);
          g.lineTo(px - r * 0.9, py - r * 0.55);
        }
        g.fill();
        // the back window
        g.fillStyle = "#10141f";
        const wy = def.shape === "truck" ? 0.72 : 0.58;
        g.fillRect(px - r * 0.5, py - r * (tall - 0.08), r, r * (tall - wy - 0.08));
        // tail lights: one bar across for the truck, a pair for the rest
        g.fillStyle = "#ff3b3b";
        if (def.shape === "truck") g.fillRect(px - r * 0.9, py - r * 0.68, r * 1.8, r * 0.07);
        else {
          g.fillRect(px - r * 0.84, py - r * 0.5, r * 0.36, r * 0.11);
          g.fillRect(px + r * 0.48, py - r * 0.5, r * 0.36, r * 0.11);
        }
        if (def.shape === "racer") {
          g.fillStyle = hex(def.trim);
          g.fillRect(px - r * 0.95, py - r * (tall + 0.2), r * 1.9, r * 0.09);
          g.fillRect(px - r * 0.6, py - r * (tall + 0.14), r * 0.08, r * 0.16);
          g.fillRect(px + r * 0.52, py - r * (tall + 0.14), r * 0.08, r * 0.16);
        }
      };
      // whoever he is racing rides the far edge of the track, ahead or behind, under their own name
      const rz = rival - s;
      if (rz > -3 && rz < 260) {
        draw.push({
          z: rz,
          paint() {
            const p = project(-1.72, Math.max(0, rz));
            auto(p.x, p.y, p.k, ride.rival.car);
            g.font = `800 ${Math.max(11, Math.min(22, 150 * p.k))}px ${FONT}`;
            g.textAlign = "center";
            g.fillStyle = "#fff";
            g.fillText(them, p.x, p.y - 88 * p.k * 1.5 - 6);
          },
        });
      }
      draw.sort((a, b) => b.z - a.z);
      for (const d of draw) if (d.z >= 0.6) d.paint();
      // his own cart, always just ahead of the eye
      const me = project(x, 0.9);
      // in the air he rises and comes down again over the length of the jump
      if (air) me.y -= Math.sin(Math.min(1, Math.max(0, (s - air.from) / Math.max(1, air.to - air.from))) * Math.PI) * h * 0.2;
      if (boost > 0) {
        g.fillStyle = "rgba(255,200,90,0.5)";
        for (let i = 0; i < 6; i++) g.fillRect(me.x - 60 + Math.random() * 120, me.y - Math.random() * 30, 3, 26 + Math.random() * 40);
      }
      if (ride.car) auto(me.x, me.y - 6, me.k * 1.05, ride.car);
      else cart(me.x, me.y - 6, me.k * 1.05, "#8a5a2b", "#ffc46b", "#f0c39c");
      for (const d of draw) if (d.z < 0.6 && d.z > -3) d.paint();
      g.restore();

      // ---- what he needs to read ----
      g.textAlign = "center";
      g.textBaseline = "middle";
      // the gear stick: three steps at the edge of the screen, the one he is in lit. It is the only thing to read.
      const lw = 76;
      const lh = Math.min(74, h * 0.13);
      const ly = h * 0.4;
      lever = [];
      for (let k = 0; k < RACE.gears; k++) {
        const n = RACE.gears - k;
        const box = { x: w - lw - 12, y: ly + k * (lh + 8), w: lw, h: lh };
        lever.push(box);
        g.fillStyle = n === gear ? GOLD : "rgba(9,13,26,0.82)";
        g.strokeStyle = "rgba(255,190,110,0.6)";
        g.lineWidth = 2;
        g.beginPath();
        g.roundRect(box.x, box.y, box.w, box.h, 14);
        g.fill();
        g.stroke();
        g.fillStyle = n === gear ? "#2b1d08" : INK;
        g.font = `800 ${lh * 0.46}px ${FONT}`;
        g.fillText(String(n), box.x + box.w / 2, box.y + box.h / 2 + 1);
      }
      g.font = `700 13px ${FONT}`;
      g.fillStyle = SOFT;
      g.fillText("gear", w - lw / 2 - 12, ly - 14);
      // the race so far: two dots on a line
      const bx = w * 0.12;
      const bw = w * 0.76;
      const by = h - 18;
      g.fillStyle = "rgba(255,255,255,0.16)";
      g.fillRect(bx, by - 2, bw, 4);
      g.fillStyle = "#b9a6ff";
      g.beginPath();
      g.arc(bx + bw * Math.min(1, rival / length), by, 7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = GOLD;
      g.beginPath();
      g.arc(bx + bw * Math.min(1, s / length), by, 9, 0, Math.PI * 2);
      g.fill();
      g.font = `700 13px ${FONT}`;
      g.fillStyle = SOFT;
      g.textAlign = "left";
      g.fillText(`coins ${coins}`, bx, by - 20);
      g.textAlign = "right";
      g.fillText(s >= rival ? "you are ahead" : `${them} is ahead`, bx + bw, by - 20);
      g.textAlign = "center";

      if (noteFor > 0 && !over) {
        g.font = `700 ${Math.min(20, w * 0.036)}px ${FONT}`;
        g.fillStyle = PANEL;
        const nh = 64;
        g.beginPath();
        g.roundRect(w * 0.12, h * 0.6, w * 0.76, nh, 14);
        g.fill();
        g.fillStyle = noteGood ? "#9dffb0" : "#ffd9d2";
        wrap(g, note, w / 2, h * 0.6 + 24, w * 0.7, 24);
      }
      if (countdown > 0) {
        g.fillStyle = "rgba(5,7,15,0.5)";
        g.fillRect(0, 0, w, h);
        g.fillStyle = INK;
        g.font = `800 ${Math.min(28, w * 0.05)}px ${FONT}`;
        wrap(g, `Beat ${them} to the far gate. Jump the gaps: pick a ramp and a gear so the ghost of your jump lands on the green.`, w / 2, h * 0.3, w * 0.8, 36);
        g.fillStyle = SOFT;
        g.font = `700 ${Math.min(18, w * 0.034)}px ${FONT}`;
        g.fillText(matchMedia("(pointer: coarse)").matches ? "Tap a lane to steer there. Tap the gear stick to change gear." : "Left and right steer. Up and down change gear.", w / 2, h * 0.3 + 100);
        g.fillStyle = GOLD;
        g.font = `800 ${Math.min(120, h * 0.22)}px ${FONT}`;
        g.fillText(countdown > 0.6 ? String(Math.ceil(countdown - 0.6)) : "GO!", w / 2, h * 0.66);
      }
      if (over) {
        g.fillStyle = "rgba(5,7,15,0.62)";
        g.fillRect(0, 0, w, h);
        g.fillStyle = over === "won" ? "#9dffb0" : INK;
        g.font = `800 ${Math.min(56, w * 0.09)}px ${FONT}`;
        g.fillText(over === "won" ? "You won the Lantern Run!" : short ? "First! But the gate stays shut." : `${them} got there first.`, w / 2, h * 0.36);
        const right = throws.filter((far, i) => far === spec.jumps[i]!.gap).length;
        g.fillStyle = SOFT;
        g.font = `700 ${Math.min(22, w * 0.04)}px ${FONT}`;
        g.fillText(short ? `${right} of ${spec.jumps.length} clean jumps. It opens for ${RACE.needRight}.` : `${right} of ${spec.jumps.length} clean jumps. Every clean jump is a burst of speed.`, w / 2, h * 0.36 + 54);
        again = over === "lost" ? button(g, "Race again", w / 2 - 120, h * 0.56, 240, 64) : null;
      }
    },
  };
}
