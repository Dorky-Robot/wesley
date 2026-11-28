import * as THREE from "three";
import { type SiteDef, type Subject, SITE_RADIUS } from "../../shared/world";
import type { SiteView } from "../../shared/protocol";
import {
  type EchoSpec, type FlowSpec, type FlowState, type MirrorsSpec, type MirrorsState, type MixingSpec, type MixingState, type OrderSpec, type OrderState,
  type ScaleSpec, type ScaleState, type StonesSpec, type StonesState,
  ECHO, MIRRORS, PAINT_HEX, STONES, TARGETS, flowFault, flowPos, fountainPos, memoryPos, platePos, scaleSum, stoneCenter, targetPos, traceBeam,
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
  private crystals: THREE.Mesh[] = [];
  view: SiteView | null = null;
  collected = false;

  constructor(readonly def: SiteDef) {
    this.group.position.set(def.x, def.y, def.z);
    const hex = SUBJECT_HEX[def.subject];
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(SITE_RADIUS, SITE_RADIUS + 0.7, 0.5, 56), new THREE.MeshStandardMaterial({ map: flagstones(), roughness: 0.95 }));
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(SITE_RADIUS - 0.25, 0.14, 6, 64), new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.8, roughness: 0.5 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.08;
    this.group.add(floor, rim);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.6, 0.8), flat(0xa9a59b));
      pillar.position.set(Math.sin(a) * (SITE_RADIUS - 0.9), 1.3, Math.cos(a) * (SITE_RADIUS - 0.9));
      pillar.castShadow = true;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.36), new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.3, roughness: 0.3 }));
      gem.position.set(pillar.position.x, 3.1, pillar.position.z);
      this.crystals.push(gem);
      this.group.add(pillar, gem);
    }
    // a beam of light you can see from across the island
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
    for (const g of this.crystals) {
      g.rotation.y = t * 0.8;
      (g.material as THREE.MeshStandardMaterial).emissiveIntensity = done ? 2.2 : 0.9 + Math.sin(t * 3 + g.position.x) * 0.3;
    }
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
    case "scale": return scale(view.spec);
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

// ---- the sum stones ----

