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
    """Electric piano, built from its overtones the way a Rhodes sounds: a warm fundamental, a few harmonics fading
    faster than it (the top first), and a very short soft "tick" of the tine at the start. No tremolo and no FM: an
    FM version's tremolo and its bright-to-dark sweep on every note came across as a trill and a spring's "boing"."""
    t = t_axis(dur + 1.2)
    hold = int(dur * SR)
    w = 2 * np.pi * f * t
    bright = 0.5 + 0.5 * vel                                             # harder playing: a little more bark
    tone = (np.sin(w) + 0.30 * bright * np.sin(2 * w) * np.exp(-t * 2.2) + 0.12 * bright * np.sin(3 * w) * np.exp(-t * 4)
            + 0.05 * bright * np.sin(4 * w) * np.exp(-t * 7))
    tick = np.sin(w * 7) * np.exp(-t * 90) * 0.06 * bright               # the tine, for a few milliseconds
    tone = np.tanh((tone + tick) * (0.9 + 0.4 * vel)) / np.tanh(0.9 + 0.4 * vel)
    env = adsr(len(t), 0.003, 1.6, 0.4, 0.35, hold) * np.exp(-t * 0.3)
    return lowpass(tone * env, 3200) * vel * 0.5


def felt(f: float, dur: float, vel: float) -> np.ndarray:
    """A felt piano, the soft muted upright of lo-fi: a piano's overtones (sitting a little sharp, as real strings'
    do), each with a quick first fade and a long quiet tail, a soft hammer thump, and dark, as felt makes it."""
    t = t_axis(dur + 1.8)
    tone = np.zeros_like(t)
    for n, amp, rate in ((1, 1.0, 0.8), (2, 0.45, 1.4), (3, 0.25, 2.2), (4, 0.13, 3.2), (5, 0.07, 4.5), (6, 0.035, 6.0)):
        fn = n * f * np.sqrt(1 + 0.0003 * n * n)
        tone += amp * np.sin(2 * np.pi * fn * t) * (0.6 * np.exp(-t * rate * 1.8) + 0.4 * np.exp(-t * rate * 0.35))
    thump = lowpass(noise(len(t)), 250) * np.exp(-t * 50) * 0.25
    tone = lowpass(tone + thump, 1200 + 1300 * vel)
    hold = int(dur * SR)
    damper = np.ones(len(t))
    damper[hold:] = np.exp(-(t[hold:] - t[min(hold, len(t) - 1)]) * 7)   # the damper comes down when the key's let go
    return tone * damper * np.minimum(t / 0.004, 1) * vel * 0.42


def organ(f: float, dur: float, vel: float) -> np.ndarray:
    """A mellow organ: the note with its octave and a soft fifth above, steady (no vibrato, no rotating speaker),
    eased in and out."""
    t = t_axis(dur + 0.4)
    w = 2 * np.pi * f * t
    tone = np.sin(w) + 0.45 * np.sin(2 * w) + 0.18 * np.sin(3 * w) + 0.08 * np.sin(4 * w)
    return lowpass(tone, 2400) * adsr(len(t), 0.04, 0.2, 0.85, 0.18, int(dur * SR)) * vel * 0.3


def pad(f: float, dur: float, vel: float) -> np.ndarray:
    """A warm pad: one soft saw and a sine an octave down, barely detuned (a slow 0.1% drift, not a beating
    shimmer), slow in and slow out, and dark."""
    t = t_axis(dur + 2.0)
    drift = 1 + 0.001 * np.sin(2 * np.pi * 0.13 * t)
    phase = np.cumsum(f * drift) / SR
    tone = saw(1.0, phase) * 0.7 + 0.45 * np.sin(np.pi * 2 * phase * 0.5) + 0.25 * np.sin(2 * np.pi * phase)
    tone = lowpass(tone, 700 + 1.6 * f, order=2)
    return tone * adsr(len(t), 0.9, 1.0, 0.8, 1.6, int(dur * SR)) * vel * 0.5


