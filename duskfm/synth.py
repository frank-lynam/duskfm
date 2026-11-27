"""The instruments: every sound built from oscillators and noise, one note at a time (mono numpy arrays).

FM electric piano (the lo-fi keys), detuned-saw pads and a polysynth (the synthwave sheen), a bell, an arp pluck,
a lead, bass, and a drum kit synthesized from sweeps and filtered noise. No samples anywhere.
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


def seed_noise(seed: int):
    global RNG
    RNG = np.random.default_rng(seed)


def noise(n: int) -> np.ndarray:
    return RNG.standard_normal(n)


# --- tonal instruments: (freq, seconds held, velocity) -> samples, tail included

def keys(f: float, dur: float, vel: float) -> np.ndarray:
    """FM electric piano: a sine carrier, a 1:1 modulator for warmth and a 14:1 one for the tine's bell, both fading."""
    t = t_axis(dur + 1.2)
    hold = int(dur * SR)
    idx = (0.7 + 0.8 * vel) * np.exp(-t * 3.5)                          # mellow, with a short bright attack
    bell = 0.45 * np.exp(-t * 22)                                       # the tine: a hint, not a clang
    mod = idx * np.sin(2 * np.pi * f * t) + bell * np.sin(2 * np.pi * f * 14 * t)
    tone = np.sin(2 * np.pi * f * t + mod)
    tone *= 1 + 0.08 * np.sin(2 * np.pi * 4.5 * t)                     # a gentle tremolo
    env = adsr(len(t), 0.004, 1.4, 0.35, 0.45, hold) * np.exp(-t * 0.35)
    return tone * env * vel * 0.5


def pad(f: float, dur: float, vel: float) -> np.ndarray:
    """Three slightly detuned saws, dark and slow: the haze."""
    t = t_axis(dur + 2.0)
    tone = sum(saw(f * d, t, p) for d, p in ((1.0, 0.0), (1.006, 1.3), (0.994, 2.6))) / 3
    tone = lowpass(tone, 900 + 2.5 * f)
    return tone * adsr(len(t), 0.9, 1.0, 0.8, 1.6, int(dur * SR)) * vel * 0.45


def poly(f: float, dur: float, vel: float) -> np.ndarray:
    """The 80s polysynth: two saws and a square, brighter, with a quick swell."""
    t = t_axis(dur + 0.9)
    sq = np.sign(np.sin(2 * np.pi * f * t)) * 0.3
    tone = (saw(f, t) + saw(f * 1.004, t, 1.0)) * 0.5 + lowpass(sq, 3000)
    tone = lowpass(tone, 2200 + 3 * f)
    return tone * adsr(len(t), 0.03, 0.4, 0.7, 0.7, int(dur * SR)) * vel * 0.38


def bell(f: float, dur: float, vel: float) -> np.ndarray:
    """A soft glassy bell (FM at 3:1, a whole-number ratio: its overtones stay in tune with the chords)."""
    t = t_axis(dur + 1.5)
    tone = np.sin(2 * np.pi * f * t + 1.4 * np.exp(-t * 3) * np.sin(2 * np.pi * f * 3 * t))
    return tone * adsr(len(t), 0.005, 1.2, 0.2, 0.9, int(dur * SR)) * vel * 0.42


def arp(f: float, dur: float, vel: float) -> np.ndarray:
    """A plucky synth: saw through a closing filter."""
    t = t_axis(dur + 0.25)
    tone = saw(f, t)
    bright = lowpass(tone, 5000)
    dark = lowpass(tone, 900)
    k = np.exp(-t * 14)
    return (bright * k + dark * (1 - k)) * adsr(len(t), 0.002, 0.15, 0.3, 0.2, int(dur * SR)) * vel * 0.5


