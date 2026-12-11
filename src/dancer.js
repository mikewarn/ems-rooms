// The rave's dancers (user 2026-12-10: "add this character to the inside of the room dancing. They should have a
// dancing preset from tripo that was baked in", then "add these characters to the dance floor" and "for the idle part
// can you use the slow movement dance animation ... dance 6 ... they just kind of sway"): the user's own Tripo
// characters (public/assets/dancers/<name>.glb, tools/export_dancer.py: Tripo's skeletons and dances) on the bay's
// dance floor (world.js: where, facing which way, a box of each solid), dancing Tripo's dances locked to the song: each
// dance's time is set every frame from the song's beat count (rave.js's beat()), so it can't drift. Each dance is a
// whole number of its own beats (BEATS, measured: the loop's length and its motion's tempo agree), so a beat of the
// song is a beat of the dance (a little faster or slower: 0.97-1.14x). Which dance by the song's section (FOR), changed
// on a beat, crossfaded over one; within a long section the next of its list every PHRASE bars; each dancer a step
// along the list and a couple of bars into the dance from the others, so they don't move in unison. The sway (IDLE)
// in the song's intro and outro and while it isn't heard (outside, paused). A dancer without a dance borrows it from
// one that has it, retargeted onto its own skeleton (borrowDances: Debroid's download has no dance_06).
// The Thriller remix (user 2026-12-10) has its own routine, all of them together, in a wedge round the zombie plant
// (routine.js: they walk there and back, posed every frame), handed over from and back to the mixer over a beat.
import * as THREE from 'three';
import { Puppet, thriller } from './routine.js';

// who: their file (public/assets/dancers/<name>.glb) and height (m; the models are ~1 m tall)
export const CAST = {
  debroid: { height: 1.7 },
  male: { height: 1.8 },
  plant: { height: 1.65 },
  nurse: { height: 1.65 },
  angel: { height: 1.75 },      // (its wings' tips level with its head)
};
// beats in each dance: dance_02 and dance_03 24 of 112.2 bpm (their hips drop at the start of each); dance_01 48 of
// 124 bpm; dance_05 6 of 123 bpm; dance_06 the sway, 24 of 132 bpm (six swings of a bar)
const BEATS = { dance_01: 48, dance_02: 24, dance_03: 24, dance_05: 6, dance_06: 24 };
const IDLE = 'dance_06';
// which by section (rave.js's: intro, groove, breakdown, build, drop, outro), by how much they move (dance_03 the most,
// then dance_02, dance_05, dance_01, the sway)
const FOR = {
  intro: [IDLE], groove: ['dance_05', 'dance_02'], breakdown: ['dance_01', IDLE], build: ['dance_02'],
  drop: ['dance_03', 'dance_02'], outro: [IDLE],
};
const PHRASE = 8;             // bars before the next dance in a section's list
const FADE = 1;               // beats a change crossfades over
const SPREAD = 8;             // beats each dancer is into a dance past the one before them

const _v = new THREE.Vector3();

export class Dancer {
  // name: CAST's; at: their feet (three.js); yaw: rad about +y, the way they face (0: +z); index: their place in the
  // crowd (spreads them through the dances); slot: their place in the Thriller remix's wedge ({ at, yaw }; world.js)
  constructor({ scene, gltf, name, at, yaw, index = 0, slot = null }) {
    this.name = name;
    this.index = index;
    this.home = { at: at.clone(), yaw };
    this.slot = slot;
    this.wProc = 0;           // 0..1: how much of the pose is the routine's (routine.js) rather than the mixer's
    this.frame = undefined;   // the routine's last answer (reused)
    this.height = CAST[name]?.height ?? 1.75;
    this.group = new THREE.Group();
    this.group.position.copy(at);
    this.group.rotation.y = yaw;
    this.group.visible = false;
    scene.add(this.group);
    this.ready = false;
    this.actions = {};
    this.cur = null;          // { name, start (the song's beat its beat 0 is on) }
    this.prev = null;         // the one fading out
    this.fadeAt = -Infinity;  // the song's beat the fade began
    this.lastB = null;
    this.loaded = gltf.loadAsync(`${import.meta.env.BASE_URL}assets/dancers/${name}.glb`)
      .then((g) => this.setup(g)).catch((e) => console.warn(`dancer ${name}:`, e)).then(() => this);
  }

