import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';
import { loadWorld, u2t } from './world.js';
import { materialFor } from './materials.js';
import { Player, updateDoors } from './player.js';
import { Sound } from './audio.js';
import { TouchControls } from './touch.js';
import { DoorCheck } from './doorcheck.js';
import { Refusals } from './refusals.js';
import { Effects } from './effects.js';
import { MenuShot } from './menushot.js';
import { Gyro } from './gyro.js';
import { DJ } from './dj.js';
import { Dancer, borrowDances } from './dancer.js';

THREE.Mesh.prototype.raycast = acceleratedRaycast;
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');                   // ?debug: runs without the pointer lock (scripted tests)
// a phone or tablet (?touch forces it): touch controls, and a cheaper picture: render at 1 x (not the screen's 2-3 x),
// half the real lights, smaller shadow maps, no bloom
const TOUCH = params.has('touch') || (matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0);
document.body.classList.toggle('touch', TOUCH);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.02;       // the lights are in physical units (candela)
renderer.info.autoReset = false;           // renderer.info counts a whole frame (shadows, every pass), reset in the loop
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.FogExp2(0x15130f, 0.045);       // the haze (Unreal: height fog 0.03, warm grey)
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.05, 60);   // 95 deg across at 16:9; the
                                                                                     // haze is black long before 60 m
// vertical fov for a given width across (deg) at the current aspect
const across = (deg) => THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(deg / 2)) / camera.aspect));
// 80 deg tall (95 across at 16:9); a phone held sideways is wider than 16:9: keep it 95 across there rather than stretch
// further; held upright, 80 tall would leave ~40 across, so open it up to keep ~65 across, at most 100 tall
const fov = () => TOUCH && camera.aspect > 16 / 9 ? across(95) : THREE.MathUtils.clamp(across(65), 80, 100);
camera.fov = fov();
camera.updateProjectionMatrix();

// the grade: bloom, then a vignette and grain (Unreal: bloom 0.5, vignette 0.35, grain 0.12)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.4, 40);   // threshold in scene units (before the exposure)
composer.addPass(bloom);
bloom.enabled = !TOUCH;
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, underwater: { value: 0 }, dead: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; uniform float underwater; uniform float dead; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 d = vUv - 0.5;
      c *= 1.0 - 0.35 * smoothstep(0.2, 0.8, dot(d, d) * 2.2);
      c += (h(vUv * 917.0 + fract(time * 7.3)) - 0.5) * 0.045;
      c = mix(c, c * vec3(0.25, 0.6, 0.65), underwater);
      c = mix(c, vec3(0.5, 0.025, 0.02) * (0.12 + 1.4 * dot(c, vec3(0.299, 0.587, 0.114))), dead);   // drained to dark red
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(grade);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = fov();
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

const overlay = document.getElementById('overlay');
const go = document.getElementById('go');
// ?propstest[=N[,K]]: a synthetic set of props in place of layout.props, to measure their instancing (propstest.js,
// loaded only then)
const propsTest = params.has('propstest') ? (await import('./propstest.js')).propsTest(params.get('propstest')) : null;
const world = await loadWorld(scene, (f) => { go.textContent = `Loading… ${Math.round(f * 100)}%`; },
  { ...(TOUCH ? { realLights: 4, shadowSize: 256 } : {}), propsTest, lockBreakDoor: true,
    anisotropy: renderer.capabilities.getMaxAnisotropy() });
