// Phones and tablets: a stick where the left thumb lands (a little push walks, a full one runs), drag on the right half
// to look (turning the phone too: gyro.js), a double tap with the right thumb to jump (user 2026-12-10: in place of a
// JUMP button, "tap with their right thumb", then "lets do double tap to jump"; the left half's taps do nothing), a
// throw button while you carry a REFUSAL, pause and restart buttons. Pointer events, so one finger each side at once
// (a jump while the left thumb holds the stick); the page itself never scrolls, zooms or brings up a long-press menu.
const R = 56;               // the stick's reach, CSS px: a full push
const LOOK = 0.0065;        // rad per CSS px dragged
const TAP_MS = 300;         // a touch let go within this ...
const TAP_PX = 14;          // ... having moved less than this: a tap, not a look
const DOUBLE_MS = 300;      // a second tap down within this of the first's lifting ...
const DOUBLE_PX = 70;       // ... and this near it: a double tap (a jump, on its lifting)

// keep a finger's moves coming to el even off it (refused for a pointer the browser doesn't know, e.g. a synthetic one)
const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* moves still arrive while over it */ } };

export class TouchControls {
  constructor(player, { onPause, onRestart, onThrow }) {
    this.player = player;
    const layer = this.layer = document.getElementById('touch');
    this.base = document.getElementById('stick');
    this.knob = this.base.firstElementChild;
    this.move = null;       // { id, x, y }: the stick's finger and where the stick's middle is
    this.look = null;       // { id, x, y }: the look finger's last spot
    this.taps = new Map();  // pointer id -> { t, x, y }: a right-half touch that may yet be a tap
    this.lastTap = null;    // { t, x, y }: where and when the last lone tap lifted (a double tap's first)

    layer.addEventListener('pointerdown', (e) => this.down(e));
    layer.addEventListener('pointermove', (e) => this.drag(e));
    for (const t of ['pointerup', 'pointercancel']) layer.addEventListener(t, (e) => this.up(e));

    // THROW (a REFUSAL, refusals.js): on the press
    const thr = document.getElementById('throw');
    thr.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      thr.classList.add('down');
      onThrow?.();
    });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) thr.addEventListener(t, () => thr.classList.remove('down'));
    // the pause and restart buttons act on their click, so the tap's end doesn't land on the overlay and start the
    // game again
    for (const [id, fn] of [['pause', onPause], ['restart', onRestart]]) {
      const b = document.getElementById(id);
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', fn);
    }

    // no scrolling, pinching, double-tap zoom or long-press menus anywhere
    const stop = (e) => e.preventDefault();
    document.addEventListener('touchmove', stop, { passive: false });
    document.addEventListener('gesturestart', stop);
    document.addEventListener('dblclick', stop);
    document.addEventListener('contextmenu', stop);
  }

  down(e) {
    e.preventDefault();
    const left = e.clientX < innerWidth / 2;
    if (!left) this.taps.set(e.pointerId, { t: e.timeStamp, x: e.clientX, y: e.clientY });
    if (left && !this.move) {
      this.move = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.base.style.display = 'block';
      this.place(0, 0);
    } else if (!left && !this.look) {
      this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
    } else return;
    capture(this.layer, e.pointerId);
  }

  drag(e) {
    const tap = this.taps.get(e.pointerId);
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_PX) this.taps.delete(e.pointerId);
    const m = this.move;
    if (m && e.pointerId === m.id) {
      let dx = e.clientX - m.x;
      let dy = e.clientY - m.y;
      const r = Math.hypot(dx, dy);
      if (r > R) {          // past its reach the stick follows the thumb
        m.x += dx * (1 - R / r);
        m.y += dy * (1 - R / r);
        dx *= R / r;
        dy *= R / r;
      }
      this.player.stick.x = dx / R;
      this.player.stick.y = -dy / R;
      this.place(dx, dy);
    }
    const l = this.look;
    if (l && e.pointerId === l.id) {
      this.player.turn((e.clientX - l.x) * LOOK, (e.clientY - l.y) * LOOK);
      l.x = e.clientX;
      l.y = e.clientY;
    }
  }

  up(e) {
    const tap = this.taps.get(e.pointerId);
    this.taps.delete(e.pointerId);
    if (tap && e.type === 'pointerup' && e.timeStamp - tap.t < TAP_MS &&
        Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= TAP_PX) {
      const first = this.lastTap;
      if (first && tap.t - first.t < DOUBLE_MS && Math.hypot(tap.x - first.x, tap.y - first.y) <= DOUBLE_PX) {
        this.player.jump();
        this.lastTap = null;
      } else this.lastTap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    }
    if (this.move?.id === e.pointerId) {
      this.move = null;
      this.player.stick.x = this.player.stick.y = 0;
      this.base.style.display = 'none';
    }
    if (this.look?.id === e.pointerId) this.look = null;
  }

  place(dx, dy) {
    this.base.style.transform = `translate(${this.move.x}px, ${this.move.y}px)`;
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  // paused or hidden: let go of everything
  reset() {
    this.move = this.look = null;
    this.taps.clear();
    this.lastTap = null;
    this.player.stick.x = this.player.stick.y = 0;
    this.player.keys.Space = false;
    this.base.style.display = 'none';
  }
}
