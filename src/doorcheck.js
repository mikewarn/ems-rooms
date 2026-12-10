// Checking a door (user, 2026-12-08: "have them check the door just by standing in front of
// it. There should be a progress bar animation that's 1.5 seconds long showing 'Checking'. If they found the right
// door, the door unlocks and they can enter the break room. If it's the wrong door, it tells them the door is locked
// and to keep looking"). Standing in front of a door that doesn't open by itself (a patient room's, the break room's
// while it's still locked, a utility room's in the basement, a psych ward room's upstairs) fills the bar; stepping
// away cancels it. A door just checked isn't checked again until you've stepped away from it. Each shows the door's
// number (H-427, B-316, U-512: the plaques are small to read on a phone in the dark; the directory board at the start
// gives the break room's).
const CHECK = 1.0;          // s (user, 2026-12-08: 1.5 at first, then "make it last one second")
const FRONT = 1.2;          // m from the door's face to the player's middle (the capsule keeps it 0.35 m off)
const SIDE = 0.1;           // m past the door's edges that still counts as in front of it
const SHOW = 2.2;           // s a result stays up

export class DoorCheck {
  constructor(world, { onLocked, onUnlock } = {}) {
    this.world = world;
    this.onLocked = onLocked;
    this.onUnlock = onUnlock;
    this.el = document.getElementById('check');
    this.text = this.el.querySelector('p');
    this.fill = this.el.querySelector('.bar div');
    this.reset();
  }

  // a new run, a death: nothing being checked
  reset() {
    this.door = null;       // the door being checked
    this.done = null;       // the door last checked (until the player steps away from it)
    this.t = 0;
    this.showFor = 0;
    this.el.className = '';
  }

  // the door the player (feet at p) stands in front of, the nearest
  front(p) {
    let best = null;
    let bd = FRONT;
    for (const d of this.world.doorFaces) {
      if (d.door !== undefined && d.door === this.world.breakDoor && !this.world.breakLocked()) continue;   // open
      const dx = p.x - d.at.x;
      const dz = p.z - d.at.z;
      const out = dx * d.n.x + dz * d.n.z;
      if (out < 0 || out > bd || Math.abs(dz * d.n.x - dx * d.n.z) > d.half + SIDE || Math.abs(p.y - d.at.y) > 1) continue;
      bd = out;
      best = d;
    }
    return best;
  }

  // the line under the word: the door's number, and a note
  num(d, note) {
    const parts = [d.number, note].filter(Boolean);
    return parts.length ? `<span>${parts.join(' · ')}</span>` : '';
  }

  update(dt, player) {
    const d = this.front(player.pos);
    if (d !== this.done) this.done = null;
    if (this.showFor > 0 && (this.showFor -= dt) <= 0) this.el.className = '';
    if (!d || d === this.done) {
      if (this.door) {      // stepped away mid-check
        this.door = null;
        if (this.showFor <= 0) this.el.className = '';
      }
      return;
    }
    if (d !== this.door) {
      this.door = d;
      this.t = 0;
      this.showFor = 0;
      this.text.innerHTML = `CHECKING${this.num(d)}`;
      this.el.className = 'checking';
    }
    this.t += dt;
    this.fill.style.transform = `scaleX(${Math.min(1, this.t / CHECK)})`;
    if (this.t < CHECK) return;

    // the result
    this.done = d;
    this.door = null;
    this.showFor = SHOW;
    if (d.door !== undefined && d.door === this.world.breakDoor) {
      this.world.unlockBreakDoor();
      this.text.innerHTML = `UNLOCKED${this.num(d, 'EMS break room')}`;
      this.el.className = 'result ok';
      this.onUnlock?.();
    } else {
      this.text.innerHTML = `LOCKED${this.num(d, 'keep looking')}`;
      this.el.className = 'result no';
      this.onLocked?.(d.kind);
    }
  }
}
