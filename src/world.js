// The set: the static meshes (in tiles), the light fixtures (instanced) and a small pool of real lights that follows the
// player, the swinging doors (the two exit doors, the break room's), the patient rooms' doors (one a run opens on the
// break room, see newRun), the locked doors, the props (instanced small fittings), the water, the pager; each storey's
// share of them drawn only while the camera can see that storey (showStoreys). Positions in layout.json are Unreal's
// cm (x, y, z); u2t() turns them into three.js metres (x, z, y).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshBVH, StaticGeometryGenerator } from 'three-mesh-bvh';
import { materialFor, glowMaterial, LENS, GLOW } from './materials.js';
import { flicker } from './flicker.js';
import { makePager } from './pager.js';
import { Directory } from './directory.js';
import { Stretchers } from './stretchers.js';
import { signMaker } from './signs.js';

export const u2t = (p) => new THREE.Vector3(p[0] / 100, p[2] / 100, p[1] / 100);

const LIGHT = {   // per fixture kind: candela (lumens / 4 pi), where under the fixture, reach
  dome: { cd: 1800 / 12.57, drop: 0.1, reach: 14 },
  strip: { cd: 4600 / 12.57, drop: 0.1, reach: 18 },
  troffer: { cd: 3200 / 12.57, drop: 0.05, reach: 14 },
  // the ambulance bay's PAR washes (colour and level: rave.js); the light 1.2 m under the can (just under it, the can's
  // shadow on the roof was a black disc 2 m across); 2000 cd (at 400 the bay read as a void round the beams)
  rave: { cd: 2000, drop: 1.2, reach: 18 },
};
const POOL_SIZE = 8;        // real lights at once: the nearest lit fixtures you can see get them (shadowed, static shadows;
                            // a phone: fewer, smaller shadow maps, see loadWorld's options)
const RANK_EVERY = 0.2;     // s between re-rankings
const CHECKS = 8;           // fixtures whose visibility is re-checked a frame (all of them every few frames)
const HIDDEN = 30;          // m added to a fixture neither it nor the floor under it in sight (another storey: twice;
                            // on a storey not drawn, see showStoreys: twice more)
const STAY = 1.5;           // m of preference for a fixture that has a light already (each move re-renders a shadow)
const COLOR = new THREE.Color(1.0, 0.95, 0.86);
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
// what the player walks on and into (level.glb's nodes, split into tiles <name>__<i>_<j>; a storey over Level 0 has its
// own, <name>_L1 for the one above it: SM_Walls_L1__2_3); trim, details, pipes aren't. SM_Shafts: the stairwells' walls,
// landings and ceilings, all storeys' (an older level.glb has them in SM_Walls, SM_Basement, SM_Ceiling)
const SOLID = new Set(['SM_Walls', 'SM_Floor', 'SM_Ceiling', 'SM_Stairs', 'SM_Basement', 'SM_PoolWing', 'SM_Rails',
  'SM_Shafts', 'SM_Bay', 'SM_BayGear']);
const solidMesh = (base) => SOLID.has(base.replace(/_L\d+$/, ''));
// the storeys' own static meshes (layout.storeys; see showStoreys): the basement's, Level 0's (the ground); every
// <name>_L<n> is the storey n over the ground's; the stairwells' (SM_Shafts, SM_Stairs, SM_Rails) and anything else are
// drawn from every storey
const STOREY_MESHES = { basement: ['SM_Basement', 'SM_Pipes', 'SM_PoolWing', 'SM_Details_B'],
  ground: ['SM_Walls', 'SM_Floor', 'SM_Ceiling', 'SM_Trim', 'SM_Details'] };
// m in plan from a stairwell's box within which every storey it joins is drawn. From inside one you see up and down its
// flights; from a hallway, through its door and up or down a flight to another storey's doorway: a sight line through
// two doorways a storey apart (>= 1.2 m between the one's head and the other's sill, <= ~8.5 m apart across the box)
// climbs >= 1 in 7, so from the eye (1.7 m over its floor) to the nearer doorway's sill is <= ~12 m
const NEAR_WELL = 12;
// the rooms' doors by kind (room_doors' kind): the closed leaf (instanced), the break room's swinging leaf when it's
// behind one, the room's sign (over the plaque, or over a utility room's label sign). A kind not listed: SM_<Kind>Leaf,
// SM_<Kind>RoomLeaf + SM_<Kind>RoomHandle, the plaque's sign
const cap = (k) => k[0].toUpperCase() + k.slice(1);
const LEAF = { patient: 'SM_PatientLeaf', utility: 'SM_UtilityLeaf', ward: 'SM_WardLeaf' };
const SWING = { patient: ['SM_RoomLeaf', 'SM_RoomHandle'], utility: ['SM_UtilityRoomLeaf'],
  ward: ['SM_WardRoomLeaf', 'SM_WardRoomHandle'] };
const SIGN = { utility: 'SM_BreakSignB' };
const leafPart = (k) => LEAF[k] || `SM_${cap(k)}Leaf`;
const swingParts = (k) => SWING[k] || [`SM_${cap(k)}RoomLeaf`, `SM_${cap(k)}RoomHandle`];
const signPart = (k) => SIGN[k] || 'SM_BreakSign';
const PLUG = { h: 2.1, depth: 0.3 };    // m: what fills a closed candidate's doorway, from the wall's face back into it
const LAST_DOOR = 'emsrooms.breakDoor';
// the props: drawn within reach of the camera (the haze hides 84 % at 30 m); the small ones nearer
const PROP_REACH = 30;      // m
const PROP_SMALL = { Outlet: 16, PlaqueSwitch: 16, Sprinkler: 16, CornerGuard: 16, Detector: 18 };    // m, by kind
const PROP_REFILL = 2;      // m the camera moves before the props within reach are gathered again

