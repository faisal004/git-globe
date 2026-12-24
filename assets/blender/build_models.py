"""Run with Blender in background mode to rebuild the city's original GLB models."""
from math import cos, pi, sin
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

OUT = Path(__file__).resolve().parents[2] / "public" / "models"
OUT.mkdir(parents=True, exist_ok=True)
TEXTURES = Path(__file__).resolve().parent / "textures"


def material(name, hex_color, metal=0, roughness=0.6, lit=False, emission_strength=1.1):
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
        shader.inputs["Emission Strength"].default_value = emission_strength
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


def box(name, at, size, mat, bevel=0.004, *, segments=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    obj = bpy.context.object
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = obj.modifiers.new("Rounded edges", "BEVEL")
        mod.width = bevel
        mod.segments = segments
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


def export(name, *, centered=False):
    # One draw call per material after export, even when an asset has many modeled details.
    bpy.ops.object.select_all(action="SELECT")
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    bpy.context.object.name = name
    if centered:
        bpy.context.scene.cursor.location = (0, 0, 0)
        bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    bpy.ops.export_scene.gltf(filepath=str(OUT / (name + ".glb")), export_format="GLB", use_selection=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def pebble(name, at, size, mat, segments=12, rings=6):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1, location=at)
    obj = bpy.context.object
    obj.scale = tuple(d / 2 for d in size)
    return finish(obj, name, mat, True)


def bead(name, at, size, mat):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1, location=at)
    obj = bpy.context.object
    obj.scale = tuple(d / 2 for d in size)
    return finish(obj, name, mat, True)


def ring_profile(name, at, profile, mat, axis="X", sides=24):
    """Revolve a closed (axial offset, radius) profile around X, Y or Z."""
    rotations = {"X": (0, 1, 2), "Y": (2, 0, 1), "Z": (1, 2, 0)}
    verts = []
    for offset, radius in profile:
        for i in range(sides):
            angle = i * 2 * pi / sides
            point = (offset, radius * cos(angle), radius * sin(angle))
            verts.append(tuple(c + point[j] for c, j in zip(at, rotations[axis])))
    faces = []
    for row in range(len(profile)):
        a = row * sides
        b = (row + 1) % len(profile) * sides
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((a + i, a + j, b + j, b + i))
    obj = mesh(name, verts, faces, [mat])
    for face in obj.data.polygons:
        face.use_smooth = True
    return obj


def carriage_roof(name, center, half_length, profile, mat):
    """Extrude the rounded roof cross-section along the carriage."""
    x, y, z = center
    count = len(profile)
    verts = [(x + u, y + end, z + v) for end in (-half_length, half_length) for u, v in profile]
    faces = [tuple(range(count)), tuple(reversed(range(count, count * 2)))]
    faces.extend((i, i + count, (i + 1) % count + count, (i + 1) % count) for i in range(count))
    return mesh(name, verts, faces, [mat])


def rolling_stock(engine):
    red = material("Cranberry enamel", "a4362c", 0.06, 0.36)
    cream = material("Warm cream", "e7d4a8", roughness=0.58)
    brass = material("Honey brass", "db9a42", 0.46, 0.32)
    iron = material("Blue charcoal iron", "292d38", 0.26, 0.47)
    snow = material("Porcelain snow", "eff6ff", roughness=0.74)
    glow = material("Amber lamps", "ffc57c", roughness=0.36, lit=True, emission_strength=2.2)
    teal = material("Deep teal paint", "286057", roughness=0.47)
    leather = material("Chestnut leather", "673c2b", roughness=0.75)
    end = 0.215 if engine else 0.22
    frame_end = 0.182 if engine else 0.186
    wheel_z = 0.032 if engine else 0.019

    box("Underframe", (0, 0, 0.042), (0.098 if engine else 0.151, frame_end * 2, 0.021), iron)
    for side in (-1, 1):
        y = side * frame_end
        box("Buffer beam", (0, y, 0.052), (0.18, 0.017, 0.021), red)
        rod("Coupling shank", (0, y, 0.042), (0, side * (end - 0.01), 0.042), 0.0047, iron, sides=10)
        box("Coupler knuckle", (0, side * (end - 0.005), 0.042), (0.019, 0.01, 0.012), iron, 0.002)
        for x in (-0.061, 0.061):
            rod("Spring buffer", (x, y, 0.051), (x, side * (end - 0.011), 0.051), 0.005, iron, sides=10)
            rod("Buffer face", (x, side * (end - 0.014), 0.051), (x, side * (end - 0.010), 0.051),
                0.0075, brass, sides=12)
        hose = [(0.017, y, 0.049), (0.021, side * (end - 0.015), 0.033),
                (0.027, side * (end - 0.009), 0.032), (0.033, side * (end - 0.009), 0.039)]
        for a, b in zip(hose, hose[1:]):
            rod("Brake hose", a, b, 0.0028, iron, sides=8)

    axles = (-0.078, -0.006, 0.066) if engine else (-0.142, -0.099, 0.099, 0.142)
    for y in axles:
        rod("Axle", (-0.069, y, wheel_z), (0.069, y, wheel_z), 0.004, iron, sides=8)
        for side in (-1, 1):
            x = side * 0.065
            if engine:
                ring_profile("Rounded wheel tire", (x, y, wheel_z),
                             [(-0.006, 0.027), (-0.006, 0.030), (-0.004, 0.032),
                              (0.004, 0.032), (0.006, 0.030), (0.006, 0.027)], iron, sides=20)
                ring_profile("Painted wheel rim", (x, y, wheel_z),
                             [(-0.0047, 0.025), (-0.0047, 0.028), (0.0047, 0.028),
                              (0.0054, 0.0268), (0.0054, 0.025)], red)
                for i in range(9):
                    angle = 2 * pi * i / 9
                    rod("Cast wheel spoke", (x, y, wheel_z),
                        (x, y + 0.026 * cos(angle), wheel_z + 0.026 * sin(angle)),
                        0.0031, red, tip=0.0018, sides=7)
                pebble("Counterweight", (side * 0.069, y - 0.0105, 0.0155),
                       (0.007, 0.021, 0.012), red)
                rod("Wheel hub", (x - 0.005, y, wheel_z), (x + 0.005, y, wheel_z), 0.008, red)
                rod("Axle cap", (x, y, wheel_z), (side * 0.074, y, wheel_z), 0.0045, brass)
                box("Brake shoe", (x, y + 0.027, 0.048), (0.014, 0.008, 0.018), iron, 0.003)
                rod("Brake hanger", (x, y + 0.03, 0.048), (x, y + 0.032, 0.068), 0.0025, iron)
            else:
                ring_profile("Cast coach wheel", (x, y, wheel_z),
                             [(-0.006, 0.003), (-0.006, 0.016), (-0.003, 0.019),
                              (0.003, 0.019), (0.006, 0.016), (0.006, 0.003)], iron, sides=16)
                rod("Bearing cap", (x, y, wheel_z), (side * 0.076, y, wheel_z), 0.0043, brass, sides=10)

    if engine:
        locomotive_body(red, cream, brass, iron, snow, glow, teal, leather, axles)
    else:
        coach_body(red, cream, brass, iron, snow, glow, teal, leather)
    export("locomotive" if engine else "coach", centered=True)


