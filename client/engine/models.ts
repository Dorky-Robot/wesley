import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAINT_HEX, mixName } from "../../shared/challenges";
import { Anim } from "../../shared/protocol";
import type { CarDef } from "../../shared/cars";

// The people and creatures, built from simple shapes and moved by code.

const mat = (color: number | THREE.Color, opts: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...opts });

function limb(len: number, r: number, m: THREE.Material): { pivot: THREE.Group; mesh: THREE.Mesh } {
  const pivot = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, 8), m);
  mesh.position.y = -len / 2 - r * 0.5;
  mesh.castShadow = true;
  pivot.add(mesh);
  return { pivot, mesh };
}

export interface Hero {
  root: THREE.Group;
  setHue(hue: number): void;
  setBrush(brush: string[]): void;
  /** t: seconds; moving 0..1; action progress 0..1 for swing and draw */
  pose(anim: number, t: number, moving: number, action: number): void;
  head: THREE.Object3D;
}

/** A Mapkeeper: cloak in the player's own color, a scarf, a rolled map on the back. */
export function makeHero(hue: number): Hero {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const cloak = mat(0xffffff);
  const skin = mat(0xf0c39c);
  const dark = mat(0x3a2f3f);
  const scarfM = mat(0xffd24a);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.33, 0.42, 4, 10), cloak);
  torso.position.y = 0.92;
  torso.castShadow = true;
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.5, 10, 1, true), cloak);
  skirt.position.y = 0.62;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), skin);
  head.position.y = 1.52;
  head.castShadow = true;
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(0x5a3a22));
  hair.position.y = 1.56;
  hair.rotation.x = -0.25;
  const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.09, 6, 12), scarfM);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 1.25;
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.42, 0.04), scarfM);
  tail.position.set(-0.12, 1.05, -0.3);
  tail.rotation.x = 0.35;
  for (const sx of [-0.11, 0.11]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), dark);
    eye.position.set(sx, 1.55, 0.27);
    body.add(eye);
  }
  const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.7, 8), mat(0xf4e6c2));
  scroll.rotation.z = 0.9;
  scroll.position.set(0, 1.0, -0.36);
  // the lantern on his belt: the light that pushes the Hush back
  const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.26, 0.2), new THREE.MeshBasicMaterial({ color: 0xffc46b }));
  lantern.position.set(0.36, 0.72, 0.18);
  body.add(torso, skirt, head, hair, scarf, tail, scroll, lantern);

  const armL = limb(0.34, 0.09, cloak);
  const armR = limb(0.34, 0.09, cloak);
  armL.pivot.position.set(-0.4, 1.2, 0);
  armR.pivot.position.set(0.4, 1.2, 0);
  const legL = limb(0.3, 0.11, dark);
  const legR = limb(0.3, 0.11, dark);
  legL.pivot.position.set(-0.16, 0.55, 0);
  legR.pivot.position.set(0.16, 0.55, 0);
  body.add(armL.pivot, armR.pivot, legL.pivot, legR.pivot);

  // sword, held in the right hand
  const sword = new THREE.Group();
  const bladeM = mat(0xdfe6ee, { metalness: 0.6, roughness: 0.25, emissive: 0x000000 });
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.95, 0.03), bladeM);
  blade.position.y = 0.6;
  blade.castShadow = true;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.08), mat(0xc9962b, { metalness: 0.5 }));
  guard.position.y = 0.1;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 6), dark);
  sword.add(blade, guard, grip);
  sword.position.y = -0.52;
  sword.rotation.x = Math.PI / 2;
  armR.pivot.add(sword);

  // bow, in the left hand, shown only while drawing
  const bow = new THREE.Group();
  const stave = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.035, 5, 14, Math.PI * 0.9), mat(0x8a5a2b));
  stave.rotation.z = -Math.PI * 0.45;
  const string = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.06, 4), mat(0xf5f0e0));
  string.position.x = 0.09;
  bow.add(stave, string);
  bow.position.y = -0.55;
  bow.rotation.set(Math.PI / 2, 0, Math.PI / 2);
  bow.visible = false;
  armL.pivot.add(bow);

  const cloakColor = new THREE.Color();
  return {
    root,
    head,
    setHue(h) {
      cloakColor.setHSL(h, 0.62, 0.5);
      cloak.color.copy(cloakColor);
    },
    setBrush(brush) {
      if (!brush.length) {
        bladeM.color.setHex(0xdfe6ee);
        bladeM.emissive.setHex(0x000000);
        return;
      }
      const hex = PAINT_HEX[mixName(brush)] ?? PAINT_HEX.nothing!;
      bladeM.color.setHex(hex);
      bladeM.emissive.setHex(hex).multiplyScalar(0.35);
    },
    pose(anim, t, moving, action) {
      const run = Math.sin(t * 11) * moving;
      legL.pivot.rotation.x = run * 0.9;
      legR.pivot.rotation.x = -run * 0.9;
      armL.pivot.rotation.set(-run * 0.7, 0, 0.12);
      armR.pivot.rotation.set(run * 0.7, 0, -0.12);
      body.position.y = Math.abs(Math.cos(t * 11)) * 0.07 * moving + Math.sin(t * 2.2) * 0.012;
      body.rotation.set(moving * 0.12, 0, 0);
      bow.visible = anim === Anim.draw;
      sword.visible = anim !== Anim.draw;
      root.rotation.z = 0;
      if (anim === Anim.swing) {
        // a wide sweep from right to left
        const k = Math.min(1, action);
        armR.pivot.rotation.set(-1.5, 0, -0.2);
        body.rotation.y = 1.1 - k * 2.3;
        armR.pivot.rotation.x = -1.35 - Math.sin(k * Math.PI) * 0.3;
      } else if (anim === Anim.draw) {
        const k = Math.min(1, action);
        armL.pivot.rotation.set(-1.5, 0, 0.05);
        armR.pivot.rotation.set(-1.45, 0, 0.5 + k * 0.35);
        body.rotation.y = -0.25;
      } else if (anim === Anim.roll) {
        body.rotation.x = action * Math.PI * 2;
        body.position.y = 0.25;
      } else if (anim === Anim.down) {
        root.rotation.z = Math.PI / 2;
      } else {
        body.rotation.y = 0;
      }
    },
  };
}

