// The rave's dancer (user 2026-12-10: "add this character to the inside of the room dancing. They should have a
// dancing preset from tripo that was baked in", then "Dance it to the beat"): the user's own Tripo character, an old
// patient in a torn gown (public/assets/dancer.glb, tools/export_dancer.py: a Mixamo skeleton and Tripo's dances), on
// the bay's dance floor facing its doorway (world.js: where, and a box of them solid), dancing Tripo's dances locked to
// the song: each dance's time is set every frame from the song's beat count (rave.js's beat()), so it can't drift.
// Each dance is a whole number of its own beats (BEATS, measured by export_dancer.py's analysis: the loop's length and
// its motion's tempo agree), so a beat of the song is a beat of the dance (a little faster: 1.03-1.14x). Which dance by
// the song's section (FOR: the calmest in the intro, breakdown and outro, the wildest in the drops), changed on a bar,
// crossfaded over a beat; within a long section the next of its list every PHRASE bars.
import * as THREE from 'three';

const HEIGHT = 1.7;           // m (the model is 0.93 m tall in its T pose)
// beats in each dance (dance_02 and dance_03: 24 beats of 112.2 bpm, their hips drop at the start of each; dance_01: 48
// of 124 bpm; dance_05: 6 of 123 bpm)
const BEATS = { dance_01: 48, dance_02: 24, dance_03: 24, dance_05: 6 };
// which by section (rave.js's: intro, groove, breakdown, build, drop, outro), by how much they move (dance_03 the most,
// then dance_02, dance_05, dance_01)
const FOR = {
  intro: ['dance_01'], groove: ['dance_05', 'dance_02'], breakdown: ['dance_01'], build: ['dance_02'],
  drop: ['dance_03', 'dance_02'], outro: ['dance_01'],
};
const PHRASE = 8;             // bars before the next dance in a section's list
const FADE = 1;               // beats a change crossfades over

export class Dancer {
  // at: their feet (three.js); yaw: rad about +y (they face their model's +z turned by it)
  constructor({ scene, gltf, at, yaw }) {
    this.group = new THREE.Group();
    this.group.position.copy(at);
    this.group.rotation.y = yaw;
    this.group.visible = false;
    scene.add(this.group);
    this.ready = false;
    this.cur = null;          // { name, start (the song's beat it started on) }
    this.prev = null;         // the one fading out
    this.fadeAt = -Infinity;  // the song's beat the fade began
    gltf.loadAsync(import.meta.env.BASE_URL + 'assets/dancer.glb').then((g) => this.setup(g))
      .catch((e) => console.warn('dancer:', e));
  }

  setup(g) {
    const model = g.scene;
    const box = new THREE.Box3().setFromObject(model);
    model.scale.setScalar(HEIGHT / Math.max(0.01, box.max.y - box.min.y));
    model.position.y = -box.min.y * model.scale.y;
    this.group.add(model);
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;      // (a skinned mesh's bounds are its bind pose's)
      }
    });
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const clip of g.animations) {
      const n = BEATS[clip.name];
      if (!n) continue;
      const a = this.mixer.clipAction(clip);
      a.play();
      a.timeScale = 0;                // (its time is set from the beat, below)
      a.setEffectiveWeight(0);
      this.actions[clip.name] = { a, beats: n, per: clip.duration / n };
    }
    const names = Object.keys(this.actions);
    if (!names.length) {
      console.warn('dancer: no dances in', g.animations.map((c) => c.name).join(', '));
      return;
    }
    this.ready = true;
    console.info(`dancer: ${HEIGHT} m, dances ${names.map((k) => `${k} (${this.actions[k].beats} beats, ` +
      `${(60 / this.actions[k].per).toFixed(1)} bpm)`).join(', ')}`);
  }

  // the dance for this part of the song
  pick(beat) {
    const list = (FOR[beat.section] || FOR.groove).filter((k) => this.actions[k]);
    const all = list.length ? list : Object.keys(this.actions);
    return all[Math.floor((beat.sectionBar ?? beat.bar ?? 0) / PHRASE) % all.length];
  }

  // beat: rave.js's beat() (or main.js's stand-in); near: the bay's drawn
  update(dt, beat, near) {
    this.group.visible = near && this.ready;
    if (!this.group.visible || !beat) return;
    const b = Math.floor(beat.beat ?? 0) + (beat.phase ?? 0);       // the song's beats, a float
    const want = this.pick(beat);
    if (!this.cur || want !== this.cur.name) {
      this.prev = this.cur;
      this.cur = { name: want, start: Math.round(b) };              // (on the beat: sections start on bars)
      this.fadeAt = this.prev ? b : -Infinity;
    }
    const w = THREE.MathUtils.clamp((b - this.fadeAt) / FADE, 0, 1);
    if (w >= 1) this.prev = null;
    for (const [name, d] of Object.entries(this.actions)) {
      const on = name === this.cur.name ? w : this.prev && name === this.prev.name ? 1 - w : 0;
      d.a.setEffectiveWeight(on);
      if (!on) continue;
      const start = name === this.cur.name ? this.cur.start : this.prev.start;
      d.a.time = THREE.MathUtils.euclideanModulo(b - start, d.beats) * d.per;
    }
    this.mixer.update(0);
  }
}
