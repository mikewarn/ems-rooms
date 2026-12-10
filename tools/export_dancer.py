"""The EMS Rooms - the rave's dancer (user 2026-12-10: "add this character to the inside of the room dancing. They should
have a dancing preset from tripo that was baked in"): the user's own Tripo model, `source/rave/debroid.glb` (from their
Downloads, "DEBROID.glb", re-downloaded from Tripo with its animations; raw, never edited, gitignored), made fit for the
web -> public/assets/dancer.glb. `npm run dancer` (~10 s; `-- --previews` renders build/dancer/*.png, ~20 s more).

As it came: one mesh, 11.2 k triangles, skinned to a 65-bone Mixamo skeleton (mixamorig:Hips ...), T pose, 0.93 m
tall, one material on a 4096 px base colour JPEG (2.7 MB of the file's 5.0), six animations at 24 fps: dance_01 (23.2 s),
dance_02 (12.8 s), dance_03 (12.8 s), dance_04 (10.8 s), dance_05 (2.9 s), afraid (2.6 s). (Tripo's FBX download had
none: a format conversion, "tripo_convert_...fbx", with the rig and no animation stack.)

Kept: the mesh, skeleton and weights as they are; the four dances whose beat could be measured (src/dancer.js plays
them locked to the song's beat): dance_01 (48 beats, 124 bpm), dance_02 and dance_03 (24 beats, 112.2 bpm: their hips
drop at the start of each beat), dance_05 (6 beats, 123 bpm); dropped: dance_04 (no clear beat) and afraid. The
animations without their constant channels (scale); the base colour at 1024 px, JPEG; Draco.
"""
import os
import sys

import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "source", "rave", "debroid.glb")
OUT = os.path.join(ROOT, "public", "assets", "dancer.glb")
PREV = os.path.join(ROOT, "build", "dancer")
TEX_PX = 1024
KEEP = ("dance_01", "dance_02", "dance_03", "dance_05")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def log(*a):
    print("DANCER|", *a)


def base(name):
    return name.split(".")[0]


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    # (Blender's importer adds an Icosphere as its bones' display shape: not part of him)
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH" and not o.find_armature()]:
        log("dropped", o.name)
        bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    arms = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
    log("meshes", [o.name for o in meshes], "armatures", [(a.name, len(a.data.bones)) for a in arms], "tris", tris)
    arm = arms[0]
    # the dances: the kept ones by their own names (dance_01 ...), the rest gone
    for a in list(bpy.data.actions):
        if base(a.name) in KEEP:
            a.name = base(a.name)
            a.use_fake_user = True
            log("action", a.name, "frames", tuple(round(f, 1) for f in a.frame_range))
        else:
            log("dropped action", a.name)
            bpy.data.actions.remove(a)
    # (the importer leaves the first action on the armature and the rest on NLA tracks: clear both, the exporter takes
    # every action that fits the armature)
    if arm.animation_data:
        arm.animation_data.action = None
        for tr in list(arm.animation_data.nla_tracks):
            arm.animation_data.nla_tracks.remove(tr)
    for img in bpy.data.images:
        if img.size[0] > TEX_PX:
            log("image %s %dx%d -> %d" % (img.name, img.size[0], img.size[1], TEX_PX))
            img.scale(TEX_PX, TEX_PX)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_skins=True,
                              export_animations=True, export_animation_mode="ACTIONS",
                              export_optimize_animation_size=True, export_force_sampling=True,
                              export_frame_range=False, export_anim_single_armature=True,
                              export_draco_mesh_compression_enable=True,
                              export_draco_mesh_compression_level=6, export_draco_position_quantization=14,
                              export_draco_normal_quantization=10, export_draco_texcoord_quantization=12,
                              export_image_format="JPEG", export_jpeg_quality=85, export_vertex_color="NONE",
                              export_cameras=False, export_lights=False)
    log("wrote %s: %.2f MB" % (OUT, os.path.getsize(OUT) / 1e6))
    if "--previews" in ARGS:
        previews(meshes, arm)


def previews(meshes, arm):
    import mathutils
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 600, 800
    sc.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("W")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.8, 0.8, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 1.0
    sc.world = w
    lo = mathutils.Vector((1e9,) * 3)
    hi = -lo
    for o in meshes:
        for c in o.bound_box:
            p = o.matrix_world @ mathutils.Vector(c)
            lo = mathutils.Vector(map(min, lo, p))
            hi = mathutils.Vector(map(max, hi, p))
    log("bounds (Blender: z up) lo", tuple(round(v, 3) for v in lo), "hi", tuple(round(v, 3) for v in hi))
    mid = (lo + hi) / 2
    h = hi.z - lo.z
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = h * 1.6
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3
    sc.collection.objects.link(sun)
    os.makedirs(PREV, exist_ok=True)

    def shoot(name, d):
        d = mathutils.Vector(d)
        cam.location = mid + d * 4
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        sun.rotation_euler = (-d + mathutils.Vector((0, 0, -0.6))).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(PREV, name + ".png")
        bpy.ops.render.render(write_still=True)

    # the rest pose from the front and the side, then each dance a third of the way in, from the front
    # (glTF's +z, his front, is Blender's -y)
    shoot("rest_front", (0, -1, 0))
    shoot("rest_side", (1, 0, 0))
    arm.animation_data_create()
    for a in sorted(bpy.data.actions, key=lambda a: a.name):
        arm.animation_data.action = a
        if hasattr(arm.animation_data, "action_slot") and a.slots:
            arm.animation_data.action_slot = a.slots[0]
        f0, f1 = a.frame_range
        sc.frame_set(int(f0 + (f1 - f0) / 3))
        shoot(a.name, (0, -1, 0))
    log("previews in", PREV)


main()
