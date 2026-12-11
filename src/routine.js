// The Thriller remix's dance (user 2026-12-10: "create a dance routine ... specifically for this remix of thriller. Put
// the zombie character in the center of the 5 people on the dance floor for it ... I'd like them to dance in sequence
// for this one"): as it starts the dancers shamble from their spots into a wedge facing the doorway, the zombie plant
// last, to its point (world.js: the places; WEDGE: who's where, when they set off); slumped, they rise in jerks; then
// one routine, all together (ROUTINE: a move per part of the remix, by its bars: rave.js's parts), the line rippling
// one after another now and then (the reach, the head snaps, the lurches); as it fades they shamble back. No clips:
// every frame each pose is made here from the rest pose (Puppet: the bones turned in the dancer's own frame, the arms
// and legs by two-bone IK, as dj.js), so the five rigs (Mixamo's and Unreal's mannequin's, A and T poses) all do the
// same thing.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const STEP = 0.33;            // m a shambling step, one a beat (0.7 m/s at 128 bpm)
const IN_TO = 20;             // the beat the walk in's over by (bar 5: they rise)
const OUT_AT = 152 * 4;       // the beat the walk back starts (bar 152: the outro's sub-bass fading)
// who's where in the wedge: rank (0 the point, 1 the next pair, 2 the outer pair), order (left to right seen from the
// doorway), when they set off walking in and walking back (beats from each walk's start: the furthest first in, the
// point first out; the zombie plant takes the point last)
export const WEDGE = {
  plant: { rank: 0, order: 2, in: 8, out: 0 },
  debroid: { rank: 1, order: 1, in: 1, out: 4.5 },
  nurse: { rank: 1, order: 3, in: 0, out: 6 },
  male: { rank: 2, order: 0, in: 3, out: 3 },
  angel: { rank: 2, order: 4, in: 6, out: 1.5 },
};
// the routine: [first bar, move] (the remix's parts, tools/make_rave_audio.py: rise 0, creep 8, hush 16, hit 20, claw
// 22, shake 30, verse 38 and 70, verse2 46 and 78, chorus 54 and 86, interlude 62, bridge 94, climb 102, finale 110,
// claw 126, shake 134, outro 142); before bar 5 the walk in, from bar 152 the walk back
const ROUTINE = [
  [5, 'rise'], [8, 'stagger'], [16, 'reach'], [20, 'hit'], [22, 'claw'], [30, 'shake'],
  [38, 'march'], [46, 'creepside'], [54, 'thrill'], [61, 'spin'], [62, 'shrug'], [68, 'ripple'],
  [70, 'march'], [78, 'creepside'], [86, 'thrill'], [93, 'spin'], [94, 'lurch'], [102, 'climb'],
  [110, 'hit'], [111, 'claw'], [114, 'hit'], [115, 'thrill'], [118, 'hit'], [119, 'claw'], [122, 'hit'], [123, 'shake'],
  [126, 'claw'], [134, 'shake'], [142, 'stagger'],
];
const BLEND = { hit: 0.15, spin: 0.3, ripple: 0.3 };      // beats a move takes to take over (else 0.6)

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fr = (x) => x - Math.floor(x);
const lerp = (a, b, t) => a + (b - a) * t;
// a beat's accent: up quickly on it, falling away through it
const hit = (x, k = 5) => { const f = fr(x); return smooth(0, 0.08, f) * Math.exp(-Math.max(0, f - 0.08) * k); };
// a move made on the beat and held: 0 .. 1 over the first part of each beat
const snap = (x, a = 0.2) => smooth(0, a, fr(x));
const hash = (n) => fr(Math.sin(n * 127.1 + 311.7) * 43758.5453);
const angleTo = (a, b, t) => a + (Math.atan2(Math.sin(b - a), Math.cos(b - a))) * t;

// ---------------------------------------------------------------------------------------------------------- poses

// a pose: numbers and triples only, so two can be mixed. Lengths in m for a 1.75 m dancer (scaled to each); angles in
// rad. In the dancer's frame: x to their left, y up, z ahead; the arms' and feet's x is outward (mirrored for the right)
//   hip: the hips' offset; hrot: their turn (to the left, forward, to the left side)
//   bend, side, twist: the spine forward, to the left, turned to the left (all of it, shared down its bones)
//   nod, look, tilt: the head down, turned left, its ear to the left shoulder
//   shL, shR: the shoulders up
//   aL, aR: the hands from the shoulders, in arm lengths (out, up, ahead), turned with the body; eL, eR: the elbows'
//   way; wL, wR: the hands' aim (0 0 0: as the forearm); cL, cR: the fingers' curl (1 a claw)
//   fL, fR: the feet from where they stand at rest (out, up, ahead); tL, tR: the toes down
//   spin: the whole dancer turned (rad, to the left)
const NEUTRAL = {
  hip: [0, 0, 0], hrot: [0, 0, 0], bend: 0, side: 0, twist: 0, nod: 0, look: 0, tilt: 0, shL: 0, shR: 0,
  aL: [0.12, -0.96, 0.12], aR: [0.12, -0.96, 0.12], eL: [0.4, -1, -0.5], eR: [0.4, -1, -0.5],
  wL: [0, 0, 0], wR: [0, 0, 0], cL: 0.15, cR: 0.15, fL: [0, 0, 0], fR: [0, 0, 0], tL: 0, tR: 0, spin: 0,
};
const KEYS = Object.keys(NEUTRAL);
const base = () => {
  const p = {};
  for (const k of KEYS) p[k] = Array.isArray(NEUTRAL[k]) ? NEUTRAL[k].slice() : NEUTRAL[k];
  return p;
};
export function mix(a, b, w) {
  if (w <= 0) return a;
  if (w >= 1) return b;
  const p = {};
  for (const k of KEYS) {
    const x = a[k];
    const y = b[k];
    p[k] = Array.isArray(x) ? [lerp(x[0], y[0], w), lerp(x[1], y[1], w), lerp(x[2], y[2], w)] : lerp(x, y, w);
  }
  return p;
}
// left for right
function mirror(a) {
  const p = { ...a };
  [p.aL, p.aR] = [a.aR, a.aL];
  [p.eL, p.eR] = [a.eR, a.eL];
  [p.wL, p.wR] = [a.wR, a.wL];
  [p.cL, p.cR] = [a.cR, a.cL];
  [p.fL, p.fR] = [a.fR, a.fL];
  [p.tL, p.tR] = [a.tR, a.tL];
  [p.shL, p.shR] = [a.shR, a.shL];
  p.hip = [-a.hip[0], a.hip[1], a.hip[2]];
  p.hrot = [-a.hrot[0], a.hrot[1], -a.hrot[2]];
  p.side = -a.side;
  p.twist = -a.twist;
  p.look = -a.look;
  p.tilt = -a.tilt;
  p.spin = -a.spin;
  return p;
}
// a key pose per beat (f(k)), each snapped to on its beat from the one before
const beatwise = (t, f, a = 0.2) => mix(f(Math.floor(t) - 1), f(Math.floor(t)), snap(t, a));