def poly(f: float, dur: float, vel: float) -> np.ndarray:
    """The 80s polysynth: two saws a hair apart (0.15%) and a sub, through a filter that opens a little with the
    attack and settles (no "pew": it moves by a third, over a quarter second)."""
    t = t_axis(dur + 0.9)
    tone = (saw(f, t) + saw(f * 1.0015, t, 1.0)) * 0.5 + 0.3 * np.sin(np.pi * f * t)
    bright, settled = lowpass(tone, 3200 + 2 * f), lowpass(tone, 1800 + 2 * f)
    k = np.exp(-t * 4)
    return (bright * k + settled * (1 - k)) * adsr(len(t), 0.02, 0.4, 0.75, 0.6, int(dur * SR)) * vel * 0.36


def bell(f: float, dur: float, vel: float) -> np.ndarray:
    """A celesta-like glass bell, from its overtones: the note, its octave and a soft 3rd harmonic, each fading at
    its own pace (the top first). In tune, and no sweep."""
    t = t_axis(dur + 1.5)
    w = 2 * np.pi * f * t
    tone = (np.sin(w) + 0.35 * np.sin(2 * w) * np.exp(-t * 3.5) + 0.12 * np.sin(3 * w) * np.exp(-t * 7)
            + 0.04 * np.sin(4 * w) * np.exp(-t * 12))
    return tone * adsr(len(t), 0.002, 1.4, 0.15, 0.8, int(dur * SR)) * np.exp(-t * 0.8) * vel * 0.42


def arp(f: float, dur: float, vel: float) -> np.ndarray:
    """A soft synth pluck: a filtered saw and a sine, short and round. The filter stays put (a sweep on every
    note is a "pew")."""
    t = t_axis(dur + 0.3)
    tone = lowpass(saw(f, t), 1400 + 1.5 * f) * 0.7 + 0.4 * np.sin(2 * np.pi * f * t)
    return tone * adsr(len(t), 0.004, 0.22, 0.35, 0.25, int(dur * SR)) * vel * 0.5


def lead(f: float, dur: float, vel: float) -> np.ndarray:
    """A singing synth lead: a warm saw, filtered, with a slow gentle vibrato that only comes in on long notes
    (a square wave sounded like a video game)."""
    t = t_axis(dur + 0.6)
    vib = 1 + 0.003 * np.sin(2 * np.pi * 4.8 * t) * np.clip((t - 0.35) / 0.4, 0, 1)
    phase = np.cumsum(f * vib) / SR
    tone = lowpass(saw(1.0, phase), 2200 + f) + 0.35 * np.sin(2 * np.pi * phase)
    return tone * adsr(len(t), 0.03, 0.3, 0.8, 0.35, int(dur * SR)) * vel * 0.34


def ebass(f: float, dur: float, vel: float) -> np.ndarray:
    """A fingered electric bass: a round tone with its first few harmonics, a soft pluck at the start that settles,
    and a gentle fade while it's held."""
    t = t_axis(dur + 0.2)
    w = 2 * np.pi * f * t
    tone = (np.sin(w) + 0.35 * np.sin(2 * w) * np.exp(-t * 2) + 0.15 * np.sin(3 * w) * np.exp(-t * 4)
            + 0.06 * np.sin(4 * w) * np.exp(-t * 8))
    pluck = lowpass(noise(len(t)), 1200) * np.exp(-t * 90) * 0.12
    return np.tanh((tone + pluck) * 1.3) * adsr(len(t), 0.004, 0.6, 0.7, 0.08, int(dur * SR)) * np.exp(-t * 0.6) * vel * 0.6