const player = new Player(camera, world, renderer.domElement);
// the ambulance bay's rave (user 2026-12-10; rave.js): its lights run all the time (seen through the doors' windows),
// its song fades in once you're inside; the ambulances load after the start. Never allowed to stop the game loading
const rave = world.bay ? await import('./rave.js').then((m) => new m.Rave({ scene, bay: world.bay.layout, u2t,
  materialFor, gltf: world.loader, touch: TOUCH, washes: world.bay.washes })).catch((e) => {
  console.warn('rave:', e);
  return null;
}) : null;
let raveAudio = false;
let inBay = false;
let bayFor = 0;               // s the player's been in the bay this time
const BAY_WAIT = 30;          // s the pager waits outside it before it gives up and wanders back toward the start
const pagerHome = world.start.pos.clone().setY(0);
// the DJ (dj.js: the user's character, behind the booth, dancing to the song's beat; loads after the start)
const dj = world.bay?.layout.dj_cm ? new DJ({ scene, gltf: world.loader, at: u2t(world.bay.layout.dj_cm),
  yaw: -Math.PI / 2 }) : null;
// the dancers (dancer.js: the user's characters on the dance floor, dancing Tripo's dances locked to the song's beat;
// they load after the start; one without a dance borrows it from another once they're all in)
const dancers = (world.bay?.dancers || []).map((d, index) => new Dancer({ scene, gltf: world.loader, index, ...d }));
Promise.all(dancers.map((d) => d.loaded)).then(() => borrowDances(dancers)).catch((e) => console.warn('dancers:', e));
// (they walk in the Thriller remix: the player's pushed out of each, where it is; and its lights find them, the zombie
// plant at the wedge's point most of all)
for (const d of dancers) world.bodies.push({ p: d.group.position, r: 0.3, h: 1.8 });
if (rave) {
  rave.spots = dancers.map((d) => d.group.position);
  rave.focus = dancers.find((d) => d.name === 'plant')?.group.position || null;
  // a test hook: ?song=thriller (and &at=s into it) starts the bay's playlist there
  if (params.get('song')) rave.ready.then(() => rave.setSong(params.get('song'), +(params.get('at') || 0)));
}
// the bay's song's "now playing" card (#np): its artist, title, cover and (if it has one) a link, from its beat map;
// big for BIG_FOR s as it fades in, then small while it plays; its link clickable on the pause screen (a computer: the
// mouse is locked while playing), on a phone a tap any time (the game pauses as the page goes to the background)
// The playlist's songs each their own (rave.js's song: { artist, title, cover, link }), set as each starts
const np = document.getElementById('np');
const NP_BIG_FOR = 8;
let npSince = -1;
const npImg = np.querySelector('img');
const setCard = (m) => {
  np.querySelector('b').textContent = m.title || '';
  np.querySelector('span').textContent = m.artist || '';
  if (m.cover) npImg.src = m.cover;
  npImg.style.display = m.cover ? '' : 'none';
  if (m.link) {
    np.href = m.link;
    np.title = `${m.title} by ${m.artist}`;
  } else {
    np.removeAttribute('href');
    np.removeAttribute('title');
  }
  np.classList.toggle('link', !!m.link);
};
if (rave) {
  rave.ready.then(() => setCard(rave.song)).catch((e) => console.warn('now playing:', e));
  rave.onSongStart = (m) => {
    setCard(m);
    npSince = 0;              // (big again for the next song)
  };
}
const nowPlaying = (level, active, frame) => {
  const on = level > 0.05;
  if (on && npSince < 0) npSince = 0;
  if (!on) npSince = -1;
  else npSince += frame;
  np.classList.toggle('on', on);
  np.classList.toggle('big', on && npSince < NP_BIG_FOR);
  np.classList.toggle('live', on && (!active || TOUCH) && np.classList.contains('link'));
};
// the beat without rave.js (128 bpm from the game's clock)
const beatAt = (t) => {
  const b = t * 128 / 60;
  return { beat: Math.floor(b), phase: b % 1, bar: Math.floor(b / 4), barPhase: (b / 4) % 1, loud: 0.7, kick: 0.8 };
};
const sound = new Sound();
let soundReady = null;
// a sound effect, only once the sound's started, and never allowed to stop the game if it fails (a throw inside the
// frame loop ends the loop)
const sfx = (play) => {
  if (!sound.ready) return;
  try { play(); } catch (e) { console.error(e); }
};
// the REFUSAL clipboards (refusals.js): picked up, thrown (click or F; THROW on a phone) to stun the pager; the
// explosion when you win (effects.js). The camera carries the one in your hand, so it's in the scene
scene.add(camera);
const fx = new Effects(scene);
const refusals = new Refusals(scene, camera, world, {
  anisotropy: renderer.capabilities.getMaxAnisotropy(), touch: TOUCH,
  onPickup: () => sfx(() => sound.pickup()),
  onThrow: () => sfx(() => sound.throwIt()),
  onHit: (p, dir) => {
    world.pager.stun();
    fx.sparks(p, dir, world.pager.pos.y);
    sfx(() => sound.stun(p.distanceTo(camera.position)));
  },
  onClatter: (p) => sfx(() => sound.clatter(p.distanceTo(camera.position))),
});
player.onStep = (kind, wading) => sound.ready && sound.step(kind, wading);
player.onLand = () => sound.ready && sound.land();
player.onLocked = (kind) => sound.ready && sound.rattle(kind);
// stand at a door to check it (the break room's stays locked till then): phones, tablets and desktops alike
const doorCheck = new DoorCheck(world, {
  onLocked: (kind) => sound.ready && sound.rattle(kind),
  onUnlock: () => sound.ready && sound.unlock(),
});
world.newRun();
refusals.newRun(player.pos);
player.update(0);
renderer.compile(scene, camera);
overlay.classList.remove('loading');
go.textContent = TOUCH ? 'Tap to enter' : 'Click to enter';

