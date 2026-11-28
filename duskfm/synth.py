"""The instruments: every sound built from oscillators and noise, one note at a time (mono numpy arrays).

Each is shaped the way the real thing is: a piano's strings (dozens of stretched partials, two or three strings a
hair apart, a soundboard), a guitar's and a bass's plucked string (the pluck point's gaps, a pick's brief edge),
synths that start bright and settle with an analogue circuit's uneven warmth, a choir of three, and drums from the
partials a head, a wood block or a cymbal rings with. Highs always fade first; nothing high or sharp lingers. The
struck and plucked notes are cached per pitch and loudness (a song plays the same notes again and again). No
samples anywhere.
"""
from __future__ import annotations

from functools import lru_cache

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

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


FELT = (500, 900, 2.4, 0.6)   # the felt: where its top starts to roll off (Hz, + per velocity), how fast, the tilt
PAD, POLY, ARP, LEAD, OOH, SHAKER = 0.68, 0.43, 0.48, 0.42, 0.3, 1.43  # levels (matched to the old voices)
RING = 4.5                                   # seconds of a struck note kept ringing (cached; the damper cuts it short)


@lru_cache(maxsize=1)
def body_ir() -> np.ndarray:
    """A wooden body: a soundboard's (or a guitar box's) short, dense response, low-mid and dark. Generated, the same
    every time (it's part of the instrument, not of a session)."""
    rng = np.random.default_rng(1729)
    n = int(0.09 * SR)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-t * 110)       # damped: a smooth colour, not notches between the notes
    ir = sosfilt(butter(2, [90, 2200], "band", fs=SR, output="sos"), ir)
    for fc, q in ((110, 6), (230, 8), (420, 7), (850, 6)):                 # the wood's own modes
        ir += sosfilt(butter(1, [fc * (1 - 1 / q), fc * (1 + 1 / q)], "band", fs=SR, output="sos"), ir) * 0.6
    ir[0] = 0
    H = np.abs(np.fft.rfft(ir, SR))[100:2000]
    return ir / np.sqrt((H ** 2).mean())                 # unity gain on average where it sounds (100 Hz-2 kHz)


def strings(f: float, partials: int, amp, decay, after: float, detunes, rng, n: int, B: float = 0.0) -> np.ndarray:
    """A struck or plucked string, summed from its partials: each a little sharp (stiffness), each on several
    strings a cent or so apart (the slow beating that makes a piano warm), each fading at its own rate, in two
    stages (a quick prompt sound, then a long quiet aftersound). Each partial is only computed while audible."""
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
        tone = np.zeros(m, dtype=np.float32)
        phase = rng.uniform(0, 2 * np.pi)                # one hammer strikes all its strings at once: in step
        for c in detunes:
            tone += np.sin(2 * np.pi * fk * 2 ** (c / 1200) * t + phase, dtype=np.float32)
        out[:m] += a * env * tone / len(detunes)
    return out