def locomotive_body(red, cream, brass, iron, snow, glow, teal, leather, axles):
    box("Running board deck", (0, -0.011, 0.071), (0.174, 0.349, 0.013), iron)
    rod("Boiler", (0, -0.142, 0.119), (0, 0.094, 0.119), 0.054, red, sides=40)
    rod("Smokebox barrel", (0, -0.174, 0.119), (0, -0.104, 0.119), 0.055, iron, sides=40)
    rod("Smokebox door bevel", (0, -0.174, 0.119), (0, -0.182, 0.119),
        0.050, iron, 0.043, sides=40)
    ring_profile("Smokebox door bead", (0, -0.181, 0.119),
                 [(-0.002, 0.042), (-0.002, 0.044), (0, 0.046), (0.002, 0.044), (0.002, 0.042)],
                 brass, "Y", 36)
    for y in (-0.100, -0.046, 0.017, 0.067):
        rod("Boiler band", (0, y - 0.002, 0.119), (0, y + 0.002, 0.119), 0.055, brass, sides=40)
    for i in range(24):
        angle = i * 2 * pi / 24
        bead("Smokebox door rivet", (0.048 * cos(angle), -0.176, 0.119 + 0.048 * sin(angle)),
               (0.004, 0.004, 0.004), brass)
    for z in (0.102, 0.136):
        box("Door hinge strap", (-0.039, -0.181, z), (0.018, 0.005, 0.005), iron, 0.001)
        rod("Door hinge pin", (-0.046, -0.184, z - 0.005), (-0.046, -0.184, z + 0.005),
            0.0024, brass, sides=8)
    rod("Door latch", (0.027, -0.184, 0.119), (0.041, -0.186, 0.124), 0.0023, brass, sides=10)

    rod("Chimney saddle", (0, -0.136, 0.161), (0, -0.136, 0.184), 0.021, iron, 0.013, sides=28)
    ring_profile("Hollow flared chimney", (0, -0.136, 0),
                 [(0.178, 0.009), (0.178, 0.0145), (0.210, 0.0115), (0.224, 0.015),
                  (0.225, 0.012), (0.212, 0.008)], iron, "Z", 28)
    ring_profile("Chimney crown", (0, -0.136, 0),
                 [(0.222, 0.013), (0.222, 0.016), (0.224, 0.019), (0.228, 0.019),
                  (0.230, 0.016), (0.230, 0.012), (0.228, 0.010)], brass, "Z", 28)
    rod("Steam dome plinth", (0, -0.022, 0.167), (0, -0.022, 0.185), 0.021, brass, 0.017, sides=24)
    pebble("Steam dome crown", (0, -0.022, 0.183), (0.034, 0.034, 0.027), brass, 20, 8)
    for x in (-0.008, 0.008):
        rod("Safety valve", (x, 0.047, 0.165), (x, 0.047, 0.185), 0.0038, brass)
    rod("Steam whistle", (0.022, 0.069, 0.165), (0.022, 0.069, 0.195), 0.0037, brass)
    box("Whistle handle", (0.022, 0.069, 0.191), (0.015, 0.004, 0.004), brass, 0.001)
    rod("Bell yoke", (-0.013, 0.021, 0.195), (0.013, 0.021, 0.195), 0.0021, iron)
    for x in (-0.013, 0.013):
        rod("Bell support", (x * 1.25, 0.021, 0.169), (x, 0.021, 0.195), 0.0023, iron, sides=8)
    ring_profile("Brass bell", (0, 0.021, 0.184),
                 [(-0.008, 0.0085), (-0.008, 0.011), (-0.005, 0.010),
                  (0.001, 0.006), (0.009, 0.004), (0.010, 0.0025), (-0.005, 0.004)], brass, "Z", 20)
    rod("Bell clapper", (0, 0.021, 0.175), (0, 0.021, 0.183), 0.0021, brass, sides=8)

    box("Headlamp mounting block", (0, -0.158, 0.173), (0.023, 0.024, 0.012), iron)
    rod("Headlamp housing", (0, -0.153, 0.186), (0, -0.177, 0.186), 0.014, iron, sides=24)
    rod("Headlamp brass bezel", (0, -0.177, 0.186), (0, -0.181, 0.186), 0.013, brass, sides=24)
    pebble("Headlamp lens", (0, -0.181, 0.186), (0.021, 0.0055, 0.021), glow, 16, 8)

    # Geometric lettering sits on the brass-framed smokebox plate.
    box("Number plate brass frame", (0, -0.180, 0.155), (0.043, 0.008, 0.014), brass, 0.0025)
    box("Number plate enamel inset", (0, -0.184, 0.155), (0.038, 0.002, 0.010), red, 0.0014)
    bpy.ops.object.text_add(location=(0, -0.1851, 0.1521), rotation=(pi / 2, 0, 0))
    text = bpy.context.object
    text.name = "Locomotive number 2026"
    text.data.body = "2026"
    text.data.align_x = "CENTER"
    text.data.size = 0.0089
    text.data.resolution_u = 3
    text.data.extrude = 0.00022
    text.data.materials.append(cream)

    ring_profile("Wreath boughs", (0, -0.188, 0.114),
                 [(-0.003, 0.013), (-0.003, 0.019), (0, 0.022),
                  (0.004, 0.019), (0.004, 0.013)], teal, "Y", 24)
    for i in range(15):
        a = 2 * pi * i / 15
        sprig = pebble("Wreath greenery", (0.018 * cos(a), -0.191, 0.114 + 0.018 * sin(a)),
                       (0.011, 0.008, 0.006), teal, 8, 4)
        sprig.rotation_euler.y = -a + 0.8
        if i % 3 == 0:
            pebble("Wreath berry", (0.019 * cos(a), -0.195, 0.114 + 0.019 * sin(a)),
                   (0.0036, 0.0036, 0.0036), red, 8, 4)
    for side in (-1, 1):
        loop = pebble("Bow loop", (side * 0.006, -0.195, 0.095), (0.012, 0.006, 0.007), red)
        loop.rotation_euler.y = side * -0.32
        tail = box("Bow tail", (side * 0.004, -0.194, 0.0895), (0.004, 0.0025, 0.011), red, 0.001)
        tail.rotation_euler.y = side * -0.46
    pebble("Bow knot", (0, -0.198, 0.094), (0.008, 0.006, 0.008), red)

    box("Cowcatcher crown", (0, -0.193, 0.045), (0.129, 0.01, 0.008), red, 0.002)
    for i in range(-6, 7):
        x = i * 0.009
        rod("Cowcatcher slat", (x, -0.194, 0.045), (x * 1.28, -0.211 + abs(i) * 0.0008, 0.011),
            0.0024, red, sides=6)
    for side in (-1, 1):
        rod("Pilot lower edge", (0, -0.211, 0.011), (side * 0.071, -0.205, 0.011),
            0.0028, iron, sides=8)
        x = side * 0.078
        rod("Piston cylinder", (side * 0.066, -0.159, 0.042), (side * 0.066, -0.126, 0.042),
            0.013, red, sides=18)
        for y in (-0.158, -0.128):
            rod("Cylinder collar", (side * 0.066, y - 0.0025, 0.042),
                (side * 0.066, y + 0.0025, 0.042), 0.0138, brass, sides=18)
        rod("Exposed piston", (side * 0.070, -0.127, 0.042), (side * 0.075, -0.104, 0.042), 0.0028, brass, sides=10)
        box("Crosshead slide", (x, -0.112, 0.042), (0.009, 0.018, 0.010), iron, 0.0018)
        for z in (0.037, 0.048):
            rod("Crosshead guide", (x, -0.129, z), (x, -0.094, z), 0.00135, brass, sides=8)
        for y in axles:
            rod("Crank pin", (side * 0.069, y - 0.005, 0.041), (side * 0.087, y - 0.005, 0.041),
                0.003, brass, sides=10)
        box("Coupling rod", (side * 0.079, -0.011, 0.041), (0.006, 0.154, 0.006), brass, 0.002)
        link = box("Main connecting rod", (side * 0.084, -0.093, 0.0415), (0.005, 0.033, 0.006),
                   cream, 0.0016)
        link.rotation_euler.x = -0.04

        box("Side lantern mount", (side * 0.068, -0.164, 0.087), (0.016, 0.014, 0.019), iron, 0.003)
        box("Side lantern panes", (side * 0.068, -0.168, 0.092), (0.012, 0.012, 0.010), glow, 0.0016)
        box("Side lantern cap", (side * 0.068, -0.167, 0.099), (0.016, 0.016, 0.005), brass, 0.0016)
        rod("Boiler handrail", (side * 0.063, -0.155, 0.142), (side * 0.063, 0.080, 0.142),
            0.0018, brass, sides=10)
        for y in (-0.151, -0.082, -0.010, 0.063):
            rod("Handrail stanchion", (side * 0.046, y, 0.142), (side * 0.063, y, 0.142),
                0.0015, brass, sides=8)
        pipe = [(side * 0.049, -0.112, 0.103), (side * 0.059, -0.095, 0.091),
                (side * 0.059, 0.035, 0.091), (side * 0.057, 0.080, 0.108)]
        for a, b in zip(pipe, pipe[1:]):
            rod("Copper feed pipe", a, b, 0.0022, brass, sides=10)
        for i in range(19):
            bead("Running board rivet", (side * 0.087, -0.158 + i * 0.017, 0.070),
                   (0.0034, 0.0038, 0.0038), brass)
        for x, y, width, length in [(0.071, -0.112, 0.025, 0.045), (0.070, -0.043, 0.026, 0.074),
                                     (0.075, -0.019, 0.017, 0.041), (0.074, 0.036, 0.021, 0.046)]:
            pebble("Snow resting on running board", (side * x, y, 0.077),
                   (width, length, 0.009), snow, 10, 5)
        for index in range(2):
            box("Cab stair", (side * (0.071 + index * 0.009), 0.130, 0.067 - index * 0.016),
                (0.017, 0.042, 0.0055), iron, 0.0014)
            rod("Stair hanger", (side * 0.077, 0.148, 0.072), (side * 0.082, 0.148, 0.051),
                0.0018, brass, sides=8)

    box("Cab floor", (0, 0.119, 0.082), (0.155, 0.123, 0.010), leather)
    box("Cab front bulkhead", (0, 0.082, 0.139), (0.149, 0.012, 0.110), red)
    box("Bunker back", (0, 0.174, 0.115), (0.155, 0.009, 0.063), red)
    box("Coal bunker floor", (0, 0.155, 0.126), (0.139, 0.040, 0.010), iron)
    for side in (-1, 1):
        x = side * 0.075
        for y in (0.085, 0.165):
            box("Open cab post", (x, y, 0.149), (0.012, 0.013, 0.107), red)
            rod("Cab post grab iron", (x * 1.12, y, 0.100), (x * 1.12, y, 0.151),
                0.002, brass, sides=8)
        box("Cab sill", (x, 0.124, 0.091), (0.009, 0.081, 0.012), red, 0.002)
        box("Rear bunker cheek", (x, 0.162, 0.121), (0.009, 0.022, 0.046), red)
        rod("Cab rear step support", (side * 0.052, 0.144, 0.039),
            (side * 0.078, 0.144, 0.061), 0.002, iron, sides=8)
        box("Cab fascia", (x, 0.123, 0.193), (0.009, 0.087, 0.015), cream)
    for x in (-0.046, 0.046):
        box("Rear cab window post", (x, 0.171, 0.170), (0.009, 0.009, 0.061), red, 0.002)
    box("Rear cab header", (0, 0.173, 0.192), (0.145, 0.012, 0.012), cream, 0.002)

    rand = Random(11)
    for i in range(22):
        x = (i % 6 - 2.5) * 0.021 + rand.uniform(-0.004, 0.004)
        y = 0.140 + (i // 6) * 0.005 + rand.uniform(-0.001, 0.001)
        rock = pebble("Coal lump", (x, y, 0.133 + rand.uniform(0, 0.009)),
                      (0.024, 0.018, 0.016), iron, 7, 4)
        rock.rotation_euler.z = rand.uniform(0, pi)
    box("Firebox backhead", (0, 0.098, 0.123), (0.079, 0.029, 0.067), iron, 0.008)
    rod("Firebox door frame", (0, 0.110, 0.112), (0, 0.124, 0.112), 0.018, brass, sides=18)
    rod("Open firebox", (0, 0.122, 0.112), (0, 0.125, 0.112), 0.012, glow, sides=18)
    for x in (-0.006, 0, 0.006):
        rod("Firebox grate", (x, 0.1255, 0.103), (x, 0.1255, 0.121), 0.00125, iron, sides=6)
    for x in (-0.022, 0, 0.022):
        rod("Gauge body", (x, 0.112, 0.150), (x, 0.117, 0.150), 0.006, brass, sides=12)
        rod("Gauge dial", (x, 0.117, 0.150), (x, 0.118, 0.150), 0.0043, cream, sides=12)
        rod("Gauge needle", (x, 0.119, 0.149), (x + 0.002, 0.119, 0.152), 0.0005, iron, sides=5)
    for x in (-0.033, 0.035):
        rod("Cab control lever", (x, 0.106, 0.104), (x, 0.128, 0.141), 0.0018, brass, sides=8)
        pebble("Control lever knob", (x, 0.128, 0.141), (0.007, 0.007, 0.007), red, 8, 4)
    rod("Driver's seat support", (0.046, 0.135, 0.086), (0.046, 0.135, 0.111), 0.005, iron)
    box("Driver's seat", (0.046, 0.135, 0.113), (0.028, 0.025, 0.009), leather, 0.003)
    box("Driver's seat back", (0.046, 0.146, 0.126), (0.028, 0.007, 0.024), leather, 0.003)

    carriage_roof("Arched cab roof", (0, 0.125, 0.194), 0.064,
                  [(-0.087, 0), (0.087, 0), (0.087, 0.006), (0.075, 0.013),
                   (0.049, 0.022), (0, 0.025), (-0.049, 0.022), (-0.075, 0.013), (-0.087, 0.006)], iron)
    carriage_roof("Snow blanket on cab", (0, 0.125, 0.194), 0.059,
                  [(-0.083, 0.006), (-0.049, 0.019), (0, 0.022), (0.049, 0.019), (0.083, 0.006),
                   (0.080, 0.013), (0.052, 0.022), (0.028, 0.027), (-0.029, 0.027),
                   (-0.056, 0.022), (-0.080, 0.013)], snow)
    for side in (-1, 1):
        for y, length in [(0.079, 0.023), (0.112, 0.031), (0.153, 0.026), (0.176, 0.016)]:
            pebble("Scalloped cab roof snow", (side * 0.075, y, 0.208), (0.024, length, 0.012), snow)


def curtain(x, y, edge, fabric, brass):
    # A single pleated sheet tapers into the brass tie.
    verts = []
    folds = 7
    for z, width, pull in [(0.115, 0.009, 0), (0.130, 0.006, 0.0015), (0.157, 0.015, -0.0025)]:
        for i in range(folds):
            verts.append((x * (1 - 0.028 * (i % 2)), y + edge * pull + width * (i / (folds - 1) - 0.5), z))
    faces = [(i, i + 1, i + folds + 1, i + folds) for i in range(folds * 2) if i % folds != folds - 1]
    fabric.use_backface_culling = False
    mesh("Pleated fabric drawn to the mullion", verts, faces, [fabric])
    box("Curtain tie", (x, y + edge * 0.0015, 0.130), (0.005, 0.008, 0.002), brass, 0)


def coach_body(red, cream, brass, iron, snow, glow, teal, leather):
    box("Wooden saloon floor", (0, 0, 0.065), (0.164, 0.374, 0.013), leather)
    profile = [(-0.087, 0), (0.087, 0), (0.087, 0.005), (0.079, 0.010), (0.069, 0.015),
               (0.053, 0.018), (-0.053, 0.018), (-0.069, 0.015), (-0.079, 0.010), (-0.087, 0.005)]
    carriage_roof("Walkable coach roof", (0, 0, 0.167), 0.178, profile, iron)

    bays = (-0.112, -0.056, 0, 0.056, 0.112)
    for side in (-1, 1):
        x = side * 0.0805
        box("Painted lower side", (x, 0, 0.091), (0.009, 0.274, 0.043), red, 0.003)
        box("Cream frieze above openings", (x, 0, 0.161), (0.009, 0.274, 0.015), cream, 0.002)
        box("Brass sill", (side * 0.086, 0, 0.112), (0.005, 0.330, 0.0035), brass, 0.001, segments=1)
        box("Lower brass trim", (side * 0.0855, 0, 0.073), (0.003, 0.331, 0.0025), brass, 0.0008, segments=1)
        for y in (-0.084, -0.028, 0.028, 0.084):
            box("Open window mullion", (x, y, 0.135), (0.009, 0.008, 0.048), cream, 0.0018, segments=1)
            box("Mullion bead", (side * 0.0855, y, 0.137), (0.0026, 0.0025, 0.040),
                brass, 0)
        for y in bays:
            box("Raised lower panel", (side * 0.086, y, 0.091), (0.004, 0.050, 0.032),
                leather, 0.003, segments=1)
            box("Enamel inset", (side * 0.088, y, 0.091), (0.002, 0.043, 0.025),
                red, 0)
            for edge in (-1, 1):
                curtain(side * 0.075, y + edge * 0.020, edge, teal, brass)
            box("Window lintel strip", (side * 0.085, y, 0.154), (0.003, 0.046, 0.003),
                brass, 0)

        for y in (-0.152, 0.152):
            box("Side vestibule door", (side * 0.0815, y, 0.118), (0.009, 0.033, 0.096), teal, 0.0025, segments=1)
            box("Door cream upper panel", (side * 0.086, y, 0.144), (0.003, 0.023, 0.020),
                cream, 0.002, segments=1)
            box("Door lower panel", (side * 0.086, y, 0.092), (0.003, 0.023, 0.027),
                red, 0.0018, segments=1)
            rod("Side door handle", (side * 0.087, y - 0.007, 0.112), (side * 0.087, y + 0.001, 0.112),
                0.0015, brass, sides=8)
            box("Door step", (side * 0.081, y, 0.056), (0.018, 0.034, 0.007), iron, 0.0015, segments=1)
        for y in (-0.116, 0, 0.116):
            box("Low vent cover", (side * 0.074, y, 0.182), (0.012, 0.017, 0.006),
                brass, 0.0016, segments=1)
        carriage_roof("Thin snow at the eave", (0, 0, 0.167), 0.169,
                      [(-0.086, 0.004), (-0.081, 0.008), (-0.073, 0.0125), (-0.068, 0.014),
                       (-0.068, 0.016), (-0.076, 0.015), (-0.085, 0.010), (-0.088, 0.007)]
                      if side < 0 else
                      [(0.068, 0.014), (0.073, 0.0125), (0.081, 0.008), (0.086, 0.004),
                       (0.088, 0.007), (0.085, 0.010), (0.076, 0.015), (0.068, 0.016)], snow)
        for i, y in enumerate((-0.144, -0.108, -0.051, 0.046, 0.092, 0.147)):
            rod("Icicle", (side * 0.086, y, 0.171), (side * 0.087, y + 0.0006, 0.163 - (i % 3) * 0.002),
                0.0016, snow, tip=0.00018, sides=6)
        rod("Eave light wire", (side * 0.086, -0.159, 0.165), (side * 0.086, 0.159, 0.165),
            0.00065, iron, sides=6)
        for i in range(14):
            y = (i - 6.5) * 0.023
            bead("Eave fairy light", (side * 0.086, y, 0.163), (0.005, 0.005, 0.006), glow)

        for y in (-0.1205, 0.1205):
            box("Suspended bogie frame", (side * 0.072, y, 0.029), (0.012, 0.067, 0.010),
                iron, 0.002, segments=1)
            for offset in (-0.013, 0.013):
                spring_y = y + offset
                box("Spring mounting plate", (side * 0.078, spring_y, 0.034), (0.012, 0.012, 0.005),
                    iron, 0)
                coil = []
                for j in range(13):
                    angle = j * pi / 3
                    coil.append((side * (0.078 + 0.0048 * cos(angle)),
                                 spring_y + 0.0048 * sin(angle), 0.036 + j * 0.0009))
                branch_mesh("Bogie suspension coil", coil, [0.0014] * len(coil), brass, sides=4)
        x = side * 0.065
        rod("Interior luggage rack outer lip", (x, -0.129, 0.153), (x, 0.129, 0.153),
            0.00135, brass, sides=6)
        for y in (-0.123, -0.084, -0.028, 0.028, 0.084, 0.123):
            rod("Luggage rack support", (x, y, 0.153), (side * 0.079, y, 0.158),
                0.0012, brass, sides=6)
        for y in (-0.096, 0.092):
            box("Luggage on overhead rack", (side * 0.071, y, 0.157), (0.013, 0.024, 0.010),
                leather, 0.0015, segments=1)

    for side in (-1, 1):
        y = side * 0.161
        box("Paneled end wall", (0, y, 0.118), (0.166, 0.011, 0.104), teal, 0.003)
        box("End door", (0, y + side * 0.006, 0.116), (0.050, 0.007, 0.090), cream, 0.003)
        box("End door panel", (0, y + side * 0.010, 0.105), (0.037, 0.003, 0.052),
            red, 0.0025, segments=1)
        rod("End door handle", (0.016, y + side * 0.013, 0.113), (0.016, y + side * 0.013, 0.122),
            0.0018, brass, sides=8)
        box("End platform deck", (0, side * 0.183, 0.066), (0.167, 0.036, 0.010), iron, 0.002)
        for x in (-0.071, 0.071):
            box("End platform step", (x, side * 0.194, 0.050), (0.036, 0.026, 0.006),
                iron, 0.0015, segments=1)
            for rail_y in (side * 0.173, side * 0.197):
                rod("Platform rail stanchion", (x, rail_y, 0.069), (x, rail_y, 0.104),
                    0.0021, brass, sides=8)
            rod("Platform handrail", (x, side * 0.170, 0.104), (x, side * 0.198, 0.104),
                0.0021, brass, sides=8)
            rod("Platform end rail", (x, side * 0.197, 0.104), (x * 0.57, side * 0.197, 0.104),
                0.0021, brass, sides=8)
            rod("End marker mount", (x * 0.81, y + side * 0.004, 0.137), (x * 0.81, y + side * 0.014, 0.137),
                0.0052, iron, sides=10)
            rod("End marker lens", (x * 0.81, y + side * 0.013, 0.137), (x * 0.81, y + side * 0.015, 0.137),
                0.0038, glow, sides=10)

    for y in bays:
        for side in (-1, 1):
            x = side * 0.047
            box("Bench pedestal", (x, y, 0.078), (0.027, 0.011, 0.020), leather, 0)
            box("Bench cushion", (x, y, 0.090), (0.045, 0.024, 0.010), red, 0.0028, segments=1)
            box("Bench back", (x, y + 0.013, 0.101), (0.045, 0.008, 0.031), teal, 0.0025, segments=1)
        x = -0.057 if y < 0 else 0.057
        rod("Table pedestal", (x, y - 0.022, 0.071), (x, y - 0.022, 0.117), 0.0025, brass, sides=8)
        box("Café table", (x, y - 0.022, 0.117), (0.033, 0.017, 0.005), cream, 0.002, segments=1)
    for y in (-0.107, -0.037, 0.037, 0.107):
        rod("Ceiling lamp stem", (0, y, 0.175), (0, y, 0.157), 0.002, brass, sides=8)
        rod("Interior lamp shade", (0, y, 0.148), (0, y, 0.160), 0.010, brass, 0.005, sides=12)
        bead("Interior lamp diffuser", (0, y, 0.147), (0.016, 0.016, 0.009), glow)

    for side, y, coat, hat in [(-1, -0.110, teal, red), (1, -0.052, red, leather),
                                (1, 0.058, teal, red), (-1, 0.112, red, teal)]:
        x = side * 0.049
        pebble("Passenger coat", (x, y, 0.104), (0.022, 0.020, 0.031), coat, 8, 4)
        pebble("Passenger head", (x, y - 0.003, 0.130), (0.019, 0.018, 0.022), cream, 10, 5)
        pebble("Passenger winter hat", (x, y - 0.002, 0.138), (0.021, 0.020, 0.014), hat, 8, 4)
        bead("Passenger nose", (x + side * 0.009, y - 0.005, 0.129), (0.007, 0.005, 0.006), cream)
        for offset in (-0.0037, 0.0037):
            bead("Passenger eye", (x + side * 0.0082, y - 0.004 + offset, 0.132),
                 (0.002, 0.0025, 0.0028), iron)
        for offset in (-0.005, 0.005):
            rod("Passenger thigh", (x + offset, y, 0.093), (x + offset, y - 0.012, 0.091),
                0.004, iron, sides=5)
            rod("Passenger boot", (x + offset, y - 0.013, 0.090), (x + offset, y - 0.014, 0.074),
                0.0038, leather, sides=5)
            rod("Passenger sleeve", (x + offset * 1.8, y, 0.113), (x + offset * 1.7, y - 0.010, 0.099),
                0.0039, coat, sides=5)


def branch_mesh(name, points, radii, mat, sides=9, snow=False):
    """Sweep connected rings so the bends read as continuous sculpted wood."""
    points = [Vector(point) for point in points]
    if snow:
        centers, widths = [], []
        for i in range(len(points) - 1):
            a, b = points[i:i + 2]
            before = points[max(i - 1, 0)]
            after = points[min(i + 2, len(points) - 1)]
            centers.extend([a, a.lerp(b, 0.5) + (b - before - after + a) / 16])
            widths.extend([radii[i], (radii[i] + radii[i + 1]) / 2])
        points = centers + points[-1:]
        radii = widths + radii[-1:]
    verts = []
    for i, point in enumerate(points):
        tangent = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        reference = Vector((0, 0, 1)) if snow else Vector((0, 1, 0))
        across = reference.cross(tangent).normalized()
        up = tangent.cross(across)
        for j in range(sides):
            angle = j * 2 * pi / sides
            radius = radii[i] * (1 + 0.075 * cos(3 * angle + i * 0.35))
            if snow:
                offset = across * (radius * cos(angle)) + up * (radius * sin(angle) * 0.55)
            else:
                offset = across * (radius * cos(angle)) + up * (radius * sin(angle))
            vert = point + offset
            if not snow and i == 0 and point.z == 0:
                vert.z = 0
            verts.append(tuple(vert))
    last = (len(points) - 1) * sides
    faces = [tuple(reversed(range(sides))), tuple(last + j for j in range(sides))]
    for i in range(len(points) - 1):
        for j in range(sides):
            a = i * sides + j
            b = i * sides + (j + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    obj = mesh(name, verts, faces, [mat])
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4


def winter_street_tree():
    bark = material("Cinnamon bark", "725040", roughness=0.87)
    young = material("Copper twig tips", "946549", roughness=0.85)
    snow = material("Porcelain snow", "eff6ff", roughness=0.76)
    glow = material("Amber fairy bulbs", "ffbc69", roughness=0.38, lit=True)
    branch_mesh("Root flare and leaning trunk",
                [(0, 0, 0), (0, 0, 0.024), (0.005, -0.002, 0.087),
                 (0.013, 0.004, 0.163), (0.003, 0.007, 0.244), (-0.015, 0.010, 0.327),
                 (-0.010, 0.017, 0.405), (0.015, 0.021, 0.469), (0.010, 0.022, 0.510)],
                [0.034, 0.026, 0.023, 0.019, 0.015, 0.011, 0.007, 0.0035, 0.0008], bark, 12)

    branches = [
        ((0.012, 0.003, 0.152), (-0.063, 0.010, 0.195), (-0.137, -0.012, 0.244), (-0.202, 0.005, 0.300)),
        ((0.010, 0.004, 0.181), (0.074, -0.027, 0.212), (0.143, -0.044, 0.249), (0.193, -0.033, 0.308)),
        ((0.007, 0.005, 0.214), (-0.013, 0.069, 0.253), (0.014, 0.131, 0.283), (0.042, 0.175, 0.339)),
        ((0.001, 0.007, 0.257), (-0.015, -0.064, 0.298), (-0.064, -0.118, 0.336), (-0.075, -0.156, 0.398)),
        ((-0.010, 0.010, 0.296), (-0.078, 0.039, 0.329), (-0.128, 0.048, 0.374), (-0.157, 0.041, 0.430)),
        ((-0.014, 0.011, 0.331), (0.049, 0.039, 0.361), (0.102, 0.066, 0.406), (0.143, 0.068, 0.452)),
        ((-0.011, 0.016, 0.384), (0.021, -0.014, 0.409), (0.053, -0.047, 0.450), (0.068, -0.050, 0.493)),
    ]
    rand = Random(53)
    for index, coords in enumerate(branches):
        a, b, c, d = map(Vector, coords)
        scale = 1 - index * 0.066
        branch_mesh("Sculpted main bough", coords, [0.015 * scale, 0.012 * scale, 0.007 * scale, 0.0014],
                    bark)
        across = Vector((-(c - b).y, (c - b).x, 0)).normalized()
        for j, root in enumerate((b, c)):
            bend = root + (d - a) * (0.14 if j == 0 else 0.08) + across * (-1) ** (index + j) * 0.030
            bend.z += 0.026 * scale
            tip = bend + (c - b) * 0.20 + across * (-1) ** (index + j) * 0.016
            tip.z += rand.uniform(0.028, 0.042) * scale
            branch_mesh("Bare branch fork", [root, bend, tip], [0.0074 * scale, 0.0041 * scale, 0.0009],
                        bark, sides=8)
            twig_tip = bend + across * (-1) ** (index + j + 1) * 0.024 + Vector((0, 0, 0.033))
            branch_mesh("Young twig", [bend, bend.lerp(twig_tip, 0.55), twig_tip], [0.003 * scale, 0.0019, 0.00065],
                        young, sides=7)

        up = Vector((0, 0, 1))
        cap = [a.lerp(b, 0.28) + up * (0.010 * scale), b + up * (0.011 * scale),
               b.lerp(c, 0.50) + up * (0.010 * scale), c + up * (0.0065 * scale),
               c.lerp(d, 0.53) + up * (0.0035 * scale)]
        branch_mesh("Snow pillow along bough", cap, [0.003, 0.018 * scale, 0.017 * scale, 0.012 * scale, 0.002],
                    snow, sides=10, snow=True)
        for fraction in (0.3, 0.82):
            root = b.lerp(c, fraction)
            base = root - up * (0.0065 * scale)
            socket = base - up * 0.007
            rod("Fairy light drop", base, socket, 0.00085, bark, sides=6)
            rod("Fairy light socket", socket, socket - up * 0.003, 0.0021, young, sides=7)
            pebble("Glowing winter bulb", socket - up * 0.004, (0.0068, 0.0068, 0.008), glow, 8, 4)
    for x, y, size in [(-0.023, 0.012, 0.046), (0.024, -0.009, 0.039), (0.004, 0.029, 0.033)]:
        pebble("Snow hugging root flare", (x, y, 0.0055), (size, size * 0.7, 0.011), snow)
    export("street-tree", centered=True)


def tree(pine):
    if not pine:
        winter_street_tree()
        return

    rand = Random(42)
    height = 0.55
    bark = material("Photographed bark", "674939")
    photograph(bark, "bark.jpg")
    twig = material("Young bark", "80614c")
    needles = material("Photographed pine sprigs", "ffffff")
    photograph(needles, "pine-needles.png", cutout=True)
    snow = material("Settled snow", "ecf4fd")
    center = [(0, 0, 0), (0.012, 0.006, height * 0.35), (-0.005, 0.012, height * 0.72), (0, 0.009, height)]
    for i in range(3):
        rod("Tapered trunk", center[i], center[i + 1], (0.019, 0.013, 0.008)[i],
            bark, (0.013, 0.008, 0.001)[i], 9)

    verts, faces = [], []
    for row in range(7):
        z = height * (0.29 + row * 0.097)
        for branch in range(4):
            angle = branch * 2 * pi / 4 + row * 1.17 + rand.uniform(-0.2, 0.2)
            reach = 0.18 * (1 - row * 0.104)
            reach *= rand.uniform(0.8, 1.18)
            tip = Vector((reach * cos(angle), reach * sin(angle), z + 0.025))
            hub = Vector((0.003, 0.01, z))
            rod("Crown branch", hub, tip, reach * 0.028, twig, 0.0008, 6)
            lateral = Vector((-sin(angle), cos(angle), 0))
            for j in range(6):
                for sign in [-1, 1]:
                    base = hub.lerp(tip, 0.22 + j * 0.14)
                    stem = base + lateral * sign * reach * (0.39 - j * 0.042) + Vector((0, 0, rand.uniform(0.008, 0.027)))
                    shoot = (stem - base).normalized()
                    tip_card = stem + shoot * rand.uniform(0.012, 0.027)
                    right = shoot.cross(Vector((0, 0, 1))).normalized()
                    for tilt in [-0.58, 0.58]:
                        half = (right + Vector((0, 0, tilt))) * (tip_card - base).length * 0.24
                        idx = len(verts)
                        verts.extend([base - half, base + half, tip_card + half, tip_card - half])
                        faces.append((idx, idx + 1, idx + 2, idx + 3))
                    if (j + row + branch) % 5 == 0:
                        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1, location=stem + Vector((0, 0, 0.007)))
                        obj = bpy.context.object
                        obj.scale = (0.019, 0.014, 0.008)
                        finish(obj, "Snow on needles", snow, True)
    needles.use_backface_culling = False
    crown = mesh("Needles", verts, faces, [needles])
    uv = crown.data.uv_layers.new(name="UVMap")
    for face in crown.data.polygons:
        for index, coord in zip(face.loop_indices, [(0, 0), (1, 0), (1, 1), (0, 1)]):
            uv.data[index].uv = coord
    export("pine")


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
