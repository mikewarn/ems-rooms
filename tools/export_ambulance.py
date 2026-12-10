"""The EMS Rooms - the ambulance's web copy (Blender, headless, ~10 s; --previews ~10 s more).

  npm run ambulance                       (node tools/blender.mjs tools/export_ambulance.py)
  node tools/blender.mjs tools/export_ambulance.py -- --previews        (also the check renders, build/ambulance/)
  node tools/blender.mjs tools/export_ambulance.py -- --previews-only   (the renders of the GLB as it is)

The user's armored "DNR" ambulance, as Driving Skit used it: `Driving Skit/Asset Drop/armored truck v2/
armored_truck_v2.blend` (read only: its objects are appended into an empty file, which is never saved; its textures
are read and written resized to build/ambulance/tex/, which the GLB embeds byte for byte). A red Ram-like cab, a
hand-built blue box (`v2_box`: flat panels, modelled lamp heads, tail stacks, bolts; 4K basecolor / OpenGL normal /
ORM), the DNR logo on three quads (`v2_logo_*`), a gun each side; the rest Tripo AI parts (`tripo_part_N`, 1.28 M
triangles, basecolor only, rough 0.9). Writes public/assets/ambulance.glb (Draco; 3.1 MB, 60 k triangles), one mesh
`Ambulance` with a material per slot (38: one draw call each), and build/ambulance/ambulance.json (counts, bounds).

Frame: metres, real size, the cab toward +x, the driver's side (the left) toward +y, up +z (glTF: +x, -z, +y); origin
on the ground under the middle of the plan bounds (the guns included): 7.145 x 4.296 (2.76 without the guns) x
2.883 m. Real size as Driving Skit's prep_truck_v2.py: v1's bounds (x -0.4916..0.4916, the same cab and wheels) scaled
to 7 m (SCALE 7.119), so Driving Skit's measurements hold (TruckLamps.json, Wheels.json: its truck frame is ours turned,
ours = (x + 0.0725, -y, z), cm / 100). The box's back wall is at x -3.26 (its doors -3.28), its step and rear bumper
reach -3.57; the cab's front -3.57 the other way. In the blend the cab is toward -x.

Triangles: the Tripo parts collapse-decimated to BUDGET each (they're already welded, closed meshes with the UVs on
the loops: no seams to weld first, unlike the stretcher's glTF import), the lamps' outlines held (their border
vertices in a vertex group the decimate leaves alone), the source's custom normals dropped and the shading smooth,
split over SHARP_DEG. The box as built (13 k) but its 238 bolt heads (2.6 cm, 48 triangles each: half the box)
collapsed to ~12 each. Checked side by side with the source's previews (the same cameras, fitted to their lamps and
hubs) and close up from eye height at ~2 m: the silhouette, the guns, mirrors, wheels, lamp heads and the reaper
grille hold; the cab's window louvres and the hood's plates go a little soft.

Materials (glTF PBR, the game uses them as they are): the box: basecolor BOX_PX JPEG, roughness / metallic from its
ORM at MR_PX (PNG: R 1, G roughness, B metal), the metal capped at METAL_MAX (no environment map in the game: full
metal reads black; the stretcher and the set cap at 0.7 too; the paint is 0 already, only the bare steel is metal);
its normal map at NORMAL_PX (USE_BOX_NORMAL): flat on the panels (no visible change there at 2 m), but the diamond plate
of the rear step, the back doors' kick panels and the side's step panel is only in it. At 1024 that reads as a faint
texture at 2 m; 2048 brings the studs back (+376 kB: 3.47 MB in all). The Tripo
parts: their basecolors at most TRIPO_PX JPEG, rough 0.9, not metal (as in the blend). The logo: LOGO_PX wide PNG with
alpha, alphaMode MASK (cutoff 0.5) so the gaps between the letters are see-through, its colour spread into the clear
texels (no fringe). Every material double-sided (the Tripo parts have open bits), as the blend's.

Lamps: each lamp's lens on its own material `Lamp_<group>_<colour>` (the colour its lens reads), unlit: its own
texture (or, where it spans two parts' textures, its mean colour), rough 0.25, no emission: the game drives that.
The box's from its lens pieces (each lamp head is a grey bezel, a black housing and a coloured lens, separate
pieces; BOX_LAMPS lists where, from TruckLamps.json plus the roof's clearance lights and two small side lamps found on
the box), the headlights from part 4 (the fascia) inside HEADLIGHTS' outlines, the cab's roof markers from part 1 by
their teal, the corner lamps from parts 19 / 20 by their amber. Groups:
  front   the row over the cab: 6 white, the middle one red
  rear    the row across the back: white, red, white, red, white
  left, right  a red / white pair at each upper corner of that side (2 red, 2 white a side)
  marker  the steady ones: amber (5 clearance lights along the roof's front edge, a side marker mid-side and a small
          lamp high near the front on each side), red (5 clearance lights along the roof's back edge)
  tail    the stacks low on the back, each side: red, amber, white
  head    the headlights (white), the cab's corner lamps by them (amber)
  cab     the seven roof markers over the windscreen (blue: their texture is teal)

--previews renders the exported GLB, imported back (not the source scene), to build/ambulance/: curb.png, rear.png,
side_driver.png (the source's previews' views), compare_<view>.png (the source's preview beside ours), close_box.png,
close_front.png (~2 m, eye height), lamps.png (the Lamp_* slots lit in their colours, front and back).
"""
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
SRC_DIR = os.path.join(os.path.dirname(WEB), "Driving Skit", "Asset Drop", "armored truck v2")
SRC = os.path.join(SRC_DIR, "armored_truck_v2.blend")
OUT = os.path.join(WEB, "public", "assets", "ambulance.glb")
BUILD = os.path.join(WEB, "build", "ambulance")
TEX = os.path.join(BUILD, "tex")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PREVIEWS = "--previews" in ARGS

