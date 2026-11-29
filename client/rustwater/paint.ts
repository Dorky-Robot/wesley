import * as THREE from "three";

// The last thing done to every picture of Rustwater, film and play alike: it is made to look painted.
// (Felix, 2026-11-29, of the concept paintings: "i like the visual feel of your generate images. so
// make the cutscene and blender look like that with the texture, illustrative feel".)
//
// Three things, in this order:
//  1. Brush. For each point, four small patches around it are looked at, and the point takes the
//     colour of whichever patch is the most even (a Kuwahara filter). Flat areas become flat dabs
//     and edges stay crisp, which is what a loaded brush does.
//  2. Palette. Shadows are leaned toward teal and lights toward rust, the two colours of the art.
//  3. The frame. The corners fall off, and a grain like canvas sits over all of it.
//
// Two more are there to be turned up when a scene wants them (Felix, 2026-11-29: "it just feels softer
// and flowy, not straight and precise. we can you diffusion filters on the camera to do this softeness
// from time to time"):
//  - wobble: every line is bent a little, slowly, as a line drawn by hand is never quite straight;
//  - soft: what a diffusion filter on a lens does. Lights spread into what is beside them (a glow
//    pass placed before this one does that part), darks lift, and the brush grows so edges melt.
//
// It works on light before it is fitted to the screen, so a lamp is still a lamp afterwards.
export function paintShader(reach: number): THREE.ShaderMaterialParameters {
  return {
    defines: { REACH: reach },
    uniforms: { tDiffuse: { value: null }, px: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, brush: { value: 1.0 }, wobble: { value: 0.0 }, soft: { value: 0.0 }, time: { value: 0.0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 px;
      uniform float brush;
      uniform float wobble;
      uniform float soft;
      uniform float time;
      varying vec2 vUv;
      vec2 at;   // where this point is read from: its own place, bent a little
      float wave(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453), b = fract(sin(dot(i + vec2(1, 0), vec2(127.1, 311.7))) * 43758.5453);
        float c = fract(sin(dot(i + vec2(0, 1), vec2(127.1, 311.7))) * 43758.5453), d = fract(sin(dot(i + vec2(1, 1), vec2(127.1, 311.7))) * 43758.5453);
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void patch_(vec2 dir, out vec3 mean, out float spread) {
        vec3 sum = vec3(0.0), sq = vec3(0.0);
        for (int i = 0; i <= REACH; i++) for (int j = 0; j <= REACH; j++) {
          vec3 c = min(texture2D(tDiffuse, at + vec2(float(i), float(j)) * dir * px * brush * (1.0 + soft * 0.9)).rgb, vec3(6.0));
          sum += c; sq += c * c;
        }
        float n = float((REACH + 1) * (REACH + 1));
        mean = sum / n;
        vec3 v = abs(sq / n - mean * mean);
        spread = v.r + v.g + v.b;
      }
      void main() {
        vec2 grid = vUv * vec2(px.y / px.x, 1.0) * 7.0;
        at = vUv + (vec2(wave(grid + time * 0.11), wave(grid + 31.7 - time * 0.09)) - 0.5) * px * wobble * brush * 2.0;
        // each patch counts for more the more even it is: the evenest wins, without the hard squares
        // that picking a single winner leaves
        vec3 m; float s; vec3 sum = vec3(0.0); float all = 0.0;
        for (int k = 0; k < 4; k++) {
          vec2 dir = vec2(k == 0 || k == 2 ? -1.0 : 1.0, k < 2 ? -1.0 : 1.0);
          patch_(dir, m, s);
          float w = 1.0 / (1e-4 + s * s * 4.0e3 + s);
          sum += m * w; all += w;
        }
        vec3 c = sum / all;
        // behind a misted glass the darks lift and the picture loses its bite; the spreading of the lights
        // is done before this pass, by whoever turns "soft" up (a glow pass: see woods/main.ts)
        c = mix(c, c * 0.86 + 0.05, soft * 0.7);   // (a touch darker too: the glow has added light)
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 1.18);                                        // a little richer than life
        c *= mix(vec3(0.90, 1.01, 1.07), vec3(1.07, 0.99, 0.90), smoothstep(0.02, 0.55, l)); // teal shade, rust light
        vec2 q = vUv - 0.5;
        c *= 1.0 - 0.42 * smoothstep(0.25, 0.85, dot(q, q) * 2.0);        // the corners fall off
        float g = grain(floor(vUv / px / 2.0));
        c *= 0.965 + 0.07 * g;                                            // canvas
        gl_FragColor = vec4(max(c, 0.0), 1.0);
      }`,
  };
}