export interface Murk {
  root: THREE.Group;
  /** st: 0 idle, 1 chase, 2 windup, 3 strike, 4 hurt, 5 dead */
  pose(st: number, t: number, dt: number): void;
}

/** A Murk: a blob of the Hush's gray fog with two pale eyes. */
export function makeMurk(kind: "mote" | "murk" | "brute"): Murk {
  // Three kinds, three outlines, and each one lit from inside so it reads against the dark and the
  // Hush: a mote is a spark with a tail, a Murk a hooded shade with horns, a brute a horned hulk
  // with a furnace in its chest. (They were three sizes of the same dim ball.)
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const big = kind === "brute";
  const small = kind === "mote";
  const glowHex = small ? 0x8fd8ff : big ? 0xff7a3a : 0xb98cff;
  const bodyM = new THREE.MeshStandardMaterial({ color: small ? 0xbfe8ff : big ? 0x2c2238 : 0x4a3a72, roughness: 0.45, emissive: glowHex, emissiveIntensity: small ? 1.1 : 0.28 });
  const eyeM = new THREE.MeshBasicMaterial({ color: 0xfff6c9 });
  const coreM = new THREE.MeshBasicMaterial({ color: new THREE.Color(glowHex).multiplyScalar(1.7) });
  const dark = new THREE.MeshBasicMaterial({ color: small ? 0x16203a : 0x0c0714 });
  // Everything that does not move by itself is welded into one mesh for each material: a room holds
  // dozens of these, and a mesh for every horn and tatter was a thousand draws a frame.
  const still = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const weld = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute("uv");
    still.set(m, [...(still.get(m) ?? []), g.translate(x, y, z)]);
  };
  const loose = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    body.add(mesh);
    return mesh;
  };
  const wisps: THREE.Mesh[] = [];
  if (small) {
    // a spark: a bright bead, dark eyes, and a tail that trails behind it
    weld(new THREE.SphereGeometry(0.5, 12, 10), bodyM, 0, 0.75, 0);
    for (const sx of [-0.17, 0.17]) weld(new THREE.SphereGeometry(0.1, 6, 5), dark, sx, 0.82, 0.42);
    for (let i = 0; i < 3; i++) wisps.push(loose(new THREE.ConeGeometry(0.3 - i * 0.07, 0.6, 5).rotateX(-Math.PI / 2), bodyM, 0, 0.72 - i * 0.05, -0.5 - i * 0.42));
  } else {
    // a hooded shade: a cloak that tapers to tatters, a hood, horns, and eyes that burn in it
    bodyM.side = THREE.DoubleSide;
    weld(new THREE.CylinderGeometry(0.34, 0.74, 1.25, 10, 1, true), bodyM, 0, 0.72, 0);
    weld(new THREE.SphereGeometry(0.5, 14, 10), bodyM, 0, 1.42, 0);
    weld(new THREE.SphereGeometry(0.34, 10, 8), dark, 0, 1.4, 0.24);
    for (const sx of [-0.15, 0.15]) weld(new THREE.SphereGeometry(0.085, 8, 6), eyeM, sx, 1.44, 0.5);
    for (const sx of [-1, 1]) {
      weld(new THREE.ConeGeometry(big ? 0.17 : 0.1, big ? 0.75 : 0.42, 5).rotateZ(-sx * (big ? 0.75 : 0.5)), bodyM, sx * 0.36, big ? 1.95 : 1.86, 0);
      // hands that float beside it and open as it winds up
      wisps.push(loose(new THREE.SphereGeometry(big ? 0.26 : 0.17, 8, 6), bodyM, sx * (big ? 0.95 : 0.72), 0.95, 0.2));
    }
    // the tatters at its hem
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      weld(new THREE.ConeGeometry(0.2, 0.42, 4).rotateX(Math.PI), bodyM, Math.cos(a) * 0.56, 0.1, Math.sin(a) * 0.56);
    }
    if (big) {
      // the furnace in its chest, and shoulders to carry it
      weld(new THREE.SphereGeometry(0.3, 10, 8), coreM, 0, 0.95, 0.5);
      for (const sx of [-1, 1]) weld(new THREE.SphereGeometry(0.36, 10, 8), bodyM, sx * 0.62, 1.2, 0);
    } else weld(new THREE.SphereGeometry(0.1, 6, 5), coreM, 0, 0.88, 0.56);
  }
  for (const [m, geos] of still) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), m);
    mesh.castShadow = m === bodyM;
    body.add(mesh);
  }
  const baseScale = big ? 1.5 : small ? 0.8 : 1;
  root.scale.setScalar(baseScale);
  let fade = 1;
  return {
    root,
    pose(st, t, dt) {
      const quick = st === 1 ? 9 : 4;
      const wob = Math.sin(t * quick);
      body.position.y = (small ? 0.25 : 0.12) + wob * (small ? 0.14 : 0.06);
      body.rotation.z = small ? 0 : Math.sin(t * quick * 0.5) * 0.06;
      body.scale.setScalar(st === 2 ? 1.16 : 1);
      if (small) wisps.forEach((w, i) => (w.position.x = Math.sin(t * 9 - i * 1.1) * 0.12 * (i + 1)));
      else wisps.forEach((w, i) => w.position.set((i ? 1 : -1) * (big ? 0.95 : 0.72) * (st === 2 ? 1.25 : 1), 0.95 + Math.sin(t * 5 + i * 2) * 0.09 + (st === 2 ? 0.45 : 0), st === 3 ? 0.75 : 0.2));
      eyeM.color.setHex(st === 2 ? 0xff5b4a : 0xfff6c9);
      bodyM.emissive.setHex(st === 4 ? 0xffffff : st === 2 ? 0xff3a2a : glowHex);
      bodyM.emissiveIntensity = st === 4 ? 1.6 : st === 2 ? 0.9 : small ? 1.1 + wob * 0.25 : 0.28;
      body.position.z = st === 3 ? 0.35 : 0;
      fade += ((st === 5 ? 0 : 1) - fade) * Math.min(1, dt * 7);
      root.visible = fade > 0.03;
      root.scale.setScalar(baseScale * Math.max(0.05, fade));
    },
  };
}

