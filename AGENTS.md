# Working on duskfm

- **Every sound is synthesized.** No samples, recordings, binaries or encoded data in the package, ever: only
  source. Recordings may be measured to tune an instrument, never shipped. Measured *averages* may ship, like the
  nylon guitar's `NYLON_BODY`, or `gestures.js`'s breath, gasp and moan recipes (each the median of 10+ recordings'
  spectra at 12 moments; families under 10 were dropped): no single recording can be rebuilt from them.
- **The engine is JavaScript, in `duskfm/web/`**, with nothing to install: `dials.js` (the presets and seasons, as
  JSON the Python side reads too), `core.js` (Python's `random.Random`, bit for bit; Python's rounding; seeded noise;
  Butterworth filters designed as scipy designs them; FFT and convolution), `compose.js` decides what to play (two
  dials, style and energy, a mood over them; songs of sections, each with its progression, drum loop, bass line and
  four-bar tune; no sound), `synth.js` makes each note (modelled on the real instrument: `waveguide` strings tuned
  to real recordings' ring times for the piano and guitars, partials and bodies for the rest), `fx.js` holds the
  streaming effects (each keeps its state between blocks: nothing may click at a block's edge), `engine.js` mixes a
  bar (the drums and bass in front, the band ducking under the kick), `station.js` is the dials as live settings.
  `worker.js` runs a station in the page's Web Worker; `node.js` runs one for Python (JSON commands in, PCM out);
  `index.html` + `app.js` are the page.
- **The Python package is the host, standard library only, no dependencies** (the owner's rule: a dependency needs a
  strong, specific argument). `host.py`: `page()` inlines the engine into one self-contained HTML file (it must
  work from file://: the worker is made from a Blob; a host's Content-Security-Policy needs `worker-src blob:`);
  `app_files()` adds a service worker, manifest and icons (drawn as PNG by code: no image files) for an installable,
  offline web app; `Station` runs `node.js`. `cli.py` the command line and live
  keys, `player.py` pipes to paplay / pw-cat / aplay. housefm uses `Station(format="f32")`.
- **A seed replays a session exactly, and as it did in Python:** every composing choice goes through the composer's
  `PyRandom`, in the order the Python composer made them (`tests/golden.json` holds the Python version's output;
  changing a call's order changes every seed, so do it only on purpose, and regenerate the fixture saying why).
  Sound noise comes from the seeded `Noise`.
- **Sheen 0 is duskfm as it was**, bit for bit (`tests/sheen0.json`: the 1.0.0 engine's output). Everything sheen adds
  (the air shelf, widener, sub, density, the sway, the singer) is scaled by it and skipped at 0, and the composer
  draws no extra random numbers at 0: keep it that way, or every saved seed changes. The breath dial (`gestures.js`:
  breaths, gasps, moans before the tune's phrases) has its own randomness (`grng`) and never changes the music; so
  does the band dial (`weird.js`, the ensemble from fractals, automata, chaos and sound objects; `Composer.ensemble`,
  its own `brng`; those sounds return [left, right] and the engine adds them with `Bus.add2`). The singer (`sing` in synth.js)
  has her own seeded `Noise`, and needs each note's start time (the engine passes it) to know legato from a fresh phrase.
- **Faster than real time, with room to spare** (a phone has to keep up): about 8-10x under Node here. A new sound
  that's slow (a sum of sines per sample, a direct convolution) belongs in a table, a recurrence or an FFT.
- **Levels:** the engine levels itself to about -18 dBFS; `Master` does the boost (compression and a soft
  limiter, never past 0.97). Keep new sounds inside that.
- **Tests:** `python3 tests/test_duskfm.py` (host, page, CLI, player: no sound card), which ends by running
  `node tests/test_engine.js` (the music and the instruments: these are the household's ratings, as measurements;
  `DUSKFM_SKIP_ENGINE=1` skips them for a quick run). Add a check for every behaviour you change. For the page, also
  try it in a real browser (Playwright: click play, read `window.duskfm.status()`, take a phone-sized screenshot).
- GitHub `frank-lynam/duskfm` (remote `origin` uses the `github-duskfm` SSH alias). Commit and push finished work;
  a GitHub release publishes to PyPI.
