"""The EMS Rooms - the rave's song and its beat map (Blender's Python, for numpy; ~10 s on the Mac).

  npm run rave-audio

The user's track for the ambulance bay's rave (user 2026-12-10: "The MP3 is the song i want to use in that room, which
will fade in after the player enters the room"): source/rave/<SONG>.mp3 (their file, not in the repo, see .gitignore).
Decodes it (macOS's afconvert), then:
  - finds its tempo and where its beats fall: an onset envelope (spectral flux, 10 ms frames) for the whole band and
    for the kick's (40-150 Hz); the tempo from the envelope's autocorrelation (80-180 BPM), then BPM and phase refined
    together to put the beats on the kick's onsets over the whole song (a house track keeps one tempo);
  - which beat starts a bar: of the four, the one the song's changes (8-beat novelty in its loudness) fall on;
  - per bar, how loud it is, how much kick and how much top it has (0..1 over the song): the room's lights read these
    (src/rave.js: breakdowns calm, drops full);
and writes public/assets/audio/rave/<name>.json (the beat map) and <name>.m4a (AAC, as the other music: streamed).
A check printed at the end: how many of the kick's onsets land within 25 ms of a beat.
"""
import json
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SONG = os.path.join(ROOT, "source", "rave", "Enzo - Work It (SPOTISAVER).mp3")
NAME = "work_it"
# where the "now playing" card's LISTEN link goes (the artist's page, the track on a streaming service; the user's
# choice); None: no link, the card only names it. The track on Spotify (user 2026-12-10), without the share link's
# `si` (an id tied to whoever shared it)
LINK = "https://open.spotify.com/track/1JQGJyG11ZcFkJAweA085f"
OUT = os.path.join(ROOT, "public", "assets", "audio", "rave")
TMP = os.path.join(ROOT, "build", "rave")
SR = 44100
HOP = 441                   # 10 ms frames
NFFT = 2048
BITRATE = 160000


def decode(path):
    os.makedirs(TMP, exist_ok=True)
    wav = os.path.join(TMP, NAME + ".wav")
    subprocess.run(["afconvert", "-f", "WAVE", "-d", f"LEI16@{SR}", path, wav], check=True)
    import wave
    with wave.open(wav, "rb") as w:
        n, ch = w.getnframes(), w.getnchannels()
        x = np.frombuffer(w.readframes(n), np.int16).astype(np.float32) / 32768.0
    return x.reshape(-1, ch).mean(axis=1), wav


def envelopes(x):
    """onset envelopes (spectral flux of the log magnitude) per 10 ms frame: the whole band, the kick's band, the top;
    and each frame's band energies"""
    win = np.hanning(NFFT).astype(np.float32)
    frames = 1 + (len(x) - NFFT) // HOP
    freqs = np.fft.rfftfreq(NFFT, 1 / SR)
    low = (freqs >= 40) & (freqs <= 150)
    high = freqs >= 4000
    clap = (freqs >= 1000) & (freqs <= 4000)
    full_f, low_f, low_e, high_e, rms, clap_f = (np.zeros(frames, np.float32) for _ in range(6))
    prev = None
    for s in range(0, frames, 2048):          # in chunks (the whole STFT at once is ~300 MB)
        idx = np.arange(s, min(frames, s + 2048))
        seg = np.stack([x[i * HOP:i * HOP + NFFT] for i in idx]) * win
        mag = np.abs(np.fft.rfft(seg, axis=1)).astype(np.float32)
        lg = np.log1p(100 * mag)
        both = lg if prev is None else np.vstack([prev[None], lg])
        d = np.maximum(0, np.diff(both, axis=0))
        if prev is None:
            d = np.vstack([np.zeros((1, lg.shape[1]), np.float32), d])
        full_f[idx] = d.sum(axis=1)
        low_f[idx] = d[:, low].sum(axis=1)
        clap_f[idx] = d[:, clap].sum(axis=1)
        low_e[idx] = (mag[:, low] ** 2).sum(axis=1)
        high_e[idx] = (mag[:, high] ** 2).sum(axis=1)
        rms[idx] = np.sqrt((seg ** 2).mean(axis=1))
        prev = lg[-1]
    return full_f, low_f, low_e, high_e, rms, clap_f


def tempo(env):
    """the beat period in frames from the envelope's autocorrelation, 80-180 BPM, a mild preference for ~124"""
    e = env - env.mean()
    ac = np.correlate(e, e, "full")[len(e) - 1:]
    fps = SR / HOP
    best, score = None, -1e9
    for bpm in np.arange(80, 180, 0.1):
        lag = fps * 60 / bpm
        i = int(lag)
        v = ac[i] + (ac[i + 1] - ac[i]) * (lag - i)
        v *= np.exp(-0.5 * (np.log2(bpm / 124) / 0.6) ** 2)
        if v > score:
            best, score = bpm, v
    return best


