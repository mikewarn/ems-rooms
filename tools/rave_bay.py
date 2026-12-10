"""The EMS Rooms - the ambulance bay's rave (user 2026-12-10: "a room that looks like a high energy EDM rave is taking
place with flashing lights and people dancing to the BPM of the song", larger than the break room; then: "Lets put
this one on the floor the player spawns on ... Lets have the rave going on in a large garage bay, and place two of the
ambulances i attached as parts of the stage").

Where: outside Level 0's east outer wall (x = 56.4, the east perimeter hallway's face), where nothing else is built on
any storey (checked 2026-12-10 in the game: a 24 x 20 x 7 m box behind that wall meets no geometry), so it's a
hospital's ambulance bay at the building's edge. Its double doors face the end of the short hallway that runs east at
y = 0 (x 45.6-56.4, y +-1.2): they're at the end of a straight sightline. It's fixed (not a different door each run).

build(texts, door_h) -> (meshes, layout): the bay's static meshes, in Unreal's frame (m), and layout.json's "bay":
  SM_Bay        (flat, solid) the shell: the concrete floor, painted block walls, the ceiling and its steel beams, the
                doorway's reveals and its frame on the bay's side, the roll-up doors and their guides, the stage (the
                apron, the deck between the ambulances, the steps up), the DJ booth, the LED wall's frame
  SM_BayGear    (smooth, solid) the truss and its legs, the speakers (line arrays, subs), the DJ's decks, the lasers'
                and strobes' housings, the PAR cans, bollards, a tool chest, an extinguisher, the wall lights (off)
  SM_BayDetails (flat) the floor's paint: the bays' lines, the zebra by the doors
  SM_BayLeaf, SM_BayHandle   a door leaf and its hinges' knuckles, in their own frame as SM_ExitLeaf (x hinge to latch,
                y out to the hallway, z up; origin on the hinge line at the floor): the game hangs two
The game draws the rest (src/rave.js): the moving heads and their beams, the lasers, the LED wall's picture, and drives
the emissive slots Rave* (the apron's LED strip, the strobes, the jog wheels, the PAR cans, the lasers' apertures).
Its lettering (the bays' numbers, AMBULANCE BAY) goes in layout.json's texts like the level's.
"""
import math

import numpy as np

from meshkit import MB, metre_uv, text_raw

WALL_X = 56.4                   # Level 0's east outer wall's hallway face
T = 0.3                         # its thickness
X0, X1, Y0, Y1, H = WALL_X + T, 76.7, -12.0, 12.0, 7.0    # the bay's inside
DOOR = (-0.9, 0.9)              # the double doors' opening along the wall (y); its height is Level 0's doors'
LEAF_W, LEAF_T2 = 0.895, 0.0225
BLOCK_M = 1.2                   # the block texture's repeat (as the basement's)
STAGE_Z = 1.0
REAR_X, AMB_Y = 67.0, 4.5       # the ambulances: their rear bumpers' x, their middles' y (either side)
# their collision boxes (the model, public/assets/ambulance.glb: 7.145 m over the rear step, its box y -1.431..1.329
# about its middle, 2.88 m high; its guns stick out 0.8 m either side, high up, left out)
AMB_L, AMB_Y0, AMB_Y1, AMB_H = 7.145, -1.431, 1.329, 2.88
APRON = (65.0, 66.8, -7.2, 7.2)  # the stage's front, the length of both ambulances' rears
STEPS_W = 1.6                    # the steps up to it, in the middle of its front
DECK = (66.8, 71.6, -3.0, 3.0)   # between them, back to the LED wall
SCREEN = dict(x=71.28, y=(-2.9, 2.9), z=(1.15, 4.95))
TRUSS_X = (65.9, 72.4)           # the front and rear spans (along y)
TRUSS_Y = 8.6                    # the side spans and the legs (+-)
TRUSS_Z = (6.05, 6.35)           # its bottom and top chords
HEADS = [(65.9, y) for y in (-6.8, -4.1, -1.4, 1.4, 4.1, 6.8)] + [(72.4, y) for y in (-7.4, -2.2, 2.2, 7.4)]
HEAD_Z = 5.85
# (the apron's two aimed up over the dancers: at 3.0 m their lowest lines crossed the floor's front at eye height)
LASERS = [((65.15, -6.8, 1.12), (60.0, -2.0, 4.2)), ((65.15, 6.8, 1.12), (60.0, 2.0, 4.2)),
          ((65.9, 0.0, 5.85), (58.0, 0.0, 2.5))]
STROBES = [(65.9, y, 6.45) for y in (-5.45, -2.75, 2.75, 5.45)]
WASHES = [(60.0, -5.5, 6.4), (60.0, 5.5, 6.4), (66.0, -3.5, 5.6), (66.0, 3.5, 5.6)]
CROWD = (57.2, 64.5, -10.0, 10.0)
# where the pager waits while the player is in here: the mouth of the dead-end hallway to the doors (at x 50, in it,
# leaving meant walking into it; main.js sends it off after a while)
WAIT = (44.4, 0.0, 0.0)
BEAMS = [58.7 + 4.0 * k for k in range(5)]     # the ceiling's steel beams across the bay (x)
ROLLUP_W, ROLLUP_H = 3.8, 4.3

