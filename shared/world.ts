import { Rng } from "./rng";

// A realm is one level of the Deep: rooms and corridors cut out of the dark,
// built whole from (seed, depth). The server, each browser and an offline
// browser all call generateWorld and get the same level, so nothing about
// its shape ever travels over the network.
//
// Felix, 2026-11-28: "i dont like how i have to go a stage to solve things.
// its should feel more like diablo, where im killing a bunch of monster and
// stuff, but along the way i have to answer or solve actual things". So a
// level is one road: a camp, five rooms whose far doors are locked by the
// mechanism standing in them, and a Warden's hall with the stairs down.
// Three more rooms hang off the road for whoever wants everything. Every
// room and corridor past the camp has monsters in it.

export type SiteKind = "stones" | "ratchet" | "flow" | "targets" | "mirrors" | "echo" | "mixing" | "race";
export type Subject = "math" | "science" | "history" | "art";

export interface SiteDef {
  key: string; // r<realm>s<index>, the id a collected page is saved under
  index: number;
  kind: SiteKind;
  subject: Subject;
  x: number;
  z: number;
  y: number;
  /** on the road to the Warden (its door must open), or off to one side */
  main: boolean;
  /** how far along the road: 0 is the first lock */
  order: number;
}

export interface RoomDef {
  x: number;
  z: number;
  half: number;
  kind: "camp" | "lock" | "side" | "warden";
  site: number; // index into sites, or -1
}

/** A door across a corridor, held shut by the mechanism in the room before it. */
export interface DoorDef {
  x: number;
  z: number;
  /** the corridor runs along this axis; the door lies across it */
  along: "x" | "z";
  site: number;
}

export interface CampDef {
  x: number;
  z: number;
  count: number;
}

export type PropKind = "pillar" | "brazier" | "crate" | "urn";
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
  floor: [number, number, number];
  floor2: [number, number, number];
  wall: [number, number, number];
  trim: [number, number, number];
  flame: [number, number, number];
  dark: [number, number, number];
  hush: [number, number, number];
}

export interface WorldDef {
  seed: number;
  realm: number;
  name: string;
  size: number; // the level sits in [-size/2, size/2] on x and z
  res: number; // cells per side of the grid
  cell: number;
  /** floor is a little above zero, everything else is far below: the height is also the map of where one can stand */
  heights: Float32Array;
  palette: Palette;
  spawn: { x: number; z: number; y: number };
  gate: { x: number; z: number; y: number };
  arena: { x: number; z: number };
  rooms: RoomDef[];
  doors: DoorDef[];
  sites: SiteDef[];
  camps: CampDef[];
  props: Prop[];
  propGrid: Map<number, number[]>;
  pagesToLeave: number;
}

export const SITE_RADIUS = 13;
export const FLOOR = 0.2;
export const ROOM_HALF = 16;
export const CORRIDOR_HALF = 3;
const SLOT = 56;
const SLOTS = 5;
const GRID = 8;

const PALETTES: Palette[] = [
  { name: "The Gray Cellars", floor: [0.42, 0.44, 0.52], floor2: [0.34, 0.37, 0.46], wall: [0.3, 0.32, 0.42], trim: [0.5, 0.62, 0.9], flame: [1.0, 0.66, 0.3], dark: [0.02, 0.03, 0.07], hush: [0.2, 0.23, 0.32] },
  { name: "The Ember Vaults", floor: [0.5, 0.4, 0.36], floor2: [0.42, 0.32, 0.3], wall: [0.36, 0.24, 0.24], trim: [1.0, 0.5, 0.25], flame: [1.0, 0.5, 0.2], dark: [0.06, 0.02, 0.03], hush: [0.26, 0.2, 0.22] },
  { name: "The Sunken Sands", floor: [0.62, 0.54, 0.38], floor2: [0.52, 0.45, 0.32], wall: [0.44, 0.36, 0.26], trim: [0.3, 0.8, 0.75], flame: [1.0, 0.75, 0.35], dark: [0.05, 0.04, 0.02], hush: [0.27, 0.25, 0.22] },
  { name: "The Frozen Stair", floor: [0.52, 0.6, 0.68], floor2: [0.42, 0.5, 0.6], wall: [0.34, 0.42, 0.54], trim: [0.7, 0.9, 1.0], flame: [0.6, 0.85, 1.0], dark: [0.02, 0.04, 0.08], hush: [0.22, 0.26, 0.33] },
];

