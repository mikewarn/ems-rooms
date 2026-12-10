"""The EMS Rooms - the rave's dancers: the user's own Tripo characters, made fit for the web -> public/assets/dancers/
<name>.glb. `npm run dancer` (all of them, ~1 min: the plant's bake; `-- debroid` one; `-- --previews` renders
build/dancer/<name>_*.png too).

The sources, from the user's Downloads (raw, never edited, gitignored in source/rave/), each downloaded from Tripo as a
GLB with its animations (Tripo's FBX download had the rig but no animation):
- debroid (2026-12-10, "DEBROID.glb"): an old patient in a torn gown. One mesh, 11.2 k triangles, a 65-bone Mixamo
  skeleton, T pose, 0.93 m; a 4096 px base colour; dance_01-05 and afraid (no dance_06: dancer.js borrows the plant's).
- male (2026-12-10, "stylized male character 3d model.glb"): one mesh, 29.5 k triangles, an 80-bone copy of Unreal's
  mannequin skeleton, T pose, 0.98 m; base colour, metal / roughness and normal maps; dance_01-06.
- plant (2026-12-10, "zombie plant 3d model.glb"): 46 parts (25 k triangles), each its own material with its own base
  colour and normal maps (90 images, 128-2048 px), a 65-bone Mixamo skeleton, an A pose (arms down), 0.98 m;
  dance_01-06. Joined into one mesh, each part's UVs into a square of one layout, their base colours baked onto it (one
  atlas, baked at 2048 px and kept at 1024; the normal maps dropped): one draw call instead of 46.

- nurse (2026-12-10, "nurse character 3d model.glb") and angel (2026-12-10, "pixel angel medic 3d model.glb"): one
  mesh each (10.6 k, 10.4 k triangles), a 65 (66)-bone Mixamo skeleton, T pose, one base colour; dance_01-06.

Kept: the mesh, skeleton and weights; the dances whose beat could be measured (dancer.js plays them locked to the
song's beat): dance_01 (48 beats), dance_02 and dance_03 (24), dance_05 (6), dance_06 (24: the slow sway, six even
swings of 4 beats; the idle dance); dropped: dance_04 (no steady beat) and afraid. Images at 1024 px at most, JPEG;
Draco.
"""
import os
import sys

import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_DIR = os.path.join(ROOT, "source", "rave")
OUT_DIR = os.path.join(ROOT, "public", "assets", "dancers")
PREV = os.path.join(ROOT, "build", "dancer")
DANCERS = {
    "debroid": {"src": "debroid.glb"},
    "male": {"src": "stylized_male.glb"},
    "plant": {"src": "zombie_plant.glb", "atlas": 2048},
    "nurse": {"src": "nurse.glb"},
    "angel": {"src": "angel_medic.glb"},
}
TEX_PX = 1024
KEEP = ("dance_01", "dance_02", "dance_03", "dance_05", "dance_06")
MARGIN = 0.004            # between the atlas's squares (UV units: ~8 px at 2048)
BLEED = 16                # px the bake spreads each island's edge into the gutters
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def log(*a):
    print("DANCER|", *a)


def base(name):
    return name.split(".")[0]


