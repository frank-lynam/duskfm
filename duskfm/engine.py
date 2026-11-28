"""The engine: the composer's bars rendered to audio, block by block, with the effects that make lo-fi lo-fi and
synthwave shine, both following the style dial.
"""
from __future__ import annotations

import numpy as np

from . import synth
from .compose import Bar, Composer
from .fx import Chorus, Dust, Filter, Master, Rain, Reverb, Tape, Waves, Wind
from .synth import SR

BUS_OF = {"felt": "keys", "organ": "keys", "poly": "keys", "ebass": "bass", "lead": "melo", "arp": "melo", "pad": "pad", "bass": "bass",
          "guitar": "keys", "eguitar": "melo", "ooh": "pad",
          "kick": "drums", "snare": "drums", "hat": "drums", "rim": "drums", "shaker": "drums"}
DUCK = {"keys": 0.15, "pad": 0.22, "melo": 0.1, "bass": 0.22}                 # how far each gives way to the kick (gently)
DRIVE = 0.55                                                                 # into the tape: hot enough to warm, not to squash
MUD = 0.5                                                                    # the 150-420 Hz cut on keys and pads
SENDS = {"keys": .22, "pad": .5, "melo": .42, "drums": .06, "bass": 0.0}     # reverb sends, before the style adds more


class Bus:
    """Notes land here at their times; what rings past the end of a bar carries into the next."""

    def __init__(self):
        self.buf = np.zeros((0, 2))

    def add(self, mono: np.ndarray, at: int, pan: float, gain: float = 1.0):
        end = at + len(mono)
        if end > len(self.buf):
            self.buf = np.concatenate([self.buf, np.zeros((end - len(self.buf), 2))])
        ang = (np.clip(pan, -1, 1) + 1) * np.pi / 4                         # equal-power panning
        self.buf[at:end, 0] += mono * np.cos(ang) * gain
        self.buf[at:end, 1] += mono * np.sin(ang) * gain

    def take(self, n: int) -> np.ndarray:
        if len(self.buf) < n:
            self.buf = np.concatenate([self.buf, np.zeros((n - len(self.buf), 2))])
        out, self.buf = self.buf[:n], self.buf[n:]
        return out


