// The LED wall's Burnout Badge Co scenes on their own (not part of the game; not using rave.js):
// http://127.0.0.1:5173/tools/led_brand_harness.html on the dev server.
// The wall as rave.js draws it (5.8 x 3.8 m, an LED every 3 cm: each LED shows the scene at its centre, a dot mask, x
// LED_NITS and the section's brightness, the bay's haze), src/ledbrand.js's chunk for the scene, the renderer, ACES at
// exposure 0.02, bloom (threshold 40) and grain as main.js's; a beat clock at 128 BPM.
// URL: scene=N (0-5), all (the six side by side), section=intro|groove|breakdown|build|drop|outro (the brightness and the
// kick as rave.js gives them; default the scene's first), bright=B (x LED_NITS, overrides), pulse=P (the kick's size),
// beat=B (the clock's start), freeze, rate=R, reduced (prefers-reduced-motion as rave.js passes it: the clock halved, the
// kick a quarter), dj (the booth and the DJ in front, as seen from the dance floor), flat (no LED dots: as from far),
// dist=M (the camera's distance from the wall), zoom=Z & at=X,Y (a closer look at the wall's point X,Y in the scenes'
// p units), fog=D (the haze's density, 0.045 as the bay's) and seen=M (how far off
// the haze is reckoned for: 10 m, the dance floor's middle; not the harness camera's distance), vignette, nobloom,
// clean (no HUD).
// Keys: 0-5 the scene, A all, R reduced, D the DJ, F flat, space pauses, , and . step a quarter beat (paused), S the
// section. Console: __lb.at(beat) sets the clock (and pauses), __lb.scene = N, __lb.section = 'drop'; __lb.stage is the
// three.js scene.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { BRAND_GLSL, BRAND_SCENES, brandUniforms } from '../src/ledbrand.js';

const params = new URLSearchParams(location.search);
if (params.has('clean')) document.body.classList.add('clean');
const BPM = 128;
const LED_NITS = 20;                  // rave.js's
const W = 5.8;                        // the wall (m), as layout.bay.screen
const H = 3.8;
// rave.js's brightness and kick by section (_drawScreen's bright, PULSE); a build's at its middle
const SECTIONS = {
  intro: { bright: 0.6, pulse: 0.5 }, groove: { bright: 0.75, pulse: 0.7 }, breakdown: { bright: 0.5, pulse: 0.3 },
  build: { bright: 0.775, pulse: 0.8 }, drop: { bright: 1, pulse: 1 }, outro: { bright: 0.6, pulse: 0.3 },
};

