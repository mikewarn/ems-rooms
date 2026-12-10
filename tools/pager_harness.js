// The pager clipping harness (user, 2026-12-09: the pager's edges clipped through walls; see README's Status). Not part
// of the game. In the console of http://127.0.0.1:5173/?debug (the dev server):
//   const SOURCE = (await import('/tools/pager_harness.js?raw')).default;
//   await (new Function('return (async () => {' + SOURCE + '\n})()'))();
// then: const r = __pt.batch(__pt.C, 0, 60); __pt.summary(r.res)   (~0.1 s a chase)
// It stubs the game's own chase/touches (reload the page to restore them) and drives the real ones in code.
// pt.full(): how deep the pager's whole box (as scaled) goes into world.collider (uniform shrink until clear, max 0.3).
// pt.measure(): the old mid-band wall depth + floor/ceiling by rays. pt.C: 120 chases, seed 12345; pt.cases(n, seed).
// The stretchers (2026-12-10, see the section at the end): pt.batch2(cases, { dt: 1/60 }) + pt.summary2(r.res) add how
// deep its box goes into their cells (cellMax) and over what hangs over it (lowMax: layout.low_cm, a stretcher's
// `ceiling`, the storey's), its least squeeze, the largest change of its height (dyMax; dyNearMax within 3.5 m of a
// stretcher) and of its top (dTopMax) a frame, chase()'s time; pt.cross(8, [0, 0.3, -0.3]): chases over every stretcher
// of the run, both ways; pt.dance(i), pt.stunOver(i), pt.trace(case); pt.saveObs() / pt.loadObs() keep a run's.
await new Promise((r) => { const f = () => (window.__game && window.__game.world ? r() : setTimeout(f, 200)); f(); });
const THREE = await import('/node_modules/.vite/deps/three.js');
const g = window.__game, w = g.world, P = window.__altPager || w.pager;
const col = w.collider; const bvh = col.geometry.boundsTree;
const B = { min: new THREE.Vector3(-0.5795, -0.0015, -0.3922), max: new THREE.Vector3(0.5909, 1.9976, 0.2502) };
const M = new THREE.Matrix4(); const box = new THREE.Box3(); const one = new THREE.Vector3(1,1,1);
const ray = new THREE.Ray(); const v = new THREE.Vector3(); const dn = new THREE.Vector3(0,-1,0), upv = new THREE.Vector3(0,1,0);
const midY = (B.min.y + B.max.y) / 2;
const pt = window.__pt = { THREE, B, bvh, M };
pt.measure = () => {
  const m = P.obj; one.setScalar(m.scale.x / 19); M.compose(m.position, m.quaternion, one);
  box.min.copy(B.min); box.max.copy(B.max); if (!bvh.intersectsBox(box, M)) return null;
  const band = (d, y0, y1) => { box.min.set(B.min.x + d, y0, B.min.z + d); box.max.set(B.max.x - d, y1, B.max.z - d); return bvh.intersectsBox(box, M); };
  const search = (f, top) => { if (!f(0)) return 0; let lo = 0, hi = top; if (f(hi)) return top; for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2; if (f(mid)) lo = mid; else hi = mid; } return hi; };
  const wall = search((d) => band(d, B.min.y + 0.25, B.max.y - 0.25), 0.3);
  let floor = 0, ceil = 0;
  for (let i = 0; i <= 4; i++) for (let k = 0; k <= 2; k++) {
    const x = B.min.x + (B.max.x - B.min.x) * i / 4, z = B.min.z + (B.max.z - B.min.z) * k / 2;
    v.set(x, midY, z).applyMatrix4(M);
    ray.origin.copy(v); ray.direction.copy(dn);
    let h = bvh.raycastFirst(ray, THREE.DoubleSide);
    if (h && h.face && h.face.normal.y > 0.7) { const bottom = v.y - (midY - B.min.y); floor = Math.max(floor, h.point.y - bottom); }
    ray.direction.copy(upv);
    h = bvh.raycastFirst(ray, THREE.DoubleSide);
    if (h && h.face && h.face.normal.y < -0.7) { const top = v.y + (B.max.y - midY); ceil = Math.max(ceil, top - h.point.y); }
  }
  return { wall, floor, ceil };
};
if (!P.__real) P.__real = { chase: P.chase, touches: P.touches }; pt.realChase = P.__real.chase; pt.realTouches = P.__real.touches; P.chase = () => {}; P.touches = () => false;
const rects = P.nav.rects, floorAt = P.nav.floorAt;
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const storeyOf = (y) => (y < -1.8 ? 0 : y > 1.8 ? 2 : 1);
const flat = rects.filter((r) => r.ya === r.yb);
function pickIn(rand, st, inset) {
  const pool = flat.filter((r) => storeyOf(r.ya) === st && (r.x1 - r.x0) * (r.z1 - r.z0) > 4);
  const area = pool.map((r) => (r.x1 - r.x0) * (r.z1 - r.z0)); const sum = area.reduce((a, b) => a + b, 0);
  let u = rand() * sum, r = pool[0];
  for (let i = 0; i < pool.length; i++) { u -= area[i]; if (u <= 0) { r = pool[i]; break; } }
  const ix = Math.min(inset, (r.x1 - r.x0) / 2), iz = Math.min(inset, (r.z1 - r.z0) / 2);
  const x = r.x0 + ix + rand() * (r.x1 - r.x0 - 2 * ix), z = r.z0 + iz + rand() * (r.z1 - r.z0 - 2 * iz);
  return new THREE.Vector3(x, floorAt(r, x), z);
}
pt.cases = (n, seed) => { const rand = rng(seed); const out = [];
  for (let i = 0; i < n; i++) { const a = Math.floor(rand() * 3), b = Math.floor(rand() * 3);
    out.push({ from: pickIn(rand, a, 0.8), to: pickIn(rand, b, 0.4) }); }
  return out; };