SCALE = 7.0 / (2 * 0.4916341)   # prep_truck_v2.py's: v1's bounds' length -> 7 m
SHARP_DEG = 35                  # the Tripo parts' shading split (prep_truck_v2.py's SMOOTH_ANGLE)
BOX_PX, NORMAL_PX, MR_PX, TRIPO_PX, LOGO_PX = 2048, 1024, 1024, 1024, 1024
JPEG_Q = 88
USE_BOX_NORMAL = True           # the diamond plate (rear step, door kick panels, side step panel) is only in it
METAL_MAX = 0.7
MIN_FACES = 20                  # a Tripo lamp's least faces (in the source mesh)
BOLT_TRIS = 12                  # each bolt head's triangles after (from 48)
# Tripo part -> (name, triangles kept)
BUDGET = {
    1: ("Cab", 14000), 4: ("Front", 7000), 5: ("GunLeft", 3500), 6: ("GunRight", 3500),
    2: ("WheelFL", 2200), 16: ("WheelFR", 2200), 7: ("WheelRL", 2200), 3: ("WheelsRR", 3600),
    8: ("Chassis", 2500), 9: ("Underbody", 1000), 11: ("FlareL", 900), 13: ("FlareR", 900),
    12: ("DoorPlateL", 500), 15: ("DoorPlateR", 500), 19: ("FenderL", 700), 20: ("FenderR", 700),
    21: ("MudflapL", 200), 22: ("MudflapR", 200), 23: ("WellL", 250), 24: ("WellR", 250),
}
# the box's lamps: (group, colour, centre in Driving Skit's truck frame: x forward, y to the right, z up, cm).
# TruckLamps.json's (v2), plus the clearance lights along the roof's front and back edges and a small amber lamp high on
# each side near the front (found on the box, not in TruckLamps.json). Each picks the lens: the smallest piece of the
# box near the centre that isn't the black housing.
BOX_LAMPS = (
    [("front", c, (70.0, y, 268.4)) for y, c in ((113.5, "white"), (76.3, "white"), (39.2, "white"), (4.6, "red"),
                                                 (-29.9, "white"), (-67.1, "white"), (-104.2, "white"))]
    + [("rear", c, (-337.8, y, 268.4)) for y, c in ((-96.3, "white"), (-40.5, "red"), (4.6, "white"), (49.8, "red"),
                                                    (105.5, "white"))]
    + [("right", "red", (18.5, 142.1, 268.4)), ("right", "white", (46.9, 141.9, 268.4)),
       ("right", "red", (-288.4, 142.1, 268.4)), ("right", "white", (-316.8, 141.9, 268.4)),
       ("left", "red", (46.9, -132.8, 268.4)), ("left", "white", (18.5, -132.7, 268.4)),
       ("left", "red", (-288.4, -132.8, 268.4)), ("left", "white", (-316.8, -132.7, 268.4))]
    + [("marker", "amber", (-181.7, 141.3, 146.7)), ("marker", "amber", (-181.7, -132.0, 146.7)),
       ("marker", "amber", (59.0, 139.8, 180.1)), ("marker", "amber", (59.0, -130.4, 180.1))]
    + [("marker", "amber", (63.8, y, 283.0)) for y in (-112.2, -19.3, 4.6, 28.5, 121.5)]
    + [("marker", "red", (-331.5, y, 283.0)) for y in (-112.2, -19.3, 4.6, 28.5, 121.5)]
    + [("tail", c, (-337.9, y, z)) for y in (113.9, -104.6)
       for z, c in ((166.6, "red"), (146.7, "amber"), (126.1, "white"))]
)
# the headlights' lenses on part 4: outlines in our frame's (y, z), m, seen from the front (faces toward +x in them)
HEADLIGHTS = [[(-1.038, 1.273), (-0.678, 1.281), (-0.693, 0.991), (-1.014, 0.994)],
              [(0.515, 1.281), (0.920, 1.273), (0.897, 0.991), (0.548, 0.991)]]
