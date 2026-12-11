// The ambulance bay's rave: the show tools/rave_bay.py's static bay doesn't hold (user, 2026-12-10: "a high energy EDM
// rave is taking place with flashing lights and people dancing to the BPM of the song", in "a large garage bay",
// "place two of the ambulances ... as parts of the stage"; their song fades in after the player enters the room).
//   the songs    a playlist (PLAYLIST: Work It, then the Thriller remix, round and round), each streamed through Web
//                Audio (an <audio> each, as music.js: decoded whole one'd be ~70 MB), unlocked in the first tap or click
//                (initAudio), started when the player walks in, from where the show's got to, faded in over FADE_IN and
//                out over FADE_OUT when they leave; paused while the AudioContext is; the next one started as one ends
//   the clock    the playlist's time, always running (the lights party before you're in, seen through the doors'
//                panels): a virtual time from the game's start, round and round, while no song's heard; the playing
//                <audio>'s own while one is (smoothed: it reports in steps), less the output latency. Each song's beat
//                map (<name>.json: bpm, the first beat and downbeat, per bar loud / kick / top; the Thriller remix's
//                parts by hand) is turned into sections (intro, groove, breakdown, build, drop, outro; each with a part's
//                name); beat() hands the clock to anything else that moves to the music (the dancers, the DJ)
//   the lights   each song its own programme (PROGRAMS: the rave's, and the Thriller remix's: moonlight searchlights,
//                lightning, spotlights on the lead zombie, blood red and toxic green, a graveyard on the LED wall);
//                moving heads hung under the truss (pan / tilt patterns by section, locked to the bars) and their beams
//                (additive cones, soft-edged, through the haze) with soft spots where they land; lasers (fans, sheets,
//                cones and scans of thin lines, a dot where each lands); the LED wall's picture (a shader: the Star of
//                Life, an ECG trace, a tunnel, bars, chevrons, ...; the song's artist and title every so often, user
//                2026-12-10: "Id like to use this to try and get traffic to smaller artists"); the strobes (short, never
//                more than 3 flashes a second, none with prefers-reduced-motion); the bay's own emissive slots
//                (materialFor: RaveStrip, RaveStrobe, RaveCDJ, RaveWash, RaveLens); the washes' colour and level, for
//                the game's real lights (world.js); the ambulances (assets/ambulance.glb, two of them on the stage) and
//                their emergency lamps (Lamp_<group>_<colour>, cloned per vehicle) flashing on the beat
// It adds no lights of its own (each would recompile and slow every material in the game) and casts no shadows: ~8 draw
// calls, the ambulances' own primitives on top. Positions in layout.bay are Unreal's cm (x, y on the floor, z up).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BRAND_GLSL, brandUniforms } from './ledbrand.js';

const BASE = import.meta.env.BASE_URL;
const RAVE_DIR = `${BASE}assets/audio/rave/`;
const AMBULANCE_URL = `${BASE}assets/ambulance.glb`;
// the playlist, in order, round and round (user 2026-12-10: Enzo's "Work It"; then the Thriller remix, "create a dance
// routine and light animation specifically for this remix of thriller"): public/assets/audio/rave/<name>.m4a and
// .json (its beat map, tools/make_rave_audio.py); the light show each gets (PROGRAMS); until its beat map's in, what
// it said 2026-12-10
export const PLAYLIST = [
  { name: 'work_it', program: 'rave', artist: 'Enzo', title: 'Work It',
    map: { bpm: 128.0005, beat0: 0.0508, down0: 0.5196, bpb: 4, duration: 204.661 } },
  { name: 'thriller', program: 'thriller', artist: 'Michael Jackson', title: 'Thriller (James Egbert Remix)',
    map: { bpm: 127.998, beat0: 0.1112, down0: 0.1112, bpb: 4, duration: 307.6 } },
];

// ---- the song
const SONG_GAIN = 0.5;      // at full (it's mastered loud: ~-8 dB RMS in the drops; the game's music sits ~-29 dB); each
                            // song times its own gain (the beat map's: as loud as Work It)
const FADE_IN = 3;          // s, once the player's in
const FADE_OUT = 1.5;       // s, once they've left (then it's paused)
const RESYNC = 0.04;        // s: the clock re-anchors on the <audio>'s time when it's drifted further than this
const SLEW = 0.35;          // s: the clock eases from the virtual time onto the song's as the song starts
const LEAD = 0.08;          // s: the song's started this far ahead of the clock (about how long it takes to start)
const TITLE_AT_START = 4;   // s the artist and title stay on the LED wall as the song starts

// (The beat map as make_rave_audio.py first wrote it had its bars a beat early and its beats ~25 ms early: measured off
// the audio here, 2026-12-10, every change of section, the drops at 23.0, 68.0 and 173.0 s, the breakdown at 113.0 s,
// fell 28 ms after one of its beats 1 mod 4. Fixed at the source the same day: first beat 0.0508, downbeat 0.5196.)

// ---- the lights
const STROBE_GAP = 1 / 3;   // s between two strobe flashes at least (photosensitivity: at most 3 a second)
const FLASH = 0.04;         // s a flash is at full, then a 30 ms tail
const STROBE_NITS = 900;    // the strobe bars' faces at a flash (emissive, scene units before the exposure)
const BEAM_GAIN = 9;        // a beam's core seen side on, scene units (ACES at exposure 0.02: a clear coloured shaft)
const LENS_NITS = 260;      // a head's lens (blooms: the bloom's threshold is 40)
const SPOT_GAIN = 5;        // a beam's spot where it lands, for a 0.5 m spot
const LASER_NITS = 160;     // a laser line's core
const LED_NITS = 20;        // the LED wall's picture at full (its white peaks bloom on the kick)
const LOGO_NITS = 6;        // the booth's badge, lit from behind a little (a light box)
// the ambulances' lamps lit (emissive intensity; user 2026-12-10: "make the lights on the ambulance a little brighter":
// 1.5 x what they were, the reds and blues purer so that ACES doesn't turn them salmon and lilac)
const LAMP = { red: 38, white: 90, blue: 75, amber: 45 };
const LAMP_TINT = { red: [1, 0.005, 0.005], white: [1, 1, 1], blue: [0.02, 0.15, 1], amber: [1, 0.45, 0] };
// and their light through the haze ("give them light rays similar to the ones on the ceiling"): a wide shaft out of
// each warning lamp (the upper corners' red / white pairs, the front and rear rows), flashing with it, tipped down,
// held still (user 2026-12-10: no sweeping); on a phone not the front row's, which face the back wall
const AMB_GROUPS = new Set(['left', 'right', 'front', 'rear']);
const AMB_BEAMS = 64;       // at most, both vehicles
const AMB_HALF = Math.tan(THREE.MathUtils.degToRad(11));   // a flasher's spread: 22 deg across
const AMB_TILT = THREE.MathUtils.degToRad(11);              // down from level
const AMB_GAIN = 0.9;       // a shaft at its lamp's full, as a head's beam's level
const AMB_WHITE = 0.4;      // the white lamps' shafts (as bright as the red ones' look, not 3 x)
const PRISM = 3;            // beams a rear head throws through its prism in the drops
const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

// colours (linear): the heads and washes take two at a time (A, B) by section and phrase
const COL = {
  red: [1, 0.03, 0.02], blue: [0.03, 0.12, 1], cyan: [0, 0.7, 1], magenta: [1, 0.03, 0.55], purple: [0.5, 0.05, 1],
  amber: [1, 0.42, 0.03], white: [1, 0.92, 0.85], cold: [0.7, 0.82, 1], green: [0.08, 1, 0.12], pink: [1, 0.2, 0.45],
  uv: [0.22, 0.02, 1], yellow: [1, 0.8, 0.02],
  // the Thriller remix's
  blood: [0.8, 0, 0.015], toxic: [0.3, 1, 0.03], moon: [0.5, 0.62, 1], violet: [0.33, 0.02, 0.85], orange: [1, 0.2, 0],
  bone: [0.95, 0.86, 0.66],
};
const PALETTES = {
  intro: [['blue', 'purple'], ['uv', 'cyan']],
  groove: [['cyan', 'magenta'], ['blue', 'amber'], ['purple', 'cyan']],
  breakdown: [['uv', 'blue'], ['purple', 'magenta']],
  build: [['cold', 'blue'], ['white', 'cyan']],
  drop: [['red', 'white'], ['blue', 'white'], ['magenta', 'cyan'], ['amber', 'red'], ['cyan', 'blue'],
    ['white', 'magenta'], ['green', 'cyan'], ['red', 'blue']],
  outro: [['blue', 'purple']],
};
const LASER_COLS = { groove: ['green', 'cyan'], breakdown: ['blue', 'cyan'], build: ['green', 'cyan'],
  drop: ['green', 'red', 'cyan', 'magenta', 'blue', 'yellow'], intro: ['green'], outro: ['green'] };
// the programme: what the heads, the lasers and the LED wall do, by section, a phrase at a time (a drop's phrase is 4
// bars, anything else's 8)
const HEADS = { intro: ['drift', 'wave'], groove: ['wave', 'drift'], breakdown: ['sky', 'drift'], build: ['build'],
  drop: ['breathe', 'sweep', 'cross', 'circle', 'wave', 'focus'], outro: ['drift'] };
const LASERS = { intro: [null], groove: ['fan'], breakdown: ['sheet'], build: ['fan'],
  drop: ['fan', 'cone', 'sheet', 'scan', 'fan', 'chase'], outro: [null] };
// the LED wall's scenes (the shader's uScene): 0 ECG, 1 Star of Life, 2 tunnel, 3 bars, 4 chevrons, 5 checker, 6 plasma,
// 7 burst (8-11 the Thriller remix's, below); 20-25 Burnout Badge Co's (src/ledbrand.js; user 2026-12-10: "make visuals
// for the LED sign in the background that have colors and elements that support this logo"): 20 the crest (the full
// logo), 21 the badge with its wings, 22 a hexagon hive, 23 the crossed swords, 24 the Star of Life beating, 25 the
// wordmark's banners. A drop opens on the badge
const LED = { intro: [0, 20, 1], groove: [3, 22, 0, 25], breakdown: [6, 24, 1, 20], build: [2, 22],
  drop: [21, 1, 4, 23, 3, 7, 25, 5, 2, 0], outro: [20, 1] };
const LED_GENTLE = { 5: 6, 7: 1, 10: 8 };   // with prefers-reduced-motion: no checker flipping each beat, no bursts, no storm
// how bright and lively each kind of section is
const ENERGY = { intro: 0.3, groove: 0.45, breakdown: 0.2, build: 0.45, drop: 1, outro: 0.3 };
const PULSE = { intro: 0.5, groove: 0.7, breakdown: 0.3, build: 0.8, drop: 1, outro: 0.3 };    // the kick's flash on them

// each song's show (PLAYLIST's program): the tables above are the rave's (by section); the Thriller remix's are by its
// parts (user 2026-12-10: "create a dance routine and light animation specifically for this remix of thriller"): the
// heads as moonlit searchlights while the zombies gather, all on the lead zombie for the hits (pin), raking across the
// line with their claws, a head on each dancer (crowd); green laser mist low over the floor; lightning (the strobes,
// once and again dimmer); blood red, toxic green, violet and moonlight; on the LED wall a graveyard under a full moon,
// eyes in the dark, a storm, the monitor flatlining (8-11)
const PROGRAMS = {
  rave: { name: 'rave', palettes: PALETTES, laserCols: LASER_COLS, heads: HEADS, lasers: LASERS, led: LED,
    energy: ENERGY, pulse: PULSE },
  thriller: {
    name: 'thriller',
    palettes: {
      rise: [['moon', 'violet']], creep: [['toxic', 'violet'], ['moon', 'blood']], hush: [['blood', 'moon']],
      hit: [['bone', 'blood']], claw: [['blood', 'toxic'], ['violet', 'toxic']], shake: [['orange', 'violet'], ['blood', 'moon']],
      verse: [['toxic', 'violet'], ['violet', 'moon']], verse2: [['blood', 'violet'], ['orange', 'blood']],
      chorus: [['blood', 'bone'], ['toxic', 'blood']], interlude: [['violet', 'moon'], ['toxic', 'violet']],
      bridge: [['violet', 'moon']], climb: [['blood', 'moon'], ['bone', 'blood']],
      finale: [['blood', 'toxic'], ['bone', 'violet'], ['toxic', 'blood'], ['orange', 'blood']],
      outro: [['moon', 'violet']], default: [['blood', 'violet']],
    },
    heads: { rise: ['search'], creep: ['search', 'drift'], hush: ['pin'], hit: ['pin'], claw: ['rake', 'cross'],
      shake: ['circle', 'crowd'], verse: ['crowd', 'search'], verse2: ['wave', 'crowd'], chorus: ['pin', 'breathe', 'circle'],
      interlude: ['search', 'sky'], bridge: ['sky', 'drift'], climb: ['build'], finale: ['pin', 'rake', 'cross', 'crowd'],
      outro: ['search'], default: ['drift'] },
    lasers: { rise: [null], creep: ['mist'], hush: [null], hit: ['cone'], claw: ['fan', 'scan'], shake: ['chase', 'sheet'],
      verse: ['mist'], verse2: ['mist', 'sheet'], chorus: ['fan', 'cone'], interlude: ['mist'], bridge: ['mist'],
      climb: ['fan'], finale: ['fan', 'cone', 'scan', 'chase'], outro: ['mist'], default: ['mist'] },
    laserCols: { hit: ['blood'], claw: ['toxic', 'blood'], shake: ['violet', 'toxic'], chorus: ['blood', 'toxic'],
      finale: ['toxic', 'blood', 'violet', 'toxic'], default: ['toxic'] },
    led: { rise: [11, 8], creep: [8, 9], hush: [11], hit: [10], claw: [9, 7], shake: [10, 6], verse: [8, 9],
      verse2: [6, 9], chorus: [11, 7], interlude: [9, 8], bridge: [8], climb: [2], finale: [10, 9, 7, 11], outro: [8, 20],
      default: [8] },
    energy: { intro: 0.25, groove: 0.55, breakdown: 0.25, build: 0.45, drop: 1, outro: 0.3 },
    pulse: { intro: 0.35, groove: 0.7, breakdown: 0.3, build: 0.8, drop: 1, outro: 0.3 },
  },
};
// a programme's list for this part of the song: by its part, else its section's kind
const pick = (table, st) => table[st.part] || table[st.section] || table.default || Object.values(table)[0];

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const tri = (x) => 1 - 4 * Math.abs(x - Math.floor(x) - 0.5);        // -1 .. 1 .. -1 over each unit
const mod2 = (x) => ((x % 2) + 2) % 2;
// Unreal metres (x, y on the floor, z up) into a three.js vector
const U = (v, x, y, z) => v.set(x, z, y);

