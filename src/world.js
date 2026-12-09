// The set: the static meshes (in tiles), the light fixtures (instanced) and a small pool of real lights that follows the
// player, the swinging doors (the two exit doors, the break room's), the patient rooms' doors (one a run opens on the
// break room, see newRun), the locked doors, the props (instanced small fittings), the water, the pager. Positions in
// layout.json are Unreal's cm (x, y, z);
// u2t() turns them into three.js metres (x, z, y).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshBVH, StaticGeometryGenerator } from 'three-mesh-bvh';
import { materialFor, glowMaterial, LENS, GLOW } from './materials.js';
import { flicker } from './flicker.js';
import { makePager } from './pager.js';
import { Directory } from './directory.js';

export const u2t = (p) => new THREE.Vector3(p[0] / 100, p[2] / 100, p[1] / 100);

const LIGHT = {   // per fixture kind: candela (lumens / 4 pi), where under the fixture, reach
  dome: { cd: 1800 / 12.57, drop: 0.1, reach: 14 },
  strip: { cd: 4600 / 12.57, drop: 0.1, reach: 18 },
  troffer: { cd: 3200 / 12.57, drop: 0.05, reach: 14 },
};
const POOL_SIZE = 8;        // real lights at once: the nearest lit fixtures you can see get them (shadowed, static shadows;
                            // a phone: fewer, smaller shadow maps, see loadWorld's options)
const RANK_EVERY = 0.2;     // s between re-rankings
const CHECKS = 8;           // fixtures whose visibility is re-checked a frame (all of them every few frames)
const HIDDEN = 30;          // m added to a fixture neither it nor the floor under it in sight (another storey: twice)
const STAY = 1.5;           // m of preference for a fixture that has a light already (each move re-renders a shadow)
const COLOR = new THREE.Color(1.0, 0.95, 0.86);
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
// what the player walks on and into (level.glb's nodes, split into tiles <name>__<i>_<j>); trim, details, pipes aren't
const SOLID = new Set(['SM_Walls', 'SM_Floor', 'SM_Ceiling', 'SM_Stairs', 'SM_Basement', 'SM_PoolWing', 'SM_Rails']);
const PLUG = { h: 2.1, depth: 0.3 };    // m: what fills a closed candidate's doorway, from the wall's face back into it
const LAST_DOOR = 'emsrooms.breakDoor';
// the props: drawn within reach of the camera (the haze hides 84 % at 30 m); the small ones nearer
const PROP_REACH = 30;      // m
const PROP_SMALL = { Outlet: 16, PlaqueSwitch: 16, Sprinkler: 16, CornerGuard: 16, Detector: 18 };    // m, by kind
const PROP_REFILL = 2;      // m the camera moves before the props within reach are gathered again

