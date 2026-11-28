"""Effects that run as a stream: each keeps its state between blocks, so nothing clicks at a block's edge.

Tape (wow and flutter), chorus, reverb (a generated impulse response, FFT convolution with its tail carried),
a warm low-pass, vinyl crackle and hiss, a rain bed that masks voices, and the master: compression, boost and a
soft limiter.
"""
from __future__ import annotations

import numpy as np
from scipy.signal import butter, fftconvolve, lfilter, sosfilt, sosfilt_zi

from .synth import SR


class Filter:
    """A stereo Butterworth filter whose cutoff can change between blocks, its state carried across."""

    def __init__(self, kind: str, cutoff, order: int = 2):
        self.kind, self.order, self.cutoff, self.zi = kind, order, None, None
        self.set(cutoff)

    def set(self, cutoff):
        if cutoff == self.cutoff:
            return
        self.cutoff = cutoff
        self.sos = butter(self.order, cutoff, self.kind, fs=SR, output="sos")
        if self.zi is None:
            z = sosfilt_zi(self.sos) * 0
            self.zi = [z.copy(), z.copy()]

    def __call__(self, x: np.ndarray) -> np.ndarray:
        out = np.empty_like(x)
        for c in range(2):
            out[:, c], self.zi[c] = sosfilt(self.sos, x[:, c], zi=self.zi[c])
        return out


class ModDelay:
    """A delay line read at a moving position (fractional, interpolated): chorus, and tape's wow and flutter."""

    def __init__(self, max_delay_s: float):
        self.hist = np.zeros((int(max_delay_s * SR) + 4, 2))

    def __call__(self, x: np.ndarray, delay: np.ndarray) -> np.ndarray:
        """delay: samples, one per frame (or per channel: shape (n, 2))."""
        h = len(self.hist)
        buf = np.concatenate([self.hist, x])
        idx = np.arange(len(x))[:, None] + h - np.atleast_2d(delay.T).T
        idx = np.clip(idx, 0, len(buf) - 2)
        i0 = np.floor(idx).astype(int)
        frac = idx - i0
        chans = np.arange(2)[None, :]
        out = buf[i0, chans] * (1 - frac) + buf[i0 + 1, chans] * frac
        self.hist = buf[-h:]
        return out


class Tape:
    """Wow (slow pitch drift) and flutter (fast wobble): the warble of old tape."""

    def __init__(self, rng: np.random.Generator):
        self.line, self.phase, self.rng = ModDelay(0.03), 0.0, rng
        self.wow_rate = 0.35 + rng.random() * 0.3

    def __call__(self, x: np.ndarray, depth: float) -> np.ndarray:
        if depth <= 0.001:
            return x
        n = len(x)
        t = self.phase + np.arange(n) / SR
        self.phase = t[-1] + 1 / SR
        # pitch moves by the delay's rate of change: 1 ms of wow at ~0.5 Hz is about +-6 cents (worn tape), 0.015 ms
        # of flutter at 7.3 Hz about +-1 cent. (Much more and it stops sounding like tape and starts sounding seasick.)
        d = (6 + depth * 1.0 * np.sin(2 * np.pi * self.wow_rate * t) + depth * 0.015 * np.sin(2 * np.pi * 7.3 * t)) * SR / 1000
        return self.line(x, d)


class Chorus:
    def __init__(self):
        self.line, self.phase = ModDelay(0.04), 0.0

    def __call__(self, x: np.ndarray, mix: float) -> np.ndarray:
        if mix <= 0.001:
            return x
        n = len(x)
        t = self.phase + np.arange(n) / SR
        self.phase = t[-1] + 1 / SR
        # +-1.5 ms at 0.5 Hz: about +-8 cents of shimmer (a chorus pedal's, not a warped record's)
        lfo = np.stack([np.sin(2 * np.pi * 0.5 * t), np.sin(2 * np.pi * 0.5 * t + 1.7)], axis=1)
        wet = self.line(x, (12 + 1.5 * lfo) * SR / 1000)
        return x * (1 - mix * 0.5) + wet * mix * 0.7


