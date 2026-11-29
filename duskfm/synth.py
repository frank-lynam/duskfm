"""The instruments: every sound built from oscillators and noise, one note at a time (mono numpy arrays).

Each is shaped the way the real thing is, and the piano and guitars were measured against real single-note
recordings and rated by ear: strings whose loop filter is set from real ring times (waveguide), struck by a felt
hammer, plucked by a fingernail or a pick, through a soundboard, a guitar's body, or a pickup, valve amp and speaker
cabinet; the bass a plucked string summed from its partials; synths that start bright and settle, and a lead that
wanders; a choir of three; drums from the partials a head, a wood block or a cymbal rings with. Highs fade first;
nothing high or sharp lingers. No samples anywhere: the recordings were only measured.
"""
from __future__ import annotations

from functools import lru_cache

import numpy as np
from scipy.signal import bilinear, butter, fftconvolve, lfilter, sosfilt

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
    WANDER.__init__()                                    # the lead's wandering starts afresh too: a seed replays it


def noise(n: int) -> np.ndarray:
    return RNG.standard_normal(n)


# --- tonal instruments: (freq, seconds held, velocity) -> samples, tail included


PAD, POLY, ARP, LEAD, OOH, SHAKER, ORGAN = 0.68, 0.43, 0.48, 0.354, 0.252, 1.43, 0.324  # levels (matched to the voices before them)
FELT_LEVEL, GTR_LEVEL = 0.708, 0.225   # matched to the voices they replaced
EGTR_CLEAN, EGTR_CRUNCH = 0.239, 0.154  # the electric guitar, matched to the one it replaced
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


def hammer(p: float, tau: float) -> np.ndarray:
    """One period of a string's loop as a felt hammer leaves it: a soft push, 1/(1 + (t/tau)^2), whose harmonics
    fall a steady few dB each (as a real piano's do: 0, -7, -15, -24 dB...), not a burst of noise that strikes them
    all alike."""
    n = int(p) + 2
    t = (np.arange(n) - n / 2) / SR
    out = 1 / (1 + (t / tau) ** 2)
    return out - out.mean()


def felt(f: float, dur: float, vel: float) -> np.ndarray:
    """A felt piano, the household's pick of several rated against real recordings: two or three strings to a
    note (by register), a fraction of a cent apart, each a string tuned to a real piano's ring times, struck by a
    felt hammer (softer strokes and lower notes a softer push, so darker) with a trace of grit in the strike, the
    soundboard's warmth, the hammer's low knock, and a little pedal (the note fades when the key comes up)."""
    m = 69 + 12 * np.log2(f / 440)
    p = SR / f
    tau = 0.00045 * (1.6 - vel) * (262 / f) ** 0.6                     # treble hammers are harder
    t60 = float(np.clip(4.5 * (262 / f) ** 0.6, 1.2, 14))               # lower notes ring longer
    seconds = dur + 2.0
    tone = np.zeros(int(seconds * SR))
    count = 1 if m < 34 else 2 if m < 46 else 3
    for c in (0.0, 0.3, -0.2)[:count]:
        burst = hammer(p, tau) + 0.06 * noise(int(p) + 2)               # the grit: a real hammer isn't perfectly smooth
        s = waveguide(f * 2 ** (c / 1200), seconds, burst, t60, t60 * 0.45, 2500)
        tone[: len(s)] += s
    tone = peaking(peaking(tone, 110, 3, 0.8), 260, 2, 0.9)             # the soundboard
    knock = lowpass(noise(int(0.03 * SR)), 250) * np.exp(-np.arange(int(0.03 * SR)) / SR * 120) * 0.04
    tone[: len(knock)] += knock * np.abs(tone[: int(0.1 * SR)]).max()
    hold = min(int(dur * SR), len(tone))
    tone[hold:] *= np.exp(-np.arange(len(tone) - hold) / SR * 6)        # a little pedal
    tone *= np.minimum(np.arange(len(tone)) / (0.004 * SR), 1)
    return tone / (np.abs(tone[: int(0.3 * SR)]).max() + 1e-9) * vel * FELT_LEVEL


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


