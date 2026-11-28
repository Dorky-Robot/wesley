import * as THREE from "three";
import { PAINT_HEX, mixName } from "../../shared/challenges";
import { Anim } from "../../shared/protocol";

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
  const root = new THREE.Group();
  const big = kind === "brute";
  const small = kind === "mote";
  const bodyM = new THREE.MeshStandardMaterial({ color: big ? 0x3b2f52 : small ? 0x6a6f8c : 0x55476e, roughness: 0.4, emissive: 0x150b25 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.72, 18, 14), bodyM);
  body.position.y = 0.62;
  body.castShadow = true;
  const eyeM = new THREE.MeshBasicMaterial({ color: 0xfff6c9 });
  for (const sx of [-0.24, 0.24]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), eyeM);
    eye.position.set(sx, 0.82, 0.58);
    root.add(eye);
  }
  const wisps: THREE.Mesh[] = [];
  for (let i = 0; i < (big ? 5 : 3); i++) {
    const w = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.6, 5), bodyM);
    const a = (i / (big ? 5 : 3)) * Math.PI * 2;
    w.position.set(Math.cos(a) * 0.38, 1.25, Math.sin(a) * 0.38 - 0.05);
    w.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
    wisps.push(w);
    root.add(w);
  }
  root.add(body);
  const baseScale = big ? 1.65 : small ? 0.58 : 1;
  root.scale.setScalar(baseScale);
  let fade = 1;
  return {
    root,
    pose(st, t, dt) {
      const wob = Math.sin(t * (st === 1 ? 9 : 4));
      body.scale.set(1 + wob * 0.07, 1 - wob * 0.09, 1 + wob * 0.07);
      wisps.forEach((w, i) => (w.position.y = 1.25 + Math.sin(t * 5 + i * 2) * 0.07));
      eyeM.color.setHex(st === 2 ? 0xff5b4a : 0xfff6c9);
      bodyM.emissive.setHex(st === 4 ? 0xffffff : st === 2 ? 0x5a1020 : 0x150b25);
      if (st === 2) body.scale.multiplyScalar(1.18);
      if (st === 3) body.position.z = 0.35;
      else body.position.z = 0;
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
