// The LED wall's Burnout Badge Co scenes (the user's company's logo, 2026-12-10: visuals "that have colors and elements
// that support this logo. Its okay to use each logo at least once in a visual, but id like the elements in the visuals
// to match the color pallet of the logo"). A GLSL chunk for rave.js's LED shader (after its helpers, before main()):
// `vec3 sceneBrand(vec2 p, float id)`, p as the wall's other scenes take it (x -aspect/2..aspect/2, y -0.5..0.5, +y up),
// id 0..BRAND_SCENES.length - 1. The DJ and his booth hide the wall's lower half from the floor, so the logos and
// everything that matters are in its upper half (p.y > 0); the lower half carries background motion only.
//
// The textures (tools/make_brand_logo.py, `npm run brand`, from source/brand/BurnoutBadgeCo.png):
//   public/assets/rave/brand_logo.png   the full logo (badge and wordmark), 512 x 208, a clear margin round it
//   public/assets/rave/brand_badge.png  the badge alone, 512 x 438, cropped tight to its alpha
// The rects below are the script's printout: if the logo or the sizes change, copy them over.
//
// The wall is ~193 x 127 LEDs: big shapes, lines 2 LEDs or more, every edge antialiased over one LED (brFill), the
// logos filtered over each LED's footprint (brImage: 4 taps at the mip level of half an LED), not point-sampled.
// Photosensitivity: nothing here flashes the whole wall; beat-locked changes (at 128 BPM, 2.1 a second) are travelling
// patterns or small elements; with uReduced, nothing steps or pulses on the beat (uKick unused, brStep smooth) and
// everything runs slower (rave.js halves uBeat and uTime as well).
import * as THREE from 'three';

// ---- the palette: the logo's flat colours (make_brand_logo.py's printout: the means of each colour's pixels) and what
// the wall shows for each, in scene-referred linear units (x uBright ~10-20, ACES at exposure 0.02). The logo's own
// linear values would read black (navy) and maroon (red) on the wall: these were solved through three.js's ACES so that
// at uBright 15 (the middle of the wall's range) the wall shows navy #1E3162 (the logo's #13203D lifted, so that it
// reads as navy on an LED wall), slate #5167A0, red #C04445, and white #BBBBBB (1.4: the logos have big white areas;
// it reads white on the dark wall, and doesn't bloom seen from the floor (the bloom's threshold is 40 scene units);
// close up, where rave.js's LED dots are 2.2 x, whites bloom a little, as its other scenes' do)
export const BRAND_PALETTE = {
  navy: { srgb: '#13203D', wall: [0.100, 0.165, 0.430] },
  slate: { srgb: '#465C87', wall: [0.290, 0.430, 0.990] },
  red: { srgb: '#B04A4A', wall: [1.450, 0.220, 0.220] },
  white: { srgb: '#FFFFFF', wall: [1.4, 1.4, 1.4] },
};