def lead(f: float, dur: float, vel: float) -> np.ndarray:
    """A singing lead: square and saw with a delayed vibrato."""
    t = t_axis(dur + 0.6)
    vib = 1 + 0.006 * np.sin(2 * np.pi * 5.2 * t) * np.clip(t / 0.35, 0, 1)
    phase = 2 * np.pi * np.cumsum(f * vib) / SR
    tone = 0.6 * np.sign(np.sin(phase)) + 0.5 * np.sin(phase) + 0.3 * np.sin(2 * phase)
    tone = lowpass(tone, 2800)
    return tone * adsr(len(t), 0.02, 0.3, 0.75, 0.4, int(dur * SR)) * vel * 0.3


def bass(f: float, dur: float, vel: float, style: float = 0.0) -> np.ndarray:
    """Lo-fi: a round sine with a touch of grit. Synthwave: a plucked saw."""
    t = t_axis(dur + 0.15)
    hold = int(dur * SR)
    soft = np.sin(2 * np.pi * f * t) + 0.12 * np.tanh(3 * np.sin(2 * np.pi * f * t))
    if style > 0.6:
        tone = saw(f, t)
        k = np.exp(-t * 10)
        tone = lowpass(tone, 2400) * k + lowpass(tone, 500) * (1 - k)
        tone = (1 - (style - 0.6) * 2.5) * soft + (style - 0.6) * 2.5 * tone * 1.3
    else:
        tone = soft
    return tone * adsr(len(t), 0.006, 0.3, 0.8, 0.12, hold) * vel * 0.6