def bass(f: float, dur: float, vel: float, style: float = 0.0) -> np.ndarray:
    """The bass: the fingered electric bass (ebass), blending toward a saw synth bass at the synthwave end, filtered
    to a fixed warm tone (no sweep on every note)."""
    tone = ebass(f, dur, vel)
    if style > 0.6:
        t = t_axis(dur + 0.2)[: len(tone)]
        firm = lowpass(saw(f, t), 700) * 1.3 + 0.6 * np.sin(2 * np.pi * f * t)
        firm = np.tanh(firm * 1.2) * adsr(len(t), 0.008, 0.3, 0.85, 0.1, int(dur * SR)) * vel * 0.6
        k = min(1.0, (style - 0.6) * 2.5)
        tone = tone * (1 - k) + firm * k
    return tone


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
    tone = lowpass(y * damp, 4000 if nylon else 5000)
    if nylon:                                          # the body: the box's air and top resonances, warming it
        tone = tone + 0.5 * bandpass(tone, 90, 130) + 0.35 * bandpass(tone, 180, 260)
    else:                                              # an amp: a touch of drive, a speaker's dark edge
        tone = lowpass(np.tanh(tone * 4 / (np.abs(tone).max() + 1e-9)), 3800) + 0.2 * bandpass(tone, 600, 1200)
    return tone / (np.abs(tone[: SR // 10]).max() + 1e-9) * vel * 0.42


def kalimba(f: float, dur: float, vel: float) -> np.ndarray:
    """A thumb piano, from its overtones: a woody fundamental and a quick bright partial two octaves up (no FM
    sweep), with a soft tap at the start."""
    t = t_axis(min(dur, 1.0) + 1.0)
    w = 2 * np.pi * f * t
    tone = np.sin(w) + 0.16 * np.sin(4 * w) * np.exp(-t * 9) + 0.08 * np.sin(2 * w) * np.exp(-t * 5)
    tap = lowpass(bandpass(noise(len(t)), 800, 3000), 3000) * np.exp(-t * 300) * 0.15
    return (tone * np.exp(-t * 3.0) + tap) * np.minimum(t / 0.002, 1) * vel * 0.45


def vibes(f: float, dur: float, vel: float) -> np.ndarray:
    """A vibraphone with its motor off (the motor's tremolo was a trill): the bar's tone, its 4th partial fading
    fast, a soft mallet."""
    t = t_axis(dur + 1.6)
    w = 2 * np.pi * f * t
    tone = np.sin(w) + 0.15 * np.sin(4 * w) * np.exp(-t * 4) + 0.03 * np.sin(10 * w) * np.exp(-t * 25)
    return tone * adsr(len(t), 0.003, 1.8, 0.3, 1.0, int(dur * SR)) * np.exp(-t * 0.7) * vel * 0.4


VOWELS = {"oo": [(350, 1.0), (900, 0.35), (2600, 0.12)], "ah": [(730, 1.0), (1090, 0.6), (2440, 0.2)]}


def ooh(f: float, dur: float, vel: float, vowel: str = "oo") -> np.ndarray:
    """A soft choir 'ooh': a buzzy tone shaped the way a mouth shapes a vowel (three formants), slow to swell, with
    only a whisper of vibrato, late."""
    t = t_axis(dur + 1.2)
    vib = 1 + 0.002 * np.sin(2 * np.pi * 4.8 * t) * np.clip((t - 0.6) / 0.6, 0, 1)
    phase = np.cumsum(f * vib) / SR
    src = saw(1.0, phase) + 0.6 * np.sin(2 * np.pi * phase)
    voice = sum(bandpass(src, fc * 0.85, fc * 1.15) * g for fc, g in VOWELS[vowel]) + 0.15 * lowpass(src, 500)
    return voice * adsr(len(t), 0.5, 0.6, 0.8, 1.0, int(dur * SR)) * vel * 0.85


# --- drums: (velocity, style) -> samples

def kick(vel: float, style: float) -> np.ndarray:
    """A soft punch: about an octave of pitch drop, over in ~15 ms, onto a 50 Hz thump. (A slower, wider drop is a
    toy spring's "bwoing"; on small speakers, which lose the low end, it's all you'd hear.) A little saturation adds
    the overtones that let small speakers suggest the thump."""
    t = t_axis(0.5)
    f = 50 + (45 + style * 25) * np.exp(-t * 70)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * (8 - style * 2.5))
    click = lowpass(highpass(noise(len(t)), 1500), 6000) * np.exp(-t * 350) * (0.08 + style * 0.2)
    return np.tanh((body + click) * (1.6 + style)) * vel * 0.85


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


TONAL = {"keys": keys, "felt": felt, "organ": organ, "ebass": ebass, "pad": pad, "poly": poly, "bell": bell, "arp": arp, "lead": lead, "kalimba": kalimba,
         "vibes": vibes, "ooh": ooh, "guitar": guitar, "eguitar": lambda f, d, v: guitar(f, d, v, nylon=False)}
DRUMS = {"kick": kick, "snare": snare, "hat": hat, "rim": rim, "shaker": shaker}


def render(inst: str, note: float, dur: float, vel: float, style: float) -> np.ndarray:
    if inst in DRUMS:
        return DRUMS[inst](vel, style)
    if inst == "bass":
        return bass(midi_hz(note), dur, vel, style)
    return TONAL[inst](midi_hz(note), dur, vel)