class Glue:
    """Gentle compression for the keys (the piano, the organ, the guitar's chords and the piano's tunes): a struck
    or plucked note's first instant (a string's prompt sound) jabbed out of the mix by 10-12 dB; this rounds
    anything more than ~4 dB over the part's own running level by 3:1, quickly in, slowly out, so a strike sits in
    the music. Its state runs on from bar to bar."""
    BLOCK = 64

    def __init__(self):
        self.env, self.avg, self.gain = 0.0, 1e-6, 1.0

    def __call__(self, x: np.ndarray) -> np.ndarray:
        n = len(x)
        if n == 0:
            return x
        k = -(-n // self.BLOCK)
        pad = np.zeros((k * self.BLOCK, 2))
        pad[:n] = x
        blocks = pad.reshape(k, self.BLOCK, 2)
        peak, ms = np.abs(blocks).max(axis=(1, 2)), (blocks ** 2).mean(axis=(1, 2))
        att, rel, slow = np.exp(-self.BLOCK / (0.003 * SR)), np.exp(-self.BLOCK / (0.15 * SR)), np.exp(-self.BLOCK / (3.0 * SR))
        gains = np.empty(k)
        env, avg = self.env, self.avg
        for i in range(k):
            env = att * env + (1 - att) * peak[i] if peak[i] > env else rel * env + (1 - rel) * peak[i]
            avg = slow * avg + (1 - slow) * ms[i]
            thr = np.sqrt(avg) * 2.2                                  # about 4 dB above the running level (a peak's)
            gains[i] = (env / thr) ** (1 / 3 - 1) if env > thr else 1.0
        self.env, self.avg = env, avg
        curve = np.interp(np.arange(k * self.BLOCK), np.arange(k) * self.BLOCK + self.BLOCK / 2, gains, left=self.gain)[:n]
        self.gain = gains[-1]
        return x * curve[:, None]


class Engine:
    def __init__(self, composer: Composer, rain: float = 0.0, boost: float = 0.0, dust: float | None = None):
        self.c = composer
        rng = np.random.default_rng(composer.seed)
        synth.seed_noise(composer.seed)
        self.rain, self.boost, self.dust_override = rain, boost, dust
        self.buses = {k: Bus() for k in ("keys", "pad", "melo", "drums", "bass")}
        self.reverb, self.tape, self.chorus = Reverb(rng), Tape(rng), Chorus()
        self.dust, self.rainbed, self.master = Dust(rng), Rain(rng), Master()
        self.beds = {"wind": Wind(rng), "waves": Waves(rng)}   # a mood's air
        self.warm = Filter("low", 6000)
        self.drum_tone = Filter("low", 9000)
        self.lowcut = Filter("high", 28)
        self.keytone = Filter("low", 3000, order=1)     # lo-fi's keys are muffled, as if sampled off an old record
        self.mud = Filter("band", [150, 420], order=1)     # where chords, pads and bass pile up: the keys give way
        self.duck = np.zeros(0)              # how far the kick is pushing the band down, sample by sample
        self.glue = Glue()                   # the keys only: the arpeggio and synth lead keep their edge
        self.label, self.section = "", ""
        self.level = 1.0                     # the slow automatic level: every style about equally loud
        self.tex = {"rain": 0.0, "dust": 1.0, "wind": 0.0, "waves": 0.0}   # the drifting textures, as they are now (they glide)
        self.tone, self.room = 0.0, 1.0      # a mood's brightness (Hz) and reverb (factor), as they are now (they glide)

    def render_bar(self) -> np.ndarray:
        bar: Bar = self.c.next_bar()
        self.label, self.section = bar.label, bar.section
        st = bar.style
        n = int(round(bar.seconds * SR))
        beat = bar.seconds / 4
        for e in bar.events:
            mono = synth.render(e.inst, e.note, e.dur, e.vel, st)
            bus = self.buses[BUS_OF[e.inst]]
            at = int(e.t * SR)
            bus.add(mono, at, e.pan)
            if e.inst == "kick":
                self.pump(at, e.vel)
            if e.inst in ("lead", "arp"):                                  # dotted-8th echoes
                for k, g in ((1, .32), (2, .15)):
                    bus.add(synth.lowpass(mono, 2000), at + int(k * 0.75 * beat * SR), -e.pan if k == 1 else e.pan, g)
        mix = {k: b.take(n) for k, b in self.buses.items()}
        # the band breathes with the kick (the sidechain every beat-maker reaches for): room for the drum, and a pulse
        if len(self.duck) < n:
            self.duck = np.concatenate([self.duck, np.zeros(n - len(self.duck))])
        duck, self.duck = self.duck[:n, None], self.duck[n:]
        for k, depth in DUCK.items():
            mix[k] = mix[k] * (1 - min(0.75, depth * (1 + st * 0.5)) * duck)      # synthwave pumps harder
        both = mix["keys"] + mix["pad"]
        cut = self.mud(both) * MUD
        self.keytone.set(1300 + st * 6100)                  # lo-fi muffles its keys (real lo-fi tracks are darker here)
        mix["keys"] = self.keytone(mix["keys"] - cut)                       # (the pad's share comes out here too)
        mix["keys"] = self.glue(mix["keys"])          # the piano's (and guitar's, organ's) strikes sit in, not jab
        # each bus, then the room
        lofi = max(0.0, 1 - st / 0.45)
        mix["drums"] = self.crush(self.drum_tone_for(st, mix["drums"]), lofi * 0.25)    # a little: crushing adds a fizz
        mix["pad"] = self.chorus(mix["pad"] + mix["keys"] * 0.0, 0.3 + st * 0.5)
        # the drums and the bass carry it; the chords sit behind them
        level = {"keys": 0.7, "pad": 0.6 + st * 0.1, "melo": 0.7, "drums": 1.0 - st * 0.05, "bass": 0.8 - st * 0.15}
        dry = sum(mix[k] * level[k] for k in mix)
        send = sum(mix[k] * level[k] * (SENDS[k] + st * 0.18 * (k != "bass")) for k in mix)
        wet = self.reverb(send)
        # a mood's room and tone come on over a few bars, never at a jump
        self.room += (bar.texture.get("room", 1.0) - self.room) * 0.2
        self.tone += (bar.texture.get("tone", 0.0) - self.tone) * 0.2
        out = dry + wet * (0.32 + st * 0.35) * self.room                      # close and warm, not a cathedral
        # the tape and the air: dark, warbly and dusty at the lo-fi end; clear and bright at the synthwave end
        self.warm.set(max(1800.0, 4200 + (st ** 1.4) * 3800 + self.tone))   # never shrill, even at synthwave
        out = self.warm(out)
        out = self.tape(out, 0.15 + lofi * 0.85)
        out = np.tanh(out * DRIVE * (1.0 + lofi * 0.3)) / DRIVE          # a little tape saturation: the peaks round off
        # the record's dust and the weather drift with the composer (glides, never jumps); your rain is the least it gets
        ramp = np.linspace(0, 1, n)[:, None]
        tex = {k: (self.tex[k], bar.texture.get(k, self.tex[k])) for k in self.tex}
        dust = self.dust_override if self.dust_override is not None else 0.25 + lofi * 0.75
        d0, d1 = tex["dust"]
        out = out + self.dust(n, dust) * (d0 + (d1 - d0) * ramp)
        r0, r1 = max(self.rain, tex["rain"][0]), max(self.rain, tex["rain"][1])
        if max(r0, r1) > 0.001:
            out = out + self.rainbed(n, 1.0) * (r0 + (r1 - r0) * ramp)
        for k, bed in self.beds.items():                                   # the season's air: wind, or the sea
            a0, a1 = tex[k]
            if max(a0, a1) > 0.001:
                out = out + bed(n, 1.0) * (a0 + (a1 - a0) * ramp)
        self.tex = {k: v[1] for k, v in tex.items()}
        out = self.lowcut(out) * 0.65
        rms = float(np.sqrt((out ** 2).mean())) + 1e-9
        want = float(np.clip(10 ** (-18 / 20) / rms, 0.4, 4.0))           # aim at -18 dBFS
        # down quickly when it's loud, up slowly when it's quiet: a breakdown stays a breakdown, not turned back up
        start, self.level = self.level, self.level + (want - self.level) * (0.5 if want < self.level else 0.12)
        out = out * np.linspace(start, self.level, n)[:, None]
        return self.master(out, self.boost)

    def pump(self, at: int, vel: float):
        """A kick at this sample: the others dip within a few milliseconds and swell back over a fifth of a second."""
        a, h, r = int(0.004 * SR), int(0.03 * SR), int(0.2 * SR)
        shape = np.concatenate([np.linspace(0, 1, a), np.ones(h), 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, r))]) * min(1.0, vel * 1.2)
        end = at + len(shape)
        if end > len(self.duck):
            self.duck = np.concatenate([self.duck, np.zeros(end - len(self.duck))])
        self.duck[at:end] = np.maximum(self.duck[at:end], shape)

    def drum_tone_for(self, st: float, x: np.ndarray) -> np.ndarray:
        self.drum_tone.set(6500 if st < 0.35 else 8000)
        return self.drum_tone(x)

    def crush(self, x: np.ndarray, amount: float) -> np.ndarray:
        """Lo-fi drums: fewer bits and a lower sample rate, blended in."""
        if amount <= 0.01:
            return x
        hold = 3
        held = np.repeat(x[::hold], hold, axis=0)[: len(x)]
        bits = 2 ** 9
        crushed = np.round(held * bits) / bits
        return x * (1 - amount) + crushed * amount
