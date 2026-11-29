import * as THREE from "three";
import { type SiteDef, type Subject, SITE_RADIUS } from "../../shared/world";
import type { SiteView } from "../../shared/protocol";
import {
  type EchoSpec, type FlowSpec, type FlowState, type MirrorsSpec, type MirrorsState, type MixingSpec, type MixingState, type OrderSpec, type OrderState,
  type RatchetSpec, type RatchetState, type StonesSpec, type StonesState,
  ECHO, MIRRORS, PAINT_HEX, STONES, TARGETS, flowFault, flowPos, ratchetPos, stoneCenter, targetPos, traceBeam,
} from "../../shared/challenges";
import { type Gfx, disposeTree, grit, pixelTexture } from "../engine/gfx";
import { type EchoModel, makeEcho } from "../engine/models";

// Each site is a round stone floor with one challenge standing on it. The
// floor and its beacon are always there; what stands on it is rebuilt
// whenever the room hands down a new spec.

export const SUBJECT_HEX: Record<Subject, number> = { math: 0x4d8dff, science: 0x35c46b, history: 0xf0a93a, art: 0xe35bb8 };
export const SUBJECT_NAME: Record<Subject, string> = { math: "Math", science: "Science", history: "History", art: "Art" };

const SIGN = { color: "#ffe2b0", bg: "rgba(8,12,24,0.88)" };
const flat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...extra });

interface Inner {
  group: THREE.Group;
  update(view: SiteView): void;
  tick(t: number, dt: number): void;
  /** the words of this place, said to the label canvas each frame; (ox, oy, oz) is the site's center */
  words(gfx: Gfx, ox: number, oy: number, oz: number): void;
}

let floorTex: THREE.CanvasTexture | null = null;
/** Worn flagstones, drawn once in code. */
function flagstones(): THREE.CanvasTexture {
  if (floorTex) return floorTex;
  floorTex = pixelTexture(64, (g, n) => {
    g.fillStyle = "#8f8a80";
    g.fillRect(0, 0, n, n);
    const shades = ["#a39d92", "#979186", "#8a8479", "#9d978b"];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      g.fillStyle = shades[(i * 3 + j * 5) % 4]!;
      g.fillRect(i * 16 + (j % 2 ? 8 : 0) - 8, j * 16, 15, 15);
      g.fillRect(i * 16 + (j % 2 ? 8 : 0) + 56, j * 16, 15, 15);
    }
    grit(g, n, 0.22, 7);
  }, 7);
  return floorTex;
}

export class SitePlace {
  readonly group = new THREE.Group();
  private inner: Inner | null = null;
  private specKey = "";
  private beacon: THREE.Mesh;
  private beaconMat: THREE.MeshBasicMaterial;
  view: SiteView | null = null;
  collected = false;

  constructor(readonly def: SiteDef) {
    this.group.position.set(def.x, def.y, def.z);
    const hex = SUBJECT_HEX[def.subject];
    // No stage: every room used to wear the same round floor, ring and eight pillars, and Felix found the
    // sameness confusing. A lock is now only itself, standing on the room's own flagstones.
    // A thread of light still rises from it, so it can be found from across the level.
    this.beaconMat = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 1.2, 22, 10, 1, true), this.beaconMat);
    this.beacon.position.y = 11;
    this.group.add(this.beacon);
  }

  update(view: SiteView): void {
    this.view = view;
    const key = JSON.stringify(view.spec);
    if (key !== this.specKey) {
      this.specKey = key;
      if (this.inner) disposeTree(this.inner.group);
      this.inner = build(view, this.def);
      this.group.add(this.inner.group);
    }
    this.inner!.update(view);
  }

  tick(t: number, dt: number, distance: number, gfx: Gfx): void {
    const done = this.collected;
    const hex = done ? 0xffd27a : SUBJECT_HEX[this.def.subject];
    // From afar a site is its beacon; up close the beacon steps aside for the puzzle.
    this.beacon.visible = distance > SITE_RADIUS + 6;
    this.beaconMat.color.setHex(hex);
    this.beaconMat.opacity = done ? 0.16 : 0.3 + Math.sin(t * 2 + this.def.index) * 0.1;
    if (distance < 90) gfx.glow({ x: this.def.x, y: this.def.y + 4.5, z: this.def.z, color: hex, power: done ? 9 : 5, reach: 30 });
    if (this.inner) {
      this.inner.group.visible = distance < 75;
      this.inner.tick(t, dt);
      if (distance < SITE_RADIUS + 7) this.inner.words(gfx, this.def.x, this.def.y, this.def.z);
    }
  }

  dispose(): void {
    disposeTree(this.group);
  }
}