// the beat map's bars as sections: drops where they're loud; the bars before a drop its build (8 at most); between the
// drops, 4-bar phrases quiet on average a breakdown, else a groove; before the first drop's build the intro, after the
// last drop the outro. Per bar: { kind, start, len, id } (the section's first bar, its length, its number)
function sections(bars) {
  const n = bars.length;
  const drop = bars.map((b) => b[0] >= 0.8);
  const kind = new Array(n);
  for (let i = 0; i < n;) {
    let j = i;
    while (j < n && drop[j] === drop[i]) j++;
    if (drop[i]) kind.fill('drop', i, j);
    else {
      const build = j < n ? Math.min(8, j - i) : 0;
      for (let k = i; k < j; k++) {
        if (k >= j - build) kind[k] = 'build';
        else if (i === 0) kind[k] = 'intro';
        else if (j === n) kind[k] = 'outro';
        else {
          const p0 = i + 4 * Math.floor((k - i) / 4);
          const p1 = Math.min(p0 + 4, j - build);
          let s = 0;
          for (let q = p0; q < p1; q++) s += bars[q][0];
          kind[k] = s / (p1 - p0) < 0.25 ? 'breakdown' : 'groove';
        }
      }
    }
    i = j;
  }
  const out = [];
  let id = -1;
  for (let i = 0; i < n;) {
    let j = i;
    while (j < n && kind[j] === kind[i]) j++;
    id++;
    for (let k = i; k < j; k++) out.push({ kind: kind[i], start: i, len: j - i, id });
    i = j;
  }
  return out;
}

// a song's parts by hand (its beat map's `sections`: [first bar, kind, part], the Thriller remix's), per bar as above
function authored(list, nBars) {
  const out = [];
  list.forEach(([start, kind, part], k) => {
    const end = k + 1 < list.length ? list[k + 1][0] : Math.max(nBars, start + 1);
    for (let b = start; b < end; b++) out[b] = { kind, start, len: end - start, id: k, part };
  });
  return out;
}

export class Rave {
  // scene: the game's; bay: layout.bay; u2t: Unreal cm -> three.js; materialFor: materials.js's; gltf: a GLTFLoader with
  // Draco set (for the ambulances; none loaded without it); touch: a phone (fewer beams and lasers); washes: the
  // wash fixtures' { color, level } for world.js's real lights (made here if not given: this.washes); reduced: force
  // prefers-reduced-motion on or off (testing; else the browser's)
  constructor({ scene, bay, u2t, materialFor, gltf = null, touch = false, washes = null, reduced = null }) {
    this.bay = bay;
    this.u2t = u2t;
    this.touch = touch;
    this.fog = scene.fog;
    this.group = new THREE.Group();
    this.group.name = 'rave';
    scene.add(this.group);
    if (reduced === null) {
      const mq = matchMedia('(prefers-reduced-motion: reduce)');
      this.reduced = mq.matches;
      mq.addEventListener?.('change', () => { this.reduced = mq.matches; });
    } else this.reduced = reduced;

    // the songs and the clock
    this.songs = PLAYLIST.map((q) => ({ name: q.name, program: q.program, url: `${RAVE_DIR}${q.name}.m4a`,
      map: { ...q.map }, bars: [], info: [], gain: 1, start: 0,
      meta: { artist: q.artist, title: q.title } }));
    this._times();
    this.cur = 0;               // the song the clock's in
    this.song = this.songs[0].meta;     // its artist, title, cover, link
    this.prog = PROGRAMS[this.songs[0].program];
    this.level = 0;             // the song's fade, 0 .. 1 (its gain is SONG_GAIN times this)
    this.playing = false;       // the song's audible, fading in or at full
    this.onSongStart = null;    // called each time a song starts fading in, and when the next starts while you're in
    this.ctx = null;
    this.gain = null;
    this.vt = 0;                // the clock: the playlist's time (s), heard
    // where the Thriller remix's lights find the dancers (main.js sets them: three.js positions, their feet): the lead
    // zombie, and all of them
    this.focus = null;
    this.spots = [];
    this.want = false;          // the player's in: the song should be playing
    this.inside = false;
    this.live = false;          // the clock's following the <audio>
    this.lastCt = -1;
    this.anchorSong = 0;
    this.anchorWall = 0;
    this.offset = 0;            // the clock less the song's heard time, eased away
    this.startedAt = -1e9;      // performance.now() / 1000 the song last started fading in
    this.st = { time: 0, beat: 0, bar: 0, phase: 0, barPhase: 0, loud: 0, kick: 0, top: 0, energy: 0, pulse: 0,
      section: 'intro', part: 'intro', sectionBar: 0, sectionLen: 1, bpm: 128, playing: false, song: 'work_it' };

    // the show's state
    this.flashAt = -1e9;        // wall time of the last strobe flash
    this.flashGain = 1;         // how bright it was (a lightning's second flash is dimmer)
    this.afterAt = 0;           // wall time of a lightning's second flash to come (0: none)
    this.lastBeat = null;       // the last whole beat seen (strobe cues)
    this.headPat = null;
    this.headPrev = null;
    this.headSwitch = -1e9;
    this.washes = washes || [];
    bay.washes.forEach((_, i) => {
      const w = this.washes[i] ||= {};
      w.color ||= new THREE.Color();
      w.level ??= 0;
    });

    this.slots = Object.fromEntries(['RaveStrip', 'RaveStrobe', 'RaveCDJ', 'RaveWash', 'RaveLens']
      .map((s) => [s, materialFor(s)]));
    this.slots.RaveStrobe.emissive?.setRGB(1, 0.97, 0.92);
    this.slots.RaveCDJ.emissive?.setRGB(0.25, 0.75, 1, THREE.LinearSRGBColorSpace);

    this.uFog = { value: 0 };
    this.vehicles = [];
    this._room();
    this._heads();
    this._beams();
    this._lasers();
    this._screen();
    this._boothLogo();
    this.ready = Promise.all([this._loadMaps(), this._loadAmbulances(gltf)]);

    // scratch
    this._v = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
    this._n = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._q2 = new THREE.Quaternion();
    this._m = new THREE.Matrix4();
    this._s = new THREE.Vector3(1, 1, 1);
    this._c = new THREE.Color();
    this._ca = new THREE.Color();
    this._cb = new THREE.Color();
    this._cl = new THREE.Color();
  }

  // ---------------------------------------------------------------------------------------------------------- audio

  // inside the first tap or click (Sound.init): the playlist's one <audio> and its way into the graph, played and paused
  // straight away, muted, so iOS lets it start later (when the player walks in, when the next song starts) without a
  // tap. One element for every song, its src the song the clock's in (user 2026-12-10, after the second song: "they
  // both start playing when i play the game on my phone, but not on my computer": an <audio> per song, each unlocked
  // that way, could be left playing on a phone, and they shared the gain). It's muted whenever it isn't meant to be
  // heard, and paused again if it starts playing when it shouldn't
  initAudio(ctx, dest) {
    if (this.gain) return;
    this.ctx = ctx;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(dest);
    const el = this.audio = new Audio();
    el.preload = 'auto';
    el.loop = false;
    el.playsInline = true;
    this.audioSong = this.cur;
    el.src = this.songs[this.cur].url;
    ctx.createMediaElementSource(el).connect(this.gain);
    el.addEventListener('playing', () => { if (!this._wanted()) el.pause(); });
    el.muted = true;
    this.unlocking = true;
    const unlocked = () => {
      this.unlocking = false;
      if (!this._wanted()) el.pause();
      if (this.want && ctx.state === 'running') this._play();
    };
    const p = el.play();
    if (p) {
      p.then(() => { el.pause(); unlocked(); }).catch((e) => {
        if (e.name !== 'AbortError') console.warn('rave: the song couldn\'t be unlocked:', e.message);
        unlocked();
      });
    } else {
      el.pause();
      unlocked();
    }
    // the game pauses by suspending the context: an <audio> would play on unheard (and come back further on)
    ctx.addEventListener('statechange', () => {
      if (this.unlocking) return;
      if (ctx.state === 'running') {
        if (this._wanted() && el.paused) this._play();
      } else if (!el.paused) el.pause();
    });
    if (this.inside) this._enter();
  }

  // should the song be heard: you're in (or it's fading out after you), and the game's running
  _wanted() {
    return !this.unlocking && (this.want || this.level > 0) && this.ctx?.state === 'running';
  }

  // the <audio>, if it holds the song the clock's in
  _el() {
    return this.audio && this.audioSong === this.cur ? this.audio : null;
  }

  get el() {                    // (the harness's lock check)
    return this.audio || null;
  }

  // the <audio> of the song the clock's in, from where the clock is (and a little ahead: it takes about LEAD to start);
  // any other stopped
  _play() {
    const song = this.songs[this.cur];
    const el = this.audio;
    if (!el || this.ctx.state !== 'running') return;
    if (this.audioSong !== this.cur) {          // (another song's in it: this one's loaded)
      el.pause();
      this.audioSong = this.cur;
      el.src = song.url;
    }
    el.muted = false;
    const to = THREE.MathUtils.clamp(this.vt - song.start + LEAD, 0, Math.max(0, song.map.duration - 0.05));
    const seek = () => { try { el.currentTime = to; } catch { /* not seekable yet */ } };
    el.preload = 'auto';
    if (el.readyState >= 1) seek();
    else el.addEventListener('loadedmetadata', seek, { once: true });
    this.live = false;
    this.lastCt = -1;
    el.play().catch((e) => { if (e.name !== 'AbortError') console.warn(`rave: ${song.name} didn't start:`, e.message); });
  }

  _enter() {
    this.want = true;
    const el = this.audio;
    if (!el) return;
    const paused = el.paused || this.audioSong !== this.cur;
    if (this.level <= 0 || paused) {
      this.startedAt = performance.now() / 1000;
      try { this.onSongStart?.(this.song); } catch (e) { console.error(e); }
    }
    if (paused && !this.unlocking) this._play();
  }

  _leave() {
    this.want = false;          // (faded out in update, then paused)
  }

  _wrap(s) {
    const d = this.total;
    return ((s % d) + d) % d;
  }

  // each song's place in the playlist (from the durations)
  _times() {
    let t = 0;
    for (const s of this.songs) {
      s.start = t;
      t += s.map.duration;
    }
    this.total = t;
  }

  // the song the clock's in now: on a change, the one before stopped, the next started if you're in (and its card)
  _locate() {
    let i = this.songs.findIndex((s) => this.vt >= s.start && this.vt < s.start + s.map.duration);
    if (i < 0) i = 0;
    if (i === this.cur) return;
    this.cur = i;
    const song = this.songs[i];
    this.song = song.meta;
    this.prog = PROGRAMS[song.program] || PROGRAMS.rave;
    this.headPat = this.headPrev = null;
    this.live = false;
    this.lastCt = -1;
    this.offset = 0;
    this._drawTitle();
    if (this.audio && !this.audio.paused) this.audio.pause();      // (the song before: ended, or skipped past)
    if (this.want && this.audio && !this.unlocking && this.ctx?.state === 'running') {
      this.startedAt = performance.now() / 1000;
      try { this.onSongStart?.(this.song); } catch (e) { console.error(e); }
      this._play();
    }
  }