def cells(me, uvl):
    """each part's whole UV square (Tripo's own layout, its own gutters) into a square of the atlas, its side by the
    square root of its surface (the same texel density for all), shelf-packed (a part is a material, after the join;
    Tripo's UVs are thousands of small islands: packing those, the gaps took most of the atlas)"""
    import numpy as np
    n = len(me.materials)
    area = np.zeros(n)
    for p in me.polygons:
        area[p.material_index] += p.area
    side = np.sqrt(np.maximum(area, 1e-9))
    order = np.argsort(-side)

    def pack(scale):
        x = y = shelf = 0.0
        at = {}
        for k in order:
            s = side[k] * scale
            if x + s > 1.0:
                x, y, shelf = 0.0, y + shelf + MARGIN, 0.0
            at[k] = (x, y, s)
            x += s + MARGIN
            shelf = max(shelf, s)
        return at, y + shelf

    scale = 1.0 / side.max()
    while pack(scale)[1] > 1.0:
        scale *= 0.98
    at, used = pack(scale)
    log("atlas: %d parts in %.0f %% of its height, the biggest %.2f of its side" % (n, used * 100, side.max() * scale))
    uv = np.zeros(len(me.loops) * 2)
    uvl.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    mi = np.zeros(len(me.polygons), dtype=np.int64)
    me.polygons.foreach_get("material_index", mi)
    ls = np.zeros(len(me.polygons), dtype=np.int64)
    me.polygons.foreach_get("loop_start", ls)
    lt = np.zeros(len(me.polygons), dtype=np.int64)
    me.polygons.foreach_get("loop_total", lt)
    part = np.repeat(mi, lt)
    o = np.array([at[k][:2] for k in range(n)])
    s = np.array([at[k][2] for k in range(n)])
    uv = o[part] + np.clip(uv, 0, 1) * s[part][:, None]
    uvl.data.foreach_set("uv", uv.ravel())


