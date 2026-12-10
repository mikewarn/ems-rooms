"""The EMS Rooms - turn the level builder's output (build/level/, from make_level.py) into web assets (Blender,
headless, ~30 s).

  npm run export        (runs make_level.py, then this)

Writes public/assets/:
  level.glb      the static set (walls, floors, stairs, trim, basement, pool wing), Draco-compressed, each source
                 mesh cut into CHUNK m tiles (nodes SM_Walls__2_-1: tile x, y in Blender's frame) so three.js can
                 frustum-cull them; materials carry only their names (BR_*): src/materials.js builds them
  fixtures.glb   the instanced props (SM_Prop_<kind>: door frames, outlets, signs, grilles... placed from layout.json's
                 props), the light fittings, the swinging doors' leaves, the patient rooms' leaf (instanced), the break room
                 (placed behind a different door each run), the water (each placed from layout.json in JS)
  layout.json    the fixtures, doors, pools, cameras (cm, Unreal's frame)
  tex/*.jpg|png  the set's textures at web sizes, and generated concrete

pager.glb and audio/ in public/assets are the game's own copies (from the Unreal project, 2026-12-08); this leaves
them alone.

Frames: the FBXs are in Blender's frame (Unreal's (x, -y, z)); glTF turns that into (x, z, y), so in three.js a point
of Unreal's (x, y, z) cm is (x, z, y) / 100 m.
"""
import json
import os
import shutil
import subprocess
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
LEVEL = os.path.join(WEB, "build", "level")
OUT = os.path.join(WEB, "public", "assets")
STATIC = ["SM_Walls", "SM_Floor", "SM_Ceiling", "SM_Trim", "SM_Details", "SM_Stairs", "SM_Rails", "SM_Basement",
          "SM_Details_B", "SM_Pipes", "SM_PoolWing", "SM_Shafts",
          # Level 1, the psych ward (user 2026-12-09)
          "SM_Walls_L1", "SM_Floor_L1", "SM_Ceiling_L1", "SM_Trim_L1", "SM_Details_L1",
          # the ambulance bay's rave (user 2026-12-10; rave_bay.py)
          "SM_Bay", "SM_BayGear", "SM_BayDetails"]
FIXTURES = ["SM_Dome", "SM_Strip", "SM_Troffer", "SM_ExitLeaf", "SM_ExitHandle", "SM_RoomLeaf", "SM_RoomHandle",
            "SM_PatientLeaf", "SM_UtilityLeaf", "SM_UtilityRoomLeaf", "SM_WardLeaf", "SM_WardRoomLeaf",
            "SM_WardRoomHandle", "SM_BreakShell", "SM_BreakRoom", "SM_BreakDetails", "SM_BreakSign", "SM_BreakSignB",
            "SM_Water", "SM_BayLeaf", "SM_BayHandle"]
CHUNK = 24.0          # m: the static meshes' tiles
# texture -> web size (colour maps as JPEG, normal maps as PNG)
TEXTURES = {"T_Paint_C": 1024, "T_Paint_N": 1024, "T_FloorTile_C": 2048, "T_FloorTile_N": 1024,
            "T_Tile_C": 1024, "T_Tile_N": 512, "T_Prints_C": 1024, "T_Water_N": 1024,
            "T_Block_C": 1024, "T_Block_N": 1024, "T_VCT_C": 1024, "T_VCTChecker_C": 1024}


def import_fbx(names):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for n in names:
        if not os.path.exists(os.path.join(LEVEL, n + ".fbx")):
            print("WEB| (no %s)" % n)
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=os.path.join(LEVEL, n + ".fbx"))
        new = [o for o in bpy.data.objects if o not in before]
        for o in new:                       # one node per source mesh, named after it
            if o.type == "MESH":
                o.name = n
                o.data.name = n
        print("WEB| imported", n, len(new))


def chunk(size=CHUNK):
    """cut every mesh into size x size m tiles by its faces' centres (the level is ~100 m across, the fog hides
    anything past ~45 m: three.js skips the tiles out of view). Each tile a copy of the mesh with the other faces
    deleted, so normals, UVs and materials stay as they were"""
    import bmesh
    for ob in [o for o in bpy.data.objects if o.type == "MESH"]:
        me = ob.data
        n = len(me.polygons)
        if not n:
            continue
        c = np.zeros(n * 3)
        me.polygons.foreach_get("center", c)
        c = c.reshape(-1, 3) @ np.array(ob.matrix_world.to_3x3()).T + np.array(ob.matrix_world.translation)
        tx, ty = np.floor(c[:, 0] / size).astype(int), np.floor(c[:, 1] / size).astype(int)
        keys = sorted(set(zip(tx.tolist(), ty.tolist())))
        for kx, ky in keys:
            keep = (tx == kx) & (ty == ky)
            bm = bmesh.new()
            bm.from_mesh(me)
            bm.faces.ensure_lookup_table()
            bmesh.ops.delete(bm, geom=[f for f, k in zip(bm.faces, keep) if not k], context="FACES")
            nm = me.copy()
            bm.to_mesh(nm)
            bm.free()
            name = "%s__%d_%d" % (ob.name, kx, ky)
            nm.name = name
            no = bpy.data.objects.new(name, nm)
            no.matrix_world = ob.matrix_world
            bpy.context.scene.collection.objects.link(no)
        print("WEB| %s: %d faces in %d tiles" % (ob.name, n, len(keys)))
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)


