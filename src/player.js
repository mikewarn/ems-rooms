// First person: a 1.8 m capsule against the set's BVH (three-mesh-bvh's character controller, in substeps), the
// Unreal player's numbers (5.2 m/s jog, eyes 1.70 m up, FOV 95), Shift to walk, Space to jump; swims in the deep
// pools (eyes ~15 cm over the water, 2.6 m/s), wades the flooded ones; pushes the exit doors open.
import * as THREE from 'three';

const RADIUS = 0.35;
const HEIGHT = 1.8;
const EYE = 1.7;
const RUN = 5.2;
const WALK = 1.9;
const SWIM = 2.6;
const GRAVITY = -20;
const JUMP = 5.2;
const SUBSTEPS = 5;

const DOOR_STOP = THREE.MathUtils.degToRad(88);

export class Player {
  constructor(camera, world, dom) {
    this.camera = camera;
    this.world = world;
    this.pos = world.start.pos.clone().setY(0);           // the feet
    const d = world.start.look.clone().sub(world.start.pos);
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = 0;
    this.vel = new THREE.Vector3();
    this.onGround = false;
    this.swimming = false;
    this.wading = false;
    this.moving = 0;          // 0 still, 1 walking, 2 running
    this.keys = {};
    this.stride = 0;
    this.onStep = null;       // footstep callback (kind)
    this.onLand = null;
    this.bob = 0;
    addEventListener('keydown', (e) => { this.keys[e.code] = true; });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; });
    dom.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== dom) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * 0.0022, -1.45, 1.4);
    });
    this.seg = new THREE.Line3(new THREE.Vector3(0, RADIUS, 0), new THREE.Vector3(0, HEIGHT - RADIUS, 0));
    this._s = new THREE.Line3();
    this._box = new THREE.Box3();
    this._tp = new THREE.Vector3();
    this._cp = new THREE.Vector3();
    this._v = new THREE.Vector3();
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
    const fwd = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0);
    const side = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
    const w = this.water();
    this.swimming = !!(w && w.deep && this.pos.y < w.water - 1.2);
    this.wading = !!(w && !this.swimming);
    let speed = this.swimming ? SWIM : (k.ShiftLeft || k.ShiftRight ? WALK : RUN);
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
      if (this.onGround && k.Space) { this.vel.y = JUMP; this.onGround = false; }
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

  respawn() {
    this.pos.copy(this.world.start.pos).setY(0);
    this.vel.set(0, 0, 0);
  }

  step(dt) {
    const { collider } = this.world;
    this.pos.addScaledVector(this.vel, dt);
    const s = this._s.copy(this.seg);
    s.start.add(this.pos);
    s.end.add(this.pos);
    const box = this._box.makeEmpty().expandByPoint(s.start).expandByPoint(s.end);
    box.min.addScalar(-RADIUS);
    box.max.addScalar(RADIUS);
    const tp = this._tp;
    const cp = this._cp;
    collider.geometry.boundsTree.shapecast({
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
    });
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
          const clamped = THREE.MathUtils.clamp(wrap(want), -DOOR_STOP, DOOR_STOP);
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
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// the doors' closers (strength 6, damping 3 in Unreal: open fully, shut again in ~7 s)
export function updateDoors(doors, dt) {
  for (const d of doors) {
    d.vel += (-d.angle * 1.2 - d.vel * 2.2) * dt;
    d.angle = THREE.MathUtils.clamp(d.angle + d.vel * dt, -DOOR_STOP, DOOR_STOP);
    d.g.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.angle).multiply(d.base);
  }
}
