"""Hosting the JavaScript engine: the player page (one self-contained HTML file), and `Station`, the engine run under
Node.js for programs that aren't a browser (the duskfm command, housefm).

The engine lives in duskfm/web/ as plain JavaScript source: core.js (seeded randomness and the DSP),
compose.js, synth.js, fx.js, engine.js, codes.js, station.js; worker.js wraps it for the page, node.js for Node.
"""
from __future__ import annotations

import json
import os
import random
import shutil
import subprocess
import threading
from functools import lru_cache
from pathlib import Path

from . import __version__

WEB = Path(__file__).resolve().parent / "web"
ENGINE = ["dials.js", "core.js", "compose.js", "synth.js", "orchestra.js", "gestures.js", "vocal.js", "weird.js", "fx.js", "engine.js", "codes.js", "station.js"]
SR = 44100


def _read(name: str) -> str:
    return (WEB / name).read_text(encoding="utf-8")


def _lean(src: str) -> str:
    """The engine's source without its whole-line comments (the page carries the code, not the notes: they were a
    third of it). Only lines that are nothing but a comment go: a // line, or a /* ... */ block that starts a line
    and ends one. No string in the engine spans lines, so none can be cut (a test checks the page plays the same)."""
    out, block = [], False
    for line in src.split("\n"):
        s = line.strip()
        if block:
            block = not s.endswith("*/") or s.endswith("/*")
            continue
        if s.startswith("//"):
            continue
        if s.startswith("/*") and "*/" not in s[2:]:
            block = True
            continue
        if s.startswith("/*") and s.endswith("*/") and s.find("*/") == len(s) - 2:
            continue
        out.append(line)
    return "\n".join(out)


def page(installable: bool = False) -> str:
    """The player: one HTML file with the whole engine inside it. Open it in any browser, from a server or straight
    from the disk (file://), online or not. `installable`: it links the manifest and service worker that
    `app_files()` writes beside it (for an https host: a phone can then add it to its home screen and open it with
    no connection)."""
    manifest = ('<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n'
                '<link rel="apple-touch-icon" href="icon-192.png">\n<meta name="duskfm-offline" content="sw.js">'
                if installable else "")
    engine = "\n".join(_lean(_read(n)) for n in ENGINE + ["worker.js"])
    app = _lean(_read("dials.js") + "\n" + _read("codes.js") + "\n" + _read("app.js").replace("__VERSION__", __version__))
    for name, src in (("engine", engine), ("app", app)):
        if "</script" in src.lower():
            raise ValueError(f"the {name} source can't be inlined: it contains '</script'")
    html = _read("index.html")
    html = html.replace("<!--MANIFEST-->", manifest)
    html = html.replace("<!--ENGINE-->", f'<script id="dusk-engine" type="text/plain">\n{engine}\n</script>')
    return html.replace("<!--APP-->", f"<script>\n{app}\n</script>")


def find_node() -> str | None:
    """Node.js, to run the engine outside a browser: $DUSKFM_NODE, or node (nodejs) on the PATH."""
    for cand in (os.environ.get("DUSKFM_NODE"), shutil.which("node"), shutil.which("nodejs")):
        if cand and os.path.exists(cand):
            return cand
    return None


NO_NODE = ("duskfm's engine is JavaScript, and outside a browser it runs on Node.js, which isn't here "
           "(install it, or set DUSKFM_NODE to it). Without it: `duskfm --open` plays it in your browser, and "
           "`duskfm --page duskfm.html` writes the player as one file to copy anywhere.")