// touch: no pointer lock; the game runs while `playing` (the overlay's tap starts it, the pause button stops it)
let playing = false;
const touch = TOUCH && new TouchControls(player, { onPause: () => setPlaying(false), onRestart: () => restart(),
  onThrow: () => throwRefusal() });
// turning the phone to look (gyro.js), on a phone: off until GYRO's tapped, and that tap asks for motion access (user
// 2026-12-10: "the user presses the gyro button to activate the feature"); body.gyro-on lights GYRO; not available here
// (no sensor, or an embedding page's frame that gets no motion): GYRO goes (body.gyro-na). Embedded on a page that asks
// for the game (an iPhone's only way in a frame), the game holds (paused) while that page's question is up.
let heldForGyro = false;
let gyroOffered = false;
const gyro = TOUCH ? new Gyro(player, {
  onReady: () => refusals.say('GYRO ON<span>turn the phone to look around</span>', 2),
  onHost: () => document.body.classList.remove('gyro-na'),
  onAsking: () => { if (playing) { heldForGyro = true; setPlaying(false); } },
  onAsked: () => { if (heldForGyro) { heldForGyro = false; setPlaying(true); } },
  onCancel: (quiet) => {
    document.body.classList.remove('gyro-on');
    refusals.say(quiet ? 'GYRO OFF<span>tap GYRO (top right) to turn it on</span>' : 'GYRO OFF', quiet ? 3 : 1.2);
  },
  onUnavailable: (why, quiet) => {
    document.body.classList.remove('gyro-on');
    if (why === 'none') document.body.classList.add('gyro-na');
    if (quiet) return;    // (offered as the game started: no news the player didn't ask for)
    const own = self !== top && !gyro.host ? '; it may work on the game\'s own page' : '';
    refusals.say(`${why === 'none' ? 'TURNING THE PHONE ISN\'T AVAILABLE HERE' : 'MOTION ACCESS WAS DENIED'}` +
      `<span>your thumb still looks around${own}</span>`, 4);
  },
}) : null;
document.body.classList.toggle('gyro-na', !!gyro && !gyro.supported);
const gyroBtn = document.getElementById('gyro');
gyroBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
gyroBtn.addEventListener('click', () => {
  if (!gyro) return;
  const on = gyro.toggle();   // (in the tap: an iPhone asks only inside one)
  document.body.classList.toggle('gyro-on', on);
  if (!on) refusals.say('GYRO OFF', 1.2);
});
function setPlaying(on) {
  playing = on;
  gyro?.setActive(on);
  document.body.classList.toggle('playing', on);
  overlay.style.display = on ? 'none' : 'flex';
  if (!on) {
    touch.reset();
    go.textContent = 'Tap to continue';
  }
  if (sound.ctx) on ? sound.ctx.resume() : sound.ctx.suspend();
}

