import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// One tile of the world: a square of land on a block of rock, with whatever grows and stands on it.
// (Felix, 2026-11-29, with a frame of a floating jungle outpost seen from above: "really like this 3d
// modelling. what if we want it so that we procedurally generate the tiles".)
//
// A tile is made from two numbers, where it lies, and from the world's seed, and from nothing else:
// made again from the same numbers it is the same tile, leaf for leaf. So a tile is never stored as
// shapes, only as "this square has been won". Everything solid on it is one mesh coloured point by
// point, and everything that glows (windows, lamps) is a second, so a tile is two goes at the
// graphics chip however much stands on it.

export const TILE = 20; // metres along a side
export type Light = { x: number; y: number; z: number; color: number };
export type Block = { x: number; z: number; r: number }; // something solid, as a round
export type Built = { group: THREE.Group; lights: Light[]; blocks: Block[]; kind: string };
const KINDS = ["outpost", "grove", "ruin", "yard"] as const;

type Rgb = [number, number, number];
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
const place = (x: number, y: number, z: number, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0): THREE.Matrix4 =>
  M.clone().compose(new THREE.Vector3(x, y, z), Q.clone().setFromEuler(E.set(rx, ry, rz, "YXZ")), new THREE.Vector3(sx, sy, sz));

/** A frond: a long leaf that rises from its foot, arcs over and tapers to a point. */
const frond = (len: number, wide: number, droop: number): THREE.BufferGeometry => {
  const g = new THREE.PlaneGeometry(wide, len, 2, 6).translate(0, len / 2, 0);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / len, a = t * droop;
    const x = p.getX(i) * (1 - t * 0.9), fold = Math.abs(p.getX(i)) / wide; // folded a little along its rib
    p.setXYZ(i, x, (Math.sin(a) / droop) * len + fold * 0.25 * wide, ((1 - Math.cos(a)) / droop) * len);
  }
  g.computeVertexNormals();
  return g;
};

