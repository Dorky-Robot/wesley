import { Rng, fbm, noise2 } from "./rng";

// A realm is one island, built whole from (seed, realm number). The server,
// each browser and an offline browser all call generateWorld and get the same
// island, so nothing about the land ever travels over the network.

export type SiteKind = "stones" | "scale" | "targets" | "mirrors" | "echo" | "mixing";
export type Subject = "math" | "science" | "history" | "art";

export interface SiteDef {
  key: string; // r<realm>s<index>, the id a collected page is saved under
  index: number;
  kind: SiteKind;
  subject: Subject;
  x: number;
  z: number;
  y: number;
}

export interface CampDef {
  x: number;
  z: number;
  count: number;
}

export type PropKind = "pine" | "oak" | "palm" | "rock" | "bush";
export interface Prop {
  kind: PropKind;
  x: number;
  z: number;
  y: number;
  r: number; // collision radius, 0 for none
  scale: number;
  rot: number;
}

export interface Palette {
  name: string;
  grass: [number, number, number];
  grassDry: [number, number, number];
  forest: [number, number, number];
  sand: [number, number, number];
  rock: [number, number, number];
  leaf: [number, number, number];
  leaf2: [number, number, number];
  skyTop: [number, number, number];
  skyHorizon: [number, number, number];
  water: [number, number, number];
  waterDeep: [number, number, number];
  sun: [number, number, number];
}

export interface WorldDef {
  seed: number;
  realm: number;
  name: string;
  size: number; // the island sits in [-size/2, size/2] on x and z
  res: number; // vertices per side of the height grid
  cell: number;
  heights: Float32Array;
  moisture: Float32Array;
  palette: Palette;
  spawn: { x: number; z: number; y: number };
  gate: { x: number; z: number; y: number };
  sites: SiteDef[];
  camps: CampDef[];
  props: Prop[];
  propGrid: Map<number, number[]>;
  pagesToLeave: number;
}

export const SITE_RADIUS = 13;
export const SEA_LEVEL = 0;
const GRID = 8;

const PALETTES: Palette[] = [
  {
    name: "Greenhollow",
    grass: [0.42, 0.66, 0.3], grassDry: [0.62, 0.7, 0.34], forest: [0.24, 0.5, 0.27],
    sand: [0.93, 0.85, 0.62], rock: [0.55, 0.55, 0.58], leaf: [0.22, 0.52, 0.26], leaf2: [0.36, 0.63, 0.28],
    skyTop: [0.25, 0.52, 0.9], skyHorizon: [0.78, 0.9, 0.98], water: [0.2, 0.68, 0.78], waterDeep: [0.07, 0.3, 0.55],
    sun: [1.0, 0.95, 0.84],
  },
  {
    name: "Emberwood",
    grass: [0.66, 0.6, 0.28], grassDry: [0.78, 0.62, 0.3], forest: [0.6, 0.42, 0.2],
    sand: [0.9, 0.8, 0.6], rock: [0.5, 0.46, 0.46], leaf: [0.85, 0.42, 0.14], leaf2: [0.93, 0.68, 0.18],
    skyTop: [0.36, 0.42, 0.8], skyHorizon: [0.99, 0.82, 0.66], water: [0.24, 0.58, 0.7], waterDeep: [0.1, 0.24, 0.46],
    sun: [1.0, 0.86, 0.68],
  },
  {
    name: "Sunscar Dunes",
    grass: [0.86, 0.74, 0.44], grassDry: [0.9, 0.78, 0.5], forest: [0.56, 0.62, 0.3],
    sand: [0.96, 0.87, 0.6], rock: [0.72, 0.52, 0.4], leaf: [0.34, 0.56, 0.3], leaf2: [0.5, 0.66, 0.32],
    skyTop: [0.2, 0.5, 0.92], skyHorizon: [0.98, 0.9, 0.72], water: [0.18, 0.72, 0.74], waterDeep: [0.05, 0.34, 0.52],
    sun: [1.0, 0.94, 0.78],
  },
  {
    name: "Frostmere",
    grass: [0.86, 0.91, 0.95], grassDry: [0.74, 0.84, 0.9], forest: [0.62, 0.76, 0.8],
    sand: [0.8, 0.84, 0.86], rock: [0.5, 0.56, 0.66], leaf: [0.2, 0.42, 0.4], leaf2: [0.84, 0.92, 0.96],
    skyTop: [0.3, 0.5, 0.82], skyHorizon: [0.86, 0.92, 0.98], water: [0.3, 0.62, 0.78], waterDeep: [0.1, 0.26, 0.5],
    sun: [0.95, 0.96, 1.0],
  },
];

