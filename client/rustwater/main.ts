import * as THREE from "three";
import { Stage } from "./stage";

// The workbench: shot 13 of the opening and the moment after it (docs/OPENING.md). The camera's
// move was made in Blender and is played here by the game's own camera. When it lands, the black
// bars slide away and the gears are under his thumb. Nothing is cut and nothing is loaded between.
//
// What he does here is the plain version: turn the small gear, watch the big one creep, and see
// the chalk marks meet again when the small one has gone round three times. The Quiet replaces
// this once it is built.

const TEETH_SMALL = 8;
const TEETH_BIG = 24;
const canvas = document.getElementById("view") as HTMLCanvasElement;
const hint = document.getElementById("hint") as HTMLElement;
const stage = new Stage(canvas);

const told = new URLSearchParams(location.search).has("story"); // the chapter sent him here
if (told) for (const id of ["again", "back"]) (document.getElementById(id) as HTMLElement).hidden = true;
type Phase = "film" | "play" | "lift" | "done";
let phase: Phase = "film";
let turned = 0; // how far the small gear has been turned, in radians, counted the way he turns it
let lift = 0;

async function start(): Promise<void> {
  const gltf = await stage.load("/rustwater/bench/bench.gltf", "/rustwater/bench/wall.jpg");
  const find = (name: string): THREE.Object3D => {
    const o = gltf.scene.getObjectByName(name);
    if (!o) throw new Error(`the workbench has no ${name}`);
    return o;
  };
  const small = find("GearSmall"), big = find("GearBig"), wrench = find("Wrench");
  // the lamp may be the thing of that name or hang under it, depending on how the scene was written out
  let lamp: THREE.PointLight | undefined;
  gltf.scene.getObjectByName("DomeLight")?.traverse((o) => {
    if ((o as THREE.PointLight).isPointLight) lamp = o as THREE.PointLight;
  });
  const lampGlow = lamp?.intensity ?? 0;
  const wrenchHome = wrench.position.clone(), wrenchTurn = wrench.quaternion.clone();
  // dust in the lamplight: a room somebody works in is never quite still
  const MOTES = 140;
  const spots = new Float32Array(MOTES * 3);
  const seed = new Float32Array(MOTES);
  for (let k = 0; k < MOTES; k++) {
    // kept to the far half of the bench: a mote that drifts up to the camera is a square the size of a gear
    spots.set([(Math.random() - 0.5) * 1.8, 0.95 + Math.random() * 0.75, -0.45 + Math.random() * 0.6], k * 3);
    seed[k] = Math.random() * 100;
  }
  const dustShape = new THREE.BufferGeometry();
  dustShape.setAttribute("position", new THREE.BufferAttribute(spots, 3));
  const dust = new THREE.Points(dustShape, new THREE.PointsMaterial({ color: 0xffc27a, size: 0.006, sizeAttenuation: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  stage.scene.add(dust);
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const move = mixer.clipAction(gltf.animations[0]);
  move.setLoop(THREE.LoopOnce, 1);
  move.clampWhenFinished = true;

  const begin = (): void => {
    phase = "film";
    turned = 0;
    lift = 0;
    small.rotation.y = 0;
    big.rotation.y = 0;
    wrench.position.copy(wrenchHome);
    wrench.quaternion.copy(wrenchTurn);
    document.body.classList.remove("play", "done", "touched");
    move.reset().play();
  };
  mixer.addEventListener("finished", () => {
    phase = "play";
    document.body.classList.add("play");
  });
  // a second look at the film is one tap away, and "?play" starts with the gears, for whoever is testing
  (document.getElementById("again") as HTMLButtonElement).addEventListener("click", begin);
  begin();
  if (new URLSearchParams(location.search).has("play")) mixer.setTime(move.getClip().duration);

  // ---- his hands: a finger on either gear turns it, and the other answers ----
  let held: { id: number; gear: "small" | "big"; at: number } | null = null;
  const angle = (o: THREE.Object3D, e: PointerEvent): number => {
    const c = stage.onScreen(o);
    return Math.atan2(e.clientY - c.y, e.clientX - c.x);
  };
  const reach = (o: THREE.Object3D, e: PointerEvent): number => {
    const c = stage.onScreen(o);
    return Math.hypot(e.clientX - c.x, e.clientY - c.y);
  };
  // how big a gear is on this screen: the distance between their middles is the two radii together
  const span = (): number => {
    const a = stage.onScreen(small), b = stage.onScreen(big);
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  canvas.addEventListener("pointerdown", (e) => {
    if (phase !== "play" || held) return;
    const s = span();
    const rs = (s * TEETH_SMALL) / (TEETH_SMALL + TEETH_BIG), rb = s - rs;
    // the small gear is the size of a fingertip: anything near it counts as touching it
    const gear = reach(small, e) < Math.max(rs * 1.5, 44) ? "small" : reach(big, e) < rb * 1.15 ? "big" : null;
    if (!gear) return;
    held = { id: e.pointerId, gear, at: angle(gear === "small" ? small : big, e) };
    canvas.setPointerCapture(e.pointerId);
    document.body.classList.add("touched");
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!held || held.id !== e.pointerId || phase !== "play") return;
    const now = angle(held.gear === "small" ? small : big, e);
    let d = now - held.at;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    held.at = now;
    // turning the big one by a little turns the small one three times as far, the other way
    turned += held.gear === "small" ? d : -d * (TEETH_BIG / TEETH_SMALL);
  });
  const drop = (e: PointerEvent): void => {
    if (held?.id === e.pointerId) held = null;
  };
  canvas.addEventListener("pointerup", drop);
  canvas.addEventListener("pointercancel", drop);
  // Safari keeps a touch for itself (scroll, swipe back) unless the page claims it, touch by touch
  canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });

  const clock = new THREE.Clock();
  const whole = 2 * Math.PI * (TEETH_BIG / TEETH_SMALL); // the small gear's turns that bring the marks together again
  const frame = (): void => {
    const dt = Math.min(clock.getDelta(), 0.1);
    mixer.update(dt);
    if (phase === "play" && Math.abs(turned) >= whole - 0.04) {
      turned = Math.sign(turned) * whole;
      phase = "lift";
      held = null;
    }
    // on the screen a finger going round clockwise is a turn the other way about the gear's own axis
    small.rotation.y = -turned;
    big.rotation.y = turned * (TEETH_SMALL / TEETH_BIG);
    if (phase === "lift" || phase === "done") {
      lift = Math.min(lift + dt / 3.2, 1);
      const e = lift * lift * (3 - 2 * lift);
      const t = clock.elapsedTime;
      wrench.position.copy(wrenchHome);
      wrench.position.y += e * 0.11 + Math.sin(t * 1.7) * 0.005 * e; // a hand's height: any higher and it leaves the picture
      wrench.quaternion.copy(wrenchTurn).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(t * 1.3) * 0.12 * e, e * 0.9, Math.sin(t * 0.9) * 0.1 * e)));
      if (lamp) lamp.intensity = lampGlow * (1 + 0.35 * e);
      if (lift >= 1 && phase === "lift") {
        phase = "done";
        document.body.classList.add("done");
        // sent here by the story, the way on is back into it; come to look by himself, he may do it again
        if (told) (document.getElementById("on") as HTMLElement).hidden = false;
      }
    }
    for (let k = 0; k < MOTES; k++) {
      const t = clock.elapsedTime * 0.25 + seed[k];
      spots[k * 3] += Math.sin(t * 1.3) * 0.0004;
      spots[k * 3 + 1] += 0.00035 + Math.sin(t) * 0.0002;
      if (spots[k * 3 + 1] > 1.75) spots[k * 3 + 1] = 0.95;
    }
    dustShape.attributes.position.needsUpdate = true;
    const c = stage.onScreen(small);
    hint.style.left = `${c.x}px`;
    hint.style.top = `${c.y}px`;
    stage.draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  document.body.classList.add("ready");
  // for the proof, and for whoever is looking over its shoulder
  (window as unknown as { __rustwater: unknown }).__rustwater = {
    state: () => ({ phase, turned, lift, small: stage.onScreen(small), big: stage.onScreen(big), wrench: wrench.position.y - wrenchHome.y }),
  };
}

start().catch((err) => {
  console.error(err);
  document.body.classList.add("ready");
});