SMOOTH = ["Truss", "SpeakerBox", "SpeakerGrille", "Gear", "RaveCDJ", "RaveStrobe", "RaveLens", "RaveWash", "Steel",
          "Bollard", "ToolRed", "Chrome", "Extinguisher", "Cabinet", "StripHousing", "StripTubeOff", "Screen", "Rubber",
          "Cap"]


def block_uv(p, n):
    u = p[1] if abs(n[0]) > 0.5 else p[0]
    return (u / BLOCK_M, p[2] / BLOCK_M)


def wall(mb, axis, at, n, a, b, segs, mat="BayBlock"):
    """a wall face (one-sided, facing n along its axis) in segments (t0, t1, z0, z1)"""
    for t0, t1, z0, z1 in segs:
        if axis == "x":
            pts = [(at, t0, z0), (at, t1, z0), (at, t1, z1), (at, t0, z1)]
            nn = (n, 0, 0)
        else:
            pts = [(t0, at, z0), (t1, at, z0), (t1, at, z1), (t0, at, z1)]
            nn = (0, n, 0)
        mb.face(pts, nn, mat, [block_uv(p, nn) for p in pts])


def box(mb, x0, x1, y0, y1, z0, z1, mat, skip=()):
    mb.box(x0, x1, y0, y1, z0, z1, mat, metre_uv, skip=skip)


def truss(mb, a, b, s=0.29, rc=0.024, rl=0.009, step=0.29, mat="Truss"):
    """a box truss from a to b (its axis through the middle of its square): four chords, a zigzag on each face"""
    a, b = np.array(a, float), np.array(b, float)
    L = np.linalg.norm(b - a)
    ax = (b - a) / L
    u = np.cross(ax, (0, 0, 1)) if abs(ax[2]) < 0.9 else np.array((1.0, 0.0, 0.0))
    u /= np.linalg.norm(u)
    v = np.cross(ax, u)
    corners = [u * cu * s / 2 + v * cv * s / 2 for cu, cv in ((1, 1), (1, -1), (-1, -1), (-1, 1))]
    for c in corners:
        mb.tube(tuple(a + c), tuple(b + c), rc, mat, seg=8)
    n = max(1, int(round(L / step)))
    d = L / n
    for i in range(4):
        c0, c1 = corners[i], corners[(i + 1) % 4]
        for k in range(n):
            p, q = a + ax * k * d, a + ax * (k + 1) * d
            s0, s1 = (c0, c1) if k % 2 == 0 else (c1, c0)
            mb.tube(tuple(p + s0), tuple(q + s1), rl, mat, seg=5)


def speaker(mb, x0, x1, y0, y1, z0, z1, face_x):
    """a cabinet facing -x: a bevelled box and its grille on the front"""
    mb.bevel_box(x0, x1, y0, y1, z0, z1, 0.015, "SpeakerBox", segs=2)
    mb.bevel_box(face_x - 0.006, face_x, y0 + 0.03, y1 - 0.03, z0 + 0.03, z1 - 0.03, 0.004, "SpeakerGrille", segs=1)


def star_of_life(mb, x, yc, zc, tip, w, mat):
    """the Star of Life's six arms, flat on a face looking down -x at x: a hexagon in the middle (its corners where two
    arms' edges meet, w out) and an arm out from each of its sides to tip"""
    angs = [math.radians(90 + 60 * k) for k in range(6)]
    inner = [(yc + w * math.cos(a + math.radians(30)), zc + w * math.sin(a + math.radians(30))) for a in angs]
    mb.face([(x, y, z) for y, z in inner], (-1, 0, 0), mat, [(0, 0)] * 6)
    for k, a in enumerate(angs):
        d, n = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
        i0, i1 = inner[k - 1], inner[k]
        o0 = (yc + d[0] * tip - n[0] * w / 2, zc + d[1] * tip - n[1] * w / 2)
        o1 = (yc + d[0] * tip + n[0] * w / 2, zc + d[1] * tip + n[1] * w / 2)
        mb.face([(x, *i0), (x, *o0), (x, *o1), (x, *i1)], (-1, 0, 0), mat, [(0, 0)] * 4)


def disc_x(mb, x, yc, zc, r0, r1, mat, seg=40):
    """a ring (r0 > 0) or a disc (r0 = 0) flat on a face looking down -x at x"""
    for k in range(seg):
        a0, a1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
        p = [(x, yc + r * math.cos(a), zc + r * math.sin(a)) for r, a in ((r1, a0), (r1, a1), (r0, a1), (r0, a0))]
        mb.face(p if r0 > 0 else p[:3], (-1, 0, 0), mat, [(0, 0)] * (4 if r0 > 0 else 3))


