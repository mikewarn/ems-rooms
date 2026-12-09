// The pager blowing up (user, 2026-12-09: "if the player finds the break room and enters it, the pager explodes"),
// and the sparks when a REFUSAL hits it. A fireball swelling and fading (soft sprites, added up), embers flung out,
// shards of its black housing bouncing on the floor, smoke rolling up, and a flash: its own glow light, borrowed (a
// new light would recompile every material and stall the frame).
import * as THREE from 'three';

const SHARDS = 40;
const EMBERS = 80;
const PUFFS = 9;
const FIRES = 7;
const FLASH = 3000;             // cd at its peak (a lit dome is ~140)
const HOT = new THREE.Color(60, 24, 5);         // glowing, before the exposure (0.02)

const rnd = (a, b) => a + Math.random() * (b - a);
const dirAt = (v) => v.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize();

// a soft, lumpy blob: a fireball's or a smoke puff's sprite
function blob() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const spot = (x, y, r, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`);
    gr.addColorStop(0.5, `rgba(255,255,255,${a * 0.45})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  };
  spot(64, 64, 62, 0.9);
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = rnd(8, 26);
    spot(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, rnd(18, 34), 0.35);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Effects {
  constructor(scene) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.shards = new THREE.InstancedMesh(box, new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.45 }), SHARDS);
    this.embers = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: HOT }), EMBERS);
    for (const m of [this.shards, this.embers]) {
      m.frustumCulled = false;
      m.count = 0;
      m.castShadow = m.receiveShadow = false;
      scene.add(m);
    }
    const tex = blob();
    const sprite = (color, blending) => {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity: 0, blending,
        depthWrite: false }));
      m.visible = false;
      scene.add(m);
      return { m, vel: new THREE.Vector3(), age: 0, life: 0, r0: 0, r1: 0, alpha: 1 };
    };
    // the fireball: white-yellow in the middle, orange to red outside
    this.fires = Array.from({ length: FIRES }, (_, i) => sprite(
      new THREE.Color(70, 34, 9).lerp(new THREE.Color(45, 12, 2), i / (FIRES - 1)), THREE.AdditiveBlending));
    this.puffs = Array.from({ length: PUFFS }, () => sprite(new THREE.Color(0x1d1b19), THREE.NormalBlending));
    this.shard = [];
    this.ember = [];
    this.light = null;
    this.flashT = -1;
    this.floorY = 0;
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.s = new THREE.Vector3();
    this.v = new THREE.Vector3();
  }

  embersAt(at, n, speed, life, push) {
    for (let i = 0; i < n && this.ember.length < EMBERS; i++) {
      const vel = dirAt(this.v).multiplyScalar(rnd(speed * 0.35, speed)).clone();
      vel.y += speed * 0.25;
      if (push) vel.addScaledVector(push, speed * 0.4);
      this.ember.push({ pos: at.clone(), vel, age: 0, life: rnd(life * 0.5, life), size: rnd(0.012, 0.03) });
    }
  }

  // a REFUSAL hit it: a spray of sparks, back the way it came (floorY: the floor under it)
  sparks(at, dir, floorY) {
    if (this.flashT < 0) this.floorY = floorY;
    this.embersAt(at, 22, 5, 0.6, dir.clone().negate());
  }

  // it blows up: centre its middle, floorY the floor under it, light its glow
  explode(centre, floorY, light) {
    this.floorY = floorY;
    this.light = light;
    this.flashT = 0;
    light.color.set(0xffa04a);
    light.distance = 30;
    this.fires.forEach((p, i) => {
      p.m.position.copy(centre).add(this.v.set(rnd(-0.35, 0.35), rnd(-0.6, 0.6), rnd(-0.35, 0.35)).multiplyScalar(i ? 1 : 0));
      p.vel.set(rnd(-0.8, 0.8), rnd(0.2, 1.4), rnd(-0.8, 0.8));
      p.age = i ? -rnd(0, 0.12) : 0;
      p.life = rnd(0.55, 0.95);
      p.r0 = 0.5;
      p.r1 = i ? rnd(1.6, 2.6) : 3.2;
      p.alpha = 1;
      p.m.material.rotation = rnd(0, 6.3);
      p.m.visible = false;
    });
    this.embersAt(centre, 60, 13, 1.8);
    this.shard.length = 0;
    for (let i = 0; i < SHARDS; i++) {
      const pos = centre.clone().add(this.v.set(rnd(-0.5, 0.5), rnd(-0.9, 0.9), rnd(-0.25, 0.25)));
      const vel = pos.clone().sub(centre).normalize().multiplyScalar(rnd(3, 10));
      vel.y += rnd(1.5, 6);
      const s = rnd(0.04, 0.24);
      this.shard.push({ pos, vel, size: new THREE.Vector3(s, s * rnd(0.4, 0.8), s * rnd(0.08, 0.18)),
        q: new THREE.Quaternion().setFromAxisAngle(dirAt(new THREE.Vector3()), rnd(0, 6)),
        axis: dirAt(new THREE.Vector3()), turn: rnd(4, 14), age: 0 });
    }
    for (const p of this.puffs) {
      p.m.position.copy(centre).add(this.v.set(rnd(-0.5, 0.5), rnd(-0.6, 0.4), rnd(-0.5, 0.5)));
      p.vel.set(rnd(-0.3, 0.3), rnd(0.2, 0.6), rnd(-0.3, 0.3));
      p.age = -rnd(0.1, 0.35);
      p.life = rnd(3, 4.5);
      p.r0 = rnd(0.6, 1.0);
      p.r1 = rnd(2.2, 3.2);
      p.alpha = 0.6;
      p.m.material.rotation = rnd(0, 6.3);
      p.m.visible = false;
    }
  }

  // a new run: nothing left of it
  clear() {
    this.shard.length = this.ember.length = 0;
    this.shards.count = this.embers.count = 0;
    this.flashT = -1;
    for (const p of [...this.fires, ...this.puffs]) { p.m.visible = false; p.life = 0; }
  }

  update(dt) {
    const { m, q, s } = this;
    // the flash: up at once, down over a second, flickering
    if (this.flashT >= 0) {
      this.flashT += dt;
      const k = Math.max(0, 1 - this.flashT / 1.1);
      this.light.intensity = FLASH * k * k * (0.75 + Math.random() * 0.25);
      if (k <= 0) this.flashT = -1;
    }
    // embers: thrown, dragged, falling, dimming as they shrink
    this.ember = this.ember.filter((e) => (e.age += dt) < e.life);
    this.ember.forEach((e, i) => {
      e.vel.multiplyScalar(Math.exp(-1.6 * dt));
      e.vel.y -= 6 * dt;
      e.pos.addScaledVector(e.vel, dt);
      if (e.pos.y < this.floorY + 0.01) { e.pos.y = this.floorY + 0.01; e.vel.y *= -0.3; }
      m.compose(e.pos, q.identity(), s.setScalar(e.size * (1 - e.age / e.life)));
      this.embers.setMatrixAt(i, m);
    });
    this.embers.count = this.ember.length;
    this.embers.instanceMatrix.needsUpdate = true;
    // shards: falling, bouncing, sliding to a stop; gone after 8 s
    this.shard = this.shard.filter((p) => (p.age += dt) < 8);
    this.shard.forEach((p, i) => {
      p.vel.y -= 9.8 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const rest = this.floorY + p.size.z / 2;
      if (p.pos.y < rest) {
        p.pos.y = rest;
        p.vel.y = Math.abs(p.vel.y) > 0.6 ? -p.vel.y * 0.35 : 0;
        p.vel.x *= 0.7;
        p.vel.z *= 0.7;
        p.turn *= 0.6;
        if (p.vel.y === 0) p.q.slerp(q.setFromAxisAngle(this.v.set(1, 0, 0), -Math.PI / 2), 0.3);
      }
      if (p.turn > 0.05) p.q.multiply(q.setFromAxisAngle(p.axis, p.turn * dt));
      m.compose(p.pos, p.q, s.copy(p.size).multiplyScalar(p.age > 7 ? 8 - p.age : 1));
      this.shards.setMatrixAt(i, m);
    });
    this.shards.count = this.shard.length;
    this.shards.instanceMatrix.needsUpdate = true;
    // the fireball swelling fast and burning out in under a second; the smoke rolling up and out, thinning away
    for (const p of [...this.fires, ...this.puffs]) {
      if (p.life <= 0) continue;
      p.age += dt;
      if (p.age < 0) continue;
      const f = p.age / p.life;
      if (f >= 1) { p.m.visible = false; p.life = 0; continue; }
      p.m.visible = true;
      p.m.position.addScaledVector(p.vel, dt);
      p.m.scale.setScalar(p.r0 + (p.r1 - p.r0) * (1 - Math.exp(-p.age * 5)));
      p.m.material.opacity = p.alpha * Math.min(1, p.age / 0.06) * (1 - f) ** 1.4;
    }
  }
}
