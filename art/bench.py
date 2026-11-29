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


# ---- a gear: real teeth, so two of them can be seen to mesh ----
MODULE = 0.015  # tooth size; two gears mesh only if they share it


def gear(name, teeth, loc, thick=0.022, mat=None, phase=0.0, hole=0.34):
    """A flat gear lying on the bench, turning about z. Its pitch radius is teeth * MODULE / 2."""
    pitch = teeth * MODULE / 2
    root, tip = pitch - 1.2 * MODULE, pitch + 0.95 * MODULE
    inner = max(pitch * hole, 0.012)
    step = 2 * math.pi / teeth
    outline = []
    for k in range(teeth):
        a = k * step + phase
        # root, up the flank, across the tip, down the flank: a tooth is a little under half the pitch wide
        for da, r in ((-0.27, root), (-0.19, tip), (0.19, tip), (0.27, root)):
            outline.append((a + da * step, r))
    bm = bmesh.new()
    n = len(outline)
    rings = []
    for z in (-thick / 2, thick / 2):
        outer = [bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a, r in outline]
        inn = [bm.verts.new((inner * math.cos(a), inner * math.sin(a), z)) for a, _ in outline]
        rings.append((outer, inn))
    (o0, i0), (o1, i1) = rings
    for k in range(n):
        j = (k + 1) % n
        bm.faces.new((o1[k], o1[j], i1[j], i1[k]))  # top
        bm.faces.new((o0[j], o0[k], i0[k], i0[j]))  # bottom
        bm.faces.new((o0[k], o0[j], o1[j], o1[k]))  # teeth
        bm.faces.new((i0[j], i0[k], i1[k], i1[j]))  # bore
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # the brass is painted on from above; each gear takes its own patch of the painting
    uv = bm.loops.layers.uv.new("UVMap")
    ox, oy = random.uniform(0.3, 0.7), random.uniform(0.3, 0.7)
    for f in bm.faces:
        for corner in f.loops:
            corner[uv].uv = (corner.vert.co.x / 0.5 + ox, corner.vert.co.y / 0.5 + oy)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(mat or BRASS_PAINT)
    bevel(obj, 0.0012)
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
T = 0.022
small, small_pitch, small_tip = gear("GearSmall", 8, (-0.12, -0.06, TOP + T / 2))
# the big one is turned half a tooth, so its gap takes the small one's tooth
big, big_pitch, big_tip = gear("GearBig", 24, (-0.12 + small_pitch + 24 * MODULE / 2, -0.06, TOP + T / 2), phase=math.pi / 24)
chalk(small, small_tip - MODULE * 0.85, 0.0, T)
chalk(big, big_tip - MODULE * 0.85, math.pi / 24 + 12 * (2 * math.pi / 24), T)
# a pin through each, so they turn in place
for g in (small, big):
    cyl(g.name + "Pin", (g.location.x, g.location.y, TOP + T / 2 + 0.004), 0.008, T + 0.012, IRON, sides=16)

# the box the gears came out of
bx, by = 0.52, 0.12
box("BoxFloor", (bx, by, TOP + 0.006), (0.34, 0.24, 0.012), OLD_BOARDS)
for dx, dy, sx, sy in ((0, 0.114, 0.34, 0.012), (0, -0.114, 0.34, 0.012), (0.164, 0, 0.012, 0.24), (-0.164, 0, 0.012, 0.24)):
    box("BoxSide", (bx + dx, by + dy, TOP + 0.04), (sx, sy, 0.08), OLD_BOARDS)
for k, (teeth, dx, dy) in enumerate(((12, -0.07, 0.03), (16, 0.06, -0.02), (10, 0.02, 0.06), (6, -0.09, -0.06))):
    g, _, _ = gear(f"Spare{k}", teeth, (bx + dx, by + dy, TOP + 0.022 + k * 0.007), phase=random.random())
    g.rotation_euler = (random.uniform(-0.12, 0.12), random.uniform(-0.12, 0.12), 0)

# the wrench, across the far end of the bench: it is what lifts
wrench = bpy.data.objects.new("Wrench", None)
wrench.location = (-0.30, 0.20, TOP + 0.008)
wrench.rotation_euler = (0, 0, math.radians(14))
bpy.context.collection.objects.link(wrench)
for name, loc, size in (("WrenchHandle", (0, 0, 0), (0.30, 0.030, 0.011)), ("WrenchJawA", (0.185, 0.026, 0), (0.075, 0.020, 0.013)),
                        ("WrenchJawB", (0.185, -0.026, 0), (0.075, 0.020, 0.013)), ("WrenchNeck", (0.150, 0, 0), (0.035, 0.068, 0.013))):
    part = box(name, (0, 0, 0), size, STEEL)
    part.parent = wrench
    part.location = loc
bpy.ops.mesh.primitive_torus_add(major_radius=0.026, minor_radius=0.008, location=(0, 0, 0), major_segments=24, minor_segments=10)
ring = finish(bpy.context.object, STEEL, "WrenchRing", smooth=True)
ring.parent = wrench
ring.location = (-0.168, 0, 0)

# nuts, a stick of chalk, a candle stub
for k in range(7):
    cyl("Nut", (random.uniform(-0.75, 0.2), random.uniform(-0.3, -0.16), TOP + 0.006), 0.013, 0.012, IRON, sides=6, smooth=False).rotation_euler = (0, 0, random.random())
box("ChalkStick", (0.16, -0.27, TOP + 0.008), (0.075, 0.014, 0.014), CHALK, turn=0.5)
cyl("Candle", (0.30, -0.22, TOP + 0.022), 0.021, 0.044, WAX, sides=20)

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
light("LampLight", "POINT", (-0.95, 0.34, TOP + 0.95), (1.0, 0.60, 0.28), 150.0)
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
TO, TO_AT = mid + Vector((0.0, -0.36, 1.02)), mid + Vector((0.0, 0.03, 0.0))   # the bench is the whole picture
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
