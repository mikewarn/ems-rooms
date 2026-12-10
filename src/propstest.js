// ?propstest[=N[,K]] (main.js imports this only then): a synthetic layout.props, to measure and check the props'
// instancing (world.js placeProps) before the real ones exist. Every spot found (~4000 on the current level) or N of
// them, in K kinds (default 16), each kind an existing fixture mesh re-exposed as SM_Prop_Test<i>_<mesh>, and a few
// entries of a kind that has no mesh (it should warn once):
//  - on the hallways' walls every 0.6 m, at the floor, facing out into the hallway: the exit and patient rooms' leaves
//    and handles in turn, a leaf every 1.2 m (the leaf's green EXIT plate is at its top, on the hallway's side; a handle
//    sticks out into the hallway);
//  - on the ceilings, 0.6 m apart where no wall is near: the dome (it hangs from its origin, as a ceiling prop would).
// Neighbours get different kinds, so every tile has every kind (the most draw calls).
// Found by rays from a grid at hand height over every storey: a floor under the point and a ceiling over it, then a
// wall within reach whose face looks back along the ray (the hallway's side of it).
// three.js comes from world.js (THREE in the call), not imported here: an import would split three into its own chunk
// in the build, for every page load.

const WALL_MESHES = ['SM_ExitLeaf', 'SM_ExitHandle', 'SM_RoomLeaf', 'SM_RoomHandle'];   // in turn along a wall
const CEILING_MESHES = ['SM_Dome'];
const STEP = 0.6;           // m: the grid, and the spacing along a wall
const REACH = 1.3;          // m: a wall this near a grid point (the hallways are 2.4 m wide)
const MIDDLE = 0.9;         // m: no wall this near: the middle of a hallway
const HAND = 1.2;           // m over the floor: the grid's height
const MISSING = 5;          // entries of a kind with no mesh

export function propsTest(arg) {
  const [n = Infinity, k = 16] = (arg || '').split(',').filter(Boolean).map(Number);
  return ({ THREE, layout, parts, bvh }) => {
    const t0 = performance.now();
    const box = bvh.getBoundingBox(new THREE.Box3());
    const floors = layout.storeys ? layout.storeys.map((s) => s.floor_cm / 100)
      : [0, (layout.basement?.floor_cm ?? -360) / 100];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, z]) => new THREE.Vector3(x, 0, z));
    const ray = new THREE.Ray();
    const cast = (o, d, far) => {
      ray.origin.copy(o);
      ray.direction.copy(d);
      return bvh.raycastFirst(ray, THREE.DoubleSide, 0, far);
    };
    const up = new THREE.Vector3(0, 1, 0);
    const down = new THREE.Vector3(0, -1, 0);
    const wall = new Map();
    const ceiling = [];
    const p = new THREE.Vector3();
    for (const f of floors) {
      for (let x = box.min.x + STEP / 2; x < box.max.x; x += STEP) {
        for (let z = box.min.z + STEP / 2; z < box.max.z; z += STEP) {
          p.set(x, f + HAND, z);
          const fl = cast(p, down, HAND + 0.3);
          if (!fl || fl.face.normal.y < 0.7 || fl.distance < HAND - 0.3) continue;
          const ce = cast(p, up, 4);
          if (!ce || ce.face.normal.y > -0.7) continue;
          const floorY = fl.point.y;
          let near = Infinity;
          dirs.forEach((d, i) => {
            const h = cast(p, d, REACH);
            if (!h) return;
            near = Math.min(near, h.distance);
            if (h.face.normal.dot(d) > -0.7) return;           // the wall's back: this point is inside something
            const nx = h.face.normal.x;
            const nz = h.face.normal.z;
            const len = Math.hypot(nx, nz);
            // one a grid step of wall: its line (across) and where along it, per storey and facing
            const ix = Math.round(h.point.x / STEP);
            const iz = Math.round(h.point.z / STEP);
            const [line, along] = i < 2 ? [ix, iz] : [iz, ix];
            const key = `${Math.round(floorY)}|${i}|${line}|${along}`;
            if (wall.has(key)) return;
            // Unreal's frame: (x, y, z) cm = three's (x, z, y) m; y_axis out of the wall, x_axis along it, x cross y up
            const ya = [nx / len, nz / len, 0];
            wall.set(key, { order: [Math.round(floorY), i, line, along],
              e: { hinge_cm: [h.point.x * 100, h.point.z * 100, floorY * 100], x_axis: [ya[1], -ya[0], 0], y_axis: ya } });
          });
          if (near > MIDDLE) {
            ceiling.push({ hinge_cm: [x * 100, z * 100, ce.point.y * 100], x_axis: [1, 0, 0], y_axis: [0, 1, 0] });
          }
        }
      }
    }
    // along each wall in turn (so the meshes alternate along it), then N of them (evenly through each list, keeping
    // the walls' and ceilings' proportion), K kinds round-robin (the walls' a multiple of their meshes)
    const walls = [...wall.values()].sort((a, b) => {
      for (let i = 0; i < 4; i++) if (a.order[i] !== b.order[i]) return a.order[i] - b.order[i];
      return 0;
    }).map((w) => w.e);
    const total = walls.length + ceiling.length;
    const pick = (list, want) => {
      if (want >= list.length) return list;
      const out = [];
      for (let i = 0; i < want; i++) out.push(list[Math.floor((i * list.length) / want)]);
      return out;
    };
    const nw = Math.min(walls.length, Math.round((Math.min(n, total) * walls.length) / total));
    const nc = Math.min(ceiling.length, Math.min(n, total) - nw);
    const per = WALL_MESHES.length;
    const kw = Math.max(per, per * Math.round((k * nw) / (nw + nc) / per));
    const kc = Math.max(1, k - kw);
    const kinds = (count, meshes, from) => Array.from({ length: count }, (_, i) => {
      const mesh = meshes[i % meshes.length];
      const kind = `Test${from + i}_${mesh.replace(/^SM_/, '')}`;
      parts['SM_Prop_' + kind] = parts[mesh];
      return kind;
    });
    const wk = kinds(kw, WALL_MESHES, 0);
    const ck = kinds(kc, CEILING_MESHES, kw);
    const props = [
      ...pick(walls, nw).map((e, i) => ({ kind: wk[i % kw], ...e })),
      ...pick(ceiling, nc).map((e, i) => ({ kind: ck[i % kc], ...e })),
      ...pick(walls, MISSING).map((e) => ({ kind: 'TestMissing', ...e })),
    ];
    console.info(`propstest: ${props.length} props (${nw} on walls of ${walls.length} found, ${nc} on ceilings of ` +
      `${ceiling.length}, ${MISSING} with no mesh) in ${kw} + ${kc} kinds, ${(performance.now() - t0).toFixed(0)} ms`);
    return props;
  };
}