function build(view: SiteView, def: SiteDef): Inner {
  switch (view.spec.kind) {
    case "stones": return stones(view.spec);
    case "ratchet": return ratchet(view.spec);
    case "race": return race();
    case "flow": return flow(view.spec);
    case "targets": return targets(view.spec);
    case "mirrors": return mirrors(view.spec);
    case "echo": return echo(view.spec);
    case "mixing": return mixing(view.spec);
  }
}

// ---- the number maze ----

function stones(spec: StonesSpec): Inner {
  const group = new THREE.Group();
  const { cols, rows, tile } = STONES;
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(cols * tile + 0.7, rows * tile + 0.7), new THREE.MeshBasicMaterial({ color: 0x05030c }));
  pit.rotation.x = -Math.PI / 2;
  pit.position.y = 0.07;
  group.add(pit);
  const start = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 1.6), new THREE.MeshStandardMaterial({ color: 0xbfb7a4, emissive: 0xffb454, emissiveIntensity: 0.25 }));
  start.position.set(0, 0.1, STONES.startZ);
  // the far side: where the path has to arrive
  const goal = new THREE.Mesh(new THREE.BoxGeometry(cols * tile, 0.16, 1.2), new THREE.MeshStandardMaterial({ color: 0x4d8dff, emissive: 0x4d8dff, emissiveIntensity: 0.9 }));
  goal.position.set(0, 0.1, stoneCenter(0, rows - 1).z - tile / 2 - 0.9);
  group.add(start, goal);

  const tiles = spec.cells.map((cell, i) => {
    const p = stoneCenter(i % cols, Math.floor(i / cols));
    const mat = new THREE.MeshStandardMaterial({ color: 0x6f7690, roughness: 0.8, emissive: 0x1a2a55, emissiveIntensity: 0.6 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(tile - 0.22, 0.3, tile - 0.22), mat);
    mesh.position.set(p.x, 0.2, p.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return { mesh, mat, text: cell.label, x: p.x, z: p.z, fall: 0 };
  });

  let state: StonesState = { lit: [], broken: [] };
  return {
    group,
    update(view) {
      state = view.state as StonesState;
      tiles.forEach((t, i) => {
        const lit = state.lit.includes(i);
        t.mat.color.setHex(lit ? 0x55d06a : 0x6f7690);
        t.mat.emissive.setHex(lit ? 0x2fd04a : 0x1a2a55);
        t.mat.emissiveIntensity = lit ? 1.6 : 0.6;
      });
    },
    words(gfx, ox, oy, oz) {
      tiles.forEach((t, i) => {
        if (t.fall > 0.3) return;
        gfx.label(t.text, ox + t.x, oy + 0.45, oz + t.z, { size: t.text.length > 4 ? 0.62 : t.text.length > 2 ? 0.78 : 1.0, color: state.lit.includes(i) ? "#d6ffd9" : "#fff" });
      });
      gfx.label(spec.rule, ox, oy + 0.5, oz + STONES.startZ + 2.3, { size: 0.85, ...SIGN });
    },
    tick(_t, dt) {
      tiles.forEach((t, i) => {
        const broken = state.broken.includes(i);
        t.fall += ((broken ? 1 : 0) - t.fall) * Math.min(1, dt * 6);
        t.mesh.position.y = 0.2 - t.fall * 1.6;
        t.mesh.rotation.z = t.fall * 0.6;
        t.mesh.visible = t.fall < 0.97;
      });
    },
  };
}

// ---- the totem range ----

let ringTex: THREE.CanvasTexture | null = null;
function rings(): THREE.CanvasTexture {
  if (ringTex) return ringTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  ["#f4ecd8", "#d9483b", "#f4ecd8", "#d9483b", "#f7d21e"].forEach((col, i) => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(32, 32, 31 - i * 6.2, 0, Math.PI * 2);
    g.fill();
  });
  ringTex = new THREE.CanvasTexture(c);
  ringTex.colorSpace = THREE.SRGBColorSpace;
  ringTex.magFilter = THREE.NearestFilter;
  return ringTex;
}

