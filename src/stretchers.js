// Stretchers in the hallways (user, 2026-12-10: "a stretcher model that i would like to use as an obstacle the player
// has to jump over ... spawn in random locations in the hallway and the player has to jump over it? The pager will
// just hover over it"). The user's stretcher (public/assets/stretcher.glb: tools/export_stretcher.py's web copy of the
// Unreal project's), PER_STOREY[0]-PER_STOREY[1] of them (at random) on each storey every run (the load, a death, R;
// user: "we can have like two or three per hallway", read as per floor: it had been 4 a storey; then "Lets add some
// more stretchers": 4 or 5; then "closer to 15 stretchers per floor. Make sure they spawn in different locations each
// game": 14-16, and each game keeps PREV from the last game's (remembered across reloads, PREV_KEY) unless a storey
// can't fit them otherwise), each laid ACROSS a hallway
// narrow enough that it blocks it (2.02 m long in 2.2-2.65 m: less than the player's 0.7 m is left either side), so
// you jump it (user, then: "We dont need a crazy amount of stretchers either, and we need to make sure it wont block any
// doors"). Where: a hallway's straight stretch (no junction, stairwell, pool or alcove beside it: rays at the walls),
// FROM_DOOR (an exit door) or FROM_ROOM_DOOR (a room's) m of floor clear between it and every door on the hallway
// (either wall, or its end), lit (a lit fixture within LIT_NEAR that sees it, so you see it coming), FROM_START from
// the start and APART from each other, with headroom for the pager over it (layout.low_cm: soffits, hanging signs, pipes, strip lights).
//
// Its shape, measured once from the model: its highest surface over each CELL square of its footprint (`heights`).
// From that: the player's collision, a box per SLICE across it to that slice's height (into world.js's run collider);
// and for the pager (pager.js, `obstacles`), each placed one's cells in the world and the headroom over it.
// Drawn as a group of meshes each (one per material, the geometry and materials shared), in a group per storey
// (world.js's `own`: hidden with their storey). Not instanced: one InstancedMesh spans its whole storey, so it's never
// culled, and every point light re-rendering its shadow drew all ~15 of the storey's six times over; apart, the camera
// and each light draw only the ones in their reach.
import * as THREE from 'three';

export const PER_STOREY = [14, 16];
const CELL = 0.05;              // m: the heights' grid
const SLICE = 0.1;              // m along it: one collision box
const HALL = [2.2, 2.65];       // m: a hallway's width it may lie across
const LONG = 6;                 // m: the hallway's length, at least
const END = 1.6;                // m from the hallway's ends (a junction, a corner, a dead end), at least
const APART = 14;               // m between two on a storey, at least (less if the storey can't fit them: a storey
                                // has 100-145 m of hallway where one may go, about 30 at 12 m apart)
const PREV = 3;                 // m from any of the last game's, while the storey can fit them that way
const PREV_KEY = 'emsrooms.stretchers';     // (localStorage: the last game's, so a reload's differ too)
const FROM_START = 14;          // m from the start
const FROM_DOOR = 1.2;          // m of floor clear along the hallway between an exit door's edge and it (their 1 m
                                // leaves swing out into the hallway too)
const FROM_ROOM_DOOR = 0.3;     // m for the rooms' doors (they open into the room): you can still stand right in front
                                // of one to check it (doorcheck.js: your middle within its edges + 0.1 m; the capsule
                                // is 0.35 m round, the door 1 m wide). It was 1.2 for them too, which left too few
                                // spots for ~15 a storey (most of a hallway's length is near a door)
const DEPTH = 0.38;             // m: its half depth along the hallway (0.6 m wide), turned up to JITTER: 0.298 cos
                                // + 1.11 sin JITTER = 0.37
