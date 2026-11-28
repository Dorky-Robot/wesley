import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Rng, noise2 } from "../../shared/rng";
import { type WorldDef, SITE_RADIUS, heightAt, moistureAt } from "../../shared/world";
import { grit, pixelTexture, rgb } from "./gfx";

// Everything that makes an island look like a place at night: the ground, the
// sea, the trees and grass, fireflies, and the village in the middle. All of it is
// built in code from the world definition; there are no model files.

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function buildGround(world: WorldDef): THREE.Mesh {
  const { res, cell, size, heights, palette: p } = world;
  const half = size / 2;
  const pos = new Float32Array(res * res * 3);
  const col = new Float32Array(res * res * 3);
  const grass = rgb(p.grass);
  const dry = rgb(p.grassDry);
  const forest = rgb(p.forest);
  const sand = rgb(p.sand);
  const rock = rgb(p.rock);
  const path = sand.clone().lerp(new THREE.Color(0.55, 0.42, 0.28), 0.55);
  const c = new THREE.Color();
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const k = j * res + i;
      const x = -half + i * cell;
      const z = -half + j * cell;
      const h = heights[k]!;
      pos[k * 3] = x;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = z;
      const n = noise2(world.seed + 3, x * 0.09, z * 0.09);
      const m = world.moisture[k]!;
      c.copy(grass).lerp(dry, smoothstep(0.35, 0.8, n) * 0.7).lerp(forest, smoothstep(0.45, 0.68, m) * 0.75);
      c.lerp(rock, smoothstep(8.5, 11.5, h + n * 2));
      c.lerp(sand, 1 - smoothstep(0.75, 1.5, h + (n - 0.5) * 0.5));
      if (h < 0.15) c.multiplyScalar(0.82); // wet sand
      // worn footpaths from the village out to every site
      if (h > 0.9) {
        const wx = x + (noise2(world.seed + 11, x * 0.05, z * 0.05) - 0.5) * 9;
        const wz = z + (noise2(world.seed + 12, x * 0.05, z * 0.05) - 0.5) * 9;
        let d = 99;
        for (const s of world.sites) d = Math.min(d, distToSegment(wx, wz, world.spawn.x, world.spawn.z, s.x, s.z));
        c.lerp(path, (1 - smoothstep(0.8, 2.6, d)) * 0.75);
        const v = Math.hypot(x - world.spawn.x, z - world.spawn.z);
        c.lerp(path, (1 - smoothstep(9, 15, v)) * 0.6);
      }
      c.multiplyScalar(0.93 + n * 0.14);
      col[k * 3] = c.r;
      col[k * 3 + 1] = c.g;
      col[k * 3 + 2] = c.b;
    }
  }
  const idx = new Uint32Array((res - 1) * (res - 1) * 6);
  let o = 0;
  for (let j = 0; j < res - 1; j++) {
    for (let i = 0; i < res - 1; i++) {
      const a = j * res + i;
      idx[o++] = a;
      idx[o++] = a + res;
      idx[o++] = a + 1;
      idx[o++] = a + 1;
      idx[o++] = a + res;
      idx[o++] = a + res + 1;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const uv = new Float32Array(res * res * 2);
  for (let k = 0; k < res * res; k++) {
    uv[k * 2] = pos[k * 3]! / 6;
    uv[k * 2 + 1] = pos[k * 3 + 2]! / 6;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  // hard little pixels of light and dark over the painted colors, so the ground has grain
  const speckle = pixelTexture(64, (g, n) => {
    g.fillStyle = "#d8d8d8";
    g.fillRect(0, 0, n, n);
    grit(g, n, 0.3, world.seed % 97);
    g.fillStyle = "rgba(255,255,255,0.35)";
    for (let i = 0; i < 26; i++) g.fillRect((i * 37) % n, (i * 53) % n, 1, 1);
    g.fillStyle = "rgba(0,0,0,0.25)";
    for (let i = 0; i < 30; i++) g.fillRect((i * 29) % n, (i * 41) % n, 2, 1);
  });
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: speckle, roughness: 1, metalness: 0 }));
  mesh.receiveShadow = true;
  return mesh;
}