function targets(spec: OrderSpec): Inner {
  const group = new THREE.Group();
  const count = spec.shown.length;
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.14, 20), new THREE.MeshStandardMaterial({ color: 0xbfb7a4, emissive: 0xffb454, emissiveIntensity: 0.25 }));
  pad.position.set(0, 0.1, TARGETS.standZ);
  group.add(pad);
  const totems = spec.shown.map((_, i) => {
    const p = targetPos(i, count);
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 2.2, 7), flat(0x7a5536));
    post.position.y = 1.1;
    post.castShadow = true;
    const face = new THREE.MeshStandardMaterial({ map: rings(), roughness: 0.8, emissive: 0x000000 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.2, 24), [flat(0x7a5536), face, face]);
    disc.rotation.x = Math.PI / 2;
    // turned to face the camera, so the rings read as a target from where he stands
    disc.rotation.z = -Math.PI / 4;
    disc.position.y = 2.5;
    disc.castShadow = true;
    g.add(post, disc);
    g.position.set(p.x, 0, p.z);
    group.add(g);
    return { g, face, x: p.x, z: p.z, shake: 0 };
  });
  let st: OrderState = { next: 0, done: [] };
  return {
    group,
    update(view) {
      const was = st.done.length;
      st = view.state as OrderState;
      totems.forEach((t, i) => {
        const done = st.done.includes(i);
        t.face.color.setHex(done ? 0x7dff9a : 0xffffff);
        t.face.emissive.setHex(done ? 0x1f8f3a : 0x000000);
        // everything shudders when the order is broken
        if (st.done.length < was) t.shake = 1;
      });
    },
    words(gfx, ox, oy, oz) {
      gfx.label(spec.prompt, ox, oy + 7.4, oz + TARGETS.z, { size: 0.95, ...SIGN });
      // a totem carries its picture with its word, when the set has pictures that are not just a color
      const word = (i: number) => {
        const step = spec.shown[i]!;
        const icon = spec.icons?.[step] ?? "";
        return icon && !icon.startsWith("#") && !/^[0-9]+$/.test(icon) ? `${icon} ${spec.steps[step]}` : spec.steps[step]!;
      };
      totems.forEach((t, i) => {
        const place = st.done.indexOf(i);
        gfx.label(place >= 0 ? `${place + 1}. ${word(i)}` : word(i), ox + t.x, oy + 4.4, oz + t.z, {
          size: 0.72, color: place >= 0 ? "#9dffb0" : "#fff", bg: "rgba(20,26,48,0.92)",
        });
      });
    },
    tick(t, dt) {
      totems.forEach((tt, i) => {
        tt.shake = Math.max(0, tt.shake - dt * 2.5);
        tt.g.rotation.z = Math.sin(t * 30) * 0.12 * tt.shake;
        tt.g.position.y = Math.sin(t * 1.6 + i * 1.3) * 0.12;
      });
    },
  };
}

// ---- the hall of light: mirrors that turn, at real angles ----

