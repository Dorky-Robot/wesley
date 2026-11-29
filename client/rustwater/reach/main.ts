import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildBoy } from "../boy";
import { Drawn } from "../ink";
import { Sumi } from "../sumi";

// The Reach at its height, as a place to walk. (Felix, 2026-11-29, with the concept painting of it:
// "lets try to construct this place as a 3d model. i like the spires and walkways and epic looking
// structures"; and of what to do with the model next: "2, 3, 1 in that order", which was richer,
// then playable, then drawn.)
//
// The city is built by art/reach.py in Blender and written out as public/rustwater/reach/: the
// model, and a plan of it (where each plateau's top ends, where the walkways run, how much ground
// each building takes). This page stands the boy on it. He is seen from above, as everywhere he
// walks; holding Space (or the Look button) draws the eye back and down so the spires stand over
// him, and letting go returns it. "?turn" shows the model alone, to be turned in the hand.
//
// Blender's ground is x and y with z up; here it is x and -z with y up.

type Plan = { plateaus: { top: number; edge: [number, number][] }[]; ways: { from: number[]; to: number[] }[]; buildings: [number, number, number][]; start: number[] };

const canvas = document.getElementById("view") as HTMLCanvasElement;
const turnOnly = new URLSearchParams(location.search).has("turn");
const coarse = matchMedia("(pointer: coarse)").matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1.5 : 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
const haze = new THREE.FogExp2(0xffb478, 0.00034); // the evening's haze: far spires fade into it, which is what makes the place look its size
scene.fog = haze;
const sun = new THREE.DirectionalLight(0xffc890, 3.2);
sun.position.set(-600, 260, -900); // low, and from beyond the city
scene.add(sun, new THREE.HemisphereLight(0xbcd4ff, 0x8a6a4a, 1.25));

// ---- the city: every building of a kind is one shape drawn many times ----
let pieces = 0, draws = 0, ready = false;
const loadCity = async (): Promise<void> => {
  const gltf = await new GLTFLoader().loadAsync("/rustwater/reach/reach.gltf");
  gltf.scene.updateMatrixWorld(true);
  const kinds = new Map<string, { shape: THREE.BufferGeometry; paint: THREE.Material; at: THREE.Matrix4[] }>();
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const paint = m.material as THREE.MeshStandardMaterial;
    if (paint.name === "cloud" || paint.name === "ribbon") paint.fog = false; // a cloud is beyond the haze, and light shines through it
    const key = `${m.geometry.uuid}|${paint.uuid}`;
    if (!kinds.has(key)) kinds.set(key, { shape: m.geometry, paint, at: [] });
    kinds.get(key)!.at.push(m.matrixWorld.clone());
  });
  for (const k of kinds.values()) {
    const many = new THREE.InstancedMesh(k.shape, k.paint, k.at.length);
    k.at.forEach((m, i) => many.setMatrixAt(i, m));
    many.frustumCulled = false; // its copies are all over the city: there is no one box to test
    scene.add(many);
    pieces += k.at.length;
    draws++;
  }
};

const resizers: (() => void)[] = [];
addEventListener("resize", () => resizers.forEach((f) => f()));

