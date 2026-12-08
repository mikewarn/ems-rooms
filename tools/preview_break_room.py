"""The EMS Rooms - look at the break room's contents (break_room.py) in a throwaway shell, headless (~1 min):

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/preview_break_room.py [-- VIEW ...]

Builds the contents in the room's own frame (make_level.py's arguments), a plain shell round them (floor, walls with
the doorway, ceiling, the two dome lights' places), gives every slot a look close to what the game should give it,
lights it warm from the domes and renders Eevee stills to build/preview/break_room_<view>.png. Prints each mesh's
face count.
"""
import math
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from meshkit import MB, flat_uv   # noqa: E402
import break_room                 # noqa: E402

WEB = os.path.dirname(HERE)
OUT = os.path.join(WEB, "build", "preview")
TEX = os.path.join(WEB, "public", "assets", "tex")
ROOM, DOOR, H = (-2.35, 2.45, 0.3, 5.1), (-0.55, 0.55), 2.8
DOMES = [(-1.15, 2.7), (1.25, 2.7)]
# slot -> (linear colour, roughness, metallic, emission strength (of the colour), alpha)
LOOK = {
    "CabinetWood": ((0.36, 0.2, 0.09), 0.5, 0), "Laminate": ((0.5, 0.47, 0.4), 0.35, 0),
    "Stainless": ((0.7, 0.7, 0.69), 0.22, 1), "SinkDark": ((0.02, 0.02, 0.02), 0.5, 0),
    "Fridge": ((0.78, 0.77, 0.73), 0.3, 0), "VendBody": ((0.025, 0.03, 0.04), 0.35, 0.3),
    "VendGlass": ((0.05, 0.06, 0.07), 0.03, 0, 0, 0.18), "VendGlow": ((1.0, 0.95, 0.85), 0.4, 0, 4.0),
    "Cardboard": ((0.42, 0.27, 0.13), 0.85, 0), "BoxPink": ((0.85, 0.32, 0.42), 0.7, 0),
    "PizzaCrust": ((0.55, 0.28, 0.08), 0.75, 0), "PizzaCheese": ((0.85, 0.58, 0.18), 0.4, 0),
    "Pepperoni": ((0.4, 0.05, 0.025), 0.4, 0), "Dough": ((0.72, 0.45, 0.2), 0.7, 0),
    "FrostPink": ((0.9, 0.28, 0.45), 0.3, 0), "FrostChoc": ((0.1, 0.04, 0.015), 0.3, 0),
    "FrostWhite": ((0.88, 0.86, 0.8), 0.3, 0), "SodaRed": ((0.6, 0.02, 0.02), 0.25, 0.5),
    "SodaBlue": ((0.02, 0.07, 0.5), 0.25, 0.5), "SodaGreen": ((0.03, 0.35, 0.06), 0.25, 0.5),
    "Mug": ((0.82, 0.81, 0.78), 0.15, 0), "Coffee": ((0.05, 0.02, 0.008), 0.08, 0),
    "SnackRed": ((0.7, 0.03, 0.02), 0.3, 0), "SnackBlue": ((0.03, 0.12, 0.6), 0.3, 0),
    "SnackYellow": ((0.9, 0.62, 0.03), 0.3, 0), "SnackGreen": ((0.05, 0.45, 0.07), 0.3, 0),
    "SnackOrange": ((0.9, 0.25, 0.02), 0.3, 0), "SnackPurple": ((0.28, 0.05, 0.45), 0.3, 0),
    "ChairBlue": ((0.03, 0.1, 0.32), 0.45, 0), "Couch": ((0.17, 0.12, 0.08), 0.95, 0),
    "Cork": ((0.48, 0.29, 0.13), 0.95, 0), "Paper": ((0.82, 0.82, 0.77), 0.9, 0),
    "StarBlue": ((0.0, 0.1, 0.5), 0.5, 0), "BagRed": ((0.5, 0.02, 0.02), 0.7, 0),
    "Reflector": ((0.7, 0.72, 0.7), 0.3, 0.4), "Screen": ((0.02, 0.05, 0.045), 0.1, 0, 0.5),
    "Chrome": ((0.9, 0.9, 0.9), 0.08, 1), "Rubber": ((0.02, 0.02, 0.02), 0.8, 0),
    "PlaqueText": ((0.03, 0.03, 0.03), 0.5, 0), "SignText": ((0.85, 0.85, 0.85), 0.3, 0, 2.5),
    "SignGreen": ((0.1, 1.0, 0.35), 0.3, 0, 3.0), "CabinetGlass": ((0.03, 0.035, 0.04), 0.05, 0),
    "Sanitizer": ((0.82, 0.82, 0.8), 0.3, 0), "SanitizerGrey": ((0.22, 0.23, 0.24), 0.4, 0),
    "VentSlot": ((0.01, 0.01, 0.01), 0.9, 0), "OutletSlot": ((0.01, 0.01, 0.01), 0.8, 0),
    "Handle": ((0.8, 0.8, 0.8), 0.2, 1), "KickPlate": ((0.75, 0.75, 0.75), 0.3, 1),
    # the throwaway shell's
    "Paint": ((0.72, 0.6, 0.45), 0.6, 0), "Floor": ((0.55, 0.5, 0.42), 0.4, 0), "Plaster": ((0.74, 0.74, 0.72), 0.9, 0),
    "Skirting": ((0.3, 0.25, 0.2), 0.4, 0), "DomeLens": ((1.0, 0.95, 0.85), 0.3, 0, 6.0),
}
TEXTURED = {"Tile": "T_Tile_C.jpg", "Paint": "T_Paint_C.jpg", "Floor": "T_VCT_C.jpg"}
# view -> camera (Unreal's frame, the room's), aim, lens (mm, 36 mm wide)
VIEWS = {
    "door": ((0.0, 0.45, 1.62), (0.2, 4.0, 1.0), 15),
    "ne": ((1.3, 4.55, 1.8), (-0.8, 2.2, 0.75), 17),
    "table": ((0.55, 1.75, 1.35), (-0.15, 2.95, 0.76), 26),
    "vending": ((0.5, 2.4, 1.3), (2.35, 3.6, 1.05), 20),
    "kitchen": ((0.4, 2.6, 1.55), (-0.9, 5.1, 1.1), 18),
    "west": ((1.9, 1.0, 1.6), (-2.35, 2.4, 1.1), 16),
    "food": ((0.1, 2.75, 1.05), (-0.25, 3.25, 0.76), 32),
    "donuts": ((0.15, 2.45, 1.1), (-0.3, 2.85, 0.78), 35),
    "se": ((-0.6, 2.9, 1.5), (2.4, 1.0, 0.85), 18),
    "sink": ((0.0, 4.2, 1.45), (-0.15, 4.85, 0.9), 24),
}


