// The set's materials, rebuilt from setup_backrooms.py's (PLAIN: colour, roughness, metallic, glow) for three.js.
// Meshes arrive with their slots' names (BR_<slot>); materialFor() maps each to one shared material.
import * as THREE from 'three';

const PLAIN = {
  TrofferFrame: [[0.66, 0.65, 0.6], 0.4, 0], TrofferLens: [[0.9, 0.9, 0.86], 0.3, 0],
  TrofferLensOff: [[0.55, 0.55, 0.52], 0.35, 0], DoorTrim: [[0.17, 0.16, 0.12], 0.55, 0],
  Outlet: [[0.6, 0.56, 0.45], 0.35, 0], OutletSlot: [[0.01, 0.01, 0.01], 0.8, 0],
  Coping: [[0.62, 0.61, 0.57], 0.4, 0], Nosing: [[0.12, 0.12, 0.12], 0.35, 1], Chrome: [[0.9, 0.9, 0.9], 0.08, 1],
  Plaster: [[0.74, 0.74, 0.72], 0.9, 0], Pipe: [[0.16, 0.17, 0.15], 0.55, 0],
  StripHousing: [[0.55, 0.55, 0.52], 0.5, 0], StripTube: [[0.9, 0.9, 0.88], 0.15, 0],
  StripTubeOff: [[0.62, 0.62, 0.6], 0.2, 0], Rail: [[0.78, 0.76, 0.7], 0.35, 0],
  Skirting: [[0.45, 0.45, 0.44], 0.3, 0], Door: [[0.55, 0.44, 0.32], 0.45, 0], DoorFrame: [[0.62, 0.62, 0.6], 0.35, 0],
  DoorGlass: [[0.01, 0.012, 0.014], 0.04, 0], KickPlate: [[0.75, 0.75, 0.75], 0.3, 1], Handle: [[0.8, 0.8, 0.8], 0.2, 1],
  Plaque: [[0.75, 0.73, 0.68], 0.4, 0], PlaqueText: [[0.03, 0.03, 0.03], 0.5, 0],
  ExitDoor: [[0.2, 0.28, 0.31], 0.45, 0],
  SignGreen: [[0.0, 0.25, 0.08], 0.3, 0, [0.1, 1.0, 0.35], 1.2], SignText: [[0.85, 0.85, 0.85], 0.3, 0, [1, 1, 1], 2.5],
  SignRed: [[0.6, 0.02, 0.015], 0.4, 0], Cabinet: [[0.72, 0.68, 0.6], 0.4, 0],
  CabinetGlass: [[0.03, 0.035, 0.04], 0.05, 0], Hose: [[0.7, 0.68, 0.62], 0.7, 0],
  Extinguisher: [[0.5, 0.02, 0.015], 0.3, 0], Sconce: [[0.8, 0.8, 0.78], 0.4, 0],
  PictureFrame: [[0.66, 0.62, 0.55], 0.4, 0], FloorMark: [[0.55, 0.02, 0.02], 0.5, 0],
  Vent: [[0.7, 0.7, 0.68], 0.5, 0], VentSlot: [[0.01, 0.01, 0.01], 0.9, 0], Detector: [[0.8, 0.8, 0.78], 0.4, 0],
  DomeRim: [[0.8, 0.8, 0.78], 0.35, 0], DomeLens: [[0.92, 0.92, 0.9], 0.2, 0],
  PoolLamp: [[0.85, 0.95, 1.0], 0.15, 0, [0.75, 0.93, 1.0], 6], DepthText: [[0.02, 0.05, 0.11], 0.35, 0],
  DomeLensOff: [[0.7, 0.7, 0.69], 0.25, 0], Closer: [[0.5, 0.5, 0.5], 0.35, 0.6],
  SignBlue: [[0.015, 0.04, 0.12], 0.35, 0], SignTextFlat: [[0.82, 0.82, 0.8], 0.4, 0],
  Sanitizer: [[0.82, 0.82, 0.8], 0.3, 0], SanitizerGrey: [[0.22, 0.23, 0.24], 0.4, 0],
  RoomDark: [[0.004, 0.004, 0.0045], 0.9, 0], VisionGlass: [[0.02, 0.022, 0.025], 0.05, 0],
  // the basement's doors and signs
  SteelDoor: [[0.055, 0.085, 0.09], 0.32, 0], SteelFrame: [[0.045, 0.048, 0.05], 0.4, 0],
  SignBlack: [[0.012, 0.012, 0.013], 0.45, 0],
  SignYellow: [[0.78, 0.48, 0.01], 0.45, 0], Panel: [[0.33, 0.34, 0.34], 0.42, 0],
  // upstairs, the psych ward (user, 2026-12-09: "theme the new floor ... to look like a psych ward"): its rooms' painted
  // steel doors, a pale grey-green
  WardDoor: [[0.42, 0.47, 0.41], 0.4, 0],
  // the break room
  CabinetWood: [[0.36, 0.2, 0.09], 0.5, 0], Laminate: [[0.5, 0.47, 0.4], 0.35, 0], Stainless: [[0.7, 0.7, 0.7], 0.22, 1],
  SinkDark: [[0.02, 0.02, 0.022], 0.3, 0], Fridge: [[0.78, 0.77, 0.73], 0.3, 0], Rubber: [[0.02, 0.02, 0.02], 0.8, 0],
  VendBody: [[0.025, 0.03, 0.04], 0.35, 0.3], Cardboard: [[0.36, 0.2, 0.08], 0.85, 0],
  // the vending machine's lamp (it lights the snacks' back panel) and its card reader's screen
  VendGlow: [[0.9, 0.88, 0.82], 0.3, 0, [1.0, 0.9, 0.74], 12], Screen: [[0.02, 0.05, 0.045], 0.08, 0, [0.1, 0.32, 0.27], 0.8],
  BoxPink: [[0.8, 0.3, 0.38], 0.6, 0], PizzaCrust: [[0.55, 0.28, 0.08], 0.75, 0],
  PizzaCheese: [[0.85, 0.58, 0.18], 0.4, 0], Pepperoni: [[0.4, 0.05, 0.025], 0.4, 0], Dough: [[0.72, 0.45, 0.2], 0.7, 0],
  FrostPink: [[0.9, 0.28, 0.45], 0.3, 0], FrostChoc: [[0.1, 0.04, 0.015], 0.3, 0], FrostWhite: [[0.88, 0.86, 0.8], 0.3, 0],
  SodaRed: [[0.5, 0.02, 0.02], 0.25, 0.3], SodaBlue: [[0.02, 0.08, 0.4], 0.25, 0.3], SodaGreen: [[0.03, 0.3, 0.06], 0.25, 0.3],
  Mug: [[0.85, 0.84, 0.8], 0.1, 0], Coffee: [[0.05, 0.02, 0.008], 0.08, 0],
  SnackRed: [[0.6, 0.03, 0.03], 0.28, 0], SnackBlue: [[0.03, 0.12, 0.55], 0.28, 0],
  SnackYellow: [[0.85, 0.6, 0.03], 0.28, 0], SnackGreen: [[0.08, 0.45, 0.05], 0.28, 0],
  SnackOrange: [[0.9, 0.25, 0.02], 0.28, 0], SnackPurple: [[0.25, 0.04, 0.4], 0.28, 0],
  ChairBlue: [[0.03, 0.1, 0.32], 0.45, 0], Couch: [[0.17, 0.12, 0.08], 0.95, 0], Cork: [[0.48, 0.29, 0.13], 0.9, 0],
  Paper: [[0.82, 0.82, 0.77], 0.9, 0], StarBlue: [[0.0, 0.1, 0.5], 0.4, 0], BagRed: [[0.5, 0.02, 0.02], 0.65, 0],
  Reflector: [[0.8, 0.8, 0.8], 0.3, 0.4],
  // the ambulance bay's rave (user 2026-12-10; tools/rave_bay.py): the garage's steel, its roll-up doors, the floor's
  // paint, the stage, the truss, the speakers and the DJ's decks, the bay's double doors
  Steel: [[0.05, 0.05, 0.055], 0.45, 0.5], RollUp: [[0.42, 0.43, 0.44], 0.35, 0.6], Bollard: [[0.8, 0.52, 0.02], 0.4, 0],
  BayLine: [[0.75, 0.5, 0.02], 0.6, 0], BayLineWhite: [[0.8, 0.8, 0.78], 0.6, 0], BayStencil: [[0.75, 0.5, 0.02], 0.6, 0],
  StageBlack: [[0.012, 0.012, 0.013], 0.8, 0], Truss: [[0.7, 0.72, 0.74], 0.3, 0.7],
  SpeakerBox: [[0.01, 0.01, 0.011], 0.85, 0], SpeakerGrille: [[0.03, 0.03, 0.032], 0.9, 0.2],
  Gear: [[0.02, 0.02, 0.022], 0.4, 0.2], Cap: [[0.62, 0.62, 0.64], 0.45, 0], ToolRed: [[0.45, 0.02, 0.015], 0.3, 0.2], BayDoor: [[0.24, 0.035, 0.03], 0.4, 0],
  // what src/rave.js lights to the music (its emissive colour and intensity, every frame): the apron's LED strip and
  // the booth's edge, the strobes, the jog wheels, the PAR cans' lenses, the lasers' apertures. Dark until it does
  RaveStrip: [[0.01, 0.01, 0.01], 0.4, 0, [0, 0, 0], 0], RaveStrobe: [[0.05, 0.05, 0.05], 0.3, 0, [0, 0, 0], 0],
  RaveCDJ: [[0.01, 0.01, 0.01], 0.4, 0, [0, 0, 0], 0], RaveWash: [[0.02, 0.02, 0.02], 0.3, 0, [0, 0, 0], 0],
  RaveLens: [[0.01, 0.01, 0.01], 0.2, 0, [0, 0, 0], 0],
};
// how bright a lit fixture's diffuser glows (three.js emissive intensity, before the exposure)
export const GLOW = { dome: 6, strip: 14, troffer: 8 };
export const LENS = { dome: ['DomeLens', 'DomeLensOff'], strip: ['StripTube', 'StripTubeOff'],
  troffer: ['TrofferLens', 'TrofferLensOff'] };

