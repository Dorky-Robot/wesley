"""The Reach at its height, built as a place: white spires, walkways, floating beams.

Felix, 2026-11-29, with the concept painting of it (public/concept/14-the-arts-of-old.jpg): "lets
try to construct this place as a 3d model. i like the spires and walkways and epic looking
structures. lets see if we can pull it off with blender".

Everything is made by this script from a few numbers, so it can be made again or changed:

  - a spire is tiers stacked and narrowing, each a ring of columns before a dark gallery, with
    small turrets at its corners, a dome or a tall pinnacle on top, and green growing on its ledges;
  - a handful of different spires are built once and then stood all over the city, turned and sized;
  - the city stands on rock plateaus over a river gorge, with water falling from their edges;
  - walkways on tall arches join the plateaus;
  - stone and glass beams hang in the air over the nearest walkway, with ribbons of light to them;
  - far things fade into warm haze, which is what makes it look as big as it is.

    blender -b -P art/reach.py -- still 1 out/        the view of the painting
    blender -b -P art/reach.py -- still 2 out/        from the walkway, looking up
    blender -b -P art/reach.py -- still 3 out/        from high above
    blender -b -P art/reach.py -- export out/reach/reach.gltf     the model itself, for a browser
"""
import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["still", "1", "out/"]
MODE = args[0]
OUT = args[-1]
VIEW = int(args[1]) if MODE == "still" else 1
INK = VIEW > 10   # views 11, 12 and 13 are views 1, 2 and 3 drawn over in ink
VIEW = VIEW - 10 if INK else VIEW
random.seed(14)


def tryset(obj, **kw):
    """Blender renames its settings between versions: set what this one has."""
    for k, v in kw.items():
        try:
            setattr(obj, k, v)
        except Exception:
            pass


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.resolution_x, scene.render.resolution_y = 1600, 900

# ---- materials: every one fades into the same warm haze with distance ----
HAZE = (1.0, 0.66, 0.36)


