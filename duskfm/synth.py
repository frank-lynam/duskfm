"""The instruments: every sound built from oscillators and noise, one note at a time (mono numpy arrays).

Each is shaped the way the real thing is: the felt piano and the guitars are Karplus-Strong strings (a burst of
noise round a loop, so every note starts bright and noisy and settles warm, and no two are alike; the way of the
guitar riff the household liked), the bass a plucked string summed from its partials, synths that start bright
and settle with an analogue circuit's uneven warmth, a choir of three, and drums from the partials a head, a wood
block or a cymbal rings with. Highs always fade first; nothing high or sharp lingers. No samples anywhere.
"""
from __future__ import annotations

from functools import lru_cache

import numpy as np
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

from .compose import midi_hz

SR = 44100


def t_axis(seconds: float) -> np.ndarray:
    return np.arange(max(1, int(seconds * SR))) / SR


def adsr(n: int, a: float, d: float, s: float, r: float, hold: int) -> np.ndarray:
    """Attack, decay, sustain level, release (seconds); the note is held for `hold` samples, then released."""
    env = np.zeros(n)
    A, D, R = max(1, int(a * SR)), max(1, int(d * SR)), max(1, int(r * SR))
    hold = max(1, min(hold, n))
    seg = np.concatenate([np.linspace(0, 1, A, endpoint=False), 1 - (1 - s) * (1 - np.exp(-5 * np.arange(D) / D))])
    k = min(hold, len(seg))
    env[:k] = seg[:k]
    if hold > len(seg):
        env[len(seg):hold] = s
    level = env[hold - 1]
    tail = min(R, n - hold)
    if tail > 0:
        env[hold:hold + tail] = level * np.exp(-5 * np.arange(tail) / R)
    return env


TABLE = 2048


@lru_cache(maxsize=64)
def saw_table(harmonics: int) -> np.ndarray:
    """One cycle of a saw built from `harmonics` harmonics: band-limited, so no aliasing whistle."""
    x = np.arange(TABLE) / TABLE
    return sum(np.sin(2 * np.pi * k * x) / k for k in range(1, harmonics + 1)) * 0.55


def saw(freq: float, t: np.ndarray, phase: float = 0.0) -> np.ndarray:
    """A saw with harmonics up to ~9 kHz, read from a cached one-cycle table (cheap, however long the note)."""
    table = saw_table(max(1, min(40, int(9000 / freq))))
    pos = ((freq * t + phase / (2 * np.pi)) % 1.0) * TABLE
    i = pos.astype(int)
    frac = pos - i
    return table[i] * (1 - frac) + table[(i + 1) % TABLE] * frac