pt.full = () => {
  const m = P.obj; one.setScalar(m.scale.x / 19); M.compose(m.position, m.quaternion, one);
  box.min.copy(B.min); box.max.copy(B.max); if (!bvh.intersectsBox(box, M)) return 0;
  const f = (d) => { box.min.set(B.min.x + d, B.min.y + d, B.min.z + d); box.max.set(B.max.x - d, B.max.y - d, B.max.z - d); return bvh.intersectsBox(box, M); };
  let lo = 0, hi = 0.3; if (f(hi)) return 0.3; for (let i = 0; i < 10; i++) { const mid = (lo + hi) / 2; if (f(mid)) lo = mid; else hi = mid; } return hi;
};
pt.runCase = (c, opt = {}) => {
  const dt = opt.dt || 1 / 30, maxT = opt.maxT || 150;
  P.spawn(c.to); P.pos.copy(c.from);
  let t = 0, arrived = -1; const st = { wall: 0, floor: 0, ceil: 0, nW: 0, nF: 0, nC: 0, n: 0, worst: null, worstF: null, worstC: null, ghostAt: [] };
  const g0 = P.stats ? P.stats.ghosts : 0;
  for (; t < maxT; t += dt) {
    const gb = P.stats ? P.stats.ghosts : 0;
    pt.realChase(dt, c.to); P.pose(t);
    if (P.stats && P.stats.ghosts > gb) st.ghostAt.push(P.stats.where);
    st.n++;
    // (a start the harness put where its box doesn't fit, which spawn() never does: not counted until it's out)
    if (!st.started) { st.started = opt.all || !P.debug || P.debug.fits; if (!st.started) { st.skipped = (st.skipped || 0) + 1; if (pt.realTouches(c.to)) { arrived = t; break; } continue; } }
    const fu = pt.full(); if (fu > (st.full || 0)) { st.full = fu; st.worstFull = P.pos.toArray().map((v) => +v.toFixed(2)); } if (fu > 0.01) st.nFull = (st.nFull || 0) + 1; if (fu > 0.02) st.nFull2 = (st.nFull2 || 0) + 1;
    st.minSq = Math.min(st.minSq ?? 1, P.obj.scale.x / 19); if (P.obj.scale.x / 19 < 0.999) st.nSq = (st.nSq || 0) + 1;
    const m = pt.measure();
    if (m) {
      if (m.wall > 0.02) st.nW++; if (m.floor > 0.02) st.nF++; if (m.ceil > 0.02) st.nC++;
      if (m.wall > st.wall) { st.wall = m.wall; st.worst = P.pos.toArray().map((v) => +v.toFixed(2)); st.worstT = +t.toFixed(2); }
      if (m.floor > st.floor) { st.floor = m.floor; st.worstF = P.pos.toArray().map((v) => +v.toFixed(2)); }
      if (m.ceil > st.ceil) { st.ceil = m.ceil; st.worstC = P.pos.toArray().map((v) => +v.toFixed(2)); }
    }
    if (pt.realTouches(c.to)) { arrived = t; break; }
  }
  st.ghosts = P.stats ? P.stats.ghosts - g0 : 0;
  return { arrived: +arrived.toFixed(1), ...st };
};
pt.batch = (cases, from, to, opt) => { const res = []; const t0 = performance.now();
  for (let i = from; i < to && i < cases.length; i++) res.push(pt.runCase(cases[i], opt));
  return { ms: performance.now() - t0, res }; };