  setup(g) {
    const model = g.scene;
    // the rest pose, before it's moved: each bone's local and model-space transform (for borrowDances)
    model.updateMatrixWorld(true);
    const bones = {};
    model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
    const find = (...re) => Object.keys(bones).find((n) => re.some((r) => r.test(n)));
    const hips = find(/Hips$/, /^pelvis$/);
    const thighL = find(/LeftUpLeg$/, /^thigh_l$/);
    const thighR = find(/RightUpLeg$/, /^thigh_r$/);
    if (!hips || !thighL || !thighR) {
      console.warn(`dancer ${this.name}: no hips or thighs in`, Object.keys(bones).slice(0, 8).join(', '));
      return;
    }
    const rig = { bones, hips, restQ: {}, restP: {}, worldQ: {}, worldP: {}, parent: {}, kids: {} };
    for (const [n, b] of Object.entries(bones)) {
      rig.restQ[n] = b.quaternion.clone();
      rig.restP[n] = b.position.clone();
      rig.worldQ[n] = b.getWorldQuaternion(new THREE.Quaternion());
      rig.worldP[n] = b.getWorldPosition(new THREE.Vector3());
      rig.parent[n] = b.parent?.isBone ? b.parent.name : null;
      rig.kids[n] = b.children.filter((c) => c.isBone).map((c) => c.name);
    }
    // which way they face at rest (Tripo's plant faces along -x): their left hip's side crossed with up; turned to +z
    const side = rig.worldP[thighL].clone().sub(rig.worldP[thighR]).setY(0);
    const fwd = side.cross(new THREE.Vector3(0, 1, 0));
    rig.facing = Math.atan2(fwd.x, fwd.z);
    rig.hipsH = rig.worldP[hips].y - new THREE.Box3().setFromObject(model).min.y;
    this.rig = rig;
    model.rotation.y = -rig.facing;
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    model.scale.setScalar(this.height / Math.max(0.01, box.max.y - box.min.y));
    model.position.y = -box.min.y * model.scale.y;
    this.group.add(model);
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;      // (a skinned mesh's bounds are its bind pose's)
      }
    });
    // (the routine's rig, from the rest pose: before the mixer touches it)
    this.puppet = new Puppet(this.group, bones, this.height);
    this.boneList = Object.values(bones);
    this.snapQ = this.boneList.map(() => new THREE.Quaternion());
    this.snapP = new THREE.Vector3();
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of g.animations) this.add(clip);
    if (!Object.keys(this.actions).length) {
      console.warn(`dancer ${this.name}: no dances in`, g.animations.map((c) => c.name).join(', '));
      return;
    }
    this.ready = true;
    console.info(`dancer ${this.name}: ${this.height} m, facing ${Math.round(rig.facing * 180 / Math.PI)} deg at rest, ` +
      `dances ${Object.keys(this.actions).join(', ')}`);
  }

  add(clip) {
    const n = BEATS[clip.name];
    if (!n || this.actions[clip.name]) return;
    const a = this.mixer.clipAction(clip);
    a.play();
    a.timeScale = 0;                  // (its time is set from the beat, below)
    a.setEffectiveWeight(0);
    this.actions[clip.name] = { a, clip, beats: n, per: clip.duration / n };
  }

  // the dance for this part of the song: the sway while it isn't heard (rave.js's playing; main.js's stand-in has none)
  pick(beat) {
    const list = beat.playing === false ? [IDLE] : FOR[beat.section] || FOR.groove;
    const have = list.filter((k) => this.actions[k]);
    const all = have.length ? have : ['dance_01', ...Object.keys(this.actions)].filter((k) => this.actions[k]);
    return all[(Math.floor((beat.sectionBar ?? beat.bar ?? 0) / PHRASE) + this.index) % all.length];
  }

  // beat: rave.js's beat() (or main.js's stand-in); near: the bay's drawn
  update(dt, beat, near) {
    this.group.visible = near && this.ready;
    if (!this.group.visible || !beat) return;
    // where they stand and how much the routine poses them: the Thriller remix's (walking to the wedge and back,
    // its moves), else their own spot and the mixer
    const thr = beat.song === 'thriller' && this.slot && this.puppet?.ok;
    const f = thr ? (this.frame = thriller(this, beat, this.frame)) : null;
    if (f) {
      this.group.position.copy(f.at);
      this.group.rotation.y = f.yaw + (f.proc && f.pose ? f.pose.spin : 0);
      if (f.pose) {
        this.lastPose = f.pose;
        this.lastFeet = f.feet;
      }
    } else {
      this.group.position.copy(this.home.at);
      this.group.rotation.y = this.home.yaw;
    }
    const per = 60 / (beat.bpm || 128);
    this.wProc += THREE.MathUtils.clamp((f?.proc ? 1 : 0) - this.wProc, -dt / per, dt / per);
    if (this.wProc < 1) this.mix(beat);
    if (this.wProc > 0 && this.lastPose) {
      const blend = this.wProc < 1;
      if (blend) {
        this.boneList.forEach((o, i) => this.snapQ[i].copy(o.quaternion));
        this.snapP.copy(this.puppet.b.hips.position);
      }
      this.puppet.solve(this.lastPose, f?.proc ? f.feet : this.lastFeet);
      if (blend) {
        const w = this.wProc;
        this.boneList.forEach((o, i) => o.quaternion.slerpQuaternions(this.snapQ[i], o.quaternion.clone(), w));
        this.puppet.b.hips.position.lerpVectors(this.snapP, this.puppet.b.hips.position.clone(), w);
      }
    }
  }

  // the mixer's pose: Tripo's dances, locked to the beat
  mix(beat) {
    const b = Math.floor(beat.beat ?? 0) + (beat.phase ?? 0);       // the song's beats, a float
    // the clock jumped (the song looped back to its start, the bay drawn again after a while): start afresh (else the
    // fade's start, now in the future, held every dance at no weight: the rest pose, a T)
    if (this.lastB === null || b < this.lastB - 0.25 || b > this.lastB + 16) {
      this.cur = null;
      this.prev = null;
    }
    this.lastB = b;
    const want = this.pick(beat);
    const bar = Math.floor(b / 4) * 4;                              // (a dance's bars on the song's)
    if (!this.cur) {
      this.cur = { name: want, start: bar };
      this.fadeAt = -Infinity;
    } else if (want !== this.cur.name) {
      this.prev = this.cur;
      this.cur = { name: want, start: bar };
      this.fadeAt = b;
    }
    const w = THREE.MathUtils.clamp((b - this.fadeAt) / FADE, 0, 1);
    if (w >= 1) this.prev = null;
    for (const [name, d] of Object.entries(this.actions)) {
      const on = name === this.cur.name ? w : this.prev && name === this.prev.name ? 1 - w : 0;
      d.a.setEffectiveWeight(on);
      if (!on) continue;
      const start = name === this.cur.name ? this.cur.start : this.prev.start;
      d.a.time = THREE.MathUtils.euclideanModulo(b - start + this.index * SPREAD, d.beats) * d.per;
    }
    this.mixer.update(0);
  }
}

