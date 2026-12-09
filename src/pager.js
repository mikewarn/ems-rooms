// The pager hunts you (user, 2026-12-08: "the pager should be chasing the player, but the player can move at a speed
// that's 1.5 times faster"; "spawn in a random location and start making its way to the player when the game
// begins"). Each run it appears somewhere at random, a long way off and out of sight, and follows the hallways to you
// at your run's speed / 1.5: running outpaces it, walking (1.9 m/s) and swimming (2.6) don't. It takes the stairs
// between the storeys and goes through doors and anything else solid in its way (it has no collision), but it keeps
// to the hallways.
//
// Its map: layout.json's nav_cm (make_level.py's nav_rects()), the walkable floor as rectangles (Unreal's frame, cm:
// x0, x1, y0, y1, the floor's height at x0 and at x1; the stairs' flights are ramps along x). Two rectangles that touch
// or overlap at the same height are joined by a portal (the middle of where they meet). A rectangle is convex, so the
// straight line between two points in one stays in the hallway: the route is portal to portal (Dijkstra), from the
// rectangles the pager is in to the ones you're in, then straight at you.
//
// A REFUSAL clipboard thrown into it (refusals.js, user 2026-12-09) stuns it for STUN s: it stops, sags back and
// down, shakes, its glow stutters, and it can't catch you. When you reach the break room it explodes (effects.js).
import * as THREE from 'three';

export const SPEED = 5.2 / 1.5;   // m/s (player.js's RUN / 1.5)
const REPATH = 0.35;              // s between routes
const SPAWN_PATH = [35, 110];     // m along the hallways from the player's start: where it may appear
const SPAWN_SEEN = 18;            // m: and never closer than this in a straight line
const TURN = 2.5;                 // rad/s it turns toward where it's looking
const LOOK_AT = 9;                // m: nearer than this it faces you, else the way it's going
const CONTACT = 0.6;              // m: rectangles meeting along less than this (a corner) aren't joined
const STOREY = 2.5;               // m between a point's feet and a rectangle's floor for it to be on it
const TOUCH = 0.7;                // m from its axis to yours: touching it
export const STUN = 4;            // s a REFUSAL keeps it still
const GLOW = 1.2;                 // its glow light's intensity, as world.js makes it

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = THREE.MathUtils.clamp;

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
  return { rects, portals, floorAt };
}