// propsTest (main.js, ?propstest only): makes a synthetic layout.props, see propstest.js. lockBreakDoor (every device
// now): the break room's door stays shut until the player checks it (doorcheck.js, world.unlockBreakDoor)
export async function loadWorld(scene, onProgress,
  { realLights = POOL_SIZE, shadowSize = 512, propsTest = null, lockBreakDoor = false, anisotropy = 8 } = {}) {
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_u, done, total) => onProgress?.(done / total);
  const gltf = new GLTFLoader(manager);
  const draco = new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/');
  gltf.setDRACOLoader(draco);
  const [layout, level, fixtures, pager, stretcher] = await Promise.all([
    fetch(import.meta.env.BASE_URL + 'assets/layout.json').then((r) => r.json()),
    gltf.loadAsync(import.meta.env.BASE_URL + 'assets/level.glb'),
    gltf.loadAsync(import.meta.env.BASE_URL + 'assets/fixtures.glb'),
    gltf.loadAsync(import.meta.env.BASE_URL + 'assets/pager.glb'),
    // (the stretchers in the hallways, stretchers.js; the game runs without them if it's missing)
    gltf.loadAsync(import.meta.env.BASE_URL + 'assets/stretcher.glb').catch((e) => {
      console.warn('world: no stretcher.glb, no stretchers:', e.message);
      return null;
    }),
  ]);

  // ---- the storeys (layout.storeys, layout.stairwells_cm; both optional). Each storey's static meshes, light fixtures,
  // closed doors, props and water are drawn only while the camera can see that storey (showStoreys); an older layout
  // has neither key, and everything is drawn as before
  const storeys = (layout.storeys || []).map((s) => ({ name: s.name, floor: s.floor_cm / 100, ceiling: s.ceiling_cm / 100 }))
    .sort((a, b) => a.floor - b.floor);
  const wells = (layout.stairwells_cm || []).map(([x0, x1, y0, y1, z0, z1]) =>     // three.js: x, z in plan, y up
    ({ x0: x0 / 100, x1: x1 / 100, z0: y0 / 100, z1: y1 / 100, y0: z0 / 100, y1: z1 / 100 }));
  // the storey a height is in: the highest whose floor it's over (a slab's lower half counts with the storey under it)
  const storeyAt = (y) => {
    let i = 0;
    while (i + 1 < storeys.length && y >= (storeys[i].ceiling + storeys[i + 1].floor) / 2) i++;
    return i;
  };
  const inWell = (p, m = 0.3) => wells.some((w) => p.x > w.x0 - m && p.x < w.x1 + m && p.z > w.z0 - m && p.z < w.z1 + m &&
    p.y > w.y0 - m && p.y < w.y1 + m);
  // which storey a thing at p (three.js) is drawn with: -1 always (in or at a stairwell: seen from any storey near it)
  const storeyOf = (p) => (storeys.length < 2 || inWell(p) ? -1 : storeyAt(p.y));
  let ground = storeys.findIndex((s) => s.name === 'ground');
  if (ground < 0) ground = storeys.findIndex((s) => Math.abs(s.floor) < 0.5);
  const meshStorey = (base) => {
    if (storeys.length < 2 || ground < 0) return -1;
    const up = /_L(\d+)$/.exec(base);
    const i = up ? ground + Number(up[1]) : STOREY_MESHES.ground.includes(base) ? ground
      : STOREY_MESHES.basement.includes(base) ? ground - 1 : -1;
    return i >= 0 && i < storeys.length ? i : -1;
  };
  const byStorey = storeys.map(() => []);         // what's drawn with each storey (its .visible follows it)
  const own = (o, i) => {
    if (i >= 0) byStorey[i].push(o);
    return o;
  };

  // ---- the signs' lettering (signs.js): one font texture for every text the level has; the fixtures' that move
  // (layout.part_texts) built once each, in their own frames, for meshes() to put on them
  const signs = signMaker([...(layout.texts || []), ...Object.values(layout.part_texts || {}).flat()],
    { materialFor, anisotropy });
  const partSigns = Object.fromEntries(Object.entries(layout.part_texts || {})
    .map(([name, ts]) => [name, signs(ts).map(([, m]) => m)]));

  // ---- the static set
  const solid = [];
  const tiles = new Set();
  let shafts = false;
  const bayTiles = [];            // the ambulance bay's (SM_Bay, SM_BayGear, SM_BayDetails): drawn only near it
  level.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.material = materialFor(o.material.name);
    o.castShadow = o.receiveShadow = true;
    let n = o;
    while (n.parent && n.parent !== level.scene) n = n.parent;
    const base = (n.userData.name || n.name).split('__')[0];
    if (solidMesh(base)) solid.push(o);
    if (base === 'SM_Shafts') shafts = true;
    if (!tiles.has(n)) {
      tiles.add(n);
      if (base.startsWith('SM_Bay')) bayTiles.push(n);
      else own(n, meshStorey(base));
    }
  });
  // the ambulance bay (layout.bay; rave_bay.py, rave.js): the ambulances' boxes are solid (their models come later)
  const BAY = layout.bay || null;
  for (const [x0, x1, y0, y1, z0, z1] of BAY?.blocks_cm || []) {
    const b = new THREE.Mesh(new THREE.BoxGeometry((x1 - x0) / 100, (z1 - z0) / 100, (y1 - y0) / 100));
    b.position.set((x0 + x1) / 200, (z0 + z1) / 200, (y0 + y1) / 200);
    b.updateMatrixWorld(true);
    solid.push(b);
  }
  // the dancers (user 2026-12-10; dancer.js): on the dance floor (their spots as fractions of crowd_cm along x and y),
  // off the line from the doorway to the stage's steps, each facing the doorway give or take (turn, rad)
  // (the plant moved in from the dark corner by the left ambulance, 0.8 / 0.28, when the nurse and the angel came)
  const DANCE_SPOTS = [['debroid', 0.6, 0.65, 0], ['male', 0.33, 0.24, -0.35], ['plant', 0.55, 0.36, 0.2],
    ['nurse', 0.36, 0.8, 0.3], ['angel', 0.8, 0.75, -0.4]];
  // and their places for the Thriller remix (user 2026-12-10: "Put the zombie character in the center of the 5 people";
  // routine.js): a wedge facing the doorway, its point (the zombie plant) on the line from the doorway to the stage's
  // steps; the next pair 0.9 m behind and 1.5 m out, the outer pair 1.8 m behind and 3 m out (cm from the doorway:
  // into the bay, across it). They walk, so they aren't in the collider: each is a body the player's pushed out of
  // (bodies: main.js keeps them where the dancers are)
  const WEDGE = { plant: [390, 0], debroid: [480, -150], nurse: [480, 150], male: [570, -300], angel: [570, 300] };
  const dancers = BAY?.crowd_cm && BAY.door ? DANCE_SPOTS.map(([name, fx, fy, turn]) => {
    const [x0, x1, y0, y1] = BAY.crowd_cm;
    const at = u2t([x0 + fx * (x1 - x0), y0 + fy * (y1 - y0), 0]);
    const to = u2t(BAY.door.at_cm).sub(at);
    const w = WEDGE[name];
    const [dx, , dy] = BAY.door.normal;
    const slot = w ? {
      at: u2t([BAY.door.at_cm[0] + dx * w[0] - dy * w[1], BAY.door.at_cm[1] + dy * w[0] + dx * w[1], 0]),
      yaw: Math.atan2(-dx, -dy),       // (facing back out of the doorway)
    } : null;
    return { name, at, yaw: Math.atan2(to.x, to.z) + turn, slot };
  }) : [];
  // storeys hidden only when the stairwells are their own meshes (else their walls, in the storeys' meshes, would
  // vanish from a hallway that looks into one from further off)
  const cull = storeys.length > 1 && wells.length > 0 && shafts;
  if (storeys.length > 1 && !cull) {
    console.warn(`world: ${storeys.length} storeys, ${wells.length} stairwells, ${shafts ? '' : 'no '}SM_Shafts: ` +
      'every storey drawn all the time');
  }
  scene.add(level.scene);
  level.scene.updateMatrixWorld(true);
  const gen = new StaticGeometryGenerator(solid);
  gen.attributes = ['position'];
  const collider = new THREE.Mesh(gen.generate());
  collider.geometry.boundsTree = new MeshBVH(collider.geometry);

  // fixtures.glb: one node per source mesh (a multi-material one is a group of primitives)
  const parts = {};
  fixtures.scene.traverse((o) => {
    if (!o.isMesh) return;
    let n = o;
    while (n.parent && n.parent !== fixtures.scene) n = n.parent;
    (parts[n.name] ||= []).push(o);
  });

  // ---- light fixtures: instanced by kind, state and storey; the flickering ones their own meshes
  const lit = [];
  const flickering = [];
  const byKind = {};
  for (const L of layout.lights) (byKind[L.kind] ||= []).push(L);
  const meshName = { dome: 'SM_Dome', strip: 'SM_Strip', troffer: 'SM_Troffer' };
  const m4 = new THREE.Matrix4();
  const yawOf = (L) => -THREE.MathUtils.degToRad(L.yaw || 0);      // Unreal's yaw: 0 along its x, 90 along its y
  for (const [name, list] of Object.entries(byKind)) {
    // (a kind this doesn't know: lit like a dome, its mesh SM_<Kind>)
    const kind = LIGHT[name] ? name : 'dome';
    if (kind !== name) console.warn(`world: light kind "${name}" unknown, lit like a dome`);
    for (const prim of parts[meshName[name] || `SM_${cap(name)}`] || []) {
      const slot = prim.material.name.replace(/^BR_/, '');
      const isLens = slot === LENS[kind][0];
      for (const state of ['on', 'off', 'flicker']) {
        const sel = list.filter((L) => L.state === state);
        if (!sel.length) continue;
        if (state === 'flicker' && isLens) {
          for (const L of sel) {
            const m = new THREE.Mesh(prim.geometry, glowMaterial(kind));
            m.position.copy(u2t(L.at));
            m.rotation.y = yawOf(L);
            scene.add(own(m, storeyOf(m.position)));
            flickering.push({ L, mat: m.material, kind });
          }
          continue;
        }
        const mat = isLens ? (state === 'off' ? materialFor(LENS[kind][1]) : glowMaterial(kind)) : materialFor(slot);
        const groups = new Map();       // by storey (-1: drawn from every storey)
        for (const L of sel) {
          const s = storeyOf(u2t(L.at));
          if (!groups.has(s)) groups.set(s, []);
          groups.get(s).push(L);
        }
        for (const [s, ls] of groups) {
          const im = new THREE.InstancedMesh(prim.geometry, mat, ls.length);
          ls.forEach((L, i) => im.setMatrixAt(i, m4.makeRotationY(yawOf(L)).setPosition(u2t(L.at))));
          im.castShadow = false;    // a housing right over its own light would black out the ceiling round it
          im.receiveShadow = true;
          scene.add(own(im, s));
        }
      }
    }
    for (const L of list) {
      if (L.state === 'off') continue;
      const pos = u2t(L.at).add(new THREE.Vector3(0, -LIGHT[kind].drop, 0));
      lit.push({ ...L, kind, pos, storey: storeyOf(u2t(L.at)) });
    }
  }
  // the bay's PAR washes: lit fixtures whose colour and level rave.js sets every frame
  const bayWashes = (BAY?.washes || []).map((w) => {
    const pos = u2t(w.at_cm).add(new THREE.Vector3(0, -LIGHT.rave.drop, 0));
    return { at: w.at_cm, state: 'on', phase: 0, kind: 'rave', pos, storey: -1, rave: true,   // (6 m up: the bay's, not Level 1's)
      color: new THREE.Color(1, 1, 1), level: 0 };
  });
  // and a key light on the DJ from the front truss's middle (its level and colour: main.js)
  const djSpot = BAY?.dj_cm ? { at: [6590, 0, 540], state: 'on', phase: 0, kind: 'rave', pos: u2t([6590, 0, 540]),
    storey: -1, rave: true, color: new THREE.Color(1, 0.86, 0.74), level: 0 } : null;
  lit.push(...bayWashes, ...(djSpot ? [djSpot] : []));
  // the floor under each (10 cm up): seeing it counts as seeing the light
  const bvh = collider.geometry.boundsTree;
  for (const L of lit) {
    const hit = bvh.raycastFirst(new THREE.Ray(L.pos, DOWN), THREE.DoubleSide, 0, 10);
    L.floor = hit ? hit.point.clone().setY(hit.point.y + 0.1) : L.pos.clone().setY(L.pos.y - 2.5);
  }

  // the pool of real lights
  const pool = [];
  for (let i = 0; i < realLights; i++) {
    const l = new THREE.PointLight(COLOR, 0, 14, 2);
    l.castShadow = true;
    l.shadow.mapSize.set(shadowSize, shadowSize);
    l.shadow.camera.near = 0.15;
    l.shadow.bias = -0.002;
    l.shadow.radius = 3;
    l.shadow.autoUpdate = false;
    l.userData.fixture = null;
    scene.add(l);
    pool.push(l);
  }
  // the pools' underwater lamps: cheap, unshadowed, always on, a few of them
  const lamps = new THREE.Group();
  (layout.pool_lamps || []).forEach((p, i) => {
    if (i % 2) return;
    const l = new THREE.PointLight(new THREE.Color(0.75, 0.93, 1.0), 25, 7, 2);
    l.position.copy(u2t(p.at_cm)).addScaledVector(u2t(p.normal.map((v) => v * 100)), 0.25);
    lamps.add(l);
  });
  scene.add(lamps);
  // the bounce Unreal's Lumen gave: a faint fill, so the walls between the working lights stay just readable (exposure
  // 0.02 and ACES's toe: 16 here is a dim fill); ceilings get less than walls and floors
  scene.add(new THREE.HemisphereLight(0x9a9484, 0x4a463e, 16));

  // ---- the water: SM_Water sits where make_level0 put it
  for (const prim of parts.SM_Water || []) {
    const w = new THREE.Mesh(prim.geometry, materialFor('Water'));
    w.renderOrder = 2;
    prim.geometry.computeBoundingBox();
    scene.add(own(w, storeyOf(prim.geometry.boundingBox.getCenter(new THREE.Vector3()))));
  }
  const pools = layout.pools.map((p) => ({
    x0: p.box_cm[0] / 100, x1: p.box_cm[1] / 100, z0: p.box_cm[2] / 100, z1: p.box_cm[3] / 100,
    floor: p.floor_cm / 100, water: p.water_cm / 100, deep: p.water_cm - p.floor_cm > 100,
  }));

  // ---- the swinging doors (the exit doors, the break room's): a leaf (with its handle) turning about its hinge.
  // A door's frame (layout): hinge_cm on the wall's face at the floor, x_axis hinge to latch, y_axis out to the hallway
  const axis = (v) => u2t(v.map((x) => x * 100));
  const frame = (d) => new THREE.Matrix4().makeBasis(axis(d.x_axis), UP, axis(d.y_axis)).setPosition(u2t(d.hinge_cm));
  const meshes = (names, into) => {
    for (const n of names) {
      for (const prim of parts[n] || []) {
        const m = new THREE.Mesh(prim.geometry, materialFor(prim.material.name));
        m.castShadow = m.receiveShadow = !m.material.transparent;
        m.userData.part = n;
        into.add(m);
      }
      for (const src of partSigns[n] || []) {      // its lettering (layout.part_texts), riding on it
        const m = new THREE.Mesh(src.geometry, src.material);
        m.receiveShadow = true;
        m.renderOrder = src.renderOrder;
        m.userData.part = n;
        into.add(m);
      }
    }
    return into;
  };
  const hang = (door, d, inset = 0) => {      // (re)hang a door in d's opening, its hinge inset cm back from the face
    const xa = axis(d.x_axis);
    const ya = axis(d.y_axis);
    door.hinge = u2t(d.hinge_cm).addScaledVector(ya, -inset / 100);
    door.base = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xa, UP, ya));
    door.shut = Math.atan2(-xa.z, xa.x);
    door.width = d.width_cm / 100;
    door.angle = door.vel = door.shadowAt = 0;
    door.g.position.copy(door.hinge);
    door.g.quaternion.copy(door.base);
    door.g.updateMatrixWorld(true);
    return door;
  };
  const swinging = (d, names, inset) => {
    const g = meshes(names, new THREE.Group());
    if (!g.children.length) return null;
    scene.add(g);
    return hang({ g }, d, inset);
  };
  // the rooms' doors (layout room_doors: the patient rooms' on Level 0, the utility rooms' in the basement, the psych
  // ward's upstairs; the old layout: one fixed break_door, the room in level.glb). The break room's swinging leaf is
  // the kind of door it's behind this run (the other kinds' meshes hidden; a patient room's if fixtures.glb has none
  // for that kind)
  const roomDoors = layout.room_doors || [];
  const kindOf = (d) => d.kind || 'patient';
  const candidates = roomDoors.filter((d) => d.candidate);
  const BR = layout.break_room;
  const swingFor = (k) => (swingParts(k).some((n) => parts[n]) ? swingParts(k) : SWING.patient);
  const swingAll = [...new Set(['patient', ...candidates.map(kindOf)].flatMap(swingFor))];
  const breakDoor = roomDoors.length
    ? (candidates.length && BR ? swinging(candidates[0], swingAll, BR.leaf_inset_cm) : null)
    : layout.break_door && swinging(layout.break_door, SWING.patient);
  // (the exit doors swing for the pager too: `exit`, pager.js's pushDoors)
  const exitDoors = layout.exit_doors.map((d) => swinging(d, ['SM_ExitLeaf', 'SM_ExitHandle'])).filter(Boolean);
  for (const d of exitDoors) d.exit = true;
  // the ambulance bay's double doors: two leaves meeting in the middle, the player's to push (not the pager's: it waits
  // outside, see main.js)
  const bayDoors = (BAY?.leaves || []).map((d) => swinging(d, ['SM_BayLeaf', 'SM_BayHandle'])).filter(Boolean);
  const doors = [...exitDoors, ...bayDoors, breakDoor].filter(Boolean);
  // their leaves hide what's behind them (they aren't in the collider); not through the glass
  const allLeaves = [];
  for (const d of doors) d.g.traverse((o) => { if (o.isMesh && !o.material.transparent) allLeaves.push(o); });
  for (const o of allLeaves) o.geometry.boundsTree ||= new MeshBVH(o.geometry);
  let leaves = allLeaves;     // the ones showing (newRun)

  // the rooms' closed leaves: instanced by kind (a patient room's SM_PatientLeaf, a utility room's SM_UtilityLeaf, the
  // psych ward's SM_WardLeaf, ...) and storey, one instance a door; the break room's is hidden (see newRun)
  const doorStorey = (d) => storeyOf(u2t(d.hinge_cm).add(UP));     // (1 m over its sill)
  const leafOf = new Map();       // door -> [its set's InstancedMeshes, its instance]
  for (const kind of new Set(roomDoors.map(kindOf))) {
    const part = leafPart(kind);
    const ds = roomDoors.filter((d) => kindOf(d) === kind);
    if (!parts[part]) {
      console.warn(`world: no ${part} in fixtures.glb; ${ds.length} ${kind} doors' leaves not drawn`);
      continue;
    }
    const groups = new Map();
    for (const d of ds) {
      const s = doorStorey(d);
      if (!groups.has(s)) groups.set(s, []);
      groups.get(s).push(d);
    }
    for (const [s, gs] of groups) {
      const ims = parts[part].map((prim) => {
        const im = new THREE.InstancedMesh(prim.geometry, materialFor(prim.material.name), gs.length);
        gs.forEach((d, i) => im.setMatrixAt(i, frame(d)));
        im.castShadow = false;  // flat in the wall: a shadow only onto the wall
        im.receiveShadow = true;
        scene.add(own(im, s));
        return im;
      });
      gs.forEach((d, i) => leafOf.set(d, [ims, i]));
    }
  }
  const setLeaf = (d, m) => {
    const [ims, i] = leafOf.get(d) || [[]];
    for (const im of ims) {
      im.setMatrixAt(i, m);
      im.instanceMatrix.needsUpdate = true;
    }
  };

  // ---- the props: the repeated small fittings (door hardware, grilles, detectors, sconces, outlets, ...): layout.props,
  // each in a door's frame (hinge_cm its origin), its kind's mesh SM_Prop_<kind> in fixtures.glb (see placeProps)
  const props = placeProps(propsTest ? propsTest({ THREE, layout, parts, bvh }) : layout.props || [], parts, frame,
    storeyOf);
  scene.add(props.group);
  // the static signs' lettering (layout.texts), from a font texture (signs.js); an older level.glb has it as geometry
  for (const [s, mesh] of signs(layout.texts || [], storeyOf)) scene.add(own(mesh, s));

  // the break room: its shell, contents, details and sign, in its own frame (origin mid-doorway on the wall's face,
  // x along the wall, latch to hinge, y into the room), and its two domes, lit
  const room = meshes(['SM_BreakShell', 'SM_BreakRoom', 'SM_BreakDetails', 'SM_BreakSign', 'SM_BreakSignB'],
    new THREE.Group());
  const roomLit = [];
  if (BR && breakDoor) {
    for (const c of BR.domes_cm || []) {
      const local = u2t(c.length > 2 ? c : [c[0], c[1], BR.ceiling_cm]);
      for (const prim of parts.SM_Dome || []) {
        const slot = prim.material.name.replace(/^BR_/, '');
        const m = new THREE.Mesh(prim.geometry, slot === LENS.dome[0] ? glowMaterial('dome') : materialFor(slot));
        m.position.copy(local);
        m.receiveShadow = true;
        room.add(m);
      }
      roomLit.push({ kind: 'dome', state: 'on', phase: 0, local, pos: new THREE.Vector3(), floor: new THREE.Vector3() });
    }
    room.visible = false;
    scene.add(room);
  }
  lit.push(...roomLit);
  // what's solid for this run: the break room's shell and furniture, and plugs in the other candidates' doorways
  const runCollider = breakDoor && roomDoors.length ? new THREE.Mesh(new THREE.BufferGeometry()) : null;

  // the locked doors: their faces (the player rattles the handle walking into one); each knows its door and number
  const byId = new Map(roomDoors.map((d) => [d.id, d]));
  const locked = (layout.locked_doors || []).map((d) => ({
    at: u2t(d.at_cm), n: u2t(d.normal.map((v) => v * 100)).setY(0).normalize(), half: d.width_cm / 200, kind: d.kind,
    door: d.door, number: byId.get(d.door)?.number,
  }));

  // the start: in front of the directory board, facing it (an older layout: the hero camera's spot and view)
  const cam = layout.cameras.CAM_Hero;
  const start = layout.start ? { pos: u2t(layout.start.pos_cm), look: u2t(layout.start.look_cm) }
    : { pos: u2t(cam[0]), look: u2t(cam[1]) };
  const board = layout.directory ? new Directory(layout.directory, { u2t, axis,
    floors: new Set(roomDoors.map((d) => d.number?.[0]).filter(Boolean)) }) : null;
  if (board) scene.add(board.group);

  // ---- the pager: 19 x real size, hovering; it hunts the player (pager.js: a random spot each run, then along the
  // hallways at 1 / 1.5 of the player's run). Its glow: else it's a black slab in the dark, like LS_Dispatched's
  const P = pager.scene;
  P.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  P.scale.setScalar(layout.pager.scale);
  scene.add(P);
  const glow = new THREE.PointLight(0x8fb4ff, 1.2, 4, 2);
  scene.add(glow);
  // what it goes over (the stretchers, refilled each run: stretchers.js's place(); pager.js reads it)
  const obstacles = { list: [], version: 0 };
  const pagerBox = new THREE.Box3().setFromObject(P);         // (at the origin)
  const hunter = makePager({ layout, model: P, glow, box: pagerBox,
    start: start.pos.clone().setY(0), collider, obstacles });   // (the collider: the door heads and steps over and under it)

  // ---- the start screen's shot (menushot.js; user 2026-12-10: the menu see-through, "show the pager hovering in the
  // distance"): down the hero camera's hallway (A, toward its end), the pager under the first steadily lit fixture
  // more than 4 m past the hero camera, over the hallway's middle, on its storey (else where Unreal had it,
  // layout.pager); the room behind it for the camera: to the wall, less a metre
  const heroAt = u2t(cam[0]);
  const along = u2t(cam[1]).sub(heroAt).setY(0).normalize();
  const past = (p) => (p.x - heroAt.x) * along.x + (p.z - heroAt.z) * along.z;
  const aside = (p) => Math.abs((p.x - heroAt.x) * along.z - (p.z - heroAt.z) * along.x);
  const over = lit.filter((L) => L.state === 'on' && L.storey === storeyOf(heroAt) && aside(L.pos) < 0.6 &&
    past(L.pos) > 4).sort((a, b) => past(a.pos) - past(b.pos))[0];
  const stageAt = over ? over.floor.clone().setY(over.floor.y - 0.1) : u2t(layout.pager.at_cm);
  const behind = bvh.raycastFirst(new THREE.Ray(stageAt.clone().setY(stageAt.y + 1.35), along.clone().negate()),
    THREE.DoubleSide);
  const menuShot = { at: stageAt, along, back: behind ? behind.distance - 1 : 18,
    lift: (layout.pager.hover_cm ?? 35) / 100 - pagerBox.min.y, scale: layout.pager.scale };

  // ---- the stretchers (user 2026-12-10: obstacles to jump over; stretchers.js): placed each run across hallways; their
  // boxes go in the run collider, their shape to the pager
  // (every door's middle at the floor, its half width: the stretchers keep clear of them)
  const doorMids = [...roomDoors.map((d) => [d, false]), ...layout.exit_doors.map((d) => [d, true])].map(([d, exit]) =>
    Object.assign(u2t(d.hinge_cm).addScaledVector(axis(d.x_axis), d.width_cm / 200), { half: d.width_cm / 200, exit }));
  if (BAY) doorMids.push(Object.assign(u2t(BAY.door.at_cm), { half: BAY.door.width_cm / 200, exit: false }));
  const lowBoxes = (layout.low_cm || []).map(([x0, x1, y0, y1, z]) => ({ x0: x0 / 100, x1: x1 / 100, z0: y0 / 100,
    z1: y1 / 100, y: z / 100 }));
  const wingBox = layout.wing_cm && { x0: layout.wing_cm[0] / 100, x1: layout.wing_cm[1] / 100,
    z0: layout.wing_cm[2] / 100, z1: layout.wing_cm[3] / 100 };
  const stretchers = stretcher ? new Stretchers(stretcher.scene, { scene, own, storeys, storeyAt,
    rects: hunter.nav.rects, pools, wing: wingBox, wells, bvh, lit: () => lit, doors: doorMids, low: lowBoxes,
    start: start.pos, obstacles }) : null;

  // ---- which storeys are drawn: the camera's own, and every storey a stairwell joins while the camera is within
  // NEAR_WELL m of its box in plan (and within its height). The others' static meshes, light fixtures, closed doors,
  // props, water, and the break room if it's on one, are hidden, so neither the view nor a shadow map draws them (a
  // light's shadow map is only re-rendered when it moves; see update for the storeys shown again). The lights, the
  // pager, the swinging doors and anything in a stairwell are drawn from every storey.
  const shown = storeys.map(() => true);
  let shownAt = 0;                // bumped whenever `shown` changes (the props gather again)
  let roomStorey = -1;
  const showRoom = () => {
    const on = roomStorey < 0 || !cull || shown[roomStorey];
    room.visible = !!chosen && on;
    if (breakDoor) breakDoor.g.visible = on;
  };
  const planTo = (w, p) => Math.hypot(Math.max(w.x0 - p.x, 0, p.x - w.x1), Math.max(w.z0 - p.z, 0, p.z - w.z1));
  // the storeys shown again this frame (null: none)
  const showStoreys = (eye) => {
    if (!cull) return null;
    const want = storeys.map(() => false);
    want[storeyAt(eye.y)] = true;
    for (const w of wells) {
      if (planTo(w, eye) > NEAR_WELL || eye.y < w.y0 - 1 || eye.y > w.y1 + 1) continue;
      storeys.forEach((s, i) => { if (s.ceiling > w.y0 && s.floor < w.y1) want[i] = true; });
    }
    let fresh = null;
    let changed = false;
    want.forEach((on, i) => {
      if (on === shown[i]) return;
      shown[i] = on;
      for (const o of byStorey[i]) o.visible = on;
      if (on) (fresh ||= []).push(i);
      changed = true;
    });
    if (changed) {
      shownAt++;
      showRoom();
    }
    return fresh;
  };

  // the ambulance bay's boxes (three.js: x, z in plan): inside it (past its doorway's middle), near it (drawn)
  const planBox = ([x0, x1, y0, y1]) => ({ x0: x0 / 100, x1: x1 / 100, z0: y0 / 100, z1: y1 / 100 });
  const inPlan = (b, p) => p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1;
  const bayBox = BAY && {
    in: planBox([BAY.door.at_cm[0] + 15, ...BAY.box_cm.slice(1, 4)]),
    near: (p) => inPlan(bayBox.drawn, p),
    drawn: planBox(BAY.near_cm),
  };
  let bayNear = !BAY;
  for (const n of bayTiles) n.visible = false;

  const w = layout.wing_cm || [600, 4440, -3240, -780];
  const world = {
    scene, collider, runCollider, doors, locked, pools, start,
    stretchers,             // this run's in stretchers.spots ({ pos, yaw, storey, ceiling }); null without the model
    obstacles,              // what the pager goes over ({ list, version }: stretchers.js)
    bodies: [],             // what moves and the player can't walk through: { p (its feet, three.js), r, h } (the dancers)
    // the storeys (bottom up: name, floor, ceiling, m; none in an older layout), the stairwells' boxes (three.js: x0,
    // x1, z0, z1 in plan, y0, y1), the storey a height is in, and which storeys are drawn now (all of them unless the
    // layout has both)
    storeys, stairwells: wells, storeyAt, drawn: shown,
    props: props.group,     // the props' InstancedMeshes (SM_Prop_<kind>__<slot>); userData: counts per kind, drawn
    wing: { x0: w[0] / 100, x1: w[1] / 100, z0: w[2] / 100, z1: w[3] / 100 },    // the pool wing (in the basement)
    pager: hunter,          // obj, center, touches(feet), spawn(feet), chase(dt, feet), pose(t)
    menuShot,               // the start screen's shot: the pager's feet, the way the hallway runs toward it, the room
                            // behind it, its model's origin over its feet, its scale (menushot.js)
    breakDoor: null,        // the room_doors id the break room is behind this run
    breakNumber: null,      // its number (H-427, B-316)
    doorFaces: locked,      // every door's face that doesn't open by itself, the break room's too (doorcheck.js)
    breakLocked: () => !!breakDoor?.locked,
    // the ambulance bay's rave (layout.bay; null in an older layout): its layout, the washes rave.js lights, whether
    // it's drawn now, whether p (the player's feet) is in it, where the pager waits meanwhile
    bay: BAY && {
      layout: BAY, washes: bayWashes, doors: bayDoors, djSpot,
      dancers,              // [{ name, at, yaw, slot: { at, yaw } }]: the dancers' spots, their places in the wedge
      near: () => bayNear,
      inside: (p) => inPlan(bayBox.in, p) && p.y > -0.5 && p.y < BAY.box_cm[5] / 100,
      wait: u2t(BAY.wait_cm),
    },
    loader: new GLTFLoader().setDRACOLoader(draco),   // for what's loaded after the start (the ambulances)
  };

  // can the eye see this point? the set, this run's walls, then the doors' leaves
  const ray = new THREE.Ray();
  const rc = new THREE.Raycaster();
  rc.firstHitOnly = true;
  const seen = (eye, p) => {
    const d = eye.distanceTo(p) - 0.05;
    ray.origin.copy(eye);
    ray.direction.subVectors(p, eye).normalize();
    if (bvh.raycastFirst(ray, THREE.DoubleSide, 0, d)) return false;
    if (runCollider?.geometry.boundsTree?.raycastFirst(ray, THREE.DoubleSide, 0, d)) return false;
    rc.ray.copy(ray);
    rc.far = d;
    return !rc.intersectObjects(leaves, false).length;
  };
  const check = (L, eye) => { L.seen = L.pos.distanceTo(eye) < 40 && (seen(eye, L.pos) || seen(eye, L.floor)); };
  // the lit fixtures by distance, a fixture out of sight pushed far down the list
  const rank = (eye) => {
    const has = new Set(pool.map((l) => l.userData.fixture));
    return lit.filter((L) => !L.rave || bayNear).map((L) => {
      let s = L.pos.distanceTo(eye);
      if (!L.seen) s += Math.abs(L.floor.y - (eye.y - 1.7)) > 2.5 ? 2 * HIDDEN : HIDDEN;
      if (L.storey >= 0 && !shown[L.storey]) s += 2 * HIDDEN;     // on a storey not drawn: after every one that is
      return [L, has.has(L) ? s - STAY : s];
    }).sort((a, b) => a[1] - b[1]).slice(0, realLights).map((a) => a[0]);
  };

  let rankIn = 0;
  let next = 0;
  const last = new THREE.Vector3(1e9, 0, 0);

  // a new run (the start, a death, a restart): the break room behind another candidate's door than last time
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const roomQ = new THREE.Matrix4();
  let chosen = null;
  world.newRun = () => {
    const blocks = stretchers ? stretchers.place() : [];     // (before the pager's spawn: it rises over them)
    for (const l of pool) l.shadow.needsUpdate = true;      // (the stretchers have moved: no old ones' shadows)
    hunter.spawn(start.pos.clone().setY(0));
    if (!runCollider || !candidates.length) return;
    let prev = null;
    try { prev = localStorage.getItem(LAST_DOOR); } catch { /* private mode: any door */ }
    const pick = candidates.length > 1 ? candidates.filter((d) => String(d.id) !== prev) : candidates;
    const d = pick[Math.floor(Math.random() * pick.length)];
    try { localStorage.setItem(LAST_DOOR, String(d.id)); } catch { /* as above */ }

    // its closed leaf out, the last one's back; the swinging leaf in its doorway, a patient room's or a utility
    // room's; the room's sign for that floor
    if (chosen) setLeaf(chosen, frame(chosen));
    setLeaf(d, hidden);
    chosen = d;
    world.breakDoor = d.id;
    world.breakNumber = d.number;
    hang(breakDoor, d, BR.leaf_inset_cm);
    const kind = kindOf(d);
    const swing = swingFor(kind);
    breakDoor.g.traverse((o) => { if (o.userData.part) o.visible = swing.includes(o.userData.part); });
    leaves = allLeaves.filter((o) => o.visible);
    room.traverse((o) => { if (o.userData.part?.startsWith('SM_BreakSign')) o.visible = o.userData.part === signPart(kind); });
    board?.draw(d, roomDoors);
    breakDoor.locked = lockBreakDoor;
    breakDoor.openTo = 0;

    // the room behind it
    const xa = axis(d.x_axis);
    const ya = axis(d.y_axis);
    room.position.copy(u2t(d.hinge_cm)).addScaledVector(xa, d.width_cm / 200);
    room.quaternion.setFromRotationMatrix(roomQ.makeBasis(xa.clone().negate(), UP, ya.clone().negate()));
    roomStorey = doorStorey(d);
    showRoom();
    room.updateMatrixWorld(true);
    for (const L of roomLit) {
      L.storey = roomStorey;
      L.pos.copy(L.local).applyMatrix4(room.matrixWorld).y -= LIGHT.dome.drop;
      L.floor.copy(L.pos).setY(room.position.y + 0.1);
      L.seen = false;
    }
    // the real lights start over (two fixtures moved, and every shadow near either room)
    for (const l of pool) {
      if (roomLit.includes(l.userData.fixture)) l.userData.fixture = null;
      l.shadow.needsUpdate = true;
    }
    last.set(1e9, 0, 0);

    // this run's collider: plugs in the other candidates' doorways, the room's shell and furniture (not its details)
    const tris = [];
    for (const c of candidates) {
      if (c === d) continue;
      const m = frame(c).multiply(new THREE.Matrix4().makeTranslation(c.width_cm / 200, PLUG.h / 2, -PLUG.depth / 2));
      tris.push([new THREE.BoxGeometry(c.width_cm / 100, PLUG.h, PLUG.depth), m]);
    }
    room.traverse((o) => {
      if (o.userData.part === 'SM_BreakShell' || o.userData.part === 'SM_BreakRoom') tris.push([o.geometry, o.matrixWorld]);
    });
    tris.push(...blocks);       // the stretchers, a box a slice
    runCollider.geometry.dispose();
    runCollider.geometry = merged(tris);
    runCollider.geometry.boundsTree = new MeshBVH(runCollider.geometry);

    // its handle doesn't rattle any more; the last one's does
    world.locked = locked.filter((L) => L.door !== d.id);
  };
  // the break room's door, checked (doorcheck.js): it unlocks and swings open, into the room, and stays open
  world.unlockBreakDoor = () => {
    if (!breakDoor) return;
    breakDoor.locked = false;
    const xa = axis(chosen.x_axis);
    const into = xa.clone().applyAxisAngle(UP, 0.5).dot(axis(chosen.y_axis)) < 0 ? 1 : -1;  // + turns the leaf inward?
    breakDoor.openTo = into * 1.35;
    breakDoor.vel = into * 2.0;
  };
  // is the player (feet at p) in the break room? well inside it, past its doorway (main.js: the run's won)
  const rel = new THREE.Vector3();
  world.inBreakRoom = (p) => {
    if (!chosen || !BR || breakDoor?.locked) return false;
    const [x0, x1, , y1] = BR.inside_cm.map((v) => v / 100);
    rel.subVectors(p, room.position);
    const lx = -rel.dot(axis(chosen.x_axis));      // the room's x (-x_axis) and y (-y_axis, into the room)
    const ly = -rel.dot(axis(chosen.y_axis));
    return Math.abs(rel.y) < 1.2 && lx > x0 + 0.1 && lx < x1 - 0.1 && ly > 0.9 && ly < y1;
  };
  // back out of it, in the hallway (main.js: after the win, stepping back out starts a new run): the player's middle
  // more than their radius past the door's line, or nowhere near the room
  world.leftBreakRoom = (p) => {
    if (!chosen) return true;
    rel.subVectors(p, room.position);
    return -rel.dot(axis(chosen.y_axis)) < -0.4 || Math.abs(rel.y) > 1.5 || rel.lengthSq() > 100;
  };
  world.update = (t, dt, eye) => {
    // the storeys the eye can see. A light's shadow map leaves out what was hidden when it was rendered (under a light
    // on Level 0 it's the basement's soffit, a back face to it, that stops its light at the floor: three.js casts a
    // single-sided face's shadow from its back), so a storey shown again re-renders them all, once (as a respawn does:
    // walking to within NEAR_WELL of a stairwell, or through one to another storey)
    if (showStoreys(eye)) for (const l of pool) if (l.userData.fixture) l.shadow.needsUpdate = true;
    // the ambulance bay: drawn while the eye's on the ground storey near it (in it, or in the hallways by its doors);
    // shown again, the lights re-render their shadows (one in the hallway outside drew its map without the bay's walls)
    const near = !!BAY && bayBox.near(eye) && (ground < 0 || storeyAt(eye.y) === ground);
    if (near !== bayNear) {
      bayNear = near;
      for (const n of bayTiles) n.visible = near;
      if (near) for (const l of pool) if (l.userData.fixture) l.shadow.needsUpdate = true;
    }
    // which fixtures the eye can see: a few a frame, all at once after a jump (the start, a respawn)
    const jumped = eye.distanceToSquared(last) > 4;
    last.copy(eye);
    for (let i = Math.min(jumped ? lit.length : CHECKS, lit.length); i > 0; i--) {
      check(lit[next], eye);
      next = (next + 1) % lit.length;
    }
    // the real lights go to the lit fixtures in sight; a light keeps its fixture while it stays among them
    if (jumped) rankIn = 0;
    if ((rankIn -= dt) <= 0) {
      rankIn = RANK_EVERY;
      const ranked = rank(eye);
      const keep = new Set(pool.map((l) => l.userData.fixture).filter((f) => ranked.includes(f)));
      const free = pool.filter((l) => !keep.has(l.userData.fixture));
      for (const L of ranked) {
        if (keep.has(L)) continue;
        const l = free.shift();
        l.userData.fixture = L;
        l.position.copy(L.pos);
        l.distance = LIGHT[L.kind].reach;
        l.shadow.needsUpdate = true;
      }
    }
    // a door swinging: the lights near it re-render their shadows every few degrees
    for (const d of doors) {
      if (Math.abs(d.angle - d.shadowAt) < 0.05) continue;
      d.shadowAt = d.angle;
      for (const l of pool) if (l.userData.fixture && l.position.distanceToSquared(d.hinge) < 64) l.shadow.needsUpdate = true;
    }
    for (const l of pool) {
      const L = l.userData.fixture;
      l.intensity = L ? LIGHT[L.kind].cd * (L.rave ? L.level : L.state === 'flicker' ? flicker(t, L.phase) : 1) : 0;
      l.color.copy(L?.rave ? L.color : COLOR);
    }
    for (const f of flickering) f.mat.emissiveIntensity = GLOW[f.kind] * flicker(t, f.L.phase);
    props.update(eye, shown, shownAt);

    hunter.pose(t);         // where it's got to, bobbing and swaying
  };
  return world;
}