// the zombie's stance: hunched, the head lolling, one shoulder up, the knees soft, the arms hanging forward, the wrists
// limp, the fingers half curled
const zombie = (o = {}) => Object.assign(base(), {
  bend: 0.22, nod: 0.12, tilt: 0.16, shL: 0.04, shR: 0.12, hip: [0, -0.04, 0],
  aL: [0.12, -0.55, 0.55], aR: [0.1, -0.6, 0.5], wL: [0, -1, 0.35], wR: [0, -1, 0.35], cL: 0.4, cR: 0.4,
}, o);
// claws by the head, the elbows out, the wrists cocked, the feet wide, the knees bent
const CLAW = { aL: [0.42, 0.42, 0.28], aR: [0.42, 0.42, 0.28], eL: [1, -0.6, 0], eR: [1, -0.6, 0],
  wL: [0.15, 0.85, 0.5], wR: [0.15, 0.85, 0.5], cL: 0.9, cR: 0.9, fL: [0.13, 0, 0], fR: [0.13, 0, 0] };
const both = (v) => ({ aL: v, aR: v });

// the moves: (t: beats into the move, c: { rank, order }) => a pose
const MOVES = {
  // arrived, waiting: folded over, the arms hanging to the floor, a twitch now and then
  slump(t) {
    const tw = hash(Math.floor(t) * 3.1) > 0.7 ? hit(t, 6) : 0;
    return zombie({ bend: 0.8, nod: 0.65, tilt: 0.3 + 0.15 * tw, side: 0.05 * Math.sin(TAU * t / 8),
      hip: [0, -0.1, -0.02], shL: 0.02 + 0.08 * tw, shR: 0.06, aL: [0.05, -1, 0.12], aR: [0.05, -1, 0.1],
      wL: [0, -1, 0], wR: [0, -1, 0], cL: 0.3, cR: 0.3 });
  },
  // up from the slump in jerks, a beat each (12 of them); on the last the head snaps up to the doorway
  rise(t) {
    const u = clamp01((Math.floor(t) + snap(t, 0.3)) / 11);
    const p = mix(MOVES.slump(t), zombie({ aL: [0.12, -0.2, 0.85], aR: [0.1, -0.25, 0.8] }), u);
    if (t >= 11) p.nod = lerp(p.nod, -0.15, snap(t, 0.15));
    return p;
  },
  // walking (the walk sets the feet and the hips): reaching ahead, lolling with the steps
  shamble(t) {
    return zombie({ bend: 0.3, side: 0.07 * Math.sin(Math.PI * t), tilt: 0.18 + 0.12 * Math.sin(Math.PI * (t - 0.4)),
      nod: 0.15 + 0.06 * hit(t, 4), aL: [0.12, -0.2 + 0.06 * Math.sin(Math.PI * t), 0.85],
      aR: [0.1, -0.25 - 0.06 * Math.sin(Math.PI * t), 0.8], wL: [0, -1, 0.4], wR: [0, -1, 0.4], cL: 0.45, cR: 0.45 });
  },
  // the creep: from foot to foot, a heavy step a beat, the free foot dragging up; the arms reaching higher over its
  // second half
  stagger(t) {
    const s = Math.sin(Math.PI * t);
    const up = smooth(16, 30, t);
    const ay = lerp(-0.45, -0.05, up);
    return zombie({ hip: [0.06 * s, -0.05 - 0.03 * hit(t), 0], bend: 0.3, side: 0.08 * s,
      tilt: -0.25 * Math.sin(Math.PI * (t - 0.35)), nod: 0.15 + 0.08 * hit(t, 4),
      fL: [0, 0.06 * Math.max(0, -s), 0.05 * Math.max(0, -s)], fR: [0, 0.06 * Math.max(0, s), 0.05 * Math.max(0, s)],
      aL: [0.12, ay + 0.08 * s, 0.65 + 0.15 * up], aR: [0.12, ay - 0.08 * s, 0.65 + 0.15 * up] });
  },
  // the hush: the arms reach out ahead (the point first, the others half a beat each after), then they sink into a
  // crouch, clawing at the floor, trembling, till the room goes dark
  reach(t, c) {
    t -= 0.5 * c.rank;
    const up = smooth(0, 8, t);
    const down = smooth(8, 12, t);
    const tr = 0.05 * Math.sin(TAU * 2 * t) * smooth(11, 12, t) * (t < 15.5 ? 1 : 0);
    const ay = lerp(-0.5, 0, up);
    const az = lerp(0.55, 0.95, up);
    const stand = zombie({ bend: lerp(0.3, 0.45, up), nod: lerp(0.15, -0.1, up), hip: [0, -0.06, 0],
      aL: [lerp(0.12, 0.18, up), ay, az], aR: [lerp(0.12, 0.18, up), ay, az], wL: [0.05, lerp(-1, 0.3, up), 1],
      wR: [0.05, lerp(-1, 0.3, up), 1], cL: lerp(0.4, 0.75, up), cR: lerp(0.4, 0.75, up) });
    const crouch = zombie({ bend: 0.95, nod: 0.3, tilt: 0.1, hip: [0, -0.34, -0.05], fL: [0.1, 0, 0.05], fR: [0.1, 0, 0.05],
      aL: [0.25, -1 + tr, 0.55], aR: [0.25, -1 - tr, 0.5], wL: [0, -1, 0.6], wR: [0, -1, 0.6], cL: 0.95, cR: 0.95,
      shL: 0.1 + 2 * tr, shR: 0.1 - 2 * tr });
    return mix(stand, crouch, down);
  },
  // the drop: up from the crouch into a V of claws, the head thrown back, throbbing on each beat; then (from the 4th
  // beat) the claws flung high to one side, the other, a beat each
  hit(t) {
    const pump = hit(t, 6);
    const V = (k) => zombie({ ...CLAW, bend: -0.12, nod: -0.3, tilt: 0, hip: [0, -0.02 - 0.05 * (k === Math.floor(t) ? pump : 0), 0],
      ...both([0.5, 0.72 - 0.12 * (k === Math.floor(t) ? pump : 0), 0.15]), eL: [1, -0.3, -0.3], eR: [1, -0.3, -0.3],
      wL: [0.3, 0.8, 0.4], wR: [0.3, 0.8, 0.4] });
    const side = (k) => {
      const p = zombie({ ...CLAW, bend: 0.05, side: 0.22, look: 0.45, nod: -0.1, hip: [0.08, -0.08, 0],
        aL: [0.6, 0.55, 0.2], aR: [-0.15, 0.6, 0.35], wL: [0.3, 0.8, 0.3], wR: [-0.2, 0.8, 0.4] });
      return k % 2 ? mirror(p) : p;
    };
    return beatwise(t, (k) => (k < 4 ? V(k) : side(k)), 0.15);
  },
  // the claw: claws up by the head, feet wide; two beats leaning to one side (the head snapping that way), two to the
  // other, the claws scratching down on each beat, the shoulders up on the off-beats; mirrored every other bar
  claw(t) {
    const dirAt = (j) => (Math.floor(j / 2) % 2 === 0 ? 1 : -1) * (Math.floor(j / 4) % 2 ? -1 : 1);
    const d = lerp(dirAt(Math.floor(t) - 1), dirAt(Math.floor(t)), snap(t, 0.3));
    const sc = hit(t);
    const off = Math.max(0, 1 - Math.abs(fr(t) - 0.5) / 0.3);
    return zombie({ ...CLAW, hip: [0.09 * d, -0.08 - 0.04 * sc, 0], side: 0.14 * d, bend: 0.12, nod: 0.05 + 0.1 * sc,
      look: 0.3 * d, tilt: -0.1 * d, ...both([0.42, 0.42 - 0.16 * sc, 0.28 + 0.08 * sc]), shL: 0.12 * off, shR: 0.12 * off });
  },
  // the shake: the shoulders shimmying an eighth each, the body twisting with them, bouncing on the beat, claws at the
  // chest; a foot tapping out to the side on 2 (the right) and 4 (the left)
  shake(t) {
    const e = Math.sin(TAU * t);
    const b4 = fr(t / 4) * 4;
    const tap = (at) => smooth(at, at + 0.25, b4) * (1 - smooth(at + 0.75, at + 1, b4));
    const h = hit(t);
    return zombie({ hip: [0.04 * (tap(1) - tap(3)) * -1, -0.07 - 0.05 * h, 0], bend: 0.18, twist: 0.12 * e,
      nod: 0.1 + 0.12 * h, tilt: 0.15 * Math.cos(Math.PI * t), shL: 0.18 * Math.max(0, e), shR: 0.18 * Math.max(0, -e),
      ...both([0.25, -0.1, 0.6]), wL: [0.1, 0.9, 0.4], wR: [0.1, 0.9, 0.4], cL: 0.85, cR: 0.85,
      fL: [0.05 + 0.14 * tap(3), 0.03 * Math.sin(Math.PI * tap(3)), 0], fR: [0.05 + 0.14 * tap(1), 0.03 * Math.sin(Math.PI * tap(1)), 0] });
  },
  // the march: a stamp a beat (the left on 1 and 3), the hips dropping with it, straight arms swinging stiffly against
  // the legs, the head jerking; every 4th beat a roll of the head
  march(t) {
    const u = fr(t / 2) * 2;
    const liftR = u > 0.35 && u < 1 ? Math.sin(Math.PI * (u - 0.35) / 0.65) : 0;
    const liftL = u > 1.35 ? Math.sin(Math.PI * (u - 1.35) / 0.65) : 0;
    const imp = hit(t, 6);
    const sw = Math.sin(Math.PI * t);
    const roll = Math.floor(t) % 4 === 3 ? Math.sin(Math.PI * fr(t)) : 0;
    const odd = Math.floor(t) % 2;
    return zombie({ hip: [0.04 * Math.sin(Math.PI * (t + 0.5)), -0.05 - 0.05 * imp, 0], bend: 0.25 + 0.06 * imp,
      nod: 0.1 + 0.15 * imp, tilt: 0.15 + 0.35 * roll, look: 0.2 * roll,
      fL: [0, 0.12 * liftL, 0.06 * liftL], fR: [0, 0.12 * liftR, 0.06 * liftR], tL: 0.3 * liftL, tR: 0.3 * liftR,
      aL: [0.08, -0.8, 0.15 + 0.45 * sw], aR: [0.08, -0.8, 0.15 - 0.45 * sw], eL: [0.2, -1, -1], eR: [0.2, -1, -1],
      shL: 0.1 * imp * odd, shR: 0.1 * imp * (1 - odd) });
  },
  // the creep sideways: four beats to the left (the left foot out, the right closing, back, back), four to the right,
  // looking the way they go, the claws pawing at the air in turn
  creepside(t) {
    const b8 = fr(t / 8) * 8;
    const dir = b8 < 4 ? 1 : -1;
    const q = b8 % 4;
    const out = smooth(0, 0.5, q) - smooth(2, 2.5, q);
    const close = smooth(1, 1.5, q) - smooth(3, 3.5, q);
    const mv = (a) => (q >= a && q < a + 0.5 ? Math.sin(Math.PI * (q - a) / 0.5) : 0);
    const W = 0.28;
    const lead = [W * out, 0.05 * (mv(0) + mv(2)), 0];
    const trail = [-W * close, 0.05 * (mv(1) + mv(3)), 0];
    const paw = hit(t);
    const odd = Math.floor(t) % 2;
    const p = zombie({ hip: [0.5 * W * (out + close) * dir, -0.07 - 0.03 * paw, 0], bend: 0.28, side: 0.1 * dir,
      look: 0.35 * dir, nod: 0.12, aL: [0.2, -0.15 - 0.12 * paw * (1 - odd), 0.62], aR: [0.2, -0.15 - 0.12 * paw * odd, 0.62],
      wL: [0.05, 0.7, 0.7], wR: [0.05, 0.7, 0.7], cL: 0.85, cR: 0.85 });
    if (dir > 0) {
      p.fL = lead;
      p.fR = trail;
    } else {
      p.fR = lead;
      p.fL = trail;
    }
    return p;
  },
  // the chorus: rising from low in four jerks, the claws climbing the body to over the head; then flung up to the left,
  // pumped, to the right, and a thrust of the hips with the claws at the chest
  thrill(t) {
    const b8 = fr(t / 8) * 8;
    const rising = (u) => zombie({ ...CLAW, hip: [0, lerp(-0.18, -0.02, u), 0], bend: lerp(0.55, -0.12, u),
      nod: lerp(0.45, -0.25, u), tilt: 0.1, ...both([lerp(0.3, 0.4, u), lerp(-0.85, 0.7, u), lerp(0.35, 0.15, u)]),
      eL: [1, -0.5, 0], eR: [1, -0.5, 0] });
    if (b8 < 4) return rising(clamp01((Math.floor(b8) + snap(b8, 0.35)) / 4));
    const lean = zombie({ ...CLAW, side: 0.25, look: 0.45, hip: [0.1, -0.06, 0], bend: 0, nod: -0.1,
      aL: [0.6, 0.5, 0.15], aR: [-0.15, 0.65, 0.3], wL: [0.3, 0.8, 0.3], wR: [-0.2, 0.8, 0.4] });
    const key = (k) => {
      switch (((k % 8) + 8) % 8) {
        case 4: return lean;
        case 5: return { ...lean, shL: 0.18, shR: 0.18, aL: [0.62, 0.62, 0.12], aR: [-0.12, 0.72, 0.28] };
        case 6: return mirror(lean);
        case 7: return zombie({ ...CLAW, hip: [0, -0.1, 0.07], hrot: [0, -0.12, 0], bend: -0.05, nod: 0.2,
          ...both([0.25, -0.05, 0.6]), wL: [0.1, 0.9, 0.4], wR: [0.1, 0.9, 0.4] });
        default: return rising(1);
      }
    };
    return beatwise(b8, key, 0.18);
  },
  // the chorus's last bar: a whole turn on the spot over two beats, a beat to settle, the V of claws on the fourth
  spin(t) {
    const p = zombie({ ...CLAW, hip: [0, -0.05, 0], bend: 0.1, ...both([0.3, -0.05, 0.55]),
      wL: [0.1, 0.9, 0.4], wR: [0.1, 0.9, 0.4], spin: t < 2 ? TAU * smooth(0, 2, t) : 0 });
    return t < 3 ? p : mix(p, MOVES.hit(0), snap(t, 0.2));
  },
  // the interlude: loose, swaying from hip to hip, a shoulder popping up each beat (the left on 1 and 3), the head
  // tipping to it, the arms dangling
  shrug(t) {
    const pop = hit(t, 4);
    const left = Math.floor(t) % 2 === 0;
    const sw = Math.sin(Math.PI * t);
    return zombie({ hip: [0.06 * sw, -0.04 - 0.02 * pop, 0], bend: 0.15, side: 0.06 * sw, nod: 0.1,
      shL: left ? 0.25 * pop : 0, shR: left ? 0 : 0.25 * pop, tilt: 0.25 * Math.cos(Math.PI * t),
      aL: [0.15, -0.92, 0.12 + 0.1 * sw], aR: [0.15, -0.92, 0.12 - 0.1 * sw], wL: [0, -1, 0.1], wR: [0, -1, 0.1],
      cL: 0.3, cR: 0.3 });
  },
  // the interlude's last two bars: down the line from the left, a beat each, they snap into claws facing the doorway;
  // then all of them pulse together
  ripple(t, c) {
    const w = smooth(c.order, c.order + 0.2, t);
    const h = t >= 5 ? hit(t, 5) : 0;
    const held = zombie({ ...CLAW, bend: 0.05, nod: -0.12 + 0.1 * h, tilt: 0, look: 0, hip: [0, -0.08 - 0.04 * h, 0],
      ...both([0.45, 0.45 - 0.12 * h, 0.3]) });
    return mix(MOVES.shrug(t), held, w);
  },
  // the bridge: slow lunges to the left and the right (8 beats a pair), reaching that way with both arms; the point
  // first, the next pair a beat after, the outer pair a beat after that (a wave out from the middle)
  lurch(t, c) {
    t -= c.rank;
    const d = t <= 0 ? 0 : Math.sin(Math.PI * t / 4) * smooth(0, 2, t);
    const n = zombie({ bend: 0.25, hip: [0, -0.05, 0] });
    const L = zombie({ hip: [0.18, -0.16, 0.02], side: 0.25, bend: 0.4, look: 0.45, tilt: -0.1, nod: 0.05,
      aL: [0.65, 0.05, 0.55], aR: [-0.15, 0.1, 0.85], wL: [0.2, 0.3, 0.9], wR: [-0.1, 0.3, 0.9], cL: 0.85, cR: 0.85,
      fL: [0.3, 0, 0.12], fR: [-0.02, 0, -0.04] });
    return d >= 0 ? mix(n, L, d) : mix(n, mirror(L), -d);
  },
  // the climb: up from a crouch in jerks, a beat each, the arms from the floor to over the head (4 bars); trembling up
  // there, harder and harder (3 bars); the last bar the arms jerking higher on each beat, up on the toes, frozen when
  // the room goes dark
  climb(t) {
    const crouch = zombie({ bend: 0.9, nod: 0.4, hip: [0, -0.32, -0.04], fL: [0.1, 0, 0.05], fR: [0.1, 0, 0.05],
      ...both([0.25, -1, 0.5]), wL: [0, -1, 0.5], wR: [0, -1, 0.5], cL: 0.9, cR: 0.9 });
    const upP = (k) => zombie({ bend: -0.1, nod: -0.3, tilt: 0, hip: [0, -0.02 + 0.02 * k, 0], fL: [0.1, 0, 0], fR: [0.1, 0, 0],
      ...both([0.35, 0.85 + 0.04 * k, 0.1]), eL: [1, -0.2, -0.3], eR: [1, -0.2, -0.3], wL: [0.2, 1, 0.1],
      wR: [0.2, 1, 0.1], cL: 0.9, cR: 0.9, tL: 0.25 * k, tR: 0.25 * k });
    if (t < 16) return mix(crouch, upP(0), clamp01((Math.floor(t) + snap(t, 0.4)) / 15));
    if (t < 28) {
      const tr = (0.02 + 0.05 * smooth(16, 28, t)) * Math.sin(TAU * 2 * t);
      const p = upP(0);
      p.aL = [p.aL[0], p.aL[1] + tr, p.aL[2]];
      p.aR = [p.aR[0], p.aR[1] - tr, p.aR[2]];
      p.shL = 0.1 + 2 * tr;
      p.shR = 0.1 - 2 * tr;
      return p;
    }
    const k = Math.min(3, Math.floor(t - 28) + 1);
    return mix(upP(k - 1), upP(k), t >= 31.5 ? 1 : snap(t, 0.15));
  },
};