def material(name, color, rough=0.8, metal=0.0, emit=None, strength=0.0, alpha=1.0, haze=1.0, worn=0.0, moss=0.0, bands=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    if (worn or moss or bands) and MODE != "export":
        # old stone is never one colour: broad blotches, a roughness the light catches, layers in a cliff,
        # and green on whatever faces the sky
        def mixed(a, b_, fac, kind="MIX"):
            n = nt.nodes.new("ShaderNodeMix")
            n.data_type = "RGBA"
            n.blend_type = kind
            # (this node has an A, a B and a Result for each kind of thing it can mix, all with the same names:
            # the colour ones are the seventh and eighth inputs and the third output)
            if isinstance(fac, float):
                n.inputs[0].default_value = fac
            else:
                nt.links.new(fac, n.inputs[0])
            for socket, v in ((n.inputs[6], a), (n.inputs[7], b_)):
                if isinstance(v, tuple):
                    socket.default_value = (*v, 1)
                else:
                    nt.links.new(v, socket)
            return n.outputs[2]

        # measured in the thing's own metres: left to itself a pattern is stretched once across the whole
        # object, and a pattern stretched over a two-hundred-metre spire is one flat colour
        where = nt.nodes.new("ShaderNodeTexCoord")
        blotch = nt.nodes.new("ShaderNodeTexNoise")
        nt.links.new(where.outputs["Object"], blotch.inputs["Vector"])
        blotch.inputs["Scale"].default_value = 0.05
        blotch.inputs["Detail"].default_value = 6
        col = mixed(color, tuple(c * 0.62 for c in color), blotch.outputs[0])
        if bands:
            wave = nt.nodes.new("ShaderNodeTexWave")
            tryset(wave, wave_type="BANDS", bands_direction="Z")
            nt.links.new(where.outputs["Object"], wave.inputs["Vector"])
            wave.inputs["Scale"].default_value = 0.016   # a layer every sixty metres or so, and none of them level
            wave.inputs["Distortion"].default_value = 9.0
            wave.inputs["Detail"].default_value = 5
            layer = nt.nodes.new("ShaderNodeMath")
            layer.operation = "MULTIPLY"
            layer.inputs[1].default_value = 0.28
            nt.links.new(wave.outputs[1], layer.inputs[0])
            col = mixed(col, (color[0] * 0.5, color[1] * 0.42, color[2] * 0.4), layer.outputs[0])
        if moss:
            geo = nt.nodes.new("ShaderNodeNewGeometry")
            xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
            nt.links.new(geo.outputs["Normal"], xyz.inputs["Vector"])
            up = nt.nodes.new("ShaderNodeMapRange")
            up.inputs["From Min"].default_value = 0.35
            up.inputs["From Max"].default_value = 0.9
            up.inputs["To Max"].default_value = moss
            nt.links.new(xyz.outputs["Z"], up.inputs["Value"])
            col = mixed(col, (0.22, 0.38, 0.12), up.outputs["Result"])
        nt.links.new(col, b.inputs["Base Color"])
        if worn:
            fine = nt.nodes.new("ShaderNodeTexNoise")
            nt.links.new(where.outputs["Object"], fine.inputs["Vector"])
            fine.inputs["Scale"].default_value = 0.6
            fine.inputs["Detail"].default_value = 8
            bump = nt.nodes.new("ShaderNodeBump")
            bump.inputs["Strength"].default_value = worn
            bump.inputs["Distance"].default_value = 1.0
            nt.links.new(fine.outputs[0], bump.inputs["Height"])
            nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        tryset(m, blend_method="BLEND")
    if MODE == "export":
        return m  # the browser makes its own haze
    # distance from the eye -> how much of the thing is haze
    cam = nt.nodes.new("ShaderNodeCameraData")
    far = nt.nodes.new("ShaderNodeMapRange")
    far.inputs["From Min"].default_value = 350
    far.inputs["From Max"].default_value = 4200
    far.inputs["To Min"].default_value = 0
    far.inputs["To Max"].default_value = 0.88 * haze
    nt.links.new(cam.outputs["View Distance"], far.inputs["Value"])
    glow = nt.nodes.new("ShaderNodeEmission")
    glow.inputs["Color"].default_value = (*HAZE, 1)
    glow.inputs["Strength"].default_value = 0.9
    mix = nt.nodes.new("ShaderNodeMixShader")
    out = nt.nodes["Material Output"]
    nt.links.new(far.outputs["Result"], mix.inputs["Fac"])
    nt.links.new(b.outputs["BSDF"], mix.inputs[1])
    nt.links.new(glow.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return m


STONE = material("stone", (0.92, 0.87, 0.76), rough=0.85, worn=0.35, moss=0.75)
SHADE = material("gallery", (0.16, 0.24, 0.26), rough=0.6)           # the dark behind the columns
LEAF = material("leaf", (0.24, 0.42, 0.14), rough=0.9)
LEAF2 = material("leaf-light", (0.34, 0.52, 0.16), rough=0.9)
ROOF = material("roof", (0.62, 0.80, 0.74), rough=0.5, metal=0.3)      # verdigris on domes and caps
ROCK = material("rock", (0.56, 0.42, 0.32), rough=0.95, worn=0.9, moss=0.9, bands=1.0)
CLOUD = material("cloud", (1.0, 0.78, 0.62), emit=(1.0, 0.70, 0.52), strength=1.3, haze=0.0)
GRASS = material("grass", (0.36, 0.50, 0.18), rough=0.95)
WATER = material("water", (0.30, 0.66, 0.70), rough=0.15, emit=(0.30, 0.62, 0.66), strength=0.25)
FALLS = material("falls", (0.92, 0.97, 1.0), rough=0.4, emit=(0.85, 0.95, 1.0), strength=0.9, alpha=0.85)
GLASS = material("beam-glass", (0.45, 0.90, 0.86), rough=0.08, emit=(0.30, 0.85, 0.80), strength=0.5, alpha=0.55)
LIGHT = material("ribbon", (0.5, 1.0, 0.92), emit=(0.40, 1.0, 0.90), strength=6.0, alpha=0.7, haze=0.3)
ROBE = material("robe", (0.80, 0.76, 0.62), rough=0.9)
MATS = [STONE, SHADE, LEAF, ROOF, LEAF2]
S_STONE, S_SHADE, S_LEAF, S_ROOF, S_LEAF2 = range(5)


# ---- putting shapes into a mesh, each with its material ----
def tag(made, mat, smooth=False):
    faces = set()
    for v in made["verts"]:
        faces.update(v.link_faces)
    for f in faces:
        f.material_index = mat
        f.smooth = smooth


def drum(bm, r1, r2, z0, z1, mat=S_STONE, n=24, smooth=False, at=(0, 0), turn=0.0):
    """A round piece from z0 to z1, r1 wide at the foot and r2 at the top. With four sides and an eighth of a turn it is square."""
    m = Matrix.Translation((at[0], at[1], (z0 + z1) / 2)) @ Matrix.Rotation(turn, 4, "Z")
    tag(bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=n, radius1=r1, radius2=max(r2, 0.001), depth=z1 - z0, matrix=m), mat, smooth)


def ball(bm, r, at, mat, squash=1.0, detail=2, lump=0.0):
    """A round thing. With `lump` it is a heap of leaves: its surface is pushed in and out so no two are alike."""
    m = Matrix.Translation(at) @ Matrix.Diagonal((1, 1, squash, 1))
    made = bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=r, matrix=m)
    if lump:
        c = Vector(at)
        seed = Vector((random.uniform(0, 99), random.uniform(0, 99), random.uniform(0, 99)))
        for v in made["verts"]:
            off = v.co - c
            v.co = c + off * (1 + lump * noise.noise(off * (2.2 / r) + seed) + lump * 0.5 * noise.noise(off * (5.5 / r) + seed))
    tag(made, mat, True)


def vine(bm, at, length, r, mat):
    """A strand of green hanging from a ledge."""
    drum(bm, r * 0.15, r, at[2] - length, at[2], mat, n=5, smooth=True, at=(at[0], at[1]))


def block(bm, size, at, mat=S_STONE, turn=0.0):
    m = Matrix.Translation(at) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Diagonal((*size, 1))
    tag(bmesh.ops.create_cube(bm, size=1, matrix=m), mat)


def finish(bm, name, mats=MATS):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in mats:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


# ---- a spire ----
def turret(bm, at, r, h, z):
    """A small spire of its own, at the corner of a tier."""
    drum(bm, r, r * 0.9, z, z + h * 0.55, n=10, at=at)
    drum(bm, r * 1.25, r * 1.25, z + h * 0.55, z + h * 0.6, n=10, at=at)
    drum(bm, r * 1.1, 0, z + h * 0.6, z + h, S_ROOF, n=10, smooth=True, at=at)


