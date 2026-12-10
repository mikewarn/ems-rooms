# python3 tools/make_title.py: the start screen's stars and title (index.html's .stars and .title SVGs, pasted in).
# The title: THE EMS / ROOMS in block stencil letters (cap height 100, strokes 22-24, cuts 6), drawn
# like the Burnout Badge Co logo's lettering: a fill, a clear line round it, an outline outside that (an SVG mask)
import math
G = {
 'T': (76, ["M4,0H72Q76,0 76,4V22H0V4Q0,0 4,0Z", "M26,28H50V100H26Z"]),
 'H': (76, ["M0,0H24V100H0Z", "M52,0H76V100H52Z", "M30,39H46V61H30Z"]),
 'E': (64, ["M0,0H24V100H0Z", "M30,0H64V22H30Z", "M30,39H58V61H30Z", "M30,78H64V100H30Z"]),
 'M': (92, ["M0,0H24V100H0Z", "M68,0H92V100H68Z", "M30,0H41L46,16L51,0H62V16L52,62H40L30,16Z"]),
 'S': (70, ["M70,0V22H24V39H40V61H18Q0,61 0,43V18Q0,0 18,0Z",
            "M46,39H52Q70,39 70,57V82Q70,100 52,100H0V78H46Z"]),
 'R': (72, ["M0,0H24V100H0Z", "M30,0H52Q72,0 72,20V38Q72,58 52,58H30V38H48V20H30Z", "M36,64H54L72,100H52Z"]),
 'O': (76, ["M35,0V22H24V78H35V100H22Q0,100 0,78V22Q0,0 22,0Z", "M41,0H54Q76,0 76,22V78Q76,100 54,100H41V78H52V22H41Z"]),
}
TRACK, SPACE = 10, 26
def line(text):
    out, x = [], 0.0
    for ch in text:
        if ch == ' ':
            x += SPACE
            continue
        w, paths = G[ch]
        out += ['<path transform="translate(%g 0)" d="%s"/>' % (x, d) for d in paths]
        x += w + TRACK
    return out, x - TRACK
l1, w1 = line("THE EMS")
l2, w2 = line("ROOMS")
k = w1 / w2
y2 = 116
H = y2 + 100 * k
pad = 9
vb = (-pad, -pad, w1 + 2 * pad, H + 2 * pad)
vbs = "%g %g %g %g" % tuple(round(v, 2) for v in vb)
RED, WHITE = "#b14b4b", "#fcfcfc"
import sys
CHIP_K, CHIP_B = (float(v) for v in (sys.argv[1:3] if len(sys.argv) > 2 else (18, -12.6)))
def layer(gid, fill, ring, mask):
    return ('<use href="#%s" fill="%s" stroke="%s" stroke-width="14" stroke-linejoin="round" mask="url(#%s)"/>'
            '<use href="#%s" fill="%s"/>' % (gid, ring, ring, mask, gid, fill))
def maskdef(mid, gid):
    return ('<mask id="%s" maskUnits="userSpaceOnUse" x="%g" y="%g" width="%g" height="%g">'
            '<rect x="%g" y="%g" width="%g" height="%g" fill="#fff"/>'
            '<use href="#%s" fill="#000" stroke="#000" stroke-width="7" stroke-linejoin="round"/></mask>'
            % ((mid,) + tuple(round(v, 2) for v in vb) * 2 + (gid,)))
# worn paint (user: "more dark and creepy"): the edges roughened, chips knocked out of it, stained darker in patches
WEAR = ('<filter id="ttl-wear" color-interpolation-filters="sRGB">'
        '<feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="4" result="warp"/>'
        '<feDisplacementMap in="SourceGraphic" in2="warp" scale="3.5" xChannelSelector="R" yChannelSelector="G" result="rough"/>'
        '<feTurbulence type="fractalNoise" baseFrequency="0.12" numOctaves="3" seed="9" result="grit"/>'
        '<feColorMatrix in="grit" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 %s 0 0 0 %s" result="chips"/>'
        '<feComposite in="rough" in2="chips" operator="out" result="worn"/>'
        '<feTurbulence type="fractalNoise" baseFrequency="0.011 0.028" numOctaves="3" seed="21" result="blot"/>'
        '<feColorMatrix in="blot" type="matrix" values="1.15 0 0 0 0.12 1.15 0 0 0 0.12 1.15 0 0 0 0.12 0 0 0 0 1" result="stain"/>'
        '<feBlend in="worn" in2="stain" mode="multiply" result="dirty"/>'
        '<feComposite in="dirty" in2="worn" operator="in"/></filter>') % (CHIP_K, CHIP_B)
svg = ('<svg class="title" viewBox="%s" role="img" aria-label="The EMS Rooms">'
       '<defs><g id="ttl-a">%s</g><g id="ttl-b" transform="translate(0 %g) scale(%.4f)">%s</g>%s%s%s</defs>'
       '<g filter="url(#ttl-wear)">%s%s</g></svg>') % (
           vbs, "".join(l1), y2, k, "".join(l2), maskdef("ttl-ma", "ttl-a"), maskdef("ttl-mb", "ttl-b"), WEAR,
           layer("ttl-a", WHITE, RED, "ttl-ma"), layer("ttl-b", RED, WHITE, "ttl-mb"))
def star(cx, cy, r):
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        rr = r if i % 2 == 0 else r * 0.42
        pts.append("%.1f,%.1f" % (cx + rr * math.cos(a), cy + rr * math.sin(a)))
    return '<polygon points="%s"/>' % " ".join(pts)
stars = ('<svg class="stars" viewBox="0 0 84 26" aria-hidden="true">%s%s%s</svg>'
         % (star(12, 15, 8.5), star(42, 12.5, 11.5), star(72, 15, 8.5)))
print(stars)
print(svg)
