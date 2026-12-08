// Sound, as in the Unreal level:
//  the pager   the far page / near alert crossfaded on distance (all alert by 2.5 m, all page from 5 m, the page half
//              by 8 m, 18 % by 11.5 m, nothing by 16 m); with a wall or floor between, -30 dB and lowpassed at 400 Hz
//  the player  footsteps (a random take, never the last two, a little pitch and gain), landing, breathing: the
//              running breath builds the longer you run (its heavy end loops), a calm breath when you stop
//  rooms       reverb: hallways 1.3 s, basement 4 s and dark, the pool wing 3.2 s and bright
import * as THREE from 'three';

const FILES = ['SW_Pager_Far', 'SW_Pager_Near', 'SW_Breath_Run', 'SW_Breath_Idle',
  ...[1, 2, 3].map((i) => `SW_Land_0${i}`),
  ...Array.from({ length: 10 }, (_, i) => `SW_Step_Run_${String(i + 1).padStart(2, '0')}`),
  ...Array.from({ length: 8 }, (_, i) => `SW_Step_Walk_${String(i + 1).padStart(2, '0')}`)];

const smooth = (param, v, ctx, tc = 0.05) => param.setTargetAtTime(v, ctx.currentTime, tc);

function farCurve(d) {      // the page's level by distance (m)
  const k = [[0, 1], [5, 1], [8, 0.5], [11.5, 0.18], [16, 0]];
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

export class Sound {
  async init() {
    const ctx = this.ctx = new AudioContext();
    this.buf = {};
    await Promise.all(FILES.map(async (f) => {
      const data = await fetch(`${import.meta.env.BASE_URL}assets/audio/${f}.m4a`).then((r) => r.arrayBuffer());
      this.buf[f] = await ctx.decodeAudioData(data);
    }));
    this.loop = await fetch(import.meta.env.BASE_URL + 'assets/audio/SW_Breath_Run.json').then((r) => r.json());

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);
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
    this.occl.connect(this.occlGain).connect(this.panner).connect(this.bus);
    this.far = this.loopSource('SW_Pager_Far', this.occl);
    this.near = this.loopSource('SW_Pager_Near', this.occl);

    this.lastSteps = [];
    this.exertion = 0;          // seconds of running, decaying at rest: where the running breath picks up
    this.breath = null;
    this.calmAt = 0;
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
    smooth(this.far.gain, Math.sin(k * Math.PI / 2) * farCurve(d) * 0.55, ctx);
    smooth(this.near.gain, Math.cos(k * Math.PI / 2) * 0.55, ctx);
    if (d < 16) {
      const dir = c.clone().sub(p);
      const ray = new THREE.Raycaster(p, dir.normalize(), 0, d - 0.9);
      ray.firstHitOnly = true;
      const blocked = ray.intersectObject(world.collider).length > 0;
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
      smooth(g.gain, 0.8, ctx, 0.2);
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
      this.oneShot('SW_Breath_Idle', 0.35 + Math.min(this.exertion / 40, 1) * 0.4);
      this.calmAt = ctx.currentTime + 2.5 + Math.random() * 2;
    }

    // rooms
    for (const [name, g] of Object.entries(this.rooms)) {
      smooth(g.gain, name === room ? { hall: 0.22, basement: 0.32, pool: 0.3 }[name] : 0, ctx, 0.4);
    }
  }
}