if (turnOnly) {
  // ---- the model alone, turned in the hand ----
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 2, 30000);
  camera.position.set(-395, 78, 395); // the view of the painting
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(150, 95, -420);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.58; // not far under the city: there is only river down there
  controls.minDistance = 60;
  controls.maxDistance = 5000;
  controls.autoRotate = true; // until someone takes hold, it turns slowly by itself
  controls.autoRotateSpeed = 0.35;
  const hold = (): void => {
    controls.autoRotate = false;
    document.body.classList.add("touched");
  };
  canvas.addEventListener("pointerdown", hold);
  canvas.addEventListener("wheel", hold, { passive: true });
  document.getElementById("say")!.textContent = "Drag to turn it · pinch or scroll to come closer";
  document.getElementById("look")!.hidden = true;
  const resize = (): void => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 1 ? 62 : 42;
    camera.updateProjectionMatrix();
  };
  resizers.push(resize);
  resize();
  void loadCity().then(() => {
    ready = true;
    document.body.classList.add("ready");
  });
  const frame = (): void => {
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  (window as unknown as { __reach: unknown }).__reach = { state: () => ({ pieces, draws, ready, turning: controls.autoRotate }) };
} else {
  // ---- the city walked ----
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 9000);
  let plan: Plan | null = null;
  const within = (x: number, y: number, edge: [number, number][]): boolean => {
    let inside = false;
    for (let i = 0, j = edge.length - 1; i < edge.length; j = i++) {
      const [xi, yi] = edge[i], [xj, yj] = edge[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  /** How high the ground is at a spot (in Blender's x and y), or null where there is none: a plateau's top, or a walkway's deck. */
  const groundAt = (x: number, y: number): number | null => {
    if (!plan) return null;
    for (const p of plan.plateaus) if (within(x, y, p.edge)) return p.top;
    for (const w of plan.ways) {
      const dx = w.to[0] - w.from[0], dy = w.to[1] - w.from[1], long = Math.hypot(dx, dy);
      const along = ((x - w.from[0]) * dx + (y - w.from[1]) * dy) / long, across = ((x - w.from[0]) * dy - (y - w.from[1]) * dx) / long;
      // (a little past each end, so the deck and the plateau always meet)
      if (along > -12 && along < long + 12 && Math.abs(across) < 5.2) return w.from[2] + (w.to[2] - w.from[2]) * THREE.MathUtils.clamp(along / long, 0, 1) + 1.5;
    }
    return null;
  };
  const clear = (x: number, y: number): boolean => groundAt(x, y) !== null && !plan!.buildings.some(([bx, by, br]) => (x - bx) ** 2 + (y - by) ** 2 < br * br);

  // the boy, in the colours the lamps give him, and once more as a shape seen through whatever stands in front of him
  const boy = new THREE.Group();
  const lit = (r: number, g: number, b: number): THREE.Material => new THREE.MeshStandardMaterial({ color: new THREE.Color(r, g, b), roughness: 0.9, fog: false });
  const through = new THREE.MeshBasicMaterial({ color: 0x66d8c8, depthFunc: THREE.GreaterDepth, depthWrite: false, fog: false });
  const ghost = buildBoy(boy, () => through), body = buildBoy(boy, lit);
  // The shape seen through things is drawn first, wherever something stands in front of him; then he is drawn
  // over it wherever he can be seen. Drawn the other way round, his own back would count as something in front.
  boy.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) m.renderOrder = m.material === through ? 1 : 2;
  });
  boy.scale.setScalar(1.7); // larger than life: he is one small boy in a very large city
  scene.add(boy);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1.1, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a1830, transparent: true, opacity: 0.4, depthWrite: false, fog: false }));
  scene.add(shadow);

  // his hands on it: arrow keys or W A S D, a thumb stick where there is no keyboard, Space to look
  const at = { x: 0, y: 0, z: 0 }; // in Blender's ground: x, y, and height z
  const keys = new Set<string>();
  const WALK = ["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d", " "];
  let touched = false, looking = false;
  const first = (): void => {
    if (touched) return;
    touched = true;
    document.body.classList.add("touched");
  };
  addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if (!WALK.includes(k)) return;
    e.preventDefault();
    keys.add(k);
    first();
  });
  addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
  addEventListener("blur", () => keys.clear());
  const stick = { id: -1, x: 0, y: 0, dx: 0, dy: 0 };
  canvas.addEventListener("pointerdown", (e) => {
    if (!coarse || stick.id !== -1) return;
    Object.assign(stick, { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
    canvas.setPointerCapture(e.pointerId);
    first();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== stick.id) return;
    const reach = Math.min(innerWidth, innerHeight) * 0.16;
    stick.dx = THREE.MathUtils.clamp((e.clientX - stick.x) / reach, -1, 1);
    stick.dy = THREE.MathUtils.clamp((e.clientY - stick.y) / reach, -1, 1);
  });
  const letGo = (e: PointerEvent): void => {
    if (e.pointerId === stick.id) Object.assign(stick, { id: -1, dx: 0, dy: 0 });
  };
  canvas.addEventListener("pointerup", letGo);
  canvas.addEventListener("pointercancel", letGo);
  canvas.addEventListener("touchstart", (e) => e.preventDefault(), { passive: false });
  canvas.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
  const lookButton = document.getElementById("look") as HTMLButtonElement;
  const hold = (b: boolean) => (e: Event): void => {
    e.preventDefault();
    looking = b;
    first();
  };
  lookButton.addEventListener("pointerdown", hold(true));
  lookButton.addEventListener("pointerup", hold(false));
  lookButton.addEventListener("pointerleave", hold(false));
  lookButton.addEventListener("pointercancel", hold(false));
  document.getElementById("say")!.textContent = coarse ? "Hold and drag to walk · hold Look to see the city" : "Arrow keys or W A S D to walk · hold Space to look";

  // drawn as an illustration, inked and painted; "?plain" shows the bare model, to compare
  const ask = new URLSearchParams(location.search);
  // "?sumi": followed from behind and drawn as an ink painting on paper, a first test of the look of the game Sumiro
  const sumi = ask.has("sumi") ? new Sumi(renderer, scene) : null;
  const behind = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 9000);
  let look = 0; // the way the eye behind him faces
  if (sumi) {
    renderer.toneMapping = THREE.NoToneMapping; // the painter chooses the colours
    document.getElementById("look")!.hidden = true;
    document.getElementById("say")!.textContent = coarse ? "Hold and drag to walk" : "Arrow keys or W A S D to walk";
  }
  const drawn = ask.has("plain") || sumi ? null : new Drawn(renderer, scene, coarse);
  const resize = (): void => {
    renderer.setSize(innerWidth, innerHeight, false);
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    drawn?.resize(size.x, size.y);
    sumi?.resize(size.x, size.y);
    behind.aspect = innerWidth / innerHeight;
    behind.fov = behind.aspect < 1 ? 68 : 50;
    behind.updateProjectionMatrix();
  };
  resizers.push(resize);
  resize();

  let facing = 0, pace = 0, stride = 0, walked = 0, wide = 0; // wide: 0 is close by him, 1 is drawn back to see the city
  const clock = new THREE.Clock();
  const frame = (): void => {
    const dt = Math.min(clock.getDelta(), 0.1);
    if (plan) {
      let mx = stick.dx, my = stick.dy;
      if (keys.has("arrowleft") || keys.has("a")) mx -= 1;
      if (keys.has("arrowright") || keys.has("d")) mx += 1;
      if (keys.has("arrowup") || keys.has("w")) my -= 1;
      if (keys.has("arrowdown") || keys.has("s")) my += 1;
      const push = Math.min(1, Math.hypot(mx, my));
      if (push > 0.1) {
        const turn = (sumi ? look : 0) + Math.atan2(mx, -my) - facing; // followed from behind, "up" is the way the eye faces
        facing += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 12);
      }
      pace += ((push > 0.1 ? push * 13 : 0) - pace) * Math.min(1, dt * 7); // he runs: the city is two kilometres across
      // up the screen is north, which is +y in Blender's ground
      const sx = Math.sin(facing) * pace * dt, sy = Math.cos(facing) * pace * dt;
      if (clear(at.x + sx, at.y + sy)) (at.x += sx), (at.y += sy);
      else if (clear(at.x + sx, at.y)) at.x += sx;
      else if (clear(at.x, at.y + sy)) at.y += sy;
      else if (Math.hypot(sx, sy) > 0.001) {
        for (const turn of [0.5, -0.5, 1.0, -1.0, 1.45, -1.45]) {
          const tx = sx * Math.cos(turn) - sy * Math.sin(turn), ty = sx * Math.sin(turn) + sy * Math.cos(turn);
          if (clear(at.x + tx, at.y + ty)) {
            at.x += tx;
            at.y += ty;
            break;
          }
        }
      }
      walked += pace * dt;
      const floor = groundAt(at.x, at.y);
      if (floor !== null) at.z += (floor - at.z) * Math.min(1, dt * 10); // a step up onto a deck is taken smoothly
      stride += pace * dt * 0.9;
      const swing = Math.sin(stride) * Math.min(1, pace / 6);
      for (const b of [body, ghost]) {
        b.legL.rotation.x = swing * 0.9;
        b.legR.rotation.x = -swing * 0.9;
        b.armL.rotation.x = -swing * 0.7;
        b.armR.rotation.x = swing * 0.7;
      }
      boy.position.set(at.x, at.z + Math.abs(Math.cos(stride)) * 0.06 * Math.min(1, pace / 6), -at.y);
      boy.rotation.y = -facing;
      shadow.position.set(at.x + 0.5, at.z + 0.06, -at.y + 0.3);
    }
    if (sumi) {
      // the eye follows a few steps behind and comes round slowly, and only as far as he walks away from it
      let lag = facing - look;
      lag = Math.atan2(Math.sin(lag), Math.cos(lag));
      look += lag * Math.max(0, Math.cos(lag)) ** 2 * Math.min(1, dt * 1.2) * Math.min(1, pace / 4);
      const fx = Math.sin(look), fz = -Math.cos(look);
      behind.position.set(at.x - fx * 10, at.z + 5.4, -at.y - fz * 10);
      behind.lookAt(at.x + fx * 14, at.z + 4.2, -at.y + fz * 14);
      sumi.render(behind, clock.elapsedTime, look);
      requestAnimationFrame(frame);
      return;
    }
    // the eye: above and to the south of him. Looking, it draws back and comes down, so the spires stand over him.
    wide += (((keys.has(" ") || looking) ? 1 : 0) - wide) * Math.min(1, dt * 2.2);
    const ease = wide * wide * (3 - 2 * wide);
    const steep = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(40, 13, ease));
    const tall = THREE.MathUtils.lerp(innerWidth > innerHeight ? 16 : 24, 170, ease), across = (tall * innerWidth) / innerHeight;
    const eyeOn = new THREE.Vector3(at.x, at.z + THREE.MathUtils.lerp(7, 120, ease), -at.y);
    camera.position.set(eyeOn.x, eyeOn.y + Math.sin(steep) * 3000, eyeOn.z + Math.cos(steep) * 3000);
    camera.lookAt(eyeOn);
    camera.left = -across;
    camera.right = across;
    camera.top = tall;
    camera.bottom = -tall;
    camera.updateProjectionMatrix();
    // seen from this far off everything would be lost in the haze: close by, the haze is thinned to what lies beyond him
    haze.density = THREE.MathUtils.lerp(0.000012, 0.00011, ease);
    if (drawn) drawn.render(camera, (2 * tall) / renderer.domElement.height, clock.elapsedTime);
    else renderer.render(scene, camera);
    requestAnimationFrame(frame);
  };
  void Promise.all([loadCity(), fetch("/rustwater/reach/plan.json").then((r) => r.json() as Promise<Plan>)]).then(([, p]) => {
    plan = p;
    [at.x, at.y, at.z] = p.start;
    ready = true;
    document.body.classList.add("ready");
  });
  requestAnimationFrame(frame);
  // for the proof, and for whoever is looking over its shoulder
  (window as unknown as { __reach: unknown }).__reach = {
    state: () => ({ pieces, draws, ready, x: at.x, y: at.y, z: at.z, walked, wide, drawn: !!drawn, sumi: !!sumi, onGround: plan ? groundAt(at.x, at.y) !== null : false }),
    put: (x: number, y: number) => {
      const g = groundAt(x, y);
      if (g !== null) Object.assign(at, { x, y, z: g });
      return g;
    },
  };
}
