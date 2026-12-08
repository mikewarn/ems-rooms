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
};
// how bright a lit fixture's diffuser glows (three.js emissive intensity, before the exposure)
export const GLOW = { dome: 6, strip: 14, troffer: 8 };
export const LENS = { dome: ['DomeLens', 'DomeLensOff'], strip: ['StripTube', 'StripTubeOff'],
  troffer: ['TrofferLens', 'TrofferLensOff'] };

const loader = new THREE.TextureLoader();
function tex(name, { srgb = false, repeat = 1 } = {}) {
  const t = loader.load(`${import.meta.env.BASE_URL}assets/tex/${name}`);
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
    ConcreteFloor: () => concrete([0.78, 0.76, 0.72], 0.75),
    ConcreteWall: () => concrete([0.85, 0.84, 0.8], 0.85),
    ConcreteCeiling: () => concrete([0.55, 0.55, 0.53], 0.9),
    Water: () => new THREE.MeshPhysicalMaterial({ color: lin([0.01, 0.05, 0.06]), roughness: 0.03, metalness: 0,
      transparent: true, opacity: 0.72, normalMap: tex('T_Water_N.png', { repeat: 0.5 }),
      normalScale: new THREE.Vector2(0.4, 0.4), depthWrite: false }),
  };
  if (textured[slot]) return textured[slot]();
  const p = PLAIN[slot] || [[0.5, 0.5, 0.5], 0.6, 0];
  const m = new THREE.MeshStandardMaterial({ color: lin(p[0]), roughness: p[1], metalness: p[2] });
  if (p[3]) { m.emissive = lin(p[3]); m.emissiveIntensity = p[4]; }
  return m;
}

function concrete(tint, rough) {
  return new THREE.MeshStandardMaterial({ map: tex('T_Concrete_C.png', { srgb: true, repeat: 1 / 3 }),
    normalMap: tex('T_Concrete_N.png', { repeat: 1 / 3 }), color: lin(tint), roughness: rough });
}

export function materialFor(name) {
  const slot = name.replace(/^BR_/, '').replace(/\.\d+$/, '');
  return (cache[slot] ||= build(slot));
}

// a lit fixture's diffuser: its own material so a flicker can drive it
export function glowMaterial(kind, intensity = 1) {
  const m = materialFor(LENS[kind][0]).clone();
  m.emissive = new THREE.Color(1, 0.97, 0.9);
  m.emissiveIntensity = GLOW[kind] * intensity;
  return m;
}