export interface EchoModel {
  root: THREE.Group;
  tick(t: number, restored: boolean): void;
}

/** An Echo: someone the Hush has faded, glowing faintly until they are remembered. */
export function makeEcho(hue: number): EchoModel {
  const root = new THREE.Group();
  const color = new THREE.Color().setHSL(hue, 0.7, 0.6);
  const m = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, transparent: true, opacity: 0.6, roughness: 0.4, depthWrite: false });
  const robe = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.5, 12), m);
  robe.position.y = 0.85;
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), m);
  chest.position.y = 1.35;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), m);
  head.position.y = 1.9;
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.25, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  const light = new THREE.PointLight(color, 6, 10, 1.8);
  light.position.y = 1.6;
  const figure = new THREE.Group();
  figure.add(robe, chest, head);
  root.add(figure, ring, light);
  return {
    root,
    tick(t, restored) {
      figure.position.y = 0.25 + Math.sin(t * 1.6) * 0.12;
      figure.rotation.y = Math.sin(t * 0.7) * 0.35;
      ring.scale.setScalar(1 + Math.sin(t * 2.2) * 0.06);
      const want = restored ? 0.96 : 0.5 + Math.sin(t * 3.1) * 0.12;
      m.opacity += (want - m.opacity) * 0.08;
      m.emissiveIntensity = restored ? 0.35 : 0.9;
    },
  };
}

