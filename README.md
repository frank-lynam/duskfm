# duskfm

Endless music from lo-fi to synthwave, made on the spot: one song after another, never the same one twice, all day long.

Every sound is synthesized as it plays, built the way the real instrument makes its sound (no tremolos, no sweeps
on every note):

- a felt piano (the core of the lo-fi end): two or three strings to a note, tuned to a real piano's ring times,
  struck by a felt hammer, with a soundboard and a little pedal;
- a nylon guitar: a string tuned to real classical-guitar plucks, a fingernail, a wooden body measured from real
  ones; it plays chord shapes a guitarist would actually finger, picked or strummed;
- an electric guitar: a steel string, a humbucker, a valve amp and a speaker cabinet, clean in the middle of the
  dial and crunchy toward synthwave;
- a fingered electric bass, heard through its pickup;
- an organ of pipes and tonewheels: its stops speak in turn, with a breath of air;
- pads, a polysynth and arpeggios that start bright and settle warm, and a synth lead that wanders, note by note,
  between twin saws and a fat pulse through a resonant filter;
- a soft choir "ooh" of three people: real voices' unevenness, breath and vocal tracts;
- a soft drum kit built from the partials a drum head, a wood block or a cymbal rings with;
- tape wobble, vinyl dust, and rain made of drops: a patter, a few plinks, gusts.

The piano and guitars were built against real single-note recordings and rated by ear until they sounded like the
real thing; nothing recorded is in the package. It stays low and warm: tunes sit below C5, highs fade first, nothing glassy or shrill, and every hit has a soft edge
(hats tick rather than sizzle), even at the bright synthwave end.

It plays songs. Each one runs a few minutes and is its own thing: a key and a tempo, four chords, a drum loop, a
bass line that locks to the kick, and a tune that comes back. Each song draws its band from where the style dial is:
something to play the chords, two voices to trade the tune, sometimes a choir or an arpeggio. The weather and the
record drift on their own too: a rainy stretch comes and goes, the dust thickens and clears. The status line names
who's playing. No samples and nothing recorded, so the package is a few files of Python.

```bash
pip install duskfm
duskfm                    # lo-fi
duskfm synthwave          # or: lofi, chillhop, chillwave, synthwave, nightdrive, ambient
```

## One dial from lo-fi to synthwave

`--style` runs from 0 (lo-fi) to 1 (synthwave), and everything blends along it:

| | lo-fi (0) | chillwave (0.5) | synthwave (1) |
|---|---|---|---|
| tempo | 72–84, swung | ~85–97 | 94–110, straight |
| harmony | jazzy 7ths and 9ths (ii–V–I) | dreamy maj9 and sus | minor: i–VI–III–VII |
| keys | felt piano, organ | felt piano, pads | polysynth, arpeggios, a lead |
| drums | dusty boom-bap, lazy | soft kick, rim, shaker | punchy, 80s gated snare |
| texture | crackle, tape wobble, dark | haze, chorus | clearer, wide, big reverb |
| band | felt piano, organ, guitar | felt piano, guitar, voices, electric guitar | polysynth, arps, synth lead, electric guitar |

`--energy` runs from 0 (ambient: no drums, sparse) to 1 (driving). `--drift` lets both wander slowly on their own,
so a long session moves through moods. The presets are points on the two dials (`duskfm --help` lists them).

A song has a shape: an intro, the groove with its tune, a breakdown where the drums step back, the lift where
everything returns, and an outro that often leads into the next song's key. Within a song the beat is a two-bar
loop with a small turn at the end of each phrase, and the tune is a four-bar phrase (a statement, an answer, the
statement again, an ending) that returns with a different ending, so there is something to recognize. Between songs
it changes gently: chords voiced smoothly from one to the next, tempo gliding rather than jumping, newcomers fading
in. The band breathes with the kick (the chords, pads and bass dip under each hit), which is where the pulse comes
from. Move a dial a long way and the song wraps up early for one that fits. `--seed` replays a session you liked
(the seed is shown when you quit).

## Moods: the seasons

`--mood spring|summer|fall|winter` lays a season over whatever the style is, lo-fi or synthwave alike:

| | spring | summer | fall | winter |
|---|---|---|---|---|
| harmony | mostly major, open add9 colour | major (sunset synthwave too), warm | mostly minor, plain 7ths | minor, cold sus chords |
| pace | a little quicker | quicker, busier drums | a little slower | slower, sparse, softer kit |
| band | fingerpicked guitar | strummed and electric guitar, organ | felt piano, nylon guitar, organ | felt piano, voices, pads |
| air | spring showers | the sea, no rain | autumn rain and wind | wind, a bigger room, darker |

A new mood wraps up the song that's playing and the next is written in it. Leave it off for the plain dials.

## While it plays

| key | |
|---|---|
| ← → | style: toward lo-fi, toward synthwave |
| ↑ ↓ | energy |
| m | mood: none, spring, summer, fall, winter |
| + − | volume |
| ] [ | boost (3 dB a press) |
| r | rain: off, light, heavy |
| d | drift on or off |
| n | on to the next song |
| 1–6 | the presets |
| space | pause |
| q | quit (it fades out) |

## Loud enough to drown out the room

- `--volume` (0–100) is the ordinary level.
- `--boost DB` (up to 18) is the maximizer behind it: the music is compressed and driven into a soft limiter, so it
  gets much louder without ever clipping. Your speakers' own limit still applies; this gets more out of it.
- `--rain` adds a soft rain bed shaped to the frequencies speech lives in. Lo-fi is mellow and dark, which is
  lovely and also poor at covering voices; a little rain covers chatter better than a lot more volume, and spares
  your ears. A whole day at high volume is hard on hearing: reach for the rain first.

## Playing it

On Linux it plays through `paplay` (PulseAudio, or PipeWire's pulse layer), `pw-cat` or `aplay`, whichever is
there: nothing else to install. Over remote desktop (xrdp), sound comes through when the session has xrdp's
PulseAudio or PipeWire module; if `paplay` works there, duskfm does. Elsewhere, `pip install "duskfm[sounddevice]"`
uses PortAudio.

No sound where you are? Make a file and play it anywhere:

```bash
duskfm chillwave --render 3h -o afternoon.wav
```

`--minutes 90` plays for a while and then fades out.

## Development

`python3 tests/test_duskfm.py`: every preset renders clean audio at a steady level, a seed replays exactly, songs
hold together (a beat, a tune, a shape) and none comes round again, the kick has room in the mix, boost gets louder without clipping, and the player and command line work (no sound card needed). A GitHub
release `vX.Y.Z` matching `__version__` publishes to PyPI.