export function makePager({ layout, model, glow, box, start }) {
  const nav = buildNav(layout.nav_cm || []);
  const { rects, portals, floorAt } = nav;
  const hover = layout.pager.hover_cm / 100;
  const bottom = box.min.y;         // the model's extent from its origin (at its hover height)
  const top = box.max.y;
  model.traverse((o) => { if (o.isMesh) o.castShadow = false; });   // it moves; the shadow maps are rendered once
  const up = new THREE.Vector3(0, 1, 0);

  // where it is: its floor point (feet), the rectangle it's on, which way it faces (an angle: face (sin, 0, cos))
  const pos = new THREE.Vector3();
  let rect = null;
  let facing = 0;
  let route = [];               // the points ahead: portals' middles, then the target
  let repathIn = 0;
  let stunned = 0;              // s of stun left
  let gone = false;             // blown up (the run's won)
  const center = new THREE.Vector3();
  const face = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const right = new THREE.Vector3();

  // the rectangles a point (feet at p) is on; or, off the map (in a doorway, the break room, a pool), the nearest on
  // its storey and the point pulled into it
  const on = (p) => rects.filter((r) => p.x >= r.x0 - 1e-3 && p.x <= r.x1 + 1e-3 && p.z >= r.z0 - 1e-3 &&
    p.z <= r.z1 + 1e-3 && Math.abs(floorAt(r, p.x) - p.y) < STOREY);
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

  // the shortest way from `from` (on rectangles fromRs) to `to` (on toRs): the points to pass, `to` last; its length
  const dist = new Float64Array(portals.length);
  const prev = new Int32Array(portals.length);
  function search(from, fromRs, to, toRs) {
    if (fromRs.some((r) => toRs.includes(r))) return { path: [to.clone()], length: from.distanceTo(to) };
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
    const path = [to.clone()];
    for (let k = end; k >= 0; k = prev[k]) path.unshift(portals[k].pos.clone());
    return { path, length: best };
  }

  const pager = {
    obj: model,
    pos,
    center,                     // its middle (the sound comes from here; audio.js reads it every frame)
    nav,
    get stunned() { return stunned; },
    get gone() { return gone; },
    glow,
    // the player's feet at p: inside its height, within TOUCH of its axis (you'd walk into it: it has no collision).
    // Not while it's stunned or gone
    touches: (p, height = 1.8) => {
      if (stunned > 0 || gone) return false;
      const base = pos.y + hover;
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

    // a REFUSAL hit it: it stops for secs (again from the start if it was already stunned)
    stun(secs = STUN) {
      stunned = secs;
      route = [];
      repathIn = 0;
    },

    // blown up: gone until the next run's spawn
    explode() {
      gone = true;
      stunned = 0;
      model.visible = false;
    },

    // a new run: somewhere at random (by floor area), SPAWN_PATH m along the hallways from the player's start (feet)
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
      let pick = null;
      let fallback = null;
      for (let tries = 0; tries < 60 && !pick; tries++) {
        let u = Math.random() * sum;
        let r = pool[0];
        for (let i = 0; i < pool.length; i++) { u -= area[i]; if (u <= 0) { r = pool[i]; break; } }
        const p = new THREE.Vector3(lerp(r.x0 + 0.6, r.x1 - 0.6, Math.random()), r.ya, lerp(r.z0 + 0.6, r.z1 - 0.6, Math.random()));
        if (p.distanceTo(from) < SPAWN_SEEN || !pf) continue;
        const s = search(p, on(p), pf.at, pf.rs);
        if (!s || s.length < SPAWN_PATH[0]) continue;
        if (s.length <= SPAWN_PATH[1]) pick = p;
        else fallback ||= p;
      }
      pos.copy(pick || fallback || from.clone().add(new THREE.Vector3(30, 0, 0)));
      rect = on(pos)[0] || null;
      facing = Math.atan2(from.x - pos.x, from.z - pos.z);
      route = [];
      repathIn = 0;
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
      let step = SPEED * dt;
      while (step > 0 && route.length) {
        // cut the corner when one rectangle holds both where it is and the point after next
        if (route.length > 1) {
          const n = route[1];
          if (on(pos).some((r) => n.x >= r.x0 && n.x <= r.x1 && n.z >= r.z0 && n.z <= r.z1)) { route.shift(); continue; }
        }
        const w = route[0];
        const dx = w.x - pos.x;
        const dz = w.z - pos.z;
        const d = Math.hypot(dx, dz);
        if (d <= step) {
          pos.x = w.x;
          pos.z = w.z;
          step -= d;
          route.shift();
        } else {
          pos.x += (dx / d) * step;
          pos.z += (dz / d) * step;
          step = 0;
        }
      }
      // its floor: the rectangle under it nearest its last height (a ramp on the stairs)
      const here = on(pos);
      if (here.length) {
        rect = here.reduce((a, b) => (Math.abs(floorAt(a, pos.x) - pos.y) <= Math.abs(floorAt(b, pos.x) - pos.y) ? a : b));
        pos.y = floorAt(rect, pos.x);
      }
      // it faces you when you're near (and on its storey), else the way it's going
      let want = facing;
      if (Math.hypot(target.x - pos.x, target.z - pos.z) < LOOK_AT && Math.abs(target.y - pos.y) < 1.5) {
        want = Math.atan2(target.x - pos.x, target.z - pos.z);
      } else if (route.length) want = Math.atan2(route[0].x - pos.x, route[0].z - pos.z);
      const diff = Math.atan2(Math.sin(want - facing), Math.cos(want - facing));
      facing += clamp(diff, -TURN * dt, TURN * dt);
    },

    // the model where it is, bobbing and swaying, its glow in front of its face; stunned, sagging back and down,
    // shaking, the glow stuttering
    pose(t) {
      if (gone) return;
      face.set(Math.sin(facing), 0, Math.cos(facing));
      right.set(face.z, 0, -face.x);
      model.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, face));
      model.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(t * 0.6) * 0.015));
      // the sag: in over 0.15 s, out over the last 0.6
      const sag = stunned > 0 ? Math.min(1, (STUN - stunned) / 0.15) * Math.min(1, stunned / 0.6) : 0;
      if (sag > 0) {
        model.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0),
          -0.38 * sag + Math.sin(t * 29) * 0.035 * sag));
        model.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(t * 17) * 0.05 * sag));
      }
      glow.intensity = sag > 0 ? (Math.random() < 0.35 ? GLOW * 0.8 : GLOW * 0.05) : GLOW;
      model.position.set(pos.x, pos.y + hover - 0.28 * sag + Math.sin(t * 0.9) * 0.05, pos.z);
      center.copy(model.position).add(new THREE.Vector3(0, 1.0, 0));
      glow.position.copy(model.position).add(new THREE.Vector3(0, 1.1, 0)).addScaledVector(face, 0.9);
    },
  };
  pager.spawn(start);
  return pager;
}
