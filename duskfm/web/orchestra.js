/* The orchestra: twelve instruments as points in one space of numbers, so any blend of them plays too (half cello,
   half trombone is a real instrument here, not two playing at once).

   Each recipe is the median of many notes (57 to 352 each) from the University of Iowa's instrument recordings
   (theremin.music.uiowa.edu/MIS.html; the tenor sax's from the Good-sounds dataset, UPF, zenodo.org/records/820937:
   its soft and loud colours step from its measured mf as the alto's do, and it plays with the alto's vibrato),
   measured, never shipped: no single note can be rebuilt from them.
   - pp_low .. ff_high: the harmonics' level wherever they fall, in third-octave bands 63 Hz .. 16 kHz, as a density
     (each harmonic's power over the spacing between harmonics, dB from the loudest band), so a body's resonance reads
     the same under a low note's many harmonics as under a high note's few: what makes a cello a cello whatever note it
     plays. One for each loudness (pp, mf, ff) in each half of its range (low, high: centred on the MIDI notes regLow
     and regHigh), since an instrument's colour moves with both. Where no harmonic was measured (below the lowest
     note, above the top, or where it was lost in the room's hiss), the nearest band falls 6 dB an octave.
   - even: how much quieter the 2nd, 4th and 6th harmonics are than their neighbours, in the low notes (a clarinet's
     -20 dB: its hollow sound). noise_low, noise_high: the air between the harmonics (bow, breath, and the top
     octaves, where harmonics crowd together), band by band, dB against the harmonics there. body: the fine detail the
     bands smooth away, in twelfth-octave steps (a violin's jagged resonances), which a vibrato sweeps the harmonics
     across. shimLow, shimMid, shimHigh: how much a held note's sound wavers (dB) under 1 kHz, 1-4 kHz and above.
     attack and release: seconds to within 6 dB of full, and from the end to -30 dB. tiltA, tiltR: how much darker it
     is as it swells in and as it dies away, per 10 dB softer (below 0: brighter, a bow's bite). jitter and wander: a
     steady player's pitch, never quite still (cents: fast, and slow). vibRate (Hz), vibDepth (cents): the vibrato of
     recordings made with it (the sax's, the trumpet's, the flute's; opt.vibrato adds a player's to any), and
     vibTrem (dB) and vibBright (octaves), per 10 cents of it: how much a breath or lip vibrato also swells and
     brightens. Each movement was set by rendering notes and measuring them as the recordings were measured.
   A timbre is a recipe, a blend ({ cello: 0.5, trombone: 0.5 }) or a vector (vector() / fromVector(): every number
   in one array, VECTOR_LENGTH long, for exploring the space). The blend is of the numbers, band by band in dB. */