// propsTest (main.js, ?propstest only): makes a synthetic layout.props, see propstest.js. lockBreakDoor (every device
// now): the break room's door stays shut until the player checks it (doorcheck.js, world.unlockBreakDoor)
export async function loadWorld(scene, onProgress,
  { realLights = POOL_SIZE, shadowSize = 512, propsTest = null, lockBreakDoor = false } = {}) {
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_u, done, total) => onProgress?.(done / total);
  const gltf = new GLTFLoader(manager);
  const draco = new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/');
  gltf.setDRACOLoader(draco);
  const [layout, level, fixtures, pager] = await Promise.all([
    fetch(import.meta.env.BASE_URL + 'assets/layout.json').then((r) => r.json()),
    gltf.loadAsync(import.meta.env.BASE_URL + 'assets/level.glb'),
    gltf.loadAsync(import.meta.env.BASE_URL + 'assets/fixtures.glb'),
    gltf.loadAsync(import.meta.env.BASE_URL + 'assets/pager.glb'),
  ]);

  // ---- the static set
  const solid = [];
  level.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.material = materialFor(o.material.name);
    o.castShadow = o.receiveShadow = true;
    let n = o;
    while (n.parent && n.parent !== level.scene) n = n.parent;
    if (SOLID.has((n.userData.name || n.name).split('__')[0])) solid.push(o);
  });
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

  // ---- light fixtures: instanced by kind and state; the flickering ones their own meshes
  const lit = [];
  const flickering = [];
  const byKind = {};
  for (const L of layout.lights) (byKind[L.kind] ||= []).push(L);
  const meshName = { dome: 'SM_Dome', strip: 'SM_Strip', troffer: 'SM_Troffer' };
  const m4 = new THREE.Matrix4();
  const yawOf = (L) => -THREE.MathUtils.degToRad(L.yaw || 0);      // Unreal's yaw: 0 along its x, 90 along its y
  for (const [kind, list] of Object.entries(byKind)) {
    for (const prim of parts[meshName[kind]] || []) {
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
            scene.add(m);
            flickering.push({ L, mat: m.material, kind });
          }
          continue;
        }
        const mat = isLens ? (state === 'off' ? materialFor(LENS[kind][1]) : glowMaterial(kind)) : materialFor(slot);
        const im = new THREE.InstancedMesh(prim.geometry, mat, sel.length);
        sel.forEach((L, i) => im.setMatrixAt(i, m4.makeRotationY(yawOf(L)).setPosition(u2t(L.at))));
        im.castShadow = false;      // a housing right over its own light would black out the ceiling round it
        im.receiveShadow = true;
        scene.add(im);
      }
    }
    for (const L of list) if (L.state !== 'off') lit.push({ ...L, pos: u2t(L.at).add(new THREE.Vector3(0, -LIGHT[kind].drop, 0)) });
  }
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
    scene.add(w);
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
    for (const n of names) for (const prim of parts[n] || []) {
      const m = new THREE.Mesh(prim.geometry, materialFor(prim.material.name));
      m.castShadow = m.receiveShadow = !m.material.transparent;
      m.userData.part = n;
      into.add(m);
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
  // the rooms' doors (layout room_doors: the patient rooms' upstairs, the utility rooms' in the basement; the old
  // layout: one fixed break_door, the room in level.glb). The break room's swinging leaf is a patient room's or a
  // utility room's, whichever floor it's on this run (the other's meshes hidden)
  const roomDoors = layout.room_doors || [];
  const kindOf = (d) => d.kind || 'patient';
  const candidates = roomDoors.filter((d) => d.candidate);
  const BR = layout.break_room;
  const SWING = { patient: ['SM_RoomLeaf', 'SM_RoomHandle'], utility: ['SM_UtilityRoomLeaf'] };
  const breakDoor = roomDoors.length
    ? (candidates.length && BR ? swinging(candidates[0], [...SWING.patient, ...SWING.utility], BR.leaf_inset_cm) : null)
    : layout.break_door && swinging(layout.break_door, SWING.patient);
  const doors = [...layout.exit_doors.map((d) => swinging(d, ['SM_ExitLeaf', 'SM_ExitHandle'])), breakDoor].filter(Boolean);
  // their leaves hide what's behind them (they aren't in the collider); not through the glass
  const allLeaves = [];
  for (const d of doors) d.g.traverse((o) => { if (o.isMesh && !o.material.transparent) allLeaves.push(o); });
  for (const o of allLeaves) o.geometry.boundsTree ||= new MeshBVH(o.geometry);
  let leaves = allLeaves;     // the ones showing (newRun)

  // the rooms' closed leaves: instanced, one instance a door, a patient room's (SM_PatientLeaf) or a utility room's
  // (SM_UtilityLeaf); the break room's is hidden (see newRun)
  const LEAF = { patient: 'SM_PatientLeaf', utility: 'SM_UtilityLeaf' };
  const leafSets = {};
  for (const [kind, part] of Object.entries(LEAF)) {
    const ds = roomDoors.filter((d) => kindOf(d) === kind);
    if (!ds.length || !parts[part]) continue;
    leafSets[kind] = { doors: ds, ims: parts[part].map((prim) => {
      const im = new THREE.InstancedMesh(prim.geometry, materialFor(prim.material.name), ds.length);
      ds.forEach((d, i) => im.setMatrixAt(i, frame(d)));
      im.castShadow = false;    // flat in the wall: a shadow only onto the wall
      im.receiveShadow = true;
      scene.add(im);
      return im;
    }) };
  }
  const setLeaf = (d, m) => {
    const set = leafSets[kindOf(d)];
    if (!set) return;
    const i = set.doors.indexOf(d);
    for (const im of set.ims) {
      im.setMatrixAt(i, m);
      im.instanceMatrix.needsUpdate = true;
    }
  };

  // ---- the props: the repeated small fittings (door hardware, grilles, detectors, sconces, outlets, ...): layout.props,
  // each in a door's frame (hinge_cm its origin), its kind's mesh SM_Prop_<kind> in fixtures.glb (see placeProps)
  const props = placeProps(propsTest ? propsTest({ THREE, layout, parts, bvh }) : layout.props || [], parts, frame);
  scene.add(props.group);

  // the break room: its shell, contents, details and sign, in its own frame (origin mid-doorway on the wall's face,
  // x along the wall, latch to hinge, y into the room), and its two domes, lit
  const room = meshes(['SM_BreakShell', 'SM_BreakRoom', 'SM_BreakDetails', 'SM_BreakSign', 'SM_BreakSignB'],
    new THREE.Group());
  const SIGN = { patient: 'SM_BreakSign', utility: 'SM_BreakSignB' };   // over the plaque / over the label sign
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
  const board = layout.directory ? new Directory(layout.directory, { u2t, axis }) : null;
  if (board) scene.add(board.group);

  // ---- the pager: 19 x real size, hovering; it hunts the player (pager.js: a random spot each run, then along the
  // hallways at 1 / 1.5 of the player's run). Its glow: else it's a black slab in the dark, like LS_Dispatched's
  const P = pager.scene;
  P.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  P.scale.setScalar(layout.pager.scale);
  scene.add(P);
  const glow = new THREE.PointLight(0x8fb4ff, 1.2, 4, 2);
  scene.add(glow);
  const hunter = makePager({ layout, model: P, glow, box: new THREE.Box3().setFromObject(P),    // (at the origin)
    start: start.pos.clone().setY(0) });

  const w = layout.wing_cm || [600, 4440, -3240, -780];
  const world = {
    scene, collider, runCollider, doors, locked, pools, start,
    props: props.group,     // the props' InstancedMeshes (SM_Prop_<kind>__<slot>); userData: counts per kind, drawn
    wing: { x0: w[0] / 100, x1: w[1] / 100, z0: w[2] / 100, z1: w[3] / 100 },    // the pool wing (in the basement)
    pager: hunter,          // obj, center, touches(feet), spawn(feet), chase(dt, feet), pose(t)
    breakDoor: null,        // the room_doors id the break room is behind this run
    breakNumber: null,      // its number (H-427, B-316)
    doorFaces: locked,      // every door's face that doesn't open by itself, the break room's too (doorcheck.js)
    breakLocked: () => !!breakDoor?.locked,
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
    return lit.map((L) => {
      let s = L.pos.distanceTo(eye);
      if (!L.seen) s += Math.abs(L.floor.y - (eye.y - 1.7)) > 2.5 ? 2 * HIDDEN : HIDDEN;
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
    breakDoor.g.traverse((o) => { if (o.userData.part) o.visible = SWING[kind].includes(o.userData.part); });
    leaves = allLeaves.filter((o) => o.visible);
    room.traverse((o) => { if (o.userData.part?.startsWith('SM_BreakSign')) o.visible = o.userData.part === SIGN[kind]; });
    board?.draw(d, roomDoors);
    breakDoor.locked = lockBreakDoor;
    breakDoor.openTo = 0;

    // the room behind it
    const xa = axis(d.x_axis);
    const ya = axis(d.y_axis);
    room.position.copy(u2t(d.hinge_cm)).addScaledVector(xa, d.width_cm / 200);
    room.quaternion.setFromRotationMatrix(roomQ.makeBasis(xa.clone().negate(), UP, ya.clone().negate()));
    room.visible = true;
    room.updateMatrixWorld(true);
    for (const L of roomLit) {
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
  world.update = (t, dt, eye) => {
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
      l.intensity = L ? LIGHT[L.kind].cd * (L.state === 'flicker' ? flicker(t, L.phase) : 1) : 0;
    }
    for (const f of flickering) f.mat.emissiveIntensity = GLOW[f.kind] * flicker(t, f.L.phase);
    props.update(eye);

    hunter.pose(t);         // where it's got to, bobbing and swaying
  };
  return world;
}

// layout.props as InstancedMeshes: one per kind and primitive (material slot) for the whole level, so a few dozen draw
// calls however big the level is. update(eye) gathers the instances within the kind's reach of the camera (PROP_REACH,
// PROP_SMALL; the margin PROP_REFILL) to the front of the kind's instance buffer (one, shared by its slots) whenever the
// camera has moved PROP_REFILL m, and draws only those. Kinds come from the layout: a kind without a mesh warns once.
// Drawn only: not in the collider (nor in the lights' sight checks), and no shadows of their own; they take the real
// lights' shadows. They're in the scene from the load (all of them drawn until the first update), before any shadow
// map is rendered or the materials are compiled.
function placeProps(entries, parts, frame) {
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
    list.forEach((e, i) => {
      const f = frame(e);
      f.toArray(all, i * 16);
      v.copy(centre).applyMatrix4(f).toArray(mid, i * 3);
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
    kinds.push({ n, all, mid, shown, meshes, reach2: reach * reach });
    counts[kind] = n;
  }
  group.userData.counts = counts;
  group.userData.drawn = 0;

  const last = new THREE.Vector3(Infinity, 0, 0);
  const update = (eye) => {
    if (eye.distanceToSquared(last) < PROP_REFILL * PROP_REFILL) return;
    last.copy(eye);
    let drawn = 0;
    for (const K of kinds) {
      const { all, mid } = K;
      const dst = K.shown.array;
      let c = 0;
      for (let i = 0; i < K.n; i++) {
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