const NAME_A = ["Hollow", "Silent", "Drowned", "Amber", "Iron", "Moss", "Star", "Ashen", "Copper", "Mist", "Bone", "Raven"];
const NAME_B = ["Halls", "Galleries", "Wells", "Steps", "Crossing", "Archive", "Works", "Reach", "Cisterns", "Stacks"];

// Which mechanism stands in each of a level's eight rooms, and what it
// teaches. Every level has all four subjects.
const SITE_PLAN: Array<[SiteKind, Subject]> = [
  // (the number maze, "stones", stood here: it was sums on stones, and read as homework)
  ["ratchet", "math"],
  ["echo", "history"],
  ["mixing", "art"],
  ["mirrors", "science"],
  ["targets", "science"],
  ["echo", "history"],
  ["flow", "math"],
  ["race", "math"],
];

/** A level's name, without building the level. */
export function realmName(seed: number, realm: number): string {
  if (realm < PALETTES.length) return PALETTES[realm]!.name;
  const r = new Rng((seed ^ Math.imul(realm + 7, 0x27d4eb2f)) >>> 0);
  return `The ${r.pick(NAME_A)} ${r.pick(NAME_B)}`;
}

interface Slot { i: number; j: number }
const slotKey = (s: Slot) => s.j * SLOTS + s.i;
const slotCenter = (s: Slot) => ({ x: (s.i - (SLOTS - 1) / 2) * SLOT, z: (s.j - (SLOTS - 1) / 2) * SLOT });
const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** A road of `length` rooms that never crosses itself. */
function road(rng: Rng, length: number): Slot[] {
  for (;;) {
    const path: Slot[] = [{ i: rng.int(0, SLOTS - 1), j: rng.int(0, SLOTS - 1) }];
    const used = new Set([slotKey(path[0]!)]);
    while (path.length < length) {
      const here = path[path.length - 1]!;
      const next = rng.shuffle(NEIGHBORS.map(([di, dj]) => ({ i: here.i + di, j: here.j + dj })))
        .find((s) => s.i >= 0 && s.j >= 0 && s.i < SLOTS && s.j < SLOTS && !used.has(slotKey(s)));
      if (!next) break; // walked into a corner: start over
      path.push(next);
      used.add(slotKey(next));
    }
    if (path.length === length) return path;
  }
}

