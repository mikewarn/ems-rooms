// The rave's test harness (not part of the game): http://127.0.0.1:5173/tools/rave_harness.html on the dev server.
// A box the bay's size (layout.bay's numbers, as given 2026-12-10) with grey stand-ins for the stage, the truss, the
// speakers, the booth and the DJ, the renderer, tone mapping, exposure, haze and bloom as main.js's, the hemisphere fill
// as world.js's; the Rave (src/rave.js) on top; the washes lit by four point lights as world.js would light them; the
// dancers' stand-ins bobbing to rave.beat(). Orbit with the mouse.
// URL: view=floor|door|side|stage|top|booth (presets), cam=x,y,z & at=x,y,z (Unreal cm), t=SECONDS (the song's time to
// start at), rate=R (the clock's speed), freeze (the clock stopped), touch (a phone's: no bloom, 1 x, fewer beams),
// reduced (prefers-reduced-motion), out (the player outside: the song doesn't play), far (near false), nocrowd,
// washcd=CD (the washes' candela at level 1: 400 as world.js), fakeamb (a box ambulance with the Lamp_* slots instead of assets/ambulance.glb), loud (the song heard; else the
// graph's output is muted), clean (no HUD).
// Keys: I toggles inside, N near, space pauses the clock. Console: __rave, __h (__h.count(): the rave's own draw calls
// and triangles; __h.lock(beats): the clock against the <audio> on each beat).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { Rave } from '../src/rave.js';
import { materialFor } from '../src/materials.js';

const params = new URLSearchParams(location.search);
const TOUCH = params.has('touch');
const u2t = (p) => new THREE.Vector3(p[0] / 100, p[2] / 100, p[1] / 100);
if (params.has('clean')) document.body.classList.add('clean');

// layout.bay as the level builder writes it (the numbers the main agent gave, 2026-12-10; the ambulances at y +-450)
const ys = (list, f) => list.map(f);
const BAY = {
  box_cm: [5670, 7670, -1200, 1200, 0, 700],
  door: { at_cm: [5640, 0, 0], normal: [1, 0, 0], width_cm: 180, height_cm: 210 },
  stage_z_cm: 100,
  apron_cm: [6500, 6680, -720, 720], deck_cm: [6680, 7160, -300, 300],
  ambulances: [{ rear_cm: [6700, -450, 0], yaw: 0 }, { rear_cm: [6700, 450, 0], yaw: 0 }],
  screen: { at_cm: [7128, 0, 305], normal: [-1, 0, 0], w_cm: 580, h_cm: 380 },
  heads: [...ys([-680, -410, -140, 140, 410, 680], (y) => ({ at_cm: [6590, y, 585], span: 'front' })),
    ...ys([-740, -220, 220, 740], (y) => ({ at_cm: [7240, y, 585], span: 'rear' }))],
  lasers: [{ at_cm: [6515, -680, 112], aim_cm: [6000, -200, 300] }, { at_cm: [6515, 680, 112], aim_cm: [6000, 200, 300] },
    { at_cm: [6590, 0, 585], aim_cm: [5800, 0, 250] }],
  strobes: ys([-545, -275, 275, 545], (y) => ({ at_cm: [6590, y, 645], normal: [-1, 0, 0] })),
  washes: [{ at_cm: [6000, -550, 640] }, { at_cm: [6000, 550, 640] }, { at_cm: [6600, -350, 560] }, { at_cm: [6600, 350, 560] }],
  crowd_cm: [5720, 6450, -1000, 1000],
};

// ---- the renderer, as main.js's
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.02;
renderer.info.autoReset = false;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.FogExp2(0x15130f, 0.045);
const camera = new THREE.PerspectiveCamera(80, innerWidth / innerHeight, 0.05, 60);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.4, 40);
composer.addPass(bloom);
bloom.enabled = !TOUCH;
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 d = vUv - 0.5;
      c *= 1.0 - 0.35 * smoothstep(0.2, 0.8, dot(d, d) * 2.2);
      c += (h(vUv * 917.0 + fract(time * 7.3)) - 0.5) * 0.045;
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
scene.add(new THREE.HemisphereLight(0x9a9484, 0x4a463e, 16));      // world.js's fill