// the logos' colours to the wall's: the affine map (3 x 3 and an offset) taking each of the logo's four colours
// (linear, as the GPU decodes the sRGB textures) to its wall colour; blends between them (the antialiased edges, the
// fist's shading) map to the same blends of the wall colours. The logo's black (the spikes behind the fist) comes out a
// dark navy
function gradeMatrix() {
  const lin = (hex) => [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const keys = Object.keys(BRAND_PALETTE);
  const A = keys.map((k) => [...lin(BRAND_PALETTE[k].srgb), 1]);
  const solve = (b) => {                       // Gauss-Jordan with partial pivoting, 4 x 4
    const M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < 4; c++) {
      let p = c;
      for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < 4; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k < 5; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((r, i) => r[4] / r[i]);
  };
  return [0, 1, 2].map((ch) => solve(keys.map((k) => BRAND_PALETTE[k].wall[ch])));   // rows: [m_r, m_g, m_b, offset]
}
const G = gradeMatrix();
const f4 = (v) => v.toFixed(4);
const v3 = (a) => `vec3(${a.map(f4).join(', ')})`;

// the scenes: id (sceneBrand's), name, which logo it shows, calm or busy, the kinds of section (rave.js's) it suits, and
// what it shows
export const BRAND_SCENES = [
  { id: 0, name: 'crest', logo: 'full logo', kind: 'calm', sections: ['intro', 'breakdown', 'outro'],
    note: 'Calm (intro, breakdown, outro). The full logo, badge and wordmark, across the upper half on deep navy, a white '
      + 'sheen sweeping over it every 4 bars; the badge\'s chevrons drifting slowly up behind it and through the lower '
      + 'half.' },
  { id: 1, name: 'badge wings', logo: 'badge', kind: 'busy', sections: ['drop'],
    note: 'Busy (drop). The badge alone, high and centred, punching on the kick; hexagon echoes (white to slate) '
      + 'spreading from it on each beat; its navy / red / white chevron wing stripes carried out to the wall\'s edges, '
      + 'stepping outward a quarter stripe each beat.' },
  { id: 2, name: 'hex hive', logo: null, kind: 'busy', sections: ['groove', 'build', 'drop'],
    note: 'Groove or build. A hexagon tessellation (navy cells, slate borders), a red ring of cells running out from the '
      + 'centre each beat, white stars lighting in a few cells a bar at a time; in the middle a framed hexagon with the '
      + 'red Star of Life, turning 30 degrees a beat.' },
  { id: 3, name: 'crossed swords', logo: null, kind: 'busy', sections: ['drop'],
    note: 'Busy (drop). The badge\'s crossed swords, big, across the upper half: they pull apart through each bar\'s last '
      + 'beat and clash crossed on the downbeat (a small white burst where they cross) over a red Star of Life; rows of '
      + 'white stars on slate drifting behind.' },
  { id: 4, name: 'star of life', logo: null, kind: 'calm', sections: ['breakdown', 'intro', 'outro'],
    note: 'Calm (breakdown, intro). The red Star of Life, white-edged, in the upper half, beating like a heart (lub-dub '
      + 'every 2 beats) in a slowly turning slate sunburst, white stars circling it; a slate heart trace low down.' },
  { id: 5, name: 'banner', logo: 'full logo (its wordmark)', kind: 'busy', sections: ['drop', 'groove'],
    note: 'Busy (drop or groove). The wordmark on two banner bars: BURNOUT on slate stepping left, BADGE CO on navy '
      + 'stepping right (a quarter word each beat), white stars between the words, red and white rules between the '
      + 'bars; the chevrons below.' },
];

export const BRAND_GLSL = /* glsl */ `
  // ---- the Burnout Badge Co scenes (src/ledbrand.js)
  uniform sampler2D uBrandLogo;
  uniform sampler2D uBrandBadge;
  // the textures' sizes and rects (u0, v0, u1, v1; make_brand_logo.py's printout)
  const vec2 BR_LOGO_TEX = vec2(512.0, 208.0);
  const vec2 BR_BADGE_TEX = vec2(512.0, 438.0);
  const vec4 BR_LOGO_INK = vec4(0.0283, 0.0719, 0.9717, 0.9281);      // the logo's ink in its texture
  const vec4 BR_BADGE_INK = vec4(0.0, 0.0, 1.0, 1.0);                 // the badge: cropped tight
  const vec4 BR_ROW_BURNOUT = vec4(0.4369, 0.5094, 0.9293, 0.7194);   // the wordmark's rows in the logo's texture
  const vec4 BR_ROW_BADGECO = vec4(0.4369, 0.2793, 0.9717, 0.4906);
  // the palette as the wall shows it (BRAND_PALETTE), and the darker navies for backgrounds
  const vec3 BR_NAVY = ${v3(BRAND_PALETTE.navy.wall)};
  const vec3 BR_SLATE = ${v3(BRAND_PALETTE.slate.wall)};
  const vec3 BR_RED = ${v3(BRAND_PALETTE.red.wall)};
  const vec3 BR_WHITE = ${v3(BRAND_PALETTE.white.wall)};
  const vec3 BR_DEEP = BR_NAVY * 0.5;          // a background navy (#0D1A3A at uBright 15)
  const vec3 BR_INK = BR_NAVY * 0.28;          // the darkest navy (shadows, the far edges)
  const float BR_SQ3 = 1.7320508;

  // the logo's colours to the wall's (BRAND_PALETTE)
  vec3 brGrade(vec3 c) {
    return max(mat3(${[0, 1, 2].map((j) => `${f4(G[0][j])}, ${f4(G[1][j])}, ${f4(G[2][j])}`).join(',\n      ')}) * c
      + ${v3(G.map((r) => r[3]))}, 0.0);
  }

  // a shape's coverage of an LED from its signed distance (p units, < 0 inside): one LED of antialiasing
  float brFill(float d) { return clamp(0.5 - d * uLeds.y, 0.0, 1.0); }
  float brEase(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
  // the kick's flash, none with reduced motion
  float brKick() { return uKick * (1.0 - uReduced); }
  // a clock in beats that steps on each beat (eased over its first dur, a fraction of a beat); smooth with reduced motion
  float brStep(float b, float dur) { return uReduced > 0.5 ? b : floor(b) + brEase(fract(b) / dur); }
  // coverage of the band [a, b] (0 <= a < b <= 1) of a coordinate repeating every period (x in periods; px: an LED in
  // periods)
  float brBand(float x, float a, float b, float px) {
    x = fract(x);
    float d = max(a - x, x - b);
    d = min(d, max(a - x - 1.0, x + 1.0 - b));
    d = min(d, max(a - x + 1.0, x - 1.0 - b));
    return clamp(0.5 - d / px, 0.0, 1.0);
  }

  // ---- shapes (signed distances, p units)
  // a pointy-top hexagon (flat sides left and right; the badge's), r: centre to a flat side
  float brHex(vec2 p, float r) {
    const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
    p = abs(p.yx);
    p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
    p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
    return length(p) * sign(p.y);
  }
  // a five-pointed star (the badge's), r: centre to a point
  float brStar5(vec2 p, float r) {
    const vec2 k1 = vec2(0.809016994, -0.587785252);
    const vec2 k2 = vec2(-0.809016994, -0.587785252);
    p.x = abs(p.x);
    p -= 2.0 * max(dot(k1, p), 0.0) * k1;
    p -= 2.0 * max(dot(k2, p), 0.0) * k2;
    p.x = abs(p.x);
    p.y -= r;
    vec2 ba = 0.42 * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
    float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
    return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
  }
  // the Star of Life: three bars (square-ended, as the badge's), r: the centre to an arm's end
  float brLife(vec2 p, float r) {
    vec2 b = vec2(0.31 * r, r);
    float d = sdBox(p, b);
    d = min(d, sdBox(rot(p, PI / 3.0), b));
    return min(d, sdBox(rot(p, -PI / 3.0), b));
  }
  // the Star of Life drawn: red, a white edge, a navy rim outside that (so it holds on any background)
  vec3 brLifeOver(vec3 c, vec2 p, float r, float glow) {
    float d = brLife(p, r);
    c = mix(c, BR_INK, brFill(d - 0.03));
    c = mix(c, BR_WHITE * 0.95, brFill(d - 0.017));
    return mix(c, BR_RED * glow, brFill(d));
  }
  // a sword (the badge's): q along it from the pommel (0) to the tip (len), across it y. x: distance; y: 1 on the
  // blade's lower half (its bevel, drawn slate)
  vec2 brSword(vec2 q, float len) {
    float bw = 0.036;
    float blade = max(max(abs(q.y) - bw, 0.2 - q.x), (q.x + abs(q.y) - len) * 0.7071);
    float guard = sdBox(q - vec2(0.19, 0.0), vec2(0.024, 0.105));
    float grip = sdBox(q - vec2(0.105, 0.0), vec2(0.07, 0.02));
    float pommel = sdBox(rot(q - vec2(0.03, 0.0), PI / 4.0), vec2(0.03));
    float d = min(min(blade, guard), min(grip, pommel));
    return vec2(d, step(blade, 0.0) * step(q.y, 0.0));
  }
  vec3 brSwordOver(vec3 c, vec2 p, vec2 pommel, vec2 dir, float len) {
    vec2 q = vec2(dot(p - pommel, dir), dot(p - pommel, vec2(-dir.y, dir.x)));
    vec2 s = brSword(q, len);
    c = mix(c, BR_WHITE * 0.9, brFill(s.x - 0.017));
    c = mix(c, BR_NAVY * 1.1, brFill(s.x));
    return mix(c, BR_SLATE, brFill(s.x + 0.005) * s.y);
  }
  // one beat of a heart trace, its R spike at 0 (as rave.js's ECG scene's, a little wider for the LEDs)
  float brEcg(float ph) {
    return 0.42 * gau(ph, 0.0, 0.016) - 0.1 * gau(ph, -0.03, 0.014) - 0.17 * gau(ph, 0.032, 0.016)
      + 0.11 * gau(ph, 0.3, 0.055) + 0.06 * gau(ph, -0.17, 0.03);
  }
  // the badge's chevron wing stripes across the wall: V lines (slope k, the point down at x = 0) through y0; period per
  // repeat (navy, a rule, red, a rule; the rules white as the badge's, or sep); shift in periods
  vec3 brWings(vec2 p, float y0, float k, float period, float shift, vec3 sep) {
    float u = ((p.y - y0) - abs(p.x) * k) / period + shift;
    float px = 1.0 / (uLeds.y * period) * sqrt(1.0 + k * k);
    vec3 c = BR_NAVY;
    c = mix(c, sep, brBand(u, 0.42, 0.5, px));
    c = mix(c, BR_RED, brBand(u, 0.5, 0.92, px));
    return mix(c, sep, brBand(u, 0.92, 1.0, px));
  }

  // ---- the logos: a texture's rect r (u0, v0, u1, v1) drawn over the p rect centred at c, h high (as wide as r's
  // aspect), filtered over each LED: 4 taps a quarter LED from its centre at the mip level of half an LED, averaged by
  // alpha; nothing from outside r (the wordmark's rows sit by other ink). Returns the wall's colours (brGrade) and the
  // coverage
  vec4 brImage(sampler2D t, vec2 texels, vec4 r, vec2 p, vec2 c, float h) {
    vec2 size = (r.zw - r.xy) * texels;                    // the rect in texels
    vec2 uv = r.xy + ((p - c) / vec2(h * size.x / size.y, h) + 0.5) * (r.zw - r.xy);
    vec2 pad = 0.5 / (h * uLeds.y) * (r.zw - r.xy) * vec2(size.y / size.x, 1.0);   // half an LED in uv
    if (any(lessThan(uv, r.xy - pad)) || any(greaterThan(uv, r.zw + pad))) return vec4(0.0);
    float led = size.y / (h * uLeds.y);                    // texels an LED
    vec2 d = 0.25 * led / texels;
    float lod = log2(max(0.5 * led, 1.0));
    vec4 acc = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 u = uv + vec2(i == 0 || i == 2 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0) * d;
      vec4 s = texture2DLodEXT(t, clamp(u, r.xy, r.zw), lod);
      s.a *= step(r.x, u.x) * step(u.x, r.z) * step(r.y, u.y) * step(u.y, r.w);
      acc += vec4(s.rgb * s.a, s.a);
    }
    return vec4(brGrade(acc.rgb / max(acc.a, 1e-4)), acc.a * 0.25);
  }

  // ---- 0: the crest (calm): the full logo
  vec3 brCrest(vec2 p) {
    float b = uBeat;
    // deep navy, lighter behind the logo; the badge's chevrons drifting up through it, faint up top, plainer below
    float glow = exp(-dot((p - vec2(0.0, 0.26)) * vec2(0.9, 2.2), (p - vec2(0.0, 0.26)) * vec2(0.9, 2.2)));
    vec3 c = mix(BR_INK, BR_DEEP * 1.2, glow);
    vec3 w = brWings(p, -0.62, 0.6, 0.24, -b / 32.0, BR_SLATE);
    float below = smoothstep(0.1, -0.15, p.y);
    c = mix(c, w * (0.14 + 0.2 * below), 0.45 + 0.4 * below);
    // the logo, a white sheen crossing it every 4 bars
    vec4 L = brImage(uBrandLogo, BR_LOGO_TEX, BR_LOGO_INK, p, vec2(0.0, 0.262), 0.46);
    float sx = p.x + 0.45 * (p.y - 0.26);
    float at = -1.3 + 2.9 * fract(b / 16.0);
    float sheen = exp(-pow((sx - at) / 0.07, 2.0)) * (uReduced > 0.5 ? 0.3 : 0.5);
    // (a quarter over the palette: calm sections run the wall at half to 0.6 of its brightness)
    L.rgb = mix(L.rgb, BR_WHITE * 1.1, sheen) * 1.25 * (1.0 + 0.08 * brKick());
    return mix(c, L.rgb, L.a);
  }

  // ---- 1: badge wings (busy): the badge alone
  vec3 brBadgeWings(vec2 p) {
    float b = uBeat;
    float k = brKick();
    vec2 c0 = vec2(0.0, 0.24);
    // the wing stripes, a quarter stripe outward each beat, darker round the badge and low down
    vec3 c = brWings(p, c0.y - 0.05, 0.62, 0.21, -0.25 * brStep(b, 0.3), BR_WHITE * 0.8);
    float plate = smoothstep(0.0, 0.08, brHex(p - c0, 0.3));
    c *= mix(0.2, 0.55, plate) * mix(0.6, 1.0, smoothstep(-0.35, 0.05, p.y));
    // hexagon echoes from behind the badge: one a beat (one every 4 with reduced motion, fainter)
    float per = uReduced > 0.5 ? 4.0 : 1.0;
    float ph = fract(b / per);
    float ring = abs(brHex(p - c0, 0.3 + 0.75 * ph)) - 0.013;
    float fade = (1.0 - ph) * (1.0 - ph) * (uReduced > 0.5 ? 0.4 : 1.0);
    c = mix(c, mix(BR_SLATE, BR_WHITE, 1.0 - ph), brFill(ring) * fade);
    // the badge, punching on the kick
    vec4 B = brImage(uBrandBadge, BR_BADGE_TEX, BR_BADGE_INK, p, c0, 0.52 * (1.0 + 0.04 * k));
    return mix(c, B.rgb * (1.0 + 0.1 * k), B.a);
  }

  // ---- 2: hex hive (groove, build)
  vec3 brHive(vec2 p) {
    float b = uBeat;
    float k = brKick();
    vec2 c0 = vec2(0.0, 0.245);
    float R = 0.09;                                   // the cells' centre to a corner
    vec2 cell = vec2(BR_SQ3 * R, 3.0 * R);
    vec2 hc = 0.5 * cell;
    vec2 q = p - c0;
    vec2 ga = mod(q, cell) - hc;
    vec2 gb = mod(q - hc, cell) - hc;
    vec2 g = dot(ga, ga) < dot(gb, gb) ? ga : gb;
    vec2 id = q - g;                                  // the cell's centre (a cell's centred on c0)
    float inside = 0.8660254 * R - max(abs(g.x), dot(abs(g), vec2(0.5, 0.8660254)));   // to the cell's edge
    // the ring: a beat to run out (8 with reduced motion)
    float per = uReduced > 0.5 ? 8.0 : 1.0;
    float ph = fract(b / per);
    float dist = length(id * vec2(0.8, 1.0));
    float lit = exp(-pow((dist - ph * 1.25) / 0.075, 2.0)) * (1.0 - 0.6 * ph);
    float n = hash1(dot(floor(id * 20.0 + 0.5), vec2(1.0, 57.0)));
    vec3 c = mix(BR_DEEP, BR_NAVY, 0.25 + 0.3 * n);
    c = mix(c, BR_RED * (0.75 + 0.25 * k), lit * (uReduced > 0.5 ? 0.5 : 1.0));
    // stars in a few cells, a new set each bar, fading in and out over it
    float bar = floor(b / 4.0);
    float pick = hash1(dot(floor(id * 20.0 + 0.5), vec2(7.3, 31.1)) + bar * 13.7);
    float tw = sin(PI * fract(b / 4.0));
    float twinkle = brFill(brStar5(g, 0.05)) * step(0.86, pick) * tw;   // (not "star": rave.js has a star())
    c = mix(c, BR_WHITE * 0.8, twinkle);
    // the borders: slate, lit where the ring is
    c = mix(c, BR_SLATE * (0.7 + 0.6 * lit), brFill(inside - 0.011));
    c *= mix(0.55, 1.0, smoothstep(-0.4, 0.0, p.y));
    // the emblem: a white-edged slate frame round a navy hexagon, the Star of Life turning 30 degrees a beat
    float hx = brHex(q, 0.17);
    c = mix(c, BR_INK, brFill(hx - 0.045));
    c = mix(c, BR_WHITE * 0.9, brFill(hx - 0.032));
    c = mix(c, BR_SLATE, brFill(hx - 0.016));
    c = mix(c, BR_WHITE * 0.9, brFill(hx + 0.004));
    c = mix(c, BR_DEEP * 1.2, brFill(hx + 0.02));
    float turn = PI / 6.0 * brStep(uReduced > 0.5 ? b / 4.0 : b, 0.25);
    return brLifeOver(c, rot(q, turn), 0.115, 1.0 + 0.25 * k);
  }

  // ---- 3: crossed swords (busy)
  vec3 brSwords(vec2 p) {
    float b = uBeat;
    float k = brKick();
    vec2 cx = vec2(0.0, 0.18);                        // where they cross
    // slate, rows of white stars drifting (alternate rows the other way)
    float row = floor((p.y + 0.06) / 0.17);
    vec2 sp = vec2(p.x + (mod(row, 2.0) < 0.5 ? 1.0 : -1.0) * b * 0.03 + row * 0.11, p.y + 0.06);
    vec2 g = vec2(mod(sp.x, 0.22) - 0.11, mod(sp.y, 0.17) - 0.085);
    vec3 c = mix(BR_DEEP, BR_SLATE * 0.42, smoothstep(-0.45, 0.4, p.y));
    c = mix(c, BR_WHITE * 0.55, brFill(brStar5(g, 0.036)));
    // the swing: apart through the bar's last beat, crossed on the downbeat with a small overshoot
    float bar = fract(b / 4.0);
    float open = uReduced > 0.5 ? 0.06 * sin(TAU * b / 8.0) + 0.06
      : 0.22 * brEase((bar - 0.75) / 0.22) * step(0.75, bar) - 0.05 * exp(-bar * 30.0) * step(bar, 0.2);
    float hit = uReduced > 0.5 ? 0.0 : exp(-bar * 7.0);   // the clash, over ~half a beat
    // the Star of Life behind, swelling on the clash
    c = brLifeOver(c, rot(p - cx, PI / 6.0) / (1.0 + 0.06 * hit), 0.23, 1.0 + 0.3 * hit + 0.15 * k);
    // the swords: hilts up and out, tips down and out; the right one over the left
    float th = 0.62 + open;
    vec2 dl = vec2(cos(th), -sin(th));                // the left one's pommel to tip
    vec2 dr = vec2(-cos(th), -sin(th));
    float len = 1.18;
    c = brSwordOver(c, p, cx - dl * 0.42, dl, len);
    c = brSwordOver(c, p, cx - dr * 0.42, dr, len);
    // the clash: a ring of short white rays flying out from where they cross, over them (small: no wall-wide flash)
    float ang = atan(p.y - cx.y, p.x - cx.x) + PI / 8.0;
    float rad = length(p - cx);
    float r0 = 0.06 + 0.3 * (1.0 - hit);
    float rays = smoothstep(0.55, 0.9, cos(ang * 8.0)) * brFill(abs(rad - r0 - 0.04) - 0.04);
    return mix(c, BR_WHITE * 1.1, rays * hit);
  }

  // ---- 4: Star of Life (calm)
  vec3 brLifeScene(vec2 p) {
    float b = uBeat;
    vec2 c0 = vec2(0.0, 0.245);
    vec2 q = p - c0;
    float rad = length(q);
    float ang = atan(q.y, q.x);
    // a slate sunburst turning slowly, fading out from the star
    float rays = smoothstep(-0.25, 0.25, sin(ang * 9.0 + uTime * 0.08));
    vec3 c = mix(BR_INK, BR_DEEP * 1.3, exp(-rad * 2.5));
    c = mix(c, BR_SLATE * 0.42, rays * exp(-rad * 1.6));
    // a slate heart trace across the lower half (hidden behind the booth, mostly: there for the movement)
    float x01 = p.x / uAspect + 0.5;
    float head = fract(b / 8.0);
    float age = fract(head - x01);
    float ph = fract(x01 * 2.0);
    float y = -0.3 + 0.5 * brEcg(ph);
    float dy = 0.5 * (brEcg(ph + 0.002) - brEcg(ph - 0.002)) / (0.004 * uAspect / 2.0);
    c = mix(c, BR_SLATE * (0.25 + 0.75 * exp(-age * 3.0)), brFill(abs(p.y - y) / sqrt(1.0 + dy * dy) - 0.009));
    // white stars circling it, a turn every 8 bars
    for (int i = 0; i < 6; i++) {
      float a = TAU * (float(i) / 6.0 + b / 32.0);
      vec2 at = vec2(0.5 * cos(a), 0.215 * sin(a));
      c = mix(c, BR_WHITE * 0.75, brFill(brStar5(q - at, 0.036)));
    }
    // the star, beating: lub-dub every 2 beats
    float hb = fract(b / 2.0);
    float beat = (exp(-pow(hb / 0.05, 2.0)) + 0.6 * exp(-pow((hb - 0.16) / 0.05, 2.0))) * (1.0 - uReduced);
    return brLifeOver(c, q / (1.0 + 0.035 * beat), 0.205, 1.2 + 0.25 * beat);
  }

  // ---- 5: the banner (busy): the wordmark's rows on two bars
  // a bar of one of the wordmark's rows (h high, centred at y) repeating along x, a star between; moved by shift words
  vec3 brTicker(vec2 p, vec4 row, float y, float h, float shift, vec3 bar, float k) {
    float wordW = h * (row.z - row.x) * BR_LOGO_TEX.x / ((row.w - row.y) * BR_LOGO_TEX.y);
    float gap = 0.2;
    float period = wordW + gap;
    float x = mod(p.x + shift * period, period);
    vec2 sq = vec2(x - wordW - 0.5 * gap, p.y - y);
    vec3 c = mix(bar, BR_WHITE * (0.85 + 0.3 * k), brFill(brStar5(sq, 0.055)));
    vec4 L = brImage(uBrandLogo, BR_LOGO_TEX, row, vec2(x, p.y), vec2(0.5 * wordW, y), h);
    return mix(c, L.rgb, L.a);
  }
  // coverage of the rows y0..y1
  float brRows(vec2 p, float y0, float y1) { return brFill(max(y0 - p.y, p.y - y1)); }
  vec3 brBanner(vec2 p) {
    float b = uBeat;
    float k = brKick();
    float st = 0.25 * brStep(b, 0.25);               // a quarter word a beat
    // below: the chevrons, slow and dim
    vec3 c = brWings(p, -0.6, 0.6, 0.22, -b / 16.0, BR_SLATE) * mix(0.3, 0.55, smoothstep(-0.5, 0.0, p.y));
    // from the top: BURNOUT stepping left on slate, a white / red / white rule, BADGE CO stepping right on navy, a
    // white rule (each rule 2 LEDs or more)
    c = mix(c, BR_WHITE * 0.8, brRows(p, 0.028, 0.044));
    c = mix(c, brTicker(p, BR_ROW_BADGECO, 0.144, 0.165, -st, BR_NAVY * 0.8, k), brRows(p, 0.044, 0.244));
    c = mix(c, BR_WHITE * 0.8, brRows(p, 0.244, 0.26));
    c = mix(c, BR_RED * 0.85, brRows(p, 0.26, 0.284));
    c = mix(c, BR_WHITE * 0.8, brRows(p, 0.284, 0.30));
    return mix(c, brTicker(p, BR_ROW_BURNOUT, 0.40, 0.165, st, BR_SLATE * 0.75, k), brRows(p, 0.30, 0.6));
  }

  vec3 sceneBrand(vec2 p, float id) {
    if (id < 0.5) return brCrest(p);
    if (id < 1.5) return brBadgeWings(p);
    if (id < 2.5) return brHive(p);
    if (id < 3.5) return brSwords(p);
    if (id < 4.5) return brLifeScene(p);
    return brBanner(p);
  }
`;

// the samplers' uniforms (rave.js adds them to the LED wall's). The PNGs load in the background: until then they
// sample clear (the scenes draw without the logos)
export function brandUniforms(loader = new THREE.TextureLoader()) {
  const base = import.meta.env?.BASE_URL ?? './';
  const load = (name) => {
    const t = loader.load(`${base}assets/rave/${name}`);
    t.name = name;
    t.colorSpace = THREE.SRGBColorSpace;       // decoded to linear by the GPU (a ShaderMaterial doesn't convert)
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };
  return { uBrandLogo: { value: load('brand_logo.png') }, uBrandBadge: { value: load('brand_badge.png') } };
}
