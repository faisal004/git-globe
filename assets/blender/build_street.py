"""Model Git Globe's street life: a cafe, a market stall, benches, lamps and the rest.

    Blender -b --factory-startup --python assets/blender/build_street.py -- [preview folder]

One Blender unit is one metre. The game shows these at a tenth of that, next to a 1.7 m hero.
Fronts face -Y, which is +Z in the game. Materials named "glow" follow the city's lights.
"""
from math import cos, pi, radians, sin, tau
from pathlib import Path
import random
import sys

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = Path(__file__).resolve().parents[2] / "public" / "models"
FONT = Path(__file__).resolve().parents[2] / "src" / "assets" / "caprasimo-400.woff"
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PREVIEW = Path(ARGS[0]) if ARGS else None

WOOD, OAK, DARK = "#a8693c", "#7a4526", "#3d2519"
IRON, BRASS, SNOW = "#1f2b33", "#d9a441", "#f7faff"
RED, CREAM, TEAL, PINE = "#c9362c", "#fff1d6", "#1f6f68", "#2f5d3f"


def color(value):
    parts = [int(value[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return Vector([c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts])


class Kit:
    """Bevelled, vertex-coloured parts gathered into one mesh."""

    def __init__(self):
        self.verts, self.faces, self.cols, self.mats, self.smooth = [], [], [], [], []

    def add(self, verts, faces, tint, mat="paint", smooth=False, move=None):
        move = move or Matrix.Identity(4)
        verts = [move @ Vector(v) for v in verts]
        c = color(tint)
        if smooth:
            start = len(self.verts)
            self.verts += verts
            self.cols += [c] * len(verts)
            self.faces += [[start + i for i in f] for f in faces]
        else:
            for f in faces:
                start = len(self.verts)
                self.verts += [verts[i] for i in f]
                self.cols += [c] * len(f)
                self.faces.append(list(range(start, start + len(f))))
        self.mats += [mat] * len(faces)
        self.smooth += [smooth] * len(faces)

    def box(self, at, size, tint, mat="paint", bevel=0.015, turn=None):
        """Centred on x and y, standing on z."""
        w, d, h = (s / 2 for s in size)
        b = min(bevel, w * 0.45, d * 0.45, h * 0.45)
        verts, index = [], {}
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    for axis in range(3):
                        inset = [b, b, b]
                        inset[axis] = 0
                        index[sx, sy, sz, axis] = len(verts)
                        verts.append((sx * (w - inset[0]), sy * (d - inset[1]), sz * (h - inset[2])))
        faces = []
        for axis in range(3):
            u, v = (axis + 1) % 3, (axis + 2) % 3
            for s in (-1, 1):
                face = []
                for a, c in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    key = [0, 0, 0]
                    key[axis], key[u], key[v] = s, a, c
                    face.append(index[(*key, axis)])
                faces.append(face if s > 0 else face[::-1])
                # Bevels along the edges shared with the next axis.
                for t in (-1, 1):
                    edge = []
                    for c, ax in ((-1, axis), (1, axis), (1, u), (-1, u)):
                        key = [0, 0, 0]
                        key[axis], key[u], key[v] = s, t, c
                        edge.append(index[(*key, ax)])
                    faces.append(edge if s * t < 0 else edge[::-1])
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    corner = [index[sx, sy, sz, a] for a in range(3)]
                    faces.append(corner if sx * sy * sz > 0 else corner[::-1])
        move = Matrix.Translation(Vector(at) + Vector((0, 0, h))) @ (turn.to_4x4() if turn else Matrix.Identity(4))
        self.add(verts, faces, tint, mat, move=move)

    def lathe(self, at, profile, tint, mat="paint", sides=16, turn=None):
        """profile: (radius, height) from the bottom up."""
        verts, faces = [], []
        for r, z in profile:
            verts += [(cos(tau * i / sides) * r, sin(tau * i / sides) * r, z) for i in range(sides)]
        for k in range(len(profile) - 1):
            for i in range(sides):
                j = (i + 1) % sides
                faces.append((k * sides + i, k * sides + j, (k + 1) * sides + j, (k + 1) * sides + i))
        faces.append(tuple(range(sides))[::-1])
        faces.append(tuple(len(verts) - sides + i for i in range(sides)))
        move = Matrix.Translation(at) @ (turn.to_4x4() if turn else Matrix.Identity(4))
        self.add(verts, faces, tint, mat, smooth=True, move=move)

    def rod(self, start, end, r, tint, mat="paint", sides=8, tip=None):
        start, end = Vector(start), Vector(end)
        turn = Vector((0, 0, 1)).rotation_difference(end - start).to_matrix()
        self.lathe(start, [(r, 0), (r if tip is None else tip, (end - start).length)], tint, mat, sides, turn)

    def pipe(self, points, r, tint, mat="paint", sides=7):
        for a, b in zip(points, points[1:]):
            self.rod(a, b, r, tint, mat, sides)

    def ball(self, at, radii, tint, mat="paint", sides=12):
        rx, ry, rz = radii if isinstance(radii, tuple) else (radii,) * 3
        rows = max(5, sides // 2 + 1)
        profile = [(max(0.001, sin(pi * i / rows)), -cos(pi * i / rows)) for i in range(rows + 1)]
        self.lathe(at, profile, tint, mat, sides, Matrix.Diagonal((rx, ry, rz)))

    def hoop(self, at, radius, r, tint, mat="paint", turn=None, sides=20):
        verts, faces, ring = [], [], 6
        for i in range(sides):
            a = tau * i / sides
            for k in range(ring):
                b = tau * k / ring
                verts.append((cos(a) * (radius + cos(b) * r), sin(a) * (radius + cos(b) * r), sin(b) * r))
                faces.append((i * ring + k, ((i + 1) % sides) * ring + k, ((i + 1) % sides) * ring + (k + 1) % ring, i * ring + (k + 1) % ring))
        self.add(verts, faces, tint, mat, True, Matrix.Translation(at) @ (turn.to_4x4() if turn else Matrix.Identity(4)))

    def quad(self, a, b, c, d, tint, mat="paint"):
        """Two-sided."""
        self.add([a, b, c, d], [(0, 1, 2, 3), (3, 2, 1, 0)], tint, mat)

    def awning(self, x0, x1, y, z, reach, drop, tints, stripes):
        """A striped canopy with a scalloped edge, reaching towards -Y."""
        for i in range(stripes):
            a, b = (x0 + (x1 - x0) * (i + k) / stripes for k in (0, 1))
            tint = tints[i % 2]
            mid = (y - reach * 0.55, z - drop * 0.42)
            self.quad((a, y, z), (b, y, z), (b, *mid), (a, *mid), tint)
            self.quad((a, *mid), (b, *mid), (b, y - reach, z - drop), (a, y - reach, z - drop), tint)
            hem = [(a, y - reach, z - drop), (b, y - reach, z - drop)]
            hem += [((a + b) / 2 + (b - a) / 2 * cos(pi * k / 5), y - reach - 0.005, z - drop - 0.1 - 0.07 * sin(pi * k / 5)) for k in range(6)]
            self.add(hem, [tuple(range(8)), tuple(range(8))[::-1]], tint)

    def text(self, words, at, size, tint, depth=0.03, mat="paint"):
        curve = bpy.data.curves.new("Text", "FONT")
        curve.body, curve.size, curve.extrude = words, size, depth / 2
        curve.align_x, curve.align_y, curve.resolution_u = "CENTER", "CENTER", 3
        curve.font = bpy.data.fonts.load(str(FONT), check_existing=True)
        obj = bpy.data.objects.new("Text", curve)
        bpy.context.collection.objects.link(obj)
        bpy.context.view_layer.update()
        mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        self.add([v.co.copy() for v in mesh.vertices], [tuple(p.vertices) for p in mesh.polygons], tint, mat,
                 move=Matrix.Translation(at) @ Matrix.Rotation(pi / 2, 4, "X"))
        bpy.data.objects.remove(obj)

    def lights(self, a, b, count, sag=0.12):
        """A string of bulbs."""
        a, b = Vector(a), Vector(b)
        points = [a.lerp(b, i / count) - Vector((0, 0, sag * sin(pi * i / count))) for i in range(count + 1)]
        self.pipe(points, 0.008, IRON, sides=4)
        for p in points[1:-1]:
            self.ball(p - Vector((0, 0, 0.045)), 0.038, "#ffd98f", "glow", 6)

    def build(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        names = list(dict.fromkeys(self.mats))
        for mat in names:
            mesh.materials.append(material(mat))
        for polygon, mat, smooth in zip(mesh.polygons, self.mats, self.smooth):
            polygon.material_index = names.index(mat)
            polygon.use_smooth = smooth
        mesh.update()
        tree = BVHTree.FromPolygons(self.verts, self.faces)
        rng = random.Random(3)
        rays = []
        while len(rays) < 20:
            v = Vector([rng.uniform(-1, 1) for _ in range(3)])
            if 0.1 < v.length < 1:
                rays.append(v.normalized())
        layer = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        for i, vertex in enumerate(mesh.vertices):
            dark = 0
            for ray in rays:
                hit = tree.ray_cast(vertex.co + vertex.normal * 0.01, (vertex.normal * 1.02 + ray).normalized(), 0.6)
                dark += 0 if hit[0] is None else 1 - hit[3] / 0.6
            shade = 1 - 0.6 * min(1, dark / len(rays) * 1.2)
            layer.data[i].color = (*[x * shade for x in self.cols[i]], 1)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj


def material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes["Principled BSDF"]
    paint = mat.node_tree.nodes.new("ShaderNodeVertexColor")
    paint.layer_name = "Color"
    mat.node_tree.links.new(paint.outputs["Color"], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = {"paint": 0.78, "metal": 0.35, "glow": 0.5, "ice": 0.12}[name]
    shader.inputs["Metallic"].default_value = 0.7 if name == "metal" else 0
    if name == "glow":
        shader.inputs["Emission Color"].default_value = (1, 0.72, 0.36, 1)
        shader.inputs["Emission Strength"].default_value = 2
    return mat


# The pieces -----------------------------------------------------------------

def cafe(k):
    w, d, h = 4.4, 2.7, 2.7
    k.box((0, 0, 0), (w + 0.2, d + 0.2, 0.12), "#8c8379")
    k.box((0, -d / 2 - 0.25, 0), (1.3, 0.45, 0.07), "#a39a8e")
    for i in range(11):
        k.box((-w / 2 + 0.2 + i * 0.4, 0, 0.12), (0.385, d - 0.1, 0.02), WOOD if i % 2 else "#b5774a", bevel=0.004)
    # Back and sides: panelled teal timber.
    k.box((0, d / 2 - 0.06, 0.12), (w, 0.12, h), TEAL)
    for side in (-1, 1):
        x = side * (w / 2 - 0.06)
        k.box((x, 0, 0.12), (0.12, d, 0.85), TEAL)
        k.box((x, 0, h - 0.4), (0.12, d, 0.5), TEAL)
        k.box((x, d / 2 - 0.45, 0.12), (0.12, 0.8, h), TEAL)
        for y in (-d / 2 + 0.08, -0.25, 0.45):
            k.box((x, y, 0.9), (0.14, 0.09, h - 1.2), CREAM)
        k.box((x, -0.15, 1.65), (0.13, 2.0, 0.05), CREAM)
        k.box((x + side * 0.05, -0.15, 0.95), (0.2, 2.2, 0.06), CREAM)
        for i in range(5):
            k.box((x + side * 0.065, -1.05 + i * 0.5, 0.24), (0.02, 0.4, 0.58), "#2a8a80", bevel=0.008)
    # Front: door in the middle, windows with boxes of winter flowers either side.
    front = -d / 2 + 0.06
    for side in (-1, 1):
        x = side * 1.42
        k.box((x, front, 0.12), (1.56, 0.12, 0.72), TEAL)
        for i in (-1, 0, 1):
            k.box((x + i * 0.49, front - 0.065, 0.24), (0.42, 0.02, 0.48), "#2a8a80", bevel=0.008)
        k.box((x, front - 0.03, 0.84), (1.62, 0.22, 0.06), CREAM)
        for i in (-1, 0, 1, 2):
            k.box((x - 0.27 + i * 0.52 - 0.24, front, 0.9), (0.06, 0.1, 1.2), CREAM)
        k.box((x, front, 1.68), (1.56, 0.09, 0.05), CREAM)
        k.box((x, front - 0.22, 0.6), (1.4, 0.2, 0.2), OAK)
        rng = random.Random(side + 5)
        for i in range(17):
            at = (x - 0.62 + i * 0.078, front - 0.22 + rng.uniform(-0.05, 0.05), 0.83 + rng.uniform(0, 0.07))
            k.ball(at, rng.uniform(0.05, 0.075), [PINE, "#3f7a50", RED, PINE, CREAM][i % 5], sides=7)
        k.box((side * 0.6, front, 0.12), (0.11, 0.16, 2.0), CREAM)
        # Lanterns by the door.
        k.box((side * 0.6, front - 0.17, 1.62), (0.12, 0.12, 0.2), "#ffd98f", "glow")
        k.box((side * 0.6, front - 0.17, 1.82), (0.17, 0.17, 0.04), IRON)
        k.box((side * 0.6, front - 0.17, 1.58), (0.15, 0.15, 0.04), IRON)
    k.box((0, front, 2.06), (w, 0.14, 0.78), TEAL)
    # The door, standing open.
    swing = Matrix.Rotation(radians(68), 3, "Z")
    hinge = Vector((-0.53, front - 0.02, 0.14))
    for (x, z, sx, sz, tint) in [(0.45, 0, 0.9, 0.75, RED), (0.05, 0.7, 0.1, 1.15, RED), (0.85, 0.7, 0.1, 1.15, RED), (0.45, 1.78, 0.9, 0.12, RED), (0.45, 1.25, 0.8, 0.05, RED)]:
        k.box(hinge + swing @ Vector((x, 0, 0)) + Vector((0, 0, z)), (sx, 0.06, sz), tint, turn=swing)
    # Awning, sign and lights.
    k.awning(-w / 2 - 0.05, w / 2 + 0.05, -d / 2 - 0.02, 2.36, 0.95, 0.42, (RED, CREAM), 14)
    for side in (-1, 1):
        k.rod((side * (w / 2 - 0.05), -d / 2, 1.72), (side * (w / 2 - 0.05), -d / 2 - 0.93, 1.93), 0.02, IRON, "metal")
    k.lights((-w / 2, -d / 2 - 0.98, 1.84), (w / 2, -d / 2 - 0.98, 1.84), 16, 0.06)
    k.box((0, -d / 2 - 0.31, 2.46), (2.5, 0.12, 0.62), DARK, bevel=0.05)
    k.box((0, -d / 2 - 0.375, 2.51), (2.38, 0.02, 0.52), "#54301f", bevel=0.008)
    k.text("Café Commit", (0, -d / 2 - 0.40, 2.77), 0.40, "#ffe2a6")
    # Inside: counter, pastry case, coffee machine, shelves of jars, pendant lamps.
    k.box((-0.5, 0.35, 0.14), (2.4, 0.55, 0.88), OAK)
    for i in range(6):
        k.box((-1.5 + i * 0.4, 0.06, 0.26), (0.34, 0.03, 0.62), WOOD, bevel=0.01)
    k.box((-0.5, 0.33, 1.02), (2.55, 0.68, 0.06), CREAM)
    k.box((-1.25, 0.32, 1.08), (0.62, 0.42, 0.42), "#aab4ba", "metal", 0.04)
    k.box((-1.25, 0.09, 1.2), (0.5, 0.06, 0.1), IRON)
    for i in (-1, 1):
        k.rod((-1.25 + i * 0.13, 0.08, 1.14), (-1.25 + i * 0.13, -0.08, 1.12), 0.02, DARK)
    for i in range(4):
        k.lathe((-1.45 + i * 0.13, 0.32, 1.5), [(0.035, 0), (0.05, 0.08)], CREAM, sides=8)
    k.box((-0.2, 0.32, 1.08), (0.95, 0.4, 0.04), DARK)
    k.box((-0.2, 0.32, 1.26), (0.95, 0.36, 0.025), CREAM)
    for x in (-0.65, 0.25):
        k.box((x, 0.32, 1.08), (0.03, 0.4, 0.36), BRASS, "metal", 0.004)
    rng = random.Random(8)
    for shelf in (1.12, 1.285):
        for i in range(6):
            k.ball((-0.56 + i * 0.145, 0.25 + 0.09 * (i % 2), shelf + 0.04), (0.055, 0.045, 0.036), ["#c98740", "#e2ab63", "#7b4427", "#e8a0a0"][rng.randrange(4)], sides=8)
    k.box((0.45, 0.32, 1.08), (0.22, 0.26, 0.22), TEAL)
    for row in range(3):
        z = 1.3 + row * 0.4
        k.box((-0.55, d / 2 - 0.27, z), (2.6, 0.28, 0.04), WOOD, bevel=0.006)
        for i in range(13):
            r, tall = rng.uniform(0.05, 0.075), rng.uniform(0.13, 0.25)
            k.lathe((-1.75 + i * 0.2, d / 2 - 0.27, z + 0.04), [(r, 0), (r, tall * 0.8), (r * 0.6, tall)],
                    ["#8a4a26", CREAM, "#c98740", RED, "#2a8a80", "#d9b27a"][rng.randrange(6)], sides=8)
    k.box((1.32, d / 2 - 0.14, 1.25), (0.95, 0.05, 1.05), DARK)
    k.box((1.32, d / 2 - 0.17, 1.31), (0.85, 0.02, 0.93), "#26352f", bevel=0.004)
    k.text("Menu", (1.32, d / 2 - 0.19, 2.08), 0.2, CREAM, 0.01)
    for i in range(5):
        k.box((1.22, d / 2 - 0.185, 1.42 + i * 0.1), (0.42 + 0.12 * (i % 2), 0.01, 0.025), "#cfd8cf", bevel=0.001)
        k.box((1.62, d / 2 - 0.185, 1.42 + i * 0.1), (0.08, 0.01, 0.025), "#ffd98f", bevel=0.001)
    for x in (-1.4, -0.5, 0.45, 1.4):
        k.rod((x, -0.15, 2.7), (x, -0.15, 2.12), 0.008, IRON, sides=4)
        k.lathe((x, -0.15, 1.98), [(0.16, 0), (0.13, 0.08), (0.04, 0.16)], RED, sides=12)
        k.ball((x, -0.15, 1.98), 0.075, "#ffd98f", "glow", 8)
    k.box((0, 0, 2.66), (w - 0.3, d - 0.3, 0.02), CREAM)
    # Two stools and a small table by the window.
    for x, y in ((1.05, -0.35), (1.75, -0.35)):
        k.lathe((x, y, 0.14), [(0.15, 0), (0.03, 0.05), (0.03, 0.42), (0.16, 0.45), (0.16, 0.5)], OAK, sides=10)
    k.lathe((1.4, -0.35, 0.14), [(0.2, 0), (0.035, 0.05), (0.035, 0.7), (0.3, 0.72), (0.3, 0.77)], CREAM, sides=14)
    k.lathe((1.36, -0.4, 0.91), [(0.03, 0), (0.05, 0.08)], RED, sides=8)
    # Roof.
    k.box((0, 0, 2.82), (w + 0.36, d + 0.36, 0.14), CREAM, bevel=0.03)
    k.box((0, 0, 2.94), (w + 0.5, d + 0.5, 0.08), DARK, bevel=0.02)
    k.box((0, 0, 3.0), (w + 0.42, d + 0.42, 0.2), SNOW, bevel=0.09)
    rng = random.Random(4)
    for i in range(26):
        x = -w / 2 - 0.15 + i * (w + 0.3) / 25
        k.rod((x, -d / 2 - 0.2, 2.96), (x, -d / 2 - 0.2, 2.96 - rng.uniform(0.07, 0.24)), 0.024, "#d5ecfb", "ice", 5, 0.002)
    k.box((1.45, 0.7, 3.1), (0.42, 0.42, 0.75), "#9d5a43")
    k.box((1.45, 0.7, 3.83), (0.52, 0.52, 0.08), CREAM)
    k.box((1.45, 0.7, 3.89), (0.46, 0.46, 0.08), SNOW, bevel=0.035)
    # A giant cup on the roof, so you can spot it from a rooftop.
    k.lathe((-1.25, -0.2, 3.18), [(0.42, 0), (0.46, 0.05), (0.2, 0.08), (0.3, 0.14), (0.42, 0.32), (0.46, 0.62), (0.41, 0.62), (0.39, 0.52)], CREAM, sides=20)
    k.lathe((-1.25, -0.2, 3.66), [(0.41, 0), (0.41, 0.03)], "#6a3a1f", sides=20)
    k.hoop((-1.78, -0.2, 3.53), 0.15, 0.04, CREAM, turn=Matrix.Rotation(pi / 2, 3, "X"), sides=16)
    k.lathe((-1.25, -0.2, 3.44), [(0.452, 0), (0.468, 0.08)], RED, sides=20)


def cafe_set(k):
    k.lathe((0, 0, 0), [(0.24, 0), (0.24, 0.03), (0.05, 0.07), (0.035, 0.35), (0.05, 0.66), (0.1, 0.7)], IRON, "metal", 14)
    k.lathe((0, 0, 0.7), [(0.40, 0), (0.42, 0.02), (0.40, 0.045)], CREAM, sides=24)
    for i in range(12):
        a = tau * i / 12
        k.ball((cos(a) * 0.405, sin(a) * 0.405, 0.68), (0.06, 0.06, 0.055), RED if i % 2 else CREAM, sides=6)
    for x, y, tint in ((-0.2, -0.06, RED), (0.2, 0.05, TEAL)):
        k.lathe((x, y, 0.745), [(0.075, 0), (0.08, 0.012)], CREAM, sides=12)
        k.lathe((x, y, 0.757), [(0.03, 0), (0.05, 0.07)], tint, sides=10)
        k.lathe((x, y, 0.815), [(0.043, 0), (0.043, 0.006)], "#6a3a1f", sides=10)
    k.lathe((0, 0.17, 0.745), [(0.045, 0), (0.045, 0.1), (0.03, 0.12)], "#ffd98f", "glow", 8)
    k.lathe((0.02, -0.2, 0.745), [(0.09, 0), (0.1, 0.012)], CREAM, sides=12)
    k.ball((0.02, -0.2, 0.785), (0.06, 0.04, 0.035), "#d2954c", sides=8)
    for side in (-1, 1):
        x = side * 0.66
        k.lathe((x, 0, 0.42), [(0.2, 0), (0.21, 0.02), (0.2, 0.045)], WOOD, sides=16)
        for a in (0.8, 2.35, 3.93, 5.5):
            k.rod((x + cos(a) * 0.15, sin(a) * 0.15, 0.43), (x + cos(a) * 0.2, sin(a) * 0.2, 0), 0.017, OAK, sides=6)
        k.hoop((x, 0, 0.2), 0.165, 0.012, OAK, sides=14)
        back = [(x + side * (0.17 + 0.05 * sin(pi * i / 8)), 0.19 * cos(pi * i / 8), 0.43 + 0.47 * sin(pi * i / 8) ** 0.7) for i in range(9)]
        k.pipe(back, 0.018, OAK)
        inner = [(x + side * (0.18 + 0.03 * sin(pi * i / 6)), 0.1 * cos(pi * i / 6), 0.44 + 0.34 * sin(pi * i / 6) ** 0.7) for i in range(7)]
        k.pipe(inner, 0.012, OAK, sides=5)


def bench(k):
    for side in (-1, 1):
        x = side * 0.68
        k.pipe([(x, -0.27, 0), (x, -0.24, 0.2), (x, -0.27, 0.4), (x, 0.13, 0.4), (x, 0.24, 0.88)], 0.027, IRON, "metal")
        k.pipe([(x, 0.13, 0.4), (x, 0.2, 0.2), (x, 0.28, 0)], 0.027, IRON, "metal")
        k.pipe([(x, -0.27, 0.4), (x, -0.31, 0.56), (x, -0.25, 0.63), (x, 0.15, 0.63)], 0.022, IRON, "metal")
        k.hoop((x, -0.06, 0.52), 0.075, 0.014, BRASS, "metal", Matrix.Rotation(pi / 2, 3, "Y"), 12)
        k.pipe([(x, -0.24, 0.2), (x, 0.2, 0.2)], 0.016, IRON, "metal")
    for i in range(5):
        k.box((0, -0.24 + i * 0.09, 0.425), (1.56, 0.075, 0.035), WOOD if i % 2 else "#9a5d34", bevel=0.01)
    tilt = Matrix.Rotation(radians(-13), 3, "X")
    for i in range(4):
        k.box((0, 0.135 + i * 0.027, 0.5 + i * 0.105), (1.56, 0.032, 0.085), WOOD if i % 2 else "#9a5d34", bevel=0.01, turn=tilt)
    k.box((-0.38, -0.05, 0.455), (0.6, 0.32, 0.055), SNOW, bevel=0.025)
    k.box((0.1, 0.235, 0.9), (1.1, 0.06, 0.05), SNOW, bevel=0.022)


def street_lamp(k):
    k.lathe((0, 0, 0), [(0.2, 0), (0.2, 0.08), (0.14, 0.12), (0.12, 0.42), (0.15, 0.46), (0.07, 0.56), (0.05, 0.7), (0.045, 2.35), (0.08, 2.4), (0.05, 2.46), (0.05, 2.62), (0.11, 2.7)], IRON, "metal", 10)
    for z in (0.3, 1.2, 2.2):
        k.hoop((0, 0, z), 0.125 if z < 1 else 0.055, 0.016, BRASS, "metal", sides=10)
    k.rod((-0.34, 0, 2.28), (0.34, 0, 2.28), 0.02, IRON, "metal", 6)
    for side in (-1, 1):
        k.ball((side * 0.35, 0, 2.28), 0.035, BRASS, "metal", 6)
    k.lathe((0, 0, 2.7), [(0.12, 0), (0.19, 0.4)], "#ffd98f", "glow", 6)
    for i in range(6):
        a = tau * i / 6
        k.rod((cos(a) * 0.125, sin(a) * 0.125, 2.69), (cos(a) * 0.2, sin(a) * 0.2, 3.11), 0.014, IRON, "metal", 4)
    k.lathe((0, 0, 3.09), [(0.25, 0), (0.24, 0.04), (0.1, 0.2), (0.05, 0.22), (0.03, 0.3), (0.045, 0.33), (0.005, 0.42)], IRON, "metal", 10)
    k.lathe((0, 0, 3.135), [(0.225, 0), (0.12, 0.12), (0.06, 0.13)], SNOW, sides=10)
    # Wreath and bow.
    upright = Matrix.Rotation(pi / 2, 3, "X")
    k.hoop((0, -0.08, 1.85), 0.15, 0.05, PINE, turn=upright, sides=12)
    for i in range(6):
        a = tau * i / 6 + 0.3
        k.ball((cos(a) * 0.15, -0.13, 1.85 + sin(a) * 0.15), 0.022, RED, sides=5)
    for side in (-1, 1):
        k.ball((side * 0.06, -0.14, 1.69), (0.06, 0.025, 0.04), RED, sides=7)


def stall(k):
    w, d = 2.4, 1.3
    for x in (-w / 2, w / 2):
        k.box((x, -d / 2, 0), (0.1, 0.1, 2.0), OAK)
        k.box((x, d / 2, 0), (0.1, 0.1, 2.35), OAK)
    for i in range(8):
        k.box((-w / 2 + 0.15 + i * 0.3, -d / 2, 0.05), (0.285, 0.05, 0.8), WOOD if i % 2 else "#b5774a", bevel=0.01)
        k.box((-w / 2 + 0.15 + i * 0.3, d / 2, 0.05), (0.285, 0.05, 2.1), WOOD if i % 2 else "#9a5d34", bevel=0.01)
    k.box((0, -d / 2 + 0.1, 0.86), (w + 0.2, 0.7, 0.06), OAK)
    k.awning(-w / 2 - 0.2, w / 2 + 0.2, d / 2 + 0.1, 2.5, d + 0.55, 0.5, (PINE, CREAM), 10)
    k.box((0, d / 2 - 0.05, 2.47), (w + 0.4, 0.4, 0.09), SNOW, bevel=0.04)
    k.lights((-w / 2 - 0.1, -d / 2 - 0.42, 1.92), (w / 2 + 0.1, -d / 2 - 0.42, 1.92), 11, 0.08)
    rng = random.Random(2)
    # Crates of oranges, baubles and gingerbread, and candles.
    for x, tints in ((-0.82, ["#f08a24", "#f59f3a"]), (0, [RED, BRASS, TEAL]), (0.82, ["#b06a35", "#c17c42"])):
        k.box((x, -d / 2 + 0.08, 0.92), (0.66, 0.5, 0.12), "#c08a55")
        for i in range(20):
            at = (x - 0.24 + (i % 5) * 0.12, -d / 2 - 0.08 + (i // 5) * 0.11, 1.07 + rng.uniform(0, 0.03))
            k.ball(at, 0.062, tints[rng.randrange(len(tints))], sides=7)
    for i in range(3):
        z = 1.1 + i * 0.36
        k.box((0, d / 2 - 0.14, z), (w - 0.2, 0.22, 0.03), OAK, bevel=0.006)
        for j in range(9):
            tall = rng.uniform(0.1, 0.22)
            k.box((-0.95 + j * 0.24, d / 2 - 0.14, z + 0.03), (0.14, 0.14, tall), [RED, CREAM, TEAL, BRASS, PINE][rng.randrange(5)], bevel=0.02)
    for x in (-1.12, 1.12):
        k.lathe((x, -d / 2 - 0.12, 0.92), [(0.055, 0), (0.055, 0.17), (0.02, 0.2)], "#ffd98f", "glow", 8)


def fountain(k):
    stone, pale = "#a9a59d", "#cfc9bd"
    k.lathe((0, 0, 0), [(1.3, 0), (1.3, 0.1), (1.18, 0.12), (1.14, 0.38), (1.24, 0.42), (1.24, 0.5), (1.06, 0.5), (1.04, 0.36)], stone, sides=16)
    k.lathe((0, 0, 0.3), [(1.05, 0), (1.05, 0.09)], "#a9d8ee", "ice", 24)
    k.lathe((0, 0, 0.34), [(0.32, 0), (0.24, 0.1), (0.16, 0.3), (0.2, 0.7), (0.28, 0.8), (0.62, 0.95), (0.68, 1.02), (0.6, 1.02), (0.5, 0.95)], pale, sides=16)
    k.lathe((0, 0, 1.28), [(0.58, 0), (0.58, 0.04)], "#bfe4f5", "ice", 16)
    k.lathe((0, 0, 1.3), [(0.14, 0), (0.09, 0.2), (0.12, 0.42), (0.32, 0.52), (0.35, 0.57), (0.28, 0.57)], pale, sides=14)
    k.lathe((0, 0, 1.85), [(0.1, 0), (0.05, 0.14), (0.09, 0.2), (0.07, 0.3), (0.005, 0.4)], BRASS, "metal", 12)
    rng = random.Random(6)
    for ring, z, count, long in ((0.66, 1.33, 26, 0.55), (0.34, 1.84, 15, 0.3)):
        for i in range(count):
            a = tau * i / count
            x, y = cos(a) * ring, sin(a) * ring
            k.rod((x, y, z), (x, y, z - rng.uniform(0.3, 1) * long), 0.032, "#d5effb", "ice", 5, 0.003)
    for i in range(8):
        a = tau * i / 8 + 0.2
        k.ball((cos(a) * 1.15, sin(a) * 1.15, 0.5), (0.2, 0.2, 0.05), SNOW, sides=8)
        k.lathe((cos(a + 0.39) * 1.16, sin(a + 0.39) * 1.16, 0.5), [(0.04, 0), (0.04, 0.12)], "#ffd98f", "glow", 6)


def snowman(k):
    k.ball((0, 0, 0.36), (0.42, 0.42, 0.38), SNOW, sides=18)
    k.ball((0, 0, 0.88), 0.29, SNOW, sides=16)
    k.ball((0, 0, 1.28), 0.21, SNOW, sides=16)
    k.rod((0, -0.19, 1.28), (0, -0.46, 1.25), 0.035, "#f08a24", sides=8, tip=0.004)
    for x, z in ((-0.075, 1.35), (0.075, 1.35)):
        k.ball((x, -0.185, z), 0.024, "#17121c", sides=7)
    for i in range(5):
        a = (i - 2) * 0.33
        k.ball((sin(a) * 0.12, -0.19, 1.225 - cos(a) * 0.045), 0.014, "#17121c", sides=5)
    for z in (0.78, 0.9, 1.0):
        k.ball((0, -0.285 + abs(z - 0.88) * 0.12, z), 0.024, "#17121c", sides=6)
    k.hoop((0, 0, 1.1), 0.18, 0.055, TEAL, sides=16)
    k.box((0.13, -0.25, 0.8), (0.1, 0.04, 0.3), TEAL)
    k.lathe((0, 0, 1.43), [(0.27, 0), (0.27, 0.025), (0.16, 0.035), (0.17, 0.3)], "#26222b", sides=16)
    k.hoop((0, 0, 1.49), 0.163, 0.02, RED, sides=14)
    for side in (-1, 1):
        k.pipe([(side * 0.24, 0, 0.95), (side * 0.5, -0.06, 1.12), (side * 0.64, -0.06, 1.3)], 0.018, OAK, sides=5)
        k.rod((side * 0.52, -0.06, 1.14), (side * 0.68, -0.08, 1.12), 0.012, OAK, sides=5)


def mailbox(k):
    k.lathe((0, 0, 0), [(0.25, 0), (0.25, 0.1), (0.22, 0.13), (0.22, 1.12), (0.26, 1.16), (0.26, 1.24), (0.2, 1.31), (0.04, 1.36)], RED, sides=18)
    k.lathe((0, 0, 1.28), [(0.21, 0), (0.15, 0.09), (0.02, 0.12)], SNOW, sides=14)
    k.box((0, -0.215, 0.98), (0.28, 0.05, 0.045), "#17121c", bevel=0.008)
    k.box((0, -0.225, 1.03), (0.32, 0.06, 0.03), RED)
    k.box((0, -0.215, 0.7), (0.18, 0.03, 0.2), CREAM, bevel=0.008)
    k.box((0, -0.22, 0.3), (0.26, 0.02, 0.34), "#a92b23", bevel=0.008)


def planter(k):
    k.box((0, 0, 0), (0.46, 0.46, 0.4), OAK, bevel=0.02)
    for z in (0.05, 0.3):
        k.box((0, 0, z), (0.49, 0.49, 0.06), IRON, "metal", 0.01)
    for i, (r, z) in enumerate(((0.3, 0.42), (0.25, 0.66), (0.18, 0.88), (0.1, 1.06))):
        k.lathe((0, 0, z), [(r, 0), (r * 0.94, 0.05), (r * 0.3, 0.3)], PINE if i % 2 else "#376b49", sides=11)
        for j in range(5):
            a = tau * j / 5 + i
            k.ball((cos(a) * r * 0.86, sin(a) * r * 0.86, z + 0.06), 0.028, "#ffd98f" if (i + j) % 2 else RED, "glow" if (i + j) % 2 else "paint", 6)
    k.ball((0, 0, 1.4), 0.05, BRASS, "metal", 8)


def bicycle(k):
    side = Matrix.Rotation(pi / 2, 3, "X")
    for x in (-0.52, 0.52):
        k.hoop((x, 0, 0.34), 0.31, 0.024, "#22252b", turn=side, sides=20)
        k.hoop((x, 0, 0.34), 0.28, 0.01, CREAM, turn=side, sides=20)
        for i in range(8):
            a = pi * i / 8
            k.rod((x + cos(a) * 0.28, 0, 0.34 + sin(a) * 0.28), (x - cos(a) * 0.28, 0, 0.34 - sin(a) * 0.28), 0.004, "#aab4ba", "metal", 3)
    frame = "#2a8a80"
    for a, b in [((-0.52, 0.34), (-0.08, 0.32)), ((-0.52, 0.34), (-0.2, 0.74)), ((-0.08, 0.32), (-0.22, 0.86)), ((-0.08, 0.32), (0.36, 0.74)), ((-0.19, 0.72), (0.35, 0.78)), ((0.52, 0.34), (0.33, 0.95))]:
        k.rod((a[0], 0, a[1]), (b[0], 0, b[1]), 0.02, frame, sides=7)
    k.box((-0.24, 0, 0.86), (0.24, 0.13, 0.06), OAK, bevel=0.025)
    k.pipe([(0.26, -0.24, 0.96), (0.35, -0.12, 0.98), (0.33, 0, 0.95), (0.35, 0.12, 0.98), (0.26, 0.24, 0.96)], 0.014, "#aab4ba", "metal")
    k.box((0.56, 0, 0.68), (0.28, 0.32, 0.2), "#c08a55", bevel=0.03)
    for i in range(5):
        k.ball((0.48 + 0.045 * i, 0.08 * (-1) ** i, 0.9), 0.05, [CREAM, RED, PINE][i % 3], sides=7)
    k.hoop((-0.08, 0, 0.32), 0.08, 0.012, BRASS, "metal", side, 12)
    k.rod((-0.1, 0.02, 0.3), (-0.2, 0.2, 0), 0.012, IRON, sides=5)


PIECES = {"cafe": cafe, "cafe-set": cafe_set, "bench": bench, "street-lamp": street_lamp, "stall": stall, "fountain": fountain,
          "snowman": snowman, "mailbox": mailbox, "planter": planter, "bicycle": bicycle}


def photograph(obj, name):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 640, 560
    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.30, 0.33, 0.45, 1)
    scene.world = world
    size = max(obj.dimensions)
    middle = Vector((0, 0, obj.dimensions.z * 0.5))
    made = []
    for at, power, tint in [((-1.2, -1.8, 2), 60, (1, 0.93, 0.84)), ((1.6, 1, 1.5), 50, (0.65, 0.78, 1))]:
        lamp = bpy.data.lights.new("Lamp", "AREA")
        lamp.energy, lamp.size, lamp.color = power * size * size, size, tint
        light = bpy.data.objects.new("Lamp", lamp)
        light.location = Vector(at) * size
        light.rotation_euler = (middle - light.location).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(light)
        made.append(light)
    camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.location = middle + Vector((0.75, -1.75, 0.55)) * size
    camera.rotation_euler = (middle - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(PREVIEW / f"street-{name}.png")
    bpy.ops.render.render(write_still=True)
    for thing in made + [camera]:
        bpy.data.objects.remove(thing, do_unlink=True)


for name, make in PIECES.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kit = Kit()
    make(kit)
    piece = kit.build(name)
    if PREVIEW:
        photograph(piece, name)
    bpy.ops.export_scene.gltf(filepath=str(OUT / f"{name}.glb"), export_format="GLB", export_vertex_color="ACTIVE", export_texcoords=False, export_animations=False)
    print("STREET", name, sum(len(p.vertices) - 2 for p in piece.data.polygons), "triangles", [round(x, 2) for x in piece.dimensions])
