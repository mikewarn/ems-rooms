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
# the songs, by name (public/assets/audio/rave/<name>.*): their source files in source/rave/ (the user's, not in the
# repo); link: where the "now playing" card's LISTEN goes (the artist's page, the track on a streaming service; the
# user's choice), None: no link, the card only names it; bpm: the tempo's prior (the autocorrelation's peak is looked
# for near it). Work It's link: the track on Spotify (user 2026-12-10), without the share link's `si` (an id tied to
# whoever shared it). The Thriller remix (user 2026-12-10: "create a dance routine and light animation specifically
# for this remix of thriller"): their MP3, no link yet
SONGS = {
    "work_it": {"src": "Enzo - Work It (SPOTISAVER).mp3", "link": "https://open.spotify.com/track/1JQGJyG11ZcFkJAweA085f",
                "bpm": 124},
    # (its MP3 has no tags: the artist and title by hand; the remixer named in the title, user's file name)
    "thriller": {"src": "Thriller (James Egbert Remix).mp3", "link": None, "bpm": 124,
                 "artist": "Michael Jackson", "title": "Thriller (James Egbert Remix)",
                 # its parts, by bar from the first downbeat (0.123 s; a bar 1.875 s), read off the audio 2026-12-10
                 # (loudness, sub-bass, kick, the vocal band's level and how tonal it is, the stereo width, bar-to-bar
                 # novelty and which earlier bar each is most like): [first bar, rave.js's kind, the part's name]
                 # (src/routine.js dances to the names, rave.js lights them)
                 "sections": [
                     [0, "intro", "rise"],          # atmosphere and a kick, no bass
                     [8, "groove", "creep"],        # the bass in
                     [16, "build", "hush"],         # the kick out, then the bass (bar 18 has none), near silence at 19
                     [20, "drop", "hit"],           # the drop lands (the biggest change in the song): 2 bars of hits
                     [22, "drop", "claw"],          # the full beat, 8-bar phrases from here (the sub-bass at its most)
                     [30, "drop", "shake"],
                     [38, "groove", "verse"],       # tonal (the vocal band peaky), the sub a little down
                     [46, "groove", "verse2"],
                     [54, "drop", "chorus"],        # the vocal band at its loudest, centred
                     [62, "groove", "interlude"],   # wide, no centre: like bars 8-15, the kick strong
                     [70, "groove", "verse"],
                     [78, "groove", "verse2"],
                     [86, "drop", "chorus"],
                     [94, "breakdown", "bridge"],   # level, no kick, narrowing to mono
                     [102, "build", "climb"],       # the sub falling from 107, a noise riser at 108
                     [110, "drop", "finale"],       # the vocal hook on every 4th bar (110, 114, 118, 122)
                     [126, "drop", "claw"],         # the first drop again
                     [134, "drop", "shake"],
                     [142, "outro", "outro"],       # kick and bass, like bars 8-15; the sub fading from 150
                 ]},
}
# every song as loud as Work It (the loudest tenth of its 50 ms windows' RMS, dBFS; it's played at rave.js's SONG_GAIN)
REF_DB = -6.0               # (Work It's, measured 2026-12-10)
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
NAME = SONG = LINK = None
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


