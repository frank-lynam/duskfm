"""duskfm: endless, never-repeating music from lo-fi to synthwave, made on the spot.

    duskfm                         lo-fi
    duskfm synthwave               a preset: lofi, chillhop, chillwave, synthwave, nightdrive, ambient
    duskfm --style 0.3 --energy 0.6 --drift
    duskfm --boost 9 --rain 0.5    louder than the volume alone goes; a rain bed that covers voices
    duskfm --render 2h -o work.wav to a file instead (e.g. to play somewhere without Python)
"""
from __future__ import annotations

import argparse
import os
import re
import select
import shutil
import sys
import time
import wave

import numpy as np

from . import __version__
from .compose import MOODS, PRESETS, Composer, style_name
from .engine import Engine
from .player import Player, backends
from .synth import SR

KEYS_HELP = ("keys: ←/→ style (lo-fi ↔ synthwave)  ↑/↓ energy  m mood  +/- volume  ]/[ boost  r rain  d drift  n next  "
             "1-6 presets  space pause  q quit")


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


def parse(argv):
    p = argparse.ArgumentParser(prog="duskfm", description=__doc__.split("\n")[0],
                                formatter_class=argparse.RawDescriptionHelpFormatter,
                                epilog="presets: " + ", ".join(f"{k} (style {s}, energy {e})" for k, (s, e) in PRESETS.items())
                                + "\n\n" + KEYS_HELP)
    p.add_argument("preset", nargs="?", choices=list(PRESETS), help="where to start (default lofi)")
    p.add_argument("--style", type=unit, help="0 lo-fi .. 0.5 chillwave .. 1 synthwave")
    p.add_argument("--energy", type=unit, help="0 ambient (no drums) .. 1 driving")
    p.add_argument("--mood", choices=list(MOODS), help="a season laid over the style: " + ", ".join(MOODS)
                   + " (the harmony, pace, band, room and weather lean its way)")
    p.add_argument("--drift", action="store_true", help="let the style and energy wander slowly on their own")
    p.add_argument("--volume", type=float, default=80, help="0-100 (default 80)")
    p.add_argument("--boost", type=float, default=0, help="dB of extra loudness, 0-18: compressed and limited, "
                   "so it gets louder without clipping (default 0)")
    p.add_argument("--rain", type=unit, default=0, help="a rain bed shaped to cover voices, 0-1 (default 0)")
    p.add_argument("--seed", type=int, help="replay a session (it's shown when you quit)")
    p.add_argument("--minutes", type=duration, metavar="LENGTH", help="play this long, then fade out (e.g. 90m, 2h)")
    p.add_argument("--backend", help="paplay, pw-cat, aplay or sounddevice (default: the first that's here)")
    p.add_argument("--render", type=duration, metavar="LENGTH", help="write LENGTH of music to a WAV file instead")
    p.add_argument("-o", "--output", default="duskfm.wav", help="the file for --render (default duskfm.wav)")
    p.add_argument("--version", action="version", version=f"duskfm {__version__}")
    a = p.parse_args(argv)
    s, e = PRESETS[a.preset or "lofi"]
    a.style = s if a.style is None else a.style
    a.energy = e if a.energy is None else a.energy
    a.boost = max(0.0, min(18.0, a.boost))
    a.volume = max(0.0, min(100.0, a.volume))
    return a


