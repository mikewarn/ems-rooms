// The pager hunts you (user, 2026-12-08: "the pager should be chasing the player, but the player can move at a speed
// that's 1.5 times faster"; "spawn in a random location and start making its way to the player when the game
// begins"). Each run it appears somewhere at random, a long way off and out of sight, and follows the hallways to you
// at your run's speed / 1.5: running outpaces it, walking (1.9 m/s) and swimming (2.6) don't. It takes the stairs
// between the storeys (the basement, Level 0, the psych ward upstairs: as many as nav_cm has) and goes through doors
// (it has no collision with them), but it keeps to the hallways. It may appear on any storey.
//
// Its map: layout.json's nav_cm (make_level.py's nav_rects()), the walkable floor as rectangles (Unreal's frame, cm:
// x0, x1, y0, y1, the floor's height at x0 and at x1; the stairs' flights are ramps along x). Two rectangles that touch
// or overlap at the same height are joined by a portal (the middle of where they meet): a flight to the landings at its
// ends, never to the flight beside it in the same stairwell (going the other way, a storey apart at its middle) nor a
// storey's rectangle to the one over or under it. The route is portal to portal (Dijkstra), from the rectangles the
// pager is in to the ones you're in, then straight at you.
//
// Its body stays out of the walls (user, 2026-12-09: "fix the pager's edges clipping through walls"). It's 1.17 m
// across its face and 0.64 deep (19 x a Minitor), the hallways 2.4 m wide, the stairwells' lanes 1.2, their doors 1.0.
// Where it may be: its box (`box`, in plan) inside the union of the rectangles on its storey, MARGIN off their walls
// (the crash rails and handrails aren't in the map; FOOT samples its outline, `fits`), and clear of what stands inside
// them (`things`: a pool's ladder, found in the collider on load). It steers its box's middle along its route and turns
// about it; through an opening (a door, a lane, a hallway's end) its route goes straight, a point THROUGH m before and
// after it (`straighten`); where it's blocked it slides along the wall (`slide`), and it cuts a corner only when a
// square of its whole reach fits all the way (`clearTo`), so it keeps to the middle of a hallway round a junction.
// Where it's going decides the way it faces (`choose`): it faces you within LOOK_AT (else the way it's going) as long as
// that fits LOOK m along its route; where it doesn't it turns, faster, to a way that does (by a door, square to the
// walls; in a stairwell, only along its flights: its 0.64 m across a lane or a door, its 1.17 m along a landing, 1.5 cm
// to spare each side); if it can't turn, it backs off for room. Its height (`vertical`): over the steps and under a
// door's head, from each rectangle's floor and ceiling measured along it on load (rays at the collider). Where it's too
// tall for the room, it's scaled down to fit (to SQUEEZE at least) and back. Nowhere in the current level: the one
// place was under the signs over the bottom of each flight up, at 2.46 m (the sign at its back, the steps under its
// front: 0.76 for ~0.4 s), and make_level.py hangs those at 3.05 m since.
//
// Stretchers lie across the hallways each run (stretchers.js, user 2026-12-10: "The pager will just hover over it,
// preferrably without going through walls"): `obstacles` ({ list, version }, world.js; each one's plan bounds, floor,
// top, `ceiling` and its CELL squares' heights). Its route and the way it faces don't change for them; its height
// does (`overhead`): over the stretchers in its whole reach (a disc RM round its box's middle, so any way it turns
// over one it's clear), each cell's height counting less the further off it is (LIFT_SLOPE a metre past LIFT_LEAD),
// so it rises before it gets there and settles after, eased (`damp`, LIFT_TIME) on top of the height it would have
// anyway; under what hangs over the hallways (layout.low_cm: soffits, signs, pipes, strip lights; a stretcher's
// `ceiling` OB_REACH round it; the storey's ceiling) likewise, squeezed (SQUEEZE at the least) where the room between
// them is too small for it, keeping BOB for its bob where it can. Its box as it's drawn stays VCLEAR over the cells
// under it and under what hangs over it (checked each frame, the last word: the head first).
//
// A REFUSAL clipboard thrown into it (refusals.js, user 2026-12-09) stuns it for STUN s: it stops, sags back and
// down, shakes, its glow stutters, and it can't catch you. When you reach the break room it explodes (effects.js).
import * as THREE from 'three';

export const SPEED = 5.2 / 1.5;   // m/s (player.js's RUN / 1.5)
const REPATH = 0.35;              // s between routes
const SPAWN_PATH = [35, 110];     // m along the hallways from the player's start: where it may appear
const SPAWN_SEEN = 18;            // m: and never closer than this in a straight line
const TURN = 2.5;                 // rad/s it turns toward where it's looking
const TURN_FIT = 6;               // rad/s when it has to, to fit where it's going
const LOOK_AT = 9;                // m: nearer than this it faces you, else the way it's going
const CONTACT = 0.6;              // m: rectangles meeting along less than this (a corner) aren't joined
const STOREY = 2.5;               // m between a point's feet and a rectangle's floor for it to be on it
const TOUCH = 0.7;                // m from its axis to yours: touching it
export const STUN = 4;            // s a REFUSAL keeps it still
const GLOW = 1.2;                 // its glow light's intensity, as world.js makes it
const HOVER = 0.35;               // m: its bottom over the floor (layout.pager.hover_cm), where there's room

// its body against the set
const MARGIN = 0.08;              // m off a hallway's walls (their crash rails, 5.6 cm proud, are drawn only)
const MARGIN_WELL = 0.11;         // off a stairwell's side walls (the handrails, 9.5 cm out from them)
const MARGIN_END = 0.01;          // off a stairwell's walls across its flights (the landing's front wall, the
                                  // divider's end: crossing Level 0's landing side on, it has 1.5 cm each side)
const FIT_Y = 0.75;               // m: a rectangle whose floor is within this of its feet is on its storey
const SAMPLE = 0.04;              // m between the points on its outline that are checked
const LOOK = [0, 0.3, 0.6, 0.9, 1.2, 1.6, 2.0, 2.4];   // m along its route where the way it faces must fit too
const SLIP = [0, 0.006, -0.006, 0.12, -0.12];   // m it may be to one side of its route there
const REACH = 0.3;                // m from a route point: it's there
const SIDE = [0.15, -0.15, 0.35, -0.35, 0.7, -0.7];   // steps to one side it may take where it's blocked (x its step)
const THING_IN = 0.15;            // m in from a rectangle's edges: what stands there is a thing in the way
const BODY = [0.2, 2.4];          // m over its feet its body may be
const PASSAGE = 2.0;              // m: an opening narrower than this (a door, a stairwell's lane) it goes straight through
const THROUGH = 0.72;             // m before and after it (its box's half width and MARGIN)
const BACK_OFF = 0.25;            // s it can't turn the way it has to before it backs off to get room
const CUT_EVERY = 0.12;           // s between looks for a corner to cut
const VCLEAR = 0.02;              // m kept between it and the floor (the steps) under it, the door head over it
const VLOOK = [0.3, 0.6, 1.0];    // m ahead it looks for a door's head or steps
const VSLOPE = 0.6;               // m it may rise or sink a metre on (so it's down before the door's head)
const PROFILE = 0.04;             // m between the slices of a rectangle's floor and ceiling (half on a flight)
const EDGE = 0.006;               // m: the slices at a rectangle's ends
const SQUEEZE = 0.7;              // the least it's scaled to where it's too tall for the room
const SQ_RATE = 1.5;              // /s it's scaled down or back up
const VRATE = 1.2;                // m/s it rises or sinks back
const STEP_MAX = 0.75;            // m: a floor higher than this over its feet isn't one (a handrail's top), nor
const HEAD_MIN = 1.8;             // a ceiling lower than this (a handrail's underside): only steps and door heads
const LEAF_PAD = 0.06;             // m kept between an exit door's leaf and its outline (the leaf 4.5 cm thick)
const LEAF_STOP = THREE.MathUtils.degToRad(88);   // the doors' stop (player.js's DOOR_STOP)
const LEAF_STEP = THREE.MathUtils.degToRad(0.5);  // rad: steps a leaf in its way is turned by till it's clear

// the stretchers in the hallways (stretchers.js) and what hangs over the hallways (layout.low_cm)
const LIFT_SLOPE = 0.25;          // m a stretcher's height counts less a metre further off (0.87 m/s up at SPEED)
const LIFT_LEAD = 0.5;            // m: all the way up this far before its reach gets to one
const LIFT_TIME = 0.15;           // s: its rise over one and its settling after are eased over about this
const LIFT_RATE = VRATE;          // m/s at most
const LIFT_REACH = 5;             // m from its middle: further off, nothing counts
const OB_REACH = 0.7;             // m round a stretcher its `ceiling` holds (stretchers.js's LOW_REACH)
const LOW_SPAN = [1.0, 3.6];      // m over its feet: what hangs there is over its storey
const BOB = 0.05;                 // m it bobs up and down, where there's room
const BOB_RATE = 0.25;            // m/s that room grows or shrinks (but never past what's there)

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = THREE.MathUtils.clamp;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const NONE = [];

