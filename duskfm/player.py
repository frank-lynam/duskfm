"""Getting sound out: raw audio piped to whatever plays it on this machine (paplay, pw-cat or aplay: PulseAudio,
PipeWire or ALSA; nothing to install). A renderer thread keeps a few seconds ready; the volume applies as the audio
goes out, so it answers at once. Standard library only.
"""
from __future__ import annotations

import queue
import shutil
import subprocess
import sys
import threading
from array import array

SR = 44100
PIPES = {
    "paplay": ["paplay", "--raw", f"--rate={SR}", "--channels=2", "--format=s16le", "--client-name=duskfm"],
    "pw-cat": ["pw-cat", "--playback", f"--rate={SR}", "--channels=2", "--format=s16", "-"],
    "aplay": ["aplay", "-q", "-t", "raw", "-f", "S16_LE", "-r", str(SR), "-c", "2", "-"],
}
CHUNK = 2048                                   # frames
CHUNK_BYTES = CHUNK * 4


def backends() -> list[str]:
    """What can play here, best first."""
    return [b for b in PIPES if shutil.which(PIPES[b][0])]


def scaled(pcm: bytes, gain: float, until: float | None = None) -> bytes:
    """16-bit stereo PCM at a volume (0..1); with `until`, gliding from `gain` to that across the block."""
    if until is None and gain >= 0.999:
        return pcm
    a = array("h", pcm)
    if sys.byteorder != "little":
        a.byteswap()
    if until is None or len(a) < 4:
        a = array("h", [int(v * gain) for v in a])
    else:
        step = (until - gain) / (len(a) // 2)
        a = array("h", [int(v * (gain + step * (i >> 1))) for i, v in enumerate(a)])
    if sys.byteorder != "little":
        a.byteswap()
    return a.tobytes()


class Player:
    """Plays 16-bit stereo PCM from `source()` (bytes, a bar at a time) until stopped. `volume` (0..1) and `paused`
    can change any time; fade_out(seconds) fades to silence and stops."""

    def __init__(self, source, backend: str | None = None, ahead_s: float = 3.0):
        self.source, self.volume, self.paused = source, 0.8, False
        self.queue: queue.Queue = queue.Queue(maxsize=max(2, int(ahead_s * SR / CHUNK)))
        self.stopping = threading.Event()
        self.fade = None                       # (frames left, total frames)
        have = backends()
        if not have:
            raise RuntimeError("nothing here can play audio from the command line (paplay, pw-cat or aplay); "
                               "`duskfm --open` plays in your browser instead, or --render writes a file")
        self.backend = backend or have[0]
        if self.backend not in have:
            raise RuntimeError(f"{self.backend} isn't available here (found: {', '.join(have)})")
        self.error = None

    def start(self):
        threading.Thread(target=self.render_ahead, daemon=True).start()
        threading.Thread(target=self.play, daemon=True).start()

    def render_ahead(self):
        while not self.stopping.is_set():
            try:
                block = self.source()
            except Exception as e:             # never leave the player waiting forever
                self.error = e
                self.stopping.set()
                return
            for i in range(0, len(block), CHUNK_BYTES):
                while not self.stopping.is_set():
                    try:
                        self.queue.put(block[i:i + CHUNK_BYTES], timeout=0.2)
                        break
                    except queue.Full:
                        continue

    def next_chunk(self) -> bytes:
        if self.paused:
            return bytes(CHUNK_BYTES)
        try:
            x = self.queue.get(timeout=1.0)
        except queue.Empty:
            return bytes(CHUNK_BYTES)
        if self.fade:
            left, total = self.fade
            after = left - len(x) // 4
            self.fade = (after, total)
            if after <= 0:
                self.stopping.set()
            return scaled(x, self.volume * max(0.0, left / total), self.volume * max(0.0, after / total))
        return scaled(x, self.volume)

    def fade_out(self, seconds: float):
        frames = max(1, int(seconds * SR))
        self.fade = (frames, frames)

    def play(self):
        proc = subprocess.Popen(PIPES[self.backend], stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            while not self.stopping.is_set():
                proc.stdin.write(self.next_chunk())
            proc.stdin.close()
        except BrokenPipeError:
            err = proc.stderr.read().decode(errors="replace").strip()
            self.error = RuntimeError(f"{self.backend} stopped: {err or 'no audio device?'}")
        except Exception as e:
            self.error = e
        finally:
            proc.terminate()
            self.stopping.set()

    def stop(self):
        self.stopping.set()