def tempo(env, prior=124):
    """the beat period in frames from the envelope's autocorrelation, 80-180 BPM, a mild preference for the prior"""
    e = env - env.mean()
    ac = np.correlate(e, e, "full")[len(e) - 1:]
    fps = SR / HOP
    best, score = None, -1e9
    for bpm in np.arange(80, 180, 0.1):
        lag = fps * 60 / bpm
        i = int(lag)
        v = ac[i] + (ac[i + 1] - ac[i]) * (lag - i)
        v *= np.exp(-0.5 * (np.log2(bpm / prior) / 0.6) ** 2)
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
    bpm0 = tempo(full_f, SONGS[NAME]["bpm"])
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
    claps = alt[0][0] >= 0.1            # (the Thriller remix has no clap on 2 and 4: the comb's phase stands)
    if not claps:
        off = 0.0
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
    if not claps:
        # no claps to narrow it to two: of all four, the one the song's changes land on (the novelty between the 4
        # beats either side of each beat, in its bands' loudness, its peaks only; the 20 biggest per offset; 2026-12-10,
        # the Thriller remix: 89 against 41, 40 and 27)
        bandsE = np.stack([np.log(np.array([at(e, t, t + period) for t in beats]) + 1e-9) for e in (low_e, high_e, rms)], 1)
        nov = np.zeros(len(beats))
        for k in range(4, len(beats) - 4):
            nov[k] = np.linalg.norm(bandsE[k:k + 4].mean(0) - bandsE[k - 4:k].mean(0))
        npk = np.array([nov[k] if nov[k] >= nov[max(0, k - 2):k + 3].max() else 0.0 for k in range(len(beats))])
        score = [np.sort(npk[o::4])[-20:].sum() for o in range(4)]
        down = int(np.argmax(score))
        print("downbeat: beat %d mod 4 (no claps; novelty %s)" % (down, ", ".join("%.1f" % v for v in score)))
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

    # where it ends: the last 50 ms over -50 dBFS, and half a second (the Thriller remix ends with 12 s of silence: a
    # playlist would sit in it); cut there
    w50 = int(0.05 * SR)
    lv = 20 * np.log10(np.sqrt(np.array([np.mean(x[i:i + w50] ** 2) for i in range(0, len(x) - w50, w50)])) + 1e-9)
    loud_idx = np.nonzero(lv > -50)[0]
    end = min(dur, (loud_idx[-1] + 1) * 0.05 + 0.5) if len(loud_idx) else dur
    end = end if end < dur - 2 else dur
    loud_db = float(np.mean(np.sort(lv)[-max(1, len(lv) // 10):]))
    gain = 1.0 if REF_DB is None else float(10 ** ((REF_DB - loud_db) / 20))
    print(f"ends {end:.2f} s (of {dur:.2f}), loudness {loud_db:.1f} dBFS (its loudest tenth), gain {gain:.3f}")
    if end < dur - 2:                   # (only a real silence: Work It's last 0.26 s are quiet too)
        import wave
        cut = os.path.join(TMP, NAME + "_cut.wav")
        with wave.open(wav, "rb") as r, wave.open(cut, "wb") as w:
            w.setparams(r.getparams())
            w.writeframes(r.readframes(int(end * SR)))
        wav = cut
        dur = end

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
        "artist": SONGS[NAME].get("artist") or tg.get("TPE1", ""), "title": SONGS[NAME].get("title") or tg.get("TIT2", ""),
        "cover": cover_name, "link": LINK, "gain": round(gain, 3),
        "file": NAME + ".m4a", "duration": round(dur, 3), "bpm": round(bpm, 4), "first_beat": round(float(phase + late), 4),
        "first_downbeat": round(float(first + late), 4), "beats_per_bar": 4,
        "bars": [[round(float(v), 2) for v in b] for b in bars],     # per bar from the first downbeat: loud, kick, top
    }
    if SONGS[NAME].get("sections"):
        meta["sections"] = SONGS[NAME]["sections"]
    with open(os.path.join(OUT, NAME + ".json"), "w") as f:
        json.dump(meta, f, separators=(",", ":"))
    print("wrote", m4a, os.path.getsize(m4a) // 1024, "KB and", NAME + ".json")
    # a print of the bars, 16 to a row: kick as digits 0-9 (the breakdowns show as runs of low ones)
    for r in range(0, len(bars), 16):
        print(f"  bar {r:3d} @ {first + r * 4 * period:6.1f} s  " + "".join(str(min(9, int(b[1] * 10))) for b in bars[r:r + 16]))


for NAME in [a for a in ARGS if not a.startswith("-")] or list(SONGS):
    SONG = os.path.join(ROOT, "source", "rave", SONGS[NAME]["src"])
    LINK = SONGS[NAME]["link"]
    print(f"---- {NAME}: {SONGS[NAME]['src']}")
    main()
sys.exit(0)
