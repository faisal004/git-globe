"""Sculpt, rig and animate Git Globe's cast: one hero and four neighbours.

Everything is original and built from code, so there is no source file to lose.

    Blender -b --factory-startup --python assets/blender/build_cast.py -- [preview folder]

Characters face -Y in Blender, which is +Z in the game. Their left is +X.
"""
from math import cos, exp, pi, radians, sin, tau
from pathlib import Path
import random
import sys

import bpy
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

OUT = Path(__file__).resolve().parents[2] / "public" / "models"
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PREVIEW = Path(ARGS[0]) if ARGS else None
FPS = 30

HEAD = Vector((0, -0.005, 1.25))
SKULL = Vector((0.272, 0.252, 0.262))

BONES = {
    "hips": ((0, 0, 0.50), (0, 0, 0.60), None),
    "spine": ((0, 0, 0.60), (0, 0, 0.76), "hips"),
    "chest": ((0, 0, 0.76), (0, 0, 0.95), "spine"),
    "head": ((0, 0, 0.97), (0, 0, 1.30), "chest"),
    "tailA1": ((0.10, 0.13, 0.95), (0.10, 0.31, 0.95), "chest"),
    "tailA2": ((0.10, 0.31, 0.95), (0.10, 0.45, 0.95), "tailA1"),
    "tailA3": ((0.10, 0.45, 0.95), (0.10, 0.60, 0.95), "tailA2"),
    "tailB1": ((-0.03, 0.13, 0.96), (-0.03, 0.31, 0.96), "chest"),
    "tailB2": ((-0.03, 0.31, 0.96), (-0.03, 0.42, 0.96), "tailB1"),
}
for side, k in (("L", 1), ("R", -1)):
    BONES |= {
        f"arm{side}": ((k * 0.165, 0, 0.885), (k * 0.255, 0, 0.72), "chest"),
        f"fore{side}": ((k * 0.255, 0, 0.72), (k * 0.33, 0, 0.565), f"arm{side}"),
        f"hand{side}": ((k * 0.33, 0, 0.565), (k * 0.37, 0, 0.475), f"fore{side}"),
        f"thigh{side}": ((k * 0.092, 0, 0.50), (k * 0.096, -0.004, 0.29), "hips"),
        f"shin{side}": ((k * 0.096, -0.004, 0.29), (k * 0.098, 0, 0.10), f"thigh{side}"),
        f"foot{side}": ((k * 0.098, 0, 0.10), (k * 0.098, -0.11, 0.03), f"shin{side}"),
    }