function mirrors(spec: MirrorsSpec): Inner {
  const group = new THREE.Group();
  const lamp = new THREE.Group();
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 1.0, 8), flat(0x8d8f98));
  stand.position.y = 0.5;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfff3b0 }));
  bulb.position.y = 1.2;
  lamp.add(stand, bulb);
  lamp.position.set(spec.lamp.x, 0, spec.lamp.z);
  group.add(lamp);

  const crystalM = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x4fd8ff, emissiveIntensity: 0.15, roughness: 0.15, flatShading: true });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), crystalM);
  crystal.position.set(spec.crystal.x, 1.3, spec.crystal.z);
  crystal.castShadow = true;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 0.5, 8), flat(0x8d8f98));
  base.position.set(spec.crystal.x, 0.25, spec.crystal.z);
  group.add(crystal, base);

  const glass = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, metalness: 0.1, roughness: 0.15, emissive: 0x4f8fb5, emissiveIntensity: 0.6 });
  const frames = spec.mirrors.map((m) => {
    const g = new THREE.Group();
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 0.3, 8), flat(0x7a5536));
    foot.position.y = 0.15;
    const pane = new THREE.Mesh(new THREE.BoxGeometry(MIRRORS.half * 2, 1.5, 0.12), glass);
    pane.position.y = 1.1;
    pane.castShadow = true;
    const top = new THREE.Mesh(new THREE.BoxGeometry(MIRRORS.half * 2 + 0.14, 0.12, 0.18), flat(0xc9962b));
    top.position.y = 1.9;
    g.add(foot, pane, top);
    g.position.set(m.x, 0, m.z);
    group.add(g);
    return g;
  });

  const beam = new THREE.Group();
  group.add(beam);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff1a0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const normalMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false });
  let turn: number[] = [];
  let traced = traceBeam(spec, { turn: spec.mirrors.map(() => 0) });
  return {
    group,
    update(view) {
      const st = view.state as MirrorsState;
      turn = st.turn;
      traced = traceBeam(spec, st);
      for (const c of [...beam.children]) {
        (c as THREE.Mesh).geometry.dispose();
        beam.remove(c);
      }
      for (let k = 0; k + 1 < traced.points.length; k++) {
        const a = traced.points[k]!;
        const b = traced.points[k + 1]!;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const seg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, len), beamMat);
        seg.position.set((a.x + b.x) / 2, 1.2, (a.z + b.z) / 2);
        seg.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
        beam.add(seg);
      }
      // at every bounce, the line the two angles are measured from
      traced.bounces.forEach((bn, k) => {
        const m = spec.mirrors.findIndex((mm) => Math.hypot(mm.x - bn.x, mm.z - bn.z) <= MIRRORS.half + 0.1);
        const ang = (turn[m] ?? 0) * MIRRORS.step * (Math.PI / 180) + Math.PI / 2;
        const line = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 3.2), normalMat);
        line.position.set(bn.x, 1.2, bn.z);
        line.rotation.y = Math.atan2(Math.cos(ang), Math.sin(ang));
        line.userData.k = k;
        beam.add(line);
      });
    },
    words(gfx, ox, oy, oz) {
      for (const bn of traced.bounces) {
        gfx.label(`${bn.angle}° in  ·  ${bn.angle}° out`, ox + bn.x, oy + 3.3, oz + bn.z, { size: 0.62, color: "#fff1a0", bg: "rgba(8,12,24,0.88)" });
      }
    },
    tick(t, dt) {
      frames.forEach((g, i) => {
        const want = -(turn[i] ?? 0) * MIRRORS.step * (Math.PI / 180);
        let d = want - g.rotation.y;
        while (d > Math.PI / 2) d -= Math.PI;
        while (d < -Math.PI / 2) d += Math.PI;
        g.rotation.y += d * Math.min(1, dt * 12);
      });
      crystal.rotation.y = t * (traced.hit ? 2.5 : 0.5);
      crystalM.emissiveIntensity += ((traced.hit ? 2.4 : 0.15) - crystalM.emissiveIntensity) * Math.min(1, dt * 5);
      beamMat.opacity = 0.7 + Math.sin(t * 8) * 0.15;
    },
  };
}

// ---- the rolling bridge: a speed for every second ----

