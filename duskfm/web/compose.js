/* The composer: what to play, bar by bar, from two dials.

   style:  0 = lo-fi (jazzy 7ths and 9ths, swung, dusty) ... 0.5 = chillwave ... 1 = synthwave (minor, straight, neon)
   energy: 0 = ambient (no drums, sparse) ... 1 = driving

   Nothing here makes sound: it plans bars of events (who plays what, when, how hard) for the engine to render.
   A seeded random generator drives every choice, so a seed replays a session (in the same version of duskfm). */
(function (D) {
  "use strict";
  const { mod } = D;
  const round1 = (x) => Math.round(x * 10) / 10;

  const NOTE_NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
  const MAJOR = [0, 2, 4, 5, 7, 9, 11];
  const MINOR = [0, 2, 3, 5, 7, 8, 10];

  const QUALITY = {
    maj: [0, 4, 7], min: [0, 3, 7], sus2: [0, 2, 7], sus4: [0, 5, 7], add9: [0, 4, 7, 14],
    madd9: [0, 3, 7, 14], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], 7: [0, 4, 7, 10],
    maj9: [0, 4, 7, 11, 14], m9: [0, 3, 7, 10, 14], 9: [0, 4, 7, 10, 14], m11: [0, 3, 7, 10, 14, 17],
  };

  // Progressions: [mode, [[semitones above the tonic, quality], ...], tag?], one chord a bar
  const FAMILIES = {
    lofi: [
      ["major", [[2, "m9"], [7, "9"], [0, "maj9"], [9, "m7"]]],            // ii V I vi
      ["major", [[5, "maj7"], [4, "m7"], [2, "m9"], [0, "maj7"]]],         // IV iii ii I
      ["major", [[0, "maj7"], [9, "m9"], [2, "m7"], [7, "9"]]],            // I vi ii V
      ["major", [[5, "maj9"], [7, "9"], [4, "m7"], [9, "m9"]]],            // IV V iii vi
      ["major", [[5, "maj9"], [4, "7"], [9, "m9"], [2, "m9"]]],            // IV III7 vi ii (neo-soul)
      ["minor", [[0, "m9"], [5, "m9"], [10, "9"], [3, "maj7"]]],           // i iv VII III
      ["minor", [[0, "m11"], [8, "maj7"], [5, "m9"], [7, "m7"]]],          // i VI iv v
      ["minor", [[0, "m9"], [10, "maj7"], [8, "maj7"], [7, "7"]]],         // i bVII bVI V7 (dusty jazz turnaround)
    ],
    chillwave: [
      ["major", [[0, "maj9"], [5, "maj9"], [0, "maj9"], [5, "maj9"]]],     // the drifting I-IV
      ["major", [[9, "m7"], [5, "maj7"], [0, "add9"], [7, "sus4"]]],       // vi IV I V
      ["major", [[0, "add9"], [4, "m7"], [5, "maj9"], [7, "sus2"]]],
      ["minor", [[0, "madd9"], [8, "maj7"], [3, "maj7"], [10, "add9"]]],
    ],
    synthwave: [
      ["minor", [[0, "min"], [8, "maj"], [3, "maj"], [10, "maj"]]],        // i VI III VII
      ["minor", [[0, "min"], [10, "maj"], [8, "maj"], [10, "maj"]]],       // i VII VI VII
      ["minor", [[8, "maj"], [10, "maj"], [0, "min"], [0, "min"]]],        // VI VII i
      ["minor", [[0, "min"], [5, "min"], [8, "maj"], [7, "maj"]]],         // i iv VI V
      ["minor", [[0, "sus2"], [8, "add9"], [3, "add9"], [10, "sus4"]]],
      ["minor", [[0, "min"], [3, "maj"], [10, "maj"], [5, "min"]]],        // i III VII iv (outrun anthem)
      ["minor", [[8, "add9"], [3, "maj"], [10, "sus4"], [0, "min"]]],      // VI III VII i (nostalgic)
      ["major", [[0, "maj"], [7, "maj"], [9, "min"], [5, "maj"]], "sunny"],   // I V vi IV: a sunset drive
      ["major", [[5, "add9"], [7, "sus4"], [9, "min"], [0, "add9"]], "sunny"],
    ],
    darkwave: [                                                            // minor, and the Phrygian flat second
      ["minor", [[0, "min"], [1, "maj"], [0, "min"], [10, "maj"]]],        // i bII i bVII
      ["minor", [[0, "min"], [8, "maj"], [1, "maj"], [7, "maj"]]],         // i VI bII V
      ["minor", [[0, "min"], [0, "min"], [1, "maj"], [1, "maj"]]],         // i over bII, the pedal
      ["minor", [[0, "min"], [3, "maj"], [10, "maj"], [1, "maj"]]],        // i III bVII bII
    ],
    city: [                                                                // city pop: Tokyo, 1983, the top down
      ["major", [[5, "maj7"], [7, "7"], [4, "m7"], [9, "m7"]]],            // IV V iii vi: the "royal road", J-pop's own
      ["major", [[5, "maj7"], [4, "7"], [9, "m7"], [0, "7"]]],             // IV III7 vi I7: "Just the Two of Us"
      ["major", [[2, "m9"], [7, "9"], [0, "maj9"], [9, "m7"]]],            // ii V I vi
      ["major", [[5, "maj9"], [7, "9"], [4, "m7"], [9, "m9"]]],            // IV V iii vi, softer
      ["minor", [[0, "m9"], [5, "m9"], [10, "9"], [3, "maj7"]]],           // i iv VII III: the rainy night drive
    ],
    otherwave: [                                                               // otherworldly with taste: wonder, not dread (lush, open, one gentle surprise)
      ["major", [[0, "maj7"], [2, "add9"], [0, "maj9"], [2, "add9"]]],     // Lydian: the raised fourth's floating I-II
      ["major", [[0, "maj9"], [8, "maj7"], [5, "maj9"], [0, "add9"]]],     // one soft mediant: I bVI IV I (the film-score sky)
      ["minor", [[0, "m9"], [5, "add9"], [0, "m9"], [10, "add9"]]],        // Dorian: the bright IV in a minor key
      ["major", [[9, "m9"], [5, "maj7"], [0, "add9"], [7, "sus4"]]],       // vi IV I V, every chord opened up
      ["major", [[0, "sus2"], [7, "sus2"], [5, "sus2"], [0, "sus4"]]],     // quartal drift, no third to pull anywhere
      ["major", [[0, "maj9"], [4, "m7"], [5, "maj9"], [7, "sus4"]]],       // I iii IV V: the mediant that sounds like light
    ],
    kosmo: [                                                                   // kosmische: a chord held for bars, the sequence turning under it
      ["minor", [[0, "m7"], [0, "m7"], [10, "add9"], [8, "maj7"]]],
      ["minor", [[0, "min"], [0, "sus2"], [5, "m7"], [5, "m7"]]],
      ["minor", [[0, "m9"], [8, "maj7"], [0, "m9"], [3, "maj7"]]],
      ["major", [[0, "maj7"], [0, "maj7"], [5, "maj9"], [5, "maj9"]]],
      ["minor", [[0, "min"], [10, "maj"], [8, "maj"], [10, "maj"]]],
      ["major", [[0, "maj7"], [0, "maj7"], [2, "add9"], [2, "add9"]]],     // Lydian drift (Berlin sky)
      ["minor", [[0, "m9"], [0, "m9"], [5, "add9"], [5, "add9"]]],         // Dorian vamp (hypnotic two-chord)
    ],
    dubt: [                                                                    // dub techno: one minor chord, or two, for a long time
      ["minor", [[0, "m9"], [0, "m9"], [0, "m9"], [0, "m9"]]],
      ["minor", [[0, "m7"], [0, "m7"], [5, "m9"], [5, "m9"]]],
      ["minor", [[0, "m9"], [3, "maj7"], [0, "m9"], [10, "add9"]]],
      ["minor", [[0, "m11"], [0, "m11"], [8, "maj7"], [8, "maj7"]]],
    ],
    pulse: [                                                                   // pulse music: a slow cycle of open chords, each held while the patterns turn
      ["major", [[0, "add9"], [0, "add9"], [9, "m7"], [9, "m7"]]],
      ["major", [[5, "maj9"], [5, "maj9"], [7, "sus4"], [7, "sus2"]]],
      ["minor", [[0, "m9"], [0, "m9"], [8, "maj7"], [10, "add9"]]],
      ["major", [[0, "sus2"], [2, "m7"], [4, "m7"], [5, "maj7"]]],
    ],
    bale: [                                                                    // balearic: sunset sevenths, and a Spanish turn
      ["major", [[0, "maj7"], [5, "maj7"], [0, "maj7"], [5, "maj7"]]],
      ["major", [[2, "m7"], [7, "9"], [0, "maj7"], [9, "m7"]]],
      ["minor", [[0, "min"], [10, "maj"], [8, "maj7"], [7, "7"]]],             // the Andalusian cadence: i bVII bVI V
      ["minor", [[0, "m9"], [5, "m7"], [0, "m9"], [5, "m7"]]],
      ["major", [[5, "maj9"], [4, "m7"], [2, "m7"], [0, "maj7"]]],
    ],
    garage: [                                                                  // future garage: rainy minor ninths
      ["minor", [[0, "m9"], [8, "maj7"], [5, "m9"], [7, "m7"]]],
      ["minor", [[0, "m11"], [5, "m9"], [0, "m11"], [10, "add9"]]],
      ["minor", [[0, "m9"], [3, "maj7"], [8, "maj7"], [7, "sus4"]]],
      ["minor", [[5, "m9"], [8, "maj7"], [0, "m9"], [0, "m9"]]],
    ],
    chip: [                                                                // the console's songs: bright, plain triads
      ["major", [[0, "maj"], [7, "maj"], [9, "min"], [5, "maj"]]],         // I V vi IV
      ["major", [[9, "min"], [5, "maj"], [0, "maj"], [7, "maj"]]],         // vi IV I V
      ["major", [[0, "maj"], [5, "maj"], [7, "maj"], [0, "maj"]]],         // I IV V I
      ["minor", [[0, "min"], [8, "maj"], [10, "maj"], [0, "min"]]],        // i VI VII i
    ],
  };
  /* Flavours, past synthwave: chiptune (the 8-bit console), vaporwave (slowed, pitched down, drowned in reverb),
     darkwave (minor, Phrygian, driving, distorted). A preset chooses one; the engine and the instruments follow. */
  const FLAVOURS = {
    chip: { tempo: 1.22, family: "chip" },
    vapor: { tempo: 0.78, family: null, transpose: -3 },
    dark: { tempo: 1.0, family: "darkwave" },
    dub: { tempo: 1, family: "darkwave", fixed: [138, 142] },   // dubstep: 140, in half-time
    // liquid drum & bass: 172-176, but the band plays at half of it (a chord a bar is two of the drummer's bars),
    // so the composer runs at 86-88 and the breakbeat goes double time over it; the label says what the feet feel
    dnb: { tempo: 1, family: "lofi", fixed: [86, 88], shows: 2 },
    city: { tempo: 1, family: "city", fixed: [104, 118] },   // city pop: the disco-funk pocket
    otherwave: { tempo: 1, family: "otherwave", fixed: [88, 100] },  // otherwave: no kit and no bass guitar; see otherwave()
    // the smooth ones, to forget the world by (see their methods)
    kosmo: { tempo: 1, family: "kosmo", fixed: [112, 124] },
    dubt: { tempo: 1, family: "dubt", fixed: [116, 122] },
    pulse: { tempo: 1, family: "pulse", fixed: [100, 112] },
    bale: { tempo: 1, family: "bale", fixed: [98, 108] },
    garage: { tempo: 1, family: "garage", fixed: [66, 70], shows: 2 },    // 132-140 in the feet; the band at half
  };
  const KIT = new Set(["kick", "snare", "rim", "hat", "shaker"]);
  const COUNTERS = new Set(["harp", "bell", "reed", "phaselead", "lissajous", "theremin"]);   // the ensemble's lines (dub techno and pulse leave them out)
  // the ensemble's busier parts (its objects, drivers, ear candy, risers): the smooth flavours leave them out
  const BUSY = new Set(["heart", "crumple", "bubble", "clockwork", "breathseq", "computer", "bounce", "doppler", "chirptom", "atp", "pulsar", "ice", "shepard", "merger", "euclidpluck", "vocobreath"]);
  // what the busy parts are called in the now-playing line (the line-up's names), so a smooth flavour doesn't list them
  const BUSY_NAMES = new Set(["objects", "Euclid arp", "the computer thinking", "clockwork", "breath sequencer", "ATP synthase", "a pulsar",
    "the machine breathing", "black holes merging", "wavefolder bass"]);
  const SMOOTH = { kosmo: "kosmische", dubt: "dubtechno", pulse: "pulse", bale: "balearic", garage: "garage" };
  const FLAVOUR_NAMES = { chip: "chiptune", vapor: "vaporwave", dark: "darkwave", dub: "dubstep", dnb: "drum & bass", city: "city pop", otherwave: "otherwave",
    kosmo: "kosmische", dubt: "dub techno", pulse: "pulse", bale: "balearic", garage: "future garage" };

  // How a keyboard player voices each chord: rootless where there's a 7th (the bass has the root)
  const VOICING = {
    maj7: [4, 7, 11, 14], maj9: [4, 7, 11, 14], m7: [3, 7, 10, 14], m9: [3, 7, 10, 14], 7: [4, 9, 10, 14],
    9: [4, 9, 10, 14], m11: [3, 10, 14, 17], add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14],
    maj: [0, 4, 7], min: [0, 3, 7], sus2: [0, 2, 7], sus4: [0, 5, 7],
  };

  const TUNING = [40, 45, 50, 55, 59, 64];          // E2 A2 D3 G3 B3 E4

  const numeric = (a, b) => a - b;
  const sortedSet = (it) => [...new Set(it)].sort(numeric);

  function* product(lists, i = 0, acc = []) {     // itertools.product: the last list turns fastest
    if (i === lists.length) { yield acc.slice(); return; }
    for (const v of lists[i]) { acc.push(v); yield* product(lists, i + 1, acc); acc.pop(); }
  }

  /* The guitar plays shapes a guitarist would finger: rooted on the A or D string, at most one string muted above
     the root, no two notes a semitone apart, top note no higher than C5; best first, as [fret position, notes]. */
  const shapeCache = new Map();
  function guitarShapes(root, quality) {
    const ck = root + quality;
    if (shapeCache.has(ck)) return shapeCache.get(ck);
    const iv = QUALITY[quality].slice(0, 4);
    const chord = new Set(iv.map((i) => (root + i) % 12));
    const need = new Set(iv.filter((i) => [3, 4, 10, 11].includes(i)).map((i) => (root + i) % 12));
    need.add(root % 12);
    const found = new Map();
    for (let pos = 0; pos < 10; pos++) {
      const frets = [];
      for (let f = Math.max(1, pos); f < pos + 4; f++) frets.push(f);
      for (const low of [1, 2]) {
        const per = [];
        for (let k = low; k < 6; k++) {
          const cand = (pos <= 2 ? [0] : []).concat(frets).map((f) => TUNING[k] + f).filter((n) => chord.has(n % 12));
          const notes = sortedSet(cand);
          per.push(k > low ? notes.concat([null]) : notes);
        }
        for (const pick of product(per)) {
          if (pick[0] % 12 !== root % 12) continue;
          const played = pick.filter((n) => n !== null);
          const mutes = pick.length - played.length;
          if (mutes > 1 || played.length < 4 || played[played.length - 1] > 72 || !(played[0] >= 44 && played[0] <= 56)) continue;
          const pcs = new Set(played.map((n) => n % 12));
          if (![...need].every((x) => pcs.has(x))) continue;
          const sp = played.slice().sort(numeric);
          let semis = false;
          for (let a = 0; a < sp.length && !semis; a++) for (let b = a + 1; b < sp.length; b++) if (sp[b] - sp[a] === 1) { semis = true; break; }
          if (semis) continue;
          const fretted = [];
          pick.forEach((n, j) => { if (n !== null && n - TUNING[low + j] > 0) fretted.push(n - TUNING[low + j]); });
          let missing = 0;
          for (const c of chord) if (!pcs.has(c)) missing++;
          const score = missing * 2 + mutes * 1.5 - played.length * 0.5
            + (fretted.length ? Math.max(...fretted) - Math.min(...fretted) : 0) * 0.3 + pos * 0.05;
          const key = played.join(",");
          const had = found.get(key);
          if (!had || score < had.score) found.set(key, { score, pos, notes: played });
        }
      }
    }
    const out = [...found.values()].sort((a, b) => a.score - b.score).slice(0, 8).map((v) => [v.pos, v.notes]);
    shapeCache.set(ck, out);
    return out;
  }

  // The band: who can play what, by where the style dial is [lo, hi]
  const LEADS = { felt: [0.0, 0.7], rhodes: [0.0, 0.55], guitar: [0.0, 0.6], organ: [0.0, 0.5], eguitar: [0.3, 1.0], lead: [0.55, 1.0], jazzsax: [0.0, 0.5], orch: [0.0, 0.75] };
  // the orchestra as a lead (orchestra.js): a song's own instrument, one of these (weight, the range it plays the tune
  // in, MIDI: a tune folded up into it stays at or under C5), mostly itself and a little of another (so no two songs' flutes are quite the same), played as jazz now
  // and then where that suits it
  const ORCH_LEADS = { flute: [3, 59, 88], clarinet: [2.5, 55, 82], sax: [2, 52, 78], tenorsax: [1.5, 48, 74], trumpet: [1.5, 55, 80],
    violin: [1.5, 56, 88], oboe: [1, 58, 84], cello: [1, 45, 70], horn: [0.6, 45, 70] };
  const ORCH_NAMES = { flute: "flute", clarinet: "clarinet", sax: "alto sax", tenorsax: "tenor sax", trumpet: "trumpet", violin: "violin",
    oboe: "oboe", cello: "cello", horn: "French horn" };
  const ORCH_JAZZ = { sax: 0.7, tenorsax: 0.9, trumpet: 0.6, clarinet: 0.5, flute: 0.2 };
  // the strings, the oboe, the clarinet and the horn were recorded played straight (a library's non-vibrato takes: the
  // recipes measure none), so their song's player adds one: [cents, Hz]
  const ORCH_VIB = { violin: [11, 5.2], cello: [9.5, 4.8], oboe: [6, 5.1], clarinet: [4.5, 4.9], horn: [3.5, 4.4] };
  const orchOpt = (O, soft) => Object.assign({ timbre: O.blend, play: O.play, soft }, O.vib ? { vibrato: O.vib[0], rate: O.vib[1] } : {});
  const COMPS = { felt: [0.0, 1.0], rhodes: [0.0, 0.55], organ: [0.0, 0.5], pick: [0.0, 0.5], strum: [0.05, 0.6], poly: [0.55, 1.0] };
  const WEIGHT = { felt: 1.8, rhodes: 0.8, organ: 0.4, jazzsax: 0.3, orch: 0.55 };   // the organ, sax and orchestra: colour now and then, not every other song; the Rhodes a regular, the felt piano still lo-fi's own
  const NAMES = {
    felt: "felt piano", rhodes: "electric piano", organ: "organ", guitar: "guitar", eguitar: "electric guitar", lead: "synth lead", jazzsax: "tenor sax", orch: "orchestra",
    pick: "fingerpicked guitar", strum: "strummed guitar", poly: "polysynth", ooh: "voices", arp: "arpeggio",
  };
  // a flavour's own voices, for the now-playing line (it names what actually plays, not the band it re-voiced)
  const VOICES = { besselkeys: "Bessel keys", choir: "machine choir", strings: "string machine", panflute: "pan flute", reed: "Lorenz reed",
    fretless: "fretless bass", pickbass: "pick bass", folder: "wavefolder bass", chiplead: "pulse lead", chiparp: "chip arpeggio",
    chitri: "triangle bass", chipwave: "wave channel", chiwbass: "wave bass", chipbell: "pulse plucks", chipsweep: "sweeps", chiptom: "triangle toms", wobble: "wobble", growl: "growl", reese: "reese", slapbass: "slap bass", brass: "brass section", dubsub: "sub bass", strings: "strings", choir: "choir", talker: "talker", screech: "screech", laser: "lasers",
    felt: "felt piano", rhodes: "electric piano", organ: "organ", poly: "polysynth", guitar: "guitar", eguitar: "electric guitar", lead: "synth lead", jazzsax: "tenor sax", pad: "pads",
    throat: "overtone throat bass", xeno: "xeno percussion", theremin: "theremin", lissajous: "Lissajous lead", phaselead: "phase-distortion lead", chebyshev: "Chebyshev chords", bell: "golden bell", harp: "Julia harp",
    seq: "Berlin sequencer", seqhi: "high sequence", dubchord: "dub chords", marimba: "marimbas", conga: "congas" };
  const PRESETS = D.DIALS.presets;                 // name: [style, energy] (dials.js)

  // Moods lay over whatever the dials say
  const MOODS = {
    spring: { major: 0.8, colour: { maj7: "add9", maj9: "add9", m9: "m7", min: "madd9" }, tempo: 1.04,
      lean: 0.05, band: { guitar: 2.0, pick: 2.2, felt: 1.2, organ: 0.6 }, voices: 0.8, arp: 1.4,
      showers: [0.3, 0.15, 0.3], air: {}, tone: 400, room: 1.0, dust: -0.15 },
    summer: { major: 0.9, colour: { m11: "m9", min: "madd9", sus4: "add9" }, tempo: 1.06,
      lean: 0.1, band: { strum: 2.4, eguitar: 1.8, guitar: 1.5, organ: 1.4 }, voices: 0.6, arp: 1.2,
      showers: [0.0, 0, 0], air: { waves: 0.5 }, tone: 700, room: 0.85, dust: -0.3 },
    fall: { major: 0.3, colour: { maj9: "maj7", add9: "maj7", 9: "7" }, tempo: 0.95,
      lean: -0.05, band: { felt: 1.4, guitar: 1.6, pick: 1.8, organ: 1.3, eguitar: 0.6, lead: 0.7 },
      voices: 1.0, arp: 0.6, showers: [0.3, 0.2, 0.4], air: { wind: 0.35 }, tone: -500, room: 1.1, dust: 0.2 },
    winter: { major: 0.25, colour: { m9: "m11", maj7: "sus2", add9: "sus2", 7: "sus4", 9: "sus4" }, tempo: 0.9,
      lean: -0.15, band: { felt: 1.8, organ: 1.2, poly: 1.2, strum: 0.4, eguitar: 0.5 }, voices: 1.8,
      arp: 0.5, showers: [0.0, 0, 0], air: { wind: 0.6 }, tone: -900, room: 1.5, dust: 0.05 },
  };
  if (Object.keys(MOODS).join() !== D.DIALS.moods.join()) throw new Error("dials.js and MOODS disagree");
  const NO_MOOD = { major: 0.5, colour: {}, tempo: 1.0, lean: 0.0, band: {}, voices: 1.0, arp: 1.0,
    showers: null, air: {}, tone: 0, room: 1.0, dust: 0.0 };
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const get = (o, k, d) => (has(o, k) ? o[k] : d);

  // Grooves are loops: a song picks one two-bar kick pattern (beats) and keeps it
  const KICKS = {
    lofi: [[[0, 2.5], [0, 2.5, 3.5]], [[0, 1.5, 2.5], [0, 2.5]], [[0, 2.5], [0, 1.75, 2.5]],
      [[0, 0.75, 2.5], [0, 2.5]], [[0, 2], [0, 2.5]], [[0, 1.5], [0, 1.5, 2.5]]],
    soft: [[[0, 2.5], [0, 2.5]], [[0, 2], [0, 2.5]], [[0], [0, 2.5]]],
    chill: [[[0, 2], [0, 2]], [[0, 1.5, 2], [0, 2]], [[0, 2], [0, 2, 3.5]], [[0, 2.5], [0, 1.5, 2.5]]],
    synth: [[[0, 2], [0, 2, 3.5]], [[0, 1.5, 2], [0, 1.5, 2, 3.5]], [[0, 2], [0, 2]]],
    four: [[[0, 1, 2, 3], [0, 1, 2, 3]]],
    // half time: the snare on three only (kit.backs), the kick spread out under it
    half: [[[0], [0, 2.5]], [[0, 0.75], [0, 2.75]], [[0, 1.5], [0]], [[0, 3.5], [0, 2.5, 3.25]]],
    // broken: the kick off the grid, a breakbeat's shuffle (the snare stays on two and four)
    broken: [[[0, 1.75, 2.5], [0, 0.75, 2.5]], [[0, 0.75, 2.25], [0, 1.5, 2.75]], [[0, 2.25, 2.75], [0, 1.25, 2.5]]],
    // four on the floor with a pickup: the floor, and an extra kick before the next bar
    fourplus: [[[0, 1, 2, 3], [0, 1, 2, 3, 3.5]], [[0, 1, 2, 3, 3.75], [0, 1, 2, 3]]],
  };
  const range = (n) => [...Array(n).keys()];
  const HATS = {   // [beat, how hard], one bar
    4: range(4).map((k) => [k, 0.36]),
    8: range(8).map((k) => [k * 0.5, k % 2 === 0 ? 0.42 : 0.26]),
    off: range(8).map((k) => [k * 0.5, k % 2 === 0 ? 0.22 : 0.4]),
    "8+": range(8).map((k) => [k * 0.5, k % 2 === 0 ? 0.42 : 0.26]).concat([[3.75, 0.18]]),
    skip: [[0.5, 0.3], [1, 0.4], [1.5, 0.28], [2.5, 0.3], [3, 0.4], [3.5, 0.28]],
    16: range(16).map((k) => [k * 0.25, [0.42, 0.13, 0.27, 0.13][k % 4]]),
    gallop: range(4).flatMap((k) => [[k, 0.4], [k + 0.5, 0.25], [k + 0.75, 0.3]]),
    trip: range(12).map((k) => [k / 3, k % 3 === 0 ? 0.4 : 0.2]),
    sparse: [[0.5, 0.35], [1.5, 0.35], [2.5, 0.35], [3.5, 0.35]],
  };
  const STATEMENTS = [
    [[0, 1.5], [1.5, 0.5], [2, 1.5]],
    [[0, 1], [1, 0.5], [1.5, 1], [2.5, 1.5]],
    [[0.5, 0.5], [1, 0.5], [1.5, 1.5], [3, 1]],
    [[0, 0.5], [0.5, 0.5], [1, 1.5], [2.5, 1.5]],
    [[0, 1.5], [1.5, 1], [2.5, 0.5], [3, 1]],
    [[1, 0.5], [1.5, 0.5], [2, 2]],
    [[0, 1], [1.5, 0.5], [2, 1], [3, 0.5], [3.5, 0.5]],
    [[0, 2], [2.5, 0.5], [3, 1]],
  ];
  const ANSWERS = [[[0, 2.5]], [[0, 1], [1, 2]], [[0.5, 0.5], [1, 2.5]], [[0, 1.5], [1.5, 2]], [[0, 0.5], [0.5, 0.5], [1, 2]],
    [[1, 0.5], [1.5, 2]]];
  const ENDINGS = [[[0, 3]], [[0, 1], [1, 2.5]], [[0, 0.5], [0.5, 3]], [[0.5, 3]]];
  const SHAPES = { arch: [1, 1, -1, -1, -1], fall: [-1, -1, -1, 1, -1], rise: [1, 1, 1, -1, 1], dip: [-1, -1, 1, 1, 1],
    wave: [1, -1, 1, -2, 1], leap: [2, -1, -1, 1, -1] };
  const PICKS = [[0, 1, 2, 3, null, 2, 1, null], [0, null, 2, 3, 1, null, 2, null], [0, 2, 3, 2, 0, 2, 3, 2],
    [0, 1, 2, 3, 0, 2, 1, 3]];

  const midiHz = (m) => 440.0 * Math.pow(2, (m - 69) / 12);

  const VOX_CHANCE = 0.4;                 // how many songs have a person in the room (vocal.js)
  const VOX_READY = ["hum", "whistle", "vowels"];   // the voices the owner has heard as good (the others are drafts, outside the package)
  const VOX_NAMES = { hum: "humming", whistle: "whistling", vowels: "vowel choir", whispers: "whispers", mouth: "beatbox" };
  const meterName = (M) => (M.shuffle ? { 2: "6/8", 3: "9/8" }[M.n] || "12/8" : M.group ? "3+3+2" : M.n === 3.5 ? "7/8" : M.n + "/4");
  function ev(t, inst, note = 60, dur = 0.25, vel = 0.8, pan = 0.0) { return { t, inst, note, dur, vel, pan }; }

  function familyWeights(style) {
    return { lofi: Math.pow(Math.max(0.0, 1 - style * 1.8), 1.2) + 0.02,
      chillwave: Math.max(0.0, 1 - Math.abs(style - 0.5) * 2.4) + 0.02,
      synthwave: Math.pow(Math.max(0.0, style * 1.8 - 0.8), 1.2) + 0.02 };
  }

  function styleName(style, energy) {
    if (energy < 0.12) return "ambient";
    if (style < 0.3) return energy > 0.6 ? "chillhop" : "lo-fi";
    if (style < 0.7) return "chillwave";
    return energy > 0.78 ? "night drive" : "synthwave";
  }

  // min by a key of [a, b] pairs (compared in order), the first of equals winning
  function minBy(list, key) {
    let best = list[0], bk = key(best);
    for (let i = 1; i < list.length; i++) {
      const k = key(list[i]);
      if (k[0] < bk[0] || (k[0] === bk[0] && k[1] < bk[1])) { best = list[i]; bk = k; }
    }
    return best;
  }
  const sortedKeys = (o) => Object.keys(o).sort();
  /* How far into synthwave the style dial is: 0 until 0.6 (lo-fi and chill stay exactly as they are), 1 at the top.
     Everything that makes the top of the dial drive (tempo, the pumping bass, four on the floor, 16th hats, arps,
     and in the sound: the supersaw pads, the gated snare, the clean, wide mix) scales with it. */
  const synthness = (st) => { const x = Math.min(1, Math.max(0, (st - 0.6) / 0.4)); return x * x * (3 - 2 * x); };
  D.synthness = synthness;

  class Composer {
    constructor({ seed = null, flavour = null, style = 0.0, energy = 0.45, drift = false, mood = null, sheen = D.DIALS.default_sheen, breath = D.DIALS.default_breath, band = 1.0, twist = D.DIALS.default_twist ?? 0.5 } = {}) {
      this.seed = seed !== null && seed !== undefined ? seed : D.freshSeed();
      this.r = new D.Noise(this.seed);
      this.style = style; this.energy = energy; this.drift = drift;
      this.mood = mood || null;
      this.breath = breath;                   // 0 none .. 1 expressive: breaths, gasps and moans around the tune
      this.twist = twist;                     // 0 flow (nothing to notice: long, steady, no drops) .. 0.5 as it always was .. 1 wild (builds, drops, key changes, stutters)
      this.grng = new D.Noise((Number(this.seed) ^ 0x6a09e667) >>> 0);   // their own randomness: moving the dial mid-song doesn't reshuffle the song
      this.flavour = FLAVOURS[flavour] ? flavour : null;   // chip, vapor, dark (or none): see FLAVOURS
      this.band = band;                       // the whole ensemble (weird.js) always plays along: 1 (0, only for tests: without it)
      this.brng = new D.Noise((Number(this.seed) ^ 0xbb67ae85) >>> 0);   // the ensemble's (weird.js), likewise
      this.vrng = new D.Noise((Number(this.seed) ^ 0x3c6ef372) >>> 0);   // the person in the room's (vocal.js), likewise
      this.lrng = new D.Noise((Number(this.seed) ^ 0x51ed270b) >>> 0);   // how the band plays together (the tune's chord tones, the drums under it)
      this.erng = new D.Noise((Number(this.seed) ^ 0x9b05688c) >>> 0);   // the ensemble's listening (so the band plays the same with it or without)
      this.crng = new D.Noise((Number(this.seed) ^ 0x1f83d9ab) >>> 0);   // the countermelody's (so the song is the same with it or without)
      this.lineup = null;
      this.gestureSong = null; this.lastTuneEnd = -9; this.clockS = 0; this.gestureNext = false;
      this.sheen = sheen;                     // 0 dusty .. 1 the polished, airy, wide sound
      this.tonic = this.r.randrange(12);
      this.song = null;
      this.section = null;
      this.barInSection = 0;
      this.sectionsDone = 0;
      this.songsDone = 0;
      this.voicing = [];
      this.tempo = this.pickTempo();
      this.tempoKey = this.dialKey();
      this.tempoTarget = this.tempo;
      this.skip = false;
      this.prev = null;
      this.pendingTonic = null;
      this.lastLead = null;
      this.key = new Set(range(12));
      this.pushed = false;
      this.fret = 3;
      this.rain = 0.0;
      this.dust = 0.7;
      this.air = {};
    }

    // the twist dial, as two amounts: how far toward flow (0 at the middle, 1 at the left) and toward wild (1 at the right)
    get flowness() { return Math.max(0, 1 - 2 * (this.twist ?? 0.5)); }
    get wildness() { return Math.max(0, 2 * (this.twist ?? 0.5) - 1); }

    get moodset() { return this.mood && has(MOODS, this.mood) ? MOODS[this.mood] : NO_MOOD; }

    dialKey() { return [this.style, this.energy, this.flavour, this.mood].join(); }

    pickTempo() {
      const sw = synthness(this.style);             // synthwave drives: up to 107-131 BPM at the top
      const lo = 72 + this.style * 22 + 6 * sw, hi = 84 + this.style * 26 + 10 * sw;
      const fl = FLAVOURS[this.flavour];
      if (fl && fl.fixed) return round1(this.r.uniform(fl.fixed[0], fl.fixed[1]));
      const pace = this.r.choice([0.88, 0.93, 1, 1, 1, 1.07, 1.13]);   // each song its own pace: a style's songs differed by a few BPM
      return round1((this.r.uniform(lo, hi) + this.energy * (4 + 8 * sw)) * pace * this.moodset.tempo * (fl ? fl.tempo : 1));
    }

    driftStep() {
      this.style = Math.min(1.0, Math.max(0.0, this.style + this.r.gauss(0, 0.05)));
      this.energy = Math.min(1.0, Math.max(0.05, this.energy + this.r.gauss(0, 0.06)));
    }

    newSong() {
      const r = this.r, st = this.style, e = this.energy, m = this.moodset;
      const eArr = e > 0.12 ? Math.min(1.0, Math.max(0.0, e + m.lean)) : e;
      if (this.pendingTonic !== null) { this.tonic = this.pendingTonic; this.pendingTonic = null; }
      const flow = this.flowness, wild = this.wildness;
      if (this.song === null) {                     // dials moved before the first bar (a station's preset): their tempo, not the first one's
        if (this.tempoKey !== this.dialKey()) this.tempo = this.tempoTarget = this.pickTempo();
      } else {
        let next = this.pickTempo();
        if (wild > 0 && !(FLAVOURS[this.flavour] || {}).fixed) next = round1(next * (1 + wild * r.choice([-0.12, -0.06, 0, 0.06, 0.12])));   // wild: the set lurches
        this.tempoTarget = round1(next + (this.tempo - next) * flow);    // flow: one tempo, song after song
      }
      const w = familyWeights(st);
      const fl = FLAVOURS[this.flavour];
      let family = r.choices(Object.keys(w), Object.values(w));
      if (fl && fl.family) family = fl.family;
      const last = this.song ? this.song.prog : null;
      let options = FAMILIES[family].filter((p) => p[1] !== last && (p.length < 3 || m.major >= 0.75));
      if (!options.length) options = FAMILIES[family].slice(0, 1);
      const lean = (p) => Math.pow(p[0] === "major" ? m.major / 0.5 : (1 - m.major) / 0.5, 2);
      const chosen = r.choices(options, options.map((p) => lean(p) + 1e-6));
      const mode = chosen[0];
      let prog = chosen[1];
      if (Object.keys(m.colour).length) prog = prog.map(([d, q]) => [d, r.random() < 0.5 ? get(m.colour, q, q) : q]);
      // Give the loop a destination: sometimes tonicise its opening chord with a dominant seventh.
      // This creates a clear tension-to-release point without flattening each style into one cadence.
      const sourceProg = prog;
      prog = prog.map(([d, q]) => [d, q]);
      const cadenceChance = 0.18 + 0.2 * this.energy + 0.08 * (this.twist ?? 0.5);
      const cadence = new D.Noise((Number(this.seed) ^ Math.imul(this.songsDone + 1, 0x68e31da4) ^ 0xcade) >>> 0);   // (its own stream)
      if (cadence.random() < cadenceChance) prog[3] = [mod(prog[0][0] + 7, 12), "7"];
      const tonic = mode === "major" ? this.tonic : (this.tonic + 9) % 12;
      const fits = (table) => {
        const out = {};
        for (const [k, [lo, hi]] of Object.entries(table)) if (lo <= st && st <= hi) out[k] = get(WEIGHT, k, 1.0) * get(m.band, k, 1.0) * (k === "felt" && st > 0.62 ? 0.12 : 1);   // a piano ballad now and then at the synth end
        return out;
      };
      const pick = (d) => { const ks = sortedKeys(d); return r.choices(ks, ks.map((k) => d[k])); };
      const nonEmpty = (o, alt) => (Object.keys(o).length ? o : alt);
      const sh = this.sheen;
      let leads = fits(LEADS);
      if (!Object.keys(leads).length) leads = { lead: 1.0 };
      const without = (o, x) => { const c = {}; for (const k in o) if (k !== x) c[k] = o[k]; return c; };
      const leadA = pick(nonEmpty(without(leads, this.lastLead), leads));
      const leadB = pick(nonEmpty(without(leads, leadA), leads));
      this.lastLead = leadA;
      let orch = null;
      if (leadA === "orch" || leadB === "orch") {
        const ks = Object.keys(ORCH_LEADS).filter((k) => k !== this.lastOrch), main = r.choices(ks, ks.map((k) => ORCH_LEADS[k][0]));
        const other = r.choice(Object.keys(ORCH_LEADS).filter((k) => k !== main)), mix = r.uniform(0, 0.3);
        const jazz = r.random() < (ORCH_JAZZ[main] || 0) * (st < 0.5 ? 1 : 0.5);
        orch = { main, blend: { [main]: 1 - mix, [other]: mix }, play: jazz ? "jazz" : undefined, vib: ORCH_VIB[main], lo: ORCH_LEADS[main][1], hi: ORCH_LEADS[main][2],
          name: ORCH_NAMES[main] + (jazz ? " (jazz)" : "") };
        this.lastOrch = main;
      }
      const comps = fits(COMPS);
      if (leadA === "guitar" || leadB === "guitar") { delete comps.pick; delete comps.strum; }
      if (leadA === "organ" || leadB === "organ") delete comps.organ;
      let comp = Object.keys(comps).length ? pick(comps) : st > 0.5 ? "poly" : "felt";
      if (this.flavour === "bale") comp = r.choice(["pick", "pick", "strum"]);   // balearic: the nylon guitar plays the chords
      let rhythm;
      if (comp === "poly") rhythm = eArr > 0.5 ? r.choice(["whole", "332", "off", "stab", "and3"]) : r.choice(["whole", "whole", "and3"]);
      else rhythm = eArr >= 0.35 ? r.choice(["whole", "and3", "and2", "push", "push"]) : "whole";
      const feel = st < 0.35 ? "lofi" : st < 0.7 ? "chill" : "synth";
      const vamp = r.random() < 0.7 * sh;     // with sheen, most songs sway between two chords
      /* the song's meter: most songs in four; some shuffle (12/8: every beat in three); at the gentle end now and then
         a waltz (3/4), five (5/4, three and two), seven (7/8), or a compound meter: 9/8 (a waltz, each beat in three)
         or 6/8 (two beats in three; a shuffle and fewer beats). Everything is written in a bar of four "beats" (u = 4/n of them a real
         beat) and the bar is squeezed to n real beats at the end (nextBar), so only the rhythms need to know. */
      const meter = { n: 4, shuffle: false, group: null }, mr = new D.Noise((Number(this.seed) ^ Math.imul(this.songsDone + 1, 0x2c1b3c6d) ^ 0x3e7e) >>> 0);   // (its own stream: a song in four is as it was)
      if (!this.flavour && e > 0.12) {                 // (a meter needs a beat to show it)
        const x = mr.random();
        if (st < 0.6 && x < 0.13) meter.n = 3;
        else if (st < 0.6 && x < 0.17) meter.n = 5;
        else if (st < 0.6 && x < 0.19) meter.n = 3.5;   // 7/8: seven 8ths, two, two and three
        else if (st < 0.6 && x < 0.215) { meter.n = 3; meter.shuffle = true; }   // 9/8: a waltz, each beat in three
        else if (st < 0.6 && x < 0.23) { meter.n = 2; meter.shuffle = true; }    // 6/8: two beats, each in three
        else if (x < (st < 0.75 ? 0.33 : 0.22)) meter.shuffle = true;
        else if (eArr > 0.3 && x < (st < 0.75 ? 0.38 : 0.26)) meter.group = "332";   // four, felt as three, three and two (8ths)
      }
      this.meter = meter;
      const kit = this.makeKit(feel, eArr);
      if (meter.n !== 4 && meter.shuffle) {           // 9/8 and 6/8: the kit of a waltz or a march, its hats in triplets
        const u = 4 / meter.n;                        // (a written beat is u; at() makes its 16th and 8th the 2nd and 3rd triplets)
        if (meter.n === 3) { kit.kick = mr.choice([[[0], [0]], [[0], [0, 2.5 * u]], [[0, 2 * u], [0]]]); kit.backs = [u, 2 * u]; kit.back_vel *= 0.75; }
        else { kit.kick = mr.choice([[[0], [0]], [[0], [0, 1.5 * u]], [[0, 0.5 * u], [0]]]); kit.backs = [u]; }
        kit.hatList = range(meter.n).flatMap((k) => (eArr > 0.4 ? [[k * u, 0.4], [k * u + u / 4, 0.18], [k * u + u / 2, 0.28]] : [[k * u, 0.4], [k * u + u / 2, 0.26]]));
        kit.ghost = [];
      } else if (meter.n !== 4) {                     // the kit in three or five
        const u = 4 / meter.n;
        if (meter.n === 3) { kit.kick = mr.choice([[[0], [0]], [[0], [0, 2.5 * u]], [[0, 2 * u], [0]]]); kit.backs = [u, 2 * u]; kit.back_vel *= 0.75; }
        else if (meter.n === 3.5) { kit.kick = mr.choice([[[0, 2 * u], [0, 2 * u]], [[0, 2 * u], [0, 0.5 * u, 2 * u]]]); kit.backs = [u, 3 * u]; }
        else { kit.kick = mr.choice([[[0, 3 * u], [0, 3 * u]], [[0, 3 * u], [0, 1.5 * u, 3 * u]]]); kit.backs = [2 * u, 4 * u]; }
        const eighths = range(2 * meter.n).map((k) => [k * u / 2, k === 0 ? 0.42 : k % 2 === 0 ? 0.36 : 0.24]);
        kit.hatList = eArr < 0.3 ? eighths.filter((x, k) => k % 2 === 0) : mr.random() < 0.3 ? eighths.filter((x, k) => k % 2 === 1).map(([b]) => [b, 0.38]) : eighths;
        kit.ghost = [];
      } else if (meter.shuffle) {                       // every triplet (written as 1, its 16th and its 8th: at() makes them three), or a shuffle's two
        kit.hatList = range(4).flatMap((k) => (mr.random() < 0.7 || eArr > 0.6 ? [[k, 0.4], [k + 0.25, 0.18], [k + 0.5, 0.28]] : [[k, 0.4], [k + 0.5, 0.28]]));
        kit.ghost = kit.ghost.map((b) => Math.floor(b) + 0.25);
      } else if (meter.group) {                         // 3+3+2: the kick on the one and the and of two, the snare on four; the hats lean the same way, the chords push with them
        kit.kick = mr.choice([[[0, 1.5], [0, 1.5]], [[0, 1.5], [0, 1.5, 2.5]]]); kit.backs = [3]; kit.ghost = [];
        kit.hatList = range(8).map((k) => [k / 2, [0, 3, 6].includes(k) ? 0.42 : 0.22]);
        rhythm = "332";
      }
      const bass = { alt: [0, 1, 2].map(() => r.choice([0, 0, 0, 12, 7])), walk: r.random() < 0.6, from: r.choice(["below", "below", "above"]),
        // the synth end's bass: it used to pump 8ths (16ths when driving) in every song
        style: r.choice(["pump", "pump", "octave", "sync", "long", "gallop"]) };
      const phrases = this.makePhrases(tonic, mode, vamp ? [prog[0], prog[0], prog[1], prog[1]] : prog);
      const song = { family, mode, prog, vamp, sheen: sh, style: st, energy: e, mood: this.mood, twist: this.twist, comp, rhythm, kit, bass,
        leads: [leadA, leadB], orch, phrases, plan: [], pick: r.choice(PICKS) };

      /* A song's character: how full it is (density: which of the optional parts it has at all), and its shape (a
         form: sections, their lengths, where the tunes go, how the parts build). These, more than the chords, are
         what makes one song not sound like the last: every song used to have the same shape and the same parts. */
      const ch = { density: r.uniform(0.3, 1.0), pad: r.random() < 0.7, ooh: r.uniform(0.3, 1.6), arp: r.uniform(0.2, 1.8), drift: e <= 0.05 && r.random() < 0.6 };
      song.char = ch;
      const sec = (kind, bars, { drums = false, tune = null, ooh = 0.0, arp = 0.0, hats = false, layer = 1, bridge = false } = {}) => {
        const lead = tune === "B" ? leadB : tune === "C" ? leadB : leadA;
        const s = { family, mode, prog: bridge ? song.bridge : prog, bars, kind, comp, leadInst: lead, drums: drums && e > 0.12, melody: tune !== null,
          tune, hats: hats && e > 0.3, leadsTo: null, layer, bridge };
        s.ooh = (st > 0.3 || m.voices > 1.2) && r.random() < ooh * ch.ooh * m.voices * layer;
        s.arp = st > 0.45 && eArr > 0.25 && r.random() < arp * ch.arp * m.arp * (1 + synthness(st)) * layer;
        s.pad = ch.pad && layer > 0.3 || kind === "breakdown" && r.random() < 0.6;
        return s;
      };
      // the bridge: another progression of the family (its own tune, C), for contrast in the forms that have one
      const others = FAMILIES[family].filter((p) => p[1] !== sourceProg && p[0] === mode);
      song.bridge = others.length ? r.choice(others)[1] : prog.slice(2).concat(prog.slice(0, 2));
      const cph = this.makePhrases(tonic, mode, song.bridge, phrases);
      Object.assign(phrases, { C: cph.A, C2: cph.A2 });
      const mixed = e >= 0.45 - 0.25 * flow;          // a set, not separate songs: the beat carries through the handover (in flow, sooner)
      const into = mixed && this.songsDone > 0;
      const plan = [];
      if (e > 0.12) {
        const n48 = () => r.choice([4, 8]), n816 = () => r.choice([8, 8, 16]);
        const FORMS = {
          classic: () => [sec("intro", 4, { hats: true, drums: into }), sec("groove", 8, { drums: true, tune: "A", arp: 0.3 }),
            ...(r.random() < 0.75 ? [sec("groove", 8, { drums: true, tune: r.choice(["B", "B", null]), ooh: 0.3, arp: 0.4 })] : []),
            sec("breakdown", n48(), { tune: r.choice(["A", "B", null]), ooh: 0.5, hats: r.random() < 0.5 }),
            sec("lift", n816(), { drums: true, tune: "A", ooh: 0.3, arp: 0.3 + st * 0.5 })],
          verse: () => [sec("intro", 4, { hats: true, drums: into }), sec("groove", 8, { drums: true, tune: "A", layer: 0.6 }),
            sec("lift", 8, { drums: true, tune: "B", ooh: 0.5, arp: 0.5 }), sec("groove", 8, { drums: true, tune: "A", layer: 0.7, arp: 0.2 }),
            sec("lift", 8, { drums: true, tune: "B", ooh: 0.6, arp: 0.6 }), sec("breakdown", 4, { tune: null, ooh: 0.5 }),
            sec("lift", 8, { drums: true, tune: "B", ooh: 0.6, arp: 0.7 })],
          bridge: () => [sec("intro", r.choice([2, 4]), { hats: true, drums: into }), sec("groove", 8, { drums: true, tune: "A", arp: 0.3 }),
            sec("groove", 8, { drums: true, tune: "A", arp: 0.4, ooh: 0.3 }), sec("groove", 8, { drums: true, tune: "C", bridge: true, ooh: 0.6, arp: 0.2, layer: 0.8 }),
            sec("lift", 8, { drums: true, tune: "A", ooh: 0.4, arp: 0.6 })],
          slowburn: () => [sec("intro", 8, { hats: false, layer: 0.2 }), sec("groove", 8, { drums: true, tune: null, layer: 0.35 }),
            sec("groove", 8, { drums: true, tune: "A", layer: 0.55, arp: 0.3 }), sec("groove", 8, { drums: true, tune: "B", layer: 0.75, ooh: 0.4, arp: 0.5 }),
            sec("lift", 16, { drums: true, tune: "A", layer: 1, ooh: 0.6, arp: 0.8 })],
          dropfirst: () => [sec("intro", 2, { hats: true, drums: into }), sec("lift", 8, { drums: true, tune: "A", arp: 0.5 }),
            sec("breakdown", 8, { tune: "B", ooh: 0.6, layer: 0.5 }), sec("groove", 8, { drums: true, tune: null, arp: 0.4, layer: 0.7 }),
            sec("lift", 8, { drums: true, tune: "A", ooh: 0.4, arp: 0.6 })],
          sketch: () => [sec("intro", 2, { hats: true, drums: into }), sec("groove", 8, { drums: true, tune: "A" }), sec("groove", 8, { drums: true, tune: "B", ooh: 0.3 })],
          jam: () => [sec("intro", 4, { hats: true, drums: into }), sec("groove", 8, { drums: true, tune: "A", arp: 0.3 }), sec("groove", 8, { drums: true, tune: null, arp: 0.5, layer: 0.8 }),
            sec("breakdown", 8, { tune: "B", ooh: 0.5, layer: 0.5 }), sec("groove", 8, { drums: true, tune: "C", bridge: true, arp: 0.4 }),
            sec("groove", 8, { drums: true, tune: "B", ooh: 0.4, arp: 0.5 }), sec("lift", 16, { drums: true, tune: "A", ooh: 0.5, arp: 0.8 })],
        };
        const names = Object.keys(FORMS), weights = { classic: 3, verse: 2 * (1 + 2 * wild) * (1 - 0.8 * flow), bridge: 2, slowburn: (1.5 + (1 - e)) * (1 + 2 * flow),
          dropfirst: (0.5 + e * 2) * (1 + 2 * wild) * (1 - 0.9 * flow), sketch: (1 + wild) * (1 - 0.7 * flow), jam: 1 + 2 * flow };
        let form = r.choices(names, names.map((k) => weights[k] * (k === this.lastForm ? 0.2 : 1)));
        song.form = form; this.lastForm = form;
        plan.push(...FORMS[form]());
        if (wild > 0 && r.random() < wild) plan.push(sec("breakdown", 4, { tune: "B", ooh: 0.5 }), sec("lift", 8, { drums: true, tune: "A", ooh: 0.5, arp: 0.7 }));   // wild: one more drop
        plan.push(sec("outro", form === "slowburn" ? 8 : form === "sketch" ? 2 : 4, { hats: true, drums: mixed }));
      } else {                                        // ambient: drifting sections, of a few shapes and lengths
        const AMB = {
          three: () => [sec("breakdown", 8, { tune: "A", ooh: 0.5 }), sec("breakdown", 8, { ooh: 0.5 }), sec("breakdown", 8, { tune: "B", ooh: 0.5 })],
          long: () => [sec("breakdown", 16, { tune: "A", ooh: 0.6 }), sec("breakdown", 16, { tune: "C", bridge: true, ooh: 0.6 })],
          bloom: () => [sec("breakdown", 4, { layer: 0.2 }), sec("breakdown", 8, { tune: "A", layer: 0.5 }), sec("breakdown", 8, { tune: "B", layer: 0.8, ooh: 0.7 }),
            sec("breakdown", 8, { tune: "A", layer: 1, ooh: 0.9 }), sec("breakdown", 4, { layer: 0.3 })],
          still: () => [sec("breakdown", 12, { ooh: 0.8, layer: 0.6 }), sec("breakdown", 8, { tune: "A", layer: 0.4 })],
          wander: () => [sec("breakdown", 8, { tune: "A" }), sec("breakdown", 8, { tune: "C", bridge: true, ooh: 0.5 }), sec("breakdown", 8, { tune: "B" }),
            sec("breakdown", 8, { tune: "A", ooh: 0.7 })],
        };
        const names = Object.keys(AMB);
        const form = r.choice(names.filter((k) => k !== this.lastForm));
        song.form = form; this.lastForm = form;
        plan.push(sec("intro", r.choice([2, 4, 8]), { hats: true }), ...AMB[form](), sec("outro", r.choice([2, 4, 8]), { hats: true }));
      }
      /* The twist dial's flow side: the lifts become grooves, most breakdowns keep the beat, sections run twice as long,
         some lose their tune (a tune is what pulls you out of your work). Its wild side: a build before every lift, the
         grooves cut to four bars, more key changes (and the next song further away). */
      for (const x of plan) {
        if (flow > 0) {
          if (x.kind === "lift" && r.random() < flow) x.kind = "groove";
          if (x.kind === "breakdown" && e > 0.12 && r.random() < flow * 0.8) { x.kind = "groove"; x.drums = true; x.layer = Math.min(x.layer, 0.7); }
          if (x.kind !== "intro" && x.kind !== "outro" && r.random() < flow) x.bars = Math.min(32, x.bars * 2);
          if (x.tune && x.kind !== "intro" && r.random() < 0.5 * flow) { x.tune = null; x.melody = false; }
        }
        if (wild > 0 && x.kind === "groove" && x.bars === 8 && r.random() < 0.5 * wild) x.bars = 4;
      }
      if (wild > 0) for (let j = plan.length - 1; j > 0; j--) if (plan[j].kind === "lift" && plan[j - 1].kind !== "build" && r.random() < wild) plan.splice(j, 0, sec("build", 2, { drums: true, hats: true }));
      // a third of the songs with a lift lift it a whole step (the key change), and stay up for the outro
      const liftAt = plan.map((x) => x.kind).lastIndexOf("lift");     // (the last lift: a song that drops first keeps its key till then)
      const top = Math.max(...Object.values(phrases).flat(2).map((x) => x[2]), 0);   // (every tune stays at or under C5, key change and all)
      if (liftAt >= 0 && r.random() < 0.35 * (1 - flow) + 0.4 * wild && top + 2 <= 72) for (const x of plan.slice(liftAt)) x.shift = 2;
      // the next song comes in a related key (a fourth or a fifth away, the same, or a step up), led into from the
      // outro's last chord (its dominant)
      const shift = plan[plan.length - 1].shift || 0;
      plan[plan.length - 1].leadsTo = (this.tonic + shift + r.choice(flow > 0.5 ? [0, 0, 5, 7] : wild > 0.5 ? [5, 7, 2, 3, 9, 10] : [5, 7, 5, 7, 0, 2])) % 12;
      song.plan = plan;
      this.songsDone += 1;
      return song;
    }

    /* A bar's events, re-voiced for the flavour: chiptune plays chords as one fast arpeggio each (the console had a
       voice for each part, not each note), pulse leads, a triangle bass and noise drums, and drops what a console
       couldn't play; vaporwave pitches it all down, plays the chords on FM keys and the tune on the reed (its
       saxophone), softer drums, and chops a bar now and then; darkwave puts the wavefolder on the bass. */
    flavoured(evs, stutter, s, i, full, beat) {
      const f = this.flavour, CHORDS = new Set(["felt", "rhodes", "poly", "organ", "guitar", "besselkeys", "chebyshev"]);
      if (f === "chip") {
        const LEAD = new Set(["lead", "eguitar", "reed", "phaselead", "lissajous", "theremin", "arp", "bell"]);
        const DRUM = { kick: "chikick", snare: "chinoise", rim: "chinoise", hat: "chihat", shaker: "chihat", heart: "chikick", crumple: "chinoise", bubble: "chihat", chirptom: "chinoise" };
        // the console's other channels, so a chip song has more than a lead, an arpeggio and a triangle: the ensemble's
        // counter-lines on the wave channel (each song its own wave shape), its plucks and bleeps as pulse plucks, its
        // risers and zaps on the sweep unit, its toms on the triangle; the bass on the triangle or the wave channel;
        // and, in some songs, the lead's echo (the composers' trick: the lead again, an 8th late, quieter)
        DRUM.chirptom = "chiptom";
        const COUNTER = new Set(["bell", "phaselead", "lissajous", "theremin", "reed", "harp", "besselkeys"]), PLUCK = new Set(["euclidpluck", "computer", "bubble"]);
        const SWEEP = { shepard: true, doppler: false, laser: false, bounce: false };
        const wave = this.pickFor("chipwave", ["saw", "hollow", "bell", "organ"]), lowv = this.pickFor("chipbass", ["chitri", "chitri", "chiwbass"]);
        const echo = this.pickFor("chipecho", [false, true, true]), out = [], groups = new Map();
        for (const e of evs) {
          if (CHORDS.has(e.inst)) { const k = Math.round(e.t * 20); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
          else if (COUNTER.has(e.inst)) out.push({ ...e, inst: "chipwave", note: e.note > 76 ? e.note - 12 : e.note, opt: { shape: wave } });
          else if (LEAD.has(e.inst)) {
            const x = { ...e, inst: "chiplead", opt: { ...(e.opt || {}), voice: this.pickFor("chiplead", ["classic", "half", "thin"]) } };
            out.push(x);
            if (echo && e.inst !== "arp") out.push({ ...x, t: x.t + beat / 2, vel: x.vel * 0.4, pan: -0.3 });
          }
          else if (e.inst === "bass" || e.inst === "folder") out.push({ ...e, inst: lowv });
          else if (DRUM[e.inst]) out.push({ ...e, inst: DRUM[e.inst], note: e.inst === "chirptom" ? e.note + 12 : e.note });
          else if (PLUCK.has(e.inst)) out.push({ ...e, inst: "chipbell", note: Math.min(e.note, 96) });
          else if (e.inst in SWEEP) out.push({ ...e, inst: "chipsweep", note: SWEEP[e.inst] ? 60 : 84, dur: SWEEP[e.inst] ? e.dur : 0.4, opt: { up: SWEEP[e.inst] } });
        }
        for (const g of groups.values()) {
          const chord = g.map((e) => e.note).sort((a, b) => a - b), t = Math.min(...g.map((e) => e.t));
          const x = ev(t, "chiparp", chord[0], Math.max(...g.map((e) => e.dur)), g.reduce((a, e) => a + e.vel, 0) / g.length, 0);
          x.opt = { chord, beat }; out.push(x);
        }
        return { evs: out, stutter };
      }
      if (f === "vapor") {                           // each song its own mall: the chords, the tune's voice, the bass
        const keys = this.pickFor("vaporkeys", ["besselkeys", "besselkeys", "choir", "strings"]), tune = this.pickFor("vaportune", ["reed", "reed", "panflute"]);
        const near = (from, to, most) => (from !== undefined && from !== to && Math.abs(from - to) <= most ? from : undefined);   // slides only between near notes
        const low = this.pickFor("vaporbass", ["bass", "fretless"]), out = [], NOT = new Set(["kick", "snare", "rim", "hat", "shaker", "heart", "crumple", "bubble", "chirptom", "clockwork", "bounce"]);
        for (const e of evs) {
          if (NOT.has(e.inst)) { out.push({ ...e, vel: e.vel * 0.75 }); continue; }
          const x = { ...e, note: e.note - 3 };
          if (x.opt && x.opt.chord) x.opt = { ...x.opt, chord: x.opt.chord.map((m) => m - 3) };
          if (CHORDS.has(x.inst) && x.inst !== "chebyshev") x.inst = keys;
          else if (x.inst === "lead" || x.inst === "eguitar") { x.inst = tune; if (tune === "panflute") { x.opt = { ...(x.opt || {}), from: near(this.slideFrom.tune, x.note, 2) }; this.slideFrom.tune = x.note; } }
          else if (x.inst === "bass" && low === "fretless") { x.inst = low; x.opt = { ...(x.opt || {}), from: near(this.slideFrom.bass, x.note, 4) }; this.slideFrom.bass = x.note; }
          out.push(x);
        }
        return { evs: out, stutter: stutter || (full && i % 8 === 3) };   // chopped: a half-bar caught and repeated
      }
      if (f === "dark") {                            // the wavefolder or the chorused pick bass; the pads or the string machine
        const low = this.pickFor("darkbass", ["folder", "folder", "pickbass"]), wash = this.pickFor("darkpad", ["pad", "strings"]);
        return { evs: evs.map((e) => (e.inst === "bass" || e.inst === "folder" ? { ...e, inst: low } : e.inst === "pad" ? { ...e, inst: wash } : e)), stutter };
      }
      if (f === "dub") return { evs: this.dubstep(evs, s, i, full, beat), stutter };
      if (f === "dnb") return { evs: this.dnb(evs, s, i, beat), stutter };
      if (f === "city") return { evs: this.citypop(evs, s, i, beat), stutter };
      if (f === "otherwave") return { evs: this.otherwave(evs, s, i, beat), stutter };
      if (SMOOTH[f]) return { evs: this[SMOOTH[f]](evs, s, i, beat), stutter: stutter && this.twist > 0.6 };   // (smooth: no stutters unless the dial says wild)
      return { evs, stutter };
    }

    /* A choice a flavour makes once a song (its voices), from the song's own randomness: songs of one flavour differ */
    pickFor(key, choices) {
      const song = this.song;
      if (!song.picks) song.picks = { g: new D.Noise((Number(this.seed) ^ (this.songsDone * 104729 + 0x7a9e5)) >>> 0) };
      if (!(key in song.picks)) song.picks[key] = choices[Math.floor(song.picks.g.random() * choices.length)];
      if (!this.slideFrom) this.slideFrom = {};
      return song.picks[key];
    }

    /* Dubstep's bar: half-time drums (the kick on the one, a huge snare on the three, skittering hats) and, in the drop
       (grooves, lifts, builds), the bass as the riff: the wobble, its filter swept at a rate that changes beat by beat
       (8ths, 16ths, triplets), traded with the growl; outside the drop, a pure sub. The song's riff (its patterns of
       rates) comes from its own randomness. */
    dubstep(evs, s, i, full, beat) {
      const song = this.song;
      if (!song.dub) {
        const g = new D.Noise((Number(this.seed) ^ (this.songsDone * 7919 + 0x5ca1ab1e)) >>> 0);
        const RIFFS = [[2, 2, 2, 2], [2, 2, 4, 4], [1, 2, 3, 6], [4, 4, 2, 2], [3, 3, 6, 6], [2, 4, 2, 6], [1, 1, 4, 8], [6, 3, 6, 4]];
        const riff = Array.from({ length: 4 }, () => RIFFS[Math.floor(g.random() * RIFFS.length)]);
        const main = ["wobble", "wobble", "reese", "talker"][Math.floor(g.random() * 4)];   // the drop's bass, and the one it trades with
        const trades = ["growl", "growl", "talker", "wobble", "reese"].filter((k) => k !== main), trade = trades[Math.floor(g.random() * trades.length)];
        song.dub = { riff, growlEvery: [2, 4, 4][Math.floor(g.random() * 3)], g, main, trade, screech: g.random() < 0.5, laser: g.random() < 0.5 };
      }
      const D2 = song.dub, DROP = new Set(["kick", "snare", "rim", "hat", "shaker", "bass", "folder", "heart", "crumple", "bubble", "chirptom"]);
      const bassNotes = evs.filter((e) => e.inst === "bass" || e.inst === "folder").map((e) => e.note);
      const root = bassNotes.length ? Math.min(...bassNotes) : 40;
      const drop = full, CLEAR = new Set(["pad", "harp", "euclidpluck", "arp", "besselkeys", "eguitar", "computer", "chebyshev", "glass"]);
      // in the drop the bass and drums have the room: the chords leave but for one stab on the downbeat, the tune sits back
      const out = evs.filter((e) => !DROP.has(e.inst) && !(drop && (CLEAR.has(e.inst) || (e.inst === "poly" && e.t > 0.01))))
        .map((e) => (drop && (e.inst === "poly" || e.inst === "lead" || e.inst === "phaselead") ? { ...e, vel: e.vel * (e.inst === "poly" ? 0.55 : 0.7) } : e));
      const at = (b) => b * beat;
      if (drop) {
        const fromQuiet = !this.prev || !["groove", "lift"].includes(this.prev.kind);
        if (i === 0 && s.kind !== "build" && (s.kind === "lift" || fromQuiet)) out.push(ev(0, "impact", 36, 2.5, 1.0, 0));   // the drop lands
        out.push(ev(0, "kick", 36, 0.3, 0.8, 0), ev(0, "dubkick", 36, 0.6, 1.0, 0));
        if (i % 2 === 1) out.push(ev(at(1.75), "dubkick", 36, 0.4, 0.75, 0));
        else if (D2.g.random() < 0.5) out.push(ev(at(3.5), "dubkick", 36, 0.4, 0.6, 0));
        out.push(ev(at(2), "snare", 60, 0.3, 0.8, 0), ev(at(2), "dubsnare", 60, 0.4, 1.0, 0));
        for (let q = 0; q < 8; q++) out.push(ev(at(q / 2), "hat", 60, 0.1, q % 2 ? 0.5 : 0.35, 0));
        if (i % 4 === 3) for (let q = 0; q < 6; q++) out.push(ev(at(3 + q / 6), "hat", 60, 0.05, 0.25 + 0.05 * q, 0));   // a triplet roll
        const growlBar = (i + 1) % D2.growlEvery === 0;
        const x = ev(0, growlBar ? D2.trade : D2.main, root, 4 * beat * 0.98, 0.95, 0);
        x.opt = { beat, rates: D2.riff[i % 4] }; out.push(x);
        if (D2.screech && i % 4 === 1) out.push(ev(at(3.5), "screech", root + 36, beat * 0.45, 0.85, 0.3));   // a scream answering the riff
        if (D2.laser && i % 2 === 1) out.push(ev(at(D2.g.random() < 0.5 ? 1.5 : 3.75), "laser", root + 24, 0.4, 0.8, 0));
      } else {
        out.push(ev(at(2), "snare", 60, 0.3, s.kind === "intro" ? 0.4 : 0.6, 0));
        for (let q = 0; q < 4; q++) out.push(ev(at(q), "hat", 60, 0.1, 0.25, 0));
        if (this.energy > 0.08) out.push(ev(0, "dubsub", root, 4 * beat * 0.95, 0.7, 0));
      }
      return out;
    }

    /* Liquid drum & bass. The composer's bar is two of the drummer's (it runs at half the tempo): in the grooves and
       lifts a breakbeat at double time (two-step, a rolling one, or the amen's shuffle, the song's own), 8th hats
       with an accent that rolls, ghost snares, a fill every fourth bar; under it a sub bass (or, in some songs, a
       soft reese) rolling on the root with the kicks. The chords go to the Rhodes or the felt piano, the pads to
       strings or a choir. Elsewhere: no beat but hats and the sub holding the root, the chords and the tune. */
    dnb(evs, s, i, beat) {
      const song = this.song;
      if (!song.dnbp) {
        const g = new D.Noise((Number(this.seed) ^ (this.songsDone * 6151 + 0x1d4b)) >>> 0), pick = (xs) => xs[Math.floor(g.random() * xs.length)];
        // in the drummer's beats (0-4, two of them to a composer's bar): kicks, snares, ghost snares
        const BREAKS = {
          twostep: { kick: [0, 2.5], snare: [1, 3], ghost: [1.75, 3.25] },
          rolling: { kick: [0, 0.75, 2.5], snare: [1, 3], ghost: [2.25, 3.75] },
          amen: { kick: [0, 0.5, 2.25, 2.5], snare: [1, 1.75, 3, 3.75], ghost: [1.25, 3.5] },
        };
        song.dnbp = { brk: BREAKS[pick(["twostep", "twostep", "rolling", "amen"])], g, low: pick(["dubsub", "dubsub", "reese"]),
          keys: pick(["besselkeys", "besselkeys", "felt"]), wash: pick(["strings", "choir", "pad"]) };
      }
      const P = song.dnbp, groove = s.kind === "groove" || s.kind === "lift", half = beat / 2;   // a drummer's beat
      const DRUMS = new Set(["kick", "snare", "rim", "hat", "shaker", "heart", "crumple", "bubble", "chirptom", "clockwork", "bounce"]);
      const CH = new Set(["poly", "organ", "guitar", "besselkeys", "felt", "rhodes"]);
      const bassNotes = evs.filter((e) => e.inst === "bass" || e.inst === "folder").map((e) => e.note);
      const root = bassNotes.length ? Math.min(...bassNotes) : 40, low = root >= 40 ? root - 12 : root;
      const out = [];
      for (const e of evs) {
        if (e.inst === "bass" || e.inst === "folder") continue;
        if (DRUMS.has(e.inst)) { if (s.kind === "build" && e.inst === "snare") out.push(e); continue; }   // (the build keeps its roll)
        out.push(CH.has(e.inst) ? { ...e, inst: P.keys } : e.inst === "pad" ? { ...e, inst: P.wash } : e);
      }
      const at = (b) => b * half;
      if (groove) {
        for (const h of [0, 4]) {                     // the drummer's two bars in this one
          const fill = h === 4 && i % 2 === 1 && (i + 1) % (s.kind === "lift" ? 4 : 8) === 0;
          for (const k of P.brk.kick) out.push(ev(at(h + k), "kick", 36, 0.25, k ? 0.8 : 0.95, 0));
          for (const k of P.brk.snare) if (!(fill && k >= 3)) out.push(ev(at(h + k), "snare", 60, 0.2, Number.isInteger(k) ? 0.95 : 0.6, 0), ...(Number.isInteger(k) ? [ev(at(h + k), "rim", 60, 0.1, 0.5, 0)] : []));
          for (const k of P.brk.ghost) out.push(ev(at(h + k), "snare", 60, 0.1, 0.22 + 0.08 * P.g.random(), 0));
          for (let q = 0; q < 8; q++) out.push(ev(at(h + q / 2), "hat", 60, 0.05, q % 2 ? 0.45 : 0.28 + 0.12 * ((q + i) % 3 === 0), 0.15));
          if (fill) for (let q = 0; q < 8; q++) out.push(ev(at(h + 3 + q / 8), "snare", 60, 0.08, 0.35 + 0.07 * q, 0));
          if (h === 0 && i % 4 === 0) out.push(ev(0, "shaker", 60, 0.1, 0.3, 0));
          // the sub: on the root with the first kick, again with the second (an octave up now and then: it rolls)
          const x = ev(at(h), P.low, low, at(2.3), 0.9, 0), y = ev(at(h + 2.5), P.low, low + (P.g.random() < 0.25 ? 12 : 0), at(1.4), 0.8, 0);
          if (P.low === "reese") { x.opt = { beat, rates: [1, 1, 1, 1] }; y.opt = x.opt; }
          out.push(x, y);
        }
      } else if (s.kind !== "intro" || i > 0) {
        for (let q = 0; q < 8; q++) out.push(ev(at(q), "hat", 60, 0.05, q % 2 ? 0.3 : 0.18, 0.15));
        if (this.energy > 0.08) out.push(ev(0, "dubsub", low, 4 * beat * 0.95, 0.65, 0));
      }
      return out;
    }

    /* City pop: the band's chords on the DX7 (Bessel keys), the bass slapped (thumb on the root, the octave popped,
       ghost notes between: a riff the song keeps), disco-funk drums (four on the floor, or the backbeat's funk
       kick; 16th hats, an open one on the offbeat; the snare doubled with a crack), brass stabs answering the chords
       on the offbeats, and the song's own tune on a synth lead, the electric guitar or (some songs) a tenor sax. */
    citypop(evs, s, i, beat) {
      const song = this.song;
      if (!song.city) {
        const g = new D.Noise((Number(this.seed) ^ (this.songsDone * 3571 + 0xc17)) >>> 0), pick = (xs) => xs[Math.floor(g.random() * xs.length)];
        // the slap riff in 16ths of the bar: [step, interval, pop?]: thumb on the root, the octave popped, a ghost between
        const RIFFS = [
          [[0, 0], [3, 0], [6, 12, 1], [8, 0], [10, 7], [14, 12, 1]],
          [[0, 0], [2, 0], [4, 12, 1], [7, 0], [8, 0], [10, 12, 1], [12, 10], [14, 12, 1]],
          [[0, 0], [3, 12, 1], [6, 0], [8, 7], [11, 12, 1], [13, 5], [14, 7]],
          [[0, 0], [4, 12, 1], [6, 0], [7, 0], [10, 12, 1], [12, 3], [13, 4]],
        ];
        const STABS = [[1.5, 3.5], [0.5, 1.5, 3], [1.75, 3.5], [2.5, 3.75]];
        song.city = { riff: pick(RIFFS), stabs: pick(STABS), four: g.random() < 0.55, g, brass: g.random() < 0.8, sax: g.random() < 0.4 };
      }
      const C = song.city, groove = s.kind === "groove" || s.kind === "lift", at = (b) => b * beat;
      const DRUMS = new Set(["kick", "snare", "rim", "hat", "shaker", "heart", "crumple", "bubble", "chirptom", "clockwork", "bounce"]);
      const CH = new Set(["felt", "rhodes", "poly", "organ", "guitar", "chebyshev"]);
      const bassNotes = evs.filter((e) => e.inst === "bass" || e.inst === "folder").map((e) => e.note);
      const root = bassNotes.length ? Math.min(...bassNotes) : 40, low = root >= 46 ? root - 12 : root;
      const chordNotes = evs.filter((e) => CH.has(e.inst) || e.inst === "besselkeys").map((e) => e.note);
      const out = [];
      const isTune = (e) => e.inst === s.leadInst && Math.abs(e.pan - 0.12) < 1e-9;   // (the composer puts the tune at 0.12)
      for (const e of evs) {
        if (e.inst === "bass" || e.inst === "folder") continue;
        if (groove && DRUMS.has(e.inst)) continue;
        out.push(CH.has(e.inst) ? { ...e, inst: "besselkeys" } : C.sax && isTune(e) ? { ...e, inst: "jazzsax" } : e);   // (some songs: a tenor sax takes the tune)
      }
      if (this.energy > 0.08 && (groove || s.kind !== "intro")) {
        const riff = groove ? C.riff : C.riff.filter(([q]) => q % 8 === 0);   // outside the groove: just the downbeats
        for (const [q, iv, pop] of riff) {
          const x = ev(at(q / 4), "slapbass", low + iv, at(pop ? 0.2 : 0.35), pop ? 0.85 : q % 4 ? 0.7 : 0.95, 0); x.opt = { pop: !!pop }; out.push(x);
        }
      }
      if (groove) {
        for (let b = 0; b < 4; b++) {
          if (C.four || b === 0 || b === 2) out.push(ev(at(b), "kick", 36, 0.25, b % 2 ? 0.8 : 0.9, 0));
          if (b === 1 || b === 3) out.push(ev(at(b), "snare", 60, 0.2, 0.8, 0), ev(at(b), "rim", 60, 0.1, 0.55, 0));
        }
        if (!C.four) out.push(ev(at(2.5), "kick", 36, 0.2, 0.7, 0));
        for (let q = 0; q < 16; q++) out.push(ev(at(q / 4), "hat", 60, q % 4 === 2 ? 0.22 : 0.05, q % 4 === 2 ? 0.5 : q % 2 ? 0.2 : 0.32, 0.2));
        if (C.brass && chordNotes.length) {
          const top = [...new Set(chordNotes)].sort((a, b) => a - b).slice(-3).map((n) => (n < 64 ? n + 12 : n));
          for (const t of C.stabs) { const x = ev(at(t), "brass", top[0], at(0.3), 0.8, 0); x.opt = { chord: top }; out.push(x); }
        }
      }
      return out;
    }

    /* Otherwave: the drums and the bass guitar go; the pulse and the low end are rebuilt from the strange instruments.
       - The low end is a throat singer (weird.js `throat`): a drone on the root, and over it a melody of the drone's own
         harmonics, 6 to 13 (the 7th, 11th and 13th are pitches no piano has). The song's four-step motif is worked as a
         twelve-tone composer would, a form a bar: as written, backwards (retrograde), upside down (inversion: harmonic
         h becomes 19 - h, so 6 and 13 trade places), and upside down backwards; under the tune it sinks to the low harmonics.
       - The pulse has no backbeat. Struck things (`xeno`: a membrane, a bar, a bowl, a plate, of the song's material):
         the low drum on a Fibonacci rhythm (long and short gaps in the Fibonacci word's order: it never repeats, and never
         wanders), two Euclidean cycles whose lengths don't divide the bar (5, 7, 9, 11 or 13 steps: polymeter, so they
         slide against the bar and each other and only meet again much later), and a plate figure played twice, the
         copy slipping a quarter step a bar further behind (Reich's phasing), until they line up again. A bowl, the gong,
         marks the big arrivals.
       - The tune goes to a theremin, a Lissajous lead, the phase-distortion lead or the golden bell; the chords to
         Chebyshev chords or the Bessel keys; the pads to the choir. Each song draws its own from its randomness. */
    otherwave(evs, s, i, beat) {
      const song = this.song;
      if (!song.otherwavep) {
        const g = new D.Noise((Number(this.seed) ^ (this.songsDone * 4271 + 0xa11e)) >>> 0), pick = (xs) => xs[Math.floor(g.random() * xs.length)];
        const cyc = pick([[5, 2], [7, 3], [9, 4], [11, 4], [13, 5]]), cyc2 = pick([[7, 2], [9, 5], [11, 5], [13, 4], [5, 3]].filter((c) => c[0] !== cyc[0]));
        // the Fibonacci word (a -> ab, b -> a): its letters as gaps of 3 and 2 16ths (or 5 and 3, slower)
        let w = "a"; while (w.length < 4000) w = w.replace(/[ab]/g, (c) => (c === "a" ? "ab" : "a"));
        const [la, lb] = pick([[3, 2], [3, 2], [5, 3]]), fib = []; let at = 0;
        for (const c of w) { fib.push([at, c === "a"]); at += c === "a" ? la : lb; }
        // the motif is steps in the throat's ladder of chord-true harmonics (see below), so every form of it stays sweet
        song.otherwavep = { g, mat: 0.9 + 0.2 * g.random(), cyc, cyc2, fib, fi: 0, step: 0, bars: 0,
          plate: Array.from({ length: 12 }, () => g.random() < 0.5), motif: Array.from({ length: 4 }, () => Math.floor(g.random() * 5)),
          when: pick([[0, 1, 2, 3], [0, 1.5, 2, 3], [0, 0.75, 2, 2.5], [0, 2, 2.5, 3.5]]), drum: pick([38, 40, 43, 45]),
          lead: pick(["theremin", "theremin", "lissajous", "phaselead", "bell"]), keys: pick(["chebyshev", "besselkeys", "besselkeys"]) };
      }
      const P = song.otherwavep, full = s.kind === "groove" || s.kind === "lift", build = s.kind === "build";
      /* All of it grows from the tune (the owner: "turn the integration up to a million"). The plate figure is the tune's
         opening bar (its rhythm in the 12 steps, its notes up high), so the phasing is the tune against itself; the throat
         harmonises the tune in its own harmonics, moving against it; the low drum plays the tune's rhythm, accented in the
         Fibonacci word's order (its own when the tune rests); the Euclid cycles keep their polymeter but sing the tune's
         last note's chord tone; the keys answer in the tune's rests, the choir swells under its long notes, the gong
         marks its phrases. */
      if (!P.seeded && song.phrases && song.phrases.A && song.phrases.A[0].length) {
        const first = song.phrases.A[0], plate = Array(12).fill(false);
        for (const [b] of first) plate[Math.round(b * 4) % 12] = true;
        if (plate.filter(Boolean).length >= 2) { P.plate = plate; P.plateNotes = first.map(([, , n]) => n); }
        P.seeded = true;
      }
      const GONE = new Set(["kick", "snare", "rim", "hat", "shaker", "bass", "folder", "heart", "crumple", "dubkick", "dubsnare"]);
      const CH = new Set(["felt", "rhodes", "poly", "organ", "guitar"]), TUNE = new Set(["lead", "eguitar", "felt", "rhodes", "guitar", "organ"]);
      if (!this.slideFrom) this.slideFrom = {};
      const bassNotes = evs.filter((e) => e.inst === "bass" || e.inst === "folder").map((e) => e.note);
      const chordNotes = [...new Set(evs.filter((e) => CH.has(e.inst) || e.inst === "pad").map((e) => e.note))].sort((a, b) => a - b);
      const root = bassNotes.length ? Math.min(...bassNotes) : chordNotes.length ? chordNotes[0] - 12 : 40;
      const drone = 31 + mod(root - 31, 12);                 // 49-93 Hz: low, but its harmonics are what you hear
      const isTune = (e) => e.inst === s.leadInst && Math.abs(e.pan - 0.12) < 1e-9;   // (the composer puts the tune at 0.12)
      const tune = evs.some(isTune), tuneEvs = evs.filter(isTune).sort((a, b) => a.t - b.t);
      const tq = tuneEvs.map((e) => ({ q: Math.round((e.t / beat) * 4), n: e.note, d: e.dur / beat }));
      const onAt = new Set(tq.map((x) => x.q)), sounding = (q) => tq.some((x) => q >= x.q && q < x.q + x.d * 4);
      if (tq.length) P.lastTune = tq[tq.length - 1].n;
      const longNote = tq.some((x) => x.d >= 1.5);
      const out = [];
      for (const e of evs) {
        if (GONE.has(e.inst)) { if (build && e.inst === "snare") out.push({ ...e, inst: "xeno", note: 84, vel: e.vel * 0.9, opt: { kind: "tick", mat: P.mat, pan: 0, seed: Math.trunc(P.g.random() * 1e6) } }); continue; }
        if (isTune(e) && TUNE.has(e.inst)) {
          const x = { ...e, inst: P.lead, note: P.lead === "bell" ? e.note + 12 : e.note };
          if (P.lead === "theremin" || P.lead === "lissajous") { x.opt = { ...(e.opt || {}), from: this.slideFrom.tune }; this.slideFrom.tune = e.note; }
          out.push(x); continue;
        }
        if (CH.has(e.inst)) { const q = Math.round((e.t / beat) * 4); out.push({ ...e, inst: P.keys, vel: e.vel * (tq.length ? (sounding(q) ? 0.7 : 1.15) : 1) }); continue; }   // the keys answer in the tune's rests
        if (e.inst === "pad") { out.push({ ...e, inst: "choir", vel: e.vel * (longNote ? 1.2 : 1) }); continue; }                                            // the choir swells under its long notes
        if (e.inst === "arp") { out.push({ ...e, inst: "harp", vel: e.vel * 1.6 }); continue; }   // the arpeggio on the Julia harp
        out.push(e);
      }
      const at = (b) => b * beat;
      const put = (t, inst, note, dur, vel, opt) => { const x = ev(t, inst, note, dur, vel, 0); x.opt = { seed: Math.trunc(P.g.random() * 1e6), ...opt }; out.push(x); };
      // the throat singer: the motif, worked a different way each bar of four, on a ladder of harmonics that belong to
      // the chord (the 5th, octave, 9th, its third: the major 10th only over a major chord, never the 7th, 11th or 13th)
      const minor = chordNotes.some((n) => mod(n - root, 12) === 3);
      const LAD = minor ? [6, 8, 9, 12, 16] : [6, 8, 9, 10, 12], form = i % 4, inv = (x) => 4 - x, m = P.motif;
      let path = [m, m.slice().reverse(), m.map(inv), m.map(inv).reverse()][form].map((x, k) => [P.when[k], LAD[x]]);
      if (tune && tq.length) {                                 // with the tune: a second voice in its own harmonics, a third or sixth from it, moving against it
        const pitch = (h) => drone + 12 * Math.log2(h), good = (h, n) => [3, 4, 8, 9].includes(mod(Math.round(n - pitch(h)), 12));
        let prev = P.throatH || LAD[2], prevN = null;
        path = tq.slice(0, 8).map(({ q, n }) => {
          const ok = LAD.filter((h) => good(h, n)), cands = ok.length ? ok : LAD;
          const want = prevN === null ? 0 : -Math.sign(n - prevN);            // contrary motion
          const h = cands.reduce((a, c) => { const sc = (x) => Math.abs(LAD.indexOf(x) - LAD.indexOf(prev)) - (want && Math.sign(LAD.indexOf(x) - LAD.indexOf(prev)) === want ? 1.5 : 0); return sc(c) < sc(a) ? c : a; }, cands[0]);
          prev = h; prevN = n; return [q / 4, h];
        });
        P.throatH = prev;
      }
      if (!full) path = [[0, tune ? 3 : 8], [2, tune ? 4 : form % 2 ? 6 : 12]];          // outside the grooves: it breathes slowly
      if (this.energy > 0.08 && !(s.kind === "intro" && i < 1)) put(0, "throat", drone, at(4) * 0.98, full ? 0.95 : 0.75, { beat, path });
      const steps = 16, base = P.step;
      P.step += steps; P.bars += 1;
      if (this.energy <= 0.12) return out;
      const tones = chordNotes.length ? chordNotes : [root + 12, root + 16, root + 19];
      // the low drum on the Fibonacci rhythm
      if ((full || build) && tq.length) {                     // the tune's rhythm, accented in the Fibonacci word's order
        while (P.fi < P.fib.length && P.fib[P.fi][0] < base) P.fi++;
        tq.forEach(({ q }, j) => { const isA = P.fib[(P.fi + j) % P.fib.length][1]; put(at(q / 4), "xeno", P.drum, 0.5, isA ? 0.9 : 0.6, { kind: "drum", mat: P.mat, pan: isA ? 0 : 0.25 }); });
      } else if (full || build || s.kind === "breakdown" && i % 2 === 1) {
        while (P.fi < P.fib.length && P.fib[P.fi][0] < base) P.fi++;
        for (let j = P.fi; j < P.fib.length && P.fib[j][0] < base + steps; j++) {
          const [pos, isA] = P.fib[j];
          if (!full && !isA) continue;
          put(at((pos - base) / 4), "xeno", P.drum, 0.5, isA ? 0.9 : 0.6, { kind: "drum", mat: P.mat, pan: isA ? 0 : 0.25 });
        }
      }
      if (full) {
        // two Euclidean cycles against the bar (polymeter), on the bar, walking the chord
        for (const [[len, k], oct, pan, kind] of [[P.cyc, 12, -0.45, "bar"], [P.cyc2, 24, 0.45, "bar"]]) {
          const pat = D.weird.euclid(k, len);
          for (let q = 0; q < steps; q++) {
            const g2 = base + q;
            if (!pat[g2 % len]) continue;
            const near = P.lastTune != null ? tones.reduce((a, c) => (Math.abs(mod(c - P.lastTune + 6, 12) - 6) < Math.abs(mod(a - P.lastTune + 6, 12) - 6) ? c : a), tones[0]) : null;
            const note = (near != null && (g2 % len) % 2 === 0 ? near : tones[Math.floor(g2 / len) % tones.length]) + oct;   // walking the chord, leaning on the tune's own tone
            const lean = tq.length ? (onAt.has(q) ? 1.3 : 0.8) : 1;
            put(at(q / 4), "xeno", note, 0.4, (g2 % len === 0 ? 0.8 : 0.55) * (s.kind === "lift" ? 1 : 0.85) * lean, { kind, mat: P.mat, pan });
          }
        }
        // the plate figure (12 steps: it runs against the bar's 16 too) and its phasing copy, a quarter step further
        // behind each bar; after 48 bars they're back in step
        const lag = (P.bars * 0.25) % 12, whole = Math.floor(lag), frac = lag - whole;
        for (let q = 0; q < steps; q++) {
          const hi = (n) => { while (n < 84) n += 12; while (n > 96) n -= 12; return n; };
          const snap = (n) => { const pcs = tones.map((t) => mod(t, 12)); let best = n; for (let d = 0; d <= 6; d++) { if (pcs.includes(mod(n - d, 12))) { best = n - d; break; } if (pcs.includes(mod(n + d, 12))) { best = n + d; break; } } return best; };   // (on this bar's chord: sweet)
          const top = (k) => P.plateNotes ? hi(snap(P.plateNotes[P.plate.slice(0, k + 1).filter(Boolean).length % P.plateNotes.length])) : tones[k % tones.length] + 36 + 12 * (tones[k % tones.length] + 36 < 84);   // the tune's notes (or the chord's), up high
          if (P.plate[mod(base + q, 12)]) put(at(q / 4), "xeno", top(mod(base + q, 12)), 0.1, 0.42, { kind: "tick", mat: P.mat, pan: -0.25 });
          const k = mod(base + q - whole, 12);
          if (P.plate[k] && q + frac < steps) put(at((q + frac) / 4), "xeno", top(k), 0.1, 0.34, { kind: "tick", mat: P.mat, pan: 0.35 });
        }
      }
      if ((full && i === 0) || (s.kind === "lift" && i % 4 === 0 && i > 0 && tq.length)) put(0, "xeno", drone + 24, 4, 0.9, { kind: "bowl", mat: P.mat, pan: 0 });   // the gong
      return out;
    }

    /* What the smooth flavours read from the composer's bar: the root (the bass's lowest note), the chord (the band's
       and the pads' notes), and which events are the tune (the composer puts the tune at pan 0.12). */
    barBits(evs, s) {
      if (!this.slideFrom) this.slideFrom = {};
      const CH = new Set(["felt", "rhodes", "poly", "organ", "guitar", "besselkeys", "chebyshev"]);
      const bassNotes = evs.filter((e) => e.inst === "bass" || e.inst === "folder").map((e) => e.note);
      const isTune = (e) => e.inst === s.leadInst && Math.abs(e.pan - 0.12) < 1e-9;
      const chord = [...new Set(evs.filter((e) => (CH.has(e.inst) || e.inst === "pad") && !isTune(e)).map((e) => e.note))].sort((a, b) => a - b);
      const root = bassNotes.length ? Math.min(...bassNotes) : chord.length ? chord[0] - 12 : 40;
      const pcs = [...new Set([0, ...chord.map((n) => mod(n - root, 12))])].sort((a, b) => a - b);   // the chord's notes above its root
      return { CH, root, chord: chord.length ? chord : [root + 24, root + 28, root + 31], pcs, isTune };
    }
    smoothPut(out, g) { return (t, inst, note, dur, vel, opt = {}) => { const x = ev(Math.max(0, t), inst, note, dur, vel, opt.pan ?? 0); x.opt = { seed: Math.trunc(g.random() * 1e6), ...opt }; out.push(x); }; }

    /* Kosmische (the 70s German space music: Tangerine Dream's Berlin school). One sequence of 16ths, the song's own,
       turning on the chord's notes in the bass register; its filter opens and closes over minutes (a slow cosine, a
       cycle of 24-48 bars), lower in breakdowns, open in the lifts, opening through a build; a dotted echo of it in
       the full sections. The chords held on the string machine (or the choir), the arpeggio on a high sequence, the
       tune on a synth lead, a flute or the theremin; in some songs a soft kick on the beat, a heartbeat. No other kit. */
    kosmische(evs, s, i, beat) {
      const song = this.song;
      if (!song.kosmo) {
        const g = new D.Noise((Number(this.seed) ^ (this.songsDone * 2741 + 0xb0b)) >>> 0), pick = (xs) => xs[Math.floor(g.random() * xs.length)];
        const PATS = [                               // [chord note, octave, accent?]: 16-step and polymetric (10, 12, 14) Berlin cycles
          [[0, 0, 1], [0, 12], [2, 0], [0, 12], [1, 0, 1], [0, 12], [2, 0], [3, 0], [0, 0, 1], [0, 12], [2, 0], [0, 12], [1, 0], [0, 12, 1], [3, 0], [2, 0]],
          [[0, 0, 1], [1, 0], [2, 0], [1, 0], [0, 12, 1], [1, 0], [2, 0], [3, 0], [0, 0, 1], [1, 0], [2, 0], [1, 0], [0, 12], [2, 0, 1], [3, 0], [2, 12]],
          [[0, 0, 1], [0, 0], [2, 0], [0, 0], [0, 12, 1], [0, 0], [2, 0], [1, 0], [0, 0, 1], [0, 0], [2, 0], [0, 0], [3, 0], [0, 0], [2, 12, 1], [1, 0]],
          [[0, 0, 1], [2, 0], [1, 0], [3, 0], [2, 0, 1], [0, 12], [3, 0], [1, 0], [0, 0, 1], [2, 0], [1, 0], [3, 0], [2, 0], [1, 12, 1], [3, 0], [2, 12]],
          [[0, 0, 1], [2, 0], [0, 12], [1, 0], [3, 0, 1], [2, 0], [0, 12], [1, 0], [2, 0], [3, 12]],                         // 10-step polymetric cycle
          [[0, 0, 1], [0, 12], [1, 0], [2, 0, 1], [0, 12], [3, 0], [2, 0], [1, 0, 1], [0, 12], [2, 0], [3, 0], [1, 12]],     // 12-step polymetric cycle
          [[0, 0, 1], [1, 0], [0, 12], [2, 0], [3, 0, 1], [1, 0], [2, 12], [0, 0], [2, 0, 1], [1, 0], [3, 0], [0, 12], [2, 0], [1, 0]], // 14-step
        ];
        song.kosmo = { g, pat: pick(PATS), echo: pick([0.75, 0.75, 0.5]), kick: g.random() < 0.55, bars: 0, rate: pick([24, 32, 48]),
          lead: pick(["lead", "lead", "panflute", "theremin"]), pads: pick(["strings", "strings", "choir"]) };
      }
      const P = song.kosmo, { CH, root, pcs, isTune } = this.barBits(evs, s), at = (b) => b * beat, out = [], put = this.smoothPut(out, P.g);
      const full = s.kind === "groove" || s.kind === "lift";
      for (const e of evs) {
        if (e.inst === "bass" || e.inst === "folder" || KIT.has(e.inst) || BUSY.has(e.inst)) continue;
        if (isTune(e)) {
          const x = { ...e, inst: P.lead, vel: e.vel * 0.85 };
          if (P.lead !== "lead") { x.opt = { ...(e.opt || {}), from: this.slideFrom.kosmo }; this.slideFrom.kosmo = e.note; }
          out.push(x); continue;
        }
        if (CH.has(e.inst)) { if (e.t < beat * 0.5) out.push({ ...e, inst: P.pads, dur: 4 * beat * 0.98, vel: e.vel * 0.8 }); continue; }
        if (e.inst === "arp") { out.push({ ...e, inst: "seqhi", opt: { cut: 0.75, env: 0.4, pan: e.pan } }); continue; }
        if (e.inst === "pad") { out.push(P.pads === "strings" ? { ...e, inst: "choir", vel: e.vel * 0.8 } : e); continue; }
        out.push(e);
      }
      let c = 0.16 + 0.5 * (0.5 - 0.5 * Math.cos((2 * Math.PI * P.bars) / P.rate));
      if (s.kind === "intro") c *= 0.55 + 0.45 * (i + 1) / s.bars;
      else if (s.kind === "breakdown") c *= 0.65;
      else if (s.kind === "lift") c = Math.min(0.95, c + 0.2);
      else if (s.kind === "build") c = Math.min(0.95, c + 0.35 * (i + 1) / s.bars);
      const envDepth = 0.42 + 0.22 * (0.5 - 0.5 * Math.cos((2 * Math.PI * P.bars) / (P.rate * 0.65)));
      const base = 36 + mod(root - 36, 12);
      if (this.energy > 0.08 && !(s.kind === "intro" && i < 1)) {
        for (let q = 0; q < 16; q++) {
          const [k, oct, acc] = P.pat[(P.bars * 16 + q) % P.pat.length];
          const note = base + pcs[k % pcs.length] + oct, accent = acc ? 1 : (q % 4 === 0 ? 0.5 : 0);
          const v = accent >= 1 ? 0.94 : q % 4 === 0 ? 0.86 : 0.68;
          put(at(q / 4), "seq", note, beat * 0.22, v, { cut: c, env: envDepth, accent });
          if (full) put(at(q / 4 + P.echo), "seq", note, beat * 0.22, v * 0.3, { cut: c * 0.8, env: envDepth * 0.65, pan: q % 2 ? 0.6 : -0.6, accent: accent * 0.4 });
        }
      }
      if (P.kick && full) for (let b = 0; b < 4; b++) out.push(ev(at(b), "kick", 36, 0.25, b ? 0.42 : 0.5, 0));
      P.bars += 1;
      return out;
    }

    /* Dub techno (Basic Channel's Berlin, the 90s): a minor chord stabbed off the beat and thrown into a tape delay,
       each echo darker and further to one side, the chord's filter breathing over 16-32 bars; a soft four on the floor,
       offbeat hats, a rimshot echoing every other bar; a deep sub on the root; hiss (the engine). No tune. */
    dubtechno(evs, s, i, beat) {
      const song = this.song;
      if (!song.dubt) {
        const g = new D.Noise((Number(this.seed) ^ (this.songsDone * 1913 + 0xd0b)) >>> 0), pick = (xs) => xs[Math.floor(g.random() * xs.length)];
        song.dubt = { g, stabs: pick([[0.5, 2.5], [0.75, 2.5], [1.5, 3.5], [0.5, 1.75, 3], [0.75, 2.25], [1.5]]), delay: pick([0.75, 0.75, 0.5, 1.5]),
          fb: 0.5 + 0.15 * g.random(), rate: pick([16, 24, 32]), bars: 0, wash: pick(["pad", "choir", "strings"]), shaker: g.random() < 0.6, bell: g.random() < 0.4, rhodes: g.random() < 0.45,
          extra: pick(["ping", "bowl", "tick", "none"]), low: pick(["dubsub", "dubsub", "reese"]) };
      }
      const P = song.dubt, { CH, root, chord, isTune } = this.barBits(evs, s), at = (b) => b * beat, out = [], put = this.smoothPut(out, P.g);
      const full = s.kind === "groove" || s.kind === "lift";
      for (const e of evs) {
        if (KIT.has(e.inst)) { if (s.kind === "build" && e.inst === "snare") out.push(e); continue; }
        if (e.inst === "bass" || e.inst === "folder" || BUSY.has(e.inst) || CH.has(e.inst) || isTune(e) || e.inst === "arp" || (COUNTERS.has(e.inst) && !(P.bell && e.inst === "bell"))) continue;
        out.push(e.inst === "pad" ? { ...e, inst: P.wash, vel: e.vel * 0.6 } : e.inst === "ooh" ? { ...e, vel: e.vel * 0.6 } : e);   // (some songs keep the ensemble's bell: a counter-line in the fog)
      }
      const v = [...new Set(chord.map((n) => 55 + mod(n - 55, 12)))].sort((a, b) => a - b).slice(0, 4);
      let cut = 450 + 1700 * (0.5 - 0.5 * Math.cos((2 * Math.PI * P.bars) / P.rate));
      cut *= s.kind === "intro" ? 0.7 : s.kind === "breakdown" ? 0.8 : s.kind === "lift" ? 1.25 : 1;
      if (this.energy > 0.08) for (const t of P.stabs) {
        put(at(t), "dubchord", v[0], beat * 0.5, 0.85, { chord: v, cut });
        if (P.rhodes) v.forEach((n, j) => put(at(t) + 0.004 * j, "besselkeys", n, beat * 0.4, 0.4, { pan: (j - 1.5) * 0.3 }));   // some songs: the Rhodes under the stab
        for (let k = 1; k <= 5; k++) put(at(t + k * P.delay), "dubchord", v[0], beat * 0.5, 0.85 * Math.pow(P.fb, k), { chord: v, cut: cut * Math.pow(0.8, k), pan: k % 2 ? 0.6 : -0.6 });
      }
      if (full || (s.kind === "outro" && i < s.bars - 2)) {
        for (let b = 0; b < 4; b++) out.push(ev(at(b), "kick", 36, 0.3, 0.78, 0));
        for (let b = 0; b < 4; b++) out.push(ev(at(b + 0.5), "hat", 60, 0.15, 0.3, 0.15));
        if (P.shaker) for (let q = 1; q < 16; q += 2) out.push(ev(at(q / 4), "shaker", 60, 0.05, 0.12, -0.2));
        if (P.bars % 2 === 1) for (let k = 0; k < 4; k++) out.push(ev(at(3.75 + k * P.delay), "rim", 60, 0.1, 0.4 * Math.pow(0.55, k), k % 2 ? 0.5 : -0.5));
      } else if (s.kind === "intro" && i > 0) for (let b = 0; b < 4; b++) out.push(ev(at(b + 0.5), "hat", 60, 0.15, 0.22, 0.15));
      if (this.energy > 0.08 && !(s.kind === "intro" && i < 2)) {
        const low = 31 + mod(root - 31, 12);
        const sub = P.low === "reese" ? { beat, rates: [1, 1, 1, 1] } : {};
        put(0, P.low, low, at(1.9), 0.75, sub); put(at(2), P.low, low, at(1.9), 0.65, sub);
      }
      if (this.energy > 0.08 && s.kind !== "intro") {                // the song's own extra: a ping into the delay, a gong, ticks
        if (P.extra === "ping" && P.bars % 2 === 0) for (let k = 0; k < 5; k++) put(at(3.5 + k * P.delay), "seqhi", v[v.length - 1] + 12, beat * 0.2, 0.7 * Math.pow(P.fb, k), { cut: 0.6 - 0.08 * k, env: 0.3, pan: k % 2 ? 0.5 : -0.5 });
        else if (P.extra === "bowl" && i === 0) put(0, "xeno", 31 + mod(root - 31, 12) + 24, 4, 0.7, { kind: "bowl" });
        else if (P.extra === "tick" && (s.kind === "groove" || s.kind === "lift")) for (let q = 2; q < 16; q += 4) put(at(q / 4 + 0.25), "xeno", 88, 0.1, 0.28, { kind: "tick", pan: 0.3 });
      }
      P.bars += 1;
      return out;
    }

    /* Pulse (Steve Reich's minimalism): a 12-step figure on a marimba (the song's own rhythm and notes, on the chord),
       against the bar's 8 eighths, so it lines up only every three bars; a second marimba plays it too, a step further
       behind every 8 bars (phasing, as in Piano Phase, by steps). The piano pulses the chord in 8ths, swelling and
       ebbing over four bars (Music for 18 Musicians), low octaves under it, the choir holding the harmony; in the lifts
       a clap plays the figure's rhythm (Clapping Music). No kit and no tune: the patterns are the music. */
    pulse(evs, s, i, beat) {
      const song = this.song;
      if (!song.pulsep) {
        const g = new D.Noise((Number(this.seed) ^ (this.songsDone * 8017 + 0x9175)) >>> 0), pick = (xs) => xs[Math.floor(g.random() * xs.length)];
        const cell = pick([[1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0], [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1], [1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0]]);
        song.pulsep = { g, cell, idx: Array.from({ length: 12 }, () => Math.floor(g.random() * 4)), shift: 0, step: 0, bars: 0, piano: g.random() < 0.8 };
      }
      const P = song.pulsep, { CH, root, chord, isTune } = this.barBits(evs, s), at = (b) => b * beat, out = [], put = this.smoothPut(out, P.g);
      const full = s.kind === "groove" || s.kind === "lift";
      if (full && P.bars > 0 && P.bars % 8 === 0) P.shift = (P.shift + 1) % 12;
      for (const e of evs) {
        if (KIT.has(e.inst) || e.inst === "bass" || e.inst === "folder" || BUSY.has(e.inst) || CH.has(e.inst) || isTune(e) || e.inst === "arp" || COUNTERS.has(e.inst)) continue;
        out.push(e.inst === "pad" ? { ...e, inst: "choir", vel: e.vel * 0.7 } : e);
      }
      const tones = [...new Set(chord.map((n) => 64 + mod(n - 64, 12)))].sort((a, b) => a - b);
      const second = P.bars >= 8 || s.kind === "lift";
      if (this.energy > 0.08) for (let q = 0; q < 8; q++) {
        const g0 = P.step + q, a = mod(g0, 12), b = mod(g0 - P.shift, 12);
        if (P.cell[a]) put(at(q / 2), "marimba", tones[P.idx[a] % tones.length], 0.5, a === 0 ? 0.9 : 0.72, { pan: -0.45 });
        if (second && s.kind !== "intro" && P.cell[b]) put(at(q / 2), "marimba", tones[P.idx[b] % tones.length] + 12, 0.5, 0.55, { pan: 0.45 });
        if (s.kind === "lift" && P.cell[a]) put(at(q / 2), "xeno", 90, 0.1, 0.3, { kind: "tick", pan: 0.1 });
      }
      if (full && P.piano) {
        const v = chord.slice(-3);
        for (let q = 0; q < 8; q++) {
          const sw = 0.14 + 0.24 * Math.sin((Math.PI * ((P.bars % 4) * 8 + q)) / 32);
          v.forEach((n, j) => out.push(ev(at(q / 2) + 0.004 * j, "felt", n, beat * 0.45, sw, (j - 1) * 0.3)));
        }
      }
      if (this.energy > 0.08 && s.kind !== "intro") { const lo = 36 + mod(root - 36, 12); out.push(ev(0, "felt", lo, beat * 1.9, 0.5, 0), ev(at(2), "felt", lo + 12, beat * 1.9, 0.4, 0)); }
      P.step += 8; P.bars += 1;
      return out;
    }

    /* Balearic (Ibiza's sunsets, Café del Mar): the nylon guitar plays the chords (the song chooses picked or strummed),
       a flute or the guitar the tune a fretless bass sliding between the band's notes,
       strings or warm pads; and a soft Latin kit: the kick on one and three, a shaker in 16ths, the son clave (3-2) on
       the rim, congas (ghosted heels, an open tone and a slap). */
    balearic(evs, s, i, beat) {
      const song = this.song;
      if (!song.bale) {
        const g = new D.Noise((Number(this.seed) ^ (this.songsDone * 5003 + 0xba1e)) >>> 0), pick = (xs) => xs[Math.floor(g.random() * xs.length)];
        song.bale = { g, lead: pick(["panflute", "panflute", "guitar", "felt"]), wash: pick(["strings", "pad"]), clave: g.random() < 0.65, bars: 0 };
      }
      const P = song.bale, { isTune } = this.barBits(evs, s), at = (b) => b * beat, out = [], put = this.smoothPut(out, P.g);
      const near = (from, to) => (from !== undefined && from !== to && Math.abs(from - to) <= 4 ? from : undefined);
      const full = s.kind === "groove" || s.kind === "lift";
      for (const e of evs) {
        if (KIT.has(e.inst)) { if (s.kind === "build" && e.inst === "snare") out.push(e); continue; }
        if (BUSY.has(e.inst)) continue;
        if (e.inst === "bass" || e.inst === "folder") { out.push({ ...e, inst: "fretless", opt: { from: near(this.slideFrom.bale, e.note) } }); this.slideFrom.bale = e.note; continue; }
        if (isTune(e)) {
          const x = { ...e, inst: P.lead };
          if (P.lead === "panflute") { x.opt = { ...(e.opt || {}), from: near(this.slideFrom.flute, e.note) }; this.slideFrom.flute = e.note; }
          out.push(x); continue;
        }
        if (e.inst === "organ" || e.inst === "poly") { out.push({ ...e, inst: "strings" }); continue; }
        if (e.inst === "pad") { out.push({ ...e, inst: P.wash }); continue; }
        out.push(e);
      }
      if (full) {
        out.push(ev(0, "kick", 36, 0.25, 0.55, 0), ev(at(2), "kick", 36, 0.25, 0.5, 0));
        if (s.kind === "lift") out.push(ev(at(2.5), "kick", 36, 0.2, 0.32, 0));
        for (let q = 0; q < 16; q++) out.push(ev(at(q / 4), "shaker", 60, 0.05, [0.3, 0.12, 0.2, 0.12][q % 4], 0.25));
        if (P.clave) for (const b of P.bars % 2 === 0 ? [0, 1.5, 3] : [1, 2]) out.push(ev(at(b), "rim", 60, 0.1, 0.36, -0.3));
      }
      if (full || s.kind === "breakdown") {
        const soft = full ? 1 : 0.55;
        for (const [b, n, v] of [[1, 60, 0.22], [1.5, 60, 0.42], [2, 60, 0.2], [3, 55, 0.5], [3.5, 55, 0.6]]) put(at(b), "conga", n, 0.4, v * soft * (0.9 + 0.2 * P.g.random()), { pan: 0.35 });
      } else if (s.kind === "intro" && i > 0) for (let q = 0; q < 8; q++) out.push(ev(at(q / 2), "shaker", 60, 0.05, q % 2 ? 0.12 : 0.22, 0.25));
      P.bars += 1;
      return out;
    }

    /* Future garage (Burial's rainy London): a shuffled two-step at 132-140 (the band at half of it, as drum & bass
       does), its 16th hats swung, a big soft snare; chopped vocal stabs, a choir cut to slivers on the chord's notes
       off the beat; a sub (or a slow reese) under it; rain always, and crackle (the engine). The chords on the Rhodes
       or the felt piano, the pads a choir or strings, the tune on a bell, the felt piano or the Rhodes. */
    garage(evs, s, i, beat) {
      const song = this.song;
      if (!song.garagep) {
        const g = new D.Noise((Number(this.seed) ^ (this.songsDone * 3307 + 0x6a7a)) >>> 0), pick = (xs) => xs[Math.floor(g.random() * xs.length)];
        const BREAKS = [{ kick: [0, 2.5], snare: [1, 3] }, { kick: [0, 1.75, 2.5], snare: [1, 3] }, { kick: [0, 0.75, 2.5], snare: [1, 3] }];
        const CHOPS = [[[3, 0], [6, 1], [11, 2], [14, 0], [22, 1], [27, 2]], [[2, 1], [7, 0], [10, 2], [18, 1], [23, 0], [26, 2], [30, 1]], [[5, 2], [6, 2], [13, 0], [21, 1], [22, 1], [29, 0]]];
        song.garagep = { g, brk: pick(BREAKS), ghost: pick([[1.75], [2.25, 3.75], [0.75]]), low: pick(["dubsub", "dubsub", "reese"]), keys: pick(["besselkeys", "felt"]),
          wash: pick(["choir", "strings", "pad"]), lead: pick(["bell", "felt", "besselkeys"]), chops: pick(CHOPS) };
      }
      const P = song.garagep, { CH, root, chord, isTune } = this.barBits(evs, s), half = beat / 2, out = [], put = this.smoothPut(out, P.g);
      const at = (b) => b * half, sw = (q) => (q / 4 + (q % 2 ? 0.33 * 0.25 : 0)) * half;      // a drummer's beat; a swung 16th
      const groove = s.kind === "groove" || s.kind === "lift";
      for (const e of evs) {
        if (KIT.has(e.inst)) { if (s.kind === "build" && e.inst === "snare") out.push(e); continue; }
        if (e.inst === "bass" || e.inst === "folder" || BUSY.has(e.inst)) continue;
        if (isTune(e)) { out.push({ ...e, inst: P.lead, vel: e.vel * 0.8 }); continue; }
        if (CH.has(e.inst)) { out.push({ ...e, inst: P.keys, vel: e.vel * 0.8 }); continue; }
        out.push(e.inst === "pad" ? { ...e, inst: P.wash } : e);
      }
      const low = 31 + mod(root - 31, 12), tones = [...new Set(chord.map((n) => 67 + mod(n - 67, 12)))].sort((a, b) => a - b);
      if (groove) {
        for (const h of [0, 4]) {
          for (const k of P.brk.kick) out.push(ev(at(h + k), "kick", 36, 0.25, k ? 0.75 : 0.9, 0));
          for (const k of P.brk.snare) out.push(ev(at(h + k), "snare", 60, 0.25, 0.7, 0), ev(at(h + k), "rim", 60, 0.1, 0.35, 0));
          for (const k of P.ghost) out.push(ev(at(h + k), "snare", 60, 0.1, 0.16, 0));
          for (let q = 0; q < 16; q++) if (q % 4 !== 3 || P.g.random() < 0.5) out.push(ev(sw(q) + at(h), "hat", 60, 0.05, [0.32, 0.1, 0.22, 0.14][q % 4], 0.2));
          const x = ev(at(h), P.low, low, at(2.3), 0.85, 0), y = ev(at(h + 2.5), P.low, low, at(1.4), 0.75, 0);
          if (P.low === "reese") { x.opt = { beat, rates: [1, 1, 1, 1] }; y.opt = x.opt; }
          out.push(x, y);
        }
      } else if (s.kind !== "intro" || i > 0) {
        for (let q = 0; q < 8; q++) out.push(ev(at(q), "hat", 60, 0.05, q % 2 ? 0.2 : 0.12, 0.2));
        if (this.energy > 0.08) put(0, "dubsub", low, 4 * beat * 0.95, 0.6);
      }
      if (this.energy > 0.08 && s.kind !== "intro" && s.kind !== "outro") {
        P.chops.forEach(([q, k], j) => {
          if (!groove && j % 2) return;
          const x = ev(sw(q % 16) + at(q >= 16 ? 4 : 0), "vowels", tones[k % tones.length], Math.round((0.16 + 0.1 * P.g.random()) * 20) / 20, 0.5, j % 2 ? 0.3 : -0.3);
          x.opt = { singers: 2, soft: 0, vowel: j % 3 ? "ah" : "oh", seed: 7 + (k % 3) };   // (sliced from a choir: a few lengths, so each slice is sung once)
          out.push(x);
        });
      }
      return out;
    }

    /* Lift, now (the page's button): a build of two bars (a snare roll, a riser, the music closing down), then the lift
       drops on the downbeat, and the song carries on from there. Asked again during the build: a bar more of it. */
    startLift() {
      this.liftWanted = false;
      const s = this.section, song = this.song;
      if (s.kind === "build") { s.bars += 1; return; }
      const base = { family: s.family, mode: s.mode, prog: s.prog, comp: s.comp, leadsTo: null, ooh: false, shift: s.shift || 0, hats: true };
      const build = { ...base, kind: "build", bars: 2, leadInst: s.leadInst, drums: true, melody: false, tune: null, arp: s.arp };
      const lift = { ...base, kind: "lift", bars: 8, leadInst: song.leads[0], drums: true, melody: true, tune: "A", arp: s.arp || this.style > 0.45 };
      song.plan = [lift, ...song.plan.filter((x) => x.kind === "outro")];   // after the lift: home, by the outro
      this.prev = s; this.section = build; this.barInSection = 0;
    }

    newSection() {
      const r = this.r;
      if (this.drift) this.driftStep();
      this.prev = this.section;
      let song = this.song;
      if (song !== null && !this.skip && song.plan.length && (Math.abs(this.style - song.style) > 0.15
        || Math.abs(this.energy - song.energy) > 0.2 || this.mood !== song.mood || Math.abs(this.sheen - song.sheen) > 0.3 || Math.abs(this.twist - (song.twist ?? 0.5)) > 0.3)) {
        if (this.section.kind === "outro") song.plan = [];
        else { song.plan = song.plan.slice(-1); song.plan[0].leadsTo = null; }
      }
      if (song === null || !song.plan.length || this.skip) this.song = song = this.newSong();
      const sec = song.plan.shift();
      if (sec.leadsTo !== null) this.pendingTonic = sec.leadsTo;
      const m = this.moodset;
      if (m.showers !== null) {
        const [chance, lo, hi] = m.showers;
        this.rain = r.random() < chance ? r.uniform(lo, hi) : 0.0;
      } else if (this.rain > 0.05) {
        this.rain = r.random() < 0.55 ? 0.0 : Math.min(0.6, this.rain + r.uniform(-0.1, 0.1));
      } else if (r.random() < 0.15 * (1.2 - this.style)) {
        this.rain = r.uniform(0.25, 0.5);
      }
      if (this.flavour === "garage") this.rain = Math.max(this.rain, 0.3);   // future garage: it's always raining
      this.dust = Math.min(1.3, Math.max(0.3, this.dust + r.gauss(0, 0.25)));
      const air = {};
      for (const [k, v] of Object.entries(m.air)) air[k] = v * r.uniform(0.7, 1.15);
      this.air = air;
      this.sectionsDone += 1;
      this.pushed = false;
      return sec;
    }

    makeKit(feel, e) {
      const r = this.r;
      if (e === undefined || e === null) e = this.energy;
      let kit;
      const groove = (table) => { const ks = Object.keys(table); return r.choices(ks, ks.map((k) => table[k])); };
      if (feel === "lofi") {
        kit = { kick: r.choice(KICKS[e < 0.4 ? "soft" : groove({ lofi: 4, half: 1, broken: 1 })]), kick_vel: 0.85, late: 0.012 };
        kit.back = e < 0.4 && r.random() < 0.6 ? "rim" : "snare";
        kit.back_vel = 0.68;
        kit.hat = r.choice(e < 0.3 ? ["4", "off", "sparse"] : e > 0.75 ? ["16", "8+", "trip"] : ["8", "8", "off", "8+", "skip", "trip", "gallop"]);
        kit.hat_inst = "hat";
        kit.ghost = e > 0.45 ? r.choice([[], [3.75], [1.75], [2.25]]) : [];
      } else if (feel === "chill") {
        kit = { kick: r.choice(e < 0.4 ? [...KICKS.chill.slice(0, 1), ...KICKS.soft, ...KICKS.half.slice(0, 2)] : KICKS[groove({ chill: 4, half: 1.5, broken: 1, synth: 1 })]), kick_vel: 0.7, late: 0.004,
          back: "rim", back_vel: 0.5 };
        kit.hat = r.choice(e < 0.5 ? ["8", "off", "sparse", "trip"] : ["16", "8", "8+", "gallop", "skip"]);
        kit.hat_inst = "shaker"; kit.ghost = [];
      } else {
        const sw = synthness(this.style);          // the top of the dial: four on the floor sooner, 16th hats more
        // the top of the dial: four on the floor most often, but not always (it was every song: two grooves in thirty)
        const four = e > 0.6 - 0.15 * sw ? 3 : 0.5;
        kit = { kick: r.choice(KICKS[groove({ four, fourplus: four * 0.4, synth: 2, half: 1, broken: 0.8 })]), kick_vel: 0.95 - 0.15 * sw, late: 0.0, back: "snare", back_vel: 0.7 };
        kit.hat = r.choice(e < 0.8 - 0.3 * sw ? ["off", "8", "skip", "gallop"] : ["16", "16", "off", "gallop", "8+"]);
        kit.hat_inst = "hat"; kit.ghost = r.random() < 0.3 ? [r.choice([1.75, 3.25, 2.75])] : [];
      }
      kit.backs = KICKS.half.includes(kit.kick) ? [2] : [1, 3];      // half time: the backbeat on three
      kit.turn = r.choice(e > 0.5 ? ["pickup", "drop", "fill"] : ["pickup", "drop"]);
      const soft = 0.7 + 0.3 * Math.min(1.0, Math.max(0.0, (e - 0.12) / 0.33));
      if (e < 0.3 && kit.back === "snare") { kit.back = "rim"; kit.back_vel = Math.min(kit.back_vel, 0.6); }
      kit.kick_vel = kit.kick_vel * Math.pow(soft, 0.5);
      kit.back_vel = kit.back_vel * soft;
      kit.soft = soft;
      return kit;
    }

    /* Compose a theme once, then make the other sections say something related.
       The transformations work on interval contour, not absolute MIDI notes: each new bar is
       reharmonised against its own chord, with a continuity cost so the tune still sings. */
    makePhrases(tonic, mode, prog, source = null) {   // source: the song's A, A2, B, B2, for a bridge
      const r = this.r, st = this.style, e = this.energy;
      /* A song's way with a tune, drawn once (its bridge keeps it): its scale, its register and range, how busy and
         how syncopated it is, how far it leaps, and the form its four bars take. A day of one station used to hear
         one form, eight opening rhythms and one octave (MIDI 59-72), song after song. */
      if (!source || !this.tuneWay) {
        const SCALES = mode === "major"
          ? { pentatonic: [[0, 2, 4, 7, 9], st < 0.7 ? 3 : 0.5], ionian: [MAJOR, st < 0.7 ? 1.5 : 3], mixolydian: [[0, 2, 4, 5, 7, 9, 10], 1], lydian: [[0, 2, 4, 6, 7, 9, 11], 0.4] }
          : { pentatonic: [[0, 3, 5, 7, 10], st < 0.7 ? 3 : 0.5], aeolian: [MINOR, st < 0.7 ? 1.5 : 3], dorian: [[0, 2, 3, 5, 7, 9, 10], 1.5], blues: [[0, 3, 5, 6, 7, 10], st < 0.5 ? 1 : 0.3] };
        const names = Object.keys(SCALES), scaleName = r.choices(names, names.map((k) => SCALES[k][1]));
        const centre = r.randint(59, 67), below = r.randint(4, 9), above = r.randint(4, 9);
        this.tuneWay = { scaleName, steps: SCALES[scaleName][0], lo: Math.max(52, centre - below), hi: Math.min(72, centre + above), centre,
          busy: (e < 0.3 ? r.uniform(1.2, 3) : r.uniform(2.2, 5.5)), sync: r.uniform(0, 0.6), leap: r.uniform(0, 0.5), short: r.uniform(0, 0.5),
          listed: r.random() < 0.3, inside: this.lrng.uniform(0.55, 0.95), onbeat: Array.from({ length: 64 }, () => this.lrng.random()), form: r.choice(["ABAC", "ABAC", "AABC", "ABCD", "AA'A''B", "ABAB'"]), develops: r.random() < 0.65 };
      }
      const way = this.tuneWay;
      const steps = way.steps;
      const scale = new Set(steps.map((x) => (tonic + x) % 12));
      const lo = way.lo, hi = way.hi;

      // what a bar's chord allows: targets (its colour tones, for strong notes), steady (no avoid notes, for notes on
      // the beat or long), passing (the scale too, for the short notes between)
      const pools = (chord) => {
        const root = tonic + chord[0], quality = chord[1], q = QUALITY[quality];
        const basic = new Set(q.slice(0, 4).map((x) => (root + x) % 12));
        const avoid = new Set([...basic].map((p) => (p + 1) % 12).filter((p) => !basic.has(p)));
        if (quality === "maj7" || quality === "maj9") avoid.add(root % 12);
        const colour = new Set((q.length > 3 ? q.slice(1) : q).map((x) => (root + x) % 12).filter((p) => !avoid.has(p)));
        const span = []; for (let n = lo; n <= hi; n++) span.push(n);
        const passing = span.filter((n) => scale.has(n % 12) || colour.has(n % 12));
        return { targets: span.filter((n) => colour.has(n % 12)), passing, steady: passing.filter((n) => !avoid.has(n % 12)) };
      };

      const bar = (cell, moves, chord, anchor) => {
        const { targets, passing, steady } = pools(chord);
        const out = [];
        let pitch = anchor;
        const len = Math.min(cell.length, moves.length);
        for (let k = 0; k < len; k++) {
          const [b, length] = cell[k], move = moves[k];
          // on the beat, mostly the chord's own tones (as the song likes): the tune spells the harmony it's over
          const pool = b % 1 === 0 && b > 0 && way.onbeat[(Math.round(b) + 4 * k + 16 * (chord[0] % 4)) % 64] < way.inside && targets.length ? targets : length >= 1 || b % 1 === 0 ? steady : passing;
          const idx = minBy(range(pool.length), (j) => [Math.abs(pool[j] - pitch), pool[j]]);
          let note = pool[Math.max(0, Math.min(pool.length - 1, idx + move))];
          if (k === 0 || length >= 1.5) {
            const nn = note, cands = targets.filter((n) => n !== pitch || !out.length);
            note = minBy(cands.length ? cands : targets, (n) => [Math.abs(n - nn), -n * move]);
          }
          if (out.length > 1 && out[out.length - 1][2] === out[out.length - 2][2] && out[out.length - 2][2] === note) {
            const nn = note;
            note = minBy(pool.filter((n) => n !== nn), (n) => [Math.abs(n - nn), -n * move]);
          }
          const loud = k === 0 ? 0.68 : length >= 1.5 ? 0.63 : 0.55;
          out.push([b, length, note, loud + r.uniform(-0.03, 0.03)]);
          pitch = note;
        }
        return [out, pitch];
      };

      // A theme developed: each bar's shape (its intervals from its first note) sequenced, inverted or played backwards,
      // then sung over that bar's chord with the same rules as a new tune: colour tones on the strong notes, the scale
      // between, small steps preferred to leaps, never the same note three times running. The rhythm stays the theme's.
      const develop = (theme, kind, chords = prog) => { let line = []; return theme.map((events, bi) => {
        if (!events.length) return (line = [], []);
        const { targets, passing, steady } = pools(chords[bi % chords.length]);
        const origin = events[0][2], contour = events.map((x) => x[2] - origin);
        const out = [];                                  // (line: the notes so far, across the bar lines)
        events.forEach(([beat, length, , loud], k) => {
          let interval = contour[k];
          if (kind === "invert") interval = -interval;
          else if (kind === "retrograde") interval = contour[contour.length - 1 - k];
          else if (kind === "sequence") interval += bi % 2 === 0 ? 2 : 4;
          const target = origin + interval, prev = line.length ? line[line.length - 1] : null;
          let pool = k === 0 || length >= 1.5 || (beat % 1 === 0 && way.onbeat[(Math.round(beat) + 4 * k + 16 * (bi % 4)) % 64] < way.inside) ? targets : length >= 1 || beat % 1 === 0 ? steady : passing;
          if (line.length > 1 && line[line.length - 2] === prev) pool = pool.filter((n) => n !== prev);
          const note = minBy(pool.length ? pool : passing, (n) => [
            Math.abs(n - target) + (prev === null ? 0 : 0.35 * Math.abs(n - prev) + (Math.abs(n - prev) > 7 ? 4 : 0)), n]);
          out.push([beat, length, note, loud * (k === 0 ? 1 : 0.96)]);
          line.push(note);
        });
        return out;
      }); };

      const used = [];
      // a bar's rhythm, made for this song (or, now and then, one of the handmade cells): onsets on the 8ths (16ths in
      // a busy song), as busy and as off the beat as the song is, each note held to the next or cut short, the last
      // held to the bar's end when it's an ending
      const rhythm = (busy, ending) => {
        const M = this.meter || { n: 4, shuffle: false }, u = 4 / M.n;
        if (way.listed && M.n === 4 && r.random() < 0.6) {
          const list = ending ? ENDINGS : busy < 2.5 ? ANSWERS : STATEMENTS, left = list.filter((c) => !used.includes(c));
          const c = r.choice(left.length ? left : list); used.push(c); return c;
        }
        const grid = way.busy > 4.5 && !M.shuffle && r.random() < 0.5 ? u / 4 : u / 2, slots = [];
        for (let k = 0; k * grid < (ending ? 2 : 4) - 1e-9; k++) slots.push(k * grid);
        const want = Math.max(1, Math.min(slots.length, Math.round((ending ? 0.5 : 1) * busy + r.uniform(-1, 1))));
        const near = (x) => Math.abs(x - Math.round(x)) < 1e-6;
        const weight = (b) => (near(b / u) ? (b === 0 || (M.n === 4 && b === 2) || (M.n === 5 && near(b / u - 3)) || (M.n === 3.5 && near(b / u - 2)) || (M.n === 2 && near(b / u - 1)) ? 1.6 : 1.2) - way.sync : near(b / (u / 2)) ? 0.6 + way.sync : 0.25 + way.sync * 0.5);
        const on = new Set();
        if (r.random() > way.sync * 0.8) on.add(0);
        while (on.size < want) { const free = slots.filter((b) => !on.has(b)); on.add(r.choices(free, free.map(weight))); }
        const ts = [...on].sort((a, b) => a - b), out = [];
        ts.forEach((b, k) => {
          const next = k + 1 < ts.length ? ts[k + 1] : ending ? 4 : Math.min(4, b + u * r.choice([1, 1.5, 2, 3]));
          const gap = next - b, len = gap > u / 2 + 1e-9 && r.random() < way.short ? Math.max(u / 4, gap / 2) : gap;
          out.push([b, Math.max(u / 4, Math.min(len, 4 - b))]);
        });
        return out;
      };
      // a bar's contour: one of the shapes, or a walk of steps and (as the song likes) leaps
      const contour = (n) => {
        if (r.random() < 0.4) return [0].concat(r.sample(SHAPES[r.choice(sortedKeys(SHAPES))], 5)).slice(0, Math.max(n, 1)).concat(Array(Math.max(0, n - 6)).fill(-1));
        const out = [0];
        for (let k = 1; k < n; k++) out.push((r.random() < 0.5 ? 1 : -1) * (r.random() < way.leap ? r.choice([2, 3]) : 1));
        return out;
      };
      // four bars in the song's form: A a statement, B its answer, A again (a step away, or sequenced), C and D new
      // bars, an ending last (or a rest, sparse); the second copy (A2) changes only the ending
      const phrase = (home, sparse) => {
        const f = way.form, busy = sparse ? Math.min(way.busy, 2) : way.busy;
        const said = rhythm(busy, false), shape = contour(said.length);
        const [b1, p1] = bar(said, shape, prog[0], home);
        let b2, p2, b3, p3;
        if (f === "AABC" || f === "AA'A''B") {
          const up = r.choice([-2, 2, 3]);
          [b2, p2] = bar(said, shape, prog[1], b1[0][2] + up);
          if (f === "AA'A''B") [b3, p3] = bar(said, shape, prog[2], b2[0][2] + up);
          else { const c = rhythm(busy * 0.7, false); [b3, p3] = bar(c, contour(c.length).map((m) => -Math.abs(m)), prog[2], p2); }
        } else if (f === "ABCD") {
          const c2 = rhythm(busy, false), c3 = rhythm(busy * 0.8, false);
          [b2, p2] = bar(c2, contour(c2.length), prog[1], p1);
          [b3, p3] = bar(c3, contour(c3.length), prog[2], p2);
        } else {                                       // ABAC, ABAB': a statement, an answer, the statement again
          const reply = rhythm(Math.max(1, busy * 0.6), false);
          [b2, p2] = bar(reply, [r.choice([-1, 1]), -1, -1, -1, -1, -1, -1, -1].slice(0, reply.length), prog[1], p1);
          [b3, p3] = bar(said, shape, prog[2], b1[0][2] + r.choice([-2, 0, 0, 2]));
          if (f === "ABAB'") { const [bb] = bar(reply, [1, -1, -1, -1, -1, -1, -1, -1].slice(0, reply.length), prog[3], p3); return [[b1, b2, b3, bb], [b1, b2, b3, bar(reply, [-1, -1, -1, -1, -1, -1, -1, -1].slice(0, reply.length), prog[3], p3)[0]]]; }
        }
        const e1 = rhythm(busy, true), e2 = rhythm(busy, true);
        let [b4] = bar(e1, Array(e1.length).fill(-1), prog[3], p3);
        const [b4b] = bar(e2, Array(e2.length).fill(1), prog[3], p3);
        if (sparse || r.random() < 0.35) b4 = [];
        return [[b1, b2, b3, b4], [b1, b2, b3, b4b]];
      };

      const sparse = e < 0.3, home = Math.max(lo + 2, Math.min(hi - 2, way.centre + r.randint(-2, 2)));
      // Both phrases are drawn as they always were (so the song's other choices, made after, stay as they were), but
      // the second is only a fallback: B develops A instead. A2 stays A's answer (the same three bars, the other ending).
      const [a, a2] = phrase(home, sparse);
      const [b, b2] = phrase(Math.max(lo + 2, Math.min(hi - 2, home + r.choice([-4, -3, 3, 4]))), sparse);
      // A short theme (a quiet one can be a note or two a bar) can come back unchanged when it's turned upside down
      // or round: a section that would only repeat one already heard takes the next way round, then the fallback.
      const notes = (p) => JSON.stringify(p.map((x) => x.map((y) => y[2])));
      const turn = (theme, answer, ways, heard, fallback) => {
        for (const w of ways) {
          const x = develop(theme, w);
          if (!heard.some((h) => notes(h) === notes(x))) return [x, develop(answer, w)];   // (the same bars, its ending)
        }
        return fallback;
      };
      if (source) {
        // a bridge is not a new unrelated tune: it turns the song's theme around, over its own chords
        const [C, C2] = turn(source.A, source.A2, ["retrograde", "invert", "sequence"],
                             [source.A, source.A2, source.B, source.B2], [a, a2]);
        return { A: C, A2: C2 };
      }
      // B turns A's contour upside down (or plays it backwards); its rhythm stays A's
      const [B, B2] = way.develops ? turn(a, a2, ["invert", "retrograde"], [a, a2], [b, b2]) : [b, b2];   // (or a new tune, for contrast)
      return { A: a, A2: a2, B, B2 };
    }

    nextBar() {
      if (this.liftWanted && this.section && this.song && this.energy > 0.12) this.startLift();
      if (this.section === null || this.barInSection >= this.section.bars || this.skip) {
        this.section = this.newSection(); this.barInSection = 0; this.skip = false;
      }
      const s = this.section, i = this.barInSection, song = this.song;
      this.barInSection += 1;
      const tonic = ((s.mode === "major" ? this.tonic : this.tonic + 9) + (s.shift || 0)) % 12;
      const last = i === s.bars - 1;
      const chordAt = (k) => {
        if (s.leadsTo !== null && k === s.bars - 1) return [s.leadsTo + 7, "7"];
        const [degree, quality] = song.vamp ? s.prog[Math.floor(k / 2) % 2] : s.prog[k % s.prog.length];
        return [tonic + degree, quality];
      };
      const [root, quality] = chordAt(i);
      this.key = new Set((s.mode === "major" ? MAJOR : MINOR).map((x) => (tonic + x) % 12));
      const nxt = !last ? chordAt(i + 1) : song.plan.length ? [tonic + s.prog[0][0], s.prog[0][1]] : null;
      const gap = this.tempoTarget - this.tempo;   // a set eases from tempo to tempo; a new style far away jumps there
      const step = i === 0 && Math.abs(gap) > 20 ? gap : Math.max(-1.5, Math.min(1.5, gap));
      this.tempo = round1(this.tempo + step);
      const beat = 60.0 / this.tempo;
      const p = this.prev;
      const st = this.style, e = this.energy, r = this.r;
      const M = this.meter || { n: 4, shuffle: false }, u = 4 / M.n;
      const swing = M.shuffle ? 1 / 6 : M.n !== 4 || M.group ? 0 : 0.09 * Math.max(0.0, 1 - st / 0.55);   // a shuffle: the 8ths become triplets
      let evs = [];

      const at = (b, late = 0.0, loose = 0.002, g = r) => {   // (g: whose randomness the looseness is)
        const whole = Math.floor(b);
        let frac = b - whole;
        if (M.shuffle && M.n !== 4) {                  // 9/8, 6/8: the triplets of the meter's own beats (u written beats each)
          const k = Math.floor(b / u + 1e-9), f = Math.min(2 / 3, Math.round((b / u - k) * 4) / 3);
          return Math.max(0.0, (k + f) * u * beat + late + g.gauss(0, loose) * (1 - st * 0.7));
        }
        if (M.shuffle) frac = Math.min(2 / 3, Math.round(frac * 4) / 3);   // 12/8: an 8th falls on the third triplet, a 16th on the second, the last 16th with the 8th
        else frac = frac <= 0.5 ? (frac * (0.5 + swing)) / 0.5 : 0.5 + swing + ((frac - 0.5) * (0.5 - swing)) / 0.5;
        return Math.max(0.0, (whole + frac) * beat + late + g.gauss(0, loose) * (1 - st * 0.7));
      };

      const tones = QUALITY[quality].map((q) => root + q);
      const voicing = this.voice(tones, root, quality).slice();
      /* Playing together: the bar's tune (when it plays) is known before the band is, so the band can listen to it. The
         chords leave out a note a semitone off one the tune holds; the kick (and the bass, which follows it) lands under
         the tune's pushed notes; the hats lean on the tune's onsets; the chords answer in the tune's rests. How much, a
         song's own (lock), from lrng. */
      if (song.lock === undefined) { song.lock = this.lrng.uniform(0.5, 1); if (this.flavour === "otherwave") song.lock = 1; }   // (otherwave: all the way, the owner's "like a million")
      const L = song.lock, tuneOn = s.tune && (e > 0.05 || (e <= 0.05 && song.char && song.char.drift)) && !(s.kind === "breakdown" && last);
      const cell = tuneOn ? song.phrases[s.tune + (Math.floor(i / 4) % 2 ? "2" : "")][i % 4].map(([b, length, note]) => [b, length, note + (s.shift || 0)]) : [];
      if (L > 0 && cell.length) {
        const held = new Set(cell.filter(([, length]) => length >= 1).map(([, , n]) => ((n % 12) + 12) % 12));
        const rub = (n) => [...held].some((h) => { const d = (((n - h) % 12) + 12) % 12; return d === 1 || d === 11; });
        for (let k = voicing.length - 1; k >= 0 && voicing.length > 3; k--) if (rub(voicing[k]) && this.lrng.random() < L) voicing.splice(k, 1);
      }
      let fade = 1.0;
      if (s.kind === "intro") fade = this.songsDone === 1 ? Math.min(1.0, (i + 1) / 4) : Math.min(1.0, 0.7 + 0.15 * i);
      else if (s.kind === "outro") fade = 1.0 - 0.1 * i;
      const full = s.kind === "groove" || s.kind === "lift" || s.kind === "build";
      if (s.comp === "pick" || s.comp === "strum") {
        evs = evs.concat(this.guitarPart(at, beat, voicing, s.comp, full ? e : Math.min(e, 0.3), fade, root, quality));
      } else {
        const rhythm = full ? song.rhythm : "whole";
        const hits = M.n === 2 ? (full && e > 0.35 ? [0, u] : [0]) : M.n === 3 ? (full && e > 0.35 ? [0, u, 2 * u] : [0]) : M.n === 5 ? (full ? [0, 3 * u] : [0]) : M.n === 3.5 ? (full ? [0, 2 * u] : [0]) : { whole: [0.0], and3: [0.0, 2.5], and2: [0.0, 1.5], 332: [0.0, 1.5, 3.0], push: this.pushed ? [2.0] : [0.0],
          off: [0.5, 1.5, 2.5, 3.5], stab: [0.0, 0.75, 1.5, 2.5, 3.0] }[rhythm].slice();
        if (M.n === 4 && full && cell.length && L > 0) {      // the tune rests for the bar's last beat and a half or more: the chords answer there
          const end = Math.max(...cell.map(([b, length]) => b + length)), at2 = Math.ceil((end + 0.25) * 2) / 2;
          if (at2 <= 3 && !hits.some((h) => h >= end - 1e-9) && this.lrng.random() < L) hits.push(at2);
        }
        const plays = hits.map((hb, k) => [hb, (k + 1 < hits.length ? hits[k + 1] : 4.0) - hb, voicing, k === 0 ? 1.0 : 0.85]);
        this.pushed = false;
        if (M.n === 4 && rhythm === "push" && i % 2 === 0 && !last && nxt) {
          const lp = plays[plays.length - 1];
          plays[plays.length - 1] = [lp[0], 3.5 - lp[0], voicing, lp[3]];
          const ahead = this.voice(QUALITY[nxt[1]].map((q) => nxt[0] + q), nxt[0], nxt[1]).slice();
          plays.push([3.5, 2.4, ahead, 0.9]);
          this.pushed = true;
        }
        const roll = s.comp === "felt" || s.comp === "rhodes" ? 0.010 : 0.003;
        for (const [hb, length, notes, weight] of plays) {
          const t0 = at(hb, 0.0, 0.002);
          notes.forEach((note, n) => {
            evs.push(ev(t0 + n * roll, s.comp, note, length * beat * 0.98,
              (0.5 + 0.03 * n + r.uniform(-0.03, 0.03)) * fade * weight, (n - 1.5) * (0.15 + 0.25 * this.sheen)));
          });
        }
      }
      if (s.ooh) {
        [voicing[1], voicing[voicing.length - 1]].forEach((note, n) => {
          evs.push(ev(0.05 * n, "ooh", note, 4 * beat, 0.3 * fade * (p === null || p.ooh ? 1.0 : Math.min(1.0, 0.4 + 0.3 * i)), (n - 0.5) * 0.8));
        });
      }
      if ((st > 0.25 || e < 0.2) && s.pad !== false) {
        (st > 0.6 ? voicing.slice(0, 4) : [voicing[0], voicing[2]]).forEach((note, n) => {
          evs.push(ev(0.0, "pad", note, 4 * beat, 0.42 * fade * (0.5 + st * 0.7), (n - 1.5) * 0.4));
        });
      }
      let kicks = song.kit.kick[i % 2];
      if (M.n === 4 && !M.shuffle && cell.length && L > 0) {   // the kick under the tune's pushed note (one a bar): the bass comes with it
        const push = cell.find(([b, length]) => b % 1 !== 0 && length >= 0.5 && b < 3.5 && !kicks.some((k) => Math.abs(k - b) < 0.5));
        if (push && this.lrng.random() < 0.8 * L) kicks = [...kicks, push[0]].sort((a, b) => a - b);
      }
      if (e > 0.08 && !(s.kind === "intro" && i < 2)) evs = evs.concat(this.bassline(at, beat, s, kicks, root, nxt, tonic, full));
      if (e > 0.12 && (s.drums || s.hats)) {
        let kit = this.drums(at, i, s, kicks, !s.drums, L > 0 ? { on: new Set(cell.map(([b]) => b)), L } : null);
        if (s.drums && p !== null && !p.drums && i === 0) kit = kit.map((d) => ev(d.t, d.inst, d.note, d.dur, d.vel * 0.8, d.pan));
        evs = evs.concat(kit);
      }
      const tuneNotes = [], tuneW = [];                 // (the tune as sounded, and as written: beats in the bar of four)
      // at the bottom of the dial most songs still have a tune, drifting: only its long notes, softly, on the song's own lead
      // (it used to have none, so every ambient song was the felt piano and the pad)
      const drift = e <= 0.05 && song.char && song.char.drift;
      if (s.tune && (e > 0.05 || drift) && !(s.kind === "breakdown" && last)) {
        const newVoice = p === null || !p.melody || p.leadInst !== s.leadInst;
        const lf = newVoice ? Math.min(1.0, 0.75 + 0.25 * i) : 1.0;
        for (const [b, length, note, loud] of song.phrases[s.tune + (Math.floor(i / 4) % 2 ? "2" : "")][i % 4]) {
          if (drift && length < 1) continue;
          const t = at(b, 0.012 * (1 - st), 0.003);
          const nt = note + (s.shift || 0);           // (a key change carries the tune up with it)
          tuneNotes.push([t, length * beat * 0.95, nt]); tuneW.push([b, length, nt]);
          const x = ev(t, s.leadInst, nt, length * beat * (drift ? 1.4 : 0.95), (loud + r.uniform(-0.02, 0.02)) * lf * (drift ? 0.7 : 1) * (1 - 0.35 * this.flowness), 0.12);
          if (s.leadInst === "orch" && song.orch) {     // the song's orchestral lead, the tune moved by octaves into its range
            const O = song.orch; while (x.note > O.hi) x.note -= 12; while (x.note < O.lo) x.note += 12;
            x.opt = orchOpt(O, this.style < 0.45);       // in lo-fi, warmer and further back (its level stays the tune's)
          } else if (s.leadInst === "jazzsax" && this.style < 0.45) {
            x.opt = { soft: true };
          }
          evs.push(x);
        }
      }
      const cmEvs = tuneNotes.length ? this.countermelody(s, i, song, at, beat, tones, tuneW) : [];
      evs = evs.concat(cmEvs);
      if (s.arp) {
        const af = p === null || p.arp ? 1.0 : Math.min(1.0, 0.4 + 0.3 * i);
        evs = evs.concat(this.arp(beat, voicing, e).map((a) => ev(a.t, a.inst, a.note, a.dur, a.vel * af * fade, a.pan)));
      }
      let voxName = null;
      if (D.vocal) ({ evs, name: voxName } = this.voices(s, i, song, beat, evs, tuneNotes, voicing));
      const band = s.tune && (e > 0.05 || drift) ? [s.leadInst === "orch" && song.orch ? song.orch.name : NAMES[s.leadInst]] : [];
      if (!band.includes(NAMES[s.comp])) band.push(NAMES[s.comp]);
      if (s.ooh) band.push("voices");
      if (s.arp) band.push("arpeggio");
      if (cmEvs.length) band.push(`countermelody (${song.cm.inst === "orch" && song.orch ? song.orch.name : NAMES[song.cm.inst]})`);
      if (voxName) band.push(voxName);
      if (this.rain > 0.05) band.push("rain");
      for (const [k, v] of Object.entries(this.air)) if (v > 0.05) band.push(k);
      if (this.band > 0 && this.lineup && this.lineup.song === song) for (const k of this.lineup.names) if (!band.includes(k)) band.push(k);   // (all the song's parts, not this bar's)
      let label = `${FLAVOUR_NAMES[this.flavour] || styleName(st, e)}${this.mood ? " · " + this.mood : ""} · ${Math.round(this.tempo * ((FLAVOURS[this.flavour] || {}).shows || 1))} BPM${M.n !== 4 || M.shuffle || M.group ? ` (${meterName(M)})` : ""} · ` +
        `${NOTE_NAMES[tonic % 12]} ${s.mode} · ` + band.join(", ");
      const ms = this.moodset;
      if (this.breath > 0) evs = evs.concat(this.gestures(s, i, last, song, beat, tuneNotes, voicing));
      if (s.kind === "build") {                       // a snare roll, 8ths then 16ths, climbing; a riser under the first bar
        const steps = last ? 16 : 8;
        for (let q = 0; q < steps; q++) evs.push(ev(at((q * 4) / steps, 0, 0.001), "snare", 60, 0.2, 0.3 + 0.6 * ((i + q / steps) / s.bars)));
        if (i === 0 && this.band > 0 && D.weird) evs.push(ev(0, "shepard", 60, s.bars * 4 * beat, 0.8, 0));
      }
      const sweep = (1 - this.flowness) * (s.kind === "outro" && this.energy >= 0.45 ? 0.6 * (i + 1) / s.bars
        : s.kind === "intro" && this.songsDone > 1 && this.energy >= 0.45 ? 0.6 * (1 - (i + 1) / s.bars)
          : s.kind === "build" ? 0.55 * (i + 1) / s.bars : 0);
      let stutter = false;
      if (this.band > 0) {
        const b = this.ensemble(s, i, last, song, beat, swing, voicing, kicks, tuneNotes, fade); stutter = b.stutter;
        evs = evs.concat(M.n === 4 ? b.events : b.events.map((x) => Object.assign(x, { ens: true })));
        if (this.lineup && this.lineup.roles.folder) for (const x of evs) if (x.inst === "bass") x.inst = "folder";
      }
      if (this.flowness > 0.3) stutter = false;
      else if (this.wildness > 0 && last && full && r.random() < 0.5 * this.wildness) stutter = true;   // wild: sections end in a stutter
      if (M.n !== 4) {                                // the bar of four squeezed into n beats; the ensemble's short notes only on the meter's 8ths
        const k = M.n / 4, grid = M.shuffle ? beat / 3 : beat / 2;
        evs = evs.filter((x) => !x.ens || x.dur >= beat || Math.abs(x.t * k / grid - Math.round(x.t * k / grid)) < 0.03 / grid)
          .map((x) => { const y = Object.assign({}, x, { t: x.t * k, dur: x.dur * k }); delete y.ens; return y; });
      }
      this.clockS += M.n * beat;
      if (this.flavour) {
        ({ evs, stutter } = this.flavoured(evs, stutter, s, i, full, beat));
        const own = [...new Set(evs.map((x) => VOICES[x.inst]).filter(Boolean))];   // what this flavour plays, then the rest
        const here = new Set(evs.map((x) => x.inst));
        const rest = this.flavour === "chip" ? [] : band.filter((k) => !Object.values(NAMES).includes(k) && k !== "arpeggio"
          && !(SMOOTH[this.flavour] && (BUSY_NAMES.has(k) || (k === "Julia harp" && !here.has("harp")) || (k === "golden bell" && !here.has("bell")) || (k === "Bessel keys" && !here.has("besselkeys")) || (k === "Chebyshev chords" && !here.has("chebyshev")))));
        label = label.slice(0, label.lastIndexOf(" · ") + 3) + [...own, ...rest.filter((k) => !own.includes(k))].join(", ");
      }
      return { stutter, sweep, flavour: this.flavour, events: evs, seconds: M.n * beat, meter: meterName(M), tempo: this.tempo, style: st, energy: e, sheen: this.sheen, label, section: s.kind,
        texture: { rain: this.rain, dust: Math.min(1.3, Math.max(0.1, this.dust + ms.dust)),
          wind: get(this.air, "wind", 0.0), waves: get(this.air, "waves", 0.0), tone: ms.tone, room: ms.room } };
    }

    /* the ensemble beyond instruments (weird.js): each song draws a line-up near the band dial (a bed, the Julia harp, a
       counter-line, glass, an object kit over the drums, a driver, ear candy), and the parts come and go by section:
       a sparse intro, the harp and the driver in the grooves, the bed and the glass in a breakdown, everyone in the lift.
       Their own randomness (brng), so moving the dial doesn't reshuffle the song. */
    ensemble(s, i, last, song, beat, swing, voicing, kicks, tuneNotes, fade) {
      const g = this.brng, out = [], B = this.band;
      const T = (b) => { const w = Math.floor(b); let f = b - w; f = f <= 0.5 ? (f * (0.5 + swing)) / 0.5 : 0.5 + swing + ((f - 0.5) * (0.5 - swing)) / 0.5; return (w + f) * beat; };
      const put = (t, inst, note, dur, vel, pan, opt = {}) => { const x = ev(Math.max(0, t), inst, note, dur, vel, pan); x.opt = { seed: Math.trunc(g.random() * 1e6), ...opt }; out.push(x); };
      if (!this.lineup || this.lineup.song !== song) {
        const want = (p) => g.random() < Math.min(1, p * B * 1.6);
        const one = (list) => list[Math.floor(g.random() * list.length)];
        const L = { song, names: [], roles: {}, entry: {} };
        const BEDS = ["breathorgan", "breathorgan", "mandelbrot", "mandelbrot", "whisper", "rule110", "sierpinski", "life", "collatz", "farey", "bifurcation", "sun"];
        if (want(0.9)) L.roles.bed = one(BEDS);
        if (want(0.7)) L.roles.harp = { pattern: one(["up", "updown", "skip", "chaos"]), oct: one([0, 12, 12]) };
        if (want(0.6)) L.roles.counter = one(["reed", "reed", "bell"]);
        // chaos glass: a signature, so a rare one (about a song in eight at full band, after the density keeps its share:
        // it answers the tune, so it's in the middle of the build), never two songs running
        if (!(this.lineup && this.lineup.roles.glass) && want(0.2)) L.roles.glass = true;
        if (want(0.6)) L.roles.kit = ["heart", "crumple", "bubble"].filter(() => g.random() < 0.65);
        if (want(0.45)) L.roles.driver = one(["clockwork", "breathseq", "atp"]);
        if (want(0.5 * (1 + this.wildness))) L.roles.candy = ["bounce", "doppler", "stutter", "ice"].filter(() => g.random() < 0.6);
        // the cosmos (weird.js: simulated from real physics), where each fits: Saturn's rings strummed in the middle of the
        // dial (chillwave, vaporwave, ambient), fireflies falling into sync through the intros at the soft end, rain on Titan
        // in the quiet sections anywhere
        const st0 = this.style;
        if (st0 > 0.25 && st0 < 0.8 && want(0.3)) L.roles.rings = true;
        if (st0 < 0.6 && want(0.35)) L.roles.fireflies = true;
        if (want(0.15)) L.roles.titan = 4 + 8 * g.random();
        L.iceH = 5 + 25 * g.random();                // (the lake's ice, in cm, for this song)
        const sw = synthness(this.style);          // the synthwave end's retro-futurists (none below style 0.6: no draws)
        if (sw > 0) {
          const pick = (p) => g.random() < p * sw;
          if (pick(0.85)) L.roles.euclid = { k: one([5, 7, 7, 9, 11]), oct: one([12, 12, 24]), seat: Math.floor(g.random() * 3) };
          if (pick(0.5)) L.roles.keys = true;
          if (pick(0.35)) L.roles.cheb = true;
          if (L.roles.counter ? pick(1) : pick(0.4)) L.roles.counter = one(["phaselead", "phaselead", "lissajous", "theremin"]);
          if (pick(0.35)) L.roles.folder = true;
          if (pick(0.6)) L.roles.driver = one(["computer", "computer", "vocobreath", "pulsar"]);
          if (pick(0.6)) L.roles.riser = one(["shepard", "merger", "merger"]);   // the Shepard tone, or two black holes merging: the bass drop
          L.spin = one([4, 3, 2]); L.dm = 0.2 + 0.6 * g.random(); L.q = 1 + 4 * g.random(); L.pulses = 0;
          if (pick(0.6)) L.roles.toms = true;
          if (L.roles.bed && pick(0.3)) L.roles.bed = "breathchoir";
          L.x = 0.2 + 0.6 * g.random();                // the computer's logistic map, from here
        }
        // the order the parts join in, as a section's layer rises (a slow burn adds them one by one); the song's density
        // says how many it keeps at all (a sparse song is a few parts, a dense one many). Drawn from brng, the line-up's own
        if (this.flowness > 0.5) { delete L.roles.candy; delete L.roles.riser; delete L.roles.toms; }   // flow: nothing that jumps out
        // built on purpose: the ground first (a bed under the chords), then what plays with the drums, then what answers the
        // tune, the sparkle last (and a sparse song keeps the ground and drops the sparkle); the order within each, the song's own
        const BUILD = { bed: 0, cheb: 0, keys: 1, kit: 1, driver: 1, euclid: 1, folder: 1, toms: 1, harp: 2, counter: 2, rings: 2, fireflies: 2, titan: 2, glass: 2, candy: 3, riser: 3 };
        L.order = Object.keys(L.roles).map((k) => [k, (BUILD[k] ?? 2) + g.random()]).sort((a, b) => a[1] - b[1]).map(([k]) => k);
        for (const k of L.order.splice(Math.max(1, Math.round(L.order.length * ((song.char && song.char.density) || 1))))) delete L.roles[k];
        L.most = L.order.length;
        const NICE = { breathorgan: "breath organ", mandelbrot: "Mandelbrot shimmer", whisper: "Mandelbrot whisper", rule110: "Rule 110 organ", sierpinski: "Sierpinski organ",
          life: "Life choir", collatz: "Collatz glitter", farey: "Farey cluster", bifurcation: "bifurcation organ", reed: "Lorenz reed", bell: "golden bell", clockwork: "clockwork", breathseq: "breath sequencer",
          phaselead: "phase-distortion lead", lissajous: "Lissajous lead", theremin: "theremin", computer: "the computer thinking",
          vocobreath: "the machine breathing", breathchoir: "choir of breaths", sun: "the Sun ringing", atp: "ATP synthase", pulsar: "a pulsar" };
        const R = L.roles;
        if (R.bed) L.names.push(NICE[R.bed]);
        if (R.harp) L.names.push("Julia harp");
        if (R.counter) L.names.push(NICE[R.counter]);
        if (R.glass) L.names.push("chaos glass");
        if (R.kit && R.kit.length) L.names.push("objects");
        if (R.driver) L.names.push(NICE[R.driver]);
        if (R.euclid) L.names.push("Euclid arp");
        if (R.keys) L.names.push("Bessel keys");
        if (R.cheb) L.names.push("Chebyshev chords");
        if (R.folder) L.names.push("wavefolder bass");
        if (R.rings) L.names.push("Saturn's rings");
        if (R.fireflies) L.names.push("fireflies");
        if (R.titan) L.names.push("rain on Titan");
        if (R.riser === "merger") L.names.push("black holes merging");
        for (const k of Object.keys(R)) L.entry[k] = g.random() < 0.5 ? 0 : 2;     // a part joins a section at its start or two bars in
        this.lineup = L;
      }
      const L = this.lineup, R = L.roles, k = s.kind, full = k === "groove" || k === "lift";
      const allowed = Math.max(1, Math.round(L.most * (s.layer ?? 1)));
      const on = (role, kinds) => R[role] && L.order.indexOf(role) < allowed && kinds.includes(k) && (k === "lift" || i >= Math.min(L.entry[role], s.bars - 1));
      const chord = voicing.slice();
      /* Every part here has a job in the song (the owner's rule: effects emphasise the music, never float apart from it),
         as tightly as the song's lock says (never not at all): the harp steps back under the tune's notes and speaks in
         its rests, the counter-line answers the tune's phrases in their gaps, the Euclid arp turned to land with the kick
         and the tune, the computer and the bubbles on the tune's rhythm, the Bessel keys with the kick, ice in the
         tune's longest rest. */
      const lock = song.lock ?? 0.75, lr = this.erng, ons = tuneNotes.map(([t]) => Math.round((t / beat) * 4) / 4);
      const sounding = (b) => tuneNotes.some(([t, d]) => b * beat >= t - 0.02 && b * beat < t + d);
      const gapAfter = () => { const end = tuneNotes.length ? Math.max(...tuneNotes.map(([t, d]) => (t + d) / beat)) : 0; return [end, 4 - end]; };
      if (on("bed", ["intro", "groove", "breakdown", "lift", "outro"])) put(0, R.bed, chord[0], 4 * beat, 0.9 * fade, 0, { chord });
      if (on("glass", ["breakdown", "lift", "outro"]) && i % 2 === 0) put(T(0.5), "glass", chord[0], 8 * beat, 0.8 * fade, 0, { chord: chord.map((n) => n + 12) });
      else if (on("rings", ["intro", "breakdown", "lift", "outro"]) && i % 2 === 0) put(0, "rings", chord[0], 2 * beat, 0.8 * fade, 0, { chord });
      if (on("fireflies", ["intro", "outro"]))         // they find each other (and the beat) through the intro; drift apart in the outro
        put(0, "fireflies", chord[0], 4 * beat, 0.8 * fade, 0, { chord, beat, sync: k === "intro" ? (i + 1) / s.bars : 1 - i / s.bars });
      if (on("titan", ["intro", "breakdown", "outro"])) put(0, "titan", 60, 4 * beat, 0.8 * fade, 0, { beat, rate: R.titan });
      if (on("harp", ["groove", "lift"])) {
        const h = R.harp, up = chord.map((n) => n + h.oct), seq = h.pattern === "updown" ? up.concat(up.slice(1, -1).reverse()) : up;
        for (let q = 0; q < 8; q++) {
          const idx = h.pattern === "skip" ? (q * 2) % up.length : h.pattern === "chaos" ? Math.floor(g.random() * up.length) : q % seq.length;
          const note = h.pattern === "skip" ? up[idx] : h.pattern === "chaos" ? up[idx] : seq[idx];
          const room = tuneNotes.length ? (sounding(q * 0.5) ? 1 - 0.45 * lock : 1 + 0.2 * lock) : 1;   // back under the tune, forward in its rests
          put(T(q * 0.5), "harp", note, beat * 0.9, (q % 2 ? 0.6 : 0.85) * room * (0.9 + 0.2 * g.random()), Math.sin(q * 0.8) * 0.5);
        }
      }
      if (on("counter", ["groove", "breakdown", "lift"]) && !tuneNotes.length) {    // answers in the tune's gaps
        const steps = g.random() < 0.5 ? [[0, 2], [2, 2]] : [[0, 1.5], [1.5, 0.5], [2, 2]], tones = chord.slice(1);
        let w = Math.floor(g.random() * tones.length);
        let from;                                      // (the Lissajous lead and the theremin glide in from the last note)
        for (const [b, len] of steps) { const n = tones[w % tones.length] + (R.counter === "bell" ? 12 : 0); put(T(b), R.counter, n, len * beat * 0.95, 0.8, -0.3 + 0.6 * g.random(), from ? { from } : {}); from = n; w += 1 + Math.floor(g.random() * 2); }
      } else if (on("counter", ["groove", "breakdown", "lift"]) && tuneNotes.length >= 2 && lr.random() < lock) {
        // the tune rests at the bar's end: the counter-line answers its last two notes, turned over, on the chord's tones
        const [end, room] = gapAfter();
        if (room >= 1.25) {
          const last2 = tuneNotes.slice(-2).map(([, , n]) => n), tones = chord.slice(1).map((n) => n + (R.counter === "bell" ? 12 : 0)), step = last2[0] - last2[1];
          const near = (x) => tones.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a), tones[0]);
          const b0 = Math.ceil((end + 0.25) * 2) / 2, len = Math.min(1, (4 - b0) / 2);
          let n1 = near(last2[1]), n2 = near(last2[1] + (step || 2)); if (n2 === n1) n2 = tones[(tones.indexOf(n1) + 1) % tones.length];
          put(T(b0), R.counter, n1, len * beat * 0.95, 0.75, -0.3); put(T(b0 + len), R.counter, n2, len * beat * 0.95, 0.7, -0.25, { from: n1 });
        }
      }
      if (on("driver", ["groove", "lift"])) {
        if (R.driver === "computer") {                 // bleeps in 16ths, pitched by the logistic map at the edge of chaos
          for (let q = 0; q < 16; q++) {
            L.x = 3.86 * L.x * (1 - L.x);
            const hit = ons.some((o) => Math.abs(o - q / 4) < 1e-6);            // it speaks up with the tune's notes
            if (L.x > 0.35 || (hit && lr.random() < lock)) put(T(q / 4), "computer", chord[Math.floor(L.x * chord.length) % chord.length] + 24, 0.1, (0.5 + 0.4 * L.x) * (hit ? 1 + 0.4 * lock : 1 - 0.2 * lock), Math.sin(q * 1.3) * 0.5, { x: L.x });
          }
        } else if (R.driver === "pulsar") {             // it spins down through the song, skipping more pulses as it goes
          const step = Math.min(3, Math.floor(L.pulses++ / 16)), spin = [L.spin, L.spin / 2, L.spin / 2, L.spin / 4][step] || 1;
          put(0, "pulsar", 60, 4 * beat, 0.85, 0, { beat, spin: Math.max(0.5, spin), dm: L.dm, nulls: 0.04 + 0.12 * step });
        } else put(0, R.driver, chord[0], 4 * beat, 0.85, 0, { chord, beat });
      }
      if (on("euclid", ["groove", "lift", "breakdown"])) {   // the Euclid arp: k hits spread evenly over 16 steps, a dotted echo
        const e = R.euclid, raw = D.weird.euclid(k === "breakdown" ? Math.max(3, e.k - 2) : e.k, 16);
        // turned (its hits kept evenly spread) to land with the kick and the tune as well as it can
        const want = new Set([...kicks, ...ons].map((b) => Math.round(b * 4)));
        let best = 0, bestScore = -1; for (let rot = 0; rot < 16; rot++) { let sc = 0; for (let q = 0; q < 16; q++) if (raw[(q + rot) % 16] && want.has(q)) sc++; if (sc > bestScore) { bestScore = sc; best = rot; } }
        const rot = lr.random() < lock ? best : 0, pat = raw.map((_, q) => raw[(q + rot) % 16]);
        pat.forEach((hit, q) => {
          if (!hit) return;
          const note = chord[(q * 3 + e.seat) % chord.length] + e.oct, v = (q % 4 ? 0.62 : 0.85) * fade, pan = q % 2 ? 0.3 : -0.3;
          put(T(q / 4), "euclidpluck", note, beat * 0.25, v, pan);
          put(T(q / 4) + 0.75 * beat, "euclidpluck", note, beat * 0.25, v * 0.35, -pan);
        });
      }
      if (on("keys", ["groove", "lift"])) for (const hb of (lr.random() < lock ? [...new Set([0, ...kicks.filter((b) => b > 0 && b < 3.5)])].slice(0, 3) : [0, 1.5])) chord.forEach((m, j) => put(T(hb) + 0.004 * j, "besselkeys", m, beat, 0.6 * fade, (j - 1.5) * 0.3));
      if (on("cheb", ["intro", "breakdown", "outro"])) chord.forEach((m, j) => put(0.01 * j, "chebyshev", m, 4 * beat * 0.97, 0.6 * fade, (j - 1.5) * 0.35));
      if (R.riser && i === Math.max(0, s.bars - 2) && song.plan.length && song.plan[0].kind === "lift") {   // up into the lift
        const nx = song.plan[0], root = ((nx.mode === "major" ? this.tonic : this.tonic + 9) + (nx.shift || 0) + nx.prog[0][0]) % 12;
        if (R.riser === "merger") put(0, "merger", 28 + D.mod(root - 28, 12), (s.bars - i) * 4 * beat, 0.85, 0, { beat, q: L.q });   // its ringdown is the lift's root
        else put(0, "shepard", 60, (s.bars - i) * 4 * beat, 0.8, 0);
      }
      if (R.toms && last && full) for (let j = 0; j < 6; j++) put(T(2.5 + j * 0.25), "chirptom", 52 - 2 * j, 0.4, 0.85, 0.5 - 0.2 * j);
      if (R.kit && full && s.drums) {
        if (R.kit.includes("heart")) for (const kb of kicks) put(T(kb), "heart", 40, 0.4, 0.8, 0);
        if (R.kit.includes("crumple")) for (const b of [1, 3]) put(T(b) + 0.004, "crumple", 60, 0.25, 0.7 + 0.3 * g.random(), 0);
        if (R.kit.includes("bubble")) for (let q = 0; q < 16; q++) {   // bubbling up with the tune's notes, and a few between
          const hit = tuneNotes.length && ons.some((o) => Math.abs(o - q / 4) < 1e-6);
          if (g.random() < (hit ? 0.35 + 0.6 * lock : 0.35 * (1 - 0.6 * lock))) put(T(q / 4), "bubble", chord[Math.floor(g.random() * chord.length)] + 24 + (g.random() < 0.3 ? 12 : 0), 0.12, 0.5 + 0.5 * g.random(), 0);
        }
      }
      let stutter = false;
      if (R.candy) {
        if (R.candy.includes("bounce") && last && (k === "groove" || k === "breakdown") && g.random() < 0.7) put(T(2), "bounce", 60, 1.6, 0.8, 0);
        if (R.candy.includes("ice") && (k === "groove" || k === "breakdown") && g.random() < 0.3) put(T(tuneNotes.length && lr.random() < lock ? Math.min(3.5, Math.ceil(gapAfter()[0] * 2) / 2) : Math.floor(g.random() * 8) / 2), "ice", 60, 1, 0.8, 0, { h: L.iceH, beat });
        if (R.candy.includes("doppler") && i === 0 && (k === "groove" || k === "lift") && g.random() < 0.6) put(0, "doppler", chord[0], 3, 0.8, 0, { chord: chord.map((n) => n + 12) });
        if (R.candy.includes("stutter") && last && full && g.random() < 0.7) stutter = true;
      }
      return { events: out, stutter };
    }

    /* The countermelody: a second line under the tune, playing with it (the ensemble's counter-line answers in its
       gaps; this one sounds at the same time). Slower than the tune (a note a half bar, or a bar in the odd meters), on
       the chord's tones, a third, sixth or tenth under the tune's note where they meet, moving against it (the tune
       climbs, it falls), by step where it can, never a unison, fifth or octave with the tune. It comes in when a tune
       comes round again (its second time, and the lift), so the song builds, played by the song's other lead.
       Some songs have it, some don't (its own randomness, crng, so the rest of the song is the same either way). */
    countermelody(s, i, song, at, beat, tones, tuneW) {
      const g = this.crng, M = this.meter || { n: 4 };
      if (song.cm === undefined) {
        const other = song.leads.find((x) => x !== s.leadInst && x !== "guitar") || null;
        song.cm = this.energy > 0.08 && !this.flavour && other && g.random() < 0.55 ? { inst: other, last: null } : null;
      }
      const C = song.cm;
      if (!C || !(s.kind === "lift" || (s.kind === "groove" && Math.floor(i / 4) % 2 === 1)) || !tuneW.length) { if (C) C.last = null; return []; }
      const u = 4 / M.n, anchors = M.n === 4 && !M.group ? [0, 2] : M.group ? [0, 1.5, 3] : [0], out = [];
      const pcs = tones.map((n) => mod(n, 12));
      const sounding = (b) => { const on = tuneW.filter(([t, len]) => t <= b + 1e-6 && t + len > b + 1e-6); return on.length ? on[on.length - 1] : tuneW.find(([t]) => t > b && t < b + 1) || null; };
      let prevT = C.lastTune;
      anchors.forEach((b, k) => {
        const end = k + 1 < anchors.length ? anchors[k + 1] : 4, hit = sounding(b);
        if (!hit) return;
        const tn = hit[2], up = prevT === undefined || prevT === null ? 0 : Math.sign(tn - prevT);
        let best = null, bestScore = -1e9;
        for (let n = tn - 17; n <= tn - 3; n++) {
          if (!pcs.includes(mod(n, 12))) continue;
          const iv = mod(tn - n, 12);
          if (iv === 0 || iv === 7) continue;                       // no unison, octave or fifth with the tune
          let score = [3, 4, 8, 9].includes(iv) ? 2.5 : iv === 5 ? 0 : -2;   // thirds and sixths (and tenths); a fourth will do; never a second's rub
          if (C.last !== null) {
            const step = n - C.last;
            score -= Math.abs(step) * 0.25;                         // by step where it can
            if (up && Math.sign(step) === -up) score += 1.2;        // against the tune
            if (up && Math.sign(step) === up) score -= 0.6;
          } else score -= Math.abs(tn - 9 - n) * 0.1;                // it starts about a sixth under
          score += g.uniform(0, 0.3);
          if (score > bestScore) { bestScore = score; best = n; }
        }
        if (best === null || [1, 2, 10, 11].includes(mod(tn - best, 12))) { C.last = null; return; }   // (no chord tone sits well under it: it rests)
        const t = at(b, 0, 0.002, g), dur = (end - b) * beat * 0.92;
        const x = ev(t, C.inst, best, dur, 0.5 * (s.kind === "lift" ? 1 : 0.85), -0.25);
        if (C.inst === "orch" && song.orch) { const O = song.orch; while (x.note < O.lo) x.note += 12; x.opt = orchOpt(O, this.style < 0.45); if (this.style < 0.45) x.vel *= 0.8; }   // the countermelody, behind the tune
        out.push(x); C.last = best; prevT = tn;
      });
      C.lastTune = prevT;
      return out;
    }

    /* A person in the room (vocal.js): in some songs someone hums (and, once they're good, whistles, whispers, sings
       a vowel over the chords or beatboxes: VOX_READY), in some of its sections. Never always the tune: a hum may carry it, or harmonise a third or a sixth
       under it, or answer its phrases in their gaps. Their own randomness (vrng), so they don't reshuffle the song. */
    voices(s, i, song, beat, evs, tuneNotes, voicing) {
      const g = this.vrng, st = this.style, e = this.energy;
      if (song.vox === undefined) {
        const W = { hum: 3, whistle: st < 0.7 ? 1.6 : 0.4, vowels: 0.8 + 2 * st, whispers: 0.8, mouth: st < 0.6 && e > 0.2 ? 1.4 : 0.2 };
        const ks = Object.keys(W).filter((k) => VOX_READY.includes(k)), kind = g.choices(ks, ks.map((k) => W[k]));
        const role = kind === "hum" ? g.choices(["carry", "harmony", "answer"], [0.3, 0.4, 0.3]) : kind === "whistle" ? g.choice(["carry", "answer"])
          : kind === "whispers" ? "answer" : kind === "vowels" ? g.choices(["chords", "carry"], [0.75, 0.25]) : "beat";
        const chance = this.flavour ? 0 : VOX_CHANCE * (st < 0.7 ? 1 : 0.4);   // (not in a flavour's own band)
        song.vox = g.random() < chance ? { kind, role, vowel: g.choice(["oo", "oh", "ah"]), seed: g.randint(1, 999999), every: g.uniform(0.45, 0.85),
          swap: kind === "mouth" && g.random() < 0.45, singers: g.randint(3, 6), soft: g.uniform(1.7, 2.3) } : null;
        this.voxPrev = [];
      }
      const V = song.vox, prev = this.voxPrev || [];
      this.voxPrev = tuneNotes;
      if (!V) return { evs, name: null };
      if (s.vox === undefined) s.vox = g.random() < V.every;
      if (!s.vox) return { evs, name: null };
      const out = [], at = (b) => b * beat, opt = (o) => Object.assign({ seed: V.seed, vowel: V.vowel }, V.kind === "vowels" ? { singers: V.singers, soft: V.soft } : {}, o);
      const line = (notes, inst, shift, vel, pan) => {      // notes [t, dur, note]: sung one after another, gliding when close
        let end = -9, from = null;
        for (const [t, d, n] of notes) {
          let m = n + shift; if (inst === "hum") { while (m > 69) m -= 12; while (m < 45) m += 12; } else if (inst === "vowels") { while (m > 76) m -= 12; while (m < 55) m += 12; }
          const gap = t - end;
          out.push(Object.assign(ev(t, inst, m, d, vel * (0.9 + 0.2 * g.random()), pan), { opt: opt(gap < 0.25 ? { from, gap } : {}) }));
          from = m; end = t + d;
        }
      };
      const echo = (notes, start, room) => {                  // the last few notes again, a little later, in the room left
        const last = notes.slice(-3);
        if (!last.length || room < 0.7 * beat) return [];
        const t0 = last[0][0], span = last[last.length - 1][0] + last[last.length - 1][1] - t0, k = Math.min(1, room / Math.max(span, 1e-3));
        return last.map(([t, d, n]) => [start + (t - t0) * k, d * k, n]);
      };
      const bar = at(4);
      if (V.kind === "vowels" && (V.role === "chords" || !tuneNotes.length)) {   // (a choir with no tune to carry holds the chords)
        const ns = voicing.filter((n) => n >= 50 && n <= 76).slice(-3);
        for (const [k, n] of ns.entries()) out.push(Object.assign(ev(0, "vowels", n, bar * 0.98, 0.42, [-0.35, 0.35, 0][k % 3]), { opt: opt({}) }));
      } else if (V.kind === "mouth") {
        const DR = new Set(["kick", "snare", "hat", "rim", "shaker"]), drums = evs.filter((x) => DR.has(x.inst));
        if (drums.length && V.swap) {                        // the kit steps out and the person beatboxes its part
          evs = evs.filter((x) => !DR.has(x.inst));
          for (const [h, x] of drums.entries()) out.push(Object.assign(ev(x.t, x.inst === "kick" ? "mkick" : x.inst === "snare" || x.inst === "rim" ? "msnare" : "mhat", 60, 0.2, x.vel * 0.9, x.inst === "kick" ? 0 : 0.1), { opt: opt({ hit: h + 8 * i }) }));
        } else if (!drums.length) {                           // no drums here: boom, ts, pf, ts
          const P = [[0, "mkick", 0.9], [0.5, "mhat", 0.5], [1, "msnare", 0.8], [1.5, "mhat", 0.5], [2, "mkick", 0.85], [2.5, "mkick", 0.6], [2.5, "mhat", 0.4], [3, "msnare", 0.8], [3.5, "mhat", 0.5]];
          for (const [h, [b, k, v]] of P.entries()) out.push(Object.assign(ev(at(b), k, 60, 0.2, v, 0.05), { opt: opt({ hit: h + 9 * i }) }));
        }
      } else if (V.role === "carry") line(tuneNotes, V.kind, 0, V.kind === "hum" ? 0.55 : 0.5, -0.18);
      else if (V.role === "harmony") {                        // a third or a sixth under each note: the chord's tone nearest there
        const pcs = new Set(voicing.map((n) => ((n % 12) + 12) % 12));
        line(tuneNotes.map(([t, d, n]) => {
          for (const iv of [3, 4, 8, 9, 5]) if (pcs.has((((n - iv) % 12) + 12) % 12)) return [t, d, n - iv];
          return [t, d, n - 5];
        }), V.kind, 0, 0.42, -0.22);
      } else if (V.role === "answer") {                     // in the tune's gaps: the end of its last phrase, back
        const end = tuneNotes.length ? Math.max(...tuneNotes.map(([t, d]) => t + d)) : 0, first = tuneNotes.length ? Math.min(...tuneNotes.map(([t]) => t)) : bar;
        let notes = [];
        if (first >= at(1.25) && prev.length) notes = echo(prev, at(0.25), first - at(0.4));          // the last bar's phrase, before this one's
        else if (tuneNotes.length && end <= at(3.25)) notes = echo(tuneNotes, end + at(0.2), bar - end - at(0.3));
        line(notes, V.kind, V.kind === "hum" ? -12 : 0, V.kind === "whispers" ? 0.6 : 0.45, -0.25);
      }
      return { evs: evs.concat(out), name: out.length ? VOX_NAMES[V.kind] : null };
    }

    /* breaths, gasps and moans (gestures.js): before a phrase of the tune starts, now and then, as a person would; what
       kind, and their colour, from the song's character (near the breath dial). Their own randomness (grng), so moving
       the dial doesn't reshuffle the song. */
    gestures(s, i, last, song, beat, tuneNotes, voicing = []) {
      const g = this.grng, out = [];
      if (!this.gestureSong || this.gestureSong.song !== song) {
        const c = Math.min(0.7, Math.max(0, 0.7 * this.breath + 0.12 * g.normal()));
        this.gestureSong = { song, c, dark: 5 * (1 - c / 0.7) * (0.6 + 0.4 * g.random()), flicker: 0.4 + 0.6 * (c / 0.7) };
        const sw = synthness(this.style);             // the synthwave end: often through the vocoder, onto the chord
        this.gestureSong.vocode = sw > 0 && g.random() < 0.75 * sw;
      }
      const S = this.gestureSong, bar0 = this.clockS;
      const pick = (note) => {                          // what comes before this phrase (null: nothing, this time)
        const x = g.random(), c = S.c;
        if (x < 0.3) return null;
        const seed = Math.trunc(g.random() * 1e9), base = { seed, dark: S.dark, flicker: S.flicker };
        if (x < 0.3 + 0.45 * c * c) { const dur = 0.9 + 0.35 * g.random(); return { kind: "moan", lead: dur * 0.95, dur, note, opt: { ...base, glide: -(150 + 200 * g.random()) } }; }
        if (x < 0.3 + 0.45 * c * c + 0.1 + 0.35 * c) return { kind: "gasp", lead: 0.3, dur: 0.8, note, opt: { ...base, strength: 0.3 + 0.4 * g.random() } };
        const dur = 0.5 + 0.3 * g.random();
        return { kind: "breath", lead: dur * 0.85, dur, note, opt: base };
      };
      const place = (gest, tAbsNote) => {
        if (!gest) return;
        const t = tAbsNote - gest.lead - bar0;
        if (t < 0) return;                              // too early for this bar (the bar before had its chance)
        const e2 = ev(t, gest.kind, gest.note, gest.dur, 1.0, 0.12 * (g.random() * 2 - 1));
        e2.opt = gest.opt;
        if (S.vocode && voicing.length) { e2.inst = "vocoded"; e2.opt = { ...gest.opt, kind: gest.kind, vocode: voicing.slice() }; }
        out.push(e2);
      };
      for (const [t, len, note] of tuneNotes) {
        const abs = bar0 + t;
        if (abs - this.lastTuneEnd > 0.3 && !(this.gestureNext && t < 0.6 * beat)) place(pick(note), abs);
        this.lastTuneEnd = abs + len;
      }
      this.gestureNext = false;
      // the next bar's first phrase, if it starts too soon for its gesture to fit there: its gesture comes now
      if (!last && s.tune) {
        const k = i + 1, cell = song.phrases[s.tune + (Math.floor(k / 4) % 2 ? "2" : "")][k % 4];
        if (cell.length && !(s.kind === "breakdown" && k === s.bars - 1)) {
          const t1 = this.clockS + 4 * beat + cell[0][0] * beat;
          if (t1 - this.lastTuneEnd > 0.3 && cell[0][0] * beat < 1.1) { place(pick(cell[0][2]), t1); this.gestureNext = true; }
        }
      }
      return out;
    }

    bassline(at, beat, s, kicks, root, nxt, tonic, full) {
      const st = this.style, e = this.energy, song = this.song;
      const low = (n) => 36 + (n % 12) - (36 + (n % 12) > 43 ? 12 : 0);
      const base = low(root);
      const sw = synthness(st);
      const bs = song.bass.style || "pump";
      if (sw > 0.5 && e > 0.25 && full && bs !== "pump") {   // the song's own bass: octaves, syncopation, long notes, a gallop
        const fifth = base + 7 <= 47 ? base + 7 : base - 5;
        const H = { octave: range(8).map((k) => [k * 0.5, base + (k % 2 ? 12 : 0), 0.42, k % 2 ? 0.65 : 0.85]),
          sync: [[0, base, 0.7, 0.9], [0.75, base, 0.5, 0.7], [1.5, base + 12, 0.4, 0.7], [2.5, base, 0.7, 0.85], [3.25, fifth, 0.5, 0.7]],
          long: [[0, base, 1.9, 0.9], [2, nxt && low(nxt[0]) !== base ? fifth : base, 1.9, 0.75]],
          gallop: range(4).flatMap((k) => [[k, base, 0.45, 0.9], [k + 0.5, base, 0.2, 0.6], [k + 0.75, k % 2 ? base + 12 : base, 0.2, 0.65]]) }[bs];
        return H.map(([b, note, len, v]) => ev(at(b, 0.0, 0.001), "bass", note, len * beat, v));
      }
      if (sw > 0.5 && e > 0.25 && full) {             // the synthwave bass: it pumps, 8ths (16ths when it drives), an octave up each beat's end
        const steps = e > 0.72 ? 16 : 8, len = 4 / steps;
        return range(steps).map((k) => ev(at(k * len, 0.0, 0.001), "bass",
          base + (steps === 16 ? (k % 4 === 3 ? 12 : 0) : (k % 2 === 1 && k % 4 === 3 ? 12 : 0)), beat * len * 0.8,
          (k % (steps / 4) === 0 ? 0.9 : 0.7)));
      }
      if (st > 0.7 && e > 0.35 && full) {
        return range(8).map((k) => ev(at(k * 0.5, 0.0, 0.001), "bass", base + (k % 4 === 3 && e > 0.7 ? 12 : 0), beat * 0.42,
          0.75 + 0.1 * (k % 2 === 0 ? 1 : 0)));
      }
      if (!full || e <= 0.3) return [ev(at(0, 0.0, 0.002), "bass", base, beat * (full ? 3.0 : 3.5), 0.75)];
      const hits = [[0.0, base]];
      kicks.filter((k) => k >= 1.5).slice(0, 2).forEach((k, n) => {
        const alt = song.bass.alt[n];
        hits.push([k, alt === 12 && base <= 38 ? base + 12 : alt === 7 ? (base + 7 <= 43 ? base + 7 : base - 5) : base]);
      });
      const walk = song.bass.walk && e > 0.35 && nxt !== null && low(nxt[0]) !== base && hits[hits.length - 1][0] < 3.25;
      if (walk) {
        const scale = new Set((s.mode === "major" ? MAJOR : MINOR).map((x) => (tonic + x) % 12));
        const goal = low(nxt[0]);
        const ways = song.bass.from === "below" ? [-2, -1, 2, 1] : [2, 1, -2, -1];
        const d = ways.find((d) => scale.has(mod(goal + d, 12)));
        hits.push([3.5, d !== undefined ? goal + d : goal - 1]);
      }
      return hits.map(([b, note], n) => {
        const until = n + 1 < hits.length ? hits[n + 1][0] : 4.0;
        const stepping = walk && n === hits.length - 1;
        return ev(at(b, 0.0, 0.002), "bass", note, Math.min(until - b, 2.5) * beat * (stepping ? 0.85 : 0.92),
          n === 0 ? 0.85 : stepping ? 0.55 : 0.7);
      });
    }

    guitarPart(at, beat, voicing, how, e, fade, root, quality) {
      const r = this.r, out = [];
      let shapes = guitarShapes(root % 12, quality);
      if (!shapes.length) shapes = [[0, voicing.slice().sort(numeric)]];
      const [pos, shape] = minBy(shapes.slice(0, 5).map((ps, k) => [ps, k]), ([ps, k]) => [k * 0.6 + Math.abs(ps[0] - this.fret) * 0.5, 0])[0];
      this.fret = pos;
      const strings = shape.slice(1), low = shape[0];
      if (how === "pick") {
        const four = [low, strings[strings.length - 3], strings[strings.length - 2], strings[strings.length - 1]];
        const n = (this.meter || { n: 4 }).n, u = 4 / n;
        range(2 * n).map((k) => this.song.pick[k % 8]).forEach((which, k) => {
          if (which === null || (e < 0.35 && k % 2)) return;
          const t = at(k * u / 2, 0.0, 0.004);
          out.push(ev(t, "guitar", four[which], beat * 1.4, (k % 4 === 0 ? 0.55 : 0.4) * fade * (0.95 + r.random() * 0.1), -0.2 + 0.1 * (k % 4)));
        });
      } else {
        const n = (this.meter || { n: 4 }).n, u = 4 / n;
        const hits = n === 2 ? (e > 0.45 ? [[0, 1], [u, -1]] : [[0, 1]]) : n === 3.5 ? (e > 0.45 ? [[0, 1], [u, -1], [2 * u, 1], [3 * u, -1]] : [[0, 1], [2 * u, 1]]) : n === 3 ? (e > 0.45 ? [[0, 1], [u, -1], [2 * u, -1]] : [[0, 1]]) : n === 5 ? (e > 0.45 ? [[0, 1], [1.5 * u, -1], [3 * u, 1], [4 * u, -1]] : [[0, 1], [3 * u, 1]])
          : e > 0.45 ? [[0, 1], [1.5, -1], [2.5, 1], [3, -1]] : [[0, 1], [2, 1]];
        for (const [b, way] of hits) {
          const notes = way > 0 ? [low].concat(strings) : strings.slice().reverse().slice(0, 3);
          const t0 = at(b, 0.0, 0.004);
          notes.forEach((note, n) => {
            out.push(ev(t0 + n * (way > 0 ? 0.011 : 0.008), "guitar", note, beat * 1.2, (way > 0 ? 0.42 : 0.28) * fade * (0.95 + r.random() * 0.1), 0.15));
          });
        }
      }
      return out;
    }

    voice(tones, root, quality) {
      let shape = has(VOICING, quality) ? VOICING[quality] : null;
      if ((quality === "m7" || quality === "m9") && !this.key.has((root + 2) % 12)) shape = [0, 3, 7, 10];
      const pcs = shape ? sortedSet(shape.map((i) => (root + i) % 12)) : sortedSet(tones.map((t) => t % 12));
      const prior = this.voicing.slice();
      const center = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 58;
      let best = null, bestScore = 1e9;
      for (let k = 0; k < pcs.length; k++) {
        const order = pcs.slice(k).concat(pcs.slice(0, k));
        for (let base = 45; base < 66; base++) {
          if (base % 12 !== order[0]) continue;
          const stack = [base];
          for (const pc of order.slice(1)) {
            let n = stack[stack.length - 1] + 1;
            while (n % 12 !== pc) n++;
            stack.push(n);
          }
          let semi = false;
          for (let g = 1; g < stack.length; g++) if (stack[g] - stack[g - 1] === 1) semi = true;
          if (stack[0] < 50 || stack[stack.length - 1] > 74 || semi) continue;
          const mean = stack.reduce((a, b) => a + b, 0) / stack.length;
          // Keep each keyboard voice near its previous note; register and compactness break ties.
          const motion = prior.length ? stack.reduce((sum, n, j) => sum + Math.abs(n - prior[Math.min(j, prior.length - 1)]), 0) / stack.length : 0;
          const score = motion * 0.9 + Math.abs(mean - center) * 0.65 + Math.abs(mean - 59) * 0.35
            + (stack[stack.length - 1] - stack[0]) * 0.05;
          if (score < bestScore) { best = stack; bestScore = score; }
        }
      }
      this.voicing = best || pcs.map((p) => 60 + p).sort(numeric);
      return this.voicing;
    }

    drums(at, i, s, kicks, onlyHats = false, lean = null) {
      const r = this.r, e = this.energy, kit = this.song.kit, out = [];
      const last = i === s.bars - 1;
      const flow = this.flowness, wild = this.wildness;
      let turn = last ? "drop" : i % 4 === 3 && (i % 8 === 7 || e > 0.6) ? kit.turn : null;
      if (flow > 0.5 && !(last && i % 8 === 7)) turn = null;                       // flow: the groove just keeps going
      else if (wild > 0 && turn === null && i % 2 === 1 && r.random() < wild * 0.6) turn = r.random() < 0.5 ? "fill" : "pickup";   // wild: fills everywhere
      const hats = (kit.hatList || HATS[kit.hat]).filter(([b]) => !(turn === "drop" && b >= 3));
      if (onlyHats) {
        if ((s.kind === "intro" && i < s.bars - 2) || (s.kind === "outro" && i >= 2)) return [];
        return hats.filter(([b]) => !(last && b >= 3)).map(([b, v]) => ev(at(b, 0.0, 0.004), kit.hat_inst, 60, 0.25, v * 0.6 * kit.soft));
      }
      kicks.forEach((b, n) => {
        if (!(turn === "drop" && b >= 2.5)) out.push(ev(at(b, 0.0, 0.0015), "kick", 60, 0.25, kit.kick_vel * (n === 0 ? 1.0 : 0.85)));
      });
      for (const b of kit.backs || [1, 3]) out.push(ev(at(b, kit.late, 0.002), kit.back, 60, 0.25, kit.back_vel));
      for (const b of kit.ghost) if (turn === null) out.push(ev(at(b, 0.0, 0.003), "snare", 60, 0.25, 0.2));
      const u = 4 / (this.meter || { n: 4 }).n, and = 4 - u / 2, a = 4 - u / 4;   // the last beat's 8th and 16th
      if (turn === "pickup") {
        if (!kicks.includes(and)) out.push(ev(at(and, 0.0, 0.0015), "kick", 60, 0.25, kit.kick_vel * 0.7));
        out.push(ev(at(a, 0.0, 0.003), kit.back, 60, 0.25, kit.back_vel * 0.35));
      } else if (turn === "fill") {
        for (const [b, v] of [[and, 0.28], [a, 0.4]]) out.push(ev(at(b, 0.0, 0.003), "snare", 60, 0.25, v));
      }
      for (const [b, v] of hats) {
        const t = at(b, 0.0, 0.004);
        const with_ = lean ? (lean.on.has(b) ? 1 + 0.3 * lean.L : 1 - 0.1 * lean.L) : 1;   // leaning on the tune's notes
        out.push(ev(t, kit.hat_inst, 60, 0.25, v * kit.soft * with_ * (0.95 + r.random() * 0.1)));
      }
      return out;
    }

    arp(beat, voicing, e) {
      const notes = voicing.slice().sort(numeric);
      const u = 4 / (this.meter || { n: 4 }).n, step = e > 0.6 ? u / 4 : u / 2;
      const pattern = notes.concat(notes.slice(1, -1).reverse());
      return range(Math.round(4 / step)).map((k) => ev(k * step * beat, "arp", pattern[k % pattern.length], step * beat * 0.8, 0.3, 0.35 * (k % 2 ? 1 : -1)));
    }
  }

  Object.assign(D, { NOTE_NAMES, MAJOR, MINOR, QUALITY, FAMILIES, VOICING, TUNING, guitarShapes, LEADS, COMPS, WEIGHT, NAMES,
    PRESETS, MOODS, NO_MOOD, KICKS, HATS, midiHz, familyWeights, styleName, Composer });
})(globalThis.DUSK = globalThis.DUSK || {});