export function generateWorld(seed: number, realm: number): WorldDef {
  const size = 300;
  const res = 151;
  const cell = size / (res - 1);
  const half = size / 2;

  for (let attempt = 0; ; attempt++) {
    const rng = new Rng(((seed ^ Math.imul(realm + 1, 0x85ebca6b)) + attempt * 7919) >>> 0);
    const path = road(rng, 7);
    const used = new Set(path.map(slotKey));
    // three rooms off to the side of the road
    const sides: Array<{ slot: Slot; from: Slot }> = [];
    for (const from of rng.shuffle(path.slice(0, 6))) {
      for (const [di, dj] of rng.shuffle([...NEIGHBORS])) {
        const s = { i: from.i + di, j: from.j + dj };
        if (sides.length >= 3 || s.i < 0 || s.j < 0 || s.i >= SLOTS || s.j >= SLOTS || used.has(slotKey(s))) continue;
        used.add(slotKey(s));
        sides.push({ slot: s, from });
        break;
      }
    }
    if (sides.length < 3) continue;

    const heights = new Float32Array(res * res).fill(-6);
    const carve = (x0: number, z0: number, x1: number, z1: number) => {
      const i0 = Math.max(1, Math.round((Math.min(x0, x1) + half) / cell));
      const i1 = Math.min(res - 2, Math.round((Math.max(x0, x1) + half) / cell));
      const j0 = Math.max(1, Math.round((Math.min(z0, z1) + half) / cell));
      const j1 = Math.min(res - 2, Math.round((Math.max(z0, z1) + half) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) heights[j * res + i] = FLOOR;
    };
    const room = (s: Slot) => {
      const c = slotCenter(s);
      carve(c.x - ROOM_HALF, c.z - ROOM_HALF, c.x + ROOM_HALF, c.z + ROOM_HALF);
      return c;
    };
    const corridor = (a: Slot, b: Slot) => {
      const p = slotCenter(a);
      const q = slotCenter(b);
      if (a.i !== b.i) carve(p.x, p.z - CORRIDOR_HALF, q.x, q.z + CORRIDOR_HALF);
      else carve(p.x - CORRIDOR_HALF, p.z, q.x + CORRIDOR_HALF, q.z);
    };

    const world: WorldDef = {
      seed, realm, name: realmName(seed, realm), size, res, cell, heights,
      palette: PALETTES[realm % PALETTES.length]!,
      spawn: { x: 0, z: 0, y: FLOOR }, gate: { x: 0, z: 0, y: FLOOR }, arena: { x: 0, z: 0 },
      rooms: [], doors: [], sites: [], camps: [], props: [], propGrid: new Map(), pagesToLeave: 5,
    };

    const plan = rng.shuffle(SITE_PLAN);
    const addSite = (c: { x: number; z: number }, main: boolean, order: number): number => {
      const n = world.sites.length;
      const [kind, subject] = plan[n]!;
      world.sites.push({ key: `r${realm}s${n}`, index: n, kind, subject, x: c.x, z: c.z, y: FLOOR, main, order });
      return n;
    };

    path.forEach((s, k) => {
      const c = room(s);
      if (k > 0) corridor(path[k - 1]!, s);
      if (k === 0) {
        world.spawn = { x: c.x, z: c.z, y: FLOOR };
        world.rooms.push({ ...c, half: ROOM_HALF, kind: "camp", site: -1 });
      } else if (k === 6) {
        world.arena = { x: c.x, z: c.z };
        world.gate = { x: c.x, z: c.z - 11, y: FLOOR };
        world.rooms.push({ ...c, half: ROOM_HALF, kind: "warden", site: -1 });
      } else {
        const site = addSite(c, true, k - 1);
        world.rooms.push({ ...c, half: ROOM_HALF, kind: "lock", site });
        // its far door: across the corridor to the next room, just outside this one
        const n = slotCenter(path[k + 1]!);
        const dx = Math.sign(n.x - c.x);
        const dz = Math.sign(n.z - c.z);
        world.doors.push({ x: c.x + dx * (ROOM_HALF + 4), z: c.z + dz * (ROOM_HALF + 4), along: dx !== 0 ? "x" : "z", site });
      }
    });
    for (const side of sides) {
      const c = room(side.slot);
      corridor(side.from, side.slot);
      const site = addSite(c, false, 99);
      world.rooms.push({ ...c, half: ROOM_HALF, kind: "side", site });
    }

    // monsters: two packs in every room past the camp, and a few in each corridor
    for (const r of world.rooms) {
      if (r.kind === "camp" || r.kind === "warden") continue;
      const corners = rng.shuffle([[1, 1], [1, -1], [-1, 1], [-1, -1]] as const).slice(0, 2);
      for (const [sx, sz] of corners) world.camps.push({ x: r.x + sx * 10.5, z: r.z + sz * 10.5, count: rng.int(3, 4) });
    }
    const hall = (a: Slot, b: Slot) => {
      const p = slotCenter(a);
      const q = slotCenter(b);
      world.camps.push({ x: p.x + (q.x - p.x) * 0.66, z: p.z + (q.z - p.z) * 0.66, count: rng.int(2, 3) });
    };
    for (let k = 1; k < path.length - 1; k++) hall(path[k]!, path[k + 1]!);
    for (const side of sides) hall(side.from, side.slot);

    // pillars, fires and clutter
    const addProp = (p: Prop) => {
      if (heightAt(world, p.x, p.z) < 0) return;
      const idx = world.props.push(p) - 1;
      if (p.r <= 0) return;
      const key = gridKey(p.x, p.z);
      const list = world.propGrid.get(key);
      if (list) list.push(idx);
      else world.propGrid.set(key, [idx]);
    };
    for (const r of world.rooms) {
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        addProp({ kind: "pillar", x: r.x + sx * 12.5, z: r.z + sz * 12.5, y: FLOOR, r: 1.0, scale: 1, rot: 0 });
        addProp({ kind: "brazier", x: r.x + sx * 14.6, z: r.z + sz * 5.5, y: FLOOR, r: 0.6, scale: 1, rot: 0 });
      }
      for (let n = rng.int(3, 7); n > 0; n--) {
        const along = rng.range(-14, 14);
        const edge = rng.pick([-1, 1]) * rng.range(13.8, 15);
        const [x, z] = rng.chance(0.5) ? [r.x + along, r.z + edge] : [r.x + edge, r.z + along];
        if (Math.abs(along) < 5) continue; // keep the doorways clear
        addProp({ kind: rng.chance(0.5) ? "crate" : "urn", x, z, y: FLOOR, r: 0.7, scale: rng.range(0.8, 1.2), rot: rng.range(0, Math.PI) });
      }
    }
    return world;
  }
}

