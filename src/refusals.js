// REFUSAL clipboards (user, 2026-12-09: "a new prop the player can pick up and throw at the pager to stun the pager
// for a brief amount of time. The object should be a clipboard with text that says 'refusal' on the top of it. There
// should be no more than 3 clip boards randomly distributed across the map that float in the middle of the hallway
// for the player to pick up, and they can use a throw button to throw it at the pager").
//
// Each run: COUNT clipboards, each over the middle of a hallway (the pager's nav rectangles, none in a pool): the first
// near the start, in sight (user 2026-12-10: "Have a refusal form spawn somewhere near the player when the game
// starts": one of the three, keeping to "no more than 3"), the others apart from each other and from the start. They bob and turn to face you, the form glowing a little (else they're lost
// in the dark). Walk into one to pick it up; carried, one shows in your right hand. Thrown (click or F; THROW on a
// phone) it flies where you look, flat and spinning like a frisbee with a little lift. Into the pager: it's stunned
// (pager.js's STUN) and the clipboard is spent (it clatters down and shrinks away). Into a wall or the floor: it
// drops and lies there, glowing, to be picked up again.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const COUNT = 3;
const W = 0.23;                 // m: a letter-size clipboard (9 x 12.5 in), hardboard
const H = 0.32;
const T = 0.006;
const FLOAT_H = 1.15;           // m over the hallway's floor
const PICK = 0.8;               // m from your axis to it: picked up
const APART = 22;               // m between any two, at least (less if the map can't fit them)
const FROM_START = 12;          // m from the start, at least (all but the first)
const NEAR = [3, 6];            // m from the start: the first one (seen from your eyes there, ahead of you if it can be;
                                // the start faces the directory board across hallway A, so it's up or down A, a turn
                                // away; at 9 m it was a few pixels against the far door)
const AHEAD = 0.5;              // cos of the angle off the way you face at the start it's ahead within (60 deg)
const SPEED = 18;               // m/s thrown
const LIFT_G = 3.5;             // m/s² while it flies flat (its lift); 9.8 once it's hit something
const R = 0.12;                 // m: how near the pager counts as a hit
const GLOW = 7;                 // the form's glow, floating or lying (the directory board's is 9)
const HELD_GLOW = 1.4;          // in your hand, close to the eye

// the form: REFUSAL across the top, the usual fields, the small print
function formTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 672;
  const g = c.getContext('2d');
  const paper = g.createRadialGradient(256, 330, 60, 256, 330, 470);
  paper.addColorStop(0, '#f4f1e7');
  paper.addColorStop(1, '#dcd5c0');
  g.fillStyle = paper;
  g.fillRect(0, 0, 512, 672);
  const ink = '#1d1d20';
  const sans = 'Arial, Helvetica, sans-serif';
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.font = `900 92px "Arial Black", ${sans}`;
  g.fillText('REFUSAL', 256, 150, 448);
  g.fillStyle = '#a3161a';
  g.fillRect(34, 170, 444, 7);
  g.fillStyle = ink;
  g.font = `bold 21px ${sans}`;
  g.fillText('OF TREATMENT AND / OR TRANSPORT', 256, 208, 444);
  g.textAlign = 'left';
  g.font = `16px ${sans}`;
  const field = (label, x, y, end) => {
    g.fillText(label, x, y);
    g.fillRect(x + g.measureText(label).width + 8, y + 3, end - x - g.measureText(label).width - 8, 1.6);
  };
  field('PATIENT NAME', 36, 258, 476);
  field('DATE', 36, 294, 240);
  field('TIME', 262, 294, 476);
  field('INCIDENT #', 36, 330, 240);
  field('UNIT', 262, 330, 476);
  g.lineWidth = 1.8;
  g.strokeStyle = ink;
  for (const [x, label] of [[36, 'REFUSED TREATMENT'], [262, 'REFUSED TRANSPORT']]) {
    g.strokeRect(x, 356, 15, 15);
    g.fillText(label, x + 24, 369, 200);
  }
  g.font = `13px ${sans}`;
  g.fillStyle = '#3a3a3e';
  const small = 'I, the undersigned, have been advised that medical assistance on my behalf is necessary and that ' +
    'refusal of said assistance may result in death or imperil my health. Nevertheless, I refuse to accept ' +
    'treatment or transport and assume all risks and consequences of my decision, and release the EMS agency ' +
    'and its crews from any liability arising from my refusal.';
  let line = '';
  let y = 410;
  for (const word of small.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > 440) {
      g.fillText(line, 36, y);
      line = word;
      y += 19;
    } else line = next;
  }
  g.fillText(line, 36, y);
  g.fillStyle = ink;
  g.font = `16px ${sans}`;
  field('PATIENT SIGNATURE', 36, 586, 476);
  field('WITNESS', 36, 628, 476);
  return c;
}