// rects: three.js's frame (x = Unreal's x, z = Unreal's y), metres; the floor's y at x0 (ya) and at x1 (yb)
function buildNav(navCm) {
  const rects = navCm.map(([x0, x1, y0, y1, za, zb], i) => ({
    i, x0: x0 / 100, x1: x1 / 100, z0: y0 / 100, z1: y1 / 100, ya: za / 100, yb: zb / 100, portals: [],
  }));
  const floorAt = (r, x) => (r.ya === r.yb ? r.ya : lerp(r.ya, r.yb, clamp((x - r.x0) / (r.x1 - r.x0), 0, 1)));
  const portals = [];
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const ax = Math.max(a.x0, b.x0);
      const bx = Math.min(a.x1, b.x1);
      const az = Math.max(a.z0, b.z0);
      const bz = Math.min(a.z1, b.z1);
      if (bx - ax < -1e-3 || bz - az < -1e-3 || Math.max(bx - ax, bz - az) < CONTACT) continue;
      const x = (ax + bx) / 2;
      const ya = floorAt(a, x);
      if (Math.abs(ya - floorAt(b, x)) > 0.3) continue;      // another storey, overhead or under
      const p = { k: portals.length, a, b, pos: new THREE.Vector3(x, ya, (az + bz) / 2) };
      portals.push(p);
      a.portals.push(p);
      b.portals.push(p);
    }
  }
  // the rectangles by 1 m cell, to find the ones at a point quickly
  let gx = Infinity;
  let gz = Infinity;
  let gx1 = -Infinity;
  let gz1 = -Infinity;
  for (const r of rects) {
    gx = Math.min(gx, r.x0); gz = Math.min(gz, r.z0); gx1 = Math.max(gx1, r.x1); gz1 = Math.max(gz1, r.z1);
  }
  gx = Math.floor(gx) - 1;
  gz = Math.floor(gz) - 1;
  const nx = Math.max(1, Math.ceil(gx1 - gx) + 2);
  const nz = Math.max(1, Math.ceil(gz1 - gz) + 2);
  const cells = Array.from({ length: nx * nz }, () => []);
  for (const r of rects) {
    for (let i = Math.floor(r.x0 - gx - 0.01); i <= Math.floor(r.x1 - gx + 0.01); i++) {
      for (let j = Math.floor(r.z0 - gz - 0.01); j <= Math.floor(r.z1 - gz + 0.01); j++) cells[i * nz + j].push(r);
    }
  }
  const near = (x, z) => {
    const i = Math.floor(x - gx);
    const j = Math.floor(z - gz);
    return i < 0 || j < 0 || i >= nx || j >= nz ? NONE : cells[i * nz + j];
  };
  return { rects, portals, floorAt, near };
}

// eases st.x ({ x, v }) toward target, critically damped over about `time` s, at most `rate` a second (Unity's
// SmoothDamp): no jolt where it starts moving or stops
function damp(st, target, time, rate, dt) {
  if (!(dt > 0)) return;
  const w = 2 / time;
  const k = w * dt;
  const e = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
  const most = rate * time;
  const change = clamp(st.x - target, -most, most);
  const to = st.x - change;
  const tmp = (st.v + w * change) * dt;
  st.v = (st.v - w * tmp) * e;
  let out = to + (change + tmp) * e;
  if (target - st.x > 0 === out > target) { out = target; st.v = 0; }
  st.x = out;
}