// ---- the bay's stand-ins (Unreal cm boxes)
const set = new THREE.Group();
scene.add(set);
const dark = (c, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
const STAGE = dark(0x0a0a0a, 0.7);
const STEEL = dark(0x4a4c50, 0.4, 0.6);
const SPEAKER = dark(0x101010, 0.8);
function box(x0, x1, y0, y1, z0, z1, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry((x1 - x0) / 100, (z1 - z0) / 100, (y1 - y0) / 100), mat);
  m.position.set((x0 + x1) / 200, (z0 + z1) / 200, (y0 + y1) / 200);
  m.castShadow = m.receiveShadow = true;
  set.add(m);
  return m;
}
// a plane with metre UVs (the concrete's textures repeat every 3 m)
function plane(w, h, mat, pos, rotX = 0, rotY = 0) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(pos);
  m.rotation.set(rotX, rotY, 0, 'YXZ');
  m.receiveShadow = true;
  set.add(m);
  return m;
}
{
  const [x0, x1, y0, y1, , z1] = BAY.box_cm.map((v) => v / 100);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  plane(x1 - x0, y1 - y0, materialFor('ConcreteFloor'), new THREE.Vector3(cx, 0, cy), -Math.PI / 2);
  plane(x1 - x0, y1 - y0, materialFor('ConcreteCeiling'), new THREE.Vector3(cx, z1, cy), Math.PI / 2);
  const wall = materialFor('ConcreteWall');
  plane(y1 - y0, z1, wall, new THREE.Vector3(x0, z1 / 2, cy), 0, Math.PI / 2);
  plane(y1 - y0, z1, wall, new THREE.Vector3(x1, z1 / 2, cy), 0, -Math.PI / 2);
  plane(x1 - x0, z1, wall, new THREE.Vector3(cx, z1 / 2, y0), 0, 0);
  plane(x1 - x0, z1, wall, new THREE.Vector3(cx, z1 / 2, y1), 0, Math.PI);
  box(5671, 5675, -90, 90, 0, 210, dark(0x202428, 0.5));                // the double doors
  for (const yy of [-800, 800]) box(5671, 5675, yy - 190, yy + 190, 0, 430, dark(0x55585c, 0.5, 0.3));   // roll-ups
  // the steel beams across the ceiling
  for (let k = 0; k < 5; k++) box(5870 + 400 * k - 10, 5870 + 400 * k + 10, -1200, 1200, 660, 700, STEEL);
}
const [ax0, ax1, ay0, ay1] = BAY.apron_cm;
box(ax0, ax1, ay0, ay1, 0, 100, STAGE);
const [dx0, dx1, dy0, dy1] = BAY.deck_cm;
box(dx0, dx1, dy0, dy1, 0, 100, STAGE);
box(6420, 6500, -80, 80, 0, 50, STAGE);                                  // the steps
box(6740, 6820, -140, 140, 100, 200, dark(0x111111, 0.5));               // the booth
box(7128, 7160, -300, 300, 105, 505, dark(0x080808, 0.6));               // the LED wall's frame
// the DJ (the user's model goes here, src/dj.js): a stand-in to see the beams clear him
{
  const dj = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.36, 4, 10), dark(0x1a1a1a, 0.7));
  dj.position.set(68.6, 1.0 + 0.9, 0);
  set.add(dj);
}
// the truss: front and rear spans along y, the sides, the legs
const T = 15;
box(6590 - T, 6590 + T, -860, 860, 605, 635, STEEL);
box(7240 - T, 7240 + T, -860, 860, 605, 635, STEEL);
for (const y of [-860, 860]) {
  box(6590, 7240, y - T, y + T, 605, 635, STEEL);
  for (const x of [6590, 7240]) box(x - T, x + T, y - T, y + T, 0, 605, STEEL);
}
// the speakers: line arrays under the front span, subs on the floor
for (const y of [-770, 770]) {
  box(6560, 6620, y - 35, y + 35, 340, 590, SPEAKER);
  box(6390, 6490, y - 90, y + 90, 0, 120, SPEAKER);
}
// the emissive slots on test boxes (they warn "no slot" until materials.js has them, and come back grey: driven anyway)
box(6498, 6500, ay0, ay1, 90, 96, materialFor('RaveStrip'));            // the apron's front LED strip
box(6738, 6740, -140, 140, 194, 202, materialFor('RaveStrip'));         // the booth's front edge
for (const s of BAY.strobes) {
  const [x, y, z] = s.at_cm;
  box(x - 5, x + 5, y - 30, y + 30, z - 10, z + 10, SPEAKER);
  box(x - 11, x - 10, y - 24, y + 24, z - 6, z + 6, materialFor('RaveStrobe'));
}
for (const y of [-45, 45]) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.008, 6, 24), materialFor('RaveCDJ'));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(67.75, 2.02, y / 100);
  set.add(ring);
}
for (const w of BAY.washes) {
  const [x, y, z] = w.at_cm;
  const can = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.26, 16), SPEAKER);
  can.position.set(x / 100, z / 100, y / 100);
  set.add(can);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.12, 18), materialFor('RaveWash'));
  lens.rotation.x = Math.PI / 2;
  lens.position.set(x / 100, z / 100 - 0.135, y / 100);
  set.add(lens);
}
for (const L of BAY.lasers) {
  const [x, y, z] = L.at_cm;
  box(x - 15, x + 15, y - 12, y + 12, z - 8, z + 8, SPEAKER);
  box(x - 16, x - 15, y - 4, y + 4, z - 3, z + 3, materialFor('RaveLens'));
}