def comb(env, bpm, phase, n_beats):
    fps = SR / HOP
    t = (phase + np.arange(n_beats) * 60 / bpm) * fps
    t = t[t < len(env) - 1]
    i = t.astype(int)
    return (env[i] * (1 - (t - i)) + env[i + 1] * (t - i)).sum()


def refine(env, bpm0, dur):
    """BPM and phase together, coarse to fine: the beats on the kick's onsets"""
    best = (-1, bpm0, 0.0)
    for span, step in ((1.5, 0.01), (0.03, 0.0005)):
        lo = best[1] - span if best[0] >= 0 else bpm0 - span
        for bpm in np.arange(lo, lo + 2 * span, step):
            period = 60 / bpm
            n = int(dur / period) + 1
            for ph in np.arange(0, period, 0.002):
                s = comb(env, bpm, ph, n)
                if s > best[0]:
                    best = (s, bpm, ph)
    return best[1], best[2]


def tags(path):
    """the MP3's ID3v2 text frames (TIT2 the title, TPE1 the artist, ...) and its cover picture's bytes (APIC)"""
    b = open(path, "rb").read(1 << 20)
    out, cover = {}, None
    if b[:3] != b"ID3":
        return out, cover
    v = b[3]
    size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]
    i = 10
    while i + 10 <= 10 + size:
        fid = b[i:i + 4].decode("latin1")
        if not fid.strip("\x00"):
            break
        n = b[i + 4:i + 8]
        fs = ((n[0] << 21) | (n[1] << 14) | (n[2] << 7) | n[3]) if v == 4 else int.from_bytes(n, "big")
        data = b[i + 10:i + 10 + fs]
        enc = data[0] if data else 0
        codec = {0: "latin1", 1: "utf-16", 2: "utf-16-be", 3: "utf-8"}.get(enc, "latin1")
        if fid.startswith("T") and fid != "TXXX":
            out[fid] = data[1:].decode(codec, "replace").strip("\x00\ufeff ")
        elif fid == "APIC":
            j = data.index(b"\x00", 1)               # the MIME type, then the picture type, the description
            k = j + 2
            term = b"\x00\x00" if enc in (1, 2) else b"\x00"
            k = data.index(term, k) + len(term)
            cover = data[k:]
        i += 10 + fs
    return out, cover