def tier(bm, r, z, h, cols, growth):
    """One storey: a ledge, a ring of columns before a dark gallery, a cornice. Green on the ledge."""
    drum(bm, r * 1.10, r * 1.10, z, z + h * 0.07)                                 # the ledge
    drum(bm, r * 0.80, r * 0.78, z + h * 0.07, z + h * 0.86, S_SHADE)             # the gallery wall, in shade
    for k in range(cols):
        a = 2 * math.pi * k / cols
        c = (r * 0.97 * math.cos(a), r * 0.97 * math.sin(a))
        drum(bm, r * 0.075, r * 0.065, z + h * 0.07, z + h * 0.80, n=8, at=c)     # a column
    drum(bm, r * 1.02, r * 1.02, z + h * 0.74, z + h * 0.86)                      # the arches above the columns, as one band
    drum(bm, r * 1.14, r * 1.06, z + h * 0.86, z + h * 0.93)                      # the cornice
    drum(bm, r * 0.98, r * 0.92, z + h * 0.93, z + h)
    for _ in range(growth):
        a = random.uniform(0, 2 * math.pi)
        rr = r * random.uniform(0.98, 1.16)
        up = random.choice((0.05, 0.05, 0.92))
        ball(bm, r * random.uniform(0.12, 0.26), (rr * math.cos(a), rr * math.sin(a), z + h * up), random.choice((S_LEAF, S_LEAF2)), squash=0.7, lump=0.4)
        for _ in range(3):   # a hanging garden: strands of it fall from the ledge
            b = a + random.uniform(-0.25, 0.25)
            vine(bm, (r * 1.13 * math.cos(b), r * 1.13 * math.sin(b), z + h * up), h * random.uniform(0.25, 0.7), r * random.uniform(0.03, 0.06), random.choice((S_LEAF, S_LEAF2)))


def spire(name, radius, height, tiers, domed):
    bm = bmesh.new()
    z = 0.0
    r = radius
    drum(bm, r * 1.3, r * 1.2, 0, height * 0.05)                                  # the plinth
    if radius >= 17:
        steps, rise = 9, height * 0.05 / 9
        tread = rise * 1.7
        for side in range(4):                                                     # a great stair up to it, on four sides
            a = side * math.pi / 2 + math.pi / 4
            for i in range(steps):
                d = r * 1.22 + (i + 0.5) * tread
                block(bm, (tread, r * 0.8, (steps - i) * rise), (d * math.cos(a), d * math.sin(a), (steps - i) * rise / 2), turn=a)
            for side_wall in (-1, 1):                                             # and a low wall down each side of it
                d = r * 1.22 + steps * tread / 2
                block(bm, (steps * tread, r * 0.07, height * 0.05 * 0.6), (d * math.cos(a) - side_wall * r * 0.43 * math.sin(a), d * math.sin(a) + side_wall * r * 0.43 * math.cos(a), height * 0.015), turn=a)
    z = height * 0.05
    body = height * (0.62 if domed else 0.55)
    for t in range(tiers):
        h = body / tiers * (1.25 - 0.5 * t / max(1, tiers - 1))                    # lower storeys are taller
        tier(bm, r, z, h, cols=max(8, int(r * 1.4)), growth=max(1, 7 - 2 * t))
        if t < tiers - 1:
            n = 4 if t % 2 else 6
            for k in range(n):                                                    # turrets on the shoulder of each storey
                a = 2 * math.pi * (k + 0.5 * (t % 2)) / n
                turret(bm, (r * 1.0 * math.cos(a), r * 1.0 * math.sin(a)), r * 0.13, h * 0.9, z + h)
        z += h
        r *= 0.74
    if domed:
        drum(bm, r * 1.05, r * 1.05, z, z + height * 0.03)
        m = Matrix.Translation((0, 0, z + height * 0.03)) @ Matrix.Diagonal((1, 1, 1.15, 1))
        tag(bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=r, matrix=m), S_ROOF, True)
        z += height * 0.03 + r * 1.1
        drum(bm, r * 0.16, r * 0.12, z - r * 0.1, z + r * 0.5, n=10)
        drum(bm, r * 0.14, 0, z + r * 0.5, z + r * 1.4, S_ROOF, n=10, smooth=True)
    else:
        left = height - z
        drum(bm, r * 0.95, r * 0.5, z, z + left * 0.30, n=16)
        drum(bm, r * 0.62, r * 0.62, z + left * 0.30, z + left * 0.33, n=16)
        drum(bm, r * 0.5, r * 0.22, z + left * 0.33, z + left * 0.62, n=12)
        drum(bm, r * 0.3, r * 0.3, z + left * 0.62, z + left * 0.64, n=12)
        drum(bm, r * 0.22, 0, z + left * 0.64, z + left, S_ROOF, n=12, smooth=True)   # the pinnacle
        for k in range(4):
            a = math.pi / 4 + k * math.pi / 2
            turret(bm, (r * 0.8 * math.cos(a), r * 0.8 * math.sin(a)), r * 0.12, left * 0.4, z)
    return finish(bm, name)


