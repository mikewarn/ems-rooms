// Looking round by turning the phone (user 2026-12-10: "use the phone's gyroscope to look around in the game if they're
// playing on their phone"). deviceorientation's angles make a camera's orientation (three.js's old
// DeviceOrientationControls formula, the screen's own rotation taken out); each reading, the change in where the phone's
// back points is turned (about the world's up) and looked (up and down) on top of the thumb's look. So it starts from
// wherever the view is, works however the phone's tilted, and doesn't drift (the phone fuses its own sensors).
// Offered as the game first starts (main.js, in that tap: user 2026-12-10, "I want that allow prompt to be presented
// automatically right after the player starts the game instead of after the gyro button is pressed"), quietly: refused
// or no motion, it says nothing (the first time it started with the game, a phone that refused said MOTION ACCESS WAS
// DENIED as the game began). After that GYRO turns it on and off, and says why when it can't (an iPhone asks only
// inside a tap: Motion & Orientation Access).
// Embedded in another site's page (an iframe), an iPhone gives the game no motion at all, whatever the frame allows
// (user 2026-12-10, on an iPhone in Safari and Chrome: "gyro still isnt working"). So the embedding page can do it (the
// Squarespace Code block, README "Publish"): the game says hello to its parent; a parent that answers { emsrooms: 'host' }
// is asked instead (motion-start / motion-stop), shows its own note and Allow (motion-asking: the game holds meanwhile),
// asks the phone in that tap, and passes each reading in (motion, then motion-granted / motion-denied / motion-cancel).
// No such parent: the game asks itself (Android needs the frame's allow="accelerometer; gyroscope"). No reading within
// WAIT of being allowed: not available here (onUnavailable), and the thumb's look goes on as before.
import * as THREE from 'three';

const WAIT = 1500;          // ms without a reading after it's allowed: not available here
const STEEP = 0.96;         // |its view's y| past this (the back pointing nearly straight up or down): no turning from it
const LEAP = 0.5;           // rad: a change bigger than this in one reading is the phone re-settling, not a turn
const FRAMED = self !== top;

const Z = new THREE.Vector3(0, 0, 1);
const BACK = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));   // the view out of its back, not its top
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const screenAngle = () => THREE.MathUtils.degToRad(screen.orientation?.angle ?? window.orientation ?? 0);

export class Gyro {
  constructor(player, { onReady, onUnavailable, onCancel, onHost, onAsking, onAsked } = {}) {
    this.player = player;
    this.onReady = onReady;             // its first reading after a start: it works
    this.onUnavailable = onUnavailable; // ('denied' | 'none', quiet)
    this.onCancel = onCancel;           // the parent's "Not now" (quiet)
    this.onHost = onHost;               // a parent that asks for the game
    this.onAsking = onAsking;           // the parent's note is up (hold the game) ...
    this.onAsked = onAsked;             // ... and answered
    this.supported = typeof DeviceOrientationEvent !== 'undefined';
    this.host = null;                   // the embedding page, when it asks and passes the readings in
    this.viaHost = false;               // (this start's readings come from it)
    this.want = false;                  // (GYRO's tap, or the game's start)
    this.quiet = false;                 // (this start was the game's: a failure says nothing)
    this.listening = false;
    this.active = false;        // the game's running (main.js): turns only then
    this.last = null;           // { yaw, pitch, screen } at the last reading
    this.got = false;           // a reading has come
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.s = new THREE.Quaternion();
    this.f = new THREE.Vector3();
    this.onReading = (e) => this.reading(e);
    if (FRAMED) {
      addEventListener('message', (e) => this.message(e));
      parent.postMessage({ emsrooms: 'hello' }, '*');
    }
  }

  get on() { return (this.supported || !!this.host) && this.want; }

  // inside a tap: ask the parent, or the phone (an iPhone; it must be in the tap), then listen
  start(quiet = false) {
    if (!this.on || this.listening) return;
    this.listening = true;
    this.got = false;
    this.quiet = quiet;
    this.viaHost = !!this.host;
    if (this.viaHost) {
      this.host.postMessage({ emsrooms: 'motion-start' }, '*');
      return;
    }
    let asked;
    try { asked = DeviceOrientationEvent.requestPermission?.(); } catch (err) { asked = Promise.reject(err); }
    Promise.resolve(asked ?? 'granted').then((r) => {
      if (r !== 'granted') return this.fail('denied');
      addEventListener('deviceorientation', this.onReading);
      this.expect();
    }).catch(() => this.fail('denied'));
  }

  // allowed: a reading should come soon
  expect() {
    setTimeout(() => { if (this.listening && !this.got) this.fail('none'); }, WAIT);
  }

  stop() {
    if (this.listening && this.viaHost) this.host.postMessage({ emsrooms: 'motion-stop' }, '*');
    removeEventListener('deviceorientation', this.onReading);
    this.listening = false;
    this.last = null;
  }

  fail(why) {
    this.stop();
    this.want = false;
    this.onUnavailable?.(why, this.quiet);
  }

  // GYRO (a tap), or the game's start (quiet): on (asking, if the phone asks) or off
  toggle(quiet = false) {
    this.want = !this.want;
    if (this.want) this.start(quiet);
    else this.stop();
    return this.want;
  }

  // the game running or paused: a reading only turns while it runs, and the first after a pause starts afresh
  setActive(on) {
    this.active = on;
    this.last = null;
  }

  // from the embedding page (only the parent's are taken)
  message(e) {
    const d = e.data;
    if (e.source !== parent || !d || typeof d !== 'object' || typeof d.emsrooms !== 'string') return;
    if (d.emsrooms === 'host') {
      if (!this.host) { this.host = e.source; this.onHost?.(); }
      return;
    }
    if (!this.listening || !this.viaHost) return;
    switch (d.emsrooms) {
      case 'motion': this.reading({ alpha: d.a, beta: d.b, gamma: d.g }); break;
      case 'motion-asking': this.onAsking?.(); break;
      case 'motion-granted': this.onAsked?.(); this.expect(); break;
      case 'motion-denied': this.onAsked?.(); this.fail('denied'); break;
      case 'motion-cancel':
        this.onAsked?.();
        this.listening = false;
        this.want = false;
        this.onCancel?.(this.quiet);
        break;
    }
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