export function buildWater(world: WorldDef): { mesh: THREE.Mesh; tick(t: number): void } {
  const { res, heights, palette: p } = world;
  const data = new Uint8Array(res * res);
  for (let k = 0; k < data.length; k++) data[k] = Math.round(Math.min(1, Math.max(0, (heights[k]! + 3.2) / 6.4)) * 255);
  const tex = new THREE.DataTexture(data, res, res, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uHeights: { value: tex },
      uSize: { value: world.size },
      uShallow: { value: rgb(p.water) },
      uDeep: { value: rgb(p.waterDeep) },
      uFog: { value: rgb(p.skyHorizon) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying float vDist;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec4 mv = viewMatrix * w;
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform sampler2D uHeights; uniform float uSize;
      uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uFog;
      varying vec3 vWorld; varying float vDist;
      void main() {
        vec2 uv = vWorld.xz / uSize + 0.5;
        float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        float h = mix(-3.2, texture2D(uHeights, uv).r * 6.4 - 3.2, inside);
        float depth = -h;
        float wave = sin(vWorld.x * 0.35 + uTime * 0.9) * sin(vWorld.z * 0.31 - uTime * 0.7);
        float ripple = sin(vWorld.x * 1.3 - uTime * 1.6 + vWorld.z * 0.8) * 0.5 + 0.5;
        vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 2.6, depth + wave * 0.25));
        col += vec3(0.10, 0.13, 0.12) * pow(ripple, 6.0) * (0.4 + 0.6 * smoothstep(0.2, 2.0, depth));
        // foam where the sea meets the sand, breathing in and out
        float edge = depth - 0.12 - 0.1 * sin(uTime * 1.3 + vWorld.x * 0.4 + vWorld.z * 0.5);
        float foam = (1.0 - smoothstep(0.0, 0.22, abs(edge - 0.1))) * inside;
        float foam2 = (1.0 - smoothstep(0.0, 0.10, abs(edge - 0.55))) * 0.45 * inside;
        col = mix(col, vec3(1.0), clamp(foam + foam2, 0.0, 0.9));
        float alpha = mix(0.5, 0.94, smoothstep(0.0, 1.6, depth));
        alpha = max(alpha, foam);
        if (depth < -0.02) discard;
        // night water: dark, with the moon caught on the ripples
        col = col * 0.42 + vec3(0.55, 0.65, 0.9) * pow(ripple, 14.0) * 0.5;
        col = mix(col, vec3(0.75, 0.85, 1.0), clamp(foam + foam2, 0.0, 0.9) * 0.8);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0;
  return { mesh, tick: (t) => (mat.uniforms.uTime!.value = t) };
}

// ---- trees, rocks, bushes ----

function colored(geo: THREE.BufferGeometry, color: THREE.Color, jitter = 0, rng?: Rng): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  const n = g.attributes.position!.count;
  const col = new Float32Array(n * 3);
  for (let f = 0; f < n; f += 3) {
    const k = 1 + (rng ? (rng.float() - 0.5) * jitter : 0);
    for (let v = 0; v < 3; v++) {
      col[(f + v) * 3] = color.r * k;
      col[(f + v) * 3 + 1] = color.g * k;
      col[(f + v) * 3 + 2] = color.b * k;
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

function lumpy(radius: number, detail: number, rng: Rng, amount: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const pos = g.attributes.position!;
  const seen = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let k = seen.get(key);
    if (k === undefined) {
      k = 1 + (rng.float() - 0.5) * amount;
      seen.set(key, k);
    }
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
  }
  return g;
}

function treeGeometries(world: WorldDef): Record<string, THREE.BufferGeometry> {
  const p = world.palette;
  const rng = new Rng(world.seed + 21);
  const trunk = new THREE.Color(0.42, 0.29, 0.19);
  const leaf = rgb(p.leaf);
  const leaf2 = rgb(p.leaf2);
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);

  const pine = mergeGeometries([
    colored(at(new THREE.CylinderGeometry(0.22, 0.34, 1.6, 6), 0, 0.8, 0), trunk),
    colored(at(new THREE.ConeGeometry(1.75, 2.3, 7), 0, 2.4, 0), leaf, 0.18, rng),
    colored(at(new THREE.ConeGeometry(1.35, 2.0, 7), 0, 3.6, 0), leaf.clone().lerp(leaf2, 0.4), 0.18, rng),
    colored(at(new THREE.ConeGeometry(0.9, 1.7, 7), 0, 4.7, 0), leaf.clone().lerp(leaf2, 0.8), 0.18, rng),
  ]);
  const oak = mergeGeometries([
    colored(at(new THREE.CylinderGeometry(0.26, 0.42, 2.0, 6), 0, 1.0, 0), trunk),
    colored(at(lumpy(1.7, 1, rng, 0.3), 0, 3.2, 0), leaf2, 0.2, rng),
    colored(at(lumpy(1.2, 1, rng, 0.3), 1.0, 2.6, 0.5), leaf, 0.2, rng),
    colored(at(lumpy(1.1, 1, rng, 0.3), -0.9, 2.7, -0.5), leaf2.clone().lerp(leaf, 0.5), 0.2, rng),
  ]);
  const fronds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const f = new THREE.ConeGeometry(0.42, 2.4, 4);
    f.scale(1, 1, 0.25);
    f.rotateZ(-Math.PI / 2 - 0.35);
    f.translate(1.15, 3.9, 0);
    f.rotateY((i / 6) * Math.PI * 2);
    fronds.push(colored(f, leaf2, 0.2, rng));
  }
  const palm = mergeGeometries([
    colored(at(new THREE.CylinderGeometry(0.16, 0.26, 4.2, 6), 0, 2.1, 0), new THREE.Color(0.6, 0.47, 0.32)),
    ...fronds,
  ]);
  const rockGeo = colored(at(lumpy(1, 1, rng, 0.45), 0, 0.35, 0).scale(1, 0.75, 1), rgb(p.rock), 0.22, rng);
  const bush = mergeGeometries([
    colored(at(lumpy(0.75, 1, rng, 0.3), 0, 0.5, 0), leaf, 0.2, rng),
    colored(at(lumpy(0.55, 1, rng, 0.3), 0.6, 0.4, 0.2), leaf2, 0.2, rng),
  ]);
  return { pine, oak, palm, rock: rockGeo, bush };
}