// the pose for the routine at the song's beat b (bars from 5): the move of its part, the one before mixed out over
// its first beat or so
function routinePose(b, c) {
  const bar = b / 4;
  let i = ROUTINE.length - 1;
  while (i > 0 && ROUTINE[i][0] > bar) i--;
  const [start, name] = ROUTINE[i];
  const t = b - start * 4;
  const p = MOVES[name](t, c);
  const blend = BLEND[name] ?? 0.6;
  if (i === 0 || t >= blend) return p;
  const [ps, pn] = ROUTINE[i - 1];
  return mix(MOVES[pn](b - ps * 4, c), p, smooth(0, blend, t));
}

// a walk: from `from` (three.js, the floor) facing yawFrom, setting off at beat `leave` of t: a beat turning to face
// the way, stepping on the spot; a step a beat to `to`; two beats turning to yawTo. Returns where and which way, and
// the feet's ground spots (world) while walking, else null; `moving` while any of it's going on
function walk(t, from, yawFrom, to, yawTo, leave, out) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const D = Math.hypot(dx, dz);
  const yawPath = D > 1e-3 ? Math.atan2(dx, dz) : yawFrom;
  const W = D / STEP;
  const u = t - leave;
  out.feet = null;
  out.gait = 0;
  if (u <= 0) {
    out.at.set(from.x, 0, from.z);
    out.yaw = yawFrom;
    out.moving = false;
    out.state = 'before';
    return out;
  }
  if (u < 1) {
    out.at.set(from.x, 0, from.z);
    out.yaw = angleTo(yawFrom, yawPath, smooth(0, 1, u));
    out.moving = true;
    out.state = 'turn';
    out.gait = u;
    return out;
  }
  if (u < 1 + W) {
    const g = u - 1;
    const s = Math.min(D, STEP * g);
    out.at.set(from.x + dx / D * s, 0, from.z + dz / D * s);
    out.yaw = yawPath;
    out.moving = true;
    out.state = 'walk';
    out.gait = g;
    // the feet: each swings two steps along in its beat (the left on even beats, the right on odd), planted the next;
    // stopping where the walk does
    out.feet = [0, 1].map((i) => {
      const v = g - i;
      let at;
      let lift = 0;
      if (v < 0) at = 0;
      else {
        const k = Math.floor(v / 2);
        const f = v - 2 * k;
        const a = STEP * (2 * k + i - 0.5);
        const b = STEP * (2 * k + i + 1.5);
        if (f < 1) {
          at = lerp(a, b, smooth(0, 1, f));
          lift = Math.sin(Math.PI * f) * (i ? 0.03 : 0.06);      // (the right foot drags)
        } else at = b;
      }
      at = THREE.MathUtils.clamp(at, 0, D);
      if (at >= D) lift = 0;
      return { x: from.x + dx / D * at, z: from.z + dz / D * at, lift };
    });
    return out;
  }
  out.at.set(to.x, 0, to.z);
  if (u < 3 + W) {
    out.yaw = angleTo(yawPath, yawTo, smooth(0, 2, u - 1 - W));
    out.moving = true;
    out.state = 'turn';
    out.gait = u - 1 - W;
    return out;
  }
  out.yaw = yawTo;
  out.moving = false;
  out.state = 'after';
  return out;
}