# the cab's roof markers (part 1) and corner lamps (parts 19, 20): (part, group, colour, box min, box max (m), test)
TRIPO_LAMPS = [
    (1, "cab", "blue", (1.15, -0.85, 1.95), (1.9, 0.85, 2.25), "teal"),
    (20, "head", "amber", (2.75, -1.2, 1.17), (3.45, -0.95, 1.34), "amber"),
    (19, "head", "amber", (2.75, 0.85, 1.17), (3.45, 1.1, 1.34), "amber"),
]


def log(*a):
    print("AMBULANCE|", *a, flush=True)


def colour_ok(test, c):
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    if test == "teal":
        return (b > 0.3) & (g > 0.3) & (r < 0.75 * np.minimum(g, b))
    if test == "amber":
        return (r > 0.4) & (r > 1.3 * g) & (g > 1.5 * b)
    raise ValueError(test)


def classify(c):
    """A lens's colour name from its mean texel colour (sRGB)."""
    r, g, b = c
    if r > 1.6 * g and r > 1.6 * b:
        return "red" if g < 0.45 * r else "amber"
    if r > 1.3 * b and g > 1.3 * b and r > g:
        return "amber"
    if b > 1.3 * r:
        return "blue"
    return "white"


def clusters(pts, gap):
    """Group points closer than gap (single linkage, on a grid): a label per point."""
    cell = {}
    for i, k in enumerate(map(tuple, np.floor(pts / gap).astype(int))):
        cell.setdefault(k, []).append(i)
    parent = list(range(len(pts)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for k, idx in cell.items():
        near = [j for dx in (-1, 0, 1) for dy in (-1, 0, 1) for dz in (-1, 0, 1)
                for j in cell.get((k[0] + dx, k[1] + dy, k[2] + dz), ())]
        for i in idx:
            for j in near:
                if j > i and np.sum((pts[i] - pts[j]) ** 2) < gap * gap:
                    a, b = find(i), find(j)
                    if a != b:
                        parent[a] = b
    _, lab = np.unique([find(i) for i in range(len(pts))], return_inverse=True)
    return lab


def pixels(img):
    w, h = img.size
    a = np.empty(w * h * img.channels, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, img.channels)


def shrink(px, size):
    """Box-filter a square image down by a whole factor."""
    h = px.shape[0]
    if h <= size:
        return px
    f = h // size
    return px.reshape(size, f, size, f, px.shape[2]).mean(axis=(1, 3))


def write_image(name, px, fmt, colour=True):
    """Save px (h, w, 3 or 4; rows bottom-up, as Blender's) to TEX and load it back as a file image, so the glTF
    exporter embeds the file's own bytes."""
    os.makedirs(TEX, exist_ok=True)
    h, w, c = px.shape
    path = os.path.join(TEX, name + (".jpg" if fmt == "JPEG" else ".png"))
    im = bpy.data.images.new("tmp_" + name, w, h, alpha=(c == 4))
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :c] = np.clip(px, 0, 1)
    im.pixels.foreach_set(rgba.ravel())
    im.filepath_raw = path
    im.file_format = fmt
    if fmt == "JPEG":
        im.save(quality=JPEG_Q)
    else:
        im.save()
    bpy.data.images.remove(im)
    img = bpy.data.images.load(path)
    img.name = name
    if not colour:
        img.colorspace_settings.name = "Non-Color"
    return img


def face_data(me):
    n = len(me.polygons)
    cen = np.empty(n * 3, np.float32)
    me.polygons.foreach_get("center", cen)
    nor = np.empty(n * 3, np.float32)
    me.polygon_normals.foreach_get("vector", nor)
    ls = np.empty(n, np.int32)
    me.polygons.foreach_get("loop_start", ls)
    lt = np.empty(n, np.int32)
    me.polygons.foreach_get("loop_total", lt)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", uv)
    uvc = np.add.reduceat(uv.reshape(-1, 2), ls) / lt[:, None]
    area = np.empty(n, np.float32)
    me.polygons.foreach_get("area", area)
    return cen.reshape(-1, 3), nor.reshape(-1, 3), uvc, area


def sample(px, uv):
    h, w = px.shape[:2]
    x = np.clip((uv[:, 0] % 1.0 * w).astype(int), 0, w - 1)
    y = np.clip((uv[:, 1] % 1.0 * h).astype(int), 0, h - 1)
    return px[y, x, :3]


def in_polygon(p, poly):
    """Points p (n, 2) inside the polygon (ray casting)."""
    inside = np.zeros(len(p), bool)
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % len(poly)]
        cross = ((y1 > p[:, 1]) != (y2 > p[:, 1]))
        xi = x1 + (p[:, 1] - y1) * (x2 - x1) / ((y2 - y1) or 1e-12)
        inside ^= cross & (p[:, 0] < xi)
    return inside


