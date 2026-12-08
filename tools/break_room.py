"""The EMS Rooms - the EMS break room's contents (user, 2026-12-08: "one of the rooms is unlocked and goes into an EMS
break room where there's food and snacks"): the warm, lived-in exception in the dark hospital. It can be behind any
room door (a random one each game), so make_level.py builds it in the room's own frame and the game places it.

build(room, door, H) -> [SM_BreakRoom, SM_BreakDetails]
  room  (x0, x1, y0, y1) the room's inside, metres, Unreal's axes (x along the door's wall, y into the room, z up from
        the floor); called with (-2.35, 2.45, 0.3, 5.1): the origin in the middle of the doorway on the hallway's face
  door  (x0, x1) its doorway in the south wall (y = y0); its leaf swings in on either side, so x -0.8..0.8 by the
        door is kept clear 1.4 m in, and a path from there to the table
  H     the ceiling's height
make_level.py builds the shell (walls, floor, ceiling, the door and its frame, skirting, the two dome lights).

What's in it: a kitchenette along the north wall (base cabinets, a laminate top with a stainless sink, a tiled
backsplash, wall cabinets; a coffee maker and its carafe, paper towels, the crew's radios in their charger, a
microwave; a trash can at its end), a fridge in the north-west corner with notes and magnets, a snack machine against
the east wall, a table in the middle with four moulded chairs and the night's food (an open pizza, a box of donuts,
cans, mugs, chips), a worn couch along the west wall under a cork board (the shift schedule), a Star of Life poster, a
jump bag in the south-east corner, a clock.

SM_BreakRoom is smooth-shaded (edges over 50 deg stay sharp); SM_BreakDetails is flat (paper, lettering, glass,
screens). Most things are built in their own frame (Part) and put in the room turned and moved; things on a wall are
built looking -x (the viewer looks along +x at them, +y to their right, z up, the wall's plane at x = 0) and turned to
their wall (WALL_YAW).
"""
import math
import random

import bmesh
import numpy as np

from meshkit import MB, flat_uv, text_raw

SEED = 61
CT = 0.905                      # the counter's top
TZ = 0.75                       # the table's top
TILE_M = 0.6                    # the Tile texture's repeat (4 x 4 tiles of 150 mm)
SMOOTH = ["CabinetWood", "Laminate", "Stainless", "SinkDark", "Fridge", "VendBody", "VendGlow", "Cardboard", "BoxPink",
          "PizzaCrust", "PizzaCheese", "Pepperoni", "Dough", "FrostPink", "FrostChoc", "FrostWhite", "SodaRed",
          "SodaBlue", "SodaGreen", "Mug", "Coffee", "SnackRed", "SnackBlue", "SnackYellow", "SnackGreen", "SnackOrange",
          "SnackPurple", "ChairBlue", "Couch", "Cork", "Paper", "BagRed", "Reflector", "Chrome", "Rubber", "Tile",
          "CabinetGlass", "Sanitizer", "SanitizerGrey", "Handle", "VentSlot"]
FLAT = ["Paper", "PlaqueText", "SignGreen", "Screen", "StarBlue", "VendGlass", "VendGlow", "SnackRed", "SnackYellow",
        "SnackBlue", "SnackGreen", "VentSlot", "Sanitizer"]
