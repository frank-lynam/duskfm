# duskfm

*Music from the other side.*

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
- a tonewheel organ as it's heard: drawbars, percussion and key click, the scanner chorus, a rotating speaker
  (its horn's Doppler swirl over the drum) and valve drive;
- pads, a polysynth and arpeggios that start bright and settle warm, and a synth lead that wanders, note by note,
  between twin saws and a fat pulse through a resonant filter;
- a soft choir "ooh" of three people: real voices' unevenness, breath and vocal tracts;
- a soft drum kit built from the partials a drum head, a wood block or a cymbal rings with;
- tape wobble, vinyl dust, and rain made of drops: a patter, a few plinks, gusts;
- and an ensemble of fractals, automata, chaos and sound objects (see below).

The piano and guitars were built against real single-note recordings and rated by ear until they sounded like the
real thing; nothing recorded is in the package. It stays low and warm: tunes sit below C5, highs fade first, nothing glassy or shrill, and every hit has a soft edge
(hats tick rather than sizzle), even at the bright synthwave end.

It plays songs. Each one runs a few minutes and is its own thing: a key and a tempo, four chords, a drum loop, a
bass line that locks to the kick, and a tune that comes back. Each song draws its band from where the style dial is:
something to play the chords, two voices to trade the tune, sometimes a choir or an arpeggio. The weather and the
record drift on their own too: a rainy stretch comes and goes, the dust thickens and clears. The status line names
who's playing. No samples and nothing recorded: the whole engine is a few files of JavaScript source.

```bash
pip install duskfm
duskfm                    # lo-fi, in the terminal (needs Node.js)
duskfm synthwave          # or: lofi, chillhop, chillwave, synthwave, nightdrive, ambient
duskfm --open             # the player in your browser (no Node needed)
duskfm --page duskfm.html # the player as one file, to take anywhere
duskfm --app site/        # an installable web app: a phone keeps it and plays offline
```

## Anywhere: one file, any browser

The engine is JavaScript, and the player is a single self-contained HTML page with all of it inside: no server,
no connection, nothing to install. `duskfm --page duskfm.html` writes it; copy it to a Windows machine with no
Python, or to a phone, and open it in a browser. It makes the music right there, offline, as long as you like:
the same songs, dials, presets, seasons, rain and boost, with lock-screen controls on a phone.

The page leads with the stations: a tile for each preset, in its own colours, the one on air lit; a tap tunes in
and plays. The seasons sit under them, then a clear view of the scene, then what's playing (naming the voices actually heard), and the dials fold
away under **Tune it**, whose line says where they sit (it stays open or shut as you left it). On a computer (or a tablet on its side) the controls
move to a column on the left, the dials open, and the scene takes the rest of the screen.

For a phone, `duskfm --app site/` writes the player as an installable web app (the page, a service worker, a
manifest and icons drawn on the spot). Put the folder on any https host and open it once: the phone keeps it, can
add it to its home screen, and plays it with no signal, in the car or on a plane.

`duskfm --serve` puts the player on your network (it prints the address) for any device on it to open; **Save for
offline** downloads the page itself. `duskfm --open` opens it in this machine's browser.

The Python package is the host, standard library only (no numpy, no scipy, nothing else): it builds the page,
and for the terminal player, `--render` and programs like housefm it runs the same engine on Node.js (`Station`).
A seed plays the same music everywhere, in the same version of duskfm (a new version may play it differently: install the old one to hear it again).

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
from. Move a dial a long way and the song wraps up early for one that fits. `--seed` replays a session you liked.

**Station codes.** Every station has a code that holds its seed and its dials, like `5ff809c2-0073805930`
(eight hex digits of seed, then a byte each for style, energy, sheen and breath, then the season and the flavour). It's
shown when you quit and in the page's footer (tap it to copy a link, `#u=CODE`, that tunes the same station);
`duskfm --seed CODE` plays it, any dial you give as well winning. Like a seed, it holds within one version.

## Sheen: dusty to polished

`--sheen` (0 to 1; a dial on the page) runs from duskfm's dusty lo-fi (0, the default: a worn record, dark and close)
to a polished sound measured from a chillwave mix the household loves: air on top (crisp hats and snare), the chords
and tune spread wide, a deep sub held under the bass, a denser master, songs that sway between two chords for bars at
a time instead of changing every bar. At 0 it
is the dusty, worn-record sound. It starts halfway (`--sheen 0` for all dust). Move it a long way and the song wraps up for one
that fits.

## Playing together

The band listens to each other. On the beat, the tune mostly sings a note of the chord it's over; when it pushes a note
off the beat, the kick lands with it (and the bass with the kick); the hats lean on its notes; the chords leave out a
note that would rub a semitone against one it holds, and answer when it rests at a bar's end. The odd ensemble has jobs
too: the harp steps back under the tune and speaks in its rests, the counter-line answers its last notes, the Euclid
arp turns to land with the kick and the tune, the bleeps and bubbles follow its rhythm. And it builds on purpose: as a section grows, the ground comes in first (a bed
under the chords), then what plays with the drums, then what answers the tune, the sparkle last (a sparse song keeps
the ground and drops the sparkle). Each song locks together its
own amount, from half way to all the way: never not at all.

Some songs have a **countermelody**: when a tune comes round again (its second time through, and the lift), the song's
other lead plays a second line with it, slower (a note a half bar), on the chord's tones, a third or sixth under the
tune where they meet, mostly moving against it (the tune climbs, it falls), and resting where no chord tone sits well
under the tune. The label names it.

## Meters

Most songs are in four. About a third at the gentle end (no flavour, with a beat) leave it: mostly a 12/8 shuffle
(every beat in three, the hats on the triplets), sometimes a 3/4 waltz (the kick on one, the snare on two and three,
oom-pah-pah chords), now and then 5/4 (three and two) and, rarely, 7/8 (two, two and three), 9/8 (a waltz with every beat in three) or 6/8
(two beats, each in three). Some stay in four but group its 8ths
3+3+2 (the kick on the one and the and of two, the snare on four, the chords pushing with them). The label says which.

## Breath

`--breath` (0 to 1; a dial on the page, starting at 0) brings a person's sounds around the tune: a breath before
a phrase, now and then a soft gasp, at the expressive end a moan, sung on the tune's own note so it's in key. Each
song draws its own character near the dial (breathier, darker and steadier to the left; more gasps and moans to the
right). They're made from measurements of real breaths, gasps and moans, averaged across many (each recipe the median
of ten to forty-seven of them): no recording is in duskfm, and none can be rebuilt from it. At 0 there are none, and
moving the dial never reshuffles the song that's playing.