def booth(shell, gear, bz, lid):
    """the DJ booth's detail (user 2026-12-10: "add more detail to the DJ table"). Its front (what the floor sees: the
    table's top is above the eyes there): a steel frame round three bays, a lit Star of Life in a lit ring in the
    middle (RaveStrip: the show's colours) with its rod, speaker grilles with steel slats either side, LED lines down
    the dividers and along the kick plate. On top: the CDJs' screens, play and cue buttons, hot cue pads and tempo
    faders; the mixer's knobs, level meters, channel faders and crossfader; the laptop's lid with a lit logo;
    headphones; the CDJs' cables over the back edge. Either end, a monitor speaker on a tripod stand, its drivers
    toward the DJ."""
    F = 67.4                                            # the table's front face (looking -x, to the floor)
    z0, z1 = STAGE_Z, bz
    # the frame: a kick plate, a band under the top, the ends, two dividers
    box(shell, F - 0.02, F, -1.4, 1.4, z0, z0 + 0.08, "Rubber", skip=("x1", "bottom"))
    box(shell, F - 0.021, F - 0.02, -1.36, 1.36, z0 + 0.088, z0 + 0.096, "RaveStrip", skip=("x1",))
    box(shell, F - 0.015, F, -1.4, 1.4, z1 - 0.12, z1 - 0.08, "Steel", skip=("x1",))
    for ya, yb in ((-1.4, -1.36), (1.36, 1.4), (-0.52, -0.48), (0.48, 0.52)):
        box(shell, F - 0.015, F, ya, yb, z0 + 0.08, z1 - 0.12, "Steel", skip=("x1",))
    for yc in (-0.5, 0.5):                              # (LED lines inset in the dividers' faces)
        box(shell, F - 0.017, F - 0.015, yc - 0.005, yc + 0.005, z0 + 0.12, z1 - 0.16, "RaveStrip", skip=("x1",))
    # the middle bay: the Star of Life, lit, in a lit ring on a dark disc, the rod of Asclepius over it
    zc = (z0 + 0.08 + z1 - 0.12) / 2
    disc_x(shell, F - 0.004, 0.0, zc, 0.0, 0.33, "Gear")
    disc_x(shell, F - 0.006, 0.0, zc, 0.3, 0.33, "RaveStrip")
    star_of_life(shell, F - 0.008, 0.0, zc, 0.27, 0.13, "RaveStrip")
    box(shell, F - 0.016, F - 0.009, -0.011, 0.011, zc - 0.21, zc + 0.19, "Cap", skip=("x1",))
    box(shell, F - 0.018, F - 0.009, -0.02, 0.02, zc + 0.19, zc + 0.215, "Cap", skip=("x1",))
    for k in range(5):                                  # (the snake, a zigzag of short bars up the rod)
        zz = zc - 0.15 + 0.07 * k
        side = 0.03 if k % 2 else -0.03
        box(shell, F - 0.019, F - 0.016, min(0, side), max(0, side), zz, zz + 0.025, "Cap", skip=("x1",))
    # the side bays: grilles with steel slats
    for sgn in (-1, 1):
        ya, yb = sorted((sgn * 0.56, sgn * 1.32))
        box(shell, F - 0.006, F, ya, yb, z0 + 0.12, z1 - 0.16, "SpeakerGrille", skip=("x1",))
        z = z0 + 0.15
        while z < z1 - 0.18:
            box(shell, F - 0.011, F - 0.006, ya + 0.02, yb - 0.02, z, z + 0.012, "Steel", skip=("x1",))
            z += 0.06

    top_cdj, top_mix = bz + 0.13, bz + 0.12
    for yy in (-0.85, 0.85):
        # the screen, at the far end, tilted up to the DJ; the play and cue buttons by him; four hot cue pads; the
        # tempo fader down the side
        gear.bevel_box(67.555, 67.605, yy - 0.12, yy + 0.12, top_cdj, top_cdj + 0.045, 0.006, "Gear", segs=1)
        shell.face([(67.606, yy - 0.1, top_cdj + 0.008), (67.606, yy + 0.1, top_cdj + 0.008),
                    (67.606, yy + 0.1, top_cdj + 0.038), (67.606, yy - 0.1, top_cdj + 0.038)], (1, 0, 0), "Screen",
                   [(0, 0)] * 4)
        for xb in (67.865, 67.92):
            gear.lathe((xb, yy - 0.115, top_cdj), [(0.019, 0.0), (0.019, 0.007), (0.0, 0.009)], "RaveCDJ", seg=12)
        for k in range(4):
            yp = yy - 0.095 + 0.05 * k
            box(shell, 67.625, 67.647, yp, yp + 0.04, top_cdj, top_cdj + 0.005, "RaveStrip", skip=("bottom",))
        box(shell, 67.79, 67.95, yy + 0.122, yy + 0.132, top_cdj, top_cdj + 0.001, "Rubber", skip=("bottom",))
        gear.bevel_box(67.858, 67.878, yy + 0.113, yy + 0.141, top_cdj, top_cdj + 0.016, 0.003, "Cap", segs=1)
        # its cables, over the back edge and down to the deck
        gear.tube((67.97, yy + 0.08, bz + 0.07), (68.31, yy + 0.08, bz + 0.045), 0.005, "Rubber", seg=6)
        gear.tube((68.31, yy + 0.08, bz + 0.045), (68.33, yy + 0.11, STAGE_Z + 0.005), 0.005, "Rubber", seg=6)
    # the mixer: four channels of four knobs, a level meter and a fader each; the crossfader by the DJ
    for c, cy in enumerate((-0.105, -0.035, 0.035, 0.105)):
        for kx in (67.59, 67.635, 67.68, 67.725):
            gear.lathe((kx, cy, top_mix), [(0.012, 0.0), (0.012, 0.014), (0.009, 0.019), (0.0, 0.019)], "Cap", seg=10)
        box(shell, 67.752, 67.798, cy - 0.006, cy + 0.006, top_mix, top_mix + 0.003, "RaveStrip", skip=("bottom",))
        box(shell, 67.81, 67.92, cy - 0.004, cy + 0.004, top_mix, top_mix + 0.001, "Rubber", skip=("bottom",))
        xc = (67.85, 67.83, 67.875, 67.845)[c]
        gear.bevel_box(xc - 0.01, xc + 0.01, cy - 0.014, cy + 0.014, top_mix, top_mix + 0.017, 0.003, "Cap", segs=1)
    box(shell, 67.932, 67.94, -0.065, 0.065, top_mix, top_mix + 0.001, "Rubber", skip=("bottom",))
    gear.bevel_box(67.926, 67.946, -0.018, 0.006, top_mix, top_mix + 0.017, 0.003, "Cap", segs=1)
    # the laptop's lid (behind its screen, to the floor) and its lit logo
    back = [(x - 0.96 * 0.006, y, z - 0.28 * 0.006) for x, y, z in lid]
    gear.face(back[::-1], (-0.96, 0, -0.28), "Gear", [(0, 0)] * 4)
    mid = np.mean(np.array(back), axis=0) + np.array((-0.96, 0.0, -0.28)) * 0.001
    gear.revolve(tuple(mid), (-0.96, 0, -0.28), [(0.02, 0.0), (0.0, 0.0)], "RaveCDJ", seg=16, outward=1)
    # headphones on the table by the right deck: two cups face up, the band between them
    hx, hy = 68.05, 1.2
    for cy in (hy - 0.09, hy + 0.09):
        gear.lathe((hx, cy, bz + 0.04), [(0.042, 0.0), (0.045, 0.02), (0.04, 0.03), (0.0, 0.032)], "Gear", seg=16)
        gear.lathe((hx, cy, bz + 0.07), [(0.038, 0.0), (0.038, 0.008), (0.02, 0.01), (0.0, 0.006)], "Rubber", seg=16)
    arc = [(hx + 0.1 * math.cos(a), hy + 0.09 * math.sin(a), bz + 0.055)
           for a in np.linspace(-math.pi / 2, math.pi / 2, 9)]
    for a, b in zip(arc, arc[1:]):
        gear.tube(a, b, 0.008, "Gear", seg=8)
    # the monitors: a cabinet on a tripod stand either end, its woofer and tweeter toward the DJ (inward)
    for sgn in (-1, 1):
        my = sgn * 1.8
        gear.tube((67.8, my, STAGE_Z), (67.8, my, 1.72), 0.018, "Steel", seg=10)
        for a in (0.0, 2.1, 4.2):
            gear.tube((67.8, my, STAGE_Z + 0.32), (67.8 + 0.3 * math.cos(a), my + 0.3 * math.sin(a), STAGE_Z + 0.01),
                      0.012, "Steel", seg=8)
        gear.bevel_box(67.64, 67.96, my - 0.15, my + 0.15, 1.72, 2.2, 0.015, "SpeakerBox", segs=2)
        face_y = my - sgn * 0.15
        axis = (0, -sgn, 0)
        gear.revolve((67.8, face_y, 1.88), axis, [(0.118, 0.0), (0.118, 0.008), (0.1, 0.008)], "SpeakerGrille",
                     seg=24, outward=1)
        gear.revolve((67.8, face_y, 1.88), axis, [(0.1, 0.008), (0.035, 0.003), (0.03, 0.01), (0.0, 0.016)], "Rubber",
                     seg=24, outward=1)
        gear.revolve((67.8, face_y, 2.08), axis, [(0.032, 0.0), (0.032, 0.008), (0.02, 0.008)], "SpeakerGrille",
                     seg=16, outward=1)
        gear.revolve((67.8, face_y, 2.08), axis, [(0.02, 0.008), (0.0, 0.018)], "Chrome", seg=16, outward=1)
        box(shell, 67.636, 67.64, my - 0.01, my + 0.01, 2.13, 2.14, "RaveStrip", skip=("x1",))   # (its power light)


