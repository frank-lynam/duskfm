# Working on duskfm

- **Every sound is synthesized.** No samples, recordings, binaries or encoded data in the package, ever: only
  source. Recordings may be measured to tune an instrument, never shipped. Measured *averages* may ship, like the
  nylon guitar's `NYLON_BODY`, or `gestures.js`'s breath, gasp and moan recipes (each the median of 10+ recordings'
  spectra at 12 moments; families under 10 were dropped), or `orchestra.js`'s instrument recipes (each number the
  median of 57+ notes): no single recording can be rebuilt from them.
- **The engine is JavaScript, in `duskfm/web/`**, with nothing to install: `dials.js` (the presets and seasons, as
  JSON the Python side reads too), `core.js` (seeded `Noise`, for the composer's choices and the sound;
  Butterworth filters designed as scipy designs them; FFT and convolution), `compose.js` decides what to play (two
  dials, style and energy, a mood over them; songs of sections, each with its progression, drum loop, bass line and
  four-bar tune; no sound), `synth.js` makes each note (modelled on the real instrument: `waveguide` strings tuned
  to real recordings' ring times for the piano and guitars, partials and bodies for the rest), `orchestra.js` the orchestra (twelve measured instruments as
  vectors of numbers, so any blend plays), `vocal.js` the
  person in the room (the hum, the whistle and the vowel choir, each tuned by the owner's ear; one `buzz` source under the hum and the choir; more voices join `D.vocal.MOUTHS` and
  `VOX_READY` once the owner hears them as good; the composer's `voices()`, its own `vrng`), `fx.js` holds the
  streaming effects (each keeps its state between blocks: nothing may click at a block's edge), `engine.js` mixes a
  bar (the drums and bass in front, the band ducking under the kick), `station.js` is the dials as live settings.
  `worker.js` runs a station in the page's Web Worker; `node.js` runs one for Python (JSON commands in, PCM out);
  `index.html` + `app.js` are the page.
- **The Python package is the host, standard library only, no dependencies** (the owner's rule: a dependency needs a
  strong, specific argument). `host.py`: `page()` inlines the engine (without its whole-line comments: `_lean`, checked to play the same) into one self-contained HTML file (it must
  work from file://: the worker is made from a Blob; a host's Content-Security-Policy needs `worker-src blob:`);
  `app_files()` adds a service worker, manifest and icons (drawn as PNG by code: no image files) for an installable,
  offline web app; `Station` runs `node.js`. `cli.py` the command line and live
  keys, `player.py` pipes to paplay / pw-cat / aplay. housefm uses `Station(format="f32")`.
- **A seed replays a session exactly, within one version.** Across versions it needn't: change the composer freely
  (the owner's call: anyone wanting an old seed's music installs that version). Don't add code or fixtures to keep old
  seeds or old output identical. Synth noise/wander state is captured and restored around engine construction and each
  `Engine.renderBar()`; `Station` restores its seed before warm-up, captures the warmed state, then restores the outside
  one-off stream. Keep interleaved engines and one-off notes independent in both directions without making one-offs identical.
- **Page worker messages carry generation ids.** A stale reply or error must not clear a newer request's `pending` state.
  Flush leaves an old render in flight and requests only the latest generation after its reply; any error quarantines
  that worker until replacement. Restarts drop unplayed bars from the old engine but leave already-scheduled Web Audio
  playing; metadata timers wait through pause/resume and cancel on generation or queue removal.
- **Sheen** scales everything it adds (the air shelf, widener, sub, density, the sway); the engine skips
  that work at 0. The breath dial (`gestures.js`: breaths, gasps, moans before the tune's phrases) has its own
  randomness (`grng`) so moving it mid-song doesn't reshuffle the song; so does the ensemble, always on (`weird.js`, the ensemble from fractals, automata, chaos and sound objects; `Composer.ensemble`,
  its own `brng`; those sounds return [left, right] and the engine adds them with `Bus.add2`). (The old singer, `sing`, was retired in 1.33 by the owner: the hum, whistle and
  choir in `vocal.js` are the voices now.)
- **Every part has a job** (the owner's rule): effects and parts emphasise the music, never float apart from it. The
  band listens to the bar's tune before it plays (`song.lock`, 0.5-1, from `lrng`; the ensemble's listening from `erng` and the countermelody from `crng`, so
  the band plays the same with or without them). A new part says what it follows: the tune, the chords, the kick or the song's shape.
- **Station codes** (`codes.js`, loaded by the engine and by the page): the seed and the dials in one string; the
  Python command line reads and writes the same format (`cli.py`: `seed_or_code`, `code_of`). Change one, change both.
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
