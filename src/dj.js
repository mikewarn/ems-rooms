// The rave's DJ (user 2026-12-10: "id like to use this character as the DJ"): the user's own character
// (public/assets/dj.glb, tools/export_dj.py: a Tripo model on a copy of Unreal's mannequin skeleton, T pose, 1 m tall,
// no animations), standing behind the booth in the ambulance bay and dancing to the song's beat (rave.js's beat()).
// The pose is made here, every frame, from the rest pose: the bones are turned in world space by the rotations that
// carry their rest directions onto the wanted ones (so their local axes never matter), the arms and legs by two-bone
// IK: his hands on the decks (now and then one up, pumping on the beat), his feet planted while he bounces on every
// beat, his head nodding, his body swaying with the bar.
import * as THREE from 'three';

const HEIGHT = 1.8;           // m (the model is 1 m tall)
const LEAN = 0.2;             // rad forward over the decks
const BOUNCE = 0.05;          // m the hips drop on each beat
const NOD = 0.22;             // rad the head nods
const Y = new THREE.Vector3(0, 1, 0);

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));
// a beat's shape: 1 on the beat, falling to 0 over the first part of it
const hit = (phase, k = 4) => Math.exp(-phase * k);

export class DJ {
  // at: where he stands (three.js, the deck's top); yaw: rad about +y (he faces his model's +z turned by it)
  constructor({ scene, gltf, at, yaw }) {
    this.group = new THREE.Group();
    this.group.position.copy(at);
    this.group.rotation.y = yaw;
    this.group.visible = false;
    scene.add(this.group);
    this.ready = false;
    this.handUp = 0;          // 0..1: the right hand's way up in the air
    gltf.loadAsync(import.meta.env.BASE_URL + 'assets/dj.glb').then((g) => this.setup(g.scene))
      .catch((e) => console.warn('dj:', e));
  }

  setup(model) {
    model.scale.setScalar(HEIGHT);
    this.group.add(model);
    this.group.updateMatrixWorld(true);
    const bones = {};
    model.traverse((o) => {
      if (o.isBone) bones[o.name] = o;
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;      // (a skinned mesh's bounds are its bind pose's; it's always near the middle)
      }
    });
    const need = ['pelvis', 'spine_03', 'spine_05', 'neck_01', 'head', 'upperarm_l', 'lowerarm_l', 'hand_l',
      'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
    const missing = need.filter((n) => !bones[n]);
    if (missing.length) {
      console.warn('dj: no bones', missing.join(', '));
      return;
    }
    this.b = bones;
    // the rest pose: each bone's local transform, and in world space where it is and which way it points
    this.rest = new Map();
    for (const b of Object.values(bones)) {
      this.rest.set(b, { q: b.quaternion.clone(), p: b.position.clone() });
    }
    const wp = (n) => bones[n].getWorldPosition(new THREE.Vector3());
    this.len = {
      upper: wp('upperarm_l').distanceTo(wp('lowerarm_l')), fore: wp('lowerarm_l').distanceTo(wp('hand_l')),
      thigh: wp('thigh_l').distanceTo(wp('calf_l')), shin: wp('calf_l').distanceTo(wp('foot_l')),
    };
    // the feet stay where they stand (in the group's frame); the hands' spots on the decks
    this.inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    this.feet = { l: wp('foot_l').applyMatrix4(this.inv), r: wp('foot_r').applyMatrix4(this.inv) };
    this.footQ = { l: bones.foot_l.getWorldQuaternion(new THREE.Quaternion()),
      r: bones.foot_r.getWorldQuaternion(new THREE.Quaternion()) };
    const groupQ = this.group.getWorldQuaternion(new THREE.Quaternion());
    for (const s of ['l', 'r']) this.footQ[s].premultiply(groupQ.clone().invert());    // (in the group's frame)
    const shoulder = wp('upperarm_l').applyMatrix4(this.inv);
    this.shoulderY = shoulder.y;
    this.side = Math.abs(shoulder.x);
    this.ready = true;
    console.info(`dj: ${HEIGHT} m, arms ${(this.len.upper + this.len.fore).toFixed(2)} m, legs ` +
      `${(this.len.thigh + this.len.shin).toFixed(2)} m, shoulders ${this.shoulderY.toFixed(2)} m up`);
  }

  // turn bone b by the world rotation q (about its own joint), keeping its children's rest pose under it
  turn(b, q) {
    b.parent.getWorldQuaternion(_q2);
    b.getWorldQuaternion(_q);
    _q.premultiply(q);
    b.quaternion.copy(_q2.invert().multiply(_q));
    b.updateMatrixWorld(true);
  }

  // point bone a (from its joint toward child c's) at the world point p
  aim(a, c, p) {
    const o = a.getWorldPosition(_v);
    const cur = c.getWorldPosition(_w).sub(o).normalize();
    const want = p.clone().sub(o).normalize();
    this.turn(a, _q.clone().setFromUnitVectors(cur, want));
  }