def shell():
    """floor, four walls (the doorway in the south one), ceiling, skirting, the domes' lenses"""
    x0, x1, y0, y1 = ROOM
    d0, d1 = DOOR
    mb = MB(["Floor", "Paint", "Plaster", "Skirting", "DomeLens"])
    pts = [(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)]
    mb.face(pts, (0, 0, 1), "Floor", [(p[0] / 1.2, p[1] / 1.2) for p in pts])
    mb.face([(d0, y0 - 1.5, 0), (d1, y0 - 1.5, 0), (d1, y0, 0), (d0, y0, 0)], (0, 0, 1), "Floor", [(0, 0)] * 4)
    pts = [(x0, y0, H), (x1, y0, H), (x1, y1, H), (x0, y1, H)]
    mb.face(pts, (0, 0, -1), "Plaster", [(0, 0)] * 4)
    uv = lambda p, n: ((p[1] if abs(n[0]) > 0.5 else p[0]), p[2])      # noqa: E731
    for wall in ((x0 - 0.3, x0, y0 - 0.3, y1 + 0.3), (x1, x1 + 0.3, y0 - 0.3, y1 + 0.3), (x0, x1, y1, y1 + 0.3),
                 (x0, d0, y0 - 0.3, y0), (d1, x1, y0 - 0.3, y0)):
        mb.box(*wall, 0.0, H, "Paint", uv, skip=("top", "bottom"))
    mb.box(d0, d1, y0 - 0.3, y0, 2.1, H, "Paint", uv, skip=("top",))
    for a, b, c, d in ((x0, x0 + 0.012, y0, y1), (x1 - 0.012, x1, y0, y1), (x0, x1, y1 - 0.012, y1),
                       (x0, d0, y0, y0 + 0.012), (d1, x1, y0, y0 + 0.012)):
        mb.box(a, b, c, d, 0.0, 0.1, "Skirting", flat_uv, skip=("bottom",))
    for dx, dy in DOMES:
        mb.revolve((dx, dy, H), (0, 0, 1), [(0.153, 0.0), (0.14, -0.03), (0.1, -0.06), (0.0, -0.08)], "DomeLens", seg=32)
    return mb.build("Shell")