// the Thriller remix at the song's beat: where the dancer stands and faces, and whether (and how) they're posed here or
// left to their mixer (the sway: before they set off, once they're back, whenever the song isn't heard and they aren't
// walking). d: the Dancer (its name, home { at, yaw }, slot { at, yaw }); st: rave.js's beat()
export function thriller(d, st, out = { at: new THREE.Vector3(), yaw: 0, pose: null, feet: null, proc: false }) {
  const w = WEDGE[d.name] || { rank: 1, order: 0, in: 0, out: 0 };
  const c = { rank: w.rank, order: w.order };
  const b = Math.max(0, st.beat);
  const m = out.walk ||= { at: new THREE.Vector3() };
  out.feet = null;
  out.pose = null;
  out.proc = false;
  if (b < OUT_AT) {
    walk(b, d.home.at, d.home.yaw, d.slot.at, d.slot.yaw, w.in, m);
    out.at.copy(m.at);
    out.yaw = m.yaw;
    if (b < IN_TO * 1.0 && m.state !== 'after') {
      if (m.state === 'before') return out;                    // (still swaying where they stand)
      out.proc = true;
      out.pose = walking(m);
      out.feet = m.feet;
      return out;
    }
    out.proc = st.playing !== false;
    out.pose = b < IN_TO ? MOVES.slump(b) : routinePose(b, c);
    return out;
  }
  walk(b - OUT_AT, d.slot.at, d.slot.yaw, d.home.at, d.home.yaw, w.out, m);
  out.at.copy(m.at);
  out.yaw = m.yaw;
  if (m.state === 'before') {
    out.proc = st.playing !== false;
    out.pose = routinePose(b, c);
    return out;
  }
  if (m.state === 'after') return out;
  out.proc = true;
  out.pose = walking(m);
  out.feet = m.feet;
  return out;
}