class Reverb:
    """Convolution with a generated room: decaying noise, darker as it fades, different on each side."""

    def __init__(self, rng: np.random.Generator, seconds: float = 2.8, decay: float = 2.2):
        n = int(seconds * SR)
        t = np.arange(n) / SR
        env = np.exp(-t * (6.9 / decay))
        ir = rng.standard_normal((n, 2)) * env[:, None]
        # high frequencies die first: a growing low-pass, done as a blend of a dark and a bright copy
        dark = sosfilt(butter(1, 2500, "low", fs=SR, output="sos"), ir, axis=0)
        k = np.exp(-t * 3)[:, None]
        ir = ir * k + dark * (1 - k)
        ir[: int(0.012 * SR)] = 0                           # a short pre-delay
        self.ir = ir / np.sqrt((ir ** 2).sum(axis=0)) * 0.5
        self.tail = np.zeros((n - 1, 2))

    def __call__(self, x: np.ndarray) -> np.ndarray:
        n = len(x)
        wet = np.stack([fftconvolve(x[:, c], self.ir[:, c]) for c in range(2)], axis=1)
        wet[: len(self.tail)] += self.tail[: len(wet)]
        if len(self.tail) > len(wet):                       # a block shorter than the tail: keep the rest
            rest = self.tail[len(wet):]
            wet_tail = wet[n:]
            new_tail = np.zeros_like(self.tail)
            new_tail[: len(wet_tail)] += wet_tail
            new_tail[: len(rest)] += rest
            self.tail = new_tail
        else:
            self.tail = wet[n:n + len(self.tail)].copy()
        return wet[:n]


class Dust:
    """Vinyl: hiss and crackle, a little uneven so it never loops."""

    def __init__(self, rng: np.random.Generator):
        self.rng = rng
        self.hiss_f = Filter("band", [800, 5000])
        self.pop_f = Filter("band", [600, 3000])

    def __call__(self, n: int, amount: float) -> np.ndarray:
        if amount <= 0.001:
            return np.zeros((n, 2))
        hiss = self.hiss_f(self.rng.standard_normal((n, 2))) * 0.012
        pops = np.zeros((n, 2))
        k = self.rng.poisson(n / SR * 5)
        for _ in range(k):
            i, length = self.rng.integers(0, n), self.rng.integers(10, 120)
            seg = self.rng.standard_normal(length) * np.exp(-np.arange(length) / (length / 4)) * self.rng.uniform(.03, .15)
            end = min(n, i + length)
            pops[i:end, self.rng.integers(0, 2)] += seg[: end - i]
        return (hiss + self.pop_f(pops) * 0.25) * amount


class Rain:
    """A soft rain bed shaped to the band speech lives in: it covers voices better than turning the music up."""

    def __init__(self, rng: np.random.Generator):
        self.rng = rng
        self.body = Filter("band", [250, 4500])
        self.drops = Filter("band", [1200, 3500])
        self.slow = 0.0

    def __call__(self, n: int, amount: float) -> np.ndarray:
        if amount <= 0.001:
            return np.zeros((n, 2))
        brown = np.cumsum(self.rng.standard_normal((n, 2)) * 0.02, axis=0)
        brown -= np.linspace(0, 1, n)[:, None] * brown[-1]          # keep it from wandering off
        body = self.body(self.rng.standard_normal((n, 2)) * 0.6 + brown)
        sparkle = np.zeros((n, 2))
        for _ in range(self.rng.poisson(n / SR * 60)):
            i = self.rng.integers(0, n - 40)
            sparkle[i:i + 40, self.rng.integers(0, 2)] += self.rng.standard_normal(40) * np.exp(-np.arange(40) / 8) * 0.4
        return (body * 0.07 + self.drops(sparkle) * 0.06) * amount