def square_tower(name, half, height, tiers):
    """A square tower: storeys of dressed stone with tall dark windows, stepped buttresses at its foot, turrets at its shoulders, a steep roof."""
    bm = bmesh.new()
    w = half
    block(bm, (w * 2.6, w * 2.6, height * 0.04), (0, 0, height * 0.02))
    z = height * 0.04
    body = height * 0.68
    for t in range(tiers):
        h = body / tiers * (1.2 - 0.4 * t / max(1, tiers - 1))
        block(bm, (w * 2, w * 2, h * 0.92), (0, 0, z + h * 0.46))
        for side in range(4):
            a = side * math.pi / 2
            out, along = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
            for k in (-0.55, 0, 0.55):                                            # three tall windows to a face, in shade
                c = out * w * 1.0 + along * w * k
                block(bm, (w * 0.1, w * 0.28, h * 0.58), (c.x, c.y, z + h * 0.45), S_SHADE, turn=a)
                block(bm, (w * 0.14, w * 0.36, h * 0.05), (c.x, c.y, z + h * 0.77), turn=a)   # its lintel
            if t == 0:
                for k in (-0.8, 0.8):                                             # stepped buttresses, two to a face
                    for i in range(3):
                        c = out * w * (1.18 + 0.36 * i) + along * w * k
                        tall = h * (0.95 - 0.27 * i)
                        block(bm, (w * 0.38, w * 0.3, tall), (c.x, c.y, z + tall / 2), turn=a)
        for cx in (-1, 1):
            for cy in (-1, 1):                                                    # a pilaster up each corner
                block(bm, (w * 0.3, w * 0.3, h * 0.92), (cx * w * 0.95, cy * w * 0.95, z + h * 0.46))
        block(bm, (w * 2.3, w * 2.3, h * 0.08), (0, 0, z + h * 0.96))              # the cornice
        z += h
        if t < tiers - 1:
            for cx in (-1, 1):
                for cy in (-1, 1):
                    turret(bm, (cx * w * 0.92, cy * w * 0.92), w * 0.2, h * 0.7, z)
        w *= 0.76
        for _ in range(3):
            a = random.uniform(0, 2 * math.pi)
            ball(bm, w * random.uniform(0.2, 0.35), (w * 1.25 * math.cos(a), w * 1.25 * math.sin(a), z), random.choice((S_LEAF, S_LEAF2)), squash=0.7, lump=0.4)
            vine(bm, (w * 1.3 * math.cos(a), w * 1.3 * math.sin(a), z), h * random.uniform(0.2, 0.5), w * 0.08, S_LEAF)
    drum(bm, w * 1.55, 0, z, height, S_ROOF, n=4, at=(0, 0), turn=math.pi / 4)     # a steep four-sided roof
    for cx in (-1, 1):
        for cy in (-1, 1):
            turret(bm, (cx * w * 0.95, cy * w * 0.95), w * 0.2, (height - z) * 0.5, z)
    return finish(bm, name)


def arcade_hall(name, length, width, height):
    """A long hall: a row of columns down each side, a dark wall behind them, and a barrel roof with a lantern on it."""
    bm = bmesh.new()
    block(bm, (length * 1.06, width * 1.2, height * 0.08), (0, 0, height * 0.04))
    for i in range(3):                                                            # steps up to it, at each end
        for end in (-1, 1):
            block(bm, (height * 0.06, width * 0.7, height * 0.027 * (3 - i)), (end * (length * 0.53 + (i + 0.5) * height * 0.06), 0, height * 0.0135 * (3 - i)))
    block(bm, (length * 0.94, width * 0.78, height * 0.55), (0, 0, height * 0.08 + height * 0.275), S_SHADE)
    n = max(5, int(length / (width * 0.32)))
    for k in range(n + 1):
        x = -length / 2 + length * k / n
        for side in (-1, 1):
            drum(bm, width * 0.055, width * 0.048, height * 0.08, height * 0.58, n=8, at=(x, side * width * 0.5))
    block(bm, (length * 1.02, width * 1.1, height * 0.09), (0, 0, height * 0.625))  # the band the roof sits on
    barrel = Matrix.Translation((0, 0, height * 0.67)) @ Matrix.Diagonal((1, 1, 0.62, 1)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
    tag(bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=width * 0.5, radius2=width * 0.5, depth=length, matrix=barrel), S_ROOF, True)
    drum(bm, width * 0.2, width * 0.2, height * 0.9, height * 1.05, n=10)
    ball(bm, width * 0.2, (0, 0, height * 1.05), S_ROOF)
    for _ in range(4):
        x, side = random.uniform(-length / 2, length / 2), random.choice((-1, 1))
        ball(bm, width * random.uniform(0.12, 0.2), (x, side * width * 0.58, height * 0.66), random.choice((S_LEAF, S_LEAF2)), squash=0.7, lump=0.4)
        vine(bm, (x, side * width * 0.6, height * 0.66), height * random.uniform(0.15, 0.4), width * 0.03, S_LEAF2)
    return finish(bm, name)


KINDS = [
    spire("spire-great", 26, 250, 5, False),
    spire("spire-tall", 17, 200, 5, False),
    spire("spire-slim", 11, 150, 4, False),
    spire("spire-dome", 24, 120, 3, True),
    spire("spire-low-dome", 30, 80, 2, True),
    spire("spire-needle", 7, 110, 3, False),
    spire("hall", 18, 42, 1, True),
    spire("tower", 9, 62, 2, False),
    square_tower("square-great", 20, 190, 4),
    square_tower("square-tall", 12, 120, 3),
    square_tower("square-low", 10, 60, 2),
    arcade_hall("arcade-long", 90, 26, 34),
    arcade_hall("arcade", 54, 20, 26),
]
ROUND = {"spire-great": 26, "spire-tall": 17, "spire-slim": 11, "spire-dome": 24, "spire-low-dome": 30, "spire-needle": 7, "hall": 18, "tower": 9,
         "square-great": 30, "square-tall": 18, "square-low": 15, "arcade-long": 34, "arcade": 24}   # how much ground each takes, as a round
standing = []  # every building stood: where, and how much ground it takes (for whoever walks the city)

# ---- trees: three kinds made once, and stood by the hundred ----
TRUNK = material("trunk", (0.30, 0.20, 0.13), rough=0.9)