// the pose while walking: shambling, the hips dipping on each step and swaying over the standing foot; turning on the
// spot, stepping (a foot up a beat, the left first)
function walking(m) {
  const g = m.gait;
  const p = MOVES.shamble(g);
  p.hip = [0.04 * Math.sin(Math.PI * g), -0.04 - 0.03 * hit(g, 4), 0];
  if (m.state === 'turn') {
    const s = Math.sin(Math.PI * g);
    p.fR = [0, 0.04 * Math.max(0, s), 0];
    p.fL = [0, 0.04 * Math.max(0, -s), 0];
  }
  return p;
}

// ------------------------------------------------------------------------------------------------------- the rig

const ROLES = {
  hips: [/Hips$/, /^pelvis$/], neck: [/Neck$/, /^neck_01$/], head: [/Head$/, /^head$/],
  clavL: [/LeftShoulder$/, /^clavicle_l$/], armL: [/LeftArm$/, /^upperarm_l$/], foreL: [/LeftForeArm$/, /^lowerarm_l$/],
  handL: [/LeftHand$/, /^hand_l$/], clavR: [/RightShoulder$/, /^clavicle_r$/], armR: [/RightArm$/, /^upperarm_r$/],
  foreR: [/RightForeArm$/, /^lowerarm_r$/], handR: [/RightHand$/, /^hand_r$/],
  thighL: [/LeftUpLeg$/, /^thigh_l$/], shinL: [/LeftLeg$/, /^calf_l$/], footL: [/LeftFoot$/, /^foot_l$/],
  thighR: [/RightUpLeg$/, /^thigh_r$/], shinR: [/RightLeg$/, /^calf_r$/], footR: [/RightFoot$/, /^foot_r$/],
};
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

