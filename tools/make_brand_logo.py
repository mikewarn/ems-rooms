"""The EMS Rooms - the rave's LED wall: the user's Burnout Badge Co logo as textures for it (Blender's Python, for
numpy; ~5 s). `npm run brand`

The user (2026-12-10): visuals for the LED wall "that have colors and elements that support this logo. Its okay to use
each logo at least once in a visual, but id like the elements in the visuals to match the color pallet of the logo".
The source: source/brand/BurnoutBadgeCo.png (their company's logo, from the Unreal project's Asset Drop/Logos; not in
the repo, see .gitignore): 2000 x 2000 RGBA, the logo in its middle third on a clear canvas: the badge on the left, the
stencil wordmark "BURNOUT / BADGE CO" on the right.

Writes public/assets/rave/ (src/ledbrand.js samples them):
  brand_logo.png   the full logo (badge and wordmark), cropped to its alpha with a clear margin (MARGIN), 512 px wide
  brand_badge.png  the badge alone (the logo's left part, up to the gap before the wordmark), cropped tight to its
                   alpha (every texel of ink, its white outline's soft edge included; no margin), exactly 512 px wide
                   (its long side), the height to the whole texel that covers the ink. Also the DJ booth's front
                   decal (the user, 2026-12-10: the badge there in place of the Star of Life), 0.6-0.7 m across
Each resampled by area (in linear light, alpha premultiplied: a box filter of the source's pixels), its colours bled
into the clear texels (push-pull) so that the mipmaps don't fringe, 8-bit RGBA PNG (written here: zlib, the row
filters that pack smallest).

Printed: the palette (the means of the logo's flat colours), each texture's size, and the UV rects src/ledbrand.js
uses (the badge in its texture, the wordmark's two rows in the logo's): if the source changes, copy them over.
"""
import os
import struct
import sys
import zlib

import bpy
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "source", "brand", "BurnoutBadgeCo.png")
OUT_DIR = os.path.join(ROOT, "public", "assets", "rave")
WIDTH = 512          # each texture's width (the long side of both)
MARGIN = 0.03        # the logo's clear margin, of its width (mips sample past the edge without clamping on ink)
ALPHA_CUT = 0.5      # a source pixel counts as ink above this alpha (for the crops and the gap)
BLEED_NEAR = 8       # texels round the ink bled smoothly; past them, flat blocks of BLEED_BLOCK texels (smaller files)
BLEED_BLOCK = 16
# the logo's flat colours, roughly (sRGB 0-255): the clusters whose means are printed as the palette
SEEDS = {"navy": (0x13, 0x20, 0x3D), "red": (0xB0, 0x4A, 0x4A), "slate": (0x46, 0x5C, 0x87), "white": (255, 255, 255),
         "black": (0, 0, 0)}


def log(*a):
    print("[brand]", *a)
    sys.stdout.flush()


