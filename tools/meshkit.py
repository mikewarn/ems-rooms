"""The EMS Rooms - building meshes in Blender from faces authored in Unreal's frame (x forward, y right, z up,
metres): MB collects faces (each with a material slot, UVs, a vertex colour) and builds one object; y is flipped and
faces re-wound on the way in, so an FBX from Blender lands in Unreal's frame (and glTF's (x, z, y)).
Used by make_level.py and break_room.py.

Storage (2026-12-08: the level 4x bigger ran the Mac out of memory): flat typed arrays, not a tuple per vertex and a
list per face. Per vertex x, y, z (float64); per corner its vertex and UV (float32, what the mesh keeps); per face its
corner count, slot and colour (an index into a small palette). A quad from face() is ~150 bytes (it was ~1 KB).
face() only stores: whether a face must be re-wound to look along its hint is settled for a batch of faces at once with
numpy (_resolve), the same sums the per-face check did. tube / lathe / revolve make their faces in one go."""
import math
from array import array
from collections import OrderedDict

import bpy
import numpy as np

_DEFCOL = (0.0, 0.0, 0.0, 1.0)
_FLIP = np.diag((1.0, -1.0, 1.0))          # Unreal's frame <-> Blender's
_RESOLVE_EVERY = 1 << 16                    # faces waiting for their winding check, at most
BEVEL_CACHE = True                          # bevel_box from a cached bevelled unit (False: a bmesh bevel per box)


def _ibytes(a):
    return np.ascontiguousarray(a, np.int32).tobytes()