export function makeArrow(): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 5), new THREE.MeshStandardMaterial({ color: 0x8a5a2b }));
  shaft.rotation.x = Math.PI / 2;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.24, 6), new THREE.MeshStandardMaterial({ color: 0xdfe6ee, metalness: 0.6, roughness: 0.3 }));
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.66;
  const fletch = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.24), new THREE.MeshStandardMaterial({ color: 0xff5b4a }));
  fletch.position.z = -0.5;
  const trail = new THREE.Mesh(new THREE.CylinderGeometry(0.0, 0.05, 2.2, 5), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
  trail.rotation.x = Math.PI / 2;
  trail.position.z = -1.5;
  g.add(shaft, tip, fletch, trail);
  return g;
}

export interface WardenModel {
  root: THREE.Group;
  orbs: THREE.Mesh[];
  /** st: 0 idle, 1 chasing, 2 winding up, 3 slamming, 4 dazed, 5 beaten */
  pose(st: number, shield: boolean, t: number, dt: number): void;
}

/** A Warden: a great knot of Hush with a crown, a belt of runes, and a shield while its question stands. */
export function makeWarden(): WardenModel {
  const root = new THREE.Group();
  const bodyM = new THREE.MeshStandardMaterial({ color: 0x2a2144, roughness: 0.45, emissive: 0x2a1060, emissiveIntensity: 0.5 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.7, 20, 16), bodyM);
  body.position.y = 1.6;
  body.castShadow = true;
  const belt = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.14, 6, 24), new THREE.MeshStandardMaterial({ color: 0xffc46b, emissive: 0xffa030, emissiveIntensity: 1.4 }));
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 1.5;
  const eyeM = new THREE.MeshBasicMaterial({ color: 0xfff6c9 });
  const eyes: THREE.Mesh[] = [];
  for (const sx of [-0.55, 0.55]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), eyeM);
    eye.position.set(sx, 2.15, 1.42);
    eyes.push(eye);
    root.add(eye);
  }
  const crown = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.3 + (i % 2) * 0.5, 5), bodyM);
    spike.position.set(Math.cos(a) * 0.95, 3.3, Math.sin(a) * 0.95);
    spike.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
    crown.add(spike);
  }
  const shieldM = new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
  const shield = new THREE.Mesh(new THREE.SphereGeometry(2.5, 20, 14), shieldM);
  shield.position.y = 1.7;
  root.add(body, belt, crown, shield);
  const orbs: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.8, 14, 10), new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa030, emissiveIntensity: 1.6, roughness: 0.3 }));
    orb.castShadow = true;
    orbs.push(orb);
  }
  let fade = 0;
  let rise = 0;
  return {
    root,
    orbs,
    pose(st, up, t, dt) {
      rise = Math.min(1, rise + dt * 1.2);
      fade += ((st === 5 ? 0 : 1) - fade) * Math.min(1, dt * 2.5);
      root.scale.setScalar(Math.max(0.02, fade) * (0.3 + 0.7 * rise));
      root.visible = fade > 0.03;
      const breathe = Math.sin(t * (st === 1 ? 5 : 2.5));
      body.scale.set(1 + breathe * 0.04, 1 - breathe * 0.05, 1 + breathe * 0.04);
      if (st === 2) body.scale.multiplyScalar(1.16 + Math.sin(t * 30) * 0.02);
      body.position.y = st === 3 ? 1.0 : 1.6;
      crown.rotation.y = t * 0.6;
      belt.rotation.z = t * 0.8;
      shield.visible = up;
      shieldM.opacity = 0.18 + Math.sin(t * 4) * 0.06;
      // dazed: its eyes go dim and it sags, so he knows this is the moment to strike
      eyeM.color.setHex(st === 4 ? 0x77708a : st === 2 ? 0xff5b4a : 0xfff6c9);
      bodyM.emissive.setHex(st === 4 ? 0x7a6aa8 : st === 2 ? 0x7a1030 : 0x2a1060);
      root.rotation.z = st === 4 ? Math.sin(t * 6) * 0.06 : 0;
      for (const e of eyes) e.scale.setScalar(st === 4 ? 0.7 : 1);
    },
  };
}

