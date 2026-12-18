"""duskfm: endless, never-repeating music from lo-fi to synthwave, made on the spot.

    duskfm                         lo-fi, in the terminal (the engine runs on Node.js)
    duskfm synthwave               a preset (lofi, synthwave, citypop, dnb... `duskfm --help` lists them)
    duskfm --style 0.3 --energy 0.6 --drift
    duskfm --sheen 1               polished: airy, wide, a held sub, a singer (0 is dusty lo-fi; the default is between)
    duskfm --boost 9 --rain 0.5    louder than the volume alone goes; a rain bed that covers voices
    duskfm --open                  the player in your browser (no Node needed)
    duskfm --page duskfm.html      the player as one file: copy it anywhere (a phone, a PC without Python) and open it
    duskfm --serve 8040            the player on this machine's network, for a phone to open (and save)
    duskfm --app site/             an installable web app (for an https host): a phone keeps it and plays it offline
    duskfm --render 2h -o work.wav to a file instead
"""
from __future__ import annotations

import argparse
import http.server
import os
import re
import select
import shutil
import sys
import tempfile
import time
import wave
import webbrowser

from . import __version__
from .host import NO_NODE, SR, Station, app_files, find_node, info, page
from .player import Player, scaled

KEYS_HELP = ("keys: ←/→ style (lo-fi ↔ synthwave)  ↑/↓ energy  ,/. sheen  t/T twist  m mood  +/- volume  ]/[ boost  r rain  d drift  n next  "
             "1-9 0 presets  p next preset  space pause  q quit")


def style_name(style: float, energy: float) -> str:
    if energy < 0.12:
        return "ambient"
    if style < 0.3:
        return "chillhop" if energy > 0.6 else "lo-fi"
    if style < 0.7:
        return "chillwave"
    return "night drive" if energy > 0.78 else "synthwave"


def duration(text: str) -> float:
    """'90m', '2h', '1h30m', '45s', '30' (minutes) -> seconds."""
    if re.fullmatch(r"\d+(\.\d+)?", text):
        return float(text) * 60
    parts = re.findall(r"(\d+(?:\.\d+)?)\s*([hms])", text.lower())
    if not parts or "".join(a + b for a, b in parts) != re.sub(r"\s", "", text.lower()):
        raise argparse.ArgumentTypeError(f"not a length: {text!r} (try 90m, 2h, 1h30m)")
    return sum(float(n) * {"h": 3600, "m": 60, "s": 1}[u] for n, u in parts)


def unit(text: str) -> float:
    v = float(text)
    if not 0 <= v <= 1:
        raise argparse.ArgumentTypeError("between 0 and 1")
    return v


CODE_RE = re.compile(r"([0-9a-f]{8})-?([0-9a-f]{12})", re.I)


FLAVOURS = [None, "chip", "vapor", "dark", "dub", "dnb", "city", "otherwave", "kosmo", "dubt", "pulse", "bale", "garage"]   # as codes.js numbers them
ROW = "1234567890"                                    # the first ten presets; p steps through them all


def seed_or_code(v: str):
    """--seed: a number, or a station code (the page's and duskfm's own: the seed in 8 hex digits, then a byte each for
    style, energy, sheen and breath, then the season (0 for none), then the flavour (FLAVOURS' index), then a byte for the twist. A code gives a dict."""
    if v.strip().isdigit():
        return int(v)
    m = CODE_RE.fullmatch(v.strip())
    if not m:
        raise argparse.ArgumentTypeError(f"{v!r} is neither a seed nor a station code (like 5f3a09c2-0073801a000080)")
    h = (m.group(1) + m.group(2)).lower()
    out = {"seed": int(h[:8], 16)}
    for i, k in enumerate(("style", "energy", "sheen", "breath")):
        out[k] = round(int(h[8 + 2 * i:10 + 2 * i], 16) / 255, 2)
    moods = info()["moods"]
    out["mood"] = moods[int(h[16], 16) - 1] if 0 < int(h[16], 16) <= len(moods) else None
    out["flavour"] = FLAVOURS[int(h[17], 16)] if int(h[17], 16) < len(FLAVOURS) else None
    out["twist"] = round(int(h[18:20], 16) / 255, 2)
    return out


def code_of(st) -> str:
    """The station's code, as the engine and the page write it (seed, then the dials a byte each, then the season)."""
    moods = info()["moods"]
    dials = "".join(f"{round(max(0.0, min(1.0, float(getattr(st, k)))) * 255):02x}" for k in ("style", "energy", "sheen", "breath"))
    fl = FLAVOURS.index(st.flavour) if st.flavour in FLAVOURS else 0
    tw = round(max(0.0, min(1.0, float(getattr(st, "twist", 0.5)))) * 255)
    return f"{int(st.seed) & 0xffffffff:08x}-{dials}{moods.index(st.mood) + 1 if st.mood in moods else 0:x}{fl:x}{tw:02x}"


