import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { paintShader } from "./paint";

// A model drawn as an illustration: inked, then painted. (Felix, 2026-11-29: "i really wnat it to
// look like an illustration"; and of the model of the Reach, third in his order of work: make it
// look drawn.)
//
// The scene is drawn once, and how far away each dot of it is is kept beside the picture. A line of
// ink goes wherever that distance breaks or bends: round the outline of every thing, and along
// every sharp edge of it. On a flat face, however it leans, the distance changes evenly from dot to
// dot, so the face stays clean; where two faces meet it does not, and that is the line. Then the
// painter's pass (paint.ts) goes over it: brush dabs, a wobble to every line, a grain like paper.
//
// It is for a view with no near and far (an orthographic camera), where "evenly" is exact.

const INK = {
  uniforms: {
    tColor: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    px: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    range: { value: 9000 }, // metres from the nearest thing the eye can see to the farthest
    per: { value: 0.05 }, // metres of the world to one dot of the screen
    wide: { value: 1.0 }, // how wide the pen is, in dots
    strength: { value: 0.85 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 px; uniform float range; uniform float per; uniform float wide; uniform float strength;
    varying vec2 vUv;
    float far(vec2 o) { return texture2D(tDepth, vUv + o * px * wide).x * range; }
    void main() {
      vec3 c = texture2D(tColor, vUv).rgb;
      float m = far(vec2(0.0));
      // how much the distance here differs from the average of its neighbours: nothing on a flat face, much at an edge
      float bend = abs(far(vec2(1.0, 0.0)) + far(vec2(-1.0, 0.0)) + far(vec2(0.0, 1.0)) + far(vec2(0.0, -1.0)) - 4.0 * m);
      float skew = abs(far(vec2(1.0, 1.0)) + far(vec2(-1.0, -1.0)) + far(vec2(1.0, -1.0)) + far(vec2(-1.0, 1.0)) - 4.0 * m) * 0.5;
      float line = smoothstep(0.45 * per, 1.6 * per, max(bend, skew));
      // a far thing is drawn with a lighter pen, and the open sky with none
      float thin = 1.0 - smoothstep(600.0, 2600.0, m - range * 0.28);
      line *= mix(0.35, 1.0, thin) * step(m, range * 0.999);
      gl_FragColor = vec4(mix(c, c * vec3(0.16, 0.10, 0.08), line * strength), 1.0);
    }`,
};

export class Drawn {
  private target: THREE.WebGLRenderTarget;
  private composer: EffectComposer;
  private ink: ShaderPass;
  private paint: ShaderPass;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, coarse: boolean) {
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.target.depthTexture = new THREE.DepthTexture(4, 4, THREE.FloatType);
    this.composer = new EffectComposer(renderer);
    this.ink = new ShaderPass(new THREE.ShaderMaterial(INK), "none"); // it reads the picture and the distances it is handed, not the composer's own
    this.ink.uniforms.tColor.value = this.target.texture;
    this.ink.uniforms.tDepth.value = this.target.depthTexture;
    this.paint = new ShaderPass(new THREE.ShaderMaterial(paintShader(coarse ? 1 : 2)));
    this.paint.uniforms.wobble.value = 1.6;
    this.paint.uniforms.soft.value = 0.12;
    this.composer.addPass(this.ink);
    this.composer.addPass(this.paint);
    this.composer.addPass(new OutputPass());
  }

  resize(w: number, h: number): void {
    this.target.setSize(w, h);
    this.composer.setSize(w, h);
    (this.ink.uniforms.px.value as THREE.Vector2).set(1 / w, 1 / h);
    (this.paint.uniforms.px.value as THREE.Vector2).set(1 / w, 1 / h);
    this.ink.uniforms.wide.value = Math.max(1, h / 800);
    this.paint.uniforms.brush.value = Math.max(1, h / 1000);
  }

  /** Draw the scene as seen by a camera with no near and far. `per` is how many metres one dot of the screen covers. */
  render(camera: THREE.OrthographicCamera, per: number, time: number): void {
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, camera);
    this.renderer.setRenderTarget(null);
    this.ink.uniforms.range.value = camera.far - camera.near;
    this.ink.uniforms.per.value = per;
    this.paint.uniforms.time.value = time;
    this.composer.render();
  }
}