def guitar(f: float, dur: float, vel: float, nylon: bool = True) -> np.ndarray:
    """A plucked string (Karplus-Strong): a burst of noise round a loop one period long, each pass averaged (so the
    highs fade first, like a real string). Computed a period at a time, since each pass depends only on the last;
    then re-pitched exactly, as the loop's length is a whole number of samples."""
    period = SR / f
    p = max(2, int(period))
    total = int((dur + 1.4) * SR)
    passes = total // p + 2
    burst = lowpass(noise(p), 1800 + vel * (2600 if nylon else 5000))
    burst -= burst.mean()
    decay = 0.996 if nylon else 0.998
    y = np.zeros(passes * p + 1)
    y[1:p + 1] = burst
    for k in range(1, passes):                         # a pass: the last one, averaged with its neighbour, a bit quieter
        prev = y[(k - 1) * p + 1:k * p + 1]
        before = y[(k - 1) * p:k * p]
        y[k * p + 1:(k + 1) * p + 1] = decay * 0.5 * (prev + before)
    y = y[1:]
    true_f = SR / (p + 0.5)                            # the averaging adds half a sample to the loop
    idx = np.arange(total) * (f / true_f)
    y = np.interp(idx, np.arange(len(y)), y)
    t = np.arange(total) / SR
    hold = int(dur * SR)
    damp = np.ones(total)
    damp[hold:] = np.exp(-(t[hold:] - t[hold]) * 9)    # a finger lands on the string when the note ends
    tone = lowpass(y * damp, 4200 if nylon else 6500)
    return tone / (np.abs(tone[: SR // 10]).max() + 1e-9) * vel * 0.42


def kalimba(f: float, dur: float, vel: float) -> np.ndarray:
    """A thumb piano: a quick, woody FM tine (4:1, so it stays in tune), with a tap at the start."""
    t = t_axis(min(dur, 1.0) + 1.0)
    tone = np.sin(2 * np.pi * f * t + 0.9 * np.exp(-t * 25) * np.sin(2 * np.pi * f * 4 * t))
    tap = bandpass(noise(len(t)), 1500, 5000) * np.exp(-t * 400) * 0.3
    return (tone * np.exp(-t * 3.2) + tap) * np.minimum(t / 0.002, 1) * vel * 0.45


def vibes(f: float, dur: float, vel: float) -> np.ndarray:
    """A vibraphone: the bar's tone and its 4th partial, with the motor's slow tremolo."""
    t = t_axis(dur + 1.6)
    tone = np.sin(2 * np.pi * f * t) + 0.22 * np.sin(2 * np.pi * 4 * f * t) * np.exp(-t * 6)
    trem = 1 - 0.28 * (0.5 + 0.5 * np.sin(2 * np.pi * 5.2 * t))
    return tone * trem * adsr(len(t), 0.003, 1.8, 0.25, 1.2, int(dur * SR)) * np.exp(-t * 0.6) * vel * 0.4


VOWELS = {"oo": [(350, 1.0), (900, 0.35), (2600, 0.12)], "ah": [(730, 1.0), (1090, 0.6), (2440, 0.2)]}


def ooh(f: float, dur: float, vel: float, vowel: str = "oo") -> np.ndarray:
    """A soft choir 'ooh': a buzzy tone shaped the way a mouth shapes a vowel (three formants), slow to swell."""
    t = t_axis(dur + 1.2)
    vib = 1 + 0.004 * np.sin(2 * np.pi * 5.1 * t)
    phase = np.cumsum(f * vib) / SR
    src = saw(1.0, phase) + 0.3 * noise(len(t)) * 0.05
    voice = sum(bandpass(src, fc * 0.85, fc * 1.15) * g for fc, g in VOWELS[vowel])
    return voice * adsr(len(t), 0.5, 0.6, 0.8, 1.0, int(dur * SR)) * vel * 0.9


# --- drums: (velocity, style) -> samples

def kick(vel: float, style: float) -> np.ndarray:
    t = t_axis(0.55)
    f = 45 + (110 + style * 60) * np.exp(-t * 28)                      # the pitch drops fast: thump
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * (7 - style * 2))
    click = highpass(noise(len(t)), 2000) * np.exp(-t * 300) * (0.15 + style * 0.25)
    return np.tanh((body + click) * (1.2 + style)) * vel * 0.9


def snare(vel: float, style: float) -> np.ndarray:
    t = t_axis(0.35 if style < 0.7 else 0.8)
    tone = np.sin(2 * np.pi * 185 * t) * np.exp(-t * 25)
    rattle = bandpass(noise(len(t)), 1200, 7000 if style < 0.4 else 10000) * np.exp(-t * (18 if style < 0.7 else 12))
    hit = tone * 0.6 + rattle * 0.8
    if style > 0.7:                                                      # the 80s: a big room, then cut short
        ir = noise(int(0.5 * SR)) * np.exp(-np.arange(int(0.5 * SR)) / SR * 6)
        room = fftconvolve(hit, ir)[: len(hit)] * 0.06
        gate = np.clip(1 - (t - 0.28) / 0.05, 0, 1)
        hit = (hit + room) * gate
    return hit * vel * (0.55 if style < 0.4 else 0.65)


def hat(vel: float, style: float) -> np.ndarray:
    t = t_axis(0.09)
    return highpass(noise(len(t)), 7000 if style > 0.5 else 6000) * np.exp(-t * (60 if style > 0.5 else 45)) * vel * 0.35


def rim(vel: float, style: float) -> np.ndarray:
    t = t_axis(0.08)
    return (np.sin(2 * np.pi * 1700 * t) * 0.5 + bandpass(noise(len(t)), 2000, 6000) * 0.4) * np.exp(-t * 70) * vel * 0.5


def shaker(vel: float, style: float) -> np.ndarray:
    t = t_axis(0.11)
    env = np.minimum(t / 0.02, 1) * np.exp(-t * 35)
    return bandpass(noise(len(t)), 4000, 12000) * env * vel * 0.4


TONAL = {"keys": keys, "pad": pad, "poly": poly, "bell": bell, "arp": arp, "lead": lead, "kalimba": kalimba,
         "vibes": vibes, "ooh": ooh, "guitar": guitar, "eguitar": lambda f, d, v: guitar(f, d, v, nylon=False)}
DRUMS = {"kick": kick, "snare": snare, "hat": hat, "rim": rim, "shaker": shaker}


def render(inst: str, note: float, dur: float, vel: float, style: float) -> np.ndarray:
    if inst in DRUMS:
        return DRUMS[inst](vel, style)
    if inst == "bass":
        return bass(midi_hz(note), dur, vel, style)
    return TONAL[inst](midi_hz(note), dur, vel)