def look(m):
    slot = m.name[3:] if m.name.startswith("BR_") else m.name
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    v = LOOK.get(slot, ((0.5, 0.0, 0.5), 0.5, 0))           # (an unknown slot shows magenta)
    col, rough, metal = v[0], v[1], v[2]
    bsdf.inputs["Base Color"].default_value = (*col, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    m.diffuse_color = (*col, 1)
    if len(v) > 3 and v[3]:
        bsdf.inputs["Emission Color"].default_value = (*col, 1)
        bsdf.inputs["Emission Strength"].default_value = v[3]
    if len(v) > 4:
        bsdf.inputs["Alpha"].default_value = v[4]
        m.surface_render_method = "BLENDED"
    if slot in TEXTURED and os.path.exists(os.path.join(TEX, TEXTURED[slot])):
        img = nt.nodes.new("ShaderNodeTexImage")
        img.image = bpy.data.images.load(os.path.join(TEX, TEXTURED[slot]))
        nt.links.new(img.outputs["Color"], bsdf.inputs["Base Color"])
    if slot not in LOOK and slot not in TEXTURED:
        print("PREVIEW| no look for slot", slot)


def camera(name, eye, aim, lens):
    """a camera from Unreal's frame (y flipped into Blender's)"""
    e = np.array((eye[0], -eye[1], eye[2]))
    a = np.array((aim[0], -aim[1], aim[2]))
    d = a - e
    cam = bpy.data.cameras.new(name)
    cam.lens, cam.sensor_width = lens, 36.0
    cam.clip_start = 0.02
    ob = bpy.data.objects.new(name, cam)
    bpy.context.scene.collection.objects.link(ob)
    yaw = math.atan2(d[1], d[0]) - math.pi / 2
    pitch = math.atan2(d[2], math.hypot(d[0], d[1]))
    ob.rotation_euler = (math.pi / 2 + pitch, 0.0, yaw)
    ob.location = tuple(e)
    return ob


def main():
    views = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else list(VIEWS)
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obs = break_room.build(ROOM, DOOR, H)
    for ob in obs:
        print("PREVIEW| %s: %d faces, %d verts, slots %s" % (ob.name, len(ob.data.polygons), len(ob.data.vertices),
                                                            [m.name[3:] for m in ob.data.materials]))
    print("PREVIEW| total %d faces" % sum(len(ob.data.polygons) for ob in obs))
    shell()
    for m in bpy.data.materials:
        look(m)
    sc = bpy.context.scene
    for k, (dx, dy) in enumerate(DOMES):
        li = bpy.data.lights.new("Dome%d" % k, "POINT")
        li.energy, li.color, li.shadow_soft_size = 140.0, (1.0, 0.82, 0.62), 0.14
        ob = bpy.data.objects.new("Dome%d" % k, li)
        ob.location = (dx, -dy, H - 0.12)
        sc.collection.objects.link(ob)
    li = bpy.data.lights.new("Glow", "AREA")                 # the snack machine's light
    li.energy, li.color, li.size = 20.0, (0.95, 0.95, 1.0), 0.6
    ob = bpy.data.objects.new("Glow", li)
    ob.location = (ROOM[1] - 0.95, -(ROOM[2] + 3.3), 1.1)
    ob.rotation_euler = (0.0, -math.pi / 2, 0.0)
    sc.collection.objects.link(ob)
    w = bpy.data.worlds.new("W")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.03, 0.028, 0.025, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    sc.world = w
    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = 32
    sc.render.resolution_x, sc.render.resolution_y = 1280, 720
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.exposure = 0.3
    for v in views:
        eye, aim, lens = VIEWS[v]
        sc.camera = camera("Cam_" + v, eye, aim, lens)
        sc.render.filepath = os.path.join(OUT, "break_room_%s.png" % v)
        bpy.ops.render.render(write_still=True)
        print("PREVIEW| wrote", sc.render.filepath)


main()