function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
}

// the clipboard's pieces, shared: in its own frame the board stands in x (across) and y (up), the form facing +z
function parts(anisotropy) {
  const board = new THREE.ExtrudeGeometry(roundedRect(W, H, 0.014), { depth: T, bevelEnabled: false, curveSegments: 3 });
  board.translate(0, 0, -T / 2);
  const paper = new THREE.PlaneGeometry(0.212, 0.278);
  paper.translate(0, -0.016, T / 2 + 0.0006);
  // the clip: a plate riveted to the board, its jaw over the form's top, the wire lever arching over it
  const plate = new THREE.BoxGeometry(0.11, 0.05, 0.003);
  plate.translate(0, H / 2 - 0.032, T / 2 + 0.0015);
  const jaw = new THREE.BoxGeometry(0.104, 0.02, 0.006);
  jaw.rotateX(-0.25);
  jaw.translate(0, H / 2 - 0.062, T / 2 + 0.004);
  const lever = new THREE.TorusGeometry(0.03, 0.0035, 6, 16, Math.PI);
  lever.rotateX(-0.55);
  lever.translate(0, H / 2 - 0.02, T / 2 + 0.006);
  const rivets = [-0.04, 0.04].map((x) => {
    const r = new THREE.CylinderGeometry(0.005, 0.005, 0.003, 10);
    r.rotateX(Math.PI / 2);
    r.translate(x, H / 2 - 0.022, T / 2 + 0.003);
    return r;
  });
  const clip = mergeGeometries([plate, jaw, lever, ...rivets].map((g) => g.toNonIndexed()));
  const tex = new THREE.CanvasTexture(formTexture());
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  const formMat = (glow) => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, emissive: 0xffffff,
    emissiveMap: tex, emissiveIntensity: glow });
  return {
    board, paper, clip,
    boardMat: new THREE.MeshStandardMaterial({ color: 0x6a4527, roughness: 0.72 }),
    clipMat: new THREE.MeshStandardMaterial({ color: 0xb9bcbf, metalness: 0.55, roughness: 0.35 }),
    formMat: formMat(GLOW),
    heldMat: formMat(HELD_GLOW),
  };
}

function clipboard(P, held = false) {
  const g = new THREE.Group();
  for (const [geo, mat] of [[P.board, P.boardMat], [P.paper, held ? P.heldMat : P.formMat], [P.clip, P.clipMat]]) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = false;
    g.add(m);
  }
  return g;
}

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const flat = new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2);     // lying face up
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

export class Refusals {
  // onPickup(), onThrow(), onHit(point, direction): it hit the pager, onClatter(point): it hit something else
  constructor(scene, camera, world, { anisotropy = 1, touch = false, onPickup, onThrow, onHit, onClatter } = {}) {
    this.camera = camera;
    this.world = world;
    this.touch = touch;
    this.on = { onPickup, onThrow, onHit, onClatter };
    const P = parts(anisotropy);
    this.items = Array.from({ length: COUNT }, (_, i) => {
      const g = clipboard(P);
      g.visible = false;
      scene.add(g);
      return { i, g, state: 'spent', base: new THREE.Vector3(), pos: g.position, vel: new THREE.Vector3(), spin: 0,
        phase: i * 2.1, hitOnce: false, life: 0, fade: 0 };
    });
    // the one in your hand
    this.view = clipboard(P, true);
    this.view.scale.setScalar(0.55);
    this.view.visible = false;
    camera.add(this.view);
    this.raise = 1;             // 0 lowered out of sight .. 1 up in your hand
    this.hud = document.getElementById('hold');
    this.toast = document.getElementById('toast');
    this.toastFor = 0;
    this.told = false;
    this.ray = new THREE.Raycaster();
    this.ray.firstHitOnly = true;
    this.n = new THREE.Vector3();
  }

