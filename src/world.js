// The set: the static meshes, the light fixtures (instanced) and a small pool of real lights that follows the player,
// the two swinging exit doors, the water, the pager. Positions in layout.json are Unreal's cm (x, y, z); u2t() turns
// them into three.js metres (x, z, y).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshBVH, StaticGeometryGenerator } from 'three-mesh-bvh';
import { materialFor, glowMaterial, LENS, GLOW } from './materials.js';
import { flicker } from './flicker.js';

export const u2t = (p) => new THREE.Vector3(p[0] / 100, p[2] / 100, p[1] / 100);

const LIGHT = {   // per fixture kind: candela (lumens / 4 pi), where under the fixture, reach
  dome: { cd: 1800 / 12.57, drop: 0.1, reach: 14 },
  strip: { cd: 4600 / 12.57, drop: 0.1, reach: 18 },
  troffer: { cd: 3200 / 12.57, drop: 0.05, reach: 14 },
};
const POOL_SIZE = 6;        // real lights at once: the nearest lit fixtures get them (all shadowed, static shadows)
const COLOR = new THREE.Color(1.0, 0.95, 0.86);

export async function loadWorld(scene, onProgress) {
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
  level.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.material = materialFor(o.material.name);
    o.castShadow = o.receiveShadow = true;
  });
  scene.add(level.scene);
  level.scene.updateMatrixWorld(true);
  const gen = new StaticGeometryGenerator(level.scene);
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
            scene.add(m);
            flickering.push({ L, mat: m.material, kind });
          }
          continue;
        }
        const mat = isLens ? (state === 'off' ? materialFor(LENS[kind][1]) : glowMaterial(kind)) : materialFor(slot);
        const im = new THREE.InstancedMesh(prim.geometry, mat, sel.length);
        sel.forEach((L, i) => im.setMatrixAt(i, m4.makeTranslation(u2t(L.at))));
        im.castShadow = !isLens;
        im.receiveShadow = true;
        scene.add(im);
      }
    }
    for (const L of list) if (L.state !== 'off') lit.push({ ...L, pos: u2t(L.at).add(new THREE.Vector3(0, -LIGHT[kind].drop, 0)) });
  }

  // the pool of real lights
  const pool = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    const l = new THREE.PointLight(COLOR, 0, 14, 2);
    l.castShadow = true;
    l.shadow.mapSize.set(512, 512);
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
  scene.add(new THREE.HemisphereLight(0x9a9484, 0x1a1712, 0.025));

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

  // ---- the exit doors: a leaf (with its handle) turning about its hinge
  const doors = layout.exit_doors.map((d) => {
    const g = new THREE.Group();
    for (const n of ['SM_ExitLeaf', 'SM_ExitHandle']) for (const prim of parts[n] || []) {
      const m = new THREE.Mesh(prim.geometry, materialFor(prim.material.name));
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    const hinge = u2t(d.hinge_cm);
    const xa = u2t(d.x_axis.map((v) => v * 100));
    const ya = u2t(d.y_axis.map((v) => v * 100));
    const basis = new THREE.Matrix4().makeBasis(xa, new THREE.Vector3(0, 1, 0), ya);
    const base = new THREE.Quaternion().setFromRotationMatrix(basis);
    g.position.copy(hinge);
    g.quaternion.copy(base);
    scene.add(g);
    return { g, hinge, base, shut: Math.atan2(-xa.z, xa.x), width: d.width_cm / 100, angle: 0, vel: 0 };
  });

  // ---- the pager: 19 x real size, hovering, its face to the hero camera, turned 10 deg (as in build_level)
  const pg = layout.pager;
  const P = pager.scene;
  P.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  P.scale.setScalar(pg.scale);
  const yaw = THREE.MathUtils.degToRad(pg.yaw);
  const right = new THREE.Vector3(-Math.sin(yaw), 0, Math.cos(yaw));
  const face = new THREE.Vector3(-Math.cos(yaw), 0, -Math.sin(yaw));
  const pagerQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, new THREE.Vector3(0, 1, 0), face));
  P.quaternion.copy(pagerQ);
  const pagerBase = u2t(pg.at_cm).add(new THREE.Vector3(0, pg.hover_cm / 100, 0));
  P.position.copy(pagerBase);
  scene.add(P);
  // its glow (else it's a black slab in the dark, like LS_Dispatched's)
  const glow = new THREE.PointLight(0x8fb4ff, 1.2, 4, 2);
  glow.position.copy(pagerBase).add(new THREE.Vector3(0, 1.1, 0)).addScaledVector(face, 0.9);
  scene.add(glow);

  const cam = layout.cameras.CAM_Hero;
  const start = { pos: u2t(cam[0]), look: u2t(cam[1]) };

  const world = { scene, collider, doors, pools, start, pager: { obj: P, base: pagerBase, center: pagerBase.clone().add(new THREE.Vector3(0, 1.0, 0)) } };

  const tmp = new THREE.Vector3();
  const sway = new THREE.Quaternion();
  const right0 = new THREE.Vector3(0, 0, 1);       // its own face axis: a roll side to side
  world.update = (t, dt, player) => {
    // the real lights go to the nearest lit fixtures; a light keeps its fixture while it stays among them
    const ranked = lit.map((L) => [L, L.pos.distanceToSquared(player)]).sort((a, b) => a[1] - b[1])
      .slice(0, POOL_SIZE).map((a) => a[0]);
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
    for (const l of pool) {
      const L = l.userData.fixture;
      l.intensity = L ? LIGHT[L.kind].cd * (L.state === 'flicker' ? flicker(t, L.phase) : 1) : 0;
    }
    for (const f of flickering) f.mat.emissiveIntensity = GLOW[f.kind] * flicker(t, f.L.phase);

    // the pager: a slow bob and sway
    P.position.copy(pagerBase).add(tmp.set(0, Math.sin(t * 0.9) * 0.05, 0));
    P.quaternion.copy(pagerQ).multiply(sway.setFromAxisAngle(right0, Math.sin(t * 0.6) * 0.015));
  };
  return world;
}
