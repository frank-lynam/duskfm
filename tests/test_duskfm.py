"""duskfm's checks: every preset renders clean audio at a steady level, a seed replays exactly, songs hold together
(a beat, a tune, a shape) and none comes round again, the mix leaves the kick room,
boost makes it louder without clipping, and the player and command line work (no sound card needed).

    python3 tests/test_duskfm.py
"""
import os
import subprocess
import sys
import tempfile
import time
import wave

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from duskfm import player, synth  # noqa: E402
from duskfm.cli import duration, main  # noqa: E402
from duskfm.compose import PRESETS, Composer, family_weights  # noqa: E402
from duskfm.engine import Engine  # noqa: E402
from duskfm.synth import SR  # noqa: E402

failed = False


def check(name, cond, info=""):
    global failed
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {info}"))
    failed |= not cond


def bars(n, **kw):
    eng = Engine(Composer(**{"seed": 1, **kw}))
    return np.concatenate([eng.render_bar() for _ in range(n)]), eng


rms = lambda a: 20 * np.log10(np.sqrt((a ** 2).mean()) + 1e-12)

for name, (s, e) in PRESETS.items():
    a, eng = bars(10, style=s, energy=e)
    tail = a[len(a) // 3:]
    check(f"{name}: clean audio (no NaN, never past full scale), at a steady level ({rms(tail):.1f} dBFS)",
          not np.isnan(a).any() and np.abs(a).max() <= 1.0 and -24 < rms(tail) < -12, (np.abs(a).max(), rms(tail)))

w0, w5, w1 = family_weights(0), family_weights(.5), family_weights(1)
check("the dial: lo-fi at one end, chillwave in the middle, synthwave at the other",
      max(w0, key=w0.get) == "lofi" and max(w5, key=w5.get) == "chillwave" and max(w1, key=w1.get) == "synthwave")
def air(a, above=6000):                                              # the share of energy above 6 kHz
    p = np.abs(np.fft.rfft(a[:, 0])) ** 2
    return p[np.fft.rfftfreq(len(a), 1 / SR) > above].sum() / p.sum()


lo = hi = top = 0.0
for sd in (1, 2, 11):                                                  # several seeds: one drumless stretch can't decide it
    synthwave = bars(24, seed=sd, style=1, energy=.6)[0][SR * 20:]
    lo += air(bars(24, seed=sd, style=0, energy=.6)[0][SR * 20:], 3000)     # clarity shows above 3 kHz (lo-fi's strings fill
    hi += air(synthwave, 3000)                                              # 1.5-3 kHz as real lo-fi does); over 6 kHz both are held down
    top += air(synthwave)
check(f"synthwave is clearer than lo-fi, which is dusty and dark ({hi / lo:.2f} times the energy above 3 kHz)",
      hi > lo * 1.25, (lo, hi))
check(f"nothing shrill: under 1% of the energy above 6 kHz, even at synthwave ({top / 3 * 100:.3f}%; it was 4%)",
      top / 3 < 0.01, top)
cent = {}
for dr in ("hat", "shaker", "rim", "snare"):
    xd = synth.render(dr, 60, 0.2, 0.7, 1.0)
    pd, fd = np.abs(np.fft.rfft(xd)) ** 2, np.fft.rfftfreq(len(xd), 1 / SR)
    cent[dr] = round(float((pd * fd).sum() / pd.sum()))
check("the drums are soft-edged: no cymbal sizzle (every drum's centre of brightness under 5 kHz; the hat's was 14)",
      all(c < 5000 for c in cent.values()), cent)

a1, _ = bars(6, seed=42)
a2, _ = bars(6, seed=42)
a3, _ = bars(6, seed=43)
check("a seed replays exactly; another seed doesn't", np.array_equal(a1, a2) and not np.array_equal(a1[:SR], a3[:SR]))
tape_t = np.arange(SR * 4) / SR
from duskfm.fx import Tape  # noqa: E402
from scipy.signal import hilbert  # noqa: E402
tp = Tape(np.random.default_rng(1))
y = np.concatenate([tp(np.stack([np.sin(2 * np.pi * 440 * tape_t[i:i + 4096])] * 2, axis=1), 1.0)
                    for i in range(0, len(tape_t), 4096)])[SR:-SR // 2, 0]
cents = 1200 * np.log2(np.clip(np.diff(np.unwrap(np.angle(hilbert(y)))) * SR / (2 * np.pi), 1, None) / 440)[SR // 4:-SR // 4]
check(f"tape wobble like worn tape, not seasick (lo-fi end: +-{np.abs(cents).max():.0f} cents)", np.abs(cents).max() < 10)
cv = Composer(seed=3, style=0.3)
rubs = 0
for _ in range(150):
    cv.next_bar()
    rubs += 1 in [b - a for a, b in zip(cv.voicing, cv.voicing[1:])]
check("no chord voiced with two notes a semitone apart", rubs == 0, rubs)
tuned = {}
for name in ("guitar", "felt", "organ", "poly", "lead"):
    x = synth.render(name, 57, 1.0, 0.7, 0.3)[int(0.2 * SR): int(0.7 * SR)]
    spec, f = np.abs(np.fft.rfft(x * np.hanning(len(x)))), np.fft.rfftfreq(len(x), 1 / SR)
    tuned[name] = round(1200 * np.log2(f[np.argmax(spec * (f > 150) * (f < 300))] / 220))
check("the instruments are in tune (A3, in cents off)", all(abs(c) <= 5 for c in tuned.values()), tuned)
reg = {"chords": [], "tune": []}
for sty in (0.0, 0.5, 1.0):
    rc = Composer(seed=21, style=sty, energy=0.45)
    for _ in range(80):
        for ev in rc.next_bar().events:
            if ev.inst in ("felt", "organ", "poly", "pad", "guitar", "ooh", "arp"):
                reg["chords"].append(ev.note)
            elif ev.inst in ("lead", "eguitar") or ev.inst == rc.section.lead_inst:
                reg["tune"].append(ev.note)
check("a low, warm register: chords around middle C, nothing above D5, tunes no higher than C5",
      55 <= np.median(reg["chords"]) <= 64 and max(reg["chords"]) <= 74 and max(reg["tune"]) <= 72,
      (np.median(reg["chords"]), max(reg["chords"]), max(reg["tune"])))
from scipy.signal import hilbert as _hilbert  # noqa: E402


def wobble(x, a=0.6, b=1.4):                          # volume wobble at 2-12 Hz, the note's own fade taken out
    env = np.abs(_hilbert(x))[int(a * SR):int(b * SR)]
    le = np.log(env + 1e-9)
    k = np.arange(len(le))
    le -= np.polyval(np.polyfit(k, le, 2), k)
    sp, fr = np.abs(np.fft.rfft(le * np.hanning(len(le)))), np.fft.rfftfreq(len(le), 1 / SR)
    return 100 * (np.exp(sp[(fr > 2) & (fr < 12)].max() * 4 / len(le)) - 1)


wobbles = {i: round(wobble(synth.render(i, 60, 3.5, 0.65, 0.3), *((1.5, 3.0) if i in ("pad", "ooh") else (0.6, 1.4))), 1)
           for i in ("felt", "organ", "pad", "poly", "arp", "lead", "guitar", "eguitar", "ooh")}
# (the pad and voices are measured once they've swelled in: a slow swell isn't a wobble)
check("no instrument trills (volume wobbling over 3%: the old piano's 7% and pad's 28% did)",
      all(v < 3 for v in wobbles.values()), wobbles)
used = set()
for sty in (0.0, 0.2, 0.4, 0.6):
    bc = Composer(seed=11, style=sty, energy=0.55)
    for _ in range(120):
        used |= {ev.inst for ev in bc.next_bar().events}
check("the household's choices: the felt piano and organ play; nothing high and glassy (bell, kalimba, vibraphone)",
      "felt" in used and "organ" in used and not used & {"keys", "bell", "kalimba", "vibes"}, sorted(used))
lineups, rainy, bars_seen = set(), 0, 0
for sd in (5, 6, 7):                                  # several seeds: weather is random, one seed can stay dry
    band_c = Composer(seed=sd, style=0.2, energy=0.55)
    for _ in range(200):
        bb = band_c.next_bar()
        lineups.add(bb.label.split(" · ")[-1])
        rainy += bb.texture["rain"] > 0.05
        bars_seen += 1
check(f"the band changes: {len(lineups)} line-ups in {bars_seen} bars, rain for {rainy} of them",
      len(lineups) >= 6 and 0 < rainy < bars_seen // 2)
# Songs: a few minutes that belong together (one key, one beat, one tune), each different from the last
songs, shape_ok, key_ok, beat_ok, tune_ok, bass_ok, bass_seen, why = [], True, True, True, True, True, 0, []
for sd, sty in ((9, 0.0), (10, 0.1), (11, 0.3)):
    comp = Composer(seed=sd, style=sty, energy=0.5)
    song, kinds, key, grooves = None, [], None, {}
    for _ in range(170):
        b = comp.next_bar()
        s, i, beat = comp.section, comp.bar_in_section - 1, b.seconds / 4
        if comp.song is not song:
            if song is not None:
                shape_ok &= kinds[0] == "intro" and kinds[-1] == "outro" and "groove" in kinds and "lift" in kinds
            song, kinds, key = comp.song, [], comp.tonic
            songs.append((sd, str(song.prog), str(song.kit["kick"]), str(song.phrases["A"])))
        if i == 0:
            kinds.append(s.kind)
            grooves = {}
        key_ok &= comp.tonic == key                       # the key holds for the whole song
        if s.kind in ("groove", "lift"):
            grooves[i] = b
            if i >= 2 and i % 4 == 2:                     # two bars on, the same beat (phrase ends aside)
                was = [e.t * 4 / grooves[i - 2].seconds for e in grooves[i - 2].events if e.inst == "kick"]
                now = [e.t / beat for e in b.events if e.inst == "kick"]       # in beats: the tempo may be gliding
                beat_ok &= len(was) == len(now) and all(abs(x - y) < 0.04 for x, y in zip(was, now))
            if s.tune and i in (4, 5, 6):                 # four bars on, the tune again
                tune = lambda bar: [e.note for e in sorted(bar.events, key=lambda e: e.t) if e.pan == 0.12]  # noqa: E731
                tune_ok &= tune(b) == tune(grooves[i - 4]) != []
        # the bass: the chord's root on the one; anything else it plays is its octave or fifth, or one soft step
        # into the next chord on the last 8th (it used to lean on a wrong note for a beat)
        tonic = comp.tonic if s.mode == "major" else (comp.tonic + 9) % 12
        root = s.leads_to + 7 if s.leads_to is not None and i == s.bars - 1 else tonic + s.prog[i % len(s.prog)][0]
        line = sorted((e for e in b.events if e.inst == "bass"), key=lambda e: e.t)
        for n, e in enumerate(line):
            bass_seen += 1
            rel = (e.note - root) % 12
            step = n == len(line) - 1 and e.t > 3.4 * beat and e.vel <= 0.6 and e.dur < 0.6 * beat
            ok = rel == 0 if n == 0 else rel in (0, 7) or step
            bass_ok &= ok
            if not ok:
                why.append((sd, s.kind, i, n, rel, round(e.t / beat, 2), round(e.vel, 2)))
check(f"songs have a shape (intro, groove, a breakdown, the lift, outro) and hold their key: {len(songs)} songs",
      shape_ok and key_ok and len(songs) >= 9, (shape_ok, key_ok, len(songs)))
check("a song keeps its beat (the kick's two-bar loop) and its tune (the phrase comes back)", beat_ok and tune_ok,
      (beat_ok, tune_ok))
check("no song comes round again: each has its own chords, beat and tune",
      len(set(songs)) == len(songs) and len({s[3] for s in songs}) == len(songs))
check("the bass plays the root on the one, then roots, fifths and octaves; a passing step only on the last 8th, softly",
      bass_ok and bass_seen > 300, (bass_seen, why[:6]))
# rich instruments, not a "bing": a real piano's and bass's many harmonics, every one of them there on every note
def harmonics(inst, m):
    f0 = 440 * 2 ** ((m - 69) / 12)
    fr = np.fft.rfftfreq(1 << 16, 1 / SR)
    X = np.sqrt(np.mean([np.abs(np.fft.rfft(synth.render(inst, m, 1.5, 0.65, 0.0)[: int(0.3 * SR)] * np.hanning(int(0.3 * SR)), 1 << 16)) ** 2
                         for _ in range(6)], axis=0))      # over several strikes: each starts from its own noise
    a = np.array([X[(fr > f0 * k * 0.97) & (fr < f0 * k * 1.03)].max() for k in range(1, 30) if f0 * k < 15000])
    return 20 * np.log10(a / a.max() + 1e-12)
rich = {f"bass {m}": int((harmonics("bass", m) > -30).sum()) for m in (33, 40)}
# the piano's harmonics fall as a real upright's do, struck at medium (measured: C4 0, -7, -15, -24, -26 dB), not
# jagged and flat as when a burst of noise struck them all alike (they were 0, 0, -7, +5, -14)
upright = np.array([0, -7, -15, -24, -26])
piano_c4 = harmonics("felt", 60)[:5] - harmonics("felt", 60)[0]
check(f"the bass is rich ({rich}; the old had 4), and the piano's harmonics fall like a real upright's "
      f"({', '.join(f'{v:.0f}' for v in piano_c4)} dB; real {', '.join(str(v) for v in upright)})",
      min(rich.values()) >= 8 and np.abs(piano_c4 - upright).max() < 8 and np.all(np.diff(piano_c4) < 3), piano_c4)
# the guitar plays real shapes: standard tuning, one note per string, within four frets (or open), root in the bass
from duskfm.compose import TUNING, QUALITY as _Q, guitar_shapes  # noqa: E402
def fingerable(notes):
    def place(k, rest):                               # each note on its own string, low to high
        if not rest:
            return [[]]
        return [[(s, rest[0] - TUNING[s])] + more for s in range(k, 6) if 0 <= rest[0] - TUNING[s] <= 12
                for more in place(s + 1, rest[1:])]
    for way in place(0, list(notes)):
        frets = [f for _, f in way if f > 0]
        if not frets or max(frets) - min(frets) <= 3:
            return True
    return False
bad = [(r, q, notes) for r in range(12) for q in _Q for _, notes in guitar_shapes(r, q)
       if not fingerable(notes) or notes[0] % 12 != r or not {(r + i) % 12 for i in _Q[q][:4] if i in (3, 4, 10, 11)} <= {n % 12 for n in notes}]
gc = next(c for sd in range(200) for c in [Composer(seed=sd, style=0.1, energy=0.6)] if c.next_bar() and c.song.comp in ("pick", "strum"))
played = [e for _ in range(12) for e in gc.next_bar().events if e.inst == "guitar"]
check(f"the guitar plays shapes a guitarist could finger (standard tuning, within four frets, root in the bass): "
      f"{sum(len(guitar_shapes(r, q)) for r in range(12) for q in _Q)} shapes", not bad and played, bad[:3])
# moods: a season laid over any style; the harmony, pace, band and weather lean its way
from duskfm.compose import MOODS  # noqa: E402
from duskfm.fx import Waves, Wind  # noqa: E402
for mood in MOODS:
    for st in (0.0, 0.5, 1.0):
        a, eng = bars(12, seed=5, style=st, energy=0.5, mood=mood)
        X, fr = np.abs(np.fft.rfft(a[:, 0])) ** 2, np.fft.rfftfreq(len(a), 1 / SR)
        ok = (np.isfinite(a).all() and np.abs(a).max() <= 0.97 and -24 < rms(a[SR * 8:]) < -12
              and f"· {mood} ·" in eng.label and X[fr > 6000].sum() / X.sum() < 0.01)
        if not ok:
            break
    check(f"{mood}: clean, steady, named, nothing shrill, at lo-fi, chillwave and synthwave ({eng.label.split(' · ')[0]}: "
          f"{rms(a[SR * 8:]):.1f} dBFS)", ok, eng.label)
lean = {}
for mood in (None, *MOODS):
    major = tempo = voices = n = 0
    rainy, air = set(), set()
    for st in (0.0, 0.5, 1.0):
        for sd in range(8):
            c = Composer(seed=sd, style=st, energy=0.5, mood=mood)
            c.next_bar()
            base = Composer(seed=sd, style=st, energy=0.5)
            major += c.song.mode == "major"
            tempo += c.tempo / base.tempo
            for _ in range(60):
                bar = c.next_bar()
                voices += c.section.ooh
                rainy.add(bar.texture["rain"] > 0.05)
                air |= {k for k in ("wind", "waves") if bar.texture[k] > 0.05}
            n += 1
    lean[mood] = (major / n, tempo / n, voices, True in rainy, air)
sp, su, fa, wi, no = (lean[m] for m in ("spring", "summer", "fall", "winter", None))
check(f"the seasons lean their way at every style: major keys {', '.join(f'{m or chr(8212)} {v[0]:.0%}' for m, v in lean.items())}; "
      f"winter at {wi[1]:.0%} of the tempo, summer {su[1]:.0%}",
      min(sp[0], su[0]) > no[0] > max(fa[0], wi[0]) and wi[1] < 0.93 < 1.03 < su[1] and wi[2] > no[2], lean)
check("and the weather: spring and autumn showers, a dry summer by the sea, a windy winter",
      sp[3] and fa[3] and not su[3] and not wi[3] and su[4] == {"waves"} and wi[4] == {"wind"} and fa[4] == {"wind"}, lean)
mc = Composer(seed=3, style=0.2, energy=0.5)
for _ in range(10):
    mc.next_bar()
mc.mood = "winter"
waited = next(k for k in range(1, 40) if mc.next_bar() and mc.song.mood == "winter")
check(f"a new mood wraps up the song and the next one is in it ({waited} bars later)", waited <= 20)
wind, waves = Wind(np.random.default_rng(1)), Waves(np.random.default_rng(1))
airs = [np.concatenate([bed(SR // 4, 1.0) for _ in range(80)]) for bed in (wind, waves)]
cents = [int((np.abs(np.fft.rfft(x[:, 0])) ** 2 * np.fft.rfftfreq(len(x), 1 / SR)).sum() / (np.abs(np.fft.rfft(x[:, 0])) ** 2).sum()) for x in airs]
edges = [np.abs(np.diff(x[:, 0]))[SR // 4 - 1::SR // 4].max() / np.percentile(np.abs(np.diff(x[:, 0])), 99.9) for x in airs]
check(f"the air is low and soft: wind and waves centred at {cents[0]} and {cents[1]} Hz, no clicks between blocks",
      max(cents) < 1800 and max(edges) < 1.0, (cents, edges))
# the household's ratings, round by round, against real single-note recordings: the nylon guitar now rings and falls
# like real classical-guitar plucks (F#4: harmonics 0, -20, -31, -33 dB; about 13 dB down after a second), never two
# plucks alike; the lead isn't trying to be real (their call): it wanders between twin saws and a fat pulse, note by
# note, but its pitch never bends more than a few cents (no vibrato)
from scipy.signal import butter as _butter, sosfiltfilt as _sff  # noqa: E402
plucks = [synth.render("guitar", 66, 2.0, 0.55, 0.0) for _ in range(4)]
f0 = 440 * 2 ** ((66 - 69) / 12)
def pluck_harmonics(x):
    seg = x[int(0.05 * SR):int(0.15 * SR)]
    X, fr = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), 1 << 16)), np.fft.rfftfreq(1 << 16, 1 / SR)
    h = np.array([X[(fr > f0 * k * 0.97) & (fr < f0 * k * 1.03)].max() for k in range(1, 5)])
    return 20 * np.log10(h / h.max())
nh = np.mean([pluck_harmonics(x) for x in plucks], axis=0)
fall = np.mean([20 * np.log10(np.sqrt((x[int(0.05 * SR):int(0.3 * SR)] ** 2).mean()) / np.sqrt((x[int(1.0 * SR):int(1.5 * SR)] ** 2).mean())) for x in plucks])
real = np.array([0, -20, -31, -33])
lead = _sff(_butter(2, [310, 350], "band", fs=SR, output="sos"), synth.render("lead", 64, 2.0, 0.6, 0.9))
z = _hilbert(lead)[int(0.3 * SR):int(1.8 * SR)]
f_now = np.convolve(np.diff(np.unwrap(np.angle(z))) * SR / (2 * np.pi), np.ones(441) / 441, "valid")
bend = float(np.std(1200 * np.log2(f_now / np.median(f_now))))
leads = [synth.render("lead", 64, 1.0, 0.6, 0.9) for _ in range(2)]
check(f"the nylon guitar plucks like a real one (harmonics {', '.join(f'{v:.0f}' for v in nh)} dB, real "
      f"{', '.join(str(v) for v in real)}; {fall:.0f} dB down after a second, real ~13), no two alike; the lead "
      f"wanders note to note but bends only {bend:.1f} cents", np.abs(nh - real).max() < 10 and 8 < fall < 26
      and not np.allclose(plucks[0][:20000], plucks[1][:20000]) and not np.allclose(leads[0][:20000], leads[1][:20000])
      and bend < 3, (nh, fall, bend))
# the organ was the odd one out once everything else came alive (it "sounded like brass"): now pipes and tonewheels,
# more stops, speaking in turn, with air; the voices are people (a glottal source, a voice's unevenness, breath, a
# vocal tract each), not a buzz through filters. Neither repeats itself exactly, and neither wobbles.
def organ_harmonics():
    x = synth.render("organ", 60, 1.5, 0.6, 0.0)[int(0.4 * SR):int(1.2 * SR)]
    X, fr = np.abs(np.fft.rfft(x * np.hanning(len(x)), 1 << 16)), np.fft.rfftfreq(1 << 16, 1 / SR)
    h = np.array([X[(fr > 261.6 * k * 0.97) & (fr < 261.6 * k * 1.03)].max() for k in range(1, 12)])
    return int((20 * np.log10(h / h.max()) > -30).sum())
stops = min(organ_harmonics() for _ in range(4))                       # its stops sit a little differently each note
o1, o2 = (synth.render("organ", 60, 1.0, 0.6, 0.0) for _ in range(2))
v1, v2 = (synth.render("ooh", 64, 1.5, 0.5, 0.5) for _ in range(2))
check(f"the organ is alive (at least {stops} harmonics within 30 dB, plus a sub-octave; it had 4) and the voices human; "
      "neither repeats itself exactly", stops >= 5 and not np.allclose(o1, o2) and not np.allclose(v1[:20000], v2[:20000]))
# the keys and the tune sit in the music: a string's strike jabbed 10-12 dB over its own level (jarring); the glue on
# their buses rounds that to well under 9 (the released piano's), and holds still between strikes
from duskfm.engine import Glue  # noqa: E402
strikes = np.zeros((SR * 6, 2))
for k in range(12):                                   # a strike every half second: a sharp start, a slow fade
    t = np.arange(SR // 2) / SR
    strikes[k * SR // 2:(k + 1) * SR // 2] += (np.sin(2 * np.pi * 220 * t) * (0.25 + 0.75 * np.exp(-t * 40)))[:, None] * 0.1
glued = np.concatenate([Glue()(strikes[i:i + 4096]) for i in range(0, len(strikes), 4096)])
def jab(x):
    w = SR // 100; env = np.sqrt((x[SR:, 0][: (len(x) - SR) // w * w].reshape(-1, w) ** 2).mean(1))
    return 20 * np.log10(np.percentile(env, 99.5) / np.sqrt((x[SR:, 0] ** 2).mean()))
check(f"strikes sit in the music: the glue takes a strike's jab from {jab(strikes):.1f} to {jab(glued):.1f} dB over its level",
      jab(glued) < jab(strikes) - 1.5 and np.isfinite(glued).all())
# rain sounds like rain: drops (a patter, a few plinks) and gusts, not a steady hiss; still shaped to cover voices, and
# never sharp (the biggest drops are capped)
from duskfm.fx import Rain  # noqa: E402
rain_bed = Rain(np.random.default_rng(4))
wet = np.concatenate([rain_bed(SR // 4, 0.4) for _ in range(80)])[SR:]
halves = [20 * np.log10(np.sqrt((wet[i:i + SR // 2] ** 2).mean())) for i in range(0, len(wet) - SR // 2, SR // 2)]
Pw, fw = np.abs(np.fft.rfft(wet[:, 0])) ** 2, np.fft.rfftfreq(len(wet), 1 / SR)
speech = Pw[(fw > 300) & (fw < 3400)].sum() / Pw.sum()
crest = 20 * np.log10(np.abs(wet).max() / np.sqrt((wet ** 2).mean()))
d = np.abs(np.diff(wet[:, 0]))
check(f"rain sounds like rain: it swells with the gusts ({max(halves) - min(halves):.1f} dB), {speech:.0%} of it where speech is, "
      f"drops but nothing sharp (peaks {crest:.0f} dB over its level), no clicks between blocks",
      max(halves) - min(halves) > 3 and speech > 0.6 and crest < 22 and d[SR // 4 - 1::SR // 4].max() <= np.percentile(d, 99.99))
# the electric guitar's pick was "offensive" (its first instant averaged 2.4 kHz, the piano's 1.3): a round pick now,
# no brighter at the start than the piano, while the nylon guitar keeps the riff's raw pluck
def start_brightness(inst, st):
    vals = []
    for m in (59, 62, 64, 67, 69):
        x = synth.render(inst, m, 1.2, 0.6, st)[: int(0.025 * SR)]
        P, f = np.abs(np.fft.rfft(x * np.hanning(len(x)), 4096)) ** 2, np.fft.rfftfreq(4096, 1 / SR)
        vals.append((P * f).sum() / P.sum())
    return float(np.mean(vals))
picks = {i: round(start_brightness(i, st)) for i, st in (("eguitar", 0.6), ("felt", 0.0), ("guitar", 0.0))}
check(f"the electric guitar's pick is round: its notes start at {picks['eguitar']} Hz (it was ~2400)", picks["eguitar"] < 1200)
# the electric guitar, rebuilt stage by stage with the household rating each: the string was the fake part (a plain
# Karplus-Strong loop stripped a steel string to a sine within a quarter second). Now it rings like the real ones
# measured (direct-in recordings: ~8 dB down after a second, harmonics still there), in tune, through a valve amp and
# speaker: clean in the middle of the dial, crunchy toward synthwave.
def steel(m, st):
    x = synth.render("eguitar", m, 2.0, 0.6, st)
    f0 = 440 * 2 ** ((m - 69) / 12)
    lvl = lambda a, b: 20 * np.log10(np.sqrt((x[int(a * SR):int(b * SR)] ** 2).mean()))
    seg = x[int(0.5 * SR):int(1.5 * SR)]
    X, fr = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), 1 << 17)), np.fft.rfftfreq(1 << 17, 1 / SR)
    h = [X[(fr > f0 * k * 0.98) & (fr < f0 * k * 1.02)].max() for k in range(1, 5)]
    pk = fr[(fr > f0 * 0.97) & (fr < f0 * 1.03)][X[(fr > f0 * 0.97) & (fr < f0 * 1.03)].argmax()]
    return lvl(0.05, 0.3) - lvl(1.0, 1.5), min(20 * np.log10(v / max(h)) for v in h[1:]), 1200 * np.log2(pk / f0)
rings = [steel(m, st) for m in (57, 64, 69) for st in (0.5, 0.9)]
check(f"the electric guitar rings like a steel string: {max(r[0] for r in rings):.0f} dB down after a second at most "
      f"(real ~8; it was 19-32), its 2nd-4th harmonics still within {-min(r[1] for r in rings):.0f} dB a second in, "
      f"in tune within {max(abs(r[2]) for r in rings):.1f} cents", max(r[0] for r in rings) < 16 and min(r[1] for r in rings) > -40
      and max(abs(r[2]) for r in rings) < 3, rings)
# low energy is a quiet kit: no big snare the moment the drums come in, softer kicks than a driving song's
calm = {(e.inst, round(e.vel, 1)) for st in (0.0, 0.5, 0.85, 1.0) for sd in (1, 2, 3)
        for c in [Composer(seed=sd, style=st, energy=0.13)] for _ in range(24) for e in c.next_bar().events}
busy = max(e.vel for c in [Composer(seed=1, style=0.85, energy=0.6)] for _ in range(24)
           for e in c.next_bar().events if e.inst == "kick")
kicks = [v for inst, v in calm if inst == "kick"]
check(f"low energy plays a quiet kit: a rim click, no snare, kicks no harder than {max(kicks)} (a driving song's {busy:.2f})",
      kicks and not any(inst == "snare" for inst, v in calm) and max(kicks) <= busy - 0.1, sorted(calm)[:8])
# the tune: long notes and downbeats rest on the chord, never a semitone above one of its notes (the rub)
from duskfm.compose import QUALITY  # noqa: E402
rubs, long_notes, repeats = [], 0, 0
for sd in range(40):
    comp = Composer(seed=sd, style=(sd % 8) / 8, energy=0.3 + (sd % 5) * 0.15)
    comp.next_bar()
    tonic = comp.tonic if comp.song.mode == "major" else (comp.tonic + 9) % 12
    for name, phrase in comp.song.phrases.items():
        for k, notes in enumerate(phrase):
            degree, quality = comp.song.prog[k % len(comp.song.prog)]
            chord = {(degree + x) % 12 for x in QUALITY[quality][:4]}
            for n, (at, length, note, loud) in enumerate(notes):
                if length >= 1 or at % 1 == 0:
                    long_notes += 1
                    if (note - tonic - 1) % 12 in chord and (note - tonic) % 12 not in chord:
                        rubs.append((sd, name, k, note))
                if not 59 <= note <= 72:
                    rubs.append((sd, name, k, note, "range"))
                repeats += n >= 2 and notes[n - 1][2] == notes[n - 2][2] == note
check(f"tunes rest on the chord: none of {long_notes} long or on-the-beat notes rubs a semitone above a chord note; "
      "none stuck on one note", not rubs and repeats == 0 and long_notes > 500, (rubs[:5], repeats, long_notes))
# the mix: the kick is the pulse (the band dips under it and swells back), and it stands clear of the bass
duck_eng = Engine(Composer(seed=1))
duck_eng.pump(1000, 0.85)
d = duck_eng.duck
check("the band ducks under the kick: down within 5 ms, back within a quarter second",
      d[1000 + int(0.005 * SR)] > 0.95 and d[1000 + int(0.12 * SR)] > 0.3 and len(d) < 1000 + int(0.25 * SR) and d[-1] < 0.01)
from scipy.signal import stft as _stft  # noqa: E402
a, _ = bars(22, style=0.0, energy=0.45)
fr, _, Z = _stft(a[SR * 14:].mean(1), SR, nperseg=4096, noverlap=3072)
low = (np.abs(Z) ** 2)[(fr > 40) & (fr < 110)].sum(0)
punch = 10 * np.log10(np.percentile(low, 95) / np.median(low))
check(f"the kick stands clear of the bass (the low end's peaks {punch:.1f} dB over its usual level; real lo-fi ~9, "
      "the old mix 6)", punch > 7.5)

quiet, _ = bars(8, seed=3)
eng_loud = Engine(Composer(seed=3))
eng_loud.boost = 12
loud = np.concatenate([eng_loud.render_bar() for _ in range(8)])
check(f"boost: louder ({rms(quiet[SR * 4:]):.1f} -> {rms(loud[SR * 4:]):.1f} dBFS) and still never past full scale",
      rms(loud[SR * 4:]) > rms(quiet[SR * 4:]) + 5 and np.abs(loud).max() <= 0.97)

check("lengths: 90m, 2h, 1h30m, 45s, 30", [duration(x) for x in ("90m", "2h", "1h30m", "45s", "30")] == [5400, 7200, 5400, 45, 1800])

out = os.path.join(tempfile.mkdtemp(), "t.wav")
t0 = time.time()
main(["synthwave", "--render", "20s", "-o", out, "--seed", "2"])
with wave.open(out) as w:
    frames = w.readframes(w.getnframes())
    ok = w.getnchannels() == 2 and w.getframerate() == SR and abs(w.getnframes() - 20 * SR) < 10
check(f"--render writes a WAV of the length asked for, faster than real time ({time.time() - t0:.1f}s for 20s)",
      ok and time.time() - t0 < 20)
end = np.frombuffer(frames, "<i2")[-SR // 10:]
check("--render fades out at the end", np.abs(end).max() < 200, np.abs(end).max())

player.PIPES = {"null": ["sh", "-c", "cat > /dev/null"]}       # a stand-in for paplay: plays into nothing
eng = Engine(Composer(seed=4))
pl = player.Player(eng.render_bar)
pl.start()
time.sleep(2)
pl.volume = 0.5
pl.fade_out(0.3)
pl.stopping.wait(5)
check("the player streams, takes a volume change, and fades out to a stop", pl.stopping.is_set() and pl.error is None, pl.error)
r = subprocess.run([sys.executable, "-m", "duskfm", "--help"], capture_output=True, text=True,
                   cwd=os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
check("duskfm --help names the presets and keys", "nightdrive" in r.stdout and "keys:" in r.stdout, r.stderr[-300:])

print("FAILED" if failed else "ALL PASSED")
sys.exit(1 if failed else 0)
