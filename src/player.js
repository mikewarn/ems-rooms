// First person: a 1.8 m capsule against the set's BVH (three-mesh-bvh's character controller, in substeps), the
// Unreal player's numbers (5.2 m/s jog, eyes 1.70 m up, FOV 95), Shift to walk, Space to jump (or the touch stick: a
// little push walks, a full one runs); swims in the deep pools (eyes ~15 cm over the water, 2.6 m/s), wades the flooded
// ones; pushes the swinging doors open, rattles the locked ones' handles.
import * as THREE from 'three';

const RADIUS = 0.35;
const HEIGHT = 1.8;
const EYE = 1.7;
const RUN = 5.2;
const WALK = 1.9;
const SWIM = 2.6;
const GRAVITY = -20;
// m/s up: a 0.96 m jump (user 2026-12-10: the stretchers, stretchers.js, to jump over: their middle is 0.71 m high,
// their ends 0.93; it was 5.2, 0.68 m); the capsule's top 2.76 m up at its height, under the 2.8 m ceilings
const JUMP = 6.2;
const SUBSTEPS = 5;
const JUMP_HOLD = 0.2;      // s a jump() waits for the ground (a tap just before landing still jumps)

const DOOR_STOP = THREE.MathUtils.degToRad(88);
const STICK_DEAD = 0.12;    // the touch stick: ignored under this, walks under STICK_RUN, runs over it
const STICK_RUN = 0.6;
const LOCK_REACH = 0.55;    // m from a locked door's face to the player's middle (the capsule's front 20 cm off it)
const RATTLE_EVERY = 1.2;   // s