def moving_lowpass(x: np.ndarray, cutoff: np.ndarray, res: float, block: int = 128) -> np.ndarray:
    """An analogue synth's resonant low-pass with a moving cutoff, fast: a resonant two-pole and a one-pole in series
    (a four-pole ladder's slope and peak, near enough), driven a little, its settings updated every few
    milliseconds, its state carried."""
    y = np.empty_like(x)
    zi2, zi1 = np.zeros(2), np.zeros(1)
    q = 0.707 + 3.5 * res
    for i in range(0, len(x), block):
        fc = float(np.clip(cutoff[min(len(cutoff) - 1, i + block // 2)], 30, SR * 0.45))
        w = 2 * np.pi * fc / SR
        al, c = np.sin(w) / (2 * q), np.cos(w)
        b = np.array([(1 - c) / 2, 1 - c, (1 - c) / 2]) / (1 + al)
        a = np.array([1, -2 * c / (1 + al), (1 - al) / (1 + al)])
        seg, zi2 = lfilter(b, a, np.tanh(x[i:i + block]), zi=zi2)
        g = 1 - np.exp(-w)
        y[i:i + block], zi1 = lfilter([g], [1, g - 1], seg, zi=zi1)
    return y


class Wander:
    """The lead's settings, drifting a little with every note (a bounded random walk, from the session's seeded
    noise, so a seed replays it): where it sits between twin saws and a fat pulse, how far apart the twins are, how
    far its filter opens, how much it rings and how hard it's driven. It never sits still, and never jumps."""
    RANGES = {"pulse": (0.0, 1.0), "spread": (3.0, 7.0), "open": (1400.0, 3000.0), "res": (0.25, 0.45), "drive": (0.6, 1.2)}

    def __init__(self):
        self.at = {k: (lo + hi) / 2 for k, (lo, hi) in self.RANGES.items()}

    def step(self) -> dict:
        step = noise(len(self.RANGES))
        for (k, (lo, hi)), d in zip(self.RANGES.items(), step):
            v = self.at[k] + d * 0.06 * (hi - lo)
            self.at[k] = lo + abs((v - lo) % (2 * (hi - lo)) - (hi - lo)) if not lo <= v <= hi else v   # bounce off the ends
        return dict(self.at)


WANDER = Wander()


def lead(f: float, dur: float, vel: float) -> np.ndarray:
    """The synth lead: not trying to be a real instrument. Two of the household's favourites, and everything
    between: twin saws a few cents apart (a slow shimmer) and a fat pulse with a sub-octave, through a resonant
    filter that opens as each note starts and settles, driven a little, the oscillators drifting slightly as
    analogue ones do. Where it sits among all that wanders, note by note."""
    w = WANDER.step()
    t = t_axis(dur + 0.5)
    pitch = f * (1 + 0.0006 * smooth_noise(len(t), 3))
    phase = np.cumsum(pitch) / SR
    twins = 0.6 * saw(1.0, phase) + 0.6 * saw(1.0, np.cumsum(pitch * 2 ** (w["spread"] / 1200)) / SR + 0.37)
    fat = saw(1.0, phase) - saw(1.0, phase, np.pi * 0.9) + 0.35 * np.sign(np.sin(np.pi * phase))
    osc = twins * (1 - w["pulse"]) + fat * w["pulse"]
    env = np.minimum(t / 0.01, 1) * (0.37 + 0.63 * np.exp(-np.maximum(t - 0.01, 0) / 0.37))
    y = moving_lowpass(osc * w["drive"], f * 2.0 + w["open"] * env * (0.6 + 0.6 * vel), w["res"])
    amp = np.minimum(t / 0.012, 1)
    hold = int(dur * SR)
    amp[hold:] *= np.exp(-(t[hold:] - t[hold]) / 0.15)
    y = np.tanh(y * amp * 1.5)
    return y / (np.abs(y[: int(0.3 * SR)]).max() + 1e-9) * vel * LEAD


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


NYLON_BODY = {80: 4, 100: 8, 125: 8, 160: 8, 200: 8, 250: 8, 315: 8, 400: 8, 500: 8, 630: -1, 800: -6, 1000: -6,
              1250: -7, 1600: -4, 2000: -7, 2500: -8, 3150: -8, 4000: -8, 5000: -8, 6300: -8}   # dB: measured, see guitar()


@lru_cache(maxsize=1)
def nylon_body() -> np.ndarray:
    """A classical guitar's body: its colour measured note against note from real plucks (F3, F#4, G#5), smoothed
    and capped at 8 dB, as a filter with a real body's timing."""
    n = 8192
    fr = np.fft.rfftfreq(n, 1 / SR)
    b = np.array(sorted(NYLON_BODY))
    v = np.array([NYLON_BODY[x] for x in b], dtype=float)
    return minimum_phase(np.interp(np.log2(np.maximum(fr, 20)), np.log2(b), v, left=v[0], right=v[-1]), n)


def guitar(f: float, dur: float, vel: float) -> np.ndarray:
    """The nylon guitar, the household's pick of several rated against real classical-guitar plucks: a string
    tuned to their ring times, pulled aside by a fingernail a fifth of the way along (with a trace of grit, and the
    nail's faint click as it leaves), swinging two ways at once that die at different rates (so the note changes as
    it rings), in a wooden box (its air and top, and the body measured from the real plucks), a fingertip stopping
    it gently when the note ends."""
    p = SR / f
    k = np.arange(int(p) + 2) / p
    tri = np.where(k < 0.17, k / 0.17, (1 - k) / 0.83)
    burst = lowpass(tri - tri.mean(), 2600 * (0.7 + 0.6 * vel), order=2) + 0.12 * noise(len(k))
    burst /= np.abs(burst).max() + 1e-9
    seconds = dur + 1.5
    s = 0.6 * waveguide(f, seconds, burst, 4.0, 1.6, 2000) + 0.4 * waveguide(f, seconds, burst, 1.8, 0.72, 2000)
    s = peaking(peaking(peaking(s, 100, 5, 1.5), 210, 3, 1.5), 420, 2, 1.2)
    s = fftconvolve(s, nylon_body())[: len(s)]
    click = highpass(noise(int(0.004 * SR)), 2500) * np.exp(-np.arange(int(0.004 * SR)) / SR * 900) * 0.25
    s[: len(click)] += click * np.abs(s[: int(0.1 * SR)]).max()
    s *= np.minimum(np.arange(len(s)) / (0.007 * SR), 1)
    hold = min(int(dur * SR), len(s))
    s[hold:] *= np.exp(-np.arange(len(s) - hold) / SR * 8)
    return s / (np.abs(s[: int(0.3 * SR)]).max() + 1e-9) * vel * GTR_LEVEL


# --- the electric guitar, built the way one works: a steel string, a magnetic pickup, a valve amp, a speaker cabinet.
# (Rated by the household one stage at a time; the string was what made it fake: a plain Karplus-Strong loop strips a
# steel string to a sine within a quarter second, where a real one rings for seconds with its harmonics.)

def waveguide(f: float, seconds: float, burst: np.ndarray, t60_low: float, t60_high: float, at: float = 3000.0) -> np.ndarray:
    """A string as a loop one period long through a loop filter g(1-a)/(1 - a z^-1), set for this note so its
    fundamental rings `t60_low` seconds (to 60 dB down) and `at` Hz rings `t60_high`: real strings' ring times, not
    Karplus-Strong's averaging. Run a period at a time (the filter's state carried), then re-pitched exactly."""
    g = 10 ** (-3 / (f * t60_low))
    want = 10 ** (-3 / (f * t60_high)) / g
    w = 2 * np.pi * min(at, SR * 0.45) / SR
    lo, hi = 0.0, 0.999
    for _ in range(50):                                                 # the loop filter's pole, by bisection
        a = (lo + hi) / 2
        lo, hi = (a, hi) if (1 - a) / np.sqrt(1 - 2 * a * np.cos(w) + a * a) > want else (lo, a)
    a = (lo + hi) / 2
    w0 = 2 * np.pi * f / SR
    tau = -np.angle(g * (1 - a) / (1 - a * np.exp(-1j * w0))) / w0     # the filter's own delay at the note, in samples
    p = max(2, int(round(SR / f - tau)))
    total = int(seconds * SR)
    passes = total // p + 2
    out = np.empty(passes * p)
    blk, zi = np.resize(burst, p).astype(float), np.zeros(1)
    for k in range(passes):
        out[k * p:(k + 1) * p] = blk
        blk, zi = lfilter([g * (1 - a)], [1.0, -a], blk, zi=zi)
    return np.interp(np.arange(total) * (f / (SR / (p + tau))), np.arange(len(out)), out)


def comb(x: np.ndarray, delay: float) -> np.ndarray:
    """x(t) - x(t - delay): what a pickup hears at one point along a string (a delay of twice that point's distance
    from the bridge, in periods), so harmonics with a node there go quiet."""
    return x - np.interp(np.arange(len(x)) - delay, np.arange(len(x)), x, left=0.0)


def resonant_lowpass(x: np.ndarray, f0: float, q: float) -> np.ndarray:
    """A pickup's coil with the cable's capacitance: a second-order low-pass with a peak at f0."""
    w0 = 2 * np.pi * f0
    b, a = bilinear([w0 * w0], [1, w0 / q, w0 * w0], fs=SR)
    return lfilter(b, a, x)


def peaking(x: np.ndarray, f0: float, gain_db: float, q: float) -> np.ndarray:
    """An EQ bell: an amp's tone stack."""
    A, w = 10 ** (gain_db / 40), 2 * np.pi * f0 / SR
    al = np.sin(w) / (2 * q)
    b = np.array([1 + al * A, -2 * np.cos(w), 1 - al * A]); a = np.array([1 + al / A, -2 * np.cos(w), 1 - al / A])
    return lfilter(b / a[0], a / a[0], x)


def minimum_phase(db: np.ndarray, n: int = 8192) -> np.ndarray:
    """A filter from a magnitude curve (dB, on rfftfreq(n)), with the timing a physical speaker has (minimum phase)."""
    cep = np.fft.irfft(np.log(np.maximum(10 ** (db / 20), 1e-6)), n)
    fold = np.zeros(n)
    fold[0], fold[1:n // 2], fold[n // 2] = cep[0], 2 * cep[1:n // 2], cep[n // 2]
    ir = np.fft.irfft(np.exp(np.fft.rfft(fold)), n)[:2048]
    return ir * np.hanning(4096)[2048:] / np.abs(ir).max()


@lru_cache(maxsize=2)
def cabinet(big: bool) -> np.ndarray:
    """A guitar speaker in its box, close-miked: nothing below ~75 Hz, the box's thump, a presence bump near 2 kHz,
    cone break-up, and a steep fall above ~4-4.5 kHz. A 1x12 (clean), or a 4x12 (crunch) with more body."""
    n = 8192
    f = np.fft.rfftfreq(n, 1 / SR)
    lf = np.log2(np.maximum(f, 1))
    if big:
        db = -12 * np.log2(np.maximum(1, 75 / np.maximum(f, 1)))
        db += 4 * np.exp(-((lf - np.log2(100)) ** 2) / 0.1) + 3 * np.exp(-((lf - np.log2(350)) ** 2) / 0.4)
        db += 5 * np.exp(-((lf - np.log2(2000)) ** 2) / 0.2) + 1.5 * np.sin((lf - np.log2(1000)) * 9) * (f > 1200) * (f < 4000)
        db += -30 * np.log2(np.maximum(1, f / 4000))
    else:
        db = -12 * np.log2(np.maximum(1, 80 / np.maximum(f, 1)))
        db += 3 * np.exp(-((lf - np.log2(115)) ** 2) / 0.1) + 4 * np.exp(-((lf - np.log2(2400)) ** 2) / 0.25)
        db += 1.5 * np.sin((lf - np.log2(1000)) * 9) * (f > 1200) * (f < 4500)
        db += -24 * np.log2(np.maximum(1, f / 4500))
    return minimum_phase(db, n)


def valve(x: np.ndarray, gain: float, bias: float = 0.12) -> np.ndarray:
    """One valve stage at its working level: gain, then lopsided soft clipping (even harmonics), more as it's pushed."""
    return (np.tanh(gain * x + bias) - np.tanh(bias)) / gain ** 0.5


def moving_mean(x: np.ndarray, k: int) -> np.ndarray:
    c = np.concatenate([[0.0], np.cumsum(x)])
    i = np.arange(len(x))
    lo, hi = np.maximum(0, i - k // 2), np.minimum(len(x), i + k // 2 + 1)
    return (c[hi] - c[lo]) / (hi - lo)


def guitar_amp(x: np.ndarray, crunch: bool) -> np.ndarray:
    """The amp: valve preamp stages (with the coupling and roll-off between them), a tone stack, a power amp whose
    supply sags a little under a hard note, the speaker cabinet, and the mic's little room. Clean (one stage, a
    1x12) or crunch (two stages driven hard, a 4x12): the two the household loved."""
    x = x * 0.3
    for g in ((16, 6) if crunch else (1.5,)):
        x = valve(x, g)
        x = highpass(x, 60, order=1)
        x = lowpass(x, 7000, order=1)
    x = peaking(x, 100, 2 if crunch else 1, 0.7)
    x = peaking(x, 650, 2 if crunch else 0, 0.6)
    x = peaking(x, 2800, -1 if crunch else 0, 0.7)
    x = valve(x / (np.sqrt((x ** 2).mean()) + 1e-9) * 0.25, 1.5, 0.05)
    level = moving_mean(np.sqrt(moving_mean(x ** 2, 441)), 2205)
    x = x / (1 + 0.25 * level / (level.mean() + 1e-9))                  # the supply sags
    x = fftconvolve(x, cabinet(crunch))[: len(x)]
    room = np.zeros_like(x)
    for ms, g in ((6.5, 0.18), (11, 0.12), (17, 0.08)):
        d = int(ms / 1000 * SR)
        room[d:] += x[:-d] * g
    return x + room


def eguitar(f: float, dur: float, vel: float, style: float = 0.6) -> np.ndarray:
    """The electric guitar: a steel string picked near the bridge (the pick pulls it to a point and eases off it),
    a bridge humbucker (two coils, two listening points) with its coil's resonance, then the amp: clean toward the
    middle of the dial, crunchy toward synthwave."""
    p = SR / f
    k = np.arange(int(p) + 2) / p
    tri = np.where(k < 0.14, k / 0.14, (1 - k) / 0.86)
    burst = lowpass(tri - tri.mean() + 0.08 * noise(len(k)), 4000 * (0.6 + 0.6 * vel), order=2)
    s = waveguide(f, dur + 1.2, burst / (np.abs(burst).max() + 1e-9), 7.0, 1.4)
    sig = s + 0.25 * np.diff(s, prepend=0.0) * SR / (2 * np.pi * 1500)  # a pickup hears mostly the string, a little its speed
    heard = resonant_lowpass((comb(sig, 2 * 0.12 * p) + comb(sig, 2 * 0.15 * p)) / 2, 3600, 1.6)
    heard *= np.minimum(np.arange(len(heard)) / (0.006 * SR), 1)       # the pick slides off the string
    hold = min(int(dur * SR), len(heard))
    heard[hold:] *= np.exp(-np.arange(len(heard) - hold) / SR * 10)   # a palm stops it
    heard = heard / (np.abs(heard[: int(0.3 * SR)]).max() + 1e-9) * vel
    crunch = style >= 0.65
    return guitar_amp(heard, crunch) * vel * (EGTR_CRUNCH if crunch else EGTR_CLEAN)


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


TONAL = {"felt": felt, "organ": organ, "ebass": ebass, "pad": pad, "poly": poly, "arp": arp, "lead": lead, "ooh": ooh, "guitar": guitar}
DRUMS = {"kick": kick, "snare": snare, "hat": hat, "rim": rim, "shaker": shaker}


def render(inst: str, note: float, dur: float, vel: float, style: float) -> np.ndarray:
    if inst in DRUMS:
        return DRUMS[inst](vel, style)
    if inst == "bass":
        return bass(midi_hz(note), dur, vel, style)
    if inst == "eguitar":
        return eguitar(midi_hz(note), dur, vel, style)
    return TONAL[inst](midi_hz(note), dur, vel)