const loader = new THREE.TextureLoader();
const texUrl = (name) => `${import.meta.env.BASE_URL}assets/tex/${name}`;
// fallback: another texture's image to use if this one doesn't load (a texture newer than the assets)
function tex(name, { srgb = false, repeat = 1, fallback = null } = {}) {
  const t = loader.load(texUrl(name), undefined, undefined, fallback ? () => {
    console.warn(`materials: no ${name}, ${fallback} in its place`);
    loader.load(texUrl(fallback), (f) => {
      t.image = f.image;
      t.needsUpdate = true;
    });
  } : undefined);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const lin = (c) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);
const cache = {};

function build(slot) {
  const textured = {
    // UVs as make_level0 wrote them: the set's textures repeat once a UV unit; the concrete's are metres (3 m repeat)
    Paint: () => new THREE.MeshStandardMaterial({ map: tex('T_Paint_C.jpg', { srgb: true }),
      normalMap: tex('T_Paint_N.png'), normalScale: new THREE.Vector2(0.25, -0.25), roughness: 0.55 }),
    FloorTile: () => new THREE.MeshStandardMaterial({ map: tex('T_FloorTile_C.jpg', { srgb: true }),
      normalMap: tex('T_FloorTile_N.png'), normalScale: new THREE.Vector2(1, -1), roughness: 0.08 }),
    Tile: () => new THREE.MeshStandardMaterial({ map: tex('T_Tile_C.jpg', { srgb: true }),
      normalMap: tex('T_Tile_N.png'), normalScale: new THREE.Vector2(1, -1), roughness: 0.15 }),
    Artwork: () => new THREE.MeshStandardMaterial({ map: tex('T_Prints_C.jpg', { srgb: true }), roughness: 0.1 }),
    // the break room: the same paint, a warm muted peach; vinyl composition tile, satin
    PaintWarm: () => new THREE.MeshStandardMaterial({ map: tex('T_Paint_C.jpg', { srgb: true }), color: lin([1.0, 0.86, 0.64]),
      normalMap: tex('T_Paint_N.png'), normalScale: new THREE.Vector2(0.25, -0.25), roughness: 0.55 }),
    VCT: () => new THREE.MeshStandardMaterial({ map: tex('T_VCT_C.jpg', { srgb: true }), roughness: 0.35 }),
    // the psych ward's floors: worn 12 in vinyl tiles in a checkerboard (the plain VCT if the texture isn't there)
    VCTChecker: () => new THREE.MeshStandardMaterial({
      map: tex('T_VCTChecker_C.jpg', { srgb: true, fallback: 'T_VCT_C.jpg' }), roughness: 0.35 }),
    Block: () => twoTone(BLOCK),
    PaintGreen: () => twoTone(WARD),
    RoomGlass: () => glass([0.6, 0.64, 0.64], 0.1),
    VendGlass: () => glass([0.55, 0.6, 0.62], 0.18, { rough: 0.03, side: THREE.FrontSide }),   // one-sided, facing out of the machine
    ConcreteFloor: () => concrete([0.78, 0.76, 0.72], 0.75),
    ConcreteWall: () => concrete([0.85, 0.84, 0.8], 0.85),
    ConcreteCeiling: () => concrete([0.55, 0.55, 0.53], 0.9),
    // the ambulance bay: a darker, sealed concrete floor, a dark roof, block walls painted two-tone with a safety
    // yellow stripe
    BayFloor: () => Object.assign(concrete([0.42, 0.42, 0.42], 0.42), { normalScale: new THREE.Vector2(0.25, 0.25) }),
    BayCeiling: () => concrete([0.16, 0.16, 0.17], 0.9),
    BayBlock: () => twoTone(BAY_BLOCK),
    Water: () => new THREE.MeshPhysicalMaterial({ color: lin([0.01, 0.05, 0.06]), roughness: 0.03, metalness: 0,
      transparent: true, opacity: 0.72, normalMap: tex('T_Water_N.png', { repeat: 0.5 }),
      normalScale: new THREE.Vector2(0.4, 0.4), depthWrite: false }),
  };
  if (textured[slot]) return textured[slot]();
  if (!PLAIN[slot]) console.warn(`materials: no slot "${slot}", grey for now`);
  const p = PLAIN[slot] || [[0.5, 0.5, 0.5], 0.6, 0];
  // metals: three.js lights a fully metallic surface only by reflection, and there's no environment map (Unreal had
  // Lumen's reflections), so the hemisphere fill never reaches it and stainless read near-black between the lights.
  // 0.7 keeps their highlights and lets the fill show them.
  const m = new THREE.MeshStandardMaterial({ color: lin(p[0]), roughness: p[1], metalness: Math.min(p[2], 0.7) });
  if (p[3]) { m.emissive = lin(p[3]); m.emissiveIntensity = p[4]; }
  return m;
}