function flow(spec: FlowSpec): Inner {
  const group = new THREE.Group();
  const n = spec.seconds;
  const unit = 15 / (spec.gap + 3); // one step along the rail
  const railZ = -7;
  const x0 = -8;
  const stones = Array.from({ length: n }, (_, i) => {
    const p = flowPos(i, n);
    const mat = new THREE.MeshStandardMaterial({ color: 0x6f7690, roughness: 0.7, emissive: 0x1a2a55, emissiveIntensity: 0.6 });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.45, 0.3, 8), mat);
    mesh.position.set(p.x, 0.18, p.z);
    mesh.receiveShadow = true;
    group.add(mesh);
    // the speed chosen for this second, as a stack of blocks: together they are the speed graph
    const blocks = Array.from({ length: spec.max }, (_, k) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.8, 1.4), new THREE.MeshStandardMaterial({ color: 0xffc46b, emissive: 0xff9a2e, emissiveIntensity: 1.0 }));
      b.position.set(p.x, 0.5 + k * 0.85, p.z - 4.2);
      b.castShadow = true;
      group.add(b);
      return b;
    });
    return { mat, blocks, x: p.x, z: p.z };
  });
  // the stone that sends the cart: green, at the end of the row, after the last second
  const go = flowPos(n, n);
  const goMat = new THREE.MeshStandardMaterial({ color: 0x2f8f4a, roughness: 0.6, emissive: 0x2fd04a, emissiveIntensity: 1.1 });
  const goStone = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.45, 0.3, 8), goMat);
  goStone.position.set(go.x, 0.18, go.z);
  goStone.receiveShadow = true;
  group.add(goStone);
  // the rail, the far ledge it has to reach, and the cart that runs the plan
  const rail = new THREE.Mesh(new THREE.BoxGeometry(17, 0.12, 0.5), flat(0x5b5f6e));
  rail.position.set(0.3, 0.1, railZ);
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.2, 2.4), new THREE.MeshStandardMaterial({ color: 0x4d8dff, emissive: 0x4d8dff, emissiveIntensity: 1.2 }));
  ledge.position.set(x0 + spec.gap * unit, 1.1, railZ);
  const cartM = new THREE.MeshStandardMaterial({ color: 0xd9a441, emissive: 0x6b4a00, emissiveIntensity: 0.6, roughness: 0.5 });
  const cart = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.9, 1.3), cartM);
  cart.castShadow = true;
  group.add(rail, ledge, cart);
  for (let k = 0; k <= spec.gap + 2; k++) {
    const tickMark = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 1.1), flat(k === spec.gap ? 0x4d8dff : 0x9a9aa8));
    tickMark.position.set(x0 + k * unit, 0.14, railZ);
    group.add(tickMark);
  }
  let bars: number[] = Array(n).fill(0);
  let cartAt = 0;
  return {
    group,
    update(view) {
      bars = (view.state as FlowState).bars;
      stones.forEach((s, i) => {
        s.mat.emissiveIntensity = bars[i]! > 0 ? 1.4 : 0.6;
        s.mat.emissive.setHex(bars[i]! > 0 ? 0xff9a2e : 0x1a2a55);
        s.blocks.forEach((b, k) => (b.visible = k < bars[i]!));
      });
    },
    words(gfx, ox, oy, oz) {
      stones.forEach((s, i) => {
        gfx.label(`second ${i + 1}`, ox + s.x, oy + 0.5, oz + s.z + 2.1, { size: 0.5, color: "#b7a688" });
        gfx.label(`${bars[i]}`, ox + s.x, oy + 0.5, oz + s.z, { size: 1.05, color: bars[i]! > 0 ? "#2b1d08" : "#fff" });
      });
      gfx.label("ROLL", ox + go.x, oy + 0.5, oz + go.z, { size: 0.8, color: "#eaffea" });
      const total = bars.reduce((a, b) => a + b, 0);
      const fault = flowFault(spec, bars);
      gfx.label(`${bars.join(" + ")} = ${total}`, ox, oy + 6.2, oz - 1, { size: 0.9, color: fault === "long" ? "#ff8a7a" : fault ? "#ffe2b0" : "#9dffb0", bg: "rgba(8,12,24,0.88)" });
      gfx.label(`${spec.gap} steps`, ox + ledge.position.x, oy + 4.4, oz + railZ, { size: 0.7, color: "#9cc0ff" });
      gfx.label(`${Math.round(cartAt)}`, ox + cart.position.x, oy + 2.0, oz + railZ, { size: 0.7, color: "#fff" });
    },
    tick(t) {
      // the cart runs the plan over and over: each second it rolls as many steps as that second's speed
      const loop = t % (n + 1.5);
      let d = 0;
      for (let i = 0; i < n; i++) d += bars[i]! * Math.min(1, Math.max(0, loop - i));
      cartAt = d;
      cart.position.set(x0 + d * unit, 0.6, railZ);
      const total = bars.reduce((a, b) => a + b, 0);
      cartM.emissive.setHex(total > spec.gap ? 0xff3a2a : total === spec.gap ? 0x2fd04a : 0x6b4a00);
      // the stone that sends it beats brighter once the plan fits
      goMat.emissiveIntensity = total === spec.gap ? 1.6 + Math.sin(t * 6) * 0.8 : 0.9;
    },
  };
}