def color(value):
    """sRGB hex to linear."""
    parts = [int(value[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return Vector([c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts])


def smooth(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Sculpt:
    """Collects rounded parts, each with its own colour, material and bone weights."""

    def __init__(self, detail):
        self.detail = detail
        self.verts, self.faces, self.cols, self.weights, self.mats = [], [], [], [], []

    def n(self, count, least=5):
        return max(least, round(count * self.detail))

    def add(self, verts, faces, tint, bone, mat="cloth"):
        start = len(self.verts)
        for v in verts:
            v = Vector(v)
            self.verts.append(v)
            self.cols.append(tint(v) if callable(tint) else color(tint))
            self.weights.append(bone(v) if callable(bone) else {bone: 1})
        self.faces += [[start + i for i in f] for f in faces]
        self.mats += [mat] * len(faces)

    def rings(self, rings, tint, bone, mat="cloth"):
        """Skins a list of equally sized rings, closing both ends."""
        size = len(rings[0])
        verts = [v for ring in rings for v in ring]
        faces = []
        for r in range(len(rings) - 1):
            for i in range(size):
                j = (i + 1) % size
                faces.append((r * size + i, r * size + j, (r + 1) * size + j, (r + 1) * size + i))
        for ring, flip in ((0, True), (len(rings) - 1, False)):
            verts.append(sum((Vector(v) for v in rings[ring]), Vector()) / size)
            for i in range(size):
                j = (i + 1) % size
                a, b = ring * size + i, ring * size + j
                faces.append((b, a, len(verts) - 1) if flip else (a, b, len(verts) - 1))
        self.add(verts, faces, tint, bone, mat)

    def ball(self, at, radii, tint, bone, mat="cloth", turn=None, square=1.0, seg=20, shape=None):
        """An ellipsoid. square below 1 pushes it towards a rounded box."""
        around, up = self.n(seg, 8), self.n(seg * 0.6, 6)
        at, radii = Vector(at), Vector(radii)
        turn = turn or Matrix.Identity(3)

        def power(c):
            return (abs(c) ** square) * (1 if c >= 0 else -1)

        rings = []
        for r in range(up):
            el = -pi / 2 + pi * (r + 0.35) / (up - 0.3)
            ring = []
            for i in range(around):
                az = tau * i / around
                v = Vector((power(cos(el)) * power(cos(az)), power(cos(el)) * power(sin(az)), power(sin(el))))
                if shape:
                    v = shape(v)
                ring.append(at + turn @ Vector((v.x * radii.x, v.y * radii.y, v.z * radii.z)))
            rings.append(ring)
        self.rings(rings, tint, bone, mat)

    def tube(self, path, radius, tint, bone, mat="cloth", flat=1.0, seg=12, side=(1, 0, 0)):
        """A tube along a path. radius takes 0..1; flat squashes it across `side`."""
        path = [Vector(p) for p in path]
        around = self.n(seg, 5)
        rings = []
        for i, p in enumerate(path):
            along = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            u = Vector(side) - along * along.dot(Vector(side))
            if u.length < 1e-4:
                u = along.orthogonal()
            u.normalize()
            w = along.cross(u)
            r = radius(i / (len(path) - 1)) if callable(radius) else radius
            rings.append([p + u * cos(tau * k / around) * r + w * sin(tau * k / around) * r * flat for k in range(around)])
        self.rings(rings, tint, bone, mat)

    def hoop(self, at, rx, ry, thick, tint, bone, mat="cloth", turn=None, seg=32, ring=8, wave=None):
        around, small = self.n(seg, 10), self.n(ring, 5)
        at, turn = Vector(at), turn or Matrix.Identity(3)
        verts, faces = [], []
        for i in range(around):
            a = tau * i / around
            t = thick * (wave(a) if wave else 1)
            for k in range(small):
                b = tau * k / small
                verts.append(at + turn @ Vector((cos(a) * (rx + cos(b) * t), sin(a) * (ry + cos(b) * t), sin(b) * t)))
                faces.append((i * small + k, ((i + 1) % around) * small + k,
                              ((i + 1) % around) * small + (k + 1) % small, i * small + (k + 1) % small))
        self.add(verts, faces, tint, bone, mat)

    def build(self, name, materials):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        names = list(dict.fromkeys(self.mats))
        for mat in names:
            mesh.materials.append(materials[mat])
        for polygon, mat in zip(mesh.polygons, self.mats):
            polygon.material_index = names.index(mat)
            polygon.use_smooth = True
        mesh.update()
        shade = self.occlusion([v.normal.copy() for v in mesh.vertices])
        layer = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        for i, c in enumerate(self.cols):
            layer.data[i].color = (*[x * shade[i] for x in c], 1)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        for bone in BONES:
            obj.vertex_groups.new(name=bone)
        for i, weights in enumerate(self.weights):
            for bone, w in weights.items():
                if w > 0.004:
                    obj.vertex_groups[bone].add([i], w, "REPLACE")
        return obj

    def occlusion(self, normals):
        """Soft contact shading in the vertex colours: folds, collar and hairline."""
        tree = BVHTree.FromPolygons(self.verts, self.faces)
        rng = random.Random(4)
        rays = []
        while len(rays) < 28:
            v = Vector([rng.uniform(-1, 1) for _ in range(3)])
            if 0.1 < v.length < 1:
                rays.append(v.normalized())
        shade = []
        for v, normal in zip(self.verts, normals):
            total = 0
            for ray in rays:
                direction = (normal * 1.02 + ray).normalized()
                hit = tree.ray_cast(v + normal * 0.004, direction, 0.16)
                total += 0 if hit[0] is None else 1 - hit[3] / 0.16
            shade.append(1 - 0.62 * min(1, total / len(rays) * 1.25))
        return shade


# Bone weights ---------------------------------------------------------------

def torso(v):
    a, b = smooth(0.54, 0.66, v.z), smooth(0.70, 0.84, v.z)
    # Skirts of long coats follow the legs, so they fold into a lap when sitting.
    skirt = 0.96 * (1 - smooth(0.40, 0.53, v.z))
    left = smooth(-0.07, 0.07, v.x)
    return {"hips": (1 - a) * (1 - skirt), "thighL": (1 - a) * skirt * left, "thighR": (1 - a) * skirt * (1 - left),
            "spine": a * (1 - b), "chest": a * b}


def limb(names, joints, soft):
    """Blends along a chain, using distance down the limb (z)."""
    def weigh(v):
        a = 1 - smooth(joints[0] - soft, joints[0] + soft, v.z)
        b = 1 - smooth(joints[1] - soft, joints[1] + soft, v.z)
        return {names[0]: 1 - a, names[1]: a * (1 - b), names[2]: a * b}
    return weigh


def tail(names, cuts):
    def weigh(v):
        left, out = 1.0, {}
        for name, cut in zip(names, cuts + [None]):
            w = left if cut is None else left * (1 - smooth(cut - 0.045, cut + 0.045, v.y))
            out[name] = w
            left -= w
        return out
    return weigh


# Shared anatomy -------------------------------------------------------------

def skull_point(az, el, lift=1.0):
    """A point on the head. az 0 is the nose, positive is the character's left."""
    d = Vector((sin(az) * cos(el), -cos(az) * cos(el), sin(el)))
    return HEAD + Vector((d.x * SKULL.x, d.y * SKULL.y, d.z * SKULL.z)) * lift


def facing(az, el):
    """Turns a disc's flat -Y side to sit on the head at az, el."""
    return (Matrix.Rotation(az, 3, "Z") @ Matrix.Rotation(-el, 3, "X"))


def head(s, look):
    skin = color(look["skin"])
    blush = color(look["blush"])

    def shape(v):
        # A soft chin, full cheeks and a rounder back.
        low = smooth(0.05, -1, v.z)
        cheek = exp(-((v.z + 0.32) / 0.26) ** 2) * smooth(0.1, -0.7, v.y)
        return Vector((v.x * (1 - 0.2 * low + 0.07 * cheek), v.y * (1 - 0.07 * low), v.z * (1 - 0.03 * low)))

    def tint(v):
        d = min((v - skull_point(k * 0.62, -0.3)).length for k in (-1, 1))
        return skin.lerp(blush, 0.72 * exp(-(d / 0.062) ** 2))

    s.ball(HEAD, SKULL, tint, "head", "skin", seg=44, shape=shape)
    s.tube([(0, 0, 0.90), (0, 0, 0.96), (0, 0, 1.03)], 0.078, look["skin"], "chest", "skin")
    for k in (-1, 1):
        s.ball(HEAD + Vector((k * 0.272, 0.01, -0.035)), (0.026, 0.045, 0.058), tint, "head", "skin", seg=14)
    s.ball(skull_point(0, -0.17, 1.03), (0.027, 0.026, 0.022), lambda v: skin.lerp(blush, 0.45), "head", "skin", seg=14)


def eyes(s, look, big):
    for k in (-1, 1):
        az, el = k * 0.37, -0.02
        turn = facing(az, el)

        def place(x, y, z):
            return skull_point(az, el, 0.985) + turn @ Vector((x, y, z))

        if big:
            s.ball(place(0, 0, 0), (0.057, 0.022, 0.072), "#fffdf8", "head", "gloss", turn, seg=24)
            s.ball(place(-k * 0.014, -0.0135, -0.004), (0.041, 0.0135, 0.052), look["eye"], "head", "gloss", turn, seg=22)
            s.ball(place(-k * 0.015, -0.0185, -0.003), (0.025, 0.0115, 0.034), "#120d18", "head", "gloss", turn, seg=18)
            s.ball(place(-0.022, -0.028, 0.024), (0.011, 0.005, 0.013), "#ffffff", "head", "gloss", turn, seg=10)
            s.ball(place(0.010, -0.0285, -0.022), (0.006, 0.004, 0.007), "#ffffff", "head", "gloss", turn, seg=8)
            lash = [place(0.061 * sin(a), -0.013 - 0.008 * cos(a), 0.074 * cos(a)) for a in
                    [(-1.25 + 2.5 * i / 10) for i in range(11)]]
            s.tube(lash, lambda t: 0.0075 * (0.45 + 0.55 * sin(pi * t)), look["lash"], "head", "cloth", seg=7)
        else:
            s.ball(place(0, -0.008, 0), (0.024, 0.014, 0.034), "#17121c", "head", "gloss", turn, seg=14)
            s.ball(place(-0.008, -0.021, 0.012), (0.007, 0.004, 0.008), "#ffffff", "head", "gloss", turn, seg=8)
        lift = 0.40 if big else 0.27
        brow = [skull_point(k * (0.19 + 0.36 * i / 6), lift + 0.055 * sin(pi * (0.25 + 0.6 * i / 6)), 1.015) for i in range(7)]
        s.tube(brow, lambda t: 0.013 * (0.55 + 0.6 * sin(pi * min(1, t * 0.8 + 0.2))), look["hair"], "head", seg=8)
    grin = 0.25 if big else 0.17
    mouth = [skull_point(-grin + 2 * grin * i / 10 + 0.02, -0.47 + 0.10 * ((i - 5) / 5) ** 2, 0.985) for i in range(11)]
    s.tube(mouth, lambda t: 0.0085 * (0.5 + 0.6 * sin(pi * t)), "#8c2f35", "head", seg=7)


def scalp(s, look, front=0.62, nape=-0.45, lift=1.085):
    """Hair as a second skin that sinks into the head along a clean hairline."""
    def shape(v):
        toward = max(0.0, -v.y)
        line = nape + (front - nape) * smooth(-0.15, 0.55, toward)
        mask = smooth(line - 0.10, line + 0.07, v.z)
        return v * (0.90 + (lift - 0.90) * mask)
    s.ball(HEAD, SKULL, look["hair"], "head", "hair", seg=44, shape=shape)


def lock(s, look, az, el, length, thick, flow, curl=0.0, tone=1.0):
    """One tapered lock of hair, leaving the scalp and bending along flow."""
    start = skull_point(az, el, 1.0)
    out = (start - HEAD).normalized()
    flow = Vector(flow).normalized()
    path = []
    p = start.copy()
    for i in range(8):
        t = i / 7
        path.append(p.copy())
        p += (out * 0.62 * (1 - t) ** 2 + flow * (0.35 + t) + Vector((0, 0, curl * t))).normalized() * length / 7
    s.tube(path, lambda t: thick * (1 - t ** 2.6) ** 0.8 * (0.9 + 0.5 * t * (1 - t)) + 0.004,
           lambda v: color(look["hair"]) * tone, "head", "hair", flat=0.62, seg=10, side=out.cross(flow))


def legs(s, look):
    for side, k in (("L", 1), ("R", -1)):
        bones = limb((f"thigh{side}", f"shin{side}", f"foot{side}"), (0.29, 0.085), 0.055)
        points = [(k * (0.092 + 0.005 * i / 13), -0.004 * sin(pi * i / 13), 0.535 - 0.40 * i / 13) for i in range(14)]
        s.tube(points, lambda t: 0.094 - 0.030 * smooth(0, 0.75, t) + 0.003 * sin(t * 40) * smooth(0.5, 0.9, t),
               look["legs"], bones, seg=18)
        foot = f"foot{side}"
        low = lambda v, f=foot, h=f"shin{side}": {f: 1 - smooth(0.09, 0.15, v.z), h: smooth(0.09, 0.15, v.z)}
        x = k * 0.098
        s.tube([(x, 0.006, 0.05), (x, 0.004, 0.09), (x, 0.002, 0.14), (x, 0.002, 0.19)], lambda t: 0.069 + 0.007 * t, look["boot"], low, seg=18)
        s.ball((x + k * 0.004, -0.042, 0.052), (0.071, 0.125, 0.056), look["boot"], foot, seg=20, square=0.86)
        s.ball((x + k * 0.004, -0.040, 0.017), (0.078, 0.133, 0.019), look["sole"], foot, seg=20, square=0.7)
        s.hoop((x, 0.002, 0.192), 0.066, 0.066, 0.021, look["trim"], f"shin{side}", seg=22, wave=lambda a: 1 + 0.1 * sin(a * 9))
        if look.get("laces"):
            for i in range(3):
                z = 0.085 + i * 0.027
                y = -0.105 + i * 0.022
                s.tube([(x - 0.03, y + 0.014, z), (x, y - 0.004, z + 0.004), (x + 0.03, y + 0.014, z)], 0.006, look["laces"], low, seg=6)


def arms(s, look, puffy):
    for side, k in (("L", 1), ("R", -1)):
        bones = limb((f"arm{side}", f"fore{side}", f"hand{side}"), (0.72, 0.55), 0.045)
        a, b, c = (Vector(BONES[f"{n}{side}"][0]) for n in ("arm", "fore", "hand"))
        points = [a + (b - a) * (i / 9) for i in range(-1, 9)] + [b + (c - b) * (i / 9) for i in range(10)]
        points[0] = a + Vector((-k * 0.035, 0, 0.022))
        rolls = 5.0
        s.tube(points, lambda t: (0.076 - 0.012 * t) * (1 + (0.085 * abs(sin(t * pi * rolls)) - 0.04 if puffy else 0)),
               look["sleeve"], bones, seg=18)
        hand, along = f"hand{side}", (Vector(BONES[f"hand{side}"][1]) - c).normalized()
        turn = Vector((0, 0, -1)).rotation_difference(along).to_matrix()
        s.hoop(c + along * 0.002, 0.052, 0.052, 0.018, look["cuff"], hand, turn=turn, seg=20)
        s.ball(c + along * 0.062, (0.045, 0.056, 0.066), look["mitten"], hand, turn=turn, seg=18)
        s.ball(c + along * 0.040 + Vector((-k * 0.006, -0.052, 0.004)), (0.021, 0.026, 0.040), look["mitten"], hand,
               turn=turn @ Matrix.Rotation(0.55, 3, "X"), seg=12)


def coat(s, look, puffy, hem):
    depth = 0.80
    around, rows = s.n(40), s.n(44 if puffy else 26)
    profile = [(hem, look.get("flare", 0.205)), (0.52, 0.203), (0.64, 0.186), (0.76, 0.186), (0.85, 0.172), (0.91, 0.130), (0.955, 0.088)]
    rings = []
    for r in range(rows):
        z = hem + (0.955 - hem) * r / (rows - 1)
        for (z0, r0), (z1, r1) in zip(profile, profile[1:]):
            if z0 <= z <= z1 + 1e-6:
                radius = r0 + (r1 - r0) * smooth(z0, z1, z)
        if puffy and z < 0.90:
            radius *= 0.965 + 0.065 * abs(sin(pi * (z - hem) / 0.092)) ** 0.7
        rings.append([(cos(tau * i / around) * radius, sin(tau * i / around) * radius * depth, z) for i in range(around)])
    inner = [(x * 0.86, y * 0.86, z + 0.012) for x, y, z in rings[0]]
    s.rings([inner] + rings, look["coat"], torso)

    def on_front(z, out=1.0):
        for (z0, r0), (z1, r1) in zip(profile, profile[1:]):
            if z0 <= z <= z1 + 1e-6:
                return -(r0 + (r1 - r0) * smooth(z0, z1, z)) * depth * out
        return 0

    s.tube([(0, on_front(z, 1.01), z) for z in [hem + 0.01 + (0.90 - hem) * i / 12 for i in range(13)]],
           0.013, look["zip"], torso, "gloss" if puffy else "cloth", flat=0.6, seg=8)
    for k in (-1, 1):
        s.ball((k * 0.108, -0.132, 0.565), (0.046, 0.022, 0.040), look["pocket"], torso, seg=16, square=0.65,
               turn=Matrix.Rotation(k * 0.62, 3, "Z"))


# The hero -------------------------------------------------------------------

def hero():
    s = Sculpt(1.0)
    look = dict(skin="#eeb088", blush="#e2725c", hair="#5a2a1b", lash="#2a1510", eye="#1f8f7d",
                coat="#ffb21a", sleeve="#ffb21a", pocket="#ef9a0c", zip="#6b3a1e", cuff="#fff1d6", mitten="#d9342b",
                legs="#24304f", boot="#8a4a26", sole="#33211a", trim="#fff1d6", laces="#ffd66b")
    head(s, look)
    eyes(s, look, big=True)
    scalp(s, look, front=0.66, nape=-0.50)
    rng = random.Random(11)
    for row, (el, count, length, thick) in enumerate([(-0.30, 9, 0.11, 0.054), (0.06, 10, 0.15, 0.064), (0.44, 9, 0.17, 0.070), (0.84, 7, 0.18, 0.074), (1.25, 4, 0.17, 0.070)]):
        for i in range(count):
            # Around the back, from ear to ear; higher rows reach further forward.
            reach = 1.55 + 0.32 * row
            az = pi - reach + 2 * reach * (i + (row % 2) * 0.5) / count + rng.uniform(-0.08, 0.08)
            side = sin(az)
            lock(s, look, az, el + rng.uniform(-0.07, 0.07), length * rng.uniform(0.85, 1.2), thick,
                 (side * 0.35 + 0.16, 0.45, -1.0 + row * 0.24), 0.25, rng.uniform(0.86, 1.28))
    # The quiff, brushed up over the goggles.
    for az, el, length, thick, tone in [(-0.42, 0.98, 0.17, 0.055, 1.0), (-0.14, 1.02, 0.23, 0.066, 1.25), (0.18, 1.0, 0.25, 0.068, 1.1), (0.50, 0.96, 0.18, 0.056, 1.3)]:
        lock(s, look, az, el, length, thick, (0.35 + az * 0.3, -0.35, 0.75), 0.1, tone)
    for k in (-1, 1):
        lock(s, look, k * 1.28, 0.16, 0.13, 0.034, (k * 0.1, -0.25, -1), 0, 1.05)

    # Flying goggles pushed up on the forehead.
    tilt = Matrix.Rotation(-0.30, 3, "X")
    centre = HEAD + Vector((0, 0.012, 0.108))
    s.hoop(centre, 0.262, 0.250, 0.017, "#3a2418", "head", turn=tilt, seg=44, ring=8)
    for k in (-1, 1):
        az = k * 0.33
        at = centre + tilt @ Vector((sin(az) * 0.274, -cos(az) * 0.266, 0.006))
        turn = Matrix.Rotation(az, 3, "Z") @ tilt @ Matrix.Rotation(pi / 2, 3, "X")
        s.hoop(at, 0.060, 0.050, 0.017, "#c98a3a", "head", "metal", turn=turn, seg=28, ring=10)
        s.ball(at, (0.058, 0.048, 0.020), lambda v: color("#17b3c4").lerp(color("#8ff3ff"), smooth(1.36, 1.44, v.z)), "head", "gloss", turn=turn, seg=22)
    s.ball(centre + tilt @ Vector((0, -0.268, 0.006)), (0.022, 0.014, 0.012), "#c98a3a", "head", "metal", seg=10)

    coat(s, look, True, 0.445)
    arms(s, look, True)
    legs(s, look)
    s.hoop((0, 0, 0.462), 0.186, 0.150, 0.026, "#fff1d6", torso, seg=44, wave=lambda a: 1 + 0.09 * sin(a * 17))
    # Hood, folded down behind the scarf.
    s.ball((0, 0.100, 0.925), (0.155, 0.075, 0.062), look["pocket"], "chest", seg=24)

    # Scarf: two loops, a knot, and two tails that stream out behind.
    knit = lambda a: 1 + 0.07 * sin(a * 26)
    s.hoop((0, 0.004, 0.955), 0.126, 0.112, 0.046, "#e23a2e", "chest", seg=60, ring=10, turn=Matrix.Rotation(0.08, 3, "X"), wave=knit)
    s.hoop((0, -0.004, 1.002), 0.112, 0.100, 0.040, "#c92c25", "chest", seg=60, ring=10, turn=Matrix.Rotation(-0.10, 3, "X"), wave=knit)
    s.ball((0.065, 0.132, 0.962), (0.055, 0.042, 0.046), "#e23a2e", "chest", seg=16)
    red, cream = color("#e23a2e"), color("#fff1d6")
    for x, z, end, wide, names, cuts in [(0.10, 0.95, 0.60, 0.064, ["tailA1", "tailA2", "tailA3"], [0.31, 0.45]),
                                         (-0.03, 0.96, 0.42, 0.052, ["tailB1", "tailB2"], [0.31])]:
        stripes = lambda v, e=end: cream if 0.045 < e - v.y < 0.075 or 0.10 < e - v.y < 0.115 else red
        steps = 40
        s.tube([(x, 0.13 + (end - 0.13) * i / steps, z) for i in range(steps + 1)],
               lambda t, w=wide: w * (0.72 + 0.28 * smooth(0, 0.3, t)) * (1 + 0.03 * sin(t * 120)), stripes, tail(names, cuts), flat=0.24, seg=14)
        for i in range(5):
            fx = x - wide * 0.75 + wide * 1.5 * i / 4
            s.tube([(fx, end - 0.01, z), (fx, end + 0.018, z), (fx * 1.0, end + 0.04, z)], lambda t: 0.009 * (1 - 0.35 * t), "#fff1d6", names[-1], seg=6)

    # The parachute pack. Its back is a little contribution graph.
    pack = lambda v: {"chest": smooth(0.52, 0.70, v.z), "spine": 1 - smooth(0.52, 0.70, v.z)}
    s.ball((0, 0.222, 0.715), (0.150, 0.088, 0.170), "#1f6f68", pack, seg=34, square=0.55)
    s.ball((0, 0.226, 0.838), (0.158, 0.098, 0.052), "#2a8a80", pack, seg=30, square=0.6)
    s.tube([(-0.175, 0.225, 0.530), (-0.09, 0.225, 0.530), (0, 0.225, 0.530), (0.09, 0.225, 0.530), (0.175, 0.225, 0.530)], 0.052, "#d9b27a", pack, seg=20)
    for k in (-1, 1):
        s.hoop((k * 0.10, 0.225, 0.530), 0.053, 0.053, 0.010, "#6b3a1e", pack, turn=Matrix.Rotation(pi / 2, 3, "Y"), seg=20, ring=6)
        s.ball((k * 0.160, 0.222, 0.680), (0.034, 0.060, 0.075), "#195a55", pack, seg=16, square=0.6)
        strap = [(k * 0.105, 0.165, 0.86), (k * 0.112, 0.10, 0.925), (k * 0.118, 0.0, 0.930), (k * 0.120, -0.095, 0.880), (k * 0.122, -0.150, 0.800),
                 (k * 0.128, -0.155, 0.700), (k * 0.155, -0.115, 0.610), (k * 0.185, 0.0, 0.580), (k * 0.155, 0.150, 0.600)]
        fine = []
        for i in range(len(strap) - 1):
            fine += [Vector(strap[i]).lerp(Vector(strap[i + 1]), j / 3) for j in range(3)]
        s.tube(fine + [strap[-1]], 0.022, "#6b3a1e", torso, flat=0.45, seg=10)
        s.ball((k * 0.122, -0.160, 0.785), (0.026, 0.010, 0.017), "#d8a24a", torso, "metal", seg=10, square=0.5)
    shades = ["glow1", "glow3", "glow2", "glow4", "glow2", "glow1", "glow4", "glow3", "glow4", "glow2", "glow3", "glow1", "glow3", "glow4", "glow2", "glow4"]
    for i, mat in enumerate(shades):
        col, row = i % 4, i // 4
        s.ball((-0.072 + col * 0.048, 0.309, 0.652 + row * 0.044), (0.0185, 0.008, 0.0170), "#ffffff", pack, mat, seg=12, square=0.4)
    return s


# The neighbours -------------------------------------------------------------

def neighbour(name):
    s = Sculpt(0.62)
    looks = {
        "baker": dict(skin="#d99a72", blush="#c96a55", hair="#3b2a24", coat="#7d8fa3", legs="#4a4f5c", boot="#3b3431", scarf="#d8d2c4", hat="#e9e4d8"),
        "grandpa": dict(skin="#edc2a4", blush="#d98672", hair="#e6e3de", coat="#5e6f5b", legs="#5a5148", boot="#3f342d", scarf="#a89a80", hat="#4c5a4a"),
        "student": dict(skin="#8a5a3c", blush="#8d4334", hair="#1f1718", coat="#8c7aa6", legs="#3d4763", boot="#4a4550", scarf="#c9c0d6", hat="#6d5e87"),
        "skater": dict(skin="#f0c6a8", blush="#dd8574", hair="#b5794a", coat="#9c6f6a", legs="#4e5568", boot="#5a4a48", scarf="#d9cfc6", hat="#c4a59b"),
    }
    look = looks[name]
    look |= dict(lash="#1a1414", eye="#333333", sleeve=look["coat"], pocket=look["coat"], zip=look["legs"], cuff=look["scarf"], mitten=look["scarf"],
                 sole="#2a2625", trim=look["scarf"])
    look["flare"] = {"baker": 0.215, "grandpa": 0.222, "student": 0.205, "skater": 0.245}[name]
    head(s, look)
    eyes(s, look, big=False)
    coat(s, look, name == "student", {"baker": 0.40, "grandpa": 0.32, "student": 0.445, "skater": 0.30}[name])
    arms(s, look, name == "student")
    legs(s, look)
    s.hoop((0, 0, 0.965), 0.120, 0.106, 0.048, look["scarf"], "chest", seg=44)

    if name == "grandpa":
        scalp(s, look, front=0.9, nape=-0.55, lift=1.05)
        for i in range(9):
            az = -0.72 + 1.44 * i / 8
            lock(s, look, az, -0.62, 0.12, 0.050, (sin(az) * 0.2, -0.35, -0.9), 0, 0.92 + 0.08 * (i % 2))
        for k in (-1, 1):
            lock(s, look, k * 0.07, -0.31, 0.11, 0.028, (k, -0.15, -0.35), 0.2)
        s.ball(HEAD + Vector((0, 0.01, 0.185)), (0.262, 0.255, 0.105), look["hat"], "head", seg=30, square=0.85)
        s.ball(HEAD + Vector((0, -0.215, 0.150)), (0.17, 0.10, 0.018), look["hat"], "head", seg=24)
    elif name == "baker":
        scalp(s, look, front=0.55, nape=-0.45, lift=1.06)
        s.hoop(HEAD + Vector((0, 0.01, 0.130)), 0.235, 0.225, 0.045, look["hat"], "head", seg=36)
        s.ball(HEAD + Vector((0, 0.015, 0.190)), (0.250, 0.240, 0.150), look["hat"], "head", seg=30)
        s.ball(HEAD + Vector((0, 0.02, 0.365)), (0.062, 0.062, 0.058), look["scarf"], "head", seg=16)
    elif name == "student":
        scalp(s, look, front=0.62, nape=-0.35, lift=1.10)
        rng = random.Random(5)
        for i in range(46):
            el = -0.1 + 1.6 * (i / 46)
            curl = color(look["hair"]).lerp(color("#4a3638"), rng.random() * 0.6)
            s.ball(skull_point(pi + 2.4 * i, max(el, 0.72) if cos(pi + 2.4 * i) > 0.3 else el, 1.09), (0.062,) * 3,
                   lambda v, c=curl: c, "head", "hair", seg=11)
    else:
        scalp(s, look, front=0.58, nape=-0.95, lift=1.09)
        for i in range(13):
            az = pi - 1.6 + 3.2 * i / 12
            lock(s, look, az, -0.15, 0.30, 0.062, (sin(az) * 0.1, 0.12, -1), 0, 0.88 + 0.2 * (i % 2))
        for k in (-1, 1):
            s.ball(HEAD + Vector((k * 0.287, 0.01, -0.02)), (0.040, 0.066, 0.070), look["hat"], "head", seg=16)
        s.tube([HEAD + Vector((sin(a) * 0.297, 0.01, cos(a) * 0.300)) for a in [-1.5 + 3 * i / 14 for i in range(15)]], 0.014, look["hat"], "head", seg=8)
    return s


# Animation ------------------------------------------------------------------
# Degrees about the character's own axes. Forward swings are negative X.

def both(pose, name, x=0, y=0, z=0):
    pose[f"{name}L"] = (x, y, z)
    pose[f"{name}R"] = (x, -y, -z)


def drape(pose, t, back, down, ripple):
    """Scarf tails: `back` is 0 hanging, 1 streaming straight out."""
    hang = 1 - back
    wave = lambda lag, k=1: ripple * sin(tau * t * k - lag)
    pose["tailA1"] = (-14 * hang + down + wave(0) * 0.5, 0, 5 * sin(tau * t))
    pose["tailA2"] = (-62 * hang + wave(1.1), 0, 0)
    pose["tailA3"] = (-16 * hang + wave(2.2) * 1.3, 0, 0)
    pose["tailB1"] = (-10 * hang + down + wave(0.6) * 0.5, 0, -5 * sin(tau * t + 0.7))
    pose["tailB2"] = (-66 * hang + wave(1.8) * 1.2, 0, 0)


def idle(t):
    a, p = tau * t, {}
    breath = sin(a * 2)
    p["hips"] = (0, 1.6 * sin(a), 0)
    p["spine"] = (1.2 * breath, -1.6 * sin(a), 0)
    p["chest"] = (-2 + 1.6 * breath, 0, 0)
    p["head"] = (1 - 1.2 * breath, 2.2 * sin(a + 0.5), 7 * sin(a) + 3 * sin(a * 2))
    both(p, "arm", 4, 13 - 1.5 * breath, 0)
    both(p, "fore", -16, 0, 0)
    both(p, "thigh", 0, -3, 0)
    p["thighL"], p["thighR"] = (0, -3 - 1.6 * sin(a), 0), (0, 3 - 1.6 * sin(a), 0)
    drape(p, t * 2 % 1, 0.1, 0, 4)
    return p, 0


def stride(t, swing, base, bend, arm, elbow, lean, twist, back, hop):
    a, p = tau * t, {}
    for side, k, off in (("L", 1, 0), ("R", -1, pi)):
        q = a + off
        fwd = base + swing * sin(q)
        knee = 9 + bend * max(0, cos(q)) ** 1.3
        p[f"thigh{side}"] = (-fwd, -2 * k, 0)
        p[f"shin{side}"] = (knee, 0, 0)
        # Toes up to land, then pushing off behind.
        p[f"foot{side}"] = (fwd - knee - 12 * max(0, sin(q)) + 34 * max(0, -sin(q)) ** 2, 0, 0)
        p[f"arm{side}"] = (arm * sin(q) + 4, 9 * k, 0)
        p[f"fore{side}"] = (-elbow + 16 * sin(q), 0, -10 * k)
    p["hips"] = (lean * 0.4, 2.5 * cos(a), -twist * sin(a))
    p["spine"] = (lean * 0.4, -1.5 * cos(a), twist * sin(a))
    p["chest"] = (lean * 0.3, 0, twist * 0.9 * sin(a))
    p["head"] = (-lean * 0.75 + 2.5 * cos(2 * a), 0, -twist * 0.8 * sin(a))
    drape(p, 2 * t % 1, back, 6 * back, 6 + 10 * back)
    return p, hop * max(0, cos(2 * (a - pi / 2)))


def walk(t): return stride(t, 27, 3, 42, 26, 24, 3, 6, 0.35, 0.0)
def run(t): return stride(t, 50, 12, 92, 48, 82, 14, 11, 0.95, 0.075)


def jump(t):
    p = {"hips": (4, 0, 0), "spine": (-6, 0, 0), "chest": (-6, 0, 0), "head": (-10, 0, 0)}
    k = 3 * sin(tau * t)
    p["armL"], p["armR"] = (-158 + k, -14, 0), (24, 20 - k, 0)
    p["foreL"], p["foreR"] = (-14, 0, 0), (-58, 0, 0)
    p["thighL"], p["shinL"], p["footL"] = (-74, 0, 0), (88, 0, 0), (18, 0, 0)
    p["thighR"], p["shinR"], p["footR"] = (14, 0, 0), (24, 0, 0), (36, 0, 0)
    drape(p, t, 0.55, -30, 9)
    return p, None


def fall(t):
    a = tau * t
    p = {"hips": (16, 0, 0), "spine": (4, 0, 0), "chest": (-8, 0, 0), "head": (-16, 0, 0)}
    for side, k in (("L", 1), ("R", -1)):
        p[f"arm{side}"] = (-24 + 9 * sin(a + k), k * (-76 + 10 * sin(a * 2 + k)), 0)
        p[f"fore{side}"] = (-20, k * -16, 0)
        p[f"thigh{side}"] = (-26 + 12 * k * sin(a), -13 * k, 0)
        p[f"shin{side}"] = (44 - 12 * k * sin(a), 0, 0)
        p[f"foot{side}"] = (24, 0, 0)
    drape(p, 2 * t % 1, 0.9, 62, 14)
    return p, None


def glide(t):
    a = tau * t
    p = {"hips": (6 + 2 * sin(a), 2.5 * sin(a), 0), "spine": (0, 0, 0), "chest": (-4, 0, 0), "head": (6, 0, 8 * sin(a))}
    for side, k in (("L", 1), ("R", -1)):
        p[f"arm{side}"] = (-8, k * (-126 + 3 * sin(a)), 0)
        p[f"fore{side}"] = (-10, k * -22, 0)
        p[f"thigh{side}"] = (-24 + 9 * sin(a + k * 0.7), -4 * k, 0)
        p[f"shin{side}"] = (32 + 11 * sin(a + k * 0.7 - 0.7), 0, 0)
        p[f"foot{side}"] = (20, 0, 0)
    drape(p, t, 0.8, 16, 11)
    return p, None


def sit(t):
    a = tau * t
    p = {"hips": (-6, 0, 0), "spine": (4, 0, 0), "chest": (1 + sin(a * 2), 0, 0), "head": (-3, 0, 16 * sin(a))}
    for side, k in (("L", 1), ("R", -1)):
        p[f"arm{side}"] = (20, 4 * k, 0)
        p[f"fore{side}"] = (-10, 0, 0)
        p[f"thigh{side}"] = (-84, -7 * k, 0)
        p[f"shin{side}"] = (80 + 10 * k * sin(a * 2), 0, 0)
        p[f"foot{side}"] = (4, 0, 0)
    drape(p, 2 * t % 1, 0.85, 4, 10)
    return p, "seat"


def cheer(t):
    a = tau * t
    hop = max(0, sin(a))
    dip = max(0, -sin(a))
    p = {"hips": (0, 0, 0), "spine": (-4 + 10 * dip, 0, 0), "chest": (-7 + 8 * dip, 0, 0), "head": (-12, 5 * cos(a), 0)}
    for side, k in (("L", 1), ("R", -1)):
        p[f"arm{side}"] = (-10, k * (-122 + 22 * dip), 0)
        p[f"fore{side}"] = (-14 - 34 * dip, k * (-6 - 12 * sin(a * 2)), 0)
        p[f"thigh{side}"] = (-30 * dip - 16 * hop, -7 * k, 0)
        p[f"shin{side}"] = (56 * dip + 42 * hop, 0, 0)
        p[f"foot{side}"] = (-26 * dip + 20 * hop, 0, 0)
    drape(p, t, 0.3 + 0.4 * hop, 20 * dip, 12)
    return p, 0.11 * hop


def talk(t):
    p, lift = idle(t)
    a = tau * t
    p["armR"] = (-32 - 9 * sin(a * 3), -8, 0)
    p["foreR"] = (-74 + 20 * sin(a * 3 + 0.6), 0, 22)
    p["armL"] = (-8 - 8 * max(0, sin(a * 2)), 10, 0)
    p["foreL"] = (-52 - 24 * max(0, sin(a * 2)), 0, 0)
    p["head"] = (3 * sin(a * 4), 4 * sin(a * 2), 6 * sin(a))
    return p, lift


CLIPS = {"Idle": (idle, 120), "Walk": (walk, 32), "Run": (run, 20), "Jump": (jump, 20), "Fall": (fall, 20),
         "Glide": (glide, 80), "Sit": (sit, 120), "Cheer": (cheer, 22), "Talk": (talk, 120)}


def skeleton():
    data = bpy.data.armatures.new("Rig")
    rig = bpy.data.objects.new("Rig", data)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (start, end, parent) in BONES.items():
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = start, end
        if parent:
            bone.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    for bone in rig.pose.bones:
        bone.rotation_mode = "QUATERNION"
    return rig


SOLES = [(s, Vector((k * 0.10, y, 0.0))) for s, k in (("footL", 1), ("footR", -1)) for y in (-0.165, -0.06, 0.08)]


def strike(rig, function, t):
    """Poses the rig, then plants the lowest foot on the ground."""
    pose, lift = function(t)
    for bone in rig.pose.bones:
        x, y, z = pose.get(bone.name, (0, 0, 0))
        turn = Euler((radians(x), radians(y), radians(z))).to_quaternion()
        rest = bone.bone.matrix_local.to_quaternion()
        bone.rotation_quaternion = rest.inverted() @ turn @ rest
        bone.location = (0, 0, 0)
    bpy.context.view_layer.update()
    if lift is None:
        return
    if lift == "seat":
        rise = -0.41
    else:
        lowest = min((rig.pose.bones[n].matrix @ rig.data.bones[n].matrix_local.inverted() @ p).z for n, p in SOLES)
        rise = lift - lowest
    hips = rig.pose.bones["hips"]
    hips.location = hips.bone.matrix_local.to_3x3().inverted() @ Vector((0, 0, rise))
    bpy.context.view_layer.update()


def animate(rig, names):
    rig.animation_data_create()
    for name in names:
        function, frames = CLIPS[name]
        action = bpy.data.actions.new(name)
        rig.animation_data.action = action
        last = {}
        step = 1 if frames < 40 else 4
        for frame in range(0, frames + 1, step):
            strike(rig, function, frame / frames)
            for bone in rig.pose.bones:
                q = bone.rotation_quaternion.copy()
                if bone.name in last and q.dot(last[bone.name]) < 0:
                    q.negate()
                    bone.rotation_quaternion = q
                last[bone.name] = q
                bone.keyframe_insert("rotation_quaternion", frame=frame + 1)
            rig.pose.bones["hips"].keyframe_insert("location", frame=frame + 1)
        track = rig.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 1, action)
        track.mute = True
        rig.animation_data.action = None


def materials():
    made = {}
    # name: roughness, metallic, glow colour, glow strength
    for name, (rough, metal, glow, strength) in {
        "cloth": (0.86, 0, None, 0), "skin": (0.55, 0, None, 0), "hair": (0.6, 0, None, 0), "gloss": (0.12, 0, None, 0), "metal": (0.3, 0.85, None, 0),
        "glow1": (0.5, 0, "#0e4429", 0.6), "glow2": (0.5, 0, "#0a7a3a", 0.9), "glow3": (0.5, 0, "#26a641", 1.2), "glow4": (0.5, 0, "#39f36a", 1.7),
    }.items():
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        shader = mat.node_tree.nodes["Principled BSDF"]
        shader.inputs["Roughness"].default_value = rough
        shader.inputs["Metallic"].default_value = metal
        if glow:
            shader.inputs["Base Color"].default_value = (*color(glow), 1)
            shader.inputs["Emission Color"].default_value = (*color(glow), 1)
            shader.inputs["Emission Strength"].default_value = strength
        else:
            paint = mat.node_tree.nodes.new("ShaderNodeVertexColor")
            paint.layer_name = "Color"
            mat.node_tree.links.new(paint.outputs["Color"], shader.inputs["Base Color"])
        made[name] = mat
    return made


def photograph(rig, name):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 480, 600
    scene.view_settings.view_transform = "AgX"
    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.30, 0.32, 0.45, 1)
    scene.world = world
    for at, power, size, tint in [((-2, -3, 3.5), 170, 2, (1, 0.93, 0.84)), ((2.5, 2, 2.5), 200, 1.5, (0.65, 0.78, 1)), ((3, -2, 1), 40, 3, (1, 0.8, 0.8))]:
        lamp = bpy.data.lights.new("Lamp", "AREA")
        lamp.energy, lamp.size, lamp.color = power, size, tint
        obj = bpy.data.objects.new("Lamp", lamp)
        obj.location = at
        obj.rotation_euler = (Vector((0, 0, 0.8)) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(obj)
    camera = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
    camera.data.lens = 60
    scene.collection.objects.link(camera)
    scene.camera = camera
    shots = [("front", idle, 0, 25), ("back", idle, 0, 200), ("sit", sit, 0, 50), ("stroll", walk, 0.2, 70)]
    if name == "hero":
        shots += [("face", idle, 0, 12), ("walk", walk, 0.2, 80), ("run", run, 0.2, 60), ("runside", run, 0.45, 90), ("jump", jump, 0, 45),
                  ("fall", fall, 0, 150), ("glide", glide, 0, 200), ("cheer", cheer, 0.25, 20)]
    for label, function, t, angle in shots:
        strike(rig, function, t)
        reach, aim = (1.6, 1.24) if label == "face" else (4.4, 0.85)
        a = radians(angle)
        camera.location = (sin(a) * reach, -cos(a) * reach, aim + 0.25)
        camera.rotation_euler = (Vector((0, 0, aim)) - camera.location).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = str(PREVIEW / f"{name}-{label}.png")
        bpy.ops.render.render(write_still=True)


def main():
    for name in ("hero", "baker", "grandpa", "student", "skater"):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.render.fps = FPS
        sculpt = hero() if name == "hero" else neighbour(name)
        rig = skeleton()
        body = sculpt.build(name, materials())
        body.parent = rig
        body.modifiers.new("Rig", "ARMATURE").object = rig
        if PREVIEW:
            photograph(rig, name)
            for obj in list(bpy.context.scene.objects):
                if obj.type in {"LIGHT", "CAMERA"}:
                    bpy.data.objects.remove(obj, do_unlink=True)
        animate(rig, CLIPS if name == "hero" else ("Idle", "Walk", "Talk", "Sit"))
        strike(rig, idle, 0)
        bpy.ops.export_scene.gltf(
            filepath=str(OUT / f"{name}.glb"), export_format="GLB", export_yup=True,
            export_animation_mode="NLA_TRACKS", export_anim_single_armature=False, export_force_sampling=True,
            export_vertex_color="ACTIVE", export_morph=False, export_texcoords=False,
        )
        print("CAST", name, len(body.data.vertices), "vertices", sum(len(p.vertices) - 2 for p in body.data.polygons), "triangles")


if __name__ == "__main__":
    main()