def render_file(a) -> int:
    comp = Composer(seed=a.seed, style=a.style, energy=a.energy, drift=a.drift, mood=a.mood)
    eng = Engine(comp, rain=a.rain, boost=a.boost)
    total, done, fade = int(a.render * SR), 0, int(min(10, a.render / 4) * SR)
    with wave.open(a.output, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        while done < total:
            block = eng.render_bar()[: total - done] * (a.volume / 100)
            k = np.clip((total - done - np.arange(len(block))) / fade, 0, 1)      # fade out at the end
            w.writeframes((np.clip(block * k[:, None], -1, 1) * 32767).astype("<i2").tobytes())
            done += len(block)
            print(f"\r{a.output}: {done / SR / 60:5.1f} of {total / SR / 60:.1f} min  {eng.label}   ", end="", flush=True)
    print(f"\ndone (seed {comp.seed})")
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
    comp = Composer(seed=a.seed, style=a.style, energy=a.energy, drift=a.drift, mood=a.mood)
    eng = Engine(comp, rain=a.rain, boost=a.boost)
    player = Player(eng.render_bar, backend=a.backend)
    player.volume = a.volume / 100
    player.start()
    interactive = sys.stdin.isatty() and sys.stdout.isatty()
    keys = Keys() if interactive else None
    started, rain_levels = time.time(), [0.0, 0.35, 0.7]
    print(f"duskfm {__version__} · playing through {player.backend}" + (f"\n{KEYS_HELP}" if interactive else ""))
    try:
        while not player.stopping.is_set():
            if a.minutes and time.time() - started > a.minutes and not player.fade:
                player.fade_out(30)
            k = keys.read(0.25) if keys else (time.sleep(0.5) or None)
            if k in ("q", "Q", "\x03"):
                player.fade_out(1.5)
            elif k == "\x1b[C":
                comp.style = min(1.0, comp.style + 0.1)
            elif k == "\x1b[D":
                comp.style = max(0.0, comp.style - 0.1)
            elif k == "\x1b[A":
                comp.energy = min(1.0, comp.energy + 0.1)
            elif k == "\x1b[B":
                comp.energy = max(0.0, comp.energy - 0.1)
            elif k in ("+", "="):
                player.volume = min(1.0, player.volume + 0.05)
            elif k in ("-", "_"):
                player.volume = max(0.0, player.volume - 0.05)
            elif k == "]":
                eng.boost = min(18.0, eng.boost + 3)
            elif k == "[":
                eng.boost = max(0.0, eng.boost - 3)
            elif k == "r":
                eng.rain = rain_levels[(rain_levels.index(min(rain_levels, key=lambda v: abs(v - eng.rain))) + 1) % 3]
            elif k == "m":                                # no mood, then each season in turn
                moods = [None, *MOODS]
                comp.mood = moods[(moods.index(comp.mood) + 1) % len(moods)]
            elif k == "d":
                comp.drift = not comp.drift
            elif k == "n":
                comp.skip = True
            elif k == " ":
                player.paused = not player.paused
            elif k and k in "123456":
                comp.style, comp.energy = list(PRESETS.values())[int(k) - 1]
                comp.skip = True
            if interactive:
                status = (f"\r\x1b[2K{'❚❚ paused · ' if player.paused else ''}{eng.label or 'tuning in…'}  "
                          f"style {meter(comp.style)}  energy {meter(comp.energy)}  {comp.mood or 'no mood'}  vol {round(player.volume * 100)}%"
                          f"  boost +{eng.boost:g} dB  rain {'off' if not eng.rain else f'{eng.rain:g}'}"
                          f"{'  drift' if comp.drift else ''}")
                cols = shutil.get_terminal_size((100, 24)).columns or 100
                print(status[: cols + 4], end="", flush=True)            # +4: the line-clearing code isn't seen
    except KeyboardInterrupt:
        pass
    finally:
        player.stop()
        if keys:
            keys.close()
    print(f"\n{'error: ' + str(player.error) if player.error else 'goodnight'} (seed {comp.seed}: duskfm --seed {comp.seed} "
          f"--style {comp.style:.2f} --energy {comp.energy:.2f} replays it)")
    return 1 if player.error else 0


def main(argv=None) -> int:
    a = parse(sys.argv[1:] if argv is None else argv)
    if a.render:
        return render_file(a)
    try:
        return play(a)
    except RuntimeError as e:
        print(f"duskfm: {e}", file=sys.stderr)
        return 1


def cli():
    sys.exit(main())


__all__ = ["main", "cli", "backends", "style_name"]