export function makePager({ layout, model, glow, box, start, collider, obstacles = null }) {
  const nav = buildNav(layout.nav_cm || []);
  const { rects, portals, floorAt, near } = nav;
  const hover = (layout.pager.hover_cm ?? HOVER * 100) / 100;
  const bottom = box.min.y;         // the model's extent from its origin (at its hover height)
  const top = box.max.y;
  model.traverse((o) => { if (o.isMesh) o.castShadow = false; });   // it moves; the shadow maps are rendered once
  const up = new THREE.Vector3(0, 1, 0);
  const scale = model.scale.x;      // world.js's (19)
  const bvh = collider?.geometry?.boundsTree || null;

  // the stairwells (three.js: x0, x1, z0, z1 in plan, y0, y1): across their flights it may come within MARGIN_END of
  // a wall, along them MARGIN_WELL (the handrails); anywhere else MARGIN
  const wells = (layout.stairwells_cm || []).map(([x0, x1, y0, y1, z0, z1]) => ({
    x0: x0 / 100, x1: x1 / 100, z0: y0 / 100, z1: y1 / 100, y0: z0 / 100, y1: z1 / 100, alongX: x1 - x0 >= y1 - y0,
  }));
  const plainRect = (r) => r.ya === r.yb && Math.min(r.x1 - r.x0, r.z1 - r.z0) >= 2 &&
    !wells.some((w) => r.x0 < w.x1 && r.x1 > w.x0 && r.z0 < w.z1 && r.z1 > w.z0);
  for (const r of rects) r.plain = plainRect(r);

  // is (x, z) on the map at height y (a rectangle on its storey holds it)?
  const inU = (x, z, y) => {
    for (const r of near(x, z)) {
      if (x >= r.x0 - 1e-4 && x <= r.x1 + 1e-4 && z >= r.z0 - 1e-4 && z <= r.z1 + 1e-4 &&
        Math.abs(floorAt(r, x) - y) < FIT_Y) return true;
    }
    return false;
  };
  // ... and its margin off the walls: as much room each way along x and z
  const free = (x, z, y) => {
    let mx = MARGIN;
    let mz = MARGIN;
    for (const w of wells) {
      if (x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1 && y > w.y0 - 1 && y < w.y1) {
        mx = w.alongX ? MARGIN_END : MARGIN_WELL;
        mz = w.alongX ? MARGIN_WELL : MARGIN_END;
        break;
      }
    }
    return inU(x, z, y) && inU(x + mx, z, y) && inU(x - mx, z, y) && inU(x, z + mz, y) && inU(x, z - mz, y);
  };
  // is the box x0-x1, z0-z1 all in one rectangle on the storey at y? (most of the time it is: no need to look closer)
  const inOne = (x0, x1, z0, z1, y) => {
    for (const r of near((x0 + x1) / 2, (z0 + z1) / 2)) {
      if (x0 >= r.x0 && x1 <= r.x1 && z0 >= r.z0 && z1 <= r.z1 && Math.abs(floorAt(r, x0) - y) < FIT_Y &&
        Math.abs(floorAt(r, x1) - y) < FIT_Y) return true;
    }
    return false;
  };
  const M_MAX = Math.max(MARGIN, MARGIN_WELL, MARGIN_END);

  // what stands on the floor inside the rectangles, away from their walls (a pool's ladder): the collider's upright
  // triangles there at its body's height, in boxes (x0, x1, z0, z1, y0, y1), found on load
  const things = [];
  if (bvh) {
    const g = collider.geometry;
    const P = g.attributes.position;
    const ix = g.index;
    const nT = ix ? ix.count / 3 : P.count / 3;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const tri = new THREE.Triangle(a, b, c);
    const nrm = new THREE.Vector3();
    for (let t = 0; t < nT; t++) {
      const v = (k) => (ix ? ix.getX(t * 3 + k) : t * 3 + k);
      a.fromBufferAttribute(P, v(0)); b.fromBufferAttribute(P, v(1)); c.fromBufferAttribute(P, v(2));
      const x = (a.x + b.x + c.x) / 3;
      const z = (a.z + b.z + c.z) / 3;
      const ylo = Math.min(a.y, b.y, c.y);
      const yhi = Math.max(a.y, b.y, c.y);
      for (const r of near(x, z)) {
        if (x < r.x0 + THING_IN || x > r.x1 - THING_IN || z < r.z0 + THING_IN || z > r.z1 - THING_IN) continue;
        const f = floorAt(r, x);
        if (yhi < f + BODY[0] || ylo > f + BODY[1]) continue;
        if (Math.abs(tri.getNormal(nrm).y) > 0.7) break;      // a floor or a ceiling (vertical() sees to those)
        const box_ = [Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x), Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z), ylo, yhi];
        const m = things.find((o) => o[0] < box_[1] + 0.3 && o[1] > box_[0] - 0.3 && o[2] < box_[3] + 0.3 &&
          o[3] > box_[2] - 0.3 && o[4] < yhi + 0.3 && o[5] > ylo - 0.3);
        if (m) {
          m[0] = Math.min(m[0], box_[0]); m[1] = Math.max(m[1], box_[1]); m[2] = Math.min(m[2], box_[2]);
          m[3] = Math.max(m[3], box_[3]); m[4] = Math.min(m[4], ylo); m[5] = Math.max(m[5], yhi);
        } else things.push(box_);
        break;
      }
    }
  }
  // is its box (half widths ex, ez along its right and face, middle at (cx, cz), turned c, s) clear of them?
  const clearOf = (cx, cz, y, c, s, ex, ez, hx, hz) => {
    for (const o of things) {
      if (o[5] < y + BODY[0] || o[4] > y + BODY[1]) continue;
      const ox = (o[0] + o[1]) / 2;
      const oz = (o[2] + o[3]) / 2;
      const ow = (o[1] - o[0]) / 2 + MARGIN;
      const od = (o[3] - o[2]) / 2 + MARGIN;
      const dx = ox - cx;
      const dz = oz - cz;
      if (Math.abs(dx) > hx + ow || Math.abs(dz) > hz + od) continue;           // the world's axes
      if (Math.abs(dx * c - dz * s) > ex + ow * Math.abs(c) + od * Math.abs(s)) continue;   // its right
      if (Math.abs(dx * s + dz * c) > ez + ow * Math.abs(s) + od * Math.abs(c)) continue;   // its face
      return false;
    }
    return true;
  };

  // its outline in plan (its frame: x along its right, z along its face): points SAMPLE apart round its box, the
  // corners first (most misses are there), then the middle; FOOT_WIDE 5 cm out (room to sway)
  const outline = (grow) => {
    const x0 = box.min.x - grow;
    const x1 = box.max.x + grow;
    const z0 = box.min.z - grow;
    const z1 = box.max.z + grow;
    const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    const edge = (ax, az, bx, bz) => {
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / SAMPLE);
      for (let i = 1; i < n; i++) pts.push([lerp(ax, bx, i / n), lerp(az, bz, i / n)]);
    };
    edge(x0, z0, x1, z0); edge(x1, z0, x1, z1); edge(x1, z1, x0, z1); edge(x0, z1, x0, z0);
    pts.push([(x0 + x1) / 2, (z0 + z1) / 2]);
    const out = Float64Array.from(pts.flat());
    out.ext = [x0, x1, z0, z1];
    return out;
  };
  const FOOT = outline(0);
  const FOOT_WIDE = outline(0.05);
  // pushDoors' scratch: its outline's bearings from a leaf's hinge and their half widths; how far its box reaches
  const door = { n: 0, phi: new Float64Array(FOOT.length / 2), half: new Float64Array(FOOT.length / 2),
    ya: new THREE.Vector3() };
  const REACH_BOX = Math.max(...[box.min.x, box.max.x].flatMap((x) => [box.min.z, box.max.z].map((z) => Math.hypot(x, z))));
  // does its box fit at (x, z) (feet at height y), facing yaw?
  const fits = (x, z, y, yaw, pts = FOOT) => {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const [ex0, ex1, ez0, ez1] = pts.ext;       // its box's extent in plan, as it's turned, and the widest margin
    const hx = (Math.abs(c) * (ex1 - ex0) + Math.abs(s) * (ez1 - ez0)) / 2 + M_MAX;
    const hz = (Math.abs(s) * (ex1 - ex0) + Math.abs(c) * (ez1 - ez0)) / 2 + M_MAX;
    const mx = (ex0 + ex1) / 2;
    const mz = (ez0 + ez1) / 2;
    const cx = x + c * mx + s * mz;
    const cz = z - s * mx + c * mz;
    if (things.length && !clearOf(cx, cz, y, c, s, (ex1 - ex0) / 2, (ez1 - ez0) / 2, hx - M_MAX, hz - M_MAX)) return false;
    if (inOne(cx - hx, cx + hx, cz - hz, cz + hz, y)) return true;
    for (let i = 0; i < pts.length; i += 2) {
      const lx = pts[i];
      const lz = pts[i + 1];
      if (!free(x + c * lx + s * lz, z - s * lx + c * lz, y)) return false;
    }
    return true;
  };
  // how many of its outline's points don't (to work its way back out, should it ever be in a wall)
  const misses = (x, z, y, yaw) => {
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    let n = 0;
    for (let i = 0; i < FOOT.length; i += 2) {
      const px = x + c * FOOT[i] + s * FOOT[i + 1];
      const pz = z - s * FOOT[i] + c * FOOT[i + 1];
      if (!free(px, pz, y) || (things.length && thingIn(px - MARGIN, px + MARGIN, pz - MARGIN, pz + MARGIN, y))) n++;
    }
    return n;
  };
  // a square of its whole reach (any way it turns) at (x, z): a corner it may cut
  const reach = Math.max(...[box.min.x, box.max.x].flatMap((a) => [box.min.z, box.max.z].map((b) => Math.hypot(a, b))));
  const CLEAR = reach + MARGIN;
  const SQ = [];
  for (let i = 0; i <= 16; i++) {
    const t = -CLEAR + (2 * CLEAR * i) / 16;
    SQ.push(t, -CLEAR, t, CLEAR, -CLEAR, t, CLEAR, t);
  }
  const thingIn = (x0, x1, z0, z1, y) => things.some((o) => o[0] < x1 && o[1] > x0 && o[2] < z1 && o[3] > z0 &&
    o[5] >= y + BODY[0] && o[4] <= y + BODY[1]);
  const square = (x, z, y) => {
    if (things.length && thingIn(x - CLEAR, x + CLEAR, z - CLEAR, z + CLEAR, y)) return false;
    if (inOne(x - CLEAR, x + CLEAR, z - CLEAR, z + CLEAR, y)) return true;
    if (!inU(x, z, y)) return false;
    for (let i = 0; i < SQ.length; i += 2) if (!inU(x + SQ[i], z + SQ[i + 1], y)) return false;
    return true;
  };
  const clearTo = (a, b) => {
    if (inOne(Math.min(a.x, b.x) - CLEAR, Math.max(a.x, b.x) + CLEAR, Math.min(a.z, b.z) - CLEAR,
      Math.max(a.z, b.z) + CLEAR, a.y) && Math.abs(a.y - b.y) < 0.3 && !(things.length && thingIn(Math.min(a.x, b.x) -
      CLEAR, Math.max(a.x, b.x) + CLEAR, Math.min(a.z, b.z) - CLEAR, Math.max(a.z, b.z) + CLEAR, a.y))) return true;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      if (!square(lerp(a.x, b.x, f), lerp(a.z, b.z, f), lerp(a.y, b.y, f))) return false;
    }
    return true;
  };

  // where it is: its floor point (feet), the rectangle it's on, which way it faces (an angle: face (sin, 0, cos))
  const pos = new THREE.Vector3();
  let rect = null;
  let facing = 0;
  let route = [];               // the points ahead: { p, from, into } (the portals' middles, then the target)
  let repathIn = 0;
  let cutIn = 0;
  let stunned = 0;              // s of stun left
  let gone = false;             // blown up (the run's won)
  let baseY = 0;                // its origin's height (the bob and the sag on top)
  let freeY = 0;                // ... as it would be but for the stretchers and what hangs over the hallways
  const lift = { x: 0, v: 0 };  // m it's over freeY for them (or under it), eased; its rate
  const liftAt = new THREE.Vector3(Infinity, 0, 0);    // where it was then (it jumped: start again)
  let floorY = 0;               // the highest floor under it
  let obY = -Infinity;          // the highest stretcher under it (none: -Infinity)
  let headRoom = 0;             // m it may go up (what hangs over it)
  let bobRoom = BOB;            // m it may bob up or down
  let bobPad = BOB;             // ... for the stretchers and what hangs over the hallways (eased)
  let squeeze = 1;              // its scale (of world.js's) where it's too tall for the room
  let roomy = 1;                // 0-1: room to sway
  let tilt = 0.38;              // rad it may sag back when stunned (less with a wall behind it)
  let stuck = 0;                // s it hasn't got any nearer its route's next point
  let bestD = Infinity;
  const lastW = new THREE.Vector3(Infinity, 0, 0);
  let ghost = 0;                // s it moves through walls to get unstuck (it shouldn't)
  let blocked = 0;              // s it's had to turn and couldn't
  let held = null;              // the way it chose last when it had to
  const away = { p: new THREE.Vector3() };
  const aim = { p: new THREE.Vector3() };
  const stats = { ghosts: 0, forced: 0, rays: 0, things };
  const center = new THREE.Vector3();
  const face = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const right = new THREE.Vector3();

  // the rectangles a point (feet at p) is on; or, off the map (in a doorway, the break room, a pool), the nearest on
  // its storey and the point pulled into it
  const on = (p) => rects.filter((r) => p.x >= r.x0 - 1e-3 && p.x <= r.x1 + 1e-3 && p.z >= r.z0 - 1e-3 &&
    p.z <= r.z1 + 1e-3 && Math.abs(floorAt(r, p.x) - p.y) < STOREY);
  const inRect = (r, p) => p.x >= r.x0 - 1e-3 && p.x <= r.x1 + 1e-3 && p.z >= r.z0 - 1e-3 && p.z <= r.z1 + 1e-3 &&
    Math.abs(floorAt(r, p.x) - p.y) < 0.3;
  const place = (p) => {
    const here = on(p);
    if (here.length) return { rs: here, at: p.clone() };
    let best = null;
    let bd = Infinity;
    for (const r of rects) {
      const x = clamp(p.x, r.x0 + 0.3, r.x1 - 0.3);
      const z = clamp(p.z, r.z0 + 0.3, r.z1 - 0.3);
      const y = floorAt(r, x);
      if (Math.abs(y - p.y) > STOREY) continue;
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < bd) { bd = d; best = { rs: [r], at: new THREE.Vector3(x, y, z) }; }
    }
    return best;
  };

  // the shortest way from `from` (on rectangles fromRs) to `to` (on toRs): the points to pass, `to` last (each with
  // the rectangle it leaves and the one it goes into); its length
  const dist = new Float64Array(portals.length);
  const prev = new Int32Array(portals.length);
  function search(from, fromRs, to, toRs) {
    if (fromRs.some((r) => toRs.includes(r))) return { path: [{ p: to.clone() }], length: from.distanceTo(to) };
    const goal = new Set(toRs);
    dist.fill(Infinity);
    prev.fill(-1);
    const heap = [];            // [d, portal index], a binary heap on d
    const push = (d, k) => {
      heap.push([d, k]);
      for (let i = heap.length - 1; i > 0;) {
        const j = (i - 1) >> 1;
        if (heap[j][0] <= heap[i][0]) break;
        [heap[i], heap[j]] = [heap[j], heap[i]];
        i = j;
      }
    };
    const pop = () => {
      const top_ = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[i], heap[m]] = [heap[m], heap[i]];
          i = m;
        }
      }
      return top_;
    };
    for (const r of fromRs) for (const p of r.portals) {
      const d = from.distanceTo(p.pos);
      if (d < dist[p.k]) { dist[p.k] = d; push(d, p.k); }
    }
    let best = Infinity;
    let end = -1;
    while (heap.length) {
      const [d, k] = pop();
      if (d > dist[k]) continue;
      if (d >= best) break;
      const p = portals[k];
      if (goal.has(p.a) || goal.has(p.b)) {
        const total = d + p.pos.distanceTo(to);
        if (total < best) { best = total; end = k; }
      }
      for (const r of [p.a, p.b]) for (const q of r.portals) {
        const nd = d + p.pos.distanceTo(q.pos);
        if (nd < dist[q.k]) { dist[q.k] = nd; prev[q.k] = k; push(nd, q.k); }
      }
    }
    if (end < 0) return null;
    const ks = [];
    for (let k = end; k >= 0; k = prev[k]) ks.unshift(k);
    const path = ks.map((k, i) => {
      const p = portals[k];
      let into;
      if (i + 1 < ks.length) {
        const q = portals[ks[i + 1]];
        into = p.a === q.a || p.a === q.b ? p.a : p.b;
      } else into = goal.has(p.a) ? p.a : p.b;
      return { p: p.pos.clone(), into, from: into === p.a ? p.b : p.a };
    });
    path.push({ p: to.clone() });
    return { path: straighten(path), length: best };
  }
  // through an opening (a door, a stairwell's lane, a hallway's end) it goes straight: a point before it and one after
  // it, square to it, THROUGH m off (or the middle of a rectangle too short for that), so it's through before it turns
  // (and never sent along a wall to the middle of an opening at its end); a corner cut skips them where there's room
  const along = (r, x, z, nx, nz, d) => {
    const lo = nx ? r.x0 : r.z0;
    const hi = nx ? r.x1 : r.z1;
    const c = (nx ? x : z) + (nx || nz) * d;
    const t = hi - lo < 2 * THROUGH ? (lo + hi) / 2 : clamp(c, lo + THROUGH, hi - THROUGH);
    const px = nx ? t : x;
    const pz = nx ? z : t;
    return new THREE.Vector3(px, floorAt(r, px), pz);
  };
  function straighten(path) {
    const out = [];
    const add = (w) => {
      const l = out[out.length - 1];
      if (!l || Math.hypot(l.p.x - w.p.x, l.p.z - w.p.z) > 0.05 || w.into) out.push(w);
    };
    for (const w of path) {
      if (!w.into) { add(w); continue; }
      const a = w.from;
      const b = w.into;
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const oz = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
      const acrossX = oz > ox;        // the opening runs along z: through it is along x
      const width = acrossX ? oz : ox;
      const sg = Math.sign(acrossX ? b.x0 + b.x1 - a.x0 - a.x1 : b.z0 + b.z1 - a.z0 - a.z1);
      if ((width >= PASSAGE && Math.min(ox, oz) > 0.05) || !sg) { add(w); continue; }   // (rectangles that overlap: no edge)
      const nx = acrossX ? sg : 0;
      const nz = acrossX ? 0 : sg;
      add({ p: along(a, w.p.x, w.p.z, nx, nz, -THROUGH), n: [nx, nz] });
      add(w);
      add({ p: along(b, w.p.x, w.p.z, nx, nz, THROUGH), n: [nx, nz] });
    }
    return out;
  }

  // its box's middle from its origin as it faces yaw, in plan (7 cm toward its back): it steers its middle along its
  // route and turns about it (its box's footprint is then the same facing either way)
  const MX = (box.min.x + box.max.x) / 2;
  const MZ = (box.min.z + box.max.z) / 2;
  const midX = (yaw) => Math.cos(yaw) * MX + Math.sin(yaw) * MZ;
  const midZ = (yaw) => -Math.sin(yaw) * MX + Math.cos(yaw) * MZ;

  // a route point it's at: within REACH, or (a portal) through it, into the rectangle beyond
  const passed = (w) => {
    if (w.n) {                                    // a point before or after an opening: its middle in line with it
      const dx = pos.x + midX(facing) - w.p.x;
      const dz = pos.z + midZ(facing) - w.p.z;
      return Math.hypot(dx, dz) < 0.05 || (dx * w.n[0] + dz * w.n[1] >= -0.02 && Math.abs(dx * w.n[1] - dz * w.n[0]) < 0.08);
    }
    return Math.hypot(w.p.x - pos.x, w.p.z - pos.z) < REACH || (w.into && inRect(w.into, pos) && !inRect(w.from, pos));
  };

  // points along its middle's route LOOK m on (fewer near its end), each with the way it's going there
  const aheadPts = LOOK.map(() => ({ x: 0, y: 0, z: 0, dx: 0, dz: 1 }));
  const ahead = (dists = LOOK, out = aheadPts) => {
    let n = 0;
    let walked = 0;
    let px = pos.x + midX(facing);
    let py = pos.y;
    let pz = pos.z + midZ(facing);
    for (const w of route) {
      const L = Math.hypot(w.p.x - px, w.p.z - pz);
      while (L > 1e-6 && n < dists.length && dists[n] <= walked + L) {
        const f = (dists[n] - walked) / L;
        const a = out[n++];
        a.x = lerp(px, w.p.x, f); a.y = lerp(py, w.p.y, f); a.z = lerp(pz, w.p.z, f);
        a.dx = (w.p.x - px) / L; a.dz = (w.p.z - pz) / L;
      }
      if (n === dists.length) break;
      walked += L;
      px = w.p.x; py = w.p.y; pz = w.p.z;
    }
    return n;
  };
  const fitsNear = (a, yaw) => {
    const x = a.x - midX(yaw);
    const z = a.z - midZ(yaw);
    for (const s of SLIP) if (fits(x - a.dz * s, z + a.dx * s, a.y, yaw)) return true;
    return false;
  };
  // near a rectangle but a plain hallway's (a door, a stairwell, the pool wing's odd ones), within d of (x, z) on the
  // storey at y? There it keeps square to the walls (a box turned a little can pass the points along its way one by one
  // and still not get through a door between them)
  const tightAt = (x, z, y, d) => {
    for (const r of rects) {
      if (r.plain || r.x1 < x - d || r.x0 > x + d || r.z1 < z - d || r.z0 > z + d) continue;
      if (Math.abs(floorAt(r, clamp(x, r.x0, r.x1)) - y) < FIT_Y) return true;
    }
    return false;
  };
  const AXES = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  const wellAt = (x, z, y) => wells.find((w) => x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1 && y > w.y0 - 1 && y < w.y1);
  // the way to face: `want` if it fits where it's going (and it isn't near a door or the stairs), else the way that
  // fits furthest along (of `want`, the way it's going, side on to that, square to the walls; there only square to the
  // walls), then nearest `want`, then the way it faces now; forced: it had to give up `want`
  const choose = (want) => {
    const n = ahead();
    const score = (yaw) => {
      let k = 0;
      while (k < n && fitsNear(aheadPts[k], yaw)) k++;
      return k;
    };
    const tight = tightAt(pos.x, pos.z, pos.y, reach + 0.6);
    if (!tight && score(want) === n) { held = null; return { yaw: want, forced: false }; }
    const go = n ? Math.atan2(aheadPts[0].dx, aheadPts[0].dz) : facing;
    let best = facing;
    let bs = -1;
    let bc = Infinity;
    // (the way it chose last first, while nothing fits further: else it can swing between two as it turns; by a
    // door, the square way nearest the way it faces now next: turning round in a doorway, it sticks)
    let sq = Math.round(facing / (Math.PI / 2)) * (Math.PI / 2);
    let ways = tight ? [sq, ...AXES] : [want, go, go + Math.PI / 2, go - Math.PI / 2, ...AXES];
    // in a stairwell, only along its flights (its lanes and its landings, side on, are too narrow for it to turn)
    const w = wellAt(pos.x + midX(facing), pos.z + midZ(facing), pos.y);
    if (w) {
      const a = w.alongX ? [0, Math.PI] : [Math.PI / 2, -Math.PI / 2];
      sq = Math.abs(wrap(facing - a[0])) <= Math.PI / 2 ? a[0] : a[1];
      ways = [sq, sq === a[0] ? a[1] : a[0]];
    }
    if (held !== null && ways.includes(held)) ways.unshift(held);
    else if (held !== null && !w && !tight) ways.unshift(held);
    for (let i = 0; i < ways.length; i++) {
      const yaw = ways[i];
      const s = score(yaw);
      const cost = i === 0 && yaw === held ? -2 : tight && yaw === sq ? -1 :
        Math.abs(wrap(yaw - want)) + 0.5 * Math.abs(wrap(yaw - facing));
      if (s > bs || (s === bs && cost < bc)) { bs = s; bc = cost; best = yaw; }
    }
    held = best;
    return { yaw: wrap(best), forced: true };
  };

  // its height. Over each rectangle but a plain hallway's (a door, a landing, a flight, the pool wing's odd ones): the
  // highest floor (a step) and the lowest ceiling (a door's head, a sign) in slices along it, from rays at the collider
  // on load at the slices' ends (across it at a tenth, the middle and nine tenths of its width: clear of the
  // handrails). The slices are PROFILE m long (half on a flight), but EDGE m at the rectangle's ends: a step's nosing
  // over the end of a landing it only just fits, side on (1.5 cm each side), is there and not over all of it
  const ray = new THREE.Ray();
  const DOWN = new THREE.Vector3(0, -1, 0);
  let rays = 0;
  for (const r of rects) {
    if (r.plain || !bvh) continue;
    const ramp = r.ya !== r.yb;
    const alongX = ramp || r.x1 - r.x0 >= r.z1 - r.z0;
    const a = alongX ? r.x0 : r.z0;
    const b = alongX ? r.x1 : r.z1;
    const edge = Math.min(EDGE, (b - a) / 4);
    const m = Math.max(1, Math.ceil((b - a - 2 * edge) / (ramp ? PROFILE / 2 : PROFILE)));
    const step = (b - a - 2 * edge) / m;
    const ts = [a + Math.min(0.002, edge / 2)];
    for (let i = 0; i <= m; i++) ts.push(a + edge + i * step);
    ts.push(b - Math.min(0.002, edge / 2));
    const L = new Float32Array(ts.length).fill(-Infinity);
    const H = new Float32Array(ts.length).fill(Infinity);
    ts.forEach((t, i) => {
      for (const u of [0.1, 0.5, 0.9]) {
        const x = alongX ? t : lerp(r.x0, r.x1, u);
        const z = alongX ? lerp(r.z0, r.z1, u) : t;
        const y = floorAt(r, x);
        ray.origin.set(x, y + 1.0, z);
        ray.direction.copy(DOWN);
        let h = bvh.raycastFirst(ray, THREE.DoubleSide, 0, 3);
        L[i] = Math.max(L[i], h && h.face.normal.y > 0.5 && h.point.y < y + STEP_MAX ? h.point.y : y);
        ray.direction.copy(up);
        h = bvh.raycastFirst(ray, THREE.DoubleSide, 0, 6);
        if (h && h.face.normal.y < -0.5 && h.point.y > y + HEAD_MIN) H[i] = Math.min(H[i], h.point.y);
        rays += 2;
      }
    });
    // a slice: the higher floor and the lower ceiling of its two ends (a riser, a sign's edge between them)
    r.lo = L.slice(1).map((v, i) => Math.max(v, L[i]));
    r.hi = H.slice(1).map((v, i) => Math.min(v, H[i]));
    r.prof = { alongX, a, b, edge, step, m };
  }
  // the slice of r's profile at t (along it)
  const sliceAt = (p, t) => (t < p.a + p.edge ? 0 : t >= p.b - p.edge ? p.m + 1 :
    1 + Math.min(p.m - 1, Math.floor((t - p.a - p.edge) / p.step)));
  // the floor and ceiling under and over its box at (x, z) facing yaw, feet at y: { lo, hi }
  const seen = new Set();
  const limits = (x, z, y, yaw, out) => {
    out.lo = y;
    out.hi = Infinity;
    const s = Math.abs(Math.sin(yaw));
    const c = Math.abs(Math.cos(yaw));
    const hx = (c * (box.max.x - box.min.x) + s * (box.max.z - box.min.z)) / 2;
    const hz = (s * (box.max.x - box.min.x) + c * (box.max.z - box.min.z)) / 2;
    const cx = x + midX(yaw);
    const cz = z + midZ(yaw);
    const x0 = cx - hx;
    const x1 = cx + hx;
    const z0 = cz - hz;
    const z1 = cz + hz;
    seen.clear();
    for (const px of [x0, x1]) for (const pz of [z0, z1]) for (const r of near(px, pz)) seen.add(r);
    for (const r of seen) {
      if (r.x1 <= x0 || r.x0 >= x1 || r.z1 <= z0 || r.z0 >= z1) continue;
      const ya = floorAt(r, clamp(x, r.x0, r.x1));
      if (Math.abs(ya - y) > FIT_Y) continue;
      if (!r.lo) { out.lo = Math.max(out.lo, Math.max(floorAt(r, Math.max(x0, r.x0)), floorAt(r, Math.min(x1, r.x1)))); continue; }
      const p = r.prof;
      const i0 = sliceAt(p, p.alongX ? x0 : z0);
      const i1 = sliceAt(p, p.alongX ? x1 : z1);
      for (let i = i0; i <= i1; i++) {
        if (r.lo[i] > out.lo) out.lo = r.lo[i];
        if (r.hi[i] < out.hi) out.hi = r.hi[i];
      }
    }
    return out;
  };
  stats.rays = rays;
  const L0 = { lo: 0, hi: 0 };
  const L1 = { lo: 0, hi: 0 };
  const vAhead = VLOOK.map(() => ({ x: 0, y: 0, z: 0, dx: 0, dz: 1 }));

  // the stretchers and what hangs over the hallways. What hangs (three.js: x0, x1, z0, z1 in plan, y its bottom), and
  // each storey's ceiling over its hallways (none in an older layout)
  const lows = (layout.low_cm || []).map(([x0, x1, y0, y1, z]) => ({ x0: x0 / 100, x1: x1 / 100, z0: y0 / 100, z1: y1 / 100, y: z / 100 }));
  const storeys = (layout.storeys || []).map((s) => ({ floor: s.floor_cm / 100, ceiling: s.ceiling_cm / 100 }));
  const ceilingOver = (y) => {
    for (const s of storeys) if (Math.abs(s.floor - y) < FIT_Y) return s.ceiling;
    return Infinity;
  };
  // ... by LIFT_REACH square cells, to find the ones near quickly (built again should the list change: tests add some)
  const lowCells = new Map();
  let lowsIn = -1;
  const lowsNear = (x, z) => {
    if (lowsIn !== lows.length) {
      lowCells.clear();
      for (const b of lows) {
        for (let i = Math.floor(b.x0 / LIFT_REACH); i <= Math.floor(b.x1 / LIFT_REACH); i++) {
          for (let k = Math.floor(b.z0 / LIFT_REACH); k <= Math.floor(b.z1 / LIFT_REACH); k++) {
            const key = i * 4096 + k;
            if (!lowCells.has(key)) lowCells.set(key, []);
            lowCells.get(key).push(b);
          }
        }
      }
      lowsIn = lows.length;
    }
    return lowCells.get(Math.floor(x / LIFT_REACH) * 4096 + Math.floor(z / LIFT_REACH)) || NONE;
  };
  // its box's half widths along its right and its face, and its whole reach round its middle (any way it turns)
  const EX = (box.max.x - box.min.x) / 2;
  const EZ = (box.max.z - box.min.z) / 2;
  const RM = Math.hypot(EX, EZ);
  // overhead()'s: its box's middle, the way it faces, its half widths along the world's axes, its feet
  const at = { cx: 0, cz: 0, s: 0, c: 1, ac: 1, as: 0, hx: 0, hz: 0, y: 0 };
  // something hanging over x0-x1, z0-z1, its bottom at yb: out.top, out.topEx (see overhead)
  const hang = (out, x0, x1, z0, z1, yb) => {
    if (yb < at.y + LOW_SPAN[0] || yb > at.y + LOW_SPAN[1]) return;
    const dx = Math.max(x0 - at.cx, 0, at.cx - x1);
    const dz = Math.max(z0 - at.cz, 0, at.cz - z1);
    if (dx > LIFT_REACH || dz > LIFT_REACH) return;
    const lim = yb - VCLEAR;
    const d = Math.sqrt(dx * dx + dz * dz) - RM - LIFT_LEAD;
    const v = d > 0 ? lim + LIFT_SLOPE * d : lim;
    if (v < out.top) out.top = v;
    if (lim >= out.topEx) return;
    const rx = (x0 + x1) / 2 - at.cx;
    const rz = (z0 + z1) / 2 - at.cz;
    const wx = (x1 - x0) / 2;
    const wz = (z1 - z0) / 2;
    if (Math.abs(rx) <= at.hx + wx && Math.abs(rz) <= at.hz + wz && Math.abs(rx * at.c - rz * at.s) <= EX + wx * at.ac + wz * at.as &&
      Math.abs(rx * at.s + rz * at.c) <= EZ + wx * at.as + wz * at.ac) out.topEx = lim;
  };
  // over its box at (x, z), feet at y, facing yaw (at its full size: squeezed, it's inside that): out.lo, the height its
  // bottom must be over (the stretchers' cells under its whole reach, VCLEAR over them, each LIFT_SLOPE less a metre
  // further off than LIFT_LEAD) and out.top, its top's under (what hangs over: VCLEAR under it, LIFT_SLOPE more a metre
  // further off); out.loEx and out.topEx, the same for its box as it is (-Infinity, Infinity: nothing there)
  const OV = { lo: -Infinity, top: Infinity, loEx: -Infinity, topEx: Infinity };
  function overhead(x, z, y, yaw, out) {
    out.lo = -Infinity;
    out.top = Infinity;
    out.loEx = -Infinity;
    out.topEx = Infinity;
    const cx = (at.cx = x + midX(yaw));
    const cz = (at.cz = z + midZ(yaw));
    const s = (at.s = Math.sin(yaw));
    const c = (at.c = Math.cos(yaw));
    const ac = (at.ac = Math.abs(c));
    const as = (at.as = Math.abs(s));
    const hx = (at.hx = ac * EX + as * EZ);     // its box's half widths along the world's axes
    const hz = (at.hz = as * EX + ac * EZ);
    at.y = y;
    if (!wellAt(cx, cz, y)) {           // (in a stairwell its ceilings are the collider's: limits())
      const ceil = ceilingOver(y);
      if (ceil < Infinity) out.top = out.topEx = ceil - VCLEAR;
      for (let i = -1; i <= 1; i++) {
        for (let k = -1; k <= 1; k++) {
          for (const b of lowsNear(cx + i * LIFT_REACH, cz + k * LIFT_REACH)) hang(out, b.x0, b.x1, b.z0, b.z1, b.y);
        }
      }
    }
    const list = obstacles?.list;
    if (!list) return out;
    for (const o of list) {
      if (Math.abs(o.floor - y) > FIT_Y) continue;
      if (Math.max(o.x0 - cx, 0, cx - o.x1) > LIFT_REACH || Math.max(o.z0 - cz, 0, cz - o.z1) > LIFT_REACH) continue;
      if (o.ceiling !== undefined) hang(out, o.x0 - OB_REACH, o.x1 + OB_REACH, o.z0 - OB_REACH, o.z1 + OB_REACH, o.ceiling);
      const cs = o.cells || NONE;
      const hc = (o.cell || 0.05) * 0.54;     // a cell's half width (and a little: it's turned with its stretcher)
      const rr = RM + hc * Math.SQRT2;
      const hb = hc * (ac + as);
      for (let i = 0; i < cs.length; i += 3) {
        const h = cs[i + 2] + VCLEAR;
        if (h <= out.lo && h <= out.loEx) continue;
        const dx = cs[i] - cx;
        const dz = cs[i + 1] - cz;
        const d = Math.sqrt(dx * dx + dz * dz) - rr - LIFT_LEAD;
        const v = d > 0 ? h - d * LIFT_SLOPE : h;
        if (v > out.lo) out.lo = v;
        if (h > out.loEx && Math.abs(dx) <= hx + hc && Math.abs(dz) <= hz + hc && Math.abs(dx * c - dz * s) <= EX + hb &&
          Math.abs(dx * s + dz * c) <= EZ + hb) out.loEx = h;
      }
    }
    return out;
  }

  // its origin's height (and how much it's squeezed) for where it is and where it's going: over the floor by `hover`,
  // between the floor (the steps) and the head; down (or up) to meet them VSLOPE m a metre before it gets there;
  // where it's too tall for the room (the sign over a flight up, the steps under its far end), squeezed (SQUEEZE at the
  // least); where it can't be, the head first. Then over the stretchers and under what hangs over the hallways
  // (`overhead`), eased in and out (`lift`)
  function vertical(dt, snap) {
    const H = top - bottom;
    const fit = (l, h) => clamp((h - l - 2 * VCLEAR) / H, SQUEEZE, 1);
    limits(pos.x, pos.z, pos.y, facing, L0);
    let lo = L0.lo;
    let hi = L0.hi;
    let sq = fit(lo, hi);
    const n = ahead(VLOOK, vAhead);
    for (let i = 0; i < n; i++) {
      const a = vAhead[i];
      limits(a.x - midX(facing), a.z - midZ(facing), a.y, facing, L1);
      lo = Math.max(lo, L1.lo - VLOOK[i] * VSLOPE);
      hi = Math.min(hi, L1.hi + VLOOK[i] * VSLOPE);
      sq = Math.min(sq, fit(L1.lo, L1.hi) + (VLOOK[i] * SQ_RATE) / SPEED);   // (so it's that small when it's there)
    }
    // the stretchers' and what hangs over: the room between them (all the way there: they count less further off),
    // for it and its bob
    overhead(pos.x, pos.z, pos.y, facing, OV);
    const low = Math.max(OV.lo, L0.lo + VCLEAR);
    const lowEx = Math.max(OV.loEx, L0.lo + VCLEAR);
    // (coming down off one it's eased, so higher than that: it stays squeezed till it's down)
    const lowSq = lift.x > 0 && !snap ? Math.max(low, baseY + bottom * squeeze - BOB) : low;
    sq = Math.min(sq, clamp((OV.top - lowSq - 2 * BOB) / H, SQUEEZE, 1));
    squeeze = snap ? sq : squeeze + clamp(sq - squeeze, -SQ_RATE * dt, SQ_RATE * dt);
    squeeze = Math.min(squeeze, fit(L0.lo, L0.hi), clamp((OV.topEx - lowEx) / H, SQUEEZE, 1));
    const b = bottom * squeeze;
    const t = top * squeeze;
    const want = Math.min(Math.max(pos.y + hover, lo + VCLEAR - b), hi - VCLEAR - t);
    freeY = snap || Math.abs(want - freeY) > 1 ? want : freeY + clamp(want - freeY, -VRATE * dt * 2, VRATE * dt);
    const a0 = L0.lo + VCLEAR - b;
    const b0 = L0.hi - VCLEAR - t;
    freeY = Math.min(Math.max(freeY, a0), b0);
    // over a stretcher (or under what hangs low): as near freeY as it can be, BOB from them for its bob where there's
    // room; eased (it jumped, or a new run: straight there)
    const pad = clamp((OV.top - lowSq - H * squeeze) / 2, 0, BOB);
    const goal = Math.min(Math.max(freeY, OV.lo + pad - b), OV.top - pad - t) - freeY;   // (the floor's is freeY's)
    if (snap || Math.hypot(pos.x - liftAt.x, pos.z - liftAt.z) > 1) { lift.x = goal; lift.v = 0; } else damp(lift, goal, LIFT_TIME, LIFT_RATE, dt);
    liftAt.copy(pos);
    // and never into one, nor into what hangs over it, as it is (the head first)
    // (held there, it starts again from there: else it would jump on as it's let go, out of a doorway)
    const a1 = Math.max(a0, OV.loEx - b);
    const b1 = Math.min(b0, OV.topEx - t);
    baseY = Math.min(Math.max(freeY + lift.x, a1), b1);
    if (baseY !== freeY + lift.x) { lift.x = baseY - freeY; lift.v = 0; }
    floorY = L0.lo;
    obY = OV.loEx - VCLEAR;
    headRoom = b1 - baseY;
    bobPad = snap ? pad : bobPad + clamp(pad - bobPad, -BOB_RATE * dt, BOB_RATE * dt);
    bobRoom = clamp(Math.min(baseY - a1, b1 - baseY, bobPad), 0, BOB);
  }

  // a step of len along (ux, uz) toward the route point w; where it's blocked, a little to one side of it (into a
  // door's opening, off a jamb), else along the wall: all of the step along the one way (x or z) it can still go (no
  // further than w that way). The distance it went
  function slide(ux, uz, len, w, ok) {
    const tx = pos.x + ux * len;
    const tz = pos.z + uz * len;
    if (ok(tx, tz, facing)) { pos.x = tx; pos.z = tz; return len; }
    for (const s of SIDE) {
      const k = s * len;
      if (ok(tx - uz * k, tz + ux * k, facing)) { pos.x = tx - uz * k; pos.z = tz + ux * k; return len; }
    }
    for (const ax of Math.abs(ux) >= Math.abs(uz) ? [0, 1] : [1, 0]) {
      const u = ax === 0 ? ux : uz;
      if (Math.abs(u) < 1e-3) continue;
      let l = Math.min(len, ax === 0 ? Math.abs(w.p.x - pos.x) : Math.abs(w.p.z - pos.z));
      if (l < 1e-3) continue;
      const sg = Math.sign(u);
      const at = (k) => (ax === 0 ? ok(pos.x + sg * k, pos.z, facing) : ok(pos.x, pos.z + sg * k, facing));
      if (!at(l)) {
        let a = 0;
        let b = l;
        for (let i = 0; i < 6; i++) {
          const m = (a + b) / 2;
          if (at(m)) a = m; else b = m;
        }
        l = a;
      }
      if (l > 1e-3) {
        if (ax === 0) pos.x += sg * l; else pos.z += sg * l;
        return l;
      }
    }
    return 0;
  }

  // a nudge (a few cm) that lets it face yaw where it is
  const NUDGE = [];
  for (const r of [0.02, 0.04, 0.06]) for (let k = 0; k < 8; k++) NUDGE.push(r * Math.cos((k * Math.PI) / 4), r * Math.sin((k * Math.PI) / 4));
  const nudge = (x, z, yaw, ok) => {
    for (let i = 0; i < NUDGE.length; i += 2) {
      if (ok(x + NUDGE[i], z + NUDGE[i + 1], yaw)) { pos.x = x + NUDGE[i]; pos.z = z + NUDGE[i + 1]; return true; }
    }
    return false;
  };

  // its floor: the rectangle under it nearest its last height (a ramp on the stairs)
  const settle = () => {
    const here = on(pos);
    if (here.length) {
      rect = here.reduce((a, b) => (Math.abs(floorAt(a, pos.x) - pos.y) <= Math.abs(floorAt(b, pos.x) - pos.y) ? a : b));
      pos.y = floorAt(rect, pos.x);
    }
  };

  const pager = {
    obj: model,
    pos,
    center,                     // its middle (the sound comes from here; audio.js reads it every frame)
    nav,
    stats,                      // (tests) times it had to move through a wall to get unstuck (and where, last), frames
                                // it turned to fit, rays cast on load, the things standing in the way it found
    get debug() {                // (tests) which way it faces, how much it's scaled, whether its box fits where it is,
                                 // how far it's lifted (or lowered) for the stretchers and what hangs over them
      return { facing, squeeze, fits: fits(pos.x, pos.z, pos.y, facing), route: route.map((w) => w.p.toArray()),
        lift: lift.x, freeY, baseY, bobRoom, over: { ...OV } };
    },
    obstacles,                  // what it goes over ({ list, version }, world.js; null: nothing)
    lows,                       // (tests) what hangs over the hallways: { x0, x1, z0, z1, y } (layout.low_cm)
    get stunned() { return stunned; },
    get gone() { return gone; },
    glow,
    // the player's feet at p: inside its height, within TOUCH of its axis (you'd walk into it: it has no collision).
    // Not while it's stunned or gone
    touches: (p, height = 1.8) => {
      if (stunned > 0 || gone) return false;
      const base = model.position.y;
      return Math.hypot(p.x - pos.x, p.z - pos.z) < TOUCH && p.y < base + top && p.y + height > base + bottom;
    },

    // is the point p within r of its body? (its box as it faces, ignoring the sway)
    hit(p, r) {
      if (gone) return false;
      const vx = p.x - model.position.x;
      const vy = p.y - model.position.y;
      const vz = p.z - model.position.z;
      const fx = Math.sin(facing);
      const fz = Math.cos(facing);
      const lx = vx * fz - vz * fx;       // along its right (face.z, -face.x)
      const lz = vx * fx + vz * fz;       // along its face
      return lx > box.min.x - r && lx < box.max.x + r && lz > box.min.z - r && lz < box.max.z + r &&
        vy > bottom - r && vy < top + r;
    },

    // the exit doors swing open for it as they do for you (user, 2026-12-09: it went through their shut leaves; the
    // doors' `exit`, world.js; the closer, player.js's updateDoors). A leaf in its way (within LEAF_PAD of any point of
    // its outline) turns out of it toward the side away from where it came in (kept till it's out of the leaf's reach,
    // so the leaf doesn't flip as its middle crosses the doorway), to its 88 deg stop at most; it has no collision, so
    // at the stop the leaf stays put. Before updateDoors each frame
    pushDoors(doors) {
      if (gone) return;
      const s = Math.sin(facing);
      const c = Math.cos(facing);
      for (const d of doors) {
        if (!d.exit) continue;
        const dx0 = pos.x - d.hinge.x;
        const dz0 = pos.z - d.hinge.z;
        if (Math.abs(pos.y - d.hinge.y) > 2 || Math.hypot(dx0, dz0) > d.width + REACH_BOX) {
          d.pagerSide = 0;
          continue;
        }
        // its outline's points within the leaf's sweep: their bearings from the shut leaf, each one's half width
        door.n = 0;
        for (let i = 0; i < FOOT.length; i += 2) {
          const lx = FOOT[i] * squeeze;
          const lz = FOOT[i + 1] * squeeze;
          const dx = dx0 + c * lx + s * lz;
          const dz = dz0 - s * lx + c * lz;
          const rho = Math.hypot(dx, dz);
          if (rho < 0.1 || rho > d.width + LEAF_PAD) continue;
          door.phi[door.n] = wrap(Math.atan2(-dz, dx) - d.shut);
          door.half[door.n] = Math.asin(Math.min(1, LEAF_PAD / rho));
          door.n++;
        }
        if (!door.n) continue;
        const blocks = (a) => {
          for (let k = 0; k < door.n; k++) if (Math.abs(wrap(door.phi[k] - a)) < door.half[k]) return true;
          return false;
        };
        if (!blocks(d.angle)) continue;
        // the side it opens to: + (into the stairwell, -y_axis) when it comes from the hallway's side (+y_axis)
        if (!d.pagerSide) {
          door.ya.set(0, 0, 1).applyQuaternion(d.base);
          const mx = dx0 + c * MX + s * MZ;
          const mz = dz0 - s * MX + c * MZ;
          d.pagerSide = mx * door.ya.x + mz * door.ya.z > 0 ? 1 : -1;
        }
        let a = d.angle;
        while (blocks(a) && Math.abs(a) < LEAF_STOP) a += d.pagerSide * LEAF_STEP;
        d.angle = clamp(a, -LEAF_STOP, LEAF_STOP);
        d.vel = 0;
      }
    },

    // a REFUSAL hit it: it stops for secs (again from the start if it was already stunned); it sags back only as far
    // as there's room behind it
    stun(secs = STUN) {
      stunned = secs;
      route = [];
      repathIn = 0;
      tilt = 0.38;
      for (const back of [0.75, 0.5, 0.3, 0.15, 0]) {
        if (fits(pos.x - Math.sin(facing) * back, pos.z - Math.cos(facing) * back, pos.y, facing)) {
          tilt = Math.min(0.38, Math.asin(Math.min(1, (back + 0.05) / (top - bottom))));
          break;
        }
      }
    },

    // blown up: gone until the next run's spawn
    explode() {
      gone = true;
      stunned = 0;
      model.visible = false;
    },

    // a new run: somewhere at random (by floor area), SPAWN_PATH m along the hallways from the player's start (feet),
    // where it fits
    spawn(from) {
      gone = false;
      stunned = 0;
      model.visible = true;
      glow.intensity = GLOW;
      glow.color.set(0x8fb4ff);         // (the explosion's flash borrows it)
      glow.distance = 4;
      const pf = place(from);
      const pool = rects.filter((r) => r.ya === r.yb && (r.x1 - r.x0) * (r.z1 - r.z0) > 4);
      const area = pool.map((r) => (r.x1 - r.x0) * (r.z1 - r.z0));
      const sum = area.reduce((a, b) => a + b, 0);
      // a way it fits at p (toward the player's start if it can), or null
      const fitAt = (p) => {
        const to = Math.atan2(from.x - p.x, from.z - p.z);
        for (const yaw of [to, 0, Math.PI / 2, Math.PI, -Math.PI / 2]) if (fits(p.x, p.z, p.y, yaw)) return yaw;
        return null;
      };
      let pick = null;
      let fallback = null;
      for (let tries = 0; tries < 80 && !pick; tries++) {
        let u = Math.random() * sum;
        let r = pool[0];
        for (let i = 0; i < pool.length; i++) { u -= area[i]; if (u <= 0) { r = pool[i]; break; } }
        // along the rectangle anywhere, across it near its middle
        const across = (a, b) => (b - a > 3 ? lerp(a + 1, b - 1, Math.random()) : (a + b) / 2 + (Math.random() - 0.5) * 0.4);
        const wide = r.x1 - r.x0 >= r.z1 - r.z0;
        const p = new THREE.Vector3(
          wide ? lerp(r.x0 + 0.8, r.x1 - 0.8, Math.random()) : across(r.x0, r.x1), r.ya,
          wide ? across(r.z0, r.z1) : lerp(r.z0 + 0.8, r.z1 - 0.8, Math.random()));
        if (p.distanceTo(from) < SPAWN_SEEN || !pf) continue;
        const yaw = fitAt(p);
        if (yaw === null) continue;
        const s = search(p, on(p), pf.at, pf.rs);
        if (!s || s.length < SPAWN_PATH[0]) continue;
        if (s.length <= SPAWN_PATH[1]) pick = { p, yaw };
        else fallback ||= { p, yaw };
      }
      const got = pick || fallback;
      pos.copy(got ? got.p : from.clone().add(new THREE.Vector3(30, 0, 0)));
      rect = on(pos)[0] || null;
      facing = got ? got.yaw : Math.atan2(from.x - pos.x, from.z - pos.z);
      route = [];
      repathIn = 0;
      stuck = 0;
      bestD = Infinity;
      ghost = 0;
      blocked = 0;
      held = null;
      roomy = 1;
      vertical(0, true);
      this.pose(0);
    },

    // toward the player (feet at target): a new route every REPATH s, along it at SPEED; still while stunned
    chase(dt, target) {
      if (gone) return;
      if (stunned > 0) {
        stunned = Math.max(0, stunned - dt);
        return;
      }
      if ((repathIn -= dt) <= 0) {
        repathIn = REPATH;
        const t = place(target);
        const here = on(pos);
        if (t && here.length) {
          const s = search(pos, here, t.at, t.rs);
          if (s) route = s.path;
        }
      }
      // what it may do: keep its box where it fits (should it be in a wall, get no further in; stuck, anything)
      const y = pos.y;
      const was = ghost > 0 || fits(pos.x, pos.z, y, facing) ? 0 : misses(pos.x, pos.z, y, facing);
      const ok = ghost > 0 ? () => true
        : was === 0 ? (x, z, yaw) => fits(x, z, y, yaw) : (x, z, yaw) => misses(x, z, y, yaw) <= was;
      ghost = Math.max(0, ghost - dt);

      // its route: past the points it's at; a corner cut where its whole reach fits along the way
      while (route.length > 1 && passed(route[0])) route.shift();
      if ((cutIn -= dt) <= 0 && route.length > 1) {
        cutIn = CUT_EVERY;
        if (clearTo(pos, route[1].p)) route.shift();
      }

      // the way it faces: you when you're near (and on its storey), else the way it's going; or a way that fits
      let want = facing;
      if (Math.hypot(target.x - pos.x, target.z - pos.z) < LOOK_AT && Math.abs(target.y - pos.y) < 1.5) {
        want = Math.atan2(target.x - pos.x, target.z - pos.z);
      } else if (route.length) want = Math.atan2(route[0].p.x - pos.x, route[0].p.z - pos.z);
      const c = choose(want);
      if (c.forced) stats.forced++;
      const diff = wrap(c.yaw - facing);
      let turned = Math.abs(diff) < 0.05;
      if (Math.abs(diff) > 1e-6) {
        const turn = clamp(diff, -(c.forced ? TURN_FIT : TURN) * dt, (c.forced ? TURN_FIT : TURN) * dt);
        for (const f of [1, 0.5, 0.25]) {
          const yaw = facing + turn * f;
          const x = pos.x + midX(facing) - midX(yaw);
          const z = pos.z + midZ(facing) - midZ(yaw);
          if (ok(x, z, yaw)) { pos.x = x; pos.z = z; } else if (!nudge(x, z, yaw, ok)) continue;
          facing = wrap(yaw);
          turned = true;
          break;
        }
      }
      // (it has to turn and can't: too near a wall; it backs off a little, away from where it's going, for room)
      blocked = turned || !c.forced ? 0 : blocked + dt;
      let step = SPEED * dt;
      if (blocked > BACK_OFF && route.length) {
        const w = route[0].p;
        const d = Math.hypot(w.x - pos.x, w.z - pos.z);
        if (d > 1e-4) {
          const ux = (pos.x - w.x) / d;
          const uz = (pos.z - w.z) / d;
          away.p.set(pos.x + ux * 10, pos.y, pos.z + uz * 10);
          slide(ux, uz, step * 0.5, away, ok);
        }
        if (blocked > BACK_OFF + 0.5) blocked = 0;
        step = 0;
      }

      // along its route, sliding along a wall where it's blocked
      for (let guard = 0; guard < 4 && step > 1e-5 && route.length; guard++) {
        const w = route[0];
        if (route.length > 1 && passed(w)) { route.shift(); continue; }
        aim.p.set(w.p.x - midX(facing), w.p.y, w.p.z - midZ(facing));
        const dx = aim.p.x - pos.x;
        const dz = aim.p.z - pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 1e-4) { route.shift(); continue; }
        if (d <= step && ok(aim.p.x, aim.p.z, facing)) {
          pos.x = aim.p.x;
          pos.z = aim.p.z;
          step -= d;
          route.shift();
          continue;
        }
        step -= slide(dx / d, dz / d, Math.min(step, d), aim, ok);
        break;
      }
      settle();

      // stuck (it shouldn't be): no nearer its next point for a while, and not at you
      if (route.length) {
        const w = route[0].p;
        const d = Math.hypot(w.x - pos.x, w.z - pos.z);
        if (Math.hypot(w.x - lastW.x, w.z - lastW.z) > 0.05 || d < bestD - 0.05 || (route.length === 1 && d < 1.2)) {
          lastW.copy(w);
          bestD = d;
          stuck = 0;
        } else stuck += dt;
        if (stuck > 1.5) {
          ghost = 0.6;
          stuck = 0;
          bestD = Infinity;
          stats.ghosts++;
          stats.where = { at: pos.toArray(), facing, to: w.toArray(), route: route.length };
        }
      } else { stuck = 0; bestD = Infinity; }

      vertical(dt, false);
      roomy = clamp(roomy + ((!c.forced && fits(pos.x, pos.z, pos.y, facing, FOOT_WIDE) ? 1 : 0) - roomy) * Math.min(1, dt * 3), 0, 1);
    },

    // the model where it is, bobbing and swaying, its glow in front of its face; stunned, sagging back and down,
    // shaking, the glow stuttering
    pose(t) {
      if (gone) return;
      face.set(Math.sin(facing), 0, Math.cos(facing));
      right.set(face.z, 0, -face.x);
      model.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, face));
      model.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1),
        Math.sin(t * 0.6) * 0.015 * roomy));
      // the sag: in over 0.15 s, out over the last 0.6
      const sag = stunned > 0 ? Math.min(1, (STUN - stunned) / 0.15) * Math.min(1, stunned / 0.6) : 0;
      if (sag > 0) {
        model.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0),
          (-tilt + Math.sin(t * 29) * 0.035 * Math.min(1, tilt / 0.38)) * sag));
        model.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(t * 17) * 0.05 * sag));
      }
      glow.intensity = sag > 0 ? (Math.random() < 0.35 ? GLOW * 0.8 : GLOW * 0.05) : GLOW;
      let drop = Math.min(0.28 * sag, Math.max(0, baseY + bottom * squeeze - floorY - 0.01));
      // (over a stretcher, the back of its box, sagging back, stays VCLEAR over it: up if it has to, if there's room)
      if (sag > 0 && obY > -Infinity) {
        const dip = -box.min.z * squeeze * Math.sin((tilt + 0.035) * sag) + 0.01;
        drop = Math.max(-headRoom, Math.min(drop, baseY + bottom * squeeze - dip - obY - VCLEAR));
      }
      model.position.set(pos.x, baseY - drop + Math.sin(t * 0.9) * bobRoom * (1 - sag), pos.z);
      model.scale.setScalar(scale * squeeze);
      center.copy(model.position).add(new THREE.Vector3(0, 1.0, 0));
      // the glow in front of its face, nearer where a wall is (a light shines through walls)
      let g = 0.9;
      while (g > 0.35 && !inU(pos.x + face.x * g, pos.z + face.z * g, pos.y)) g -= 0.2;
      glow.position.copy(model.position).add(new THREE.Vector3(0, 1.1, 0)).addScaledVector(face, g);
    },
  };
  pager.spawn(start);
  return pager;
}
