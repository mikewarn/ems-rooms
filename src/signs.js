// The static signs' lettering (layout.json's texts: room numbers, wall signs, labels, the stairwells' signs, the pools'
// depth marks), drawn from one font texture (user 2026-12-10, a quality check on the signs: built as geometry in
// Blender, a stroke thinner than a pixel dropped out, whole letters at a time, at the lower resolutions the game drops
// to; a texture's mipmaps fade small text instead). Every character the level uses is drawn once into an atlas (bold
// sans, white on black: its green channel is the material's alphaMap); each sign is a quad a character, laid out as
// Blender laid it (its line spacing 0.9 x its size, its caps 0.7 x) and shrunk to its width if the font runs wider, in
// its ink's material (materials.js) blended over the plate. One mesh per storey and ink. signMaker() draws the atlas
// for every text the level has (layout.texts and part_texts) and returns the builder; a fixture's lettering (on a
// swinging leaf, the break room's sign) is built in that fixture's own frame and rides on it (world.js meshes()).
import * as THREE from 'three';

const CELL = 128;                   // px: an atlas cell
const FONT_PX = 96;
const BASE = 100;                   // px from a cell's top to the baseline
const FONT = `700 ${FONT_PX}px "Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif`;
const CAPS = 0.7;                   // Blender's caps' height, of the size
const PITCH = 0.9;                  // its lines' spacing, of the size
const LIFT = 0.0012;                // m off the face it's recorded on (and a polygon offset)
const PAD = 12;                     // px round a character's advance its quad takes (the rest of its cell: a margin,
                                    // so the smaller mipmaps don't blur the neighbours' edges in)

function atlas(chars, anisotropy) {
  const cols = 8;
  const rows = Math.ceil(chars.length / cols);
  const c = document.createElement('canvas');
  c.width = cols * CELL;
  c.height = 2 ** Math.ceil(Math.log2(Math.max(1, rows) * CELL));
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.font = FONT;
  g.fillStyle = '#fff';
  g.textBaseline = 'alphabetic';
  const glyphs = new Map();
  chars.forEach((ch, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const adv = g.measureText(ch).width;
    g.fillText(ch, col * CELL + (CELL - adv) / 2, row * CELL + BASE);
    const half = Math.min(CELL / 2, adv / 2 + PAD);         // px either side of the cell's middle
    glyphs.set(ch, { adv, half, u0: (col * CELL + CELL / 2 - half) / c.width, u1: (col * CELL + CELL / 2 + half) / c.width,
      v1: 1 - row * CELL / c.height, v0: 1 - (row + 1) * CELL / c.height });
  });
  const capPx = g.measureText('H').actualBoundingBoxAscent || FONT_PX * 0.72;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;            // coverage, not a colour
  tex.anisotropy = anisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return { tex, glyphs, capPx };
}

// the atlas for all of them -> build(texts, storeyOf) -> [[storey, mesh], ...] (storeyOf(position): see world.js; by
// default -1, drawn from every storey)
export function signMaker(all, { materialFor, anisotropy = 8 }) {
  const chars = [...new Set(all.flatMap((t) => [...t.text]))].filter((ch) => ch !== '\n' && ch !== ' ');
  if (!chars.length) return () => [];
  const { tex, glyphs, capPx } = atlas(chars, anisotropy);
  const space = glyphs.get('I')?.adv * 1.1 || FONT_PX * 0.28;
  const advOf = (ch) => (ch === ' ' ? space : glyphs.get(ch)?.adv || 0);
  const UP = new THREE.Vector3(0, 1, 0);
  const mats = new Map();
  return (texts, storeyOf = () => -1) => build(texts, storeyOf);

  function build(texts, storeyOf) {
  const groups = new Map();         // `${storey} ${ink}` -> { storey, ink, pos, uv, nrm }
  const at = new THREE.Vector3();
  const n = new THREE.Vector3();
  const right = new THREE.Vector3();
  for (const t of texts) {
    at.set(t.at_cm[0], t.at_cm[2], t.at_cm[1]).multiplyScalar(0.01);         // Unreal's (x, y, z) cm -> three.js m
    n.set(t.n[0], t.n[2], t.n[1]).normalize();
    right.crossVectors(UP, n).normalize();                                     // the viewer's right, facing it
    at.addScaledVector(n, LIFT);
    const size = t.size_cm / 100;
    const lines = t.text.split('\n');
    const widest = Math.max(...lines.map((l) => [...l].reduce((s, ch) => s + advOf(ch), 0)));
    let k = CAPS * size / capPx;                                               // m a px
    const w = t.box_cm[0] / 100;
    if (widest * k > w * 1.02) k = w / widest;                                 // this font runs wider than Blender's
    const caps = capPx * k;
    const pitch = PITCH * size * (k / (CAPS * size / capPx));
    const block = caps + (lines.length - 1) * pitch;
    const s = storeyOf(at);
    const key = `${s} ${t.ink}`;
    if (!groups.has(key)) groups.set(key, { storey: s, ink: t.ink, pos: [], uv: [], nrm: [] });
    const gr = groups.get(key);
    lines.forEach((line, i) => {
      const base = block / 2 - caps - i * pitch;                               // its baseline, up from the middle
      let x = -[...line].reduce((sum, ch) => sum + advOf(ch), 0) * k / 2;
      for (const ch of line) {
        const gl = glyphs.get(ch);
        const a = advOf(ch) * k;
        if (gl) {
          const cx = x + a / 2;
          const half = gl.half * k;
          const y0 = base - (CELL - BASE) * k;
          const y1 = base + BASE * k;
          for (const [u, v, uu, vv] of [[cx - half, y0, gl.u0, gl.v0], [cx + half, y0, gl.u1, gl.v0],
            [cx + half, y1, gl.u1, gl.v1], [cx - half, y1, gl.u0, gl.v1]]) {
            gr.pos.push(at.x + right.x * u, at.y + v, at.z + right.z * u);
            gr.uv.push(uu, vv);
            gr.nrm.push(n.x, n.y, n.z);
          }
        }
        x += a;
      }
    });
  }
  const out = [];
  for (const gr of groups.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(gr.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(gr.nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(gr.uv, 2));
    const quads = gr.pos.length / 12;
    const idx = new Uint32Array(quads * 6);
    for (let q = 0; q < quads; q++) idx.set([4 * q, 4 * q + 1, 4 * q + 2, 4 * q, 4 * q + 2, 4 * q + 3], 6 * q);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    if (!mats.has(gr.ink)) {
      const m = materialFor(gr.ink).clone();
      m.alphaMap = tex;
      m.transparent = true;
      m.depthWrite = false;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -2;
      m.polygonOffsetUnits = -2;
      mats.set(gr.ink, m);
    }
    const mesh = new THREE.Mesh(geo, mats.get(gr.ink));
    mesh.name = `Signs_${gr.ink}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    out.push([gr.storey, mesh]);
  }
  return out;
  }
}