const NAME_A = ["Green", "Ember", "Sun", "Frost", "Moss", "Star", "Thunder", "Willow", "Copper", "Mist", "Honey", "Raven"];
const NAME_B = ["hollow", "wood", "reach", "mere", "haven", "crest", "fall", "wick", "moor", "cove", "garden", "spire"];

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Which challenge stands at each of a realm's eight sites, and what it
// teaches. Every realm has all four subjects; math gets the extra seat.
const SITE_PLAN: Array<[SiteKind, Subject]> = [
  ["stones", "math"],
  ["echo", "history"],
  ["mixing", "art"],
  ["mirrors", "science"],
  ["targets", "math"],
  ["echo", "history"],
  ["targets", "science"],
  ["scale", "math"],
];

/** An island's name, without building the island. */
export function realmName(seed: number, realm: number): string {
  if (realm < PALETTES.length) return PALETTES[realm]!.name;
  const r = new Rng((seed ^ Math.imul(realm + 7, 0x27d4eb2f)) >>> 0);
  return r.pick(NAME_A) + r.pick(NAME_B);
}

export function generateWorld(seed: number, realm: number): WorldDef {
  const rng = new Rng((seed ^ Math.imul(realm + 1, 0x85ebca6b)) >>> 0);
  const ns = rng.int(1, 1 << 30);
  const size = 300;
  const res = 151;
  const cell = size / (res - 1);
  const heights = new Float32Array(res * res);
  const moisture = new Float32Array(res * res);
  const half = size / 2;

  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const x = -half + i * cell;
      const z = -half + j * cell;
      const d = Math.hypot(x, z) / half + (fbm(ns, x * 0.011 + 40, z * 0.011 + 40, 3) - 0.5) * 0.42;
      const mask = smoothstep(0.93, 0.42, d);
      const hills = fbm(ns + 7, x * 0.018, z * 0.018, 5);
      const ridge = Math.pow(fbm(ns + 31, x * 0.008, z * 0.008, 3), 2.2) * 9;
      heights[j * res + i] = -3.2 + mask * (4.6 + hills * 5.5 + ridge);
      moisture[j * res + i] = fbm(ns + 99, x * 0.013, z * 0.013, 3);
    }
  }

  const world: WorldDef = {
    seed, realm,
    name: realmName(seed, realm),
    size, res, cell, heights, moisture,
    palette: PALETTES[realm % PALETTES.length]!,
    spawn: { x: 0, z: 0, y: 0 },
    gate: { x: 0, z: 0, y: 0 },
    sites: [], camps: [], props: [], propGrid: new Map(),
    pagesToLeave: 5,
  };

  const landAround = (x: number, z: number, r: number, min: number) => {
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      if (heightAt(world, x + Math.cos(ang) * r, z + Math.sin(ang) * r) < min) return false;
    }
    return heightAt(world, x, z) >= min;
  };

  // The village: the nearest good ground to the middle of the island.
  let spawn = { x: 0, z: 0 };
  search: for (let r = 0; r < 90; r += 6) {
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2 + r;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const h = heightAt(world, x, z);
      if (h > 2 && h < 7 && landAround(x, z, 22, 1.2)) {
        spawn = { x, z };
        break search;
      }
    }
  }

  // Sites, spaced out so each is a walk and a small adventure apart.
  const placed: Array<{ x: number; z: number }> = [];
  let spacing = 46;
  const kinds = SITE_PLAN;
  const order = rng.shuffle(kinds.map((_, i) => i));
  for (let tries = 0; placed.length < kinds.length && tries < 6000; tries++) {
    if (tries > 0 && tries % 900 === 0) spacing -= 5;
    const x = rng.range(-half * 0.8, half * 0.8);
    const z = rng.range(-half * 0.8, half * 0.8);
    const h = heightAt(world, x, z);
    if (h < 1.6 || h > 9.5) continue;
    if (!landAround(x, z, SITE_RADIUS + 5, 1.0)) continue;
    if (Math.hypot(x - spawn.x, z - spawn.z) < 38) continue;
    if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < spacing)) continue;
    placed.push({ x, z });
  }

  const flatten = (cx: number, cz: number, inner: number, outer: number): number => {
    const target = Math.max(1.7, heightAt(world, cx, cz));
    const i0 = Math.max(0, Math.floor((cx - outer + half) / cell));
    const i1 = Math.min(res - 1, Math.ceil((cx + outer + half) / cell));
    const j0 = Math.max(0, Math.floor((cz - outer + half) / cell));
    const j1 = Math.min(res - 1, Math.ceil((cz + outer + half) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(-half + i * cell - cx, -half + j * cell - cz);
        const t = smoothstep(outer, inner, d);
        const k = j * res + i;
        heights[k] = heights[k]! + (target - heights[k]!) * t;
      }
    }
    return target;
  };

  world.spawn = { ...spawn, y: flatten(spawn.x, spawn.z, 17, 27) };
  world.gate = { x: spawn.x, z: spawn.z - 13, y: world.spawn.y };
  placed.forEach((p, n) => {
    const [kind, subject] = kinds[order[n]!]!;
    const y = flatten(p.x, p.z, SITE_RADIUS + 1.5, SITE_RADIUS + 9);
    world.sites.push({ key: `r${realm}s${n}`, index: n, kind, subject, x: p.x, z: p.z, y });
  });

  const clearOfPlaces = (x: number, z: number, pad: number) =>
    Math.hypot(x - spawn.x, z - spawn.z) > 19 + pad &&
    world.sites.every((s) => Math.hypot(s.x - x, s.z - z) > SITE_RADIUS + 3 + pad);

  // Murk camps sit between places, never on top of one.
  for (let tries = 0; world.camps.length < 6 && tries < 3000; tries++) {
    const x = rng.range(-half * 0.75, half * 0.75);
    const z = rng.range(-half * 0.75, half * 0.75);
    if (heightAt(world, x, z) < 1.5 || !landAround(x, z, 6, 1.0)) continue;
    if (!clearOfPlaces(x, z, 14)) continue;
    if (Math.hypot(x - spawn.x, z - spawn.z) < 45) continue;
    if (world.camps.some((c) => Math.hypot(c.x - x, c.z - z) < 40)) continue;
    world.camps.push({ x, z, count: rng.int(2, 4) });
  }

  // Trees, rocks and bushes.
  const addProp = (p: Prop) => {
    const idx = world.props.push(p) - 1;
    if (p.r <= 0) return;
    const key = gridKey(p.x, p.z);
    const list = world.propGrid.get(key);
    if (list) list.push(idx);
    else world.propGrid.set(key, [idx]);
  };
  for (let n = 0; n < 5200; n++) {
    const x = rng.range(-half, half);
    const z = rng.range(-half, half);
    const h = heightAt(world, x, z);
    if (h < 0.5) continue;
    if (!clearOfPlaces(x, z, 0)) continue;
    if (world.camps.some((c) => Math.hypot(c.x - x, c.z - z) < 7)) continue;
    const m = sample(world, moisture, x, z);
    const roll = rng.float();
    const scale = rng.range(0.8, 1.35);
    const rot = rng.range(0, Math.PI * 2);
    // Keep the ground on the camera's side of each site open: it looks from the south-east.
    if (world.sites.some((s) => x - s.x + (z - s.z) > 0 && Math.hypot(x - s.x, z - s.z) < SITE_RADIUS + 14)) {
      if (roll < 0.25) addProp({ kind: "bush", x, z, y: h, r: 0, scale, rot });
      continue;
    }
    if (h < 1.1) {
      if (roll < 0.1) addProp({ kind: "palm", x, z, y: h, r: 0.5, scale, rot });
      else if (roll < 0.16) addProp({ kind: "rock", x, z, y: h, r: 0.9 * scale, scale, rot });
      continue;
    }
    const wooded = smoothstep(0.42, 0.62, m);
    if (roll < 0.06 + wooded * 0.62) {
      const clump = noise2(ns + 5, x * 0.2, z * 0.2);
      if (clump < 0.35) continue;
      addProp({ kind: h > 6.5 || m > 0.6 ? "pine" : "oak", x, z, y: h, r: 0.65, scale, rot });
    } else if (roll < 0.1 + wooded * 0.62) {
      addProp({ kind: "rock", x, z, y: h, r: 0.9 * scale, scale, rot });
    } else if (roll < 0.2 + wooded * 0.6) {
      addProp({ kind: "bush", x, z, y: h, r: 0, scale, rot });
    }
  }

  return world;
}