// ---- the washes' real lights (world.js gives them shadowed pool lights: ~400 cd at level 1, reaching 18 m; washcd=CD
// tries another)
const WASH_CD = Number(params.get('washcd') || 400);
const washes = BAY.washes.map(() => ({ color: new THREE.Color(), level: 0 }));
const washLights = BAY.washes.map((w) => {
  const l = new THREE.PointLight(0xffffff, 0, 18, 2);
  l.position.copy(u2t(w.at_cm)).y -= 0.2;
  scene.add(l);
  return l;
});

// ---- a box ambulance with the GLB's lamp slots (?fakeamb): its frame as the GLB's (m, +x the cab, -z the driver's side)
function fakeAmbulance() {
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  add(new THREE.BoxGeometry(4.6, 2.6, 2.5), dark(0xc8c8c8, 0.5), -1.25, 1.6, 0);
  add(new THREE.BoxGeometry(2.5, 2.1, 2.3), dark(0x8a1010, 0.5), 2.3, 1.35, 0);
  const lamp = {};
  const L = (name, c) => (lamp[name] ||= Object.assign(dark(c, 0.25), { name }));
  const q = new THREE.BoxGeometry(0.06, 0.1, 0.18);
  for (let j = 0; j < 7; j++) add(q, j === 3 ? L('Lamp_front_red', 0x880000) : L('Lamp_front_white', 0xdddddd), 1.03, 2.82, -0.9 + j * 0.3);
  ['white', 'red', 'white', 'red', 'white'].forEach((c, j) => add(q, L(`Lamp_rear_${c}`, c === 'red' ? 0x880000 : 0xdddddd), -3.56, 2.82, -0.8 + j * 0.4));
  for (const [side, z] of [['left', -1.26], ['right', 1.26]]) {
    add(new THREE.BoxGeometry(0.18, 0.1, 0.06), L(`Lamp_${side}_red`, 0x880000), -3.2, 2.7, z);
    add(new THREE.BoxGeometry(0.18, 0.1, 0.06), L(`Lamp_${side}_white`, 0xdddddd), -2.9, 2.7, z);
  }
  for (const [c, y] of [['red', 1.1], ['amber', 0.85], ['white', 0.6]]) for (const z of [-1.0, 1.0]) add(q, L(`Lamp_tail_${c}`, 0x553311), -3.56, y, z);
  for (const z of [-0.8, 0.8]) add(q, L('Lamp_head_white', 0xdddddd), 3.56, 0.9, z);
  for (const z of [-1.1, 1.1]) add(q, L('Lamp_head_amber', 0xaa6600), 3.5, 0.9, z);
  for (let j = 0; j < 5; j++) add(q, L('Lamp_cab_blue', 0x113388), 2.0, 2.42, -0.6 + j * 0.3);
  for (const z of [-1.2, 1.2]) { add(q, L('Lamp_marker_amber', 0xaa6600), 1.0, 2.9, z); add(q, L('Lamp_marker_red', 0x880000), -3.5, 2.9, z); }
  return { scene: g };
}
const draco = new DRACOLoader().setDecoderPath(import.meta.env.BASE_URL + 'draco/');
const realLoader = new GLTFLoader().setDRACOLoader(draco);
const gltf = params.has('fakeamb') ? { loadAsync: async () => fakeAmbulance() } : realLoader;