// layout.props as InstancedMeshes: one per kind and primitive (material slot) for the whole level, so a few dozen draw
// calls however big the level is. update(eye, shown, stamp) gathers the instances within the kind's reach of the camera
// (PROP_REACH, PROP_SMALL; the margin PROP_REFILL) and on a storey drawn (shown[storey]; storeyOf(point) gives each
// instance's, -1 for always) to the front of the kind's instance buffer (one, shared by its slots) whenever the camera
// has moved PROP_REFILL m or the storeys drawn have changed (stamp), and draws only those. Kinds come from the layout:
// a kind without a mesh warns once. Drawn only: not in the collider (nor in the lights' sight checks), and no shadows
// of their own; they take the real lights' shadows. They're in the scene from the load (all of them drawn until the
// first update), before any shadow map is rendered or the materials are compiled.
function placeProps(entries, parts, frame, storeyOf = () => -1) {
  const group = new THREE.Group();
  group.name = 'props';
  group.matrixAutoUpdate = false;
  const byKind = new Map();
  for (const e of entries) {
    if (!byKind.has(e.kind)) byKind.set(e.kind, []);
    byKind.get(e.kind).push(e);
  }
  const counts = {};
  const kinds = [];
  const m4 = new THREE.Matrix4();
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const [kind, list] of byKind) {
    const prims = parts['SM_Prop_' + kind];
    if (!prims) {
      console.warn(`props: no SM_Prop_${kind} in fixtures.glb; its ${list.length} not drawn`);
      continue;
    }
    if (list.some(skewed)) {
      console.warn(`props: ${kind}: some frames aren't level unit axes with x_axis cross y_axis up (mirrored or tilted); ` +
        'drawn as given');
    }
    // each slot's geometry in the kind's frame (a node's own transform, identity as exported, baked in), their bounds
    const geos = prims.map((prim) => {
      prim.updateWorldMatrix(true, false);
      return prim.matrixWorld.equals(m4.identity()) ? prim.geometry : prim.geometry.clone().applyMatrix4(prim.matrixWorld);
    });
    box.makeEmpty();
    for (const g of geos) {
      g.computeBoundingBox();
      box.union(g.boundingBox);
    }
    const centre = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(v).length() / 2;
    // every instance's matrix and middle
    const n = list.length;
    const all = new Float32Array(n * 16);
    const mid = new Float32Array(n * 3);
    const storey = new Int8Array(n);
    list.forEach((e, i) => {
      const f = frame(e);
      f.toArray(all, i * 16);
      v.copy(centre).applyMatrix4(f).toArray(mid, i * 3);
      storey[i] = storeyOf(v);
    });
    const shown = new THREE.InstancedBufferAttribute(all.slice(), 16).setUsage(THREE.DynamicDrawUsage);
    const meshes = geos.map((g, j) => {
      const im = new THREE.InstancedMesh(g, materialFor(prims[j].material.name), n);
      im.instanceMatrix = shown;
      im.frustumCulled = false;   // what it draws is all round the camera: its bounding sphere would always be in view
      im.castShadow = false;      // small, on a wall or ceiling; the shadow maps stay as cheap as they were
      im.receiveShadow = true;
      im.matrixAutoUpdate = false;
      im.name = `SM_Prop_${kind}__${prims[j].material.name.replace(/^BR_/, '').replace(/\.\d+$/, '')}`;
      im.userData.kind = kind;
      group.add(im);
      return im;
    });
    const reach = (PROP_SMALL[kind] ?? PROP_REACH) + radius + PROP_REFILL;
    kinds.push({ n, all, mid, storey, shown, meshes, reach2: reach * reach });
    counts[kind] = n;
  }
  group.userData.counts = counts;
  group.userData.drawn = 0;

  const last = new THREE.Vector3(Infinity, 0, 0);
  let lastStamp = 0;
  const update = (eye, drawnStoreys = [], stamp = 0) => {
    if (stamp === lastStamp && eye.distanceToSquared(last) < PROP_REFILL * PROP_REFILL) return;
    last.copy(eye);
    lastStamp = stamp;
    let drawn = 0;
    for (const K of kinds) {
      const { all, mid, storey } = K;
      const dst = K.shown.array;
      let c = 0;
      for (let i = 0; i < K.n; i++) {
        if (storey[i] >= 0 && drawnStoreys[storey[i]] === false) continue;
        const dx = mid[i * 3] - eye.x;
        const dy = mid[i * 3 + 1] - eye.y;
        const dz = mid[i * 3 + 2] - eye.z;
        if (dx * dx + dy * dy + dz * dz > K.reach2) continue;
        for (let k = 0, a = i * 16, b = c * 16; k < 16; k++) dst[b + k] = all[a + k];
        c++;
      }
      if (c) {
        K.shown.clearUpdateRanges();
        K.shown.addUpdateRange(0, c * 16);
        K.shown.needsUpdate = true;
      }
      for (const im of K.meshes) {
        im.count = c;
        im.visible = c > 0;
      }
      drawn += c;
    }
    group.userData.drawn = drawn;
  };
  return { group, update };
}

// a prop's frame (Unreal's): x_axis and y_axis level unit vectors at right angles, x cross y up (else the instance is
// tilted, or mirrored: an InstancedMesh doesn't flip the faces' winding for a mirrored instance as a Mesh does)
function skewed({ x_axis: x, y_axis: y }) {
  const E = 1e-3;
  return Math.abs(x[2]) > E || Math.abs(y[2]) > E || Math.abs(Math.hypot(x[0], x[1]) - 1) > E ||
    Math.abs(Math.hypot(y[0], y[1]) - 1) > E || Math.abs(x[0] * y[0] + x[1] * y[1]) > E || x[0] * y[1] - x[1] * y[0] < 0;
}

// [geometry, matrix] pairs as one triangle soup, positions only (for a BVH)
function merged(list) {
  let n = 0;
  for (const [g] of list) n += g.index ? g.index.count : g.attributes.position.count;
  const out = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  let o = 0;
  for (const [g, m] of list) {
    const pos = g.attributes.position;
    const idx = g.index;
    const count = idx ? idx.count : pos.count;
    for (let i = 0; i < count; i++) {
      v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m);
      out[o++] = v.x; out[o++] = v.y; out[o++] = v.z;
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(out, 3));
}