def parse(argv):
    presets, moods = info()["presets"], info()["moods"]
    p = argparse.ArgumentParser(prog="duskfm", description=__doc__.split("\n")[0],
                                formatter_class=argparse.RawDescriptionHelpFormatter,
                                epilog="presets: " + ", ".join(f"{k} (style {s}, energy {e})" for k, (s, e, *_) in presets.items())
                                + "\n\n" + KEYS_HELP)
    p.add_argument("preset", nargs="?", choices=list(presets), help="where to start (default lofi)")
    p.add_argument("--style", type=unit, help="0 lo-fi .. 0.5 chillwave .. 1 synthwave")
    p.add_argument("--energy", type=unit, help="0 ambient (no drums) .. 1 driving")
    p.add_argument("--sheen", type=unit, default=None, help="0 dusty (lo-fi's dark, worn record) .. 1 "
                   f"polished: airy, wide, a held sub, denser, songs that sway between two chords, and a singer (default {info()['default_sheen']:g})")
    p.add_argument("--breath", type=unit, default=None, help="breaths, gasps and moans around the tune: "
                   f"0 none .. 1 expressive (default {info()['default_breath']:g})")
    p.add_argument("--twist", type=unit, default=None, help="how the songs move: 0 flow (long, steady, nothing to notice: "
                   "for working) .. 0.5 as written .. 1 wild (builds, drops, key changes, stutters) "
                   f"(default {info()['default_twist']:g})")
    p.add_argument("--mood", choices=moods, help="a season laid over the style: " + ", ".join(moods)
                   + " (the harmony, pace, band, room and weather lean its way)")
    p.add_argument("--drift", action="store_true", help="let the style and energy wander slowly on their own")
    p.add_argument("--volume", type=float, default=80, help="0-100 (default 80)")
    p.add_argument("--boost", type=float, default=0, help="dB of extra loudness, 0-18: compressed and limited, "
                   "so it gets louder without clipping (default 0)")
    p.add_argument("--rain", type=unit, default=0, help="a rain bed shaped to cover voices, 0-1 (default 0)")
    p.add_argument("--seed", type=seed_or_code, help="replay a session: its number, or its station code "
                   "(5f3a09c2-0073801a000080: the seed and the dials; shown when you quit, and on the page)")
    p.add_argument("--minutes", type=duration, metavar="LENGTH", help="play this long, then fade out (e.g. 90m, 2h)")
    p.add_argument("--backend", help="paplay, pw-cat or aplay (default: the first that's here)")
    p.add_argument("--render", type=duration, metavar="LENGTH", help="write LENGTH of music to a WAV file instead")
    p.add_argument("-o", "--output", default="duskfm.wav", help="the file for --render (default duskfm.wav)")
    p.add_argument("--open", action="store_true", help="open the player in your web browser instead")
    p.add_argument("--page", metavar="PATH", nargs="?", const="duskfm.html",
                   help="write the player (one self-contained HTML file) to PATH (default duskfm.html)")
    p.add_argument("--app", metavar="FOLDER", help="write the player as an installable web app into FOLDER, for an https "
                   "host: a phone can add it to its home screen and play it with no connection")
    p.add_argument("--serve", metavar="PORT", type=int, nargs="?", const=8040,
                   help="serve the player on this machine's network (default port 8040)")
    p.add_argument("--version", action="version", version=f"duskfm {__version__}")
    a = p.parse_args(argv)
    code = a.seed if isinstance(a.seed, dict) else {}
    if code:                                     # a station code: its seed, and its dials where you gave none
        a.seed = code["seed"]
        for k in ("style", "energy", "sheen", "breath", "twist"):
            if getattr(a, k) is None:
                setattr(a, k, code[k])
        a.mood = a.mood or code["mood"]
        a.flavour = code["flavour"]
    s, e, sh, tw = presets[a.preset or "lofi"]                 # (a station sets its sheen and twist too; breath is yours)
    a.sheen = sh if a.sheen is None else a.sheen
    a.twist = tw if a.twist is None else a.twist
    for k in ("sheen", "breath", "twist"):
        if getattr(a, k) is None:
            setattr(a, k, info()[f"default_{k}"])
    a.flavour = getattr(a, "flavour", None) or info().get("flavours", {}).get(a.preset)   # chiptune, vaporwave, darkwave
    a.style = s if a.style is None else a.style
    a.energy = e if a.energy is None else a.energy
    a.boost = max(0.0, min(18.0, a.boost))
    a.volume = max(0.0, min(100.0, a.volume))
    return a