// ---- the renderer, as main.js's
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.02;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 100);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.4, 40);
bloom.enabled = !params.has('nobloom');
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, vignette: { value: params.has('vignette') ? 1 : 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; uniform float vignette; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 d = vUv - 0.5;
      c *= 1.0 - vignette * 0.35 * smoothstep(0.2, 0.8, dot(d, d) * 2.2);
      c += (h(vUv * 917.0 + fract(time * 7.3)) - 0.5) * 0.045;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(grade);

// ---- the wall's shader: rave.js's LED_SHADER's uniforms, helpers and main() (the LED cells, the dot mask, uBright,
// the haze), the brand chunk for the scene; the DJ's silhouette over it (?dj)
const LED_SHADER = `
  uniform float uScene;
  uniform float uBeat;
  uniform float uTime;
  uniform float uKick;
  uniform float uBright;
  uniform float uReduced;
  uniform float uFog;
  uniform float uSeen;
  uniform float uAspect;
  uniform vec2 uLeds;
  uniform vec3 uA;
  uniform vec3 uB;
  uniform float uFlat;
  uniform float uDJ;
  varying vec2 vUv;
  varying float vDist;
  const float PI = 3.14159265;
  const float TAU = 6.2831853;

  float hash1(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
  vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
  float gau(float x, float c, float w) { float d = x - c; d -= floor(d + 0.5); return exp(-d * d / (w * w)); }
  ${BRAND_GLSL}
  // the booth and the DJ as seen from the dance floor (~10 m back, eyes 1.7 m up): the booth's front to ~2.1 m up the
  // wall (p.y -0.25), the DJ's head to ~3.1 m (p.y 0.02), in the middle
  float djShadow(vec2 q) {
    float d = sdBox(q - vec2(0.0, -0.4), vec2(0.54, 0.15));
    d = min(d, sdBox(q - vec2(0.0, -0.17), vec2(0.1, 0.1)) - 0.02);
    d = min(d, length(q - vec2(0.0, -0.025)) - 0.048);
    return 1.0 - smoothstep(-0.002, 0.002, d);
  }

  void main() {
    vec2 cells = vUv * uLeds;
    vec2 cuv = (floor(cells) + 0.5) / uLeds;
    vec2 p = (cuv - 0.5) * vec2(uAspect, 1.0);
    vec3 c = sceneBrand(p, uScene);
    vec2 f = fract(cells) - 0.5;
    float px = max(fwidth(cells.x), fwidth(cells.y));
    float aa = 0.5 * px + 0.03;
    float dotm = 1.0 - smoothstep(0.32 - aa, 0.32 + aa, max(abs(f.x), abs(f.y)));
    float mask = mix(dotm * 2.2, 1.0, smoothstep(0.2, 0.45, px));
    if (uFlat > 0.5) mask = 1.0;
    float fog = exp(-uFog * uFog * uSeen * uSeen);     // (rave.js: vDist, the camera's distance)
    vec3 col = (c * mask * uBright + vec3(0.002)) * fog;
    if (uDJ > 0.5) col = mix(col, vec3(0.004), 0.94 * djShadow((vUv - 0.5) * vec2(uAspect, 1.0)));
    gl_FragColor = vec4(col, 1.0);
  }
`;
const VERTEX = `
  varying vec2 vUv;
  varying float vDist;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vDist = distance(wp.xyz, cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const shared = {
  uBeat: { value: 0 }, uTime: { value: 0 }, uKick: { value: 0 }, uBright: { value: LED_NITS }, uReduced: { value: 0 },
  uFog: { value: Number(params.get('fog') ?? 0.045) }, uSeen: { value: Number(params.get('seen') ?? 10) },
  uAspect: { value: W / H },
  uLeds: { value: new THREE.Vector2(Math.round(W / 0.03), Math.round(H / 0.03)) },
  uA: { value: new THREE.Color(1, 0.03, 0.02) }, uB: { value: new THREE.Color(1, 0.92, 0.85) },
  uFlat: { value: params.has('flat') ? 1 : 0 }, uDJ: { value: params.has('dj') ? 1 : 0 },
  ...brandUniforms(),
};
const geo = new THREE.PlaneGeometry(W, H);
const walls = BRAND_SCENES.map((s) => {
  const mat = new THREE.ShaderMaterial({
    name: `LEDBrand${s.id}`, uniforms: { ...shared, uScene: { value: s.id } }, vertexShader: VERTEX, fragmentShader: LED_SHADER,
  });
  const m = new THREE.Mesh(geo, mat);
  scene.add(m);
  return m;
});

// ---- the state
const state = {
  scene: THREE.MathUtils.clamp(Number(params.get('scene') ?? 0), 0, BRAND_SCENES.length - 1),
  all: params.has('all'),
  section: params.get('section'),
  reduced: params.has('reduced'),
  paused: params.has('freeze'),
  beat: Number(params.get('beat') ?? 0),
};
const rate = Number(params.get('rate') ?? 1);
const sectionOf = () => state.section && SECTIONS[state.section] ? state.section : BRAND_SCENES[state.scene].sections[0];

function layout() {
  const gap = 0.6;
  const cols = camera.aspect >= 1 ? 3 : 2;           // three across in a wide window, two in a tall one
  const rows = Math.ceil(walls.length / cols);
  if (state.all) {
    walls.forEach((m, i) => {
      m.visible = true;
      m.position.set((i % cols - (cols - 1) / 2) * (W + gap), ((rows - 1) / 2 - Math.floor(i / cols)) * (H + gap), 0);
    });
  } else {
    walls.forEach((m, i) => {
      m.visible = i === state.scene;
      m.position.set(0, 0, 0);
    });
  }
  const w = state.all ? cols * W + (cols - 1) * gap : W;
  const h = state.all ? rows * H + (rows - 1) * gap : H;
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const fit = Math.max(h * 0.54 / tanH, w * 0.54 / (tanH * camera.aspect));
  const at = !state.all && params.get('at')?.split(',').map((v) => Number(v) * H) || [0, 0];
  const zoom = state.all ? 1 : Number(params.get('zoom') ?? 1);
  camera.position.set(at[0], at[1], params.has('dist') && !state.all ? Number(params.get('dist')) : fit / zoom);
  camera.lookAt(at[0], at[1], 0);
}
layout();
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  layout();
});

addEventListener('keydown', (e) => {
  if (/^Digit[0-9]$/.test(e.code)) {
    const n = Number(e.code.slice(5));
    if (n < BRAND_SCENES.length) { state.scene = n; state.all = false; layout(); }
  }
  if (e.code === 'KeyA') { state.all = !state.all; layout(); }
  if (e.code === 'KeyR') state.reduced = !state.reduced;
  if (e.code === 'KeyD') shared.uDJ.value = 1 - shared.uDJ.value;
  if (e.code === 'KeyF') shared.uFlat.value = 1 - shared.uFlat.value;
  if (e.code === 'Space') state.paused = !state.paused;
  if (e.code === 'Comma') state.beat -= 0.25;
  if (e.code === 'Period') state.beat += 0.25;
  if (e.code === 'KeyS') {
    const ks = Object.keys(SECTIONS);
    state.section = ks[(ks.indexOf(sectionOf()) + 1) % ks.length];
  }
});

// ---- the loop
const hud = document.getElementById('hud');
const timer = new THREE.Timer();
let fps = 60;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.25);
  fps = fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
  if (!state.paused) state.beat += dt * rate * BPM / 60;
  const sec = SECTIONS[sectionOf()];
  const bright = Number(params.get('bright') ?? sec.bright);
  const pulseAmt = Number(params.get('pulse') ?? sec.pulse);
  const b = state.beat;
  const phase = b - Math.floor(b);
  const pulse = Math.exp(-phase * 5) * pulseAmt;
  // as rave.js's _drawScreen passes them (reduced: the clock halved, the kick a quarter)
  shared.uBeat.value = state.reduced ? b / 2 : b;
  shared.uTime.value = (state.reduced ? b / 2 : b) * 60 / BPM;
  shared.uKick.value = state.reduced ? 0.25 * pulse : pulse;
  shared.uReduced.value = state.reduced ? 1 : 0;
  shared.uBright.value = LED_NITS * bright;
  grade.uniforms.time.value = now / 1000;
  composer.render();
  const s = BRAND_SCENES[state.scene];
  hud.textContent = [
    state.all ? 'all six, in order across then down' : `scene ${s.id} ${s.name} (${s.kind}; logo: ${s.logo ?? 'none'})`,
    `section ${sectionOf()}  bright ${bright}  pulse ${pulseAmt}  ${state.reduced ? 'REDUCED' : ''}`,
    `beat ${b.toFixed(2)}  bar ${Math.floor(b / 4)}.${Math.floor(b % 4) + 1}  ${state.paused ? 'paused' : ''}`,
    `dj ${shared.uDJ.value ? 'on' : 'off'}  flat ${shared.uFlat.value ? 'on' : 'off'}  ${fps.toFixed(0)} fps`,
  ].join('\n');
});

window.__lb = {
  renderer, stage: scene, camera, composer, bloom, shared, state, walls,
  at: (beat) => { state.beat = beat; state.paused = true; },
  get scene() { return state.scene; },
  set scene(n) { state.scene = n; state.all = false; layout(); },
  set all(v) { state.all = v; layout(); },
  set section(k) { state.section = k; },
  set reduced(v) { state.reduced = v; },
  set dj(v) { shared.uDJ.value = v ? 1 : 0; },
  set flat(v) { shared.uFlat.value = v ? 1 : 0; },
};