// ---- the rave
const rave = new Rave({ scene, bay: BAY, u2t, materialFor, gltf, touch: TOUCH, washes,
  reduced: params.has('reduced') ? true : null });
rave.onSongStart = (song) => console.log(`rave: now playing ${song.artist} - ${song.title}`);
window.__rave = rave;
await rave.ready;
if (params.has('t')) rave.setTime(Number(params.get('t')));

// ---- the dancers' stand-ins: capsules on the dance floor bobbing on the beat (rave.beat())
const crowd = [];
if (!params.has('nocrowd')) {
  const [cx0, cx1, cy0, cy1] = BAY.crowd_cm.map((v) => v / 100);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  while (crowd.length < 90) {
    const x = cx0 + 0.4 + rnd() * (cx1 - cx0 - 0.8);
    const y = cy0 + 0.4 + rnd() * (cy1 - cy0 - 0.8);
    if (x < 59.5 && Math.abs(y) < 1.6) continue;                    // the way in from the doors
    if (crowd.some((c) => Math.hypot(c.x - x, c.y - y) < 0.62)) continue;
    crowd.push({ x, y, h: 1.6 + rnd() * 0.3, ph: rnd(), yaw: (rnd() - 0.5) * 0.8 });
  }
}
const people = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.2, 1, 4, 10), dark(0x1c1c1e, 0.8), Math.max(1, crowd.length));
people.count = crowd.length;
people.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(people);
const m4 = new THREE.Matrix4();
const qy = new THREE.Quaternion();
const sc = new THREE.Vector3();
const pos = new THREE.Vector3();
function dance(b) {
  crowd.forEach((c, i) => {
    const bounce = (0.3 + 0.7 * b.energy) * Math.abs(Math.cos(Math.PI * (b.beat + c.ph * 0.15)));
    sc.set(1, c.h / 1.4, 1);
    pos.set(c.x, c.h / 2 + 0.06 * bounce, c.y);
    qy.setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.yaw + 0.15 * Math.sin(Math.PI * b.beat / 2 + i));
    people.setMatrixAt(i, m4.compose(pos, qy, sc));
  });
  people.instanceMatrix.needsUpdate = true;
}

// ---- the camera
const VIEWS = {
  floor: [[6000, 250, 170], [7000, 0, 330]],
  door: [[5700, 0, 165], [7000, 0, 300]],
  side: [[6100, -1080, 260], [6800, 0, 280]],
  stage: [[6950, -650, 250], [6000, 0, 200]],
  top: [[5900, -1100, 640], [6700, 0, 150]],
  booth: [[6560, 120, 160], [7128, 0, 330]],
};
const [c0, a0] = VIEWS[params.get('view')] || VIEWS.floor;
const cam = params.get('cam')?.split(',').map(Number) || c0;
const at = params.get('at')?.split(',').map(Number) || a0;
camera.position.copy(u2t(cam));
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(u2t(at));
controls.update();

// ---- the audio
let ctx = null;
const startBtn = document.getElementById('start');
startBtn.addEventListener('click', () => {
  if (ctx) { ctx.state === 'running' ? ctx.suspend() : ctx.resume(); return; }
  ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = params.has('loud') ? 0.8 : 0;
  master.connect(ctx.destination);
  rave.initAudio(ctx, master);
  ctx.resume();
  startBtn.textContent = 'Pause / resume the context';
});