class Station:
    """duskfm's engine running under Node: bar after bar of stereo PCM, with the dials as live settings.

        st = Station(style=0.3, energy=0.5, mood="fall")
        pcm = st.bar()            # one bar: bytes, interleaved stereo, s16le (format="f32": float32 little-endian)
        st.set(style=0.8)         # also energy, sheen, mood ("" for none), drift, rain, boost, preset, next
        st.label, st.section, st.seed, st.style, ...
        st.close()

    Thread-safe: one thread can render while another changes the dials."""

    def __init__(self, seed: int | None = None, style: float = 0.0, energy: float = 0.45, drift: bool = False,
                 mood: str | None = None, flavour: str | None = None, rain: float = 0.0, boost: float = 0.0, sheen: float | None = None, breath: float | None = None, twist: float | None = None, format: str = "s16",
                 node: str | None = None):
        exe = node or find_node()
        if not exe:
            raise RuntimeError(NO_NODE)
        self.format = "f32" if format == "f32" else "s16"
        self.width = 8 if self.format == "f32" else 4
        self.lock = threading.Lock()
        self.proc = subprocess.Popen([exe, str(WEB / "node.js")], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        seed = random.SystemRandom().randrange(2 ** 31) if seed is None else int(seed)
        sheen = info()["default_sheen"] if sheen is None else sheen
        breath = info()["default_breath"] if breath is None else breath
        twist = info()["default_twist"] if twist is None else twist
        self.state = {"seed": seed, "style": style, "energy": energy, "drift": drift, "mood": mood or None, "flavour": flavour or None,
                      "rain": rain, "boost": boost, "sheen": sheen, "breath": breath, "twist": twist, "label": "", "section": "", "tempo": 0.0}
        self._send({"op": "start", "format": self.format, **{k: v for k, v in self.state.items() if k in
                    ("seed", "style", "energy", "drift", "mood", "flavour", "rain", "boost", "sheen", "breath", "twist")}})

    def _send(self, cmd: dict):
        try:
            self.proc.stdin.write((json.dumps(cmd) + "\n").encode())
            self.proc.stdin.flush()
        except (BrokenPipeError, OSError):
            raise RuntimeError("duskfm's engine (node) stopped") from None

    def _reply(self) -> tuple[dict, bytes]:
        head = self.proc.stdout.readline()
        if not head:
            raise RuntimeError("duskfm's engine (node) stopped")
        msg = json.loads(head)
        if "error" in msg:
            raise RuntimeError(f"duskfm's engine: {msg['error']}")
        body = b""
        if "frames" in msg:
            want = msg["frames"] * self.width
            body = self.proc.stdout.read(want)
            if len(body) != want:
                raise RuntimeError("duskfm's engine (node) stopped mid-bar")
        return msg, body

    def bar(self) -> bytes:
        """The next bar, rendered: interleaved stereo PCM at 44.1 kHz."""
        with self.lock:
            self._send({"op": "bar"})
            msg, body = self._reply()
        self.state.update(msg.get("state", {}))
        return body

    def note(self, inst: str, note: float, dur: float = 1.0, vel: float = 0.6, style: float = 0.0,
             timbre=None, vibrato: float = 0.0, play: str = "") -> bytes:
        """One instrument's note alone (stereo, the same in both sides). An orchestra instrument goes by name
        ("cello"), or as "orch" with a timbre: a blend ({"cello": 0.5, "trombone": 0.5}) or a vector of numbers;
        play="jazz" plays it as jazz (a scoop up into it, a late wide vibrato, breath when soft, a growl when loud)."""
        with self.lock:
            msg = {"op": "note", "inst": inst, "note": note, "dur": dur, "vel": vel, "style": style}
            if timbre is not None:
                msg["timbre"] = timbre
            if vibrato:
                msg["vibrato"] = vibrato
            if play:
                msg["play"] = play
            self._send(msg)
            return self._reply()[1]

    def set(self, **kw):
        """Turn the dials: style, energy, sheen, breath, twist (0..1: flow .. as written at 0.5 .. wild), mood (a season, or "" for none), drift, rain (0..1), boost (dB, 0..18),
        preset (a name: the dials jump there and a new song starts), next (a new song)."""
        with self.lock:
            self._send({"op": "set", **kw})
        presets = info()["presets"]
        if kw.get("preset") in presets:
            self.state["style"], self.state["energy"], self.state["sheen"], self.state["twist"] = presets[kw["preset"]]
            self.state["flavour"] = info().get("flavours", {}).get(kw["preset"])
        for k in ("style", "energy", "sheen", "breath", "twist", "drift", "rain", "boost"):
            if kw.get(k) is not None:
                v = kw[k]
                self.state[k] = bool(v) if k == "drift" else max(0.0, min(18.0 if k == "boost" else 1.0, float(v)))
        if "mood" in kw and (kw["mood"] in info()["moods"] or not kw["mood"]):
            self.state["mood"] = kw["mood"] or None

    def __getattr__(self, name):
        state = self.__dict__.get("state", {})
        if name in state:
            return state[name]
        raise AttributeError(name)

    def close(self):
        try:
            self.proc.stdin.close()
        except OSError:
            pass
        try:
            self.proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            self.proc.kill()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


@lru_cache(maxsize=1)
def info() -> dict:
    """The presets ({name: [style, energy, sheen, twist]}, and their display names) and the seasons, from the engine's dials.js."""
    src = _read("dials.js")
    return json.loads(src[src.index("{", src.index("DIALS =")):src.rindex("}") + 1])


def _png(size: int) -> bytes:
    """duskfm's icon, drawn here (no image files in the package): a low sun in a dusk sky, over dark water."""
    import struct
    import zlib

    def mix(a, b, t):
        return tuple(round(x + (y - x) * max(0.0, min(1.0, t))) for x, y in zip(a, b))

    rows = []
    for y in range(size):
        v = y / size
        row = bytearray([0])
        for x in range(size):
            u = x / size
            sky = mix((43, 32, 80), (255, 120, 140), (v - 0.1) / 0.55)
            d = ((u - 0.5) ** 2 + ((v - 0.6) * 1.0) ** 2) ** 0.5
            px = mix((255, 196, 120), sky, (d - 0.2) / 0.012) if v < 0.62 else (20, 17, 31)
            if 0.62 <= v and int((v - 0.62) * size / max(1, size // 40)) % 3 == 0 and abs(u - 0.5) < 0.22 - (v - 0.62) * 0.4:
                px = mix((20, 17, 31), (255, 160, 120), 0.55)     # the sun's light on the water
            row += bytes(px)
        rows.append(bytes(row))
    raw = zlib.compress(b"".join(rows), 9)

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", raw) + chunk(b"IEND", b""))


SERVICE_WORKER = """/* duskfm's service worker: keeps the player on the phone, so it opens with no connection. Online, the page
   comes fresh (and the copy is updated); offline, or on a signal too weak to answer within a few seconds, the copy. */
const CACHE = "duskfm-%s";
const FILES = ["./", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("duskfm-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const fresh = fetch(req).then((r) => { if (r.ok) cache.put("./", r.clone()); return r; });
      const late = new Promise((res) => setTimeout(res, 4000));
      try {
        const r = await Promise.race([fresh, late]);
        if (r && r.ok) return r;
      } catch (err) { /* offline */ }
      return (await cache.match("./")) || fresh;
    })());
  } else {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
  }
});
"""


def app_files() -> dict:
    """The player as an installable web app, for an https host: {name: bytes} to put in one folder (index.html, the
    service worker, the manifest, two icons). Opened once, it keeps itself on the phone and plays offline."""
    manifest = {"name": "duskfm", "short_name": "duskfm", "description": "Endless lo-fi to synthwave, made on the spot.",
                "start_url": "./", "scope": "./", "display": "standalone", "background_color": "#14111f",
                "theme_color": "#14111f", "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any maskable"},
                                                     {"src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable"}]}
    # ("maskable": the picture fills the square to its edges, so Android shapes it; without it, Android shrinks it
    # into a white circle)
    return {"index.html": page(installable=True).encode(), "sw.js": (SERVICE_WORKER % __version__).encode(),
            "manifest.webmanifest": json.dumps(manifest, indent=1).encode(), "icon-192.png": _png(192), "icon-512.png": _png(512)}
