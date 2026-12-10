// Looking round by turning the phone (user 2026-12-10: "use the phone's gyroscope to look around in the game if they're
// playing on their phone"). deviceorientation's angles make a camera's orientation (three.js's old
// DeviceOrientationControls formula, the screen's own rotation taken out); each reading, the change in where the phone's
// back points is turned (about the world's up) and looked (up and down) on top of the thumb's look. So it starts from
// wherever the view is, works however the phone's tilted, and doesn't drift (the phone fuses its own sensors).
// Off until the player taps GYRO (user 2026-12-10: "the user presses the gyro button to activate the feature"; it had
// started with the game, and a phone that refused said MOTION ACCESS WAS DENIED as the game began), every visit: that
// tap asks (an iPhone asks only inside a tap: Motion & Orientation Access). Embedded in another site's page (an iframe)
// Android needs the frame's allow="accelerometer; gyroscope", and an iPhone may give the frame no motion at all: no
// reading within WAIT and it's not available here (onUnavailable), and the thumb's look goes on as before.
import * as THREE from 'three';

const WAIT = 1500;          // ms without a reading after it starts: not available here
const STEEP = 0.96;         // |its view's y| past this (the back pointing nearly straight up or down): no turning from it
const LEAP = 0.5;           // rad: a change bigger than this in one reading is the phone re-settling, not a turn

const Z = new THREE.Vector3(0, 0, 1);
const BACK = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));   // the view out of its back, not its top
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const screenAngle = () => THREE.MathUtils.degToRad(screen.orientation?.angle ?? window.orientation ?? 0);

export class Gyro {
  constructor(player, { onReady, onUnavailable } = {}) {
    this.player = player;
    this.onReady = onReady;             // its first reading after a start: it works
    this.onUnavailable = onUnavailable; // ('denied' | 'none')
    this.supported = typeof DeviceOrientationEvent !== 'undefined';
    this.want = false;                  // (GYRO's tap)
    this.listening = false;
    this.active = false;        // the game's running (main.js): turns only then
    this.last = null;           // { yaw, pitch, screen } at the last reading
    this.got = false;           // a reading has come
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.s = new THREE.Quaternion();
    this.f = new THREE.Vector3();
    this.onReading = (e) => this.reading(e);
  }

  get on() { return this.supported && this.want; }

  // inside a tap: ask (an iPhone; it must be in the tap), then listen
  start() {
    if (!this.on || this.listening) return;
    this.listening = true;
    this.got = false;
    let asked;
    try { asked = DeviceOrientationEvent.requestPermission?.(); } catch (err) { asked = Promise.reject(err); }
    Promise.resolve(asked ?? 'granted').then((r) => {
      if (r !== 'granted') return this.fail('denied');
      addEventListener('deviceorientation', this.onReading);
      setTimeout(() => { if (this.listening && !this.got) this.fail('none'); }, WAIT);
    }).catch(() => this.fail('denied'));
  }

  stop() {
    removeEventListener('deviceorientation', this.onReading);
    this.listening = false;
    this.last = null;
  }

  fail(why) {
    this.stop();
    this.want = false;
    this.onUnavailable?.(why);
  }

  // GYRO (a tap): on (asking, if the phone asks) or off
  toggle() {
    this.want = !this.want;
    if (this.want) this.start();
    else this.stop();
    return this.want;
  }

  // the game running or paused: a reading only turns while it runs, and the first after a pause starts afresh
  setActive(on) {
    this.active = on;
    this.last = null;
  }

  reading(e) {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;   // (no sensor: a desktop sends nulls)
    if (!this.got) { this.got = true; this.onReady?.(); }
    const d = THREE.MathUtils.degToRad;
    const sa = screenAngle();
    this.q.setFromEuler(this.e.set(d(e.beta), d(e.alpha), -d(e.gamma), 'YXZ'))
      .multiply(BACK).multiply(this.s.setFromAxisAngle(Z, -sa));
    const f = this.f.set(0, 0, -1).applyQuaternion(this.q);
    const yaw = Math.atan2(-f.x, -f.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(f.y, -1, 1));
    const last = this.last;
    this.last = { yaw, pitch, screen: sa };
    if (!this.active || !last || last.screen !== sa) return;     // (turned on its side: start afresh)
    const dYaw = Math.abs(f.y) > STEEP ? 0 : wrap(yaw - last.yaw);
    const dPitch = pitch - last.pitch;
    if (Math.abs(dYaw) > LEAP || Math.abs(dPitch) > LEAP) return;
    this.player.turn(-dYaw, -dPitch);
  }
}