## A person in the room

Some songs have someone in the room with the band, humming, in some of their sections. The hum doesn't just double
the tune: in some songs it carries it, in some it harmonizes a third or a sixth under it, in some it answers the tune's
phrases in their gaps. It's a voice's buzz through a nose (the murmur near 260 Hz, the closed lips' notch at 1 kHz),
and it expresses each note rather than hitting it: its own way in (a slow slide, nearly straight, from just above, or
a swing over), a swell that brightens as it grows, a vibrato that blooms only on long notes, an exhale as it lets go.
Under it, a little of the measured moan's air. Tuned by ear, over three rounds. Or they whistle, carrying the tune or answering it:
the air ringing in a narrow resonance with a breathy chiff, an imperfect octave and twelfth over it, and pitch habits
measured from the owner's own whistling (in from below, landing a little off, wandering, no vibrato), aimed a little
better. Or a few people sing "oo", "oh" or "ah": mostly holding the chords behind the band, sometimes the tune. Each
singer is their own person (their own throat, a few cents off, their own vibrato, breath in the voice), three to six of
them, easing into each note with a slow swell and a scoop from below (tuned by ear, the household's: "not an organ").
(Whispers and mouth percussion are being drafted, not yet in the package.)

## The orchestra

Twelve orchestral instruments (violin, cello, flute, oboe, clarinet, bassoon, alto sax, tenor sax, horn, trumpet,
trombone, tuba), each one a set of numbers: its harmonics' colour in third-octave bands at three loudnesses in the low and high
halves of its range, how hollow its even harmonics are, its breath or bow noise, how it speaks and lets go, its
vibrato. Every number is the median of 57 to 352 notes from the University of Iowa's recordings (the tenor's from the
Good-sounds dataset): none of them is in
duskfm, and none can be rebuilt from it. Because an instrument is just numbers, any blend of them is an instrument
too, so halfway between a cello and a trombone is one voice, not two playing together:

```python
st.note("cello", 50)                                            # by name
st.note("orch", 50, timbre={"cello": 0.5, "trombone": 0.5})     # any blend, weighted
st.note("tenorsax", 50, vel=0.9, play="jazz")                    # played as jazz
```

`play="jazz"` works on any of them: a scoop up into each note, a vibrato that waits and then swings wide, more
air in a soft note (subtone) and a growl in a loud one.

In JavaScript, `DUSK.orchestra` has `render(note, dur, vel, { timbre })`, and `vector()` / `fromVector()` give
the whole space as one array of numbers to explore. The songs use one of them so far: now and then, from lo-fi to
chillwave and in city pop, the tenor sax takes the tune, played as jazz.

## Twist: flow to wild

`--twist` (0 to 1; a dial on the page, `t`/`T` in the terminal) is how much the songs move, with the music as it always
was in the middle (0.5, the default). Toward **flow** (0) there's nothing to notice: no lifts, builds, drops or stutters,
breakdowns keep the beat, sections run twice as long, songs hand over at one tempo and in the same or a near key, and
the tune sits back or rests (a tune is what pulls you out of your work). Toward **wild** (1) the songs twist: a build
before every lift, one more drop, grooves cut to four bars, fills everywhere, more key changes and further jumps
between songs, stutters at section ends, the tempo lurching from song to song. It takes effect from the next song (a
big move wraps up the current one). It's in the station code too.

## The odd ensemble

Alongside the band, always, are players that aren't instruments, built from ideas:

- beds that hold the harmony: an organ whose harmonics follow the breaths' spectra; a shimmer whose overtones are
  Mandelbrot escape counts; organs played by Rule 110, Pascal's triangle mod 2 (a Sierpinski organ), Conway's Life,
  Collatz stopping times; a cluster on a Farey sequence; partials splitting down the logistic map's road to chaos;
  and air alone, shaped by the Mandelbrot set;
- a harp: a string plucked into the outline of a Julia set, in arpeggios;
- counter-lines in the tune's gaps: a reed made of the Lorenz attractor, a bell whose overtones are powers of the
  golden ratio;
- glass rain, its pings chosen by the logistic map at the edge of chaos (a signature, so rare: about a song in seven, never two running);
- sound objects over the drums: a heartbeat on the kick, crumpling on the backbeat, tuned bubbles for hats, clockwork
  and a sequencer of chopped breaths driving the bar, a bouncing ball for a fill, a chord flying past, and a stutter
  into the next section.

And the cosmos, simulated from real physics (real constants and equations, sped up or lifted to where you can hear
them): the Sun ringing (its p-modes, as helioseismology hears them) as a bed; sunlight sweeping out across Saturn's
rings (the real profile and gaps, each ringlet at its Kepler frequency, the far side answering a light-time late) in
the middle of the dial; ATP synthase turning (Langevin dynamics: a tick a proton, a note each 120°) driving the bar
at the soft end and a pulsar spinning down (each pulse dispersed by interstellar plasma into a falling chirp) at the
synth end; fireflies falling into sync through an intro (the Kuramoto model, with the beat as their lantern); lake
ice singing (flexural waves: the "pew"); rain on Titan (methane drops, Minnaert bubbles); and, into the lift at the
synthwave end, two black holes merging: general relativity's chirp as the riser, the new hole's ringdown on the
lift's bass root (the mass is chosen so it is), and echoes off the horizon as the wub.

Each song draws its line-up from them, and they come and go by section: a sparse intro, the harp and a driver in the
grooves, the bed and the glass in a breakdown, everyone in the lift.

## Past synthwave: chiptune, vaporwave, city pop, darkwave, dubstep, drum & bass, otherwave, and the smooth five

Seven presets change how the music is made, not only where the dials sit. Each song of a flavour picks its own
voices, so a flavour isn't one sound:

- **chiptune**: the 8-bit console. Pulse-wave leads; chords played as one 32nd-note arpeggio each (the console had
  a voice for each part, not each note); a 4-bit stepped triangle for the bass; drums from a 15-bit linear-feedback
  shift register (its long mode for the snare, its short metallic mode for the hats); about 130 BPM; dry, and
  crushed to a few bits at half the sample rate. A song's lead is the classic (25% narrowing to 12.5%), a hollow
  50% square, or a thin 12.5% with a stepped, hand-written vibrato, sometimes with its echo (the lead again, an 8th
  late, quieter). The wave channel (32 steps of 4 bits, each song its own shape: a soft saw, hollow, bell or organ)
  plays the counter-lines and, in some songs, the bass; pulse plucks the bleeps; the sweep unit the risers and zaps;
  the triangle the toms.
- **vaporwave**: slowed (about 0.78 of the tempo) and pitched down three semitones, the chords on FM keys, an 80s
  machine choir ("aah": saws through three vowel formants) or a string machine (saws through a three-delay ensemble
  chorus), the tune on the Lorenz reed (its saxophone) or a pan flute (a breathy near-sine with a chiff), the bass
  sometimes a fretless that "mwah"s and slides between near notes, soft drums, a huge reverb, the highs muffled, the tape warbling, a half-bar
  chopped and repeated now and then.
- **darkwave**: minor, with the Phrygian flat second (i bII i bVII), faster, the wavefolder bass driving through
  distortion, or a chorused pick bass (the post-punk one); the pads sometimes the string machine; everything pushed
  harder.
- **dubstep**: 140 BPM in half-time (a boom of a kick on the one, a fat snare on the three, skittering hats); the
  drops land with an impact and clear the room, leaving the drums, a chord stab and the tune, set back, over the
  bass, which is the riff: the wobble (detuned saws a side and a square under them, through a resonant filter swept
  by an LFO locked to the tempo, its rate changing beat by beat: 8ths, 16ths, triplets; folded and clipped, over a
  clean sub), the reese (three saws a hair apart, phasing, filtered at half the rate: it rolls) or the talker (a buzz
  through two vowel formants, opening from "oo" to a new vowel each cycle), traded with the growl or another of them
  (the growl: FM, its sidebands Bessel's, through a vowel filter morphing o to ee). Some songs add a screech (FM,
  bending down into a ring) answering the riff, and lasers (a sine falling three octaves). Everything
  ducks hard under the kick. A pure sub outside the drops. Lift builds into a drop.
- **city pop**: Tokyo, 1983, about 104-118 BPM. The chords on the FM electric piano, over the changes the genre
  loved (IV V iii vi, the "royal road"; IV III7 vi I7, "Just the Two of Us"; ii V I vi); a slap bass (the thumb's
  thwack: a bright pluck closing fast, the string stretched sharp for a moment, a click of string on fret; the
  octave popped, brighter and snappier) playing a riff the song keeps, ghost notes between; disco-funk drums (four
  on the floor, or the funk kick under the backbeat; 16th hats, an open one on each offbeat); and a brass section
  (three saws a note, scooping up into pitch, the filter opening hard and settling: the blat) stabbing the chords
  on the offbeats.
- **drum & bass**: liquid, 172-176 BPM. The band plays at half of it (a chord lasts two of the drummer's bars) and
  the breakbeat goes double time over it: two-step, a rolling one or the amen's shuffle (each song its own), ghost
  snares, 8th hats with an accent that rolls, a snare fill every few bars; a sub bass, or in some songs a soft
  reese, rolling on the root with the kicks; the chords on the electric or felt piano, the pads strings or a choir.
  Outside the grooves: no beat but the hats, the sub holding the root.
- **otherwave**: from elsewhere, 88-100 BPM, and no drums or bass at all; strange in its sounds and rhythms, never
  sour (beings from another dimension would have taste). Under it a throat sings: one drone whose filters pick out a
  single overtone at a time, only ones that belong to the chord (its fifth, octave, ninth and third), walking a
  four-note motif in its four forms (as written, backwards, upside down, both) and staying low under the tune. The
  rhythm is xeno percussion, struck modes rather than drums: a membrane tuned to the Bessel zeros and ticks (each
  song's material bending their partials), and bars and bowls tuned like a marimba's. Two Euclid rhythms of coprime
  lengths play against each other on the chord's notes, a low drum walks the Fibonacci word (never repeating, never
  random), and a plate figure plays against a copy of itself that slips a little further behind each bar (Reich's
  phasing). The changes are open and lush (Lydian, Dorian, maj9 and m9 chords, sus drifts, one soft mediant); the
  tune on a theremin, Lissajous, phase-distortion lead or golden bell, the chords on Chebyshev or Bessel keys, the
  machine choir, the Julia harp. A bowl gong opens each full section; the room is bigger and there's no tape.
  And it's all one piece, every part grown from the tune (the owner asked for the integration "up to a million"): the
  throat harmonises the tune in its own overtones, a third or a sixth from it and moving against it; the low drum plays
  the tune's rhythm, accented in the Fibonacci word's order (its own walk only when the tune rests); the plate figure
  is the tune's opening bar up high, so the phasing is the tune against itself; the Euclid rhythms lean on the tune's
  notes; the keys answer in its rests, the choir swells under its long notes, the gong marks its phrases.

And five smooth ones, to forget the world by (they leave out the ensemble's busier parts: its objects, drivers and ear
candy, and stutter only when the twist says wild):

- **kosmische**: Berlin, 1974, 112-124 BPM. One sequence of 16ths (the song's own) turning on the chord's notes in the
  bass, a Moog-style voice through a resonant filter that opens and closes over minutes, with a dotted echo; the
  chords held on the string machine or the choir, the arpeggio a high sequence, the tune on a synth lead, a flute or the
  theremin; in some songs a soft kick on the beat. Chords held for bars.
- **dub techno**: echoes in fog, 116-122 BPM. A minor chord stabbed off the beat into a tape delay, each echo darker
  and further to one side, its filter breathing over 16-32 bars; a soft four on the floor, offbeat hats, a rimshot
  echoing every other bar, a deep sub, hiss. No tune.
- **pulse**: Steve Reich's minimalism, 100-112 BPM. A 12-step marimba figure against the bar's eight 8ths (it lines up
  every three bars), a second marimba a step further behind every 8 bars (phasing), the piano pulsing the chord in 8ths,
  swelling and ebbing, low octaves, the choir holding the harmony, a clap on the figure in the lifts. No kit, no tune.
- **balearic**: sunset terrace, 98-108 BPM. The nylon guitar plays the chords (picked or strummed), a flute or the
  guitar the tune, a fretless bass sliding, strings; a soft Latin kit: kick on one and three, a shaker in 16ths, the son
  clave on the rim, congas. Sevenths, and now and then the Andalusian cadence.
- **future garage**: night bus, rain, 132-140 BPM (the band at half, as in drum & bass). A shuffled two-step, swung 16th
  hats, a big soft snare; a choir chopped into slivers on the chord's notes off the beat; a sub or a slow reese; rain
  always, and crackle. Rainy minor ninths.

Any other preset goes back to plain duskfm; the dials still move within a flavour.

## No two songs alike

Each song has its own shape and its own band, not only its own chords. A form: the classic (intro, grooves, a
breakdown, the lift), a verse that comes back, one with a bridge (new chords and a tune of its own), a slow burn that
starts with a few parts and adds the rest, one that drops straight into the lift, a short sketch, or a jam with a
stretch of no tune. A density: some songs are a few parts, some many, and the parts come and go by section. Its own
pace (a few BPM either side), groove (four on the floor or with a pickup, syncopated, half-time with the backbeat on
three, broken; straight, galloping, triplet or sparse hats), bass (pumping, octaves, syncopated, long notes, a gallop),
and chord rhythm (whole notes, a 3-3-2, off-beats, stabs). Ambient songs have forms of their own, and most a tune
drifting over them (only its long notes, softly).

A song grows from one theme. Its B section is the A tune turned upside down or played backwards (the same rhythm,
sung over B's chords), and a bridge turns the theme again over its own progression, so the sections sound related,
not like separate tunes. The chords lean home: now and then the loop's last chord becomes the dominant seventh of its
first. The keyboard's voices move as little as they can from chord to chord.

## A set, not separate songs

Songs hand over like a DJ set: the next comes in a related key (a fourth or a fifth away, the same, or a step up),
led into from the outro's last chord; at medium energy and up the beat carries through the outro and the next
intro while the music (not the drums or bass) closes down through a filter and opens back up. A third of the songs
with a lift (where the tune has the room) lift it a whole step, and stay up.

**Lift** (a button on the page, the "previous track" button on a phone's or a car's media controls, and in housefm):
a two-bar build (a snare roll from 8ths into 16ths, a riser, the music closing down), then the lift drops on the
downbeat. Press it again during the build for a bar more.

## The look follows the music

The page's colours follow the style: warm browns and amber at lo-fi, the dusk purple at chillwave, deep night with
hot pink and cyan at synthwave, and a palette of its own for each preset's flavour (8-bit primaries for chiptune,
pastels for vaporwave, a sunset over navy for city pop, black and red for darkwave, acid green and purple for
dubstep, cyan and blue for drum & bass, phosphor green and violet for otherwave, amber and blue in deep space for kosmische, grey fog for dub techno, wood
and paper for pulse, coral and gold for balearic, sodium orange in the rain for future garage). Each has its scene too: a
record spinning at 33 1/3 beside the bars, a sun sinking into waves, the outrun sun over a neon grid, pixel bars
under pixel stars, a checkerboard floor under a turning wireframe pyramid, a skyline under a red sun with lightning
on the hard hits, an oscilloscope showing the wobble itself, Tokyo bay at sunset (a striped sun, the skyline's
windows lit by the music, the sun rippling on the water, a car crossing the bridge) and a tunnel of rings rushing at
you (each ring lit by its band of the spectrum), and for otherwave the overtone ladder: twelve strings, each standing
in its own harmonic, nodes marked, lit by its part of the spectrum; a sequencer's wheel of sixteen steps among drifting stars (kosmische), echoes
spreading through fog (dub techno), two rings of twelve, one slipping behind the other (pulse), a low sun over the sea
(balearic), and rain falling past the city's blurred lights (future garage). Move the dial and the colours and scenes glide into
each other; the scenes swell with the kick and move at the song's tempo (held still if you've asked your device for
reduced motion).

The scene is the page's whole background: the cards float over it as frosted glass, with a clear window above
what's playing where each scene centres (it follows as you scroll). And the page takes the leading scene's skin:
soft and serif at lo-fi, neon-edged italics at synthwave, square pixel-shadowed monospace for chiptune, a 90s
window's title bar on every card for vaporwave, sharp and spaced for darkwave, heavy and glowing for dubstep, rounded with a sunset title for city pop, italic and
glowing cyan for drum & bass, lowercase spaced monospace with a phosphor glow for otherwave.

## Retro-future, toward synthwave

Past the middle of the style dial, the 80s machines and the sci-fi join in, each built on a piece of maths or
physics (lo-fi and chill never hear them):

- the **Euclid arp**: an arpeggio whose rhythm is a Euclidean division (k hits spread as evenly as possible over 16
  steps, Bjorklund's algorithm), square plucks with a dotted echo;
- **Bessel keys**: two-operator FM, the 1983 electric piano, its brightness a Bessel curve as the bend decays;
- **Chebyshev chords**: a cosine through the Chebyshev polynomials, each adding exactly one harmonic, morphing soft
  to brassy;
- counter-lines from the **phase-distortion lead** (the 1984 Casio trick: a resonant sweep with no filter), the
  **Lissajous lead** (two saws a fifth apart tracing a Lissajous figure in stereo) and the **theremin**;
- the **wavefolder bass**: a sine folded back on itself, harmonics blooming and folding as it decays;
- **the computer thinking**: ring-modulated bleeps in 16ths, pitched by the logistic map;
- **the machine breathing**: a bar of breaths in 8ths through a vocoder onto the chord, and a **choir of breaths**;
- a **Shepard riser** (it climbs forever and never arrives) into the lift, and **chirp-tom** fills;
- and with breath turned up, the breaths, gasps and moans often come **through the vocoder**, singing the chord.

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
| , . | sheen: dustier, more polished |
| m | mood: none, spring, summer, fall, winter |
| + − | volume |
| ] [ | boost (3 dB a press) |
| r | rain: off, light, heavy |
| d | drift on or off |
| n | on to the next song |
| 1–9, 0 | the first ten presets, in order (`duskfm --help` lists them) |
| p | the next preset (round all twelve) |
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

In a terminal, the engine runs on Node.js (`node` on the PATH, or `DUSKFM_NODE`), and on Linux it plays through
`paplay` (PulseAudio, or PipeWire's pulse layer), `pw-cat` or `aplay`, whichever is there. Over remote desktop
(xrdp), sound comes through when the session has xrdp's PulseAudio or PipeWire module; if `paplay` works there,
duskfm does. Anywhere else (Windows, a Mac, a phone), use the page.

No sound where you are? Make a file and play it anywhere:

```bash
duskfm chillwave --render 3h -o afternoon.wav
```

`--minutes 90` plays for a while and then fades out.

## In your own program

```python
from duskfm import Station
with Station(style=0.3, mood="fall") as st:      # the engine, on Node
    pcm = st.bar()                               # one bar: interleaved stereo, 16-bit, 44.1 kHz
    st.set(energy=0.7)                           # style, energy, mood, drift, rain, boost, preset, next
```

## Development

The engine is `duskfm/web/` (`compose.js`, `synth.js`, `fx.js`, `engine.js`; `core.js` has the seeded random
generator and the signal processing). `python3 tests/test_duskfm.py` checks the host, the page, the command
line and the player, then runs `node tests/test_engine.js`: every preset renders clean audio at a steady level, a seed
replays exactly, songs hold together (a beat, a tune, a shape) and none comes round again,
the instruments measure as the household rated them, the kick has room in the mix, boost gets louder without
clipping. A GitHub release `vX.Y.Z` matching `__version__` publishes to PyPI.