@lru_cache(maxsize=96)
def felt_ring(f: float, v: float) -> np.ndarray:
    """One piano note, struck and left to ring: up to thirty partials with a real piano's stretch, on one to three
    strings (by register), shaped by where the hammer strikes and by the felt (soft, so the top is dark but the
    middle is full), then through the soundboard."""
    m = 69 + 12 * np.log2(f / 440)
    rng = np.random.default_rng(int(round(m * 8)) * 31 + int(v * 8))
    n = int(RING * SR)
    B = float(np.clip(0.00018 * 2 ** ((m - 48) / 14), 5e-5, 0.002))   # stiffer (sharper overtones) going up
    count = 1 if m < 34 else 2 if m < 46 else 3
    spread = rng.uniform(0.3, 0.6)                                       # cents: a tuner's careful unisons (wider beats, high up, wobble)
    detunes = [0.0, spread, -0.6 * spread][:count]
    soft = FELT[0] + FELT[1] * v                                         # where the felt starts rolling the top off
    def amp(k, fk):
        strike = 0.75 + 0.25 * abs(np.sin(np.pi * k / 8.3))             # struck an eighth of the way along: a dip near the 8th
        return strike / k ** FELT[3] / np.sqrt(1 + (fk / soft) ** FELT[2])
    prompt = float(np.clip(2.6 * (262 / f) ** 0.45, 0.7, 6.0))          # seconds for the fundamental's first fade
    def decay(k, fk):
        return 3.0 / prompt * (1 + (fk / 2000) ** 1.2)
    tone = strings(f, 30, amp, decay, 0.22, detunes, rng, n, B)
    tone = tone + 0.3 * fftconvolve(tone, body_ir())[:n].astype(np.float32)
    knock = sosfilt(butter(2, [60, 700], "band", fs=SR, output="sos"), rng.standard_normal(int(0.04 * SR)))
    tone[: len(knock)] += (knock * np.exp(-np.arange(len(knock)) / SR * 90) * 0.04).astype(np.float32)
    rise = np.minimum(np.arange(n) / (0.007 * SR), 1).astype(np.float32)   # felt meets string: no click, no bite
    return tone * rise / max(1e-9, float(np.sqrt((tone[: SR // 2] ** 2).mean())))   # every register equally loud


def felt(f: float, dur: float, vel: float) -> np.ndarray:
    """A felt piano, the soft muted upright of lo-fi. The struck note is cached per pitch and loudness (a song
    plays the same notes again and again); the damper comes down when the key's let go."""
    v = min(1.0, max(0.125, round(vel * 8) / 8))
    ring = felt_ring(round(f, 3), v)
    n = min(len(ring), int((dur + 1.2) * SR))
    hold = min(int(dur * SR), n)
    out = ring[:n] * (vel / v * 0.17)
    t = np.arange(n - hold) / SR
    out[hold:] *= np.exp(-t * 9)
    return out.astype(np.float64)


def organ(f: float, dur: float, vel: float) -> np.ndarray:
    """A mellow organ: the note with its octave and a soft fifth above, steady (no vibrato, no rotating speaker),
    eased in and out."""
    t = t_axis(dur + 0.4)
    w = 2 * np.pi * f * t
    tone = np.sin(w) + 0.45 * np.sin(2 * w) + 0.18 * np.sin(3 * w) + 0.08 * np.sin(4 * w)
    return lowpass(tone, 2400) * adsr(len(t), 0.04, 0.2, 0.85, 0.18, int(dur * SR)) * vel * 0.3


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
    """A singing synth lead: a saw with a little square in it, a touch brighter as each note speaks and settling,
    warmed, with a slow gentle vibrato that only comes in on long notes."""
    t = t_axis(dur + 0.6)
    vib = 1 + 0.003 * np.sin(2 * np.pi * 4.8 * t) * np.clip((t - 0.35) / 0.4, 0, 1)
    phase = np.cumsum(f * vib) / SR
    square = saw(1.0, phase) - saw(1.0, phase, np.pi)
    tone = settle(saw(1.0, phase) * 0.8 + square * 0.35, t, 2800 + f, 1800 + f, 3) + 0.2 * np.sin(2 * np.pi * phase)
    return warmth(tone, 1.3, 0.12) * adsr(len(t), 0.04, 0.3, 0.8, 0.35, int(dur * SR)) * vel * LEAD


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


@lru_cache(maxsize=96)
def guitar_ring(f: float, v: float, nylon: bool) -> np.ndarray:
    """A guitar string, picked (steel, through a pickup) or fingered (nylon, in a wooden box), left to ring. Shaped
    like a real one: the fundamental a little under the second harmonic, the first eight or so close together, a
    gap wherever the pluck point is a node; a pick's bright edge that's gone in a blink; the high harmonics fading
    first, so a note starts lively and settles warm."""
    m = 69 + 12 * np.log2(f / 440)
    rng = np.random.default_rng(int(round(m * 8)) * 13 + int(v * 8) + (0 if nylon else 7))
    n = int(3.2 * SR)
    at = 0.2 if nylon else 0.23                                         # where along the string it's plucked
    edge = (1500 + 1500 * v) if nylon else (2600 + 2400 * v)            # how bright the finger or the pick is
    def amp(k, fk):
        node = 0.3 + 0.7 * abs(np.sin(np.pi * k * at))
        return node * (0.55 if k == 1 else 1.0) / k ** 0.45 / np.sqrt(1 + (fk / edge) ** 2.5)
    def decay(k, fk):
        return (1.8 if nylon else 1.3) * (1 + (fk / 900) ** 1.4)
    tone = strings(f, 40, amp, decay, 0.25, [0.0, 0.25], rng, n, 0.00002)   # two ways the string swings
    pick = sosfilt(butter(2, [700, 3000] if nylon else [1500, 6500], "band", fs=SR, output="sos"), rng.standard_normal(int(0.02 * SR)))
    tone[: len(pick)] += (pick * np.exp(-np.arange(len(pick)) / SR * (500 if nylon else 350)) * (0.03 if nylon else 0.06) * (0.5 + v)).astype(np.float32)
    tone = tone + (0.35 if nylon else 0.15) * fftconvolve(tone, body_ir())[:n].astype(np.float32)
    if not nylon:                                                       # a valve amp, just past clean: rounder, warmer
        peak = float(np.abs(tone).max()) + 1e-9
        tone = (np.tanh(1.8 * (tone / peak + 0.15)) - np.tanh(0.27)) * peak    # lopsided, so even harmonics
        tone = sosfilt(butter(2, 5000, fs=SR, output="sos"), tone).astype(np.float32)   # the speaker's top
    rise = np.minimum(np.arange(n) / ((0.004 if nylon else 0.002) * SR), 1).astype(np.float32)
    return tone * rise / max(1e-9, float(np.sqrt((tone[: int(0.3 * SR)] ** 2).mean())))


def guitar(f: float, dur: float, vel: float, nylon: bool = True) -> np.ndarray:
    """A guitar note: the struck string (cached per pitch and loudness), stopped by a finger when it ends."""
    v = min(1.0, max(0.125, round(vel * 8) / 8))
    ring = guitar_ring(round(f, 3), v, nylon)
    n = min(len(ring), int((dur + 0.6) * SR))
    hold = min(int(dur * SR), n)
    out = ring[:n] * (vel / v * (0.075 if nylon else 0.145))
    out[hold:] *= np.exp(-np.arange(n - hold) / SR * 14)
    return out.astype(np.float64)


VOWELS = {"oo": [(350, 1.0), (900, 0.35), (2600, 0.12)], "ah": [(730, 1.0), (1090, 0.6), (2440, 0.2)]}


VOWEL_WIDTH = (90, 110, 160)                         # each formant's bandwidth, Hz (a mouth's, not a filter bank's)


def ooh(f: float, dur: float, vel: float, vowel: str = "oo") -> np.ndarray:
    """A soft choir 'ooh': three singers a cent or two apart (a choir, not a chorus pedal: they don't wobble), each a
    voice's buzz (its harmonics falling away as a throat's do), a little breath, shaped the way a mouth shapes the
    vowel (three narrow formants), slow to swell, with a whisper of vibrato, late."""
    t = t_axis(dur + 1.2)
    late = np.clip((t - 0.6) / 0.6, 0, 1)
    src = np.zeros(len(t))
    vib = 1 + 0.0012 * np.sin(2 * np.pi * 4.8 * t) * late       # one shared, slight vibrato: the voices don't beat
    for cents, w in ((-2, 0.9), (0, 1.0), (1.5, 0.85)):
        phase = np.cumsum(f * 2 ** (cents / 1200) * vib) / SR
        src += w * (saw(1.0, phase) + 0.6 * np.sin(2 * np.pi * phase))
    src = lowpass(src, 2.5 * f, order=1) + 0.03 * noise(len(t))     # the throat's tilt; the breath
    voice = sum(bandpass(src, fc - bw / 2, fc + bw / 2, order=1) * g * 3 for (fc, g), bw in zip(VOWELS[vowel], VOWEL_WIDTH))
    voice = voice + 0.15 * lowpass(src, 500)
    return voice * adsr(len(t), 0.5, 0.6, 0.8, 1.0, int(dur * SR)) * vel * OOH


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
