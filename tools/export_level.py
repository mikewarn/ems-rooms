"""Backrooms Web - turn the Unreal project's source meshes into web assets (Blender, headless, ~1 min).

  npm run export
  (= /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/export_level.py)

Reads only from the Unreal project (../Backrooms/Asset Drop: never writes there) and writes public/assets/:
  level.glb      the static set (walls, floors, stairs, trim, basement, pool wing...), Draco-compressed, one node per
                 source mesh; materials carry only their names (BR_*): src/materials.js builds them
  fixtures.glb   SM_Dome, SM_Strip, SM_Troffer, SM_ExitLeaf, SM_ExitHandle, SM_Water (each placed many times in JS)
  pager.glb      the pager (copied as it is, textures embedded)
  layout.json    the fixtures, doors, pools, cameras (cm, Unreal's frame)
  tex/*.jpg|png  the set's textures at web sizes, and generated concrete (the scans stayed on anubis)
  audio/*        the pager's tones and the player's steps and breathing

Frames: the FBXs are in Blender's frame (Unreal's (x, -y, z)); glTF turns that into (x, z, y), so in three.js a point
of Unreal's (x, y, z) cm is (x, z, y) / 100 m.
"""
import os
import shutil
import subprocess

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
SRC = os.path.join(os.path.dirname(WEB), "Backrooms", "Asset Drop")
LEVEL = os.path.join(SRC, "Models", "Level0")
OUT = os.path.join(WEB, "public", "assets")
STATIC = ["SM_Walls", "SM_Floor", "SM_Ceiling", "SM_Trim", "SM_Details", "SM_Stairs", "SM_Rails", "SM_Basement",
          "SM_Pipes", "SM_PoolWing"]
FIXTURES = ["SM_Dome", "SM_Strip", "SM_Troffer", "SM_ExitLeaf", "SM_ExitHandle", "SM_Water"]
# texture -> web size (colour maps as JPEG, normal maps as PNG)
TEXTURES = {"T_Paint_C": 1024, "T_Paint_N": 1024, "T_FloorTile_C": 2048, "T_FloorTile_N": 1024,
            "T_Tile_C": 1024, "T_Tile_N": 512, "T_Prints_C": 1024, "T_Water_N": 1024}


def import_fbx(names):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for n in names:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=os.path.join(LEVEL, n + ".fbx"))
        new = [o for o in bpy.data.objects if o not in before]
        for o in new:                       # one node per source mesh, named after it
            if o.type == "MESH":
                o.name = n
                o.data.name = n
        print("WEB| imported", n, len(new))


def export_glb(path, draco=True):
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_materials="EXPORT", export_image_format="NONE", export_yup=True,
                              export_apply=True, export_draco_mesh_compression_enable=draco,
                              export_draco_mesh_compression_level=6, export_normals=True, export_texcoords=True)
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


def textures():
    os.makedirs(os.path.join(OUT, "tex"), exist_ok=True)
    for name, size in TEXTURES.items():
        src = os.path.join(LEVEL, name + ".png")
        normal = name.endswith("_N")
        dst = os.path.join(OUT, "tex", name + (".png" if normal else ".jpg"))
        args = ["sips", "-Z", str(size), src, "--out", dst]
        if not normal:
            args[1:1] = ["-s", "format", "jpeg", "-s", "formatOptions", "85"]
        subprocess.run(args, check=True, capture_output=True)
    concrete()
    print("WEB| textures done")


def copy_rest():
    shutil.copy(os.path.join(LEVEL, "layout.json"), os.path.join(OUT, "layout.json"))
    shutil.copy(os.path.join(SRC, "Models", "Pager", "Pager.glb"), os.path.join(OUT, "pager.glb"))
    shutil.copy(os.path.join(SRC, "Models", "Pager", "Pager.json"), os.path.join(OUT, "pager.json"))
    adir = os.path.join(OUT, "audio")
    os.makedirs(adir, exist_ok=True)
    wavs = [os.path.join(SRC, "Audio", f) for f in ("SW_Pager_Far.wav", "SW_Pager_Near.wav")]
    pdir = os.path.join(SRC, "Audio", "Player")
    wavs += [os.path.join(pdir, f) for f in sorted(os.listdir(pdir)) if f.endswith(".wav")]
    for w in wavs:                          # AAC in .m4a: ~10 x smaller than WAV, plays in every browser
        dst = os.path.join(adir, os.path.basename(w)[:-4] + ".m4a")
        subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "128000", w, dst], check=True)
    shutil.copy(os.path.join(pdir, "SW_Breath_Run.json"), os.path.join(adir, "SW_Breath_Run.json"))
    print("WEB| copied layout, pager, %d sounds" % len(wavs))


os.makedirs(OUT, exist_ok=True)
import_fbx(STATIC)
strip_materials()
export_glb(os.path.join(OUT, "level.glb"))
import_fbx(FIXTURES)
strip_materials()
export_glb(os.path.join(OUT, "fixtures.glb"), draco=False)
textures()
copy_rest()