def dial_hash(a) -> str:
    """The dials as the page's #fragment, so it opens where the command line said."""
    parts = [f"style={a.style:g}", f"energy={a.energy:g}"]
    if a.mood:
        parts.append(f"mood={a.mood}")
    if a.drift:
        parts.append("drift=1")
    if a.sheen != info()["default_sheen"]:
        parts.append(f"sheen={a.sheen:g}")
    if a.twist != info()["default_twist"]:
        parts.append(f"twist={a.twist:g}")
    if a.seed is not None:
        parts.append(f"seed={a.seed}")
    return "#" + "&".join(parts)


def write_page(path: str) -> int:
    with open(path, "w", encoding="utf-8") as f:
        f.write(page())
    print(f"{path}: the duskfm player, everything in one file ({os.path.getsize(path) // 1024} KB). Open it in any "
          f"browser, from anywhere: no Python, no server, no connection needed.")
    return 0


def write_app(folder: str) -> int:
    os.makedirs(folder, exist_ok=True)
    for name, data in app_files().items():
        with open(os.path.join(folder, name), "wb") as f:
            f.write(data)
    print(f"{folder}: the duskfm player as an installable web app ({', '.join(app_files())}). Serve the folder over "
          "https; opened once, it stays on the phone and plays offline.")
    return 0


def open_page(a) -> int:
    folder = os.path.join(tempfile.gettempdir(), f"duskfm-{os.getuid() if hasattr(os, 'getuid') else 'user'}")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"duskfm-{__version__}.html")
    with open(path, "w", encoding="utf-8") as f:
        f.write(page())
    url = "file://" + path.replace(os.sep, "/") + dial_hash(a)
    if not webbrowser.open(url):
        print(f"open this in a browser: {url}")
    else:
        print(f"opened the player in your browser ({path})")
    return 0


def serve(a) -> int:
    html = page().encode()

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path.split("?")[0] not in ("/", "/index.html", "/duskfm.html"):
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)

        def log_message(self, *args):
            pass

    srv = http.server.ThreadingHTTPServer(("", a.serve), Handler)
    print(f"duskfm {__version__}: the player is at http://{socket_name()}:{a.serve}/ (any device on this network; "
          f"'Save for offline' keeps a copy on it). Ctrl-C stops.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


def socket_name() -> str:
    import socket
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))         # no packet is sent: it only picks the outward interface
            return s.getsockname()[0]
    except OSError:
        return "localhost"


def station(a) -> Station:
    return Station(seed=a.seed, style=a.style, energy=a.energy, drift=a.drift, mood=a.mood, rain=a.rain, boost=a.boost,
                   sheen=a.sheen, breath=a.breath, twist=a.twist, flavour=a.flavour)


def render_file(a) -> int:
    st = station(a)
    total, done, fade = int(a.render * SR), 0, int(min(10, a.render / 4) * SR)
    try:
        with wave.open(a.output, "wb") as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(SR)
            while done < total:
                block = st.bar()[: (total - done) * 4]
                frames = len(block) // 4
                left = total - done
                g0, g1 = min(1.0, left / fade) ** 2, min(1.0, (left - frames) / fade) ** 2     # fade out at the end (squared: as the ear hears a fade)
                w.writeframes(scaled(block, a.volume / 100 * g0, a.volume / 100 * g1))
                done += frames
                print(f"\r{a.output}: {done / SR / 60:5.1f} of {total / SR / 60:.1f} min  {st.label}   ", end="", flush=True)
    finally:
        st.close()
    print(f"\ndone (universe {code_of(st)}: duskfm --seed {code_of(st)} replays it)")
    return 0


class Keys:
    """Single keypresses from the terminal, without Enter (and without echoing them)."""

    def __init__(self):
        import termios
        import tty
        self.fd = sys.stdin.fileno()
        self.old = termios.tcgetattr(self.fd)
        tty.setcbreak(self.fd)

    def read(self, timeout: float) -> str | None:
        if not select.select([sys.stdin], [], [], timeout)[0]:
            return None
        ch = os.read(self.fd, 1).decode(errors="ignore")
        if ch == "\x1b" and select.select([sys.stdin], [], [], 0.02)[0]:
            ch += os.read(self.fd, 2).decode(errors="ignore")
        return ch

    def close(self):
        import termios
        termios.tcsetattr(self.fd, termios.TCSADRAIN, self.old)


