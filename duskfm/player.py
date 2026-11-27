"""Getting sound out: pipe raw audio to whatever plays it on this machine.

On Linux that's paplay (PulseAudio, or PipeWire's pulse layer: the one xrdp's audio uses), pw-cat (PipeWire) or
aplay (ALSA): nothing to install. With the sounddevice extra (pip install "duskfm[sounddevice]"), PortAudio works
too, on any system. A renderer thread keeps a few seconds ready; the volume applies as the audio goes out, so it
answers at once.
"""
from __future__ import annotations

import queue
import shutil
import subprocess
import threading

import numpy as np

from .synth import SR

PIPES = {
    "paplay": ["paplay", "--raw", f"--rate={SR}", "--channels=2", "--format=s16le", "--client-name=duskfm"],
    "pw-cat": ["pw-cat", "--playback", f"--rate={SR}", "--channels=2", "--format=s16", "-"],
    "aplay": ["aplay", "-q", "-t", "raw", "-f", "S16_LE", "-r", str(SR), "-c", "2", "-"],
}


def backends() -> list[str]:
    """What can play here, best first."""
    found = [b for b in PIPES if shutil.which(PIPES[b][0])]
    try:
        __import__("sounddevice")            # it needs the PortAudio library too: importing it says whether that's here
        found.append("sounddevice")
    except Exception:            # not installed, or no PortAudio library on this system
        pass
    return found


class Player:
    """Plays blocks from `source()` (float stereo arrays) until stopped. `volume` (0..1) can change any time."""

    CHUNK = 2048

    def __init__(self, source, backend: str | None = None, ahead_s: float = 3.0):
        self.source, self.volume, self.paused = source, 0.8, False
        self.queue: queue.Queue = queue.Queue(maxsize=max(2, int(ahead_s)))
        self.stopping = threading.Event()
        self.fade = None             # (frames left, total frames): fading out to silence, then stopping
        have = backends()
        if not have:
            raise RuntimeError("nothing here can play audio: install pulseaudio-utils (paplay), pipewire (pw-cat) or "
                               "alsa-utils (aplay), or pip install \"duskfm[sounddevice]\"; or use --render to a file")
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
            except Exception as e:   # never leave the player waiting forever
                self.error = e
                self.stopping.set()
                return
            for i in range(0, len(block), self.CHUNK):
                while not self.stopping.is_set():
                    try:
                        self.queue.put(block[i:i + self.CHUNK], timeout=0.2)
                        break
                    except queue.Full:
                        continue

    def next_chunk(self) -> np.ndarray:
        if self.paused:
            return np.zeros((self.CHUNK, 2))
        try:
            x = self.queue.get(timeout=1.0)
        except queue.Empty:
            return np.zeros((self.CHUNK, 2))
        x = x * self.volume
        if self.fade:
            left, total = self.fade
            k = np.clip((left - np.arange(len(x))) / total, 0, 1)
            x = x * k[:, None]
            self.fade = (left - len(x), total)
            if left - len(x) <= 0:
                self.stopping.set()
        return x

    def fade_out(self, seconds: float):
        frames = int(seconds * SR)
        self.fade = (frames, frames)

    def play(self):
        try:
            if self.backend == "sounddevice":
                self.play_sounddevice()
            else:
                self.play_pipe()
        except Exception as e:
            self.error = e
        self.stopping.set()

    def play_pipe(self):
        proc = subprocess.Popen(PIPES[self.backend], stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            while not self.stopping.is_set():
                x = self.next_chunk()
                proc.stdin.write((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
            proc.stdin.close()
        except BrokenPipeError:
            err = proc.stderr.read().decode(errors="replace").strip()
            raise RuntimeError(f"{self.backend} stopped: {err or 'no audio device?'}") from None
        finally:
            proc.terminate()

    def play_sounddevice(self):
        import sounddevice as sd
        with sd.OutputStream(samplerate=SR, channels=2, dtype="float32", blocksize=self.CHUNK) as out:
            while not self.stopping.is_set():
                out.write(np.clip(self.next_chunk(), -1, 1).astype("float32"))

    def stop(self):
        self.stopping.set()
