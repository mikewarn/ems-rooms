"""The EMS Rooms - the level's meshes, layout and textures, in Blender (headless, ~5 s, ~1.6 GB at its peak).

  npm run export        (runs this, then export_level.py)

The web game's own copy of the Unreal project's make_level0.py (../Backrooms/Backrooms/Tools), forked 2026-12-08 so
the web version can change without touching the Unreal project. Since then:
  - the basement is a grid of hallways (B_HALLS) like the floor above, block walls, utility doors to locked rooms
    (b_door: hollow-metal steel, a louvre, a stencilled number, a sign over it), strip lights and pipes along them;
    it was an open concrete hall with columns and partitions
  - every storey about twice as wide each way (user, 2026-12-08: "make the entire thing larger with more hallways to
    run through"): the original hallways (CORE_HALLS, B_CORE) plus a lattice of more (lattice()); the pool wing
    (WING) with a lap pool hall, a spa, more corridors
  - the EMS break room (user, 2026-12-08: behind one room's door, with food and snacks; then "the break room can be
    placed into every room technically, but only one door will let them into its break room. The door that opens
    will change every time the game restarts or if the player dies"): every patient room's door upstairs, and (user,
    2026-12-08) every utility door in the basement, with space behind it is a candidate (room_doors in layout.json;
    the wall has a real opening there); the room itself
    (SM_BreakShell, break_room.py's SM_BreakRoom / SM_BreakDetails, SM_BreakSign) is built in its own local frame
    and the game puts it behind one of them each run. The doors' leaves are one fixture (SM_PatientLeaf), instanced
  - every locked door is listed in layout.json (the game rattles its handle)
  - every door's number (user, 2026-12-08): H-### / B-###, the wing (wing()) and two digits rising along each hallway,
    odd one side, even the other (number_doors()); the directory board at the start (BOARD, START; the game draws it)
  - props (2026-12-08): the fittings that repeat hundreds of times (door frames, plaques, outlets, sanitisers, sconces,
    prints, grilles, detectors, sprinklers, corner guards, utility doors, sign plates, electrical panels) are built
    once each (SM_Prop_<kind>, a @prop() builder drawing at t = 0 on the run PR, floor z = 0) and placed by put() /
    put_at() into layout.json's props; the game instances them. Per-door text (room numbers, stencils, labels) stays in
    SM_Details, flat (thick 0). Built per door (a bevelled bmesh per box), the fittings took minutes

Writes build/level/ (export_level.py turns it into public/assets/): SM_*.fbx (Blender's frame), the textures,
layout.json (Unreal's frame in cm, as before: x along hallway A, y right, z up).

Everything is authored in Unreal's frame (x forward along the hero corridor, y right, z up, metres) and turned
into Blender's on the way out (y flipped, faces re-wound).
"""
import gc
import json
import math
import os
import random
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from meshkit import MB, fit_text, flat_uv, metre_uv, text_raw   # noqa: E402
import break_room                                  # noqa: E402

WEB = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(WEB, "build", "level")

H = 2.80                          # Level 0's ceiling, m
TILE = 0.6                        # the basement's ceiling grid
REGION = (-39.0, 57.0, -48.0, 48.0)       # 96 m square (it was 48)
SEED = 47

# Level 0 is a hospital wing now (user, 2026-10-25: "a series of hallways that look like" Reference/
# hospital_hallway.webp, the same eerie vibe; no more random walls): 2.4 m hallways (x0, x1, y0, y1) on a CS grid,
# everything else solid. Walls are the faces between hallway and solid cells.
CS = 0.3
CORE_HALLS = [
    (-12.0, 24.0, -1.2, 1.2),      # A, the main hallway (the hero's); it ends at x 24 like the reference's
    (4.8, 7.2, -19.2, 19.2),       # B, across it
    (-9.6, -7.2, -19.2, 19.2),     # C, across it near its west end
    (-9.6, 13.8, 13.5, 15.9),      # D, to the stairwell (the flight carries it on at x 13.8)
    (-9.6, 28.8, -13.2, -10.8),    # E, the south hallway
    (18.0, 20.4, -10.8, -1.2),     # F, E to A
    (26.4, 28.8, -10.8, -2.4),     # G, north off E's east end, a dead end short of A's stairwell
]
# more hallways (user, 2026-12-08): a lattice of 2.4 m hallways on these centre lines (the core ones among them);
# its edges cut where they'd meet a stairwell, a random spanning tree of the rest kept (so it's one maze) and LOOPS of
# the others (so it isn't only dead ends); see lattice()
LAT_X = [-36.0, -22.8, -8.4, 6.0, 19.2, 27.6, 38.4, 46.8, 55.2]
LAT_Y = [-45.6, -34.8, -24.0, -12.0, 0.0, 14.7, 24.0, 34.8, 45.6]
LOOPS = 0.4
HERO_ZONE = (10.0, 24.0, -1.2, 1.2)
PAINT_M, FLOOR_M = 1.0, 1.2       # texture repeats: the roller texture, 2 x 2 of the 600 mm floor tiles
DOOR_W, DOOR_H = 1.1, 2.1         # patient rooms' doors
EXIT_W = 1.0                      # the exit doors at the dead ends
# the directory board by the start (user, 2026-12-08: "a directory board on the wall where the player spawns that says
# the room number for the EMS room, as well as locations to other random doors, like electrical, and boiler room"): on
# hallway A's -y wall (its face at y = wall), over the crash rail, x its middle; the game draws its face
# (src/directory.js: the break room moves every run). The player starts in front of it, facing it (START: the feet)
BOARD = dict(x=12.4, wall=-1.2, w=1.0, z0=1.15, z1=1.9)
START = (12.4, 0.35)
DOME_STEP = 3.6                   # ceiling lights along each hallway
RAIL_Z = (0.83, 0.98)
PAGER_AT = (18.6, 0.0)            # user: person-sized, hovering, before the hero camera (now in hallway A)
# the EMS break room, in its own frame: origin on the hallway's wall face in the middle of the door's opening, at
# the floor; x along the wall (toward the door's hinge side), y into the room, z up. Its inside (x0, x1, y0, y1)
# behind the 0.3 m wall, the doorway (x0, x1), the two ceiling domes. A door is a candidate for it when BR_CLEAR
# (the room and its walls) is all solid behind it
BR_ROOM = (-2.35, 2.45, 0.3, 5.1)
BR_DOOR = (-DOOR_W / 2, DOOR_W / 2)
BR_DOMES = [(-1.15, 2.7), (1.25, 2.7)]
BR_CLEAR = (-2.7, 2.8, 0.0, 5.45)

# the stairwell: a shaft (outer, on the 0.6 m grid) open toward -x at Level 0, going down 20 risers of 180 mm on
# 280 mm treads (3.6 m) from a landing at x 14.05-15 to the basement, out through a door in its end wall
# the stairwells (user, 2026-10-25: "two exit doors that the player can use to get upstairs or downstairs", and no
# other exits): each a shaft (outer, on the CS grid) behind a hallway's dead end, entered through an exit door in its
# 0.3 m front wall (a push door, setup_backrooms makes it swing), a 0.9 m landing, 20 risers of 180 mm on 280 mm treads
# (3.6 m) down along +x, a 1 m landing, a doorway in its end wall into the basement
SHAFT_WT = 0.3
SHAFTS = [(13.8, 21.6, 13.8, 15.6),        # at hallway D's end (inside y 14.1-15.3)
          (24.0, 31.8, -1.5, 0.3)]         # behind hallway A's end: the reference's exit door (inside y -1.2..0)
LANDING, RISE, RUN, RISERS = 0.9, 0.18, 0.28, 20
STAIR_DOOR_H = 2.4                        # the basement doorways at the bottom (1 m wide)
# the basement: floor 3.6 m down, the slab's soffit at -0.4 (Level 0's floor is 0.4 m thick)
BF, BC = -3.6, -0.4
B_REGION = (-44.4, 62.4, -50.4, 56.4)     # 106.8 m square (Level 0: 96)
B_WT = 0.3
# its hallways (user, 2026-12-08: "a hallway system in the basement similar to the upstairs floor, also with rooms
# behind doors"), 2.4 m on the CS grid like Level 0's; everything else solid. They meet both stairwells' doors and the
# pool wing's three doors
B_CORE = [
    (31.8, 34.2, -7.8, 15.9),     # the spine: the pool wing's door, A's stairwell's door, up to D's
    (21.6, 43.2, 13.5, 15.9),     # from D's stairwell's door east
    (34.2, 43.2, -1.8, 0.6),      # east from the spine
    (40.8, 43.2, -7.8, 25.2),     # the east side, down to the pool wing's east door
    (-18.0, 31.8, 5.4, 7.8),      # the long one west
    (-3.6, 31.8, -7.2, -4.8),     # along the pool wing's north wall
    (-3.6, -1.2, -21.6, 25.2),    # north-south in the middle
    (9.6, 12.0, -4.8, 22.8),      # north-south
    (-18.0, 43.2, 22.8, 25.2),    # the north one
    (-18.0, -15.6, -21.6, 25.2),  # the west one
    (-18.0, 6.0, -21.6, -19.2),   # the south one, to the pool wing's west door
    (24.0, 26.4, 7.8, 12.0),      # a dead end north off the long one
]
B_LAT_X = [-42.0, -30.0, -16.8, -2.4, 10.8, 25.2, 33.0, 42.0, 51.6, 60.0]
B_LAT_Y = [-48.0, -36.0, -20.4, -6.0, 6.6, 14.7, 24.0, 35.4, 46.2, 54.0]
BLOCK_M = 1.2                             # the block walls' texture repeat (3 blocks of 400 mm, 6 courses)
DADO = 1.2                                # (the game paints them darker below this)
B_DOOR_W, B_DOOR_H = DOOR_W, DOOR_H        # (it was 1.0 wide) the break room's doorway fits a door on either floor
B_ROOMS = ["STORAGE", "MECHANICAL", "ELECTRICAL", "LINEN", "RECORDS", "BOILER ROOM", "LAUNDRY", "JANITOR",
           "MORGUE", "CENTRAL SUPPLY", "PHARMACY STORES", "OXYGEN", "BIOHAZARD", "ARCHIVE", "MAINTENANCE",
           "SUPPLY", "GENERATOR", "ELEVATOR MACHINE ROOM", "SHARPS DISPOSAL", "EQUIPMENT"]
STRIP_STEP, STRIP_Z = 6.0, BC - 0.45      # strip lights along the hallways, the housing's top
# the pool wing (user, 2026-10-25: "expand the pool room to a whole area similar to the hallways"; it was one room;
# user, 2026-12-08: bigger again): a block of the basement (WING) carved into tiled corridors and rooms on the CS
# grid, the rest of it solid, like Level 0's hallways. Floored with pools: a pool hall, a deep plunge pool, a lap pool
# hall, a spa's hot tub, three corridors flooded knee-deep.
WING = (6.0, 62.4, -50.4, -7.8)           # its outside is bare concrete (the basement's east and south walls)
POOL_H = BC - 0.1                         # its tiled ceilings, 3.1 m up
WING_DOOR_H = 2.3
WING_OPEN = [                             # (x0, x1, y0, y1): corridors 3 m wide on a 3 m lattice from WING's corner
    (9.0, 59.4, -11.4, -8.4),             # N, in from the basement's doors (flooded in its west half)
    (9.0, 12.0, -47.4, -11.4),            # W
    (39.0, 42.0, -29.4, -11.4),           # E
    (56.4, 59.4, -47.4, -11.4),           # EE, the far east one
    (9.0, 59.4, -29.4, -26.4),            # S (flooded in its middle)
    (9.0, 59.4, -47.4, -44.4),            # SS, the far south one (flooded in its west part)
    (18.0, 33.0, -23.4, -14.4),           # the pool hall
    (24.0, 27.0, -14.4, -11.4),           #   to N
    (24.0, 27.0, -26.4, -23.4),           #   to S
    (12.0, 18.0, -20.4, -17.4),           #   to W
    (34.2, 38.4, -23.4, -14.4),           # the plunge pool's room
    (33.0, 34.2, -19.8, -18.0),           #   to the hall
    (38.4, 39.0, -16.2, -14.4),           #   to E
    (45.0, 53.4, -23.4, -14.4),           # the spa (a hot tub)
    (42.0, 45.0, -19.8, -17.4),           #   to E
    (53.4, 56.4, -17.4, -15.0),           #   to EE
    (47.4, 50.4, -14.4, -11.4),           #   to N
    (15.0, 54.0, -41.4, -32.4),           # the lap pool hall
    (21.0, 24.0, -32.4, -29.4),           #   to S
    (45.0, 48.0, -32.4, -29.4),           #   to S
    (33.0, 36.0, -44.4, -41.4),           #   to SS
    (12.0, 15.0, -38.4, -35.4),           #   to W
    (54.0, 56.4, -38.4, -35.4),           #   to EE
]
WING_DOORS = [(32.4, 33.9, -8.4, -7.8),   # from the basement's spine (through N's outer wall)
              (41.1, 42.6, -8.4, -7.8),   # from the basement's east side
              (6.0, 9.0, -21.0, -19.5)]   # from the basement's west side, a passage to W
# the pools: box (x0, x1, y0, y1); depth under the deck; steps (the end they lead in from, rise, cells per tread,
# how many), across the full width; the water under the deck; lamps in the walls (the wall's side, along it, depth)
LAP_LAMPS = [(s, x, 0.7) for s in ("y0", "y1") for x in (21.6, 27.6, 33.6, 39.6, 45.6)]
POOLS = [
    dict(box=(20.4, 30.6, -21.6, -16.2), depth=2.0, steps=[("x0", 0.25, 2, 7)], water=0.12,       # the hall's
         lamps=[("y0", 25.5, 0.7), ("y0", 28.5, 0.7), ("y1", 25.5, 0.7), ("y1", 28.5, 0.7), ("x1", -18.9, 0.8)]),
    dict(box=(35.1, 37.5, -22.5, -16.2), depth=2.4, steps=[("y0", 0.3, 2, 7)], water=0.12,          # plunge
         lamps=[("x0", -17.7, 0.9), ("x1", -17.7, 0.9)]),
    dict(box=(12.6, 23.4, -11.4, -8.4), depth=0.45, steps=[("x0", 0.15, 2, 2), ("x1", 0.15, 2, 2)], water=0.08,
         lamps=[]),                                                                                 # N, flooded
    dict(box=(28.2, 38.4, -29.4, -26.4), depth=0.45, steps=[("x0", 0.15, 2, 2), ("x1", 0.15, 2, 2)], water=0.08,
         lamps=[]),                                                                                 # S, flooded
    dict(box=(17.4, 51.6, -39.6, -34.2), depth=2.0, steps=[("x0", 0.25, 2, 7), ("x1", 0.25, 2, 7)], water=0.12,
         lamps=LAP_LAMPS),                                                                          # the lap pool
    dict(box=(47.4, 51.0, -20.7, -17.1), depth=0.9, steps=[("y0", 0.3, 2, 2)], water=0.12,          # the hot tub
         lamps=[("x0", -18.9, 0.5), ("x1", -18.9, 0.5)]),
    dict(box=(13.2, 30.0, -47.4, -44.4), depth=0.45, steps=[("x0", 0.15, 2, 2), ("x1", 0.15, 2, 2)], water=0.08,
         lamps=[]),                                                                                 # SS, flooded
]
# depth marks on the walls (text, where, facing)
DEPTH_MARKS = [("NO DIVING", (21.6, -14.4), (0, -1, 0)), ("DEEP WATER  2.0 M", (29.4, -14.4), (0, -1, 0)),
               ("NO DIVING", (29.4, -23.4), (0, 1, 0)), ("SHALLOW END", (21.6, -23.4), (0, 1, 0)),
               ("DEEP WATER  2.4 M", (36.3, -14.4), (0, -1, 0)),
               ("NO DIVING", (30.0, -32.4), (0, -1, 0)), ("LAP LANES  2.0 M", (38.4, -32.4), (0, -1, 0)),
               ("NO RUNNING", (25.5, -41.4), (0, 1, 0)), ("DEEP WATER  2.0 M", (42.0, -41.4), (0, 1, 0)),
               ("HOT TUB  0.9 M", (49.2, -23.4), (0, 1, 0))]
COPING = 0.03                             # the coping round each pool, proud of the deck
TILE_M = 0.6                              # the tile texture's repeat (4 x 4 tiles of 150 mm)
STAIR_EXITS = [(21.6, 28.2, 10.8, 18.6), (31.8, 37.8, -3.6, 2.4)]   # before the basement doorways
# the fixtures that are on / flicker (nearest to these points); the rest stay dark
LIGHTS_ON = [(22.2, 0.0, H), (6.0, -12.0, H), (-8.4, 2.0, H), (6.0, 9.0, H), (27.6, -4.0, H),   # Level 0
             (24.75, -0.6, H),                                                                  # A's stairwell
             (33.0, -0.6, BC), (33.0, -6.0, BC), (33.0, 6.6, BC), (10.8, 6.6, BC),            # the basement
             (25.5, -18.9, BC - 0.1), (37.5, -18.9, BC - 0.1),               # the pool wing: the hall, the plunge pool
             (49.2, -18.9, BC - 0.1), (24.0, -36.9, BC - 0.1), (42.0, -36.9, BC - 0.1)]   # the spa, the lap pool
# over the hero hallway between the camera and the pager, the top of the stairs, E; the basement's stair door
LIGHTS_FLICKER = [(16.2, 0.0, H), (12.0, 14.7, H), (-2.0, -12.0, H), (14.55, 14.7, H), (23.4, 15.6, BC),
                  (31.5, -9.9, BC - 0.1), (33.0, -36.9, BC - 0.1)]           # inside the pool wing's door, the lap pool
RANDOM_ON, RANDOM_FLICKER = 52, 12        # more of each in Level 0, outside the hero hallway (see light_states)
B_RANDOM_ON, B_RANDOM_FLICKER = 40, 12    # ... in the basement
POOL_ON, POOL_FLICKER = 14, 5             # ... in the pool wing (its pools' lamps are all on)
SPREAD = {"dome": 6.5, "strip": 7.0, "troffer": 7.0}   # m: random lit fixtures at least this far from other lit ones
# (2026-12-08: the level is ~4 x the area it was, and the quality pass found 108 of 433 hallway spots too dark to
# read, 86 with no lit fixture within 40 m. Spread out at random, the lit fixtures left whole hallways dark (the light
# doesn't turn corners), so they're chosen to light every hallway now: see light_states)
REACH = {"dome": 10.8, "strip": 12.0}     # m: every fixture has a lit one within this, down its own hallway
PAD_SEAM = 0.004                          # m: the floors' and ceilings' strips overlap this much (cell_strips)