// ---- the loop
let inside = !params.has('out');
let near = !params.has('far');
let paused = params.has('freeze');
const rate = Number(params.get('rate') || 1);
addEventListener('keydown', (e) => {
  if (e.code === 'KeyI') inside = !inside;
  if (e.code === 'KeyN') near = !near;
  if (e.code === 'Space') paused = !paused;
});
const room = new THREE.Box3(u2t([BAY.box_cm[0], BAY.box_cm[2], 0]), u2t([BAY.box_cm[1], BAY.box_cm[3], BAY.box_cm[5]]));
const hud = document.getElementById('hud');
const timer = new THREE.Timer();
let fps = 60;
let t = 0;
const lockLog = [];
let lockLeft = 0;
let lastBeat = null;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.25);
  fps = fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
  t += dt;
  renderer.info.reset();
  const isIn = inside && room.containsPoint(camera.position);
  rave.update(paused ? 0 : dt * rate, t, { eye: camera.position, inside: isIn, near });
  const b = rave.beat();
  rave.washes.forEach((w, i) => {
    washLights[i].color.copy(w.color);
    washLights[i].intensity = WASH_CD * w.level;
    washLights[i].visible = near;
  });
  dance(b);
  grade.uniforms.time.value = t;
  composer.render();
  // the clock against the song, each beat (__h.lock)
  const bi = Math.floor(b.beat);
  if (lockLeft > 0 && lastBeat !== null && bi !== lastBeat && rave.el && !rave.el.paused) {
    const lat = (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
    lockLog.push({ beat: bi, clock: +b.time.toFixed(4), audio: +rave.el.currentTime.toFixed(4), latency: +lat.toFixed(4),
      diff_ms: +((b.time - (rave.el.currentTime - lat)) * 1000).toFixed(1), phase: +b.phase.toFixed(3) });
    if (--lockLeft === 0) {
      console.table(lockLog);
      const d = lockLog.slice(2).map((r) => r.diff_ms);
      console.log('rave lock: mean', (d.reduce((a, x) => a + x, 0) / d.length).toFixed(1), 'ms, max |diff|',
        Math.max(...d.map(Math.abs)).toFixed(1), 'ms');
    }
  }
  lastBeat = bi;
  const info = renderer.info.render;
  hud.textContent = [
    `song ${b.time.toFixed(2)} s  bar ${Math.floor(b.bar)}.${Math.floor((b.bar % 1) * 4) + 1}  ${b.section} ${b.sectionBar.toFixed(1)}/${b.sectionLen}`,
    `energy ${b.energy.toFixed(2)}  pulse ${b.pulse.toFixed(2)}  loud ${b.loud} kick ${b.kick} top ${b.top}`,
    `inside ${isIn}  near ${near}  level ${rave.level.toFixed(2)}  playing ${rave.playing}  ${ctx ? ctx.state : 'no audio'}`,
    `frame: ${info.calls} calls, ${(info.triangles / 1000).toFixed(1)}k tris  ${fps.toFixed(0)} fps`,
  ].join('\n');
});

// the rave's own draw calls and triangles: everything else hidden, rendered once straight (no post passes)
function count() {
  const hidden = scene.children.filter((o) => o !== rave.group && o.visible);
  for (const o of hidden) o.visible = false;
  const was = rave.group.visible;
  rave.group.visible = true;
  renderer.info.reset();
  renderer.render(scene, camera);
  const r = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
    points: renderer.info.render.points, vehicles: rave.vehicles.length };
  for (const o of hidden) o.visible = true;
  rave.group.visible = was;
  return r;
}
window.__h = {
  rave, scene, camera, renderer, controls, composer, bloom, count,
  lock: (n = 16) => { lockLog.length = 0; lockLeft = n; },
  view: (name) => { const [c, a] = VIEWS[name]; camera.position.copy(u2t(c)); controls.target.copy(u2t(a)); controls.update(); },
  set inside(v) { inside = v; }, get inside() { return inside; },
  set near(v) { near = v; }, get near() { return near; },
  set paused(v) { paused = v; }, get paused() { return paused; },
};