def lowpass(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    cutoff = min(cutoff, SR * 0.45)
    return sosfilt(butter(order, cutoff, "low", fs=SR, output="sos"), x)


def highpass(x: np.ndarray, cutoff: float, order: int = 2) -> np.ndarray:
    return sosfilt(butter(order, cutoff, "high", fs=SR, output="sos"), x)


def bandpass(x: np.ndarray, lo: float, hi: float, order: int = 2) -> np.ndarray:
    return sosfilt(butter(order, [lo, min(hi, SR * 0.45)], "band", fs=SR, output="sos"), x)


RNG = np.random.default_rng()


def warmth(x: np.ndarray, drive: float = 1.4, lean: float = 0.12) -> np.ndarray:
    """Uneven soft saturation, the way a valve or an analogue circuit rounds a sound: it adds even harmonics (an
    octave, an octave and a fifth), which thicken without brightening. Gentle: never a hard edge."""
    peak = float(np.abs(x).max()) + 1e-9
    return (np.tanh(drive * (x / peak + lean)) - np.tanh(drive * lean)) / drive * peak / (1 - np.tanh(drive * lean) ** 2)


def settle(x: np.ndarray, t: np.ndarray, bright: float, dark: float, rate: float) -> np.ndarray:
    """The note starts open and its top fades first, as a struck or plucked thing does: a lively start that
    settles warm (a fade between two fixed tones, not a sweep)."""
    k = np.exp(-t * rate)
    return lowpass(x, bright) * k + lowpass(x, dark) * (1 - k)


def modes(t: np.ndarray, f: float, ratios, amps, rates) -> np.ndarray:
    """A drum head, a wood block, a metal disc: a handful of partials at the object's own (not harmonic) ratios,
    each dying at its own rate. This is what makes a struck thing sound like a thing."""
    return sum(a * np.sin(2 * np.pi * f * q * t) * np.exp(-t * r) for q, a, r in zip(ratios, amps, rates))


def seed_noise(seed: int):
    global RNG
    RNG = np.random.default_rng(seed)


def noise(n: int) -> np.ndarray:
    return RNG.standard_normal(n)


# --- tonal instruments: (freq, seconds held, velocity) -> samples, tail included


PAD, POLY, ARP, LEAD, OOH, SHAKER, ORGAN = 0.68, 0.43, 0.48, 0.53, 0.252, 1.43, 0.324  # levels (matched to the voices before them)
FELT_LEVEL, GTR_LEVEL, EGTR_LEVEL = 1.53, 0.83, 0.75   # the strings' mids are fuller: a touch under the voices they replaced
RING = 4.5                                   # the longest a string's partial is computed for


def strings(f: float, partials: int, amp, decay, after: float, detunes, rng, n: int, B: float = 0.0,
            bloom: float = 0.0) -> np.ndarray:
    """A struck or plucked string, summed from its partials: each a little sharp (stiffness), each on several
    strings a cent or so apart (the slow beating that makes a piano warm), each fading at its own rate, in two
    stages (a quick prompt sound, then a long quiet aftersound). Each partial is only computed while audible.
    bloom (seconds per octave of harmonic): the higher harmonics come in a little after the low ones, as a soft
    hammer or a fingertip gives before the string speaks, so a note opens instead of clicking."""
    out = np.zeros(n, dtype=np.float32)
    t_all = np.arange(n, dtype=np.float32) / SR
    for k in range(1, partials + 1):
        fk = k * f * np.sqrt(1 + B * k * k)
        if fk > 9000:
            break
        a, r = amp(k, fk), decay(k, fk)
        if a < 1e-4:
            continue
        m = min(n, int(SR * min(RING, 9.0 / (r * after))))          # until it's ~80 dB down
        t = t_all[:m]
        env = (1 - after) * np.exp(-t * r) + after * np.exp(-t * r * after)
        if bloom > 0 and k > 1:
            env = env * (1 - np.exp(-t / (bloom * np.log2(k))))
        tone = np.zeros(m, dtype=np.float32)
        phase = rng.uniform(0, 2 * np.pi)                # one hammer strikes all its strings at once: in step
        for c in detunes:
            tone += np.sin(2 * np.pi * fk * 2 ** (c / 1200) * t + phase, dtype=np.float32)
        out[:m] += a * env * tone / len(detunes)
    return out


def ks_string(f: float, seconds: float, burst: np.ndarray, loss: float, lean: float = 0.5) -> np.ndarray:
    """Karplus-Strong: a burst of noise one period long, sent round a loop one period long, each pass averaged
    with its neighbour and a little quieter. The averaging takes the highs away first, a little more each pass,
    so a pluck starts bright and noisy and settles into a warm tone, every one different (the noise is). Run a
    period at a time (each pass depends only on the last), then re-pitched exactly (the loop's length is a whole
    number of samples, and the averaging adds `lean` of one)."""
    p = max(2, int(SR / f - lean))
    total = int(seconds * SR)
    passes = total // p + 2
    y = np.zeros(passes * p + 1)
    y[1:p + 1] = burst[:p] if len(burst) >= p else np.resize(burst, p)
    for k in range(1, passes):
        prev = y[(k - 1) * p + 1:k * p + 1]
        before = y[(k - 1) * p:k * p]
        y[k * p + 1:(k + 1) * p + 1] = loss * ((1 - lean) * prev + lean * before)
    y = y[1:]
    return np.interp(np.arange(total) * (f / (SR / (p + lean))), np.arange(len(y)), y)


def felt(f: float, dur: float, vel: float) -> np.ndarray:
    """A felt piano, the soft muted upright of lo-fi: two or three strings to a note (by register), a hair apart,
    each a Karplus-Strong string set going by the felt hammer (a burst of noise, softened the softer the key is
    played, so a quiet note is darker), sustaining as a piano's do, a low knock of the hammer, the case's wood,
    and half-pedalled: when the key comes up the note fades over a second, so chords ring into each other."""
    m = 69 + 12 * np.log2(f / 440)
    seconds = dur + 1.6
    count = 1 if m < 34 else 2 if m < 46 else 3
    t60 = float(np.clip(5.0 * (262 / f) ** 0.5, 1.6, 9.0))              # how long the fundamental rings
    loss = 10 ** (-3 / (t60 * f))
    hammer = 700 + 2600 * vel                                           # felt: the softer, the darker
    tone = np.zeros(int(seconds * SR))
    for c in (0.0, 0.35, -0.25)[:count]:                                # a tuner's unisons
        p = int(SR / f) + 2
        burst = lowpass(noise(p), hammer, order=2)
        tone += ks_string(f * 2 ** (c / 1200), seconds, burst / (np.abs(burst).max() + 1e-9), loss)
    knock = lowpass(noise(int(0.03 * SR)), 300) * np.exp(-np.arange(int(0.03 * SR)) / SR * 120) * 0.05
    tone[: len(knock)] += knock
    tone = tone + 0.35 * bandpass(tone, 95, 150, order=1) + 0.25 * bandpass(tone, 190, 280, order=1)   # the case's wood
    hold = min(int(dur * SR), len(tone))
    tone[hold:] *= np.exp(-np.arange(len(tone) - hold) / SR * 5)
    rise = np.minimum(np.arange(len(tone)) / (0.003 * SR), 1)
    return tone * rise / count * vel * FELT_LEVEL


ORGAN_STOPS = ((0.5, 0.3), (1, 1.0), (2, 0.55), (3, 0.28), (4, 0.22), (6, 0.08), (8, 0.05))   # (harmonic, level): 16' to 1'


def smooth_noise(n: int, rate: float) -> np.ndarray:
    """Random drift, about `rate` changes a second, unit size: a living thing's small unsteadiness."""
    k = max(2, int(n / SR * rate) + 2)
    return np.interp(np.arange(n), np.linspace(0, n, k), noise(k))


def organ(f: float, dur: float, vel: float) -> np.ndarray:
    """A warm organ, pipes and tonewheels rather than test tones: a sub-octave and the stops an organist pulls
    (octave, fifth, the twelfth and fifteenth, a little of the higher ones), each speaking a few milliseconds
    after the last as pipes do, a soft breath of air as the note speaks and a faint wind under it while it's held,
    through a valve preamp's uneven warmth. Each note's stops sit a little differently. Steady: no tremulant,
    no rotating speaker."""
    t = t_axis(dur + 0.4)
    n, hold = len(t), int(dur * SR)
    tone = np.zeros(n)
    jitter = noise(len(ORGAN_STOPS))
    for i, (h, level) in enumerate(ORGAN_STOPS):
        if f * h > 5000:
            continue
        speak = 0.004 * i + 0.015 + 0.01 * h ** 0.5                       # higher pipes speak a touch later and slower
        env = np.clip((t - 0.003 * i) / speak, 0, 1) ** 1.5
        tone += level * (1 + 0.08 * jitter[i]) * np.sin(2 * np.pi * f * h * t + i) * env
    air = bandpass(noise(n), 1.5 * f, 6 * f) * (0.05 * np.exp(-t * 25) + 0.012)   # the chiff, then the wind
    tone = warmth(lowpass(tone, 3200) + air, 1.3, 0.12)
    return tone * adsr(n, 0.02, 0.2, 0.9, 0.18, hold) * vel * ORGAN


def pad(f: float, dur: float, vel: float) -> np.ndarray:
    """A warm pad: a soft saw, a quieter one an octave up and a sine an octave down (exact octaves, so nothing
    beats), barely drifting (0.1%, slowly), slow in and slow out, rounded by a valve-like warmth, and dark."""
    t = t_axis(dur + 2.0)
    drift = 1 + 0.001 * np.sin(2 * np.pi * 0.13 * t)
    phase = np.cumsum(f * drift) / SR
    tone = (saw(1.0, phase) * 0.6 + saw(1.0, 2 * phase) * 0.16 + 0.45 * np.sin(np.pi * 2 * phase * 0.5)
            + 0.2 * np.sin(2 * np.pi * phase))
    tone = warmth(lowpass(tone, 850 + 1.8 * f, order=2), 1.2, 0.1)
    return tone * adsr(len(t), 0.9, 1.0, 0.8, 1.6, int(dur * SR)) * vel * PAD


def poly(f: float, dur: float, vel: float) -> np.ndarray:
    """The 80s polysynth: two saws a hair apart (0.15%) and a sub, open at the start and settling darker over a
    quarter second (no "pew": it moves by a third), through an analogue circuit's warmth."""
    t = t_axis(dur + 0.9)
    tone = (saw(f, t) + saw(f * 1.0015, t, 1.0)) * 0.5 + 0.3 * np.sin(np.pi * f * t)
    tone = warmth(settle(tone, t, 2400 + 2 * f, 1500 + 2 * f, 4), 1.3, 0.12)
    return tone * adsr(len(t), 0.02, 0.4, 0.75, 0.6, int(dur * SR)) * vel * POLY


def arp(f: float, dur: float, vel: float) -> np.ndarray:
    """A synth pluck: a saw and a hollow square, bright for an instant and settling round (a plucked string's way,
    not a filter sweep), warmed."""
    t = t_axis(dur + 0.3)
    square = saw(f, t) - saw(f, t, np.pi)                              # odd harmonics: hollow, woody
    tone = settle(saw(f, t) * 0.7 + square * 0.45, t, 3000 + f, 1100 + f, 12) + 0.2 * np.sin(2 * np.pi * f * t)
    return warmth(tone, 1.3, 0.12) * adsr(len(t), 0.02, 0.22, 0.35, 0.25, int(dur * SR)) * vel * ARP


def lead(f: float, dur: float, vel: float) -> np.ndarray:
    """A soft synth lead: a saw and a sine, rounded by an uneven warmth (even harmonics; a square's odd ones read as
    reedy and electric), a breath of air in it, brighter as each note speaks and settling, slow to speak, at a
    steady pitch."""
    t = t_axis(dur + 0.6)
    phase = f * t                                                      # a steady pitch: no vibrato (it read as pitchy)
    tone = settle(saw(1.0, phase) * 0.75, t, 2400 + f, 1100 + f, 4) + 0.45 * np.sin(2 * np.pi * phase)
    breath = bandpass(noise(len(t)), 1.5 * f, 4 * f) * 0.05            # air through it, following the note
    env = adsr(len(t), 0.07, 0.3, 0.8, 0.4, int(dur * SR))
    return (warmth(tone, 1.5, 0.18) + breath) * env * vel * LEAD


@lru_cache(maxsize=48)
def ebass_ring(f: float, v: float) -> np.ndarray:
    """A bass string plucked by a finger and heard through a pickup: its harmonics shaped by where the finger
    plucks (near the neck: round) and where the pickup sits (the hollow, woody middle an electric bass has), the
    top rolled off by the finger's softness, the high ones fading first."""
    m = 69 + 12 * np.log2(f / 440)
    rng = np.random.default_rng(int(round(m * 8)) * 17 + int(v * 8))
    n = int(2.6 * SR)
    soft = 500 + 700 * v
    def amp(k, fk):
        pluck = abs(np.sin(np.pi * k * 0.23))                            # the finger, a quarter of the way along
        pickup = 0.35 + 0.65 * abs(np.sin(np.pi * k * 0.16))             # the pickup, near the bridge
        return pluck * pickup / k ** 0.8 / np.sqrt(1 + (fk / soft) ** 3)
    def decay(k, fk):
        return 0.9 * (1 + (fk / 350) ** 1.3)
    tone = strings(f, 24, amp, decay, 0.3, [0.0, 0.4], rng, n, 0.00004)
    finger = sosfilt(butter(2, [50, 500], "band", fs=SR, output="sos"), rng.standard_normal(int(0.03 * SR)))
    tone[: len(finger)] += (finger * np.exp(-np.arange(len(finger)) / SR * 120) * 0.05).astype(np.float32)
    tone = np.tanh(tone * 1.6 / max(1e-9, float(np.abs(tone).max())))   # the amp, warm and a little round
    rise = np.minimum(np.arange(n) / (0.008 * SR), 1).astype(np.float32)
    return tone * rise / max(1e-9, float(np.sqrt((tone[: SR // 2] ** 2).mean())))


def ebass(f: float, dur: float, vel: float) -> np.ndarray:
    """A fingered electric bass; the note is cached per pitch and loudness, and the player's hand mutes it at
    the end of its length."""
    v = min(1.0, max(0.125, round(vel * 8) / 8))
    ring = ebass_ring(round(f, 3), v)
    n = min(len(ring), int((dur + 0.2) * SR))
    hold = min(int(dur * SR), n)
    out = ring[:n] * (vel / v * 0.2)
    out[hold:] *= np.exp(-np.arange(n - hold) / SR * 30)
    return out.astype(np.float64)


def bass(f: float, dur: float, vel: float, style: float = 0.0) -> np.ndarray:
    """The bass: the fingered electric bass (ebass), blending toward a saw synth bass at the synthwave end, filtered
    to a fixed warm tone (no sweep on every note)."""
    tone = ebass(f, dur, vel)
    if style > 0.6:
        t = t_axis(dur + 0.2)[: len(tone)]
        firm = settle(saw(f, t), t, 1500, 650, 7) * 1.3 + 0.6 * np.sin(2 * np.pi * f * t)
        firm = warmth(firm, 1.4, 0.15) * 1.1 * adsr(len(t), 0.008, 0.3, 0.85, 0.1, int(dur * SR)) * vel * 0.6
        k = min(1.0, (style - 0.6) * 2.5)
        tone = tone * (1 - k) + firm * k
    return tone


def guitar(f: float, dur: float, vel: float, nylon: bool = True) -> np.ndarray:
    """A guitar string, the way the riff the household liked was made: plain Karplus-Strong, a burst of raw noise
    round the loop (bright and noisy for an instant, then warm, every pluck different), left to ring and
    overlap, a fingertip stopping it gently when the note ends. Nylon in its wooden box; the electric through a
    valve amp just past clean."""
    seconds = dur + 1.0
    burst = noise(int(SR / f) + 2)
    if not nylon:                                                       # a soft, round pick: a bright one was "offensive"
        burst = lowpass(burst, 1300 + 2000 * vel, order=2)
    elif vel < 0.6:                                                     # a soft touch is a little darker
        burst = lowpass(burst, 2500 + 12000 * vel, order=1)
    tone = ks_string(f, seconds, burst / (np.abs(burst).max() + 1e-9), 0.997 if nylon else 0.998)
    if nylon:
        tone = tone + 0.3 * bandpass(tone, 90, 140, order=1) + 0.2 * bandpass(tone, 180, 270, order=1)
    else:
        peak = float(np.abs(tone).max()) + 1e-9
        tone = (np.tanh(1.4 * (tone / peak + 0.15)) - np.tanh(0.21)) * peak    # lopsided, so even harmonics; gently
        tone = lowpass(tone, 3800)                                      # the speaker's top, dark
    hold = min(int(dur * SR), len(tone))
    tone[hold:] *= np.exp(-np.arange(len(tone) - hold) / SR * 8)
    return tone * vel * (GTR_LEVEL if nylon else EGTR_LEVEL)


VOWELS = {"oo": (330, 820, 2350, 3300), "ah": (700, 1150, 2500, 3400)}   # formant centres, Hz: a mouth's resonances


@lru_cache(maxsize=64)
def glottal_table(harmonics: int) -> np.ndarray:
    """One cycle of a voice's source: the vocal folds open smoothly and snap shut (a Rosenberg pulse, the flow's
    slope), band-limited to `harmonics`. Its harmonics fall away as a throat's do, unlike a buzzy saw."""
    th = np.arange(TABLE) / TABLE
    flow = np.where(th < 0.4, 0.5 * (1 - np.cos(np.pi * th / 0.4)), np.where(th < 0.6, np.cos(np.pi * (th - 0.4) / 0.4), 0.0))
    d = np.gradient(flow)
    spec = np.fft.rfft(d)
    spec[harmonics + 1:] = 0
    tab = np.fft.irfft(spec, TABLE)
    return tab / np.abs(tab).max()


def resonate(x: np.ndarray, fc: float, bw: float) -> np.ndarray:
    """One formant: a two-pole resonance (a vocal tract's), unity gain at its centre."""
    r = np.exp(-np.pi * bw / SR)
    a = [1.0, -2 * r * np.cos(2 * np.pi * fc / SR), r * r]
    return lfilter([1 - r], a, x)


def ooh(f: float, dur: float, vel: float, vowel: str = "oo") -> np.ndarray:
    """A soft choir 'ooh' of three people. Each voice is a glottal pulse train, never quite steady (the tiny
    random unevenness of pitch and loudness every real voice has: far too small and fast to be a wobble), with
    breath riding on each pulse, shaped by a vocal tract (four resonances in a row, as a throat and mouth are)
    of its own size. They sing in unison (their own unevenness keeps them three people), come in a moment apart,
    and swell slowly."""
    t = t_axis(dur + 1.2)
    n, hold = len(t), int(dur * SR)
    out = np.zeros(n)
    for cents, size, late, w in ((0, 0.97, 0.0, 0.9), (0, 1.0, 0.04, 1.0), (0, 1.04, 0.09, 0.85)):   # in unison: tuned apart, they beat
        f0 = f * 2 ** (cents / 1200) * (1 + 0.003 * smooth_noise(n, f))        # jitter: cycle to cycle, as a voice's is
        phase = np.cumsum(f0) / SR
        tab = glottal_table(max(1, min(60, int(8000 / f))))
        pos = (phase % 1.0) * TABLE
        src = tab[pos.astype(int) % TABLE] * (1 + 0.05 * smooth_noise(n, f))   # shimmer, cycle to cycle too
        open_ = (phase % 1.0) < 0.6
        src = src + bandpass(noise(n), 400, 5000) * open_ * 0.18                # breath, on each opening
        voice = src
        for fc, bw in zip(VOWELS[vowel], (80, 100, 140, 200)):
            voice = resonate(voice, fc * size, bw)
        env = np.clip((t - late) / 0.6, 0, 1)
        out += w * voice / (np.sqrt((voice[n // 4:n // 2] ** 2).mean()) + 1e-12) * env
    return out * adsr(n, 0.3, 0.6, 0.85, 1.0, hold) * vel * OOH


# --- drums: (velocity, style) -> samples

def kick(vel: float, style: float) -> np.ndarray:
    """A soft punch: about an octave of pitch drop, over in ~15 ms, onto a 50 Hz thump, with the drum's own shell
    overtones (a head's ratios, gone in a tenth of a second) and a felt beater's dull knock. Rounded by an uneven
    saturation, which lets small speakers suggest the low end."""
    t = t_axis(0.5)
    f = 50 + (45 + style * 25) * np.exp(-t * 70)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * (8 - style * 2.5))
    shell = modes(t, 55, (1.59, 2.14, 2.65), (0.22, 0.14, 0.08), (28, 36, 45))
    click = lowpass(highpass(noise(len(t)), 1000), 3000) * np.exp(-t * 300) * (0.04 + style * 0.08)
    x = (body + shell + click) * (1.6 + style)
    return (np.tanh(x + 0.15) - np.tanh(0.15)) * vel * 0.85


def snare(vel: float, style: float) -> np.ndarray:
    """A snare: the head rings at its own ratios (a drum's, not a note's), and the wires under it buzz while it
    does, so the rattle follows the drum instead of being a separate hiss."""
    t = t_axis(0.35 if style < 0.7 else 0.8)
    head = modes(t, 185, (1, 1.59, 2.14, 2.30, 2.65), (1, 0.5, 0.35, 0.25, 0.18), (25, 32, 40, 46, 55))
    ring = np.exp(-t * 25)
    wires = bandpass(noise(len(t)), 800, 3500 if style < 0.7 else 2600) * (0.55 * ring + 0.45 * np.exp(-t * (20 if style < 0.7 else 13)))
    hit = (head * 0.55 + wires * 0.6) * np.minimum(t / 0.006, 1)
    if style > 0.7:                                                      # the 80s: a big room, then cut short
        ir = noise(int(0.5 * SR)) * np.exp(-np.arange(int(0.5 * SR)) / SR * 6)
        room = fftconvolve(hit, ir)[: len(hit)] * 0.06
        gate = np.clip(1 - (t - 0.25) / 0.15, 0, 1)
        hit = (hit + room) * gate
    return hit * vel * (0.68 if style < 0.4 else 0.9)


def hat(vel: float, style: float) -> np.ndarray:
    """A closed hat, dulled: two cymbals' clash of unrelated partials (metal's, not a note's) with a hiss, choked
    at once, and kept low (the old one sat at 14 kHz)."""
    t = t_axis(0.09)
    env = np.minimum(t / 0.004, 1) * np.exp(-t * 50)
    metal = modes(t, 1000, (3.15, 3.73, 4.27, 4.91, 5.62), (0.5, 0.4, 0.35, 0.25, 0.2), (55, 60, 65, 70, 80))
    return lowpass(bandpass(noise(len(t)), 2500, 6000) * 0.8 + metal * 0.05, 5000) * env * vel * 0.52


def rim(vel: float, style: float) -> np.ndarray:
    """A cross-stick: the stick's wood knocking the rim, a few woody partials (a bar's ratios) and a breath of
    noise, soft-edged."""
    t = t_axis(0.08)
    wood = modes(t, 520, (1, 2.76, 5.4), (1, 0.4, 0.12), (70, 110, 160))
    return ((wood * 0.5 + bandpass(noise(len(t)), 1000, 3000) * 0.15 * np.exp(-t * 200)) * np.minimum(t / 0.004, 1)
            * vel * 0.45)


def shaker(vel: float, style: float) -> np.ndarray:
    """A shaker: many tiny beads hitting the shell, so a crowd of grains (sparse at the edges, thick in the
    middle of the shake), each with the shell's soft ring, rather than a smooth hiss."""
    t = t_axis(0.11)
    env = np.minimum(t / 0.02, 1) * np.exp(-t * 35)
    grains = np.where(np.abs(noise(len(t))) > 2.0, noise(len(t)), 0.0) * env
    return bandpass(grains, 2500, 6000) * vel * SHAKER


TONAL = {"felt": felt, "organ": organ, "ebass": ebass, "pad": pad, "poly": poly, "arp": arp, "lead": lead, "ooh": ooh, "guitar": guitar, "eguitar": lambda f, d, v: guitar(f, d, v, nylon=False)}
DRUMS = {"kick": kick, "snare": snare, "hat": hat, "rim": rim, "shaker": shaker}


def render(inst: str, note: float, dur: float, vel: float, style: float) -> np.ndarray:
    if inst in DRUMS:
        return DRUMS[inst](vel, style)
    if inst == "bass":
        return bass(midi_hz(note), dur, vel, style)
    return TONAL[inst](midi_hz(note), dur, vel)