def tile_uv(p, n):
    if abs(n[2]) > 0.5:
        return (p[0] / TILE_M, p[1] / TILE_M)
    u = p[1] if abs(n[0]) > 0.5 else p[0]
    return (u / TILE_M, p[2] / TILE_M)


# ---------------------------------------------------------------- layout
def overlaps(a, b, pad=0.0):
    return a[0] < b[1] + pad and b[0] < a[1] + pad and a[2] < b[3] + pad and b[2] < a[3] + pad


def grid(region, marks):
    """cells of region on the CS grid, padded by a solid (0) cell all round; marks [(kind, (x0, x1, y0, y1))] painted
    in order. Returns the grid and the cell index -> coordinate (its low edge) functions"""
    x0, x1, y0, y1 = region
    nx, ny = round((x1 - x0) / CS), round((y1 - y0) / CS)
    g = np.zeros((nx + 2, ny + 2), np.int8)

    def ij(x, y):
        return round((x - x0) / CS) + 1, round((y - y0) / CS) + 1
    for kind, (a, b, c, d) in marks:
        (i0, j0), (i1, j1) = ij(a, c), ij(b, d)
        g[max(i0, 1):min(i1, nx + 1), max(j0, 1):min(j1, ny + 1)] = kind
    return g, (lambda i: x0 + (i - 1) * CS), (lambda j: y0 + (j - 1) * CS)


def grow(b, p):
    return (b[0] - p, b[1] + p, b[2] - p, b[3] + p)


def along_x(h):
    return (h[1] - h[0]) >= (h[3] - h[2])


def merge_halls(halls):
    """hallways along the same line with the same cross-section that overlap or touch, as one (the first's place in
    the list kept: hallway A stays first)"""
    out = [tuple(h) for h in halls]
    changed = True
    while changed:
        changed = False
        for i in range(len(out)):
            for j in range(i + 1, len(out)):
                p, q = out[i], out[j]
                if along_x(p) != along_x(q):
                    continue
                if along_x(p) and abs(p[2] - q[2]) < 1e-6 and abs(p[3] - q[3]) < 1e-6 and \
                        q[0] <= p[1] + 1e-6 and p[0] <= q[1] + 1e-6:
                    out[i] = (min(p[0], q[0]), max(p[1], q[1]), p[2], p[3])
                elif not along_x(p) and abs(p[0] - q[0]) < 1e-6 and abs(p[1] - q[1]) < 1e-6 and \
                        q[2] <= p[3] + 1e-6 and p[2] <= q[3] + 1e-6:
                    out[i] = (p[0], p[1], min(p[2], q[2]), max(p[3], q[3]))
                else:
                    continue
                del out[j]
                changed = True
                break
            if changed:
                break
    return out


def lattice(region, xs, ys, core, forbid, loops, seed):
    """more hallways (user, 2026-12-08: "more hallways to run through"): the edges between neighbouring crossings of
    these centre lines, each a 2.4 m hallway reaching across both crossings; those that would meet a forbidden box
    dropped; a random spanning tree of the rest kept (so it's one maze) and `loops` of the others (so it isn't all dead
    ends); then only those joined to the core hallways, and runs along a line merged with them. Returns the hallways,
    the core ones first"""
    rng = random.Random(seed)
    hw = 1.2
    xs = [x for x in xs if region[0] + hw + CS <= x <= region[1] - hw - CS]
    ys = [y for y in ys if region[2] + hw + CS <= y <= region[3] - hw - CS]

    def rect(a, b):
        (xa, ya), (xb, yb) = (xs[a[0]], ys[a[1]]), (xs[b[0]], ys[b[1]])
        return (round(min(xa, xb) - hw, 4), round(max(xa, xb) + hw, 4), round(min(ya, yb) - hw, 4),
                round(max(ya, yb) + hw, 4))
    edges = []
    for i in range(len(xs)):
        for j in range(len(ys)):
            for b in ((i + 1, j), (i, j + 1)):
                if b[0] < len(xs) and b[1] < len(ys) and not any(overlaps(rect((i, j), b), f) for f in forbid):
                    edges.append(((i, j), b))
    rng.shuffle(edges)
    parent = {}

    def find(a):
        while parent.get(a, a) != a:
            a = parent[a]
        return a
    kept = []
    for a, b in edges:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
            kept.append(rect(a, b))
        elif rng.random() < loops:
            kept.append(rect(a, b))
    # only what the core hallways reach (one storey, one maze)
    halls = list(core)
    todo = list(core)
    rest = merge_halls(kept)
    while todo:
        h = todo.pop()
        for r in [r for r in rest if overlaps(r, h)]:
            rest.remove(r)
            halls.append(r)
            todo.append(r)
    return merge_halls(halls)


HALLS = lattice(REGION, LAT_X, LAT_Y, CORE_HALLS, [grow(sh, 0.9) for sh in SHAFTS], LOOPS, SEED + 40)
B_HALLS = lattice(B_REGION, B_LAT_X, B_LAT_Y, B_CORE, [grow(sh, 0.9) for sh in SHAFTS] + [grow(WING, 0.6)], LOOPS,
                  SEED + 41)


def hall_grid():
    """Level 0: 0 solid, 1 hallway, 2 a stairwell's inside (behind its 0.3 m front wall)"""
    W = SHAFT_WT
    return grid(REGION, [(1, h) for h in HALLS] +
                [(2, (sh[0] + W, sh[1] - W, sh[2] + W, sh[3] - W)) for sh in SHAFTS])


def b_grid():
    """the basement: 0 solid, 1 hallway, 2 a stairwell (its whole footprint: its walls are their own boxes), 3 the
    pool wing (it builds its own faces)"""
    return grid(B_REGION, [(1, h) for h in B_HALLS] + [(2, sh) for sh in SHAFTS] + [(3, WING)])


def wing(x, y):
    """the wing (1-9) a point is in, for the doors' numbers (user, 2026-12-08: H-### upstairs, B-### in the basement,
    in a logical sequence): Level 0's REGION in thirds each way, the basement the same (past Level 0's edges, the outer
    wings), numbered like a keypad as you stand at the start facing the directory board (-y): 7 8 9 the far third (low
    y), 1 2 3 the near one (high y), left to right low x to high x. The start is in wing 5"""
    fx = min(2, max(0, int((x - REGION[0]) * 3 / (REGION[1] - REGION[0]))))
    fy = min(2, max(0, int((y - REGION[2]) * 3 / (REGION[3] - REGION[2]))))
    return 1 + fx + 3 * (2 - fy)


def number_doors(doors, halls, prefix):
    """each door's number (dd["number"], dd["wing"]): prefix, the wing, two digits. Per wing, hallway by hallway (those
    along x first, by their lines, then those along y), rising along each, odd on one side (the wall facing +x / +y)
    and even on the other. A wing that would run past 99 that way is numbered straight through instead. Returns
    {wing: (doors, the highest number)}"""
    def hall_of(dd):
        axis, at, a, b, n = dd["run"]
        tm = (dd["d0"] + dd["d1"]) / 2
        p = (at + n * 0.5, tm) if axis == "x" else (tm, at + n * 0.5)        # 0.5 m out in front of it
        best, ext = None, -1.0
        for k, (x0, x1, y0, y1) in enumerate(halls):
            if x0 - 1e-3 <= p[0] <= x1 + 1e-3 and y0 - 1e-3 <= p[1] <= y1 + 1e-3:
                e = (y1 - y0) if axis == "x" else (x1 - x0)                   # the hallway the wall lines
                if e > ext:
                    best, ext = k, e
        return best, p
    by_wing = {}
    for dd in doors:
        k, p = hall_of(dd)
        dd["wing"] = wing(*p)
        by_wing.setdefault(dd["wing"], {}).setdefault(k, []).append((p, dd))
    stats = {}
    for w_, groups in by_wing.items():
        def key(k):
            if k is None:
                return (2, 0.0, 0.0)
            x0, x1, y0, y1 = halls[k]
            return (0, round((y0 + y1) / 2, 1), x0) if along_x(halls[k]) else (1, round((x0 + x1) / 2, 1), y0)
        order = [(k, sorted(groups[k], key=lambda pd: pd[0][0] if k is None or along_x(halls[k]) else pd[0][1]))
                 for k in sorted(groups, key=key)]
        nums, cur = {}, 0
        for k, members in order:
            base = cur + cur % 2
            odd, even = base + 1, base + 2
            for p, dd in members:
                if dd["run"][4] > 0:
                    nums[dd["id"]], odd = odd, odd + 2
                else:
                    nums[dd["id"]], even = even, even + 2
            cur = max(nums.values())
        if cur > 99:                            # straight through
            nums = {dd["id"]: i + 1 for i, dd in enumerate(dd for k, m in order for p, dd in m)}
        for k, m in order:
            for p, dd in m:
                dd["number"] = "%s-%d%02d" % (prefix, w_, nums[dd["id"]])
        stats[w_] = (len(nums), max(nums.values()))
    return stats


def wall_runs(g, X, Y, kind=1):
    """the faces between open (kind) and solid cells, merged into runs: (axis, at, a, b, n): a wall in the plane
    axis = at (x or y), spanning a..b along the other, its face looking n (+1 / -1) along the axis"""
    runs = []
    nx, ny = g.shape
    for axis, n_cells, m_cells, cell in (("x", nx, ny, lambda i, j: g[i, j]), ("y", ny, nx, lambda i, j: g[j, i])):
        for i in range(1, n_cells):
            for n in (-1, 1):
                j = 0
                while j < m_cells:
                    lo, hi = (cell(i - 1, j), cell(i, j))
                    hall, solid = (lo, hi) if n == -1 else (hi, lo)
                    if hall == kind and solid == 0:
                        k = j
                        while k < m_cells:
                            lo2, hi2 = cell(i - 1, k), cell(i, k)
                            h2, s2 = (lo2, hi2) if n == -1 else (hi2, lo2)
                            if not (h2 == kind and s2 == 0):
                                break
                            k += 1
                        at = X(i) if axis == "x" else Y(i)
                        a, b = (Y(j), Y(k)) if axis == "x" else (X(j), X(k))
                        runs.append((axis, round(at, 4), round(a, 4), round(b, 4), n))
                        j = k
                    else:
                        j += 1
    return runs


def cell_strips(g, X, Y, kinds, pad=0.0):
    """the cells of these kinds as strips (x0, x1, y0, y1), merged along y; pad grows each on every side.
    The strips are a cell wide and of different lengths, so their corners make T-junctions on their neighbours'
    edges, and Draco's quantisation moves those a mm or two off the edge: a dotted crack (seen in the ceiling at
    junctions, 2026-12-08). PAD_SEAM overlaps them; their UVs are in world units, so the overlap looks the same"""
    out = []
    nx, ny = g.shape
    for i in range(nx):
        j = 0
        while j < ny:
            if g[i, j] in kinds:
                k = j
                while k < ny and g[i, k] in kinds:
                    k += 1
                out.append((X(i) - pad, X(i + 1) + pad, Y(j) - pad, Y(k) + pad))
                j = k
            else:
                j += 1
    return out


def domes():
    """ceiling lights down the middle of each hallway, every DOME_STEP, none doubled at a junction"""
    out = []
    for a, b, c, d in HALLS:
        along_x = (b - a) >= (d - c)
        lo, hi = (a, b) if along_x else (c, d)
        mid = (c + d) / 2 if along_x else (a + b) / 2
        t = lo + DOME_STEP / 2
        while t < hi - 0.9:
            p = (t, mid) if along_x else (mid, t)
            if all(math.hypot(p[0] - q[0], p[1] - q[1]) > 1.5 for q in out):
                out.append((round(p[0], 3), round(p[1], 3)))
            t += DOME_STEP
    return out


def nav_rects():
    """the walkable floor as rectangles (x0, x1, y0, y1, the floor's z at x0, at x1), for the game's pager to find its
    way along (user, 2026-12-08: it chases the player): Level 0's hallways, the basement's, the pool wing's corridors,
    rooms and doors (over its pools too: it hovers), and each stairwell: its exit door's opening, the landing, the
    flight (a ramp down along x), the foot, the doorway into the basement. The game joins two that touch or overlap at
    the same height (src/pager.js)"""
    out = [(a, b, c, d, 0.0, 0.0) for a, b, c, d in HALLS]
    out += [(a, b, c, d, BF, BF) for a, b, c, d in B_HALLS + WING_OPEN + WING_DOORS]
    W = SHAFT_WT
    for sx0, sx1, sy0, sy1 in SHAFTS:
        w0, w1 = sy0 + W, sy1 - W
        c = (w0 + w1) / 2
        x_top = sx0 + W + LANDING                   # the first riser (as the stairs' build)
        x_foot = x_top + (RISERS - 1) * RUN         # the foot of the last
        out += [(sx0, sx0 + W, c - EXIT_W / 2, c + EXIT_W / 2, 0.0, 0.0),
                (sx0 + W, x_top, w0, w1, 0.0, 0.0),
                (x_top, x_foot, w0, w1, 0.0, BF),
                (x_foot, sx1 - W, w0, w1, BF, BF),
                (sx1 - W, sx1, c - 0.5, c + 0.5, BF, BF)]
    return out


class Wing:
    """the pool wing's cells (CS square): open or solid, each open one's floor and ceiling heights, which pool it's in
    (-1: deck), whether it's coping (deck next to a pool, raised COPING)"""

    def __init__(self):
        x0, x1, y0, y1 = WING
        self.nx, self.ny = round((x1 - x0) / CS), round((y1 - y0) / CS)
        shp = (self.nx, self.ny)
        self.open = np.zeros(shp, bool)
        self.floor = np.full(shp, BF)
        self.ceil = np.full(shp, POOL_H)
        self.pool = np.full(shp, -1)
        for r in WING_OPEN + WING_DOORS:
            self.open[self.cells(r)] = True
        for r in WING_DOORS:
            self.ceil[self.cells(r)] = BF + WING_DOOR_H
        for k, p in enumerate(POOLS):
            sl = self.cells(p["box"])
            self.pool[sl] = k
            self.floor[sl] = BF - p["depth"]
            for side, rise, tread, count in p["steps"]:
                i0, i1, j0, j1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
                for s_ in range(count):
                    a, b = s_ * tread, (s_ + 1) * tread
                    rows = {"x0": (slice(i0 + a, i0 + b), sl[1]), "x1": (slice(i1 - b, i1 - a), sl[1]),
                            "y0": (sl[0], slice(j0 + a, j0 + b)), "y1": (sl[0], slice(j1 - b, j1 - a))}[side]
                    self.floor[rows] = BF - rise * (s_ + 1)
        wet = np.pad(self.pool >= 0, 1)
        near = np.zeros(shp, bool)
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                near |= wet[1 + di:1 + di + self.nx, 1 + dj:1 + dj + self.ny]
        self.coping = self.open & (self.pool < 0) & near
        self.floor[self.coping] = BF + COPING

    def cells(self, r):
        x0, _, y0, _ = WING
        return (slice(round((r[0] - x0) / CS), round((r[1] - x0) / CS)),
                slice(round((r[2] - y0) / CS), round((r[3] - y0) / CS)))

    def xy(self, i, j):
        return WING[0] + i * CS, WING[2] + j * CS

    def troffers(self):
        """troffers (0.6 x 1.2 m, long along y) on the corridors' 3 m lattice, wherever one fits under the full-height
        ceiling with a cell to spare round it"""
        out = []
        for cx in np.arange(WING[0] + 1.5, WING[1], 3.0):
            for cy in np.arange(WING[2] + 1.5, WING[3], 3.0):
                sl = self.cells((cx - 0.6, cx + 0.6, cy - 0.9, cy + 0.9))
                if sl[0].start >= 0 and sl[1].start >= 0 and sl[0].stop <= self.nx and sl[1].stop <= self.ny and \
                        self.open[sl].all() and (np.abs(self.ceil[sl] - POOL_H) < 1e-6).all():
                    out.append((round(float(cx), 3), round(float(cy), 3)))
        return out


def b_strips():
    """the basement's strip lights: down the middle of each hallway every STRIP_STEP, along it (yaw 0 along x, 90
    along y); none where hallways cross (the other's pipes run there) or within 2.5 m of another"""
    out = []
    for h in B_HALLS:
        a, b, c, d = h
        along_x = (b - a) >= (d - c)
        lo, hi = (a, b) if along_x else (c, d)
        mid = (c + d) / 2 if along_x else (a + b) / 2
        t = lo + 2.4
        while t < hi - 1.2:
            p = (t, mid) if along_x else (mid, t)
            fp = (p[0] - 0.7, p[0] + 0.7, p[1] - 0.7, p[1] + 0.7)
            if not any(overlaps(fp, o, 0.3) for o in B_HALLS if o != h) and \
                    all(math.hypot(p[0] - q[0], p[1] - q[1]) > 2.5 for q in out):
                out.append((round(p[0], 3), round(p[1], 3), 0 if along_x else 90))
            t += STRIP_STEP
    return out