def to_linear(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(np.asarray(c, dtype=np.float64), 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def load(path):
    """The PNG as float RGBA, top row first, its colours as stored (sRGB)."""
    img = bpy.data.images.load(path)
    img.colorspace_settings.name = "Non-Color"     # the values as stored: no conversion
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1].astype(np.float64)
    bpy.data.images.remove(img)
    return np.clip(px, 0.0, 1.0)


def runs(mask):
    """[(first, last)] of the True runs in a 1D mask."""
    m = np.concatenate([[False], mask, [False]]).astype(np.int8)
    d = np.diff(m)
    return list(zip(np.where(d == 1)[0], np.where(d == -1)[0] - 1))


def box_weights(n_out, n_in, x0, scale):
    """An n_out x n_in matrix: output texel i averages the source over [x0 + i / scale, x0 + (i + 1) / scale) (source
    texels outside 0..n_in count as clear)."""
    W = np.zeros((n_out, n_in))
    for i in range(n_out):
        a = x0 + i / scale
        b = x0 + (i + 1) / scale
        lo = max(int(np.floor(a)), 0)
        hi = min(int(np.ceil(b)), n_in)
        for j in range(lo, hi):
            cover = min(b, j + 1) - max(a, j)
            if cover > 0:
                W[i, j] = cover * scale
    return W


def resample(px, x0, y0, x1, y1, width):
    """The source rect [x0, x1) x [y0, y1) (pixels, top-down; may run past the canvas) to `width` texels across, by
    area: premultiplied linear colour and alpha averaged. Returns straight-alpha linear RGBA (h, w, 4), top row first,
    and the scale (texels a source pixel)."""
    scale = width / (x1 - x0)
    height = int(np.ceil((y1 - y0) * scale - 1e-6))        # the rect's height up to a whole number of texels, centred
    yc = (y0 + y1) / 2
    y0 = yc - height / scale / 2
    lin = to_linear(px[..., :3])
    a = px[..., 3:4]
    pre = np.concatenate([lin * a, a], -1)
    Wy = box_weights(height, px.shape[0], y0, scale)
    Wx = box_weights(width, px.shape[1], x0, scale)
    out = (Wy @ pre.reshape(pre.shape[0], -1)).reshape(height, pre.shape[1], 4)
    out = np.tensordot(Wx, out, axes=([1], [1])).transpose(1, 0, 2)
    alpha = np.clip(out[..., 3:4], 0.0, 1.0)
    rgb = np.where(alpha > 1e-6, out[..., :3] / np.maximum(alpha, 1e-6), 0.0)
    return np.concatenate([np.clip(rgb, 0.0, 1.0), alpha], -1), scale, y0


def bleed(img, near=BLEED_NEAR, block=BLEED_BLOCK):
    """Fill the clear texels' colours from the ink round them (push-pull: an alpha-weighted pyramid, each level's holes
    from the coarser one), so that mipmaps and bilinear taps at the edges don't pull in black. Past `near` texels from
    any ink, the pyramid's coarse level (block x block texels of one colour: smaller PNGs; mips that far down blend
    them in at a few % alpha at most)."""
    rgb = img[..., :3]
    w0 = img[..., 3]
    levels = [(rgb * w0[..., None], w0)]
    while max(levels[-1][1].shape) > 1:
        c, w = levels[-1]
        h, wd = w.shape
        H, Wd = (h + 1) // 2 * 2, (wd + 1) // 2 * 2
        c = np.pad(c, ((0, H - h), (0, Wd - wd), (0, 0)))
        w = np.pad(w, ((0, H - h), (0, Wd - wd)))
        c = c.reshape(H // 2, 2, Wd // 2, 2, 3).mean((1, 3))
        w = w.reshape(H // 2, 2, Wd // 2, 2).mean((1, 3))
        levels.append((c, w))
    c, w = levels[-1]
    fill = c / np.maximum(w, 1e-9)[..., None]
    coarse = fill
    for li in range(len(levels) - 2, -1, -1):              # level li: 2^li texels a side
        c, w = levels[li]
        h, wd = w.shape
        up = np.repeat(np.repeat(fill, 2, 0), 2, 1)[:h, :wd]
        k = np.clip(w, 0.0, 1.0)[..., None]
        own = c / np.maximum(w, 1e-9)[..., None]
        fill = np.where(w[..., None] > 1e-9, k * own + (1 - k) * up, up)
        if 2 ** li == block:
            coarse = fill
    clear = img[..., 3] < 0.5 / 255
    ink = ~clear
    for _ in range(near):                                   # the texels within `near` of ink (a 3 x 3 dilation each step)
        grown = ink.copy()
        grown[1:] |= ink[:-1]
        grown[:-1] |= ink[1:]
        grown[:, 1:] |= grown[:, :-1].copy()
        grown[:, :-1] |= grown[:, 1:].copy()
        ink = grown
    far = clear & ~ink
    h, wd = clear.shape
    blocks = np.repeat(np.repeat(coarse, block, 0), block, 1)[:h, :wd]
    out = img.copy()
    out[clear, :3] = fill[clear]
    out[far, :3] = blocks[far]
    return out


def write_png(path, rgba8):
    """8-bit RGBA PNG. Row filters: whichever compresses smallest of the usual heuristic (each row's filter the one with
    the smallest sum of |bytes|) and each of the five filters for every row (flat-coloured art like this logo often
    packs best unfiltered)."""
    h, w, _ = rgba8.shape
    x = rgba8.reshape(h, w * 4).astype(np.int16)
    left = np.zeros_like(x)
    left[:, 4:] = x[:, :-4]
    up = np.zeros_like(x)
    up[1:] = x[:-1]
    ul = np.zeros_like(x)
    ul[1:, 4:] = x[:-1, :-4]
    pa = np.abs(up - ul)
    pb = np.abs(left - ul)
    pc = np.abs(left + up - 2 * ul)
    paeth = np.where((pa <= pb) & (pa <= pc), left, np.where(pb <= pc, up, ul))
    cands = [x, x - left, x - up, x - (left + up) // 2, x - paeth]
    cands = [(c % 256).astype(np.uint8) for c in cands]
    cost = np.stack([np.abs(c.astype(np.int8).astype(np.int32)).sum(1) for c in cands])
    best = None
    for pick in [cost.argmin(0)] + [np.full(h, f) for f in range(5)]:
        raw = b"".join(bytes([int(f)]) + cands[f][r].tobytes() for r, f in enumerate(pick))
        z = zlib.compress(raw, 9)
        if best is None or len(z) < len(best):
            best = z

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", best) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)
    return len(png)


def save(name, img):
    """Straight-alpha linear RGBA -> sRGB 8-bit PNG; read back through Blender as a check."""
    rgb8 = np.round(to_srgb(img[..., :3]) * 255).astype(np.uint8)
    a8 = np.round(np.clip(img[..., 3:4], 0, 1) * 255).astype(np.uint8)
    rgba8 = np.concatenate([rgb8, a8], -1)
    path = os.path.join(OUT_DIR, name)
    size = write_png(path, rgba8)
    back = np.round(load(path) * 255).astype(np.int32)
    err = np.abs(back - rgba8.astype(np.int32)).max()
    h, w = a8.shape[:2]
    log("%s: %d x %d, %.1f KB (read back: max diff %d)" % (name, w, h, size / 1024, err))
    if err > 1:
        raise RuntimeError("%s didn't read back as written" % name)
    return w, h


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    px = load(SRC)
    H, W = px.shape[:2]
    ink = px[..., 3] > ALPHA_CUT
    ys = np.where(ink.any(1))[0]
    xs = np.where(ink.any(0))[0]
    bx0, bx1, by0, by1 = int(xs.min()), int(xs.max() + 1), int(ys.min()), int(ys.max() + 1)
    log("source %d x %d; the logo's ink x %d-%d, y %d-%d" % (W, H, bx0, bx1, by0, by1))

    # ---- the palette: each seed's cluster (within 18 of it), then the mean of those within 6 of the cluster's median
    flat = px[px[..., 3] > 0.999][:, :3] * 255
    log("palette (sRGB, then linear):")
    for name, seed in SEEDS.items():
        near = flat[np.linalg.norm(flat - np.array(seed), axis=1) < 18]
        med = np.median(near, 0)
        m = flat[np.linalg.norm(flat - med, axis=1) < 6].mean(0)
        srgb = np.clip(np.round(m), 0, 255).astype(int)
        lin = to_linear(srgb / 255.0)
        log("  %-6s #%02X%02X%02X  linear (%.4f, %.4f, %.4f)  %d px" % ((name, *srgb, *lin, len(near))))

    # ---- the badge: the ink left of the gap before the wordmark (the emptiest column in 35-55 % across the logo)
    cols = ink[by0:by1].sum(0)
    lo, hi = int(bx0 + 0.35 * (bx1 - bx0)), int(bx0 + 0.55 * (bx1 - bx0))
    gap = lo + int(np.argmin(cols[lo:hi]))
    if cols[gap] > 0:
        log("warning: no clear column between the badge and the wordmark (the least ink: %d px at x %d)" % (cols[gap], gap))
    badge_ink = ink[:, bx0:gap]
    gx1 = bx0 + np.where(badge_ink.any(0))[0].max() + 1
    gys = np.where(badge_ink.any(1))[0]
    gy0, gy1 = gys.min(), gys.max() + 1
    # its tight crop: every pixel with any alpha (the outline's antialiased edge too), left of the gap
    any_a = px[:, :gap, 3] > 0.5 / 255
    txs, tys = np.where(any_a.any(0))[0], np.where(any_a.any(1))[0]
    tight = (int(txs.min()), int(tys.min()), int(txs.max() + 1), int(tys.max() + 1))
    log("badge's tight crop (any alpha): x %d-%d, y %d-%d (%d x %d px)" % (tight[0], tight[2], tight[1], tight[3],
                                                                            tight[2] - tight[0], tight[3] - tight[1]))
    # the wordmark and its two rows ("BURNOUT", "BADGE CO"): split at the clear rows between them
    word = ink[:, gap:bx1]
    wx0 = gap + np.where(word.any(0))[0].min()
    wrows = runs(word.any(1))
    if len(wrows) != 2:
        log("warning: the wordmark has %d rows of ink, not 2: %s" % (len(wrows), wrows))
    rows = []
    for r0, r1 in wrows[:2]:
        rx = np.where(word[r0:r1 + 1].any(0))[0]
        rows.append((int(gap + rx.min()), int(r0), int(gap + rx.max() + 1), int(r1 + 1)))
    log("badge x %d-%d, y %d-%d; wordmark from x %d, rows %s" % (bx0, gx1, gy0, gy1, wx0, rows))

    # ---- the textures
    def crop(x0, y0, x1, y1):
        m = MARGIN * (x1 - x0)
        return x0 - m, y0 - m, x1 + m, y1 + m

    def uv_rect(r, at):
        """A source rect (x0, y0, x1, y1, top-down px) in a texture's UVs (v up, as three.js's flipY loads it)."""
        sx0, sy0, scale, tw, th = at
        u0 = (r[0] - sx0) * scale / tw
        u1 = (r[2] - sx0) * scale / tw
        v1 = 1 - (r[1] - sy0) * scale / th
        v0 = 1 - (r[3] - sy0) * scale / th
        return u0, v0, u1, v1

    out = {}
    alone = px.copy()                                       # the badge alone: the wordmark's ink cleared
    alone[:, gap:, 3] = 0.0
    for name, src, rect in (("brand_logo.png", px, crop(bx0, by0, bx1, by1)), ("brand_badge.png", alone, tight)):
        img, scale, y0 = resample(src, rect[0], rect[1], rect[2], rect[3], WIDTH)
        img[img[..., 3] < 0.5 / 255, 3] = 0.0              # no alpha dust (it would round to 0 anyway)
        img = bleed(img)
        tw, th = save(name, img)
        out[name] = (rect[0], y0, scale, tw, th)
        log("  %s: %d x %d, aspect %.4f (width / height)" % (name, tw, th, tw / th))

    def vec4(r):
        return "vec4(%.4f, %.4f, %.4f, %.4f)" % r

    lg, bg = out["brand_logo.png"], out["brand_badge.png"]
    log("for src/ledbrand.js (UV rects: u0, v0, u1, v1):")
    log("  BR_LOGO_TEX = vec2(%d.0, %d.0), BR_BADGE_TEX = vec2(%d.0, %d.0)" % (lg[3], lg[4], bg[3], bg[4]))
    log("  the logo's ink in its texture:  " + vec4(uv_rect((bx0, by0, bx1, by1), lg)))
    log("  the badge's ink in its texture: " + vec4(uv_rect((bx0, gy0, gx1, gy1), bg)))
    log("  the badge in the logo's:        " + vec4(uv_rect((bx0, gy0, gx1, gy1), lg)))
    for i, r in enumerate(rows):
        log("  wordmark row %d in the logo's:   %s  (%.3f wide a unit high)" % (i, vec4(uv_rect(r, lg)),
                                                                             (r[2] - r[0]) / (r[3] - r[1])))


main()
