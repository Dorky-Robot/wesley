import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Rng } from "../../shared/rng";
import { type WorldDef, CORRIDOR_HALF, FLOOR } from "../../shared/world";
import { SUBJECT_HEX } from "../game/sites";
import { grit, pixelTexture, rgb } from "./gfx";

// One level of the Deep, drawn from its definition: flagstone floors, walls
// that stand tall on the far side of every room and low on the near side (so
// the camera always sees in), pillars, fires, clutter, the doors the
// mechanisms hold shut, the camp fire and the stairs down. All built in
// code; there are no model files.

export interface Level {
  group: THREE.Group;
  /** where fires burn: the renderer lights the nearest few */
  flames: Array<{ x: number; z: number }>;
  doors: THREE.Group[];
  /** a window through tall things between the camera and the player */
  hole: { at: THREE.Vector2; depth: { value: number }; radius: { value: number } };
  setGateOpen(open: boolean): void;
  tick(t: number): void;
}

function paint(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  const n = g.attributes.position!.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

export function buildLevel(world: WorldDef): Level {
  const group = new THREE.Group();
  const { res, cell, size, heights, palette: p } = world;
  const half = size / 2;
  const isFloor = (i: number, j: number) => i >= 0 && j >= 0 && i < res && j < res && heights[j * res + i]! > 0;
  const rng = new Rng(world.seed + world.realm * 31 + 5);

  // ---- floor: one mesh of flagstones, tinted room by room ----
  const flag = pixelTexture(64, (g, n) => {
    g.fillStyle = "#8d8d8d";
    g.fillRect(0, 0, n, n);
    const shades = ["#b4b4b4", "#a3a3a3", "#989898", "#adadad"];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      g.fillStyle = shades[(i * 3 + j * 5 + ((i * j) % 2)) % 4]!;
      g.fillRect(i * 16 + 1, j * 16 + 1, 14, 14);
    }
    g.fillStyle = "rgba(0,0,0,0.25)";
    for (let k = 0; k < 14; k++) g.fillRect((k * 23) % n, (k * 37) % n, 3, 1);
    grit(g, n, 0.2, 3);
  });
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const base = rgb(p.floor);
  const alt = rgb(p.floor2);
  const tint = new THREE.Color();
  const c = new THREE.Color();
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      if (!isFloor(i, j)) continue;
      const x = -half + i * cell;
      const z = -half + j * cell;
      c.copy((Math.floor(i / 2) + Math.floor(j / 2)) % 2 ? base : alt);
      // a room wears a little of the color of what it asks
      for (const r of world.rooms) {
        if (r.site < 0 || Math.abs(x - r.x) > r.half || Math.abs(z - r.z) > r.half) continue;
        c.lerp(tint.setHex(SUBJECT_HEX[world.sites[r.site]!.subject]), 0.1);
      }
      const n = pos.length / 3;
      const h = cell / 2;
      pos.push(x - h, FLOOR, z - h, x + h, FLOOR, z - h, x - h, FLOOR, z + h, x + h, FLOOR, z + h);
      for (const [ux, uz] of [[x - h, z - h], [x + h, z - h], [x - h, z + h], [x + h, z + h]] as const) uv.push(ux / 4, uz / 4);
      for (let k = 0; k < 4; k++) col.push(c.r, c.g, c.b);
      idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    }
  }
  const floorGeo = new THREE.BufferGeometry();
  floorGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  floorGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  floorGeo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  floorGeo.setIndex(idx);
  floorGeo.computeVertexNormals();
  const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ map: flag, vertexColors: true, roughness: 0.95 }));
  floor.receiveShadow = true;
  group.add(floor);

  // ---- walls: tall where they stand behind the floor, low where they would hide it ----
  const brick = pixelTexture(32, (g, n) => {
    g.fillStyle = "#6e6e6e";
    g.fillRect(0, 0, n, n);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) {
      g.fillStyle = (i + j) % 2 ? "#a8a8a8" : "#9a9a9a";
      g.fillRect(i * 16 + (j % 2 ? 8 : 0) + 1, j * 8 + 1, 14, 6);
      g.fillRect(i * 16 + (j % 2 ? 8 : 0) - 31, j * 8 + 1, 14, 6);
    }
    grit(g, n, 0.25, 9);
  });
  const hole = { at: new THREE.Vector2(-9999, -9999), depth: { value: 0 }, radius: { value: 100 } };
  const see = (mat: THREE.MeshStandardMaterial) => {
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
             float grain = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
             if (grain > holeD * holeD * holeD) discard;
           }`,
        );
    };
    return mat;
  };
  const wallCells: Array<{ i: number; j: number; tall: boolean }> = [];
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      if (isFloor(i, j)) continue;
      let near = false;
      for (let a = -1; a <= 1 && !near; a++) for (let b = -1; b <= 1; b++) if (isFloor(i + a, j + b)) near = true;
      if (!near) continue;
      // The camera looks from the south-east. A wall with floor to its north or west stands in front of that floor.
      const hides = isFloor(i - 1, j) || isFloor(i, j - 1) || isFloor(i - 1, j - 1);
      wallCells.push({ i, j, tall: !hides });
    }
  }
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(cell, 1, cell), see(new THREE.MeshStandardMaterial({ map: brick, color: rgb(p.wall), roughness: 0.95 })), wallCells.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const shade = new THREE.Color();
  wallCells.forEach((w, n) => {
    const h = w.tall ? 3.6 + ((w.i * 7 + w.j * 3) % 3) * 0.25 : 0.7;
    m4.compose(new THREE.Vector3(-half + w.i * cell, FLOOR + h / 2 - 0.05, -half + w.j * cell), q, new THREE.Vector3(1, h, 1));
    walls.setMatrixAt(n, m4);
    const v = 0.85 + ((w.i * 13 + w.j * 7) % 5) * 0.06;
    walls.setColorAt(n, shade.setRGB(v, v, v));
  });
  walls.castShadow = true;
  walls.receiveShadow = true;
  group.add(walls);

  // ---- pillars, braziers, crates and urns ----
  const stone = rgb(p.wall).multiplyScalar(1.5);
  const trim = rgb(p.trim);
  const wood = new THREE.Color(0.32, 0.21, 0.13);
  const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);
  const geos: Record<string, THREE.BufferGeometry> = {
    pillar: mergeGeometries([
      paint(at(new THREE.CylinderGeometry(1.25, 1.35, 0.5, 8), 0, 0.25, 0), stone),
      paint(at(new THREE.CylinderGeometry(0.85, 0.95, 3.6, 8), 0, 2.3, 0), stone),
      paint(at(new THREE.CylinderGeometry(1.2, 0.9, 0.45, 8), 0, 4.3, 0), stone),
      paint(at(new THREE.TorusGeometry(0.93, 0.07, 5, 12).rotateX(Math.PI / 2), 0, 3.3, 0), trim),
    ]),
    brazier: mergeGeometries([
      paint(at(new THREE.CylinderGeometry(0.18, 0.32, 1.3, 6), 0, 0.65, 0), new THREE.Color(0.14, 0.13, 0.16)),
      paint(at(new THREE.CylinderGeometry(0.62, 0.3, 0.42, 8), 0, 1.5, 0), new THREE.Color(0.2, 0.18, 0.2)),
    ]),
    crate: paint(at(new THREE.BoxGeometry(1.2, 1.2, 1.2), 0, 0.6, 0), wood),
    urn: mergeGeometries([
      paint(at(new THREE.CylinderGeometry(0.5, 0.32, 0.9, 8), 0, 0.45, 0), new THREE.Color(0.5, 0.36, 0.26)),
      paint(at(new THREE.CylinderGeometry(0.28, 0.5, 0.3, 8), 0, 1.05, 0), new THREE.Color(0.5, 0.36, 0.26)),
    ]),
  };
  const propMat = see(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }));
  const up = new THREE.Vector3(0, 1, 0);
  const flames: Level["flames"] = [];
  for (const kind of Object.keys(geos)) {
    const list = world.props.filter((pr) => pr.kind === kind);
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(geos[kind]!, propMat, list.length);
    list.forEach((pr, n) => {
      q.setFromAxisAngle(up, pr.rot);
      m4.compose(new THREE.Vector3(pr.x, pr.y, pr.z), q, new THREE.Vector3(pr.scale, pr.scale, pr.scale));
      mesh.setMatrixAt(n, m4);
      const v = rng.range(0.85, 1.1);
      mesh.setColorAt(n, shade.setRGB(v, v, v));
      if (kind === "brazier") flames.push({ x: pr.x, z: pr.z });
    });
    q.identity();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  // the fires themselves: bright, unlit, flickering together
  const flameMat = new THREE.MeshBasicMaterial({ color: rgb(p.flame).multiplyScalar(1.6) });
  const flameMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.36, 0.95, 5), flameMat, flames.length + 1);
  flames.forEach((f, n) => flameMesh.setMatrixAt(n, m4.compose(new THREE.Vector3(f.x, FLOOR + 2.1, f.z), q, new THREE.Vector3(1, 1, 1))));

  // ---- the camp fire ----
  const { spawn, gate } = world;
  for (let i = 0; i < 3; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.7, 6), new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.9 }));
    log.rotation.z = Math.PI / 2;
    log.rotation.y = (i / 3) * Math.PI;
    log.position.set(spawn.x, FLOOR + 0.18, spawn.z);
    group.add(log);
  }
  flameMesh.setMatrixAt(flames.length, m4.compose(new THREE.Vector3(spawn.x, FLOOR + 0.9, spawn.z), q, new THREE.Vector3(1.7, 1.6, 1.7)));
  group.add(flameMesh);

  // ---- doors: bars of light across the corridor, in the color of what holds them shut ----
  const doors = world.doors.map((d) => {
    const g = new THREE.Group();
    const hex = SUBJECT_HEX[world.sites[d.site]!.subject];
    const bar = new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 1.6, transparent: true, opacity: 0.85 });
    for (let k = -2; k <= 2; k++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, 3.4, 0.34), bar);
      post.position.set(0, 1.7, k * ((CORRIDOR_HALF * 2 + 1) / 5));
      g.add(post);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, CORRIDOR_HALF * 2 + 2), bar);
    lintel.position.y = 3.5;
    g.add(lintel);
    g.position.set(d.x, FLOOR, d.z);
    if (d.along === "z") g.rotation.y = Math.PI / 2;
    group.add(g);
    return g;
  });

  // ---- the stairs down, in the Warden's hall ----
  const st = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: rgb(p.wall).multiplyScalar(1.3), roughness: 0.9, flatShading: true });
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.2, 0.9), dark);
    pillar.position.set(side * 2.1, 2.1, 0);
    pillar.castShadow = true;
    st.add(pillar);
  }
  const arch = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.45, 6, 14, Math.PI), dark);
  arch.position.y = 4.2;
  const discMat = new THREE.MeshBasicMaterial({ color: 0x3a3f4c, transparent: true, opacity: 0.4, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.95, 24), discMat);
  disc.position.y = 2.5;
  disc.scale.y = 1.35;
  st.add(arch, disc);
  st.position.set(gate.x, FLOOR, gate.z);
  group.add(st);

  // ---- dust in the lantern light ----
  const pts: number[] = [];
  const phase: number[] = [];
  for (let tries = 0; pts.length < 700 * 3 && tries < 20000; tries++) {
    const x = rng.range(-half, half);
    const z = rng.range(-half, half);
    if (!isFloor(Math.round((x + half) / cell), Math.round((z + half) / cell))) continue;
    pts.push(x, FLOOR + rng.range(0.5, 3), z);
    phase.push(rng.range(0, 6.28));
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  dustGeo.setAttribute("phase", new THREE.Float32BufferAttribute(phase, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 } },
    vertexShader: `attribute float phase; uniform float uTime; varying float vOn;
      void main(){ vec3 q = position; q.x += sin(uTime * 0.4 + phase) * 0.8; q.y += sin(uTime * 0.6 + phase * 2.0) * 0.5; q.z += cos(uTime * 0.35 + phase) * 0.8;
        vOn = smoothstep(0.1, 1.0, sin(uTime * 0.9 + phase * 3.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0); gl_PointSize = 1.0; }`,
    fragmentShader: `varying float vOn; void main(){ gl_FragColor = vec4(vec3(1.0, 0.85, 0.55) * (0.1 + vOn * 0.7), 1.0); }`,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  group.add(dust);

  return {
    group, flames, doors, hole,
    setGateOpen(open) {
      discMat.color.setHex(open ? 0x7fe8ff : 0x3a3f4c);
      discMat.opacity = open ? 0.9 : 0.4;
    },
    tick(t) {
      dustMat.uniforms.uTime!.value = t;
      const k = 1.5 + Math.sin(t * 11) * 0.18 + Math.sin(t * 23) * 0.1;
      flameMat.color.copy(rgb(p.flame)).multiplyScalar(k);
      disc.rotation.z = t * 0.6;
      for (const d of doors) d.children.forEach((bar, i) => (bar.scale.x = bar.scale.z = 1 + Math.sin(t * 5 + i) * 0.12));
    },
  };
}
