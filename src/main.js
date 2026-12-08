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

THREE.Mesh.prototype.raycast = acceleratedRaycast;
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.02;       // the lights are in physical units (candela)
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.FogExp2(0x15130f, 0.045);       // the haze (Unreal: height fog 0.03, warm grey)
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.05, 200);   // 95 deg across at 16:9

// the grade: bloom, then a vignette and grain (Unreal: bloom 0.5, vignette 0.35, grain 0.12)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.4, 40);   // threshold in scene units (before the exposure)
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, underwater: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; uniform float underwater; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 d = vUv - 0.5;
      c *= 1.0 - 0.35 * smoothstep(0.2, 0.8, dot(d, d) * 2.2);
      c += (h(vUv * 917.0 + fract(time * 7.3)) - 0.5) * 0.045;
      c = mix(c, c * vec3(0.25, 0.6, 0.65), underwater);
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(grade);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

const overlay = document.getElementById('overlay');
const go = document.getElementById('go');
const world = await loadWorld(scene, (f) => { go.textContent = `Loading… ${Math.round(f * 100)}%`; });
const player = new Player(camera, world, renderer.domElement);
const sound = new Sound();
let soundReady = null;
player.onStep = (kind, wading) => sound.ctx && sound.step(kind, wading);
player.onLand = () => sound.ctx && sound.land();
player.update(0);
renderer.compile(scene, camera);
overlay.classList.remove('loading');
go.textContent = 'Click to enter';

overlay.addEventListener('click', async () => {
  renderer.domElement.requestPointerLock();
  soundReady ||= sound.init();
  await soundReady;
  sound.ctx.resume();
});
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  overlay.style.display = locked ? 'none' : 'flex';
  if (!locked) go.textContent = 'Click to continue';
  if (sound.ctx) locked ? sound.ctx.resume() : sound.ctx.suspend();
});

const wing = { x0: 6, x1: 44.4, z0: -32.4, z1: -7.8 };
function room(p) {
  if (p.y > -0.5) return 'hall';
  return p.x > wing.x0 && p.x < wing.x1 && p.z > wing.z0 && p.z < wing.z1 ? 'pool' : 'basement';
}

const timer = new THREE.Timer();
const DEBUG = new URLSearchParams(location.search).has('debug');   // ?debug: runs without the pointer lock
if (DEBUG) overlay.style.display = 'none';
let t = 0;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 1 / 20);
  t += dt;
  const active = DEBUG || document.pointerLockElement === renderer.domElement;
  if (active) player.update(dt);
  updateDoors(world.doors, dt);
  world.update(t, dt, camera.position);
  const w = world.pools.find((q) => camera.position.x > q.x0 && camera.position.x < q.x1 &&
    camera.position.z > q.z0 && camera.position.z < q.z1 && camera.position.y < q.water);
  grade.uniforms.underwater.value = w ? 1 : 0;
  grade.uniforms.time.value = t;
  if (active && sound.ctx) sound.update(dt, camera, player, world, room(player.pos));
  composer.render();
  if (active) adapt(dt);
});

// a slow machine: drop the render resolution a step at a time while it runs under 40 fps
const STEPS = [Math.min(devicePixelRatio, 1.5), 1, 0.75, 0.6];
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

window.__game = { player, world, camera, renderer, scene, sound };   // for debugging from the console
