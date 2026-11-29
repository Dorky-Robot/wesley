"""Rustwater, the workbench: the shot where the film hands the game to the player.

Night in the workshop. Two gears lie meshed on the bench, a wrench across the far end, an oil lamp.
The camera comes in over where his shoulder would be and keeps coming until the bench is the whole
picture. Then the gears are his.

This script makes the place, the camera and its move, and writes them out as one file the game
draws itself (docs/OPENING.md, "How it is made"): the film and the play are then the same meshes,
the same lights and the same camera, so there is no seam to hide.

    blender -b -P art/bench.py -- export out/bench/bench.gltf     the scene, for the game
    blender -b -P art/bench.py -- still 192 out/           one frame from Blender, to compare with

Felix, 2026-11-29: "we can make that opening sequence. in blender so that we can drop right into
the game with similar graphics. so the cut scenes and gameplay is seemless".
"""
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["export", "out/bench/bench.gltf"]
MODE = args[0]
OUT = args[-1]
FPS = 24
FRAMES = 192  # eight seconds: the length of shot 13 on the board
random.seed(11)


def tryset(obj, **kw):
    """Blender renames its settings between versions: set what this one has."""
    for k, v in kw.items():
        try:
            setattr(obj, k, v)
        except Exception:
            pass


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 1, FRAMES
scene.render.fps = FPS
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
tryset(scene.eevee, taa_render_samples=48, use_raytracing=True, use_shadows=True, use_gtao=True)
# the game maps light to the screen with the ACES curve; Filmic is Blender's nearest to it
tryset(scene.view_settings, view_transform="Filmic", look="None")
# Blender's lamps are weaker by pi than the same numbers in the game: this still is exposed to match
tryset(scene.view_settings, exposure=1.9)
world = bpy.data.worlds.new("night")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.010, 0.014, 0.026, 1)
scene.world = world