def export_glb(path, draco=True):
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_materials="EXPORT", export_image_format="NONE", export_yup=True,
                              export_apply=True, export_draco_mesh_compression_enable=draco,
                              export_draco_mesh_compression_level=6, export_normals=True, export_texcoords=True,
                              # 16 bits, not 14: a tile's positions are quantised over its longest side (a strip can
                              # run 40 m), and at 14 bits that moved T-junctions ~2 mm off their edges: cracks
                              export_draco_position_quantization=16,
                              # the meshes' vertex colours (Col, and the FBX's copy) aren't used by the game
                              export_vertex_color="NONE", export_all_vertex_colors=False)
    print("WEB| wrote %s (%.1f MB)" % (path, os.path.getsize(path) / 1e6))


def strip_materials():
    """keep the slots' names, drop the node trees' images (the web builds its own materials)"""
    for m in bpy.data.materials:
        m.use_nodes = True
        nt = m.node_tree
        for n in list(nt.nodes):
            if n.type == "TEX_IMAGE":
                nt.nodes.remove(n)


def save_png(name, rgb, size):
    img = bpy.data.images.new(name, size, size, alpha=False)
    px = np.concatenate([rgb.reshape(size, size, 3), np.ones((size, size, 1))], 2).astype(np.float32)
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = os.path.join(OUT, "tex", name + ".png")
    img.file_format = "PNG"
    img.save()


def noise(size, scales, rng):
    """tileable fractal noise: low-frequency random fields summed (FFT-filtered white noise)"""
    out = np.zeros((size, size))
    f = np.fft.fftfreq(size)
    r = np.sqrt(f[:, None] ** 2 + f[None, :] ** 2)
    for s, amp in scales:
        w = rng.standard_normal((size, size))
        g = np.exp(-(r * s) ** 2)
        n = np.real(np.fft.ifft2(np.fft.fft2(w) * g))
        out += amp * n / (n.std() + 1e-9)
    return out


def concrete(size=1024, seed=3):
    """a stand-in for Poly Haven's dirty concrete (3 m a repeat in Unreal): tone, stains, pores; plus its normal"""
    rng = np.random.default_rng(seed)
    big = noise(size, [(40, 1.0), (12, 0.5)], rng)
    fine = noise(size, [(2, 1.0)], rng)
    pores = (rng.random((size, size)) > 0.996).astype(float)
    pores = np.real(np.fft.ifft2(np.fft.fft2(pores) * np.exp(-(np.sqrt(
        np.fft.fftfreq(size)[:, None] ** 2 + np.fft.fftfreq(size)[None, :] ** 2) * 1.5) ** 2)))
    tone = 0.46 + 0.05 * big + 0.025 * fine - 0.25 * np.clip(pores * 8, 0, 1)
    stains = np.clip(noise(size, [(25, 1.0)], rng) - 0.8, 0, None) * 0.08
    tone = np.clip(tone - stains, 0.05, 1)
    col = np.stack([tone * 1.0, tone * 0.98, tone * 0.93], 2)
    h = 0.6 * big + 0.4 * fine - 3 * pores
    gx = np.roll(h, -1, 1) - np.roll(h, 1, 1)
    gy = np.roll(h, -1, 0) - np.roll(h, 1, 0)
    k = 0.6
    n = np.stack([-gx * k, gy * k, np.ones_like(h)], 2)          # OpenGL green (three.js's default)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    # Blender's pixels run bottom-up; flipping both keeps the normal consistent
    save_png("T_Concrete_C", col[::-1], size)
    save_png("T_Concrete_N", (n[::-1] * 0.5 + 0.5), size)


def shrink(src, dst, size):
    """sips -Z's job in Blender (sips is macOS only): fit the longest side to size, PNG for .png, else JPEG at 85.
    Loaded as Non-Color so the pixels are written back as they were read, with no colour transform."""
    img = bpy.data.images.load(src)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    k = size / max(w, h)
    img.scale(max(1, round(w * k)), max(1, round(h * k)))
    img.file_format = "PNG" if dst.endswith(".png") else "JPEG"
    img.save(filepath=dst, quality=85)
    bpy.data.images.remove(img)


def textures():
    os.makedirs(os.path.join(OUT, "tex"), exist_ok=True)
    for name, size in TEXTURES.items():
        src = os.path.join(LEVEL, name + ".png")
        normal = name.endswith("_N")
        dst = os.path.join(OUT, "tex", name + (".png" if normal else ".jpg"))
        if sys.platform == "darwin" and not os.environ.get("WEB_NO_SIPS"):
            args = ["sips", "-Z", str(size), src, "--out", dst]
            if not normal:
                args[1:1] = ["-s", "format", "jpeg", "-s", "formatOptions", "85"]
            subprocess.run(args, check=True, capture_output=True)
        else:
            shrink(src, dst, size)
    concrete()
    print("WEB| textures done")


def copy_layout():
    shutil.copy(os.path.join(LEVEL, "layout.json"), os.path.join(OUT, "layout.json"))


os.makedirs(OUT, exist_ok=True)
import_fbx(STATIC)
strip_materials()
chunk()
export_glb(os.path.join(OUT, "level.glb"))
# the props the layout places (a kind no longer built leaves its old FBX behind in build/level: not that). From the
# new layout (build/level's: public/assets' is the last export's, and missed a new kind the first time round)
with open(os.path.join(LEVEL, "layout.json")) as fh:
    _kinds = {p["kind"] for p in json.load(fh)["props"]}
import_fbx(FIXTURES + sorted(f[:-4] for f in os.listdir(LEVEL) if f.startswith("SM_Prop_") and f.endswith(".fbx")
                             and f[8:-4] in _kinds))
strip_materials()
export_glb(os.path.join(OUT, "fixtures.glb"), draco=False)
textures()
copy_layout()
