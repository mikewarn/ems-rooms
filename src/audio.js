// Sound, as in the Unreal level:
//  the pager   the far page / near alert crossfaded on distance (all alert by 2.5 m, all page from 5 m, the page half
//              by 10 m, 18 % by 17 m, nothing by 25 m: user, 2026-12-08, heard from further than the Unreal level's 16 m);
//              with a wall or floor between, -30 dB and lowpassed at 400 Hz
//  the player  footsteps (a random take, never the last two, a little pitch and gain), landing, breathing: the
//              running breath builds the longer you run (its heavy end loops), a calm breath when you stop
//  rooms       reverb: hallways 1.3 s, basement 4 s and dark, the pool wing 3.2 s and bright
//  doors       a locked door's handle rattled (synthesised): a patient room's latch, a utility room's heavy steel, a
//              psych ward room's steel door on a heavy lever latch
//  music       music.js: the user's two tracks, one after the other, ducked under the pager's tones and the death card
//  refusals    (synthesised) a clipboard picked up, thrown, clattering, hitting the pager (a thwack and its tones
//              glitching out while it's stunned); the pager exploding; a warm chord when you've won
//  cheering    the user's "Kids Cheering" (SW_Cheer.m4a) the moment you're in the break room
import * as THREE from 'three';
import { Music } from './music.js';