// a dancer without one of the dances borrows it from one with it and the same bone names (Debroid and the plant: both
// Mixamo's), retargeted: per frame, each bone's turn from its rest pose in the donor (in the donor's facing frame) put
// on the dancer's own rest pose (in theirs), after turning that bone to point where the donor's points at rest (the
// plant stands with its arms down, Debroid in a T); the hips' travel scaled by their heights
export function borrowDances(dancers) {
  const ready = dancers.filter((d) => d.ready);
  for (const d of ready) {
    for (const name of Object.keys(BEATS)) {
      if (d.actions[name]) continue;
      const shared = (o) => Object.keys(d.rig.bones).filter((n) => o.rig.bones[n]).length;
      const donor = ready.find((o) => o !== d && o.actions[name] && o.rig.bones[d.rig.hips] &&
        shared(o) > 0.8 * Object.keys(d.rig.bones).length);
      if (!donor) continue;
      try {
        d.add(retarget(donor.actions[name].clip, donor.rig, d.rig));
        console.info(`dancer ${d.name}: ${name} from ${donor.name}`);
      } catch (e) {
        console.warn(`dancer ${d.name}: ${name} from ${donor.name}:`, e);
      }
    }
  }
}

// the bones of a rig, parents first
function chain(rig) {
  const order = [];
  const visit = (n) => { order.push(n); for (const k of rig.kids[n]) visit(k); };
  for (const n of Object.keys(rig.bones)) if (!rig.parent[n]) visit(n);
  return order;
}

function size(rig, n) {
  return 1 + rig.kids[n].reduce((s, k) => s + size(rig, k), 0);
}

