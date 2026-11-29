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
// It works on light before it is fitted to the screen, so a lamp is still a lamp afterwards.
export function paintShader(reach: number): THREE.ShaderMaterialParameters {
  return {
    defines: { REACH: reach },
    uniforms: { tDiffuse: { value: null }, px: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, brush: { value: 1.0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform vec2 px;
      uniform float brush;
      varying vec2 vUv;
      float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void patch_(vec2 dir, out vec3 mean, out float spread) {
        vec3 sum = vec3(0.0), sq = vec3(0.0);
        for (int i = 0; i <= REACH; i++) for (int j = 0; j <= REACH; j++) {
          vec3 c = min(texture2D(tDiffuse, vUv + vec2(float(i), float(j)) * dir * px * brush).rgb, vec3(6.0));
          sum += c; sq += c * c;
        }
        float n = float((REACH + 1) * (REACH + 1));
        mean = sum / n;
        vec3 v = abs(sq / n - mean * mean);
        spread = v.r + v.g + v.b;
      }
      void main() {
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