# ---------------------------------------------------------------- mesh building (Unreal frame in, Blender out)
class MB:
    def __init__(self, mats):
        self._mats = mats
        self._mi = {}                       # slot name -> index (checked against mats on use)
        self._cols = [_DEFCOL]              # the colour palette; faces keep an index into it
        self._colix = {_DEFCOL: 0}
        self.texts = None                   # a list: text_raw records its lettering there instead (see text_raw)
        self.clear()

    def clear(self):
        """drop every face and vertex (the slots stay)"""
        self._co = array('d')               # vertices, Blender's frame, x y z
        self._nv = 0
        self._idx = array('i')              # corners' vertex indices, face after face
        self._fsize = array('i')            # corners per face
        self._fmat = array('i')             # slot per face
        self._fcol = array('i')             # palette index per face
        self._uv = array('f')               # u v per corner
        self._pc = array('i')               # the faces from face() still to check: first corner,
        self._pk = array('i')               # corner count,
        self._ph = array('d')               # hint (Blender's frame)

    # ---- bookkeeping
    @property
    def mats(self):
        return self._mats

    @mats.setter
    def mats(self, mats):
        self._mats = mats
        self._mi = {}

    @property
    def nverts(self):
        return self._nv

    @property
    def nfaces(self):
        return len(self._fsize)

    @property
    def verts(self):
        raise AttributeError("MB keeps its vertices in flat arrays now: use nverts, append(), build()")

    @property
    def faces(self):
        raise AttributeError("MB keeps its faces in flat arrays now: use nfaces, append(), remap_materials(), "
                             "prune_materials(), build()")

    def _mat(self, mat):
        i = self._mi.get(mat)
        mats = self._mats
        if i is None or i >= len(mats) or mats[i] != mat:
            i = mats.index(mat)
            self._mi[mat] = i
        return i

    def _col(self, col):
        if col is _DEFCOL:
            return 0
        key = tuple(col)
        i = self._colix.get(key)
        if i is None:
            i = self._colix[key] = len(self._cols)
            self._cols.append(key)
        return i

    # ---- faces
    def face(self, pts, normal, mat, uvs, col=_DEFCOL):
        mi, ci = self._mat(mat), self._col(col)
        co, uv = self._co, self._uv
        n0, u0 = len(co), len(uv)
        co.extend([c for x, y, z in pts for c in (x, -y, z)])
        k = (len(co) - n0) // 3
        uv.extend([c for t in uvs for c in t])
        nu = len(uv) - u0
        if nu != 2 * k or k == 0:
            del co[n0:], uv[u0:]
            raise ValueError("MB.face: %d corners, %d UV values" % (k, nu))
        v0, c0 = self._nv, len(self._idx)
        self._nv = v0 + k
        self._idx.extend(range(v0, v0 + k))
        self._fsize.append(k)
        self._fmat.append(mi)
        self._fcol.append(ci)
        self._pc.append(c0)
        self._pk.append(k)
        self._ph.extend((normal[0], -normal[1], normal[2]))
        if len(self._pk) >= _RESOLVE_EVERY:
            self._resolve()

    def _faces_np(self, P, H, mi):
        """F faces of K corners each (P: F x K x 3, Unreal's frame) on their own vertices, zero UVs, the default
        colour, each to be wound to look along its hint (H: F x 3, Unreal's frame), as face() does"""
        P = np.array(P, np.float64)
        F, K = P.shape[:2]
        if F == 0:
            return
        P[..., 1] = -P[..., 1]
        H = np.array(H, np.float64).reshape(F, 3)
        H[:, 1] = -H[:, 1]
        v0, c0 = self._nv, len(self._idx)
        self._co.frombytes(P.tobytes())
        self._nv = v0 + F * K
        self._idx.frombytes(np.arange(v0, v0 + F * K, dtype=np.int32).tobytes())
        self._fsize.frombytes(_ibytes(np.full(F, K)))
        self._fmat.frombytes(_ibytes(np.full(F, mi)))
        self._fcol.frombytes(bytes(4 * F))
        self._uv.frombytes(bytes(8 * F * K))
        self._pc.frombytes(_ibytes(c0 + K * np.arange(F)))
        self._pk.frombytes(_ibytes(np.full(F, K)))
        self._ph.frombytes(H.tobytes())
        if len(self._pk) >= _RESOLVE_EVERY:
            self._resolve()

    def _raw_np(self, V, sizes, flat, mi):
        """faces on new vertices V (n x 3, Blender's frame): sizes[i] corners each, flat their indices into V; zero
        UVs, the default colour, wound as given"""
        V = np.ascontiguousarray(V, np.float64).reshape(-1, 3)
        base = self._nv
        self._co.frombytes(V.tobytes())
        self._nv = base + len(V)
        nf = len(sizes)
        self._idx.frombytes(_ibytes(np.asarray(flat, np.int64) + base))
        self._fsize.frombytes(_ibytes(sizes))
        self._fmat.frombytes(_ibytes(np.full(nf, mi)))
        self._fcol.frombytes(bytes(4 * nf))
        self._uv.frombytes(bytes(8 * len(flat)))

    def _resolve(self):
        """re-wind the waiting faces from face() whose Newell normal points away from their hint: their corners
        (vertices, UVs) reversed, as face() did one face at a time"""
        nf = len(self._pk)
        if not nf:
            return
        starts = np.frombuffer(self._pc, np.int32).astype(np.int64)
        sizes = np.frombuffer(self._pk, np.int32).astype(np.int64)
        H = np.frombuffer(self._ph, np.float64).reshape(-1, 3)
        idx = np.frombuffer(self._idx, np.int32)
        co = np.frombuffer(self._co, np.float64).reshape(-1, 3)
        uv = np.frombuffer(self._uv, np.float32).reshape(-1, 2)
        local = np.zeros(nf, np.int64)                     # each face's first corner among the gathered ones
        np.cumsum(sizes[:-1], out=local[1:])
        total = int(sizes.sum())
        fid = np.repeat(np.arange(nf), sizes)
        j = np.arange(total) - local[fid]                  # the corner's place in its face
        corner = starts[fid] + j
        vid = idx[corner]
        P = co[vid]
        cen = np.add.reduceat(P, local, axis=0) / sizes[:, None]
        nxt = np.arange(1, total + 1)
        nxt[local + sizes - 1] = local
        c = cen[fid]
        newell = np.add.reduceat(np.cross(P - c, P[nxt] - c), local, axis=0)
        d = newell[:, 0] * H[:, 0] + newell[:, 1] * H[:, 1] + newell[:, 2] * H[:, 2]
        flip = d < 0
        if flip.any():
            m = flip[fid]                                   # the corners of the faces to re-wind
            src = (local[fid] + sizes[fid] - 1 - j)[m]      # each takes its mirror in the face
            co[vid[m]] = P[src]                             # (a face from face() owns its vertices)
            uv[corner[m]] = uv[corner[src]]
        del starts, sizes, H, idx, co, uv
        self._pc, self._pk, self._ph = array('i'), array('i'), array('d')

    def box(self, x0, x1, y0, y1, z0, z1, mat, uv, skip=("top", "bottom"), col=_DEFCOL):
        sides = {
            "x0": ([(x0, y0, z0), (x0, y1, z0), (x0, y1, z1), (x0, y0, z1)], (-1, 0, 0)),
            "x1": ([(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)], (1, 0, 0)),
            "y0": ([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], (0, -1, 0)),
            "y1": ([(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], (0, 1, 0)),
            "bottom": ([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], (0, 0, -1)),
            "top": ([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], (0, 0, 1)),
        }
        for k, (pts, n) in sides.items():
            if k not in skip:
                self.face(pts, n, mat(pts, n) if callable(mat) else mat, [uv(p, n) for p in pts], col)

    def tube(self, p0, p1, r, mat, seg=16):
        """a round bar from p0 to p1 (smooth it with smooth_build)"""
        mi = self._mat(mat)
        a, b = np.array(p0, float), np.array(p1, float)
        ax = (b - a) / np.linalg.norm(b - a)
        u = np.cross(ax, (0, 0, 1) if abs(ax[2]) < 0.9 else (1, 0, 0))
        u /= np.linalg.norm(u)
        v = np.cross(ax, u)
        cs, sn = _trig(seg, np)
        ring = cs[:, None] * u + sn[:, None] * v
        q0, q1 = ring, np.roll(ring, -1, axis=0)
        self._faces_np(np.stack([a + r * q0, a + r * q1, b + r * q1, b + r * q0], axis=1), (q0 + q1) / 2, mi)
        self._faces_np(np.stack([a + r * ring, b + r * ring]), np.stack([-1 * ax, 1 * ax]), mi)     # the caps

    def raw(self, verts, faces, mat):
        """geometry already in Blender's frame (text from a font curve, a bevelled box)"""
        faces = [list(f) for f in faces]
        self._raw_np(np.array(verts, np.float64).reshape(-1, 3), [len(f) for f in faces],
                     [k for f in faces for k in f], self._mat(mat))

    def lathe(self, centre, profile, mat, seg=24):
        """a profile [(r, dz)] turned round a vertical axis at centre (smooth it with smooth_build)"""
        mi = self._mat(mat)
        cx, cy, cz = centre
        cs, sn = _trig(seg, math)
        rings = np.array([np.stack([cx + r * cs, cy + r * sn, np.full(seg, cz + dz)], axis=1) for r, dz in profile])
        if len(profile) > 1:
            a, b = rings[:-1], rings[1:]
            q = np.stack([a, np.roll(a, -1, axis=1), np.roll(b, -1, axis=1), b], axis=2).reshape(-1, 4, 3)
            c = (q[:, 0] + q[:, 1] + q[:, 2] + q[:, 3]) / 4
            self._faces_np(q, np.stack([c[:, 0] - cx, c[:, 1] - cy, np.full(len(c), -0.3)], axis=1), mi)
        if profile[-1][0] > 1e-6:
            self._faces_np(rings[-1][None], [(0, 0, -1)], mi)

    def build(self, name):
        self._resolve()
        nv, nf, nl = self._nv, len(self._fsize), len(self._idx)
        me = bpy.data.meshes.new(name)
        me.vertices.add(nv)                 # as from_pydata(verts, [], faces) did, from the arrays
        me.loops.add(nl)
        me.polygons.add(nf)
        sizes = np.frombuffer(self._fsize, np.int32)
        if nv:
            me.vertices.foreach_set("co", np.frombuffer(self._co, np.float64).astype(np.float32))
        if nf:
            starts = np.zeros(nf, np.int32)
            np.cumsum(sizes[:-1], out=starts[1:])
            me.polygons.foreach_set("loop_start", starts)
            del starts
            me.loops.foreach_set("vertex_index", np.frombuffer(self._idx, np.int32))
        me.shade_flat()
        if nf:
            me.update(calc_edges=True, calc_edges_loose=False)
        for m in self.mats:
            me.materials.append(material(m))
        uvl = me.uv_layers.new(name="UVMap")
        col = me.color_attributes.new("Col", 'BYTE_COLOR', 'CORNER')
        me.polygons.foreach_set("material_index", np.frombuffer(self._fmat, np.int32))
        uvl.data.foreach_set("uv", np.frombuffer(self._uv, np.float32))
        cols = np.empty((nl, 4), np.float32)
        if len(self._cols) == 1:
            cols[:] = self._cols[0]
        else:
            cols[:] = np.array(self._cols, np.float32)[np.repeat(np.frombuffer(self._fcol, np.int32), sizes)]
        col.data.foreach_set("color", cols.ravel())
        del cols, sizes
        me.validate()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob

    def revolve(self, c, axis, profile, mat, seg=32, outward=-1):
        """a profile [(r, d)] turned round an axis through c (d along the axis). Order the profile so that, with
        outward = -1, it runs down the axis and inward (a dome hanging from a ceiling, axis +z); with outward = +1,
        out along the axis and inward (a knob on a wall, axis the wall's facing). A last ring of r > 0 is capped."""
        mi = self._mat(mat)
        c, ax = np.array(c, float), np.array(axis, float) / np.linalg.norm(axis)
        u = np.cross(ax, (0, 0, 1) if abs(ax[2]) < 0.9 else (1, 0, 0))
        u /= np.linalg.norm(u)
        v = np.cross(ax, u)
        cs, sn = _trig(seg, math)
        dirs = cs[:, None] * u + sn[:, None] * v
        rad = (dirs + np.roll(dirs, -1, axis=0)) / 2
        rings = [c + ax * d + r * dirs for r, d in profile]
        P, H = [], []
        for (r0, d0), (r1, d1), a, b in zip(profile, profile[1:], rings, rings[1:]):
            dr, dd = r1 - r0, d1 - d0
            if dr == 0 and dd == 0:
                continue
            P.append(np.stack([a, np.roll(a, -1, axis=0), np.roll(b, -1, axis=0), b], axis=1))
            H.append(outward * (rad * dd - ax * dr))
        if P:
            self._faces_np(np.concatenate(P), np.concatenate(H), mi)
        r_last, d_last = profile[-1]
        if r_last > 1e-6:
            dd = profile[-1][1] - profile[-2][1]
            self._faces_np(rings[-1][None], (ax * (1 if dd > 0 else -1))[None], mi)

    def bevel_box(self, x0, x1, y0, y1, z0, z1, r, mat, segs=3):
        """a box (Unreal's frame) with every edge rounded to radius r"""
        r = min(r, (x1 - x0) / 2.01, (y1 - y0) / 2.01, (z1 - z0) / 2.01)
        lo, hi = np.array((x0, -y1, z0)), np.array((x1, -y0, z1))
        if not BEVEL_CACHE:
            self._bevel_box_bmesh(lo, hi, r, mat, segs)
            return
        side, off, sizes, flat = _bevel_unit(r, segs)
        V = np.where(side, lo + 1.0 * (hi - lo), lo) + off      # (the far corner as the bmesh path puts it)
        self._raw_np(V, sizes, flat, self._mat(mat))

    def _bevel_box_bmesh(self, lo, hi, r, mat, segs):
        import bmesh
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v_ in bm.verts:
            v_.co = tuple(lo + (np.array(v_.co) + 0.5) * (hi - lo))
        if r > 1e-5:
            bmesh.ops.bevel(bm, geom=list(bm.verts) + list(bm.edges), offset=r, offset_type='OFFSET',
                            segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True)
        bm.verts.index_update()
        self.raw([tuple(v_.co) for v_ in bm.verts], [[v_.index for v_ in f.verts] for f in bm.faces], mat)
        bm.free()

    def smooth_build(self, name):
        """build, weld the shared corners and smooth-shade (round bars)"""
        import bmesh
        ob = self.build(name)
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bm.to_mesh(ob.data)
        bm.free()
        ob.data.shade_smooth()
        ob.data.set_sharp_from_angle(angle=math.radians(50))
        return ob

    # ---- one builder into another; slots
    def append(self, other, R=None, t=None):
        """other's faces into this one, turned by R (3 x 3) and then moved by t, both in Unreal's frame; slots matched
        by name (each slot other's faces use must be in this one's mats). other is left as it was (clear() it)"""
        if other._nv == 0:
            return
        other._resolve()
        V = np.frombuffer(other._co, np.float64).reshape(-1, 3)
        if R is not None or t is not None:
            M = _FLIP @ (np.eye(3) if R is None else np.asarray(R, float)) @ _FLIP
            V = V @ M.T + _FLIP @ np.array((0.0, 0.0, 0.0) if t is None else t, float)
        fmat = np.frombuffer(other._fmat, np.int32)
        lut = np.zeros(max(len(other.mats), 1), np.int32)
        for k in np.unique(fmat):
            lut[k] = self._mat(other.mats[k])
        clut = np.array([self._col(cc) for cc in other._cols], np.int32)
        base = self._nv
        self._co.frombytes(np.ascontiguousarray(V, np.float64).tobytes())
        self._nv = base + other._nv
        self._idx.frombytes(_ibytes(np.frombuffer(other._idx, np.int32).astype(np.int64) + base))
        self._fsize.frombytes(other._fsize.tobytes())
        self._fmat.frombytes(_ibytes(lut[fmat]))
        self._fcol.frombytes(_ibytes(clut[np.frombuffer(other._fcol, np.int32)]))
        self._uv.frombytes(other._uv.tobytes())
        del V, fmat

    def remap_materials(self, mats):
        """make mats (a new list) the slots, every face keeping its material by name"""
        fm = np.frombuffer(self._fmat, np.int32)
        lut = np.zeros(max(len(self._mats), 1), np.int32)
        for k in np.unique(fm):
            lut[k] = mats.index(self._mats[k])
        fm[:] = lut[fm]
        del fm
        self.mats = list(mats)
        return self

    def prune_materials(self):
        """drop the slots no face uses (the rest keep their order)"""
        fm = np.frombuffer(self._fmat, np.int32)
        used = np.unique(fm)
        lut = np.zeros(max(len(self._mats), 1), np.int32)
        lut[used] = np.arange(len(used))
        fm[:] = lut[fm]
        del fm
        self.mats = [self._mats[k] for k in used]
        return self


_TRIG = {}


def _trig(seg, lib):
    """cos and sin of 2 pi k / seg (k = 0..seg-1) as lib's (numpy's or math's) scalar functions give them"""
    key = (seg, lib.__name__)
    if key not in _TRIG:
        _TRIG[key] = (np.array([float(lib.cos(2 * math.pi * k / seg)) for k in range(seg)]),
                      np.array([float(lib.sin(2 * math.pi * k / seg)) for k in range(seg)]))
    return _TRIG[key]


_BEVEL = {}


def _bevel_unit(r, segs):
    """a box bevelled once by bmesh (radius r, segs segments), kept as, per vertex, the box corner it belongs to
    (which side on each axis) and its offset from that corner: every vertex of a bevelled box lies within r of a
    corner, so any box with that radius is where(side, hi, lo) + offset"""
    rk = round(r, 10) if r > 1e-5 else 0.0          # (radii clamped to thin boxes carry the coordinates' noise)
    key = (rk, segs if rk else 0)
    e = _BEVEL.get(key)
    if e is None:
        import bmesh
        if len(_BEVEL) > 4096:
            _BEVEL.clear()
        L = 1.0 + 8.0 * rk
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v_ in bm.verts:
            v_.co = tuple((np.array(v_.co) + 0.5) * L)
        if rk:
            bmesh.ops.bevel(bm, geom=list(bm.verts) + list(bm.edges), offset=rk, offset_type='OFFSET',
                            segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True)
        bm.verts.index_update()
        co = np.array([v_.co[:] for v_ in bm.verts], np.float64)
        faces = [[v_.index for v_ in f.verts] for f in bm.faces]
        bm.free()
        side = co > L / 2
        e = _BEVEL[key] = (side, co - np.where(side, L, 0.0), np.array([len(f) for f in faces], np.int32),
                           np.array([k for f in faces for k in f], np.int32))
    return e


def material(name):
    m = bpy.data.materials.get("BR_" + name) or bpy.data.materials.new("BR_" + name)
    return m


def flat_uv(p, n):
    return (0.0, 0.0)


def metre_uv(p, n):
    if abs(n[2]) > 0.5:
        return (p[0], p[1])
    u = p[1] if abs(n[0]) > 0.5 else p[0]
    return (u, p[2])


# ---------------------------------------------------------------- lettering
_TEXT = OrderedDict()           # (body, size, res, thick) -> its glyphs' mesh (co, corners per face, corners): the
_TEXT_BUDGET = 64 << 20         # latest strings, up to this many bytes
_TEXT_BYTES = [0]
_TEXT_OB = []                   # one font curve and its object, in no scene, reused for every string


def _text_object():
    if _TEXT_OB:
        try:
            _TEXT_OB[0].name
            return _TEXT_OB[0]
        except ReferenceError:              # (freed with the file, e.g. read_factory_settings)
            _TEXT_OB.clear()
    ob = bpy.data.objects.new("MB_text", bpy.data.curves.new("MB_text", 'FONT'))
    _TEXT_OB.append(ob)
    return ob


def _glyphs(body, size, res, thick):
    """a string's glyph mesh as its font curve makes it. Object.to_mesh() on an object in no scene gives the mesh the
    scene's depsgraph gave (checked: the same vertices, faces and order) without linking anything, evaluating the
    scene or making and removing data-blocks: that was ~3 ms a string, this ~0.7"""
    key = (body, size, res, thick)
    e = _TEXT.get(key)
    if e is not None:
        _TEXT.move_to_end(key)
        return e
    ob = _text_object()
    cu = ob.data
    cu.body = body
    cu.size = size
    cu.resolution_u = res                              # the glyphs' curve steps (12 is Blender's)
    cu.extrude = thick / 2
    cu.align_x, cu.align_y = 'CENTER', 'CENTER'
    cu.fill_mode = 'BOTH'
    cu.space_line = 0.9
    me = ob.to_mesh()
    try:
        co = np.zeros(len(me.vertices) * 3)
        me.vertices.foreach_get("co", co)
        sizes = np.zeros(len(me.polygons), np.int32)
        me.polygons.foreach_get("loop_total", sizes)
        flat = np.zeros(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", flat)
    finally:
        ob.to_mesh_clear()
    e = _TEXT[key] = (co.reshape(-1, 3), sizes, flat)
    _TEXT_BYTES[0] += co.nbytes + sizes.nbytes + flat.nbytes
    while _TEXT_BYTES[0] > _TEXT_BUDGET and len(_TEXT) > 1:
        _TEXT_BYTES[0] -= sum(a.nbytes for a in _TEXT.popitem(last=False)[1])
    return e


def text_extent(body, size, res=12):
    """a string's width and height (m) as text_raw lays it"""
    co = _glyphs(body, size, res, 0.0)[0]
    if not len(co):
        return 0.0, 0.0
    return float(np.ptp(co[:, 0])), float(np.ptp(co[:, 1]))


def fit_text(body, size, w, h, res=12):
    """body at size, or smaller so that it fits in w x h (m); broken onto two lines at the space nearest its middle
    when one line would come out under 85 % of size and two are bigger. Returns (body, size)"""
    def fit(b):
        ew, eh = text_extent(b, 1.0, res)
        return min(size, w / max(ew, 1e-9), h / max(eh, 1e-9))
    best = (body, fit(body))
    words = body.split(" ")
    if best[1] < 0.85 * size and len(words) > 1:
        k = min(range(1, len(words)), key=lambda i: abs(len(" ".join(words[:i])) - len(" ".join(words[i:]))))
        two = " ".join(words[:k]) + "\n" + " ".join(words[k:])
        if fit(two) > best[1]:
            best = (two, fit(two))
    return best


def text_raw(mb, body, size, centre, n, mat, thick=0.002, out=0.0, res=12):
    """white letters (a font curve) on a wall-facing plate: centre in Unreal's frame, n the plate's facing (toward
    the viewer), lying out from centre along n.
    Into a builder with a `texts` list, the lettering isn't geometry: it's recorded there (its text, size, the middle of
    its face, n, its slot, its width and height as it would lie) and the game draws it from a font texture (src/signs.js;
    user 2026-12-10, a quality check on the signs: as geometry, strokes thinner than a pixel dropped out, whole letters
    at a time, at the lower resolutions the game drops to)"""
    if mb.texts is not None:
        nu = np.array(n, float)
        at = np.array(centre, float) + nu * (out + thick)
        w, h = text_extent(body, size, res)
        mb.texts.append(dict(text=body, size=size, at=tuple(float(v) for v in at), n=tuple(float(v) for v in nu),
                             ink=mat, w=w, h=h))
        return
    co, sizes, flat = _glyphs(body, size, res, thick)
    nu = np.array(n, float)
    right = np.cross((0, 0, 1), -nu)                        # the viewer's right, in Unreal's frame
    to_b = np.array((1, -1, 1))
    rb, ub, nb = right * to_b, np.array((0, 0, 1.0)), nu * to_b
    c = (np.array(centre) + nu * (out + thick / 2)) * to_b
    verts = c + co[:, :1] * rb + co[:, 1:2] * ub + co[:, 2:3] * nb
    mb._raw_np(verts, sizes, flat, mb._mat(mat))
