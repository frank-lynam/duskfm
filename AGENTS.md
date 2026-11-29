# Working on duskfm

- **Every sound is synthesized.** No samples, recordings, binaries or encoded data in the package, ever: only
  Python source. numpy and scipy do the work; playback pipes to paplay / pw-cat / aplay (`player.py`), with
  sounddevice as an optional extra.
- **The layout:** `compose.py` decides what to play (two dials, style and energy, with a mood laid over them (`MOODS`: the seasons, as data); songs made of sections, each song with
  its progression, drum loop, bass line and four-bar tune; voicing; no sound), `synth.py` makes each note (modelled on the real instrument: strings tuned to real recordings' ring times
  (`waveguide`) for the piano and guitars, partials and bodies for the rest), `fx.py` holds the streaming effects (each keeps its state
  between blocks: nothing may click at a block's edge), `engine.py` mixes a bar (the drums and bass in front, the
  band ducking under the kick), `player.py` gets it out,
  `cli.py` is the command line and the live keys.
- **Faster than real time, with room to spare:** the tests render 20 s in well under 20 s. A new sound that's
  slow (a sum of sines per sample, a direct convolution) belongs in a table or an FFT.
- **Levels:** the engine levels itself to about -18 dBFS; `Master` does the boost (compression and a soft
  limiter, never past 0.97). Keep new sounds inside that.
- **A seed replays a session exactly:** every random choice goes through the composer's `random.Random` or the
  engine's numpy generator, both seeded.
- **Tests:** `python3 tests/test_duskfm.py` (no sound card: the player test pipes into nothing). Add a check for
  every behaviour you change.
- GitHub `frank-lynam/duskfm` (remote `origin` uses the `github-duskfm` SSH alias). Commit and push finished work;
  a GitHub release publishes to PyPI.