// ---- the ratchet door: a bolt thrown along a notched rail by stepping on stones ----

function ratchet(spec: RatchetSpec): Inner {
  const group = new THREE.Group();
  const n = spec.pads.length;
  const railZ = -5.5;
  const x0 = -9;
  // one notch along the rail; the strip beside each stone is drawn to the same measure
  const unit = 17.5 / (spec.target + 1.5);
  const at = (k: number) => x0 + k * unit;
  const rail = new THREE.Mesh(new THREE.BoxGeometry(unit * (spec.target + 1.2) + 1, 0.22, 0.9), flat(0x3f4354));
  rail.position.set((at(0) + at(spec.target + 1.2)) / 2, 0.11, railZ);
  rail.receiveShadow = true;
  group.add(rail);
  for (let k = 0; k <= spec.target; k++) {
    const gone = spec.broken.includes(k);
    // a notch is a pale tooth across the rail; a broken one is a dark gap with a red lip
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(gone ? unit * 0.7 : 0.12, gone ? 0.06 : 0.2, 1.1), gone ? new THREE.MeshStandardMaterial({ color: 0x1a0d10, emissive: 0xff3a2a, emissiveIntensity: 0.5 }) : flat(k === spec.target ? 0xffe08a : 0xb9bfd0));
    tooth.position.set(at(k), gone ? 0.24 : 0.3, railZ);
    group.add(tooth);
  }
  // the lock: a bright gate standing over the last notch, and the stop the bolt strikes if it goes past
  const lockM = new THREE.MeshStandardMaterial({ color: 0xffe08a, emissive: 0xffb454, emissiveIntensity: 1.5 });
  for (const dz of [-0.75, 0.75]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.4, 0.28), lockM);
    post.position.set(at(spec.target), 1.2, railZ + dz);
    group.add(post);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 1.9), lockM);
  lintel.position.set(at(spec.target), 2.5, railZ);
  const stop = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.5, 1.6), flat(0x55596a));
  stop.position.set(at(spec.target + 1.2), 0.75, railZ);
  stop.castShadow = true;
  group.add(lintel, stop);
  const boltM = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa53a, emissiveIntensity: 1.3, roughness: 0.4 });
  const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.75), boltM);
  bolt.castShadow = true;
  group.add(bolt);
  // each stone, in its own color, with a strip beside it exactly as long as its throw, and one stud for each notch of it
  const hues = [0xffa53a, 0x4fd6c8, 0xff7ab8, 0xa98bff, 0x9dff7a];
  const stones = spec.pads.map((pad, i) => {
    const p = ratchetPos(i, n);
    const color = hues[i % hues.length]!;
    const mat = new THREE.MeshStandardMaterial({ color: 0x6f7690, roughness: 0.7, emissive: color, emissiveIntensity: 0.35 });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.45, 0.3, 8), mat);
    mesh.position.set(p.x, 0.18, p.z);
    mesh.receiveShadow = true;
    const glow = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6 });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(pad * unit, 0.1, 0.34), glow);
    // each strip in a row of its own, so three lengths can be told apart and laid against the rail by eye
    strip.position.set(p.x, 0.08, p.z - 2.1 - i * 0.6);
    group.add(mesh, strip);
    for (let k = 0; k < pad; k++) {
      const stud = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.5), glow);
      stud.position.set(p.x - (pad * unit) / 2 + (k + 1) * unit, 0.16, p.z - 2.1 - i * 0.6);
      group.add(stud);
    }
    return { mat, color, x: p.x, z: p.z };
  });
  const back = ratchetPos(n, n);
  const backStone = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, 0.3, 8), flat(0x4a4f63));
  backStone.position.set(back.x, 0.18, back.z);
  group.add(backStone);
  let want = 0;
  let shown = 0;
  let last = -1;
  let solved = false;
  return {
    group,
    update(view) {
      const st = view.state as RatchetState;
      want = st.at;
      last = st.used.length ? st.used[st.used.length - 1]! : -1;
      solved = view.solved;
    },
    words(gfx, ox, oy, oz) {
      // nothing to read here but how to take the bolt back: the rest is to be seen and tried
      gfx.label("↩", ox + back.x, oy + 0.6, oz + back.z, { size: 0.9, color: "#cfd4e6" });
    },
    tick(t) {
      // the bolt slides to where it has been thrown; thrown back, it goes quicker
      shown += (want - shown) * (want < shown ? 0.3 : 0.18);
      bolt.position.set(at(shown), 0.55, railZ);
      boltM.emissive.setHex(solved ? 0x2fd04a : last >= 0 ? stones[last]!.color : 0xffa53a);
      lockM.emissiveIntensity = solved ? 2.4 : 1.2 + Math.sin(t * 3) * 0.4;
      stones.forEach((s, i) => (s.mat.emissiveIntensity = i === last ? 1.1 : 0.35));
    },
  };
}