  // the clock: the playlist's heard time. Follows the playing <audio> while it's running (its currentTime moves in
  // steps: predicted from the last anchor, re-anchored past RESYNC, nudged toward it otherwise), else runs on by itself;
  // at a song's end, on into the next
  _clock(dt) {
    const song = this.songs[this.cur];
    const el = this._el();
    const running = el && !this.unlocking && this.ctx.state === 'running' && !el.paused && !el.seeking &&
      el.readyState >= 3;
    if (!running) {
      this.live = false;
      this.lastCt = -1;
      this.vt = this._wrap(this.vt + dt);
      this._locate();
      return;
    }
    const now = performance.now() / 1000;
    const ct = el.currentTime;
    const lat = Math.min(0.5, Math.max(0, (this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)));
    if (!this.live) {
      // started: once its time moves, follow it, easing out the difference
      if (this.lastCt >= 0 && ct !== this.lastCt) {
        this.live = true;
        this.anchorSong = ct;
        this.anchorWall = now;
        const off = this.vt + dt - song.start - (ct - lat);
        this.offset = Math.abs(off) < 0.5 ? off : 0;
      } else {
        this.lastCt = ct;
        this.vt = this._wrap(this.vt + dt);
        this._locate();
        return;
      }
    }
    if (ct !== this.lastCt) {
      this.lastCt = ct;
      const drift = ct - (this.anchorSong + (now - this.anchorWall));
      if (Math.abs(drift) > RESYNC) {
        this.anchorSong = ct;
        this.anchorWall = now;
      } else this.anchorSong += drift * 0.1;
    }
    this.offset *= Math.exp(-dt / SLEW);
    const t = this.anchorSong + (now - this.anchorWall) - lat + this.offset;
    const d = song.map.duration;
    if (t >= d) {
      // its end (by the beat map: the file may run a few ms on): the next song, from its start
      this.vt = this._wrap(song.start + d + Math.min(t - d, 0.1));
      this._locate();
      return;
    }
    this.vt = song.start + Math.max(0, t);
  }

  // the song's fade: in once the player's in, out once they've left, then paused
  _fade(dt) {
    const el = this._el();
    const target = this.want && el ? 1 : 0;
    this.fadeT = THREE.MathUtils.clamp((this.fadeT || 0) + (target ? dt / FADE_IN : -dt / FADE_OUT), 0, 1);
    this.level = smooth(0, 1, this.fadeT);
    this.playing = !!(this.want && el && !this.unlocking && !el.paused && this.ctx.state === 'running');
    if (!el) return;
    this.gain.gain.setTargetAtTime(SONG_GAIN * this.songs[this.cur].gain * this.level, this.ctx.currentTime, 0.03);
    if (!this.want && this.fadeT <= 0 && !el.paused && !this.unlocking) {
      el.pause();
      el.muted = true;          // (until it's meant to be heard again)
    }
  }

  // test hooks: put the clock at a time in the playlist (s), or into a song by name, while no song's playing
  setTime(s) {
    this.vt = this._wrap(s);
    this._locate();
  }

  setSong(name, s = 0) {
    const song = this.songs.find((q) => q.name === name);
    if (song) this.setTime(song.start + s);
  }

  // ------------------------------------------------------------------------------------------------------ the beat

  // the clock for anything else that moves to the music (the dancers, the DJ): the same object each call, updated by
  // update(). time: the song's time (s); beat: beats since the first downbeat (float; whole numbers on the beats);
  // bar: bars since it; phase, barPhase: 0..1 through the beat, the bar; loud, kick, top: the beat map's values for
  // this bar (0..1 over the song; its kick reads low under the drops' sub bass, use energy for how hard it goes);
  // energy: 0..1, how lively the section is (1 in a drop); pulse: 0..1, the kick's flash, falling through the beat;
  // section: intro, groove, breakdown, build, drop or outro; part: its name (the Thriller remix's by hand: rise, creep,
  // hush, hit, claw, ...; else the section's); sectionBar: bars into it; bpm; playing: the song's heard; song: its name
  beat() {
    return this.st;
  }

  _state() {
    const song = this.songs[this.cur];
    const m = song.map;
    const st = this.st;
    const s = this.vt - song.start;
    this.info = song.info;
    this.bars = song.bars;
    const P = 60 / m.bpm;
    const beat = (s - m.down0) / P;
    const bar = beat / m.bpb;
    const bi = Math.floor(bar);
    const n = this.info.length;
    const info = n ? this.info[THREE.MathUtils.clamp(bi, 0, n - 1)] : { kind: 'intro', start: 0, len: 1, id: 0 };
    const row = this.bars[THREE.MathUtils.clamp(bi, 0, Math.max(0, this.bars.length - 1))] || [0.5, 0.5, 0.5];
    let kind = info.kind;
    if (bi >= n && n) kind = 'outro';
    st.time = s;
    st.beat = beat;
    st.bar = bar;
    st.phase = beat - Math.floor(beat);
    st.barPhase = bar - bi;
    st.loud = row[0];
    st.kick = row[1];
    st.top = row[2];
    st.section = kind;
    st.part = bi >= n && n ? 'outro' : info.part || kind;
    st.song = song.name;
    st.sectionBar = bi >= n && n ? bi - n : bi - info.start + st.barPhase;
    st.sectionLen = bi >= n && n ? 4 : info.len;
    st.sectionId = bi >= n && n ? info.id + 1 : info.id;
    st.bpm = m.bpm;
    st.playing = this.playing;
    const ramp = kind === 'build' ? clamp01(st.sectionBar / st.sectionLen) : 0;
    st.ramp = ramp;
    const E = this.prog.energy;
    st.energy = kind === 'build' ? E.build + 0.45 * ramp
      : kind === 'outro' ? E.outro * (1 - 0.6 * clamp01(st.sectionBar / st.sectionLen)) : E[kind];
    st.energy = Math.min(1, st.energy + 0.08 * st.top * (kind === 'drop' ? 0 : 1));
    st.pulse = Math.exp(-st.phase * 5) * this.prog.pulse[kind];
    // the last half beat before a drop: the song goes quiet there; so does the room
    st.blackout = kind === 'build' && info.start + info.len < n && this.info[info.start + info.len]?.kind === 'drop' &&
      bi === info.start + info.len - 1 && st.barPhase > 0.875 ? 1 : 0;
    // the phrase (a drop's 4 bars, another's 8) and its number in the section
    const plen = kind === 'drop' ? 4 : 8;
    st.phrase = Math.floor(Math.max(0, st.sectionBar) / plen);
  }

  // ------------------------------------------------------------------------------------------------------- loading

  async _loadMaps() {
    await Promise.all(this.songs.map(async (song) => {
      try {
        const j = await fetch(`${RAVE_DIR}${song.name}.json`).then((r) => r.json());
        song.map = {
          bpm: j.bpm, bpb: j.beats_per_bar || 4, duration: j.duration, beat0: j.first_beat, down0: j.first_downbeat,
        };
        song.bars = j.bars || [];
        const barLen = 60 / j.bpm * song.map.bpb;
        song.info = j.sections ? authored(j.sections, Math.ceil((j.duration - j.first_downbeat) / barLen))
          : sections(song.bars);
        song.gain = j.gain || 1;
        const meta = song.meta;
        if (j.artist) meta.artist = j.artist;
        if (j.title) meta.title = j.title;
        if (j.cover) meta.cover = `${RAVE_DIR}${j.cover}`;
        if (j.link) meta.link = j.link;
      } catch (e) {
        console.warn(`rave: no beat map for ${song.name}, ${song.map.bpm} BPM from its start:`, e.message);
      }
    }));
    // (the durations as measured: the clock kept in the same song, as far into it)
    const into = this.vt - this.songs[this.cur].start;
    this._times();
    this.vt = this._wrap(this.songs[this.cur].start + into);
    this._drawTitle();
  }