export class Player {
  constructor(camera, world, dom) {
    this.camera = camera;
    this.world = world;
    this.pos = new THREE.Vector3();      // the feet
    this.vel = new THREE.Vector3();
    this.respawn();
    this.onGround = false;
    this.swimming = false;
    this.wading = false;
    this.moving = 0;          // 0 still, 1 walking, 2 running
    this.keys = {};
    this.stick = { x: 0, y: 0 };   // the touch stick: x right, y forward, length 0..1
    this.stride = 0;
    this.onStep = null;       // footstep callback (kind)
    this.onLand = null;
    this.onLocked = null;     // walked into a locked door (its kind)
    this.rattleIn = 0;
    this.bob = 0;
    this.jumpFor = 0;         // s a jump() still waits for the ground (touch.js: a tap)
    // Shift (walk) is read from every key and mouse event's own shiftKey, not from its key's down / up: a Shift
    // released while the browser isn't listening (user 2026-12-10, "isn't running at full speed": Cmd+Shift+4 for a
    // screenshot takes the keys away) left the player walking. Held keys are let go when the window loses focus,
    // and when Cmd comes up (a Mac sends no keyup for keys released while Cmd is down)
    this.shift = false;
    const release = () => {
      for (const c in this.keys) this.keys[c] = false;
      this.shift = false;
    };
    addEventListener('keydown', (e) => { this.keys[e.code] = true; this.shift = e.shiftKey; });
    addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      this.shift = e.shiftKey;
      if (e.key === 'Meta') release();
    });
    addEventListener('blur', release);
    document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
    dom.addEventListener('mousemove', (e) => {
      this.shift = e.shiftKey;
      if (document.pointerLockElement !== dom) return;
      this.turn(e.movementX * 0.0022, e.movementY * 0.0022);
    });
    this.seg = new THREE.Line3(new THREE.Vector3(0, RADIUS, 0), new THREE.Vector3(0, HEIGHT - RADIUS, 0));
    this._s = new THREE.Line3();
    this._box = new THREE.Box3();
    this._tp = new THREE.Vector3();
    this._cp = new THREE.Vector3();
    this._v = new THREE.Vector3();
  }

  // a jump as soon as there's ground under you (within JUMP_HOLD): a phone's tap anywhere (touch.js)
  jump() {
    this.jumpFor = JUMP_HOLD;
  }

  turn(yaw, pitch) {
    this.yaw -= yaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch - pitch, -1.45, 1.4);
  }

  water() {
    const p = this.pos;
    for (const w of this.world.pools) {
      if (p.x > w.x0 && p.x < w.x1 && p.z > w.z0 && p.z < w.z1 && p.y < w.water) return w;
    }
    return null;
  }

  update(dt) {
    const k = this.keys;
    let fwd = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0);
    let side = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
    let walk = this.shift;
    const push = Math.hypot(this.stick.x, this.stick.y);
    if (push > STICK_DEAD) {
      fwd = this.stick.y;
      side = this.stick.x;
      walk = push < STICK_RUN;
    }
    const w = this.water();
    this.swimming = !!(w && w.deep && this.pos.y < w.water - 1.2);
    this.wading = !!(w && !this.swimming);
    let speed = this.swimming ? SWIM : (walk ? WALK : RUN);
    if (this.wading) speed *= 0.55;
    const dir = new THREE.Vector3(side, 0, -fwd);
    if (dir.lengthSq() > 0) dir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).multiplyScalar(speed);
    const moving = dir.lengthSq() > 0;
    this.moving = !moving ? 0 : speed > WALK + 0.1 ? 2 : 1;

    // vertical: gravity, a jump, or in deep water buoyancy toward floating with the eyes 15 cm out
    if (this.swimming) {
      const target = w.water - (EYE - 0.15);
      this.vel.y += ((target - this.pos.y) * 6 - this.vel.y * 2.5) * dt;
    } else {
      if (this.onGround && (k.Space || this.jumpFor > 0)) {
        this.vel.y = JUMP;
        this.onGround = false;
        this.jumpFor = 0;
      }
      this.jumpFor = Math.max(0, this.jumpFor - dt);
      this.vel.y += GRAVITY * dt;
    }
    // horizontal: snappy on the ground, sluggish in the air and in the water
    const grip = this.onGround ? 14 : this.swimming ? 3 : 2;
    this.vel.x += (dir.x - this.vel.x) * Math.min(1, grip * dt);
    this.vel.z += (dir.z - this.vel.z) * Math.min(1, grip * dt);

    const wasGround = this.onGround;
    const fall = this.vel.y;
    const h = dt / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) this.step(h);
    this.pushDoors();
    this.tryLocked(dt);
    if (!wasGround && this.onGround && fall < -4) this.onLand?.();

    // footsteps every stride on the ground (2.2 m a cycle at a run: 6 steps a jog loop in the Unreal clips)
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if ((this.onGround || this.wading) && hs > 0.5) {
      this.stride += hs * dt;
      const len = this.moving === 2 ? 1.25 : 0.72;
      if (this.stride > len) { this.stride = 0; this.onStep?.(this.moving === 2 ? 'run' : 'walk', this.wading); }
      this.bob += hs * dt * Math.PI / len;
    } else this.stride = Math.min(this.stride, 0.6);

    if (this.pos.y < -30) this.respawn();
    const bobY = this.onGround ? Math.abs(Math.sin(this.bob)) * (this.moving === 2 ? 0.045 : 0.02) : 0;
    this.camera.position.set(this.pos.x, this.pos.y + EYE - bobY, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bob) * (this.moving === 2 ? 0.004 : 0.0015), 'YXZ');
  }

  // back at the start, looking the start's way
  respawn() {
    const { pos, look } = this.world.start;
    this.pos.copy(pos).setY(0);
    this.vel.set(0, 0, 0);
    this.yaw = Math.atan2(pos.x - look.x, pos.z - look.z);
    this.pitch = 0;
    this.moving = 0;
  }

  // the set, then this run's walls (the break room, the closed doorways)
  step(dt) {
    this.pos.addScaledVector(this.vel, dt);
    const s = this._s.copy(this.seg);
    s.start.add(this.pos);
    s.end.add(this.pos);
    const box = this._box.makeEmpty().expandByPoint(s.start).expandByPoint(s.end);
    box.min.addScalar(-RADIUS);
    box.max.addScalar(RADIUS);
    const tp = this._tp;
    const cp = this._cp;
    const cast = {
      intersectsBounds: (b) => b.intersectsBox(box),
      intersectsTriangle: (tri) => {
        const dist = tri.closestPointToSegment(s, tp, cp);
        if (dist < RADIUS) {
          const n = cp.sub(tp).normalize();
          const depth = RADIUS - dist;
          s.start.addScaledVector(n, depth);
          s.end.addScaledVector(n, depth);
        }
      },
    };
    this.world.collider.geometry.boundsTree.shapecast(cast);
    this.world.runCollider?.geometry.boundsTree?.shapecast(cast);
    // what moves (the dancers): upright cylinders the capsule's pushed out of, sideways
    for (const b of this.world.bodies || []) {
      const dx = s.start.x - b.p.x;
      const dz = s.start.z - b.p.z;
      const min = RADIUS + b.r;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || s.end.y < b.p.y || s.start.y > b.p.y + (b.h ?? 1.8)) continue;
      const d = Math.sqrt(d2);
      const [nx, nz] = d > 1e-4 ? [dx / d, dz / d] : [1, 0];
      s.start.x += nx * (min - d);
      s.start.z += nz * (min - d);
      s.end.x += nx * (min - d);
      s.end.z += nz * (min - d);
    }
    const delta = this._v.copy(s.start).sub(this.seg.start).sub(this.pos);
    this.onGround = delta.y > Math.abs(dt * this.vel.y * 0.25);
    const off = Math.max(0, delta.length() - 1e-5);
    delta.normalize().multiplyScalar(off);
    this.pos.add(delta);
    if (this.onGround) this.vel.y = Math.max(0, this.vel.y);
    else if (off > 0) {
      delta.normalize();
      this.vel.addScaledVector(delta, -delta.dot(this.vel));
    }
  }

  // each door: the leaf swings out of the player's way (both ways, to its 88 deg stop), the closer brings it back;
  // at the stop the leaf blocks like a wall
  pushDoors() {
    for (const d of this.world.doors) {
      const dx = this.pos.x - d.hinge.x;
      const dz = this.pos.z - d.hinge.z;
      const rho = Math.hypot(dx, dz);
      if (rho < d.width + RADIUS && Math.abs(this.pos.y - d.hinge.y) < 1.5) {
        const phi = Math.atan2(-dz, dx) - d.shut;           // the player's bearing from the hinge, from shut
        const leaf = d.angle;
        const half = Math.asin(Math.min(1, (RADIUS + 0.04) / Math.max(rho, 1e-3)));
        const diff = wrap(phi - leaf);
        if (Math.abs(diff) < half) {
          const want = diff > 0 ? phi - half : phi + half; // the side of the player the leaf is on
          const stop = d.locked ? 0 : DOOR_STOP;            // a locked one (the break room's, unchecked) doesn't give
          const clamped = THREE.MathUtils.clamp(wrap(want), -stop, stop);
          d.vel = 0;
          d.angle = clamped;
          if (clamped !== wrap(want)) {                      // at its stop: push the player off the leaf instead
            const a = d.shut + d.angle + (diff > 0 ? half : -half);
            this.pos.x = d.hinge.x + Math.cos(a) * rho;
            this.pos.z = d.hinge.z - Math.sin(a) * rho;
          }
        }
      }
    }
  }

  // walking into a locked door (close to its face, within its width, moving toward it) rattles its handle, again every
  // RATTLE_EVERY s while you keep at it
  tryLocked(dt) {
    this.rattleIn = Math.max(0, this.rattleIn - dt);
    if (this.rattleIn > 0) return;
    for (const d of this.world.locked) {
      const dx = this.pos.x - d.at.x;
      const dz = this.pos.z - d.at.z;
      const out = dx * d.n.x + dz * d.n.z;
      if (out < -0.1 || out > LOCK_REACH || Math.abs(dz * d.n.x - dx * d.n.z) > d.half) continue;
      if (Math.abs(this.pos.y - d.at.y) > 1 || this.vel.x * d.n.x + this.vel.z * d.n.z > -0.5) continue;
      this.rattleIn = RATTLE_EVERY;
      this.onLocked?.(d.kind);
      return;
    }
  }
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// the doors' closers (strength 6, damping 3 in Unreal: open fully, shut again in ~7 s); an unlocked break room's door is
// held open instead (openTo, world.unlockBreakDoor)
export function updateDoors(doors, dt) {
  for (const d of doors) {
    d.vel += (-(d.angle - (d.openTo || 0)) * 1.2 - d.vel * 2.2) * dt;
    d.angle = THREE.MathUtils.clamp(d.angle + d.vel * dt, -DOOR_STOP, DOOR_STOP);
    d.g.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.angle).multiply(d.base);
  }
}