// ---- an Echo, by the table their memories lie on (the cards are a game he steps into) ----

function echo(spec: EchoSpec): Inner {
  const group = new THREE.Group();
  const model: EchoModel = makeEcho(spec.echo.hue);
  model.root.position.set(ECHO.x, 0, ECHO.z);
  model.root.scale.setScalar(1.3);
  group.add(model.root);
  // standing stones, half sunk, like something being forgotten
  for (let i = 0; i < 5; i++) {
    const a = Math.PI * (0.15 + i * 0.175);
    const st = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.4 + (i % 2) * 0.8, 0.5), flat(0x9c988f));
    st.position.set(Math.cos(a) * 7.5, 0.9, ECHO.z - Math.sin(a) * 4.5);
    st.rotation.set(0.08 * (i - 2), -a + Math.PI / 2, 0.06 * (2 - i));
    st.castShadow = true;
    group.add(st);
  }
  const glow = new THREE.Color().setHSL(spec.echo.hue, 0.8, 0.6);
  const table = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.9, 2.2), flat(0x5a3a22));
  table.position.set(ECHO.x, 0.45, ECHO.z + 3.4);
  table.castShadow = true;
  group.add(table);
  const cards = [0, 1, 2, 3].map((i) => {
    const mat = new THREE.MeshStandardMaterial({ color: 0xf4ead0, emissive: glow, emissiveIntensity: 0.5 });
    const card = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 1.3), mat);
    card.position.set(ECHO.x + (i - 1.5) * 1.2, 0.95, ECHO.z + 3.4);
    card.rotation.y = (i - 1.5) * 0.12;
    group.add(card);
    return mat;
  });
  let restored = false;
  return {
    group,
    update(view) {
      restored = view.solved;
      for (const c of cards) c.emissiveIntensity = restored ? 1.8 : 0.5;
    },
    tick(t) {
      model.tick(t, restored);
    },
    words(gfx, ox, oy, oz) {
      gfx.label(spec.echo.who, ox + ECHO.x, oy + 4.1, oz + ECHO.z, { size: 0.7, color: "#ffe2b0" });
    },
  };
}

// ---- the cart at the head of the Lantern Run (the race is a game he steps into) ----

