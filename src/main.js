import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';
import { loadWorld } from './world.js';
import { Player, updateDoors } from './player.js';
import { Sound } from './audio.js';
import { TouchControls } from './touch.js';
import { DoorCheck } from './doorcheck.js';
import { Refusals } from './refusals.js';
import { Effects } from './effects.js';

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
  { ...(TOUCH ? { realLights: 4, shadowSize: 256 } : {}), propsTest, lockBreakDoor: true });
const player = new Player(camera, world, renderer.domElement);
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
function setPlaying(on) {
  playing = on;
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
    setPlaying(true);
    // fullscreen where the browser allows it (Android, also inside an iframe that allows it; iOS Safari has none for a
    // page); either way up: the view and the controls follow the screen as it turns
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch?.(() => {});
  } else renderer.domElement.requestPointerLock();
  soundReady ||= sound.init();
  sound.ctx.resume();       // inside the tap: iOS only starts Web Audio from a user gesture
  await soundReady;
  if (!TOUCH || playing) sound.ctx.resume();
});
document.addEventListener('visibilitychange', () => { if (TOUCH && document.hidden && playing) setPlaying(false); });
document.addEventListener('pointerlockchange', () => {
  if (wonAt >= 0) return;     // the win card's up: no pause overlay, the sound plays on
  const locked = document.pointerLockElement === renderer.domElement;
  overlay.style.display = locked ? 'none' : 'flex';
  if (!locked) go.textContent = 'Click to continue';
  if (sound.ctx) locked ? sound.ctx.resume() : sound.ctx.suspend();
});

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
  shake = 0;
  document.body.classList.remove('won');
  for (const a of wonCard.getAnimations()) a.cancel();
  player.respawn();
  world.newRun();
  refusals.newRun(player.pos);
  fx.clear();
  doorCheck && doorCheck.reset();
  runStart = t;
  fade(black, [{ opacity: 1 }, { opacity: 0 }], 700);
}

// the break room reached (user, 2026-12-09: "if the player finds the break room and enters it, the pager explodes
// and a message pops up saying they won the game, with an option to restart it"): wherever it is, it blows up (the
// boom, the floor shaking under you); then the card, and the pointer's freed to click PLAY AGAIN
const WIN_CARD = 1.7;       // s from the explosion to the card
const wonCard = document.getElementById('won');
let wonAt = -1;             // performance.now() of the win, or -1
let runStart = 0;           // t at the run's start
let shake = 0;              // m, dying away
const shakeAt = new THREE.Vector3();
function win() {
  wonAt = performance.now();
  player.vel.set(0, 0, 0);
  player.moving = 0;
  touch && touch.reset();
  doorCheck && doorCheck.reset();
  // the card first, so nothing after can keep it away (user, 2026-12-09: the pager blew up and no card came: the
  // explosion's sound threw before this was set)
  const secs = Math.round(t - runStart);
  document.getElementById('wontime').textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const at = wonAt;
  setTimeout(() => {
    if (wonAt !== at) return;
    document.body.classList.add('won');
    fade(wonCard, [{ opacity: 0 }, { opacity: 1 }], 900);
    sfx(() => sound.win());
    if (!TOUCH && document.pointerLockElement) document.exitPointerLock();
  }, WIN_CARD * 1000);
  const c = world.pager.center.clone();
  const d = c.distanceTo(camera.position);
  fx.explode(c, world.pager.pos.y, world.pager.glow);
  world.pager.explode();
  sfx(() => sound.explode(d));
  shakeAt.copy(camera.position);
  shake = 0.09 * THREE.MathUtils.clamp(1 - d / 45, 0.3, 1);
}
function playAgain() {
  restart();
  if (!TOUCH && !DEBUG) renderer.domElement.requestPointerLock();
  sound.ctx?.resume();
}
document.getElementById('again').addEventListener('click', (e) => { e.stopPropagation(); playAgain(); });
document.getElementById('again').addEventListener('pointerdown', (e) => e.stopPropagation());

// throwing a REFUSAL: the left button or F on a computer (in the game), THROW on a phone
function throwRefusal() {
  if (diedAt < 0 && wonAt < 0) refusals.throw(player);
}
renderer.domElement.addEventListener('mousedown', (e) => {
  if (e.button === 0 && document.pointerLockElement === renderer.domElement) throwRefusal();
});

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const inGame = DEBUG || document.pointerLockElement === renderer.domElement;
  if (e.code === 'KeyR' && wonAt >= 0) playAgain();
  else if (e.code === 'KeyR' && inGame) restart();
  if (e.code === 'KeyF' && inGame) throwRefusal();
});

const timer = new THREE.Timer();
if (DEBUG && TOUCH) setPlaying(true);
else if (DEBUG) overlay.style.display = 'none';
let t = 0;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 1 / 20);
  t += dt;
  const won = wonAt >= 0;
  const active = DEBUG || playing || won || document.pointerLockElement === renderer.domElement;
  const dying = diedAt >= 0;
  renderer.info.reset();
  if (active && !dying && !won) {
    player.update(dt);
    world.pager.chase(dt, player.pos);      // it hunts you (pager.js)
    if (doorCheck) doorCheck.update(dt, player);
    if (world.pager.touches(player.pos)) die();
    else if (world.inBreakRoom(player.pos)) win();
  }
  if (active) {
    refusals.update(dt, t, player, !dying && !won);
    fx.update(dt);
  }
  if (shake > 0) {
    camera.position.copy(shakeAt).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)
      .multiplyScalar(shake * 2));
    shake = Math.max(0, shake - dt * 0.09);
  }
  grade.uniforms.dead.value = dying ? Math.min(1, (now - diedAt) / 800) : 0;
  updateDoors(world.doors, dt);
  world.update(t, dt, camera.position);
  const w = world.pools.find((q) => camera.position.x > q.x0 && camera.position.x < q.x1 &&
    camera.position.z > q.z0 && camera.position.z < q.z1 && camera.position.y < q.water);
  grade.uniforms.underwater.value = w ? 1 : 0;
  grade.uniforms.time.value = t;
  if (active && sound.ready) sound.update(dt, camera, player, world, room(player.pos));
  composer.render();
  if (active) adapt(dt);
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

window.__game = { player, world, camera, renderer, scene, sound, touch, doorCheck, restart, refusals, fx, win };   // for debugging from the console