overlay.addEventListener('click', async () => {
  if (TOUCH) {
    document.body.classList.add('gyro-asked');   // (the start screen's motion note has been read: not on a pause)
    setPlaying(true);
    // turning the phone to look, offered as the game first starts (user 2026-12-10: "I want that allow prompt to be
    // presented automatically right after the player starts the game"), in this tap (an iPhone asks only inside one)
    // and before the fullscreen request (which uses the tap up); embedded, only on a page that asks for the game (any
    // other frame gets no motion on an iPhone); quietly (gyro.js)
    if (gyro && !gyroOffered && (self === top || gyro.host)) {
      gyroOffered = true;
      if (!gyro.want) document.body.classList.toggle('gyro-on', gyro.toggle(true));
    }
    // fullscreen where the browser allows it (Android, also inside an iframe that allows it; iOS Safari has none for a
    // page); either way up: the view and the controls follow the screen as it turns
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});
  } else renderer.domElement.requestPointerLock();
  soundReady ||= sound.init();
  sound.ctx.resume();       // inside the tap: iOS only starts Web Audio from a user gesture
  if (rave && !raveAudio) {   // (its song's <audio> unlocked in this tap too: it starts later, as you walk in)
    raveAudio = true;
    try { rave.initAudio(sound.ctx, sound.master); } catch (e) { console.warn('rave audio:', e); }
  }
  await soundReady;
  if (!TOUCH || playing) sound.ctx.resume();
});
document.addEventListener('visibilitychange', () => { if (TOUCH && document.hidden && playing) setPlaying(false); });
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  overlay.style.display = locked ? 'none' : 'flex';
  if (!locked) go.textContent = 'Click to continue';
  if (sound.ctx) locked ? sound.ctx.resume() : sound.ctx.suspend();
});

// the reverb by where the player is: the hallways' on Level 0, on the stairs and upstairs (the psych ward); below
// Level 0's floor the basement's, or the pool wing's in it
function room(p) {
  const w = world.wing;
  if (p.y > -0.5) return 'hall';
  return p.x > w.x0 && p.x < w.x1 && p.z > w.z0 && p.z < w.z1 ? 'pool' : 'basement';
}

// touching the pager: the controls stop, the picture drains to dark red, the card, its alert; then back at the start
// with the break room somewhere else (a new run). R (or the touch ↻) starts a new run any time.
const DEATH = 3.5;          // s from the touch to the new run
const card = document.getElementById('dispatched');
const black = document.getElementById('black');
let diedAt = -1;            // performance.now() of the death, or -1
const fade = (el, frames, ms, delay = 0) => {
  for (const a of el.getAnimations()) a.cancel();
  el.animate(frames, { duration: ms, delay, fill: 'forwards', easing: 'ease-in-out' });
};
function die() {
  diedAt = performance.now();
  player.vel.set(0, 0, 0);
  player.moving = 0;
  touch && touch.reset();
  doorCheck && doorCheck.reset();
  if (sound.ready) sound.dispatched(DEATH);
  fade(card, [{ opacity: 0 }, { opacity: 1 }], 700, 450);
  card.firstElementChild.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }],
    { duration: DEATH * 1000, fill: 'forwards' });
  setTimeout(() => fade(black, [{ opacity: 0 }, { opacity: 1 }], 450), (DEATH - 0.5) * 1000);
  setTimeout(() => {
    diedAt = -1;
    for (const a of card.getAnimations({ subtree: true })) a.cancel();
    restart();
  }, DEATH * 1000);
}
function restart() {
  if (diedAt >= 0) return;
  wonAt = -1;
  leaving = false;
  shake = 0;
  document.body.classList.remove('won');
  for (const a of wonCard.getAnimations({ subtree: true })) a.cancel();
  for (const a of wonBar.getAnimations()) a.cancel();
  sfx(() => sound.stopCheer());
  player.respawn();
  world.newRun();
  refusals.newRun(player.pos);
  fx.clear();
  doorCheck && doorCheck.reset();
  runStart = t;
  fade(black, [{ opacity: 1 }, { opacity: 0 }], 700);
}

