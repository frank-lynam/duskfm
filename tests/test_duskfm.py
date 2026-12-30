"""duskfm's checks for the Python side (standard library only): the player page builds into one self-contained file,
the engine runs under Node and streams bars that replay from a seed, the dials answer, the command line renders,
plays, serves and explains itself, and nothing breaks without Node. Then the engine's own checks
(tests/test_engine.js), which need only Node.

    python3 tests/test_duskfm.py
"""
import array
import json
import math
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import wave

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
sys.path.insert(0, ROOT)
from duskfm import Station, info, page, player, __version__  # noqa: E402
from duskfm.cli import duration, main  # noqa: E402
from duskfm.host import find_node  # noqa: E402

failed = False
SR = 44100


def check(name, cond, info=""):
    global failed
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else f"  {info}"))
    failed |= not cond


def level(pcm: bytes) -> float:
    a = array.array("h", pcm)
    return 20 * math.log10(math.sqrt(sum(v * v for v in a) / max(1, len(a))) / 32768 + 1e-12)


html = page()
check(f"the player page is one self-contained file ({len(html) // 1024} KB): the engine and the page inside, nothing "
      "fetched from anywhere", '<script id="dusk-engine"' in html and "class Composer" in html and "<!--" not in html.split("<body>")[1]
      and "src=" not in html and "http://" not in html.replace("http://www.w3.org", "") and len(html) < 480_000)   # (its code without the comments; the orchestra's recipes: ~25 KB of measured numbers)
check("the Python and browser engine versions agree",
      f'D.VERSION = "{__version__}";' in open(os.path.join(ROOT, "duskfm", "web", "station.js"), encoding="utf-8").read())
presets, moods = info()["presets"], info()["moods"]
check("the presets and seasons come from the engine's own dials.js", presets["nightdrive"][:2] == [1.0, 0.85] and len(presets["nightdrive"]) == 4 and moods == ["spring", "summer", "fall", "winter"])
check("lengths: 90m, 2h, 1h30m, 45s, 30", [duration(x) for x in ("90m", "2h", "1h30m", "45s", "30")] == [5400, 7200, 5400, 45, 1800])

if find_node():
    # the page carries the engine without its whole-line comments (_lean): it must play exactly what the files play
    import tempfile
    from duskfm.host import ENGINE, _lean, _read
    lean = tempfile.mkdtemp()
    for n in ENGINE:
        open(os.path.join(lean, n), "w").write(_lean(_read(n)))
    probe = ("const path = require('path'), dir = process.argv[1];"
             "for (const f of " + json.dumps(ENGINE) + ") require(path.join(dir, f));"
             "const st = new DUSK.Station({ seed: 28, style: 0.12, energy: 0.65 }); let h = 0;"
             "for (let b = 0; b < 4; b++) { const [l] = st.bar(); for (let i = 0; i < l.length; i += 53) h = (h * 31 + Math.round(l[i] * 1e6)) % 1e9; }"
             "console.log(h);")
    web = os.path.join(ROOT, "duskfm", "web")
    hashes = [subprocess.run([find_node(), "-e", probe, d], capture_output=True, text=True).stdout.strip() for d in (web, lean)]
    check(f"the page's engine, without its comments, plays exactly what the source plays ({sum(len(_read(n)) for n in ENGINE) // 1024} KB of source, "
          f"{sum(len(_lean(_read(n))) for n in ENGINE) // 1024} KB in the page)", hashes[0] != "" and hashes[0] == hashes[1], hashes)
    shutil.rmtree(lean)

if not find_node():
    check("Node.js is here (the rest of the checks need it)", False, "install node")
    sys.exit(1)

st = Station(seed=5, style=0.3, energy=0.5)
first = [st.bar() for _ in range(6)]
label = st.label
again = Station(seed=5, style=0.3, energy=0.5)
same = [again.bar() for _ in range(6)] == first
other = Station(seed=6, style=0.3, energy=0.5)
check(f"the engine runs under Node: bars of stereo PCM at a steady level ({level(b''.join(first[2:])):.1f} dBFS), "
      "and a seed replays exactly", same and -24 < level(b"".join(first[2:])) < -12 and other.bar() != first[0] and " BPM · " in label, label)
st.set(mood="winter")
for _ in range(8):
    st.bar()
st.set(preset="nightdrive")
st.bar()
check(f"the dials answer: a season, a preset ({st.label})", "· winter ·" in st.label and st.style == 1.0 and st.energy == 0.85
      and st.mood == "winter", st.state)