export interface Props {
  group: THREE.Group;
  /** where the player is on screen (buffer pixels), how far away, and how wide a window to open */
  hole: { at: THREE.Vector2; depth: { value: number }; radius: { value: number } };
}

export function buildProps(world: WorldDef): Props {
  const group = new THREE.Group();
  const geos = treeGeometries(world);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
  // A tree between the camera and the player thins out around them, so the
  // player is never lost behind leaves.
  const hole = { at: new THREE.Vector2(-9999, -9999), depth: { value: 0 }, radius: { value: 100 } };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHole = { value: hole.at };
    shader.uniforms.uHoleDepth = hole.depth;
    shader.uniforms.uHoleR = hole.radius;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec2 uHole; uniform float uHoleDepth; uniform float uHoleR;")
      .replace(
        "#include <clipping_planes_fragment>",
        `#include <clipping_planes_fragment>
         float holeD = distance(gl_FragCoord.xy, uHole) / uHoleR;
         if (holeD < 1.0 && vViewPosition.z < uHoleDepth - 1.2) {
           float grain = fract(sin(dot(floor(gl_FragCoord.xy * 0.5), vec2(12.9898, 78.233))) * 43758.5453);
           if (grain > holeD * holeD * holeD) discard;
         }`,
      );
  };
  const rng = new Rng(world.seed + 77);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  for (const kind of Object.keys(geos)) {
    const list = world.props.filter((pr) => pr.kind === kind);
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(geos[kind]!, mat, list.length);
    list.forEach((pr, i) => {
      q.setFromAxisAngle(up, pr.rot);
      m4.compose(new THREE.Vector3(pr.x, pr.y - 0.1, pr.z), q, new THREE.Vector3(pr.scale, pr.scale * rng.range(0.9, 1.15), pr.scale));
      mesh.setMatrixAt(i, m4);
      const v = rng.range(0.82, 1.12);
      mesh.setColorAt(i, tint.setRGB(v, v * rng.range(0.94, 1.06), v));
    });
    mesh.castShadow = kind !== "bush";
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return { group, hole };
}

