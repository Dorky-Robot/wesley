"""The opening of The Lost Atlas, built and filmed in Blender with no hand-made files.

A vaulted library at night. On a pedestal the Atlas lies open, glowing. Then the Hush rises out of the
floor: a gray fog. The pages tear loose and are carried off, the candle light drains to gray, and the
book goes dark. Ten seconds; Bento tells it over the top, in the game.

    blender -b -P art/opening.py -- still 120 out/    one frame, to look at
    blender -b -P art/opening.py -- anim out/         every frame, as PNGs (art/render.sh makes the film)

Felix, 2026-11-28: "Can you use mac2024 to use blender to generate higher quality graphics and cut
scenes". Everything is made by this script, so the film can be made again, or changed, by running it.
"""
import math
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["still", "120", "out/"]
MODE = args[0]
OUT = args[-1]
FRAMES = 240
random.seed(7)


def tryset(obj, **kw):
    """Blender renames its settings between versions: set what this one has."""
    for k, v in kw.items():
        try:
            setattr(obj, k, v)
        except Exception:
            pass


# ---- an empty scene ----
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 1, FRAMES
scene.render.fps = 24
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.render.resolution_percentage = 50 if MODE == "still" else 100
scene.render.film_transparent = False
tryset(scene.eevee, taa_render_samples=48 if MODE == "anim" else 24, use_raytracing=True, use_shadows=True,
       volumetric_tile_size="4", volumetric_samples=96, use_volumetric_shadows=True, volumetric_end=60.0,
       use_gtao=True, use_bloom=True, bloom_intensity=0.08, bloom_radius=6.0)
tryset(scene.view_settings, view_transform="AgX", look="AgX - Medium High Contrast")
tryset(scene.view_settings, exposure=-1.1)
world = bpy.data.worlds.new("night")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.004, 0.006, 0.014, 1)
scene.world = world


# ---- materials ----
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


def boxes(name, items, mat):
    """Many boxes as one object: (x, y, z, sx, sy, sz, turn about z)."""
    bm = bmesh.new()
    for x, y, z, sx, sy, sz, turn in items:
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Diagonal((sx, sy, sz, 1))
        bmesh.ops.create_cube(bm, size=1, matrix=m)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    scene.collection.objects.link(obj)
    return obj


stone = material("stone", (0.045, 0.045, 0.06), rough=0.8)
wood = material("wood", (0.11, 0.06, 0.03), rough=0.55)
gold = material("gold", (0.9, 0.6, 0.18), rough=0.3, metal=1.0)

# the floor: polished flagstones, so every flame is doubled in it
floor = bpy.data.materials.new("floor")
floor.use_nodes = True
nt = floor.node_tree
bsdf = nt.nodes["Principled BSDF"]
bsdf.inputs["Roughness"].default_value = 0.22
check = nt.nodes.new("ShaderNodeTexChecker")
check.inputs["Scale"].default_value = 28
check.inputs["Color1"].default_value = (0.05, 0.05, 0.065, 1)
check.inputs["Color2"].default_value = (0.022, 0.024, 0.034, 1)
nt.links.new(check.outputs["Color"], bsdf.inputs["Base Color"])
bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, 0))
bpy.context.object.data.materials.append(floor)

# ---- the hall: two walls of books, a row of columns before each, a tall window at the far end ----
shelves, ledges = [], []
spines = [[] for _ in range(7)]
for side in (-1, 1):
    x = side * 6.2
    shelves.append((x + side * 0.45, -4, 3.4, 0.5, 30, 6.8, 0))
    for row in range(7):
        ledges.append((x, -4, 0.35 + row * 0.9, 0.5, 30, 0.06, 0))
        y = -18.6
        while y < 10.6:
            w = random.uniform(0.07, 0.16)
            h = random.uniform(0.5, 0.78)
            if random.random() > 0.07:
                spines[random.randrange(7)].append((x - side * 0.02, y + w / 2, 0.38 + row * 0.9 + h / 2, 0.36, w, h, 0))
            y += w + 0.012
boxes("shelves", shelves, wood)
boxes("ledges", ledges, material("ledge", (0.2, 0.12, 0.06), rough=0.5))
for i, hue in enumerate([(0.42, 0.07, 0.06), (0.08, 0.18, 0.4), (0.1, 0.3, 0.14), (0.5, 0.36, 0.08), (0.28, 0.12, 0.4), (0.4, 0.2, 0.08), (0.36, 0.36, 0.32)]):
    if spines[i]:
        boxes(f"books{i}", spines[i], material(f"book{i}", hue, rough=0.5))