def components(me):
    """Each face's connected piece (by shared vertices)."""
    parent = list(range(len(me.vertices)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    ev = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get("vertices", ev)
    for a, b in ev.reshape(-1, 2):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
    roots = np.array([find(i) for i in range(len(parent))])
    first = np.array([p.vertices[0] for p in me.polygons])
    _, comp = np.unique(roots[first], return_inverse=True)
    return comp


def tris(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def keep_obs(parts_out):
    return [p[0] for p in parts_out]


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    new = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.modifiers.clear()
    ob.data = new
    bpy.data.meshes.remove(old)


def decimate(ob, ratio, group=None, invert=False, factor=1.0):
    mod = ob.modifiers.new("dec", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = min(1.0, ratio)
    mod.use_collapse_triangulate = True
    if group:
        mod.vertex_group = group
        mod.invert_vertex_group = invert
        mod.vertex_group_factor = factor
    apply_modifiers(ob)


def material(name, base=None, colour=(0.8, 0.8, 0.8), rough=0.9, metal=0.0, normal=None, mr=None, alpha=None):
    m = bpy.data.materials.new(name)
    if not m.node_tree:
        m.use_nodes = True
    m.use_backface_culling = False
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if base is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = base
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha:
            rnd = nt.nodes.new("ShaderNodeMath")
            rnd.operation = "ROUND"                  # glTF: alphaMode MASK, cutoff 0.5
            nt.links.new(t.outputs["Alpha"], rnd.inputs[0])
            nt.links.new(rnd.outputs[0], bsdf.inputs["Alpha"])
    else:
        bsdf.inputs["Base Color"].default_value = (*colour, 1.0)
    if normal is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = normal
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    if mr is not None:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = mr
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    return m


def srgb_to_lin(c):
    c = np.asarray(c, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def source_image(ob, kind="basecolor"):
    for m in ob.data.materials:
        for nd in m.node_tree.nodes:
            if nd.type == "TEX_IMAGE" and nd.image and kind in nd.image.name.lower():
                return nd.image
    for m in ob.data.materials:
        for nd in m.node_tree.nodes:
            if nd.type == "TEX_IMAGE" and nd.image:
                return nd.image
    return None


def export():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.dither_intensity = 0.0
    with bpy.data.libraries.load(SRC, link=False) as (src, dst):
        dst.objects = [n for n in src.objects]
    obs = {o.name: o for o in dst.objects if o is not None and o.type == "MESH"}
    for o in obs.values():
        bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()

    # the frame: origin under the middle of the plan bounds, on the ground; cab toward +x; real size
    lo, hi = np.full(3, 1e9), np.full(3, -1e9)
    for o in obs.values():
        co = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get("co", co)
        co = co.reshape(-1, 3) @ np.array(o.matrix_world)[:3, :3].T + np.array(o.matrix_world)[:3, 3]
        lo, hi = np.minimum(lo, co.min(0)), np.maximum(hi, co.max(0))
    org = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]))
    M = Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Scale(SCALE, 4) @ Matrix.Translation(-org)
    for o in obs.values():
        o.data.transform(M @ o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
    shift = np.array([SCALE * org.x, SCALE * org.y, -SCALE * org.z])   # truck frame (m) -> ours: (x, -y, z) + shift
    log("source %d objects, %d triangles; origin (source) %.4f %.4f %.4f; truck frame -> ours: x + %.4f" % (
        len(obs), sum(tris(o.data) for o in obs.values()), org.x, org.y, org.z, shift[0]))

    def truck(c_cm):
        return np.array([c_cm[0] / 100 + shift[0], -c_cm[1] / 100 + shift[1], c_cm[2] / 100 + shift[2]])

    lamp_faces = {}         # (group, colour) -> dict(faces, lamps, parts, tex, colours)

    def lamp_slot(me, key, part, tex):
        rec = lamp_faces.setdefault(key, dict(faces=0, lamps=0, parts=[], tex=tex, colours=[]))
        if part not in rec["parts"]:
            rec["parts"].append(part)
        nm = "Lamp_%s_%s" % key
        if nm not in me.materials:
            me.materials.append(bpy.data.materials.get(nm) or bpy.data.materials.new(nm))
        return rec, list(me.materials.keys()).index(nm)
    parts_out = []          # (object, name, triangles before)

    # ---- textures
    box = obs["v2_box"]
    box_bc = pixels(source_image(box, "basecolor"))
    tex_box = write_image("T_Ambulance_Box", shrink(box_bc[..., :3], BOX_PX), "JPEG")
    tex_box_n = None
    if USE_BOX_NORMAL:
        tex_box_n = write_image("T_Ambulance_Box_N", shrink(pixels(source_image(box, "normal"))[..., :3], NORMAL_PX),
                                "PNG", colour=False)
    orm = shrink(pixels(source_image(box, "orm"))[..., :3], MR_PX)
    mr = np.dstack((np.ones_like(orm[..., 0]), orm[..., 1], np.minimum(orm[..., 2], METAL_MAX)))
    tex_box_mr = write_image("T_Ambulance_Box_MR", mr, "PNG", colour=False)

    # ---- the box: lamps by their lens pieces, the bolts simplified
    me = box.data
    cen, nor, uvc, area = face_data(me)
    col = sample(box_bc, uvc)
    comp = components(me)
    ncomp = comp.max() + 1
    c_lo = np.full((ncomp, 3), 1e9)
    c_hi = np.full((ncomp, 3), -1e9)
    np.minimum.at(c_lo, comp, cen)
    np.maximum.at(c_hi, comp, cen)
    vco = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", vco)
    vco = vco.reshape(-1, 3)
    for p in me.polygons:                   # bounds from the vertices, not the face centres
        c = comp[p.index]
        pts = vco[list(p.vertices)]
        c_lo[c] = np.minimum(c_lo[c], pts.min(0))
        c_hi[c] = np.maximum(c_hi[c], pts.max(0))
    c_mid, c_size = (c_lo + c_hi) / 2, c_hi - c_lo
    c_area = np.bincount(comp, area, ncomp)
    c_col = np.stack([np.bincount(comp, area * col[:, i], ncomp) for i in range(3)], 1) / np.maximum(c_area, 1e-12)[:, None]
    c_lum = c_col @ np.array([0.3, 0.59, 0.11])
    c_tris = np.bincount(comp, np.array([len(p.vertices) - 2 for p in me.polygons]), ncomp)
    mat_idx = np.zeros(len(me.polygons), np.int32)
    used = set()
    # bolt heads: 48-triangle pieces 2-3 cm across
    is_bolt = (c_tris == 48) & (c_size.max(1) > 0.02) & (c_size.max(1) < 0.03)
    for grp, colour, c_cm in BOX_LAMPS:
        c = truck(c_cm)
        near = np.where(np.all(np.abs(c_mid - c) < 0.12, axis=1) & (c_lum > 0.12) & (c_size.max(1) < 0.3)
                        & ~is_bolt)[0]
        if not len(near):
            raise SystemExit("no lens at %s %s %s" % (grp, colour, c_cm))
        lens = near[np.argmin(np.prod(np.maximum(c_size[near], 0.005), axis=1))]
        assert lens not in used, (grp, colour, c_cm)
        used.add(lens)
        seen = classify(c_col[lens])
        if seen != colour:
            log("note: lens at %s reads %s (%s), listed %s" % (c_cm, seen, np.round(c_col[lens], 2), colour))
        rec, slot = lamp_slot(me, (grp, colour), "Box", tex_box)
        mat_idx[comp == lens] = slot
        rec["faces"] += int(c_tris[lens])
        rec["lamps"] += 1
    me.polygons.foreach_set("material_index", mat_idx)
    # the bolt heads -> a vertex group the collapse works in alone
    bolts = np.where(is_bolt)[0]
    vg = box.vertex_groups.new(name="bolts")
    bolt_verts = sorted({v for p in me.polygons if comp[p.index] in set(bolts.tolist()) for v in p.vertices})
    vg.add(bolt_verts, 1.0, "REPLACE")
    before = tris(me)
    bolt_tris = int(c_tris[bolts].sum())
    target = before - bolt_tris + len(bolts) * BOLT_TRIS
    decimate(box, target / before, group="bolts", factor=1000.0)
    box.vertex_groups.clear()
    log("box: %d -> %d triangles (%d bolt heads, %d -> ~%d each), %d lamp lenses" % (
        before, tris(box.data), len(bolts), bolt_tris // max(1, len(bolts)), BOLT_TRIS, len(used)))
    box.data.materials[0] = material("Box", tex_box, rough=0.5, normal=tex_box_n, mr=tex_box_mr)
    bco = np.empty(len(box.data.vertices) * 3, np.float32)
    box.data.vertices.foreach_get("co", bco)
    bco = bco.reshape(-1, 3)
    box_bounds = [[round(float(v), 3) for v in bco.min(0)], [round(float(v), 3) for v in bco.max(0)]]
    log("box (with its lamp heads, steps and rear bumper): x %.3f..%.3f y %.3f..%.3f z %.3f..%.3f" % (
        box_bounds[0][0], box_bounds[1][0], box_bounds[0][1], box_bounds[1][1], box_bounds[0][2], box_bounds[1][2]))
    parts_out.append((box, "Box", before))

    # ---- the Tripo parts
    for n, (name, budget) in sorted(BUDGET.items()):
        ob = obs["tripo_part_%d" % n]
        me = ob.data
        if "custom_normal" in me.attributes:
            me.attributes.remove(me.attributes["custom_normal"])
        img = source_image(ob)
        px = pixels(img)
        tex = write_image("T_Ambulance_%s" % name, shrink(px[..., :3], TRIPO_PX), "JPEG")
        cen, nor, uvc, area = face_data(me)
        sel_all = np.zeros(len(me.polygons), bool)
        mat_idx = np.zeros(len(me.polygons), np.int32)
        if n == 4:
            for poly in HEADLIGHTS:
                sel = in_polygon(cen[:, 1:3], poly) & (nor[:, 0] > 0.3) & (cen[:, 0] > 2.9)
                rec, slot = lamp_slot(me, ("head", "white"), name, tex)
                mat_idx[sel] = slot
                rec["faces"] += int(sel.sum())
                rec["lamps"] += 1
                sel_all |= sel
        for part, grp, colour, bmin, bmax, test in TRIPO_LAMPS:
            if part != n:
                continue
            inside = np.all((cen >= bmin) & (cen <= bmax), axis=1)
            texel = sample(px, uvc)
            sel = inside & colour_ok(test, texel)
            # the lamps: the selected faces in clusters (gaps under 4 cm joined); a cluster of under MIN_FACES is a
            # stray texel of the colour, not a lamp
            idx = np.where(sel)[0]
            lab = clusters(cen[idx], 0.04)
            for c in range(lab.max() + 1):
                m = idx[lab == c]
                log("    cluster %d: %4d faces at %s" % (c, len(m), np.round(cen[m].mean(0), 3).tolist()))
                if len(m) < MIN_FACES:
                    sel[m] = False
            rec, slot = lamp_slot(me, (grp, colour), name, tex)
            mat_idx[sel] = slot
            rec["faces"] += int(sel.sum())
            rec["lamps"] += int(sum(np.sum(lab == c) >= MIN_FACES for c in range(lab.max() + 1)))
            rec["colours"].append(np.average(texel[sel], axis=0, weights=area[sel]))
            sel_all |= sel
            lo_, hi_ = cen[sel].min(0), cen[sel].max(0)
            log("  Lamp_%s_%s on part %d: %d faces, x %.2f..%.2f y %.2f..%.2f z %.2f..%.2f" % (
                grp, colour, n, sel.sum(), lo_[0], hi_[0], lo_[1], hi_[1], lo_[2], hi_[2]))
        me.polygons.foreach_set("material_index", mat_idx)
        before = tris(me)
        if sel_all.any():           # hold the lamps' outlines: their border vertices out of the collapse
            border = set()
            loops = [set(p.vertices) for p in me.polygons]
            lamp_v = set().union(*(loops[i] for i in np.where(sel_all)[0]))
            for i in np.where(~sel_all)[0]:
                border |= loops[i] & lamp_v
            vg = ob.vertex_groups.new(name="keep")
            vg.add(sorted(border), 1.0, "REPLACE")
            decimate(ob, budget / before, group="keep", invert=True, factor=1.0)
            ob.vertex_groups.clear()
        else:
            decimate(ob, budget / before)
        me = ob.data
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(SHARP_DEG))
        me.materials[0] = material(name, tex, rough=0.9)
        parts_out.append((ob, name, before))
        log("P%02d %-11s %7d -> %6d triangles, texture %d px" % (n, name, before, tris(me), min(TRIPO_PX, img.size[0])))

    # ---- the logo
    logo_obs = [o for nm, o in obs.items() if nm.startswith("v2_logo")]
    lpx = pixels(source_image(logo_obs[0]))
    h, w = lpx.shape[:2]
    lw, lh = LOGO_PX, round(LOGO_PX * h / w)
    # premultiplied while resampled (the clear texels' colour doesn't bleed into the edges), then the colour spread
    # into the clear texels so a masked edge's filtering stays the letters' own colour
    pre = lpx.copy()
    pre[..., :3] *= pre[..., 3:4]
    iy = (np.arange(lh) + 0.5) * h / lh - 0.5
    ix = (np.arange(lw) + 0.5) * w / lw - 0.5
    res = np.zeros((lh, lw, 4), np.float32)
    k = w / lw                         # box filter as wide as the scale
    for dy in np.linspace(-k / 2 + 0.5, k / 2 - 0.5, max(1, round(k))):
        for dx in np.linspace(-k / 2 + 0.5, k / 2 - 0.5, max(1, round(k))):
            yy = np.clip(np.round(iy + dy).astype(int), 0, h - 1)
            xx = np.clip(np.round(ix + dx).astype(int), 0, w - 1)
            res += pre[yy][:, xx]
    res /= max(1, round(k)) ** 2
    a = res[..., 3:4]
    rgb = np.where(a > 1e-4, res[..., :3] / np.maximum(a, 1e-4), 0)
    filled = a[..., 0] > 0.02
    for _ in range(12):               # spread the colour 12 texels into the clear area
        acc = np.zeros_like(rgb)
        cnt = np.zeros(filled.shape, np.float32)
        for sy, sx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            m = np.roll(filled, (sy, sx), (0, 1))
            acc += np.roll(rgb, (sy, sx), (0, 1)) * m[..., None]
            cnt += m
        grow = ~filled & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        filled |= grow
    tex_logo = write_image("T_Ambulance_Logo", np.dstack((rgb, a)), "PNG")
    logo_mat = material("Logo", tex_logo, rough=0.5, alpha=True)
    for o in logo_obs:
        o.data.materials.clear()
        o.data.materials.append(logo_mat)
        parts_out.append((o, "Logo", tris(o.data)))

    # ---- the lamps' materials
    lamp_list = []
    for key, rec in sorted(lamp_faces.items()):
        nm = "Lamp_%s_%s" % key
        m = bpy.data.materials[nm]
        if not m.node_tree:
            m.use_nodes = True
        m.use_backface_culling = False
        bsdf = m.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Roughness"].default_value = 0.25
        bsdf.inputs["Metallic"].default_value = 0.0
        if len(rec["parts"]) > 1:           # from two parts' textures: their mean colour, flat
            c = np.mean(rec["colours"], axis=0)
            bsdf.inputs["Base Color"].default_value = (*srgb_to_lin(c), 1.0)
            how = "flat sRGB %s" % np.round(c, 2).tolist()
        else:
            t = m.node_tree.nodes.new("ShaderNodeTexImage")
            t.image = rec["tex"]
            m.node_tree.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
            how = rec["tex"].name
        lamp_list.append((nm, rec["faces"], rec["lamps"], ", ".join(rec["parts"]), how))

    # ---- one mesh
    for o in obs.values():
        if o not in [p[0] for p in parts_out]:
            bpy.data.objects.remove(o)
    per_part = [(name, before, tris(o.data)) for o, name, before in parts_out]
    for o in keep_obs(parts_out):          # one UV layer, the same name on every part (else the join keeps both)
        uvs = o.data.uv_layers
        for extra in list(uvs)[1:]:
            uvs.remove(extra)
        uvs[0].name = "UVMap"
    bpy.ops.object.select_all(action="DESELECT")
    keep = [p[0] for p in parts_out]
    for o in keep:
        o.select_set(True)
    bpy.context.view_layer.objects.active = keep[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = ob.data.name = "Ambulance"
    # drop unused slots (the source's)
    used_idx = sorted({p.material_index for p in ob.data.polygons})
    remap = {old: new for new, old in enumerate(used_idx)}
    mats = [ob.data.materials[i] for i in used_idx]
    idx = np.array([remap[p.material_index] for p in ob.data.polygons], np.int32)
    ob.data.materials.clear()
    for m in mats:
        ob.data.materials.append(m)
    ob.data.polygons.foreach_set("material_index", idx)
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_apply=True,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                              export_draco_position_quantization=14, export_draco_normal_quantization=10,
                              export_draco_texcoord_quantization=12, export_image_format="AUTO",
                              export_vertex_color="NONE", export_cameras=False, export_lights=False)
    co = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    lo, hi = co.min(0), co.max(0)
    total = tris(ob.data)
    log("wrote %s: %.2f MB, %d triangles, %d materials, %.3f x %.3f x %.3f m (x %.3f..%.3f y %.3f..%.3f z %.3f..%.3f)" % (
        OUT, os.path.getsize(OUT) / 1e6, total, len(ob.data.materials), *(hi - lo), lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]))
    for name, before, after in per_part:
        log("  part %-11s %7d -> %6d" % (name, before, after))
    names = [m.name for m in ob.data.materials]
    per_mat = np.bincount([p.material_index for p in ob.data.polygons], minlength=len(names))
    lamp_list = [(nm, int(per_mat[names.index(nm)]), lamps, part, how) for nm, _, lamps, part, how in lamp_list]
    for nm, faces, lamps, part, how in lamp_list:
        log("  %-18s %5d triangles, %2d lamps (%s; %s)" % (nm, faces, lamps, part, how))
    for img in bpy.data.images:
        if img.filepath and os.path.dirname(bpy.path.abspath(img.filepath)) == TEX:
            log("  texture %-24s %4d x %4d  %s  %.0f kB" % (img.name, img.size[0], img.size[1],
                                                         os.path.splitext(img.filepath)[1],
                                                         os.path.getsize(bpy.path.abspath(img.filepath)) / 1e3))
    info = dict(file=os.path.relpath(OUT, WEB), triangles=total, size_m=[round(float(v), 3) for v in hi - lo],
                bounds_m=[[round(float(v), 3) for v in lo], [round(float(v), 3) for v in hi]], box_bounds_m=box_bounds,
                parts=[dict(name=nm, triangles_source=b, triangles=a) for nm, b, a in per_part],
                lamps=[dict(material=nm, triangles=f, lamps=n, part=p) for nm, f, n, p, _ in lamp_list])
    os.makedirs(BUILD, exist_ok=True)
    json.dump(info, open(os.path.join(BUILD, "ambulance.json"), "w"), indent=1)


# ---- previews: the exported GLB imported back, in a grey studio like the source's previews'
# view -> (camera location, aim, lens mm on a 36 mm wide sensor, the source's preview)
VIEWS = {   # fitted to the previews (lamps and hubs at their pixels, level horizon: 1-2 px rms)
    "curb": ((4.483, -10.148, 3.781), (-0.276, -0.006, 1.263), 48.6, "v2_curb.jpg"),
    "rear": ((-13.18, 6.761, 4.392), (-0.086, -0.088, 1.237), 59.0, "v2_rear.jpg"),
    "side_driver": ((-0.902, 13.978, 1.951), (-0.255, -0.264, 1.4), 64.5, "v2_side_driver.jpg"),
    # close, from the player's eye height: the box's back corner, the cab's front corner (no source preview)
    "close_box": ((-4.6, 2.9, 1.7), (-2.6, 1.3, 1.9), 30, None),
    "close_front": ((4.9, -2.0, 1.7), (2.6, -0.6, 1.1), 30, None),
}
LAMP_TINT = {"red": (1.0, 0.02, 0.02), "white": (1.0, 1.0, 1.0), "blue": (0.05, 0.2, 1.0), "amber": (1.0, 0.45, 0.0)}


def previews():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=OUT)
    sc = bpy.context.scene
    tris_in = sum(tris(o.data) for o in sc.objects if o.type == "MESH")
    log("previews: %s imported back, %d triangles" % (os.path.basename(OUT), tris_in))
    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = 64
    sc.render.resolution_x, sc.render.resolution_y = 1500, 950
    sc.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("W")
    if not w.node_tree:
        w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.5, 0.51, 0.53, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    sc.world = w
    floor = bpy.data.objects.new("Floor", bpy.data.meshes.new("Floor"))
    floor.data.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    fm = bpy.data.materials.new("Floor")
    if not fm.node_tree:
        fm.use_nodes = True
    fm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.36, 0.36, 0.37, 1)
    fm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8
    floor.data.materials.append(fm)
    sc.collection.objects.link(floor)
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy, sun.data.angle = 3.0, math.radians(8)
    sun.rotation_euler = (math.radians(40), 0, math.radians(-30))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.sensor_fit, cam.data.sensor_width = "HORIZONTAL", 36
    sc.collection.objects.link(cam)
    sc.camera = cam

    def shoot(view, path):
        loc, aim, lens, _ = VIEWS[view]
        # the key over the camera's left shoulder, as the source's previews are lit
        back = Vector((loc[0] - aim[0], loc[1] - aim[1], 0)).normalized()
        left = Vector((0, 0, 1)).cross(-back).normalized() * -1
        to_sun = (back * math.cos(math.radians(45)) + left * math.sin(math.radians(45))).normalized()
        to_sun = (to_sun * math.cos(math.radians(50)) + Vector((0, 0, math.sin(math.radians(50))))).normalized()
        sun.rotation_euler = (-to_sun).to_track_quat("-Z", "Y").to_euler()
        cam.location = loc
        cam.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        return path

    os.makedirs(BUILD, exist_ok=True)
    for view, (_, _, _, ref) in list(VIEWS.items()):
        ours = shoot(view, os.path.join(BUILD, view + ".png"))
        if ref:
            side_by_side(os.path.join(SRC_DIR, "previews", ref), ours, os.path.join(BUILD, "compare_%s.png" % view))
    # the lamps' slots lit, by colour (and the rest darker), front and back
    for m in bpy.data.materials:
        if not m.node_tree or "Principled BSDF" not in m.node_tree.nodes:
            continue
        b = m.node_tree.nodes["Principled BSDF"]
        if m.name.startswith("Lamp_"):
            c = LAMP_TINT[m.name.split("_")[-1]]
            b.inputs["Emission Color"].default_value = (*c, 1)
            b.inputs["Emission Strength"].default_value = 3.0
    VIEWS["lamps_front"] = ((8.5, -6.5, 4.2), (0.8, 0.0, 1.7), 40, None)
    VIEWS["lamps_rear"] = ((-9.0, 5.5, 4.2), (-1.5, 0.0, 1.7), 40, None)
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.35
    sc.view_settings.view_transform = "Standard"
    sun.data.energy = 1.0
    a = shoot("lamps_front", os.path.join(BUILD, "lamps_front.png"))
    b = shoot("lamps_rear", os.path.join(BUILD, "lamps_rear.png"))
    side_by_side(a, b, os.path.join(BUILD, "lamps.png"))
    for f in (a, b):
        os.remove(f)


def side_by_side(left, right, path):
    ims = [bpy.data.images.load(p) for p in (left, right)]
    px = [pixels(im) for im in ims]
    h = max(p.shape[0] for p in px)
    gap = 12
    out = np.ones((h, sum(p.shape[1] for p in px) + gap, 4), np.float32)
    x = 0
    for p in px:
        rgba = np.ones((p.shape[0], p.shape[1], 4), np.float32)
        rgba[..., :p.shape[2]] = p
        out[h - p.shape[0]:, x:x + p.shape[1]] = rgba
        x += p.shape[1] + gap
    im = bpy.data.images.new("sbs", out.shape[1], out.shape[0])
    im.pixels.foreach_set(out.ravel())
    im.filepath_raw = path
    im.file_format = "PNG"
    im.save()
    for i in ims + [im]:
        bpy.data.images.remove(i)


if "--previews-only" not in ARGS:
    export()
if PREVIEWS or "--previews-only" in ARGS:
    previews()