def light_states(level0, basement, pool):
    """[(kind, x, y, z, state, phase)]: the chosen ones, a few at random, the rest off"""
    rng = random.Random(SEED + 2)
    every = [("dome", x, y, H) for x, y in level0] + [("strip", x, y, STRIP_Z) for x, y, _ in basement] + \
            [("troffer", x, y, POOL_H) for x, y in pool]
    yaws = [0] * len(level0) + [yw for _, _, yw in basement] + [0] * len(pool)
    state = ["off"] * len(every)

    def nearest(p):
        return min(range(len(every)), key=lambda i: math.hypot(every[i][1] - p[0], every[i][2] - p[1]) +
                   10 * abs(every[i][3] - p[2]) / 3)
    for p in LIGHTS_ON:
        state[nearest(p)] = "on"
    for p in LIGHTS_FLICKER:
        state[nearest(p)] = "flicker"
    n0, n1 = len(level0), len(level0) + len(basement)
    for lo, hi, n_on, n_fl, keep_out, kind in ((0, n0, RANDOM_ON, RANDOM_FLICKER, HERO_ZONE, "dome"),
                                               (n0, n1, B_RANDOM_ON, B_RANDOM_FLICKER, STAIR_EXITS[0], "strip"),
                                               (n1, len(every), POOL_ON, POOL_FLICKER, None, "troffer")):
        spare = [i for i in range(lo, hi) if state[i] == "off" and not (keep_out and overlaps(
            (every[i][1], every[i][1], every[i][2], every[i][2]), keep_out))]
        rng.shuffle(spare)
        chosen = []
        if kind in REACH:
            # first, enough to light every hallway: each fixture within REACH of a lit one on its own line (the same
            # hallway: a light down a parallel one, behind a wall, doesn't count), greedily, the one that lights the
            # most still-dark fixtures first (ties at random)
            R = REACH[kind]

            def sees(i, j):
                dx, dy = abs(every[i][1] - every[j][1]), abs(every[i][2] - every[j][2])
                return (dy < 0.2 and dx <= R) or (dx < 0.2 and dy <= R)
            reach = {i: {j for j in range(lo, hi) if sees(i, j)} for i in range(lo, hi)}
            dark = set(range(lo, hi))
            for i in range(lo, hi):
                if state[i] != "off":
                    dark -= reach[i]
            while dark and len(chosen) < n_on + n_fl:
                best = max((i for i in spare if i not in chosen), key=lambda i: len(reach[i] & dark), default=None)
                if best is None or not reach[best] & dark:
                    break
                chosen.append(best)
                dark -= reach[best]
            print("LEVEL| %s: %d lit to light every hallway, %d fixtures still dark" % (kind, len(chosen), len(dark)))
        # then (any left to choose) spread out: each at least SPREAD from the lit ones (then, if that runs out, anywhere)
        lit_pts = [every[i] for i in range(lo, hi) if state[i] != "off" or i in chosen]
        for i in spare:
            if len(chosen) == n_on + n_fl:
                break
            if i not in chosen and all(math.hypot(every[i][1] - q[1], every[i][2] - q[2]) >= SPREAD[kind] for q in lit_pts):
                chosen.append(i)
                lit_pts.append(every[i])
        chosen += [i for i in spare if i not in chosen][:n_on + n_fl - len(chosen)]
        for i in chosen[:n_on]:
            state[i] = "on"
        for i in chosen[n_on:]:
            state[i] = "flicker"
    return [(k, x, y, z, st, round(rng.random(), 3), yw) for (k, x, y, z), st, yw in zip(every, state, yaws)]


# ---------------------------------------------------------------- textures
def periodic_noise(n, sigma, rng, m=None):
    m = m or n
    fy, fx = np.fft.fftfreq(n)[:, None], np.fft.fftfreq(m)[None, :]
    g = np.exp(-2 * math.pi ** 2 * (fx ** 2 + fy ** 2) * sigma ** 2)
    a = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, m))) * g))
    return a / a.std()