def material(name, color, rough=0.6, metal=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m


HERE = os.path.dirname(os.path.abspath(__file__))


def painted(name, file, rough=0.8, metal=0.0, relief=0.6, glow=0.0, wide=1536):
    """A surface that wears a painting from art/paint/ (painted by Grok, see make.sh there). The same
    picture also gives it relief: where the paint is lighter the surface stands a little proud, so
    light from the side catches the brush strokes."""
    import numpy as np
    img = bpy.data.images.load(os.path.join(HERE, "paint", file))
    w, h = img.size
    if w > wide:
        img.scale(wide, int(h * wide / w))
        w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    img.pack()
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    if glow:
        nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = glow
    if relief:
        rgb = px.reshape(h, w, 4)[..., :3]
        height = rgb @ np.array((0.3, 0.59, 0.11), np.float32)
        for _ in range(2):  # soften, so the relief follows strokes and not the grain of the picture file
            height = (height + np.roll(height, 1, 0) + np.roll(height, -1, 0) + np.roll(height, 1, 1) + np.roll(height, -1, 1)) / 5
        gy, gx = np.gradient(height)
        nrm = np.dstack((-gx * 6, -gy * 6, np.ones_like(height)))
        nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
        rel = bpy.data.images.new(name + "-relief", w, h, alpha=False)
        rel.pixels.foreach_set(np.dstack((nrm * 0.5 + 0.5, np.ones((h, w), np.float32))).astype(np.float32).ravel())
        rel.colorspace_settings.name = "Non-Color"
        rel.pack()
        rt = nt.nodes.new("ShaderNodeTexImage")
        rt.image = rel
        bump = nt.nodes.new("ShaderNodeNormalMap")
        bump.inputs["Strength"].default_value = relief
        nt.links.new(rt.outputs["Color"], bump.inputs["Color"])
        nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


BENCH_TOP = painted("bench-top", "planks.jpg", rough=0.78, relief=0.9, glow=0.3)
OLD_BOARDS = painted("old-boards", "floor.jpg", rough=0.88, relief=0.7, glow=0.45, wide=1024)
BRASS_PAINT = painted("brass-paint", "brass.jpg", rough=0.5, metal=0.45, relief=0.5, glow=0.22, wide=1024)
# the wall is a painting hung behind the bench, as the back of a stage is. It is lit in the paint, so it
# keeps most of its own light and takes only a little from the room.
BACKDROP = painted("backdrop", "wall.jpg", rough=0.95, relief=0.0, glow=0.55, wide=1792)
STEEL = painted("steel-paint", "steel.jpg", rough=0.6, metal=0.4, relief=0.5, glow=0.25, wide=768)
IRON = STEEL
# the face of a gear: one painted medallion, laid over each gear from above, so every gear is engraved
GEAR_FACE = painted("gear-face", "medallion.jpg", rough=0.40, metal=0.6, relief=1.0, glow=0.55, wide=1024)
MEDALLION = 0.80  # how much of the painting's width a gear covers: its teeth reach the bright outer ring
CHALK = material("chalk", (0.80, 0.79, 0.74), rough=0.95, emit=(0.9, 0.88, 0.8), strength=0.3)
WAX = material("wax", (0.70, 0.62, 0.44), rough=0.6, emit=(0.6, 0.5, 0.3), strength=0.2)

def bevel(obj, width, segments=2):
    m = obj.modifiers.new("bevel", "BEVEL")
    m.width = width
    m.segments = segments
    tryset(m, limit_method="ANGLE", angle_limit=math.radians(40), harden_normals=False)


def finish(obj, mat, name=None, smooth=False):
    if name:
        obj.name = name
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = smooth
    return obj


def box(name, loc, size, mat, turn=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, scale=size, rotation=(0, 0, turn))
    o = finish(bpy.context.object, mat, name)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return o


def cyl(name, loc, radius, depth, mat, sides=32, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(radius=radius, depth=depth, location=loc, vertices=sides)
    return finish(bpy.context.object, mat, name, smooth)


# ---- a gear: clockwork, not a stamped disc ----
# (Felix, 11-29, beside the painting of the boy holding two small glowing gears: "the wrench a gear dont
# look and feel as i imagine".) A rim that carries the teeth, spokes with daylight between them, a
# raised hub, teeth with rounded shoulders, and an engraved face. Two of them still truly mesh.
MODULE = 0.015  # tooth size; two gears mesh only if they share it
# one tooth, from the middle of one gap to the middle of the next: (how far round, how far out)
TOOTH = ((-0.36, 0.0), (-0.29, 0.06), (-0.24, 0.42), (-0.18, 0.86), (-0.11, 1.0), (0.11, 1.0), (0.18, 0.86), (0.24, 0.42), (0.29, 0.06), (0.36, 0.0))


def ring(bm, outer, inner, z0, z1):
    """A band between two outlines of the same number of points, standing from z0 to z1."""
    n = len(outer)
    lo = [(bm.verts.new((x, y, z0)), bm.verts.new((u, v, z0))) for (x, y), (u, v) in zip(outer, inner)]
    hi = [(bm.verts.new((x, y, z1)), bm.verts.new((u, v, z1))) for (x, y), (u, v) in zip(outer, inner)]
    for k in range(n):
        j = (k + 1) % n
        bm.faces.new((hi[k][0], hi[j][0], hi[j][1], hi[k][1]))
        bm.faces.new((lo[j][0], lo[k][0], lo[k][1], lo[j][1]))
        bm.faces.new((lo[k][0], lo[j][0], hi[j][0], hi[k][0]))
        bm.faces.new((lo[j][1], lo[k][1], hi[k][1], hi[j][1]))


def circle(r, n, turn=0.0):
    return [(r * math.cos(turn + 2 * math.pi * k / n), r * math.sin(turn + 2 * math.pi * k / n)) for k in range(n)]


def gear(name, teeth, loc, thick=0.014, mat=None, phase=0.0):
    """A gear lying on the bench, turning about z. Its pitch radius is teeth * MODULE / 2."""
    pitch = teeth * MODULE / 2
    root, tip = pitch - 1.2 * MODULE, pitch + 0.95 * MODULE
    step = 2 * math.pi / teeth
    outline = []
    for k in range(teeth):
        for da, out in TOOTH:
            a = k * step + phase + da * step
            r = root + (tip - root) * out
            outline.append((r * math.cos(a), r * math.sin(a)))
    n = len(outline)
    band = root - 0.75 * MODULE                      # the rim's inner edge
    hub, bore = max(pitch * 0.26, 0.013), max(pitch * 0.09, 0.0055)
    inner = [(band * x / math.hypot(x, y), band * y / math.hypot(x, y)) for x, y in outline]
    bm = bmesh.new()
    h = thick / 2
    ring(bm, outline, inner, -h, h)                  # teeth and rim: the full thickness
    ring(bm, circle(hub, 32), circle(bore, 32), -h, h + thick * 0.45)  # the hub stands proud
    ring(bm, circle(hub * 1.28, 32), circle(hub * 0.96, 32), -h * 0.7, h + thick * 0.12)  # a collar round it
    if band - hub * 1.28 > 0.022:
        # spokes, waisted in the middle, with daylight between them
        count = 5 if teeth < 20 else 6
        for k in range(count):
            a = phase + (k + 0.5) * 2 * math.pi / count
            left, right = [], []
            for t in (0.0, 0.25, 0.5, 0.75, 1.0):
                r = hub * 1.1 + (band * 1.02 - hub * 1.1) * t
                half = (0.30 - 0.36 * t * (1 - t)) * (2 * math.pi / count) * (hub * 1.6 / r + 0.55) * 0.5
                left.append((r * math.cos(a - half), r * math.sin(a - half)))
                right.append((r * math.cos(a + half), r * math.sin(a + half)))
            ring(bm, left, right, -h * 0.62, h * 0.62)
    else:
        ring(bm, circle(band * 1.02, 32), circle(hub * 1.1, 32), -h * 0.6, h * 0.6)  # too small for spokes: a dished web
    # a ring of rivet heads round the hub
    for a, _ in ((2 * math.pi * k / 8 + phase, 0) for k in range(8)):
        cx, cy, rr = hub * 1.12 * math.cos(a), hub * 1.12 * math.sin(a), max(hub * 0.09, 0.0012)
        ring(bm, [(cx + x, cy + y) for x, y in circle(rr, 8)], [(cx + x * 0.05, cy + y * 0.05) for x, y in circle(rr, 8)], h, h + thick * 0.24)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # the engraved face is laid on from above, its middle on the gear's middle
    uv = bm.loops.layers.uv.new("UVMap")
    across = 2 * tip / MEDALLION
    for f in bm.faces:
        for corner in f.loops:
            corner[uv].uv = (corner.vert.co.x / across + 0.5, corner.vert.co.y / across + 0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(mat or GEAR_FACE)
    bevel(obj, 0.0007)
    return obj, pitch, tip


def chalk(parent, radius, angle, thick):
    """One tooth marked with a stroke of chalk, so a turn can be counted by eye."""
    o = box(parent.name + "Mark", (0, 0, 0), (MODULE * 1.6, MODULE * 0.5, 0.0012), CHALK)
    o.parent = parent
    o.location = (radius * math.cos(angle), radius * math.sin(angle), thick / 2 + 0.0008)
    o.rotation_euler = (0, 0, angle)
    return o


# ---- the room ----
TOP = 0.93  # the height of the bench top
bevel(box("Bench", (0, 0, TOP - 0.03), (1.9, 0.86, 0.06), BENCH_TOP), 0.006, 3)
for x in (-0.8, 0.8):
    for y in (-0.33, 0.33):
        box("BenchLeg", (x, y, (TOP - 0.06) / 2), (0.08, 0.08, TOP - 0.06), OLD_BOARDS)
box("Floor", (0, 0, -0.01), (5, 4, 0.02), OLD_BOARDS)
# the wall: one painting, 4.2 m wide, its painted counter level with the bench
bpy.ops.mesh.primitive_plane_add(size=1, location=(0.25, 0.60, TOP + 0.87), rotation=(math.pi / 2, 0, 0))
wall = finish(bpy.context.object, BACKDROP, "Backdrop")
wall.scale = (4.2, 4.2 * 9 / 16, 1)

# ---- what is on the bench ----
T = 0.014
small, small_pitch, small_tip = gear("GearSmall", 8, (-0.12, -0.06, TOP + T / 2))
# the big one is turned half a tooth, so its gap takes the small one's tooth
big, big_pitch, big_tip = gear("GearBig", 24, (-0.12 + small_pitch + 24 * MODULE / 2, -0.06, TOP + T / 2), phase=math.pi / 24)
chalk(small, small_tip - MODULE * 0.9, 0.0, T)
chalk(big, big_tip - MODULE * 0.9, math.pi / 24 + 12 * (2 * math.pi / 24), T)
# a pin through each, so they turn in place
for g in (small, big):
    cyl(g.name + "Pin", (g.location.x, g.location.y, TOP + T / 2 + 0.006), 0.0045, T + 0.016, IRON, sides=16)

# the box the gears came out of
bx, by = -0.74, 0.16
box("BoxFloor", (bx, by, TOP + 0.006), (0.34, 0.24, 0.012), OLD_BOARDS)
for dx, dy, sx, sy in ((0, 0.114, 0.34, 0.012), (0, -0.114, 0.34, 0.012), (0.164, 0, 0.012, 0.24), (-0.164, 0, 0.012, 0.24)):
    box("BoxSide", (bx + dx, by + dy, TOP + 0.04), (sx, sy, 0.08), OLD_BOARDS)
for k, (teeth, dx, dy) in enumerate(((12, -0.07, 0.03), (16, 0.06, -0.02), (10, 0.02, 0.06), (6, -0.09, -0.06))):
    g, _, _ = gear(f"Spare{k}", teeth, (bx + dx, by + dy, TOP + 0.022 + k * 0.007), phase=random.random())
    g.rotation_euler = (random.uniform(-0.12, 0.12), random.uniform(-0.12, 0.12), 0)

# the wrench, across the far end of the bench: it is what lifts. An old combination spanner: an open
# jaw at one end, a ring at the other, a handle that swells toward the jaw and carries a raised rib.
def arc(r, a0, a1, n, cx=0.0, cy=0.0):
    return [(cx + r * math.cos(a0 + (a1 - a0) * k / (n - 1)), cy + r * math.sin(a0 + (a1 - a0) * k / (n - 1))) for k in range(n)]


def strip(bm, left, right, z0, z1):
    """A bar between two edges of the same number of points (not closed into a loop)."""
    lo = [(bm.verts.new((x, y, z0)), bm.verts.new((u, v, z0))) for (x, y), (u, v) in zip(left, right)]
    hi = [(bm.verts.new((x, y, z1)), bm.verts.new((u, v, z1))) for (x, y), (u, v) in zip(left, right)]
    for k in range(len(left) - 1):
        j = k + 1
        bm.faces.new((hi[k][0], hi[j][0], hi[j][1], hi[k][1]))
        bm.faces.new((lo[j][0], lo[k][0], lo[k][1], lo[j][1]))
        bm.faces.new((lo[k][0], lo[j][0], hi[j][0], hi[k][0]))
        bm.faces.new((lo[j][1], lo[k][1], hi[k][1], hi[j][1]))
    for k in (0, len(left) - 1):
        bm.faces.new((lo[k][0], lo[k][1], hi[k][1], hi[k][0]))


bm = bmesh.new()
xs = [-0.135 + 0.26 * k / 8 for k in range(9)]
half = [0.0085 + 0.0045 * (k / 8) ** 1.5 for k in range(9)]           # the handle swells toward the jaw
strip(bm, [(x, w) for x, w in zip(xs, half)], [(x, -w) for x, w in zip(xs, half)], -0.0032, 0.0032)
strip(bm, [(x, w * 0.36) for x, w in zip(xs[1:-1], half[1:-1])], [(x, -w * 0.36) for x, w in zip(xs[1:-1], half[1:-1])], -0.0046, 0.0046)  # the rib
gap = math.radians(34)
strip(bm, arc(0.033, gap, 2 * math.pi - gap, 28, 0.150, 0), arc(0.0145, gap, 2 * math.pi - gap, 28, 0.150, 0), -0.0045, 0.0045)  # the jaw
ring(bm, [(x - 0.158, y) for x, y in circle(0.027, 28)], [(x - 0.158, y) for x, y in circle(0.0135, 28)], -0.0055, 0.0055)  # the ring end
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
uv = bm.loops.layers.uv.new("UVMap")
for f in bm.faces:
    for corner in f.loops:
        corner[uv].uv = (corner.vert.co.x / 0.4 + 0.5, corner.vert.co.y / 0.4 + 0.5)
mesh = bpy.data.meshes.new("Wrench")
bm.to_mesh(mesh)
bm.free()
wrench = bpy.data.objects.new("Wrench", mesh)
wrench.location = (-0.16, 0.17, TOP + 0.0058)
wrench.rotation_euler = (0, 0, math.radians(11))
bpy.context.collection.objects.link(wrench)
mesh.materials.append(STEEL)
bevel(wrench, 0.0012, 3)

# nuts and a stick of chalk
for k in range(7):
    cyl("Nut", (random.uniform(-0.75, 0.2), random.uniform(-0.3, -0.16), TOP + 0.006), 0.013, 0.012, IRON, sides=6, smooth=False).rotation_euler = (0, 0, random.random())
box("ChalkStick", (0.16, -0.27, TOP + 0.008), (0.075, 0.014, 0.014), CHALK, turn=0.5)

# the lamp under a glass dome, back right: the warm light is on the bench with the gears, as in the painting
GLASS = material("dome-glass", (0.06, 0.12, 0.12), rough=0.05)
GLASS.blend_method = "BLEND"
GLASS.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.22
EMBER = material("ember", (1.0, 0.70, 0.30), rough=0.5, emit=(1.0, 0.58, 0.20), strength=5.0)
dx, dy = 0.50, 0.20
cyl("DomeBase", (dx, dy, TOP + 0.012), 0.082, 0.024, GEAR_FACE)
cyl("DomeGlassWall", (dx, dy, TOP + 0.085), 0.070, 0.122, GLASS, sides=32)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.070, location=(dx, dy, TOP + 0.146), segments=32, ring_count=16)
finish(bpy.context.object, GLASS, "DomeGlassTop", smooth=True)
cyl("DomeKnob", (dx, dy, TOP + 0.224), 0.011, 0.018, GEAR_FACE, sides=16)
cyl("DomeCandle", (dx, dy, TOP + 0.045), 0.016, 0.042, WAX, sides=16)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.010, location=(dx, dy, TOP + 0.082), segments=12, ring_count=8)
finish(bpy.context.object, EMBER, "DomeFlame", smooth=True).scale = (1, 1, 2.0)
# a few small gears and a pot of tools strewn about, for the feel of a bench somebody works at
for k, (teeth, x, y) in enumerate(((6, 0.30, -0.24), (9, -0.47, -0.20), (7, 0.62, -0.10), (10, -0.58, 0.02))):
    g, _, _ = gear(f"Strewn{k}", teeth, (x, y, TOP + 0.005), thick=0.008, phase=random.random())
    g.scale = (0.55, 0.55, 0.9)
cyl("ToolPot", (-0.52, 0.27, TOP + 0.05), 0.04, 0.10, STEEL, sides=20)
for k in range(5):
    stick = cyl("ToolStick", (-0.52 + random.uniform(-0.02, 0.02), 0.27 + random.uniform(-0.02, 0.02), TOP + 0.13), 0.004, 0.16, random.choice((BENCH_TOP, STEEL)), sides=8)
    stick.rotation_euler = (random.uniform(-0.25, 0.25), random.uniform(-0.25, 0.25), 0)

# ---- light ----
def light(name, kind, loc, color, power, shadow=True, **kw):
    data = bpy.data.lights.new(name, kind)
    data.color = color
    data.energy = power
    tryset(data, use_shadow=shadow, shadow_soft_size=0.03, **kw)
    o = bpy.data.objects.new(name, data)
    o.location = loc
    bpy.context.collection.objects.link(o)
    return o


# the lantern is in the painting, up by the window; its light is hung just in front of it
light("LampLight", "POINT", (-0.95, 0.34, TOP + 0.95), (1.0, 0.60, 0.28), 60.0)
# the flame under the dome: low and close, so it rakes across the gears and picks out every edge
light("DomeLight", "POINT", (dx, dy, TOP + 0.14), (1.0, 0.56, 0.22), 6.0)
# the night through the window: cold, weak, from the left and behind
moon = light("WindowLight", "SPOT", (-0.80, 0.48, TOP + 0.78), (0.22, 0.72, 0.85), 22.0, spot_size=math.radians(120), spot_blend=0.7)
moon.rotation_euler = (Vector((0.55, -0.55, -0.6))).to_track_quat("-Z", "Y").to_euler()
# a little fill from where he sits, so the near side of the gears is not black
light("Fill", "POINT", (0.3, -0.9, 1.5), (0.9, 0.75, 0.6), 2.0, shadow=False)

# ---- the camera and its one move ----
cam_data = bpy.data.cameras.new("Cam")
cam_data.lens = 32
cam_data.sensor_width = 36
cam_data.clip_start, cam_data.clip_end = 0.05, 30
cam = bpy.data.objects.new("Cam", cam_data)
bpy.context.collection.objects.link(cam)
scene.camera = cam
cam.rotation_mode = "QUATERNION"
mid = Vector(((small.location.x + big.location.x) / 2 + 0.02, 0.0, TOP))
FROM, FROM_AT = Vector((-0.62, -1.18, 1.52)), Vector((0.02, 0.05, TOP + 0.03))  # over where his shoulder would be
TO, TO_AT = mid + Vector((0.03, -0.50, 0.60)), mid + Vector((0.03, 0.02, 0.0))   # the bench is the whole picture, seen at a slant
for f in range(1, FRAMES + 1):
    t = (f - 1) / (FRAMES - 1)
    e = t * t * t * (t * (t * 6 - 15) + 10)  # eases out of the start and into the end, with no jolt at either
    pos = FROM.lerp(TO, e)
    at = FROM_AT.lerp(TO_AT, e)
    cam.location = pos
    cam.rotation_quaternion = (at - pos).to_track_quat("-Z", "Y")
    cam.keyframe_insert("location", frame=f)
    cam.keyframe_insert("rotation_quaternion", frame=f)

# ---- out ----
if MODE == "still":
    scene.frame_set(int(args[1]))
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = f"{OUT}/still-{int(args[1]):03d}.png"
    bpy.ops.render.render(write_still=True)
else:
    scene.frame_set(1)
    want = dict(filepath=OUT, export_format="GLTF_SEPARATE", export_cameras=True, export_lights=True, export_animations=True,
                export_apply=True, export_yup=True, export_frame_range=True, export_force_sampling=True,
                export_import_convert_lighting_mode="COMPAT", export_image_format="JPEG", export_image_quality=88)
    try:
        bpy.ops.export_scene.gltf(**want)
    except TypeError as err:  # a setting this Blender no longer has: say which, and write the file without the extras
        print("export: retrying with fewer settings:", err)
        bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLTF_SEPARATE", export_cameras=True, export_lights=True, export_animations=True)
    print("wrote", OUT)
