import * as THREE from "three";

// The boy, as he is for now: a few plain shapes. Every scene colours him its own way, so the one
// who builds him is handed the paint (a function from a colour to a material) and not the lamps.
// He stands on the origin, about 1.45 tall to the top of his hair, facing away down -z.
// He is a placeholder: a figure with a face and hands is still to be made.
export type Paint = (r: number, g: number, b: number) => THREE.Material;
export type Boy = { legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group };

type Rgb = [number, number, number];
export type Dress = { overalls: Rgb; shirt: Rgb; skin: Rgb; hair: Rgb; boot: Rgb; bag: Rgb | null };
const HIS: Dress = { overalls: [0.20, 0.36, 0.62], shirt: [0.80, 0.42, 0.20], skin: [0.86, 0.62, 0.45], hair: [0.20, 0.13, 0.11], boot: [0.30, 0.18, 0.14], bag: [0.55, 0.34, 0.16] };
/** His uncle is the same few shapes in other clothes: a leather apron over a pale shirt, and no bag. He is stood taller by whoever places him. */
export const UNCLE: Dress = { overalls: [0.42, 0.26, 0.14], shirt: [0.84, 0.78, 0.62], skin: [0.80, 0.56, 0.40], hair: [0.16, 0.11, 0.10], boot: [0.22, 0.14, 0.11], bag: null };

export function buildBoy(boy: THREE.Group, flat: Paint, dress: Dress = HIS): Boy {
  const part = (shape: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = boy): THREE.Mesh => {
    const m = new THREE.Mesh(shape, mat);
    m.position.set(x, y, z);
    to.add(m);
    return m;
  };
  const OVERALLS = flat(...dress.overalls), SHIRT = flat(...dress.shirt), SKIN = flat(...dress.skin), HAIR = flat(...dress.hair), BOOT = flat(...dress.boot);
  part(new THREE.CapsuleGeometry(0.17, 0.26, 4, 12), OVERALLS, 0, 0.74, 0).scale.set(1, 1, 0.8);
  part(new THREE.CapsuleGeometry(0.155, 0.10, 4, 12), SHIRT, 0, 0.98, 0).scale.set(1.05, 1, 0.8);
  part(new THREE.SphereGeometry(0.15, 16, 12), SKIN, 0, 1.24, 0);
  part(new THREE.SphereGeometry(0.175, 16, 12), HAIR, 0, 1.30, 0.03).scale.set(1.02, 0.86, 1.02);
  if (dress.bag) part(new THREE.BoxGeometry(0.24, 0.24, 0.11), flat(...dress.bag), 0, 0.86, 0.16);
  const limb = (x: number, y: number, len: number, wide: number, mat: THREE.Material, foot?: THREE.Material): THREE.Group => {
    const joint = new THREE.Group();
    joint.position.set(x, y, 0);
    part(new THREE.CapsuleGeometry(wide, len, 4, 8), mat, 0, -len / 2 - wide * 0.4, 0, joint);
    if (foot) part(new THREE.BoxGeometry(wide * 2.3, wide * 1.5, wide * 3.6), foot, 0, -len - wide * 1.2, -wide * 0.7, joint);
    boy.add(joint);
    return joint;
  };
  const legL = limb(-0.09, 0.56, 0.36, 0.07, OVERALLS, BOOT), legR = limb(0.09, 0.56, 0.36, 0.07, OVERALLS, BOOT);
  const armL = limb(-0.215, 1.03, 0.30, 0.05, SHIRT), armR = limb(0.215, 1.03, 0.30, 0.05, SHIRT);
  return { legL, legR, armL, armR };
}
