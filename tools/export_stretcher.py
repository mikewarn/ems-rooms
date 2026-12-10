"""The EMS Rooms - the stretcher obstacle's web copy (Blender, headless, ~2 s).

  npm run stretcher

The user's stretcher (user, 2026-12-10: "a stretcher model that i would like to use as an obstacle the player has to
jump over"): the Unreal project's `Asset Drop/Models/Stretcher/Stretcher.glb` (make_stretcher.py's, a Stryker
Power-PRO 2 look without lettering; ~80 k triangles, 13 plain material slots, the cushions' grain normal map), read
only. Writes public/assets/stretcher.glb: the mesh decimated to about RATIO of its triangles (a dozen of them stand in
the hallways at a time), the normal map at NORMAL_PX, Draco. Its frame as the source's: x along it toward the foot
end, y across, z up (glTF: three.js x, z = -y, y = z); origin on the floor under its middle. src/stretchers.js places
it and measures it (its heights, for the player's collision and the pager going over it).

How (checked 2026-12-10 against the source, rendered side by side from the player's eye height at 1.5, 3 and 6 m and
close up): the glTF import comes split into separate vertices at every material change, UV seam and hard edge, and a
collapse decimate keeps all those borders as open edges: at 0.22 it held up, below ~0.16 it cracked and lost thin
parts (the X frame's cylinders, the red release lever, the side rails' panels). Welded first, the collapse spends its
triangles on the shape instead: 0.10 welded (8 k) looks as close to the source from 1.5 m on as 0.22 unwelded (17.7 k)
did; the side rails' shallow 6 mm recesses flatten out, and up close the tyres and the rails' top bars go a little
faceted. 0.08 starts to lose the lever and facet the head end's grips. After the collapse: the custom normals dropped
(interpolated through collapses they smear) and the shading split again at SHARP_DEG, as make_stretcher.py's
smooth_build did; the UVs box-mapped again as make_stretcher.py did (per face its dominant axis, 10 cm a unit), so the
vinyl's grain can't smear across welded seams. Bounds as the source's but the U-bar's top ~1 mm lower (0.934 m).
"""
import math
import os
import sys

import bmesh
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
SRC = os.path.join(os.path.dirname(WEB), "Backrooms", "Asset Drop", "Models", "Stretcher", "Stretcher.glb")
OUT = os.path.join(WEB, "public", "assets", "stretcher.glb")
RATIO = 0.10                # of its triangles kept (~8 k); 0.12 if it's seen closer than ~1 m often (rounder tyres
                            # and side rail bars)
SHARP_DEG = 40              # shading split where the faces meet at more than this, as make_stretcher.py's
TILE_M = 0.10               # the box-mapped UVs' unit, as make_stretcher.py's TILE (10 cm)
NORMAL_PX = 256             # the grain normal map's size: 10 cm a repeat, so 0.4 mm a texel; even at 0.6 m on a 1.5x
                            # desktop screen a repeat is ~160 px across (512 was 0.59 MB of the file's 0.71)

if not os.path.exists(SRC):
    sys.exit("no stretcher at %s" % SRC)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
assert len(meshes) == 1, [o.name for o in meshes]
ob = meshes[0]
ob.name = "SM_Stretcher"
me = ob.data
before = sum(len(p.vertices) - 2 for p in me.polygons)

# welded: the import's split vertices (exactly coincident) joined
bm = bmesh.new()
bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
bm.to_mesh(me)
bm.free()
if "custom_normal" in me.attributes:
    me.attributes.remove(me.attributes["custom_normal"])

# decimated (collapse keeps the material slots)
bpy.context.view_layer.objects.active = ob
ob.select_set(True)
mod = ob.modifiers.new("dec", "DECIMATE")
mod.decimate_type = "COLLAPSE"
mod.ratio = RATIO
mod.use_collapse_triangulate = True
bpy.ops.object.modifier_apply(modifier=mod.name)
after = sum(len(p.vertices) - 2 for p in me.polygons)

# box-mapped UVs again, and the shading split where it bends sharply
uv = me.uv_layers[0].data
for p in me.polygons:
    ax = max(range(3), key=lambda i: abs(p.normal[i]))
    a, b = [(1, 2), (0, 2), (0, 1)][ax]
    for li in p.loop_indices:
        co = me.vertices[me.loops[li].vertex_index].co
        uv[li].uv = (co[a] / TILE_M, co[b] / TILE_M)
me.shade_smooth()
me.set_sharp_from_angle(angle=math.radians(SHARP_DEG))

for im in bpy.data.images:
    if im.size[0] > NORMAL_PX:
        im.scale(NORMAL_PX, NORMAL_PX)
    im.file_format = "PNG"

bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_apply=True,
                          export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                          export_draco_position_quantization=14, export_draco_normal_quantization=10,
                          export_draco_texcoord_quantization=12, export_image_format="AUTO",
                          export_vertex_color="NONE", export_cameras=False, export_lights=False)
lo = [min(v.co[i] for v in me.vertices) for i in range(3)]
hi = [max(v.co[i] for v in me.vertices) for i in range(3)]
print("STRETCHER| %d -> %d triangles, %d slots, %.3f x %.3f x %.3f m (z %.4f..%.4f), %.2f MB" % (
    before, after, len(me.materials), *(hi[i] - lo[i] for i in range(3)), lo[2], hi[2], os.path.getsize(OUT) / 1e6))