SNACKS = ["SnackRed", "SnackBlue", "SnackYellow", "SnackGreen", "SnackOrange", "SnackPurple"]
WALL_YAW = {"E": 0.0, "N": 90.0, "W": 180.0, "S": -90.0}
NO_UV = [(0.0, 0.0)] * 64


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def rz(deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return np.array(((c, -s, 0.0), (s, c, 0.0), (0.0, 0.0, 1.0)))


def rx(deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return np.array(((1.0, 0.0, 0.0), (0.0, c, -s), (0.0, s, c)))


def ry(deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return np.array(((c, 0.0, s), (0.0, 1.0, 0.0), (-s, 0.0, c)))


def put(dst, src, R=None, t=(0.0, 0.0, 0.0)):
    """src's faces (authored in a local frame) into dst, turned by R and moved to t (both in Unreal's frame); src is
    emptied"""
    dst.append(src, R, t)
    src.clear()


class Part:
    """an object built in its own frame in both meshes (s smooth, f flat), then put in the room (or in another
    part: ms is any pair of MBs)"""
    def __init__(self, ms):
        self.ms = ms
        self.s, self.f = MB(ms[0].mats), MB(ms[1].mats)

    def put(self, t, yaw=0.0, R=None):
        R = rz(yaw) if R is None else R
        put(self.ms[0], self.s, R, t)
        put(self.ms[1], self.f, R, t)


def pruned(mb):
    """drop the slots no face uses"""
    return mb.prune_materials()


# ---------------------------------------------------------------- shapes
def wq(mb, u0, u1, v0, v1, o, mat):
    """a flat rectangle on a wall-like face (local: looking -x, u across to the viewer's right, v up), o out of it"""
    mb.face([(-o, u0, v0), (-o, u1, v0), (-o, u1, v1), (-o, u0, v1)], (-1, 0, 0), mat, NO_UV[:4])


def wpoly(mb, pts, o, mat):
    mb.face([(-o, u, v) for u, v in pts], (-1, 0, 0), mat, NO_UV[:len(pts)])


def wq_x(mb, x, ya, yb, za, zb, mat):
    """a flat rectangle looking -x at x"""
    mb.face([(x, ya, za), (x, yb, za), (x, yb, zb), (x, ya, zb)], (-1, 0, 0), mat, NO_UV[:4])


def wq_y(mb, xa, xb, za, zb, y, mat):
    """a flat rectangle looking -y at y"""
    mb.face([(xa, y, za), (xb, y, za), (xb, y, zb), (xa, y, zb)], (0, -1, 0), mat, NO_UV[:4])


def sweep(mb, path, r, mat, seg=8, caps=(True, True)):
    """a round bar along a polyline (r one radius or one per point), its rings carried along without twisting"""
    P = np.array(path, float)
    n = len(P)
    rs = np.broadcast_to(np.array(r, float), (n,))
    T = [unit(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]) for i in range(n)]
    u = unit(np.cross(T[0], (0, 0, 1) if abs(T[0][2]) < 0.9 else (1, 0, 0)))
    rings = []
    for i in range(n):
        u = unit(u - (u @ T[i]) * T[i])
        v = np.cross(T[i], u)
        rings.append([P[i] + rs[i] * (math.cos(2 * math.pi * k / seg) * u + math.sin(2 * math.pi * k / seg) * v)
                      for k in range(seg)])
    for i in range(n - 1):
        mid = (P[i] + P[i + 1]) / 2
        for k in range(seg):
            q = [rings[i][k], rings[i][(k + 1) % seg], rings[i + 1][(k + 1) % seg], rings[i + 1][k]]
            mb.face([tuple(p) for p in q], tuple(sum(q) / 4 - mid), mat, NO_UV[:4])
    if caps[0] and rs[0] > 1e-6:
        mb.face([tuple(p) for p in rings[0]], tuple(-T[0]), mat, NO_UV[:seg])
    if caps[1] and rs[-1] > 1e-6:
        mb.face([tuple(p) for p in rings[-1]], tuple(T[-1]), mat, NO_UV[:seg])


def fillet(pts, rad, n=4):
    """a polyline with its corners rounded (radius rad, n segments a corner)"""
    P = [np.array(p, float) for p in pts]
    out = [P[0]]
    for a, b, c in zip(P, P[1:], P[2:]):
        u, w = unit(a - b), unit(c - b)
        ang = math.acos(np.clip(u @ w, -1, 1))
        if ang > math.pi - 1e-3:
            out.append(b)
            continue
        d = min(rad / math.tan(ang / 2), np.linalg.norm(a - b) / 2, np.linalg.norm(c - b) / 2)
        rr = d * math.tan(ang / 2)
        centre = b + unit(u + w) * (rr / math.sin(ang / 2))
        e0, e1 = b + u * d - centre, b + w * d - centre
        th = math.acos(np.clip(unit(e0) @ unit(e1), -1, 1))
        for k in range(n + 1):
            t = k / n
            out.append(centre + (math.sin((1 - t) * th) * e0 + math.sin(t * th) * e1) / math.sin(th))
    out.append(P[-1])
    return [tuple(p) for p in out]


def rrect(hx, hy, r, n=3):
    """a rounded rectangle's outline round the origin, counter-clockwise"""
    pts = []
    for cx, cy, a0 in ((hx - r, hy - r, 0), (-hx + r, hy - r, 90), (-hx + r, -hy + r, 180), (hx - r, -hy + r, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def torus(mb, c, R, a, mat, seg=14, rseg=8, sz=1.0, lo=None, hi=None, rim=0.0):
    """a ring round a vertical axis through c, its tube a (its height squashed by sz). A partial one (frosting) runs
    the tube's angle from lo(th) to hi(th) (0 the outer equator, pi/2 the top), with a lip of rim at its edges back
    to the tube under it"""
    cx, cy, cz = c
    part = lo is not None
    m = rseg + 1 if part else rseg

    def pt(th, ph, aa):
        rr = R + aa * math.cos(ph)
        return (cx + rr * math.cos(th), cy + rr * math.sin(th), cz + sz * aa * math.sin(ph))
    grid = []
    for k in range(seg):
        th = 2 * math.pi * k / seg
        p0, p1 = (lo(th), hi(th)) if part else (0.0, 2 * math.pi)
        grid.append([(th, p0 + (p1 - p0) * j / (m - 1 if part else m)) for j in range(m)])
    for i in range(seg):
        i1 = (i + 1) % seg
        for j in range(m - 1 if part else m):
            j1 = j + 1 if part else (j + 1) % m
            q = [grid[i][j], grid[i1][j], grid[i1][j1], grid[i][j1]]
            th = (q[0][0] + q[1][0] + (2 * math.pi if i1 == 0 else 0)) / 2
            ph = (q[0][1] + q[3][1]) / 2
            mb.face([pt(t_, p_, a) for t_, p_ in q], (math.cos(ph) * math.cos(th), math.cos(ph) * math.sin(th),
                                                       math.sin(ph) / sz), mat, NO_UV[:4])
        if part and rim > 0:
            for j, sg in ((0, -1), (m - 1, 1)):
                (t0, p0), (t1, p1) = grid[i][j], grid[i1][j]
                ph = (p0 + p1) / 2
                th = t0 + 0.5 * ((t1 - t0) % (2 * math.pi))
                nrm = (-math.sin(ph) * math.cos(th) * sg, -math.sin(ph) * math.sin(th) * sg, math.cos(ph) * sg / sz)
                mb.face([pt(t0, p0, a), pt(t1, p1, a), pt(t1, p1, a - rim), pt(t0, p0, a - rim)], nrm, mat, NO_UV[:4])


def crumple(mb, c, r, rng, mat):
    """a crumpled ball of paper: an icosphere pushed about"""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
    cc = np.array(c, float)
    for v in bm.verts:
        v.co *= r * rng.uniform(0.65, 1.15)
    for fc in bm.faces:
        pts = [cc + np.array(v.co) for v in fc.verts]
        mb.face([tuple(p) for p in pts], tuple(sum(pts) / len(pts) - cc), mat, NO_UV[:len(pts)])
    bm.free()


def bar(mb, p0, p1, n, off=0.026, r=0.0055, mat="Handle"):
    """a bar pull from p0 to p1 on a face looking n: two posts, the bar"""
    p0, p1, n = (np.array(v, float) for v in (p0, p1, n))
    d = unit(p1 - p0)
    for p in (p0, p1):
        mb.tube(tuple(p), tuple(p + n * off), 0.0042, mat, seg=6)
    mb.tube(tuple(p0 + n * off - d * 0.012), tuple(p1 + n * off + d * 0.012), r, mat, seg=8)


def letters(mb, body, size, centre, mat, out=0.0):
    """flat lettering on a wall-like face (local: looking -x)"""
    text_raw(mb, body, size, centre, (-1, 0, 0), mat, thick=0.0, out=out)


def flat_letters(mb, body, size, centre, mat, yaw=0.0):
    """lettering lying face up (reading from -y, turned yaw deg about its centre)"""
    tmp = MB(mb.mats)
    text_raw(tmp, body, size, (0.0, 0.0, 0.0), (0, -1, 0), mat, thick=0.0)
    put(mb, tmp, rz(yaw) @ rx(-90), centre)


def star_of_life(f, uc, vc, L, w, o, mat, staff=True):
    """the Star of Life (six blue arms, L from the middle, w wide) on a wall-like face, the staff and serpent over it
    in white"""
    c = np.array((uc, vc))
    inner = [c + w * np.array((math.cos(math.radians(60 + 60 * k)), math.sin(math.radians(60 + 60 * k))))
             for k in range(6)]
    wpoly(f, [tuple(p) for p in inner], o, mat)
    for k in range(6):
        th = math.radians(90 + 60 * k)
        d = np.array((math.cos(th), math.sin(th)))
        pp = np.array((-d[1], d[0]))
        wpoly(f, [tuple(inner[k]), tuple(c + L * d - w / 2 * pp), tuple(c + L * d + w / 2 * pp),
                  tuple(inner[(k + 1) % 6])], o, mat)
    if not staff:
        return
    sw = L * 0.065
    wq(f, uc - sw / 2, uc + sw / 2, vc - L * 0.8, vc + L * 0.74, o + 0.0003, "Paper")
    wpoly(f, [(uc - sw * 0.9, vc + L * 0.74), (uc + sw * 0.9, vc + L * 0.74), (uc, vc + L * 0.82)], o + 0.0003, "Paper")
    pts = []                                    # the serpent winding up it
    nseg = 28
    for k in range(nseg + 1):
        t = k / nseg
        pts.append((uc + L * 0.16 * math.sin(2 * math.pi * 1.75 * t + 0.3) * (0.7 + 0.3 * t),
                    vc - L * 0.6 + t * L * 1.15))
    for (ua, va), (ub, vb) in zip(pts, pts[1:]):
        nrm = unit((-(vb - va), ub - ua)) * L * 0.035
        wpoly(f, [(ua - nrm[0], va - nrm[1]), (ub - nrm[0], vb - nrm[1]), (ub + nrm[0], vb + nrm[1]),
                  (ua + nrm[0], va + nrm[1])], o + 0.0006, "Paper")
    hu, hv = pts[-1]
    wpoly(f, [(hu + L * 0.075 * math.cos(a), hv + L * 0.05 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 9)[:-1]],
          o + 0.0006, "Paper")


# ---------------------------------------------------------------- paper on walls, boards and doors
def sheet(ms, at, yaw, w, h, angle=0.0, mat="Paper", title=None, tsize=0.02, lines=0, grid=None, rng=None,
          fix=None, fix_mat="SnackRed", out=0.0005):
    """a sheet of paper on a face: at its centre (on the face), yaw turning it to the face (WALL_YAW), angle deg
    crooked in its plane; a title, rows of 'text' (thin dark bars) or a table (grid: rows, cols), held up by a magnet
    or push pins (fix)"""
    p = Part(ms)
    wq(p.f, -w / 2, w / 2, -h / 2, h / 2, out, mat)
    v = h / 2 - 0.016
    if title:
        nl = title.count("\n") + 1
        v -= tsize * 0.5 * nl
        letters(p.f, title, tsize, (0.0, 0.0, v), "PlaqueText", out=out + 0.0003)
        v -= tsize * 0.5 * nl + 0.01
    if grid:
        rows, cols = grid
        u0, u1, vb = -w / 2 + 0.015, w / 2 - 0.015, -h / 2 + 0.015
        for k in range(rows + 1):
            vv = v - (v - vb) * k / rows
            wq(p.f, u0, u1, vv - 0.0007, vv + 0.0007, out + 0.0003, "PlaqueText")
        for k in range(cols + 1):
            uu = u0 + (u1 - u0) * k / cols
            wq(p.f, uu - 0.0007, uu + 0.0007, vb, v, out + 0.0003, "PlaqueText")
        ch, cw = (v - vb) / rows, (u1 - u0) / cols
        for r_ in range(rows):
            for c_ in range(cols):
                if c_ == 0 or rng.random() < 0.8:      # the units down the side, the crews' names
                    uc, vc = u0 + (c_ + 0.5) * cw, v - (r_ + 0.5) * ch
                    L = cw * rng.uniform(0.35, 0.7)
                    wq(p.f, uc - L / 2, uc + L / 2, vc - 0.0018, vc + 0.0018, out + 0.0003,
                       "PlaqueText" if c_ == 0 or rng.random() < 0.8 else "SnackRed")
    for k in range(lines):
        vv = v - 0.004 - k * 0.014
        if vv < -h / 2 + 0.02:
            break
        L = (w - 0.04) * (rng.uniform(0.55, 1.0) if k % 4 != 3 else rng.uniform(0.2, 0.45))
        wq(p.f, -w / 2 + 0.02, -w / 2 + 0.02 + L, vv - 0.0022, vv + 0.0022, out + 0.0003, "PlaqueText")
    if fix == "magnet":
        p.s.revolve((-out, 0.0, h / 2 - 0.018), (-1, 0, 0), [(0.014, 0.0), (0.014, 0.006), (0.012, 0.0095),
                                                              (0.0, 0.0105)], fix_mat, seg=12, outward=1)
    elif fix == "pin":
        for uu in ((0.0,) if w < 0.25 else (-w / 2 + 0.03, w / 2 - 0.03)):
            p.s.revolve((-out, uu, h / 2 - 0.016), (-1, 0, 0), [(0.0015, 0.0), (0.0015, 0.007), (0.0055, 0.008),
                                                                (0.0055, 0.013), (0.0035, 0.017), (0.0, 0.018)],
                        fix_mat, seg=8, outward=1)
    p.put(at, R=rz(yaw) @ rx(angle))


# ---------------------------------------------------------------- the kitchenette
def front(s, xa, xb, yf, za, zb, pull, side=1):
    """a cabinet door or drawer front on a face looking -y at yf: the slab, a raised panel, a bar pull (h: across
    its middle; v: up its latch side, near the top of a base cabinet, the bottom of a wall one)"""
    dep = 0.019
    s.bevel_box(xa, xb, yf - dep, yf, za, zb, 0.004, "CabinetWood", segs=2)
    m = 0.06 if zb - za > 0.3 else 0.03
    s.bevel_box(xa + m, xb - m, yf - dep - 0.006, yf - dep + 0.002, za + m, zb - m, 0.005, "CabinetWood", segs=2)
    yp = yf - dep
    if pull == "h":
        xc, zc = (xa + xb) / 2, (za + zb) / 2
        bar(s, (xc - 0.06, yp, zc), (xc + 0.06, yp, zc), (0, -1, 0))
    else:
        xp = xb - 0.035 if side > 0 else xa + 0.035
        zc = zb - 0.11 if zb < 1.2 else za + 0.11
        bar(s, (xp, yp, zc - 0.05), (xp, yp, zc + 0.05), (0, -1, 0))


def kitchen(ms, room, rng):
    """base cabinets, the top with its sink, the backsplash, wall cabinets along the north wall (built in the room's
    frame); returns the counter's ends and the sink's middle"""
    s, f = ms
    x0, x1, y0, y1 = room
    cx0, cx1 = x0 + 0.8, x0 + 3.6
    nb = 5
    w = (cx1 - cx0) / nb
    sink_bay = 2
    fy = y1 - 0.58                              # the base cabinets' face
    s.bevel_box(cx0 + 0.01, cx1 - 0.01, fy + 0.06, y1 - 0.012, 0.0, 0.1, 0.003, "Rubber", segs=1)    # toe kick
    sx, sy = cx0 + (sink_bay + 0.5) * w, y1 - 0.32
    s.bevel_box(cx0, cx1, fy, y1 - 0.005, 0.1, 0.7, 0.003, "CabinetWood", segs=1)    # (the bowl hangs in its top)
    for xa, xb, ya, yb in ((cx0, sx - 0.3, fy, y1 - 0.005), (sx + 0.3, cx1, fy, y1 - 0.005), (cx0, cx1, fy, fy + 0.06)):
        s.bevel_box(xa, xb, ya, yb, 0.69, 0.87, 0.003, "CabinetWood", segs=1)
    for b in range(nb):
        bx0, bx1 = cx0 + b * w + 0.0025, cx0 + (b + 1) * w - 0.0025
        bc = (bx0 + bx1) / 2
        front(s, bx0, bx1, fy, 0.705, 0.86, "h")
        if b == sink_bay:                       # two doors under the sink
            front(s, bx0, bc - 0.0015, fy, 0.115, 0.695, "v", 1)
            front(s, bc + 0.0015, bx1, fy, 0.115, 0.695, "v", -1)
        else:
            front(s, bx0, bx1, fy, 0.115, 0.695, "v", 1 if b % 2 else -1)

    # the laminate top round the sink's hole (unbevelled boxes: their tops meet without seams), a rolled nosing
    hx, hy = 0.29, 0.2
    ya, yb, ea, eb = y1 - 0.625, y1 - 0.002, cx0 - 0.01, cx1 + 0.02
    s.box(ea, eb, ya, sy - hy, 0.87, CT, "Laminate", flat_uv, skip=("y1",))
    s.box(ea, eb, sy + hy, yb, 0.87, CT, "Laminate", flat_uv, skip=("y0", "y1", "bottom"))
    s.box(ea, sx - hx, sy - hy, sy + hy, 0.87, CT, "Laminate", flat_uv, skip=("y0", "y1", "x1", "bottom"))
    s.box(sx + hx, eb, sy - hy, sy + hy, 0.87, CT, "Laminate", flat_uv, skip=("y0", "y1", "x0", "bottom"))
    s.tube((ea, ya + 0.004, CT - 0.004), (eb, ya + 0.004, CT - 0.004), 0.0045, "Laminate", seg=8)

    # the sink: a stainless flange on the top, the bowl, the drain
    top = CT + 0.006
    rings = [(rrect(0.33, 0.235, 0.035), CT, "out"), (rrect(0.33, 0.235, 0.035), top, "up"),
             (rrect(0.27, 0.18, 0.03), top, "in"), (rrect(0.262, 0.172, 0.03), CT - 0.17, "in"),
             (rrect(0.235, 0.145, 0.02), CT - 0.19, None)]
    for (ra, za, kind), (rb, zb, _) in zip(rings, rings[1:]):
        for k in range(len(ra)):
            k1 = (k + 1) % len(ra)
            q = [(sx + ra[k][0], sy + ra[k][1], za), (sx + ra[k1][0], sy + ra[k1][1], za),
                 (sx + rb[k1][0], sy + rb[k1][1], zb), (sx + rb[k][0], sy + rb[k][1], zb)]
            rad = np.array((ra[k][0] + ra[k1][0], ra[k][1] + ra[k1][1], 0.0))
            hint = {"out": rad, "up": np.array((0.0, 0.0, 1.0)), "in": -rad + np.array((0.0, 0.0, 0.02))}[kind]
            s.face(q, tuple(hint), "Stainless", NO_UV[:4])
    s.face([(sx + px, sy + py, CT - 0.19) for px, py in rings[-1][0]], (0, 0, 1), "Stainless", NO_UV[:16])
    s.revolve((sx, sy + 0.03, CT - 0.19), (0, 0, 1), [(0.045, 0.0), (0.045, 0.002), (0.036, 0.004), (0.03, 0.001)],
              "Stainless", seg=16, outward=1)
    s.revolve((sx, sy + 0.03, CT - 0.1875), (0, 0, 1), [(0.0305, 0.0), (0.0, 0.0)], "SinkDark", seg=16, outward=1)
    # the faucet: a turned base, a gooseneck over the bowl, a lever
    gy = y1 - 0.07
    s.revolve((sx, gy, CT), (0, 0, 1), [(0.03, 0.0), (0.03, 0.01), (0.022, 0.02), (0.02, 0.09), (0.0, 0.096)],
              "Chrome", seg=16, outward=1)
    rc = (gy - sy) / 2
    path = [(sx, gy, CT + 0.08), (sx, gy, CT + 0.27)]
    path += [(sx, gy - rc + rc * math.cos(math.pi * k / 10), CT + 0.27 + rc * math.sin(math.pi * k / 10))
             for k in range(1, 11)]
    path += [(sx, sy, CT + 0.2)]
    sweep(s, path, 0.0115, "Chrome", seg=12)
    s.revolve((sx, sy, CT + 0.2), (0, 0, -1), [(0.0135, -0.03), (0.0135, 0.0), (0.0, 0.0)], "Chrome", seg=12,
              outward=1)
    s.revolve((sx, sy, CT + 0.1995), (0, 0, -1), [(0.009, 0.0), (0.0, 0.0)], "SinkDark", seg=10, outward=1)
    s.tube((sx + 0.015, gy, CT + 0.07), (sx + 0.1, gy + 0.015, CT + 0.085), 0.006, "Chrome", seg=8)

    # the backsplash, tiled up to the wall cabinets
    tuv = lambda p, n: ((p[1] if abs(n[0]) > 0.5 else p[0]) / TILE_M, (p[2] - CT) / TILE_M)   # noqa: E731
    s.box(cx0, cx1, y1 - 0.007, y1, CT, 1.42, "Tile", tuv, skip=("bottom", "top", "y1"))

    # the wall cabinets, a note on the one over the sink
    uy = y1 - 0.33
    s.bevel_box(cx0, cx1, uy, y1 - 0.005, 1.42, 2.13, 0.003, "CabinetWood", segs=1)
    for b in range(nb):
        bx0, bx1 = cx0 + b * w + 0.0025, cx0 + (b + 1) * w - 0.0025
        front(s, bx0, bx1, uy, 1.425, 2.125, "v", -1 if b % 2 else 1)
    sheet(ms, (sx + 0.01, uy - 0.025, 1.84), WALL_YAW["N"], 0.215, 0.15, angle=-3, title="PLEASE WASH\nYOUR OWN\nDISHES!",
          tsize=0.026, rng=rng)
    return cx0, cx1, (sx, sy)


def coffee_maker(ms, cx, yb):
    """a drip coffee maker (its back at yb), the carafe half full on its plate"""
    p = Part(ms)
    s, f = p.s, p.f
    s.bevel_box(-0.105, 0.105, -0.32, 0.0, 0.0, 0.035, 0.01, "Rubber", segs=2)
    s.bevel_box(-0.105, 0.105, -0.15, 0.0, 0.02, 0.37, 0.018, "Rubber", segs=2)
    s.bevel_box(-0.105, 0.105, -0.33, -0.1, 0.27, 0.37, 0.018, "Rubber", segs=2)
    s.revolve((0.0, -0.215, 0.268), (0, 0, -1), [(0.075, 0.0), (0.072, 0.02), (0.05, 0.04), (0.0, 0.042)], "Rubber",
              seg=16, outward=1)                # the filter basket's underside
    s.revolve((0.0, -0.225, 0.035), (0, 0, 1), [(0.068, 0.0), (0.068, 0.004), (0.0, 0.005)], "Handle", seg=16,
              outward=1)
    c = (0.0, -0.225, 0.04)
    s.revolve(c, (0, 0, 1), [(0.0, 0.0), (0.05, 0.0), (0.064, 0.012), (0.069, 0.04), (0.066, 0.075)], "Coffee",
              seg=18, outward=1)
    s.revolve(c, (0, 0, 1), [(0.066, 0.075), (0.058, 0.11), (0.047, 0.14), (0.047, 0.16), (0.05, 0.17)],
              "CabinetGlass", seg=18, outward=1)
    s.revolve(c, (0, 0, 1), [(0.05, 0.17), (0.053, 0.18), (0.046, 0.19), (0.0, 0.195)], "Rubber", seg=18, outward=1)
    sweep(s, fillet([(0.05, -0.225, 0.2), (0.1, -0.225, 0.19), (0.1, -0.225, 0.07), (0.064, -0.225, 0.06)], 0.025),
          0.008, "Rubber", seg=8)
    wq_y(f, -0.045, 0.045, 0.3, 0.33, -0.3305, "Screen")
    wq_y(f, 0.06, 0.072, 0.309, 0.321, -0.3305, "SignGreen")
    p.put((cx, yb, CT))


def mug(ms, at, yaw, star=False):
    p = Part(ms)
    s = p.s
    s.revolve((0, 0, 0), (0, 0, 1), [(0.0, 0.0), (0.036, 0.0), (0.04, 0.004), (0.041, 0.09), (0.04, 0.095),
                                     (0.037, 0.094), (0.0355, 0.07)], "Mug", seg=18, outward=1)
    s.revolve((0, 0, 0.078), (0, 0, 1), [(0.0362, 0.0), (0.0, 0.0)], "Coffee", seg=18, outward=1)
    sweep(s, fillet([(0.036, 0, 0.078), (0.07, 0, 0.074), (0.07, 0, 0.026), (0.036, 0, 0.022)], 0.016), 0.0065,
          "Mug", seg=8)
    if star:                                    # a Star of Life on its side, away from the handle
        sp = Part((p.s, p.f))
        star_of_life(sp.f, 0.0, 0.0, 0.021, 0.012, 0.0, "StarBlue", staff=False)
        sp.put((-0.0418, 0.0, 0.05))
    p.put(at, yaw)


def paper_towels(ms, at):
    p = Part(ms)
    s = p.s
    s.revolve((0, 0, 0), (0, 0, 1), [(0.0, 0.0), (0.075, 0.0), (0.075, 0.008), (0.06, 0.016), (0.0, 0.018)], "Handle",
              seg=18, outward=1)
    s.revolve((0, 0, 0.02), (0, 0, 1), [(0.022, 0.0), (0.06, 0.0), (0.061, 0.005), (0.061, 0.275), (0.06, 0.28),
                                        (0.022, 0.28), (0.022, 0.26)], "Paper", seg=20, outward=1)
    s.revolve((0, 0, 0.29), (0, 0, 1), [(0.0225, 0.0), (0.0, 0.0)], "Cardboard", seg=12, outward=1)
    s.tube((0, 0, 0.01), (0, 0, 0.33), 0.006, "Handle", seg=8)
    s.revolve((0, 0, 0.33), (0, 0, 1), [(0.0, 0.0), (0.012, 0.0), (0.012, 0.008), (0.0, 0.012)], "Handle", seg=10,
              outward=1)
    # the loose end of the roll, hanging off it
    s.face([(0.0605, -0.035, 0.29), (0.07, 0.01, 0.29), (0.07, 0.01, 0.07), (0.0605, -0.035, 0.07)], (1, -0.3, 0),
           "Paper", NO_UV[:4])
    p.put(at)


def soap(ms, at):
    p = Part(ms)
    p.s.revolve((0, 0, 0), (0, 0, 1), [(0.0, 0.0), (0.03, 0.0), (0.032, 0.01), (0.032, 0.15), (0.02, 0.18),
                                       (0.012, 0.185)], "SnackGreen", seg=12, outward=1)
    p.s.revolve((0, 0, 0.185), (0, 0, 1), [(0.013, 0.0), (0.013, 0.025), (0.0, 0.028)], "Sanitizer", seg=10,
                outward=1)
    p.put(at)


def radio(s, f):
    """a portable radio standing on its base (local: its front looks -y)"""
    s.bevel_box(-0.029, 0.029, -0.019, 0.019, 0.0, 0.13, 0.007, "Rubber", segs=2)
    s.tube((0.012, 0.002, 0.125), (0.012, 0.002, 0.155), 0.008, "Rubber", seg=10)
    s.tube((0.012, 0.002, 0.15), (0.012, 0.002, 0.27), 0.0045, "Rubber", seg=8)
    s.revolve((-0.012, 0.0, 0.128), (0, 0, 1), [(0.0085, 0.0), (0.0085, 0.017), (0.006, 0.02), (0.0, 0.021)],
              "SanitizerGrey", seg=12, outward=1)
    s.bevel_box(-0.002, 0.004, -0.013, -0.005, 0.128, 0.135, 0.001, "SnackOrange", segs=1)   # the emergency button
    s.bevel_box(-0.032, -0.028, -0.011, 0.011, 0.065, 0.1, 0.0015, "SanitizerGrey", segs=1)  # the PTT
    wq_y(f, -0.02, 0.02, 0.098, 0.116, -0.0192, "Screen")
    for k in range(6):
        z = 0.03 + k * 0.009
        wq_y(f, -0.018, 0.018, z, z + 0.0035, -0.0192, "VentSlot")


def radio_charger(ms, at):
    """the crew's two radios in their charger, its lights (one done, one charging)"""
    p = Part(ms)
    s, f = p.s, p.f
    s.bevel_box(-0.13, 0.13, -0.085, 0.085, 0.0, 0.045, 0.014, "SanitizerGrey", segs=2)
    for k, dx in enumerate((-0.064, 0.064)):
        s.bevel_box(dx - 0.042, dx + 0.042, -0.03, 0.05, 0.03, 0.065, 0.01, "SanitizerGrey", segs=2)  # its pocket
        rp = Part((p.s, p.f))
        radio(rp.s, rp.f)
        rp.put((dx, 0.012, 0.035), R=rz(4 - 8 * k) @ rx(-7))
        wq_y(f, dx - 0.006, dx + 0.006, 0.02, 0.028, -0.0855, "SignGreen" if k == 0 else "SnackRed")
    p.put(at)


def microwave(ms, xa, xb, yb):
    """on the counter (x xa..xb, its back at yb): the door on the viewer's left, the control panel on their right"""
    p = Part(ms)
    s, f = p.s, p.f
    L, D = xb - xa, 0.36
    s.bevel_box(0.0, L, -D, 0.0, 0.008, 0.29, 0.012, "Stainless", segs=2)
    for fx in (0.04, L - 0.04):
        for fy in (-D + 0.04, -0.04):
            s.bevel_box(fx - 0.015, fx + 0.015, fy - 0.015, fy + 0.015, 0.0, 0.01, 0.003, "Rubber", segs=1)
    s.bevel_box(0.125, L - 0.01, -D - 0.014, -D + 0.002, 0.018, 0.28, 0.007, "Stainless", segs=2)
    s.face([(0.16, -D - 0.0145, 0.05), (L - 0.05, -D - 0.0145, 0.05), (L - 0.05, -D - 0.0145, 0.25),
            (0.16, -D - 0.0145, 0.25)], (0, -1, 0), "CabinetGlass", NO_UV[:4])
    s.tube((0.142, -D - 0.026, 0.07), (0.142, -D - 0.026, 0.23), 0.007, "Handle", seg=8)
    for zz in (0.07, 0.23):
        s.tube((0.142, -D - 0.013, zz), (0.142, -D - 0.027, zz), 0.005, "Handle", seg=6)
    s.bevel_box(0.012, 0.118, -D - 0.006, -D + 0.002, 0.018, 0.28, 0.004, "SanitizerGrey", segs=2)
    wq_y(f, 0.024, 0.106, 0.222, 0.258, -D - 0.0065, "Screen")
    text_raw(f, "12:00", 0.02, (0.065, -D - 0.0065, 0.24), (0, -1, 0), "SignGreen", thick=0.0, out=0.0005)
    for r_ in range(4):
        for c_ in range(3):
            u, z = 0.03 + c_ * 0.026, 0.18 - r_ * 0.024
            wq_y(f, u, u + 0.018, z, z + 0.014, -D - 0.0067, "Sanitizer")
    wq_y(f, 0.03, 0.1, 0.05, 0.075, -D - 0.0067, "SignGreen")
    p.put((xa, yb, CT))


def can(p, mat):
    """a soda can standing on the origin (into a Part)"""
    s, f = p.s, p.f
    s.revolve((0, 0, 0), (0, 0, 1), [(0.0, 0.004), (0.024, 0.0), (0.03, 0.004), (0.033, 0.013)], "Handle", seg=16,
              outward=1)
    s.revolve((0, 0, 0), (0, 0, 1), [(0.033, 0.013), (0.033, 0.104)], mat, seg=16, outward=1)
    s.revolve((0, 0, 0), (0, 0, 1), [(0.033, 0.104), (0.028, 0.116), (0.027, 0.122), (0.0255, 0.121), (0.0, 0.119)],
              "Handle", seg=16, outward=1)
    s.box(-0.003, 0.014, -0.0045, 0.0045, 0.1192, 0.1202, "Handle", flat_uv, skip=("bottom",))
    f.face([(-0.016, -0.006, 0.1194), (-0.005, -0.006, 0.1194), (-0.005, 0.006, 0.1194), (-0.016, 0.006, 0.1194)],
           (0, 0, 1), "VentSlot", NO_UV[:4])


def soda(ms, at, mat, yaw=0.0, lying=False):
    p = Part(ms)
    can(p, mat)
    if lying:                                   # on its side, its axis turned yaw from +x
        p.put((at[0], at[1], at[2] + 0.033), R=rz(yaw) @ ry(90))
    else:
        p.put(at, yaw)


def trash_can(ms, at, rng):
    p = Part(ms)
    s = p.s
    s.revolve((0, 0, 0), (0, 0, 1), [(0.0, 0.0), (0.16, 0.0), (0.168, 0.012), (0.19, 0.64), (0.193, 0.66),
                                     (0.187, 0.66), (0.183, 0.3), (0.0, 0.3)], "SanitizerGrey", seg=24, outward=1)
    s.revolve((0, 0, 0), (0, 0, 1), [(0.194, 0.6), (0.198, 0.67), (0.19, 0.68), (0.181, 0.672), (0.174, 0.5),
                                     (0.12, 0.47), (0.0, 0.46)], "Rubber", seg=24, outward=1)    # the bag over its rim
    crumple(s, (0.05, 0.03, 0.5), 0.05, rng, "Paper")
    crumple(s, (-0.07, -0.05, 0.495), 0.045, rng, "Paper")
    cp = Part((p.s, p.f))                       # a can thrown in
    can(cp, "SodaRed")
    cp.put((-0.03, 0.07, 0.5), R=rz(20) @ rx(70))
    p.put(at)


# ---------------------------------------------------------------- the fridge
def fridge(ms, xa, xb, yb, rng):
    """in a corner of the north wall (x xa..xb, its back at yb): freezer on top, hinged on the wall's side; the notes
    and magnets on its doors"""
    s, f = ms
    yf = yb - 0.7
    s.bevel_box(xa, xb, yf, yb, 0.0, 1.78, 0.02, "Fridge", segs=3)
    s.bevel_box(xa + 0.05, xb - 0.05, yf - 0.006, yf + 0.01, 0.015, 0.075, 0.003, "VentSlot", segs=1)
    dy = yf - 0.05                              # the doors' faces
    for za, zb in ((0.09, 1.155), (1.17, 1.775)):
        s.bevel_box(xa + 0.004, xb - 0.004, dy, yf, za, zb, 0.02, "Fridge", segs=3)
    hx = xb - 0.045
    bar(s, (hx, dy, 0.76), (hx, dy, 1.08), (0, -1, 0), off=0.035, r=0.011)
    bar(s, (hx, dy, 1.24), (hx, dy, 1.46), (0, -1, 0), off=0.035, r=0.011)
    yaw = WALL_YAW["N"]
    sheet(ms, (xa + 0.29, dy, 1.5), yaw, 0.2, 0.27, angle=-4, title="DOMINIC'S\nPIZZA", tsize=0.024, lines=11,
          rng=rng, fix="magnet", fix_mat="SnackRed")
    sheet(ms, (xa + 0.56, dy, 1.62), yaw, 0.076, 0.076, angle=7, mat="SnackYellow", title="CLEAN\nOUT\nFRIDAY",
          tsize=0.0135, rng=rng)
    sheet(ms, (xa + 0.3, dy, 0.98), yaw, 0.215, 0.279, angle=2, title="LABEL YOUR\nFOOD!", tsize=0.03, lines=7,
          rng=rng, fix="magnet", fix_mat="SnackBlue")
    sheet(ms, (xa + 0.54, dy, 0.79), yaw, 0.1, 0.14, angle=-9, mat="Sanitizer", rng=rng, fix="magnet",
          fix_mat="SnackYellow")                # a photo: sky over grass
    sheet(ms, (xa + 0.54, dy, 0.79), yaw, 0.084, 0.06, angle=-9, mat="SnackBlue", rng=rng, out=0.0008)
    sheet(ms, (xa + 0.54 + 0.06 * math.sin(math.radians(9)), dy, 0.79 - 0.06 * math.cos(math.radians(9))), yaw, 0.084,
          0.06, angle=-9, mat="SnackGreen", rng=rng, out=0.0008)
    for (u, z, m) in ((0.12, 1.25, "SnackGreen"), (0.62, 1.36, "SnackRed"), (0.18, 0.62, "SnackOrange"),
                      (0.5, 1.08, "SnackPurple")):
        s.revolve((xa + u, dy, z), (0, -1, 0), [(0.014, 0.0), (0.014, 0.006), (0.012, 0.0095), (0.0, 0.0105)], m,
                  seg=12, outward=1)


# ---------------------------------------------------------------- the snack machine
def vending(ms, at, rng):
    """a snack machine against a wall (local: its front looks -x), the glass on the viewer's left, its keypad and
    money on their right, a lit sign along the top"""
    p = Part(ms)
    s, f = p.s, p.f
    VF, VB, hw = -0.86, -0.02, 0.475
    gy0, gy1, gz0, gz1 = -0.43, 0.2, 0.5, 1.62
    s.bevel_box(VF, VB, -hw, hw, 0.03, gz0, 0.012, "VendBody", segs=2)             # the base, the bin's in it
    s.bevel_box(VF, VB, -hw, hw, gz1, 1.83, 0.012, "VendBody", segs=2)             # the sign's box
    s.bevel_box(VF, VB, -hw, gy0, gz0 - 0.01, gz1 + 0.01, 0.012, "VendBody", segs=2)
    s.bevel_box(VF, VB, gy1, hw, gz0 - 0.01, gz1 + 0.01, 0.012, "VendBody", segs=2)  # the control column
    for fy in (-hw + 0.06, hw - 0.06):
        for fx in (VF + 0.06, VB - 0.06):
            s.revolve((fx, fy, 0.0), (0, 0, 1), [(0.0, 0.0), (0.025, 0.0), (0.025, 0.012), (0.01, 0.015),
                                                 (0.01, 0.035)], "Rubber", seg=8, outward=1)
    # inside: the lit back, a light along the top, five shelves of coils and packets, price strips
    wq_x(f, -0.12, gy0, gy1, gz0, gz1, "VendGlow")
    s.tube((VF + 0.05, gy0, gz1 - 0.022), (VF + 0.05, gy1, gz1 - 0.022), 0.012, "VendGlow", seg=8)
    ncol = 6
    cw = (gy1 - gy0) / ncol
    kinds = [("pastry", 0.085, 0.085, 0.032, 0.012), ("cookies", 0.08, 0.1, 0.03, 0.006),
             ("bar", 0.078, 0.115, 0.02, 0.005), ("chips", 0.088, 0.14, 0.042, 0.016),
             ("chips", 0.092, 0.16, 0.046, 0.018)]
    for k in range(5):
        sz = gz0 + 0.03 + k * 0.22
        s.bevel_box(VF + 0.03, -0.13, gy0, gy1, sz - 0.012, sz, 0.002, "Handle", segs=1)
        s.bevel_box(VF + 0.024, VF + 0.036, gy0, gy1, sz - 0.04, sz, 0.002, "SanitizerGrey", segs=1)
        name, pw, ph, pt, pr = kinds[k]
        cols = rng.sample(SNACKS, ncol)
        for c in range(ncol):
            yc = gy0 + (c + 0.5) * cw
            wq_x(f, VF + 0.0235, yc - 0.022, yc + 0.022, sz - 0.032, sz - 0.012, "Paper")
            wq_x(f, VF + 0.023, yc - 0.012, yc + 0.012, sz - 0.026, sz - 0.019, "PlaqueText")
            az, R = sz + 0.046, 0.04
            sweep(s, [(VF + 0.045 + 0.07 * t / 6, yc + R * math.cos(2 * math.pi * t / 6 + 0.6),
                       az + R * math.sin(2 * math.pi * t / 6 + 0.6)) for t in range(20)], 0.0022, "Chrome", seg=4,
                  caps=(False, False))
            mat = cols[c]
            band_ = "Paper" if mat in ("SnackRed", "SnackBlue", "SnackPurple", "SnackGreen") else "SnackRed"
            gone = rng.random() < 0.18          # sold out up front
            for j in range(3):
                if j == 0 and gone:
                    continue
                xc = VF + 0.08 + 0.07 * j
                tilt = rng.uniform(-4, 4)
                pk = MB(s.mats)
                pk.bevel_box(-pt / 2, pt / 2, -pw / 2, pw / 2, 0.0, ph, pr, mat, segs=2 if name == "chips" else 1)
                put(s, pk, rx(tilt), (xc, yc, sz + 0.004))
                if j == (1 if gone else 0):     # the front one's printed band (and a chip bag's logo)
                    lb = MB(f.mats)
                    zb = ph * (0.55 if name == "chips" else 0.45)
                    wq_x(lb, -pt / 2 - 0.0008, -pw * 0.38, pw * 0.38, zb, zb + ph * 0.22, band_)
                    if name == "chips":
                        wq_x(lb, -pt / 2 - 0.001, -pw * 0.2, pw * 0.2, ph * 0.2, ph * 0.42,
                             "SnackYellow" if mat != "SnackYellow" else "SnackRed")
                    put(f, lb, rx(tilt), (xc, yc, sz + 0.004))
    # the glass in a chrome bead
    wq_x(f, VF + 0.012, gy0, gy1, gz0, gz1, "VendGlass")
    for ya, yb, za, zb in ((gy0 - 0.012, gy0, gz0 - 0.012, gz1 + 0.012), (gy1, gy1 + 0.012, gz0 - 0.012, gz1 + 0.012),
                           (gy0, gy1, gz0 - 0.012, gz0), (gy0, gy1, gz1, gz1 + 0.012)):
        s.bevel_box(VF - 0.006, VF + 0.014, ya, yb, za, zb, 0.003, "Chrome", segs=1)
    # the delivery bin: a chrome frame, the dark flap, PUSH on it
    bc, bh = (gy0 + gy1) / 2, (gy1 - gy0) / 2 - 0.03
    for ya, yb, za, zb in ((bc - bh, bc - bh + 0.02, 0.12, 0.4), (bc + bh - 0.02, bc + bh, 0.12, 0.4),
                           (bc - bh, bc + bh, 0.12, 0.14), (bc - bh, bc + bh, 0.38, 0.4)):
        s.bevel_box(VF - 0.014, VF + 0.002, ya, yb, za, zb, 0.004, "Chrome", segs=1)
    s.bevel_box(VF - 0.007, VF - 0.001, bc - bh + 0.02, bc + bh - 0.02, 0.14, 0.38, 0.002, "CabinetGlass", segs=1)
    letters(f, "PUSH", 0.03, (VF - 0.007, bc, 0.3), "Paper", out=0.0005)
    # the control column: the display, the keypad, coins, bills, the coin return, a sticker
    yc = (gy1 + 0.012 + hw) / 2
    wq_x(f, VF - 0.0005, yc - 0.085, yc + 0.085, 1.45, 1.53, "Screen")
    letters(f, "SELECT ITEM", 0.022, (VF, yc, 1.49), "SignGreen", out=0.0012)
    for r_ in range(4):
        for c_ in range(3):
            by, bz = yc + (c_ - 1) * 0.045, 1.38 - r_ * 0.037
            s.bevel_box(VF - 0.008, VF, by - 0.017, by + 0.017, bz - 0.013, bz + 0.013, 0.003, "Chrome", segs=1)
    s.bevel_box(VF - 0.006, VF, yc - 0.03, yc + 0.03, 1.13, 1.2, 0.004, "Chrome", segs=1)
    wq_x(f, VF - 0.0065, yc - 0.003, yc + 0.003, 1.145, 1.185, "VentSlot")
    s.bevel_box(VF - 0.022, VF, yc - 0.06, yc + 0.06, 0.96, 1.08, 0.01, "Rubber", segs=2)
    wq_x(f, VF - 0.0225, yc - 0.045, yc + 0.045, 1.01, 1.016, "VentSlot")
    wq_x(f, VF - 0.0225, yc - 0.045, yc + 0.045, 1.05, 1.056, "SignGreen")
    s.bevel_box(VF - 0.012, VF, yc - 0.045, yc + 0.045, 0.62, 0.71, 0.008, "Chrome", segs=1)
    wq_x(f, VF - 0.0125, yc - 0.033, yc + 0.033, 0.635, 0.675, "VentSlot")
    wq_x(f, VF - 0.0005, yc - 0.07, yc + 0.07, 0.82, 0.86, "SnackRed")
    letters(f, "EXACT CHANGE", 0.014, (VF, yc, 0.84), "Paper", out=0.0009)
    # the lit sign
    wq_x(f, VF - 0.003, -hw + 0.03, hw - 0.03, 1.655, 1.805, "VendGlow")
    letters(f, "SNACKS", 0.115, (VF - 0.003, 0.0, 1.73), "SnackRed", out=0.0006)
    for ya, yb, za, zb in ((-hw + 0.02, -hw + 0.032, 1.645, 1.815), (hw - 0.032, hw - 0.02, 1.645, 1.815),
                           (-hw + 0.02, hw - 0.02, 1.645, 1.657), (-hw + 0.02, hw - 0.02, 1.803, 1.815)):
        s.bevel_box(VF - 0.008, VF, ya, yb, za, zb, 0.003, "Chrome", segs=1)
    # a stripe down the side that shows from the room
    for yy, (za, zb, m) in ((-hw - 0.0005, (0.08, 1.78, "SnackRed")), (-hw - 0.0008, (1.5, 1.56, "Paper"))):
        f.face([(VF + 0.06, yy, za), (VB - 0.06, yy, za), (VB - 0.06, yy, zb), (VF + 0.06, yy, zb)], (0, -1, 0), m,
               NO_UV[:4])
    p.put(at)


# ---------------------------------------------------------------- the table, its chairs, the food
def table(ms, tx0, tx1, ty0, ty1):
    s = ms[0]
    s.bevel_box(tx0, tx1, ty0, ty1, TZ - 0.03, TZ, 0.004, "Laminate", segs=1)
    s.bevel_box(tx0 - 0.004, tx1 + 0.004, ty0 - 0.004, ty1 + 0.004, TZ - 0.03, TZ - 0.002, 0.008, "SanitizerGrey",
                segs=2)                         # the T-moulding round its edge
    i = 0.05
    for lx in (tx0 + i, tx1 - i - 0.04):
        for ly in (ty0 + i, ty1 - i - 0.04):
            s.bevel_box(lx, lx + 0.04, ly, ly + 0.04, 0.012, TZ - 0.03, 0.004, "Handle", segs=1)
            s.bevel_box(lx + 0.003, lx + 0.037, ly + 0.003, ly + 0.037, 0.0, 0.014, 0.003, "Rubber", segs=1)
    for ax0, ax1, ay0, ay1 in ((tx0 + i, tx1 - i, ty0 + i + 0.01, ty0 + i + 0.03),
                               (tx0 + i, tx1 - i, ty1 - i - 0.03, ty1 - i - 0.01),
                               (tx0 + i + 0.01, tx0 + i + 0.03, ty0 + i, ty1 - i),
                               (tx1 - i - 0.03, tx1 - i - 0.01, ty0 + i, ty1 - i)):
        s.bevel_box(ax0, ax1, ay0, ay1, TZ - 0.1, TZ - 0.03, 0.003, "Handle", segs=1)


def chair(ms, at, yaw):
    """a stacking chair: a moulded shell (its seat dished, its back wrapping round) on a chrome frame (local: the
    sitter looks +x)"""
    p = Part(ms)
    s = p.s
    prof = [(0.226, 0.428), (0.232, 0.447), (0.21, 0.462), (0.12, 0.464), (0.0, 0.458), (-0.12, 0.454),
            (-0.178, 0.465), (-0.207, 0.5), (-0.219, 0.58), (-0.232, 0.67), (-0.246, 0.76), (-0.256, 0.83),
            (-0.252, 0.858)]                    # the shell's middle line, from the front lip to the back's top
    hws = [0.2, 0.215, 0.225, 0.226, 0.226, 0.225, 0.222, 0.22, 0.218, 0.217, 0.214, 0.205, 0.19]
    th, m = 0.011, 9
    P = np.array(prof)
    n = len(P)
    T = [unit(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]) for i in range(n)]
    N = [np.array((t[1], -t[0])) for t in T]          # up off the seat, forward off the back
    js = [math.sin(math.pi / 2 * (-1 + 2 * j / (m - 1))) for j in range(m)]
    top, bot = [], []
    for i in range(n):
        rt, rb = [], []
        for sj in js:
            dx = 0.035 * sj * sj if i >= 7 else 0.0
            dz = 0.012 * sj * sj if i < 7 else 0.0
            c = np.array((P[i][0] + dx, sj * hws[i], P[i][1] + dz))
            nn = np.array((N[i][0], 0.0, N[i][1]))
            rt.append(tuple(c + nn * th / 2))
            rb.append(tuple(c - nn * th / 2))
        top.append(rt)
        bot.append(rb)
    for i in range(n - 1):
        nn = (N[i] + N[i + 1]) / 2
        h3 = np.array((nn[0], 0.0, nn[1]))
        for j in range(m - 1):
            s.face([top[i][j], top[i][j + 1], top[i + 1][j + 1], top[i + 1][j]], tuple(h3), "ChairBlue", NO_UV[:4])
            s.face([bot[i][j], bot[i][j + 1], bot[i + 1][j + 1], bot[i + 1][j]], tuple(-h3), "ChairBlue", NO_UV[:4])
        for j, sg in ((0, -1), (m - 1, 1)):
            s.face([top[i][j], top[i + 1][j], bot[i + 1][j], bot[i][j]], (0, sg, 0), "ChairBlue", NO_UV[:4])
    for i, sg in ((0, -1), (n - 1, 1)):
        t3 = np.array((T[i][0], 0.0, T[i][1])) * sg
        for j in range(m - 1):
            s.face([top[i][j], top[i][j + 1], bot[i][j + 1], bot[i][j]], tuple(t3), "ChairBlue", NO_UV[:4])
    zf = 0.436                                  # the frame's top under the seat
    for sy in (-1, 1):
        path = fillet([(0.205, sy * 0.205, 0.0), (0.19, sy * 0.2, zf), (-0.15, sy * 0.2, zf), (-0.245, sy * 0.215, 0.0)],
                      0.045, 4)
        sweep(s, path, 0.0105, "Chrome", seg=8)
        for fx, fyy in ((0.205, 0.205), (-0.245, 0.215)):
            s.revolve((fx, sy * fyy, 0.0), (0, 0, 1), [(0.0, 0.0), (0.012, 0.0), (0.012, 0.01), (0.0, 0.012)],
                      "Rubber", seg=8, outward=1)
    s.tube((0.17, -0.2, zf - 0.03), (0.17, 0.2, zf - 0.03), 0.008, "Chrome", seg=8)
    s.tube((-0.17, -0.205, 0.3), (-0.17, 0.205, 0.3), 0.008, "Chrome", seg=8)
    p.put(at, yaw)


def wedge(s, a0, a1, R, rng, n=6):
    """a slice of pizza from the middle (the origin, its base on z = 0) out between a0 and a1 rad: the base, cheese
    on top, the crust round its edge, pepperoni"""
    am = (a0 + a1) / 2
    o = np.array((math.cos(am), math.sin(am), 0.0)) * 0.003          # the cut between slices
    arc = [a0 + (a1 - a0) * k / n for k in range(n + 1)]

    def pt(r, a, z):
        return tuple(o + (r * math.cos(a), r * math.sin(a), z))
    rb, zb, zc = R - 0.008, 0.007, 0.0115
    s.face([pt(0, 0, 0)] + [pt(rb, a, 0) for a in arc], (0, 0, -1), "Dough", NO_UV[:n + 2])
    rcs = [R - 0.021 + rng.uniform(-0.003, 0.003) for _ in arc]
    s.face([pt(0.004, am, zc)] + [pt(rc, a, zc) for rc, a in zip(rcs, arc)], (0, 0, 1), "PizzaCheese", NO_UV[:n + 2])
    for a, sg, rc in ((a0, 1, rcs[0]), (a1, -1, rcs[-1])):
        nrm = (sg * math.sin(a), -sg * math.cos(a), 0.0)
        s.face([pt(0, 0, 0), pt(rb, a, 0), pt(rb, a, zb), pt(0, 0, zb)], nrm, "Dough", NO_UV[:4])
        s.face([pt(0.0, 0, zb), pt(rc, a, zb), pt(rc, a, zc), pt(0.004, am, zc)], nrm, "PizzaCheese", NO_UV[:4])
    for k in range(n):                          # the cheese's edge down to the base
        a, b = arc[k], arc[k + 1]
        s.face([pt(rcs[k], a, zc), pt(rcs[k + 1], b, zc), pt(rcs[k + 1], b, zb), pt(rcs[k], a, zb)],
               (math.cos((a + b) / 2), math.sin((a + b) / 2), 0), "PizzaCheese", NO_UV[:4])
    cr = 0.0125
    sweep(s, [pt(R - cr, a, cr * 0.95) for a in arc], [cr * (1.0 + rng.uniform(-0.08, 0.08)) for _ in arc],
          "PizzaCrust", seg=8)
    for rr, f_ in ((0.055, 0.5), (0.115, 0.27), (0.118, 0.74)):
        a = a0 + (a1 - a0) * (f_ + rng.uniform(-0.04, 0.04))
        s.revolve(pt(rr, a, zc - 0.001), (0, 0, 1), [(0.0, 0.0), (0.0185, 0.0), (0.0185, 0.002), (0.0165, 0.0038),
                                                     (0.0, 0.0045)], "Pepperoni", seg=10, outward=1)


def pizza_box(ms, at, yaw, rng):
    """an open pizza box (local: its lid hinged on the +y side), the pizza two slices short"""
    p = Part(ms)
    s, f = p.s, p.f
    B, Hb, t = 0.4, 0.042, 0.003
    hb = B / 2
    s.bevel_box(-hb, hb, -hb, hb, 0.0, t, 0.0012, "Cardboard", segs=1)
    for xa, xb, ya, yb in ((-hb, hb, -hb, -hb + t), (-hb, hb, hb - t, hb), (-hb, -hb + t, -hb, hb), (hb - t, hb, -hb, hb)):
        s.bevel_box(xa, xb, ya, yb, 0.0, Hb, 0.0012, "Cardboard", segs=1)
    lid, lidf = MB(s.mats), MB(f.mats)          # built shut from its hinge, opened 105 deg
    lid.bevel_box(-hb - 0.003, hb + 0.003, -B - 0.004, 0.0, 0.0, t, 0.0012, "Cardboard", segs=1)
    lid.bevel_box(-hb - 0.003, hb + 0.003, -B - 0.004, -B - 0.001, -Hb + 0.006, 0.0, 0.0012, "Cardboard", segs=1)
    for xa, xb in ((-hb - 0.003, -hb), (hb, hb + 0.003)):
        lid.bevel_box(xa, xb, -B - 0.004, 0.0, -Hb + 0.006, 0.0, 0.0012, "Cardboard", segs=1)
    lidf.face([(0.105 * math.cos(a), -hb + 0.105 * math.sin(a), t + 0.0004) for a in np.linspace(0, 2 * math.pi, 25)[:-1]],
              (0, 0, 1), "SnackRed", NO_UV[:24])
    flat_letters(lidf, "PIZZA", 0.055, (0.0, -hb + 0.012, t + 0.0008), "Paper")
    flat_letters(lidf, "HOT & FRESH", 0.018, (0.0, -hb - 0.045, t + 0.0008), "Paper")
    put(s, lid, rx(-105), (0.0, hb, Hb))
    put(f, lidf, rx(-105), (0.0, hb, Hb))
    pz = MB(s.mats)
    for k in range(8):
        if k not in (5, 6):
            wedge(pz, math.radians(k * 45 + 10), math.radians(k * 45 + 55), 0.175, rng)
    put(s, pz, None, (0.0, 0.0, t))
    p.put(at, yaw)


def slice_on_plate(ms, at, yaw, rng):
    p = Part(ms)
    s = p.s
    s.revolve((0, 0, 0), (0, 0, 1), [(0.112, 0.018), (0.098, 0.012), (0.075, 0.003), (0.0, 0.003)], "Paper", seg=24,
              outward=1)
    s.revolve((0, 0, 0), (0, 0, 1), [(0.112, 0.018), (0.112, 0.016), (0.098, 0.009), (0.075, 0.0), (0.0, 0.0)],
              "Paper", seg=24, outward=-1)
    sl = MB(s.mats)
    wedge(sl, math.radians(-22.5), math.radians(22.5), 0.175, rng)
    put(s, sl, rz(8), (-0.095, 0.0, 0.004))
    p.put(at, yaw)


def donut(s, c, kind, rng):
    """a ring doughnut: the dough, frosting over its top with a wavy edge, sprinkles (kind: plain, pink, choc, white,
    + for sprinkles)"""
    R, a, sz = 0.03, 0.0165, 0.82
    cz = c[2] + a * sz
    torus(s, (c[0], c[1], cz), R, a, "Dough", seg=14, rseg=8, sz=sz)
    if kind == "plain":
        return
    mat = {"pink": "FrostPink", "choc": "FrostChoc", "white": "FrostWhite"}[kind.rstrip("+")]
    p1, p2, p3 = (rng.uniform(0, 6.3) for _ in range(3))
    torus(s, (c[0], c[1], cz), R, a + 0.0018, mat, seg=14, rseg=6, sz=sz,
          lo=lambda th: -0.35 + 0.2 * math.sin(5 * th + p1) + 0.1 * math.sin(3 * th + p2),
          hi=lambda th: math.pi + 0.25 + 0.15 * math.sin(4 * th + p3), rim=0.0018)
    if kind.endswith("+"):
        for _ in range(16):
            th, ph = rng.uniform(0, 2 * math.pi), rng.uniform(0.35, 2.7)
            rr = R + (a + 0.0022) * math.cos(ph)
            x, y, z = c[0] + rr * math.cos(th), c[1] + rr * math.sin(th), cz + sz * (a + 0.0022) * math.sin(ph)
            m = rng.choice(["SnackYellow", "SnackBlue", "SnackGreen", "FrostWhite", "SnackOrange"])
            lx, ly = (0.0032, 0.0009) if rng.random() < 0.5 else (0.0009, 0.0032)
            s.box(x - lx, x + lx, y - ly, y + ly, z - 0.0009, z + 0.0009, m, flat_uv, skip=("bottom",))


def donut_box(ms, at, yaw, rng):
    """an open bakery box of a dozen, a couple gone (local: the lid hinged on the -x side)"""
    p = Part(ms)
    s = p.s
    bx, by, bh, t = 0.145, 0.19, 0.075, 0.003
    s.bevel_box(-bx, bx, -by, by, 0.0, t, 0.0012, "BoxPink", segs=1)
    for xa, xb, ya, yb in ((-bx, bx, -by, -by + t), (-bx, bx, by - t, by), (-bx, -bx + t, -by, by), (bx - t, bx, -by, by)):
        s.bevel_box(xa, xb, ya, yb, 0.0, bh, 0.0012, "BoxPink", segs=1)
    lid = MB(s.mats)
    lid.bevel_box(0.0, 2 * bx + 0.004, -by - 0.003, by + 0.003, 0.0, t, 0.0012, "BoxPink", segs=1)
    lid.bevel_box(2 * bx + 0.001, 2 * bx + 0.004, -by - 0.003, by + 0.003, -0.03, 0.0, 0.0012, "BoxPink", segs=1)
    for ya, yb in ((-by - 0.003, -by), (by, by + 0.003)):
        lid.bevel_box(0.0, 2 * bx + 0.004, ya, yb, -0.03, 0.0, 0.0012, "BoxPink", segs=1)
    put(s, lid, ry(-112), (-bx, 0.0, bh))
    kinds = ["pink+", "choc", "white", "choc+", "plain", "pink", "choc", "white+", "pink+", "choc", "white", "pink"]
    rng.shuffle(kinds)
    gone = {(2, 3), (1, 0)}
    for i in range(3):
        for j in range(4):
            if (i, j) not in gone:
                c = (-0.092 + 0.092 * i + rng.uniform(-0.006, 0.006), -0.138 + 0.092 * j + rng.uniform(-0.006, 0.006), t)
                donut(s, c, kinds[i * 4 + j], rng)
    p.put(at, yaw)


def chip_bag(ms, at, yaw, mat, rng):
    """a bag of chips lying on the table, a few chips out of it"""
    p = Part(ms)
    s, f = p.s, p.f
    s.bevel_box(-0.09, 0.09, -0.12, 0.12, 0.0, 0.042, 0.02, mat, segs=3)
    s.bevel_box(-0.095, 0.095, 0.11, 0.14, 0.014, 0.024, 0.003, mat, segs=1)       # the crimped seals
    s.bevel_box(-0.095, 0.095, -0.15, -0.115, 0.014, 0.024, 0.003, mat, segs=1)
    f.face([(-0.065, -0.05, 0.0425), (0.065, -0.05, 0.0425), (0.065, 0.06, 0.0425), (-0.065, 0.06, 0.0425)], (0, 0, 1),
           "SnackYellow" if mat != "SnackYellow" else "SnackRed", NO_UV[:4])
    flat_letters(f, "CHIPS", 0.045, (0.0, 0.005, 0.0428), "SnackRed" if mat != "SnackRed" else "SnackBlue")
    for k in range(4):
        cp = MB(s.mats)
        cp.revolve((0, 0, 0), (0, 0, 1), [(0.0, 0.0), (0.019, 0.0), (0.02, 0.002), (0.0, 0.0035)], "Dough", seg=8,
                   outward=1)
        put(s, cp, rz(rng.uniform(0, 360)) @ rx(rng.uniform(-12, 12)),
            (rng.uniform(-0.06, 0.06), 0.165 + 0.03 * k + rng.uniform(-0.01, 0.01), 0.004))
    p.put(at, yaw)


# ---------------------------------------------------------------- along the walls
def couch(ms, at, yaw, rng):
    """a worn three-seat couch (local: its front looks -x, the wall at x = 0): sagging, slumped cushions"""
    p = Part(ms)
    s = p.s
    s.bevel_box(-0.84, -0.05, -0.98, 0.98, 0.09, 0.4, 0.03, "Couch", segs=2)
    for lx in (-0.8, -0.1):
        for ly in (-0.94, 0.94):
            s.bevel_box(lx - 0.025, lx + 0.025, ly - 0.025, ly + 0.025, 0.0, 0.095, 0.006, "CabinetWood", segs=1)
    for sy in (-1, 1):
        ya, yb = sorted((sy * 0.8, sy * 1.0))
        s.bevel_box(-0.87, -0.03, ya, yb, 0.09, 0.64, 0.07, "Couch", segs=3)
    s.bevel_box(-0.27, -0.03, -0.81, 0.81, 0.09, 0.86, 0.06, "Couch", segs=3)
    cw = 1.6 / 3
    for k in range(3):                          # seat cushions: the middle one sagging, all a little out of true
        yc = -0.8 + (k + 0.5) * cw
        sag = 0.025 if k == 1 else rng.uniform(0.0, 0.01)
        cu = MB(s.mats)
        cu.bevel_box(-0.3, 0.3, -cw / 2 + 0.004, cw / 2 - 0.004, 0.0, 0.135 - sag, 0.05, "Couch", segs=3)
        put(s, cu, rz(rng.uniform(-2.5, 2.5)) @ ry(rng.uniform(-2, 1)), (-0.53 + rng.uniform(-0.01, 0.015), yc, 0.395))
    for k in range(3):                          # back cushions leaning on the back, one slumped
        yc = -0.8 + (k + 0.5) * cw
        lean = 21 if k == 2 else rng.uniform(10, 14)
        cu = MB(s.mats)
        cu.bevel_box(-0.085, 0.085, -cw / 2 + 0.006, cw / 2 - 0.006, 0.0, 0.4 - (0.03 if k == 2 else 0.0), 0.055,
                     "Couch", segs=3)
        put(s, cu, rz(rng.uniform(-3, 3)) @ ry(lean), (-0.35, yc + (0.02 if k == 2 else 0.0), 0.5))
    pl = MB(s.mats)                             # a pillow in the corner
    pl.bevel_box(-0.065, 0.065, -0.19, 0.19, -0.19, 0.19, 0.064, "SnackOrange", segs=3)
    put(s, pl, rz(-30) @ ry(22) @ rx(-12), (-0.43, 0.62, 0.7))
    p.put(at, yaw)


def cork_board(ms, room, yc, rng):
    """a cork board on the west wall, the shift schedule and the rest pinned to it"""
    x0 = room[0]
    p = Part(ms)
    s = p.s
    w, za, zb, fw = 1.4, 1.22, 1.95, 0.035
    s.bevel_box(-0.016, 0.0, -w / 2 + fw - 0.005, w / 2 - fw + 0.005, za + fw - 0.005, zb - fw + 0.005, 0.0, "Cork")
    for ya, yb, z0, z1 in ((-w / 2, -w / 2 + fw, za, zb), (w / 2 - fw, w / 2, za, zb), (-w / 2, w / 2, za, za + fw),
                           (-w / 2, w / 2, zb - fw, zb)):
        s.bevel_box(-0.026, 0.0, ya, yb, z0, z1, 0.006, "CabinetWood", segs=2)
    p.put((x0, yc, 0.0), WALL_YAW["W"])
    yaw = WALL_YAW["W"]
    at = lambda u, z: (x0 + 0.016, yc - u, z)   # noqa: E731  (u: to the viewer's right, -y on the west wall)
    sheet(ms, at(-0.3, 1.58), yaw, 0.43, 0.28, angle=1.5, title="SHIFT SCHEDULE", tsize=0.028, grid=(6, 5),
          rng=rng, fix="pin", fix_mat="SnackRed")
    sheet(ms, at(0.12, 1.67), yaw, 0.216, 0.279, angle=-3, title="PROTOCOL\nUPDATE", tsize=0.022, lines=10, rng=rng,
          fix="pin", fix_mat="SnackBlue")
    sheet(ms, at(0.43, 1.6), yaw, 0.18, 0.24, angle=4, mat="SnackYellow", title="CE CLASS\nTHURS 0900", tsize=0.02,
          lines=6, rng=rng, fix="pin", fix_mat="SnackGreen")
    sheet(ms, at(0.16, 1.4), yaw, 0.2, 0.13, angle=6, title="UNIT 7 IS\nOUT OF SERVICE", tsize=0.016, rng=rng,
          fix="pin", fix_mat="SnackYellow", out=0.0009)
    sheet(ms, at(-0.42, 1.34), yaw, 0.14, 0.1, angle=-5, mat="SnackBlue", rng=rng, fix="pin", fix_mat="SnackRed")
    sheet(ms, at(-0.17, 1.35), yaw, 0.15, 0.1, angle=3, title="WHO TOOK\nMY STAPLER", tsize=0.014, rng=rng, fix="pin",
          fix_mat="SnackOrange")


def poster(ms, room, yc):
    """a framed Star of Life poster on the east wall"""
    p = Part(ms)
    s, f = p.s, p.f
    w, za, zb, fw = 0.62, 1.12, 1.98, 0.018
    for ya, yb, z0, z1 in ((-w / 2, -w / 2 + fw, za, zb), (w / 2 - fw, w / 2, za, zb), (-w / 2, w / 2, za, za + fw),
                           (-w / 2, w / 2, zb - fw, zb)):
        s.bevel_box(-0.022, 0.0, ya, yb, z0, z1, 0.004, "SanitizerGrey", segs=2)
    o = 0.008
    wq(f, -w / 2 + fw, w / 2 - fw, za + fw, zb - fw, o, "Paper")
    for ua, ub, va, vb in ((-0.27, 0.27, 1.17, 1.176), (-0.27, 0.27, 1.924, 1.93), (-0.27, -0.264, 1.17, 1.93),
                           (0.264, 0.27, 1.17, 1.93)):
        wq(f, ua, ub, va, vb, o + 0.0003, "StarBlue")
    star_of_life(f, 0.0, 1.66, 0.2, 0.112, o + 0.0004, "StarBlue")
    letters(f, "EMERGENCY\nMEDICAL SERVICES", 0.046, (0.0, 0.0, 1.32), "StarBlue", out=o + 0.0004)
    wq(f, -0.2, 0.2, 1.235, 1.241, o + 0.0004, "StarBlue")
    p.put((room[1], yc, 0.0), WALL_YAW["E"])


def clock(ms, at_x, room):
    """a wall clock on the north wall, at twenty to four"""
    p = Part(ms)
    s, f = p.s, p.f
    zc = 2.08
    s.revolve((0, 0, zc), (-1, 0, 0), [(0.16, 0.0), (0.16, 0.034), (0.152, 0.045), (0.143, 0.042), (0.141, 0.03)],
              "Rubber", seg=36, outward=1)
    s.revolve((0, 0, zc), (-1, 0, 0), [(0.142, 0.033), (0.0, 0.033)], "Paper", seg=36, outward=1)
    o = 0.0335
    c = np.array((0.0, zc))
    for k in range(60):
        a = 2 * math.pi * k / 60
        r0, r1, hw_ = (0.112, 0.134, 0.0035) if k % 5 == 0 else (0.127, 0.134, 0.0011)
        d, n_ = np.array((math.sin(a), math.cos(a))), np.array((math.cos(a), -math.sin(a)))
        wpoly(f, [tuple(c + d * r0 - n_ * hw_), tuple(c + d * r1 - n_ * hw_), tuple(c + d * r1 + n_ * hw_),
                  tuple(c + d * r0 + n_ * hw_)], o, "PlaqueText")
    for ang, ln, hw_, mat, oo in ((360 * (3 + 41 / 60) / 12, 0.07, 0.0055, "PlaqueText", 0.0004),
                                  (360 * 41 / 60, 0.11, 0.0038, "PlaqueText", 0.0008),
                                  (360 * 17 / 60, 0.122, 0.0012, "SnackRed", 0.0012)):
        a = math.radians(ang)
        d, n_ = np.array((math.sin(a), math.cos(a))), np.array((math.cos(a), -math.sin(a)))
        wpoly(f, [tuple(c - d * 0.02 - n_ * hw_), tuple(c + d * ln - n_ * hw_ * 0.5), tuple(c + d * (ln + 0.006)),
                  tuple(c + d * ln + n_ * hw_ * 0.5), tuple(c - d * 0.02 + n_ * hw_)], o + oo, mat)
    s.revolve((0, 0, zc), (-1, 0, 0), [(0.007, 0.033), (0.007, 0.036), (0.0, 0.037)], "Rubber", seg=12, outward=1)
    p.put((at_x, room[3], 0.0), WALL_YAW["N"])


def band(mb, a0, a1, hy, hz, r, off, mat):
    """a strap round a rounded box (its section 2hy x 2hz, corners r, centred on y = 0, z = hz) from x a0 to a1, off
    proud of it"""
    ring, inner = rrect(hy + off, hz + off, r + off, 4), rrect(hy, hz, r, 4)
    k_ = len(ring)
    for k in range(k_):
        k1 = (k + 1) % k_
        (ua, va), (ub, vb) = ring[k], ring[k1]
        mb.face([(a0, ua, va + hz), (a1, ua, va + hz), (a1, ub, vb + hz), (a0, ub, vb + hz)],
                (0, (ua + ub) / 2, (va + vb) / 2), mat, NO_UV[:4])
        for a, sg in ((a0, -1), (a1, 1)):
            mb.face([(a, ua, va + hz), (a, ub, vb + hz), (a, inner[k1][0], inner[k1][1] + hz),
                     (a, inner[k][0], inner[k][1] + hz)], (sg, 0, 0), mat, NO_UV[:4])


def jump_bag(ms, at, yaw):
    """a red EMS jump bag on the floor: reflective stripes round it, handles, a zip, a Star of Life patch"""
    p = Part(ms)
    s = p.s
    L, hy, hz, r = 0.31, 0.17, 0.15, 0.07
    s.bevel_box(-L, L, -hy, hy, 0.0, 2 * hz, r, "BagRed", segs=3)
    for xc in (-0.19, 0.19):
        band(s, xc - 0.022, xc + 0.022, hy, hz, r, 0.003, "Reflector")
    s.bevel_box(-0.24, 0.24, -0.012, 0.012, 2 * hz - 0.002, 2 * hz + 0.004, 0.002, "SanitizerGrey", segs=1)
    s.bevel_box(0.2, 0.215, -0.006, 0.006, 2 * hz + 0.003, 2 * hz + 0.008, 0.001, "Handle", segs=1)
    for sy in (-1, 1):
        sweep(s, fillet([(-0.09, sy * 0.06, 2 * hz - 0.005), (-0.07, sy * 0.045, 2 * hz + 0.07),
                         (0.07, sy * 0.045, 2 * hz + 0.07), (0.09, sy * 0.06, 2 * hz - 0.005)], 0.03, 3),
              0.0085, "Rubber", seg=6)
    sp = Part((p.s, p.f))
    star_of_life(sp.f, 0.0, 0.0, 0.055, 0.031, 0.0, "StarBlue")
    sp.put((0.0, hy + 0.0008, hz), WALL_YAW["S"])      # on its side that looks +y (into the room)
    p.put(at, yaw)


# ---------------------------------------------------------------- the room
def build(room, door, H):
    x0, x1, y0, y1 = room
    d0, d1 = door
    rng = random.Random(SEED)
    ms = (MB(SMOOTH), MB(FLAT))

    # the kitchenette along the north wall, the fridge in its west corner, the trash can at the counter's end, a clock
    cx0, cx1, (sx, sy) = kitchen(ms, room, rng)
    fridge(ms, x0 + 0.02, x0 + 0.77, y1 - 0.03, rng)
    coffee_maker(ms, cx0 + 0.15, y1 - 0.06)
    mug(ms, (cx0 + 0.33, y1 - 0.44, CT), 200)
    paper_towels(ms, (cx0 + 0.5, y1 - 0.16, CT))
    soap(ms, (sx + 0.4, y1 - 0.09, CT))
    radio_charger(ms, (cx1 - 0.8, y1 - 0.28, CT))
    microwave(ms, cx1 - 0.53, cx1 - 0.03, y1 - 0.05)
    trash_can(ms, (cx1 + 0.24, y1 - 0.24, 0.0), rng)
    clock(ms, x1 - 0.42, room)

    # the snack machine against the east wall, the poster south of it, the jump bag in the south-east corner
    vending(ms, (x1, y0 + 3.3, 0.0), rng)
    poster(ms, room, y0 + 1.45)
    jump_bag(ms, (x1 - 0.37, y0 + 0.25, 0.0), 6)

    # the couch along the west wall, the cork board over it
    couch(ms, (x0, y0 + 1.95, 0.0), WALL_YAW["W"], rng)
    cork_board(ms, room, y0 + 1.95, rng)

    # the table in the middle, past the door's swing (straight in from it), its chairs pushed out
    tcx, tcy = (d0 + d1) / 2 - 0.15, y0 + 2.7
    tx0, tx1, ty0, ty1 = tcx - 0.4, tcx + 0.4, tcy - 0.65, tcy + 0.65
    table(ms, tx0, tx1, ty0, ty1)
    chair(ms, (tx0 - 0.27, tcy - 0.33, 0.0), -9)
    chair(ms, (tx0 - 0.21, tcy + 0.36, 0.0), 6)
    chair(ms, (tx1 + 0.24, tcy - 0.3, 0.0), 191)
    chair(ms, (tx1 + 0.3, tcy + 0.37, 0.0), 172)

    # the night's food
    pizza_box(ms, (tcx - 0.13, tcy + 0.3, TZ), 6, rng)
    slice_on_plate(ms, (tcx + 0.26, tcy + 0.17, TZ), 30, rng)
    donut_box(ms, (tcx - 0.15, tcy - 0.33, TZ), -4, rng)
    chip_bag(ms, (tcx + 0.24, tcy - 0.22, TZ), 28, "SnackOrange", rng)
    soda(ms, (tcx + 0.08, tcy - 0.55, TZ), "SodaRed", 30)
    soda(ms, (tcx + 0.34, tcy + 0.42, TZ), "SodaBlue", 0)
    soda(ms, (tcx + 0.3, tcy - 0.52, TZ), "SodaGreen", 70, lying=True)
    mug(ms, (tcx + 0.17, tcy + 0.53, TZ), 140, star=True)
    mug(ms, (tcx - 0.27, tcy - 0.585, TZ), 250)

    return [pruned(ms[0]).smooth_build("SM_BreakRoom"), pruned(ms[1]).build("SM_BreakDetails")]