  get held() { return this.items.filter((it) => it.state === 'held').length; }

  // a new run: every clipboard back over a hallway, none in your hand
  newRun(start) {
    const spots = this.spots(start);
    for (const it of this.items) {
      const p = spots[it.i];
      it.state = p ? 'float' : 'spent';
      it.g.visible = !!p;
      it.g.scale.setScalar(1);
      it.fade = 0;
      if (p) it.base.copy(p);
      it.pos.copy(p || it.pos);
    }
    this.raise = 0;
    this.show();
  }

  // COUNT spots over the middle of hallways (nav rectangles at least 1.8 m across and 3 m long, flat: not a flight of
  // stairs; out of the pools and the stairwells): the first NEAR the start (nearSpot), the rest on any storey,
  // FROM_START from the start and APART from each other, at random along the hallways
  spots(start) {
    const pools = this.world.pools || [];
    const wells = this.world.stairwells || [];
    const rects = this.world.pager.nav.rects.filter((r) => {
      const a = r.x1 - r.x0;
      const b = r.z1 - r.z0;
      const over = (q) => r.x0 < q.x1 && r.x1 > q.x0 && r.z0 < q.z1 && r.z1 > q.z0;
      return r.ya === r.yb && Math.min(a, b) >= 1.8 && Math.max(a, b) >= 3 && !pools.some(over) &&
        !wells.some((q) => over(q) && r.ya > q.y0 - 0.5 && r.ya < q.y1);
    });
    const len = rects.map((r) => Math.max(r.x1 - r.x0, r.z1 - r.z0));
    const sum = len.reduce((a, b) => a + b, 0);
    const near = this.nearSpot(start, rects);
    for (let apart = APART; apart > 2; apart *= 0.8) {
      const out = near ? [near] : [];
      for (let tries = 0; tries < 400 && out.length < COUNT; tries++) {
        let u = Math.random() * sum;
        let r = rects[0];
        for (let i = 0; i < rects.length; i++) { u -= len[i]; if (u <= 0) { r = rects[i]; break; } }
        const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
        const f = Math.random();
        const p = new THREE.Vector3(
          alongX ? THREE.MathUtils.lerp(r.x0 + 0.8, r.x1 - 0.8, f) : (r.x0 + r.x1) / 2,
          r.ya + FLOAT_H,
          alongX ? (r.z0 + r.z1) / 2 : THREE.MathUtils.lerp(r.z0 + 0.8, r.z1 - 0.8, f));
        if (Math.hypot(p.x - start.x, p.z - start.z) < FROM_START && Math.abs(p.y - FLOAT_H - start.y) < 2) continue;
        if (out.some((q) => q.distanceTo(p) < apart)) continue;
        // (not over a stretcher, stretchers.js: you'd have to jump for it)
        if ((this.world.stretchers?.spots || []).some((s) => Math.abs(s.pos.y + FLOAT_H - p.y) < 1.5 &&
          Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < 2.5)) continue;
        out.push(p);
      }
      if (out.length === COUNT || !rects.length) return out;
    }
    return near ? [near] : [];
  }