  // the ambulances: one copy of the model per layout.bay.ambulances entry, its rear (its box's least x) at rear_cm,
  // turned by yaw; each copy's lamps on their own materials
  async _loadAmbulances(gltf) {
    if (!gltf || !this.bay.ambulances?.length) return;
    let g;
    try {
      g = await gltf.loadAsync(AMBULANCE_URL);
    } catch (e) {
      console.warn('rave: no ambulance.glb, no ambulances:', e.message);
      return;
    }
    const src = g.scene;
    src.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(src);
    this.bay.ambulances.forEach((a, k) => {
      const v = src.clone(true);
      const lamps = [];
      const own = new Map();
      v.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.receiveShadow = true;
        const swap = (m) => {
          const hit = /^Lamp_([a-z]+)_([a-z]+)/i.exec(m.name || '');
          if (!hit) return m;
          if (!own.has(m)) {
            let c = m.clone();
            if (!c.emissive) {    // (an unlit material: one that can glow in its place)
              c = new THREE.MeshStandardMaterial({ name: m.name, color: m.color, map: m.map, roughness: 0.25,
                side: m.side });
            }
            const tint = LAMP_TINT[hit[2].toLowerCase()] || LAMP_TINT.white;
            c.emissive.setRGB(...tint, THREE.LinearSRGBColorSpace);
            c.emissiveIntensity = 0;
            own.set(m, c);
            lamps.push({ mat: c, group: hit[1].toLowerCase(), colour: hit[2].toLowerCase() });
          }
          return own.get(m);
        };
        o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      });
      const yaw = -THREE.MathUtils.degToRad(a.yaw || 0);
      v.rotation.y = yaw;
      const rear = new THREE.Vector3(box.min.x, 0, (box.min.z + box.max.z) / 2).applyAxisAngle(UP, yaw);
      v.position.copy(this.u2t(a.rear_cm)).sub(rear);
      v.updateMatrixWorld(true);
      this._lampBeams(v, lamps);
      this.group.add(v);
      this.vehicles.push({ obj: v, lamps, k });
      this.blocks.push(new THREE.Box3().setFromObject(v));     // the beams and lasers stop at it
    });
  }

  // where each warning lamp's shaft starts and which way it faces (the bay's frame: v isn't in the group yet): each
  // lamp material's triangles gathered and split into the lamps (clusters of points under 30 cm apart: a light bar's
  // LEDs are one); each faces the way its group says (the model's cab is along +x, its left -z)
  _lampBeams(v, lamps) {
    const FACE = { front: [1, 0, 0], rear: [-1, 0, 0], left: [0, 0, -1], right: [0, 0, 1] };
    const byMat = new Map(lamps.filter((L) => AMB_GROUPS.has(L.group)).map((L) => [L.mat, L]));
    const pts = new Map();
    v.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const pos = o.geometry.attributes.position;
      const idx = o.geometry.index;
      const groups = o.geometry.groups.length ? o.geometry.groups
        : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
      for (const gr of groups) {
        const L = byMat.get(mats[gr.materialIndex]);
        if (!L) continue;
        if (!pts.has(L)) pts.set(L, []);
        const list = pts.get(L);
        for (let i = gr.start; i < gr.start + gr.count; i++) {
          list.push(new THREE.Vector3().fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld));
        }
      }
    });
    const GAP = 0.3;
    for (const [L, list] of pts) {
      const boxes = [];
      for (const p of list) {
        let b = boxes.find((c) => c.distanceToPoint(p) < GAP);
        if (!b) boxes.push(b = new THREE.Box3());
        b.expandByPoint(p);
      }
      for (let a = 0; a < boxes.length; a++) {
        for (let c = boxes.length - 1; c > a; c--) {
          if (boxes[a].clone().expandByScalar(GAP / 2).intersectsBox(boxes[c])) {
            boxes[a].union(boxes[c]);
            boxes.splice(c, 1);
          }
        }
      }
      L.tint = new THREE.Color().setRGB(...(LAMP_TINT[L.colour] || LAMP_TINT.white), THREE.LinearSRGBColorSpace);
      L.beams = [];
      const n0 = new THREE.Vector3(...FACE[L.group]).applyQuaternion(v.quaternion);
      for (const b of boxes) {
        const size = b.getSize(new THREE.Vector3());
        const c = b.getCenter(new THREE.Vector3());
        const n = n0.clone();
        L.beams.push({ o: c.addScaledVector(n, 0.03), n, r: THREE.MathUtils.clamp(Math.max(size.x, size.y, size.z) / 2, 0.04, 0.1) });
      }
    }
  }

  // -------------------------------------------------------------------------------------------------- the fixtures

  // the bay's inside (three.js) and the boxes the beams and lasers stop at: the stage, the LED wall
  _room() {
    const b = this.bay;
    const [x0, x1, y0, y1, z0, z1] = b.box_cm.map((v) => v / 100);
    this.room = new THREE.Box3(new THREE.Vector3(x0, z0, y0), new THREE.Vector3(x1, z1, y1));
    const box = (ux0, ux1, uy0, uy1, uz0, uz1) => new THREE.Box3(new THREE.Vector3(ux0, uz0, uy0),
      new THREE.Vector3(ux1, uz1, uy1));
    const sz = (b.stage_z_cm ?? 100) / 100;
    this.blocks = [];
    for (const r of [b.apron_cm, b.deck_cm]) if (r) this.blocks.push(box(r[0] / 100, r[1] / 100, r[2] / 100, r[3] / 100, 0, sz));
    if (b.screen) {
      const s = b.screen;
      const [ax, ay, az] = s.at_cm.map((v) => v / 100);
      const nx = s.normal[0];
      const ny = s.normal[1];
      const w = s.w_cm / 200;
      const h = s.h_cm / 200;
      const back = 0.3;
      this.blocks.push(Math.abs(nx) > 0.5
        ? box(Math.min(ax, ax - nx * back), Math.max(ax, ax - nx * back), ay - w, ay + w, az - h, az + h)
        : box(ax - w, ax + w, Math.min(ay, ay - ny * back), Math.max(ay, ay - ny * back), az - h, az + h));
    }
  }

  // the first thing a ray from o (three.js) along d meets: the room's walls, floor or ceiling from inside, or a block
  // from outside; its distance, its normal into n
  _cast(o, d, n) {
    const { min, max } = this.room;
    let t = 80;
    n.set(0, 1, 0);
    if (d.x > 1e-6) { const a = (max.x - o.x) / d.x; if (a < t) { t = a; n.set(-1, 0, 0); } }
    if (d.x < -1e-6) { const a = (min.x - o.x) / d.x; if (a < t) { t = a; n.set(1, 0, 0); } }
    if (d.y > 1e-6) { const a = (max.y - o.y) / d.y; if (a < t) { t = a; n.set(0, -1, 0); } }
    if (d.y < -1e-6) { const a = (min.y - o.y) / d.y; if (a < t) { t = a; n.set(0, 1, 0); } }
    if (d.z > 1e-6) { const a = (max.z - o.z) / d.z; if (a < t) { t = a; n.set(0, 0, -1); } }
    if (d.z < -1e-6) { const a = (min.z - o.z) / d.z; if (a < t) { t = a; n.set(0, 0, 1); } }
    for (const b of this.blocks) {
      let t0 = 0;
      let t1 = t;
      let axis = -1;
      let sign = 0;
      let miss = false;
      for (let k = 0; k < 3 && !miss; k++) {
        const oc = k === 0 ? o.x : k === 1 ? o.y : o.z;
        const dc = k === 0 ? d.x : k === 1 ? d.y : d.z;
        const lo = k === 0 ? b.min.x : k === 1 ? b.min.y : b.min.z;
        const hi = k === 0 ? b.max.x : k === 1 ? b.max.y : b.max.z;
        if (Math.abs(dc) < 1e-9) {
          if (oc < lo || oc > hi) miss = true;
          continue;
        }
        let a = (lo - oc) / dc;
        let c = (hi - oc) / dc;
        let s = -1;
        if (a > c) { const x = a; a = c; c = x; s = 1; }
        if (a > t0) { t0 = a; axis = k; sign = s; }
        if (c < t1) t1 = c;
        if (t0 > t1) miss = true;
      }
      if (!miss && axis >= 0 && t0 > 1e-3 && t0 < t) {
        t = t0;
        n.set(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0);
      }
    }
    return t;
  }

  // the moving heads: a yoke hung under the truss (panning about the vertical) and a head turning in it (tilting); a
  // compact beam fixture, its swing clear of the base (the pivot's 20 cm under the truss). Three InstancedMeshes: the
  // yokes, the heads, their lenses (lit in the beam's colour)
  _heads() {
    const front = this.bay.heads.filter((h) => h.span !== 'rear');
    const rear = this.bay.heads.filter((h) => h.span === 'rear');
    this.heads = this.bay.heads.map((h, i) => {
      const span = h.span === 'rear' ? rear : front;
      return { i, front: h.span !== 'rear', k: span.indexOf(h), n: span.length, uy: h.at_cm[1] / 100,
        pivot: this.u2t(h.at_cm), dir: new THREE.Vector3(0, -1, 0), psi: 0, level: 0, col: new THREE.Color() };
    });
    const at = (g, y, rx = 0) => {
      if (rx) g.rotateX(rx);
      return g.translate(0, y, 0);
    };
    const yoke = mergeGeometries([
      at(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 20), 0.17),
      at(new THREE.BoxGeometry(0.08, 0.025, 0.27), 0.1275),
      at(new THREE.BoxGeometry(0.06, 0.17, 0.025), 0.03).translate(0, 0, 0.1225),
      at(new THREE.BoxGeometry(0.06, 0.17, 0.025), 0.03).translate(0, 0, -0.1225),
    ]);
    const head = mergeGeometries([
      at(new THREE.CylinderGeometry(0.085, 0.085, 0.16, 18), -0.02),
      at(new THREE.CylinderGeometry(0.092, 0.092, 0.02, 18), -0.105),
      at(new THREE.CylinderGeometry(0.05, 0.06, 0.025, 12), 0.0725),
      at(new THREE.CylinderGeometry(0.028, 0.028, 0.23, 10), 0, Math.PI / 2),
    ]);
    const lens = at(new THREE.CircleGeometry(0.068, 20), -0.1155, Math.PI / 2);
    const body = new THREE.MeshStandardMaterial({ name: 'RaveHead', color: 0x0c0c0d, roughness: 0.45, metalness: 0.3 });
    const n = this.heads.length;
    const im = (geo, mat) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = m.receiveShadow = false;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    this.yokes = im(yoke, body);
    this.bodies = im(head, body);
    this.lenses = im(lens, new THREE.MeshBasicMaterial({ name: 'RaveHeadLens', color: 0xffffff }));
    this.lenses.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.lenses.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }

  // the beams (additive cones through the haze) and their spots (where they land): one draw call each, every beam an
  // instance of a unit cone the vertex shader puts in place
  _beams() {
    const max = this.heads.length * PRISM + this.bay.washes.length + AMB_BEAMS;
    this.maxBeams = max;
    const seg = this.touch ? 14 : 22;
    const cyl = [];
    const index = [];
    for (let j = 0; j <= seg; j++) cyl.push(TAU * j / seg, 0, TAU * j / seg, 1);
    for (let j = 0; j < seg; j++) {
      const a = 2 * j;
      index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex(index);
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(cyl.length / 2 * 3), 3));
    g.setAttribute('aCyl', new THREE.Float32BufferAttribute(cyl, 2));
    const inst = (name, size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.beamAttr = { aStart: inst('aStart', 3), aDir: inst('aDir', 3), aGeo: inst('aGeo', 3), aCol: inst('aCol', 3) };
    for (const [k, a] of Object.entries(this.beamAttr)) g.setAttribute(k, a);
    g.instanceCount = 0;
    this.beamGeo = g;
    const beams = new THREE.Mesh(g, new THREE.ShaderMaterial({
      name: 'RaveBeam',
      uniforms: { uFog: this.uFog },
      vertexShader: `
        attribute vec2 aCyl;
        attribute vec3 aStart;
        attribute vec3 aDir;
        attribute vec3 aGeo;      // radius at the start, at the end; length
        attribute vec3 aCol;
        varying vec3 vPos;
        varying vec3 vStart;
        varying vec3 vDir;
        varying vec3 vGeo;
        varying vec3 vCol;
        void main() {
          vec3 d = normalize(aDir);
          vec3 ref = abs(d.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          vec3 u = normalize(cross(d, ref));
          vec3 v = cross(d, u);
          float r = mix(aGeo.x, aGeo.y, aCyl.y);
          vec3 p = aStart + d * (aCyl.y * aGeo.z) + (u * cos(aCyl.x) + v * sin(aCyl.x)) * r;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vPos = wp.xyz;
          vStart = (modelMatrix * vec4(aStart, 1.0)).xyz;
          vDir = d;
          vGeo = aGeo;
          vCol = aCol;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      // brightest where the eye looks through the middle of the cone, nothing at its sides; thinner as it widens; seen
      // end on, a longer path through it; the last of it faded where it lands (its spot takes over); the haze between
      fragmentShader: `
        uniform float uFog;
        varying vec3 vPos;
        varying vec3 vStart;
        varying vec3 vDir;
        varying vec3 vGeo;
        varying vec3 vCol;
        void main() {
          vec3 rel = vPos - vStart;
          float along = dot(rel, vDir);
          float t = clamp(along / vGeo.z, 0.0, 1.0);
          vec3 radial = rel - vDir * along;
          float rl = length(radial);
          vec3 view = cameraPosition - vPos;
          float dist = length(view);
          vec3 vn = view / max(dist, 1e-4);
          vec3 vp = vn - vDir * dot(vn, vDir);
          float s = length(vp);
          float facing = (s > 1e-4 && rl > 1e-5) ? abs(dot(radial / rl, vp / s)) : 1.0;
          float r = mix(vGeo.x, vGeo.y, t);
          float shaft = facing * facing;
          float spread = sqrt((vGeo.x + 0.05) / (r + 0.05));
          float path = 1.0 / max(s, 0.2);
          float ends = smoothstep(0.0, 0.03, t) * (1.0 - smoothstep(0.82, 1.0, t));
          float fog = exp(-uFog * uFog * dist * dist);
          gl_FragColor = vec4(vCol * (shaft * spread * path * ends * fog), 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    beams.frustumCulled = false;
    beams.renderOrder = 3;
    this.group.add(beams);
    this.beamMesh = beams;

    // the spots: a quad each, laid on what the beam landed on, stretched by the angle it came in at
    const sg = new THREE.InstancedBufferGeometry();
    sg.setIndex([0, 1, 2, 2, 1, 3]);
    sg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    sg.setAttribute('aQuad', new THREE.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    this.spotAttr = { aCenter: inst('', 3), aNormal: inst('', 3), aMajor: inst('', 3), aSize: inst('', 2), aCol: inst('', 3) };
    for (const [k, a] of Object.entries(this.spotAttr)) sg.setAttribute(k, a);
    sg.instanceCount = 0;
    this.spotGeo = sg;
    const spots = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      name: 'RaveSpot',
      uniforms: { uFog: this.uFog },
      vertexShader: `
        attribute vec2 aQuad;
        attribute vec3 aCenter;
        attribute vec3 aNormal;
        attribute vec3 aMajor;
        attribute vec2 aSize;
        attribute vec3 aCol;
        varying vec2 vQ;
        varying vec3 vCol;
        varying float vDist;
        void main() {
          vec3 minor = normalize(cross(aNormal, aMajor));
          vec3 p = aCenter + aMajor * (aQuad.x * aSize.x) + minor * (aQuad.y * aSize.y);
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vQ = aQuad;
          vCol = aCol;
          vDist = distance(wp.xyz, cameraPosition);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        uniform float uFog;
        varying vec2 vQ;
        varying vec3 vCol;
        varying float vDist;
        void main() {
          float r2 = dot(vQ, vQ);
          if (r2 > 1.0) discard;
          float soft = (1.0 - r2) * (1.0 - r2);
          float edge = smoothstep(1.0, 0.72, r2);     // a focused beam's spot has an edge
          float fog = exp(-uFog * uFog * vDist * vDist);
          gl_FragColor = vec4(vCol * (0.45 * soft + 0.55 * edge) * fog, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }));
    spots.frustumCulled = false;
    spots.renderOrder = 2;
    this.group.add(spots);
    this.spotMesh = spots;
  }

  // the lasers: per unit a fan of thin lines (screen-space ribbons a couple of pixels wide, trimmed at the camera) and a
  // dot where each lands. One draw call for the lines, one for the dots
  _lasers() {
    this.lasersPer = this.touch ? 5 : 10;
    this.units = this.bay.lasers.map((L, i) => {
      const at = this.u2t(L.at_cm);
      const f = this.u2t(L.aim_cm).sub(at).normalize();
      const r = new THREE.Vector3().crossVectors(f, UP).normalize();
      const v = new THREE.Vector3().crossVectors(r, f);
      // the low ones (on the apron) aimed a touch higher, over the dancers' heads
      return { i, at, f, r, v, side: Math.sign(L.at_cm[1]), lift: L.at_cm[2] < 300 ? 0.07 : 0, level: 0 };
    });
    const max = this.units.length * 10;
    const g = new THREE.InstancedBufferGeometry();
    g.setIndex([0, 1, 2, 2, 1, 3]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    g.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, 0, 1, 0, -1, 1, 1, 1], 2));
    const inst = (size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.laserAttr = { aA: inst(3), aB: inst(3), aCol: inst(3) };
    for (const [k, a] of Object.entries(this.laserAttr)) g.setAttribute(k, a);
    g.instanceCount = 0;
    this.laserGeo = g;
    this.uRes = { value: new THREE.Vector2(innerWidth, innerHeight) };
    this.uWidth = { value: this.touch ? 4.5 : 3.5 };       // the ribbon's half width, CSS px
    const lines = new THREE.Mesh(g, new THREE.ShaderMaterial({
      name: 'RaveLaser',
      uniforms: { uFog: this.uFog, uRes: this.uRes, uWidth: this.uWidth, uCore: { value: this.touch ? 1.2 : 0.9 } },
      vertexShader: `
        uniform vec2 uRes;
        uniform float uWidth;
        attribute vec2 aCorner;   // across (-1, 1); 0 at A, 1 at B
        attribute vec3 aA;
        attribute vec3 aB;
        attribute vec3 aCol;
        varying float vAcross;
        varying vec3 vCol;
        varying float vDist;
        void main() {
          vec4 a = viewMatrix * modelMatrix * vec4(aA, 1.0);
          vec4 b = viewMatrix * modelMatrix * vec4(aB, 1.0);
          const float NEAR = -0.06;
          vCol = aCol;
          vAcross = aCorner.x;
          if (a.z > NEAR && b.z > NEAR) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vDist = 0.0; return; }
          if (a.z > NEAR) a = mix(a, b, (a.z - NEAR) / (a.z - b.z));
          else if (b.z > NEAR) b = mix(b, a, (b.z - NEAR) / (b.z - a.z));
          vec4 ca = projectionMatrix * a;
          vec4 cb = projectionMatrix * b;
          vec2 dir = (cb.xy / cb.w - ca.xy / ca.w) * uRes;
          float l = length(dir);
          dir = l > 1e-5 ? dir / l : vec2(1.0, 0.0);
          vec2 nrm = vec2(-dir.y, dir.x);
          vec4 c = aCorner.y < 0.5 ? ca : cb;
          c.xy += nrm * (aCorner.x * uWidth * 2.0) / uRes * c.w;
          vDist = length(aCorner.y < 0.5 ? a.xyz : b.xyz);
          gl_Position = c;
        }`,
      fragmentShader: `
        uniform float uFog;
        uniform float uWidth;
        uniform float uCore;
        varying float vAcross;
        varying vec3 vCol;
        varying float vDist;
        void main() {
          float px = vAcross * uWidth;
          float a = exp(-px * px / (uCore * uCore)) + 0.1 * exp(-px * px / 6.0);
          float fog = exp(-uFog * uFog * vDist * vDist);
          gl_FragColor = vec4(vCol * a * fog, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    lines.frustumCulled = false;
    lines.renderOrder = 4;
    this.group.add(lines);
    this.laserMesh = lines;

    const dg = new THREE.BufferGeometry();
    this.dotPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.dotCol = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    dg.setAttribute('position', this.dotPos);
    dg.setAttribute('aCol', this.dotCol);
    dg.setDrawRange(0, 0);
    this.uDot = { value: (this.touch ? 5 : 7) * Math.min(devicePixelRatio, 1.5) };
    const dots = new THREE.Points(dg, new THREE.ShaderMaterial({
      name: 'RaveLaserDot',
      uniforms: { uFog: this.uFog, uSize: this.uDot },
      vertexShader: `
        uniform float uSize;
        attribute vec3 aCol;
        varying vec3 vCol;
        varying float vDist;
        void main() {
          vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
          vCol = aCol;
          vDist = length(mv.xyz);
          gl_PointSize = uSize;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uFog;
        varying vec3 vCol;
        varying float vDist;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(q, q);
          float a = exp(-r2 * 9.0) + 0.15 * exp(-r2 * 2.5);
          float fog = exp(-uFog * uFog * vDist * vDist);
          gl_FragColor = vec4(vCol * a * fog, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    dots.frustumCulled = false;
    dots.renderOrder = 4;
    this.group.add(dots);
    this.dotMesh = dots;
  }

  // the artist and the title, drawn once (two lines of big clean caps, white on clear) for the LED wall to show
  _drawTitle() {
    const c = this.titleCanvas ||= document.createElement('canvas');
    c.width = 1024;
    c.height = 512;
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const line = (text, y, h, wMax) => {
      let px = h;
      g.font = `900 ${px}px "Arial Black", "Helvetica Neue", Helvetica, Arial, sans-serif`;
      const w = g.measureText(text).width;
      if (w > wMax) {
        px = Math.floor(px * wMax / w);
        g.font = `900 ${px}px "Arial Black", "Helvetica Neue", Helvetica, Arial, sans-serif`;
      }
      g.fillText(text, c.width / 2, y);
    };
    line(this.song.artist.toUpperCase(), 140, 230, 990);
    line(this.song.title.toUpperCase(), 368, 190, 1000);
    if (this.titleTex) this.titleTex.needsUpdate = true;
  }

  // the LED wall's picture: a plane on its frame, a shader drawing LED pixels
  _screen() {
    const s = this.bay.screen;
    this._drawTitle();
    this.titleTex = new THREE.CanvasTexture(this.titleCanvas);
    this.titleTex.colorSpace = THREE.NoColorSpace;
    this.titleTex.generateMipmaps = true;
    this.titleTex.minFilter = THREE.LinearMipmapLinearFilter;
    const w = s.w_cm / 100;
    const h = s.h_cm / 100;
    this.led = {
      uScene: { value: 0 }, uBeat: { value: 0 }, uTime: { value: 0 }, uKick: { value: 0 }, uBright: { value: 0 },
      uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uBuild: { value: 0 }, uReduced: { value: 0 },
      uTitle: { value: 0 }, uTitleTex: { value: this.titleTex }, uFog: this.uFog, uFlat: { value: 0 },
      uLeds: { value: new THREE.Vector2(Math.round(w / 0.03), Math.round(h / 0.03)) },     // a 3 cm pitch
      uAspect: { value: w / h },
      ...brandUniforms(),       // (the logos, for 20-25)
    };
    const geo = new THREE.PlaneGeometry(w, h);
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      name: 'RaveLED',
      uniforms: this.led,
      vertexShader: `
        varying vec2 vUv;
        varying float vDist;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vDist = distance(wp.xyz, cameraPosition);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: LED_SHADER,
    }));
    const n = this.u2t(s.normal.map((v) => v * 100)).normalize();
    mesh.position.copy(this.u2t(s.at_cm)).addScaledVector(n, 0.006);
    mesh.rotation.y = Math.atan2(n.x, n.z);
    mesh.castShadow = mesh.receiveShadow = false;
    this.group.add(mesh);
    this.screenMesh = mesh;
  }

  // the Burnout Badge Co badge on the DJ booth's front (user 2026-12-10: "place this logo onto the center of the DJ
  // booth instead of the star of life emblem"): in the dark panel tools/rave_bay.py leaves for it (layout.bay.
  // booth_logo), as big as fits, glowing a little (a light box: it's dark down there)
  _boothLogo() {
    const L = this.bay.booth_logo;
    if (!L) return;
    new THREE.TextureLoader().load(`${BASE}assets/rave/brand_badge.png`, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const a = tex.image.width / tex.image.height;
      const w = Math.min(L.w_cm / 100, L.h_cm / 100 * a);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w / a), new THREE.MeshStandardMaterial({
        name: 'BoothLogo', map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: LOGO_NITS,
        roughness: 0.45, alphaTest: 0.5,
      }));
      const n = this.u2t(L.normal.map((v) => v * 100)).normalize();
      mesh.position.copy(this.u2t(L.at_cm)).addScaledVector(n, 0.004);
      mesh.rotation.y = Math.atan2(n.x, n.z);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.boothLogo = mesh;
    }, undefined, (e) => console.warn('rave: no booth badge:', e?.message || e));
  }

  // --------------------------------------------------------------------------------------------------- each frame

  // dt: s since the last frame; t: the game's time (unused: the show runs on the song's clock); eye: the camera's
  // position (three.js); inside: the player's in the bay (the song plays); near: the bay's being drawn (else the show's
  // hidden and its geometry left alone; the clock, the fades and the washes still run)
  update(dt, t, { eye = null, inside = false, near = true } = {}) {
    if (inside !== this.inside) {
      this.inside = inside;
      if (inside) this._enter();
      else this._leave();
    }
    this._clock(dt);
    this._fade(dt);
    this._state();
    this.uFog.value = this.fog?.density ?? 0;
    this._show(near);
    this.group.visible = near;
  }

  _show(near) {
    const st = this.st;
    const kind = st.section;
    const drop = kind === 'drop';
    const gentle = this.reduced;
    const wall = performance.now() / 1000;
    const dark = 1 - (gentle ? 0.7 : 1) * st.blackout;
    const P = this.prog;
    const thr = P.name === 'thriller';

    // the palette: two colours by section and phrase; in a drop the heads swap them every 2 bars
    const pals = pick(P.palettes, st);
    const pal = pals[(st.sectionId * 3 + st.phrase) % pals.length];
    const A = this._ca.setRGB(...COL[pal[0]], THREE.LinearSRGBColorSpace);
    const B = this._cb.setRGB(...COL[pal[1]], THREE.LinearSRGBColorSpace);
    const swap = drop && Math.floor(st.bar / 2) % 2 === 1;
    const pulse = gentle ? 0.25 * st.pulse : st.pulse;

    // ---- the strobe: on the beats of a drop's first bar, a drop's phrases' downbeats, its phrases' last beats, every
    // beat of a build's last bar and two of the one before; at most 3 flashes a second; none with reduced motion
    const bi = Math.floor(st.beat);
    if (this.lastBeat !== null && bi !== this.lastBeat && bi - this.lastBeat < 4 && bi > this.lastBeat && !gentle) {
      const inBar = ((bi % 4) + 4) % 4;
      const sb = Math.floor(st.sectionBar);
      let cue = false;
      if (thr) cue = this._lightning(st, inBar, sb);
      else if (drop) cue = sb === 0 || (sb % 4 === 0 && inBar === 0) || (sb % 8 === 7 && inBar >= 2);
      else if (kind === 'build') {
        const left = st.sectionLen - sb;
        cue = left === 1 ? inBar < 3 : left === 2 && inBar % 2 === 0;
      }
      if (cue && wall - this.flashAt >= STROBE_GAP) {
        this.flashAt = wall;
        this.flashGain = 1;
        if (thr) this.afterAt = wall + 0.42;     // (lightning: again, dimmer, still no more than 3 a second)
      }
    }
    this.lastBeat = bi;
    if (this.afterAt && wall >= this.afterAt) {
      if (wall - this.flashAt >= STROBE_GAP && !gentle) {
        this.flashAt = wall;
        this.flashGain = 0.45;
      }
      this.afterAt = 0;
    }
    const since = wall - this.flashAt;
    const flash = (since < FLASH ? 1 : since < FLASH + 0.15 ? Math.exp(-(since - FLASH) / 0.03) : 0) * this.flashGain;

    // ---- the washes (the game's real lights): the palette's colours, pulsing in a drop, left and right in turn; white
    // at a strobe flash
    const wl = (thr ? this._thrillerWash(st, pulse)
      : kind === 'drop' ? 0.5 + 0.5 * pulse : kind === 'build' ? 0.35 + 0.45 * st.ramp
        : kind === 'breakdown' ? 0.25 + 0.05 * Math.sin(TAU * st.bar / 8) : 0.3 + 0.25 * pulse) * dark;
    // (in the palette's more saturated colour when one's white: a white wash greys the whole room)
    const satA = Math.max(A.r, A.g, A.b) - Math.min(A.r, A.g, A.b);
    const satB = Math.max(B.r, B.g, B.b) - Math.min(B.r, B.g, B.b);
    const washCol = Math.min(satA, satB) < 0.5 ? (satA >= satB ? A : B) : (mod2(Math.floor(st.bar / 4)) ? B : A);
    this.washes.forEach((w, i) => {
      const left = this.bay.washes[i].at_cm[1] < 0;
      const alt = drop && !gentle ? ((mod2(bi) === 0) === left ? 1 : 0.6) : 1;
      w.color.copy(washCol).lerp(thr ? this._c.setRGB(0.72, 0.84, 1) : this._c.setRGB(1, 0.97, 0.92), clamp01(flash));
      w.level = Math.max(wl * alt, flash);
    });

    // ---- the bay's own emissive slots
    const sl = this.slots;
    sl.RaveStrip.emissive?.copy(swap ? A : B);
    sl.RaveStrip.emissiveIntensity = (3 + 12 * st.energy * (0.35 + 0.65 * pulse)) * dark;
    sl.RaveStrobe.emissiveIntensity = STROBE_NITS * flash;
    sl.RaveCDJ.emissiveIntensity = 4 + 5 * pulse;
    sl.RaveWash.emissive?.copy(washCol);
    sl.RaveWash.emissiveIntensity = 40 * Math.max(wl, flash);

    // the heads, the lasers and the LED wall's state (needed for the slots and the washes even when not drawn)
    const laserCol = this._laserColour(st);
    const laserLevel = this._laserLevel(st) * dark;
    sl.RaveLens.emissive?.copy(laserCol);
    sl.RaveLens.emissiveIntensity = laserLevel > 0.01 ? 50 * laserLevel : 0;

    if (!near) return;
    this._moveHeads(st, A, B, swap, pulse, dark, gentle);
    this._lamps(st, dark, gentle);
    this._drawBeams(st, A, pulse, dark);
    this._drawLasers(st, laserCol, laserLevel, gentle);
    this._drawScreen(st, A, B, pulse, dark, gentle, wall);
  }

  // the Thriller remix's lightning (the strobes): its hits, a drop's 8-bar phrases' downbeats, the finale's hooks (every
  // 4th bar), thunder now and then in the quiet parts, the last bar of a build (the hush's near silence, the climb)
  _lightning(st, inBar, sb) {
    const part = st.part;
    if (part === 'hit') return inBar === 0 || inBar === 2;
    if (part === 'finale') return sb % 4 === 0 && inBar === 0;
    if (st.section === 'drop') return sb % 8 === 0 && inBar === 0;
    if (part === 'rise') return (sb === 3 || sb === 6) && inBar === 0;
    if (st.section === 'build') return st.sectionLen - sb === 1 && inBar < 3;
    if (part === 'creep' || part === 'interlude' || part === 'bridge' || part === 'verse') return sb % 8 === 7 && inBar === 3;
    return false;
  }

  // the Thriller remix's washes (the room's real light): dim moonlight while the zombies gather, dying away in the hush,
  // pounding in the drops
  _thrillerWash(st, pulse) {
    const part = st.part;
    const kind = st.section;
    if (part === 'rise') return 0.24 + 0.05 * Math.sin(TAU * st.time / 7);
    if (part === 'hush') return 0.32 * (1 - 0.8 * st.ramp);
    if (part === 'hit') return 0.6 + 0.4 * pulse;
    if (kind === 'drop') return 0.45 + 0.55 * pulse;
    if (kind === 'build') return 0.25 + 0.5 * st.ramp;
    if (kind === 'breakdown') return 0.2 + 0.05 * Math.sin(TAU * st.bar / 8);
    if (kind === 'outro') return 0.25 * (1 - 0.5 * clamp01(st.sectionBar / st.sectionLen));
    return 0.3 + 0.3 * pulse;
  }

  // where each head points: its section's pattern, eased from the last one over a beat or so
  _target(name, h, st, out) {
    const lift = h.front ? 0 : 1.3;        // the rear heads (behind the LED wall) throw over the dancers
    const b = st.beat;
    switch (name) {
      case 'drift':
        return U(out, 57.4, h.uy * 1.35 + 1.2 * Math.sin(TAU * st.time / 9 + h.i * 1.3),
          lift + 1.0 + 2.2 * (0.5 + 0.5 * Math.sin(TAU * st.bar / 4 + h.i * 0.8)));
      case 'sky':                          // up over the crowd to the back wall's top
        return U(out, 56.7, h.uy * 1.4 + 1.8 * Math.sin(TAU * st.bar / 8 + h.i), 4.6 + 1.3 * Math.sin(TAU * st.bar / 4 + h.i * 0.9));
      case 'wave':                         // a tilt rolling across the heads, a wave a bar
        return U(out, 58, h.uy * 1.25, lift + 0.3 + 3.2 * (0.5 + 0.5 * Math.sin(TAU * b / 4 - h.k * 0.9)));
      case 'sweep':                        // across the floor and back every 2 beats, a little chased
        return U(out, 59.5 - (h.front ? 0 : 1.5), 8.5 * tri(b / 2 + 0.25 + h.k * 0.05), lift * 0.6);
      case 'cross':                        // each side's beams to the other side, swaying
        return U(out, 59.5, -h.uy * 1.3 + 2.5 * Math.sin(TAU * b / 4), lift + 0.2 + 1.8 * (0.5 + 0.5 * Math.cos(TAU * b / 2)));
      case 'circle': {                     // circling on the floor, a turn a bar
        const a = TAU * b / 4 + h.k * TAU / h.n;
        return U(out, 60.5 + 2.4 * Math.cos(a), h.uy * 0.8 + 2.4 * Math.sin(a), lift * 0.5);
      }
      case 'focus': {                      // all on the middle of the floor, opening out through each bar
        const a = TAU * b / 8 + h.i * 1.7;
        const r = 0.4 + 2.6 * st.barPhase;
        return U(out, 61 + r * Math.cos(a), r * Math.sin(a), 0);
      }
      case 'breathe':                      // the fan opening on one beat, closing on the next
        return U(out, 57.5, h.uy * (1.05 + 0.45 * Math.cos(Math.PI * b)), lift + 1.2 + 0.9 * Math.cos(Math.PI * b));
      case 'build': {                      // toward the middle, sweeping up and down faster as the drop nears
        const left = st.sectionLen - Math.floor(st.sectionBar);
        const per = left > st.sectionLen / 2 ? 4 : left > 2 ? 2 : 1;      // beats a sweep (changes on a bar line)
        const squeeze = 1 - 0.6 * st.ramp;
        return U(out, 58.5, h.uy * 1.3 * squeeze, lift + 0.2 + 3.6 * (0.5 + 0.5 * Math.sin(TAU * b / per - h.k * 0.4)));
      }
      case 'search':                       // the Thriller remix's: searchlights, each its own slow sweep of the floor
        return U(out, 60.6 + 2.8 * Math.sin(TAU * st.time / (9 + h.i * 0.7) + h.i * 2.1),
          6.5 * Math.sin(TAU * st.time / (12 + h.i * 0.9) + h.i * 1.3), 0);
      case 'pin': {                        // all on the lead zombie's chest (main.js's focus), wandering a little
        const f = this.focus;
        return U(out, (f ? f.x : 60.5) + 0.18 * Math.sin(TAU * b / 8 + h.i),
          (f ? f.z : 0) + 0.18 * Math.cos(TAU * b / 8 + h.i * 1.7), 1.2);
      }
      case 'rake': {                       // across the dancers: two beats one way, two the other (with their claws)
        const f = this.focus;
        const half = Math.floor(b / 2);
        const to = mod2(half) ? 1 : -1;
        const sw = -to + 2 * to * smooth(0, 0.35, b / 2 - half);
        return U(out, (f ? f.x : 60.5) + 1, (f ? f.z : 0) + 3.2 * sw + (h.k - (h.n - 1) / 2) * 0.35, 0.8);
      }
      case 'crowd': {                      // a head on each dancer, following them
        const d = this.spots.length ? this.spots[h.i % this.spots.length] : null;
        if (!d) return U(out, 60.5, h.uy, 1);
        return U(out, d.x + 0.12 * Math.sin(TAU * b / 4 + h.i), d.z, 1.1 + 0.25 * Math.sin(TAU * b / 8 + h.i));
      }
      default:
        return U(out, 58, h.uy * 1.3, 1.5 + lift);
    }
  }

  _moveHeads(st, A, B, swap, pulse, dark, gentle) {
    const kind = st.section;
    const list = pick(this.prog.heads, st);
    const name = list[(st.sectionId + st.phrase) % list.length];
    if (name !== this.headPat) {
      this.headPrev = this.headPat;
      this.headPat = name;
      this.headSwitch = st.time;
    }
    const blendFor = gentle ? 2 : kind === 'drop' ? 0.35 : 1.2;
    let w = st.time >= this.headSwitch ? smooth(0, blendFor, st.time - this.headSwitch) : 1;
    if (!this.headPrev) w = 1;
    // slower everything with reduced motion: the patterns on a clock running at half speed
    const q = gentle ? { ...st, beat: st.beat / 2, bar: st.bar / 2, time: st.time / 2 } : st;
    const [tgt, prev, d] = this._v;
    const m = this._m;
    const base = kind === 'drop' ? 1 : kind === 'build' ? 0.45 + 0.55 * st.ramp : kind === 'breakdown' ? 0.4
      : kind === 'groove' ? 0.6 : 0.45;
    const odd = mod2(Math.floor(st.beat));
    const chase = kind === 'drop' && !gentle && st.phrase % 3 === 2;      // every third drop phrase: odd and even heads in turn
    for (const h of this.heads) {
      this._target(name, h, q, tgt);
      d.subVectors(tgt, h.pivot).normalize();
      if (w < 1 && this.headPrev) {
        this._target(this.headPrev, h, q, prev);
        prev.sub(h.pivot).normalize();
        d.lerp(prev, 1 - w).normalize();
      }
      h.dir.copy(d);
      // the yoke pans, the head tilts in it
      const hz = Math.hypot(d.x, d.z);
      if (hz > 1e-3) h.psi = Math.atan2(-d.z, d.x);
      const theta = Math.acos(THREE.MathUtils.clamp(-d.y, -1, 1));
      this._q.setFromAxisAngle(UP, h.psi);
      m.compose(h.pivot, this._q, this._s);
      this.yokes.setMatrixAt(h.i, m);
      this._q2.setFromAxisAngle(this._n.set(0, 0, 1), theta);
      this._q.multiply(this._q2);
      m.compose(h.pivot, this._q, this._s);
      this.bodies.setMatrixAt(h.i, m);
      this.lenses.setMatrixAt(h.i, m);
      // level and colour
      let lv = base * (kind === 'drop' ? 0.5 + 0.5 * pulse : 0.85 + 0.15 * pulse) * dark;
      if (chase && (h.k % 2) !== odd) lv *= 0.08;
      h.level = lv;
      h.col.copy(((h.k + (h.front ? 0 : 1) + (swap ? 1 : 0)) % 2) ? B : A);
      this.lenses.setColorAt(h.i, this._c.copy(h.col).multiplyScalar(LENS_NITS * lv + 0.4));
    }
    this.yokes.instanceMatrix.needsUpdate = true;
    this.bodies.instanceMatrix.needsUpdate = true;
    this.lenses.instanceMatrix.needsUpdate = true;
    this.lenses.instanceColor.needsUpdate = true;
  }

  _drawBeams(st, A, pulse, dark) {
    const kind = st.section;
    const attr = this.beamAttr;
    const sp = this.spotAttr;
    const [start, dir, end, major, rot] = this._v;
    const n = this._n;
    // the beam's angle across (deg): narrow in the drops, narrowing through a build, wide and soft when it's calm
    let deg = kind === 'drop' ? 4.5 : kind === 'build' ? 7 - 3.5 * st.ramp : kind === 'breakdown' ? 11 : 8;
    if (this.headPat === 'pin' || this.headPat === 'crowd') deg = 3.5;       // (spotlights on the dancers)
    else if (this.headPat === 'search') deg = 5;
    const tanH = Math.tan(THREE.MathUtils.degToRad(deg / 2));
    let count = 0;
    const put = (o, d, r0, half, col, gain) => {
      if (count >= this.maxBeams || gain <= 0.002) return;
      const len = this._cast(o, d, n);
      const r1 = r0 + len * half;
      const i3 = count * 3;
      attr.aStart.array.set([o.x, o.y, o.z], i3);
      attr.aDir.array.set([d.x, d.y, d.z], i3);
      attr.aGeo.array.set([r0, r1, len], i3);
      attr.aCol.array.set([col.r * gain * BEAM_GAIN, col.g * gain * BEAM_GAIN, col.b * gain * BEAM_GAIN], i3);
      // its spot
      end.copy(o).addScaledVector(d, len).addScaledVector(n, 0.012);
      const cosI = Math.max(0.2, Math.abs(d.dot(n)));
      major.copy(d).addScaledVector(n, -d.dot(n));
      if (major.lengthSq() < 1e-8) major.set(n.y, n.z, n.x);
      major.normalize();
      const k = SPOT_GAIN * gain * Math.min(4, 0.25 / (r1 * r1 / cosI + 0.02)) * cosI;
      sp.aCenter.array.set([end.x, end.y, end.z], i3);
      sp.aNormal.array.set([n.x, n.y, n.z], i3);
      sp.aMajor.array.set([major.x, major.y, major.z], i3);
      sp.aSize.array.set([r1 / cosI, r1], count * 2);
      sp.aCol.array.set([col.r * k, col.g * k, col.b * k], i3);
      count++;
    };
    const prism = st.section === 'drop' && !this.touch && !this.reduced;
    for (const h of this.heads) {
      if (h.level <= 0.002) continue;
      start.copy(h.pivot).addScaledVector(h.dir, 0.118);
      if (prism && !h.front) {
        // the rear heads through their prisms: PRISM beams round the head's aim, turning a turn every 2 bars
        const u = rot.crossVectors(h.dir, Math.abs(h.dir.y) < 0.95 ? UP : n.set(1, 0, 0)).normalize();
        const v = this._v[5].crossVectors(h.dir, u);
        for (let j = 0; j < PRISM; j++) {
          const a = TAU * (j / PRISM + st.bar / 2);
          dir.copy(h.dir).addScaledVector(u, 0.11 * Math.cos(a)).addScaledVector(v, 0.11 * Math.sin(a)).normalize();
          put(start, dir, 0.03, tanH * 0.7, h.col, h.level * 0.7);
        }
      } else {
        dir.copy(h.dir);
        put(start, dir, 0.06, tanH, h.col, h.level);
      }
    }
    // the PAR cans' light through the haze: wide, faint, straight down
    if (!this.touch) {
      this.washes.forEach((w, i) => {
        start.copy(this.u2t(this.bay.washes[i].at_cm));
        start.y -= 0.16;
        dir.set(0, -1, 0);
        put(start, dir, 0.1, Math.tan(THREE.MathUtils.degToRad(13)), w.color, w.level * 0.12);
      });
    }
    // the ambulances' warning lamps (AMB_*): straight out the way each faces, tipped down
    const cosT = Math.cos(AMB_TILT);
    const sinT = Math.sin(AMB_TILT);
    for (const v of this.vehicles) {
      for (const L of v.lamps) {
        if (!L.beams || !(L.level > 0.01) || (this.touch && L.group === 'front')) continue;
        for (const b of L.beams) {
          dir.copy(b.n).multiplyScalar(cosT);
          dir.y -= sinT;
          put(b.o, dir, b.r, AMB_HALF, L.tint, L.level * AMB_GAIN * (L.colour === 'white' ? AMB_WHITE : 1));
        }
      }
    }
    this.beamGeo.instanceCount = count;
    this.spotGeo.instanceCount = count;
    for (const a of Object.values(attr)) a.needsUpdate = true;
    for (const a of Object.values(sp)) a.needsUpdate = true;
  }

  _laserColour(st) {
    const list = pick(this.prog.laserCols, st);
    return this._cl.setRGB(...COL[list[(st.sectionId + st.phrase) % list.length]], THREE.LinearSRGBColorSpace);
  }

  // how much of the lasers there is: mostly the builds and the drops
  _laserLevel(st) {
    const k = st.section;
    if (this.prog.name === 'thriller') {
      const L = { rise: 0, creep: 0.3, hush: 0, hit: 1, verse: 0.35, verse2: 0.4, interlude: 0.35, bridge: 0.22, outro: 0.25 };
      if (st.part in L) return L[st.part];
      if (k === 'build') return st.ramp < 0.5 ? 0 : 0.4 + 1.2 * (st.ramp - 0.5);
      return k === 'drop' ? 1 : 0.3;
    }
    if (k === 'drop') return 1;
    if (k === 'build') return st.ramp < 0.5 ? 0 : 0.4 + 1.2 * (st.ramp - 0.5);
    if (k === 'groove') return 0.45;
    if (k === 'breakdown') return 0.22;
    return 0;
  }

  _drawLasers(st, col, level, gentle) {
    const list = pick(this.prog.lasers, st);
    const pat = level > 0 ? list[(st.sectionId + st.phrase) % list.length] : null;
    const at = this.laserAttr;
    const [d, e] = this._v;
    const n = this._n;
    let count = 0;
    let dots = 0;
    this.uRes.value.set(innerWidth, innerHeight);
    if (pat) {
      const q = gentle ? { ...st, beat: st.beat / 2, bar: st.bar / 2, time: st.time / 2 } : st;
      const b = q.beat;
      const per = this.lasersPer;
      for (const L of this.units) {
        // the units in turn on the beat in a drop (the left on its 1 and 3, the right on its 2 and 4, the middle's
        // through), each half a beat; fading in and out over a frame or two
        let lv = level;
        if (st.section === 'drop' && !gentle && L.side !== 0) {
          const mine = (mod2(Math.floor(st.beat)) === 0) === (L.side < 0);
          lv *= mine ? 1 - smooth(0.45, 0.55, st.phase) : 0;
        } else if (st.section === 'drop') lv *= 0.55 + 0.45 * st.pulse;
        if (lv <= 0.01) continue;
        const ph = L.i * 1.7;
        for (let j = 0; j < per; j++) {
          const u = per > 1 ? j / (per - 1) - 0.5 : 0;
          let yaw;
          let pitch;
          let on = 1;
          switch (pat) {
            case 'fan': {
              const spread = 0.7 + 0.35 * Math.sin(TAU * b / 8 + ph);
              yaw = u * spread;
              pitch = L.lift + 0.09 * Math.sin(TAU * b / 4 + ph);
              break;
            }
            case 'sheet':
              yaw = u * 1.2;
              pitch = L.lift + 0.05 + 0.08 * Math.sin(TAU * q.time / 7 + ph);
              break;
            case 'cone': {
              const a = TAU * (j / per + b / 8);
              yaw = 0.13 * Math.cos(a);
              pitch = L.lift + 0.06 + 0.13 * Math.sin(a);
              break;
            }
            case 'scan':
              yaw = 0.55 * Math.sin(Math.PI * b / 2 + ph) + u * 0.12;
              pitch = L.lift + 0.02 + 0.03 * u;
              break;
            case 'mist':                   // a sheet low over the crowd, rippling slowly (the Thriller remix's fog)
              yaw = u * 1.3;
              pitch = L.lift + 0.02 + 0.035 * Math.sin(TAU * q.time / 9 + u * 4 + ph);
              break;
            case 'chase':                  // a line at a time across the fan, an eighth note each
              yaw = u * 0.9;
              pitch = L.lift + 0.04;
              on = gentle ? 1 : Math.floor(b * 2) % per === j ? 1 : 0.12;
              break;
            default:
              yaw = u;
              pitch = L.lift;
          }
          const cp = Math.cos(pitch);
          d.copy(L.f).multiplyScalar(Math.cos(yaw) * cp).addScaledVector(L.r, Math.sin(yaw) * cp)
            .addScaledVector(L.v, Math.sin(pitch)).normalize();
          const len = this._cast(L.at, d, n);
          e.copy(L.at).addScaledVector(d, len);
          const g = LASER_NITS * lv * on;
          const i3 = count * 3;
          at.aA.array.set([L.at.x, L.at.y, L.at.z], i3);
          at.aB.array.set([e.x, e.y, e.z], i3);
          at.aCol.array.set([col.r * g, col.g * g, col.b * g], i3);
          count++;
          e.addScaledVector(n, 0.01);
          this.dotPos.array.set([e.x, e.y, e.z], dots * 3);
          this.dotCol.array.set([col.r * g * 0.5, col.g * g * 0.5, col.b * g * 0.5], dots * 3);
          dots++;
        }
      }
    }
    this.laserGeo.instanceCount = count;
    for (const a of Object.values(at)) a.needsUpdate = true;
    this.dotMesh.geometry.setDrawRange(0, dots);
    this.dotPos.needsUpdate = true;
    this.dotCol.needsUpdate = true;
  }

  _drawScreen(st, A, B, pulse, dark, gentle, wall) {
    const u = this.led;
    const kind = st.section;
    const list = pick(this.prog.led, st);
    let scene = list[(kind === 'drop' ? st.phrase : st.sectionId + st.phrase) % list.length];   // (a drop opens on the star)
    if (gentle) scene = LED_GENTLE[scene] ?? scene;
    u.uScene.value = scene;
    u.uBeat.value = gentle ? st.beat / 2 : st.beat;
    u.uTime.value = gentle ? st.time / 2 : st.time;
    u.uKick.value = pulse;
    u.uBuild.value = st.ramp;
    u.uReduced.value = gentle ? 1 : 0;
    // (the monitor flatlined while the zombies rise and in the hush)
    u.uFlat.value = st.part === 'rise' || st.part === 'hush' ? 1 : 0;
    u.uA.value.copy(A);
    u.uB.value.copy(B);
    const bright = kind === 'drop' ? 1 : kind === 'build' ? 0.55 + 0.45 * st.ramp : kind === 'breakdown' ? 0.5
      : kind === 'groove' ? 0.75 : 0.6;
    u.uBright.value = LED_NITS * bright * dark;
    // the artist and the title (user 2026-12-10): 2 bars of every 8 counted from the section's start (its 5th and 6th:
    // clear of a drop's first bars and a build's last), and for TITLE_AT_START as the song starts; eased on and off
    const sb = st.sectionBar;
    const inBars = sb >= 0 && Math.floor(sb) % 8 >= 4 && Math.floor(sb) % 8 < 6 && st.sectionLen - sb > 2;
    const atStart = this.playing && wall - this.startedAt < TITLE_AT_START;
    const want = (inBars || atStart) && !st.blackout ? 1 : 0;
    const v = u.uTitle.value;
    u.uTitle.value = want > v ? Math.min(1, v + 0.12) : Math.max(0, v - 0.12);
  }

  // the ambulances' lamps, by group (export_ambulance.py's): left / right (a red / white pair at each upper corner) in
  // turn, the front and rear rows' whites and reds in turn, the cab's blue on the off-beat, the tail's amber on the
  // downbeats, every one at most once a beat; the markers (clearance and side lights) and the headlights steady. When
  // it's calm, the reds only, every other beat, softly. The two vehicles mirror each other
  _lamps(st, dark, gentle) {
    if (!this.vehicles.length) return;
    const kind = st.section;
    const calm = kind === 'intro' || kind === 'breakdown' || kind === 'outro';
    const b = Math.floor(gentle || calm ? st.beat / 2 : st.beat);
    const ph = gentle || calm ? st.beat / 2 - Math.floor(st.beat / 2) : st.phase;
    // a flash: square with soft edges (an LED flasher), or a soft swell when calm or gentle
    const sq = gentle || calm ? Math.sin(Math.PI * Math.min(1, ph / 0.8)) ** 2 : smooth(0, 0.03, ph) * (1 - smooth(0.4, 0.48, ph));
    const off = st.phase >= 0.5 && st.phase < 0.85 && !gentle ? 1 : 0;
    const dim = calm ? 0.45 : 1;
    for (const v of this.vehicles) {
      const alt = mod2(b + v.k);
      for (const L of v.lamps) {
        let lv;
        switch (L.group) {
          case 'left': lv = (L.colour === 'red' ? alt === 0 : alt === 1) ? sq : 0; break;
          case 'right': lv = (L.colour === 'red' ? alt === 1 : alt === 0) ? sq : 0; break;
          case 'front': lv = ((L.colour === 'white') === (mod2(b) === 0)) ? sq : 0; break;
          case 'rear': lv = ((L.colour === 'white') === (mod2(b) === 1)) ? sq : 0; break;
          case 'cab': lv = calm ? 0.25 + 0.2 * Math.sin(TAU * st.bar / 2) : off * 0.9 + 0.1; break;
          case 'tail': lv = L.colour === 'red' ? 0.35 : L.colour === 'amber' ? (st.barPhase < 0.125 && !calm ? 1 : 0.1) : 0; break;
          case 'marker': lv = 0.3; break;
          case 'head': lv = L.colour === 'white' ? 0.5 : 0.3; break;
          default: lv = sq;
        }
        if (calm && L.colour === 'white' && (L.group === 'left' || L.group === 'right' || L.group === 'front' || L.group === 'rear')) lv *= 0.2;
        const steady = L.group === 'marker' || L.group === 'head';
        L.level = lv * (steady ? 1 : dim * dark);       // (its shaft's, AMB_*)
        L.mat.emissiveIntensity = (LAMP[L.colour] ?? 80) * L.level;
      }
    }
  }
}

// The LED wall: each LED pixel (a 3 cm pitch) shows the scene at its centre; the pixels' dots fade into a flat picture
// when they're smaller than a few screen pixels (no moire). Scenes (uScene): 0 an ECG trace written across the wall, its
// QRS spike on each beat; 1 the Star of Life (blue, white edged, the rod and its snake) over turning rays and rings
// leaving it on the beats; 2 a tunnel of rounded rectangles rushing out, one a beat; 3 bars, a new level each beat; 4
// the ambulances' chevrons (red and yellow) climbing; 5 a checkerboard flipping each beat; 6 a slow plasma; 7 a burst of
// rays and a ring on each beat; the Thriller remix's: 8 a full moon over a graveyard (clouds drifting, bats flapping on
// the beat, mist along the ground), 9 eyes in the dark (blinking, some shutting a while), 10 a storm (rain, a bolt every
// other beat), 11 the monitor in red (flatlined with uFlat: a lone beat a bar). Over it, every so often, the song's
// artist and title (uTitle, uTitleTex)
const LED_SHADER = `
  uniform float uScene;
  uniform float uBeat;
  uniform float uTime;
  uniform float uKick;
  uniform float uBright;
  uniform float uBuild;
  uniform float uReduced;
  uniform float uTitle;
  uniform float uFlat;
  uniform float uFog;
  uniform float uAspect;
  uniform vec2 uLeds;
  uniform vec3 uA;
  uniform vec3 uB;
  uniform sampler2D uTitleTex;
  varying vec2 vUv;
  varying float vDist;
  const float PI = 3.14159265;
  const float TAU = 6.2831853;

  float hash1(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
  vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
  float gau(float x, float c, float w) { float d = x - c; d -= floor(d + 0.5); return exp(-d * d / (w * w)); }
  // one beat of an ECG, its R spike at 0
  float ecg(float ph) {
    return 0.42 * gau(ph, 0.0, 0.011) - 0.1 * gau(ph, -0.022, 0.01) - 0.17 * gau(ph, 0.024, 0.012)
      + 0.11 * gau(ph, 0.3, 0.055) + 0.06 * gau(ph, -0.17, 0.03);
  }

  vec3 sceneECG(vec2 p) {
    float x01 = p.x / uAspect + 0.5;
    vec2 g = abs(fract(p * 6.0) - 0.5);
    float grid = (step(0.47, max(g.x, g.y)) * 0.05 + 0.01);
    float head = fract(uBeat / 4.0);                // the write head crosses the wall in a bar
    float age = fract(head - x01);
    float ph = fract(x01 * 4.0);
    float y = ecg(ph) - 0.05;
    float dy = (ecg(ph + 0.002) - ecg(ph - 0.002)) / (0.004 / 4.0 * uAspect);
    float d = abs(p.y - y) / sqrt(1.0 + dy * dy);
    float line = smoothstep(0.028, 0.008, d) * (exp(-age * 2.5) * 0.9 + 0.1);
    float dot = smoothstep(0.05, 0.0, length(vec2((x01 - head) * uAspect, p.y - (ecg(fract(head * 4.0)) - 0.05))));
    vec3 trace = vec3(0.15, 1.0, 0.35);
    return trace * (line * 1.2 + dot * 1.5) + vec3(0.1, 0.45, 0.25) * grid;
  }

  float star(vec2 p) {
    float d = sdBox(p, vec2(0.165, 0.5));
    d = min(d, sdBox(rot(p, PI / 3.0), vec2(0.165, 0.5)));
    d = min(d, sdBox(rot(p, -PI / 3.0), vec2(0.165, 0.5)));
    return d;
  }
  vec3 sceneStar(vec2 p) {
    float r = length(p);
    float a = atan(p.y, p.x);
    float rays = 0.5 + 0.5 * cos(a * 12.0 + uTime * 0.4);
    vec3 c = uA * (0.08 + 0.28 * rays * smoothstep(1.0, 0.15, r));
    float ring = exp(-pow((r - fract(uBeat) * 0.95) * 14.0, 2.0)) * (0.3 + 0.7 * uKick);
    c += uB * ring * 0.8;
    vec2 q = p / 0.84;
    float d = star(q);
    vec3 blue = vec3(0.0, 0.22, 1.0) * (0.85 + 0.5 * uKick);
    if (d < 0.0) c = blue;
    else if (d < 0.035) c = vec3(1.15);
    // the rod of Asclepius and its snake
    float rod = step(abs(q.x), 0.03) * step(abs(q.y + 0.02), 0.34);
    rod = max(rod, step(length(q - vec2(0.0, 0.34)), 0.045));
    float sx = 0.08 * sin(q.y * 20.0 + 1.2);
    float snake = step(abs(q.x - sx), 0.028) * step(-0.3, q.y) * step(q.y, 0.24);
    snake = max(snake, step(length(q - vec2(0.08 * sin(0.26 * 20.0 + 1.2), 0.27)), 0.045));
    if (d < 0.0) c = mix(c, vec3(1.1), max(rod, snake));
    return c;
  }

  vec3 sceneTunnel(vec2 p) {
    vec2 s = p / vec2(uAspect, 1.0) * 2.0;
    float d = pow(pow(abs(s.x), 6.0) + pow(abs(s.y), 6.0), 1.0 / 6.0);
    float speed = (uReduced > 0.5 ? 0.5 : 1.0) * (1.0 + uBuild);
    float z = log(max(d, 0.02)) * 2.2 - uBeat * speed;
    float k = fract(z);
    float band = smoothstep(0.0, 0.06, k) * smoothstep(0.42, 0.3, k);
    vec3 col = mod(floor(z), 2.0) < 1.0 ? uA : uB;
    return col * band * smoothstep(0.0, 0.25, d) * (0.6 + 0.6 * uKick) + uA * 0.04;
  }

  vec3 sceneBars(vec2 p) {
    float n = 16.0;
    float x01 = p.x / uAspect + 0.5;
    float i = floor(x01 * n);
    float fx = fract(x01 * n);
    float lvl = mix(0.3, 0.95, hash1(i * 7.13 + floor(uBeat) * 3.7)) * (0.45 + 0.55 * uKick);
    float y01 = p.y + 0.5;
    float col = step(0.12, fx) * step(fx, 0.88);
    float on = step(y01, lvl) * step(0.3, fract(y01 * 28.0)) * col;
    float cap = step(abs(y01 - lvl - 0.025), 0.012) * col;
    return mix(uA, uB, y01) * on + vec3(1.0) * cap;
  }

  vec3 sceneChevron(vec2 p) {
    float u = abs(p.x) * 0.85 - p.y;
    float s = fract(u * 3.0 + uBeat * 0.25);
    vec3 red = vec3(1.0, 0.03, 0.02);
    vec3 yellow = vec3(1.0, 0.78, 0.04);
    return mix(red, yellow, step(0.5, s)) * (0.6 + 0.4 * uKick);
  }

  vec3 sceneChecker(vec2 p) {
    vec2 c = floor((p / vec2(uAspect, 1.0) + 0.5) * vec2(10.0, 6.0));
    float par = mod(c.x + c.y + floor(uBeat), 2.0);
    return mix(uA, uB, par) * (0.4 + 0.6 * uKick);
  }

  vec3 scenePlasma(vec2 p) {
    float t = uTime * 0.35;
    float v = sin(p.x * 3.1 + t) + sin(p.y * 4.3 - t * 1.3) + sin((p.x + p.y) * 2.7 + t * 0.7)
      + sin(length(p * vec2(1.0, 1.6)) * 6.0 - t * 1.6);
    return mix(uA, uB, 0.5 + 0.5 * sin(v * 1.2)) * (0.42 + 0.15 * sin(v * 2.0)) * (0.85 + 0.25 * uKick);
  }

  vec3 sceneBurst(vec2 p) {
    float a = atan(p.y, p.x);
    float r = length(p);
    float rays = step(0.5, fract(a / TAU * 12.0 + uBeat / 16.0));
    vec3 c = mix(uA, uB, rays) * (0.25 + 0.6 * smoothstep(0.95, 0.0, r));
    float ring = exp(-pow((r - fract(uBeat) * 1.1) * 12.0, 2.0));
    return c * (0.6 + 0.5 * uKick) + vec3(1.0) * ring * (0.4 + 0.8 * uKick);
  }

  float hash2(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 q) {
    vec2 i = floor(q);
    vec2 f = fract(q);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 q) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * vnoise(q); q *= 2.03; a *= 0.5; }
    return v;
  }
  float segd(vec2 q, vec2 a, vec2 b) {
    vec2 pa = q - a;
    vec2 ba = b - a;
    return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
  }

  // (the graveyard's ground is at about a fifth of the way up: below that the booth hides the wall from the floor)
  vec3 sceneMoon(vec2 p) {
    float h = p.y + 0.5;
    vec3 c = mix(uB * 0.12, uB * 0.02, h);
    vec2 mc = vec2(uAspect * 0.2, 0.24);
    float r = length(p - mc);
    float moon = smoothstep(0.155, 0.145, r);
    float crater = fbm((p - mc) * 10.0 + 3.0);
    c += uA * exp(-max(r - 0.15, 0.0) * 7.0) * (0.3 + 0.15 * uKick);
    c = mix(c, vec3(1.0, 0.95, 0.82) * (0.65 + 0.45 * crater), moon);
    float cl = fbm(vec2(p.x * 1.5 + uTime * 0.04, p.y * 3.5 + 7.0));
    c = mix(c, uB * 0.05, smoothstep(0.52, 0.78, cl) * smoothstep(-0.05, 0.25, p.y) * 0.9);
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float bx = (fract(uTime * 0.045 + fk * 0.37) * 1.4 - 0.7) * uAspect;
      float by = 0.2 + 0.1 * sin(uTime * 0.5 + fk * 2.0) + 0.05 * fk;
      vec2 q = (p - vec2(bx, by)) / (0.03 + 0.008 * fk);
      float flap = 0.7 * sin((uBeat + fk * 0.3) * TAU);
      vec2 tl = vec2(-1.7, 0.3 + flap);
      vec2 tr = vec2(1.7, 0.3 + flap);
      float d = min(min(segd(q, vec2(0.0), tl), segd(q, vec2(0.0), tr)),
        min(segd(q, tl, vec2(-0.9, -0.25)), segd(q, tr, vec2(0.9, -0.25))));
      c = mix(c, vec3(0.0), clamp(smoothstep(0.42, 0.2, d) + smoothstep(0.5, 0.35, length(q)), 0.0, 1.0));
    }
    float ground = -0.2 + 0.03 * sin(p.x * 2.7 + 0.6) + 0.015 * sin(p.x * 6.1);
    float x = p.x * 2.4;
    float id = floor(x + 0.5);
    float fx = (x - id) / 2.4;
    float kind = hash1(id * 1.3);
    float base = ground - 0.02;
    float sil = step(p.y, ground);
    if (kind < 0.55) {                        // a tombstone, round topped
      float w = 0.05 + 0.03 * hash1(id * 7.7);
      float top = base + 0.08 + 0.09 * hash1(id * 3.1);
      float body = step(abs(fx), w) * step(p.y, top) * step(base, p.y);
      float cap = step(length(vec2(fx, p.y - top)), w);
      sil = max(sil, max(body, cap));
    } else if (kind < 0.85) {                 // a cross
      float top = base + 0.13 + 0.08 * hash1(id * 3.1);
      float post = step(abs(fx), 0.013) * step(p.y, top) * step(base, p.y);
      float arm = step(abs(fx), 0.045) * step(abs(p.y - (top - 0.04)), 0.012);
      sil = max(sil, max(post, arm));
    }
    c += uA * 0.2 * exp(-abs(p.y - ground) * 16.0) * (0.7 + 0.3 * sin(uTime * 0.6 + p.x * 3.0));
    return mix(c, vec3(0.0), sil);
  }

  vec3 sceneEyes(vec2 p) {
    vec2 g = p * vec2(2.6, 3.4);
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float h = hash2(id + 17.0);
    float cyc = uBeat / 4.0 + h * 9.0;
    float open = step(0.3, hash1(floor(cyc) * 1.7 + h * 13.0)) * step(0.3, h);
    float ph = fract(cyc);
    float lid = 1.0 - 0.92 * step(0.86, ph) * step(ph, 0.94);
    vec2 o = (vec2(hash1(h * 91.0), hash1(h * 37.0)) - 0.5) * 0.35;
    vec2 q = (f - o) / vec2(2.6, 3.4);
    float sz = 0.028 + 0.012 * hash1(h * 5.0);
    float d = min(length((q - vec2(-sz * 1.6, 0.0)) * vec2(1.0, 2.0 / lid)),
      length((q - vec2(sz * 1.6, 0.0)) * vec2(1.0, 2.0 / lid)));
    float eye = smoothstep(sz, sz * 0.55, d);
    float slit = smoothstep(sz * 0.25, sz * 0.1, min(abs(q.x + sz * 1.6), abs(q.x - sz * 1.6)));
    vec3 col = h > 0.75 ? uB : uA;
    vec3 c = col * eye * (1.0 - 0.8 * slit) * (0.9 + 0.7 * uKick);
    c += col * 0.2 * exp(-d * d / (sz * sz * 6.0));
    return c * open;
  }

  vec3 sceneStorm(vec2 p) {
    float bb = uBeat / 2.0;
    float k = floor(bb);
    float ph = fract(bb);
    vec3 c = uB * 0.05;
    vec2 rp = vec2(p.x * 45.0 + p.y * 8.0, p.y * 2.5 + uTime * 5.0);
    c += vec3(0.35, 0.45, 0.6) * step(0.965, hash2(floor(rp))) * 0.25;
    float x0 = (hash1(k * 3.7) - 0.5) * uAspect * 0.7;
    float t = (0.5 - p.y) * 7.0;
    float si = floor(t);
    float xs = x0;
    for (int i = 0; i < 7; i++) {
      if (float(i) >= si) break;
      xs += (hash1(k * 7.1 + float(i) * 3.3) - 0.5) * 0.2;
    }
    float xe = xs + (hash1(k * 7.1 + si * 3.3) - 0.5) * 0.2;
    float d = abs(p.x - mix(xs, xe, fract(t)));
    float fl = exp(-ph * 7.0);
    float reach = step(p.y, 0.5) * step(-0.25 + 0.35 * hash1(k * 5.3), p.y);
    c += (vec3(0.95, 0.95, 1.0) * smoothstep(0.014, 0.004, d) * 1.4 + uA * exp(-d * 14.0) * 0.5) * fl * reach;
    c += uA * 0.18 * fl * fl;
    return c;
  }

  vec3 sceneMonitor(vec2 p) {
    float x01 = p.x / uAspect + 0.5;
    vec2 g = abs(fract(p * 6.0) - 0.5);
    float grid = step(0.47, max(g.x, g.y)) * 0.05 + 0.01;
    float head = fract(uBeat / 4.0);
    float age = fract(head - x01);
    float amp = mix(1.0, floor(x01 * 4.0) < 0.5 ? 0.9 : 0.0, uFlat);
    float ph = fract(x01 * 4.0);
    float y = ecg(ph) * amp + 0.06;
    float dy = (ecg(ph + 0.002) - ecg(ph - 0.002)) * amp / (0.004 / 4.0 * uAspect);
    float d = abs(p.y - y) / sqrt(1.0 + dy * dy);
    float line = smoothstep(0.028, 0.008, d) * (exp(-age * 2.5) * 0.9 + 0.1);
    float hamp = mix(1.0, floor(head * 4.0) < 0.5 ? 0.9 : 0.0, uFlat);
    float dot = smoothstep(0.05, 0.0, length(vec2((x01 - head) * uAspect, p.y - (ecg(fract(head * 4.0)) * hamp + 0.06))));
    vec3 trace = vec3(1.0, 0.06, 0.04);
    return trace * (line * 1.2 + dot * 1.5) + vec3(0.4, 0.04, 0.03) * grid;
  }

${BRAND_GLSL}

  void main() {
    vec2 cells = vUv * uLeds;
    vec2 cuv = (floor(cells) + 0.5) / uLeds;
    vec2 p = (cuv - 0.5) * vec2(uAspect, 1.0);
    vec3 c;
    if (uScene < 0.5) c = sceneECG(p);
    else if (uScene < 1.5) c = sceneStar(p);
    else if (uScene < 2.5) c = sceneTunnel(p);
    else if (uScene < 3.5) c = sceneBars(p);
    else if (uScene < 4.5) c = sceneChevron(p);
    else if (uScene < 5.5) c = sceneChecker(p);
    else if (uScene < 6.5) c = scenePlasma(p);
    else if (uScene < 7.5) c = sceneBurst(p);
    else if (uScene < 8.5) c = sceneMoon(p);
    else if (uScene < 9.5) c = sceneEyes(p);
    else if (uScene < 10.5) c = sceneStorm(p);
    else if (uScene < 11.5) c = sceneMonitor(p);
    else c = sceneBrand(p, uScene - 20.0);
    // the artist and the title, over the picture dimmed behind them: in the wall's top half, clear of the booth and
    // the DJ in front of its lower half (seen from the dance floor his head's up to ~3.3 m up the wall; the title's from 3.45)
    if (uTitle > 0.0) {
      vec2 tuv = (p - vec2(0.0, 0.27)) / vec2(0.92, 0.46) + 0.5;
      float a = 0.0;
      if (tuv.x > 0.0 && tuv.x < 1.0 && tuv.y > 0.0 && tuv.y < 1.0) a = texture2D(uTitleTex, tuv).a;
      c = mix(c, c * 0.22, uTitle * 0.85);
      c = mix(c, vec3(1.15 + 0.5 * uKick), a * uTitle);
    }
    // the LEDs: a dot in each cell, flat once a cell is smaller than a few screen pixels
    vec2 f = fract(cells) - 0.5;
    float px = max(fwidth(cells.x), fwidth(cells.y));
    float aa = 0.5 * px + 0.03;
    float dotm = 1.0 - smoothstep(0.32 - aa, 0.32 + aa, max(abs(f.x), abs(f.y)));
    float mask = mix(dotm * 2.2, 1.0, smoothstep(0.2, 0.45, px));
    float fog = exp(-uFog * uFog * vDist * vDist);
    gl_FragColor = vec4((c * mask * uBright + vec3(0.002)) * fog, 1.0);
  }
`;
