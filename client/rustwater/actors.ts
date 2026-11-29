import * as THREE from "three";
import type { Paint } from "./boy";

// The others the machine draws, each a few plain shapes like the boy, standing on the origin and
// facing away down -z, measured in metres. They are placeholders in the same sense he is.

const box = (to: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  to.add(m);
  return m;
};
const tube = (to: THREE.Object3D, mat: THREE.Material, r: number, len: number, x: number, y: number, z: number, lie = false): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), mat);
  m.position.set(x, y, z);
  if (lie) m.rotation.z = Math.PI / 2;
  to.add(m);
  return m;
};

/** Dent: an old hauling robot, square, rust and moss, with two lamps for eyes that are dark while it sleeps. */
export function buildDent(g: THREE.Group, flat: Paint): { eyes: THREE.Mesh[]; armL: THREE.Mesh; armR: THREE.Mesh } {
  const RUST = flat(0.66, 0.36, 0.18), DARK = flat(0.30, 0.20, 0.16), MOSS = flat(0.42, 0.52, 0.24), EYE = flat(0.25, 0.22, 0.14);
  box(g, DARK, 0.26, 0.5, 0.3, -0.22, 0.25, 0);
  box(g, DARK, 0.26, 0.5, 0.3, 0.22, 0.25, 0);
  box(g, RUST, 0.86, 0.8, 0.6, 0, 0.9, 0);
  box(g, MOSS, 0.5, 0.08, 0.5, -0.16, 1.33, 0.04); // moss on one shoulder
  box(g, DARK, 0.3, 0.26, 0.05, 0.2, 0.95, -0.31).rotation.z = 0.3; // the dent it is named for
  box(g, RUST, 0.52, 0.42, 0.46, 0, 1.56, -0.02);
  const eyes = [box(g, EYE, 0.12, 0.1, 0.04, -0.13, 1.6, -0.26), box(g, EYE, 0.12, 0.1, 0.04, 0.13, 1.6, -0.26)];
  const armL = tube(g, DARK, 0.1, 0.72, -0.56, 0.92, 0), armR = tube(g, DARK, 0.1, 0.72, 0.56, 0.92, 0);
  box(g, RUST, 0.24, 0.2, 0.26, -0.56, 0.5, 0);
  box(g, RUST, 0.24, 0.2, 0.26, 0.56, 0.5, 0);
  return { eyes, armL, armR };
}

/** The buggy: built out of wrecks, open, with one round headlamp where the spark lives. */
export function buildBuggy(g: THREE.Group, flat: Paint): { lamp: THREE.Mesh; wheels: THREE.Mesh[] } {
  const RUST = flat(0.62, 0.30, 0.16), FRAME = flat(0.22, 0.24, 0.26), TYRE = flat(0.12, 0.11, 0.12), SEAT = flat(0.36, 0.22, 0.14), LAMP = flat(1.0, 0.86, 0.4);
  box(g, RUST, 1.2, 0.34, 2.3, 0, 0.56, 0);
  box(g, RUST, 1.0, 0.3, 0.7, 0, 0.84, -0.86); // the bonnet
  box(g, SEAT, 0.9, 0.5, 0.24, 0, 0.98, 0.4);
  for (const x of [-0.56, 0.56]) for (const z of [-0.2, 1.05]) box(g, FRAME, 0.07, 0.95, 0.07, x, 1.2, z); // the cage
  box(g, FRAME, 1.2, 0.07, 0.07, 0, 1.66, -0.2);
  box(g, FRAME, 1.2, 0.07, 0.07, 0, 1.66, 1.05);
  for (const x of [-0.56, 0.56]) box(g, FRAME, 0.07, 0.07, 1.32, x, 1.66, 0.42);
  const wheels = [-0.78, 0.78].flatMap((x) => [-0.85, 0.85].map((z) => tube(g, TYRE, 0.36, 0.28, x, 0.36, z, true)));
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), LAMP);
  lamp.position.set(0, 0.86, -1.24);
  g.add(lamp);
  return { lamp, wheels };
}

/** An Echo: one small cube said over and over into the shape of something that stands in the road. Hollow, exact, pale. */
export function buildEcho(g: THREE.Group, flat: Paint): THREE.Mesh[] {
  const ICE = flat(0.72, 0.90, 1.0), DEEP = flat(0.45, 0.66, 0.92);
  const cubes: THREE.Mesh[] = [];
  const one = new THREE.BoxGeometry(0.2, 0.2, 0.2);
  const put = (x: number, y: number, z: number): void => {
    const m = new THREE.Mesh(one, (Math.round(x * 4) + Math.round(y * 4)) % 2 ? ICE : DEEP);
    m.position.set(x, y, z);
    g.add(m);
    cubes.push(m);
  };
  for (let y = 0; y < 5; y++) for (const x of [-0.42, -0.14, 0.14, 0.42]) for (const z of [-0.14, 0.14]) put(x, 1.2 + y * 0.28, z); // the chest
  for (let y = 0; y < 4; y++) for (const x of [-0.3, 0.3]) put(x, 0.14 + y * 0.28, 0); // legs
  for (let y = 0; y < 5; y++) for (const x of [-0.74, 0.74]) put(x, 1.0 + y * 0.28, 0); // arms
  for (const x of [-0.14, 0.14]) for (const y of [2.66, 2.94]) put(x, y, 0); // a head with nothing on it
  return cubes;
}