function race(): Inner {
  const group = new THREE.Group();
  const wood = flat(0x8a5a2b);
  const iron = flat(0x2c2a36);
  // two rails running off into the dark, and sleepers under them
  for (const side of [-0.7, 0.7]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 22), iron);
    rail.position.set(side, 0.1, -4);
    group.add(rail);
  }
  for (let i = 0; i < 12; i++) {
    const tie = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 0.4), wood);
    tie.position.set(0, 0.05, 6 - i * 1.8);
    group.add(tie);
  }
  // the cart, with a lantern hung on its nose
  const cart = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.0, 2.6), wood);
  body.position.y = 1.0;
  body.castShadow = true;
  const band = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.16, 2.7), iron);
  band.position.y = 1.5;
  cart.add(body, band);
  for (const [x, z] of [[-0.8, -0.9], [0.8, -0.9], [-0.8, 0.9], [0.8, 0.9]] as const) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 10), iron);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, 0.42, z);
    cart.add(wheel);
  }
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.34), new THREE.MeshBasicMaterial({ color: 0xffc46b }));
  lamp.position.set(0, 1.9, -1.2);
  cart.add(lamp);
  cart.position.set(0, 0, 3);
  group.add(cart);
  // the starting arch, with a checkered board across the top
  const board = pixelTexture(32, (g, n) => {
    for (let j = 0; j < 2; j++) for (let i = 0; i < 8; i++) {
      g.fillStyle = (i + j) % 2 ? "#f4ecd8" : "#1a1826";
      g.fillRect(i * 4, j * 16, 4, 16);
    }
  });
  for (const side of [-2.6, 2.6]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.4, 0.4), wood);
    post.position.set(side, 2.2, -1.5);
    post.castShadow = true;
    group.add(post);
  }
  const sign = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.0, 0.2), new THREE.MeshStandardMaterial({ map: board, emissive: 0xffffff, emissiveMap: board, emissiveIntensity: 0.35 }));
  sign.position.set(0, 4.3, -1.5);
  group.add(sign);
  let won = false;
  return {
    group,
    update(view) {
      won = view.solved;
    },
    tick(t) {
      cart.position.y = Math.abs(Math.sin(t * 3)) * (won ? 0 : 0.05);
      (lamp.material as THREE.MeshBasicMaterial).color.setHex(Math.sin(t * 9) > -0.6 ? 0xffc46b : 0xffa040);
    },
    words(gfx, ox, oy, oz) {
      gfx.label(won ? "The Lantern Run · won" : "The Lantern Run", ox, oy + 5.6, oz - 1.5, { size: 0.8, ...SIGN });
    },
  };
}

// ---- the gray statue, and the paint bench beside it (the mixing is a game he steps into) ----

function mixing(spec: MixingSpec): Inner {
  const group = new THREE.Group();
  const gray = 0xa7a39b;
  const part = (geo: THREE.BufferGeometry, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: gray, roughness: 0.7 }));
    m.position.set(x, y, z);
    m.castShadow = true;
    return m;
  };
  const statue = new THREE.Group();
  const plinth = part(new THREE.CylinderGeometry(1.5, 1.7, 0.6, 10), 0, 0.3);
  const body = part(new THREE.CylinderGeometry(0.75, 1.0, 2.0, 8), 0, 1.6);
  const head = part(new THREE.SphereGeometry(0.62, 12, 10), 0, 3.05);
  const arms = new THREE.Group();
  arms.add(part(new THREE.BoxGeometry(0.4, 1.4, 0.4), -1.05, 1.9), part(new THREE.BoxGeometry(0.4, 1.4, 0.4), 1.05, 1.9));
  statue.add(plinth, body, head, arms);
  statue.position.set(0, 0, -2);
  group.add(statue);
  const parts: THREE.Object3D[] = [body, head, arms];
  // the bench: a table, and a jar for every paint
  const bench = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.9, 1.8), flat(0x5a3a22));
  bench.position.set(0, 0.45, 3);
  bench.castShadow = true;
  group.add(bench);
  spec.paints.forEach((paint, i) => {
    const hexc = PAINT_HEX[paint]!;
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.6, 10), new THREE.MeshStandardMaterial({ color: hexc, emissive: hexc, emissiveIntensity: 0.5, roughness: 0.3 }));
    jar.position.set((i - (spec.paints.length - 1) / 2) * 1.0, 1.2, 3);
    group.add(jar);
  });
  const setColor = (o: THREE.Object3D, hexc: number) =>
    o.traverse((n) => {
      const m = (n as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.color) m.color.setHex(hexc);
    });
  let pulse = 0;
  let round = 0;
  return {
    group,
    update(view) {
      const st = view.state as MixingState;
      if (st.round > round) pulse = 1;
      round = st.round;
      parts.forEach((p, i) => setColor(p, i < st.round ? PAINT_HEX[spec.rounds[i]!.want]! : gray));
    },
    words(gfx, ox, oy, oz) {
      gfx.label(round >= spec.rounds.length ? "The statue · painted" : "The Gray Statue", ox, oy + 4.9, oz - 2, { size: 0.8, ...SIGN });
    },
    tick(_t, dt) {
      pulse = Math.max(0, pulse - dt * 1.5);
      statue.scale.setScalar(1 + Math.sin(pulse * Math.PI) * 0.12);
    },
  };
}
