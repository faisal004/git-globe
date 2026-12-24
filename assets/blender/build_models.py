"""Run with Blender in background mode to rebuild the city's original GLB models."""
from math import cos, pi, sin
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

OUT = Path(__file__).resolve().parents[2] / "public" / "models"
OUT.mkdir(parents=True, exist_ok=True)
TEXTURES = Path(__file__).resolve().parent / "textures"


def material(name, hex_color, metal=0, roughness=0.6, lit=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = next(node for node in mat.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    rgb = [int(hex_color[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    color = tuple(c / 12.92 if c < 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb) + (1,)
    shader.inputs["Base Color"].default_value = mat.diffuse_color = color
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = roughness
    if lit:
        shader.inputs["Emission Color"].default_value = color
        shader.inputs["Emission Strength"].default_value = 1.1
    return mat


def finish(obj, name, mat, smooth=False):
    obj.name = name
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = smooth
    return obj


def photograph(mat, filename, cutout=False):
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    shader = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    image = nodes.new("ShaderNodeTexImage")
    image.image = bpy.data.images.load(str(TEXTURES / filename), check_existing=True)
    links.new(image.outputs["Color"], shader.inputs["Base Color"])
    if cutout:
        threshold = nodes.new("ShaderNodeMath")
        threshold.operation = "GREATER_THAN"
        threshold.inputs[1].default_value = 0.35
        links.new(image.outputs["Alpha"], threshold.inputs[0])
        links.new(threshold.outputs[0], shader.inputs["Alpha"])


def box(name, at, size, mat, bevel=0.004):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    obj = bpy.context.object
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = obj.modifiers.new("Rounded edges", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")
    return finish(obj, name, mat)


def rod(name, start, end, radius, mat, tip=None, sides=12):
    start, end = Vector(start), Vector(end)
    axis = end - start
    bpy.ops.mesh.primitive_cone_add(
        vertices=sides, radius1=radius, radius2=radius if tip is None else tip,
        depth=axis.length, location=(start + end) / 2,
    )
    obj = bpy.context.object
    obj.rotation_euler = axis.to_track_quat("Z", "Y").to_euler()
    return finish(obj, name, mat, smooth=True)


def mesh(name, verts, faces, mats, indices=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    for mat in mats:
        data.materials.append(mat)
    if indices is not None:
        for face, index in zip(data.polygons, indices):
            face.material_index = index
    return obj


def export(name):
    # One draw call per material after export, even when an asset has many modeled details.
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    bpy.context.object.name = name
    bpy.ops.export_scene.gltf(filepath=str(OUT / (name + ".glb")), export_format="GLB", use_selection=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def rolling_stock(engine):
    red = material("Burgundy enamel", "7e201d", 0.36, 0.36)
    ivory = material("Cream enamel", "e3d5b1", 0.1)
    gold = material("Polished brass", "c19247", 0.62, 0.24)
    steel = material("Tire steel", "84939e", 0.66, 0.32)
    black = material("Graphite iron", "252a30", 0.38)
    glass = material("Warm interior", "c89963", roughness=0.27, lit=True)
    headlight = material("Headlamp", "ffda95", lit=True)
    length = 0.36 if engine else 0.37
    box("Underframe", (0, 0, 0.045), (0.172, length, 0.028), black)
    for y in [-length / 2, length / 2]:
        box("Buffer beam", (0, y, 0.054), (0.18, 0.021, 0.026), red)
        sign = 1 if y > 0 else -1
        for x in [-0.062, 0.062]:
            rod("Buffer", (x, y, 0.054), (x, y + sign * 0.021, 0.054), 0.009, black)
        rod("Coupler", (0, y, 0.041), (0, y + sign * 0.035, 0.041), 0.005, steel)

    axles = [-0.095, -0.022, 0.056] if engine else [-0.128, -0.09, 0.09, 0.128]
    for y in axles:
        radius = 0.032 if engine else 0.018
        for sign in [-1, 1]:
            x = sign * 0.053
            rod("Wheel tire", (x, y, radius), (x + sign * 0.016, y, radius), radius, steel, sides=20)
            rod("Wheel hub", (x, y, radius), (x + sign * 0.02, y, radius), radius * 0.8, red if engine else black)
            rod("Axle cap", (x, y, radius), (x + sign * 0.027, y, radius), radius * 0.23, gold if engine else steel)
            if engine:
                for i in range(8):
                    a = i * pi / 4
                    rod("Cast wheel spoke", (x + sign * 0.02, y, radius),
                        (x + sign * 0.02, y + sin(a) * radius * 0.78, radius + cos(a) * radius * 0.78),
                        0.002, black, sides=6)

    if engine:
        rod("Boiler", (0, 0.115, 0.112), (0, -0.139, 0.112), 0.052, red, sides=28)
        rod("Smokebox", (0, -0.105, 0.112), (0, -0.169, 0.112), 0.053, black, sides=28)
        rod("Smokebox door", (0, -0.169, 0.112), (0, -0.177, 0.112), 0.042, black, tip=0.034, sides=28)
        for y in [-0.105, -0.052, 0.008, 0.068]:
            rod("Boiler band", (0, y, 0.112), (0, y + 0.003, 0.112), 0.053, gold, sides=28)
        rod("Chimney", (0, -0.136, 0.152), (0, -0.136, 0.224), 0.017, black, tip=0.013)
        rod("Chimney collar", (0, -0.136, 0.217), (0, -0.136, 0.23), 0.017, gold)
        rod("Steam dome", (0, -0.034, 0.153), (0, -0.034, 0.19), 0.022, gold, tip=0.012)
        box("Cab", (0, 0.108, 0.114), (0.156, 0.11, 0.133), red)
        box("Cab roof", (0, 0.108, 0.182), (0.175, 0.126, 0.019), black, 0.008)
        box("Coal bunker", (0, 0.17, 0.08), (0.146, 0.045, 0.07), black)
        for sign in [-1, 1]:
            x = sign * 0.079
            box("Cab window surround", (x, 0.093, 0.139), (0.004, 0.043, 0.043), gold)
            box("Cab window", (x * 1.05, 0.093, 0.139), (0.003, 0.034, 0.034), glass)
            rod("Boiler grab rail", (sign * 0.054, 0.055, 0.132), (sign * 0.054, -0.15, 0.132), 0.0025, steel)
            rod("Wheel connecting rod", (sign * 0.08, 0.056, 0.038), (sign * 0.08, -0.095, 0.038), 0.004, steel)
        rod("Lamp housing", (0, -0.149, 0.181), (0, -0.172, 0.181), 0.015, black)
        rod("Lamp lens", (0, -0.172, 0.181), (0, -0.174, 0.181), 0.011, headlight)
    else:
        box("Coach shell", (0, 0, 0.113), (0.159, length - 0.014, 0.113), red)
        box("Cream waist", (0, 0, 0.132), (0.162, length - 0.012, 0.066), ivory)
        box("Curved roof", (0, 0, 0.171), (0.179, length, 0.018), black, 0.008)
        box("Roof crown", (0, 0, 0.179), (0.143, length - 0.005, 0.012), black, 0.005)
        for sign in [-1, 1]:
            x = sign * 0.082
            box("Gold waistline", (x, 0, 0.097), (0.003, 0.353, 0.004), gold, 0)
            for i in range(6):
                y = (i - 2.5) * 0.051
                box("Window gasket", (x, y, 0.139), (0.004, 0.043, 0.05), black)
                box("Glazed passenger window", (x * 1.06, y, 0.14), (0.003, 0.036, 0.041), glass)
                box("Window sash", (x * 1.085, y, 0.144), (0.003, 0.038, 0.002), gold, 0)
            for y in [-0.175, 0.175]:
                rod("Entry grab rail", (x, y, 0.068), (x, y, 0.145), 0.002, gold)
    export("locomotive" if engine else "coach")


def tree(pine):
    rand = Random(42 if pine else 53)
    height = 0.55 if pine else 0.46
    bark = material("Photographed bark", "674939")
    photograph(bark, "bark.jpg")
    twig = material("Young bark", "80614c")
    greens = [material("Winter foliage " + str(i), c) for i, c in enumerate(
        ["3b5844", "536b45", "617b52", "7c845a"]
    )]
    if pine:
        greens = [material("Photographed pine sprigs", "ffffff")]
        photograph(greens[0], "pine-needles.png", cutout=True)
    snow = material("Settled snow", "ecf4fd")
    center = [(0, 0, 0), (0.012, 0.006, height * 0.35), (-0.005, 0.012, height * 0.72), (0, 0.009, height)]
    for i in range(3):
        rod("Tapered trunk", center[i], center[i + 1], (0.019, 0.013, 0.008)[i],
            bark, (0.013, 0.008, 0.001)[i], 9)

    verts, faces, indices = [], [], []
    for row in range(7):
        z = height * (0.29 + row * 0.097)
        for branch in range(4):
            angle = branch * 2 * pi / 4 + row * 1.17 + rand.uniform(-0.2, 0.2)
            reach = (0.18 * (1 - row * 0.104) if pine else 0.18 * sin((row + 1) * pi / 10))
            reach *= rand.uniform(0.8, 1.18)
            tip = Vector((reach * cos(angle), reach * sin(angle), z + (0.025 if pine else 0.075)))
            hub = Vector((0.003, 0.01, z))
            rod("Crown branch", hub, tip, reach * 0.028, twig, 0.0008, 6)
            lateral = Vector((-sin(angle), cos(angle), 0))
            for j in range(6):
                for sign in [-1, 1]:
                    base = hub.lerp(tip, 0.22 + j * 0.14)
                    stem = base + lateral * sign * reach * (0.39 - j * 0.042) + Vector((0, 0, rand.uniform(0.008, 0.027)))
                    if pine:
                        shoot = (stem - base).normalized()
                        tip_card = stem + shoot * rand.uniform(0.012, 0.027)
                        right = shoot.cross(Vector((0, 0, 1))).normalized()
                        for tilt in [-0.58, 0.58]:
                            half = (right + Vector((0, 0, tilt))) * (tip_card - base).length * 0.24
                            idx = len(verts)
                            verts.extend([base - half, base + half, tip_card + half, tip_card - half])
                            faces.append((idx, idx + 1, idx + 2, idx + 3))
                            indices.append(0)
                    else:
                        for k in range(6):
                            root = base.lerp(stem, (k + 1) / 6)
                            a = angle + rand.uniform(-pi, pi)
                            span = rand.uniform(0.01, 0.023)
                            end = root + Vector((cos(a) * span, sin(a) * span, rand.uniform(0.003, span)))
                            cross = Vector((-sin(a), cos(a), rand.uniform(-0.35, 0.35))) * span * 0.29
                            idx = len(verts)
                            verts.extend([
                                root, root.lerp(end, 0.31) + cross * 0.8, root.lerp(end, 0.65) + cross,
                                end, root.lerp(end, 0.65) - cross, root.lerp(end, 0.31) - cross,
                                root.lerp(end, 0.48) + Vector((0, 0, 0.002)),
                            ])
                            face_color = rand.randrange(4)
                            for index in range(6):
                                faces.append((idx + index, idx + (index + 1) % 6, idx + 6))
                                indices.append(face_color)
                    if pine and (j + row + branch) % 5 == 0:
                        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1, location=stem + Vector((0, 0, 0.007)))
                        obj = bpy.context.object
                        obj.scale = (0.019, 0.014, 0.008)
                        finish(obj, "Snow on needles", snow, True)
    for mat in greens:
        mat.use_backface_culling = False
    crown = mesh("Needles" if pine else "Leaves", verts, faces, greens, indices)
    if pine:
        uv = crown.data.uv_layers.new(name="UVMap")
        for face in crown.data.polygons:
            for index, coord in zip(face.loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]):
                uv.data[index].uv = coord
    export("pine" if pine else "street-tree")


def parachute():
    navy = material("Midnight blue nylon", "133e5f", roughness=0.84)
    mint = material("Alpine turquoise nylon", "50dac5", roughness=0.78)
    ivory = material("Warm white nylon", "ecddbf")
    cord = material("Suspension cord", "e9e4d4")
    verts, faces, materials = [], [], []
    panels, ribs, depth = 9, 5, 14

    def point(u, v, scallop):
        return (u * 0.36, (v - 0.44) * 0.29, 0.36 + 0.085 * (1 - u * u)
                + 0.056 * sin(v * pi) + scallop * 0.012 + (0.5 - v) * 0.028)

    for panel in range(panels):
        offset = len(verts)
        for i in range(ribs + 1):
            u = 2 * (panel + i / ribs) / panels - 1
            for j in range(depth + 1):
                verts.append(point(u, j / depth, sin(i * pi / ribs)))
        for i in range(ribs):
            for j in range(depth):
                n = offset + i * (depth + 1) + j
                faces.append((n, n + depth + 1, n + depth + 2, n + 1))
                materials.append(0 if j > 11 or panel in (0, 8) else 2 if panel in (2, 6) else 1)
    canopy = mesh("Nine-cell ram-air canopy", verts, faces, [navy, mint, ivory], materials)
    for face in canopy.data.polygons:
        face.use_smooth = True
    for side in [-1, 1]:
        for panel in [0.24, 0.51, 0.77, 0.99]:
            for v in [0.12, 0.86]:
                rod("Line", (side * 0.047, 0, 0.118), point(side * panel, v, 0), 0.0009, cord, sides=5)
        rod("Riser", (side * 0.023, 0, 0.10), (side * 0.047, 0, 0.118), 0.002, navy, sides=6)
    export("parachute")


if __name__ == "__main__":
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    rolling_stock(True)
    rolling_stock(False)
    tree(True)
    tree(False)
    parachute()