sh = Station(seed=5, style=0.3, energy=0.5, sheen=1)
sh_bar = sh.bar()
sh.set(sheen=0.4)
check("sheen: polished from the start, and a dial like the others; it starts halfway unless told; a station sets it (and twist)",
      sh_bar != first[0] and sh.sheen == 0.4 and 'id="sheen"' in html and info()["default_sheen"] == 0.5
      and st.sheen == presets["nightdrive"][2] and st.twist == presets["nightdrive"][3])
check("the page shows how fast it renders (times real time, and how far ahead)", 'id="perf"' in html and "real time" in html)
body = html.split("<body>")[1]
check("the page leads with the stations (tiles that tune and play), the dials folded into a details section that says where they sit; the scene is the whole background, the page in its skin, the band line two lines high",
      body.index('class="stations"') < body.index('aria-label="Now playing"') < body.index('<details class="card tune"')
      and 'id="tunevals"' in body and "min-width: 0" in html and body.index('<canvas id="viz"') < body.index("<main>")
      and "#viz { position: fixed" in html and 'data-skin="vapor"' in html and "dataset.skin" in html and "-webkit-line-clamp: 2" in html and body.index('<details class="card tune"') < body.index('id="style"') and "preset(k); if (!playing) start();" in html)
wide = html[html.index("@media (min-width: 900px) and (min-aspect-ratio: 5/4)"):]
wide = wide[:wide.index("</style>")]
check("a computer gets its own layout: the stations a sidebar (every one in view, rows shrinking to fit), the scene the stage, "
      "a transport dock at the bottom, the dials a popover folded until opened, and the keys still listed",
      "section[aria-label=\"Stations\"]" in wide and "flex: 1 1 0; min-height: 28px" in wide and "section.onair" in wide
      and "details.tune {" in wide and "position: fixed; top: 18px; right: 18px" in wide and ".keys {" in wide
      and "display: none" not in wide.split(".keys {")[1].split("}")[0]
      and 'tune.open = was === "open"' in html)
check("the breath dial: on the page, and the station starts at its default (none); no band dial (the ensemble always plays)",
      'id="breath"' in html and st.breath == info()["default_breath"] == 0 and 'id="ensemble"' not in html and "default_band" not in info())
sh.close()
f32 = Station(seed=5, style=0.3, energy=0.5, format="f32")
fb = f32.bar()
check("float32 for programs that mix (housefm): the same bar, twice the bytes", len(fb) == 2 * len(first[0]))
note = st.note("felt", 60, 1.0, 0.6)
try:
    st.note("kalimba", 60)
    bad = False
except RuntimeError as e:
    bad = "no such instrument" in str(e)
check("one instrument's note alone, and a clear error for one that doesn't exist", len(note) > SR * 4 and bad)
blend = st.note("orch", 50, 1.0, 0.6, timbre={"cello": 0.5, "trombone": 0.5})
check("the orchestra by name or as a blend: half cello, half trombone",
      len(st.note("cello", 50, 1.0, 0.6)) > SR * 4 and len(blend) > SR * 4)
check("the tenor sax played as jazz", len(st.note("tenorsax", 50, 1.0, 0.9, play="jazz")) > SR * 4)
for s in (st, again, other, f32):
    s.close()

out = os.path.join(tempfile.mkdtemp(), "t.wav")
t0 = time.time()
main(["synthwave", "--render", "20s", "-o", out, "--seed", "2"])
took = time.time() - t0
with wave.open(out) as w:
    frames = w.readframes(w.getnframes())
    ok = w.getnchannels() == 2 and w.getframerate() == SR and abs(w.getnframes() - 20 * SR) < 10