def build(texts, door_h):
    shell = MB(["BayFloor", "BayBlock", "BayCeiling", "Steel", "RollUp", "Rubber", "StageBlack", "RaveStrip",
                "DoorFrame", "Gear", "Screen", "Cap", "SpeakerGrille"])
    gear = MB(SMOOTH)
    paint = MB(["BayLine", "BayLineWhite"])
    paint.texts = shell.texts = gear.texts = texts
    d0, d1 = DOOR
    top = door_h + 0.005

    # ---- the shell
    pts = [(X0, Y0, 0.0), (X1, Y0, 0.0), (X1, Y1, 0.0), (X0, Y1, 0.0)]
    shell.face(pts, (0, 0, 1), "BayFloor", [(p[0], p[1]) for p in pts])
    pts = [(WALL_X, d0, 0.0), (X0, d0, 0.0), (X0, d1, 0.0), (WALL_X, d1, 0.0)]      # the threshold
    shell.face(pts, (0, 0, 1), "BayFloor", [(p[0], p[1]) for p in pts])
    pts = [(X0, Y0, H), (X1, Y0, H), (X1, Y1, H), (X0, Y1, H)]
    shell.face(pts, (0, 0, -1), "BayCeiling", [(p[0] / 3, p[1] / 3) for p in pts])
    wall(shell, "x", X0, 1, Y0, Y1, [(Y0, d0, 0.0, H), (d0, d1, top, H), (d1, Y1, 0.0, H)])
    wall(shell, "x", X1, -1, Y0, Y1, [(Y0, Y1, 0.0, H)])
    wall(shell, "y", Y0, 1, X0, X1, [(X0, X1, 0.0, H)])
    wall(shell, "y", Y1, -1, X0, X1, [(X0, X1, 0.0, H)])
    for yy, ny in ((d0, 1), (d1, -1)):                  # the doorway's reveals through the wall, its head
        pts = [(WALL_X, yy, 0.0), (X0, yy, 0.0), (X0, yy, top), (WALL_X, yy, top)]
        shell.face(pts, (0, ny, 0), "BayBlock", [block_uv(p, (0, ny, 0)) for p in pts])
    pts = [(WALL_X, d0, top), (X0, d0, top), (X0, d1, top), (WALL_X, d1, top)]
    shell.face(pts, (0, 0, -1), "BayBlock", [(0, 0)] * 4)
    for t0, t1, z0, z1 in ((d0 - 0.065, d0 + 0.005, 0.0, top + 0.06), (d1 - 0.005, d1 + 0.065, 0.0, top + 0.06),
                           (d0 - 0.065, d1 + 0.065, top - 0.005, top + 0.06)):     # its frame on the bay's side
        shell.bevel_box(X0, X0 + 0.03, t0, t1, z0, z1, 0.006, "DoorFrame", segs=2)
    for bx in BEAMS:                                    # the steel beams under the roof
        box(shell, bx - 0.1, bx + 0.1, Y0, Y1, H - 0.45, H - 0.435, "Steel")
        box(shell, bx - 0.006, bx + 0.006, Y0, Y1, H - 0.435, H - 0.015, "Steel", skip=("top", "bottom"))
        box(shell, bx - 0.1, bx + 0.1, Y0, Y1, H - 0.015, H, "Steel", skip=("top",))

    # ---- the roll-up doors on the east wall, behind the ambulances: slats, guides, the hood, the bottom bar
    for yc in (-AMB_Y, AMB_Y):
        ya, yb = yc - ROLLUP_W / 2, yc + ROLLUP_W / 2
        z = 0.05
        while z < ROLLUP_H - 0.01:
            box(shell, X1 - 0.07, X1 - 0.04, ya, yb, z, z + 0.092, "RollUp", skip=("x1",))
            box(shell, X1 - 0.055, X1 - 0.04, ya, yb, z + 0.092, z + 0.1, "RollUp", skip=("x1",))
            z += 0.1
        box(shell, X1 - 0.09, X1 - 0.03, ya, yb, 0.0, 0.05, "Rubber", skip=("bottom", "x1"))
        for g0, g1 in ((ya - 0.12, ya), (yb, yb + 0.12)):
            box(shell, X1 - 0.12, X1, g0, g1, 0.0, ROLLUP_H + 0.1, "Steel", skip=("bottom", "x1"))
        box(shell, X1 - 0.55, X1, ya - 0.15, yb + 0.15, ROLLUP_H + 0.1, ROLLUP_H + 0.65, "RollUp", skip=("x1",))
        text_raw(shell, "BAY %d" % (1 if yc < 0 else 2), 0.55, (X1, yc, 5.45), (-1, 0, 0), "BayStencil")
        for yy in (ya - 0.45, yb + 0.45):               # bollards either side
            gear.lathe((X1 - 0.45, yy, 0.0), [(0.11, 0.0), (0.11, 1.05), (0.09, 1.12), (0.0, 1.14)], "Bollard", seg=14)
    for yw, nw in ((Y1, -1), (Y0, 1)):
        text_raw(shell, "AMBULANCE BAY", 0.6, ((X0 + X1) / 2 - 2.0, yw, 4.7), (0, nw, 0), "BayStencil")

    # ---- the stage: the apron across both ambulances' rears, the deck between them, steps up at the north end
    box(shell, APRON[0], APRON[1], APRON[2], APRON[3], 0.0, STAGE_Z, "StageBlack", skip=("bottom",))
    box(shell, DECK[0], DECK[1], DECK[2], DECK[3], 0.0, STAGE_Z, "StageBlack", skip=("bottom",))
    for y0_, y1_ in ((APRON[2], -STEPS_W / 2), (STEPS_W / 2, APRON[3])):     # its LED strip along the front
        box(shell, APRON[0] - 0.012, APRON[0], y0_, y1_, STAGE_Z - 0.09, STAGE_Z - 0.04, "RaveStrip", skip=("x1",))
    for k in range(5):                                  # steps up its front's middle: 5 x 0.2 m (going 0.3 m)
        x0_ = APRON[0] - 0.3 * (5 - k)
        box(shell, x0_, x0_ + 0.3, -STEPS_W / 2, STEPS_W / 2, 0.0, 0.2 * (k + 1), "StageBlack", skip=("bottom",))
    # the DJ's booth on the deck: a black table, its front's LED edge, the decks on it (booth(): the detail)
    bz = STAGE_Z + 0.92                                 # (low enough to show the DJ, a cartoon build: shoulders 1.4 m up)
    box(shell, 67.4, 68.2, -1.4, 1.4, STAGE_Z, bz, "StageBlack", skip=("bottom",))
    box(shell, 67.3, 68.3, -1.5, 1.5, bz, bz + 0.04, "Gear")
    box(shell, 67.288, 67.3, -1.5, 1.5, bz - 0.05, bz + 0.04, "RaveStrip", skip=("x1",))
    for yy in (-0.85, 0.85):                            # two CDJs, the jog wheels' rings lit
        gear.bevel_box(67.55, 67.97, yy - 0.16, yy + 0.16, bz + 0.04, bz + 0.13, 0.01, "Gear", segs=2)
        gear.lathe((67.7, yy, bz + 0.13), [(0.115, 0.0), (0.115, 0.006), (0.1, 0.006), (0.1, 0.0)], "RaveCDJ", seg=24)
        gear.lathe((67.7, yy, bz + 0.13), [(0.1, 0.0), (0.1, 0.012), (0.0, 0.014)], "Gear", seg=24)
    gear.bevel_box(67.55, 67.95, -0.17, 0.17, bz + 0.04, bz + 0.12, 0.01, "Gear", segs=2)    # the mixer
    # a laptop at the right end, its screen to the DJ (the middle is where his hands go)
    gear.bevel_box(67.98, 68.24, -1.36, -1.04, bz + 0.04, bz + 0.055, 0.004, "Gear", segs=1)
    pts = [(67.98, -1.04, bz + 0.06), (67.98, -1.36, bz + 0.06), (67.91, -1.36, bz + 0.3), (67.91, -1.04, bz + 0.3)]
    gear.face(pts, (0.96, 0, 0.28), "Screen", [(0, 0)] * 4)
    booth(shell, gear, bz, pts)
    # the LED wall's frame (the game draws its picture at SCREEN)
    sy0, sy1 = SCREEN["y"]
    sz0, sz1 = SCREEN["z"]
    sx = SCREEN["x"]
    for y0_, y1_ in ((sy0 - 0.1, sy0), (sy1, sy1 + 0.1)):
        box(shell, sx, sx + 0.25, y0_, y1_, STAGE_Z, sz1 + 0.1, "Steel")
    box(shell, sx, sx + 0.25, sy0 - 0.1, sy1 + 0.1, sz1, sz1 + 0.12, "Steel")
    box(shell, sx, sx + 0.25, sy0, sy1, STAGE_Z, sz0, "Steel")
    box(shell, sx + 0.02, sx + 0.25, sy0, sy1, sz0, sz1, "StageBlack", skip=("top", "bottom"))   # its back

    # ---- the truss: front and rear spans across, side spans along, legs at the four corners
    tz = sum(TRUSS_Z) / 2
    for tx in TRUSS_X:
        truss(gear, (tx, -TRUSS_Y, tz), (tx, TRUSS_Y, tz))
    for ty in (-TRUSS_Y, TRUSS_Y):
        truss(gear, (TRUSS_X[0] + 0.15, ty, tz), (TRUSS_X[1] - 0.15, ty, tz))
        for tx in TRUSS_X:
            truss(gear, (tx, ty, 0.02), (tx, ty, TRUSS_Z[0]))
            gear.bevel_box(tx - 0.3, tx + 0.3, ty - 0.3, ty + 0.3, 0.0, 0.02, 0.004, "Steel", segs=1)
            gear.bevel_box(tx - 0.17, tx + 0.17, ty - 0.17, ty + 0.17, TRUSS_Z[0] - 0.02, TRUSS_Z[1] + 0.02, 0.01,
                           "Truss", segs=1)        # the corner block
    # speakers: a line array hung under each end of the front span, subs on the floor in front of the apron
    for sgn in (-1, 1):
        yc = sgn * 7.7
        z1_ = TRUSS_Z[0] - 0.25
        gear.tube((TRUSS_X[0], yc, TRUSS_Z[0]), (TRUSS_X[0], yc, z1_), 0.02, "Steel", seg=8)
        for k in range(5):
            xo = 0.035 * k * k / 4                    # the array curves down toward the crowd
            speaker(gear, TRUSS_X[0] - 0.25 - xo, TRUSS_X[0] + 0.25 - xo, yc - 0.45, yc + 0.45, z1_ - 0.42 * (k + 1),
                    z1_ - 0.42 * k - 0.01, TRUSS_X[0] - 0.25 - xo)
        for k in range(2):
            y0_, y1_ = sorted((sgn * 5.0, sgn * 6.6))
            speaker(gear, 63.9, 64.9, y0_, y1_, 0.6 * k, 0.6 * k + 0.59, 63.9)
            for yy in ((y0_ + y1_) / 2 - 0.4, (y0_ + y1_) / 2 + 0.4):
                gear.revolve((63.894, yy, 0.6 * k + 0.295), (-1, 0, 0), [(0.24, 0.0), (0.21, 0.02), (0.06, 0.03),
                                                                          (0.0, 0.045)], "SpeakerBox", seg=20, outward=1)
    # the lasers' housings (their apertures lit), the strobes on the front span, PAR cans at the washes
    for (lx, ly, lz), _aim in LASERS:
        gear.bevel_box(lx - 0.15, lx + 0.15, ly - 0.12, ly + 0.12, lz - 0.09, lz + 0.09, 0.01, "Gear", segs=2)
        gear.bevel_box(lx - 0.158, lx - 0.15, ly - 0.04, ly + 0.04, lz - 0.03, lz + 0.03, 0.003, "RaveLens", segs=1)
    for sx_, sy_, sz_ in STROBES:
        gear.bevel_box(sx_ - 0.1, sx_ + 0.1, sy_ - 0.28, sy_ + 0.28, sz_ - 0.09, sz_ + 0.09, 0.01, "Gear", segs=2)
        gear.bevel_box(sx_ - 0.108, sx_ - 0.1, sy_ - 0.24, sy_ + 0.24, sz_ - 0.06, sz_ + 0.06, 0.004, "RaveStrobe", segs=1)
    for wx, wy, wz in WASHES:
        hang = H if wx < 65 else TRUSS_Z[0]          # from the roof, or from the front span
        gear.tube((wx, wy, hang), (wx, wy, wz + 0.2), 0.012, "Steel", seg=6)
        gear.lathe((wx, wy, wz + 0.2), [(0.0, 0.0), (0.13, -0.02), (0.13, -0.32), (0.12, -0.34)], "Gear", seg=18)
        gear.lathe((wx, wy, wz - 0.14), [(0.12, 0.0), (0.0, -0.005)], "RaveWash", seg=18)

    # ---- a garage's odds and ends: wall lights (off), a tool chest, an extinguisher by the doors
    for yw, nw in ((Y0, 1), (Y1, -1)):
        for xx in (59.5, 64.0, 68.5, 73.0):
            y0_, y1_ = sorted((yw, yw + nw * 0.14))
            gear.bevel_box(xx - 0.65, xx + 0.65, y0_, y1_, 5.0, 5.12, 0.01, "StripHousing", segs=1)
            yt = yw + nw * 0.07
            gear.tube((xx - 0.6, yt, 4.98), (xx + 0.6, yt, 4.98), 0.016, "StripTubeOff", seg=10)
    gear.bevel_box(58.0, 59.3, Y0, Y0 + 0.5, 0.0, 1.05, 0.01, "ToolRed", segs=2)       # a rolling tool chest
    for zz in (0.25, 0.5, 0.75, 0.95):
        gear.tube((58.15, Y0 + 0.53, zz), (59.15, Y0 + 0.53, zz), 0.008, "Chrome", seg=8)
    gear.bevel_box(X0, X0 + 0.2, 2.0, 2.45, 1.0, 1.75, 0.01, "Cabinet", segs=2)        # the extinguisher's cabinet
    gear.lathe((X0 + 0.12, 2.22, 1.08), [(0.08, 0.0), (0.08, 0.5), (0.04, 0.58), (0.0, 0.6)], "Extinguisher", seg=14)

    # ---- the floor's paint: each ambulance's bay outlined, a zebra in front of the doors
    def line(x0, x1, y0, y1, mat="BayLine"):
        pts = [(x0, y0, 0.003), (x1, y0, 0.003), (x1, y1, 0.003), (x0, y1, 0.003)]
        paint.face(pts, (0, 0, 1), mat, [(0, 0)] * 4)
    w = 0.12
    for yc in (-AMB_Y, AMB_Y):
        bx0, bx1, by0, by1 = REAR_X - 0.5, X1 - 0.3, yc - 1.85, yc + 1.85
        line(bx0, bx1, by0, by0 + w)
        line(bx0, bx1, by1 - w, by1)
        line(bx0, bx0 + w, by0, by1)
    for k in range(6):                                  # the zebra: keep the doorway clear
        line(X0 + 0.15 + 0.4 * k, X0 + 0.35 + 0.4 * k, -1.6, 1.6)
    line(X0 + 0.1, X0 + 2.55, -1.75, -1.63)
    line(X0 + 0.1, X0 + 2.55, 1.63, 1.75)

    meshes = [shell.build("SM_Bay"), gear.smooth_build("SM_BayGear"), paint.build("SM_BayDetails")]

    # ---- a door leaf (two hang in the doorway, meeting in the middle): painted steel, a vision panel by the meeting
    # edge (the lights show through it), push plates and kick plates both sides; its hinges' knuckles apart
    mb = MB(["BayDoor", "KickPlate", "RoomGlass"])
    W, T2 = LEAF_W, LEAF_T2
    g0, g1, gz0, gz1 = W - 0.44, W - 0.14, 1.25, 1.85
    for x0_, x1_, z0_, z1_ in ((0.004, g0, 0.008, door_h - 0.004), (g1, W - 0.004, 0.008, door_h - 0.004),
                               (g0, g1, 0.008, gz0), (g0, g1, gz1, door_h - 0.004)):
        mb.bevel_box(x0_, x1_, -T2, T2, z0_, z1_, 0.003, "BayDoor", segs=1)
    pts = [(g0, 0.0, gz0), (g1, 0.0, gz0), (g1, 0.0, gz1), (g0, 0.0, gz1)]
    mb.face(pts, (0, 1, 0), "RoomGlass", [(0, 0)] * 4)
    for sy in (1, -1):
        ya, yb = sorted((sy * T2, sy * (T2 + 0.0025)))
        mb.bevel_box(W - 0.3, W - 0.06, ya, yb, 0.95, 1.18, 0.002, "KickPlate", segs=1)   # push plates
        mb.bevel_box(0.04, W - 0.04, ya, yb, 0.03, 0.28, 0.0015, "KickPlate", segs=1)
    meshes.append(mb.smooth_build("SM_BayLeaf"))
    mb = MB(["Handle"])
    for zh in (0.25, 1.05, 1.9):
        mb.tube((0.0, 0.0, zh - 0.05), (0.0, 0.0, zh + 0.05), 0.008, "Handle", seg=12)
    meshes.append(mb.smooth_build("SM_BayHandle"))

    cm = lambda *p: [round(v * 100, 1) for v in p]          # noqa: E731
    leaves = []
    for hinge_t, sx_ in ((d0, 1), (d1, -1)):            # hinged at the jambs, meeting in the middle
        # (each frame a rotation, not a mirror: the north leaf's y faces into the bay; the leaf is the same both sides)
        leaves.append({"hinge_cm": cm(WALL_X + T2, hinge_t, 0.0), "x_axis": [0.0, float(sx_), 0.0],
                       "y_axis": [-float(sx_), 0.0, 0.0], "width_cm": round(W * 100, 1)})
    layout = {
        "box_cm": cm(X0, X1, Y0, Y1, 0.0, H),
        "door": {"at_cm": cm(WALL_X, 0.0, 0.0), "normal": [1, 0, 0], "width_cm": round((d1 - d0) * 100, 1),
                 "height_cm": round(door_h * 100, 1)},
        "leaves": leaves,
        "wait_cm": cm(*WAIT),
        # drawn while the camera is in here, or in Level 0's hallways near its doors (the vision panels; checked
        # 2026-12-10: the furthest sight line to the doors along the hallway at y = 0 reaches x = 39.6)
        "near_cm": cm(38.5, X1, -16.0, 16.0),
        "stage_z_cm": round(STAGE_Z * 100, 1),
        "apron_cm": cm(*APRON), "deck_cm": cm(*DECK),
        "ambulances": [{"rear_cm": cm(REAR_X, yc, 0.0), "yaw": 0} for yc in (-AMB_Y, AMB_Y)],
        "blocks_cm": [cm(REAR_X, REAR_X + AMB_L, yc + AMB_Y0, yc + AMB_Y1, 0.0, AMB_H) for yc in (-AMB_Y, AMB_Y)],
        # the DJ (src/dj.js): on the deck behind the booth, facing the crowd (-x)
        "dj_cm": cm(68.5, 0.0, STAGE_Z),
        "screen": {"at_cm": cm(sx, 0.0, (sz0 + sz1) / 2), "normal": [-1, 0, 0], "w_cm": round((sy1 - sy0) * 100, 1),
                   "h_cm": round((sz1 - sz0) * 100, 1)},
        "heads": [{"at_cm": cm(hx, hy, HEAD_Z), "span": "front" if hx < 70 else "rear"} for hx, hy in HEADS],
        "lasers": [{"at_cm": cm(*a), "aim_cm": cm(*b)} for a, b in LASERS],
        "strobes": [{"at_cm": cm(*s), "normal": [-1, 0, 0]} for s in STROBES],
        "washes": [{"at_cm": cm(*w_)} for w_ in WASHES],
        "crowd_cm": cm(*CROWD),
    }
    return meshes, layout
