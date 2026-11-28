"""The composer: what to play, bar by bar, from two dials.

style:  0 = lo-fi (jazzy 7ths and 9ths, swung, dusty) ... 0.5 = chillwave ... 1 = synthwave (minor, straight, neon)
energy: 0 = ambient (no drums, sparse) ... 1 = driving

Nothing here makes sound: it plans bars of events (who plays what, when, how hard) for the engine to render.
A seeded random generator drives every choice, so a seed replays a session and no seed never repeats.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field
from functools import lru_cache
from itertools import combinations, product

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
        ("major", [(0, "maj"), (7, "maj"), (9, "min"), (5, "maj")], "sunny"),  # I V vi IV: a sunset drive
        ("major", [(5, "add9"), (7, "sus4"), (9, "min"), (0, "add9")], "sunny"),
    ],
}

# How a keyboard player voices each chord: rootless where there's a 7th (the bass has the root), so no two notes rub
# a semitone apart. Semitones above the chord's root, as pitch classes; the voicer stacks them and picks the inversion.
VOICING = {
    "maj7": [4, 7, 11, 14], "maj9": [4, 7, 11, 14], "m7": [3, 7, 10, 14], "m9": [3, 7, 10, 14], "7": [4, 9, 10, 14],
    "9": [4, 9, 10, 14], "m11": [3, 10, 14, 17], "add9": [0, 4, 7, 14], "madd9": [0, 3, 7, 14],
    "maj": [0, 4, 7], "min": [0, 3, 7], "sus2": [0, 2, 7], "sus4": [0, 5, 7],
}

# The guitar plays shapes a guitarist would finger: standard tuning, the root on the A or D string, every note
# within four frets (or open), the 3rd and 7th always there; the chord's notes as they fall on the strings.
TUNING = (40, 45, 50, 55, 59, 64)                     # E2 A2 D3 G3 B3 E4


@lru_cache(maxsize=None)
def guitar_shapes(root: int, quality: str) -> tuple:
    """Every playable shape of the chord (rooted on the A or D string, at most one string muted above the
    root, no two notes a semitone apart, top note no higher than C5), best first, as (fret position, notes)."""
    iv = QUALITY[quality][:4]
    chord = {(root + i) % 12 for i in iv}
    need = {(root + i) % 12 for i in iv if i in (3, 4, 10, 11)} | {root % 12}
    found = {}
    for pos in range(0, 10):
        frets = range(max(1, pos), pos + 4)
        for low in (1, 2):                            # the root on the A string or the D string
            per = []
            for k in range(low, 6):
                notes = sorted({TUNING[k] + f for f in ([0] if pos <= 2 else []) + list(frets) if (TUNING[k] + f) % 12 in chord})
                per.append(notes + ([None] if k > low else []))
            for pick in product(*per):
                if pick[0] % 12 != root % 12:
                    continue
                played = [n for n in pick if n is not None]
                mutes = len(pick) - len(played)
                if mutes > 1 or len(played) < 4 or played[-1] > 72 or not 44 <= played[0] <= 56:
                    continue
                if not need <= {n % 12 for n in played} or any(b - a == 1 for a, b in combinations(sorted(played), 2)):
                    continue
                fretted = [n - TUNING[low + j] for j, n in enumerate(pick) if n is not None and n - TUNING[low + j] > 0]
                score = (len(chord - {n % 12 for n in played}) * 2 + mutes * 1.5 - len(played) * 0.5
                         + (max(fretted) - min(fretted) if fretted else 0) * 0.3 + pos * 0.05)
                key = tuple(played)
                if key not in found or score < found[key][0]:
                    found[key] = (score, pos)
    return tuple((pos, notes) for notes, (score, pos) in sorted(found.items(), key=lambda kv: kv[1][0])[:8])


# The band: who can play what, by where the style dial is (lo, hi). Each section draws its own lead, its own
# accompaniment and sometimes a colour, so the line-up keeps changing; a lead never plays two sections running.
# Nothing high or glassy (the household dislikes high-pitched, sharp sounds: the kalimba, vibraphone and bell went).
LEADS = {"felt": (0.0, 0.7), "guitar": (0.0, 0.6), "organ": (0.0, 0.5), "eguitar": (0.3, 1.0), "lead": (0.55, 1.0)}
COMPS = {"felt": (0.0, 0.62), "organ": (0.0, 0.5), "pick": (0.0, 0.5), "strum": (0.05, 0.6), "poly": (0.55, 1.0)}
# How often each is picked, where it fits: the felt piano is the core of the lo-fi end; the organ a change of colour
WEIGHT = {"felt": 3.0, "organ": 0.8}

NAMES = {"felt": "felt piano", "organ": "organ", "guitar": "guitar",
         "eguitar": "electric guitar", "lead": "synth lead", "pick": "fingerpicked guitar", "strum": "strummed guitar",
         "poly": "polysynth", "ooh": "voices", "arp": "arpeggio"}

PRESETS = {   # name: (style, energy)
    "lofi": (0.0, 0.45), "chillhop": (0.12, 0.65), "chillwave": (0.5, 0.45),
    "synthwave": (0.92, 0.6), "nightdrive": (1.0, 0.85), "ambient": (0.45, 0.0),
}


# Moods lay over whatever the dials say: at any style and energy, a season leans the harmony (major or minor, the
# chords' colour), the pace, who plays, how busy the drums are, the room, the tone and the weather its way.
#   major: how often a song is in a major key (0.5 = as the style has it); colour: chord swaps, half the time;
#   tempo: a factor; lean: added to the energy the band arranges by (not the dial); band: how often each plays;
#   voices, arp: how often they join; showers: the chance a section is rainy, and how hard; air: a bed of wind or
#   waves (its level); tone: Hz added to the master's warm filter; room: reverb, as a factor; dust: added.
MOODS = {
    "spring": {"major": 0.8, "colour": {"maj7": "add9", "maj9": "add9", "m9": "m7", "min": "madd9"}, "tempo": 1.04,
               "lean": 0.05, "band": {"guitar": 2.0, "pick": 2.2, "felt": 1.2, "organ": 0.6}, "voices": 0.8, "arp": 1.4,
               "showers": (0.3, 0.15, 0.3), "air": {}, "tone": 400, "room": 1.0, "dust": -0.15},
    "summer": {"major": 0.9, "colour": {"m11": "m9", "min": "madd9", "sus4": "add9"}, "tempo": 1.06,
               "lean": 0.1, "band": {"strum": 2.4, "eguitar": 1.8, "guitar": 1.5, "organ": 1.4}, "voices": 0.6, "arp": 1.2,
               "showers": (0.0, 0, 0), "air": {"waves": 0.5}, "tone": 700, "room": 0.85, "dust": -0.3},
    "fall": {"major": 0.3, "colour": {"maj9": "maj7", "add9": "maj7", "9": "7"}, "tempo": 0.95,
             "lean": -0.05, "band": {"felt": 1.4, "guitar": 1.6, "pick": 1.8, "organ": 1.3, "eguitar": 0.6, "lead": 0.7},
             "voices": 1.0, "arp": 0.6, "showers": (0.3, 0.2, 0.4), "air": {"wind": 0.35}, "tone": -500, "room": 1.1, "dust": 0.2},
    "winter": {"major": 0.25, "colour": {"m9": "m11", "maj7": "sus2", "add9": "sus2", "7": "sus4", "9": "sus4"}, "tempo": 0.9,
               "lean": -0.15, "band": {"felt": 1.8, "organ": 1.2, "poly": 1.2, "strum": 0.4, "eguitar": 0.5}, "voices": 1.8,
               "arp": 0.5, "showers": (0.0, 0, 0), "air": {"wind": 0.6}, "tone": -900, "room": 1.5, "dust": 0.05},
}
NO_MOOD = {"major": 0.5, "colour": {}, "tempo": 1.0, "lean": 0.0, "band": {}, "voices": 1.0, "arp": 1.0,
           "showers": None, "air": {}, "tone": 0, "room": 1.0, "dust": 0.0}


# Grooves are loops: a song picks one two-bar kick pattern (beats) and keeps it, the way a beat is made.
KICKS = {
    "lofi": [([0, 2.5], [0, 2.5, 3.5]), ([0, 1.5, 2.5], [0, 2.5]), ([0, 2.5], [0, 1.75, 2.5]),
             ([0, 0.75, 2.5], [0, 2.5]), ([0, 2], [0, 2.5]), ([0, 1.5], [0, 1.5, 2.5])],
    "soft": [([0, 2.5], [0, 2.5]), ([0, 2], [0, 2.5]), ([0], [0, 2.5])],
    "chill": [([0, 2], [0, 2]), ([0, 1.5, 2], [0, 2]), ([0, 2], [0, 2, 3.5]), ([0, 2.5], [0, 1.5, 2.5])],
    "synth": [([0, 2], [0, 2, 3.5]), ([0, 1.5, 2], [0, 1.5, 2, 3.5]), ([0, 2], [0, 2])],
    "four": [([0, 1, 2, 3], [0, 1, 2, 3])],
}
HATS = {   # (beat, how hard), one bar
    "4": [(k, 0.36) for k in range(4)],
    "8": [(k * 0.5, 0.42 if k % 2 == 0 else 0.26) for k in range(8)],
    "off": [(k * 0.5, 0.22 if k % 2 == 0 else 0.4) for k in range(8)],
    "8+": [(k * 0.5, 0.42 if k % 2 == 0 else 0.26) for k in range(8)] + [(3.75, 0.18)],
    "skip": [(0.5, 0.3), (1, 0.4), (1.5, 0.28), (2.5, 0.3), (3, 0.4), (3.5, 0.28)],
    "16": [(k * 0.25, (0.42, 0.13, 0.27, 0.13)[k % 4]) for k in range(16)],
}
# A tune is a four-bar phrase: it says something, answers it, says it again over the new chord, and comes to rest.
# These are the rhythms of one bar, as (beat, length in beats).
STATEMENTS = [
    [(0, 1.5), (1.5, 0.5), (2, 1.5)],
    [(0, 1), (1, 0.5), (1.5, 1), (2.5, 1.5)],
    [(0.5, 0.5), (1, 0.5), (1.5, 1.5), (3, 1)],
    [(0, 0.5), (0.5, 0.5), (1, 1.5), (2.5, 1.5)],
    [(0, 1.5), (1.5, 1), (2.5, 0.5), (3, 1)],
    [(1, 0.5), (1.5, 0.5), (2, 2)],
    [(0, 1), (1.5, 0.5), (2, 1), (3, 0.5), (3.5, 0.5)],
    [(0, 2), (2.5, 0.5), (3, 1)],
]
ANSWERS = [[(0, 2.5)], [(0, 1), (1, 2)], [(0.5, 0.5), (1, 2.5)], [(0, 1.5), (1.5, 2)], [(0, 0.5), (0.5, 0.5), (1, 2)],
           [(1, 0.5), (1.5, 2)]]
ENDINGS = [[(0, 3)], [(0, 1), (1, 2.5)], [(0, 0.5), (0.5, 3)], [(0.5, 3)]]
SHAPES = {"arch": [1, 1, -1, -1, -1], "fall": [-1, -1, -1, 1, -1], "rise": [1, 1, 1, -1, 1], "dip": [-1, -1, 1, 1, 1],
          "wave": [1, -1, 1, -2, 1], "leap": [2, -1, -1, 1, -1]}
# The fingerpicked guitar's rolls: which string on each 8th (0 the bass string .. 3 the top), None a rest
PICKS = [[0, 1, 2, 3, None, 2, 1, None], [0, None, 2, 3, 1, None, 2, None], [0, 2, 3, 2, 0, 2, 3, 2],
         [0, 1, 2, 3, 0, 2, 1, 3]]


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
    kind: str            # intro, groove, breakdown, lift, outro
    drums: bool
    melody: bool
    arp: bool
    lead: bool = False
    lead_inst: str = "felt"
    comp: str = "felt"
    ooh: bool = False
    leads_to: int | None = None   # the next song's key, when it changes: this section's last bar leads into it
    tune: str | None = None       # which of the song's phrases the lead plays ("A" or "B")
    hats: bool = False            # no kick or snare, but the hats keep time


@dataclass
class Song:
    """A few minutes that belong together: one key, one progression, one beat, one tune and its answer, arranged in
    sections (intro, groove, breakdown, lift, outro). What repeats is what makes it music rather than notes."""
    family: str
    mode: str
    prog: list
    style: float          # where the dials were when it was written
    energy: float
    mood: str | None
    comp: str
    rhythm: str           # how the chords are played: whole, and2, and3, push, 332
    kit: dict             # the drum loop
    bass: dict
    leads: tuple
    phrases: dict         # "A", "A2", "B", "B2": four bars each of (beat, beats, note, how hard)
    plan: list            # the sections still to come
    pick: list = field(default_factory=list)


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
    def __init__(self, seed: int | None = None, style: float = 0.0, energy: float = 0.45, drift: bool = False,
                 mood: str | None = None):
        self.seed = seed if seed is not None else random.SystemRandom().randrange(2 ** 31)
        self.r = random.Random(self.seed)
        self.style, self.energy, self.drift = style, energy, drift
        self.mood = mood                        # a season (MOODS) laid over the dials, or None
        self.tonic = self.r.randrange(12)       # the major-key tonic; minor progressions use its relative minor
        self.song: Song | None = None
        self.section: Section | None = None
        self.bar_in_section = 0
        self.sections_done = 0
        self.songs_done = 0
        self.voicing: list[int] = []
        self.tempo = self.pick_tempo()
        self.tempo_target = self.tempo          # tempo changes glide toward this, a little each bar
        self.skip = False                       # set it to move on to a new song at the next bar
        self.prev = None                        # the section before: who's coming in new (they ease in)
        self.pending_tonic = None               # a key change coming with the next song
        self.last_lead = None
        self.key = set(range(12))               # the notes of the key being played in
        self.pushed = False                     # this bar's chord was already played, early, at the end of the last
        self.fret = 3                           # where the guitarist's hand is on the neck
        self.rain = 0.0                         # the weather: a rainy stretch comes and goes
        self.dust = 0.7                         # how worn the record is
        self.air = {}                           # the mood's bed (wind, waves) as it is now

    # --- the dials
    @property
    def moodset(self) -> dict:
        return MOODS.get(self.mood, NO_MOOD)

    def pick_tempo(self) -> float:
        lo, hi = 72 + self.style * 22, 84 + self.style * 26        # lo-fi 72-84 .. synthwave 94-110
        return round((self.r.uniform(lo, hi) + self.energy * 4) * self.moodset["tempo"], 1)

    def drift_step(self):
        """--drift: the dials wander slowly, a little each section."""
        self.style = min(1.0, max(0.0, self.style + self.r.gauss(0, 0.05)))
        self.energy = min(1.0, max(0.05, self.energy + self.r.gauss(0, 0.06)))

    # --- songs and their sections
    def new_song(self) -> Song:
        r, st, e, m = self.r, self.style, self.energy, self.moodset
        e_arr = min(1.0, max(0.0, e + m["lean"])) if e > 0.12 else e   # the mood leans the band, not the dial
        if self.pending_tonic is not None:                   # the key change the last song led into
            self.tonic, self.pending_tonic = self.pending_tonic, None
        if self.song is not None:
            self.tempo_target = self.pick_tempo()            # the tempo drifts there, bar by bar, through the intro
        w = family_weights(st)
        family = r.choices(list(w), weights=list(w.values()))[0]
        last = self.song.prog if self.song else None
        options = [p for p in FAMILIES[family] if p[1] is not last and (len(p) < 3 or m["major"] >= 0.75)] or FAMILIES[family][:1]
        lean = lambda p: (m["major"] / 0.5 if p[0] == "major" else (1 - m["major"]) / 0.5) ** 2
        mode, prog = r.choices(options, weights=[lean(p) + 1e-6 for p in options])[0][:2]
        if m["colour"]:                                      # the season's colour on half the chords
            prog = [(d, m["colour"].get(q, q) if r.random() < 0.5 else q) for d, q in prog]
        tonic = self.tonic if mode == "major" else (self.tonic + 9) % 12
        # the band: a voice for the tune and one to answer it, something for the chords
        fits = lambda table: {k: WEIGHT.get(k, 1.0) * m["band"].get(k, 1.0) for k, (lo, hi) in table.items() if lo <= st <= hi}
        pick = lambda d: r.choices(sorted(d), weights=[d[k] for k in sorted(d)])[0]
        leads = fits(LEADS) or {"lead": 1.0}
        first = {k: v for k, v in leads.items() if k != self.last_lead} or leads
        lead_a = pick(first)
        lead_b = pick({k: v for k, v in leads.items() if k != lead_a} or leads)
        self.last_lead = lead_a
        comps = fits(COMPS)
        if "guitar" in (lead_a, lead_b):                     # a guitar tune over keys, not over more guitar
            comps.pop("pick", None)
            comps.pop("strum", None)
        if "organ" in (lead_a, lead_b):                      # nor an organ tune lost in organ chords
            comps.pop("organ", None)
        comp = pick(comps) if comps else ("poly" if st > 0.5 else "felt")
        if comp == "poly":
            rhythm = r.choice(["whole", "332"]) if e_arr > 0.5 else "whole"
        else:
            rhythm = r.choice(["whole", "and3", "and2", "push", "push"]) if e_arr >= 0.35 else "whole"
        feel = "lofi" if st < 0.35 else "chill" if st < 0.7 else "synth"
        song = Song(family=family, mode=mode, prog=prog, style=st, energy=e, mood=self.mood, comp=comp, rhythm=rhythm,
                    kit=self.make_kit(feel, e_arr), bass={"alt": [r.choice([0, 0, 0, 12, 7]) for _ in range(3)],
                                                   "walk": r.random() < 0.6, "from": r.choice(["below", "below", "above"])},
                    leads=(lead_a, lead_b), phrases=self.make_phrases(tonic, mode, prog), plan=[], pick=r.choice(PICKS))

        def sec(kind, bars, drums=False, tune=None, ooh=0.0, arp=0.0, hats=False):
            lead = lead_b if tune == "B" else lead_a
            return Section(family=family, mode=mode, prog=prog, bars=bars, kind=kind, comp=comp, lead_inst=lead,
                           drums=drums and e > 0.12, melody=tune is not None, tune=tune, hats=hats and e > 0.3,
                           ooh=(st > 0.3 or m["voices"] > 1.2) and r.random() < ooh * m["voices"],
                           arp=st > 0.45 and e_arr > 0.25 and r.random() < arp * m["arp"])
        plan = [sec("intro", 4, hats=True)]
        if e > 0.12:
            plan.append(sec("groove", 8, drums=True, tune="A", arp=0.3))
            if r.random() < 0.75:                            # the answer: another voice, or the band on its own
                plan.append(sec("groove", 8, drums=True, tune=r.choice(["B", "B", "B", None]), ooh=0.3, arp=0.4))
            plan.append(sec("breakdown", r.choice([4, 8]), tune=r.choice(["A", "B", None]), ooh=0.5, hats=r.random() < 0.5))
            plan.append(sec("lift", r.choice([8, 8, 16]), drums=True, tune="A", ooh=0.3, arp=0.3 + st * 0.5))
        else:                                                # ambient: no beat, the tune comes and goes
            plan += [sec("breakdown", 8, tune="A", ooh=0.5), sec("breakdown", 8, ooh=0.5), sec("breakdown", 8, tune="B", ooh=0.5)]
        plan.append(sec("outro", 4, hats=True))
        if r.random() < 0.6:                                 # most songs hand over to a near key
            plan[-1].leads_to = (self.tonic + r.choice([5, 7])) % 12
        song.plan = plan
        self.songs_done += 1
        return song

    def new_section(self) -> Section:
        r = self.r
        if self.drift:
            self.drift_step()
        self.prev = self.section
        song = self.song
        if song is not None and not self.skip and song.plan and (abs(self.style - song.style) > 0.15
                                                                 or abs(self.energy - song.energy) > 0.2 or self.mood != song.mood):
            if self.section.kind == "outro":                 # the dials moved: wind this song up and write one that fits
                song.plan = []
            else:
                song.plan = song.plan[-1:]
                song.plan[0].leads_to = None
        if song is None or not song.plan or self.skip:
            self.song = song = self.new_song()
        sec = song.plan.pop(0)
        if sec.leads_to is not None:
            self.pending_tonic = sec.leads_to
        # the weather and the record drift: a rainy stretch now and then (more at the lo-fi end), the dust comes and goes
        m = self.moodset
        if m["showers"] is not None:                          # the season's weather: spring showers, autumn rain, dry
            chance, lo, hi = m["showers"]
            self.rain = r.uniform(lo, hi) if r.random() < chance else 0.0
        elif self.rain > 0.05:
            self.rain = 0.0 if r.random() < 0.55 else min(0.6, self.rain + r.uniform(-0.1, 0.1))
        elif r.random() < 0.15 * (1.2 - self.style):
            self.rain = r.uniform(0.25, 0.5)
        self.dust = min(1.3, max(0.3, self.dust + r.gauss(0, 0.25)))
        self.air = {k: v * r.uniform(0.7, 1.15) for k, v in m["air"].items()}   # gusts and swells vary section to section
        self.sections_done += 1
        self.pushed = False
        return sec

    def make_kit(self, feel: str, e: float | None = None) -> dict:
        """The song's drum loop: two bars of kick, a backbeat, a hat pattern, and what happens at a phrase's end."""
        r, e = self.r, self.energy if e is None else e
        if feel == "lofi":
            kit = {"kick": r.choice(KICKS["soft" if e < 0.4 else "lofi"]), "kick_vel": 0.85, "late": 0.012,
                   "back": "rim" if e < 0.4 and r.random() < 0.6 else "snare", "back_vel": 0.68,
                   "hat": r.choice(["4", "off"] if e < 0.3 else ["16", "8+"] if e > 0.75 else ["8", "8", "off", "8+", "skip"]),
                   "hat_inst": "hat", "ghost": r.choice([[], [3.75], [1.75], [2.25]]) if e > 0.45 else []}
        elif feel == "chill":
            kit = {"kick": r.choice(KICKS["chill"][:1] if e < 0.4 else KICKS["chill"]), "kick_vel": 0.7, "late": 0.004,
                   "back": "rim", "back_vel": 0.5, "hat": r.choice(["8", "off"] if e < 0.5 else ["16", "8", "8+"]),
                   "hat_inst": "shaker", "ghost": []}
        else:
            kit = {"kick": r.choice(KICKS["four"] if e > 0.6 else KICKS["synth"]), "kick_vel": 0.95, "late": 0.0,
                   "back": "snare", "back_vel": 0.7, "hat": r.choice(["off", "8"] if e < 0.8 else ["16", "off"]),
                   "hat_inst": "hat", "ghost": []}
        kit["turn"] = r.choice(["pickup", "drop", "fill"] if e > 0.5 else ["pickup", "drop"])
        # low energy is a quiet kit, not a full one that appears the moment the drums come in: softer hits, and a rim
        # click where the big snare would be
        soft = 0.7 + 0.3 * min(1.0, max(0.0, (e - 0.12) / 0.33))
        if e < 0.3 and kit["back"] == "snare":
            kit["back"], kit["back_vel"] = "rim", min(kit["back_vel"], 0.6)
        kit["kick_vel"], kit["back_vel"], kit["soft"] = kit["kick_vel"] * soft ** 0.5, kit["back_vel"] * soft, soft
        return kit

    def make_phrases(self, tonic: int, mode: str, prog: list) -> dict:
        """The song's tune (A) and its answer (B), each four bars over the four chords, each with a second ending.
        Bar 1 says something, bar 2 replies and rests, bar 3 says it again over the new chord, bar 4 comes home.
        Long notes and downbeats land on the chord's 3rd, 5th, 7th or 9th; nothing sits a semitone above a chord note."""
        r, st, e = self.r, self.style, self.energy
        steps = ((0, 2, 4, 7, 9) if mode == "major" else (0, 3, 5, 7, 10)) if st < 0.7 else (MAJOR if mode == "major" else MINOR)
        scale = {(tonic + x) % 12 for x in steps}
        lo, hi = 59, 72                                      # B3..C5: low and warm, and just clear of the chords

        def bar(cell, moves, chord, anchor):
            root, quality = tonic + chord[0], chord[1]
            q = QUALITY[quality]
            basic = {(root + x) % 12 for x in q[:4]}
            avoid = {(p + 1) % 12 for p in basic} - basic
            if quality in ("maj7", "maj9"):
                avoid.add(root % 12)                         # the root rubs against the major 7th under it
            colour = {(root + x) % 12 for x in (q[1:] if len(q) > 3 else q)} - avoid
            targets = [n for n in range(lo, hi + 1) if n % 12 in colour]
            passing = [n for n in range(lo, hi + 1) if n % 12 in scale or n % 12 in colour]
            steady = [n for n in passing if n % 12 not in avoid]
            out, pitch = [], anchor
            for k, ((b, length), move) in enumerate(zip(cell, moves)):
                pool = steady if length >= 1 or b % 1 == 0 else passing
                idx = min(range(len(pool)), key=lambda j: (abs(pool[j] - pitch), pool[j]))
                note = pool[max(0, min(len(pool) - 1, idx + move))]
                if k == 0 or length >= 1.5:                  # where the ear rests: a note of the chord (and it moves)
                    note = min([n for n in targets if n != pitch or not out] or targets, key=lambda n: (abs(n - note), -n * move))
                if len(out) > 1 and out[-1][2] == out[-2][2] == note:      # not three of the same in a row
                    near = [n for n in pool if n != note]
                    note = min(near, key=lambda n: (abs(n - note), -n * move))
                loud = 0.68 if k == 0 else 0.63 if length >= 1.5 else 0.55
                out.append((b, length, note, loud + r.uniform(-0.03, 0.03)))
                pitch = note
            return out, pitch

        used = []

        def phrase(home, sparse):
            said = r.choice([c for c in (ANSWERS if sparse else STATEMENTS) if c not in used])
            used.append(said)
            shape = [0] + r.sample(SHAPES[r.choice(sorted(SHAPES))], 5)[: len(said) - 1]
            reply = r.choice(ENDINGS if sparse else ANSWERS)
            down = [r.choice([-1, 1]), -1, -1]
            b1, p = bar(said, shape, prog[0], home)
            b2, p = bar(reply, down, prog[1], p)
            b3, p3 = bar(said, shape, prog[2], b1[0][2] + r.choice([-2, 0, 0, 2]))
            ends = r.sample(ENDINGS, 2)
            b4, _ = bar(ends[0], [-1, -1], prog[3], p3)
            b4b, _ = bar(ends[1], [1, 1], prog[3], p3)
            if sparse or r.random() < 0.35:                  # sometimes the last bar is left empty: room to breathe
                b4 = []
            return [b1, b2, b3, b4], [b1, b2, b3, b4b]
        sparse = e < 0.3
        home = r.randint(63, 68)
        a, a2 = phrase(home, sparse)
        b, b2 = phrase(home + r.choice([-4, -3, 3, 4]), sparse)
        return {"A": a, "A2": a2, "B": b, "B2": b2}

    # --- one bar
    def next_bar(self) -> Bar:
        if self.section is None or self.bar_in_section >= self.section.bars or self.skip:
            self.section, self.bar_in_section, self.skip = self.new_section(), 0, False
        s, i, song = self.section, self.bar_in_section, self.song
        self.bar_in_section += 1
        tonic = self.tonic if s.mode == "major" else (self.tonic + 9) % 12
        last = i == s.bars - 1

        def chord_at(k):                                      # the chord of bar k of this section
            if s.leads_to is not None and k == s.bars - 1:   # the last bar: the new key's dominant, leading into it
                return s.leads_to + 7, "7"
            degree, quality = s.prog[k % len(s.prog)]
            return tonic + degree, quality
        root, quality = chord_at(i)
        self.key = {(tonic + x) % 12 for x in (MAJOR if s.mode == "major" else MINOR)}
        nxt = chord_at(i + 1) if not last else (tonic + s.prog[0][0], s.prog[0][1]) if song.plan else None
        step = max(-1.5, min(1.5, self.tempo_target - self.tempo))   # tempo glides, never jumps
        self.tempo = round(self.tempo + step, 1)
        beat = 60.0 / self.tempo
        p = self.prev
        st, e, r = self.style, self.energy, self.r
        swing = 0.09 * max(0.0, 1 - st / 0.55)                # lo-fi swings: the off-beat 8th sits late, 16ths with it
        ev: list[Event] = []

        def at(b: float, late: float = 0.0, loose: float = 0.002) -> float:
            """Beat -> seconds: swung, with a player's few milliseconds of give (not a drunk's)."""
            whole, frac = divmod(b, 1.0)
            frac = frac * (0.5 + swing) / 0.5 if frac <= 0.5 else 0.5 + swing + (frac - 0.5) * (0.5 - swing) / 0.5
            return max(0.0, (whole + frac) * beat + late + r.gauss(0, loose) * (1 - st * 0.7))

        # chords: voiced close to the last chord, in the middle of the keyboard, in the song's own rhythm
        tones = [root + q for q in QUALITY[quality]]
        voicing = list(self.voice(tones, root, quality))
        fade = 1.0
        if s.kind == "intro":                                 # the first song fades up from nothing; later ones ease in
            fade = min(1.0, (i + 1) / 4) if self.songs_done == 1 else min(1.0, 0.7 + 0.15 * i)
        elif s.kind == "outro":
            fade = 1.0 - 0.1 * i
        full = s.kind in ("groove", "lift")
        if s.comp in ("pick", "strum"):
            ev += self.guitar_part(at, beat, voicing, s.comp, e if full else min(e, 0.3), fade, root, quality)
        else:
            rhythm = song.rhythm if full else "whole"
            hits = {"whole": [0.0], "and3": [0.0, 2.5], "and2": [0.0, 1.5], "332": [0.0, 1.5, 3.0],
                    "push": [2.0] if self.pushed else [0.0]}[rhythm]
            plays = [(hb, (hits[k + 1] if k + 1 < len(hits) else 4.0) - hb, voicing, 1.0 if k == 0 else 0.85) for k, hb in enumerate(hits)]
            self.pushed = False
            if rhythm == "push" and i % 2 == 0 and not last and nxt:      # the next chord, an 8th early, tied over
                plays[-1] = (plays[-1][0], 3.5 - plays[-1][0], voicing, plays[-1][3])
                ahead = list(self.voice([nxt[0] + q for q in QUALITY[nxt[1]]], *nxt))
                plays.append((3.5, 2.4, ahead, 0.9))
                self.pushed = True
            roll = 0.010 if s.comp == "felt" else 0.003
            for hb, length, notes, weight in plays:
                t0 = at(hb, loose=0.002)
                for n, note in enumerate(notes):              # a lazy roll on the keys, the top note singing a little
                    ev.append(Event(t0 + n * roll, s.comp, note, length * beat * 0.98,
                                    (0.5 + 0.03 * n + r.uniform(-0.03, 0.03)) * fade * weight, pan=(n - 1.5) * 0.15))
        if s.ooh:                                             # voices: a soft "ooh" on the outside of the chord
            for n, note in enumerate((voicing[1], voicing[-1])):
                ev.append(Event(0.05 * n, "ooh", note, 4 * beat, 0.3 * fade * (1.0 if p is None or p.ooh else min(1.0, 0.4 + 0.3 * i)),
                                pan=(n - 0.5) * 0.8))
        if st > 0.25 or e < 0.2:                              # pads: the haze (thin at the lo-fi end, so it never muddies)
            for n, note in enumerate(voicing[:4] if st > 0.6 else (voicing[0], voicing[2])):
                ev.append(Event(0.0, "pad", note, 4 * beat, 0.42 * fade * (0.5 + st * 0.7), pan=(n - 1.5) * 0.4))
        # bass: on the one, then with the kick, and a step into the next chord
        kicks = song.kit["kick"][i % 2]
        if e > 0.08 and not (s.kind == "intro" and i < 2):
            ev += self.bassline(at, beat, s, kicks, root, nxt, tonic, full)
        # drums: the song's loop, with something small at the end of a phrase
        if e > 0.12 and (s.drums or s.hats):
            kit = self.drums(at, i, s, kicks, only_hats=not s.drums)
            if s.drums and p is not None and not p.drums and i == 0:      # the beat coming back lands a little softly
                kit = [Event(d.t, d.inst, d.note, d.dur, d.vel * 0.8, d.pan) for d in kit]
            ev += kit
        # the tune: the song's phrase, then the same again with its other ending
        if s.tune and e > 0.05 and not (s.kind == "breakdown" and last):
            new_voice = p is None or not p.melody or p.lead_inst != s.lead_inst
            lf = min(1.0, 0.75 + 0.25 * i) if new_voice else 1.0          # a new voice eases in
            for b, length, note, loud in song.phrases[s.tune + ("2" if (i // 4) % 2 else "")][i % 4]:
                ev.append(Event(at(b, late=0.012 * (1 - st), loose=0.003), s.lead_inst, note, length * beat * 0.95,
                                (loud + r.uniform(-0.02, 0.02)) * lf, pan=0.12))
        if s.arp:
            af = 1.0 if p is None or p.arp else min(1.0, 0.4 + 0.3 * i)
            ev += [Event(a.t, a.inst, a.note, a.dur, a.vel * af * fade, a.pan) for a in self.arp(beat, voicing, e)]
        band = [NAMES[s.lead_inst]] if s.tune and e > 0.05 else []
        band += [NAMES[s.comp]] if NAMES[s.comp] not in band else []
        band += ["voices"] if s.ooh else []
        band += ["arpeggio"] if s.arp else []
        band += ["rain"] if self.rain > 0.05 else []
        band += [k for k, v in self.air.items() if v > 0.05]
        label = (f"{style_name(st, e)}{' · ' + self.mood if self.mood else ''} · {round(self.tempo)} BPM · "
                 f"{NOTE_NAMES[tonic % 12]} {s.mode} · " + ", ".join(band))
        return Bar(events=ev, seconds=4 * beat, tempo=self.tempo, style=st, energy=e, label=label, section=s.kind,
                   texture={"rain": self.rain, "dust": min(1.3, max(0.1, self.dust + self.moodset["dust"])),
                            "wind": self.air.get("wind", 0.0), "waves": self.air.get("waves", 0.0),
                            "tone": self.moodset["tone"], "room": self.moodset["room"]})

    def bassline(self, at, beat, s, kicks, root, nxt, tonic, full) -> list[Event]:
        st, e, song = self.style, self.energy, self.song
        low = lambda n: 36 + (n % 12) - (12 if 36 + (n % 12) > 43 else 0)         # A♭1..G2
        base = low(root)
        if st > 0.7 and e > 0.35 and full:                   # synthwave: driving 8ths
            return [Event(at(k * 0.5, loose=0.001), "bass", base + (12 if k % 4 == 3 and e > 0.7 else 0), beat * 0.42,
                          0.75 + 0.1 * (k % 2 == 0)) for k in range(8)]
        if not full or e <= 0.3:                             # the root, and room
            return [Event(at(0, loose=0.002), "bass", base, beat * (3.0 if full else 3.5), 0.75)]
        hits = [(0.0, base)]
        for n, k in enumerate([k for k in kicks if k >= 1.5][:2]):                # with the kick, as a bass player locks in
            alt = song.bass["alt"][n]
            hits.append((k, base + 12 if alt == 12 and base <= 38 else (base + 7 if base + 7 <= 43 else base - 5) if alt == 7 else base))
        walk = song.bass["walk"] and e > 0.35 and nxt is not None and low(nxt[0]) != base and hits[-1][0] < 3.25
        if walk:                                             # a step into the next chord, on the last 8th, lightly
            scale = {(tonic + x) % 12 for x in (MAJOR if s.mode == "major" else MINOR)}
            goal = low(nxt[0])
            ways = [-2, -1, 2, 1] if song.bass["from"] == "below" else [2, 1, -2, -1]
            hits.append((3.5, next((goal + d for d in ways if (goal + d) % 12 in scale), goal - 1)))
        ev = []
        for n, (b, note) in enumerate(hits):
            until = hits[n + 1][0] if n + 1 < len(hits) else 4.0
            stepping = walk and n == len(hits) - 1
            ev.append(Event(at(b, loose=0.002), "bass", note, min(until - b, 2.5) * beat * (0.85 if stepping else 0.92),
                            0.85 if n == 0 else 0.55 if stepping else 0.7))
        return ev

    def guitar_part(self, at, beat, voicing, how, e, fade, root, quality) -> list[Event]:
        """The chord on guitar: fingerpicked (bass, then the strings above, in the song's rolling pattern) or strummed."""
        r, ev = self.r, []
        shapes = guitar_shapes(root % 12, quality) or ((0, tuple(sorted(voicing))),)
        pos, shape = min(shapes[:5], key=lambda ps: shapes.index(ps) * 0.6 + abs(ps[0] - self.fret) * 0.5)   # near the last
        self.fret = pos
        strings, low = list(shape[1:]), shape[0]
        if how == "pick":                                  # the thumb on the root, fingers on the top three strings
            four = [low, strings[-3], strings[-2], strings[-1]]
            for k, which in enumerate(self.song.pick):
                if which is None or (e < 0.35 and k % 2):
                    continue
                ev.append(Event(at(k * 0.5, loose=0.004), "guitar", four[which], beat * 1.4,
                                (0.55 if k % 4 == 0 else 0.4) * fade * (0.95 + r.random() * 0.1), pan=-0.2 + 0.1 * (k % 4)))
        else:
            hits = [(0, 1), (1.5, -1), (2.5, 1), (3, -1)] if e > 0.45 else [(0, 1), (2, 1)]
            for b, way in hits:                  # down strokes across all the strings; up strokes catch the top three
                notes = ([low] + strings) if way > 0 else strings[::-1][:3]
                t0 = at(b, loose=0.004)
                for n, note in enumerate(notes):
                    ev.append(Event(t0 + n * (0.011 if way > 0 else 0.008), "guitar", note, beat * 1.2,
                                    (0.42 if way > 0 else 0.28) * fade * (0.95 + r.random() * 0.1), pan=0.15))
        return ev

    def voice(self, tones: list[int], root: int | None = None, quality: str | None = None) -> list[int]:
        """The chord as a keyboard player would voice it (VOICING): stacked close, in whichever inversion has no
        two notes a semitone apart and sits nearest the last chord (smooth voice leading), between D3 and D5."""
        shape = VOICING.get(quality)
        if quality in ("m7", "m9") and (root + 2) % 12 not in self.key:      # a 9th from outside the key: leave it out
            shape = [0, 3, 7, 10]
        pcs = sorted({(root + i) % 12 for i in shape}) if shape else sorted({t % 12 for t in tones})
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

    def drums(self, at, i, s, kicks, only_hats=False) -> list[Event]:
        """One bar of the song's loop. Every fourth bar turns the phrase (a pickup, a small fill, or a gap); a
        section's last bar leaves a gap for what comes next to land in."""
        r, e, kit, ev = self.r, self.energy, self.song.kit, []
        last = i == s.bars - 1
        turn = "drop" if last else kit["turn"] if i % 4 == 3 and (i % 8 == 7 or e > 0.6) else None
        hats = [(b, v) for b, v in HATS[kit["hat"]] if not (turn == "drop" and b >= 3)]
        if only_hats:                                        # keeping time through an intro or a breakdown, softly
            if s.kind == "intro" and i < s.bars - 2 or s.kind == "outro" and i >= 2:
                return []
            return [Event(at(b, loose=0.004), kit["hat_inst"], vel=v * 0.6 * kit["soft"]) for b, v in hats if not (last and b >= 3)]
        for n, b in enumerate(kicks):
            if not (turn == "drop" and b >= 2.5):
                ev.append(Event(at(b, loose=0.0015), "kick", vel=kit["kick_vel"] * (1.0 if n == 0 else 0.85)))
        for b in (1, 3):
            ev.append(Event(at(b, late=kit["late"], loose=0.002), kit["back"], vel=kit["back_vel"]))
        for b in kit["ghost"]:
            if turn is None:
                ev.append(Event(at(b, loose=0.003), "snare", vel=0.2))
        if turn == "pickup":
            if 3.5 not in kicks:
                ev.append(Event(at(3.5, loose=0.0015), "kick", vel=kit["kick_vel"] * 0.7))
            ev.append(Event(at(3.75, loose=0.003), kit["back"], vel=kit["back_vel"] * 0.35))
        elif turn == "fill":
            ev += [Event(at(b, loose=0.003), "snare", vel=v) for b, v in ((3.5, 0.28), (3.75, 0.4))]
        ev += [Event(at(b, loose=0.004), kit["hat_inst"], vel=v * kit["soft"] * (0.95 + r.random() * 0.1)) for b, v in hats]
        return ev

    def arp(self, beat, voicing, e) -> list[Event]:
        notes = sorted(voicing)                                   # within the chord: nothing up high
        step = 0.25 if e > 0.6 else 0.5
        pattern = notes + notes[-2:0:-1]
        return [Event(k * step * beat, "arp", pattern[k % len(pattern)], step * beat * 0.8, 0.3, pan=0.35 * (1 if k % 2 else -1))
                for k in range(int(4 / step))]