pt.summary = (res) => {
  const s = { chases: res.length, arrived: res.filter((r) => r.arrived >= 0).length, steps: 0, wallFrames: 0, floorFrames: 0, ceilFrames: 0,
    wallMax: 0, floorMax: 0, ceilMax: 0, chasesWall2cm: 0, chasesFloor2cm: 0, chasesCeil2cm: 0, ghosts: 0 };
  for (const r of res) { s.steps += r.n; s.wallFrames += r.nW; s.floorFrames += r.nF; s.ceilFrames += r.nC; s.ghosts += r.ghosts || 0;
    s.wallMax = Math.max(s.wallMax, r.wall); s.floorMax = Math.max(s.floorMax, r.floor); s.ceilMax = Math.max(s.ceilMax, r.ceil);
    if (r.wall > 0.02) s.chasesWall2cm++; if (r.floor > 0.02) s.chasesFloor2cm++; if (r.ceil > 0.02) s.chasesCeil2cm++; }
  return s;
};
pt.C = pt.cases(120, 12345);

// ---- the stretchers (user 2026-12-10: obstacles in the hallways it hovers over; stretchers.js fills world.obstacles
// each run). pt.over(): how deep its box (as drawn) goes into their cells (each cell's top under its bottom face);
// pt.overhead(): how far its top is over what hangs over it (layout.low_cm, an obstacle's `ceiling` within 0.7 m of
// it, the storey's ceiling). pt.cross(): chases along each stretcher's hallway, over it, both ways. runCase's opt.dt
// 1/60 for the game's frame; its result also has cell / low (deepest), dy (largest change of its height in a frame),
// dyNear (the same within 3.5 m of a stretcher), ms (chase()'s time a frame, mean and max)
const OBS = () => (w.obstacles?.list || []);
const LOWS = [];
pt.loadLows = async () => {
  if (LOWS.length) return LOWS.length;
  const L = await (await fetch('/assets/layout.json')).json();
  for (const b of L.low_cm || []) LOWS.push({ x0: b[0] / 100, x1: b[1] / 100, z0: b[2] / 100, z1: b[3] / 100, y: b[4] / 100 });
  pt.storeys = (L.storeys || []).map((s) => ({ floor: s.floor_cm / 100, ceiling: s.ceiling_cm / 100 }));
  return LOWS.length;
};
await pt.loadLows();
pt.LOWS = LOWS;
const corners = [];
for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) corners.push([x, y, z]);
const vv = new THREE.Vector3();
// its box as drawn: its plan's frame (facing, squeeze), the world's y of its bottom face over a point, its top
const drawn = () => {
  const m = P.obj; const sq = m.scale.x / 19; one.setScalar(sq); M.compose(m.position, m.quaternion, one);
  return { M, sq, facing: P.debug.facing };
};
pt.over = () => {
  const list = OBS(); if (!list.length) return 0;
  const { M: Mx, sq, facing } = drawn();
  const s = Math.sin(facing), c = Math.cos(facing);
  const inv = Mx.clone().invert();
  let deep = 0;
  // the box's plan AABB
  let ax0 = Infinity, ax1 = -Infinity, az0 = Infinity, az1 = -Infinity, ylo = Infinity, yhi = -Infinity;
  for (const [i, j, k] of corners) { vv.set(i ? B.max.x : B.min.x, j ? B.max.y : B.min.y, k ? B.max.z : B.min.z).applyMatrix4(Mx);
    ax0 = Math.min(ax0, vv.x); ax1 = Math.max(ax1, vv.x); az0 = Math.min(az0, vv.z); az1 = Math.max(az1, vv.z); ylo = Math.min(ylo, vv.y); yhi = Math.max(yhi, vv.y); }
  for (const o of list) {
    if (o.x1 < ax0 || o.x0 > ax1 || o.z1 < az0 || o.z0 > az1 || o.top < ylo || o.floor > yhi) continue;   // (another storey's)
    const h = (o.cell / 2) * 1.08;      // a cell's half width (turned a little with the stretcher)
    const cs = o.cells;
    for (let i = 0; i < cs.length; i += 3) {
      const x = cs[i], z = cs[i + 1], y = cs[i + 2];
      if (x + h < ax0 || x - h > ax1 || z + h < az0 || z - h > az1 || y < ylo) continue;
      // in its plan's frame (B units: world / sq)
      vv.set(x, y, z).applyMatrix4(inv);
      const hb = h / sq * (Math.abs(c) + Math.abs(s));
      if (vv.x < B.min.x - hb || vv.x > B.max.x + hb || vv.z < B.min.z - hb || vv.z > B.max.z + hb) continue;
      // its bottom face's height over the cell (the nearest point of the face to the cell)
      const lx = Math.min(B.max.x, Math.max(B.min.x, vv.x)), lz = Math.min(B.max.z, Math.max(B.min.z, vv.z));
      // (the lowest of the face over the cell's square: the face may be tilted by the sway)
      let yb = Infinity;
      for (const [dx, dz] of [[0, 0], [-hb, -hb], [hb, -hb], [-hb, hb], [hb, hb]]) {
        vv.set(Math.min(B.max.x, Math.max(B.min.x, lx + dx)), B.min.y, Math.min(B.max.z, Math.max(B.min.z, lz + dz))).applyMatrix4(Mx);
        yb = Math.min(yb, vv.y);
      }
      deep = Math.max(deep, y - yb);
    }
  }
  return deep;
};
const storeyCeil = (y) => { for (const s of pt.storeys || []) if (y > s.floor - 0.5 && y < s.ceiling) return s.ceiling; return Infinity; };
pt.overhead = () => {
  const { M: Mx } = drawn();
  let ax0 = Infinity, ax1 = -Infinity, az0 = Infinity, az1 = -Infinity, yhi = -Infinity, ylo = Infinity;
  for (const [i, j, k] of corners) { vv.set(i ? B.max.x : B.min.x, j ? B.max.y : B.min.y, k ? B.max.z : B.min.z).applyMatrix4(Mx);
    ax0 = Math.min(ax0, vv.x); ax1 = Math.max(ax1, vv.x); az0 = Math.min(az0, vv.z); az1 = Math.max(az1, vv.z); yhi = Math.max(yhi, vv.y); ylo = Math.min(ylo, vv.y); }
  const feet = P.pos.y;
  // (in a stairwell nothing of this: the collider has its ceilings, pt.full())
  if ((w.stairwells || []).some((s) => P.pos.x > s.x0 && P.pos.x < s.x1 && P.pos.z > s.z0 && P.pos.z < s.z1)) return { deep: 0, what: null, top: yhi, hi: Infinity };
  let hi = storeyCeil(feet + 0.5); let what = 'storey';
  for (const b of LOWS) {
    if (b.y < feet + 1 || b.y > feet + 3.6) continue;
    if (b.x0 < ax1 && b.x1 > ax0 && b.z0 < az1 && b.z1 > az0 && b.y < hi) { hi = b.y; what = 'low'; }
  }
  for (const o of OBS()) {
    if (Math.abs(o.floor - feet) > 1) continue;
    if (o.x0 - 0.7 < ax1 && o.x1 + 0.7 > ax0 && o.z0 - 0.7 < az1 && o.z1 + 0.7 > az0 && o.ceiling < hi) { hi = o.ceiling; what = 'obstacle'; }
  }
  return { deep: Math.max(0, yhi - hi), what, top: yhi, hi };
};
const nearOb = (p, r) => OBS().some((o) => Math.abs(o.floor - p.y) < 1 && p.x > o.x0 - r && p.x < o.x1 + r && p.z > o.z0 - r && p.z < o.z1 + r);
// chases along each stretcher's hallway, from `dist` m before it to `dist` after (less where the hallway ends), both
// ways, `offs` m to one side
pt.cross = (dist = 8, offs = [0]) => {
  const out = [];
  const onNav = (x, z, y) => rects.some((r) => x > r.x0 + 0.3 && x < r.x1 - 0.3 && z > r.z0 + 0.3 && z < r.z1 - 0.3 && Math.abs(floorAt(r, x) - y) < 0.3);
  for (const [i, sp] of (w.stretchers?.spots || []).entries()) {
    const dx = Math.sin(sp.yaw), dz = Math.cos(sp.yaw);
    const ux = Math.round(dx), uz = Math.round(dz);       // the hallway's axis
    for (const sg of [1, -1]) for (const off of offs) {
      const at = (d) => { for (const k of [d, d - 1, d - 2, d - 3, d - 4, 3.5, 3]) { const x = sp.pos.x + ux * sg * k - uz * off, z = sp.pos.z + uz * sg * k + ux * off;
        if (k >= 3 && onNav(x, z, sp.pos.y)) return new THREE.Vector3(x, sp.pos.y, z); } return null; };
      const from = at(dist), to = (() => { for (const k of [dist, dist - 1, dist - 2, dist - 3, dist - 4, 3.5, 3]) { const x = sp.pos.x - ux * sg * k + uz * off, z = sp.pos.z - uz * sg * k - ux * off;
        if (k >= 3 && onNav(x, z, sp.pos.y)) return new THREE.Vector3(x, sp.pos.y, z); } return null; })();
      if (from && to) out.push({ from, to, spot: i, sg });
    }
  }
  return out;
};
// runCase with the stretchers' measures and its timing
pt.runCase2 = (c, opt = {}) => {
  const dt = opt.dt || 1 / 60, maxT = opt.maxT || 150;
  P.spawn(c.to); P.pos.copy(c.from);
  let t = 0, arrived = -1;
  const st = { n: 0, full: 0, wall: 0, cell: 0, low: 0, lowWhat: null, minSq: 1, dy: 0, dyNear: 0, ms: 0, msMax: 0, ghosts: 0, nCell: 0, nLow: 0, nFull: 0, over: 0, overT: 0 };
  const g0 = P.stats.ghosts;
  let lastY = null, lastTop = null;
  for (; t < maxT; t += dt) {
    const t0 = performance.now();
    pt.realChase(dt, c.to);
    const t1 = performance.now() - t0;
    P.pose(t);
    if (!st.started) { st.started = !P.debug || P.debug.fits; if (!st.started) { if (pt.realTouches(c.to)) { arrived = t; break; } continue; } }
    st.n++; st.ms += t1; st.msMax = Math.max(st.msMax, t1);
    const y = P.obj.position.y;
    const yt = y + B.max.y * P.obj.scale.x / 19;      // its top
    if (lastY !== null) { const d = Math.abs(y - lastY); if (d > st.dy) { st.dy = d; st.worstDy = [...P.pos.toArray().map((v) => +v.toFixed(2)), +t.toFixed(2)]; }
      if (nearOb(P.pos, 3.5)) st.dyNear = Math.max(st.dyNear, d);
      if (t > 0.5) st.dTop = Math.max(st.dTop || 0, Math.abs(yt - lastTop)); }
    lastY = y; lastTop = yt;
    const fu = pt.full(); if (fu > st.full) { st.full = fu; st.worstFull = P.pos.toArray().map((v) => +v.toFixed(2)); } if (fu > 0.01) st.nFull++;
    const m = pt.measure(); if (m && m.wall > st.wall) { st.wall = m.wall; st.worstWall = P.pos.toArray().map((v) => +v.toFixed(2)); }
    const ov = pt.over(); if (ov > st.cell) { st.cell = ov; st.worstCell = P.pos.toArray().map((v) => +v.toFixed(2)); } if (ov > 0.005) st.nCell++;
    if (nearOb(P.pos, 0.4)) { st.over++; }
    const oh = pt.overhead(); if (oh.deep > st.low) { st.low = oh.deep; st.lowWhat = oh.what; st.worstLow = P.pos.toArray().map((v) => +v.toFixed(2)); } if (oh.deep > 0.005) st.nLow++;
    st.minSq = Math.min(st.minSq, P.obj.scale.x / 19);
    if (pt.realTouches(c.to)) { arrived = t; break; }
  }
  st.ms /= Math.max(1, st.n);
  st.ghosts = P.stats.ghosts - g0;
  return { arrived: +arrived.toFixed(2), ...st };
};
pt.batch2 = (cases, opt) => { const res = []; const t0 = performance.now();
  for (const c of cases) res.push(pt.runCase2(c, opt));
  return { ms: performance.now() - t0, res }; };