// ---- his cars ----

export interface CarModel {
  root: THREE.Group;
  /** t: seconds; moving 0..1 */
  pose(t: number, moving: number): void;
}

// Each car is its side view, pushed out to the width of a car. In this order: around the body from the
// back bumper, and the glass that sits on it. z runs from the tail (-) to the nose (+).
const CAR_SHAPES: Record<CarDef["shape"], { body: Array<[number, number]>; glass: Array<[number, number]>; width: number; wheel: number; axles: [number, number] }> = {
  // a tall, friendly box
  van: {
    body: [[-1.75, 0.3], [1.75, 0.3], [1.75, 0.95], [1.25, 1.1], [0.75, 1.75], [-1.75, 1.75]],
    glass: [[1.2, 1.12], [0.78, 1.66], [-1.5, 1.66], [-1.5, 1.2]],
    width: 1.8, wheel: 0.36, axles: [-1.1, 1.1],
  },
  // long and low, with a rounded roof
  sedan: {
    body: [[-1.8, 0.28], [1.85, 0.28], [1.85, 0.72], [0.85, 0.86], [0.3, 1.3], [-0.85, 1.3], [-1.45, 0.9], [-1.8, 0.86]],
    glass: [[0.78, 0.9], [0.28, 1.24], [-0.8, 1.24], [-1.3, 0.92]],
    width: 1.7, wheel: 0.34, axles: [-1.15, 1.2],
  },
  // one sharp peak and flat steel: nothing else looks like it
  truck: {
    body: [[-2.0, 0.44], [2.0, 0.44], [2.0, 0.84], [0.35, 1.4], [-2.0, 1.04]],
    glass: [[1.25, 1.12], [0.35, 1.37], [-0.6, 1.24], [-0.6, 1.08]],
    width: 1.9, wheel: 0.46, axles: [-1.2, 1.2],
  },
  // a wedge with a wing
  racer: {
    body: [[-1.8, 0.24], [2.0, 0.24], [2.0, 0.44], [0.5, 0.74], [0.05, 1.04], [-0.75, 1.04], [-1.2, 0.74], [-1.8, 0.7]],
    glass: [[0.46, 0.78], [0.04, 0.99], [-0.7, 0.99], [-1.05, 0.78]],
    width: 1.75, wheel: 0.34, axles: [-1.15, 1.3],
  },
};