function retarget(clip, src, dst, fps = 24) {
  const order = chain(dst);
  const srcOrder = chain(src);
  const up = new THREE.Vector3(0, 1, 0);
  const Ys = new THREE.Quaternion().setFromAxisAngle(up, -src.facing);      // (each into its facing frame: +z ahead)
  const Yt = new THREE.Quaternion().setFromAxisAngle(up, -dst.facing);
  const YtInv = Yt.clone().invert();
  // each bone's rest direction (toward its main child) in both, and the turn taking the target's to the donor's
  const main = (n) => {
    const kids = dst.kids[n].filter((k) => src.bones[k]);
    return kids.find((k) => /Spine|Neck|Head$|head$/.test(k)) || kids.find((k) => /Middle1$|middle_01/.test(k)) ||
      kids.sort((a, b) => size(dst, b) - size(dst, a))[0];
  };
  const C = {};
  for (const n of order) {
    const k = src.bones[n] ? main(n) : null;
    if (!k) {
      C[n] = dst.parent[n] ? C[dst.parent[n]].clone() : new THREE.Quaternion();
      continue;
    }
    const ds = src.worldP[k].clone().sub(src.worldP[n]).applyQuaternion(Ys).normalize();
    const dt = dst.worldP[k].clone().sub(dst.worldP[n]).applyQuaternion(Yt).normalize();
    C[n] = new THREE.Quaternion().setFromUnitVectors(dt, ds);
  }
  // the donor's tracks
  const track = {};
  for (const t of clip.tracks) track[t.name] = t.createInterpolant();
  const sample = (key, t, out) => (track[key] ? out.fromArray(track[key].evaluate(t)) : null);
  // a bone's parent's model-space turn at rest, for a bone with no bone parent (the armature's)
  const rootQ = (rig, b) => rig.worldQ[b].clone().multiply(rig.restQ[b].clone().invert());
  const n = Math.max(2, Math.round(clip.duration * fps) + 1);
  const times = new Float32Array(n);
  const out = {};
  for (const name of order) out[name] = new Float32Array(n * 4);
  const hipsPos = new Float32Array(n * 3);
  const k = dst.hipsH / Math.max(1e-6, src.hipsH);
  const srcW = {};
  const dstW = {};
  const local = new THREE.Quaternion();
  for (let f = 0; f < n; f++) {
    const t = Math.min(clip.duration, f / fps);
    times[f] = t;
    // the donor's pose in model space
    for (const name of srcOrder) {
      if (!sample(`${name}.quaternion`, t, local)) local.copy(src.restQ[name]);
      const p = src.parent[name];
      srcW[name] = (p ? srcW[p].clone() : rootQ(src, name)).multiply(local);
    }
    // the target's: each bone's turn from rest in the donor, on the target's rest pose turned to point the donor's way:
    // Yt^-1 (Ys As) (Ys Rs)^-1 C (Yt Rt)
    for (const name of order) {
      const p = dst.parent[name];
      const parentW = p ? dstW[p] : rootQ(dst, name);
      let w;
      if (src.bones[name]) {
        const As = Ys.clone().multiply(srcW[name]);
        const RsInv = Ys.clone().multiply(src.worldQ[name]).invert();
        w = YtInv.clone().multiply(As).multiply(RsInv).multiply(C[name]).multiply(Yt.clone().multiply(dst.worldQ[name]));
      } else {
        w = parentW.clone().multiply(dst.restQ[name]);
      }
      dstW[name] = w;
      parentW.clone().invert().multiply(w).normalize().toArray(out[name], f * 4);
    }
    // the hips' travel from rest, in the donor's facing frame, scaled, into the target's
    const hp = sample(`${src.hips}.position`, t, _v) ? _v.clone() : src.restP[src.hips].clone();
    const d = hp.sub(src.restP[src.hips]).applyQuaternion(rootQ(src, src.hips)).applyQuaternion(Ys).multiplyScalar(k)
      .applyQuaternion(YtInv).applyQuaternion(rootQ(dst, dst.hips).invert());
    dst.restP[dst.hips].clone().add(d).toArray(hipsPos, f * 3);
  }
  const tracks = order.map((name) => new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, out[name]));
  tracks.push(new THREE.VectorKeyframeTrack(`${dst.hips}.position`, times, hipsPos));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}