def tree(name, h, kind):
    bm = bmesh.new()
    if kind == "cypress":
        drum(bm, h * 0.03, h * 0.02, 0, h * 0.2, 0, n=6)
        m = Matrix.Translation((0, 0, h * 0.58)) @ Matrix.Diagonal((1, 1, 3.4, 1))
        made = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=h * 0.125, matrix=m)
        for v in made["verts"]:
            v.co.x *= 1 + 0.18 * noise.noise(v.co * 0.5)
            v.co.y *= 1 + 0.18 * noise.noise(v.co * 0.5 + Vector((9, 0, 0)))
        tag(made, 1, True)
    else:
        lean = h * 0.06
        drum(bm, h * 0.05, h * 0.03, 0, h * 0.5, 0, n=7)
        for k in range(3):                                                        # boughs, leaning out
            a = 2 * math.pi * k / 3 + 0.4
            tip = Vector((math.cos(a) * h * 0.2, math.sin(a) * h * 0.2, h * 0.68))
            foot = Vector((0, 0, h * 0.42))
            mid, run = (foot + tip) / 2, tip - foot
            bough = Matrix.Translation(mid) @ run.to_track_quat("Z", "Y").to_matrix().to_4x4()
            tag(bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=h * 0.03, radius2=h * 0.015, depth=run.length, matrix=bough), 0)
        spread = 0.24 if kind == "broad" else 0.16
        for k in range(6 if kind == "broad" else 4):                              # heaps of leaf, each its own shape
            a = 2 * math.pi * k / 5 + random.uniform(-0.4, 0.4)
            d = h * spread * (0 if k == 0 else 1)
            ball(bm, h * random.uniform(0.17, 0.26), (math.cos(a) * d + lean, math.sin(a) * d, h * random.uniform(0.68, 0.95)), 1 + k % 2, squash=0.8, lump=0.45)
    return finish(bm, name, [TRUNK, LEAF, LEAF2])


TREES = [tree("tree-broad", 15, "broad"), tree("tree-round", 11, "round"), tree("tree-cypress", 19, "cypress")]
for k in KINDS + TREES:
    k.hide_render = True
    k.hide_viewport = True
KINDS_DONE = True
_ = []  # (the patterns themselves are not part of the city: they are hidden above, and only stood copies are seen)


def stand(kind, x, y, z, size=1.0):
    o = bpy.data.objects.new(kind.name + "-at", kind.data)
    o.location = (x, y, z)
    o.rotation_euler = (0, 0, random.uniform(0, math.pi * 2))
    o.scale = (size, size, size * random.uniform(0.9, 1.2))
    if kind.name in ROUND:
        standing.append((x, y, ROUND[kind.name] * size * 1.25))
    bpy.context.collection.objects.link(o)
    return o


# ---- the rock the city stands on ----
FLOOR = -330.0  # the river
plateaus = []   # (x, y, top, radius)
outlines = []   # the edge of each plateau's top, for whoever walks the city
groves = []     # where trees stand: (x, y, z)


def plateau(x, y, top, radius):
    """A column of rock with a flat grown-over top, wider at the foot, stepped in ledges, never round."""
    bm = bmesh.new()
    seg, rings = 56, 22
    grid = []
    spot = []  # where each point of the rock is, kept apart: adding more shapes to the mesh can drop its hold on the points
    for i in range(rings + 1):
        t = i / rings
        z = FLOOR + (top - FLOOR) * t
        ledge = 1.0 + 0.10 * math.floor((1 - t) * 5) / 5 + 0.30 * (1 - t) ** 2      # steps out toward the foot
        row = []
        for j in range(seg):
            a = 2 * math.pi * j / seg
            wob = noise.noise(Vector((math.cos(a) * 1.6 + x * 0.01, math.sin(a) * 1.6 + y * 0.01, z * 0.006)))
            fine = noise.noise(Vector((math.cos(a) * 6 + x, math.sin(a) * 6, z * 0.03)))
            rr = radius * ledge * (1 + 0.22 * wob + 0.05 * fine)
            row.append(bm.verts.new((x + rr * math.cos(a), y + rr * math.sin(a), z)))
        grid.append(row)
        spot.append([v.co.copy() for v in row])
    for i in range(rings):
        for j in range(seg):
            f = bm.faces.new((grid[i][j], grid[i][(j + 1) % seg], grid[i + 1][(j + 1) % seg], grid[i + 1][j]))
            f.material_index = 0
            f.smooth = True
    top_face = bm.faces.new(grid[rings])
    top_face.material_index = 1
    # green over the edge and down the ledges; water off the edge here and there
    for _ in range(46):
        a = random.uniform(0, 2 * math.pi)
        t = random.choice((1.0, 1.0, 1.0, 0.8, 0.6, 0.4))
        v = spot[int(t * rings)][int(a / (2 * math.pi) * seg) % seg]
        ball(bm, random.uniform(7, 20), (v.x, v.y, v.z + random.uniform(-4, 5)), random.choice((2, 3)), squash=0.55, lump=0.4)
    for _ in range(70):                                                          # the gardens hang over the edge: long strands down the rock
        j = random.randrange(seg)
        v = spot[rings][j]
        out = (Vector((v.x - x, v.y - y, 0))).normalized() * random.uniform(1, 5)
        vine(bm, (v.x + out.x, v.y + out.y, v.z + 1), random.uniform(18, 75), random.uniform(1.6, 4.5), random.choice((2, 3)))
    outlines.append([(v.x, v.y) for v in spot[rings]])
    for _ in range(int(radius / 3.2)):                                           # where trees will stand on the top
        a, d = random.uniform(0, 2 * math.pi), radius * math.sqrt(random.uniform(0.02, 0.62))
        groves.append((x + d * math.cos(a), y + d * math.sin(a), top))
    for _ in range(random.choice((1, 2, 2, 3))):
        j = random.randrange(seg)
        a, b = spot[rings][j], spot[rings][(j + 1) % seg]
        out = Vector((a.x + b.x, a.y + b.y, 0)) / 2 - Vector((x, y, 0))
        out = out.normalized() * 9
        width = (b - a).length * random.uniform(0.25, 0.5)
        mid = (a + b) / 2 + out
        side = (b - a).normalized() * width / 2
        quad = [bm.verts.new(p) for p in (mid - side + Vector((0, 0, 2)), mid + side + Vector((0, 0, 2)), mid + side * 1.5 + out * 1.5 + Vector((0, 0, FLOOR - top + 10)), mid - side * 1.5 + out * 1.5 + Vector((0, 0, FLOOR - top + 10)))]
        bm.faces.new(quad).material_index = 4
    obj = finish(bm, "plateau", [ROCK, GRASS, LEAF, LEAF2, FALLS])
    plateaus.append((x, y, top, radius))
    return obj