class Wind:
    """Wind for the colder seasons: low, breathy noise in gusts (two slow swells that never line up), the gusts
    a little brighter than the lulls. Low on purpose: a draught past the window, not a whistle."""

    def __init__(self, rng: np.random.Generator):
        self.rng, self.t = rng, 0.0
        self.phase = rng.uniform(0, 2 * np.pi, 3)
        self.low = Filter("band", [90, 450])
        self.gust = Filter("band", [250, 900])

    def __call__(self, n: int, amount: float) -> np.ndarray:
        if amount <= 0.001:
            return np.zeros((n, 2))
        t = self.t + np.arange(n) / SR
        self.t = t[-1] + 1 / SR
        swell = 0.55 + 0.25 * np.sin(2 * np.pi * 0.071 * t + self.phase[0]) + 0.2 * np.sin(2 * np.pi * 0.13 * t + self.phase[1])
        swell = np.clip(swell, 0.1, 1.0)[:, None]
        pan = 0.5 + 0.3 * np.sin(2 * np.pi * 0.043 * t + self.phase[2])
        noise = self.rng.standard_normal((n, 2))
        air = self.low(noise) * swell + self.gust(noise) * swell ** 2 * 0.6
        air = air * np.stack([1.2 - pan, 0.2 + pan], axis=1)
        return air * 0.4 * amount


class Waves:
    """The sea for summer: a wave every eight or nine seconds, its wash rising and drawing back, over a low,
    steady rumble. Kept below 2.5 kHz: surf, not hiss."""

    def __init__(self, rng: np.random.Generator):
        self.rng, self.t = rng, 0.0
        self.period = rng.uniform(7.5, 9.5)
        self.wash = Filter("band", [180, 2200])
        self.rumble = Filter("low", 160)

    def __call__(self, n: int, amount: float) -> np.ndarray:
        if amount <= 0.001:
            return np.zeros((n, 2))
        t = self.t + np.arange(n) / SR
        self.t = t[-1] + 1 / SR
        cycle = (t / self.period) % 1.0
        rise = np.where(cycle < 0.35, (cycle / 0.35) ** 2, np.exp(-(cycle - 0.35) * 4.5))   # in, breaks, draws back
        side = np.stack([0.85 + 0.15 * np.sin(2 * np.pi * t / self.period), 0.85 - 0.15 * np.sin(2 * np.pi * t / self.period)], axis=1)
        noise = self.rng.standard_normal((n, 2))
        sea = self.wash(noise) * rise[:, None] * side + self.rumble(noise) * 0.5
        return sea * 0.25 * amount


class Master:
    """The last stage: the mix levelled, then `boost` (dB) driven into a compressor and a soft limiter, so it gets
    much louder without clipping, like a maximizer behind the volume knob."""

    def __init__(self):
        self.alpha = np.exp(-1 / (0.08 * SR))
        self.zi = np.zeros(1)

    def __call__(self, x: np.ndarray, boost_db: float) -> np.ndarray:
        g = 10 ** (boost_db / 20)
        x = x * g
        # compression: RMS over ~80 ms, 3:1 above -16 dBFS
        sq = np.maximum(x[:, 0] ** 2, x[:, 1] ** 2)
        env, self.zi = lfilter([1 - self.alpha], [1, -self.alpha], sq, zi=self.zi)
        rms = np.sqrt(np.maximum(env, 1e-12))
        thresh = 10 ** (-16 / 20)
        gain = np.where(rms > thresh, (thresh / rms) ** (1 - 1 / 3), 1.0)
        y = x * gain[:, None] * (1 + min(boost_db, 18) / 18 * 0.4)    # make-up gain grows with the boost
        # soft limiter: transparent below ~-3 dBFS, rounds off above, never past the ceiling
        ceiling = 0.97
        return ceiling * np.tanh(y / ceiling)