// the break room reached (user, 2026-12-09: "if the player finds the break room and enters it, the pager explodes
// and a message pops up saying they won the game, with an option to restart it"; then, 2026-12-10: "let them be able
// to walk around in it, and they can restart the game by returning to the hallway. There should still be some kind of
// You Won animation"): wherever it is, it blows up (the boom, the floor shaking under you); then YOU WON plays over
// the view (#won: it lands, glowing, the lines after it) while you go on walking round the room, and after WON_HOLD
// settles into a banner at the top (#wonbar). Back out of the door into the hallway: black, and a new run (R too)
const WIN_CARD = 1.7;       // s from the explosion to the card
const WON_HOLD = 6;         // s the card stays before it settles into the banner
const wonCard = document.getElementById('won');
const wonBar = document.getElementById('wonbar');
let wonAt = -1;             // performance.now() of the win, or -1
let leaving = false;        // out of the room after the win: going black for the new run
let runStart = 0;           // t at the run's start
let shake = 0;              // m, dying away
function win() {
  wonAt = performance.now();
  doorCheck && doorCheck.reset();
  // the card first, so nothing after can keep it away (user, 2026-12-09: the pager blew up and no card came: the
  // explosion's sound threw before this was set)
  const secs = Math.round(t - runStart);
  const time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  document.getElementById('wontime').textContent = time;
  document.getElementById('wonbartime').textContent = `FOUND IN ${time}`;
  const at = wonAt;
  setTimeout(() => {
    if (wonAt !== at) return;
    document.body.classList.add('won');
    showWon();
    sfx(() => sound.win());
  }, WIN_CARD * 1000);
  const c = world.pager.center.clone();
  const d = c.distanceTo(camera.position);
  fx.explode(c, world.pager.pos.y, world.pager.glow);
  world.pager.explode();
  sfx(() => sound.explode(d));
  sfx(() => sound.cheer());     // (user 2026-12-10: their cheering, as you enter the room)
  shake = 0.09 * THREE.MathUtils.clamp(1 - d / 45, 0.3, 1);
}
// YOU WON: the darkening comes in, the title lands from big and blurred, glowing; the lines rise in after it; it
// pulses; after WON_HOLD it all fades and the banner drops in at the top
function showWon() {
  const [h2, ...lines] = wonCard.querySelectorAll('h2, p');
  fade(wonCard, [{ opacity: 0 }, { opacity: 1 }], 600);
  h2.animate([
    { opacity: 0, transform: 'scale(2.2)', filter: 'blur(14px)', letterSpacing: '0.6em' },
    { opacity: 1, transform: 'scale(0.96)', filter: 'blur(0)', letterSpacing: '0.04em', offset: 0.75 },
    { opacity: 1, transform: 'scale(1)', filter: 'blur(0)', letterSpacing: '0.04em' },
  ], { duration: 1200, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'both' });
  h2.animate([
    { textShadow: '0 0 0.06em rgba(255, 220, 140, 0.6), 0 0 0.4em rgba(255, 170, 60, 0.45)' },
    { textShadow: '0 0 0.12em rgba(255, 230, 160, 0.9), 0 0 0.9em rgba(255, 170, 60, 0.75)' },
  ], { duration: 1100, delay: 1200, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' });
  lines.forEach((p, i) => p.animate([
    { opacity: 0, transform: 'translateY(14px)' },
    { opacity: p.classList.contains('time') ? 0.55 : 0.85, transform: 'none' },
  ], { duration: 700, delay: 900 + i * 350, easing: 'ease-out', fill: 'both' }));
  wonCard.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 900, delay: WON_HOLD * 1000, fill: 'forwards',
    easing: 'ease-in' });
  wonBar.animate([{ opacity: 0, transform: 'translateY(-16px)' }, { opacity: 1, transform: 'none' }],
    { duration: 700, delay: WON_HOLD * 1000 + 600, fill: 'both', easing: 'ease-out' });
}
// back out in the hallway after the win: black, then the new run (restart() brings the picture back)
const LEAVE = 0.45;         // s to black
function leaveRoom() {
  leaving = true;
  fade(black, [{ opacity: 0 }, { opacity: 1 }], LEAVE * 1000);
  setTimeout(() => { if (leaving) restart(); }, LEAVE * 1000);
}
function playAgain() {
  restart();
  if (!TOUCH && !DEBUG) renderer.domElement.requestPointerLock();
  sound.ctx?.resume();
}