PLAN = [  # where the rock stands: nearest first
    (-330, -470, 30, 150),   # the ledge the view is from
    (40, 120, 40, 200),
    (520, 60, 85, 230),
    (-420, 420, 10, 190),
    (160, 620, 120, 240),
    (760, 600, 60, 210),
    (-250, 1050, 70, 260),
    (480, 1200, 150, 280),
    (1050, 1150, 90, 250),
    (-900, 900, 40, 230),
    (100, 1750, 110, 320),
    (900, 1900, 170, 330),
    (-700, 1900, 80, 300),
]
for p in PLAN:
    plateau(*p)

# the river in the gorge, and mist where the water lands
bpy.ops.mesh.primitive_plane_add(size=90000, location=(200, 1200, FLOOR + 6))  # wide enough that its edge is lost in the haze from any height
bpy.context.object.data.materials.append(WATER)

# ---- spires on every plateau but the near one: a great one, and smaller ones crowding it ----
for i, (x, y, top, radius) in enumerate(PLAN[1:]):
    great = (KINDS[0], KINDS[3], KINDS[8])[i % 3]
    stand(great, x + random.uniform(-0.15, 0.15) * radius, y + random.uniform(-0.15, 0.15) * radius, top, random.uniform(0.9, 1.35))
    count = int(radius / 15)
    for k in range(count):
        a = 2 * math.pi * (k + random.uniform(-0.3, 0.3)) / count
        d = radius * random.uniform(0.36, 0.8)
        stand(random.choice(KINDS[1:6] + KINDS[8:10]), x + d * math.cos(a), y + d * math.sin(a), top, random.uniform(0.6, 1.1))
    for k in range(int(radius / 9)):                                             # halls, arcades and small towers fill what is left
        a, d = random.uniform(0, 2 * math.pi), radius * math.sqrt(random.uniform(0.04, 0.6))
        stand(random.choice(KINDS[6:8] + KINDS[10:]), x + d * math.cos(a), y + d * math.sin(a), top, random.uniform(0.6, 1.2))
for gx, gy, gz in groves:                                                        # trees between the buildings, not inside them
    if all(math.hypot(gx - bx, gy - by) > br * 0.8 for bx, by, br in standing):
        stand(random.choice(TREES), gx, gy, gz, random.uniform(0.7, 1.4))

# ---- walkways: a deck on tall arches from one plateau to the next ----
ways = []  # every walkway: where its deck begins and ends


def walkway(a, b, broken=1.0):
    ax, ay, at, ar = a
    bx, by, bt, br = b
    d = Vector((bx - ax, by - ay, 0))
    span = d.length
    u = d.normalized()
    p0 = Vector((ax, ay, at + 1.5)) + u * ar * 0.82
    p1 = Vector((bx, by, bt + 1.5)) - u * br * 0.82
    p1 = p0 + (p1 - p0) * broken
    run = p1 - p0
    turn = math.atan2(run.y, run.x)
    pitch = math.atan2(run.z, Vector((run.x, run.y)).length)
    long = run.length
    bm = bmesh.new()
    lay = Matrix.Translation(p0) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(-pitch, 4, "Y")

    def piece(size, at, mat=0):
        tag(bmesh.ops.create_cube(bm, size=1, matrix=lay @ Matrix.Translation(at) @ Matrix.Diagonal((*size, 1))), mat)

    piece((long, 13, 3), (long / 2, 0, 0))                                         # the deck
    piece((long, 1.2, 2.2), (long / 2, 6.2, 2.4))                                  # the walls at its sides
    piece((long, 1.2, 2.2), (long / 2, -6.2, 2.4))
    bays = max(1, round(long / 62))
    bay = long / bays
    for k in range(bays + 1):
        x = k * bay
        foot = p0 + run * (x / long)
        deep = foot.z - FLOOR
        piece((6.5, 10, deep), (x, 0, -deep / 2 - 1.5))                            # a pier, down to the river
        piece((9, 13, 4), (x, 0, -5))                                              # its head
    for k in range(bays):                                                          # an arch under each bay: half a ring, springing from the piers
        cx = (k + 0.5) * bay
        r = bay / 2 - 3.2
        spring = -1.5 - r - 4.0                                                    # so its crown meets the underside of the deck
        steps = 16
        inner, outer = [], []
        for i in range(steps + 1):
            a = math.pi * i / steps
            for ring_, rr in ((inner, r), (outer, r + 4.0)):
                ring_.append([bm.verts.new(lay @ Vector((cx + rr * math.cos(a), y, spring + rr * math.sin(a)))) for y in (-5, 5)])
        for i in range(steps):
            for quad in ((inner[i][0], inner[i + 1][0], inner[i + 1][1], inner[i][1]), (outer[i][1], outer[i + 1][1], outer[i + 1][0], outer[i][0]),
                         (inner[i][0], outer[i][0], outer[i + 1][0], inner[i + 1][0]), (inner[i + 1][1], outer[i + 1][1], outer[i][1], inner[i][1])):
                f = bm.faces.new(quad)
                f.material_index = 0
                f.smooth = True
        # the wall between the arch and the deck, so the walkway is solid above its arches
        piece((bay - 8, 9, 2.6), (cx, 0, -2.8))
    for _ in range(int(long / 9)):                                                 # green over the walls
        x = random.uniform(0, long)
        tag(bmesh.ops.create_icosphere(bm, subdivisions=1, radius=random.uniform(1.6, 3.6), matrix=lay @ Matrix.Translation((x, random.choice((-6.5, 6.5)), random.uniform(0.5, 3.4)))), random.choice((1, 2)), True)
    for _ in range(int(long / 14)):                                                # and green hanging down from the deck
        x, side = random.uniform(0, long), random.choice((-6.9, 6.9))
        length = random.uniform(6, 26)
        hang = lay @ Matrix.Translation((x, side, 1.5 - length / 2))
        tag(bmesh.ops.create_cone(bm, cap_ends=True, segments=5, radius1=0.2, radius2=random.uniform(0.8, 1.6), depth=length, matrix=hang), random.choice((1, 2)), True)
    finish(bm, "walkway", [STONE, LEAF, LEAF2])
    ways.append((tuple(p0), tuple(p1)))
    return p0, p1, lay, long


