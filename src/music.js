// Background music (user, 2026-12-09: "add those two songs as background music"): their two tracks, Fear in the
// Cemetery (1:34) and House of Spirits (2:00), one after the other for ever, from a random one, crossfaded over their
// fades out. Streamed (<audio> elements into the Web Audio graph): decoded whole they'd hold ~75 MB, too much on a phone.
// Not in the rooms' reverb, nor placed: straight to the master. Ducked under the pager's tones as they get loud (they
// tell you where it is), and under the death card; M (or the ♪ button on a touch screen) turns it off and on, remembered.
const TRACKS = [
  { file: 'fear_in_the_cemetery', gain: 1.0 },
  { file: 'house_of_spirits', gain: 1.19 },        // (1.5 dB quieter than the other)
];
export const LEVEL = 0.32;          // under everything else (the tracks are ~-19 dB RMS)
const FADE = 4;                     // s: the crossfade, over the last seconds of the one ending (both fade out there)
const KEY = 'emsrooms.music';

export class Music {
  // made inside the first tap or click (iOS lets an <audio> start only from one): the elements, their play() now
  constructor(ctx, dest) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.on = localStorage.getItem(KEY) !== 'off';
    this.out.gain.value = 0;
    this.out.connect(dest);
    this.decks = TRACKS.map((t) => {
      const el = new Audio(`${import.meta.env.BASE_URL}assets/audio/music/${t.file}.m4a`);
      el.preload = 'auto';
      const g = ctx.createGain();
      g.gain.value = 0;
      ctx.createMediaElementSource(el).connect(g).connect(this.out);
      return { el, g, gain: t.gain, playing: false };
    });
    this.cur = Math.floor(Math.random() * this.decks.length);
    this.start(this.cur, 0.05);
    // the game pauses by suspending the context; an <audio> would play on unheard (and come back further on)
    ctx.addEventListener('statechange', () => {
      for (const d of this.decks) {
        if (!d.playing) continue;
        if (ctx.state === 'running') d.el.play().catch(() => {});
        else d.el.pause();
      }
    });
  }

  start(i, fade) {
    const d = this.decks[i];
    const t = this.ctx.currentTime;
    d.el.currentTime = 0;
    d.playing = true;
    d.el.play().catch((e) => console.warn('music:', e.message));
    d.g.gain.cancelScheduledValues(t);
    d.g.gain.setValueAtTime(0, t);
    d.g.gain.linearRampToValueAtTime(d.gain, t + fade);
  }

  toggle() {
    this.on = !this.on;
    localStorage.setItem(KEY, this.on ? 'on' : 'off');
    return this.on;
  }

  // each frame the game runs: duck 0 (full) .. 1 (as low as it goes); quiet 0 .. 1 takes it all the way down (the
  // ambulance bay's song playing over it)
  update(duck, quiet = 0) {
    const ctx = this.ctx;
    const target = this.on ? LEVEL * (1 - 0.7 * Math.min(1, Math.max(0, duck))) * (1 - Math.min(1, quiet)) : 0;
    this.out.gain.setTargetAtTime(target, ctx.currentTime, this.on ? 0.4 : 0.15);
    // the next track over the fade out of this one
    const d = this.decks[this.cur];
    if (d.playing && Number.isFinite(d.el.duration) && (d.el.ended || d.el.currentTime > d.el.duration - FADE)) {
      const t = ctx.currentTime;
      d.g.gain.cancelScheduledValues(t);
      d.g.gain.setValueAtTime(d.g.gain.value, t);
      d.g.gain.linearRampToValueAtTime(0, t + FADE);
      const old = d;
      setTimeout(() => { if (this.decks[this.cur] !== old) { old.el.pause(); old.playing = false; } }, FADE * 1000 + 200);
      this.cur = (this.cur + 1) % this.decks.length;
      this.start(this.cur, FADE);
    }
  }
}