// throwing a REFUSAL: the left button or F on a computer (in the game), THROW on a phone
function throwRefusal() {
  if (diedAt < 0 && wonAt < 0) refusals.throw(player);
}
renderer.domElement.addEventListener('mousedown', (e) => {
  if (e.button === 0 && document.pointerLockElement === renderer.domElement) throwRefusal();
});

// the music on / off (music.js): M, or the ♪ button on a touch screen; remembered (before the sound's started too)
const MUSIC_KEY = 'emsrooms.music';
document.body.classList.toggle('nomusic', localStorage.getItem(MUSIC_KEY) === 'off');
function toggleMusic() {
  let on;
  if (sound.music) on = sound.music.toggle();
  else {
    on = localStorage.getItem(MUSIC_KEY) === 'off';
    localStorage.setItem(MUSIC_KEY, on ? 'on' : 'off');
  }
  document.body.classList.toggle('nomusic', !on);
  refusals.say(on ? 'MUSIC ON' : 'MUSIC OFF', 1.2);
}
const musicBtn = document.getElementById('music');
musicBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
musicBtn.addEventListener('click', toggleMusic);

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyM') toggleMusic();
  const inGame = DEBUG || document.pointerLockElement === renderer.domElement;
  if (e.code === 'KeyR' && wonAt >= 0) playAgain();
  else if (e.code === 'KeyR' && inGame) restart();
  if (e.code === 'KeyF' && inGame) throwRefusal();
});

const timer = new THREE.Timer();
if (DEBUG && TOUCH) setPlaying(true);
else if (DEBUG) overlay.style.display = 'none';
// the start screen's shot behind the menu (menushot.js): the pager hovering far down hallway A, until the game first runs
const menuShot = !DEBUG && world.menuShot ? new MenuShot(camera, world, document.querySelector('#overlay .stage'),
  { hide: refusals.items.map((it) => it.g) }) : null;