function slab(points: Array<[number, number]>, width: number, m: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape();
  points.forEach(([z, y], i) => (i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  // the side view was drawn in x and y: stand it along z, and center it across
  geo.rotateY(-Math.PI / 2);
  geo.translate(width / 2, 0, 0);
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  return mesh;
}

/** One of his cars. It faces +z, like everyone else. `ghost` is how one he has not bought yet stands in the garage. */
export function makeCar(def: CarDef, ghost = false): CarModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const s = CAR_SHAPES[def.shape];
  const steel = def.shape === "truck";
  const paint = mat(def.body, { roughness: steel ? 0.6 : 0.5, metalness: steel ? 0.35 : def.shape === "racer" ? 0.6 : 0.25, emissive: def.body, emissiveIntensity: ghost ? 0.02 : 0.16 });
  const glass = mat(0x10141f, { roughness: 0.2, metalness: 0.6, emissive: 0x6fb6ff, emissiveIntensity: ghost ? 0 : 0.06 });
  const dark = mat(0x15161c, { roughness: 0.9 });
  body.add(slab(s.body, s.width, paint));
  body.add(slab(s.glass, s.width + 0.04, glass));
  const nose = s.body.reduce((m, p) => Math.max(m, p[0]), 0);
  const tail = s.body.reduce((m, p) => Math.min(m, p[0]), 0);
  const lamp = (color: number, x: number, y: number, z: number, w: number, power: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, 0.08), mat(color, { emissive: color, emissiveIntensity: ghost ? 0.1 : power }));
    m.position.set(x, y, z);
    body.add(m);
  };
  if (steel) {
    // one bar of light across the whole nose, and one across the tail
    lamp(0xffffff, 0, 0.9, nose + 0.01, s.width - 0.1, 3);
    lamp(0xff2a2a, 0, 1.08, tail - 0.01, s.width - 0.1, 2.4);
  } else {
    for (const sx of [-1, 1]) {
      lamp(0xfff3c4, sx * (s.width / 2 - 0.32), def.shape === "van" ? 0.8 : 0.6, nose + 0.01, 0.42, 3);
      lamp(0xff2a2a, sx * (s.width / 2 - 0.3), def.shape === "van" ? 1.1 : 0.72, tail - 0.01, 0.4, 2.2);
    }
  }
  if (def.shape === "racer") {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(s.width + 0.1, 0.07, 0.5), mat(def.trim));
    wing.position.set(0, 1.22, tail + 0.3);
    body.add(wing);
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.1), mat(def.trim));
      post.position.set(sx * 0.6, 0.96, tail + 0.3);
      body.add(post);
    }
  }
  const wheels: THREE.Mesh[] = [];
  for (const az of s.axles) {
    for (const sx of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(s.wheel, s.wheel, 0.3, 12), dark);
      w.rotation.z = Math.PI / 2;
      w.position.set(sx * (s.width / 2 - 0.08), s.wheel, az);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(s.wheel * 0.5, s.wheel * 0.5, 0.32, 8), mat(steel ? 0x9aa2ad : def.trim, { metalness: 0.6, roughness: 0.4 }));
      w.add(hub);
      root.add(w);
      wheels.push(w);
    }
  }
  if (ghost) {
    for (const m of [paint, glass]) {
      m.transparent = true;
      m.opacity = 0.42;
    }
  }
  return {
    root,
    pose(t, moving) {
      // a car that is rolling shivers a little; one that waits sits still
      body.position.y = moving * Math.abs(Math.sin(t * 22)) * 0.035;
      body.rotation.x = -moving * 0.025;
      for (const w of wheels) w.rotation.x = t * 14 * moving;
    },
  };
}