check(f"--render writes a WAV of the length asked for, faster than real time ({took:.1f}s for 20s)", ok and took < 20)
end = array.array("h", frames[-SR // 10 * 4:])
check("--render fades out at the end", max(abs(v) for v in end) < 200, max(abs(v) for v in end))

player.PIPES = {"null": ["sh", "-c", "cat > /dev/null"]}       # a stand-in for paplay: plays into nothing
with Station(seed=4) as s4:
    pl = player.Player(s4.bar)
    pl.start()
    time.sleep(2)
    pl.volume = 0.5
    pl.fade_out(0.3)
    pl.stopping.wait(5)
check("the player streams, takes a volume change, and fades out to a stop", pl.stopping.is_set() and pl.error is None, pl.error)
half = player.scaled(array.array("h", [1000, -1000, 2000, -2000]).tobytes(), 0.5)
glide = array.array("h", player.scaled(array.array("h", [1000] * 8).tobytes(), 1.0, 0.0))
check("volume and fades in plain Python", array.array("h", half).tolist() == [500, -500, 1000, -1000]
      and glide[0] == 1000 and glide[-1] < 300 and list(glide) == sorted(glide, reverse=True))

r = subprocess.run([sys.executable, "-m", "duskfm", "--help"], capture_output=True, text=True, cwd=ROOT)
check("duskfm --help names the presets (all eighteen: the smooth five too), the keys (p steps through them) and the page",
      all(k in r.stdout for k in presets) and len(presets) == 18 and "p next preset" in r.stdout and "keys:" in r.stdout
      and "--page" in r.stdout, r.stderr[-300:])
pg = os.path.join(tempfile.mkdtemp(), "p.html")
r = subprocess.run([sys.executable, "-m", "duskfm", "--page", pg], capture_output=True, text=True, cwd=ROOT)
check("duskfm --page writes the player", r.returncode == 0 and open(pg, encoding="utf-8").read() == html, r.stderr[-300:])
appdir = tempfile.mkdtemp()
r = subprocess.run([sys.executable, "-m", "duskfm", "--app", appdir], capture_output=True, text=True, cwd=ROOT)
files = sorted(os.listdir(appdir))
ihtml = open(os.path.join(appdir, "index.html"), encoding="utf-8").read()
png = open(os.path.join(appdir, "icon-512.png"), "rb").read()
mani = json.load(open(os.path.join(appdir, "manifest.webmanifest"), encoding="utf-8"))
check("its icons are maskable (Android shapes them, instead of shrinking them into a white circle)",
      all("maskable" in i.get("purpose", "") for i in mani["icons"]), mani["icons"])
check(f"duskfm --app writes an installable web app ({', '.join(files)}): the page links its manifest and service worker",
      r.returncode == 0 and files == ["icon-192.png", "icon-512.png", "index.html", "manifest.webmanifest", "sw.js"]
      and 'rel="manifest"' in ihtml and 'content="sw.js"' in ihtml and png.startswith(b"\x89PNG") and "rel=\"manifest\"" not in html, r.stderr[-300:])
env = {**os.environ, "PATH": "/nonexistent", "DUSKFM_NODE": "/nonexistent/node"}
r = subprocess.run([sys.executable, "-m", "duskfm"], capture_output=True, text=True, cwd=ROOT, env=env)
r2 = subprocess.run([sys.executable, "-m", "duskfm", "--page", pg], capture_output=True, text=True, cwd=ROOT, env=env)
check("without Node: the player says what to do instead (the browser, the page), and --page still works",
      r.returncode == 1 and "--open" in r.stderr and r2.returncode == 0, r.stderr[-300:])
with socket.socket() as sk:
    sk.bind(("127.0.0.1", 0))
    port = sk.getsockname()[1]
srv = subprocess.Popen([sys.executable, "-m", "duskfm", "--serve", str(port)], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
try:
    body = ""
    for _ in range(50):
        try:
            body = urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=2).read().decode()
            break
        except OSError:
            time.sleep(0.1)
    check("duskfm --serve serves the player on the network", body == html)
finally:
    srv.terminate()
    srv.wait()

if os.environ.get("DUSKFM_SKIP_ENGINE"):
    print("FAILED" if failed else "ALL PASSED (engine checks skipped)")
    sys.exit(1 if failed else 0)
from duskfm.cli import parse, code_of  # noqa: E402
a = parse(["--seed", "5ff809c2-00738059301a", "--energy", "0.9"])
st = Station(seed=7, style=0.5, energy=0.6, sheen=0.2, breath=0.0, mood="winter")
check("a station code: --seed takes one (its seed and dials, a dial you give winning), and quitting shows one the page reads alike",
      (a.seed, a.style, a.energy, a.sheen, a.breath, a.mood, a.twist) == (1610090946, 0.0, 0.9, 0.5, 0.35, "fall", 0.1)
      and code_of(st) == "00000007-809933004080", (vars(a), code_of(st)))
st.close()
print("-- the engine (node tests/test_engine.js)", flush=True)
r = subprocess.run([find_node(), os.path.join(HERE, "test_engine.js")], cwd=ROOT)
check("the engine's checks", r.returncode == 0)

print("FAILED" if failed else "ALL PASSED")
sys.exit(1 if failed else 0)