pt.summary2 = (res) => {
  const s = { chases: res.length, arrived: res.filter((r) => r.arrived >= 0).length, frames: 0, cellMax: 0, cellFrames: 0, lowMax: 0, lowFrames: 0,
    fullMax: 0, fullFrames: 0, wallMax: 0, minSq: 1, dyMax: 0, dyNearMax: 0, msMean: 0, msMax: 0, ghosts: 0, framesOver: 0 };
  for (const r of res) { s.frames += r.n; s.cellMax = Math.max(s.cellMax, r.cell); s.cellFrames += r.nCell; s.lowMax = Math.max(s.lowMax, r.low); s.lowFrames += r.nLow;
    s.fullMax = Math.max(s.fullMax, r.full); s.fullFrames += r.nFull; s.wallMax = Math.max(s.wallMax, r.wall); s.minSq = Math.min(s.minSq, r.minSq);
    s.dTopMax = Math.max(s.dTopMax || 0, r.dTop || 0);
    s.dyMax = Math.max(s.dyMax, r.dy); s.dyNearMax = Math.max(s.dyNearMax, r.dyNear); s.msMean += r.ms * r.n; s.msMax = Math.max(s.msMax, r.msMax); s.ghosts += r.ghosts; s.framesOver += r.over; }
  s.msMean /= Math.max(1, s.frames);
  for (const k of Object.keys(s)) if (typeof s[k] === 'number' && !Number.isInteger(s[k])) s[k] = +s[k].toFixed(4);
  return s;
};
// the same stretchers across reloads (the dev server reloads the page on every edit; each run places them anew):
// pt.saveObs() keeps this run's in localStorage, pt.loadObs() puts them back into world.obstacles (the drawn ones and
// the run collider stay this run's; only the pager and these measures see the saved ones)
pt.saveObs = () => { const o = w.obstacles; const spots = (w.stretchers?.spots || []).map((s) => ({ pos: s.pos.toArray(), yaw: s.yaw, storey: s.storey, ceiling: s.ceiling }));
  localStorage.setItem('pagerHarnessObs', JSON.stringify({ spots, list: o.list.map((e) => ({ ...e, cells: Array.from(e.cells) })) })); return o.list.length; };