let title = !!menuShot;
let t = 0;
// the game's time: a frame's real time (to MAX_FRAME: past that, a stall, a hidden tab, it's lost) in steps of STEP at
// most for what moves and collides: the player, the pager, the doors, the clipboards. (User 2026-12-10: "the player
// isn't running at full speed": each frame was capped at 1/20 s, so every hitch over 50 ms (shadows re-rendered,
// the props gathered again, a storey shown) lost time; at an average 24 fps the player covered 3.9 m/s, not 5.2)
const STEP = 1 / 30;
const MAX_FRAME = 0.25;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const frame = Math.min(timer.getDelta(), MAX_FRAME);
  const steps = Math.max(1, Math.ceil(frame / STEP - 1e-6));
  const dt = frame / steps;
  const active = DEBUG || playing || document.pointerLockElement === renderer.domElement;
  renderer.info.reset();
  if (title && active) {                    // the game's begun: the player's view from now on
    title = false;
    menuShot.end();
    camera.fov = fov();
    camera.updateProjectionMatrix();
  }
  for (let i = 0; i < steps; i++) {
    t += dt;
    const won = wonAt >= 0;
    const dying = diedAt >= 0;
    if (active && !dying && !leaving) {
      player.update(dt);                    // (after the win too: you walk round the room)
      if (!won) {
        // it hunts you (pager.js); not into the ambulance bay: there it waits in the hallway outside its doors
        inBay = !!world.bay?.inside(player.pos);
        bayFor = inBay ? bayFor + dt : 0;
        world.pager.chase(dt, !inBay ? player.pos : bayFor < BAY_WAIT ? world.bay.wait : pagerHome);
        if (doorCheck) doorCheck.update(dt, player);
        if (!inBay && world.pager.touches(player.pos)) die();
        else if (world.inBreakRoom(player.pos)) win();
      } else if (world.leftBreakRoom(player.pos)) leaveRoom();
    }
    if (active) refusals.update(dt, t, player, diedAt < 0 && wonAt < 0);
    if (active && diedAt < 0 && wonAt < 0) world.pager.pushDoors(world.doors);   // the exit doors swing open for it too
    updateDoors(world.doors, dt);
  }
  const dying = diedAt >= 0;
  if (active) fx.update(frame);
  if (shake > 0 && active) {               // (round where player.update just put the eye)
    camera.position.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      .multiplyScalar(shake * 2));
    shake = Math.max(0, shake - frame * 0.09);
  }
  grade.uniforms.dead.value = dying ? Math.min(1, (now - diedAt) / 800) : 0;
  if (title) menuShot.frame(t);            // (before the lights are handed out from where it looks)
  world.update(t, frame, camera.position);
  if (rave) {
    try {
      // (paused in there, it stays "inside": the song stops with the sound and the card stays up, its link clickable)
      rave.update(frame, t, { eye: camera.position, inside: inBay && diedAt < 0, near: world.bay.near() });
    } catch (e) { console.error(e); }
    sound.quiet = rave.level;
    nowPlaying(rave.level, active, frame);
  }
  if (dj && world.bay) {
    try {
      dj.update(frame, rave ? rave.beat() : beatAt(t), world.bay.near());
    } catch (e) { console.error(e); }
    if (world.bay.djSpot) world.bay.djSpot.level = 0.22;     // (his key light, warm, steady: 440 cd from the front truss)
  }
  if (dancers.length && world.bay) {
    try {
      const beat = rave ? rave.beat() : beatAt(t);
      for (const d of dancers) d.update(frame, beat, world.bay.near());
    } catch (e) { console.error(e); }
  }
  if (title) menuShot.pose(t);             // (after the pager's posed where it really is)
  const w = world.pools.find((q) => camera.position.x > q.x0 && camera.position.x < q.x1 &&
    camera.position.z > q.z0 && camera.position.z < q.z1 && camera.position.y < q.water);
  grade.uniforms.underwater.value = w ? 1 : 0;
  grade.uniforms.time.value = t;
  if (active && sound.ready) sound.update(frame, camera, player, world, room(player.pos));
  composer.render();
  if (active) adapt(frame);
});

// a slow machine: drop the render resolution a step at a time while it runs under 40 fps
const STEPS = TOUCH ? [Math.min(devicePixelRatio, 1), 0.75, 0.6, 0.5] : [Math.min(devicePixelRatio, 1.5), 1, 0.75, 0.6];
let level = 0;
let frames = 0;
let spent = 0;
function adapt(dt) {
  frames++;
  spent += dt;
  if (spent < 3) return;
  const fps = frames / spent;
  frames = spent = 0;
  if (fps < 40 && level < STEPS.length - 1 && !document.hidden) {
    renderer.setPixelRatio(STEPS[++level]);
    composer.setPixelRatio(STEPS[level]);
  }
}

window.__game = { player, world, camera, renderer, scene, sound, touch, doorCheck, restart, refusals, fx, win, gyro, rave, dj, dancers };   // for debugging from the console