const FROM_WELL = 3;            // m from a stairwell's box
const LIT_NEAR = 12;            // m: a lit fixture this near that sees it (9 left ~25 % fewer places)
const HEADROOM = 2.4;           // m over the floor at least (the pager, 2 m tall, squeezes to 0.7 over it)
const LOW_REACH = 0.7;          // m round its footprint the headroom counts, across the hallway
const LOW_ALONG = 2.5;          // m and along it (the pager rises over it from ~3.7 m off its line and settles over
                                // ~4 m after: something low just off its ends would leave it too little room, pager.js)
const JUMP_ROOM = 2.75;         // m over the floor clear where you'd jump it (its middle, JUMP_BOX): a jump puts your
const JUMP_BOX = [0.6, 0.9];    // eyes 2.66 m up (player.js), into a soffit, a sign or a strip light lower than that.
                                // m either side of its middle across the hallway, and along it
const JITTER = 0.07;            // rad it's turned off square, at most
const TRIES = 600;

const UP = new THREE.Vector3(0, 1, 0);

export class Stretchers {
  // model: stretcher.glb's scene. ctx: from world.js (see its call)
  constructor(model, ctx) {
    this.ctx = ctx;
    this.spots = [];                    // this run's: { pos (floor, middle), yaw, storey }
    this.colliders = [];                // this run's collision boxes: [geometry, matrix] (world.js merges them)

    // its parts (one per material), the metal capped as the set's (materials.js: no environment map)
    model.updateMatrixWorld(true);
    const parts = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      const m = o.material;
      if (m.metalness > 0.7) m.metalness = 0.7;
      parts.push({ g, m });
    });
    this.measure(parts);

    // per storey a group of as many as a storey gets, each a group of its parts
    const n = Math.max(1, ctx.storeys.length);
    this.meshes = [];
    for (let s = 0; s < n; s++) {
      const storey = new THREE.Group();
      storey.name = 'stretchers';
      const set = Array.from({ length: PER_STOREY[1] }, () => {
        const one = new THREE.Group();
        one.name = 'stretcher';
        one.visible = false;
        for (const { g, m } of parts) {
          const mesh = new THREE.Mesh(g, m);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          one.add(mesh);
        }
        storey.add(one);
        return one;
      });
      ctx.scene.add(ctx.own(storey, ctx.storeys.length ? s : -1));
      this.meshes.push(set);
    }
    this.box = new THREE.BoxGeometry(1, 1, 1);
    this.ray = new THREE.Ray();
    this.litNear = LIT_NEAR;            // (tests: Infinity leaves the lighting out)
  }

  // its highest surface over each CELL square of its footprint, from its triangles (each one's highest corner over
  // every cell its plan's box touches: a little high on a slope, never low); the collision slices from that
  measure(parts) {
    const bb = new THREE.Box3();
    for (const { g } of parts) { g.computeBoundingBox(); bb.union(g.boundingBox); }
    this.bounds = bb;
    const x0 = bb.min.x;
    const z0 = bb.min.z;
    const nx = Math.ceil((bb.max.x - x0) / CELL);
    const nz = Math.ceil((bb.max.z - z0) / CELL);
    const h = new Float32Array(nx * nz);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (const { g } of parts) {
      const p = g.attributes.position;
      const idx = g.index;
      const n = idx ? idx.count : p.count;
      for (let t = 0; t < n; t += 3) {
        const v = (k) => (idx ? idx.getX(t + k) : t + k);
        a.fromBufferAttribute(p, v(0)); b.fromBufferAttribute(p, v(1)); c.fromBufferAttribute(p, v(2));
        const top = Math.max(a.y, b.y, c.y);
        if (top < 0.01) continue;
        const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - x0) / CELL));
        const i1 = Math.min(nx - 1, Math.floor((Math.max(a.x, b.x, c.x) - x0) / CELL));
        const k0 = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - z0) / CELL));
        const k1 = Math.min(nz - 1, Math.floor((Math.max(a.z, b.z, c.z) - z0) / CELL));
        for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) if (top > h[i * nz + k]) h[i * nz + k] = top;
      }
    }
    this.grid = { x0, z0, nx, nz, h };
    // the cells with stretcher in them (local x, z of their middles, height)
    const cells = [];
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      if (h[i * nz + k] > 0.02) cells.push(x0 + (i + 0.5) * CELL, z0 + (k + 0.5) * CELL, h[i * nz + k]);
    }
    this.cells = Float32Array.from(cells);
    // the collision: a box per SLICE along it, across the cells there, as high as the highest
    const per = Math.max(1, Math.round(SLICE / CELL));
    this.slices = [];
    for (let i = 0; i < nx; i += per) {
      let top = 0;
      let za = Infinity;
      let zb = -Infinity;
      for (let j = i; j < Math.min(nx, i + per); j++) {
        for (let k = 0; k < nz; k++) {
          const v = h[j * nz + k];
          if (v <= 0.02) continue;
          top = Math.max(top, v);
          za = Math.min(za, z0 + k * CELL);
          zb = Math.max(zb, z0 + (k + 1) * CELL);
        }
      }
      if (top > 0.02) this.slices.push({ xa: x0 + i * CELL, xb: Math.min(bb.max.x, x0 + (i + per) * CELL), za, zb, top });
    }
    this.top = bb.max.y;
  }

  // a new run: 14-16 (PER_STOREY) on each storey, away from the last game's; their instances, collision boxes, and the
  // pager's obstacles
  place() {
    const ctx = this.ctx;
    if (!this.prev) {
      try { this.prev = JSON.parse(localStorage.getItem(PREV_KEY) || '[]').map((a) => new THREE.Vector3(...a)); }
      catch { this.prev = []; }
    }
    const spots = this.pick();
    this.spots = spots;
    this.prev = spots.map((s) => s.pos.clone());
    try { localStorage.setItem(PREV_KEY, JSON.stringify(this.prev.map((p) => p.toArray().map((v) => +v.toFixed(2))))); }
    catch { /* (private mode: this session only) */ }
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const n = this.meshes.length;
    const byStorey = Array.from({ length: n }, () => []);
    for (const s of spots) byStorey[Math.max(0, Math.min(n - 1, s.storey))].push(s);
    byStorey.forEach((list, si) => this.meshes[si].forEach((g, i) => {
      const s = list[i];
      g.visible = !!s;
      if (!s) return;
      g.position.copy(s.pos);
      g.quaternion.setFromAxisAngle(UP, s.yaw);
      g.updateMatrixWorld(true);
    }));
    // the player's collision: a box per slice; the pager's: its cells in the world, the headroom over it
    this.colliders = [];
    const list = [];
    for (const s of spots) {
      const at = m4.compose(s.pos, q.setFromAxisAngle(UP, s.yaw), one).clone();
      for (const sl of this.slices) {
        const m = at.clone().multiply(new THREE.Matrix4().makeTranslation((sl.xa + sl.xb) / 2, sl.top / 2, (sl.za + sl.zb) / 2))
          .multiply(new THREE.Matrix4().makeScale(sl.xb - sl.xa, sl.top, sl.zb - sl.za));
        this.colliders.push([this.box, m]);
      }
      const cs = new Float32Array(this.cells.length);
      const c = Math.cos(s.yaw);
      const sn = Math.sin(s.yaw);
      let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
      for (let i = 0; i < this.cells.length; i += 3) {
        const lx = this.cells[i];
        const lz = this.cells[i + 1];
        const x = s.pos.x + c * lx + sn * lz;           // (a turn of yaw about +y: x' = x cos + z sin, z' = -x sin + z cos)
        const z = s.pos.z - sn * lx + c * lz;
        cs[i] = x; cs[i + 1] = z; cs[i + 2] = s.pos.y + this.cells[i + 2];
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
      list.push({ x0: x0 - CELL / 2, x1: x1 + CELL / 2, z0: z0 - CELL / 2, z1: z1 + CELL / 2, floor: s.pos.y,
        top: s.pos.y + this.top, ceiling: s.ceiling, cells: cs, cell: CELL });
    }
    ctx.obstacles.list = list;
    ctx.obstacles.version++;
    return this.colliders;
  }

  // the spots: storey by storey, at random along its hallways, each checked (see the header)
  pick() {
    const ctx = this.ctx;
    const out = [];
    const nS = Math.max(1, ctx.storeys.length);
    const len = (r) => Math.max(r.x1 - r.x0, r.z1 - r.z0);
    const over = (r, q, m = 0) => r.x0 < q.x1 + m && r.x1 > q.x0 - m && r.z0 < q.z1 + m && r.z1 > q.z0 - m;
    const halls = ctx.rects.filter((r) => {
      const w = Math.min(r.x1 - r.x0, r.z1 - r.z0);
      return r.ya === r.yb && w >= HALL[0] && w <= HALL[1] && len(r) >= LONG &&
        !ctx.pools.some((p) => over(r, p)) && !(ctx.wing && over(r, ctx.wing) && r.ya < -1) &&
        !ctx.wells.some((q) => over(r, q, FROM_WELL) && r.ya > q.y0 - 0.5 && r.ya < q.y1);
    });
    for (let s = 0; s < nS; s++) {
      const mine = halls.filter((r) => (ctx.storeys.length ? ctx.storeyAt(r.ya + 0.5) === s : true));
      if (!mine.length) continue;
      const sum = mine.reduce((t, r) => t + len(r) - 2 * END, 0);
      const got = [];
      const want = PER_STOREY[0] + Math.floor(Math.random() * (PER_STOREY[1] - PER_STOREY[0] + 1));
      // away from the last game's first (APART down to 8 m), then not (down to 4)
      for (const [avoid, least] of [[true, 8], [false, 4]]) for (let apart = APART; apart > least && got.length < want; apart *= 0.85) {
        for (let tries = 0; tries < TRIES && got.length < want; tries++) {
          let u = Math.random() * sum;
          let r = mine[0];
          for (const h of mine) { u -= len(h) - 2 * END; if (u <= 0) { r = h; break; } }
          const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
          const f = Math.random();
          const pos = new THREE.Vector3(
            alongX ? THREE.MathUtils.lerp(r.x0 + END, r.x1 - END, f) : (r.x0 + r.x1) / 2,
            r.ya,
            alongX ? (r.z0 + r.z1) / 2 : THREE.MathUtils.lerp(r.z0 + END, r.z1 - END, f));
          if (avoid && (this.prev || []).some((p) => Math.abs(p.y - pos.y) < 2 && Math.hypot(p.x - pos.x, p.z - pos.z) < PREV)) continue;
          const spot = this.check(r, pos, alongX, got.concat(out), apart);
          if (spot) got.push({ ...spot, storey: s });
        }
      }
      out.push(...got);
    }
    return out;
  }

  // is this spot (the middle of hallway r at pos) right for one? Its { pos, yaw, ceiling }, or null
  check(r, pos, alongX, taken, apart) {
    const ctx = this.ctx;
    const st = ctx.start;
    if (Math.hypot(pos.x - st.x, pos.z - st.z) < FROM_START && Math.abs(pos.y - st.y) < 2) return null;
    if (taken.some((t) => Math.abs(t.pos.y - pos.y) < 2 && Math.hypot(t.pos.x - pos.x, t.pos.z - pos.z) < apart)) return null;
    // every door on this hallway (its middle within the hallway's width, so either wall, or the end wall): FROM_DOOR
    // of floor between the door's edge and this one, along the hallway
    const half = Math.min(r.x1 - r.x0, r.z1 - r.z0) / 2;
    for (const d of ctx.doors) {
      if (Math.abs(d.y - pos.y) > 1.5) continue;
      const across = alongX ? d.z - pos.z : d.x - pos.x;
      if (Math.abs(across) > half + 0.5) continue;
      const along = alongX ? d.x - pos.x : d.z - pos.z;
      if (Math.abs(along) < d.half + DEPTH + (d.exit ? FROM_DOOR : FROM_ROOM_DOOR)) return null;
    }
    // no other hallway within reach along this one (a junction) or beside it
    const zone = alongX ? { x0: pos.x - END, x1: pos.x + END, z0: pos.z - half - 0.3, z1: pos.z + half + 0.3 }
      : { x0: pos.x - half - 0.3, x1: pos.x + half + 0.3, z0: pos.z - END, z1: pos.z + END };
    for (const o of ctx.rects) {
      if (o === r || Math.abs(o.ya - pos.y) > 1.5 && Math.abs(o.yb - pos.y) > 1.5) continue;
      if (o.x0 < zone.x1 && o.x1 > zone.x0 && o.z0 < zone.z1 && o.z1 > zone.z0) return null;
    }
    // walls both sides, close, at its line and either side of it (no doorway, alcove or opening there)
    const across = alongX ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const along = alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    for (const off of [-0.45, 0, 0.45]) {
      for (const hgt of [0.5, 1.5]) {
        for (const sgn of [1, -1]) {
          this.ray.origin.copy(pos).addScaledVector(along, off).setY(pos.y + hgt);
          this.ray.direction.copy(across).multiplyScalar(sgn);
          const hit = ctx.bvh.raycastFirst(this.ray, THREE.DoubleSide, 0, half + 0.6);
          if (!hit || hit.distance > half + 0.15) return null;
        }
      }
    }
    // lit: a lit fixture near enough that sees it
    const mid = pos.clone().setY(pos.y + 0.8);
    const lit = !Number.isFinite(this.litNear) || ctx.lit().some((L) => {
      if (L.state === 'off' || Math.abs(L.pos.y - mid.y) > 3.5) return false;
      const d = Math.hypot(L.pos.x - mid.x, L.pos.z - mid.z);
      if (d > this.litNear) return false;
      this.ray.origin.copy(L.pos);
      this.ray.direction.subVectors(mid, L.pos);
      const dist = this.ray.direction.length();
      this.ray.direction.normalize();
      return !ctx.bvh.raycastFirst(this.ray, THREE.DoubleSide, 0, dist - 0.05);
    });
    if (!lit) return null;
    // the headroom over it (and LOW_REACH across, LOW_ALONG along the hallway): the storey's ceiling, or what hangs lower
    const storey = ctx.storeys.length ? ctx.storeys[ctx.storeyAt(pos.y + 0.5)] : null;
    let ceiling = storey ? storey.ceiling : pos.y + 2.8;
    const hx = alongX ? 0.35 + LOW_ALONG : 1.05 + LOW_REACH;
    const hz = alongX ? 1.05 + LOW_REACH : 0.35 + LOW_ALONG;
    for (const b of ctx.low) {
      if (b.y < pos.y || b.y > ceiling) continue;
      if (b.x0 < pos.x + hx && b.x1 > pos.x - hx && b.z0 < pos.z + hz && b.z1 > pos.z - hz) ceiling = b.y;
    }
    if (ceiling - pos.y < HEADROOM) return null;
    const jx = alongX ? JUMP_BOX[1] : JUMP_BOX[0];
    const jz = alongX ? JUMP_BOX[0] : JUMP_BOX[1];
    if (ctx.low.some((b) => b.y > pos.y && b.y < pos.y + JUMP_ROOM && b.x0 < pos.x + jx && b.x1 > pos.x - jx &&
      b.z0 < pos.z + jz && b.z1 > pos.z - jz)) return null;
    // across the hallway (its length along `across`), either way round, a little off square
    const yaw = (alongX ? -Math.PI / 2 : 0) + (Math.random() < 0.5 ? Math.PI : 0) + (Math.random() * 2 - 1) * JITTER;
    return { pos, yaw, ceiling };
  }
}