(function (D) {
  "use strict";
  const { SR } = D, TAU = 2 * Math.PI, F = (n) => new Float64Array(n);
  const BANDS = [63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000,
    6300, 8000, 10000, 12500, 16000];
  const LB = BANDS.map(Math.log2);
  const RECIPES = {
    violin: { n: 288, lo: 56, hi: 102, regLow: 68.9, regHigh: 84.0, even: 1.2, attack: 0.42, release: 0.705, vibRate: 4.14, vibDepth: 0.0, shimLow: 0.29, shimMid: 0.38, shimHigh: 0.71, jitter: 3.125, wander: 1.721, tiltA: -0.003, tiltR: 0.143, vibTrem: 0.0, vibBright: 0.0,
      pp_low: [-14,-12,-10,-8,-6,-4,-2,0,0,-2,-4,-7,-12,-14,-16,-19,-23,-29,-34,-47,-58,-68,-71,-74,-78],
      mf_low: [-14,-12,-10,-8,-6,-4,-2,0,0,-1,-4,-7,-10,-13,-12,-12,-16,-21,-26,-35,-47,-50,-57,-67,-73],
      ff_low: [-14,-12,-10,-8,-6,-4,-2,0,0,-1,-4,-5,-8,-13,-11,-10,-10,-17,-18,-28,-37,-48,-54,-57,-71],
      pp_high: [-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-3,-5,-6,-6,-8,-11,-18,-24,-34,-41,-48,-55,-61],
      mf_high: [-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-2,-3,-3,-5,-7,-13,-18,-26,-33,-39,-43,-50],
      ff_high: [-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-4,-4,-6,-5,-7,-11,-14,-20,-26,-30,-36,-44,-46],
      noise_low: [-92,-88,-84,-80,-76,-72,-68,-64,-63,-67,-69,-60,-63,-62,-58,-53,-52,-46,-43,-38,-33,-28,-24,-19,-15],
      noise_high: [-110,-106,-102,-98,-94,-90,-86,-82,-78,-74,-70,-66,-62,-70,-67,-60,-56,-59,-56,-52,-46,-42,-36,-33,-30],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,2,2,3,-2,-8,-4,3,3,-1,0,6,8,8,6,2,0,0,2,4,0,-3,-2,0,1,0,-1,-1,-1,1,3,3,2,1,1,1,0,-1,0,-1,-1,1,0,-2,-1,0,0,0,0,0,0,0,0,-1,-1,-1,0,0,0,0,0,0,0,0,1] },
    cello: { n: 352, lo: 38, hi: 79, regLow: 50.2, regHigh: 65.5, even: -0.3, attack: 0.435, release: 0.46, vibRate: 3.17, vibDepth: 0.0, shimLow: 0.09, shimMid: 0.24, shimHigh: 0.58, jitter: 1.347, wander: 1.256, tiltA: -0.079, tiltR: 0.518, vibTrem: 0.0, vibBright: 0.0,
      pp_low: [-10,-8,-4,-1,0,0,-2,-4,-8,-12,-14,-10,-16,-19,-21,-23,-34,-48,-54,-63,-64,-64,-73,-74,-76],
      mf_low: [-8,-6,-4,-2,-1,0,-1,-3,-5,-9,-11,-6,-10,-11,-14,-14,-25,-39,-47,-53,-55,-60,-72,-70,-74],
      ff_low: [-7,-5,-3,-2,-1,0,-2,-3,-4,-8,-9,-6,-8,-9,-10,-11,-21,-33,-40,-48,-50,-53,-67,-65,-68],
      pp_high: [-12,-10,-8,-6,-4,-2,0,0,0,-2,-3,-3,-4,-7,-10,-9,-18,-28,-39,-46,-50,-54,-65,-69,-73],
      mf_high: [-12,-10,-8,-6,-4,-2,0,-1,0,0,0,-1,-2,-4,-4,-4,-15,-22,-32,-38,-41,-46,-60,-59,-69],
      ff_high: [-13,-11,-9,-7,-5,-3,-1,0,0,0,-1,-2,-3,-4,-4,-4,-10,-20,-28,-36,-37,-44,-52,-54,-61],
      noise_low: [-71,-67,-63,-66,-68,-59,-66,-63,-59,-57,-55,-53,-50,-44,-40,-38,-34,-29,-25,-20,-16,-14,-10,-10,-9],
      noise_high: [-96,-92,-88,-84,-80,-76,-72,-68,-64,-65,-67,-63,-62,-56,-54,-54,-49,-46,-40,-36,-32,-29,-25,-19,-15],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-1,-2,-1,4,8,7,4,3,2,1,0,3,2,0,1,1,0,4,6,-1,-3,2,3,1,-1,-2,-1,1,2,2,2,2,3,0,-3,-2,0,0,-2,-4,-2,0,1,1,1,0,0,-1,-1,0,1,0,-1,0,-1,-1,-1,0,-1,-1,0,-1,-1,0,0,-1,-2,-2,-1,-1,-2,-1,0,0,0,1,1,1,1,1,1] },
    flute: { n: 114, lo: 59, hi: 96, regLow: 68.0, regHigh: 87.2, even: -0.9, attack: 0.155, release: 0.235, vibRate: 4.79, vibDepth: 12.9, shimLow: 0.8, shimMid: 1.29, shimHigh: 1.56, jitter: 1.0, wander: 1.0, tiltA: 0.1, tiltR: 0.356, vibTrem: 1.572, vibBright: 0.072,
      pp_low: [-16,-14,-12,-10,-8,-6,-4,-2,0,0,-5,-11,-12,-15,-17,-27,-34,-46,-53,-60,-64,-66,-66,-67,-69],
      mf_low: [-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-4,-7,-11,-12,-16,-20,-31,-40,-47,-52,-58,-63,-63,-66,-72],
      ff_low: [-17,-15,-13,-11,-9,-7,-5,-3,-1,0,0,-2,-4,-7,-12,-16,-21,-30,-40,-44,-53,-56,-55,-57,-63],
      pp_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-5,-12,-18,-27,-33,-39,-47,-51,-56,-58,-65],
      mf_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-4,-11,-18,-26,-32,-40,-44,-48,-48,-56],
      ff_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-5,-12,-17,-25,-35,-40,-44,-45,-46,-54],
      noise_low: [-113,-109,-105,-101,-97,-93,-89,-85,-81,-77,-73,-69,-60,-58,-51,-46,-37,-31,-25,-20,-16,-14,-13,-11,-10],
      noise_high: [-117,-113,-109,-105,-101,-97,-93,-89,-85,-81,-77,-73,-69,-65,-59,-56,-51,-47,-39,-35,-31,-24,-22,-18,-14],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,2,1,0,0,0,0,1,1,2,2,2,1,0,0,0,0,-1,0,1,0,0,0,0,0,0,0,0,0,0,0,-1,-1,-1,-1,-1,-1,-1,-2,-1,0,2,4,2,0,-1,0,0] },
    oboe: { n: 97, lo: 58, hi: 92, regLow: 68.0, regHigh: 84.1, even: 0.8, attack: 0.04, release: 0.12, vibRate: 5.5, vibDepth: 0.0, shimLow: 0.06, shimMid: 0.07, shimHigh: 0.2, jitter: 0.217, wander: 1.684, tiltA: 0.196, tiltR: 0.312, vibTrem: 0.0, vibBright: 0.0,
      pp_low: [-18,-16,-14,-12,-10,-8,-6,-4,-2,-1,-2,-2,-1,0,-11,-23,-30,-36,-41,-49,-59,-62,-66,-64,-66],
      mf_low: [-27,-25,-23,-21,-19,-17,-15,-13,-11,-10,-8,-5,-3,0,-3,-18,-26,-22,-29,-47,-55,-65,-66,-71,-68],
      ff_low: [-28,-26,-24,-22,-20,-18,-16,-14,-12,-10,-9,-8,-4,0,-7,-21,-24,-20,-27,-32,-44,-55,-59,-66,-65],
      pp_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-8,-17,-28,-30,-41,-50,-56,-60,-60,-65],
      mf_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-3,-8,-14,-19,-24,-32,-46,-61,-63,-60,-68],
      ff_high: [-25,-23,-21,-19,-17,-15,-13,-11,-9,-7,-5,-3,-1,0,-3,-7,-10,-15,-17,-21,-39,-50,-56,-54,-58],
      noise_low: [-114,-110,-106,-102,-98,-94,-90,-86,-82,-78,-74,-74,-73,-64,-67,-56,-49,-46,-35,-34,-33,-26,-26,-23,-19],
      noise_high: [-122,-118,-114,-110,-106,-102,-98,-94,-90,-86,-82,-78,-74,-70,-73,-75,-68,-59,-54,-51,-45,-34,-34,-29,-27],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-1,0,0,0,2,4,4,4,1,-1,1,2,0,-2,-3,-2,0,0,0,1,2,0,0,0,0,0,0,0,-1,-1,-1,0,0,-1,-2,-2,0,0,0,0,0,-1,-2,-1,-1,0,1,1,0] },
    clarinet: { n: 139, lo: 51, hi: 95, regLow: 60.9, regHigh: 84.1, even: -20.1, attack: 0.07, release: 0.08, vibRate: 5.5, vibDepth: 0.0, shimLow: 0.05, shimMid: 0.15, shimHigh: 0.33, jitter: 0.206, wander: 0.912, tiltA: 0.181, tiltR: 0.192, vibTrem: 0.0, vibBright: 0.0,
      pp_low: [-12,-10,-8,-6,-4,-2,0,-9,-13,-12,-17,-19,-23,-36,-43,-47,-43,-44,-52,-57,-60,-60,-61,-60,-58],
      mf_low: [-12,-10,-8,-6,-4,-2,0,-6,-4,-2,-5,-1,-2,-7,-11,-19,-21,-26,-36,-46,-57,-58,-61,-61,-61],
      ff_low: [-12,-10,-8,-6,-4,-2,0,-6,-6,-3,-6,0,-1,-4,-6,-15,-17,-22,-28,-39,-49,-52,-55,-52,-55],
      pp_high: [-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-7,-12,-27,-34,-46,-52,-58,-63,-64,-66,-63],
      mf_high: [-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-4,-5,-5,-12,-17,-26,-33,-44,-48,-56,-59,-62],
      ff_high: [-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-1,-3,-9,-15,-14,-18,-26,-41,-43,-50,-50,-52],
      noise_low: [-98,-94,-90,-86,-82,-78,-74,-77,-71,-73,-70,-68,-58,-55,-49,-46,-41,-36,-32,-25,-14,-11,-11,-10,-10],
      noise_high: [-133,-129,-125,-121,-117,-113,-109,-105,-101,-97,-93,-89,-85,-81,-72,-69,-65,-56,-54,-44,-34,-27,-26,-21,-18],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,6,3,0,0,2,4,5,7,9,9,7,5,3,1,1,1,0,-1,-2,-2,-2,-4,-1,2,0,-1,-1,-1,-1,0,0,0,0,0,1,1,1,1,0,-2,-2,-1,1,2,1,0,-1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0] },
    bassoon: { n: 107, lo: 34, hi: 74, regLow: 44.0, regHigh: 65.6, even: 2.3, attack: 0.02, release: 0.12, vibRate: 3.99, vibDepth: 0.0, shimLow: 0.09, shimMid: 0.2, shimHigh: 0.43, jitter: 0.034, wander: 5.677, tiltA: 0.13, tiltR: 0.193, vibTrem: 0.0, vibBright: 0.0,
      pp_low: [-16,-14,-12,-12,-11,-9,-9,-6,-3,0,-10,-18,-35,-34,-50,-51,-66,-66,-68,-75,-78,-80,-82,-84,-86],
      mf_low: [-19,-17,-15,-16,-17,-15,-13,-10,-5,0,-10,-18,-25,-22,-40,-38,-57,-59,-59,-68,-77,-84,-82,-85,-91],
      ff_low: [-19,-17,-15,-13,-15,-14,-12,-8,-3,0,-10,-19,-23,-20,-32,-35,-45,-49,-50,-54,-61,-67,-67,-70,-76],
      pp_high: [-18,-16,-14,-12,-10,-8,-6,-4,0,0,-3,-10,-24,-26,-43,-44,-57,-57,-60,-68,-76,-78,-78,-81,-83],
      mf_high: [-17,-15,-13,-11,-9,-7,-5,-3,-1,0,-2,-6,-12,-17,-29,-35,-48,-50,-56,-62,-69,-74,-76,-77,-84],
      ff_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-8,-12,-14,-26,-29,-40,-42,-46,-52,-63,-67,-65,-71,-77],
      noise_low: [-93,-89,-85,-81,-77,-73,-69,-65,-61,-57,-53,-49,-45,-41,-37,-33,-29,-26,-24,-22,-19,-24,-20,-19,-21],
      noise_high: [-100,-96,-92,-88,-84,-80,-76,-72,-68,-64,-60,-56,-52,-48,-44,-40,-36,-32,-28,-34,-26,-16,-25,-22,-22],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,0,-1,-3,-3,-2,-1,0,1,2,3,2,1,0,-2,-4,-3,-1,-1,-2,0,1,-2,-4,-2,1,1,2,1,0,-1,-2,-2,0,1,0,-3,-2,-1,0,1,1,0,0,-1,-2,-2,-2,-3,-2,-1,-1,0,1,2,3,5,5,2,1,1,0,0,-1,-2,0,1,0,0,0] },
    sax: { n: 192, lo: 49, hi: 80, regLow: 56.5, regHigh: 72.7, even: 0.3, attack: 0.1, release: 0.25, vibRate: 4.65, vibDepth: 6.0, shimLow: 0.08, shimMid: 0.46, shimHigh: 0.55, jitter: 0.213, wander: 0.942, tiltA: 0.131, tiltR: 0.504, vibTrem: 1.137, vibBright: 0.1746,
      pp_low: [-12,-10,-8,-6,-4,-1,0,-1,-2,-5,-15,-27,-31,-33,-39,-46,-45,-52,-64,-68,-66,-75,-78,-82,-86],
      mf_low: [-10,-8,-6,-4,-2,-1,-1,0,-1,-3,-7,-16,-19,-20,-23,-29,-28,-34,-46,-55,-50,-62,-67,-71,-78],
      ff_low: [-11,-9,-7,-5,-3,-1,-1,0,-1,-4,-7,-14,-16,-19,-21,-25,-24,-30,-41,-52,-46,-52,-61,-63,-71],
      pp_high: [-16,-14,-12,-10,-8,-6,-4,-2,0,-4,-8,-13,-18,-22,-26,-28,-36,-46,-54,-56,-54,-65,-72,-80,-85],
      mf_high: [-16,-14,-12,-10,-8,-6,-4,-2,0,-3,-7,-8,-11,-16,-19,-22,-22,-27,-39,-45,-48,-56,-56,-63,-70],
      ff_high: [-16,-14,-12,-10,-8,-6,-4,-2,0,-4,-7,-9,-12,-15,-18,-22,-20,-24,-35,-46,-45,-50,-53,-61,-62],
      noise_low: [-105,-101,-97,-93,-89,-85,-83,-82,-79,-76,-74,-65,-51,-50,-46,-45,-41,-37,-32,-31,-28,-24,-22,-19,-16],
      noise_high: [-112,-108,-104,-100,-96,-92,-88,-84,-80,-76,-82,-76,-68,-68,-55,-58,-53,-52,-47,-42,-38,-36,-33,-31,-28],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-1,0,2,4,4,4,5,5,4,2,0,0,0,-1,2,2,1,0,2,2,1,-1,-4,-4,-2,1,2,2,0,0,-1,-2,-1,0,0,0,0,0,1,0,0,0,0,-1,-1,0,1,1,0,0,1,1,0,-1,0,0,0,0,0,0,0,0,0,0,0,0,0,-1] },
    tenorsax: { n: 66, lo: 44, hi: 76, regLow: 52.1, regHigh: 68.1, even: -0.1, attack: 0.05, release: 0.46, vibRate: 4.65, vibDepth: 6.0, shimLow: 0.04, shimMid: 0.12, shimHigh: 0.17, jitter: 0.181, wander: 0.803, tiltA: 0.131, tiltR: 0.458, vibTrem: 1.137, vibBright: 0.1746,
      pp_low: [-12,-10,-8,-6,-4,-1,0,-1,-2,-4,-16,-25,-25,-26,-32,-34,-43,-49,-55,-53,-71,-75,-77,-84,-96],
      mf_low: [-10,-8,-6,-4,-2,-1,0,0,-1,-2,-7,-14,-13,-13,-15,-17,-25,-30,-36,-39,-55,-62,-65,-73,-89],
      ff_low: [-11,-9,-7,-5,-3,-1,0,0,-1,-2,-7,-12,-9,-11,-13,-13,-21,-26,-32,-37,-50,-52,-59,-65,-81],
      pp_high: [-14,-12,-10,-8,-6,-4,-2,0,-2,-6,-7,-15,-20,-21,-24,-26,-42,-52,-50,-48,-60,-70,-78,-88,-110],
      mf_high: [-14,-12,-10,-8,-6,-4,-2,0,-2,-4,-6,-10,-12,-15,-17,-20,-28,-33,-36,-37,-54,-62,-62,-72,-96],
      ff_high: [-14,-12,-10,-8,-6,-4,-2,0,-2,-5,-6,-11,-13,-14,-16,-20,-26,-30,-32,-38,-50,-56,-59,-70,-88],
      noise_low: [-106,-102,-98,-94,-90,-86,-82,-82,-76,-76,-70,-60,-56,-57,-53,-52,-46,-42,-42,-45,-36,-31,-30,-27,-23],
      noise_high: [-112,-108,-104,-100,-96,-92,-88,-84,-80,-76,-72,-73,-65,-59,-56,-54,-46,-42,-44,-45,-39,-35,-37,-31,-27],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,2,2,4,4,1,-2,-3,-3,-2,-2,0,1,1,1,0,-1,-2,-1,0,1,1,0,1,1,0,0,0,1,1,1,0,-1,-3,-3,-1,0,0,0,2,1,0,0,2,4,3,1,0,1,2,2,-1,-3,-2,0,1,0,-1,-3] },
    horn: { n: 93, lo: 34, hi: 77, regLow: 45.9, regHigh: 70.0, even: 1.0, attack: 0.02, release: 0.07, vibRate: 4.02, vibDepth: 0.0, shimLow: 0.06, shimMid: 0.2, shimHigh: 0.61, jitter: 0.664, wander: 4.231, tiltA: 0.535, tiltR: 0.399, vibTrem: 0.0, vibBright: 0.0,
      pp_low: [-17,-15,-13,-11,-8,-5,-2,-1,0,-1,-4,-12,-16,-26,-31,-42,-55,-68,-75,-73,-78,-80,-84,-86,-88],
      mf_low: [-17,-15,-13,-11,-8,-5,-2,-1,0,-1,-4,-12,-16,-26,-31,-42,-55,-68,-75,-73,-78,-80,-84,-86,-88],
      ff_low: [-18,-16,-14,-12,-10,-7,-4,-2,0,0,-2,-8,-12,-19,-22,-22,-31,-44,-57,-52,-63,-70,-76,-84,-84],
      pp_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-3,-8,-15,-23,-32,-38,-51,-68,-74,-74,-79,-81,-87,-94,-100],
      mf_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-7,-13,-20,-26,-32,-43,-56,-66,-73,-80,-84,-89,-95,-100],
      ff_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-4,-8,-13,-16,-18,-24,-33,-38,-43,-49,-58,-66,-79,-79],
      noise_low: [-93,-89,-85,-81,-77,-73,-69,-65,-61,-57,-53,-49,-45,-41,-37,-33,-29,-25,-21,-17,-19,-21,-13,-13,-13],
      noise_high: [-110,-106,-102,-98,-94,-90,-86,-82,-78,-74,-70,-66,-62,-58,-54,-50,-46,-39,-30,-31,-30,-31,-30,-24,-22],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,2,1,0,0,1,1,1,2,2,2,2,1,1,2,2,3,3,2,2,1,1,1,0,0,0,0,1,1,0,0,0,0,0,0,0,1,1,1,1,1,0,-1,-2,1,2,0,1,4,4,0,-2,0,2,0,-2,-2,-1,1,2,1,0,0,-1,0,1,0,0,0,-1,-2,-3,-3,-3] },
    trumpet: { n: 212, lo: 52, hi: 86, regLow: 60.1, regHigh: 78.1, even: 1.4, attack: 0.02, release: 0.17, vibRate: 4.77, vibDepth: 5.7, shimLow: 0.09, shimMid: 0.1, shimHigh: 0.4, jitter: 0.44, wander: 1.387, tiltA: 0.316, tiltR: 0.326, vibTrem: 0.539, vibBright: 0.0423,
      pp_low: [-20,-18,-16,-14,-12,-10,-10,-10,-7,-5,-5,-3,-1,0,-6,-15,-26,-40,-53,-60,-73,-84,-92,-92,-93],
      mf_low: [-27,-25,-23,-21,-19,-17,-15,-13,-9,-7,-5,-3,-1,0,-4,-8,-15,-22,-35,-44,-54,-69,-89,-88,-93],
      ff_low: [-26,-24,-22,-20,-18,-16,-15,-13,-9,-7,-5,-3,-1,0,-4,-7,-13,-19,-27,-35,-43,-54,-72,-73,-85],
      pp_high: [-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,-1,0,0,-3,-10,-18,-29,-41,-50,-64,-78,-91,-92,-98],
      mf_high: [-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,0,-2,-5,-10,-16,-25,-31,-40,-52,-70,-69,-83],
      ff_high: [-23,-21,-19,-17,-15,-13,-11,-9,-7,-5,-4,-2,-1,0,-1,-5,-9,-15,-22,-28,-36,-45,-63,-61,-74],
      noise_low: [-97,-93,-89,-85,-81,-77,-73,-79,-74,-69,-67,-62,-63,-59,-58,-54,-50,-46,-42,-36,-33,-27,-18,-14,-13],
      noise_high: [-118,-114,-110,-106,-102,-98,-94,-90,-86,-82,-78,-74,-70,-64,-66,-63,-61,-58,-54,-50,-47,-44,-40,-33,-29],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-1,-1,-2,-1,0,0,0,0,0,0,0,-1,0,0,0,1,2,3,2,1,1,1,0,-1,-2,-2,-2,-1,0,0,-1,0,0,1,2,2,1,0,0,0,0,0,0,-1,0,0,0,0,0,0,-1,-1,0,0,-1,-1,-1,-1,-1,0,0,0,0,0,0,0,0,0,0,-1,0,1,1,1,0,0,0,0] },
    trombone: { n: 99, lo: 40, hi: 72, regLow: 47.9, regHigh: 64.1, even: 1.0, attack: 0.12, release: 0.28, vibRate: 5.5, vibDepth: 0.0, shimLow: 0.05, shimMid: 0.15, shimHigh: 0.28, jitter: 0.825, wander: 1.772, tiltA: 0.745, tiltR: 0.514, vibTrem: 0.0, vibBright: 0.0,
      pp_low: [-11,-9,-7,-5,-3,-3,-2,-1,0,-2,-4,-6,-13,-20,-37,-47,-58,-60,-69,-71,-72,-67,-74,-73,-74],
      mf_low: [-15,-13,-11,-9,-6,-5,-4,-2,0,-1,-1,-1,-4,-9,-14,-21,-29,-39,-52,-62,-72,-74,-80,-81,-85],
      ff_low: [-14,-12,-10,-8,-6,-6,-5,-4,-1,-2,-2,0,-4,-5,-8,-10,-13,-18,-24,-29,-35,-42,-53,-62,-73],
      pp_high: [-14,-12,-10,-8,-6,-4,-2,0,0,0,-1,-4,-10,-18,-30,-40,-55,-62,-71,-75,-75,-74,-81,-80,-81],
      mf_high: [-17,-15,-13,-11,-9,-7,-5,-3,-2,0,0,0,-2,-6,-10,-15,-22,-30,-41,-51,-64,-72,-78,-80,-88],
      ff_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,-1,0,0,-2,-4,-6,-8,-11,-14,-20,-25,-30,-35,-44,-53,-64],
      noise_low: [-79,-75,-71,-67,-63,-62,-63,-61,-56,-55,-54,-51,-48,-46,-42,-38,-34,-32,-27,-22,-17,-14,-11,-10,-10],
      noise_high: [-97,-93,-89,-85,-81,-77,-73,-69,-65,-67,-65,-58,-59,-58,-56,-53,-50,-48,-44,-36,-30,-24,-22,-19,-14],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-1,-1,-1,0,0,0,1,2,3,2,1,1,0,-1,-1,0,0,0,1,2,2,1,0,0,0,1,1,1,1,0,0,0,0,0,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-1,0,0,0,0,0,0,0,0,0,0,0,0] },
    tuba: { n: 100, lo: 26, hi: 60, regLow: 34.3, regHigh: 52.3, even: 1.4, attack: 0.05, release: 0.205, vibRate: 3.16, vibDepth: 0.0, shimLow: 0.12, shimMid: 0.47, shimHigh: 0.26, jitter: 0.809, wander: 1.834, tiltA: 0.017, tiltR: 0.011, vibTrem: 0.0, vibBright: 0.0,
      pp_low: [-13,-8,-5,-4,-2,-2,-1,0,-2,-9,-17,-23,-30,-32,-34,-36,-38,-40,-42,-44,-46,-48,-50,-52,-54],
      mf_low: [-16,-12,-10,-7,-4,-3,-2,0,0,-4,-11,-17,-23,-32,-41,-45,-45,-47,-49,-51,-53,-55,-57,-59,-61],
      ff_low: [-23,-19,-16,-13,-10,-8,-6,-2,0,-1,-3,-6,-8,-11,-17,-20,-31,-46,-47,-54,-54,-56,-58,-60,-62],
      pp_high: [-10,-8,-6,-4,-2,0,0,-1,-2,-7,-16,-23,-30,-39,-40,-42,-44,-46,-48,-50,-52,-54,-56,-58,-60],
      mf_high: [-12,-10,-8,-6,-4,-3,-2,0,0,-3,-12,-17,-23,-34,-45,-47,-50,-52,-56,-58,-60,-62,-64,-66,-68],
      ff_high: [-19,-17,-15,-13,-11,-8,-5,-3,0,0,-2,-5,-8,-12,-19,-24,-34,-48,-55,-59,-61,-62,-63,-65,-67],
      noise_low: [-51,-47,-43,-39,-35,-42,-39,-38,-37,-33,-28,-27,-21,-20,-21,-19,-16,-11,-7,-8,-8,-8,-8,-8,-8],
      noise_high: [-88,-84,-80,-76,-72,-68,-64,-60,-56,-53,-51,-48,-48,-44,-40,-35,-28,-21,-16,-14,-12,-11,-11,-11,-11],
      body: [0,0,0,0,0,0,0,0,0,0,0,0,-1,-1,0,0,0,0,0,0,0,-1,0,0,1,0,0,0,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-1,-1,0,0,0,0,0,-1,-2,-2,-1,0,0,1,1,0,0,0,0,0,2,0,-2,0,1,1,0,0,0,-1,-2,-1,1,1,0,0,0,0,0,0,0,0,0,0,0,1,1] },
  };
  const SCALARS = ["lo", "hi", "regLow", "regHigh", "even", "attack", "release", "vibRate", "vibDepth", "shimLow", "shimMid",
    "shimHigh", "jitter", "wander", "tiltA", "tiltR", "vibTrem", "vibBright"];
  const ENVS = ["pp_low", "mf_low", "ff_low", "pp_high", "mf_high", "ff_high", "noise_low", "noise_high"];
  const NBODY = 96, BODY0 = Math.log2(63);          // the body: twelfth-octave steps from 63 Hz
  const NB = BANDS.length, VECTOR_LENGTH = ENVS.length * NB + NBODY + SCALARS.length, LEVEL = 0.19;   // -19 dB at 0.6, with the band
  const NOISE_CAL = 20;           // the analysis's between-harmonic reading -> a noise density (set by measuring renders)
  const SHIM_CAL = 1.6, JIT_CAL = 1, WAN_CAL = 1, TILT_CAL = 1, VB_CAL = 1;   // (each set by measuring renders as the recordings were)
  const SHIM_CAL_ = SHIM_CAL;         // the wavering's depth -> as the analysis reads it back (set by measuring renders)
  const REGIONS = [1000, 4000];  // the shimmer's three regions: under 1 kHz, 1-4, over 4

  const vector = (name) => { const r = typeof name === "string" ? RECIPES[name] : name; return [...ENVS.flatMap((e) => r[e]), ...r.body, ...SCALARS.map((k) => r[k])]; };
  function fromVector(v) {
    const r = {};
    ENVS.forEach((e, i) => (r[e] = v.slice(i * NB, (i + 1) * NB)));
    r.body = v.slice(ENVS.length * NB, ENVS.length * NB + NBODY);
    SCALARS.forEach((k, i) => (r[k] = v[ENVS.length * NB + NBODY + i]));
    return r;
  }
  /* a name, a blend of names with weights, a vector or a recipe -> a recipe */
  function timbre(t) {
    if (typeof t === "string") { if (!RECIPES[t]) throw new Error("no instrument " + t); return RECIPES[t]; }
    if (Array.isArray(t)) return fromVector(t);
    if (t && t.mf_low) return t;
    const parts = Object.entries(t || { cello: 1 }).filter(([, w]) => w > 0), total = parts.reduce((s, [, w]) => s + w, 0);
    const v = F(VECTOR_LENGTH);
    for (const [name, w] of parts) vector(name).forEach((x, i) => (v[i] += (x * w) / total));
    return fromVector(Array.from(v));
  }

  const bandDb = (bands, f) => {                    // a band list at frequency f (log-frequency interpolation)
    const x = Math.log2(Math.max(f, 1));
    if (x <= LB[0]) return bands[0] - 6 * (LB[0] - x);
    if (x >= LB[NB - 1]) return bands[NB - 1] - 12 * (x - LB[NB - 1]);
    let i = 0; while (LB[i + 1] < x) i++;
    return bands[i] + ((bands[i + 1] - bands[i]) * (x - LB[i])) / (LB[i + 1] - LB[i]);
  };
  const mix = (a, b, u) => a.map((x, i) => x + (b[i] - x) * u);
  const bodyDb = (body, f) => {                     // the body's fine detail at f (0 outside 63 Hz .. 15 kHz)
    const x = (Math.log2(Math.max(f, 1)) - BODY0) * 12, i = Math.floor(x);
    if (!body || i < 0 || i >= NBODY - 1) return 0;
    return body[i] + (body[i + 1] - body[i]) * (x - i);
  };
  const regU = (r, note) => Math.min(1, Math.max(0, (note - r.regLow) / Math.max(1, r.regHigh - r.regLow)));
  const atVel = (r, vel, note) => {                 // the envelope at a loudness (pp at 0, mf at 0.5, ff at 1) and pitch
    const v = Math.min(1, Math.max(0, vel)), u = regU(r, note);
    const at = (reg) => (v < 0.5 ? mix(r["pp_" + reg], r["mf_" + reg], v / 0.5) : mix(r["mf_" + reg], r["ff_" + reg], (v - 0.5) / 0.5));
    return mix(at("low"), at("high"), u);
  };

  /* the note's wave, one cycle per region (under 1 kHz, 1-4, over 4: each wavers on its own), from its harmonics'
     levels; tilt: dB per octave added (a softer or a brighter colour). Returns the tables and the gain that made the whole unit RMS */
  const TABLE = 32768;   // (long enough that reading it linearly adds no hiss of its own: images 80 dB down)
  function cycles(r, env, f, tilt, phases, split = true, shift = 1) {   // (shift: the body heard from a pitch moved by it)
    const K = Math.min(TABLE / 2 - 1, Math.floor(Math.min(16000, 0.45 * D.SR) / f));
    const hollow = Math.min(1, Math.max(0, (800 - f) / 400));     // the even-harmonic gap: low notes (measured under 400 Hz)
    const parts = split ? 3 : 1, re = [], im = [];
    for (let p = 0; p < parts; p++) { re.push(F(TABLE)); im.push(F(TABLE)); }
    let power = 0;
    for (let k = 1; k <= K; k++) {
      let db = bandDb(env, k * f) + bodyDb(r.body, k * f * shift) + tilt * Math.log2(k);
      if (k % 2 === 0 && k <= 10) db += r.even * hollow * (1 - (k - 2) / 10);
      const a = Math.pow(10, db / 20), p = !split ? 0 : k * f < REGIONS[0] ? 0 : k * f < REGIONS[1] ? 1 : 2;
      re[p][k] = a * Math.cos(phases[k]); im[p][k] = a * Math.sin(phases[k]);
      re[p][TABLE - k] = re[p][k]; im[p][TABLE - k] = -im[p][k];
      power += a * a;
    }
    for (let p = 0; p < parts; p++) D.fft(re[p], im[p], true);
    let sq = 0; for (let i = 0; i < TABLE; i++) { let x = 0; for (let p = 0; p < parts; p++) x += re[p][i]; sq += x * x; }
    const c = 1 / Math.sqrt(sq / TABLE + 1e-30);
    for (let p = 0; p < parts; p++) for (let i = 0; i < TABLE; i++) re[p][i] *= c;
    return { tables: re, gain: 1 / Math.sqrt(power / 2 + 1e-30) };   // (unit RMS; gain: a harmonic of level a is a*gain)
  }

  /* random wavering, unit standard deviation, a new value every 64 samples smoothed over tau seconds (25 ms) */
  function wander(rng, n, tau = 0.025) {
    const m = Math.ceil(n / 64) + 2, out = F(m), a = Math.exp(-64 / (tau * D.SR));
    let y = 0; const scale = Math.sqrt((1 + a) / (1 - a));
    for (let i = 0; i < 40; i++) y = a * y + (1 - a) * rng.normal();
    for (let i = 0; i < m; i++) { y = a * y + (1 - a) * rng.normal(); out[i] = y * scale; }
    return out;
  }

  /* how it's played, on any instrument: play "jazz" is a scoop up into some notes (the longer ones), a vibrato that waits then swings
     wide, lazily (its speed and width wander, it leans below the note rather than above, and it widens the pitch
     with the lips more than it brightens the tone), more air when soft (subtone) and a growl when loud. Each is also its own option. */
  const PLAYS = { jazz: { scoop: 35, scoopChance: 0.4, vibDelay: 0.35, vibWide: 2.2, vibDrift: 0.12, vibUneven: 0.3, vibDip: 0.6,
    vibColour: 0.45, breath: 6, growl: 0.35 } };

  /* one note. opt: { timbre (a name, blend, vector or recipe; cello if none), seed, vibrato (cents, a player's, added
     to the recipe's), rate (Hz), play ("jazz"), scoop (cents below, sliding up to true in 50-80 ms), scoopChance (of a
     note a quarter second or longer getting it; 1 if not given), vibDelay (seconds
     before the vibrato comes in), vibWide (times the recipe's vibrato), breath (dB more air, at pp, none at ff),
     growl (0..1, at ff: a hum through the horn, rough and brighter), vibDrift and vibUneven (how much a vibrato's speed
     and width wander, slowly: 0.06 and 0.15 if not given; no player's is a perfect sine), vibDip (0..1: how much of its
     swing above the note it gives up: 0 even, 1 all below), vibColour (times the measured swell and brightening), soft
     (lo-fi's background: darker, quieter, a low-pass at 2.1 kHz) } */
  function render(note, dur, vel, opt = {}) {
    opt = Object.assign({}, PLAYS[opt.play] || {}, opt);
    const r = timbre(opt.timbre || "cello"), rng = new D.Noise(((opt.seed || 1) * 2654435761 + note * 97) >>> 0);
    const f = 440 * Math.pow(2, (note - 69) / 12), env = atVel(r, vel, note);
    const phases = F(TABLE / 2); for (let k = 0; k < phases.length; k++) phases[k] = rng.uniform(0, TAU);
    const steady = cycles(r, env, f, opt.soft ? -3.5 : 0, phases);   // soft (lo-fi's background): darker by 3.5 dB an octave
    const [t0, t1, t2] = steady.tables;
    // softer is darker: as the note swells in and dies away (and between), its colour moves toward a darker one, as
    // much as the recordings' did (tiltA on the way in, tiltR on the way out: how much darker per 10 dB softer; below 0,
    // brighter: a bow's scratch as it bites)
    const dark = cycles(r, env, f, -18, phases, false).tables[0], bright = cycles(r, env, f, 9, phases, false).tables[0];
    const kA = TILT_CAL * (r.tiltA || 0) / 10, kR = TILT_CAL * (r.tiltR || 0) / 10;
    const toward = (amp, t) => { const v = (t <= hold ? kA : kR) * -20 * Math.log10(amp + 1e-4); return Math.max(-1, Math.min(1, v)); };
    const attack = Math.max(0.01, r.attack), release = Math.max(0.03, r.release);
    const tauA = attack / 2.3, tauR = release / 3.45, hold = Math.max(dur, attack), n = Math.trunc((hold + 4 * tauR + 0.02) * SR);
    const depth = (r.vibDepth || 0) * (opt.vibWide || 1) + (opt.vibrato || 0), rate = opt.rate || r.vibRate || 5.5;
    const shim = [r.shimLow || 0, r.shimMid || 0, r.shimHigh || 0].map((v) => v * SHIM_CAL), wv = shim.map(() => wander(rng, n));
    const lnTen = Math.log(10) / 20;
    const out = F(n);
    // a player's pitch never holds still: a slow wander and a fast jitter (cents), as measured
    const wan = wander(rng, n, 0.06), jit = wander(rng, n, 0.002), W = WAN_CAL * (r.wander || 0), J = JIT_CAL * (r.jitter || 0);
    let ph = 0, g0 = 1, g1 = 1, g2 = 1, pj = 0;
    const vd = opt.vibDelay != null ? opt.vibDelay : 0.15, vr = opt.vibDelay != null ? Math.max(0.35, opt.vibDelay) : 0.35;
    // a scoop lands dead on pitch, quickly (a lingering flat reads as out of tune), and only on notes long enough to hear it
    const tS = 0.05 + 0.03 * rng.uniform(0, 1), lucky = rng.uniform(0, 1) < (opt.scoopChance ?? 1);
    const scoop = dur >= 0.25 && lucky ? opt.scoop || 0 : 0;
    // a growl: a hum sung through the horn beats against the tone, roughly (a wobbling 25-40 Hz), louder at ff
    const loud = Math.max(0, Math.min(1, (vel - 0.55) / 0.4)), gr = (opt.growl || 0) * loud, grF = 25 + 15 * rng.uniform(0, 1), grW = wander(rng, n, 0.02);
    let grPh = 0;
    const inc = (f * TABLE) / SR;
    let vibPh = rng.uniform(0, TAU);
    // no player's vibrato is a perfect sine: its speed and width wander, slowly, and a lip vibrato leans below the note
    const vRate = wander(rng, n, 0.4), vWidth = wander(rng, n, 0.3), drift = opt.vibDrift ?? 0.06, uneven = opt.vibUneven ?? 0.15;
    const dip = Math.max(0, Math.min(1, opt.vibDip || 0)), colour = opt.vibColour ?? 1;
    // a vibrato sweeps each harmonic across the body's resonances, so they swell and fade with it (a violin's shimmer):
    // the colour at the top and the bottom of the sweep, as changes from the steady one
    let up = null, down = null;
    if (depth > 2 && r.body) {
      const u = cycles(r, env, f, 0, phases, false, Math.pow(2, depth / 1200)).tables[0], d = cycles(r, env, f, 0, phases, false, Math.pow(2, -depth / 1200)).tables[0];
      up = F(TABLE); down = F(TABLE);
      for (let i = 0; i < TABLE; i++) { const s0 = t0[i] + t1[i] + t2[i]; up[i] = u[i] - s0; down[i] = d[i] - s0; }
    }
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      if ((i & 63) === 0) {
        const j = i >> 6; pj = W * wan[j] + J * jit[j];
        g0 = Math.exp(lnTen * shim[0] * wv[0][j]); g1 = Math.exp(lnTen * shim[1] * wv[1][j]); g2 = Math.exp(lnTen * shim[2] * wv[2][j]);
      }
      vibPh += (TAU * rate * (1 + drift * vRate[i >> 6])) / SR;
      const wave = Math.sin(vibPh), sw = Math.min(1, Math.max(0, (t - vd) / vr)) * Math.max(0.2, 1 + uneven * vWidth[i >> 6]) * (wave > 0 ? wave * (1 - dip) : wave), vib = depth * sw + pj - (t < tS ? scoop * 0.5 * (1 + Math.cos(Math.PI * t / tS)) : 0);
      ph += inc * Math.pow(2, vib / 1200);
      if (ph >= TABLE) ph -= TABLE;
      const j = Math.trunc(ph), fr = ph - j, j2 = (j + 1) & (TABLE - 1);
      let a = g0 * (t0[j] + (t0[j2] - t0[j]) * fr) + g1 * (t1[j] + (t1[j2] - t1[j]) * fr) + g2 * (t2[j] + (t2[j2] - t2[j]) * fr);
      if (up) { const o = sw > 0 ? up : down; a += Math.abs(sw) * (o[j] + (o[j2] - o[j]) * fr); }
      const amp = (1 - Math.exp(-t / tauA)) * (t > hold ? Math.exp(-(t - hold) / tauR) : 1);
      // a breath or lip vibrato is also a swell and a colour (vibTrem dB, vibBright octaves, per 10 cents of it)
      const vt = Math.exp(lnTen * colour * (r.vibTrem || 0) * (depth / 10) * sw);
      const d = Math.max(-1, Math.min(1, toward(amp, t) - VB_CAL * colour * (r.vibBright || 0) * (depth / 10) * sw)), o = d >= 0 ? dark : bright, c = o[j] + (o[j2] - o[j]) * fr, e = Math.abs(d);
      let gm = 1;
      if (gr > 0) { grPh += TAU * grF * Math.pow(2, 0.08 * grW[i >> 6]) / SR; gm = 1 + gr * 0.6 * Math.sin(grPh) * (1 + 0.5 * grW[i >> 6]); }
      out[i] = (a * (1 - e) + c * e + (gr > 0 ? gr * 0.5 * (bright[j] + (bright[j2] - bright[j]) * fr - a) : 0)) * amp * vt * gm;
    }
    // the air between the harmonics (bow, breath): its own spectrum, measured band by band against the harmonics',
    // darker as it's softer, as the tone; it wavers with the top region
    const u = regU(r, note), nenv = mix(r.noise_low, r.noise_high, u), m = 8192, db = F(m / 2 + 1);
    // harmonic power per Hz around f, in the steady table's units: (a^2 g^2 / 2 per harmonic) over f Hz; white noise of
    // unit variance through a filter |H|^2 has (2/SR)|H|^2 per Hz
    const base = 20 * Math.log10(steady.gain) - 3 - 10 * Math.log10(f) + 10 * Math.log10(SR / 2) + NOISE_CAL;
    for (let k = 0; k <= m / 2; k++) { const fk = Math.max(20, (k * SR) / m); db[k] = bandDb(env, fk) + bandDb(nenv, fk) + base; }
    const shaped = D.synth.convolveIR(rng.normals(n), D.synth.minimumPhase(db, m));
    let want = 0; for (let k = 0; k <= m / 2; k++) want += Math.pow(10, db[k] / 10);
    want *= 2 / m;                                   // (minimumPhase gives its shape at unit peak: set the level here)
    let got = 0; for (let i = 0; i < n; i++) got += shaped[i] * shaped[i];
    // (subtone: a soft note with more air in it, opt.breath dB at pp, none by ff)
    const ng = Math.sqrt(want / (got / n + 1e-30)) * Math.pow(10, (opt.breath || 0) * Math.max(0, 1 - vel / 0.8) / 20);
    for (let i = 0; i < n; i++) shaped[i] *= ng;
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, amp = (1 - Math.exp(-t / tauA)) * (t > hold ? Math.exp(-(t - hold) / tauR) : 1);
      const d = Math.max(0, toward(amp, t));                           // (the air darkens with the tone, softer)
      lp += (1 - 0.97 * d) * (shaped[i] - lp);
      out[i] += lp * amp * Math.exp(lnTen * shim[2] * wv[2][i >> 6]);
    }
    const k = LEVEL * vel * (opt.soft ? 0.78 : 1);
    if (!opt.soft) { for (let i = 0; i < n; i++) out[i] *= k; return out; }
    const back = D.synth.lowpass(out, 2100, 1);           // soft: further off, behind the beat (the recipes stay as measured)
    for (let i = 0; i < n; i++) back[i] *= k;
    return back;
  }

  D.orchestra = { RECIPES, PLAYS, BANDS, SCALARS, ENVS, VECTOR_LENGTH, NAMES: Object.keys(RECIPES), vector, fromVector, timbre, render };
})(globalThis.DUSK = globalThis.DUSK || {});