export function buildTile(seed: number, i: number, j: number): Built {
  let s = (seed ^ Math.imul(i * 374761393 + j * 668265263, 1274126177)) >>> 0;
  const rnd = (): number => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0), (s >>> 8) / 16777216);
  const between = (a: number, b: number): number => a + (b - a) * rnd();
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
  const kind = i === 0 && j === 0 ? "outpost" : pick(KINDS);
  const solid: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
  const lights: Light[] = [], blocks: Block[] = [];
  const add = (to: THREE.BufferGeometry[], shape: THREE.BufferGeometry, color: Rgb, at: THREE.Matrix4, vary = 0.08): void => {
    const g = (shape.index ? shape.toNonIndexed() : shape.clone()).applyMatrix4(at);
    g.deleteAttribute("uv");
    const n = g.getAttribute("position").count, c = new Float32Array(n * 3), k = 1 + (rnd() - 0.5) * 2 * vary;
    for (let v = 0; v < n; v++) c.set([color[0] * k, color[1] * k, color[2] * k], v * 3);
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    to.push(g);
  };
  const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
  const H = TILE / 2;

  // ---- the land: turf on earth on a wedge of rock, its underside broken ----
  const GRASS: Rgb = kind === "ruin" ? [0.16, 0.24, 0.17] : [0.11, 0.25, 0.13];
  add(solid, box(TILE, 0.5, TILE), GRASS, place(0, -0.25, 0), 0.03);
  add(solid, box(TILE * 0.985, 1.3, TILE * 0.985), [0.26, 0.17, 0.11], place(0, -1.15, 0), 0.03);
  const rock = new THREE.ConeGeometry(TILE * 0.7, 11, 4, 4).rotateY(Math.PI / 4).rotateX(Math.PI).translate(0, -7.2, 0);
  const rp = rock.getAttribute("position") as THREE.BufferAttribute;
  for (let v = 0; v < rp.count; v++) {
    const y = rp.getY(v), deep = Math.min(1, (-1.8 - y) / 8), n = Math.sin(rp.getX(v) * 1.7 + j) * Math.cos(rp.getZ(v) * 1.3 + i) + Math.sin(y * 2.1 + rp.getX(v));
    if (y < -1.9) rp.setXYZ(v, rp.getX(v) * (1 + 0.1 * n * deep), y + 0.5 * n * deep, rp.getZ(v) * (1 + 0.1 * n * deep));
  }
  rock.computeVertexNormals();
  add(solid, rock, [0.2, 0.15, 0.13], place(0, 0, 0), 0.02);
  // a paved way from edge to edge both ways, so tiles join; each slab a little its own grey
  for (let k = -4; k <= 4; k++) {
    add(solid, box(2.1, 0.08, 2.1), [0.34, 0.36, 0.36], place(k * 2.2, 0.03, between(-0.08, 0.08), between(-0.04, 0.04)), 0.1);
    if (k) add(solid, box(2.1, 0.08, 2.1), [0.34, 0.36, 0.36], place(between(-0.08, 0.08), 0.03, k * 2.2, between(-0.04, 0.04)), 0.1);
  }
  const onWay = (x: number, z: number): boolean => Math.abs(x) < 1.7 || Math.abs(z) < 1.7;
  const free = (x: number, z: number, r: number): boolean => !onWay(x, z) && Math.abs(x) < H - r && Math.abs(z) < H - r && blocks.every((b) => Math.hypot(b.x - x, b.z - z) > b.r + r);
  const spot = (r: number, tries = 30): [number, number] | null => {
    for (let k = 0; k < tries; k++) {
      const x = between(-H + r, H - r), z = between(-H + r, H - r);
      if (free(x, z, r)) return [x, z];
    }
    return null;
  };

  // ---- things that are built ----
  const lamp = (x: number, z: number): void => {
    add(solid, new THREE.CylinderGeometry(0.06, 0.08, 4.2, 6), [0.1, 0.11, 0.12], place(x, 2.1, z));
    add(solid, box(0.5, 0.12, 0.3), [0.1, 0.11, 0.12], place(x, 4.2, z));
    add(glow, new THREE.SphereGeometry(0.17, 10, 8), [1.0, 0.95, 0.8], place(x, 4.08, z), 0);
    // the light it throws, as a pale cone: most lamps are not real lights, only the few nearest him
    add(glow, new THREE.ConeGeometry(1.9, 4.0, 14, 1, true), [0.16, 0.19, 0.16], place(x, 2.05, z), 0);
    lights.push({ x, y: 3.6, z, color: 0xcfe8ff });
    blocks.push({ x, z, r: 0.25 });
  };
  const cabin = (x: number, z: number, w: number, d: number, turn: number): void => {
    const at = (lx: number, ly: number, lz: number, sx = 1, sy = 1, sz = 1): THREE.Matrix4 => place(x, 0, z, turn).multiply(place(lx, ly, lz, 0, sx, sy, sz));
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) add(solid, box(0.18, 0.7, 0.18), [0.12, 0.12, 0.13], at(px * (w / 2 - 0.3), 0.35, pz * (d / 2 - 0.3)));
    add(solid, box(w, 2.5, d), [0.74, 0.72, 0.64], at(0, 1.95, 0), 0.03);
    add(solid, box(w + 0.4, 0.16, d + 0.4), [0.14, 0.16, 0.19], at(0, 3.28, 0));
    add(solid, box(w + 0.15, 0.3, d + 0.15), [0.85, 0.52, 0.12], at(0, 0.84, 0));               // a band of orange round its foot
    add(solid, box(1.0, 1.9, 0.08), [0.85, 0.52, 0.12], at(-w / 4, 1.65, d / 2 + 0.03));         // the door
    for (let k = 0; k < 3; k++) add(solid, box(1.2, 0.14, 0.34), [0.2, 0.21, 0.22], at(-w / 4, 0.56 - k * 0.2, d / 2 + 0.3 + k * 0.34)); // steps
    add(glow, box(w * 0.34, 0.8, 0.06), [1.0, 0.85, 0.5], at(w / 5, 2.1, d / 2 + 0.02), 0);      // lit windows
    add(glow, box(0.06, 0.8, d * 0.4), [1.0, 0.85, 0.5], at(w / 2 + 0.02, 2.1, 0), 0);
    add(solid, box(1.3, 0.5, 1.0), [0.3, 0.32, 0.34], at(w / 5, 3.6, -d / 6));                    // a unit on the roof
    add(solid, box(0.9, 0.05, 1.5), [0.08, 0.1, 0.16], at(-w / 4, 3.42, 0));                       // a dark panel
    add(solid, new THREE.CylinderGeometry(0.03, 0.03, 1.8, 5), [0.1, 0.1, 0.11], at(w / 2 - 0.3, 4.2, -d / 2 + 0.3));
    lights.push({ x: x + Math.sin(turn) * (d / 2 + 1.2), y: 2.0, z: z + Math.cos(turn) * (d / 2 + 1.2), color: 0xffc070 });
    blocks.push({ x, z, r: Math.max(w, d) * 0.6 });
  };
  const crate = (x: number, z: number): void => {
    const big = between(0.8, 1.4);
    add(solid, box(big * 1.6, big, big), pick<Rgb>([[0.72, 0.42, 0.1], [0.2, 0.36, 0.38], [0.42, 0.14, 0.12]]), place(x, big / 2, z, between(0, 3)));
    blocks.push({ x, z, r: big });
  };
  const pillar = (x: number, z: number): void => {
    const tall = between(1.2, 4.5);
    add(solid, new THREE.CylinderGeometry(0.42, 0.5, tall, 8), [0.48, 0.47, 0.42], place(x, tall / 2, z, 0, 1, 1, 1, between(-0.05, 0.05)));
    add(solid, box(1.2, 0.3, 1.2), [0.44, 0.43, 0.38], place(x, 0.15, z, between(0, 1)));
    if (tall > 3.5) add(solid, box(1.3, 0.35, 1.3), [0.5, 0.49, 0.44], place(x, tall + 0.17, z));
    blocks.push({ x, z, r: 0.75 });
  };

  // ---- things that grow ----
  const LEAF: Rgb[] = [[0.1, 0.34, 0.16], [0.14, 0.42, 0.2], [0.08, 0.28, 0.2], [0.2, 0.46, 0.18]];
  const F_LONG = frond(3.4, 0.9, 1.9), F_SHORT = frond(1.3, 0.5, 1.5), F_BROAD = frond(2.0, 1.3, 1.2);
  const palm = (x: number, z: number): void => {
    const tall = between(3.5, 7.5), lean = between(0, 0.35), way = between(0, 6.28);
    let px = x, pz = z;
    for (let k = 0; k < 5; k++) {
      const y = (k + 0.5) * (tall / 5), off = lean * (k / 5) ** 2 * tall * 0.35;
      px = x + Math.cos(way) * off;
      pz = z + Math.sin(way) * off;
      add(solid, new THREE.CylinderGeometry(0.13 - k * 0.012, 0.16 - k * 0.012, tall / 5 + 0.05, 6), [0.24, 0.19, 0.13], place(px, y, pz));
    }
    const c = pick(LEAF), n = 7 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) add(solid, F_LONG, c, place(px, tall, pz, (k / n) * 6.283 + between(-0.2, 0.2), between(0.75, 1.15), 1, 1, between(0.25, 0.85)), 0.2);
    blocks.push({ x, z, r: 0.3 });
  };
  const fern = (x: number, z: number, big = 1): void => {
    const c = pick(LEAF), n = 6 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) add(solid, F_SHORT, c, place(x, 0.02, z, (k / n) * 6.283 + between(-0.3, 0.3), big * between(0.7, 1.3), 1, 1, between(0.5, 1.0)), 0.2);
  };
  const broad = (x: number, z: number): void => {
    const c = pick(LEAF), tall = between(0.8, 2.2);
    add(solid, new THREE.CylinderGeometry(0.05, 0.07, tall, 5), [0.16, 0.26, 0.14], place(x, tall / 2, z));
    for (let k = 0; k < 5; k++) add(solid, F_BROAD, c, place(x, tall * between(0.6, 1), z, (k / 5) * 6.283 + between(-0.3, 0.3), between(0.6, 1), 1, 1, between(0.5, 1.1)), 0.2);
  };
  const bush = (x: number, z: number): void => {
    for (let k = 0; k < 3; k++) add(solid, new THREE.IcosahedronGeometry(between(0.4, 0.8), 1), pick(LEAF), place(x + between(-0.5, 0.5), between(0.25, 0.6), z + between(-0.5, 0.5), between(0, 3), 1, 0.75, 1), 0.15);
  };

  // ---- what each kind of tile has ----
  if (kind === "outpost") {
    const a = spot(4.5) ?? [-5.5, -5.5];
    cabin(a[0], a[1], 5.2, 3.8, pick([0, Math.PI / 2]));
    const b = spot(3.4);
    if (b) cabin(b[0], b[1], 3.6, 3.0, pick([0, Math.PI / 2]));
    for (const [x, z] of [[2.4, 2.4], [-2.4, -2.4]] as const) if (rnd() < 0.8) lamp(x * (rnd() < 0.5 ? 1 : -1), z);
    for (let k = 0; k < 3; k++) { const p = spot(1.5); if (p) crate(p[0], p[1]); }
  } else if (kind === "yard") {
    for (let k = 0; k < 7; k++) { const p = spot(1.5); if (p) crate(p[0], p[1]); }
    const p = spot(1.2);
    if (p) { add(solid, new THREE.CylinderGeometry(0.06, 0.06, 1.6, 5), [0.1, 0.1, 0.11], place(p[0], 0.8, p[1])); add(solid, new THREE.SphereGeometry(0.9, 12, 6, 0, 6.283, 0, 1.1), [0.7, 0.7, 0.66], place(p[0], 1.9, p[1], between(0, 6), 1, 1, 1, 2.2)); blocks.push({ x: p[0], z: p[1], r: 0.6 }); }
    lamp(2.4, -2.4);
  } else if (kind === "ruin") {
    for (let k = 0; k < 8; k++) { const p = spot(1.2); if (p) pillar(p[0], p[1]); }
    if (rnd() < 0.7) lamp(-2.4, 2.4);
  } else {
    // a grove, with a pool in it
    const p = spot(3.2);
    if (p) { add(glow, new THREE.CircleGeometry(between(2.0, 3.0), 18).rotateX(-Math.PI / 2), [0.05, 0.16, 0.2], place(p[0], 0.04, p[1]), 0); blocks.push({ x: p[0], z: p[1], r: 2.4 }); }
  }
  const lush = kind === "grove" ? 16 : kind === "outpost" ? 9 : 6;
  for (let k = 0; k < lush; k++) { const p = spot(0.9); if (p) palm(p[0], p[1]); }
  for (let k = 0; k < lush * 1.4; k++) { const p = spot(0.7); if (p) broad(p[0], p[1]); }
  for (let k = 0; k < lush * 2.2; k++) { const x = between(-H + 0.6, H - 0.6), z = between(-H + 0.6, H - 0.6); if (!onWay(x, z)) rnd() < 0.7 ? fern(x, z, between(0.8, 1.6)) : bush(x, z); }
  // the edges are thick with it, as a clearing is
  for (let k = 0; k < 26; k++) { const t = between(-H + 0.5, H - 0.5), e = pick([-1, 1]) * (H - between(0.4, 1.4)); const [x, z] = rnd() < 0.5 ? [t, e] : [e, t]; if (!onWay(x, z)) fern(x, z, between(1, 1.8)); }

  const group = new THREE.Group();
  const land = new THREE.Mesh(mergeGeometries(solid), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }));
  group.add(land);
  if (glow.length) {
    const lit = new THREE.Mesh(mergeGeometries(glow), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    group.add(lit);
  }
  group.position.set(i * TILE, 0, j * TILE);
  for (const g of [...solid, ...glow]) g.dispose();
  return { group, kind, lights: lights.map((l) => ({ ...l, x: l.x + i * TILE, z: l.z + j * TILE })), blocks: blocks.map((b) => ({ ...b, x: b.x + i * TILE, z: b.z + j * TILE })) };
}