def atlas(meshes, arm, size, name):
    """join the parts into one mesh, pack their UVs into one layout, bake each part's base colour onto it"""
    import numpy as np
    bpy.context.view_layer.update()
    for ob in bpy.context.scene.objects:
        ob.select_set(ob in meshes)
    m = meshes[0]
    bpy.context.view_layer.objects.active = m
    if len(meshes) > 1:
        bpy.ops.object.join()
    me = m.data
    old = me.uv_layers[0]
    old.name = "Tripo"
    new = me.uv_layers.new(name="UVMap")                # (a copy of the active one)
    me.uv_layers.active = new
    cells(me, new)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 1
    sc.view_settings.view_transform = "Standard"        # (Blender's default AgX greys a bake)
    sc.view_settings.look = "None"
    sc.render.bake.margin = BLEED
    sc.render.bake.margin_type = "EXTEND"
    out = bpy.data.images.new("T_%s_Atlas" % name, size, size, alpha=False)
    out.colorspace_settings.name = "sRGB"
    keep = list(me.materials)
    bakes = []
    for k, src in enumerate(keep):
        # each part's base colour texture through its own UVs, emitted, into the atlas
        tex = None
        if src and src.use_nodes:
            bsdf = next((n for n in src.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            link = bsdf and bsdf.inputs["Base Color"].links
            tex = link[0].from_node.image if link and link[0].from_node.type == "TEX_IMAGE" else None
        mat = bpy.data.materials.new("bake_%d" % k)
        mat.use_nodes = True
        nt = mat.node_tree
        nt.nodes.clear()
        em = nt.nodes.new("ShaderNodeEmission")
        if tex:
            uv = nt.nodes.new("ShaderNodeUVMap")
            uv.uv_map = "Tripo"
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = tex
            nt.links.new(uv.outputs[0], t.inputs[0])
            nt.links.new(t.outputs[0], em.inputs[0])
        else:
            em.inputs[0].default_value = (0.5, 0.5, 0.5, 1)
            log("no base colour texture in", src and src.name)
        o = nt.nodes.new("ShaderNodeOutputMaterial")
        nt.links.new(em.outputs[0], o.inputs[0])
        target = nt.nodes.new("ShaderNodeTexImage")
        target.image = out
        nt.nodes.active = target
        bakes.append(mat)
    # (slot by slot: materials.clear() also sets every face's material index to 0, baking every part through the
    # first part's texture)
    for k, mat in enumerate(bakes):
        me.materials[k] = mat
    for ob in bpy.context.scene.objects:                 # (the bake takes the selection: the mesh alone)
        ob.select_set(ob == m)
    bpy.context.view_layer.objects.active = m
    bpy.ops.object.bake(type="EMIT")
    px = np.array(out.pixels[:]).reshape(-1, 4)
    log("atlas %d px, mean colour %s" % (size, np.round(px[:, :3].mean(0), 3)))
    # one material on the atlas, through the new UVs alone
    mat = bpy.data.materials.new("%s_mat" % name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.6
    bsdf.inputs["Metallic"].default_value = 0.0
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = out
    nt.links.new(t.outputs[0], bsdf.inputs["Base Color"])
    for p in me.polygons:
        p.material_index = 0
    me.materials[0] = mat
    while len(me.materials) > 1:
        me.materials.pop()
    me.uv_layers.remove(me.uv_layers["Tripo"])
    out.pack()
    return m


def export(name, spec):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC_DIR, spec["src"]))
    # (Blender's importer adds an Icosphere as its bones' display shape: not part of them)
    for o in [o for o in bpy.context.scene.objects if o.type == "MESH" and not o.find_armature()]:
        bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    arm = next(o for o in bpy.context.scene.objects if o.type == "ARMATURE")
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
    log(name, "meshes", len(meshes), "bones", len(arm.data.bones), "tris", tris)
    # the dances: the kept ones by their own names (dance_01 ...), the rest gone
    for a in list(bpy.data.actions):
        if base(a.name) in KEEP:
            a.name = base(a.name)
            a.use_fake_user = True
            log(name, "action", a.name, "frames", tuple(round(f, 1) for f in a.frame_range))
        else:
            log(name, "dropped action", a.name)
            bpy.data.actions.remove(a)
    # (the importer leaves the first action on the armature and the rest on NLA tracks: clear both, the exporter takes
    # every action that fits the armature)
    if arm.animation_data:
        arm.animation_data.action = None
        for tr in list(arm.animation_data.nla_tracks):
            arm.animation_data.nla_tracks.remove(tr)
    if spec.get("atlas"):
        meshes = [atlas(meshes, arm, spec["atlas"], name)]
    for img in bpy.data.images:
        cap = TEX_PX                # (the atlas too: baked at its size, kept at this)
        if img.size[0] > cap:
            log(name, "image %s %dx%d -> %d" % (img.name, img.size[0], img.size[1], cap))
            img.scale(cap, cap)
    out = os.path.join(OUT_DIR, name + ".glb")
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=False, export_skins=True,
                              export_animations=True, export_animation_mode="ACTIONS",
                              export_optimize_animation_size=True, export_force_sampling=True,
                              export_frame_range=False, export_anim_single_armature=True,
                              export_draco_mesh_compression_enable=True,
                              export_draco_mesh_compression_level=6, export_draco_position_quantization=14,
                              export_draco_normal_quantization=10, export_draco_texcoord_quantization=12,
                              export_image_format="JPEG", export_jpeg_quality=85, export_vertex_color="NONE",
                              export_cameras=False, export_lights=False)
    log(name, "wrote %s: %.2f MB" % (out, os.path.getsize(out) / 1e6))
    if "--previews" in ARGS:
        previews(name, meshes, arm)


def previews(name, meshes, arm):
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
    log(name, "bounds (Blender: z up) lo", tuple(round(v, 3) for v in lo), "hi", tuple(round(v, 3) for v in hi))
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

    def shoot(shot, d):
        d = mathutils.Vector(d)
        cam.location = mid + d * 4
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        sun.rotation_euler = (-d + mathutils.Vector((0, 0, -0.6))).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(PREV, "%s_%s.png" % (name, shot))
        bpy.ops.render.render(write_still=True)

    # the rest pose from the front, then each dance a third of the way in (glTF's +z, their front, is Blender's -y)
    shoot("rest_front", (0, -1, 0))
    arm.animation_data_create()
    for a in sorted(bpy.data.actions, key=lambda a: a.name):
        arm.animation_data.action = a
        if hasattr(arm.animation_data, "action_slot") and a.slots:
            arm.animation_data.action_slot = a.slots[0]
        f0, f1 = a.frame_range
        sc.frame_set(int(f0 + (f1 - f0) / 3))
        shoot(a.name, (0, -1, 0))


def main():
    names = [a for a in ARGS if a in DANCERS] or list(DANCERS)
    for name in names:
        export(name, DANCERS[name])


main()
