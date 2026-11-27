"""duskfm's checks: every preset renders clean audio at a steady level, a seed replays exactly, nothing repeats,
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
def air(a):                                                          # the share of energy above 6 kHz
    p = np.abs(np.fft.rfft(a[:, 0])) ** 2
    return p[np.fft.rfftfreq(len(a), 1 / SR) > 6000].sum() / p.sum()


lo = hi = 0.0
for sd in (1, 2, 11):                                                  # several seeds: one drumless stretch can't decide it
    lo += air(bars(24, seed=sd, style=0, energy=.6)[0][SR * 20:])
    hi += air(bars(24, seed=sd, style=1, energy=.6)[0][SR * 20:])
check("synthwave is brighter than lo-fi (dusty and dark)", hi > lo * 1.5, (lo, hi))
check(f"nothing shrill: under 1% of the energy above 6 kHz, even at synthwave ({hi / 3 * 100:.2f}%; it was 4%)", hi / 3 < 0.01, hi)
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
comp = Composer(seed=9)
plans = [tuple((round(e.t, 3), e.inst, e.note) for e in comp.next_bar().events) for _ in range(64)]
check("it doesn't loop: 64 bars, no 8-bar stretch played twice", len({tuple(plans[i:i + 8]) for i in range(57)}) == 57)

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