function scale(spec: ScaleSpec): Inner {
  const group = new THREE.Group();
  const n = spec.plates.length;
  const plates = spec.plates.map((_, i) => {
    const p = platePos(i, n);
    const mat = new THREE.MeshStandardMaterial({ color: 0x6f7690, roughness: 0.7, emissive: 0x1a2a55, emissiveIntensity: 0.6 });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.5, 0.3, 8), mat);
    mesh.position.set(p.x, 0.18, p.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return { mesh, mat, x: p.x, z: p.z, press: 0 };
  });
  // the heart of the place: a crystal that fills with light as the sum climbs to the target
  const heartM = new THREE.MeshStandardMaterial({ color: 0xaecbff, emissive: 0x4d8dff, emissiveIntensity: 0.3, roughness: 0.2, flatShading: true });
  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(1.1), heartM);
  heart.position.y = 2.2;
  heart.castShadow = true;
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.1, 1.0, 8), flat(0x8d8f98));
  plinth.position.y = 0.5;
  group.add(heart, plinth);
  let state: ScaleState = { on: [] };
  let sum = 0;
  return {
    group,
    update(view) {
      state = view.state as ScaleState;
      sum = scaleSum(spec, state);
      plates.forEach((p, i) => {
        const lit = state.on.includes(i);
        p.mat.color.setHex(lit ? 0xffc46b : 0x6f7690);
        p.mat.emissive.setHex(lit ? 0xff9a2e : 0x1a2a55);
        p.mat.emissiveIntensity = lit ? 1.5 : 0.6;
        p.press = 1;
      });
    },
    words(gfx, ox, oy, oz) {
      plates.forEach((p, i) => gfx.label(String(spec.plates[i]), ox + p.x, oy + 0.5, oz + p.z, { size: 1.05, color: state.on.includes(i) ? "#2b1d08" : "#fff" }));
      const over = sum > spec.target;
      gfx.label(`${sum} / ${spec.target}`, ox, oy + 4.3, oz, { size: 1.2, color: over ? "#ff8a7a" : sum === spec.target ? "#9dffb0" : "#ffe2b0", bg: "rgba(8,12,24,0.88)" });
    },
    tick(t, dt) {
      heart.rotation.y = t * (0.5 + (sum / spec.target) * 2);
      const want = sum === spec.target ? 2.6 : sum > spec.target ? 0.15 : 0.3 + (sum / spec.target) * 1.2;
      heartM.emissiveIntensity += (want - heartM.emissiveIntensity) * Math.min(1, dt * 5);
      heartM.emissive.setHex(sum > spec.target ? 0xff4a3a : 0x4d8dff);
      for (const p of plates) {
        p.press = Math.max(0, p.press - dt * 4);
        p.mesh.position.y = 0.18 - Math.sin(p.press * Math.PI) * 0.08;
      }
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
      totems.forEach((t, i) => {
        const place = st.done.indexOf(i);
        gfx.label(place >= 0 ? `${place + 1}. ${spec.steps[spec.shown[i]!]}` : spec.steps[spec.shown[i]!]!, ox + t.x, oy + 4.4, oz + t.z, {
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
      const total = bars.reduce((a, b) => a + b, 0);
      const fault = flowFault(spec, bars);
      gfx.label(`${bars.join(" + ")} = ${total}`, ox, oy + 6.2, oz - 1, { size: 0.9, color: fault === "long" ? "#ff8a7a" : fault ? "#ffe2b0" : "#9dffb0", bg: "rgba(8,12,24,0.88)" });
      gfx.label(`${spec.gap} steps`, ox + ledge.position.x, oy + 3.2, oz + railZ, { size: 0.7, color: "#9cc0ff" });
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
    },
  };
}

// ---- an Echo, and their scattered memories ----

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
  const stones = spec.shown.map((_, i) => {
    const p = memoryPos(i);
    const mat = new THREE.MeshStandardMaterial({ color: 0x6f7690, roughness: 0.7, emissive: glow, emissiveIntensity: 0.35 });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.6, 0.3, 6), mat);
    mesh.position.set(p.x, 0.18, p.z);
    mesh.receiveShadow = true;
    group.add(mesh);
    return { mat, x: p.x, z: p.z };
  });
  let restored = false;
  let st: OrderState = { next: 0, done: [] };
  return {
    group,
    update(view) {
      restored = view.solved;
      st = view.state as OrderState;
      stones.forEach((s, i) => (s.mat.emissiveIntensity = st.done.includes(i) || restored ? 2.0 : 0.35));
    },
    tick(t) {
      model.tick(t, restored);
    },
    words(gfx, ox, oy, oz) {
      gfx.label(spec.echo.who, ox + ECHO.x, oy + 4.1, oz + ECHO.z, { size: 0.7, color: "#ffe2b0" });
      stones.forEach((s, i) => {
        const place = st.done.indexOf(i);
        const text = spec.echo.memory.steps[spec.shown[i]!]!;
        gfx.label(place >= 0 || restored ? `${(place >= 0 ? place : spec.shown[i]!) + 1}. ${text}` : text, ox + s.x, oy + 1.5, oz + s.z, {
          size: 0.62, color: place >= 0 || restored ? "#9dffb0" : "#fff", bg: "rgba(20,26,48,0.92)",
        });
      });
    },
  };
}

// ---- the gray statue ----

function mixing(spec: MixingSpec): Inner {
  const group = new THREE.Group();
  const jets: THREE.Mesh[] = [];
  spec.paints.forEach((paint, i) => {
    const p = fountainPos(i, spec.paints.length);
    const hex = PAINT_HEX[paint]!;
    const g = new THREE.Group();
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.6, 0.5, 14), flat(0x9c988f));
    basin.position.y = 0.25;
    basin.receiveShadow = true;
    const pool = new THREE.Mesh(new THREE.CircleGeometry(1.25, 20), new THREE.MeshStandardMaterial({ color: hex, roughness: 0.2, emissive: hex, emissiveIntensity: 0.25 }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.52;
    (pool.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.9;
    const jet = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.5, roughness: 0.3 }));
    jets.push(jet);
    g.add(basin, pool, jet);
    g.position.set(p.x, 0, p.z);
    group.add(g);
  });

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
  group.add(statue);
  const parts: THREE.Object3D[] = [body, head, arms];
  let asking = "";

  const setColor = (o: THREE.Object3D, hex: number) =>
    o.traverse((n) => {
      const m = (n as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.color) m.color.setHex(hex);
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
      const r = spec.rounds[st.round];
      const short = r ? r.ask.replace("Paint me ", "").replace(" on the color wheel", "").replace("the ", "") : "Thank you!";
      asking = short;
    },
    words(gfx, ox, oy, oz) {
      spec.paints.forEach((paint, i) => {
        const p = fountainPos(i, spec.paints.length);
        gfx.label(paint, ox + p.x, oy + 2.9, oz + p.z, { size: 0.75 });
      });
      gfx.label(asking, ox, oy + 5.2, oz, { size: 0.95, ...SIGN });
    },
    tick(t, dt) {
      jets.forEach((j, i) => (j.position.y = 1.1 + Math.abs(Math.sin(t * 2.4 + i)) * 0.7));
      pulse = Math.max(0, pulse - dt * 1.5);
      statue.scale.setScalar(1 + Math.sin(pulse * Math.PI) * 0.12);
    },
  };
}
