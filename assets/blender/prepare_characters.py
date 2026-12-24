"""Import Leo and Mia from Avatar Studio and export lighter, textured game rigs.

Pass the source directory after Blender's -- separator.
See public/models/THIRD_PARTY_NOTICES.md for source and licensing.
"""
from pathlib import Path
import sys

import bpy

source = Path(sys.argv[sys.argv.index("--") + 1])
out = Path(__file__).resolve().parents[2] / "public" / "models"
parts = {"Body", "Hair", "Outfit_original", "Skin_original"}
clips = {"Idle", "Walk", "Talk"}

for name in ("leo", "mia"):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source / (name + ".glb")))
    for obj in list(bpy.context.scene.objects):
        if obj.type == "MESH" and obj.name not in parts:
            bpy.data.objects.remove(obj, do_unlink=True)
        elif obj.animation_data:
            tracks = obj.animation_data.nla_tracks
            for track in list(tracks):
                if track.name not in clips:
                    tracks.remove(track)

    for image in bpy.data.images:
        width, height = image.size
        if max(width, height) > 512:
            ratio = 512 / max(width, height)
            image.scale(round(width * ratio), round(height * ratio))
            image.pack()

    bpy.ops.export_scene.gltf(
        filepath=str(out / (name + ".glb")), export_format="GLB",
        export_image_format="WEBP", export_morph=False,
        export_animation_mode="NLA_TRACKS", export_anim_single_armature=False,
    )