near = walkway(PLAN[0], PLAN[1], broken=1.0)
walkway(PLAN[1], PLAN[2])
walkway(PLAN[1], PLAN[4])
walkway(PLAN[3], PLAN[1])
walkway(PLAN[2], PLAN[5])
walkway(PLAN[4], PLAN[7])
walkway(PLAN[6], PLAN[4])
walkway(PLAN[5], PLAN[8])
walkway(PLAN[7], PLAN[11])

# ---- over the near walkway: beams of stone and glass held in the air, and the people holding them ----
p0, p1, lay, long = near
bm = bmesh.new()
beams = []
for k in range(7):
    x = long * random.uniform(0.15, 0.9)
    at = lay @ Vector((x, random.uniform(-40, 40), random.uniform(18, 70)))
    size = (random.uniform(26, 46), random.uniform(5, 7), random.uniform(5, 7))
    glass = k % 2 == 1
    m = Matrix.Translation(at) @ Matrix.Rotation(random.uniform(-0.4, 0.4), 4, "Z") @ Matrix.Rotation(random.uniform(-0.12, 0.12), 4, "Y") @ Matrix.Diagonal((*size, 1))
    tag(bmesh.ops.create_cube(bm, size=1, matrix=m), 1 if glass else 0)
    beams.append(at)
people = []
for k in range(6):
    x = long * (0.12 + 0.14 * k)
    foot = lay @ Vector((x, random.uniform(-3, 3), 1.6))
    tag(bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.55, radius2=0.22, depth=1.5, matrix=Matrix.Translation(foot + Vector((0, 0, 0.75)))), 2, True)
    tag(bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.24, matrix=Matrix.Translation(foot + Vector((0, 0, 1.72)))), 2, True)
    people.append(foot + Vector((0, 0, 1.6)))
finish(bm, "beams", [STONE, GLASS, ROBE])
# a ribbon of light from each person to the beam they are holding
for k, hand in enumerate(people):
    to = beams[k % len(beams)]
    curve = bpy.data.curves.new("ribbon", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.45
    line = curve.splines.new("BEZIER")
    line.bezier_points.add(2)
    mid = (hand + to) / 2 + Vector((random.uniform(-12, 12), random.uniform(-12, 12), random.uniform(4, 16)))
    for pt, co in zip(line.bezier_points, (hand, mid, to)):
        pt.co = co
        pt.handle_left_type = pt.handle_right_type = "AUTO"
    o = bpy.data.objects.new("ribbon", curve)
    o.data.materials.append(LIGHT)
    bpy.context.collection.objects.link(o)

# ---- the near ledge: grass, broken stones and bushes, to look out from ----
bm = bmesh.new()
nx, ny, ntop, nr = PLAN[0]
for _ in range(60):
    a, d = random.uniform(0, 2 * math.pi), nr * random.uniform(0.2, 0.95)
    tag(bmesh.ops.create_icosphere(bm, subdivisions=2, radius=random.uniform(1.2, 5.0), matrix=Matrix.Translation((nx + d * math.cos(a), ny + d * math.sin(a), ntop + random.uniform(0, 1.5))) @ Matrix.Diagonal((1, 1, 0.7, 1))), random.choice((1, 2)), True)
for _ in range(26):
    a, d = random.uniform(0, 2 * math.pi), nr * random.uniform(0.1, 0.9)
    s = random.uniform(1.0, 3.2)
    tag(bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((nx + d * math.cos(a), ny + d * math.sin(a), ntop + s * 0.25)) @ Matrix.Rotation(random.uniform(0, 3), 4, "Z") @ Matrix.Diagonal((s * 1.6, s, s * 0.6, 1))), 0)
finish(bm, "ledge", [STONE, LEAF, LEAF2])

# ---- clouds: a few long flat ones, lit from below by the evening ----
bm = bmesh.new()
for _ in range(16):
    at = (random.uniform(-3500, 4200), random.uniform(2600, 7000), random.uniform(700, 1700))
    for _ in range(5):
        r = random.uniform(120, 300)
        m = Matrix.Translation((at[0] + random.uniform(-500, 500), at[1] + random.uniform(-150, 150), at[2] + random.uniform(-25, 25))) @ Matrix.Diagonal((2.6, 1.3, 0.22, 1))
        tag(bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r, matrix=m), 0, True)