def meter(v: float) -> str:
    n = round(v * 8)
    return "▮" * n + "▯" * (8 - n)


def play(a) -> int:
    st = station(a)
    player = Player(st.bar, backend=a.backend)
    player.volume = a.volume / 100
    player.start()
    interactive = sys.stdin.isatty() and sys.stdout.isatty()
    keys = Keys() if interactive else None
    started, rain_levels = time.time(), [0.0, 0.35, 0.7]
    presets, moods = info()["presets"], [None, *info()["moods"]]
    picked = a.preset or "lofi"                      # (p steps on from here)
    print(f"duskfm {__version__} · playing through {player.backend}" + (f"\n{KEYS_HELP}" if interactive else ""))
    try:
        while not player.stopping.is_set():
            if a.minutes and time.time() - started > a.minutes and not player.fade:
                player.fade_out(30)
            k = keys.read(0.25) if keys else (time.sleep(0.5) or None)
            if k in ("q", "Q", "\x03"):
                player.fade_out(1.5)
            elif k == "\x1b[C":
                st.set(style=min(1.0, st.style + 0.1))
            elif k == "\x1b[D":
                st.set(style=max(0.0, st.style - 0.1))
            elif k == "\x1b[A":
                st.set(energy=min(1.0, st.energy + 0.1))
            elif k == "\x1b[B":
                st.set(energy=max(0.0, st.energy - 0.1))
            elif k in ("+", "="):
                player.volume = min(1.0, player.volume + 0.05)
            elif k in ("-", "_"):
                player.volume = max(0.0, player.volume - 0.05)
            elif k == ".":
                st.set(sheen=min(1.0, round(st.sheen + 0.1, 2)))
            elif k == ",":
                st.set(sheen=max(0.0, round(st.sheen - 0.1, 2)))
            elif k == "t":                                 # twist: toward wild; T: toward flow
                st.set(twist=min(1.0, round(st.twist + 0.1, 2)))
            elif k == "T":
                st.set(twist=max(0.0, round(st.twist - 0.1, 2)))
            elif k == "]":
                st.set(boost=min(18.0, st.boost + 3))
            elif k == "[":
                st.set(boost=max(0.0, st.boost - 3))
            elif k == "r":
                st.set(rain=rain_levels[(rain_levels.index(min(rain_levels, key=lambda v: abs(v - st.rain))) + 1) % 3])
            elif k == "m":                                 # no mood, then each season in turn
                st.set(mood=moods[(moods.index(st.mood) + 1) % len(moods)] or "")
            elif k == "d":
                st.set(drift=not st.drift)
            elif k == "n":
                st.set(next=True)
            elif k == " ":
                player.paused = not player.paused
            elif k and k in ROW and ROW.index(k) < len(presets):   # 1-9, then 0 for the tenth
                picked = list(presets)[ROW.index(k)]
                st.set(preset=picked)
            elif k == "p":                                         # the next preset, round and round
                names = list(presets)
                picked = names[(names.index(picked) + 1) % len(names)] if picked in names else names[0]
                st.set(preset=picked)
            if interactive:
                status = (f"\r\x1b[2K{'❚❚ paused · ' if player.paused else ''}{st.label or 'tuning in…'}  "
                          f"style {meter(st.style)}  energy {meter(st.energy)}  sheen {meter(st.sheen)}  {st.mood or 'no mood'}  vol {round(player.volume * 100)}%"
                          f"  boost +{st.boost:g} dB  rain {'off' if not st.rain else f'{st.rain:g}'}"
                          f"{'  drift' if st.drift else ''}")
                cols = shutil.get_terminal_size((100, 24)).columns or 100
                print(status[: cols + 4], end="", flush=True)            # +4: the line-clearing code isn't seen
    except KeyboardInterrupt:
        pass
    finally:
        player.stop()
        if keys:
            keys.close()
        st.close()
    print(f"\n{'error: ' + str(player.error) if player.error else 'goodnight'} (universe {code_of(st)}: duskfm --seed {code_of(st)} replays it)")
    return 1 if player.error else 0


def main(argv=None) -> int:
    a = parse(sys.argv[1:] if argv is None else argv)
    if a.page:
        return write_page(a.page)
    if a.open:
        return open_page(a)
    if a.app:
        return write_app(a.app)
    if a.serve:
        return serve(a)
    if not find_node():
        print(f"duskfm: {NO_NODE}", file=sys.stderr)
        return 1
    try:
        return render_file(a) if a.render else play(a)
    except RuntimeError as e:
        print(f"\nduskfm: {e}", file=sys.stderr)
        return 1


def cli():
    sys.exit(main())


__all__ = ["main", "cli", "style_name"]
