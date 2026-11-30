"""Hosting the JavaScript engine: the player page (one self-contained HTML file), and `Station`, the engine run under
Node.js for programs that aren't a browser (the duskfm command, housefm).

The engine lives in duskfm/web/ as plain JavaScript source: core.js (Python's random, exactly, and the DSP),
compose.js, synth.js, fx.js, engine.js, station.js; worker.js wraps it for the page, node.js for Node.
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
ENGINE = ["dials.js", "core.js", "compose.js", "synth.js", "fx.js", "engine.js", "station.js"]
SR = 44100


def _read(name: str) -> str:
    return (WEB / name).read_text(encoding="utf-8")


def page(manifest: str = "") -> str:
    """The player: one HTML file with the whole engine inside it. Open it in any browser, from a server or straight
    from the disk (file://), online or not. `manifest`: extra <head> markup (a web app manifest link, for a host
    that serves one)."""
    engine = "\n".join(_read(n) for n in ENGINE + ["worker.js"])
    app = _read("dials.js") + "\n" + _read("app.js").replace("__VERSION__", __version__)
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
        st.set(style=0.8)         # also energy, mood ("" for none), drift, rain, boost, preset, next
        st.label, st.section, st.seed, st.style, ...
        st.close()

    Thread-safe: one thread can render while another changes the dials."""

    def __init__(self, seed: int | None = None, style: float = 0.0, energy: float = 0.45, drift: bool = False,
                 mood: str | None = None, rain: float = 0.0, boost: float = 0.0, format: str = "s16", node: str | None = None):
        exe = node or find_node()
        if not exe:
            raise RuntimeError(NO_NODE)
        self.format = "f32" if format == "f32" else "s16"
        self.width = 8 if self.format == "f32" else 4
        self.lock = threading.Lock()
        self.proc = subprocess.Popen([exe, str(WEB / "node.js")], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        seed = random.SystemRandom().randrange(2 ** 31) if seed is None else int(seed)
        self.state = {"seed": seed, "style": style, "energy": energy, "drift": drift, "mood": mood or None,
                      "rain": rain, "boost": boost, "label": "", "section": "", "tempo": 0.0}
        self._send({"op": "start", "format": self.format, **{k: v for k, v in self.state.items() if k in
                    ("seed", "style", "energy", "drift", "mood", "rain", "boost")}})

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

    def note(self, inst: str, note: float, dur: float = 1.0, vel: float = 0.6, style: float = 0.0) -> bytes:
        """One instrument's note alone (stereo, the same in both sides)."""
        with self.lock:
            self._send({"op": "note", "inst": inst, "note": note, "dur": dur, "vel": vel, "style": style})
            return self._reply()[1]

    def set(self, **kw):
        """Turn the dials: style, energy (0..1), mood (a season, or "" for none), drift, rain (0..1), boost (dB, 0..18),
        preset (a name: the dials jump there and a new song starts), next (a new song)."""
        with self.lock:
            self._send({"op": "set", **kw})
        presets = info()["presets"]
        if kw.get("preset") in presets:
            self.state["style"], self.state["energy"] = presets[kw["preset"]]
        for k in ("style", "energy", "drift", "rain", "boost"):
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
    """The presets ({name: [style, energy]}, and their display names) and the seasons, from the engine's dials.js."""
    src = _read("dials.js")
    return json.loads(src[src.index("{", src.index("DIALS =")):src.rindex("}") + 1])