  // the first: over a hallway on the start's storey, NEAR from it, in sight of your eyes there; within AHEAD of the
  // way you face at the start if any is, else anywhere round; at random among them (so a little different each run)
  nearSpot(start, rects) {
    const eye = start.clone();
    eye.y += 1.6;
    const look = this.world.start?.look;
    const ahead = look && new THREE.Vector3(look.x - start.x, 0, look.z - start.z).normalize();
    const seen = [];
    for (const r of rects) {
      if (Math.abs(r.ya - start.y) > 0.5) continue;
      const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
      const [a0, a1] = alongX ? [r.x0 + 0.8, r.x1 - 0.8] : [r.z0 + 0.8, r.z1 - 0.8];
      for (let a = a0; a <= a1; a += 0.5) {
        const p = alongX ? new THREE.Vector3(a, r.ya + FLOAT_H, (r.z0 + r.z1) / 2)
          : new THREE.Vector3((r.x0 + r.x1) / 2, r.ya + FLOAT_H, a);
        const d = Math.hypot(p.x - start.x, p.z - start.z);
        if (d < NEAR[0] || d > NEAR[1] || this.cast(eye, p)) continue;
        if ((this.world.stretchers?.spots || []).some((s) => Math.abs(s.pos.y + FLOAT_H - p.y) < 1.5 &&
          Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < 2.5)) continue;
        seen.push({ p, cos: ahead ? ((p.x - start.x) * ahead.x + (p.z - start.z) * ahead.z) / d : 1 });
      }
    }
    const front = seen.filter((c) => c.cos > AHEAD);
    const pool = front.length ? front : seen;
    return pool.length ? pool[Math.floor(Math.random() * pool.length)].p : null;
  }

  // the count under the crosshair (computers), the THROW button's (phones)
  show() {
    const n = this.held;
    document.body.classList.toggle('armed', n > 0);
    const b = document.getElementById('throw');
    if (b) b.dataset.n = n > 1 ? `×${n}` : '';
    if (this.hud) {
      this.hud.innerHTML = n ? `REFUSAL${n > 1 ? ` ×${n}` : ''}${this.touch ? '' : '<span>click or F to throw</span>'}` : '';
    }
  }

  say(html, secs = 3.5) {
    if (!this.toast) return;
    this.toast.innerHTML = html;
    this.toast.className = 'on';
    this.toastFor = secs;
  }

  // throw one, from your right hand, where you're looking
  throw(player) {
    const it = this.items.find((x) => x.state === 'held');
    if (!it) return false;
    const cam = this.camera;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const from = cam.position.clone().addScaledVector(fwd, 0.3).addScaledVector(right, 0.14).addScaledVector(Y, -0.1);
    if (this.cast(cam.position, from)) from.copy(cam.position);    // (against a wall: from the eye)
    it.state = 'fly';
    it.pos.copy(from);
    it.vel.copy(fwd).multiplyScalar(SPEED).addScaledVector(Y, 0.8).addScaledVector(player.vel, 0.5);
    it.spin = Math.atan2(fwd.x, fwd.z);
    it.hitOnce = false;
    it.life = 0;
    it.g.visible = true;
    it.g.scale.setScalar(1);
    this.raise = -0.6;          // the hand drops away, and comes back up with the next one
    this.on.onThrow?.();
    this.show();
    return true;
  }

  // the first hit of the colliders between a and b: { point, normal } (the normal against the way it goes)
  cast(a, b) {
    const d = b.clone().sub(a);
    const len = d.length();
    if (len < 1e-6) return null;
    this.ray.set(a, d.divideScalar(len));
    this.ray.far = len + 0.03;
    const hits = this.ray.intersectObjects([this.world.collider, this.world.runCollider].filter(Boolean), false);
    if (!hits.length) return null;
    const h = hits[0];
    const n = (h.face?.normal || Y).clone().transformDirection(h.object.matrixWorld);
    if (n.dot(d) > 0) n.negate();
    return { point: h.point, normal: n };
  }

  // lying where it came down, face up, turned at random
  land(it, at) {
    it.pos.copy(at).addScaledVector(Y, T / 2 + 0.003);
    it.g.quaternion.copy(qa.setFromAxisAngle(Y, Math.random() * Math.PI * 2)).multiply(flat);
    it.vel.set(0, 0, 0);
    if (it.state === 'fly') it.state = 'rest';
    else if (it.state === 'falling') it.state = 'fade';
  }