pt.loadObs = () => { const j = JSON.parse(localStorage.getItem('pagerHarnessObs') || 'null'); if (!j) return 0;
  w.obstacles.list = j.list.map((e) => ({ ...e, cells: Float32Array.from(e.cells) })); w.obstacles.version++;
  if (w.stretchers) w.stretchers.spots = j.spots.map((s) => ({ ...s, pos: new THREE.Vector3(...s.pos) }));
  return w.obstacles.list.length; };
// one chase frame by frame: { t, y (its origin, drawn), dy, z, x, lift, sq, bob, over } (pager.debug), till it arrives
pt.trace = (c, dt = 1 / 60, maxT = 30) => {
  P.spawn(c.to); P.pos.copy(c.from);
  const rows = []; let last = null;
  for (let t = 0; t < maxT; t += dt) {
    pt.realChase(dt, c.to); P.pose(t); const d = P.debug; const y = P.obj.position.y;
    rows.push({ t: +t.toFixed(3), y: +y.toFixed(4), dy: last === null ? 0 : +(y - last).toFixed(4), x: +P.pos.x.toFixed(2), z: +P.pos.z.toFixed(2),
      free: +d.freeY.toFixed(3), lift: +d.lift.toFixed(4), sq: +d.squeeze.toFixed(3), bob: +d.bobRoom.toFixed(3),
      lo: +(d.over?.lo ?? 0).toFixed(3), top: +(d.over?.top ?? 0).toFixed(3), loEx: +(d.over?.loEx ?? 0).toFixed(3), topEx: +(d.over?.topEx ?? 0).toFixed(3),
      cell: +pt.over().toFixed(4), low: +pt.overhead().deep.toFixed(4) });
    last = y;
    if (pt.realTouches(c.to)) break;
  }
  return rows;
};
// the player dodging about over a stretcher (spot i) for `secs`: along its hallway from `-span` to `span` m and back at
// `speed`, `side` m either side; it never catches them (touches ignored). Its stretcher measures, height changes a frame
pt.dance = (i, opt = {}) => {
  const sp = w.stretchers.spots[i]; const dt = opt.dt || 1 / 60, secs = opt.secs || 20, span = opt.span || 3, speed = opt.speed || 2.5, side = opt.side ?? 0.7;
  const ux = Math.round(Math.sin(sp.yaw)), uz = Math.round(Math.cos(sp.yaw));
  const tgt = new THREE.Vector3();
  const at = (t) => { const a = span * Math.sin(t * speed / span), b = side * Math.sin(t * 1.3);
    tgt.set(sp.pos.x + ux * a - uz * b, sp.pos.y, sp.pos.z + uz * a + ux * b); return tgt; };
  P.spawn(at(0)); P.pos.copy(at(0)).addScaledVector(new THREE.Vector3(ux, 0, uz), -6);
  const st = { cell: 0, low: 0, full: 0, dy: 0, dTop: 0, minSq: 1, over: 0, n: 0 };
  let lastY = null, lastTop = null;
  for (let t = 0; t < secs; t += dt) {
    pt.realChase(dt, at(t)); P.pose(t); st.n++;
    const y = P.obj.position.y, yt = y + B.max.y * P.obj.scale.x / 19;
    if (lastY !== null && t > 0.5) { st.dy = Math.max(st.dy, Math.abs(y - lastY)); st.dTop = Math.max(st.dTop, Math.abs(yt - lastTop)); }
    lastY = y; lastTop = yt;
    st.cell = Math.max(st.cell, pt.over()); st.low = Math.max(st.low, pt.overhead().deep); st.full = Math.max(st.full, pt.full());
    st.minSq = Math.min(st.minSq, P.obj.scale.x / 19); if (nearOb(P.pos, 0.3)) st.over++;
  }
  return st;
};
// stunned right over a stretcher (spot i, a frame after its middle is over its axis): how deep its sagging box goes
pt.stunOver = (i, dt = 1 / 60) => {
  const sp = w.stretchers.spots[i]; const ux = Math.round(Math.sin(sp.yaw)), uz = Math.round(Math.cos(sp.yaw));
  const to = sp.pos.clone().add(new THREE.Vector3(ux * 5, 0, uz * 5)), from = sp.pos.clone().add(new THREE.Vector3(-ux * 6, 0, -uz * 6));
  P.spawn(to); P.pos.copy(from); let t = 0;
  for (; t < 10; t += dt) { pt.realChase(dt, to); P.pose(t); if ((P.pos.x - sp.pos.x) * ux + (P.pos.z - sp.pos.z) * uz > -0.05) break; }
  P.stun(); const st = { cell: 0, low: 0, minY: Infinity, maxY: -Infinity, at: P.pos.toArray() };
  for (let k = 0; k < 4.2 / dt; k++, t += dt) { pt.realChase(dt, to); P.pose(t); st.cell = Math.max(st.cell, pt.over()); st.low = Math.max(st.low, pt.overhead().deep);
    st.minY = Math.min(st.minY, P.obj.position.y - sp.pos.y); st.maxY = Math.max(st.maxY, P.obj.position.y - sp.pos.y); }
  return st;
};
