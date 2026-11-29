import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { paintShader } from "./paint";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader, type GLTF } from "three/addons/loaders/GLTFLoader.js";

// How Rustwater is drawn. A place is made in Blender by a script (art/<name>.py) and written out
// once, as one file: its meshes, its lights, its camera and the camera's moves. This draws that
// file. A cut scene is the file's own camera playing its move; play is the same camera, the same
// lights and the same meshes with the player's hands on them. Nothing is a video, so there is no
// seam between the two to hide (Felix, 2026-11-29: "so the cut scenes and gameplay is seemless").
//
// The look is the one decided for the game in client/engine/gfx.ts and is kept the same here: the
// screen's own resolution, smooth edges, soft shadows, the ACES curve, reflections from a blurred
// made-up room, a little bloom. What is new here is the last step, which makes it a painting (paint.ts).

// Blender writes its lights out unitless; this is the one number that brings them to this renderer.
const LIGHT = 0.42;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.05, 30);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private paint: ShaderPass;
  private wide = 0; // the camera's field of view across, as its maker framed it

  constructor(readonly canvas: HTMLCanvasElement) {
    const coarse = matchMedia("(pointer: coarse)").matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    pmrem.dispose();
    this.scene.background = new THREE.Color(0x06080f);
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: coarse ? 2 : 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.45, 0.7, 0.92);
    this.composer.addPass(this.bloom);
    // a phone looks at smaller patches: the filter's cost is the square of its reach
    this.paint = new ShaderPass(new THREE.ShaderMaterial(paintShader(coarse ? 2 : 3)));
    this.composer.addPass(this.paint);
    this.composer.addPass(new OutputPass());
    this.cap = coarse ? 1.5 : 2;
    addEventListener("resize", () => this.resize());
    this.resize();
  }

  private cap: number;

  /** Bring in a place made in Blender, and stand at its camera. `around` is a painting of the place:
   *  metal in the scene reflects it, so brass is lit rust and teal like everything else, not by a white room. */
  async load(url: string, around?: string): Promise<GLTF> {
    const gltf = await new GLTFLoader().loadAsync(url);
    if (around) {
      const picture = await new THREE.TextureLoader().loadAsync(around);
      picture.mapping = THREE.EquirectangularReflectionMapping;
      picture.colorSpace = THREE.SRGBColorSpace;
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromEquirectangular(picture).texture;
      this.scene.environmentIntensity = 0.6;
      pmrem.dispose();
      picture.dispose();
    }
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const m = mesh.material as THREE.MeshStandardMaterial;
        // a picture seen at a slant (the planks, from where he sits) goes to mush unless it is sampled along the slant
        for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
        if (m.transparent) mesh.castShadow = false; // a lamp's glass lets its own light out
        if (m.emissiveIntensity > 1.5) mesh.castShadow = false; // and a flame casts none
      }
      const light = o as THREE.PointLight | THREE.SpotLight;
      if (light.isLight) {
        light.intensity *= LIGHT;
        // only the lights their maker gave a shadow keep one: every shadow is the scene drawn again
        light.castShadow = /Dome|Window/.test(light.name);
        if (light.castShadow) {
          light.shadow.mapSize.set(1024, 1024);
          light.shadow.bias = -0.0015;
          light.shadow.normalBias = 0.01;
          light.shadow.radius = 3;
          const cam = light.shadow.camera as THREE.PerspectiveCamera;
          cam.near = 0.03;
          cam.far = 6;
        }
      }
    });
    this.scene.add(gltf.scene);
    const cam = gltf.cameras[0] as THREE.PerspectiveCamera | undefined;
    if (cam) {
      this.camera = cam;
      this.wide = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * (16 / 9));
      (this.composer.passes[0] as RenderPass).camera = cam;
      this.resize();
    }
    return gltf;
  }

  resize(): void {
    const w = innerWidth, h = innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, this.cap);
    this.renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
    this.composer.setSize(Math.round(w * ratio), Math.round(h * ratio));
    this.bloom.resolution.set(Math.round(w * ratio), Math.round(h * ratio));
    (this.paint.uniforms.px.value as THREE.Vector2).set(1 / Math.round(w * ratio), 1 / Math.round(h * ratio));
    // a dab is the same size on the screen whatever the screen is made of
    this.paint.uniforms.brush.value = Math.max(1, (h * ratio) / 900);
    this.camera.aspect = w / h;
    // The shot was framed for a wide screen. On a screen less wide than that (a phone held upright)
    // keep what it shows from side to side and show more above and below, so nothing framed is lost.
    if (this.wide) {
      const across = Math.min(w / h, 16 / 9);
      this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(this.wide / 2) / across));
    }
    this.camera.updateProjectionMatrix();
  }

  /** Where on the screen a thing in the world is, in CSS pixels. */
  onScreen(o: THREE.Object3D): { x: number; y: number } {
    const v = o.getWorldPosition(new THREE.Vector3()).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  }

  draw(): void {
    this.composer.render();
  }
}