  update(dt, t, player, live) {
    const cam = this.camera;
    const pager = this.world.pager;
    for (const it of this.items) {
      if (it.state === 'float' || it.state === 'rest') {
        if (it.state === 'float') {
          // bobbing, turned to face you, swaying a little
          it.pos.copy(it.base).addScaledVector(Y, Math.sin(t * 1.3 + it.phase) * 0.05);
          const yaw = Math.atan2(cam.position.x - it.pos.x, cam.position.z - it.pos.z) + Math.sin(t * 0.8 + it.phase) * 0.3;
          it.g.quaternion.setFromAxisAngle(Y, yaw).multiply(qb.setFromAxisAngle(X, -0.12));
        }
        const dy = it.pos.y - player.pos.y;
        if (live && Math.hypot(it.pos.x - player.pos.x, it.pos.z - player.pos.z) < PICK && dy > -0.4 && dy < 2.3) {
          it.state = 'held';
          it.g.visible = false;
          if (this.raise > 0.99) this.raise = 0;
          this.on.onPickup?.();
          if (!this.told) {
            this.told = true;
            this.say(`REFUSAL FORM<span>${this.touch ? 'tap THROW' : 'click or F'} to throw it at the pager and stun it for a few seconds</span>`, 5);
          }
          this.show();
        }
      } else if (it.state === 'fly' || it.state === 'falling') {
        it.life += dt;
        it.vel.y -= (it.hitOnce ? 9.8 : LIFT_G) * dt;
        const from = it.pos.clone();
        const to = from.clone().addScaledVector(it.vel, dt);
        // the pager, along the way (it's thin: check every 10 cm)
        if (!it.hitOnce) {
          const n = Math.max(1, Math.ceil(from.distanceTo(to) / 0.1));
          for (let k = 1; k <= n; k++) {
            const p = from.clone().lerp(to, k / n);
            if (!pager.hit(p, R)) continue;
            this.on.onHit?.(p, it.vel.clone().normalize());
            it.hitOnce = true;
            it.state = 'falling';
            it.pos.copy(p);
            it.vel.set(-it.vel.x * 0.12, 1.2, -it.vel.z * 0.12);
            break;
          }
          if (it.hitOnce) continue;
        }
        const hit = this.cast(from, to);
        if (hit) {
          if (hit.normal.y > 0.6) this.land(it, hit.point);
          else {
            // off a wall: back a little, most of its speed lost, falling now
            if (!it.hitOnce) this.on.onClatter?.(hit.point);
            it.hitOnce = true;
            it.pos.copy(hit.point).addScaledVector(hit.normal, 0.03);
            it.vel.addScaledVector(hit.normal, -2 * it.vel.dot(hit.normal)).multiplyScalar(0.3);
          }
        } else it.pos.copy(to);
        if (it.state === 'fly' || it.state === 'falling') {
          // flat and spinning while it flies, tumbling once it's hit something
          it.spin += dt * (it.hitOnce ? 7 : 16);
          it.g.quaternion.setFromAxisAngle(Y, it.spin).multiply(flat);
          if (it.hitOnce) it.g.quaternion.multiply(qb.setFromAxisAngle(X, it.life * 5));
          if (it.pos.y < -40 || it.life > 8) { it.state = 'spent'; it.g.visible = false; }
        }
      } else if (it.state === 'fade') {
        // spent on the pager: a moment on the floor, then gone
        it.fade += dt;
        if (it.fade > 1.5) it.g.scale.setScalar(Math.max(0, 1 - (it.fade - 1.5) / 0.4));
        if (it.fade > 1.9) { it.state = 'spent'; it.g.visible = false; it.fade = 0; }
      }
    }

    // the one in your hand: in view while you carry one, dropping away as it's thrown, back up with the next
    const n = this.held;
    this.raise = Math.min(1, this.raise + dt * 3.5);
    const up = THREE.MathUtils.smoothstep(Math.max(0, this.raise), 0, 1);
    this.view.visible = live && n > 0 && up > 0.01;
    // (to the right, but inside a narrow screen: a phone held upright)
    const halfW = 0.4 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect;
    this.view.position.set(Math.min(0.21, halfW * 0.62), -0.215 - (1 - up) * 0.25, -0.4);
    this.view.rotation.set(-0.62, -0.38, -0.06, 'YXZ');

    if (this.toastFor > 0 && (this.toastFor -= dt) <= 0) this.toast.className = '';
  }
}