const FILES = ['SW_Pager_Far', 'SW_Pager_Near', 'SW_Breath_Run', 'SW_Breath_Idle', 'SW_Cheer',
  ...[1, 2, 3].map((i) => `SW_Land_0${i}`),
  ...Array.from({ length: 10 }, (_, i) => `SW_Step_Run_${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 8 }, (_, i) => `SW_Step_Walk_${String(i + 1).padStart(2, '0')}`)];

// the cheering when you've won (cheer()): the user's file peaks at -0.6 dBFS, so -3 dB; and how long the music ducks
// under it (it's 5 s, the last 0.7 s silent)
const CHEER = 0.7;
const CHEER_LEN = 4.3;

// the running breath's level (user, 2026-12-08: "lower the breathing volume a little bit": 0.8 then 0.57, -3 dB;
// 2026-12-10: "lower the volume of the breathing to about half": 0.285, -6 dB more); the calm breath follows it
const BREATH = 0.285;

const smooth = (param, v, ctx, tc = 0.05) => param.setTargetAtTime(v, ctx.currentTime, tc);

const RANGE = 25;           // m: the pager isn't heard past this

function farCurve(d) {      // the page's level by distance (m)
  const k = [[0, 1], [5, 1], [10, 0.5], [17, 0.18], [RANGE, 0]];
  for (let i = 1; i < k.length; i++) {
    if (d <= k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * (d - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
  }
  return 0;
}

function impulse(ctx, seconds, dark) {
  const n = Math.floor(seconds * ctx.sampleRate);
  const ir = ctx.createBuffer(2, n, ctx.sampleRate);
  const a = Math.exp(-2 * Math.PI * dark / ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      lp = lp * a + (Math.random() * 2 - 1) * (1 - a);
      d[i] = i < 0.012 * ctx.sampleRate ? 0 : lp * Math.exp(-6.9 * i / n) * 3;
    }
  }
  return ir;
}

function noise(ctx, seconds) {
  const b = ctx.createBuffer(1, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

// a locked door's handle tried: a few quick clacks (the latch against its keeper, the leaf knocking in its frame), each a
// noise burst through resonant bandpasses (the metal's modes) over a low knock, with a short ring of the hardware. A
// patient room's lever is light and quick; a utility room's steel door lower, slower and clunkier; the psych ward's
// (upstairs) between them: a steel leaf like the utility rooms' on a heavy lever latch, a little brighter and quicker
const DOORS = {
  patient: { modes: [[900, 8, 0.6], [1900, 14, 1], [3100, 22, 0.7], [4700, 28, 0.3]], ring: [2600, 0.05],
    knock: [240, 0.04, 2.2], hits: [3, 5], gap: [0.04, 0.05], burst: 0.022, gain: 0.55 },
  utility: { modes: [[430, 7, 1], [800, 12, 0.8], [1400, 16, 0.5], [2400, 20, 0.25]], ring: [610, 0.16],
    knock: [110, 0.1, 2.8], hits: [2, 3], gap: [0.08, 0.08], burst: 0.045, gain: 1.1 },
  ward: { modes: [[560, 7, 1], [1150, 12, 0.85], [2000, 16, 0.55], [3300, 22, 0.25]], ring: [900, 0.12],
    knock: [130, 0.09, 2.6], hits: [2, 4], gap: [0.06, 0.07], burst: 0.038, gain: 0.95 },
  // the break room's door unlocking: the latch drawn back, then the handle (two clacks, a heavier knock)
  unlock: { modes: [[700, 8, 0.7], [1500, 12, 1], [2600, 18, 0.6]], ring: [1800, 0.08],
    knock: [180, 0.08, 3.0], hits: [2, 2], gap: [0.11, 0.02], burst: 0.03, gain: 0.6 },
};

export function rattle(ctx, dest, noiseBuf, kind, when) {
  const k = DOORS[kind] || DOORS.patient;
  const out = ctx.createGain();
  out.gain.value = k.gain;
  out.connect(dest);
  const n = k.hits[0] + Math.floor(Math.random() * (k.hits[1] - k.hits[0] + 1));
  let t = when;
  for (let i = 0; i < n; i++) {
    const amp = i === 0 ? 1 : 0.45 + Math.random() * 0.5;
    const rate = 0.92 + Math.random() * 0.16;
    // the clack
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(amp, t + 0.001);
    env.gain.exponentialRampToValueAtTime(0.001, t + k.burst);
    src.connect(env);
    for (const [f, q, g] of k.modes) {
      const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: f * rate, Q: q });
      env.connect(bp).connect(new GainNode(ctx, { gain: g * Math.sqrt(q) * 1.6 })).connect(out);
    }
    // the knock: the same burst, low and longer
    const kn = ctx.createGain();
    kn.gain.setValueAtTime(0, t);
    kn.gain.linearRampToValueAtTime(amp * k.knock[2], t + 0.002);
    kn.gain.exponentialRampToValueAtTime(0.001, t + k.knock[1]);
    src.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: k.knock[0], Q: 2 })).connect(kn).connect(out);
    src.start(t, Math.random() * 0.8, k.knock[1] + 0.05);
    // the ring
    const osc = new OscillatorNode(ctx, { type: 'sine', frequency: k.ring[0] * rate });
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0, t);
    rg.gain.linearRampToValueAtTime(amp * 0.08, t + 0.002);
    rg.gain.exponentialRampToValueAtTime(0.0005, t + k.ring[1]);
    osc.connect(rg).connect(out);
    osc.start(t);
    osc.stop(t + k.ring[1] + 0.02);
    t += k.gap[0] + Math.random() * k.gap[1];
  }
}

export class Sound {
  async init() {
    const ctx = this.ctx = new AudioContext();
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);
    // the music first, while this is still inside the tap or click that started it (iOS)
    try {
      this.music = new Music(ctx, this.master);
    } catch (e) {
      console.warn('music:', e);
    }
    this.musicDuck = 0;         // ctx time until which the death card holds it down
    this.buf = {};
    await Promise.all(FILES.map(async (f) => {
      const data = await fetch(`${import.meta.env.BASE_URL}assets/audio/${f}.m4a`).then((r) => r.arrayBuffer());
      this.buf[f] = await ctx.decodeAudioData(data);
    }));
    this.loop = await fetch(import.meta.env.BASE_URL + 'assets/audio/SW_Breath_Run.json').then((r) => r.json());
    // rooms: a dry path and three reverbs, faded by where the player is
    this.bus = ctx.createGain();
    this.bus.connect(this.master);
    this.rooms = {};
    for (const [name, secs, dark] of [['hall', 1.3, 6000], ['basement', 4, 2500], ['pool', 3.2, 7000]]) {
      const conv = ctx.createConvolver();
      conv.buffer = impulse(ctx, secs, dark);
      const g = ctx.createGain();
      g.gain.value = 0;
      this.bus.connect(conv).connect(g).connect(this.master);
      this.rooms[name] = g;
    }

    // the pager: two loops -> a crossfade -> occlusion (gain + lowpass) -> a panner at the pager
    this.panner = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'linear', refDistance: 1,
      maxDistance: 1000, rolloffFactor: 0 });
    this.occl = ctx.createBiquadFilter();
    this.occl.type = 'lowpass';
    this.occl.frequency.value = 20000;
    this.occlGain = ctx.createGain();
    this.pagerOut = ctx.createGain();       // ducked under the death card's alert
    this.pagerFx = ctx.createGain();        // stuttering while it's stunned, silent once it's blown up
    this.occl.connect(this.occlGain).connect(this.panner).connect(this.pagerFx).connect(this.pagerOut).connect(this.bus);
    this.far = this.loopSource('SW_Pager_Far', this.occl);
    this.near = this.loopSource('SW_Pager_Near', this.occl);

    this.noise = noise(ctx, 1);
    this.lastSteps = [];
    this.exertion = 0;          // seconds of running, decaying at rest: where the running breath picks up
    this.breath = null;
    this.calmAt = 0;
    this.ready = true;          // the context exists from the first line of init (for a tap to resume it); the rest now
  }

  loopSource(name, dest) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.buf[name];
    s.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    s.connect(g).connect(dest);
    s.start();
    return g;
  }

  oneShot(name, gain = 1, rate = 1) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.buf[name];
    s.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    s.connect(g).connect(this.bus);
    s.start();
    return s;
  }

  step(kind, wading) {
    const names = kind === 'run' ? 10 : 8;
    let i;
    do i = 1 + Math.floor(Math.random() * names); while (this.lastSteps.includes(i));
    this.lastSteps = [i, ...this.lastSteps].slice(0, 2);
    const name = `SW_Step_${kind === 'run' ? 'Run' : 'Walk'}_${String(i).padStart(2, '0')}`;
    const semis = -1 + Math.random() * 1.8;
    this.oneShot(name, (kind === 'run' ? 0.9 : 0.6) * (0.8 + Math.random() * 0.2) * (wading ? 0.5 : 1),
      2 ** (semis / 12) * (wading ? 0.7 : 1));
  }

  land() { this.oneShot(`SW_Land_0${1 + Math.floor(Math.random() * 3)}`, 0.9); }

  rattle(kind) { rattle(this.ctx, this.bus, this.noise, kind, this.ctx.currentTime + 0.005); }

  // the pieces of the synthesised effects: a filtered noise burst, an enveloped tone (freq may glide to freqEnd)
  burst(t, { dur, gain, freq, freqEnd, q = 1, type = 'bandpass', attack = 0.002, dest = this.bus }) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = new BiquadFilterNode(ctx, { type, frequency: freq, Q: q });
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  tone(t, { dur, gain, freq, freqEnd, type = 'sine', attack = 0.003, dest = this.bus }) {
    const ctx = this.ctx;
    const o = new OscillatorNode(ctx, { type, frequency: freq });
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }

  // how loud something d m away is (no panner for these: they're short)
  // (not near(): this.near is the pager's alert loop)
  falloff(d) { return 1 / (1 + Math.max(0, d - 2) / 6); }

  // a clipboard picked up: the form rustling, the clip snapping
  pickup() {
    const t = this.ctx.currentTime + 0.005;
    this.burst(t, { dur: 0.09, gain: 0.3, freq: 3800, q: 0.8 });
    this.burst(t + 0.07, { dur: 0.13, gain: 0.22, freq: 2500, q: 0.7 });
    this.burst(t + 0.17, { dur: 0.03, gain: 0.7, freq: 3300, q: 7 });
    this.tone(t + 0.17, { dur: 0.05, gain: 0.05, freq: 2900, type: 'square' });
  }

  // thrown: a whoosh
  throwIt() {
    const t = this.ctx.currentTime + 0.005;
    this.burst(t, { dur: 0.32, gain: 0.45, freq: 500, freqEnd: 2200, q: 1.3, attack: 0.08 });
  }

  // against a wall or the floor, d m off: hardboard knocking
  clatter(d) {
    const t = this.ctx.currentTime + 0.005;
    const k = this.falloff(d);
    this.burst(t, { dur: 0.07, gain: 0.8 * k, freq: 900, q: 3 });
    this.burst(t, { dur: 0.05, gain: 0.5 * k, freq: 300, type: 'lowpass', q: 1 });
    this.burst(t + 0.09, { dur: 0.05, gain: 0.35 * k, freq: 1200, q: 3 });
  }

  // into the pager, d m off: a thwack on its plastic, a thump, its electronics glitching down
  stun(d) {
    const t = this.ctx.currentTime + 0.005;
    const k = this.falloff(d);
    this.burst(t, { dur: 0.09, gain: 1.1 * k, freq: 1800, type: 'lowpass', q: 1 });
    this.tone(t, { dur: 0.2, gain: 0.6 * k, freq: 170, freqEnd: 80 });
    const o = this.tone(t + 0.02, { dur: 0.7, gain: 0.09 * k, freq: 1400, type: 'square' });
    for (let i = 0, f = 1400; i < 12; i++, f *= 0.82) o.frequency.setValueAtTime(f * (0.8 + Math.random() * 0.4), t + 0.02 + i * 0.055);
  }

  // it blows up, d m off: a boom rolling down, a sub thump, debris crackling
  explode(d) {
    const t = this.ctx.currentTime + 0.01;
    const k = 0.35 + 0.65 * this.falloff(d / 3);
    const dull = 600 + 2400 * this.falloff(d / 2);        // further off, duller
    this.burst(t, { dur: 2.8, gain: 1.3 * k, freq: dull, freqEnd: 140, type: 'lowpass', q: 0.7, attack: 0.004 });
    this.tone(t, { dur: 1.3, gain: 1.1 * k, freq: 72, freqEnd: 30 });
    for (let i = 0; i < 26; i++) {
      this.burst(t + 0.05 + Math.random() ** 1.6 * 1.4, { dur: 0.012 + Math.random() * 0.02,
        gain: (0.15 + Math.random() * 0.4) * k, freq: Math.min(dull * 1.5, 1000 + Math.random() * 3500), q: 4 });
    }
  }

  // you won: a warm chord swelling and dying away
  win() {
    const t = this.ctx.currentTime + 0.05;
    [261.63, 329.63, 392.0, 523.25, 659.25].forEach((f, i) => {
      for (const det of [-0.12, 0.12]) {
        const o = new OscillatorNode(this.ctx, { type: 'triangle', frequency: f * 2 ** (det / 12) });
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.035, t + 0.5 + i * 0.12);
        g.gain.setTargetAtTime(0, t + 1.6 + i * 0.12, 1.1);
        o.connect(g).connect(this.bus);
        o.start(t);
        o.stop(t + 8);
      }
    });
  }

  // you won, the moment you're in the break room (user 2026-12-10: their "Kids Cheering - Sound Effect (HD)", kept in
  // source/sfx/, SW_Cheer.m4a its AAC copy): in your ears, not placed in the room, the music ducked under it
  cheer() {
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    this.stopCheer();
    const s = ctx.createBufferSource();
    s.buffer = this.buf.SW_Cheer;
    const g = ctx.createGain();
    g.gain.value = CHEER;
    s.connect(g).connect(this.master);
    s.start(t);
    s.onended = () => { if (this.cheering?.s === s) this.cheering = null; };
    this.cheering = { s, g };
    this.musicDuck = Math.max(this.musicDuck, t + CHEER_LEN);
  }

  // a new run before it's done (back out in the hallway, R): it fades out, the music comes back
  stopCheer() {
    const c = this.cheering;
    if (!c) return;
    const t = this.ctx.currentTime;
    c.g.gain.setTargetAtTime(0, t, 0.08);
    c.s.stop(t + 0.5);
    this.cheering = null;
    this.musicDuck = Math.min(this.musicDuck, t);
  }

  unlock() { rattle(this.ctx, this.bus, this.noise, 'unlock', this.ctx.currentTime + 0.005); }

  // dispatched: the pager's alert right in your ears for secs, fading out with the card; its own loops and the
  // breathing hushed meanwhile
  dispatched(secs) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.buf.SW_Pager_Near;
    s.loop = true;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.7, t);
    g.gain.setValueAtTime(0.7, t + secs - 0.7);
    g.gain.linearRampToValueAtTime(0, t + secs);
    s.connect(g).connect(this.master);
    s.start(t);
    s.stop(t + secs + 0.05);
    this.pagerOut.gain.cancelScheduledValues(t);
    this.pagerOut.gain.setTargetAtTime(0, t, 0.03);
    this.musicDuck = t + secs;
    this.pagerOut.gain.setTargetAtTime(1, t + secs, 0.3);
    if (this.breath) {
      smooth(this.breath.g.gain, 0, ctx, 0.08);
      this.breath.s.stop(t + 0.5);
      this.breath = null;
    }
    this.exertion = 0;
    this.calmAt = t + secs + 1.5;
  }

  update(dt, camera, player, world, room) {
    const ctx = this.ctx;
    // listener
    const l = ctx.listener;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const p = camera.position;
    l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
    l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
    l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z;

    // the pager
    const c = world.pager.center;
    this.panner.positionX.value = c.x; this.panner.positionY.value = c.y; this.panner.positionZ.value = c.z;
    const d = p.distanceTo(c);
    const k = THREE.MathUtils.clamp((d - 2.5) / 2.5, 0, 1);       // 0 all alert .. 1 all page
    // stunned: its tones stutter, mostly gone; blown up: silent
    const pg = world.pager;
    if (pg.gone) smooth(this.pagerFx.gain, 0, ctx, 0.01);
    else if (pg.stunned > 0) smooth(this.pagerFx.gain, Math.random() < 0.25 ? 0.5 : 0.03, ctx, 0.01);
    else smooth(this.pagerFx.gain, 1, ctx, 0.15);
    smooth(this.far.gain, Math.sin(k * Math.PI / 2) * farCurve(d) * 0.55, ctx);
    smooth(this.near.gain, Math.cos(k * Math.PI / 2) * 0.55, ctx);
    // the music: down as the pager's tones get loud (all the way by the time it's ~7 m off in sight), and under the
    // death card
    const tones = pg.gone ? 0 : (Math.sin(k * Math.PI / 2) * farCurve(d) + Math.cos(k * Math.PI / 2)) *
      (this.occlGain.gain.value > 0.5 ? 1 : 0.15);
    this.music?.update(ctx.currentTime < this.musicDuck ? 1 : tones / 0.85, this.quiet || 0);
    if (d < RANGE) {
      const dir = c.clone().sub(p);
      const ray = new THREE.Raycaster(p, dir.normalize(), 0, d - 0.9);
      ray.firstHitOnly = true;
      const blocked = ray.intersectObjects([world.collider, world.runCollider].filter(Boolean), false).length > 0;
      smooth(this.occlGain.gain, blocked ? 0.03 : 1, ctx, 0.15);
      smooth(this.occl.frequency, blocked ? 400 : 20000, ctx, 0.15);
    }

    // breathing
    const running = player.moving === 2 && !player.swimming;
    this.exertion = running ? this.exertion + dt : Math.max(0, this.exertion - dt * 1.5);
    if (running && !this.breath) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.buf.SW_Breath_Run;
      s.loop = true;
      s.loopStart = this.loop.loop_start_s;
      s.loopEnd = this.loop.loop_start_s + this.loop.loop_duration_s;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      smooth(g.gain, BREATH, ctx, 0.2);
      s.connect(g).connect(this.bus);
      s.start(0, Math.min(this.exertion, this.loop.loop_start_s));
      this.breath = { s, g };
    } else if (!running && this.breath) {
      const { s, g } = this.breath;
      smooth(g.gain, 0, ctx, 0.35);
      s.stop(ctx.currentTime + 2);
      this.breath = null;
      this.calmAt = ctx.currentTime + 0.8;
    }
    if (!running && !player.swimming && ctx.currentTime > this.calmAt) {
      this.oneShot('SW_Breath_Idle', (0.35 + Math.min(this.exertion / 40, 1) * 0.4) * BREATH / 0.8);
      this.calmAt = ctx.currentTime + 2.5 + Math.random() * 2;
    }

    // rooms
    for (const [name, g] of Object.entries(this.rooms)) {
      smooth(g.gain, name === room ? { hall: 0.22, basement: 0.32, pool: 0.3 }[name] : 0, ctx, 0.4);
    }
  }
}