function gridKey(x: number, z: number): number {
  return (Math.floor(x / GRID) + 512) * 4096 + (Math.floor(z / GRID) + 512);
}

/** The height under a point: FLOOR where there is floor, far below where there is none. No smoothing: a wall is a wall. */
export function heightAt(world: WorldDef, x: number, z: number): number {
  const { res, cell, size } = world;
  const i = Math.round((x + size / 2) / cell);
  const j = Math.round((z + size / 2) / cell);
  if (i < 0 || j < 0 || i >= res || j >= res) return -6;
  return world.heights[j * res + i]!;
}

export function walkable(world: WorldDef, x: number, z: number): boolean {
  return heightAt(world, x, z) > 0;
}

/**
 * Move a body of radius `r` from (x, z) by (dx, dz), sliding along walls,
 * pillars and clutter. Returns where it ends up.
 */
export function moveOnWorld(world: WorldDef, x: number, z: number, dx: number, dz: number, r: number): { x: number; z: number } {
  // a body is open ground on all four sides of itself, so it cannot lean into a wall
  const open = (px: number, pz: number) =>
    walkable(world, px - r, pz) && walkable(world, px + r, pz) && walkable(world, px, pz - r) && walkable(world, px, pz + r);
  let nx = x + dx;
  let nz = z + dz;
  if (!open(nx, nz)) {
    if (open(nx, z)) nz = z;
    else if (open(x, nz)) nx = x;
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
  if (!open(nx, nz)) return { x, z };
  return { x: nx, z: nz };
}

export function siteAt(world: WorldDef, x: number, z: number, pad = 0): SiteDef | null {
  for (const s of world.sites) {
    if (Math.hypot(s.x - x, s.z - z) < SITE_RADIUS + pad) return s;
  }
  return null;
}

/** The room a point is in, if any. */
export function roomAt(world: WorldDef, x: number, z: number): RoomDef | null {
  for (const r of world.rooms) if (Math.abs(x - r.x) <= r.half + 1 && Math.abs(z - r.z) <= r.half + 1) return r;
  return null;
}