  // two-bone IK: a (root) -> b (middle) -> c (end) to reach the world point t, bending toward the world direction pole
  reach(a, b, c, la, lb, t, pole) {
    const s = a.getWorldPosition(new THREE.Vector3());
    const d = t.clone().sub(s);
    const dist = Math.min(d.length(), (la + lb) * 0.999);
    const n = d.normalize();
    const m = pole.clone().addScaledVector(n, -pole.dot(n)).normalize();
    const cosA = THREE.MathUtils.clamp((la * la + dist * dist - lb * lb) / (2 * la * dist), -1, 1);
    const elbow = s.clone().addScaledVector(n, la * cosA).addScaledVector(m, la * Math.sqrt(1 - cosA * cosA));
    this.aim(a, b, elbow);
    this.aim(b, c, s.addScaledVector(n, dist));
  }

  // beat: rave.beat() ({ beat, bar, phase, barPhase, loud, kick, top }); near: the bay's drawn
  update(dt, beat, near) {
    this.group.visible = near && this.ready;
    if (!this.group.visible || !beat) return;
    const b = this.b;
    for (const [bone, r] of this.rest) {
      bone.quaternion.copy(r.q);
      bone.position.copy(r.p);
    }
    const g = this.group;
    g.updateMatrixWorld(true);
    const toWorld = (p) => p.clone().applyMatrix4(g.matrixWorld);
    const gq = g.getWorldQuaternion(new THREE.Quaternion());
    const dir = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(gq);    // (an offset: not normalised)
    // (rave.js's energy and sections when it has them: the beat map's kick column is near zero in the drops, the
    // sub-bass hides the kick's onsets)
    const energy = THREE.MathUtils.clamp(0.35 + 0.65 * (beat.energy ?? Math.max(beat.kick ?? 0, (beat.loud ?? 0) * 0.8)),
      0, 1);
    const ph = beat.phase ?? 0;
    const pulse = hit(ph) * energy;                       // on each beat
    const swayT = ((beat.bar ?? 0) % 2 + (beat.barPhase ?? 0)) * Math.PI;      // side to side over two bars

    // the hips drop on the beat (the legs bend under them, the feet stay put) and sway
    const drop = BOUNCE * (0.4 + pulse) + 0.03;
    const hips = b.pelvis.getWorldPosition(new THREE.Vector3())
      .add(dir(Math.sin(swayT) * 0.035 * energy, -drop, 0));
    b.pelvis.position.copy(b.pelvis.parent.worldToLocal(hips));
    b.pelvis.updateMatrixWorld(true);
    // the body leans over the decks, rocks forward on the beat, sways with the bar; the head nods
    const right = dir(1, 0, 0);
    const up = dir(0, 1, 0);
    this.turn(b.spine_03, _q.clone().setFromAxisAngle(right, LEAN * 0.6 + 0.06 * pulse));
    this.turn(b.spine_05, _q.clone().setFromAxisAngle(right, LEAN * 0.4)
      .multiply(_q2.clone().setFromAxisAngle(up, Math.sin(swayT) * 0.12 * energy)));
    this.turn(b.head, _q.clone().setFromAxisAngle(right, NOD * (0.3 + pulse) - 0.08));

    // the legs: back down to the feet, knees forward
    for (const s of ['l', 'r']) {
      this.reach(b[`thigh_${s}`], b[`calf_${s}`], b[`foot_${s}`], this.len.thigh, this.len.shin, toWorld(this.feet[s]),
        dir(0, 0, 1));
      const fq = g.getWorldQuaternion(new THREE.Quaternion()).multiply(this.footQ[s]);
      b[`foot_${s}`].parent.getWorldQuaternion(_q2);
      b[`foot_${s}`].quaternion.copy(_q2.invert().multiply(fq));
    }

    // the hands: the left on its deck's jog wheel (a little scratch on the beat), the right on the mixer, now and then
    // up in the air pumping (the first two bars of every eight, in the loud parts)
    const reachOut = Math.min(0.55, (this.len.upper + this.len.fore) * 0.8);
    const deckY = this.shoulderY - 0.38;
    const scratch = Math.sin((ph + (beat.beat ?? 0)) * Math.PI) * 0.03 * energy;
    const handL = new THREE.Vector3(this.side + 0.12, deckY, reachOut + scratch);
    // up: the first two bars of every eight in a drop, and through a build's last two bars
    const sb = beat.sectionBar ?? beat.bar ?? 0;
    const upWanted = beat.section ? (beat.section === 'drop' && sb % 8 < 2) ||
      (beat.section === 'build' && sb >= (beat.sectionLen ?? 8) - 2) ? 1 : 0
      : (beat.bar ?? 0) % 8 < 2 && (beat.loud ?? 0) > 0.55 ? 1 : 0;
    this.handUp += (upWanted - this.handUp) * Math.min(1, dt * 4);
    const pump = ease(this.handUp);
    const handR = new THREE.Vector3(-this.side * 0.4, deckY + 0.02 * pulse, reachOut - 0.04)
      .lerp(new THREE.Vector3(-this.side - 0.1, this.shoulderY + 0.35 + 0.1 * pulse, 0.25), pump);
    this.reach(b.upperarm_l, b.lowerarm_l, b.hand_l, this.len.upper, this.len.fore, toWorld(handL),
      dir(0.8, -0.6, -0.4));
    this.reach(b.upperarm_r, b.lowerarm_r, b.hand_r, this.len.upper, this.len.fore, toWorld(handR),
      dir(-0.8, -0.6 + 1.2 * pump, -0.4));
  }
}
