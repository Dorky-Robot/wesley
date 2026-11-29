import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

// The Reach at its height, as a model to turn in the hand. (Felix, 2026-11-29, with the concept
// painting of it: "lets try to construct this place as a 3d model. i like the spires and walkways
// and epic looking structures. lets see if we can pull it off with blender".)
//
// The city is built by art/reach.py in Blender and written out as public/rustwater/reach/. This
// page only shows it: an evening sun, a little sky light, and haze that thickens with distance.
// The stone's weathering and the rock's layers are worked out inside Blender's renderer and do not
// come across, so here every surface is its plain colour; the pictures at /concept/reach show those.

const canvas = document.getElementById("view") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xffb478, 0.00034); // the evening's haze: far spires fade into it, which is what makes the place look its size
const camera = new THREE.PerspectiveCamera(42, 16 / 9, 2, 30000);
camera.position.set(-395, 78, 395); // the view of the painting (Blender's y is this page's -z)
const sun = new THREE.DirectionalLight(0xffc890, 3.2);
sun.position.set(-600, 260, -900); // low, and from beyond the city
scene.add(sun, new THREE.HemisphereLight(0xbcd4ff, 0x8a6a4a, 1.25));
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

let meshes = 0;
new GLTFLoader().load("/rustwater/reach/reach.gltf", (gltf) => {
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    meshes++;
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const s = mat as THREE.MeshStandardMaterial;
      if (s.name === "cloud" || s.name === "ribbon") s.fog = false; // a cloud is beyond the haze, and light shines through it
    }
  });
  scene.add(gltf.scene);
  document.body.classList.add("ready");
});

const resize = (): void => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 62 : 42;
  camera.updateProjectionMatrix();
};
addEventListener("resize", resize);
resize();
const frame = (): void => {
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
// for the proof, and for whoever is looking over its shoulder
(window as unknown as { __reach: unknown }).__reach = { state: () => ({ meshes, ready: document.body.classList.contains("ready"), turning: controls.autoRotate }) };