function gridKey(x: number, z: number): number {
  return (Math.floor(x / GRID) + 512) * 4096 + (Math.floor(z / GRID) + 512);
}

function sample(world: WorldDef, field: Float32Array, x: number, z: number): number {
  const { res, cell, size } = world;
  const fx = Math.min(res - 1.001, Math.max(0, (x + size / 2) / cell));
  const fz = Math.min(res - 1.001, Math.max(0, (z + size / 2) / cell));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const a = field[j * res + i]!;
  const b = field[j * res + i + 1]!;
  const c = field[(j + 1) * res + i]!;
  const d = field[(j + 1) * res + i + 1]!;
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

export function heightAt(world: WorldDef, x: number, z: number): number {
  return sample(world, world.heights, x, z);
}

export function moistureAt(world: WorldDef, x: number, z: number): number {
  return sample(world, world.moisture, x, z);
}

/** Ground you can stand on: land, or water no deeper than the shins. */
export function walkable(world: WorldDef, x: number, z: number): boolean {
  const half = world.size / 2 - 2;
  if (x < -half || x > half || z < -half || z > half) return false;
  return heightAt(world, x, z) > -0.45;
}

/**
 * Move a body of radius `r` from (x, z) by (dx, dz), sliding along water's
 * edge, trees and rocks. Returns where it ends up.
 */
export function moveOnWorld(world: WorldDef, x: number, z: number, dx: number, dz: number, r: number): { x: number; z: number } {
  let nx = x + dx;
  let nz = z + dz;
  if (!walkable(world, nx, nz)) {
    if (walkable(world, nx, z)) nz = z;
    else if (walkable(world, x, nz)) nx = x;
    else return { x, z };
  }
  const gx = Math.floor(nx / GRID);
  const gz = Math.floor(nz / GRID);
  for (let a = -1; a <= 1; a++) {
    for (let b = -1; b <= 1; b++) {
      const list = world.propGrid.get((gx + a + 512) * 4096 + (gz + b + 512));
      if (!list) continue;
      for (const idx of list) {
        const p = world.props[idx]!;
        const ox = nx - p.x;
        const oz = nz - p.z;
        const min = p.r + r;
        const d2 = ox * ox + oz * oz;
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          nx = p.x + (ox / d) * min;
          nz = p.z + (oz / d) * min;
        }
      }
    }
  }
  if (!walkable(world, nx, nz)) return { x, z };
  return { x: nx, z: nz };
}

export function siteAt(world: WorldDef, x: number, z: number, pad = 0): SiteDef | null {
  for (const s of world.sites) {
    if (Math.hypot(s.x - x, s.z - z) < SITE_RADIUS + pad) return s;
  }
  return null;
}