for side in (-1, 1):
    for y in range(-16, 11, 4):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.42, depth=7.2, location=(side * 4.3, y, 3.6), vertices=24)
        bpy.context.object.data.materials.append(stone)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(side * 4.3, y, 0.2), scale=(1.15, 1.15, 0.4))
        bpy.context.object.data.materials.append(stone)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(side * 4.3, y, 7.0), scale=(1.3, 1.3, 0.4))
        bpy.context.object.data.materials.append(stone)
boxes("vault", [(0, -4, 7.5, 14, 32, 0.5, 0), (0, 11.4, 3.7, 14, 0.5, 7.6, 0)], stone)
moon = material("moon", (0.5, 0.6, 0.9), emit=(0.35, 0.5, 1.0), strength=3.0)
bpy.ops.mesh.primitive_cylinder_add(radius=2.1, depth=0.1, location=(0, 11.1, 4.6), rotation=(math.pi / 2, 0, 0), vertices=48)
bpy.context.object.data.materials.append(moon)
boxes("mullions", [(0, 11.02, 4.6, 0.09, 0.08, 4.3, 0), (0, 11.02, 4.6, 4.3, 0.08, 0.09, 0)], stone)

# ---- the Atlas, open on its pedestal ----
bpy.ops.mesh.primitive_cylinder_add(radius=0.8, depth=1.05, location=(0, 0, 0.525), vertices=32)
bpy.context.object.data.materials.append(stone)
bpy.ops.mesh.primitive_cylinder_add(radius=1.05, depth=0.1, location=(0, 0, 1.1), vertices=32)
bpy.context.object.data.materials.append(gold)
cover = material("cover", (0.16, 0.03, 0.03), rough=0.4)
page = material("page", (0.9, 0.82, 0.62), rough=0.7, emit=(1.0, 0.7, 0.28), strength=9.0)
glow_socket = page.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
for side in (-1, 1):
    for mat, lift, grow in ((cover, 0.0, 1.06), (page, 0.045, 1.0)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(side * 0.74, 0, 1.3 + lift + 0.08), scale=(1.45 * grow, 1.95 * grow, 0.09), rotation=(0, -side * 0.22, 0))
        bpy.context.object.data.materials.append(mat)
book_light = bpy.data.lights.new("book", "POINT")
book_light.color = (1.0, 0.72, 0.32)
book_light.energy = 2600
book_light.shadow_soft_size = 0.5
lamp = bpy.data.objects.new("book", book_light)
lamp.location = (0, 0, 2.3)
scene.collection.objects.link(lamp)

# ---- the pages that are torn out and carried off ----
loose = material("loose", (0.95, 0.88, 0.68), rough=0.8, emit=(1.0, 0.8, 0.45), strength=1.6)
for i in range(70):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 1.35))
    p = bpy.context.object
    p.scale = (0.3, 0.42, 1)
    p.data.materials.append(loose)
    start = 62 + i * 1.6 + random.uniform(-3, 3)
    a = random.uniform(0, math.tau)
    swirl = random.uniform(0.6, 1.6)
    away = Vector((random.uniform(-5, 5), random.uniform(-24, -9), random.uniform(3.5, 7.5)))
    for f, at in ((1, Vector((0, 0, 1.3))), (start, Vector((0, 0, 1.36))),
                  (start + 16, Vector((math.cos(a) * swirl, math.sin(a) * swirl, 2.6 + random.uniform(0, 1.2)))),
                  (start + 34, Vector((math.cos(a + 2.2) * swirl * 1.9, math.sin(a + 2.2) * swirl * 1.9 - 1.5, 4.2 + random.uniform(0, 1.4)))),
                  (start + 78, away)):
        p.location = at
        p.keyframe_insert("location", frame=f)
        p.rotation_euler = (0, 0, a) if f <= start else (random.uniform(-3, 3), random.uniform(-3, 3), random.uniform(-6, 6))
        p.keyframe_insert("rotation_euler", frame=f)
    # not there at all until it tears loose
    for f, s in ((1, 0.0), (start - 1, 0.0), (start + 3, 1.0)):
        p.scale = (0.3 * s, 0.42 * s, 1)
        p.keyframe_insert("scale", frame=f)

