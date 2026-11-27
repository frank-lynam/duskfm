"""The composer: what to play, bar by bar, from two dials.

style:  0 = lo-fi (jazzy 7ths and 9ths, swung, dusty) ... 0.5 = chillwave ... 1 = synthwave (minor, straight, neon)
energy: 0 = ambient (no drums, sparse) ... 1 = driving

Nothing here makes sound: it plans bars of events (who plays what, when, how hard) for the engine to render.
A seeded random generator drives every choice, so a seed replays a session and no seed never repeats.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field

NOTE_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"]
MAJOR = [0, 2, 4, 5, 7, 9, 11]
MINOR = [0, 2, 3, 5, 7, 8, 10]

QUALITY = {
    "maj": [0, 4, 7], "min": [0, 3, 7], "sus2": [0, 2, 7], "sus4": [0, 5, 7], "add9": [0, 4, 7, 14],
    "madd9": [0, 3, 7, 14], "maj7": [0, 4, 7, 11], "m7": [0, 3, 7, 10], "7": [0, 4, 7, 10],
    "maj9": [0, 4, 7, 11, 14], "m9": [0, 3, 7, 10, 14], "9": [0, 4, 7, 10, 14], "m11": [0, 3, 7, 10, 14, 17],
}

# Progressions: (semitones above the tonic, quality), one chord a bar, and the mode they're in.
FAMILIES = {
    "lofi": [
        ("major", [(2, "m9"), (7, "9"), (0, "maj9"), (9, "m7")]),              # ii V I vi
        ("major", [(5, "maj7"), (4, "m7"), (2, "m9"), (0, "maj7")]),           # IV iii ii I
        ("major", [(0, "maj7"), (9, "m9"), (2, "m7"), (7, "9")]),              # I vi ii V
        ("major", [(5, "maj9"), (7, "9"), (4, "m7"), (9, "m9")]),              # IV V iii vi
        ("minor", [(0, "m9"), (5, "m9"), (10, "9"), (3, "maj7")]),             # i iv VII III
        ("minor", [(0, "m11"), (8, "maj7"), (5, "m9"), (7, "m7")]),            # i VI iv v
    ],
    "chillwave": [
        ("major", [(0, "maj9"), (5, "maj9"), (0, "maj9"), (5, "maj9")]),       # the drifting I-IV
        ("major", [(9, "m7"), (5, "maj7"), (0, "add9"), (7, "sus4")]),         # vi IV I V
        ("major", [(0, "add9"), (4, "m7"), (5, "maj9"), (7, "sus2")]),
        ("minor", [(0, "madd9"), (8, "maj7"), (3, "maj7"), (10, "add9")]),
    ],
    "synthwave": [
        ("minor", [(0, "min"), (8, "maj"), (3, "maj"), (10, "maj")]),          # i VI III VII
        ("minor", [(0, "min"), (10, "maj"), (8, "maj"), (10, "maj")]),         # i VII VI VII
        ("minor", [(8, "maj"), (10, "maj"), (0, "min"), (0, "min")]),          # VI VII i
        ("minor", [(0, "min"), (5, "min"), (8, "maj"), (7, "maj")]),           # i iv VI V
        ("minor", [(0, "sus2"), (8, "add9"), (3, "add9"), (10, "sus4")]),
    ],
}

# How a keyboard player voices each chord: rootless where there's a 7th (the bass has the root), so no two notes rub
# a semitone apart. Semitones above the chord's root, as pitch classes; the voicer stacks them and picks the inversion.
VOICING = {
    "maj7": [4, 7, 11, 14], "maj9": [4, 7, 11, 14], "m7": [3, 7, 10, 14], "m9": [3, 7, 10, 14], "7": [4, 9, 10, 14],
    "9": [4, 9, 10, 14], "m11": [3, 10, 14, 17], "add9": [0, 4, 7, 14], "madd9": [0, 3, 7, 14],
    "maj": [0, 4, 7], "min": [0, 3, 7], "sus2": [0, 2, 7], "sus4": [0, 5, 7],
}

# The band: who can play what, by where the style dial is (lo, hi). Each section draws its own lead, its own
# accompaniment and sometimes a colour, so the line-up keeps changing; a lead never plays two sections running.
LEADS = {"felt": (0.0, 0.6), "guitar": (0.0, 0.55), "kalimba": (0.0, 0.45), "vibes": (0.15, 0.7), "bell": (0.35, 0.8),
         "eguitar": (0.3, 1.0), "lead": (0.6, 1.0)}
COMPS = {"felt": (0.0, 0.62), "organ": (0.0, 0.5), "pick": (0.0, 0.5), "strum": (0.05, 0.6), "poly": (0.55, 1.0)}
# How often each is picked, where it fits: the felt piano is the core of the lo-fi end; the organ a change of colour
WEIGHT = {"felt": 3.0, "organ": 0.8}
NAMES = {"keys": "electric piano", "felt": "felt piano", "organ": "organ", "guitar": "guitar", "kalimba": "kalimba", "vibes": "vibraphone", "bell": "bell",
         "eguitar": "electric guitar", "lead": "synth lead", "pick": "fingerpicked guitar", "strum": "strummed guitar",
         "poly": "polysynth", "ooh": "voices", "arp": "arpeggio"}

PRESETS = {   # name: (style, energy)
    "lofi": (0.0, 0.45), "chillhop": (0.12, 0.65), "chillwave": (0.5, 0.45),
    "synthwave": (0.92, 0.6), "nightdrive": (1.0, 0.85), "ambient": (0.45, 0.0),
}


def midi_hz(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


@dataclass
class Event:
    t: float            # seconds from the bar's start
    inst: str           # keys, pad, poly, arp, lead, bass, kick, snare, hat, rim, shaker
    note: float = 60    # MIDI note (drums ignore it)
    dur: float = 0.25   # seconds
    vel: float = 0.8
    pan: float = 0.0    # -1 left .. 1 right


@dataclass
class Bar:
    events: list[Event]
    seconds: float
    tempo: float
    style: float
    energy: float
    label: str           # what's playing, for the status line
    section: str
    texture: dict = field(default_factory=dict)   # rain and record dust (0..1), drifting section by section


@dataclass
class Section:
    family: str
    mode: str
    prog: list
    bars: int
    kind: str            # intro, groove, breakdown, lift
    drums: bool
    melody: bool
    arp: bool
    lead: bool
    motif: list = field(default_factory=list)
    lead_inst: str = "felt"
    comp: str = "felt"
    ooh: bool = False
    leads_to: int | None = None   # the next section's key, when it changes: this one's last bar leads into it


def family_weights(style: float) -> dict[str, float]:
    """How likely each family is at this style: lo-fi fades out as synthwave fades in, chillwave peaks between."""
    return {"lofi": max(0.0, 1 - style * 1.8) ** 1.2 + 0.02,
            "chillwave": max(0.0, 1 - abs(style - 0.5) * 2.4) + 0.02,
            "synthwave": max(0.0, style * 1.8 - 0.8) ** 1.2 + 0.02}


def style_name(style: float, energy: float) -> str:
    if energy < 0.12:
        return "ambient"
    if style < 0.3:
        return "chillhop" if energy > 0.6 else "lo-fi"
    if style < 0.7:
        return "chillwave"
    return "night drive" if energy > 0.78 else "synthwave"


class Composer:
    def __init__(self, seed: int | None = None, style: float = 0.0, energy: float = 0.45, drift: bool = False):
        self.seed = seed if seed is not None else random.SystemRandom().randrange(2 ** 31)
        self.r = random.Random(self.seed)
        self.style, self.energy, self.drift = style, energy, drift
        self.tonic = self.r.randrange(12)       # the major-key tonic; minor progressions use its relative minor
        self.section: Section | None = None
        self.bar_in_section = 0
        self.sections_done = 0
        self.voicing: list[int] = []
        self.tempo = self.pick_tempo()
        self.tempo_target = self.tempo          # tempo changes glide toward this, a little each bar
        self.skip = False
        self.family = None                      # a family of progressions holds for a few sections
        self.prev = None                        # the section before: who's coming in new (they fade in)
        self.pending_tonic = None               # a key change coming at the next section
        self.last_lead = None
        self.rain = 0.0                         # the weather: a rainy stretch comes and goes
        self.dust = 0.7                         # how worn the record is

    # --- the dials
    def pick_tempo(self) -> float:
        lo, hi = 72 + self.style * 22, 84 + self.style * 26        # lo-fi 72-84 .. synthwave 94-110
        return round(self.r.uniform(lo, hi) + self.energy * 4, 1)

    def drift_step(self):
        """--drift: the dials wander slowly, a little each section."""
        self.style = min(1.0, max(0.0, self.style + self.r.gauss(0, 0.07)))
        self.energy = min(1.0, max(0.05, self.energy + self.r.gauss(0, 0.08)))

    # --- sections
    def new_section(self) -> Section:
        r = self.r
        if self.drift:
            self.drift_step()
        self.prev = self.section
        if self.pending_tonic is not None:                   # the key change the last section led into
            self.tonic, self.pending_tonic = self.pending_tonic, None
            self.tempo_target = self.pick_tempo()            # and the tempo drifts there, bar by bar
        w = family_weights(self.style)
        if self.family is None or w[self.family] < 0.12 or r.random() < 0.3:   # a family holds a few sections
            self.family = r.choices(list(w), weights=list(w.values()))[0]
        family = self.family
        mode, prog = r.choice(FAMILIES[family])
        e = self.energy
        kinds = ["groove"] * 5 + ["breakdown"] * 2 + ["lift"] * 2 + (["intro"] if self.sections_done == 0 else [])
        kind = "intro" if self.sections_done == 0 else r.choice(kinds)
        drums = e > 0.12 and kind not in ("intro", "breakdown") and r.random() < 0.55 + e * 0.5
        sec = Section(family=family, mode=mode, prog=prog, bars=r.choice([8, 8, 16]), kind=kind, drums=drums,
                      melody=r.random() < 0.45 + 0.3 * (kind != "intro"),
                      arp=self.style > 0.45 and e > 0.25 and r.random() < 0.3 + self.style * 0.5,
                      lead=self.style > 0.6 and kind == "lift" and r.random() < 0.7)
        sec.motif = self.make_motif()
        if self.sections_done and r.random() < 0.25:         # now and then, the next section moves to a near key
            self.pending_tonic = (self.tonic + r.choice([5, 7])) % 12
            sec.leads_to = self.pending_tonic
        st = self.style
        fits = lambda table: {k: WEIGHT.get(k, 1.0) for k, (lo, hi) in table.items() if lo <= st <= hi}
        pick = lambda d: r.choices(sorted(d), weights=[d[k] for k in sorted(d)])[0]
        leads = fits(LEADS)
        if self.last_lead in leads and len(leads) > 1:
            del leads[self.last_lead]                        # a new voice for the tune each section
        sec.lead_inst = pick(leads) if leads else "lead"
        if sec.lead:
            sec.lead_inst = "lead"
        self.last_lead = sec.lead_inst
        comps = fits(COMPS)
        if sec.lead_inst == "guitar":                        # a guitar tune over keys, not over more guitar
            comps.pop("pick", None)
            comps.pop("strum", None)
        sec.comp = pick(comps) if comps else ("poly" if st > 0.5 else "felt")
        sec.ooh = st > 0.3 and r.random() < 0.25 + 0.2 * (kind in ("breakdown", "lift"))
        # the weather and the record drift: a rainy stretch now and then (more at the lo-fi end), the dust comes and goes
        if self.rain > 0.05:
            self.rain = 0.0 if r.random() < 0.55 else min(0.6, self.rain + r.uniform(-0.1, 0.1))
        elif r.random() < 0.15 * (1.2 - st):
            self.rain = r.uniform(0.25, 0.5)
        self.dust = min(1.3, max(0.3, self.dust + r.gauss(0, 0.25)))
        self.sections_done += 1
        return sec

    def make_motif(self) -> list[tuple[float, float, int]]:
        """Two bars of melody shape: (beat, length in beats, scale-step move). Fitted to each chord as it's played."""
        r, out, beat = self.r, [], 0.0
        sparse = 0.6 - self.energy * 0.3
        while beat < 8:
            if r.random() < sparse:
                beat += r.choice([0.5, 1.0, 1.5])
                continue
            length = r.choice([0.5, 0.5, 1.0, 1.0, 1.5, 2.0] if self.style < 0.5 else [0.5, 0.5, 0.5, 1.0, 1.0])
            out.append((beat, min(length, 8 - beat), r.choice([-1, -1, -1, 1, 1, 1, 0, 2, -2])))   # mostly steps
            beat += length
        if out:                                              # a phrase ends on a held note
            b, length, move = out[-1]
            out[-1] = (b, max(length, min(2.0, 8 - b)), move)
        return out

    # --- one bar
    def next_bar(self) -> Bar:
        if self.section is None or self.bar_in_section >= self.section.bars or self.skip:
            self.section, self.bar_in_section, self.skip = self.new_section(), 0, False
        s, i = self.section, self.bar_in_section
        self.bar_in_section += 1
        tonic = self.tonic if s.mode == "major" else (self.tonic + 9) % 12
        degree, quality = s.prog[i % len(s.prog)]
        root = tonic + degree
        if s.leads_to is not None and i == s.bars - 1:       # the last bar: the new key's dominant, leading into it
            root, quality = s.leads_to + 7, "7"
        step = max(-1.5, min(1.5, self.tempo_target - self.tempo))   # tempo glides, never jumps
        self.tempo = round(self.tempo + step, 1)
        beat = 60.0 / self.tempo
        p = self.prev
        def entering(new, old):                               # a newcomer fades in over two bars
            return 1.0 if p is None or new == old else min(1.0, 0.35 + 0.65 * i / 2)
        st, e, r = self.style, self.energy, self.r
        swing = 0.0 if st > 0.55 else (0.62 - 0.5) * (1 - st / 0.55)           # lo-fi swings its 8ths
        ev: list[Event] = []

        def at(b: float) -> float:                                              # beat -> seconds, swung and loose
            frac = b % 1.0
            if abs(frac - 0.5) < 1e-6:
                b += swing
            return max(0.0, b * beat + r.gauss(0, 0.008 * (1 - st)))

        # chords: voiced close to the last chord, in the middle of the keyboard
        tones = [root + q for q in QUALITY[quality]]
        voicing = self.voice(tones, root, quality)
        keys_inst = s.comp
        fade_in = min(1.0, (i + 1) / 4) if s.kind == "intro" else 1.0
        comp_fade = fade_in * entering(s.comp, p and p.comp)
        if s.comp in ("pick", "strum"):
            ev += self.guitar_part(at, beat, voicing, s.comp, e, comp_fade)
        elif st < 0.8 or r.random() < 0.5:                                     # the keys: lo-fi's heart
            hits = [0.0] if e < 0.4 or st > 0.62 else r.choice([[0.0], [0.0, 2.5], [0.0, 1.5], [0.0, 3.5]])
            for k, hb in enumerate(hits):
                length = (4 - hb if k == len(hits) - 1 else hits[k + 1] - hb) * beat
                for n, note in enumerate(voicing):                            # a lazy roll on the keys
                    ev.append(Event(at(hb) + n * (0.018 if keys_inst in ("keys", "felt") else 0.004), keys_inst, note,
                                    length * 0.98, (0.55 + r.random() * 0.15) * comp_fade * (0.85 if k else 1), pan=(n - 1.5) * 0.15))
        if s.ooh:                                                              # voices: a soft "ooh" on the chord
            for n, note in enumerate(voicing[1:4]):
                ev.append(Event(0.05 * n, "ooh", note, 4 * beat, 0.3 * fade_in * entering(True, p and p.ooh), pan=(n - 1) * 0.5))
        if st > 0.25 or e < 0.2:                                               # pads: the haze
            for n, note in enumerate(voicing[:4]):
                ev.append(Event(0.0, "pad", note, 4 * beat,
                                0.42 * fade_in * (0.5 + st * 0.7), pan=(n - 1.5) * 0.4))
        # bass
        bass_root = 36 + (root % 12)
        if bass_root > 43:
            bass_root -= 12
        if e > 0.08:
            if st > 0.7 and e > 0.35:                                          # synthwave: driving 8ths
                for k in range(8):
                    ev.append(Event(at(k * 0.5), "bass", bass_root + (12 if k % 4 == 3 and e > 0.7 else 0), beat * 0.42, 0.75 + 0.1 * (k % 2 == 0)))
            else:
                ev.append(Event(at(0), "bass", bass_root, beat * (2.5 if st < 0.4 else 3.5), 0.85))
                if e > 0.3:
                    nxt = s.prog[(i + 1) % len(s.prog)][0] + tonic
                    approach = 36 + (nxt % 12) + r.choice([-1, 1, 0]) - (12 if 36 + (nxt % 12) > 43 else 0)
                    ev.append(Event(at(r.choice([2.5, 3.0, 3.5])), "bass", r.choice([bass_root + 7, approach]), beat * 0.9, 0.7))
        # drums
        if s.drums and not (s.kind == "lift" and i == s.bars - 1 and r.random() < 0.5):
            kit = self.drums(at, beat, i, s)
            if p is not None and not p.drums and i < 2:      # drums coming back: kick and hats first, softly
                kit = [Event(d.t, d.inst, d.note, d.dur, d.vel * (0.55 + 0.25 * i), d.pan) for d in kit
                       if i > 0 or d.inst != "snare"]
            ev += kit
        # melody: the motif, fitted to this chord
        if s.melody and e > 0.05:
            if st < 0.7:                                     # lo-fi to chillwave: the pentatonic, the notes that can't go wrong
                scale = [tonic + x for x in ((0, 2, 4, 7, 9) if s.mode == "major" else (0, 3, 5, 7, 10))]
            else:
                scale = [(tonic + x) for x in (MAJOR if s.mode == "major" else MINOR)]
            tune = self.melody(at, beat, i, s, scale, tones, s.lead_inst)
            lf = entering(s.lead_inst, p and p.melody and p.lead_inst)
            ev += [Event(m.t, m.inst, m.note, m.dur, m.vel * lf, m.pan) for m in tune]
        if s.arp:
            af = entering(True, p and p.arp)
            ev += [Event(a.t, a.inst, a.note, a.dur, a.vel * af, a.pan) for a in self.arp(beat, voicing, e)]
        band = [NAMES[s.lead_inst]] if s.melody and e > 0.05 else []
        band += [NAMES[s.comp]] if NAMES[s.comp] not in band else []
        band += ["voices"] if s.ooh else []
        band += ["arpeggio"] if s.arp else []
        band += ["rain"] if self.rain > 0.05 else []
        label = (f"{style_name(st, e)} · {round(self.tempo)} BPM · {NOTE_NAMES[tonic % 12]} {s.mode} · "
                 + ", ".join(band))
        return Bar(events=ev, seconds=4 * beat, tempo=self.tempo, style=st, energy=e, label=label, section=s.kind,
                   texture={"rain": self.rain, "dust": self.dust})

    def guitar_part(self, at, beat, voicing, how, e, fade) -> list[Event]:
        """The chord on guitar: fingerpicked (bass, then the strings above, in a rolling pattern) or strummed."""
        r, ev = self.r, []
        strings = sorted(voicing)
        low = strings[0] - 12 if strings[0] - 12 >= 45 else strings[0]
        if how == "pick":
            order = [low, strings[1], strings[2 % len(strings)], strings[-1], low, strings[2 % len(strings)], strings[1], strings[-1]]
            for k, note in enumerate(order):
                if e < 0.35 and k % 2:
                    continue
                ev.append(Event(at(k * 0.5), "guitar", note, beat * 1.4, (0.55 if k % 4 == 0 else 0.4) * fade * (0.9 + r.random() * 0.2),
                                pan=-0.2 + 0.1 * (k % 4)))
        else:
            hits = [(0, 1), (1.5, -1), (2.5, 1), (3, -1)] if e > 0.45 else [(0, 1), (2, 1)]
            for b, way in hits:                              # down strokes low to high, up strokes high to low, softer
                notes = ([low] + strings) if way > 0 else strings[::-1]
                for n, note in enumerate(notes):
                    ev.append(Event(at(b) + n * 0.012, "guitar", note, beat * 1.2,
                                    (0.42 if way > 0 else 0.28) * fade * (0.9 + r.random() * 0.2), pan=0.15))
        return ev

    def voice(self, tones: list[int], root: int | None = None, quality: str | None = None) -> list[int]:
        """The chord as a keyboard player would voice it (VOICING): stacked close, in whichever inversion has no
        two notes a semitone apart and sits nearest the last chord (smooth voice leading), between E3 and C6."""
        pcs = sorted({(root + i) % 12 for i in VOICING[quality]}) if quality in VOICING else sorted({t % 12 for t in tones})
        center = sum(self.voicing) / len(self.voicing) if self.voicing else 58
        best, best_score = None, 1e9
        for k in range(len(pcs)):
            order = pcs[k:] + pcs[:k]
            for base in range(45, 66):                            # the lowest note: A2 up to F4
                if base % 12 != order[0]:
                    continue
                stack = [base]
                for pc in order[1:]:
                    nxt = stack[-1] + 1
                    while nxt % 12 != pc:
                        nxt += 1
                    stack.append(nxt)
                gaps = [b - a for a, b in zip(stack, stack[1:])]
                if stack[0] < 50 or stack[-1] > 74 or 1 in gaps:     # D3..D5: where lo-fi keys sit
                    continue
                mean = sum(stack) / len(stack)
                score = abs(mean - center) + abs(mean - 59) * 0.35 + (stack[-1] - stack[0]) * 0.05   # near the last, around B3
                if score < best_score:
                    best, best_score = stack, score
        self.voicing = best or sorted(60 + p for p in pcs)
        return self.voicing

    def drums(self, at, beat, i, s) -> list[Event]:
        r, st, e, ev = self.r, self.style, self.energy, []
        fill = i % 4 == 3 and e > 0.5 and r.random() < 0.5
        if st < 0.35:                                        # lo-fi boom-bap: lazy kick, snare on 2 and 4, swung hats
            for b in [0, r.choice([1.5, 1.75, 2.5]), r.choice([2.5, 3.25])] if e > 0.4 else [0, 2.5]:
                ev.append(Event(at(b), "kick", vel=0.85))
            for b in (1, 3):
                ev.append(Event(at(b) + 0.012, "snare", vel=0.7))
            if e > 0.5 and r.random() < 0.4:
                ev.append(Event(at(3.75), "snare", vel=0.25))     # a ghost note
            step = 0.5 if e < 0.75 else 0.25
            for k in range(int(4 / step)):
                ev.append(Event(at(k * step), "hat", vel=(0.45 if k % 2 == 0 else 0.25) * (0.8 + r.random() * 0.4)))
        elif st < 0.7:                                       # chillwave: soft kick, rim, shaker
            for b in (0, 2) if e < 0.6 else (0, 1.5, 2):
                ev.append(Event(at(b), "kick", vel=0.65))
            for b in (1, 3):
                ev.append(Event(at(b), "rim", vel=0.5))
            for k in range(16 if e > 0.35 else 8):
                ev.append(Event(at(k * (0.25 if e > 0.35 else 0.5)), "shaker", vel=0.18 + 0.12 * (k % 2 == 0)))
        else:                                                # synthwave: punchy kick, big snare, straight hats
            for b in (range(4) if e > 0.6 else (0, 2)):
                ev.append(Event(at(b), "kick", vel=0.95))
            for b in (1, 3):
                ev.append(Event(at(b), "snare", vel=0.85))
            for k in range(8 if e < 0.8 else 16):
                ev.append(Event(at(k * (0.5 if e < 0.8 else 0.25)), "hat", vel=0.3 + 0.15 * (k % 2 == 1)))
        if fill:
            for b in (3.0, 3.25, 3.5, 3.75):
                ev.append(Event(at(b), "snare", vel=0.35 + (b - 3) * 0.5))
        return ev

    def melody(self, at, beat, i, s, scale, chord, inst) -> list[Event]:
        r, ev = self.r, []
        half = (i % 2) * 4                                   # which bar of the two-bar motif
        pitch = getattr(self, "_mel", 67)
        chord_pcs = {c % 12 for c in chord}
        pool = sorted({p + 12 * o for p in scale for o in range(3, 8) if 60 <= p + 12 * o <= 76})   # C4..E5: a singer's range
        for b, length, move in s.motif:
            if not (half <= b < half + 4):
                continue
            idx = min(range(len(pool)), key=lambda k: abs(pool[k] - pitch))
            idx = max(0, min(len(pool) - 1, idx + move))
            note = pool[idx]
            if b % 1 == 0:                                   # on the beat: land on a chord tone
                near = [p for p in pool if p % 12 in chord_pcs]
                note = min(near, key=lambda p: abs(p - note)) if near else note
            pitch = note
            if r.random() < 0.12:                            # vary it: no repetition is quite the same
                continue
            ev.append(Event(at(b - half), inst, note, length * beat * 0.95, 0.5 + r.random() * 0.2, pan=r.uniform(-0.3, 0.3)))
        self._mel = pitch
        return ev

    def arp(self, beat, voicing, e) -> list[Event]:
        notes = sorted(voicing) + [sorted(voicing)[0] + 12]       # within the chord, plus its root on top
        step = 0.25 if e > 0.45 else 0.5
        pattern = notes + notes[-2:0:-1]
        return [Event(k * step * beat, "arp", pattern[k % len(pattern)], step * beat * 0.8, 0.32, pan=0.35 * (1 if k % 2 else -1))
                for k in range(int(4 / step))]