finish(bm, "clouds", [CLOUD])

# ---- light: the sun low and ahead, so the city is rimmed with gold ----
world = bpy.data.worlds.new("evening")
world.use_nodes = True
wn = world.node_tree
# the sky is painted, not simulated: gold at the rim of the world, pale and cool overhead
coord = wn.nodes.new("ShaderNodeTexCoord")
split = wn.nodes.new("ShaderNodeSeparateXYZ")
ramp = wn.nodes.new("ShaderNodeValToRGB")
wn.links.new(coord.outputs["Generated"], split.inputs["Vector"])
wn.links.new(split.outputs["Z"], ramp.inputs["Fac"])
stops = ramp.color_ramp.elements
stops[0].position, stops[0].color = 0.0, (0.95, 0.42, 0.16, 1)
stops[1].position, stops[1].color = 0.62, (0.42, 0.62, 0.90, 1)
for pos, col in ((0.05, (1.0, 0.60, 0.24, 1)), (0.16, (1.0, 0.80, 0.50, 1)), (0.34, (0.86, 0.86, 0.82, 1))):
    e = stops.new(pos)
    e.color = col
wn.links.new(ramp.outputs["Color"], wn.nodes["Background"].inputs["Color"])
wn.nodes["Background"].inputs["Strength"].default_value = 1.1
scene.world = world
sun = bpy.data.lights.new("sun", "SUN")
sun.energy = 9.0
sun.color = (1.0, 0.70, 0.40)
tryset(sun, angle=math.radians(4))
so = bpy.data.objects.new("sun", sun)
so.rotation_euler = (math.radians(72), 0, math.radians(215))  # low, from ahead and to the right: the city is lit along its edges
bpy.context.collection.objects.link(so)
fill = bpy.data.lights.new("fill", "SUN")   # the sky's own light on the shaded sides, cool against the gold
fill.energy = 0.45
fill.color = (0.62, 0.78, 1.0)
fo = bpy.data.objects.new("fill", fill)
fo.rotation_euler = (math.radians(50), 0, math.radians(20))
bpy.context.collection.objects.link(fo)

# ---- the views ----
VIEWS = {
    1: ((-395, -395, 78), (150, 420, 95), 23),        # the view of the painting: from the lip of the ledge, across the gorge
    2: ((-215, -270, 44), (60, 180, 210), 19),        # from the near walkway, looking up at the great spire
    3: ((-1000, -1100, 560), (200, 700, 40), 26),     # from high above: how the city lies
}
cam_data = bpy.data.cameras.new("Cam")
cam = bpy.data.objects.new("Cam", cam_data)
bpy.context.collection.objects.link(cam)
scene.camera = cam
cam_data.clip_start, cam_data.clip_end = 1, 12000
# the second view is of the near walkway from the side and a little below, so its arches stand against the city
mid_way = (p0 + p1) / 2
VIEWS[2] = ((mid_way.x + 330, mid_way.y - 300, -40), (mid_way.x - 60, mid_way.y + 120, 70), 24)
pos, at, lens = VIEWS.get(VIEW, VIEWS[1])
cam.location = pos
cam.rotation_euler = (Vector(at) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
cam_data.lens = lens

if MODE == "export":
    # (the six patterns the spires are stood from are hidden from the render, and are left out here the same way)
    plan = {
        "plateaus": [{"top": top, "edge": [[round(px, 1), round(py, 1)] for px, py in edge]} for (px0, py0, top, pr), edge in zip(plateaus, outlines)],
        "ways": [{"from": [round(c, 2) for c in a], "to": [round(c, 2) for c in b]} for a, b in ways],
        "buildings": [[round(bx, 1), round(by, 1), round(br, 1)] for bx, by, br in standing],
        "start": [round(c, 1) for c in (ways[0][1][0] + 6, ways[0][1][1] + 10, PLAN[1][2])],
    }
    with open(os.path.join(os.path.dirname(OUT), "plan.json"), "w") as f:
        json.dump(plan, f, separators=(",", ":"))
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLTF_SEPARATE", export_cameras=True, export_lights=False, export_apply=True, export_yup=True, use_renderable=True)
    print("wrote", OUT)
else:
    # the path tracer, on the graphics chip: light bouncing between white walls is most of how this place looks
    try:
        scene.render.engine = "CYCLES"
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        scene.cycles.device = "GPU"
        scene.cycles.samples = 96
        tryset(scene.cycles, use_denoising=True, max_bounces=6)
    except Exception as err:
        print("no path tracer:", err)
        scene.render.engine = "BLENDER_EEVEE"
    tryset(scene.view_settings, view_transform="AgX", look="AgX - Medium High Contrast")
    tryset(scene.view_settings, exposure=-0.55)
    if INK:
        # the picture drawn over in ink: a line round every outline and along every sharp edge, as an
        # illustrator would put one (Felix: "i really wnat it to look like an illustration")
        scene.render.use_freestyle = True
        scene.render.line_thickness = 1.25
        layer = bpy.context.view_layer
        layer.use_freestyle = True
        fs = layer.freestyle_settings
        tryset(fs, crease_angle=math.radians(115))
        lines = fs.linesets.new("ink")
        tryset(lines, select_silhouette=True, select_border=True, select_crease=True, select_contour=False, select_external_contour=True, select_material_boundary=True)
        tryset(lines.linestyle, color=(0.17, 0.10, 0.07), thickness=1.25, alpha=0.9)
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = f"{OUT}/still-{VIEW + (10 if INK else 0):03d}.png"
    bpy.ops.render.render(write_still=True)
    print("engine", scene.render.engine)