# ---- candle light down the hall, which the Hush will drain ----
flame = material("flame", (1, 0.6, 0.2), emit=(1.0, 0.55, 0.18), strength=30.0)
flame_socket = flame.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
candles = []
for side in (-1, 1):
    for y in range(-16, 11, 4):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.09, location=(side * 3.75, y, 2.75), segments=12, ring_count=8)
        bpy.context.object.scale = (1, 1, 1.7)
        bpy.context.object.data.materials.append(flame)
        boxes(f"sconce{side}{y}", [(side * 3.82, y, 2.58, 0.24, 0.16, 0.06, 0)], gold)
        light = bpy.data.lights.new("candle", "POINT")
        light.color = (1.0, 0.62, 0.28)
        light.energy = 75
        light.shadow_soft_size = 0.15
        o = bpy.data.objects.new("candle", light)
        o.location = (side * 3.55, y, 2.8)
        scene.collection.objects.link(o)
        candles.append(light)

# moonlight through the round window: a cold shaft down the hall, which the thin air makes visible
moon_light = bpy.data.lights.new("moonbeam", "SPOT")
moon_light.color = (0.5, 0.65, 1.0)
moon_light.energy = 14000
moon_light.spot_size = math.radians(34)
moon_light.spot_blend = 0.35
beam = bpy.data.objects.new("moonbeam", moon_light)
beam.location = (0, 16, 7.2)
beam.rotation_euler = (math.radians(74), 0, math.radians(180))
scene.collection.objects.link(beam)

# ---- the Hush: thin air that thickens, and a tide of it along the floor ----
def fog(name, loc, scale, color):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, scale=scale)
    o = bpy.context.object
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree
    n.nodes.remove(n.nodes["Principled BSDF"])
    vol = n.nodes.new("ShaderNodeVolumePrincipled")
    vol.inputs["Color"].default_value = (*color, 1)
    n.links.new(vol.outputs["Volume"], n.nodes["Material Output"].inputs["Volume"])
    o.data.materials.append(m)
    return vol.inputs["Density"]


air = fog("air", (0, -4, 3.7), (13.8, 31, 7.4), (0.62, 0.66, 0.74))
tide = fog("tide", (0, -4, 0.7), (13.8, 31, 1.4), (0.7, 0.72, 0.78))


def key(socket_or_obj, path, frames):
    for f, v in frames:
        setattr(socket_or_obj, path, v)
        socket_or_obj.keyframe_insert(path, frame=f)


key(air, "default_value", [(1, 0.014), (70, 0.016), (150, 0.06), (240, 0.13)])
key(tide, "default_value", [(1, 0.0), (48, 0.0), (120, 0.35), (240, 0.6)])
key(glow_socket, "default_value", [(1, 9.0), (90, 9.0), (200, 0.6), (240, 0.0)])
key(book_light, "energy", [(1, 2600), (90, 2600), (200, 300), (240, 0)])
key(flame_socket, "default_value", [(1, 30), (110, 30), (220, 5)])
for c in candles:
    key(c, "energy", [(1, 75), (110, 75), (225, 22)])
    key(c, "color", [(1, (1.0, 0.62, 0.28)), (110, (1.0, 0.62, 0.28)), (225, (0.55, 0.62, 0.78))])

# ---- the camera: down the hall toward the book, then up and over it as it goes dark ----
target = bpy.data.objects.new("look", None)
scene.collection.objects.link(target)
key(target, "location", [(1, (0, 0, 1.6)), (150, (0, 0, 1.7)), (240, (0, 0.5, 2.3))])
cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 26
cam_data.dof.use_dof = True
cam_data.dof.focus_object = target
cam_data.dof.aperture_fstop = 2.2
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
track = cam.constraints.new("TRACK_TO")
track.target = target
track.track_axis = "TRACK_NEGATIVE_Z"
track.up_axis = "UP_Y"
key(cam, "location", [(1, (0.9, -17.5, 1.25)), (120, (0.5, -8.0, 1.7)), (190, (-0.6, -4.6, 2.1)), (240, (-1.0, -3.9, 2.9))])

# ---- film it ----
scene.render.image_settings.file_format = "PNG"
if MODE == "still":
    scene.frame_set(int(args[1]))
    scene.render.filepath = f"{OUT}/still-{int(args[1]):03d}.png"
    bpy.ops.render.render(write_still=True)
else:
    scene.render.filepath = f"{OUT}/frame-"
    bpy.ops.render.render(animation=True)
print("FILMED", MODE, OUT)
