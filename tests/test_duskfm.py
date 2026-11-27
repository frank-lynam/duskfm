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
from duskfm import player  # noqa: E402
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
lo, _ = bars(24, style=0, energy=.6)
hi, _ = bars(24, style=1, energy=.6)
lo, hi = lo[len(lo) // 3:], hi[len(hi) // 3:]                       # past the intro
def air(a):                                                          # the share of energy above 6 kHz
    p = np.abs(np.fft.rfft(a[:, 0])) ** 2
    return p[np.fft.rfftfreq(len(a), 1 / SR) > 6000].sum() / p.sum()
check("synthwave is brighter than lo-fi (dusty and dark)", air(hi) > air(lo) * 2, (air(lo), air(hi)))

a1, _ = bars(6, seed=42)
a2, _ = bars(6, seed=42)
a3, _ = bars(6, seed=43)
check("a seed replays exactly; another seed doesn't", np.array_equal(a1, a2) and not np.array_equal(a1[:SR], a3[:SR]))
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