function concrete(tint, rough) {
  return new THREE.MeshStandardMaterial({ map: tex('T_Concrete_C.png', { srgb: true, repeat: 1 / 3 }),
    normalMap: tex('T_Concrete_N.png', { repeat: 1 / 3 }), color: lin(tint), roughness: rough });
}

function glass(c, opacity, { rough = 0.05, side = THREE.DoubleSide } = {}) {
  return new THREE.MeshStandardMaterial({ color: lin(c), roughness: rough, transparent: true, opacity, side,
    depthWrite: false });
}

// painted walls two-tone by height (three.js y, world): a dado below `top`, a darker stripe `stripe` m tall along its
// top, another colour above; the dado's paint a little glossier (gloss: roughness down by that much). The colours are
// multipliers on the texture's, linear
function twoTone({ map, normalMap, normalScale, roughness, top, stripe, below, band, above, gloss = 0.3 }) {
  const m = new THREE.MeshStandardMaterial({ map: tex(map, { srgb: true }), normalMap: tex(normalMap),
    normalScale: new THREE.Vector2(...normalScale), roughness });
  const v3 = (c) => `vec3(${c.map((x) => x.toFixed(3)).join(', ')})`;
  const over = (y) => `smoothstep(${y.toFixed(3)} - aw, ${y.toFixed(3)} + aw, vPaintY)`;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vPaintY;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvPaintY = (modelMatrix * vec4(transformed, 1.0)).y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPaintY;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float aw = fwidth(vPaintY);
        float dado = 1.0 - ${over(top)};
        float stripe = (1.0 - dado) * (1.0 - ${over(top + stripe)});
        diffuseColor.rgb *= mix(mix(${v3(above)}, ${v3(below)}, dado), ${v3(band)}, stripe);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 - ${gloss.toFixed(3)} * dado;`);
  };
  // three.js keys its compiled programs on onBeforeCompile's source text, the same for every twoTone: without its own
  // key the second one (Block, PaintGreen) would reuse the first's shader, colours and height and all
  const key = `twoTone ${map} ${top} ${stripe} ${below} ${band} ${above} ${gloss}`;
  m.customProgramCacheKey = () => key;
  return m;
}

// the basement's painted block walls: a darker green-grey dado to 1.2 m over the floor, a darker stripe along its top,
// pale cream-grey above (the texture is near white)
const BLOCK = { map: 'T_Block_C.jpg', normalMap: 'T_Block_N.png', normalScale: [1, -1], roughness: 0.62,
  top: -3.6 + 1.2, stripe: 0.05, below: [0.27, 0.35, 0.29], band: [0.1, 0.15, 0.11], above: [0.95, 0.92, 0.8] };
// the ambulance bay's block walls (its floor at 0): charcoal to 1.2 m, a safety-yellow stripe, light grey above
const BAY_BLOCK = { map: 'T_Block_C.jpg', normalMap: 'T_Block_N.png', normalScale: [1, -1], roughness: 0.62,
  top: 1.2, stripe: 0.12, below: [0.16, 0.17, 0.18], band: [0.95, 0.62, 0.04], above: [0.55, 0.56, 0.56] };
// upstairs, the psych ward's walls (user, 2026-12-09): Paint's plaster and roller stipple, two-tone like the
// basement's: a muted sea-green dado to 1.2 m over its floor (y 3.6), a thin darker green stripe, dull cream above.
// Paint's texture is a warm cream (linear ~0.71, 0.60, 0.57; luminance 0.62): these multipliers make the cream ~0.60
// (Paint's brightness, so the lights read the same), the green ~0.48, the stripe ~0.13
const WARD = { map: 'T_Paint_C.jpg', normalMap: 'T_Paint_N.png', normalScale: [0.25, -0.25], roughness: 0.55,
  top: 3.6 + 1.2, stripe: 0.04, below: [0.52, 0.85, 0.75], band: [0.11, 0.24, 0.19], above: [0.92, 1.0, 0.81] };

export function materialFor(name) {
  const slot = name.replace(/^BR_/, '').replace(/\.\d+$/, '');
  if (!cache[slot]) (cache[slot] = build(slot)).name = slot;
  return cache[slot];
}

// a lit fixture's diffuser: its own material so a flicker can drive it
export function glowMaterial(kind, intensity = 1) {
  const m = materialFor(LENS[kind][0]).clone();
  m.emissive = new THREE.Color(1, 0.97, 0.9);
  m.emissiveIntensity = GLOW[kind] * intensity;
  return m;
}
