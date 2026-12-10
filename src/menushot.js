// The start screen's shot (user 2026-12-10: "make the background transparent and show the pager hovering in the
// distance"; "a little more of a dark, ominous and eerie vibe"). While the start screen is up, until the game first
// runs: down hallway A from far back (world.menuShot: the pager under the lit dome near its end, the end of the
// hallway lit behind it, the flickering dome between). frame(t) puts the camera there before world.update, so the
// real lights go to what it sees; pose(t) puts the pager's model and its glow there after world.update has posed
// them where the pager really is: the game's pager isn't moved, and once the game runs its own pose() puts it back.
// The camera's level, so the hallway's uprights stay upright, its lens shifted (setViewOffset) to put the pager in
// the menu's gap (#overlay .stage); its field of view and distance fit the pager to the gap (a phone held upright:
// nearer and wider, not a slit). It drifts a little, like a camera in someone's hands; the pager bobs and sways, its
// face lit by its glow (brighter, but reaching only its face: further, the glossy floor would show it as a streak),
// the glow stuttering like the dying lights, and it creeps nearer the longer the menu's up. What would stand in the
// way (`hide`: the REFUSAL clipboards, the first of them floating near the start, in this hallway: edge on, a thin
// line in front of the pager) is hidden till the game runs.
import * as THREE from 'three';
import { flicker } from './flicker.js';

const PAGER_H = 2.0;          // m tall (world.js: 19 x the Minitor's 105 mm)
const FAR = 18;               // m: the most the camera stands back from it
const NEAR = 9;               // ... the least
const EYE = 1.35;             // m up: its middle's height, looking straight at it (a little under eye height)
const FILL = [0.09, 0.19];    // of the screen's height it fills: 0.72 of the gap's, within these
const FOV = [30, 64];         // deg tall, at least and at most
const ACROSS = 34;            // deg across, at least
const GLOW = 18;              // its glow (pager.js's 1.2: from this far its face would be black) ...
const GLOW_REACH = 1.35;      // m: ... reaching its face, not the floor (its own: 4)
const GLOW_PHASE = 0.37;      // its stutter (flicker.js), out of step with the lights'
const CREEP = 3;              // m it comes nearer ...
const CREEP_T = 100;          // s ... (the time constant)
const UP = new THREE.Vector3(0, 1, 0);
const ROLL = new THREE.Vector3(0, 0, 1);
const { clamp, degToRad, radToDeg } = THREE.MathUtils;

export class MenuShot {
  constructor(camera, world, stage, { hide = [] } = {}) {
    this.camera = camera;
    this.world = world;
    this.shot = world.menuShot;
    this.stage = stage;         // the menu's gap, where the pager goes
    this.reach = world.pager.glow.distance;
    this.hidden = hide.filter((o) => o.visible);
    for (const o of this.hidden) o.visible = false;
    this.t0 = null;
    this.side = new THREE.Vector3(this.shot.along.z, 0, -this.shot.along.x);
    this.face = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.basis = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
  }

  // the camera, each frame (before world.update)
  frame(t) {
    const { camera: cam, shot: s } = this;
    if (this.t0 === null) this.t0 = t;
    const u = t - this.t0;
    const W = innerWidth;
    const H = innerHeight;
    const gap = this.stage.getBoundingClientRect();
    // as much of the screen as the gap allows; as far back as the hallway allows, wider and nearer if that's too
    // narrow a view
    const fill = clamp((0.72 * gap.height) / H, FILL[0], FILL[1]);
    const far = clamp(s.back, NEAR, FAR);
    const spans = (d) => radToDeg(2 * Math.atan(PAGER_H / 2 / d));
    const tall = (across) => radToDeg(2 * Math.atan(Math.tan(degToRad(across / 2)) / cam.aspect));
    let fov = spans(far) / fill;
    let d = far;
    const least = Math.min(Math.max(FOV[0], tall(ACROSS)), FOV[1]);
    if (fov < least) {
      fov = least;
      d = clamp(PAGER_H / 2 / Math.tan(degToRad(fov * fill) / 2), NEAR, far);
    }
    fov = Math.min(fov, FOV[1]);
    // held, not mounted: a slow drift, a little float
    const sway = (a, f, ph) => a * Math.sin(u * f + ph);
    cam.position.copy(s.at)
      .addScaledVector(s.along, -d + sway(0.25, 0.17, 0))
      .addScaledVector(this.side, sway(0.06, 0.29, 3));
    cam.position.y = s.at.y + EYE + sway(0.025, 0.9, 1) + sway(0.012, 2.3, 2);
    const yaw = sway(0.004, 0.37, 4) + sway(0.002, 1.1, 5);
    this.look.copy(s.along).applyAxisAngle(UP, yaw).add(cam.position);
    this.look.y += sway(0.003, 0.53, 6);
    cam.lookAt(this.look);
    // its middle (EYE up) on the horizon: shift the lens so the horizon is the gap's middle
    const mid = (gap.top + gap.height / 2) / H;
    cam.fov = fov;
    cam.setViewOffset(W, H, 0, ((1 - 2 * mid) * H) / 2, W, H);
  }

  // the pager's model and glow, each frame (after world.update)
  pose(t) {
    const { shot: s, world } = this;
    const pager = world.pager;
    if (pager.gone || this.t0 === null) return;
    const u = t - this.t0;
    const m = pager.obj;
    // facing back up the hallway at the camera, turned a little, turning a little more now and then
    const yaw = Math.atan2(-s.along.x, -s.along.z) + 0.17 + 0.1 * Math.sin(u * 0.21);
    this.face.set(Math.sin(yaw), 0, Math.cos(yaw));
    this.right.set(this.face.z, 0, -this.face.x);
    m.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.right, UP, this.face));
    m.quaternion.multiply(this.q.setFromAxisAngle(ROLL, Math.sin(u * 0.6) * 0.015));
    m.position.copy(s.at).addScaledVector(s.along, -CREEP * (1 - Math.exp(-u / CREEP_T)));
    m.position.y = s.at.y + s.lift + Math.sin(u * 0.9) * 0.05;
    m.scale.setScalar(s.scale);
    pager.glow.position.copy(m.position).addScaledVector(UP, 1.1).addScaledVector(this.face, 0.9);
    pager.glow.intensity = GLOW * flicker(t, GLOW_PHASE);
    pager.glow.distance = GLOW_REACH;
  }

  // the game's begun: the camera's own lens again (main.js restores its field of view), the glow's reach, what was
  // hidden (the pager's own pose() puts it back where it is)
  end() {
    this.camera.clearViewOffset();
    this.world.pager.glow.distance = this.reach;
    for (const o of this.hidden) o.visible = true;
  }
}
