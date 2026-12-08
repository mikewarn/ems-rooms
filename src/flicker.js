// The Unreal set's flicker() (M_LightFlicker): mostly 1; now and then (a slow noise of time over 0.66) a burst of fast
// on / off, 9 a second, down to 4 %.
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const vnoise = (t) => {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  return hash(i) + (hash(i + 1) - hash(i)) * u;
};

export function flicker(t, phase) {
  if (vnoise(t * 0.35 + phase * 97.0) < 0.66) return 1;
  return hash(Math.floor(t * 9) + phase * 1000) > 0.45 ? 1 : 0.04;
}
