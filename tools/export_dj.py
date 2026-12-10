"""The EMS Rooms - the rave's DJ (user 2026-12-10: "id like to use this character as the DJ"): the user's own Tripo
model, `source/rave/ash_cheeks.glb` (from their Downloads, "ASH CHEEKS 3d model.glb"; raw, never edited, gitignored),
made fit for the web -> public/assets/dj.glb. `npm run dj` (~5 s; `-- --previews` renders build/dj/*.png).

As it came: one mesh, 9.3 k triangles, skinned to an 80-bone copy of Unreal's mannequin skeleton (root, pelvis,
spine_01-05, neck_01-02, head, clavicle / upperarm / lowerarm / hand and fingers, thigh / calf / foot / ball), T pose,
1 m tall, no animations, one material on a 4096 px base colour JPEG (2.2 MB of the file's 2.7). Kept: the mesh, the
skeleton and the weights as they are (src/dj.js poses the bones by their rest directions, not their local axes); the
base colour at 1024 px, JPEG; Draco. src/dj.js scales him to his height and dances him to the song's beat.
"""
import os
import sys

import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "source", "rave", "ash_cheeks.glb")
OUT = os.path.join(ROOT, "public", "assets", "dj.glb")
PREV = os.path.join(ROOT, "build", "dj")
TEX_PX = 1024
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def log(*a):
    print("DJ|", *a)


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
    for img in bpy.data.images:
        if img.size[0] > TEX_PX:
            log("image %s %dx%d -> %d" % (img.name, img.size[0], img.size[1], TEX_PX))
            img.scale(TEX_PX, TEX_PX)
    for m in bpy.data.materials:            # (Tripo's KHR_materials_volume: no transmission, nothing to keep)
        log("material", m.name)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_skins=True,
                              export_animations=False, export_draco_mesh_compression_enable=True,
                              export_draco_mesh_compression_level=6, export_draco_position_quantization=14,
                              export_draco_normal_quantization=10, export_draco_texcoord_quantization=12,
                              export_image_format="JPEG", export_jpeg_quality=85, export_vertex_color="NONE",
                              export_cameras=False, export_lights=False)
    log("wrote %s: %.2f MB" % (OUT, os.path.getsize(OUT) / 1e6))
    if "--previews" in ARGS:
        previews(meshes)


def previews(meshes):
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
    cam.data.ortho_scale = h * 1.15
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 3
    sc.collection.objects.link(sun)
    os.makedirs(PREV, exist_ok=True)
    for name, d in (("px", (1, 0, 0)), ("nx", (-1, 0, 0)), ("py", (0, 1, 0)), ("ny", (0, -1, 0))):
        d = mathutils.Vector(d)
        cam.location = mid + d * 4
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        sun.rotation_euler = (-d + mathutils.Vector((0, 0, -0.6))).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(PREV, name + ".png")
        bpy.ops.render.render(write_still=True)
    log("previews in", PREV)


main()