// a dancer's skeleton, posed from its rest pose by a pose (above). group: the dancer's group (its frame: +z ahead, +x
// their left, the floor at 0); bones: name -> bone; height: m
export class Puppet {
  constructor(group, bones, height) {
    this.g = group;
    const names = Object.keys(bones);
    const find = (res) => {
      for (const r of res) {
        const n = names.find((k) => r.test(k));
        if (n) return bones[n];
      }
      return null;
    };
    const b = this.b = {};
    for (const [role, res] of Object.entries(ROLES)) b[role] = find(res);
    this.ok = Object.values(b).every(Boolean);
    if (!this.ok) {
      console.warn('routine: no', Object.entries(b).filter(([, v]) => !v).map(([k]) => k).join(', '));
      return;
    }
    // the spine: every bone between the hips and the neck
    this.spine = [];
    for (let o = b.neck.parent; o && o !== b.hips; o = o.parent) if (o.isBone) this.spine.unshift(o);
    // the fingers (not the thumbs): each a chain of three
    this.fingers = { L: [], R: [] };
    for (const [s, mx, ue] of [['L', 'Left', 'l'], ['R', 'Right', 'r']]) {
      for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
        const ch = [1, 2, 3].map((j) => find([new RegExp(`${mx}Hand${f}${j}$`), new RegExp(`^${f.toLowerCase()}_0${j}_${ue}$`)]));
        if (ch.every(Boolean)) this.fingers[s].push(ch);
      }
    }
    this.rest = new Map();
    group.traverse((o) => { if (o.isBone) this.rest.set(o, { q: o.quaternion.clone(), p: o.position.clone() }); });
    group.updateMatrixWorld(true);
    const gl = (o) => group.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
    this.s = height / 1.75;
    this.hip0 = gl(b.hips);
    this.foot0 = { L: gl(b.footL), R: gl(b.footR) };
    this.len = {
      upper: gl(b.armL).distanceTo(gl(b.foreL)), lower: gl(b.foreL).distanceTo(gl(b.handL)),
      thigh: gl(b.thighL).distanceTo(gl(b.shinL)), shin: gl(b.shinL).distanceTo(gl(b.footL)),
    };
    this.arm = this.len.upper + this.len.lower;
    // the feet's turn at rest, in the group's frame
    const gq = group.getWorldQuaternion(new THREE.Quaternion()).invert();
    this.footQ = { L: gq.clone().multiply(b.footL.getWorldQuaternion(new THREE.Quaternion())),
      R: gq.clone().multiply(b.footR.getWorldQuaternion(new THREE.Quaternion())) };
    // each hand's palm side (its own frame): the side the thumb's tip is on, of the plane its fingers lie in
    this.palm = {};
    for (const s of ['L', 'R']) {
      const hand = b[`hand${s}`];
      const fs = this.fingers[s];
      const thumb = find(s === 'L' ? [/LeftHandThumb3$/, /^thumb_03_l$/] : [/RightHandThumb3$/, /^thumb_03_r$/]);
      if (fs.length < 2 || !thumb) continue;
      const h = hand.getWorldPosition(new THREE.Vector3());
      const across = fs[0][0].getWorldPosition(new THREE.Vector3()).sub(fs[fs.length - 1][0].getWorldPosition(new THREE.Vector3()));
      const along = fs[1][0].getWorldPosition(new THREE.Vector3()).sub(h);
      const n = new THREE.Vector3().crossVectors(across, along).normalize();
      if (n.dot(thumb.getWorldPosition(new THREE.Vector3()).sub(h)) < 0) n.negate();
      this.palm[s] = n.applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).invert());
    }
    this.left = Math.sign(gl(b.armL).x) || 1;      // (their left is +x: checked, not assumed)
  }

  // turn bone o by the world rotation q about its joint
  turn(o, q) {
    o.parent.getWorldQuaternion(_q2);
    o.getWorldQuaternion(_q);
    _q.premultiply(q);
    o.quaternion.copy(_q2.invert().multiply(_q));
    o.updateMatrixWorld(true);
  }

  // point bone a (from its joint toward its child c's) at the world point p
  aim(a, c, p) {
    const o = a.getWorldPosition(new THREE.Vector3());
    const cur = c.getWorldPosition(_w).sub(o).normalize();
    const want = _v.copy(p).sub(o).normalize();
    if (cur.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) return;
    this.turn(a, new THREE.Quaternion().setFromUnitVectors(cur, want));
  }

  // two-bone IK: a -> b -> c reaching the world point t, bending toward the world direction pole
  reach(a, b, c, la, lb, t, pole) {
    const s = a.getWorldPosition(new THREE.Vector3());
    const d = t.clone().sub(s);
    const dist = THREE.MathUtils.clamp(d.length(), Math.abs(la - lb) + 1e-3, (la + lb) * 0.999);
    const n = d.normalize();
    const m = pole.clone().addScaledVector(n, -pole.dot(n));
    if (m.lengthSq() < 1e-8) m.set(0, 0, 1).applyQuaternion(this.gq);
    m.normalize();
    const cosA = THREE.MathUtils.clamp((la * la + dist * dist - lb * lb) / (2 * la * dist), -1, 1);
    const mid = s.clone().addScaledVector(n, la * cosA).addScaledVector(m, la * Math.sqrt(1 - cosA * cosA));
    this.aim(a, b, mid);
    this.aim(b, c, s.addScaledVector(n, dist));
  }

  // pose: as above; feet: the walk's ground spots ([{ x, z, lift }, ...], world) or null
  solve(P, feet = null) {
    const b = this.b;
    const g = this.g;
    const s = this.s;
    const L = this.left;
    for (const [o, r] of this.rest) {
      o.quaternion.copy(r.q);
      o.position.copy(r.p);
    }
    g.updateMatrixWorld(true);
    const gq = this.gq = g.getWorldQuaternion(new THREE.Quaternion());
    const X = new THREE.Vector3(L, 0, 0).applyQuaternion(gq);      // their left
    const Y = new THREE.Vector3(0, 1, 0);
    const Z = new THREE.Vector3(0, 0, 1).applyQuaternion(gq);      // ahead
    const local = (x, y, z) => new THREE.Vector3(L * x, y, z);     // (x: to their left)
    const toWorld = (v) => v.clone().applyMatrix4(g.matrixWorld);
    const dirW = (v) => v.clone().applyQuaternion(gq);
    const rot = (axis, a) => new THREE.Quaternion().setFromAxisAngle(axis, a);

    // the hips: moved, turned
    const hp = this.hip0.clone().add(local(P.hip[0] * s, P.hip[1] * s, P.hip[2] * s));
    b.hips.position.copy(b.hips.parent.worldToLocal(toWorld(hp)));
    b.hips.updateMatrixWorld(true);
    const [hyaw, hpitch, hroll] = P.hrot;
    if (hyaw || hpitch || hroll) this.turn(b.hips, rot(Y, hyaw).multiply(rot(X, hpitch)).multiply(rot(Z, -hroll)));
    // the spine, shared down its bones; the neck and the head
    const n = this.spine.length;
    const sq = rot(Y, P.twist / n).multiply(rot(X, P.bend / n)).multiply(rot(Z, -P.side / n));
    for (const o of this.spine) this.turn(o, sq);
    const hq = (k) => rot(Y, P.look * k).multiply(rot(X, P.nod * k)).multiply(rot(Z, -P.tilt * k));
    this.turn(b.neck, hq(0.35));
    this.turn(b.head, hq(0.65));
    // the shoulders up
    const fwdBody = Z.clone().applyQuaternion(rot(Y, P.twist + hyaw));
    if (P.shL) this.turn(b.clavL, rot(fwdBody, -L * -P.shL * 0.6));
    if (P.shR) this.turn(b.clavR, rot(fwdBody, L * -P.shR * 0.6));

    // the arms: each hand's spot from its shoulder (turned with the body), the elbow's way, the hand's aim, the fingers
    const yawQ = rot(Y, P.twist + hyaw).premultiply(gq);
    const armDir = (side, v) => new THREE.Vector3(side * L * v[0], v[1], v[2]).applyQuaternion(yawQ);
    for (const [S, side] of [['L', 1], ['R', -1]]) {
      const a = P[`a${S}`];
      const sh = b[`arm${S}`].getWorldPosition(new THREE.Vector3());
      const t = sh.clone().addScaledVector(armDir(side, a), this.arm);
      this.reach(b[`arm${S}`], b[`fore${S}`], b[`hand${S}`], this.len.upper, this.len.lower, t, armDir(side, P[`e${S}`]));
      const w = P[`w${S}`];
      const hand = b[`hand${S}`];
      const fs = this.fingers[S];
      if ((w[0] || w[1] || w[2]) && fs.length) {
        const o = hand.getWorldPosition(new THREE.Vector3());
        this.aim(hand, fs[1][0], o.add(armDir(side, w).normalize()));
      }
      const curl = P[`c${S}`];
      if (curl > 0.02 && this.palm[S] && fs.length) {
        const pn = this.palm[S].clone().applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()));
        for (const ch of fs) {
          ch.forEach((o, j) => {
            const f = ch[j + 1] || null;
            const dir = f ? f.getWorldPosition(new THREE.Vector3()).sub(o.getWorldPosition(new THREE.Vector3())).normalize()
              : null;
            if (!dir) return;
            const axis = new THREE.Vector3().crossVectors(dir, pn).normalize();
            this.turn(o, rot(axis, curl * [0.7, 0.95, 0.7][j]));
          });
        }
      }
    }

    // the legs: to the feet (their spots from rest, or the walk's), knees ahead and a little out; the feet as at rest,
    // the toes down by t
    for (const [S, side] of [['L', 1], ['R', -1]]) {
      const f0 = this.foot0[S];
      const f = P[`f${S}`];
      let target;
      if (feet) {
        // (the walk's spots are on its line: each foot as far to its side of it as at rest)
        const ft = feet[S === 'L' ? 0 : 1];
        target = new THREE.Vector3(ft.x, g.position.y + f0.y + ft.lift * s, ft.z)
          .addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(gq), f0.x);
      } else {
        target = toWorld(f0.clone().add(local(side * f[0] * s, f[1] * s, f[2] * s)));
      }
      const knee = new THREE.Vector3(side * L * 0.25, 0, 1).applyQuaternion(gq);
      this.reach(b[`thigh${S}`], b[`shin${S}`], b[`foot${S}`], this.len.thigh, this.len.shin, target, knee);
      const fq = gq.clone().multiply(this.footQ[S]);
      const toe = P[`t${S}`];
      if (toe) fq.premultiply(rot(X, toe));
      const foot = b[`foot${S}`];
      foot.parent.getWorldQuaternion(_q2);
      foot.quaternion.copy(_q2.invert().multiply(fq));
      foot.updateMatrixWorld(true);
    }
  }
}