def save_png(name, arr, srgb=True):
    h, w = arr.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    if not srgb:
        img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = np.clip(arr, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(OUT, name + ".png")
    img.file_format = 'PNG'
    img.save()


def save_normal(name, h, strength):
    """height (rows bottom-up) -> DirectX normal map"""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2
    n = np.dstack([-dx * strength, dy * strength, np.ones_like(h)])     # +dy: DirectX green (down the image)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    save_png(name, n * 0.5 + 0.5, srgb=False)


def smooth(d, w, aa):
    """1 inside distance w, 0 outside, antialiased over aa"""
    return np.clip((w - d) / aa + 0.5, 0, 1)


def seg_dist(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(px - ax - t * vx, py - ay - t * vy)


def srgb(c):
    return np.array(c, np.float32)


def paint(n=1024):
    """the hallway walls' paint: a pale pink-beige eggshell over plaster, the roller's orange-peel stipple, faint
    mottling; PAINT_M square (the material adds the grime, scuffs and damp)"""
    rng = np.random.default_rng(6)
    stip = periodic_noise(n, 2.2, rng) + 0.5 * periodic_noise(n, 0.8, rng)
    mott = periodic_noise(n, 60, rng)
    base = srgb((0.86, 0.80, 0.78))
    col = base * (1 + 0.012 * stip + 0.015 * mott)[..., None] * np.ones((n, n, 1))
    save_png("T_Paint_C", col)
    # only the fine orange peel: the 2 cm blobs that were in it read as lumpy walls (user, 2026-10-25)
    save_normal("T_Paint_N", stip * 0.3, 0.35)


def floor_tile(n=2048):
    """glazed white porcelain, 600 mm tiles with 2 mm grey grout: FLOOR_M square (2 x 2); each tile a touch off in
    tone and set a hair off level (so reflections break at the joints), cloudy veining faint in the body"""
    rng = np.random.default_rng(7)
    px = FLOOR_M / n
    k = 2
    cell = FLOOR_M / k
    idx = (np.arange(n) + 0.5) * px
    fx, fy = np.mod(idx, cell)[None, :] * np.ones((n, 1)), np.mod(idx, cell)[:, None] * np.ones((1, n))
    ix = (idx // cell).astype(int)[None, :] * np.ones((n, 1), int)
    iy = (idx // cell).astype(int)[:, None] * np.ones((1, n), int)
    edge = np.minimum(np.minimum(fx, cell - fx), np.minimum(fy, cell - fy))
    grout = 0.001
    g = np.clip((grout - edge) / px + 0.5, 0, 1)
    bevel = np.clip((edge - grout) / 0.0015, 0, 1)
    tone = rng.uniform(-0.015, 0.015, (k, k))[iy, ix]
    tilt = rng.normal(0, 1, (k, k, 2))
    cloud = periodic_noise(n, 90, rng) + 0.4 * periodic_noise(n, 25, rng)
    vein = smooth(np.abs(periodic_noise(n, 40, rng)), 0.04, 0.05) * 0.5
    base, gcol = srgb((0.90, 0.90, 0.89)), srgb((0.62, 0.62, 0.6))
    col = base * (1 + tone + 0.012 * cloud - 0.03 * vein)[..., None] * np.ones((n, n, 1))
    col = col * (1 - g[..., None]) + gcol * g[..., None]
    save_png("T_FloorTile_C", col)
    h = 1.5 * np.sqrt(bevel) + 0.0006 * (tilt[iy, ix, 0] * fx + tilt[iy, ix, 1] * fy) / px + 0.03 * periodic_noise(n, 30, rng)
    save_normal("T_FloorTile_N", h, 0.8)


def prints():
    """three framed prints for the hallways, side by side (512 x 640 each): faded landscape photographs, soft
    and colour-shifted with age"""
    rng = np.random.default_rng(8)
    w, h = 512, 640
    out = np.zeros((h, 3 * w, 3), np.float32)
    v = np.linspace(0, 1, h)[:, None] * np.ones((1, w))                   # 0 at the bottom (rows bottom-up)
    palettes = [((0.55, 0.62, 0.7), (0.72, 0.66, 0.55), (0.42, 0.5, 0.38)),   # sky, haze, ground
                ((0.7, 0.6, 0.55), (0.78, 0.7, 0.62), (0.45, 0.42, 0.36)),
                ((0.5, 0.6, 0.62), (0.68, 0.7, 0.66), (0.35, 0.45, 0.42))]
    for k, (sky, haze, ground) in enumerate(palettes):
        horizon = 0.38 + 0.05 * periodic_noise(h, 1, rng, w)[:1] * np.ones((h, 1)) + \
            0.06 * np.sin(np.linspace(0, 3 * math.pi, w) + k)[None, :]
        tsky = np.clip((v - horizon) / (1 - horizon), 0, 1)[..., None]
        tgr = np.clip((horizon - v) / horizon, 0, 1)[..., None]
        col = np.array(haze) * np.ones((h, w, 3))
        col = col * (1 - tsky) + np.array(sky) * tsky
        col = col * (1 - tgr) + np.array(ground) * (0.6 + 0.4 * tgr)
        col *= (1 + 0.05 * periodic_noise(h, 6, rng, w))[..., None]
        col = 0.75 * col + 0.25 * np.array((0.8, 0.74, 0.62))                # faded toward the paper
        out[:, k * w:(k + 1) * w] = col
    save_png("T_Prints_C", out)


def tile(n=1024):
    """glazed white 150 mm ceramic tiles, 3 mm grey grout: TILE_M square (4 x 4); each tile a touch off in tone and
    tilt, the glaze rippled faintly, the edges rounded into the grout"""
    rng = np.random.default_rng(4)
    px = TILE_M / n
    k = 4
    idx = (np.arange(n) + 0.5) * px
    cell = TILE_M / k
    fx, fy = np.mod(idx, cell)[None, :] * np.ones((n, 1)), np.mod(idx, cell)[:, None] * np.ones((1, n))
    ix, iy = (idx // cell).astype(int)[None, :] * np.ones((n, 1), int), (idx // cell).astype(int)[:, None] * np.ones((1, n), int)
    edge = np.minimum(np.minimum(fx, cell - fx), np.minimum(fy, cell - fy))
    grout = 0.0015
    g = np.clip((grout - edge) / px + 0.5, 0, 1)                      # 1 in the grout
    bevel = np.clip((edge - grout) / 0.002, 0, 1)                      # the rounded edge
    tone = rng.uniform(-0.025, 0.025, (k, k))[iy, ix]
    tilt = rng.normal(0, 1, (k, k, 2))
    glaze = 0.15 * periodic_noise(n, 30, rng)
    base, gcol = srgb((0.86, 0.87, 0.85)), srgb((0.52, 0.52, 0.49))
    col = base * (1 + tone)[..., None] * (1 + 0.012 * periodic_noise(n, 2, rng))[..., None]
    col = col * (1 - g[..., None]) + gcol * (1 + 0.08 * periodic_noise(n, 1.5, rng))[..., None] * g[..., None]
    save_png("T_Tile_C", col)
    h = 2.0 * np.sqrt(bevel) + 0.002 * (tilt[iy, ix, 0] * fx + tilt[iy, ix, 1] * fy) / px + glaze
    save_normal("T_Tile_N", h, 0.9)


def water_normal(n=1024):
    """ripples on still water: two scales of soft noise, 2 m square (panned twice in the material)"""
    rng = np.random.default_rng(5)
    h = periodic_noise(n, 22, rng) + 0.35 * periodic_noise(n, 7, rng)
    save_normal("T_Water_N", h, 1.6)


def block(n=1024):
    """the basement's walls: painted concrete block, 400 x 200 mm in running bond, 10 mm tooled joints; BLOCK_M
    square (3 blocks, 6 courses). Near white: the game tints it (pale above, a darker dado below DADO)"""
    rng = np.random.default_rng(11)
    px = BLOCK_M / n
    idx = (np.arange(n) + 0.5) * px
    u, v = idx[None, :] * np.ones((n, 1)), idx[:, None] * np.ones((1, n))     # rows bottom-up: v is up the wall
    course = (v // 0.2).astype(int)
    uu = np.mod(u + 0.2 * (course % 2), 0.4)
    fv = np.mod(v, 0.2)
    edge = np.minimum(np.minimum(uu, 0.4 - uu), np.minimum(fv, 0.2 - fv))
    joint = np.clip((0.005 - edge) / px + 0.5, 0, 1)                    # 1 in the joint
    bid = course * 7 + ((u + 0.2 * (course % 2)) // 0.4).astype(int)
    tone = np.random.default_rng(12).uniform(-0.03, 0.03, bid.max() + 1)[bid]
    pores = np.clip((periodic_noise(n, 1.0, rng) - 2.0) * 1.5, 0, 1)      # pits in the block's face
    rough = periodic_noise(n, 1.5, rng) + 0.5 * periodic_noise(n, 6, rng)
    col = 0.86 * (1 + tone - 0.06 * pores + 0.01 * rough)
    col = col * (1 - 0.18 * joint)
    save_png("T_Block_C", np.dstack([col, col * 0.995, col * 0.98]))
    h = 1.2 * np.clip(edge / 0.008, 0, 1) - 0.6 * pores + 0.04 * rough
    save_normal("T_Block_N", h, 0.9)


def vct(n=1024):
    """the break room's floor: vinyl composition tile, 300 mm, cream and putty in a checker, speckled chips; 1.2 m
    square (4 x 4)"""
    rng = np.random.default_rng(13)
    px = 1.2 / n
    idx = (np.arange(n) + 0.5) * px
    u, v = idx[None, :] * np.ones((n, 1)), idx[:, None] * np.ones((1, n))
    iu, iv = (u // 0.3).astype(int), (v // 0.3).astype(int)
    checker = ((iu + iv) % 2)[..., None]
    a, b = np.array((0.80, 0.76, 0.66)), np.array((0.62, 0.58, 0.5))
    col = a * (1 - checker) + b * checker
    chips = (rng.random((n, n)) > 0.93)[..., None] * rng.uniform(-0.12, 0.08, (n, n))[..., None]
    col = col * (1 + chips + 0.02 * periodic_noise(n, 30, rng)[..., None])
    fu, fv = np.mod(u, 0.3), np.mod(v, 0.3)
    edge = np.minimum(np.minimum(fu, 0.3 - fu), np.minimum(fv, 0.3 - fv))
    col = col * (1 - 0.25 * np.clip((0.0012 - edge) / px + 0.5, 0, 1))[..., None]
    save_png("T_VCT_C", col)


# ---------------------------------------------------------------- the set
def build():
    g, X, Y = hall_grid()
    runs = wall_runs(g, X, Y)
    bg, BX, BY = b_grid()
    b_runs = wall_runs(bg, BX, BY)
    dome_lights = domes()
    wing = Wing()
    pool_lights = wing.troffers()
    strip_lights = b_strips()
    rng = random.Random(SEED + 1)
    locked = []           # every door that doesn't open: (centre on the wall at its floor, facing, width, kind, door id)
    SW = SHAFT_WT
    # the stairwells' walls (x0, x1, y0, y1, z0, z1): painted above Level 0's floor, bare concrete below it; and
    # their exit doors: the hallway run each opens off, the leaf's span and the opening in the front wall
    shaft_walls, stair_doors = [], []
    for sh in SHAFTS:
        sx0, sx1, sy0, sy1 = sh
        w0, w1 = sy0 + SW, sy1 - SW
        c = (w0 + w1) / 2
        run = next(r for r in runs if r[0] == "x" and abs(r[1] - sx0) < 1e-3 and r[4] == -1 and
                   r[2] <= w0 + 1e-3 and w1 <= r[3] + 1e-3)
        o0, o1 = c - EXIT_W / 2 - 0.005, c + EXIT_W / 2 + 0.005
        stair_doors.append(dict(shaft=sh, run=run, d0=c - EXIT_W / 2, d1=c + EXIT_W / 2, open=(o0, o1)))
        shaft_walls += [(sx0, sx1, sy0, w0, BF, H + 0.05), (sx0, sx1, w1, sy1, BF, H + 0.05),
                        (sx1 - SW, sx1, w0, w1, BF + STAIR_DOOR_H, H + 0.05),            # its end, over the doorway
                        (sx1 - SW, sx1, w0, c - 0.5, BF, BF + STAIR_DOOR_H), (sx1 - SW, sx1, c + 0.5, w1, BF, BF + STAIR_DOOR_H),
                        (sx0, sx0 + SW, w0, w1, BF, 0.0),                                # under its front
                        (sx0, sx0 + SW, w0, o0, 0.0, H + 0.05), (sx0, sx0 + SW, o1, w1, 0.0, H + 0.05),
                        (sx0, sx0 + SW, o0, o1, DOOR_H + 0.005, H + 0.05)]               # its front, round the door
    door_runs = {id(sd["run"]): sd for sd in stair_doors}

    def split(w, lo, hi):
        a, b = max(w[4], lo), min(w[5], hi)
        return (w[0], w[1], w[2], w[3], a, b) if b > a else None

    def place(run, t0, t1, o0, o1, z0, z1):
        """a box in a wall run's frame: t along it, o out from its face, z up -> Unreal's (x0, x1, y0, y1, z0, z1)"""
        axis, at, _, _, n = run
        oa, ob = sorted((at + n * o0, at + n * o1))
        return (oa, ob, t0, t1, z0, z1) if axis == "x" else (t0, t1, oa, ob, z0, z1)

    def back(run):                              # the face against the wall, never seen
        axis, _, _, _, n = run
        return ("x1" if n == -1 else "x0") if axis == "x" else ("y1" if n == -1 else "y0")

    def facing(run):
        axis, _, _, _, n = run
        return (n, 0, 0) if axis == "x" else (0, n, 0)

    def at_t(run, t, o, z):
        axis, at, _, _, n = run
        return (at + n * o, t, z) if axis == "x" else (t, at + n * o, z)

    def tdir(run):
        return (0.0, 1.0, 0.0) if run[0] == "x" else (1.0, 0.0, 0.0)

    # ---- the patient rooms' doors (planned first: the candidates for the break room need openings in the walls).
    # Along every run of 5 m or more, every 4-7.5 m; one in the middle of a dead end. Each with its leaf's frame
    # (hinge on the hallway's wall face at the floor, x hinge -> latch, y out of the wall), and whether the break room
    # fits behind it: BR_CLEAR all solid cells, clear of the stairwells, and its number plaque there (the room's sign
    # covers it)
    def room_box(dd, box):
        """a box (x0, x1, y0, y1) in the break room's frame behind this door -> Unreal's (x0, x1, y0, y1)"""
        o = np.array(dd["hinge"][:2]) + np.array(dd["x_axis"][:2]) * DOOR_W / 2
        rx, ry = -np.array(dd["x_axis"][:2]), -np.array(dd["y_axis"][:2])
        pts = [o + rx * u + ry * v for u in box[:2] for v in box[2:]]
        return (min(p[0] for p in pts), max(p[0] for p in pts), min(p[1] for p in pts), max(p[1] for p in pts))

    def room_fits(dd, gr, region):              # on either floor: its grid (0 solid) and region
        bx = room_box(dd, BR_CLEAR)
        i0, i1 = math.floor((bx[0] - region[0]) / CS + 1e-6) + 1, math.ceil((bx[1] - region[0]) / CS - 1e-6) + 1
        j0, j1 = math.floor((bx[2] - region[2]) / CS + 1e-6) + 1, math.ceil((bx[3] - region[2]) / CS - 1e-6) + 1
        if i0 < 1 or j0 < 1 or i1 > gr.shape[0] - 1 or j1 > gr.shape[1] - 1:
            return False
        return not gr[i0:i1, j0:j1].any() and not any(overlaps(bx, grow(sh, 0.3)) for sh in SHAFTS)

    # the directory board's wall run (hallway A's -y wall at the start): no door in front of it, nor a print
    board_run = next(r for r in runs if r[0] == "y" and abs(r[1] - BOARD["wall"]) < 1e-3 and r[4] == 1 and
                     r[2] < BOARD["x"] < r[3])
    board_span = (BOARD["x"] - BOARD["w"] / 2, BOARD["x"] + BOARD["w"] / 2)

    rngp = random.Random(SEED + 21)
    room_doors, doors_on = [], {}
    for run in runs:
        axis, at, a, b, n = run
        L = b - a
        if id(run) in door_runs or not (L >= 5.0 or 2.3 < L < 2.5):
            continue
        fwd = (n == -1) == (axis == "x")
        t = a + rngp.uniform(1.2, 3.0) if L >= 5.0 else (a + b) / 2 - DOOR_W / 2
        while t + DOOR_W < b - (1.2 if L >= 5.0 else 0.0):
            d0, d1 = t, t + DOOR_W
            hinge_t, latch_t = (d0, d1) if fwd else (d1, d0)
            pt = d1 + 0.12 if fwd else d0 - 0.32
            dd = dict(id=len(room_doors), kind="patient", floor=0.0, run=run, d0=d0, d1=d1,
                      plaque=a + 0.3 < pt and pt + 0.2 < b - 0.3,
                      hinge=at_t(run, hinge_t, 0.0, 0.0), y_axis=[float(v) for v in facing(run)],
                      x_axis=[float(v) * (1 if latch_t > hinge_t else -1) for v in tdir(run)])
            dd["candidate"] = bool(dd["plaque"] and room_fits(dd, g, REGION))
            if not (run is board_run and d0 - 0.6 < board_span[1] and board_span[0] < d1 + 0.6):
                room_doors.append(dd)
                doors_on.setdefault(id(run), []).append(dd)
            t = d1 + rngp.uniform(4.0, 7.5) if L >= 5.0 else b

    # the basement's utility doors (planned here too: the break room can be behind one, user 2026-12-08): along every
    # long run, every 6-11 m, one in the middle of a dead end; a label each (B_ROOMS, in a shuffled turn). A candidate
    # when the break room fits behind it, like upstairs
    rngb = random.Random(SEED + 30)
    labels = B_ROOMS[:]
    rngb.shuffle(labels)
    b_doors_on = {}
    nb = 0
    for run in b_runs:
        axis, at, a, b, n = run
        L = b - a
        if not (L >= 5.0 or 2.3 < L < 2.5):
            continue
        fwd = (n == -1) == (axis == "x")
        t = a + rngb.uniform(1.0, 2.6) if L >= 5.0 else (a + b) / 2 - B_DOOR_W / 2
        while t + B_DOOR_W < b - (1.0 if L >= 5.0 else 0.0):
            d0, d1 = t, t + B_DOOR_W
            hinge_t, latch_t = (d0, d1) if fwd else (d1, d0)
            dd = dict(id=len(room_doors), kind="utility", floor=BF, run=run, d0=d0, d1=d1,
                      label=labels[nb % len(labels)],
                      hinge=at_t(run, hinge_t, 0.0, BF), y_axis=[float(v) for v in facing(run)],
                      x_axis=[float(v) * (1 if latch_t > hinge_t else -1) for v in tdir(run)])
            dd["candidate"] = bool(room_fits(dd, bg, B_REGION))
            room_doors.append(dd)
            b_doors_on.setdefault(id(run), []).append(dd)
            nb += 1
            # (it was "t += ... else b": at a dead end with b < 0 that walked t backwards for ever, placing doors
            # without end, which is what ran the build out of memory)
            t = t + B_DOOR_W + rngb.uniform(6.0, 11.0) if L >= 5.0 else b
    door_stats = (number_doors([d for d in room_doors if d["kind"] == "patient"], HALLS, "H"),
                  number_doors([d for d in room_doors if d["kind"] == "utility"], B_HALLS, "B"))
    for fl, st in zip("HB", door_stats):
        print("LEVEL| %s doors by wing (doors / highest number): %s; %d can hold the break room" % (
            fl, "  ".join("%d: %d/%d" % (w_, c, m) for w_, (c, m) in sorted(st.items())),
            sum(d["candidate"] for d in room_doors if d["number"][0] == fl)))
    openings = {}                               # the exit doors' and the candidates' openings, by run
    for sd in stair_doors:
        openings.setdefault(id(sd["run"]), []).append(sd["open"])
    for dd in room_doors:                       # (the basement's too, keyed by their runs: SM_Basement's walls)
        if dd["candidate"]:
            openings.setdefault(id(dd["run"]), []).append((dd["d0"], dd["d1"]))

    # ---- walls: the hallway runs (with their doors' openings), the stairwell's walls above the floor
    mb = MB(["Paint"])
    for run in runs:
        axis, at, a, b, n = run
        segs, cur = [], a
        for o0, o1 in sorted(openings.get(id(run), [])):
            segs += [(cur, o0, 0.0, H), (o0, o1, DOOR_H + 0.005, H)]
            cur = o1
        segs.append((cur, b, 0.0, H))
        for t0, t1, z0_, z1_ in segs:
            pts = [at_t(run, t0, 0, z0_), at_t(run, t1, 0, z0_), at_t(run, t1, 0, z1_), at_t(run, t0, 0, z1_)]
            mb.face(pts, facing(run), "Paint", [(p[1 if axis == "x" else 0] / PAINT_M, p[2] / PAINT_M) for p in pts])
    for w in shaft_walls:
        w = split(w, 0.0, 99)
        if w:                                   # (their ends at the hallway are the hallway's own wall runs)
            mb.box(*w, "Paint", lambda p, n: ((p[1] if abs(n[0]) > 0.5 else p[0]) / PAINT_M, p[2] / PAINT_M),
                   skip=("top", "bottom", "x0"))
    obs = [mb.build("SM_Walls")]

    # ---- floor: glazed porcelain on the hallway cells (none over the stairwell)
    mb = MB(["FloorTile"])
    for x0_, x1_, y0_, y1_ in cell_strips(g, X, Y, (1,), PAD_SEAM):
        pts = [(x0_, y0_, 0.0), (x1_, y0_, 0.0), (x1_, y1_, 0.0), (x0_, y1_, 0.0)]
        mb.face(pts, (0, 0, 1), "FloorTile", [(p[0] / FLOOR_M, p[1] / FLOOR_M) for p in pts])
    obs.append(mb.build("SM_Floor"))

    # ---- ceiling: flat plaster over the hallways and the stairwell, access hatches' seams in it (SM_Ceiling);
    # soffits boxing in services across the hallways now and then and over the hero hallway's end like the
    # reference's, grilles, smoke detectors and sprinklers (in SM_Trim, below)
    mb = MB(["Plaster", "VentSlot"])
    for x0_, x1_, y0_, y1_ in cell_strips(g, X, Y, (1, 2), PAD_SEAM):
        pts = [(x0_, y0_, H), (x1_, y0_, H), (x1_, y1_, H), (x0_, y1_, H)]
        mb.face(pts, (0, 0, -1), "Plaster", [(p[0], p[1]) for p in pts])
    soffits = []
    for a, b, c, d in HALLS:
        along_x = (b - a) >= (d - c)
        lo, hi = (a, b) if along_x else (c, d)
        t = lo + 9.0                           # (7.5 hung one right over the hero camera)
        while t < hi - 3.0:
            r = (t, t + 0.6, c, d) if along_x else (a, b, t, t + 0.6)
            clear = not any(overlaps(r, h_, 0.3) for h_ in HALLS if h_ != (a, b, c, d))
            far_from_pager = math.hypot((r[0] + r[1]) / 2 - PAGER_AT[0], (r[2] + r[3]) / 2 - PAGER_AT[1]) > 3.0
            if clear and far_from_pager:
                soffits.append((r[0], r[1], r[2], r[3], H - 0.35, H + 0.02))
            t += 9.6
    e = HALLS[0][1]                              # the hero hallway's end: soffits in both top corners
    soffits += [(e - 1.5, e + 0.02, -1.22, -0.75, H - 0.5, H + 0.02), (e - 1.5, e + 0.02, 0.75, 1.22, H - 0.5, H + 0.02)]
    covered = lambda p: any(sf[0] - 0.4 < p[0] < sf[1] + 0.4 and sf[2] - 0.4 < p[1] < sf[3] + 0.4  # noqa: E731
                            for sf in soffits)
    dome_lights = [p for p in dome_lights if not covered(p)]
    dome_lights += [(round(sh[0] + SHAFT_WT + 0.45, 3), round((sh[2] + sh[3]) / 2, 3)) for sh in SHAFTS]  # over each landing
    hatches = []
    for k, (a, b, c, d) in enumerate(HALLS):    # an access hatch now and then: its seams, a little sunk
        along_x = (b - a) >= (d - c)
        t = (a if along_x else c) + 5.4 + 1.7 * k
        while t < (b if along_x else d) - 2.0:
            cx_, cy_ = (t, (c + d) / 2 + 0.55) if along_x else ((a + b) / 2 + 0.55, t)
            if not covered((cx_, cy_)) and all(math.hypot(cx_ - q[0], cy_ - q[1]) > 0.9 for q in dome_lights):
                hatches.append((cx_, cy_))
                for (u0, u1, v0, v1) in ((-0.3, 0.3, -0.3, -0.297), (-0.3, 0.3, 0.297, 0.3),
                                         (-0.3, -0.297, -0.3, 0.3), (0.297, 0.3, -0.3, 0.3)):
                    mb.face([(cx_ + u0, cy_ + v0, H - 0.0005), (cx_ + u1, cy_ + v0, H - 0.0005),
                             (cx_ + u1, cy_ + v1, H - 0.0005), (cx_ + u0, cy_ + v1, H - 0.0005)], (0, 0, -1),
                            "VentSlot", [(0, 0)] * 4)
            t += 14.4
    obs.append(mb.build("SM_Ceiling"))

    # ---- one dome light: a shallow opal dome in a turned metal ring, origin on the ceiling plane
    mb = MB(["DomeRim", "DomeLens"])
    mb.revolve((0, 0, 0), (0, 0, 1), [(0.178, 0.0), (0.178, -0.005), (0.176, -0.009), (0.17, -0.013), (0.158, -0.015),
                                      (0.152, -0.015)], "DomeRim", seg=64)
    mb.revolve((0, 0, -0.013), (0, 0, 1), [(0.153, 0.0), (0.151, -0.012), (0.144, -0.03), (0.128, -0.048),
                                           (0.1, -0.063), (0.065, -0.074), (0.03, -0.08), (0.0, -0.082)],
               "DomeLens", seg=64)
    obs.append(mb.smooth_build("SM_Dome"))

    mb = MB(["TrofferFrame", "TrofferLens"])     # local: centre of the face, z up from the ceiling plane
    fx, fy, rim = 0.3 - 0.012, 0.6 - 0.012, 0.022         # inside the T-bar flanges (24 mm)
    for bx in ((-fx, -fx + rim, -fy, fy), (fx - rim, fx, -fy, fy), (-fx, fx, -fy, -fy + rim), (-fx, fx, fy - rim, fy)):
        mb.box(*bx, 0.004, 0.03, "TrofferFrame", flat_uv, skip=("top",))
    mb.face([(-fx + rim, -fy + rim, 0.02), (fx - rim, -fy + rim, 0.02), (fx - rim, fy - rim, 0.02),
             (-fx + rim, fy - rim, 0.02)], (0, 0, -1), "TrofferLens", [(0, 0), (1, 0), (1, 1), (0, 1)])
    obs.append(mb.build("SM_Troffer"))

    # ---- the hallways' fittings. SM_Trim (smooth-shaded, every edge rounded): rails and skirting as extruded
    # profiles with moulded returns, doors (bevelled leaves in rounded frames, hinges, closers, levers on roses,
    # beaded vision panels, screwed kick plates), exit doors and their signs, the hydrant cabinet, corner guards,
    # switches, outlets, sanitiser dispensers, pull stations, sconces, prints' frames, hanging wayfinding signs,
    # soffits, grilles, detectors, sprinklers. SM_Details (flat): text, glass, prints, floor marks, arrows.
    trim = MB(["Rail", "Skirting", "Door", "DoorFrame", "KickPlate", "Handle", "Closer", "Plaque", "ExitDoor",
               "SignGreen", "SignRed", "SignBlue", "Cabinet", "CabinetGlass", "Hose", "Extinguisher", "Sconce",
               "PictureFrame", "Plaster", "Vent", "VentSlot", "Detector", "Chrome", "Outlet", "OutletSlot",
               "Sanitizer", "SanitizerGrey", "DoorGlass", "SteelDoor", "SteelFrame", "SignBlack", "SignYellow",
               "Panel", "Pipe"])
    flat = MB(["DoorGlass", "SignText", "SignTextFlat", "PlaqueText", "Artwork", "FloorMark", "SignRed",
               "OutletSlot", "VisionGlass", "RoomDark", "SignYellow", "SignBlack"])
    rngd = random.Random(SEED + 20)

    def bbox(run, t0, t1, o0, o1, z0, z1, r, mat, segs=3):
        trim.bevel_box(*place(run, min(t0, t1), max(t0, t1), o0, o1, z0, z1), r, mat, segs)

    def knob(run, t, z, profile, mat, seg=24):
        """a turned part standing out of the wall (a rose, a button): profile [(r, o)] outward from the face"""
        trim.revolve(at_t(run, t, 0.0, z), facing(run), profile, mat, seg=seg, outward=1)

    def extrude(run, prof, t0, t1, mat, caps=("return", "return")):
        """a profile [(o, z)] (from the wall at the bottom, round the front, back to the wall at the top) run along
        the wall from t0 to t1; each end either returns into the wall (a moulded quarter turn) or is cut flat"""
        f, td = np.array(facing(run), float), np.array(tdir(run), float)
        for (oa, za), (ob, zb) in zip(prof, prof[1:]):
            hn = (zb - za, -(ob - oa))                   # outward in the profile's plane
            hint = tuple(f * hn[0] + np.array((0, 0, hn[1])))
            q = [at_t(run, t0, oa, za), at_t(run, t1, oa, za), at_t(run, t1, ob, zb), at_t(run, t0, ob, zb)]
            trim.face(q, hint, mat, [(0, 0)] * 4)
        for te, sg, cap in ((t0, -1, caps[0]), (t1, 1, caps[1])):
            if cap == "flat":
                trim.face([at_t(run, te, o_, z_) for o_, z_ in prof], tuple(td * sg), mat, [(0, 0)] * len(prof))
                continue
            steps = 8
            ring = lambda k: [at_t(run, te + sg * o_ * math.sin(math.pi / 2 * k / steps),  # noqa: E731
                                   o_ * math.cos(math.pi / 2 * k / steps), z_) for o_, z_ in prof]
            for k in range(steps):
                ra, rb = ring(k), ring(k + 1)
                th = math.pi / 2 * (k + 0.5) / steps
                for m in range(len(prof) - 1):
                    (oa, za), (ob, zb) = prof[m], prof[m + 1]
                    hn = (zb - za, -(ob - oa))
                    hint = tuple((f * math.cos(th) + td * sg * math.sin(th)) * hn[0] + np.array((0, 0, hn[1])))
                    trim.face([ra[m], rb[m], rb[m + 1], ra[m + 1]], hint, mat, [(0, 0)] * 4)

    z0r = RAIL_Z[0]
    RAIL = [(0.0, z0r), (0.03, z0r), (0.044, z0r + 0.006), (0.052, z0r + 0.022), (0.056, z0r + 0.05),
            (0.056, z0r + 0.064), (0.051, z0r + 0.066), (0.051, z0r + 0.084), (0.056, z0r + 0.086),
            (0.056, z0r + 0.1), (0.052, z0r + 0.128), (0.044, z0r + 0.144), (0.03, z0r + 0.15), (0.0, z0r + 0.15)]
    SKIRT = [(0.0, 0.0), (0.012, 0.0), (0.012, 0.086), (0.0105, 0.095), (0.006, 0.1), (0.0, 0.1)]

    # ---- instanced props (2026-12-08, the level 4 x bigger: baked into SM_Trim, the fittings that repeat hundreds
    # of times made millions of faces and took the build past 17 GB). Each kind is built once, in its own frame, as
    # SM_Prop_<kind> (fixtures.glb); layout.json's props say where each goes and the game instances them. A prop's
    # frame: x along the wall, left to right as you face it (a door's: hinge to latch), y out of the wall's face, z up;
    # the origin on the face at floor level (the basement's floor for its props). The builders draw into trim / flat
    # at run, t like the rest; they're run once on PR, a wall at y = 0 facing +y (t along +x), at t = 0
    PR = ("y", 0.0, -50.0, 50.0, 1)
    props, PROPS = [], {}                       # placements (kind, origin, x_axis, y_axis); kind -> its builder

    def prop():
        def reg(fn):                            # fn(run, t, z): draws the kind at t along run, on a floor at z
            PROPS[fn.__name__] = fn
            return fn
        return reg

    def put(kind, run, t, z=0.0):               # on a wall, its origin at t along it
        f = facing(run)
        props.append((kind, at_t(run, t, 0.0, z), (float(f[1]), float(-f[0]), 0.0), tuple(float(v) for v in f)))

    def put_at(kind, origin, rot=0):            # on the ceiling or a corner: turned rot quarter turns about z
        c, s = [(1, 0), (0, 1), (-1, 0), (0, -1)][rot % 4]
        props.append((kind, origin, (float(c), float(s), 0.0), (float(-s), float(c), 0.0)))

    @prop()
    def RoomFrame(run, t, z):                   # a patient room's door frame (its leaf: SM_PatientLeaf); t its hinge
        door(run, t, t + DOOR_W, "Door", exit_=True)

    @prop()
    def PlaqueSwitch(run, t, z):                # a room's number plate (the number itself: SM_Details) and the
        bbox(run, t - 0.1, t + 0.1, 0.0, 0.009, 1.5, 1.6, 0.003, "Plaque", segs=2)      # light switch under it
        bbox(run, t - 0.04, t + 0.035, 0.0, 0.007, 1.1, 1.215, 0.003, "Outlet", segs=2)
        bbox(run, t - 0.018, t + 0.013, 0.007, 0.013, 1.13, 1.185, 0.002, "Outlet", segs=2)

    @prop()
    def Outlet(run, t, z):
        bbox(run, t - 0.0375, t + 0.0375, 0.0, 0.007, 0.3, 0.415, 0.003, "Outlet", segs=2)
        for zz in (0.33, 0.37):
            for dt in (-0.0115, 0.0115):
                flat.face([at_t(run, t + dt - 0.002, 0.0072, zz), at_t(run, t + dt + 0.002, 0.0072, zz),
                           at_t(run, t + dt + 0.002, 0.0072, zz + 0.012), at_t(run, t + dt - 0.002, 0.0072, zz + 0.012)],
                          facing(run), "OutletSlot", [(0, 0)] * 4)

    @prop()
    def Sanitizer(run, t, z):                   # a hand sanitiser dispenser
        bbox(run, t - 0.06, t + 0.06, 0.0, 0.1, 1.15, 1.42, 0.015, "Sanitizer")
        bbox(run, t - 0.04, t + 0.04, 0.09, 0.105, 1.17, 1.24, 0.006, "SanitizerGrey", segs=2)
        bbox(run, t - 0.025, t + 0.025, 0.099, 0.102, 1.3, 1.38, 0.002, "DoorGlass", segs=2)

    @prop()
    def Sconce(run, t, z):
        bbox(run, t - 0.05, t + 0.05, 0.0, 0.07, 2.12, 2.26, 0.01, "Sconce")

    def print_(k):                              # a print in its frame: one of T_Prints_C's three
        def fn(run, t, z):
            for t0, t1, z0_, z1_ in ((t - 0.27, t - 0.23, 1.3, 2.0), (t + 0.23, t + 0.27, 1.3, 2.0),
                                     (t - 0.27, t + 0.27, 1.3, 1.34), (t - 0.27, t + 0.27, 1.96, 2.0)):
                bbox(run, t0, t1, 0.0, 0.03, z0_, z1_, 0.005, "PictureFrame")
            q = [at_t(run, t - 0.23, 0.02, 1.34), at_t(run, t + 0.23, 0.02, 1.34),
                 at_t(run, t + 0.23, 0.02, 1.96), at_t(run, t - 0.23, 0.02, 1.96)]
            flat.face(q, facing(run), "Artwork", [(k / 3, 0), ((k + 1) / 3, 0), ((k + 1) / 3, 1), (k / 3, 1)])
        fn.__name__ = "Print%d" % k
        return prop()(fn)
    for k_ in range(3):
        print_(k_)

    @prop()
    def Grille(run, t, z):                      # a linear return-air grille across a hallway along x: frame, blades
        hx, hy = 0.085, 0.31
        trim.bevel_box(t - hx, t + hx, -hy, hy, H - 0.014, H + 0.002, 0.004, "Vent")
        ix, iy = hx - 0.018, hy - 0.018
        trim.bevel_box(t - ix, t + ix, -iy, iy, H - 0.016, H - 0.013, 0.0, "VentSlot")
        for bl in range(9):
            o = -iy + (bl + 0.5) * 2 * iy / 9
            trim.bevel_box(t - ix, t + ix, o - 0.004, o + 0.004, H - 0.03, H - 0.012, 0.0015, "Vent", segs=2)

    @prop()
    def Detector(run, t, z):                    # a smoke detector, its LED
        trim.revolve((t, 0.0, H), (0, 0, 1), [(0.066, 0.0), (0.066, -0.02), (0.063, -0.027), (0.052, -0.035),
                                              (0.03, -0.041), (0.0, -0.043)], "Detector", seg=32)
        trim.bevel_box(t + 0.03, t + 0.036, -0.003, 0.003, H - 0.036, H - 0.033, 0.0008, "SignRed", segs=1)

    @prop()
    def Sprinkler(run, t, z):
        trim.revolve((t, 0.0, H), (0, 0, 1), [(0.032, 0.0), (0.032, -0.003), (0.014, -0.008), (0.007, -0.01),
                                              (0.007, -0.03), (0.016, -0.033), (0.016, -0.036), (0.0, -0.037)],
                     "Chrome", seg=20)

    @prop()
    def CornerGuard(run, t, z):                 # stainless, on an outside corner: legs along +y and +x from it
        trim.bevel_box(t - 0.003, t, 0.0, 0.05, 0.11, 1.5, 0.0012, "KickPlate", segs=2)
        trim.bevel_box(t, t + 0.05, -0.003, 0.0, 0.11, 1.5, 0.0012, "KickPlate", segs=2)

    def door(run, d0, d1, leaf_mat, exit_=False, leaf_only=False):
        """a door in a wall run: frame, leaf, hinges, closer, lever or pull, vision panel, kick plate. An exit door
        is its frame only (its leaf is SM_ExitLeaf, it swings); so is a patient room's in the hallways now: its leaf
        is SM_PatientLeaf, instanced (leaf_only builds that, in its own frame)"""
        axis, at, a, b, n = run
        fwd = (n == -1) == (axis == "x")          # t runs left to right as you face it
        hinge_t, latch_t = (d0, d1) if fwd else (d1, d0)
        sgn = 1 if latch_t > hinge_t else -1      # from the hinge toward the latch
        top = DOOR_H
        if not leaf_only:
            for t0, t1, z0_, z1_ in ((d0 - 0.065, d0 + 0.005, 0.0, top + 0.065), (d1 - 0.005, d1 + 0.065, 0.0, top + 0.065),
                                     (d0 - 0.065, d1 + 0.065, top - 0.005, top + 0.065)):
                bbox(run, t0, t1, 0.0, 0.03, z0_, z1_, 0.006, "DoorFrame")
        la, lb, za, zb = d0 + 0.004, d1 - 0.004, 0.008, top - 0.004
        if exit_:
            return
        # dark behind the leaf, filling the wall's opening (where the break room can be): nothing shows round it
        flat.face([at_t(run, d0, -0.01, 0.0), at_t(run, d1, -0.01, 0.0), at_t(run, d1, -0.01, top + 0.005),
                   at_t(run, d0, -0.01, top + 0.005)], facing(run), "RoomDark", [(0, 0)] * 4)
        vc = latch_t - sgn * 0.25                 # the leaf round its vision panel's opening, on the latch side
        v0, v1 = vc - 0.085, vc + 0.085           # (user, 2026-10-25: closer to the handle)
        for t0, t1, z0_, z1_ in ((la, v0, za, zb), (v1, lb, za, zb), (v0, v1, za, 1.2), (v0, v1, 1.8, zb)):
            bbox(run, t0, t1, 0.0, 0.024, z0_, z1_, 0.003, leaf_mat)
        for zh in (0.25, 1.05, 1.9):              # hinges: knuckles in the joint on the hinge side
            trim.tube(at_t(run, hinge_t - 0.002 * sgn, 0.03, zh - 0.05), at_t(run, hinge_t - 0.002 * sgn, 0.03, zh + 0.05),
                      0.007, "Handle", seg=12)
        # the closer up on the hinge side, its arm across to the frame's head
        c0 = hinge_t + sgn * 0.08
        bbox(run, c0, c0 + sgn * 0.27, 0.024, 0.075, top - 0.11, top - 0.05, 0.008, "Closer")
        trim.tube(at_t(run, c0 + sgn * 0.25, 0.06, top - 0.06), at_t(run, c0 + sgn * 0.45, 0.04, top + 0.03), 0.007,
                  "Closer", seg=10)
        trim.tube(at_t(run, c0 + sgn * 0.45, 0.04, top + 0.03), at_t(run, c0 + sgn * 0.02, 0.035, top + 0.035), 0.007,
                  "Closer", seg=10)
        ht = latch_t - sgn * 0.075
        if exit_:                                 # a pull handle: two posts and a bar
            for zz in (0.9, 1.2):
                trim.tube(at_t(run, ht, 0.024, zz), at_t(run, ht, 0.075, zz), 0.011, "Handle", seg=14)
            trim.tube(at_t(run, ht, 0.075, 0.87), at_t(run, ht, 0.075, 1.23), 0.013, "Handle", seg=16)
        else:                                     # a lever on a rose, a lock's escutcheon under it
            knob(run, ht, 1.02, [(0.027, 0.024), (0.027, 0.03), (0.024, 0.034), (0.012, 0.036)], "Handle")
            trim.tube(at_t(run, ht, 0.034, 1.02), at_t(run, ht, 0.07, 1.02), 0.0095, "Handle", seg=14)
            trim.tube(at_t(run, ht, 0.07, 1.02), at_t(run, ht - sgn * 0.13, 0.07, 1.02), 0.0095, "Handle", seg=14)
            trim.revolve(at_t(run, ht - sgn * 0.13, 0.07, 1.02), tuple(-sgn * np.array(tdir(run))),
                         [(0.0095, 0.0), (0.0085, 0.004), (0.005, 0.008), (0.0, 0.009)], "Handle", seg=14, outward=1)
            knob(run, ht, 0.92, [(0.02, 0.024), (0.02, 0.029), (0.016, 0.031)], "Handle")
            flat.face([at_t(run, ht - 0.003, 0.0315, 0.912), at_t(run, ht + 0.003, 0.0315, 0.912),
                       at_t(run, ht + 0.003, 0.0315, 0.93), at_t(run, ht - 0.003, 0.0315, 0.93)], facing(run),
                      "OutletSlot", [(0, 0)] * 4)
            # the vision panel (user: it had no glass): a bead round it, wired glass set in the opening, the dark
            # room behind (UVs 0-1 across the pane for the wire mesh)
            for t0, t1, z0_, z1_ in ((v0 - 0.02, v0, 1.18, 1.82), (v1, v1 + 0.02, 1.18, 1.82),
                                     (v0 - 0.02, v1 + 0.02, 1.18, 1.2), (v0 - 0.02, v1 + 0.02, 1.8, 1.82)):
                bbox(run, t0, t1, 0.024, 0.032, z0_, z1_, 0.003, "DoorFrame", segs=2)
            u0, u1 = (0, 1) if fwd else (1, 0)
            flat.face([at_t(run, v0, 0.013, 1.2), at_t(run, v1, 0.013, 1.2), at_t(run, v1, 0.013, 1.8),
                       at_t(run, v0, 0.013, 1.8)], facing(run), "VisionGlass", [(u0, 0), (u1, 0), (u1, 1), (u0, 1)])
            flat.face([at_t(run, v0, 0.002, 1.2), at_t(run, v1, 0.002, 1.2), at_t(run, v1, 0.002, 1.8),
                       at_t(run, v0, 0.002, 1.8)], facing(run), "RoomDark", [(0, 0)] * 4)
        k0, k1 = d0 + 0.04, d1 - 0.04             # the kick plate and its screws
        bbox(run, k0, k1, 0.024, 0.0265, 0.03, 0.28, 0.0015, "KickPlate", segs=2)
        for tt in (k0 + 0.02, k1 - 0.02):
            for zz in (0.05, 0.26):
                knob(run, tt, zz, [(0.004, 0.0265), (0.0035, 0.028), (0.0, 0.0288)], "Handle", seg=10)

    hero_end = next(r for r in runs if r[0] == "x" and abs(r[1] - HALLS[0][1]) < 1e-3 and r[4] == -1 and
                    r[2] < 0.0 < r[3])
    for run in runs:
        axis, at, a, b, n = run
        L = b - a
        fwd = (n == -1) == (axis == "x")
        spans = []                              # (t0, t1) kept clear of rails and skirting
        nu = np.array(facing(run), float)
        right = np.cross((0, 0, 1), -nu)
        if id(run) in door_runs:                # a stairwell's exit door (one of the two), its sign
            d0, d1 = door_runs[id(run)]["d0"], door_runs[id(run)]["d1"]
            spans.append((d0 - 0.08, d1 + 0.08))
            door(run, d0, d1, "ExitDoor", exit_=True)
            cx_ = (d0 + d1) / 2                 # the lit sign over it
            bbox(run, cx_ - 0.3, cx_ + 0.3, 0.0, 0.045, 2.22, 2.44, 0.008, "SignGreen")
            text_raw(flat, "EMERGENCY\nEXIT", 0.06, at_t(run, cx_ + 0.07 * (1 if fwd else -1), 0.045, 2.33), facing(run),
                     "SignText")
            ax_ = np.array(at_t(run, cx_ - 0.21 * (1 if fwd else -1), 0.0455, 2.33))
            arrow = [(-0.025, 0.04), (0.025, 0.04), (0.025, -0.005), (0.045, -0.005), (0.0, -0.05),
                     (-0.045, -0.005), (-0.025, -0.005)]
            flat.face([tuple(ax_ + right * u + np.array((0, 0, v))) for u, v in arrow], facing(run), "SignText",
                      [(0, 0)] * 7)
            if run is hero_end:                 # the hydrant cabinet, its red sign, the keep-clear mark on the floor
                h0 = d1 + 0.12 if fwd else d0 - 0.12 - 0.95
                h1 = h0 + 0.95
                def ring(t0, t1, z0_, z1_, o0, o1, w, mat, r=0.004):
                    for ta, tb, za, zb in ((t0, t0 + w, z0_, z1_), (t1 - w, t1, z0_, z1_), (t0 + w, t1 - w, z0_, z0_ + w),
                                           (t0 + w, t1 - w, z1_ - w, z1_)):
                        bbox(run, ta, tb, o0, o1, za, zb, r, mat, segs=2)
                bbox(run, h0, h1, 0.0, 0.02, 0.38, 1.22, 0.004, "Cabinet", segs=2)      # its back
                ring(h0, h1, 0.38, 1.22, 0.0, 0.14, 0.035, "Cabinet", r=0.01)            # its sides
                c_ = h0 + 0.28 if fwd else h1 - 0.28   # the extinguishers' column, on the door's side
                ca, cb = sorted((h0 + 0.035 if fwd else h1 - 0.035, c_))
                ha, hb = sorted((cb + 0.02, h1 - 0.035) if fwd else (h0 + 0.035, ca - 0.02))
                da, db = sorted((cb, ha) if fwd else (hb, ca))
                bbox(run, da, db, 0.0, 0.14, 0.415, 1.185, 0.003, "Cabinet", segs=2)     # the divider
                bbox(run, ca, cb, 0.0, 0.14, 0.795, 0.815, 0.003, "Cabinet", segs=2)
                for z0_, z1_ in ((0.415, 0.795), (0.815, 1.185)):        # open niches, a bead round each
                    ring(ca, cb, z0_, z1_, 0.12, 0.143, 0.014, "Cabinet", r=0.003)
                    et = (ca + cb) / 2          # an extinguisher in it: body, shoulder, valve, hose
                    trim.revolve(at_t(run, et, 0.07, z1_ - 0.05), (0, 0, 1),
                                 [(0.0, 0.0), (0.012, 0.0), (0.012, -0.02), (0.035, -0.035), (0.045, -0.05),
                                  (0.045, -(z1_ - z0_) + 0.07), (0.04, -(z1_ - z0_) + 0.055), (0.0, -(z1_ - z0_) + 0.05)],
                                 "Extinguisher", seg=24)
                    trim.tube(at_t(run, et, 0.07, z1_ - 0.05), at_t(run, et + 0.05, 0.075, z1_ - 0.04), 0.006,
                              "Handle", seg=10)
                    trim.tube(at_t(run, et + 0.02, 0.085, z1_ - 0.07), at_t(run, et + 0.032, 0.105, z0_ + 0.06), 0.007,
                              "OutletSlot", seg=10)
                bbox(run, ha, hb, 0.0, 0.14, 1.04, 1.185, 0.004, "Cabinet", segs=2)      # the alarm panel
                ring(ha, hb, 0.415, 1.025, 0.12, 0.14, 0.07, "Cabinet")                  # the hose's door
                ring(ha + 0.062, hb - 0.062, 0.477, 0.963, 0.12, 0.146, 0.01, "DoorFrame", r=0.003)
                hc = (ha + hb) / 2
                trim.revolve(at_t(run, hc, 0.025, 0.72), facing(run),                           # the reel's coil
                             [(0.14 + 0.03 * math.cos(math.pi * k / 6), 0.03 + 0.03 * math.sin(math.pi * k / 6))
                              for k in range(-6, 7)], "Hose", seg=40, outward=1)
                knob(run, hc, 0.72, [(0.06, 0.02), (0.06, 0.08), (0.05, 0.09), (0.02, 0.095)], "SignRed")
                text_raw(flat, "HYDRANT", 0.035, at_t(run, hc, 0.14, 0.99), facing(run), "SignText")
                for bt in (ha + 0.06, ha + 0.16):        # the alarm's buttons, its bell
                    knob(run, bt, 1.11, [(0.026, 0.14), (0.026, 0.16), (0.02, 0.168), (0.0, 0.17)], "SignRed")
                knob(run, hb - 0.09, 1.11, [(0.045, 0.14), (0.045, 0.15), (0.03, 0.165), (0.0, 0.17)], "Chrome")
                tc = np.array(at_t(run, (ca + cb) / 2, 0.003, 1.55))     # the red triangle, point down
                flat.face([tuple(tc + right * u + np.array((0, 0, v))) for u, v in ((-0.1, 0.07), (0.1, 0.07),
                                                                                     (0.0, -0.1))],
                          facing(run), "SignRed", [(0, 0)] * 3)
                text_raw(flat, "ALAT PEMADAM API", 0.011, at_t(run, (ca + cb) / 2, 0.003, 1.6), facing(run),
                         "SignTextFlat", thick=0.0005)
                for fx0, fx1, fy0, fy1 in ((0.02, 0.3, h0, h0 + 0.04), (0.02, 0.3, h1 - 0.04, h1),
                                           (0.26, 0.3, h0, h1), (0.02, 0.06, h0, h1)):
                    flat.box(*place(run, fy0, fy1, fx0, fx1, 0.0, 0.0015), "FloorMark", flat_uv, skip=("bottom",))
                spans.append((h0 - 0.05, h1 + 0.05))
            else:                               # a fire alarm's pull station beside the door
                pt = d1 + 0.2 if fwd else d0 - 0.33
                bbox(run, pt, pt + 0.13, 0.0, 0.05, 1.25, 1.39, 0.008, "SignRed")
                bbox(run, pt + 0.035, pt + 0.095, 0.05, 0.06, 1.29, 1.33, 0.003, "Sanitizer", segs=2)
                text_raw(flat, "FIRE", 0.022, at_t(run, pt + 0.065, 0.05, 1.36), facing(run), "SignTextFlat")
                spans.append((pt - 0.02, pt + 0.15))
        else:                                   # patient rooms' doors along it (planned above: doors_on)
            for dd in doors_on.get(id(run), []):
                d0, d1 = dd["d0"], dd["d1"]
                spans.append((d0 - 0.08, d1 + 0.08))
                put("RoomFrame", run, d0 if fwd else d1)     # its frame (the leaf: SM_PatientLeaf)
                locked.append((at_t(run, (d0 + d1) / 2, 0.0, 0.0), facing(run), d1 - d0, "patient", dd["id"]))
                pt = d1 + 0.12 if fwd else d0 - 0.32     # beside the latch: the plaque, the light switch under it
                if dd["plaque"]:
                    put("PlaqueSwitch", run, pt + 0.1)
                    text_raw(flat, dd["number"], 0.04, at_t(run, pt + 0.1, 0.009, 1.55), facing(run), "PlaqueText",
                             thick=0.0, out=0.0008, res=4)   # flat letters a hair proud, H-501: 318 of them
                    spans.append((pt, pt + 0.2))
                op = d0 - 0.45 if fwd else d1 + 0.33     # an outlet low on the hinge side
                if a + 0.2 < op < b - 0.3:
                    put("Outlet", run, op + 0.0375)
                if rngd.random() < 0.45:        # a hand sanitiser dispenser by the door
                    sp = d0 - 0.4 if fwd else d1 + 0.28
                    if a + 0.2 < sp < b - 0.3:
                        put("Sanitizer", run, sp + 0.06)
                        spans.append((sp, sp + 0.12))
        if L >= 6.0 and rngd.random() < 0.45:  # a print, where nothing else is (nor the directory board)
            pc = a + L * rngd.uniform(0.3, 0.7)
            if all(not (s0 - 0.5 < pc < s1 + 0.5) for s0, s1 in spans) and not (
                    run is board_run and board_span[0] - 0.5 < pc < board_span[1] + 0.5):
                put("Print%d" % rngd.randrange(3), run, pc)
                spans.append((pc - 0.3, pc + 0.3))
        if L >= 3.0:                            # sconces high on the walls
            t = a + 1.8
            while t < b - 1.0:
                if all(not (s0 - 0.2 < t < s1 + 0.2) for s0, s1 in spans):
                    put("Sconce", run, t)
                t += 7.2

        def free(lo, hi, pad):
            segs, cur = [], lo
            for s0, s1 in sorted(spans):
                if s0 - pad > cur:
                    segs.append((cur, s0 - pad))
                cur = max(cur, s1 + pad)
            if cur < hi:
                segs.append((cur, hi))
            return [sg for sg in segs if sg[1] - sg[0] > 0.25]
        for t0, t1 in free(a + 0.12, b - 0.12, 0.05):     # the crash rail, its ends turned back into the wall
            extrude(run, RAIL, t0 + 0.056, t1 - 0.056, "Rail")
        for t0, t1 in free(a, b, 0.0):
            extrude(run, SKIRT, t0, t1, "Skirting", caps=("flat", "flat"))


    def b_door(run, dd):
        """a basement door (user, 2026-12-08: a different design from upstairs): its frame (UtilityFrame; the leaf is
        SM_UtilityLeaf, instanced at every room_doors one, or the break room's, swinging), its number on a black plate on
        the wall by the latch (B-417: not on the leaf, which can swing; it was stencilled on the wall, dark on the
        concrete, and the user couldn't find it), a sign over it (SignPlate / SignPlateHazard and its label, fitted to
        the plate: the long ones ran off it)"""
        axis, at, a, b, n = run
        d0, d1, label = dd["d0"], dd["d1"], dd["label"]
        fwd = (n == -1) == (axis == "x")
        lc, top = (d0 + d1) / 2, BF + B_DOOR_H
        put("UtilityFrame", run, d0 if fwd else d1, BF)
        st = d1 + 0.26 if fwd else d0 - 0.26     # the number plate's middle, past the frame on the latch side
        put("NumberPlateB", run, st, BF)
        body, size = fit_text(dd["number"], 0.075, 0.26, 0.1, res=3)
        text_raw(flat, body, size, at_t(run, st, 0.012, BF + 1.5), facing(run), "SignTextFlat", thick=0.0,
                 out=0.0008, res=3)              # (light on black, like the sign over it: the walls are pale)
        hazard = label in ("ELECTRICAL", "BOILER ROOM", "OXYGEN", "BIOHAZARD")
        put("SignPlateHazard" if hazard else "SignPlate", run, lc, BF)
        body, size = fit_text(label, 0.075, 0.6, 0.125, res=3)
        text_raw(flat, body, size, at_t(run, lc, 0.012, top + 0.22), facing(run),
                 "SignBlack" if hazard else "SignTextFlat", thick=0.0, out=0.001, res=3)
        locked.append((at_t(run, lc, 0.0, BF), facing(run), d1 - d0, "utility", dd["id"]))

    @prop()
    def UtilityFrame(run, t, z):                # a basement door's square steel frame; t its hinge
        d0, d1 = t, t + B_DOOR_W
        top = z + B_DOOR_H
        for t0, t1, z0_, z1_ in ((d0 - 0.06, d0, z, top + 0.06), (d1, d1 + 0.06, z, top + 0.06),
                                 (d0 - 0.06, d1 + 0.06, top, top + 0.06)):
            bbox(run, t0, t1, 0.0, 0.038, z0_, z1_, 0.002, "SteelFrame", segs=1)

    def utility_leaf(run, t, z):
        """a hollow-metal steel leaf, painted, flush (no window), a louvred grille low in it, a heavy lever on a square
        rose, a deadbolt over it, three barrel hinges, a surface closer; t its hinge (SM_UtilityLeaf: built once, in
        the leaf's own frame, with a dark backing over the wall's opening)"""
        d0, d1 = t, t + B_DOOR_W
        hinge_t, latch_t = d0, d1
        sgn = 1
        top = z + B_DOOR_H
        flat.face([at_t(run, d0, -0.01, z), at_t(run, d1, -0.01, z), at_t(run, d1, -0.01, top + 0.005),
                   at_t(run, d0, -0.01, top + 0.005)], facing(run), "RoomDark", [(0, 0)] * 4)
        bbox(run, d0 + 0.004, d1 - 0.004, 0.0, 0.026, z + 0.012, top - 0.004, 0.002, "SteelDoor", segs=1)
        lc = (d0 + d1) / 2                        # the louvre: a frame, dark behind, eight blades tipped down
        bbox(run, lc - 0.24, lc + 0.24, 0.026, 0.031, z + 0.12, z + 0.44, 0.002, "SteelFrame", segs=1)
        bbox(run, lc - 0.215, lc + 0.215, 0.0305, 0.0315, z + 0.145, z + 0.415, 0.0, "VentSlot", segs=1)
        for k in range(8):
            zz = z + 0.16 + k * 0.032
            p0, p1 = at_t(run, lc - 0.212, 0.036, zz + 0.012), at_t(run, lc + 0.212, 0.036, zz + 0.012)
            trim.tube(p0, p1, 0.005, "SteelDoor", seg=6)
        for zh in (0.22, 1.05, 1.88):             # barrel hinges
            trim.tube(at_t(run, hinge_t - 0.004 * sgn, 0.032, z + zh - 0.065), at_t(run, hinge_t - 0.004 * sgn, 0.032, z + zh + 0.065),
                      0.009, "Handle", seg=12)
        c0 = hinge_t + sgn * 0.07                 # the closer, heavier than upstairs
        bbox(run, c0, c0 + sgn * 0.32, 0.026, 0.09, top - 0.13, top - 0.04, 0.006, "SteelFrame")
        trim.tube(at_t(run, c0 + sgn * 0.3, 0.07, top - 0.08), at_t(run, c0 + sgn * 0.5, 0.05, top + 0.03), 0.009,
                  "Handle", seg=10)
        ht = latch_t - sgn * 0.08                 # a square rose, a heavy lever, the deadbolt's thumb turn over it
        bbox(run, ht - 0.035, ht + 0.035, 0.026, 0.036, z + 0.93, z + 1.11, 0.004, "Handle", segs=2)
        trim.tube(at_t(run, ht, 0.036, z + 1.02), at_t(run, ht, 0.08, z + 1.02), 0.011, "Handle", seg=14)
        trim.tube(at_t(run, ht, 0.08, z + 1.02), at_t(run, ht - sgn * 0.15, 0.08, z + 1.0), 0.011, "Handle", seg=14)
        knob(run, ht, z + 1.32, [(0.03, 0.026), (0.03, 0.034), (0.026, 0.038), (0.0, 0.04)], "Handle")
        bbox(run, ht - 0.006, ht + 0.006, 0.038, 0.05, z + 1.29, z + 1.35, 0.003, "Handle", segs=1)

    def sign_plate(kind, mat):                  # the sign over a basement door (its label: SM_Details); t its middle
        def fn(run, t, z):
            top = z + B_DOOR_H
            bbox(run, t - 0.34, t + 0.34, 0.0, 0.012, top + 0.14, top + 0.3, 0.004, mat, segs=2)
        fn.__name__ = kind
        return prop()(fn)
    sign_plate("SignPlate", "SignBlack")
    sign_plate("SignPlateHazard", "SignYellow")

    @prop()
    def NumberPlateB(run, t, z):                # a basement door's number plate (the number: SM_Details); t its middle
        bbox(run, t - 0.15, t + 0.15, 0.0, 0.012, z + 1.43, z + 1.57, 0.003, "SignBlack", segs=2)

    @prop()
    def ElecPanel(run, t, z):                   # a grey electrical panel, its warning, its conduit up to the slab
        bbox(run, t - 0.25, t + 0.25, 0.0, 0.11, z + 1.15, z + 1.95, 0.006, "Panel")
        bbox(run, t - 0.22, t + 0.22, 0.11, 0.115, z + 1.2, z + 1.9, 0.002, "SteelFrame", segs=1)
        text_raw(flat, "DANGER\n480 V", 0.03, at_t(run, t, 0.116, z + 1.75), facing(run), "SignRed", thick=0.0005, res=3)
        trim.tube(at_t(run, t + 0.15, 0.04, z + 1.95), at_t(run, t + 0.15, 0.04, z + BC - BF), 0.016, "Pipe", seg=10)

    # the basement's hallways: their utility doors (planned with the patient rooms'), grey electrical panels with
    # their conduit up to the slab now and then
    rngq = random.Random(SEED + 31)
    for run in b_runs:
        axis, at, a, b, n = run
        L = b - a
        taken = []
        for dd in b_doors_on.get(id(run), []):
            b_door(run, dd)
            taken.append((dd["d0"] - 0.6, dd["d1"] + 0.6))     # (its number plate to 0.41 m past its latch)
        if L >= 4.0 and rngq.random() < 0.4:
            pc = a + L * rngq.uniform(0.25, 0.75)
            if all(not (s0 - 0.3 < pc < s1 + 0.3) for s0, s1 in taken):
                put("ElecPanel", run, pc, BF)

    # stainless corner guards on every outside corner
    nx_, ny_ = g.shape
    for i in range(1, nx_):
        for j in range(1, ny_):
            q = [g[i - 1, j - 1], g[i, j - 1], g[i - 1, j], g[i, j]]
            if sorted(q) != [0, 1, 1, 1]:
                continue
            k = q.index(0)
            sx, sy = (-1 if k in (0, 2) else 1), (-1 if k in (0, 1) else 1)   # the solid's side of the corner
            # CornerGuard is the (1, 1) corner; the others are it turned: (-1, 1) a quarter turn, (-1, -1) a half,
            # (1, -1) three quarters
            put_at("CornerGuard", (X(i), Y(j), 0.0), {(1, 1): 0, (-1, 1): 1, (-1, -1): 2, (1, -1): 3}[(sx, sy)])

    # hanging wayfinding signs: navy plates on rods, lettered both sides
    for (sx_, sy_, along_x, label) in ((21.3, 0.0, True, "WARD 4"), (3.6, 0.0, True, "RADIOLOGY"),
                                       (6.0, 11.4, False, "STAIRS"), (-1.2, -12.0, True, "WARD 2"),
                                       (27.6, -6.0, False, "ISOLATION")):
        hw = 0.45
        xa, xb, ya, yb = ((sx_ - 0.012, sx_ + 0.012, sy_ - hw, sy_ + hw) if along_x else
                          (sx_ - hw, sx_ + hw, sy_ - 0.012, sy_ + 0.012))
        trim.bevel_box(xa, xb, ya, yb, 2.3, 2.52, 0.006, "SignBlue")
        for o in (-0.32, 0.32):
            p_ = (sx_, sy_ + o) if along_x else (sx_ + o, sy_)
            trim.tube((p_[0], p_[1], 2.52), (p_[0], p_[1], H), 0.004, "Chrome", seg=8)
        for nn in ((1, 0, 0), (-1, 0, 0)) if along_x else ((0, 1, 0), (0, -1, 0)):
            body, size = fit_text(label, 0.075, 0.82, 0.17)
            text_raw(flat, body, size, (sx_ + nn[0] * 0.012, sy_ + nn[1] * 0.012, 2.41), nn, "SignTextFlat")

    # the ceiling's soffits (a plaster bead on their edges), grilles, smoke detectors (their LEDs), sprinklers
    for sf in soffits:
        trim.bevel_box(*sf, 0.01, "Plaster", segs=3)
    def in_hall(pt, margin):                    # in one hallway, at least margin from its ends and sides
        return any(a + margin <= pt[0] <= b - margin and c + margin <= pt[1] <= d - margin for a, b, c, d in HALLS)
    ceiling_at = []                             # the grilles and detectors placed: one per spot
    for k, (p, q) in enumerate(zip(dome_lights, dome_lights[1:])):
        if math.hypot(p[0] - q[0], p[1] - q[1]) > DOME_STEP + 0.1:
            continue
        m_ = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        # (two hallways' domes either side of a junction have the same midpoint: it had two grilles, crossed)
        if covered(m_) or not in_hall(m_, 0.3) or any(math.hypot(m_[0] - o[0], m_[1] - o[1]) < 1.5 for o in ceiling_at):
            continue
        ceiling_at.append(m_)
        along_x = abs(p[0] - q[0]) > abs(p[1] - q[1])
        if k % 2 == 0:                          # a linear return-air grille across the hallway
            put_at("Grille", (m_[0], m_[1], 0.0), 0 if along_x else 1)
        else:                                   # a smoke detector, off to one side, its LED
            off = 0.5
            put_at("Detector", (m_[0], m_[1] + off, 0.0) if along_x else (m_[0] + off, m_[1], 0.0))
    for p in dome_lights:                       # a sprinkler head 1.2 m along from each dome (or back, at an end)
        hall = next(((a, b, c, d) for a, b, c, d in HALLS if a <= p[0] <= b and c <= p[1] <= d), None)
        if hall is None:                        # (the landings' domes: none; it had used the last hallway's axis)
            continue
        along_x = (hall[1] - hall[0]) >= (hall[3] - hall[2])
        for s_ in (1.2, -1.2):
            sp_ = (p[0] + s_, p[1] + 0.35) if along_x else (p[0] + 0.35, p[1] + s_)
            if in_hall(sp_, 0.2):               # (past a hallway's end it had hung one outside the building)
                break
        else:
            continue
        if covered(sp_) or any(math.hypot(sp_[0] - h_[0], sp_[1] - h_[1]) < 0.5 for h_ in hatches):
            continue
        put_at("Sprinkler", (sp_[0], sp_[1], 0.0))
    obs.append(trim.smooth_build("SM_Trim"))
    obs.append(flat.build("SM_Details"))

    # ---- the props' meshes: each kind used, once, in its own frame (PR at t = 0, z = 0), as SM_Prop_<kind>
    prop_mats = list(dict.fromkeys(trim.mats + flat.mats))
    for kind in sorted({p[0] for p in props}):
        trim = flat = MB(prop_mats)
        PROPS[kind](PR, 0.0, 0.0)
        obs.append(trim.smooth_build("SM_Prop_" + kind))

    # ---- an exit door's leaf, on its own (Unreal hangs it on a physics hinge with a closer, so the player pushes
    # it open from either side): local x from the hinge to the latch, y out of its hallway face, z up; origin on the
    # hinge line, at the floor, mid-thickness
    mb = MB(["ExitDoor", "SignGreen", "KickPlate", "SignText"])     # the leaf: only flat things (its collision box)
    W, T2 = EXIT_W, 0.0225
    mb.bevel_box(0.004, W - 0.004, -T2, T2, 0.008, DOOR_H - 0.004, 0.004, "ExitDoor")
    ht = W - 0.075
    mb.bevel_box(ht - 0.07, ht + 0.03, -T2 - 0.003, -T2, 0.95, 1.3, 0.002, "KickPlate", segs=2)   # the push plate
    for sy in (1, -1):                          # kick plates both sides
        ya, yb = sorted((sy * T2, sy * (T2 + 0.0025)))
        mb.bevel_box(0.04, W - 0.04, ya, yb, 0.03, 0.28, 0.0015, "KickPlate", segs=2)
    mb.bevel_box(W / 2 - 0.13, W / 2 + 0.13, T2, T2 + 0.004, 1.72, 1.82, 0.004, "SignGreen", segs=2)
    text_raw(mb, "EXIT", 0.04, (W / 2, T2 + 0.004, 1.77), (0, 1, 0), "SignText")
    obs.append(mb.smooth_build("SM_ExitLeaf"))
    mb = MB(["Handle"])                         # what rides on it without colliding: the pull handle, the knuckles
    for zz in (0.9, 1.2):
        mb.tube((ht, T2, zz), (ht, 0.075, zz), 0.011, "Handle", seg=14)
    mb.tube((ht, 0.075, 0.87), (ht, 0.075, 1.23), 0.013, "Handle", seg=16)
    for zh in (0.25, 1.05, 1.9):
        mb.tube((0.0, 0.0, zh - 0.05), (0.0, 0.0, zh + 0.05), 0.008, "Handle", seg=12)
    obs.append(mb.smooth_build("SM_ExitHandle"))
    hinges = []
    for sd in stair_doors:                      # where each leaf hangs: its hinge, its axes in Unreal's frame
        run = sd["run"]
        axis, at, a, b, n = run
        fwd = (n == -1) == (axis == "x")
        hinge_t, latch_t = (sd["d0"], sd["d1"]) if fwd else (sd["d1"], sd["d0"])
        td = np.array(tdir(run)) * (1 if latch_t > hinge_t else -1)
        hinges.append(dict(hinge=at_t(run, hinge_t, -T2, 0.0), x_axis=[float(v) for v in td],
                           y_axis=[float(v) for v in facing(run)], width=W))

    # ---- the break room's door: a patient room's leaf (beech, a wired-glass vision panel on the latch side, kick
    # plates) that swings, like the exit doors; a paper sign taped on its hallway side. Same local frame as
    # SM_ExitLeaf; its levers and hinges ride on it in SM_RoomHandle
    mb = MB(["Door", "DoorFrame", "KickPlate", "RoomGlass", "Paper", "PlaqueText"])
    W = DOOR_W
    vc = W - 0.25
    v0, v1 = vc - 0.085, vc + 0.085
    for xa, xb, za, zb in ((0.004, v0, 0.008, DOOR_H - 0.004), (v1, W - 0.004, 0.008, DOOR_H - 0.004),
                           (v0, v1, 0.008, 1.2), (v0, v1, 1.8, DOOR_H - 0.004)):
        mb.bevel_box(xa, xb, -T2, T2, za, zb, 0.003, "Door")
    for sy in (1, -1):
        for xa, xb, za, zb in ((v0 - 0.02, v0, 1.18, 1.82), (v1, v1 + 0.02, 1.18, 1.82), (v0 - 0.02, v1 + 0.02, 1.18, 1.2),
                               (v0 - 0.02, v1 + 0.02, 1.8, 1.82)):
            ya_, yb_ = sorted((sy * T2, sy * (T2 + 0.008)))
            mb.bevel_box(xa, xb, ya_, yb_, za, zb, 0.002, "DoorFrame", segs=2)
        ya_, yb_ = sorted((sy * T2, sy * (T2 + 0.0025)))
        mb.bevel_box(0.04, W - 0.04, ya_, yb_, 0.03, 0.28, 0.0015, "KickPlate", segs=2)
    mb.face([(v0, 0.0, 1.2), (v1, 0.0, 1.2), (v1, 0.0, 1.8), (v0, 0.0, 1.8)], (0, 1, 0), "RoomGlass", [(0, 0)] * 4)
    mb.box(0.2, 0.56, T2, T2 + 0.0008, 1.38, 1.64, "Paper", flat_uv, skip=("y0",))      # the paper sign
    text_raw(mb, "EMS CREW\nONLY", 0.045, (0.38, T2 + 0.0008, 1.51), (0, 1, 0), "PlaqueText", thick=0.0005)
    obs.append(mb.smooth_build("SM_RoomLeaf"))
    mb = MB(["Handle"])
    ht = W - 0.075
    for sy in (1, -1):                          # a lever on a rose each side
        mb.revolve((ht, sy * T2, 1.02), (0, sy, 0), [(0.027, 0.0), (0.027, 0.006), (0.024, 0.01), (0.012, 0.012)],
                   "Handle", seg=24, outward=1)
        mb.tube((ht, sy * T2, 1.02), (ht, sy * (T2 + 0.045), 1.02), 0.0095, "Handle", seg=14)
        mb.tube((ht, sy * (T2 + 0.045), 1.02), (ht - 0.13, sy * (T2 + 0.045), 1.02), 0.0095, "Handle", seg=14)
    for zh in (0.25, 1.05, 1.9):
        mb.tube((0.0, 0.0, zh - 0.05), (0.0, 0.0, zh + 0.05), 0.008, "Handle", seg=12)
    obs.append(mb.smooth_build("SM_RoomHandle"))

    # ---- the break room's door when it's in the basement: a utility door's steel leaf that swings (SM_RoomLeaf's
    # frame): its louvre and a lever each side, the deadbolt's thumb turn, its hinges, the paper sign on its hallway
    # side
    mb = MB(["SteelDoor", "SteelFrame", "VentSlot", "Handle", "Paper", "PlaqueText"])
    W = B_DOOR_W
    mb.bevel_box(0.004, W - 0.004, -T2, T2, 0.012, B_DOOR_H - 0.004, 0.003, "SteelDoor")
    lc, ht = W / 2, W - 0.08
    for sy in (1, -1):
        mb.bevel_box(lc - 0.24, lc + 0.24, *sorted((sy * T2, sy * (T2 + 0.005))), 0.12, 0.44, 0.002, "SteelFrame", segs=1)
        mb.bevel_box(lc - 0.215, lc + 0.215, *sorted((sy * (T2 + 0.0045), sy * (T2 + 0.0055))), 0.145, 0.415, 0.0,
                     "VentSlot", segs=1)
        for k in range(8):
            zz = 0.172 + k * 0.032
            mb.tube((lc - 0.212, sy * (T2 + 0.01), zz), (lc + 0.212, sy * (T2 + 0.01), zz), 0.005, "SteelDoor", seg=6)
        mb.bevel_box(ht - 0.035, ht + 0.035, *sorted((sy * T2, sy * (T2 + 0.01))), 0.93, 1.11, 0.004, "Handle", segs=2)
        mb.tube((ht, sy * (T2 + 0.01), 1.02), (ht, sy * (T2 + 0.054), 1.02), 0.011, "Handle", seg=14)
        mb.tube((ht, sy * (T2 + 0.054), 1.02), (ht - 0.15, sy * (T2 + 0.054), 1.0), 0.011, "Handle", seg=14)
    mb.revolve((ht, T2, 1.32), (0, 1, 0), [(0.03, 0.0), (0.03, 0.008), (0.026, 0.012), (0.0, 0.014)], "Handle", seg=24,
               outward=1)
    for zh in (0.22, 1.05, 1.88):
        mb.tube((0.0, 0.0, zh - 0.065), (0.0, 0.0, zh + 0.065), 0.009, "Handle", seg=12)
    mb.box(0.2, 0.56, T2, T2 + 0.0008, 1.38, 1.64, "Paper", flat_uv, skip=("y0",))      # the paper sign
    text_raw(mb, "EMS CREW\nONLY", 0.045, (0.38, T2 + 0.0008, 1.51), (0, 1, 0), "PlaqueText", thick=0.0005)
    obs.append(mb.smooth_build("SM_UtilityRoomLeaf"))

    # ---- the patient rooms' doors' leaf, one for all of them (the game instances it at each of room_doors, and hides
    # the break room's): the leaf round its vision panel, the glass and the dark behind it, hinges, the closer, the
    # lever, the kick plate, a dark backing over the wall's opening. Its frame: x from the hinge to the latch, y out of
    # the hallway's wall face, z up; origin on the face at the opening's hinge side, at the floor. (door() and its
    # helpers draw into trim / flat: pointed at the leaf's builder here, the hallways' are built already)
    trim = flat = MB(["Door", "DoorFrame", "KickPlate", "Handle", "Closer", "OutletSlot", "VisionGlass", "RoomDark"])
    door(("y", 0.0, 0.0, DOOR_W, 1), 0.0, DOOR_W, "Door", leaf_only=True)
    obs.append(trim.smooth_build("SM_PatientLeaf"))
    # the basement's utility doors' leaf, likewise (the game instances it at the basement's room_doors)
    trim = flat = MB(["SteelDoor", "SteelFrame", "VentSlot", "Handle", "RoomDark"])
    utility_leaf(("y", 0.0, 0.0, B_DOOR_W, 1), 0.0, 0.0)
    obs.append(trim.smooth_build("SM_UtilityLeaf"))

    # ---- the break room's shell, in its own frame (BR_ROOM; the game puts it behind one of the candidates each
    # run): warm walls, vinyl tile, the ceiling, the doorway's reveals through the 0.3 m wall and its threshold, its
    # frame on the room's side, skirting round the room
    x0, x1, y0, y1 = BR_ROOM
    e0, e1 = BR_DOOR
    trim = MB(["PaintWarm", "Paint", "VCT", "FloorTile", "Plaster", "Skirting", "DoorFrame"])
    walls = [("y", y0, x0, x1, 1), ("y", y1, x0, x1, -1), ("x", x0, y0, y1, 1), ("x", x1, y0, y1, -1)]
    for run in walls:
        axis, at, a, b, n = run
        segs = [(a, e0, 0.0, H), (e0, e1, DOOR_H + 0.005, H), (e1, b, 0.0, H)] if run is walls[0] else [(a, b, 0.0, H)]
        for t0, t1, z0_, z1_ in segs:
            pts = [at_t(run, t0, 0, z0_), at_t(run, t1, 0, z0_), at_t(run, t1, 0, z1_), at_t(run, t0, 0, z1_)]
            trim.face(pts, facing(run), "PaintWarm",
                      [(p[1 if axis == "x" else 0] / PAINT_M, p[2] / PAINT_M) for p in pts])
        for t0, t1 in ([(a, e0 - 0.07), (e1 + 0.07, b)] if run is walls[0] else [(a, b)]):
            extrude(run, SKIRT, t0, t1, "Skirting", caps=("flat", "flat"))
    door(walls[0], e0, e1, "Door", exit_=True)          # its frame on the room's side
    for xx, nx_ in ((e0, 1), (e1, -1)):                 # the reveals through the wall, the head
        trim.face([(xx, 0.0, 0.0), (xx, y0, 0.0), (xx, y0, DOOR_H + 0.005), (xx, 0.0, DOOR_H + 0.005)], (nx_, 0, 0),
                  "Paint", [(0, 0), (0.3, 0), (0.3, DOOR_H), (0, DOOR_H)])
    trim.face([(e0, 0.0, DOOR_H + 0.005), (e1, 0.0, DOOR_H + 0.005), (e1, y0, DOOR_H + 0.005),
               (e0, y0, DOOR_H + 0.005)], (0, 0, -1), "Paint", [(0, 0)] * 4)
    for (fa, fb, fc, fd), m_, s_ in (((x0, x1, y0, y1), "VCT", 1.2), ((e0, e1, 0.0, y0), "FloorTile", FLOOR_M)):
        pts = [(fa, fc, 0.0), (fb, fc, 0.0), (fb, fd, 0.0), (fa, fd, 0.0)]       # the floor, the threshold
        trim.face(pts, (0, 0, 1), m_, [(p[0] / s_, p[1] / s_) for p in pts])
    pts = [(x0, y0, H), (x1, y0, H), (x1, y1, H), (x0, y1, H)]
    trim.face(pts, (0, 0, -1), "Plaster", [(p[0], p[1]) for p in pts])
    obs.append(trim.smooth_build("SM_BreakShell"))
    # its sign, over the door's number plaque on the hallway side (the plaque: 0.12-0.32 m past the latch)
    trim = MB(["Plaque", "PlaqueText"])
    hall = ("y", 0.0, x0, x1, -1)                        # the hallway's wall face, looking out of the room
    pc = -(DOOR_W / 2 + 0.22)
    bbox(hall, pc - 0.15, pc + 0.15, 0.0095, 0.013, 1.48, 1.62, 0.003, "Plaque", segs=2)
    text_raw(trim, "EMS\nBREAK ROOM", 0.034, at_t(hall, pc, 0.013, 1.55), facing(hall), "PlaqueText")
    obs.append(trim.smooth_build("SM_BreakSign"))
    # in the basement (behind a utility door): a plate over the door's label sign (that one: its middle, 0.68 m wide,
    # B_DOOR_H + 0.14-0.3 m up, 12 mm proud)
    trim = MB(["Plaque", "PlaqueText"])
    bbox(hall, -0.37, 0.37, 0.0125, 0.0195, B_DOOR_H + 0.12, B_DOOR_H + 0.32, 0.003, "Plaque", segs=2)
    body, size = fit_text("EMS BREAK ROOM", 0.06, 0.68, 0.16)
    text_raw(trim, body, size, at_t(hall, 0.0, 0.0195, B_DOOR_H + 0.22), facing(hall), "PlaqueText")
    obs.append(trim.smooth_build("SM_BreakSignB"))
    # its contents (break_room.py: the kitchenette, the snack machine, the table, the couch...)
    obs += break_room.build(BR_ROOM, BR_DOOR, H)

    # ---- the stairwell, down: a landing at Level 0, 20 tiled treads and risers with dark metal nosings
    mb = MB(["FloorTile", "Nosing"])
    flights = []
    for sh in SHAFTS:
        sx0, sx1, sy0, sy1 = sh
        w0, w1 = sy0 + SW, sy1 - SW
        x_top = sx0 + SW + LANDING             # the first riser
        tops = [(sx0, x_top, 0.0)] + [(x_top + (k - 1) * RUN, x_top + k * RUN, -RISE * k) for k in range(1, RISERS)]
        for xa, xb, zt_ in tops:                # each block solid to the basement floor; its top and its riser show
            mb.box(xa, xb, w0, w1, BF, zt_, "FloorTile",
                   lambda p, n: (p[0] / FLOOR_M, (p[1] if abs(n[2]) > 0.5 else p[2]) / FLOOR_M),
                   skip=("bottom", "x0", "y0", "y1"))
            mb.box(xb - 0.04, xb + 0.005, w0, w1, zt_ - 0.012, zt_ + 0.004, "Nosing", flat_uv,
                   skip=("bottom", "y0", "y1"))
        flights.append((w0, w1, x_top, tops[-1][1]))     # (its inside, the first riser, the foot of the last)
    obs.append(mb.build("SM_Stairs"))

    # ---- the basement: its hallways' concrete floor (and the stairwells' feet), the slab's soffit over them, block
    # walls (painted two-tone in the game), the stairwells' walls below Level 0
    def block_uv(p, n):
        u = p[1] if abs(n[0]) > 0.5 else p[0]
        return (u / BLOCK_M, (p[2] - BF) / BLOCK_M)
    mb = MB(["ConcreteFloor", "ConcreteCeiling", "Block"])
    for x0_, x1_, y0_, y1_ in cell_strips(bg, BX, BY, (1, 2), PAD_SEAM):
        pts = [(x0_, y0_, BF), (x1_, y0_, BF), (x1_, y1_, BF), (x0_, y1_, BF)]
        mb.face(pts, (0, 0, 1), "ConcreteFloor", [metre_uv(p, (0, 0, 1)) for p in pts])
    for x0_, x1_, y0_, y1_ in cell_strips(bg, BX, BY, (1,), PAD_SEAM):
        pts = [(x0_, y0_, BC), (x1_, y0_, BC), (x1_, y1_, BC), (x0_, y1_, BC)]
        mb.face(pts, (0, 0, -1), "ConcreteCeiling", [metre_uv(p, (0, 0, 1)) for p in pts])
    for run in b_runs:                          # (the break room's candidates' doorways open)
        axis, at, a, b, n = run
        segs, cur = [], a
        for o0, o1 in sorted(openings.get(id(run), [])):
            segs += [(cur, o0, BF, BC), (o0, o1, BF + B_DOOR_H + 0.005, BC)]
            cur = o1
        segs.append((cur, b, BF, BC))
        for t0, t1, z0_, z1_ in segs:
            pts = [at_t(run, t0, 0, z0_), at_t(run, t1, 0, z0_), at_t(run, t1, 0, z1_), at_t(run, t0, 0, z1_)]
            mb.face(pts, facing(run), "Block", [block_uv(p, facing(run)) for p in pts])
    for w in shaft_walls:
        w = split(w, BF, 0.0)
        if w:
            mb.box(*w, "Block", block_uv, skip=("top", "bottom") if w[5] >= 0.0 else ("bottom",))
    obs.append(mb.build("SM_Basement"))

    # ---- pipes along every basement hallway under the slab, near one wall, hung on rods every 3 m (the runs along y
    # lower, where they cross the others)
    mb = MB(["Pipe"])
    radii = [0.09, 0.07, 0.11, 0.08, 0.1, 0.06]
    for k, (a, b, c, d) in enumerate(B_HALLS):
        r = radii[k % len(radii)]
        if (b - a) >= (d - c):
            y, zc_ = d - 0.45, BC - 0.2 - r
            mb.tube((a, y, zc_), (b, y, zc_), r, "Pipe", seg=18)
            mb.tube((a, y - 0.3, zc_ + r - 0.04), (b, y - 0.3, zc_ + r - 0.04), 0.04, "Pipe", seg=12)
            for xh in np.arange(a + 1.5, b, 3.0):
                mb.tube((xh, y, zc_ + r), (xh, y, BC), 0.008, "Pipe", seg=8)
        else:
            x, zc_ = a + 0.45, BC - 0.45 - r
            mb.tube((x, c, zc_), (x, d, zc_), r, "Pipe", seg=18)
            for yh in np.arange(c + 1.5, d, 3.0):
                mb.tube((x, yh, zc_ + r), (x, yh, BC), 0.008, "Pipe", seg=8)
    obs.append(mb.smooth_build("SM_Pipes"))

    # ---- one strip light: an enamelled housing, two bare 4 ft tubes under it, two chains (rods) up to the slab
    mb = MB(["StripHousing", "StripTube"])
    hl, hw, hh = 0.64, 0.08, 0.07
    mb.box(-hl, hl, -hw, hw, -hh, 0.0, "StripHousing", flat_uv, skip=())
    for yt in (-0.035, 0.035):
        mb.tube((-0.6, yt, -hh - 0.02), (0.6, yt, -hh - 0.02), 0.013, "StripTube", seg=12)
    for xc_ in (-0.5, 0.5):
        mb.tube((xc_, 0, 0.0), (xc_, 0, BC - STRIP_Z), 0.004, "StripHousing", seg=6)
    obs.append(mb.smooth_build("SM_Strip"))

    # ---- the pool wing: every open cell's floor (tiled; coping round the pools) and ceiling (tiled; holes for
    # the troffers); a vertical face wherever a cell meets a solid one, a higher floor or a lower ceiling (so the
    # basins' sides, the steps' risers, the doors' heads); outside, bare concrete where the block meets the basement
    holes = set()
    for fx_, fy_ in pool_lights:
        sl = wing.cells((fx_ - 0.3, fx_ + 0.3, fy_ - 0.6, fy_ + 0.6))
        holes |= {(i, j) for i in range(sl[0].start, sl[0].stop) for j in range(sl[1].start, sl[1].stop)}
    mb = MB(["Tile", "Block", "Coping", "PoolLamp", "Chrome", "DepthText"])
    W_ = wing
    flat = {}                                   # (z, normal z, material) -> {row j: [cells i]}: merged into strips
    for i in range(W_.nx):
        for j in range(W_.ny):
            if not W_.open[i, j]:
                continue
            fm = "Coping" if W_.coping[i, j] else "Tile"
            flat.setdefault((round(float(W_.floor[i, j]), 4), 1, fm), {}).setdefault(j, []).append(i)
            if (i, j) not in holes:
                flat.setdefault((round(float(W_.ceil[i, j]), 4), -1, "Tile"), {}).setdefault(j, []).append(i)
    for (z, nz, m), rows in flat.items():
        for j, cols in rows.items():
            cols.sort()
            k = 0
            while k < len(cols):
                e = k
                while e + 1 < len(cols) and cols[e + 1] == cols[e] + 1:
                    e += 1
                (xa, ya), (xb, yb) = W_.xy(cols[k], j), W_.xy(cols[e] + 1, j + 1)
                pts = [(xa, ya, z), (xb, ya, z), (xb, yb, z), (xa, yb, z)]
                mb.face(pts, (0, 0, nz), m, [tile_uv(p, (0, 0, 1)) for p in pts])
                k = e + 1
    vert = {}                                   # (axis, line, normal sign, z0, z1, material) -> [(a, b)] along it

    def edge(i, j, di, dj, z0, z1, m):          # the face on cell (i, j)'s side toward (di, dj), looking into it
        if z1 - z0 < 1e-4:
            return
        x, y = W_.xy(i, j)
        if di:
            key = ("x", round(x + (CS if di > 0 else 0), 4), -di, round(z0, 4), round(z1, 4), m)
            vert.setdefault(key, []).append((y, y + CS))
        else:
            key = ("y", round(y + (CS if dj > 0 else 0), 4), -dj, round(z0, 4), round(z1, 4), m)
            vert.setdefault(key, []).append((x, x + CS))
    for i in range(W_.nx):
        for j in range(W_.ny):
            if not W_.open[i, j]:
                continue
            f, c = float(W_.floor[i, j]), float(W_.ceil[i, j])
            for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ni, nj = i + di, j + dj
                if 0 <= ni < W_.nx and 0 <= nj < W_.ny:
                    if not W_.open[ni, nj]:
                        edge(i, j, di, dj, f, c, "Tile")
                        continue
                    fn, cn = float(W_.floor[ni, nj]), float(W_.ceil[ni, nj])
                    if fn > f:                  # a basin's side, a step's riser, the coping's lip
                        edge(i, j, di, dj, f, fn, "Coping" if f >= BF - 1e-6 else "Tile")
                    if cn < c:                  # over a doorway
                        edge(i, j, di, dj, cn, c, "Tile")
    for i in range(W_.nx):                      # outside: the block's north face, round the door
        j = W_.ny - 1
        x, _ = W_.xy(i, j)
        z0 = float(W_.ceil[i, j]) if W_.open[i, j] else BF
        vert.setdefault(("y", round(WING[3], 4), 1, round(z0, 4), round(BC + 0.02, 4), "Block"), []).append(
            (x, x + CS))
    for j in range(W_.ny):                      # and its west face
        _, y = W_.xy(0, j)
        z0 = float(W_.ceil[0, j]) if W_.open[0, j] else BF
        vert.setdefault(("x", round(WING[0], 4), -1, round(z0, 4), round(BC + 0.02, 4), "Block"), []).append(
            (y, y + CS))
    for (axis, line, sgn, z0, z1, m), spans in vert.items():
        spans.sort()
        merged = [list(spans[0])]
        for a_, b_ in spans[1:]:
            if a_ <= merged[-1][1] + 1e-6:
                merged[-1][1] = max(merged[-1][1], b_)
            else:
                merged.append([a_, b_])
        uv = (lambda p, n: ((p[1] if abs(n[0]) > 0.5 else p[0]) / BLOCK_M, (p[2] - BF) / BLOCK_M)) if m == "Block" \
            else tile_uv
        for a_, b_ in merged:
            if axis == "x":
                pts, n = [(line, a_, z0), (line, b_, z0), (line, b_, z1), (line, a_, z1)], (sgn, 0, 0)
            else:
                pts, n = [(a_, line, z0), (b_, line, z0), (b_, line, z1), (a_, line, z1)], (0, sgn, 0)
            mb.face(pts, n, m, [uv(p, n) for p in pts])
    # the pools' lamps: a chrome ring and a lens in a basin's wall, under the water
    pool_lamps = []
    for p in POOLS:
        qx0, qx1, qy0, qy1 = p["box"]
        for side, along, depth in p["lamps"]:
            wall = {"x0": (qx0, (1, 0, 0)), "x1": (qx1, (-1, 0, 0)), "y0": (qy0, (0, 1, 0)), "y1": (qy1, (0, -1, 0))}
            v, n = wall[side]
            at = (v, along, BF - depth) if side[0] == "x" else (along, v, BF - depth)
            nv = np.array(n, float)
            c0 = np.array(at)
            mb.tube(tuple(c0 - nv * 0.002), tuple(c0 + nv * 0.018), 0.14, "Chrome", seg=24)
            u = np.cross(nv, (0, 0, 1))
            ring = [c0 + nv * 0.021 + 0.115 * (math.cos(2 * math.pi * k / 24) * u + math.sin(2 * math.pi * k / 24) *
                                                np.array((0, 0, 1.0))) for k in range(24)]
            mb.face([tuple(q) for q in ring], n, "PoolLamp", [(0, 0)] * 24)
            pool_lamps.append(dict(at=tuple(c0 + nv * 0.021), normal=n))
    # depth marks on the walls over the pools (dark letters on the tiles)
    for text, (tx, ty), n in DEPTH_MARKS:
        text_raw(mb, text, 0.13, (tx, ty, BF + 1.75), n, "DepthText")
    obs.append(mb.build("SM_PoolWing"))

    mb = MB(["Water"])                          # each pool's surface
    pools_out = []
    for p in POOLS:
        qx0, qx1, qy0, qy1 = p["box"]
        wz = BF - p["water"]
        pts = [(qx0, qy0, wz), (qx1, qy0, wz), (qx1, qy1, wz), (qx0, qy1, wz)]
        mb.face(pts, (0, 0, 1), "Water", [(q[0] / 2.0, q[1] / 2.0) for q in pts])
        pools_out.append(dict(box=p["box"], floor=BF - p["depth"], water=wz))
    obs.append(mb.build("SM_Water"))

    mb = MB(["Chrome"])                         # handrails both sides (900 mm over the nosings), the pool ladder
    for w0, w1, x_top, x_foot in flights:
        for y, s_ in ((w0 + 0.075, 1), (w1 - 0.075, -1)):
            a = (x_top - 0.3, y, 0.9)
            b = (x_foot + 0.3, y, BF + 0.9)
            mb.tube(a, b, 0.02, "Chrome")
            for t in (0.08, 0.5, 0.92):         # brackets back to the wall
                p_ = [a[i] + (b[i] - a[i]) * t for i in range(3)]
                mb.tube((p_[0], y - s_ * 0.075, p_[2] - 0.06), (p_[0], y, p_[2] - 0.005), 0.008, "Chrome", seg=10)
    qx0, qx1, qy0, qy1 = POOLS[0]["box"]
    lx, ly = (qx0 + qx1) / 2 + 1.0, qy1         # the hall pool's ladder on its north side, its rails over the coping
    lip = COPING
    for xr in (lx - 0.25, lx + 0.25):
        pts_ = [(xr, ly - 0.12, BF - 1.1), (xr, ly - 0.12, BF + 0.75), (xr, ly + 0.25, BF + 0.9),
                (xr, ly + 0.45, BF + 0.75), (xr, ly + 0.45, BF + lip)]
        for p0, p1 in zip(pts_, pts_[1:]):
            mb.tube(p0, p1, 0.022, "Chrome")
    for z in (-0.95, -0.65, -0.35):
        mb.box(lx - 0.25, lx + 0.25, ly - 0.17, ly - 0.07, BF + z - 0.012, BF + z + 0.012, "Chrome", flat_uv,
               skip=())
    obs.append(mb.smooth_build("SM_Rails"))
    return obs, runs, b_runs, (dome_lights, strip_lights, pool_lights), hinges, (pools_out, pool_lamps), locked, room_doors, props


def main():
    # the builders hold millions of little tuples (every vertex): Python's cycle collector kept rescanning them all,
    # which made the bigger level take half an hour. Nothing here makes cycles worth collecting
    gc.disable()
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.dither_intensity = 0     # else 8-bit saves get noise
    paint()
    floor_tile()
    prints()
    tile()
    water_normal()
    block()
    vct()
    obs, runs, b_runs, (dome_lights, strip_lights, pool_lights), hinges, (pools, pool_lamps), locked, room_doors, props = build()
    states = light_states(dome_lights, strip_lights, pool_lights)
    for ob in obs:
        for o in bpy.context.scene.objects:
            o.select_set(o == ob)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.export_scene.fbx(filepath=os.path.join(OUT, ob.name + ".fbx"), use_selection=True,
                                 object_types={'MESH'}, mesh_smooth_type='FACE', use_tspace=False,
                                 colors_type='LINEAR')
        print("LEVEL| %s: %d faces" % (ob.name, len(ob.data.polygons)))
    cm = lambda *p: [round(v * 100, 2) for v in p]          # noqa: E731
    pager = PAGER_AT
    def directory():
        x0, x1, y0, y1 = REGION
        def uv(x, y):                           # facing -y: right is +x, up (far) is -y
            return [round((x - x0) / (x1 - x0), 4), round((y1 - y) / (y1 - y0), 4)]
        def box(b):
            (u0, v0), (u1, v1) = uv(b[0], b[3]), uv(b[1], b[2])
            return [u0, v0, u1, v1]
        third_x, third_y = (x1 - x0) / 3, (y1 - y0) / 3
        wings = []
        for i in range(3):
            for j in range(3):
                b = (x0 + i * third_x, x0 + (i + 1) * third_x, y0 + j * third_y, y0 + (j + 1) * third_y)
                wings.append({"wing": wing((b[0] + b[1]) / 2, (b[2] + b[3]) / 2), "box": box(b)})
        mid = (BOARD["z0"] + BOARD["z1"]) / 2
        return {"center_cm": cm(BOARD["x"], BOARD["wall"], mid), "x_axis": [1.0, 0.0, 0.0], "y_axis": [0.0, 1.0, 0.0],
                "size_cm": [BOARD["w"] * 100, (BOARD["z1"] - BOARD["z0"]) * 100],
                "map": {"wings": wings, "halls": [box(h) for h in HALLS],
                        "stairs": [box(sh) for sh in SHAFTS], "here": uv(*START)}}

    layout = {
        "ceiling_cm": H * 100, "region_cm": cm(*REGION), "wall_runs": len(runs), "basement_wall_runs": len(b_runs),
        "basement": {"floor_cm": BF * 100, "soffit_cm": BC * 100, "region_cm": cm(*B_REGION)},
        "troffer_cm": [60.0, 120.0],
        # every fixture: dome (Level 0) or troffer (the pool room; its face) or strip (the basement; its housing's
        # top), where (cm), on / flicker / off, phase (0-1)
        "lights": [{"kind": k, "at": cm(x, y, z), "state": st, "phase": ph, "yaw": yw} for k, x, y, z, st, ph, yw in states],
        # camera, aim, lens (mm, Super 35 16:9), f-stop
        "cameras": {
            # down hallway A to its end, level, like Reference/hospital_hallway.webp
            "CAM_Hero": [cm(12.4, 0.0, 1.6), cm(24.0, 0.0, 1.45), 14.0, 4.0],
            "CAM_Pager": [cm(pager[0] - 2.6, pager[1] - 0.8, 1.4), cm(pager[0], pager[1], 1.3), 20.0, 4.0],
            "CAM_PagerLow": [cm(pager[0] - 1.6, pager[1] + 0.85, 0.22), cm(pager[0], pager[1], 0.75), 14.0, 4.0],
            "CAM_Exit": [cm(21.0, 0.5, 1.6), cm(24.0, 0.1, 1.2), 18.0, 4.0],            # the exit door and hydrant
            "CAM_Back": [cm(23.0, 0.0, 1.6), cm(0.0, 0.0, 1.5), 16.0, 4.0],             # back down hallway A
            "CAM_HallB": [cm(6.0, -18.4, 1.6), cm(6.0, 10.0, 1.5), 16.0, 4.0],          # up hallway B
            "CAM_HallE": [cm(28.0, -12.0, 1.6), cm(-9.0, -12.0, 1.5), 18.0, 4.0],       # down hallway E
            "CAM_Stairs": [cm(10.2, 14.7, 1.6), cm(13.8, 14.7, 1.2), 18.0, 4.0],           # D's end: the stair door
            # close-ups of the fittings (user, 2026-10-25: more detail on walls, doors, ceiling, handrails)
            "CAM_DoorDetail": [cm(6.0, -18.0, 1.35), cm(4.8, -15.4, 1.05), 24.0, 4.0],
            "CAM_Corner": [cm(8.6, -0.7, 1.2), cm(7.2, 1.2, 0.95), 20.0, 4.0],
            "CAM_CeilingDetail": [cm(6.0, -6.0, 1.5), cm(6.0, -2.4, 2.8), 18.0, 4.0],
            "CAM_StairsUp": [cm(21.0, 14.7, BF + 1.55), cm(14.6, 14.7, 0.9), 16.0, 4.0],   # up it from the foot
            "CAM_StairsDoor": [cm(25.5, 16.2, BF + 1.5), cm(21.4, 14.7, BF + 1.1), 16.0, 4.0],
            "CAM_BasementExit": [cm(22.4, 14.7, BF + 1.6), cm(32.0, 2.0, BF + 1.0), 14.0, 4.0],
            "CAM_Basement": [cm(4.0, -2.0, BF + 1.6), cm(-12.0, -14.0, BF + 1.1), 14.0, 4.0],
            "CAM_BasementLow": [cm(28.0, 4.0, BF + 0.25), cm(31.4, -7.0, BF + 0.6), 16.0, 4.0],
            # the pool wing: its door from the basement, the hall (high, low), the flooded corridors, the plunge pool
            "CAM_PoolDoor": [cm(31.35, -2.6, BF + 1.55), cm(31.35, -10.5, BF + 1.2), 18.0, 4.0],
            "CAM_Pool": [cm(32.4, -14.9, BF + 2.0), cm(22.0, -20.5, BF - 0.3), 14.0, 4.0],
            "CAM_PoolLow": [cm(18.6, -15.0, BF + 0.45), cm(30.0, -20.0, BF - 0.3), 16.0, 4.0],
            "CAM_PoolFlooded": [cm(26.2, -9.9, BF + 1.6), cm(9.5, -9.9, BF + 0.5), 16.0, 4.0],
            "CAM_PoolSouth": [cm(41.0, -27.9, BF + 1.6), cm(20.0, -27.9, BF + 0.5), 16.0, 4.0],
            "CAM_Plunge": [cm(38.0, -14.9, BF + 1.8), cm(36.3, -21.0, BF - 0.8), 16.0, 4.0],
        },
        # upright, the face to the hero camera (turned yaw deg), scale x the real one (105 mm -> 2.0 m tall),
        # its underside hover_cm off the carpet
        "pager": {"at_cm": cm(pager[0], pager[1], 0.0), "yaw": 10.0, "scale": 19.0, "hover_cm": 35.0},
        # the two stairwells' exit doors: each leaf's hinge (cm), its local x (hinge -> latch) and y (out of its
        # hallway face), its width
        "exit_doors": [{"hinge_cm": cm(*h["hinge"]), "x_axis": h["x_axis"], "y_axis": h["y_axis"],
                        "width_cm": h["width"] * 100} for h in hinges],
        # the patient rooms' doors (Level 0): each leaf's hinge on the hallway's wall face at the floor, its local x
        # (hinge -> latch) and y (out of the wall), width; candidate: the break room fits behind it (and the wall has
        # an opening there). The game puts SM_PatientLeaf at every one, and the break room behind one candidate a run
        # The basement's utility doors are room_doors too (kind "utility", SM_UtilityLeaf), each with its label; every
        # door's number: H- (upstairs) or B-, its wing (1-9, see wing()), two digits
        "room_doors": [dict({"id": d["id"], "kind": d["kind"], "number": d["number"], "wing": d["wing"],
                             "hinge_cm": cm(*d["hinge"]), "x_axis": d["x_axis"], "y_axis": d["y_axis"],
                             "width_cm": round((DOOR_W if d["kind"] == "patient" else B_DOOR_W) * 100, 1),
                             "candidate": d["candidate"]}, **({"label": d["label"]} if "label" in d else {}))
                       for d in room_doors],
        # the break room (SM_BreakShell, SM_BreakRoom, SM_BreakDetails, and SM_BreakSign over the plaque upstairs or
        # SM_BreakSignB over the label sign in the basement), in its own frame: origin on the hallway's wall face in
        # the middle of its door (hinge + x_axis * width / 2), x = -x_axis, y = -y_axis (into the room), z up. Its
        # door's swinging leaf (SM_RoomLeaf / SM_RoomHandle upstairs, SM_UtilityRoomLeaf in the basement) hangs
        # leaf_inset_cm behind the face (hinge - y_axis * leaf_inset); its two ceiling domes (cm, the room's frame), its
        # inside
        "break_room": {"leaf_inset_cm": 2.25, "domes_cm": [cm(x, y, H) for x, y in BR_DOMES],
                       "inside_cm": cm(*BR_ROOM), "ceiling_cm": H * 100},
        # every door that doesn't open: the middle of it at its floor on the wall's face, facing out, width, kind,
        # its room_doors id
        "locked_doors": [dict({"at_cm": cm(*at), "normal": [float(v) for v in nn], "width_cm": round(w * 100, 1),
                               "kind": k}, **({"door": i} if i is not None else {}))
                         for at, nn, w, k, i in locked],
        # the pool wing's pools (cm: their box, floor and water level) and the lamps in their walls (lens, facing)
        "wing_cm": cm(*WING),
        "pools": [{"box_cm": cm(*q["box"]), "floor_cm": q["floor"] * 100, "water_cm": q["water"] * 100} for q in pools],
        "pool_lamps": [{"at_cm": cm(*q["at"]), "normal": list(q["normal"])} for q in pool_lamps],
        # the instanced props (SM_Prop_<kind> in fixtures.glb): each one's origin and axes, as room_doors' (x along the
        # wall, left to right facing it; y out of its face; z up)
        "props": [{"kind": k, "hinge_cm": cm(*o), "x_axis": [round(v, 6) for v in xa], "y_axis": [round(v, 6) for v in ya]}
                  for k, o, xa, ya in props],
        # the walkable floor, for the pager's way to the player: rectangles (x0, x1, y0, y1, the floor at x0, at x1; cm)
        "nav_cm": [cm(*r) for r in nav_rects()],
        # where the player starts (feet, cm) and looks (the directory board's middle)
        "start": {"pos_cm": cm(START[0], START[1], 0.0), "look_cm": cm(BOARD["x"], BOARD["wall"], (BOARD["z0"] + BOARD["z1"]) / 2)},
        # the directory board (src/directory.js draws its face each run): its face's middle on the wall (cm), x along
        # it (the viewer's right), y out of it, its size; its map, in the board's frame (u right, v up, 0-1 over
        # Level 0's REGION as the viewer faces the wall): the wings (their numbers and boxes), Level 0's hallways, the
        # stairwells, the viewer
        "directory": directory(),
    }
    with open(os.path.join(OUT, "layout.json"), "w") as fh:
        json.dump(layout, fh, indent=1)
    print("LEVEL| %d wall runs, %d basement wall runs, %d locked doors, %d room doors (%d can hold the break room), "
          "%d fixtures (%d on, %d flickering)" % (
              len(runs), len(b_runs), len(locked), len(room_doors), sum(d["candidate"] for d in room_doors), len(states),
              sum(s[4] == "on" for s in states), sum(s[4] == "flicker" for s in states)))
    kinds = {}
    for k, *_ in props:
        kinds[k] = kinds.get(k, 0) + 1
    print("LEVEL| %d props: %s" % (len(props), ", ".join("%s %d" % kv for kv in sorted(kinds.items()))))


if __name__ == "__main__":
    main()
