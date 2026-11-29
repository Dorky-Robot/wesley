import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Rng } from "../../shared/rng";
import { type WorldDef, CORRIDOR_HALF, FLOOR } from "../../shared/world";
import { SUBJECT_HEX } from "../game/sites";
import { grit, pixelTexture, reliefTexture, rgb } from "./gfx";

// One level of the Deep, drawn from its definition: flagstone floors, walls
// that stand tall on the far side of every room and low on the near side (so
// the camera always sees in), pillars, fires, clutter, the doors the
// mechanisms hold shut, the camp fire and the stairs down. All built in
// code; there are no model files.

export interface Level {
  group: THREE.Group;
  /** where fires burn: the renderer lights the nearest few */
  flames: Array<{ x: number; z: number; y?: number }>;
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

export function buildLevel(world: WorldDef, px: { value: number } = { value: 800 }): Level {
  const group = new THREE.Group();
  const { res, cell, size, heights, palette: p } = world;
  const half = size / 2;
  const isFloor = (i: number, j: number) => i >= 0 && j >= 0 && i < res && j < res && heights[j * res + i]! > 0;
  const rng = new Rng(world.seed + world.realm * 31 + 5);

  // ---- floor: one mesh of flagstones, tinted room by room ----
  // Flagstones, each a little its own shade, with the mortar sunk between them. The second drawing is
  // the same stones as heights, from which the light is told where their edges are.
  const stones = (g: CanvasRenderingContext2D, n: number, paint: (i: number, j: number, inset: number) => string | null) => {
    const t = n / 4;
    let r = 11;
    const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      // not quite a grid: every stone is a touch off square
      const ox = (rnd() - 0.5) * t * 0.06;
      const oy = (rnd() - 0.5) * t * 0.06;
      for (let inset = 0; inset < 5; inset++) {
        const fill = paint(i, j, inset);
        if (!fill) continue;
        const m = t * (0.035 + inset * 0.018);
        g.fillStyle = fill;
        g.beginPath();
        g.roundRect(i * t + m + ox, j * t + m + oy, t - m * 2, t - m * 2, t * 0.07);
        g.fill();
      }
    }
  };
  const flag = pixelTexture(512, (g, n) => {
    g.fillStyle = "#5f5f5f";
    g.fillRect(0, 0, n, n);
    const shades = ["#b9b9b9", "#a6a6a6", "#9b9b9b", "#b1b1b1", "#a0a0a0"];
    stones(g, n, (i, j, inset) => (inset === 0 ? shades[(i * 3 + j * 5 + ((i * j) % 3)) % 5]! : null));
    // wear: a few darker scuffs and lighter chips
    let r = 5;
    const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    for (let k = 0; k < 260; k++) {
      g.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.05)";
      g.beginPath();
      g.ellipse(rnd() * n, rnd() * n, 2 + rnd() * 9, 1 + rnd() * 4, rnd() * 3, 0, 7);
      g.fill();
    }
    grit(g, n, 0.07, 3);
  });
  const flagRelief = reliefTexture(512, (g, n) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, n, n);
    stones(g, n, (_i, _j, inset) => ["#555", "#9a9a9a", "#cfcfcf", "#e6e6e6", "#f2f2f2"][inset]!);
    grit(g, n, 0.05, 9);
  }, 2.4);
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
      // a darker band of stone runs around the foot of every room's walls, and frames it
      for (const r of world.rooms) {
        const dx = Math.abs(x - r.x);
        const dz = Math.abs(z - r.z);
        if (dx <= r.half && dz <= r.half && (dx > r.half - 1.3 || dz > r.half - 1.3)) c.multiplyScalar(0.62);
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
  // worn smooth by feet: it takes a shine from every flame, and the relief breaks the shine up at each stone's edge
  const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ map: flag, normalMap: flagRelief, normalScale: new THREE.Vector2(0.9, 0.9), vertexColors: true, roughness: 0.5, metalness: 0.05 }));
  floor.receiveShadow = true;
  group.add(floor);

  // ---- walls: tall where they stand behind the floor, low where they would hide it ----
  // courses of brick, half a brick out of step from one course to the next, and the same again as heights
  const bricks = (g: CanvasRenderingContext2D, n: number, fill: (i: number, j: number, inset: number) => string | null) => {
    const bw = n / 2;
    const bh = n / 4;
    for (let j = 0; j < 4; j++) for (let i = -1; i < 2; i++) for (let inset = 0; inset < 4; inset++) {
      const c = fill(i + 1, j, inset);
      if (!c) continue;
      const m = n * (0.012 + inset * 0.012);
      g.fillStyle = c;
      g.beginPath();
      g.roundRect(i * bw + (j % 2 ? bw / 2 : 0) + m, j * bh + m, bw - m * 2, bh - m * 2, n * 0.012);
      g.fill();
    }
  };
  const brick = pixelTexture(256, (g, n) => {
    g.fillStyle = "#5a5a5a";
    g.fillRect(0, 0, n, n);
    // (a brick that runs off one edge of the picture comes back on the other: both halves are the same brick, and one color)
    bricks(g, n, (i, j, inset) => (inset === 0 ? ["#a8a8a8", "#9a9a9a", "#a1a1a1"][((i % 2) + j * 2) % 3]! : null));
    grit(g, n, 0.1, 9);
  });
  const brickRelief = reliefTexture(256, (g, n) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, n, n);
    bricks(g, n, (_i, _j, inset) => ["#666", "#aaa", "#ddd", "#f0f0f0"][inset]!);
    grit(g, n, 0.06, 4);
  }, 2.2);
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
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(cell, 1, cell), see(new THREE.MeshStandardMaterial({ map: brick, normalMap: brickRelief, normalScale: new THREE.Vector2(0.8, 0.8), color: rgb(p.wall), roughness: 0.85 })), wallCells.length);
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
      // round columns with a ring of bronze: they were eight-sided, which read as blocks
      paint(at(new THREE.CylinderGeometry(1.25, 1.35, 0.5, 28), 0, 0.25, 0), stone),
      paint(at(new THREE.CylinderGeometry(0.85, 0.95, 3.6, 28), 0, 2.3, 0), stone),
      paint(at(new THREE.CylinderGeometry(1.2, 0.9, 0.45, 28), 0, 4.3, 0), stone),
      paint(at(new THREE.TorusGeometry(0.93, 0.07, 8, 32).rotateX(Math.PI / 2), 0, 3.3, 0), trim),
    ]),
    brazier: mergeGeometries([
      paint(at(new THREE.CylinderGeometry(0.18, 0.32, 1.3, 16), 0, 0.65, 0), new THREE.Color(0.14, 0.13, 0.16)),
      paint(at(new THREE.CylinderGeometry(0.62, 0.3, 0.42, 24), 0, 1.5, 0), new THREE.Color(0.2, 0.18, 0.2)),
    ]),
    crate: paint(at(new THREE.BoxGeometry(1.2, 1.2, 1.2), 0, 0.6, 0), wood),
    urn: mergeGeometries([
      paint(at(new THREE.CylinderGeometry(0.5, 0.32, 0.9, 20), 0, 0.45, 0), new THREE.Color(0.5, 0.36, 0.26)),
      paint(at(new THREE.CylinderGeometry(0.28, 0.5, 0.3, 20), 0, 1.05, 0), new THREE.Color(0.5, 0.36, 0.26)),
    ]),
  };
  const propMat = see(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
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
  // ---- what hangs and stands along the tall walls: shelves of books, banners, torches ----
  // (Felix, 2026-11-28: "i feel like the grpahics can be much nicer". The rooms were bare floor between
  // four pillars. This is the library the Atlas came from: every room's far walls are dressed, and the
  // torches on them are real fires, so the walls catch light.)
  const dress: THREE.BufferGeometry[] = [];
  const spines = [0x8a2f2f, 0x2f5d8a, 0x3f7a4a, 0xa8842e, 0x6a3f86, 0x8a5a2f, 0x2f7a7a, 0x9a9a8a].map((h) => new THREE.Color(h));
  const shelfWood = new THREE.Color(0.2, 0.13, 0.08);
  const iron = new THREE.Color(0.13, 0.12, 0.15);
  const gold = new THREE.Color(0.85, 0.62, 0.22);
  /** put a piece against a wall: `turn` is which way it faces (0 = south, into the room from its north wall) */
  const against = (g: THREE.BufferGeometry, x: number, z: number, turn: number) => dress.push(g.rotateY(turn).translate(x, FLOOR, z));
  const bookshelf = (x: number, z: number, turn: number) => {
    const parts = [paint(at(new THREE.BoxGeometry(2.7, 3.0, 0.55), 0, 1.5, 0), shelfWood)];
    for (let row = 0; row < 3; row++) {
      let bx = -1.15;
      while (bx < 1.05) {
        const bw = rng.range(0.16, 0.3);
        const bh = rng.range(0.52, 0.8);
        // now and then a gap, or a book lying flat: a shelf somebody uses
        if (rng.chance(0.12)) {
          bx += bw + 0.1;
          continue;
        }
        parts.push(paint(at(new THREE.BoxGeometry(bw, bh, 0.34), bx + bw / 2, 0.22 + row * 0.95 + bh / 2, 0.16), rng.pick(spines).clone().multiplyScalar(rng.range(0.8, 1.15))));
        bx += bw + 0.03;
      }
      parts.push(paint(at(new THREE.BoxGeometry(2.6, 0.08, 0.5), 0, 0.16 + row * 0.95, 0.06), shelfWood.clone().multiplyScalar(1.5)));
    }
    against(mergeGeometries(parts), x, z, turn);
  };
  const banner = (x: number, z: number, turn: number, cloth: THREE.Color) => {
    against(mergeGeometries([
      paint(at(new THREE.BoxGeometry(1.9, 0.12, 0.12), 0, 3.5, 0.12), gold),
      paint(at(new THREE.BoxGeometry(1.5, 2.3, 0.06), 0, 2.3, 0.1), cloth),
      paint(at(new THREE.BoxGeometry(1.5, 0.16, 0.07), 0, 3.2, 0.11), gold),
      // the page at its heart, and a tail cut to a point
      paint(at(new THREE.BoxGeometry(0.62, 0.78, 0.07), 0, 2.45, 0.12), new THREE.Color(0.93, 0.88, 0.74)),
      paint(at(new THREE.ConeGeometry(0.75, 0.6, 3, 1).rotateX(Math.PI).scale(1, 1, 0.06), 0, 0.86, 0.1), cloth),
    ]), x, z, turn);
  };
  const torch = (x: number, z: number, turn: number) => {
    against(mergeGeometries([
      paint(at(new THREE.BoxGeometry(0.16, 0.5, 0.5), 0, 2.35, 0.25), iron),
      paint(at(new THREE.CylinderGeometry(0.2, 0.1, 0.34, 6), 0, 2.62, 0.48), iron),
    ]), x, z, turn);
    // its fire stands a little off the wall, and is one of the fires the renderer lights
    flames.push({ x: x + Math.sin(turn) * 0.48, z: z + Math.cos(turn) * 0.48, y: FLOOR + 3.15 });
  };
  for (const r of world.rooms) {
    const cloth = new THREE.Color(r.kind === "warden" ? 0x5a2f86 : r.kind === "camp" ? 0xa8742e : r.site >= 0 ? SUBJECT_HEX[world.sites[r.site]!.subject] : 0x3a4a7a).multiplyScalar(0.75);
    const edge = r.half + cell / 2;
    // only the two walls the camera looks at; the doorways in their middles are left clear
    for (const wall of ["north", "west"] as const) {
      const place = (along: number): [number, number, number] => (wall === "north" ? [r.x + along, r.z - edge, 0] : [r.x - edge, r.z + along, Math.PI / 2]);
      // a piece goes up only where there is wall to hang it on: not across an opening, not past the wall's end
      const wallAt = (along: number) => {
        const [wx, wz] = place(along);
        return Math.abs(along) < r.half - 1.5 && !isFloor(Math.round((wx + half) / cell), Math.round((wz + half) / cell));
      };
      for (const side of [-1, 1]) {
        if (wallAt(side * 10.2)) bookshelf(...place(side * 10.2));
        if (wallAt(side * 6.6)) banner(...place(side * 6.6), cloth);
        if (wallAt(side * 13.4)) torch(...place(side * 13.4));
      }
    }
  }
  // a runner of carpet through every doorway on the road: where the way on is, underfoot
  for (const d of world.doors) {
    const along = d.along === "x";
    const strip = (w: number, y: number, color: THREE.Color) => dress.push(paint(new THREE.BoxGeometry(along ? 20 : w, 0.04, along ? w : 20), color).translate(d.x, FLOOR + y, d.z));
    strip(2.6, 0.02, new THREE.Color(0.42, 0.1, 0.12));
    strip(2.9, 0.012, gold.clone().multiplyScalar(0.7));
  }
  if (dress.length) {
    const dressing = new THREE.Mesh(mergeGeometries(dress), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
    dressing.castShadow = true;
    dressing.receiveShadow = true;
    group.add(dressing);
  }

  // the fires themselves: bright, unlit, flickering together
  const flameMat = new THREE.MeshBasicMaterial({ color: rgb(p.flame).multiplyScalar(1.6) });
  // a flame is a teardrop: round below, drawn up to a point (it was a plain cone)
  const drop = new THREE.LatheGeometry([0, 0.1, 0.22, 0.34, 0.4, 0.36, 0.25, 0.13, 0.05, 0].map((r, i) => new THREE.Vector2(r, -0.45 + i * 0.12)), 18);
  const flameMesh = new THREE.InstancedMesh(drop, flameMat, flames.length + 1);
  flames.forEach((f, n) => flameMesh.setMatrixAt(n, m4.compose(new THREE.Vector3(f.x, f.y ?? FLOOR + 2.1, f.z), q, f.y ? new THREE.Vector3(0.7, 0.75, 0.7) : new THREE.Vector3(1, 1, 1))));
  // embers: a few sparks climbing off every fire, one pixel each
  const emberAt: number[] = [];
  const emberPhase: number[] = [];
  for (const f of [...flames, { x: world.spawn.x, z: world.spawn.z, y: FLOOR + 1.2 }]) {
    for (let k = 0; k < 6; k++) {
      emberAt.push(f.x, (f.y ?? FLOOR + 2.1) + 0.3, f.z);
      emberPhase.push(rng.range(0, 1));
    }
  }
  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute("position", new THREE.Float32BufferAttribute(emberAt, 3));
  emberGeo.setAttribute("phase", new THREE.Float32BufferAttribute(emberPhase, 1));
  const emberMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uColor: { value: rgb(p.flame) }, uPx: px },
    vertexShader: `attribute float phase; uniform float uTime; uniform float uPx; varying float vLife;
      void main(){ float life = fract(uTime * (0.35 + phase * 0.3) + phase * 7.0); vLife = life; vec3 q = position;
        q.y += life * 2.4; q.x += sin(life * 9.0 + phase * 40.0) * 0.35 * life; q.z += cos(life * 7.0 + phase * 31.0) * 0.35 * life;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0); gl_PointSize = max(1.5, uPx / 300.0); }`,
    fragmentShader: `uniform vec3 uColor; varying float vLife; void main(){ gl_FragColor = vec4(uColor * 2.2 * (1.0 - vLife) * (1.0 - vLife), 1.0); }`,
  });
  const embers = new THREE.Points(emberGeo, emberMat);
  embers.frustumCulled = false;
  group.add(embers);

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
  const dark = new THREE.MeshStandardMaterial({ color: rgb(p.wall).multiplyScalar(1.3), roughness: 0.85 });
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
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uPx: px },
    vertexShader: `attribute float phase; uniform float uTime; uniform float uPx; varying float vOn;
      void main(){ vec3 q = position; q.x += sin(uTime * 0.4 + phase) * 0.8; q.y += sin(uTime * 0.6 + phase * 2.0) * 0.5; q.z += cos(uTime * 0.35 + phase) * 0.8;
        vOn = smoothstep(0.1, 1.0, sin(uTime * 0.9 + phase * 3.0));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0); gl_PointSize = max(1.5, uPx / 300.0); }`,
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
      emberMat.uniforms.uTime!.value = t;
      const k = 1.5 + Math.sin(t * 11) * 0.18 + Math.sin(t * 23) * 0.1;
      flameMat.color.copy(rgb(p.flame)).multiplyScalar(k);
      disc.rotation.z = t * 0.6;
      for (const d of doors) d.children.forEach((bar, i) => (bar.scale.x = bar.scale.z = 1 + Math.sin(t * 5 + i) * 0.12));
    },
  };
}