export function buildGrass(world: WorldDef, high: boolean): { mesh: THREE.Object3D; tick(t: number): void } {
  const p = world.palette;
  const rng = new Rng(world.seed + 301);
  // one tuft: three blades
  const verts: number[] = [];
  const cols: number[] = [];
  const base = rgb(p.grass).multiplyScalar(0.55);
  const tip = rgb(p.grass).lerp(rgb(p.grassDry), 0.6).multiplyScalar(1.25);
  for (let b = 0; b < 3; b++) {
    const a = (b / 3) * Math.PI + 0.3;
    const cx = Math.cos(a);
    const sz = Math.sin(a);
    const ox = (b - 1) * 0.12;
    const hgt = 0.5 + b * 0.12;
    verts.push(ox - cx * 0.09, 0, -sz * 0.09, ox + cx * 0.09, 0, sz * 0.09, ox + sz * 0.08, hgt, cx * 0.08);
    cols.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const normals = geo.attributes.normal!;
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, 0, 1, 0); // light it like the ground, not like a blade

  const time = { value: 0 };
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float sway = sin(uTime * 1.6 + instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27) + 0.5 * sin(uTime * 2.7 + instanceMatrix[3].z * 0.6);
         transformed.x += sway * 0.13 * position.y;
         transformed.z += sway * 0.07 * position.y;`,
      );
  };

  const want = high ? 60000 : 18000;
  const mesh = new THREE.InstancedMesh(geo, mat, want);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const tint = new THREE.Color();
  const half = world.size / 2;
  let n = 0;
  for (let tries = 0; n < want && tries < want * 6; tries++) {
    const x = rng.range(-half, half);
    const z = rng.range(-half, half);
    const h = heightAt(world, x, z);
    if (h < 1.25 || h > 9) continue;
    if (noise2(world.seed + 41, x * 0.06, z * 0.06) < 0.38) continue;
    if (moistureAt(world, x, z) > 0.66) continue;
    if (Math.hypot(x - world.spawn.x, z - world.spawn.z) < 15) continue;
    if (world.sites.some((s) => Math.hypot(s.x - x, s.z - z) < SITE_RADIUS + 1)) continue;
    q.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
    const s = rng.range(0.8, 1.7);
    m4.compose(new THREE.Vector3(x, h - 0.03, z), q, new THREE.Vector3(s, s * rng.range(0.8, 1.4), s));
    mesh.setMatrixAt(n, m4);
    const v = rng.range(0.85, 1.15);
    mesh.setColorAt(n, tint.setRGB(v, v, v * rng.range(0.85, 1)));
    n++;
  }
  mesh.count = n;
  mesh.frustumCulled = false;

  // wildflowers
  const flowerGeo = new THREE.IcosahedronGeometry(0.085, 0);
  const flowers = new THREE.InstancedMesh(flowerGeo, new THREE.MeshLambertMaterial(), high ? 2600 : 900);
  const hues = [0xffffff, 0xffd84a, 0xff7a9c, 0x9c7bff, 0xff9248];
  let f = 0;
  for (let tries = 0; f < flowers.count && tries < flowers.count * 8; tries++) {
    const x = rng.range(-half, half);
    const z = rng.range(-half, half);
    const h = heightAt(world, x, z);
    if (h < 1.3 || h > 8 || noise2(world.seed + 58, x * 0.045, z * 0.045) < 0.6) continue;
    if (Math.hypot(x - world.spawn.x, z - world.spawn.z) < 17) continue;
    if (world.sites.some((s) => Math.hypot(s.x - x, s.z - z) < SITE_RADIUS + 1)) continue;
    m4.compose(new THREE.Vector3(x, h + rng.range(0.25, 0.45), z), q, new THREE.Vector3(1, 1, 1));
    flowers.setMatrixAt(f, m4);
    flowers.setColorAt(f, tint.setHex(rng.pick(hues)));
    f++;
  }
  flowers.count = f;
  flowers.frustumCulled = false;

  const group = new THREE.Group();
  group.add(mesh, flowers);
  return { mesh: group, tick: (t) => (time.value = t) };
}

// ---- the village and its gate ----

export interface Village {
  group: THREE.Group;
  /** things you cannot walk through */
  solid: Array<{ x: number; z: number; r: number }>;
  gateDisc: THREE.Mesh;
  tick(t: number): void;
  setGateOpen(open: boolean): void;
}

export function buildVillage(world: WorldDef): Village {
  const group = new THREE.Group();
  const { spawn, gate } = world;
  const rng = new Rng(world.seed + world.realm + 900);
  const flat = (color: number, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough, flatShading: true });
  const wall = flat(0xf1e4c6);
  const roofs = [flat(0xc8553d), flat(0x3f7fbf), flat(0xd9a441), flat(0x6aa35a)];
  const wood = flat(0x7a5536);
  const solid: Village["solid"] = [
    { x: spawn.x, z: spawn.z, r: 0.9 },
    { x: gate.x - 2.1, z: gate.z, r: 0.65 },
    { x: gate.x + 2.1, z: gate.z, r: 0.65 },
  ];

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.55;
    if (Math.abs(Math.sin(a - Math.PI) ) < 0.2 && Math.cos(a) < 0) continue;
    const r = 14 + rng.range(-1, 1);
    const x = spawn.x + Math.sin(a) * r;
    const z = spawn.z + Math.cos(a) * r;
    if (Math.hypot(x - gate.x, z - gate.z) < 6) continue;
    const hut = new THREE.Group();
    const s = rng.range(0.72, 0.95);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 2.4, 9), wall);
    body.position.y = 1.2;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.0, 2.4, 9), roofs[i % roofs.length]!);
    roof.position.y = 3.55;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.2), wood);
    door.position.set(0, 0.75, 2.2);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 0.12), new THREE.MeshBasicMaterial({ color: 0xffc46b }));
    pane.position.set(1.25, 1.45, 1.86);
    pane.rotation.y = 0.6;
    hut.add(body, roof, door, pane);
    hut.scale.setScalar(s);
    hut.position.set(x, spawn.y, z);
    solid.push({ x, z, r: 2.4 * s });
    hut.rotation.y = Math.atan2(spawn.x - x, spawn.z - z);
    hut.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    group.add(hut);
  }

  // the fire in the middle
  const fire = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.5, 6), wood);
    log.rotation.z = Math.PI / 2;
    log.rotation.y = (i / 3) * Math.PI;
    log.position.y = 0.16;
    fire.add(log);
  }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 6), new THREE.MeshBasicMaterial({ color: 0xffa531 }));
  flame.position.y = 0.75;
  const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.7, 6), new THREE.MeshBasicMaterial({ color: 0xfff1a8 }));
  flame2.position.y = 0.65;
  fire.add(flame, flame2);
  fire.position.set(spawn.x, spawn.y, spawn.z);
  group.add(fire);

  // the gate: two pillars, an arch, and a disc of light when it is open
  const g = new THREE.Group();
  const stone = flat(0x8d8f98);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.2, 0.9), stone);
    pillar.position.set(side * 2.1, 2.1, 0);
    pillar.castShadow = true;
    g.add(pillar);
  }
  const arch = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.45, 6, 14, Math.PI), stone);
  arch.position.y = 4.2;
  arch.castShadow = true;
  const discMat = new THREE.MeshBasicMaterial({ color: 0x565c68, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.95, 28), discMat);
  disc.position.y = 2.5;
  disc.scale.y = 1.35;
  g.add(arch, disc);
  g.position.set(gate.x, gate.y, gate.z);
  group.add(g);

  return {
    group,
    solid,
    gateDisc: disc,
    tick(t) {
      const k = 1 + Math.sin(t * 11) * 0.12 + Math.sin(t * 23) * 0.06;
      flame.scale.set(k, 1 + Math.sin(t * 9) * 0.18, k);
      flame2.scale.set(1, 1 + Math.sin(t * 13 + 1) * 0.25, 1);
      disc.rotation.z = t * 0.6;
    },
    setGateOpen(open) {
      discMat.color.setHex(open ? 0x7fe8ff : 0x565c68);
      discMat.opacity = open ? 0.85 : 0.3;
    },
  };
}

/** Fireflies: specks of warm light drifting over the grass. They cost almost nothing and make the night feel alive. */
export function buildFireflies(world: WorldDef): { mesh: THREE.Points; tick(t: number): void } {
  const rng = new Rng(world.seed + 4242);
  const half = world.size / 2;
  const pts: number[] = [];
  const phase: number[] = [];
  for (let tries = 0; pts.length < 900 * 3 && tries < 9000; tries++) {
    const x = rng.range(-half, half);
    const z = rng.range(-half, half);
    const h = heightAt(world, x, z);
    if (h < 1.1) continue;
    pts.push(x, h + rng.range(0.6, 2.6), z);
    phase.push(rng.range(0, 6.28));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  geo.setAttribute("phase", new THREE.Float32BufferAttribute(phase, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `attribute float phase; uniform float uTime; varying float vOn;
      void main(){ vec3 p = position; p.x += sin(uTime * 0.6 + phase) * 0.9; p.y += sin(uTime * 0.9 + phase * 2.0) * 0.4; p.z += cos(uTime * 0.5 + phase) * 0.9;
        vOn = smoothstep(0.2, 1.0, sin(uTime * 1.3 + phase * 3.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); gl_PointSize = 1.0; }`,
    fragmentShader: `varying float vOn; void main(){ gl_FragColor = vec4(vec3(1.0, 0.86, 0.4) * (0.15 + vOn * 1.1), 1.0); }`,
  });
  const mesh = new THREE.Points(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, tick: (t) => (mat.uniforms.uTime!.value = t) };
}