def main():
    x, wav = decode(SONG)
    dur = len(x) / SR
    full_f, low_f, low_e, high_e, rms, clap_f = envelopes(x)
    fps = SR / HOP
    bpm0 = tempo(full_f)
    bpm, phase = refine(low_f / (low_f.max() + 1e-9) + 0.3 * full_f / (full_f.max() + 1e-9), bpm0, dur)
    period = 60 / bpm

    def fold(env, t0, step, n=None):
        """the envelope's mean at t0 + k step (each the most within +-20 ms), over the song"""
        ts = t0 + step * np.arange(int((dur - t0) / step) + 1 if n is None else n)
        ts = ts[(ts > 0.03) & (ts < dur - 0.03)]
        return float(np.mean([env[int(t * fps) - 2:int(t * fps) + 3].max() for t in ts]))

    # the comb lands on the eighth notes' pulse, and the offbeat bass in house can pull it half a beat off: the claps
    # on 2 and 4 settle it (on the true grid every other beat has one; on the offbeats there's no such alternation)
    alt = []
    for off in (0.0, period / 2):
        a, b = fold(clap_f, phase + off, 2 * period), fold(clap_f, phase + off + period, 2 * period)
        alt.append((abs(a - b) / (a + b + 1e-9), off, a, b))
    alt.sort(reverse=True)
    _, off, a, b = alt[0]
    # a beat with a clap (2 or 4), found before the phase wraps into the first beat (wrapping after it moved the beats'
    # indices by one: the bars came out a beat early, found 2026-12-10 against the drops' onsets)
    clap_beat = phase + off if a > b else phase + off + period
    phase = (phase + off) % period
    beats = phase + period * np.arange(int((dur - phase) / period) + 1)
    beats = beats[beats < dur]

    # per beat: loudness, kick (its band's onset right at the beat), top
    def at(sig, t0, t1):
        a_, b_ = int(t0 * fps), max(int(t0 * fps) + 1, int(t1 * fps))
        return float(sig[a_:b_].mean()) if a_ < len(sig) else 0.0
    loud = np.array([at(rms, t, t + period) for t in beats])
    kick = np.array([float(low_f[max(0, int(t * fps) - 3):int(t * fps) + 4].max()) for t in beats])
    top = np.array([at(high_e, t, t + period) for t in beats])

    # the bar's first beat: the beat before a clap (1 or 3); of those two, the one the song's big changes start on:
    # the sub-bass's rise over 4 beats (its log, after vs before), squared so the drops count most (2026-12-10: all
    # three drops, 23.0, 68.0 and 173.0 s, start on the same beat of the bar; an 8-beat loudness window smeared them
    # and picked beat 3)
    sub = np.log(np.array([at(low_e, t, t + period) for t in beats]) + 1e-9)
    rise = np.zeros(len(beats))
    for k in range(4, len(beats) - 4):
        rise[k] = max(0.0, sub[k:k + 4].mean() - sub[k - 4:k].mean()) ** 2
    # (only its peaks: a change raises the beats either side of it too, and summed they tied)
    peak = np.array([rise[k] if k >= 2 and rise[k] >= rise[max(0, k - 2):k + 3].max() else 0.0
                     for k in range(len(beats))])
    rise = peak
    c = int(round((clap_beat - phase) / period)) % 4            # a clap's beat index (mod 4 not known yet: 0 or 1)
    cands = [(c - 1) % 4, (c + 1) % 4]
    down = max(cands, key=lambda o: rise[o::4].sum())
    print("downbeat: beat %d mod 4 (sub-bass rises %s)" % (down, ", ".join("%d: %.0f" % (o, rise[o::4].sum())
                                                                         for o in cands)))
    first = beats[down] - 4 * period * int(beats[down] / (4 * period))      # the first downbeat in the song (>= 0)
    bars = []
    k = down % 4
    while k + 4 <= len(beats):
        bars.append((loud[k:k + 4].mean(), kick[k:k + 4].mean(), top[k:k + 4].mean()))
        k += 4
    bars = np.array(bars)
    norm = lambda v: (v - np.percentile(v, 5)) / (np.percentile(v, 95) - np.percentile(v, 5) + 1e-9)   # noqa: E731
    bars = np.clip(np.stack([norm(bars[:, i]) for i in range(3)], axis=1), 0, 1)

    # the frames' times are their windows' starts; an onset registers when it's in the middle of one (with a Hann
    # window the flux peaks there): the grid is NFFT / 2 late in real time (23 ms; found against the audio 2026-12-10)
    late = NFFT / 2 / SR
    print(f"tempo {bpm0:.1f} -> {bpm:.3f} BPM, first beat {phase + late:.3f} s (moved {off:.3f} s by the claps: "
          f"alternation {alt[0][0]:.2f} vs {alt[1][0]:.2f}), first downbeat {first + late:.3f} s, {len(beats)} beats, "
          f"{len(bars)} bars, {dur:.2f} s")
    # the check: each band's onsets folded over a bar from the first downbeat (32 steps, | a beat): the kick on every
    # beat, the claps on 2 and 4, the hats between
    t = np.arange(len(low_f)) / fps
    p = (((t - first) / (4 * period)) % 1.0 * 32).astype(int)
    for name, env in (("kick", low_f), ("clap", clap_f), ("all", full_f)):
        prof = np.bincount(p, weights=env, minlength=32) / np.maximum(1, np.bincount(p, minlength=32))
        prof = prof / prof.max()
        print(f"  {name:5s} " + "".join(" .:-=+*#%@"[min(9, int(v * 9.99))] for v in prof))
    print("        " + "".join("|" if i % 8 == 0 else " " for i in range(32)))

    os.makedirs(OUT, exist_ok=True)
    m4a = os.path.join(OUT, NAME + ".m4a")
    subprocess.run(["afconvert", "-f", "m4af", "-d", "aac@44100", "-b", str(BITRATE), wav, m4a], check=True)
    # the artist and title (shown in the game: on the LED wall, a "now playing" card; user 2026-12-10: "to try and
    # get traffic to smaller artists"), from the file's own tags; its cover at 256 px
    tg, cover = tags(SONG)
    cover_name = None
    if cover:
        raw = os.path.join(TMP, "cover_raw")
        with open(raw, "wb") as f:
            f.write(cover)
        cover_name = NAME + "_cover.jpg"
        subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "82", "-Z", "256", raw, "--out",
                        os.path.join(OUT, cover_name)], check=True, capture_output=True)
    print("tags:", {k: tg.get(k) for k in ("TPE1", "TIT2", "TALB", "TYER", "TCON")}, "cover:", cover_name)
    meta = {
        "artist": tg.get("TPE1", ""), "title": tg.get("TIT2", ""), "cover": cover_name, "link": LINK,
        "file": NAME + ".m4a", "duration": round(dur, 3), "bpm": round(bpm, 4), "first_beat": round(float(phase + late), 4),
        "first_downbeat": round(float(first + late), 4), "beats_per_bar": 4,
        "bars": [[round(float(v), 2) for v in b] for b in bars],     # per bar from the first downbeat: loud, kick, top
    }
    with open(os.path.join(OUT, NAME + ".json"), "w") as f:
        json.dump(meta, f, separators=(",", ":"))
    print("wrote", m4a, os.path.getsize(m4a) // 1024, "KB and", NAME + ".json")
    # a print of the bars, 16 to a row: kick as digits 0-9 (the breakdowns show as runs of low ones)
    for r in range(0, len(bars), 16):
        print(f"  bar {r:3d} @ {first + r * 4 * period:6.1f} s  " + "".join(str(min(9, int(b[1] * 10))) for b in bars[r:r + 16]))


main()
sys.exit(0)
