import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

// A model drawn as an ink painting on paper. (Felix, 2026-11-29, of the game Sumiro: "this is the vibe
// of game im looking for".) This is a first test of that look on a model we already have.
//
// The scene is drawn twice: once lit, and once with every face coloured by the way it faces. From
// those and from how far each dot is:
//  - the pen draws a line wherever the way a surface faces, or its distance, breaks;
//  - light and shade become washes of ink: three of them, each ending at a hard edge that a slow
//    noise has made uneven, as a wash ends where the brush stopped;
//  - distance becomes mist, and past the mist the bare paper, with one red sun on it.
// Only a hint of a thing's own colour is kept. It is for a view with near and far (a perspective camera).

const SUMI = {
  uniforms: {
    tColor: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    tFacing: { value: null as THREE.Texture | null },
    px: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    near: { value: 0.5 },
    far: { value: 9000 },
    pen: { value: 1.0 },
    time: { value: 0 },
    turn: { value: 0 }, // the way the eye faces, so the paper's sun stays put in the sky as he turns
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tFacing;
    uniform vec2 px; uniform float near; uniform float far; uniform float pen; uniform float time; uniform float turn;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float wave(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
    float cloud(vec2 p) { return wave(p) * 0.55 + wave(p * 2.1 + 3.7) * 0.3 + wave(p * 4.3 + 9.1) * 0.15; }
    float away(vec2 uv) { float d = texture2D(tDepth, uv).x * 2.0 - 1.0; return 2.0 * near * far / (far + near - d * (far - near)); }
    vec3 facing(vec2 uv) { return texture2D(tFacing, uv).xyz * 2.0 - 1.0; }
    void main() {
      vec2 ratio = vec2(px.y / px.x, 1.0);
      // a hand is never steady: the whole picture is read through a slight wobble
      vec2 at = vUv + (vec2(wave(vUv * ratio * 9.0 + time * 0.05), wave(vUv * ratio * 9.0 + 41.0)) - 0.5) * px * 2.5 * pen;
      float z = away(at);
      float raw = texture2D(tDepth, at).x;
      vec3 n = facing(at);
      // the pen: where the way a surface faces breaks, or how far away it is
      float bend = 0.0, drop = 0.0;
      for (int k = 0; k < 4; k++) {
        vec2 o = (k == 0 ? vec2(1, 0) : k == 1 ? vec2(-1, 0) : k == 2 ? vec2(0, 1) : vec2(0, -1)) * px * pen * (0.9 + 0.8 * wave(vUv * ratio * 30.0));
        bend = max(bend, 1.0 - dot(n, facing(at + o)));
        drop = max(drop, abs(away(at + o) - z) / z);
      }
      float line = max(smoothstep(0.22, 0.6, bend), smoothstep(0.035, 0.09, drop));
      // washes: how light the thing is, cut into three by edges that a slow noise has made uneven
      vec3 c = min(texture2D(tColor, at).rgb, vec3(4.0));
      float l = dot(c, vec3(0.3, 0.55, 0.15));
      float t = l / (0.3 + l) + (cloud(at * ratio * 7.0) - 0.5) * 0.16;
      float ink = 0.20 * smoothstep(0.58, 0.55, t) + 0.24 * smoothstep(0.40, 0.37, t) + 0.34 * smoothstep(0.22, 0.18, t);
      // a dry brush: the wash breaks up along the stroke where it is thin
      ink *= 0.86 + 0.28 * wave(at * ratio * vec2(60.0, 260.0));
      vec3 paper = vec3(0.80, 0.73, 0.59) * (0.95 + 0.07 * cloud(vUv * ratio * 3.0)) * (0.97 + 0.05 * hash(floor(vUv / px / 2.0)));
      vec3 slate = vec3(0.13, 0.15, 0.17);
      vec3 hue = c / max(l, 0.02);                                   // the thing's own colour, of which a little is let through
      vec3 col = mix(paper, slate * mix(vec3(1.0), hue, 0.22), ink);
      col = mix(col, col * mix(vec3(1.0), hue, 0.5), 0.35 * (1.0 - ink));
      col = mix(col, vec3(0.07, 0.07, 0.08), line * 0.9);
      // mist: far things go up into it, and beyond it is the bare paper
      float mist = smoothstep(120.0, 1500.0, z);
      float veil = mist * (0.75 + 0.25 * cloud(vec2(at.x * 4.0 + time * 0.01, at.y * 9.0)));
      col = mix(col, vec3(0.90, 0.86, 0.76), veil * 0.9);
      if (raw > 0.99999) {
        // the sky: paper, golden overhead, with one red sun laid on wet
        col = paper * mix(vec3(1.06, 1.02, 0.94), vec3(0.98, 0.90, 0.74), smoothstep(0.35, 1.0, vUv.y));
        vec2 s = (vec2(fract(0.62 - turn / 6.2832 + 0.5) - 0.5 + 0.5, 0.80) - vUv) * ratio;
        float sun = smoothstep(0.17, 0.05, length(s * vec2(0.55, 1.0)) + (cloud(vUv * ratio * 5.0) - 0.5) * 0.12);
        col = mix(col, vec3(0.70, 0.27, 0.19), sun * 0.62);
      }
      vec2 q = vUv - 0.5;
      col *= 1.0 - 0.38 * smoothstep(0.3, 0.9, dot(q, q) * 2.0) * vec3(0.8, 0.9, 1.0);   // the corners burn brown, not grey
      gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
    }`,
};

export class Sumi {
  private lit: THREE.WebGLRenderTarget;
  private faces: THREE.WebGLRenderTarget;
  private composer: EffectComposer;
  private pass: ShaderPass;
  private byFacing = new THREE.MeshNormalMaterial();

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene) {
    this.lit = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.lit.depthTexture = new THREE.DepthTexture(4, 4, THREE.FloatType);
    this.faces = new THREE.WebGLRenderTarget(4, 4);
    this.composer = new EffectComposer(renderer);
    this.pass = new ShaderPass(new THREE.ShaderMaterial(SUMI), "none");
    this.pass.uniforms.tColor.value = this.lit.texture;
    this.pass.uniforms.tDepth.value = this.lit.depthTexture;
    this.pass.uniforms.tFacing.value = this.faces.texture;
    this.composer.addPass(this.pass);
    this.composer.addPass(new OutputPass());
  }

  resize(w: number, h: number): void {
    this.lit.setSize(w, h);
    this.faces.setSize(w, h);
    this.composer.setSize(w, h);
    (this.pass.uniforms.px.value as THREE.Vector2).set(1 / w, 1 / h);
    this.pass.uniforms.pen.value = Math.max(1, h / 720);
  }

  render(camera: THREE.PerspectiveCamera, time: number, turn: number): void {
    const fog = this.scene.fog;
    this.scene.fog = null; // the mist is the painter's, laid in the last pass
    this.renderer.setRenderTarget(this.lit);
    this.renderer.render(this.scene, camera);
    this.scene.overrideMaterial = this.byFacing;
    this.renderer.setRenderTarget(this.faces);
    this.renderer.render(this.scene, camera);
    this.scene.overrideMaterial = null;
    this.renderer.setRenderTarget(null);
    this.scene.fog = fog;
    const u = this.pass.uniforms;
    u.near.value = camera.near;
    u.far.value = camera.far;
    u.time.value = time;
    u.turn.value = turn;
    this.composer.render();
  }
}
