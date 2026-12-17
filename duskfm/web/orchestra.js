/* The orchestra: eleven instruments as points in one space of numbers, so any blend of them plays too (half cello,
   half trombone is a real instrument here, not two playing at once).

   Each recipe is the median of many notes (93 to 352 each) from the University of Iowa's instrument recordings
   (theremin.music.uiowa.edu/MIS.html), measured, never shipped: no single note can be rebuilt from them.
   - pp_low .. ff_high: the harmonics' level wherever they fall, in third-octave bands 63 Hz .. 16 kHz, as a density
     (each harmonic's power over the spacing between harmonics, dB from the loudest band), so a body's resonance reads
     the same under a low note's many harmonics as under a high note's few: what makes a cello a cello whatever note it
     plays. One for each loudness (pp, mf, ff) in each half of its range (low, high: centred on the MIDI notes regLow
     and regHigh), since an instrument's colour moves with both. Where no harmonic was measured (below the lowest
     note, above the top, or where it was lost in the room's hiss), the nearest band falls 6 dB an octave.
   - even: how much quieter the 2nd, 4th and 6th harmonics are than their neighbours, in the low notes (a clarinet's
     -20 dB: its hollow sound). noise_low, noise_high: the air between the harmonics (bow, breath, and the top
     octaves, where harmonics crowd together), band by band, dB against the harmonics there. shimLow, shimMid,
     shimHigh: how much a held note's sound wavers (dB) under 1 kHz, 1-4 kHz and above: a real player's never holds
     still, and most of all at the top. bite: the onset's brightness
     against the steady note (above 1: a breathy or scratchy start; below: brass speaking dark). attack and release:
     seconds to within 6 dB of full, and from the end to -30 dB. vibRate (Hz), vibDepth (cents): what the recordings
     did (most of Iowa's strings and brass were recorded without vibrato; opt.vibrato adds a player's).
   A timbre is a recipe, a blend ({ cello: 0.5, trombone: 0.5 }) or a vector (vector() / fromVector(): every number
   in one array, VECTOR_LENGTH long, for exploring the space). The blend is of the numbers, band by band in dB. */
(function (D) {
  "use strict";
  const { SR } = D, TAU = 2 * Math.PI, F = (n) => new Float64Array(n);
  const BANDS = [63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000,
    6300, 8000, 10000, 12500, 16000];
  const LB = BANDS.map(Math.log2);
  const RECIPES = {
    violin: { n: 288, lo: 56, hi: 102, regLow: 68.9, regHigh: 84.0, even: 1.2, attack: 0.42, release: 0.705, bite: 0.93, vibRate: 4.14, vibDepth: 0.0, shimLow: 0.29, shimMid: 0.38, shimHigh: 0.71,
      pp_low: [-14,-12,-10,-8,-6,-4,-2,0,0,-2,-4,-7,-12,-14,-16,-19,-23,-29,-34,-47,-58,-68,-71,-74,-78],
      mf_low: [-14,-12,-10,-8,-6,-4,-2,0,0,-1,-4,-7,-10,-13,-12,-12,-16,-21,-26,-35,-47,-50,-57,-67,-73],
      ff_low: [-14,-12,-10,-8,-6,-4,-2,0,0,-1,-4,-5,-8,-13,-11,-10,-10,-17,-18,-28,-37,-48,-54,-57,-71],
      pp_high: [-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-3,-5,-6,-6,-8,-11,-18,-24,-34,-41,-48,-55,-61],
      mf_high: [-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-2,-3,-3,-5,-7,-13,-18,-26,-33,-39,-43,-50],
      ff_high: [-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-4,-4,-6,-5,-7,-11,-14,-20,-26,-30,-36,-44,-46],
      noise_low: [-64,-64,-64,-64,-64,-64,-64,-64,-63,-67,-69,-60,-63,-62,-58,-53,-52,-46,-43,-38,-33,-28,-24,-19,-15],
      noise_high: [-62,-62,-62,-62,-62,-62,-62,-62,-62,-62,-62,-62,-62,-70,-67,-60,-56,-59,-56,-52,-46,-42,-36,-33,-30] },
    cello: { n: 352, lo: 38, hi: 79, regLow: 50.2, regHigh: 65.5, even: -0.3, attack: 0.435, release: 0.46, bite: 1.04, vibRate: 3.17, vibDepth: 0.0, shimLow: 0.09, shimMid: 0.24, shimHigh: 0.58,
      pp_low: [-10,-8,-4,-1,0,0,-2,-4,-8,-12,-14,-10,-16,-19,-21,-23,-34,-48,-54,-63,-64,-64,-73,-74,-76],
      mf_low: [-8,-6,-4,-2,-1,0,-1,-3,-5,-9,-11,-6,-10,-11,-14,-14,-25,-39,-47,-53,-55,-60,-72,-70,-74],
      ff_low: [-7,-5,-3,-2,-1,0,-2,-3,-4,-8,-9,-6,-8,-9,-10,-11,-21,-33,-40,-48,-50,-53,-67,-65,-68],
      pp_high: [-12,-10,-8,-6,-4,-2,0,0,0,-2,-3,-3,-4,-7,-10,-9,-18,-28,-39,-46,-50,-54,-65,-69,-73],
      mf_high: [-12,-10,-8,-6,-4,-2,0,-1,0,0,0,-1,-2,-4,-4,-4,-15,-22,-32,-38,-41,-46,-60,-59,-69],
      ff_high: [-13,-11,-9,-7,-5,-3,-1,0,0,0,-1,-2,-3,-4,-4,-4,-10,-20,-28,-36,-37,-44,-52,-54,-61],
      noise_low: [-63,-63,-63,-66,-68,-59,-66,-63,-59,-57,-55,-53,-50,-44,-40,-38,-34,-29,-25,-20,-16,-14,-10,-10,-9],
      noise_high: [-64,-64,-64,-64,-64,-64,-64,-64,-64,-65,-67,-63,-62,-56,-54,-54,-49,-46,-40,-36,-32,-29,-25,-19,-15] },
    flute: { n: 114, lo: 59, hi: 96, regLow: 68.0, regHigh: 87.2, even: -0.9, attack: 0.155, release: 0.235, bite: 1.62, vibRate: 4.81, vibDepth: 11.6, shimLow: 0.8, shimMid: 1.29, shimHigh: 1.56,
      pp_low: [-16,-14,-12,-10,-8,-6,-4,-2,0,0,-5,-11,-12,-15,-17,-27,-34,-46,-53,-60,-64,-66,-66,-67,-69],
      mf_low: [-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-4,-7,-11,-12,-16,-20,-31,-40,-47,-52,-58,-63,-63,-66,-72],
      ff_low: [-17,-15,-13,-11,-9,-7,-5,-3,-1,0,0,-2,-4,-7,-12,-16,-21,-30,-40,-44,-53,-56,-55,-57,-63],
      pp_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-5,-12,-18,-27,-33,-39,-47,-51,-56,-58,-65],
      mf_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-4,-11,-18,-26,-32,-40,-44,-48,-48,-56],
      ff_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-5,-12,-17,-25,-35,-40,-44,-45,-46,-54],
      noise_low: [-69,-69,-69,-69,-69,-69,-69,-69,-69,-69,-69,-69,-60,-58,-51,-46,-37,-31,-25,-20,-16,-14,-13,-11,-10],
      noise_high: [-65,-65,-65,-65,-65,-65,-65,-65,-65,-65,-65,-65,-65,-65,-59,-56,-51,-47,-39,-35,-31,-24,-22,-18,-14] },
    oboe: { n: 97, lo: 58, hi: 92, regLow: 68.0, regHigh: 84.1, even: 0.8, attack: 0.04, release: 0.12, bite: 1.04, vibRate: 5.5, vibDepth: 0.0, shimLow: 0.06, shimMid: 0.07, shimHigh: 0.2,
      pp_low: [-18,-16,-14,-12,-10,-8,-6,-4,-2,-1,-2,-2,-1,0,-11,-23,-30,-36,-41,-49,-59,-62,-66,-64,-66],
      mf_low: [-27,-25,-23,-21,-19,-17,-15,-13,-11,-10,-8,-5,-3,0,-3,-18,-26,-22,-29,-47,-55,-65,-66,-71,-68],
      ff_low: [-28,-26,-24,-22,-20,-18,-16,-14,-12,-10,-9,-8,-4,0,-7,-21,-24,-20,-27,-32,-44,-55,-59,-66,-65],
      pp_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-8,-17,-28,-30,-41,-50,-56,-60,-60,-65],
      mf_high: [-26,-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-3,-8,-14,-19,-24,-32,-46,-61,-63,-60,-68],
      ff_high: [-25,-23,-21,-19,-17,-15,-13,-11,-9,-7,-5,-3,-1,0,-3,-7,-10,-15,-17,-21,-39,-50,-56,-54,-58],
      noise_low: [-74,-74,-74,-74,-74,-74,-74,-74,-74,-74,-74,-74,-73,-64,-67,-56,-49,-46,-35,-34,-33,-26,-26,-23,-19],
      noise_high: [-70,-70,-70,-70,-70,-70,-70,-70,-70,-70,-70,-70,-70,-70,-73,-75,-68,-59,-54,-51,-45,-34,-34,-29,-27] },
    clarinet: { n: 139, lo: 51, hi: 95, regLow: 60.9, regHigh: 84.1, even: -20.1, attack: 0.07, release: 0.08, bite: 1.3, vibRate: 5.5, vibDepth: 0.0, shimLow: 0.05, shimMid: 0.15, shimHigh: 0.33,
      pp_low: [-12,-10,-8,-6,-4,-2,0,-9,-13,-12,-17,-19,-23,-36,-43,-47,-43,-44,-52,-57,-60,-60,-61,-60,-58],
      mf_low: [-12,-10,-8,-6,-4,-2,0,-6,-4,-2,-5,-1,-2,-7,-11,-19,-21,-26,-36,-46,-57,-58,-61,-61,-61],
      ff_low: [-12,-10,-8,-6,-4,-2,0,-6,-6,-3,-6,0,-1,-4,-6,-15,-17,-22,-28,-39,-49,-52,-55,-52,-55],
      pp_high: [-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-7,-12,-27,-34,-46,-52,-58,-63,-64,-66,-63],
      mf_high: [-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-4,-5,-5,-12,-17,-26,-33,-44,-48,-56,-59,-62],
      ff_high: [-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-1,-3,-9,-15,-14,-18,-26,-41,-43,-50,-50,-52],
      noise_low: [-74,-74,-74,-74,-74,-74,-74,-77,-71,-73,-70,-68,-58,-55,-49,-46,-41,-36,-32,-25,-14,-11,-11,-10,-10],
      noise_high: [-85,-85,-85,-85,-85,-85,-85,-85,-85,-85,-85,-85,-85,-81,-72,-69,-65,-56,-54,-44,-34,-27,-26,-21,-18] },
    bassoon: { n: 107, lo: 34, hi: 74, regLow: 44.0, regHigh: 65.6, even: 2.3, attack: 0.02, release: 0.12, bite: 0.82, vibRate: 3.99, vibDepth: 0.0, shimLow: 0.09, shimMid: 0.2, shimHigh: 0.43,
      pp_low: [-16,-14,-12,-12,-11,-9,-9,-6,-3,0,-10,-18,-35,-34,-50,-51,-66,-66,-68,-75,-78,-80,-82,-84,-86],
      mf_low: [-19,-17,-15,-16,-17,-15,-13,-10,-5,0,-10,-18,-25,-22,-40,-38,-57,-59,-59,-68,-77,-84,-82,-85,-91],
      ff_low: [-19,-17,-15,-13,-15,-14,-12,-8,-3,0,-10,-19,-23,-20,-32,-35,-45,-49,-50,-54,-61,-67,-67,-70,-76],
      pp_high: [-18,-16,-14,-12,-10,-8,-6,-4,0,0,-3,-10,-24,-26,-43,-44,-57,-57,-60,-68,-76,-78,-78,-81,-83],
      mf_high: [-17,-15,-13,-11,-9,-7,-5,-3,-1,0,-2,-6,-12,-17,-29,-35,-48,-50,-56,-62,-69,-74,-76,-77,-84],
      ff_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-8,-12,-14,-26,-29,-40,-42,-46,-52,-63,-67,-65,-71,-77],
      noise_low: [-29,-29,-29,-29,-29,-29,-29,-29,-29,-29,-29,-29,-29,-29,-29,-29,-29,-26,-24,-22,-19,-24,-20,-19,-21],
      noise_high: [-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-28,-34,-26,-26,-25,-22,-22] },
    sax: { n: 192, lo: 49, hi: 80, regLow: 56.5, regHigh: 72.7, even: 0.3, attack: 0.1, release: 0.25, bite: 1.52, vibRate: 4.75, vibDepth: 0.0, shimLow: 0.08, shimMid: 0.46, shimHigh: 0.55,
      pp_low: [-12,-10,-8,-6,-4,-1,0,-1,-2,-5,-15,-27,-31,-33,-39,-46,-45,-52,-64,-68,-66,-75,-78,-82,-86],
      mf_low: [-10,-8,-6,-4,-2,-1,-1,0,-1,-3,-7,-16,-19,-20,-23,-29,-28,-34,-46,-55,-50,-62,-67,-71,-78],
      ff_low: [-11,-9,-7,-5,-3,-1,-1,0,-1,-4,-7,-14,-16,-19,-21,-25,-24,-30,-41,-52,-46,-52,-61,-63,-71],
      pp_high: [-16,-14,-12,-10,-8,-6,-4,-2,0,-4,-8,-13,-18,-22,-26,-28,-36,-46,-54,-56,-54,-65,-72,-80,-85],
      mf_high: [-16,-14,-12,-10,-8,-6,-4,-2,0,-3,-7,-8,-11,-16,-19,-22,-22,-27,-39,-45,-48,-56,-56,-63,-70],
      ff_high: [-16,-14,-12,-10,-8,-6,-4,-2,0,-4,-7,-9,-12,-15,-18,-22,-20,-24,-35,-46,-45,-50,-53,-61,-62],
      noise_low: [-85,-85,-85,-85,-85,-85,-83,-82,-79,-76,-74,-65,-51,-50,-46,-45,-41,-37,-32,-31,-28,-24,-22,-19,-16],
      noise_high: [-76,-76,-76,-76,-76,-76,-76,-76,-76,-76,-82,-76,-68,-68,-55,-58,-53,-52,-47,-42,-38,-36,-33,-31,-28] },
    horn: { n: 93, lo: 34, hi: 77, regLow: 45.9, regHigh: 70.0, even: 1.0, attack: 0.02, release: 0.07, bite: 0.85, vibRate: 4.02, vibDepth: 0.0, shimLow: 0.06, shimMid: 0.2, shimHigh: 0.61,
      pp_low: [-17,-15,-13,-11,-8,-5,-2,-1,0,-1,-4,-12,-16,-26,-31,-42,-55,-68,-75,-73,-78,-80,-84,-86,-88],
      mf_low: [-17,-15,-13,-11,-8,-5,-2,-1,0,-1,-4,-12,-16,-26,-31,-42,-55,-68,-75,-73,-78,-80,-84,-86,-88],
      ff_low: [-18,-16,-14,-12,-10,-7,-4,-2,0,0,-2,-8,-12,-19,-22,-22,-31,-44,-57,-52,-63,-70,-76,-84,-84],
      pp_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-3,-8,-15,-23,-32,-38,-51,-68,-74,-74,-79,-81,-87,-94,-100],
      mf_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-7,-13,-20,-26,-32,-43,-56,-66,-73,-80,-84,-89,-95,-100],
      ff_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,0,-2,-4,-8,-13,-16,-18,-24,-33,-38,-43,-49,-58,-66,-79,-79],
      noise_low: [-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-17,-19,-21,-13,-13,-13],
      noise_high: [-46,-46,-46,-46,-46,-46,-46,-46,-46,-46,-46,-46,-46,-46,-46,-46,-46,-39,-30,-31,-30,-31,-30,-24,-22] },
    trumpet: { n: 212, lo: 52, hi: 86, regLow: 60.1, regHigh: 78.1, even: 1.4, attack: 0.02, release: 0.17, bite: 0.83, vibRate: 4.77, vibDepth: 4.1, shimLow: 0.09, shimMid: 0.1, shimHigh: 0.4,
      pp_low: [-20,-18,-16,-14,-12,-10,-10,-10,-7,-5,-5,-3,-1,0,-6,-15,-26,-40,-53,-60,-73,-84,-92,-92,-93],
      mf_low: [-27,-25,-23,-21,-19,-17,-15,-13,-9,-7,-5,-3,-1,0,-4,-8,-15,-22,-35,-44,-54,-69,-89,-88,-93],
      ff_low: [-26,-24,-22,-20,-18,-16,-15,-13,-9,-7,-5,-3,-1,0,-4,-7,-13,-19,-27,-35,-43,-54,-72,-73,-85],
      pp_high: [-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,-1,0,0,-3,-10,-18,-29,-41,-50,-64,-78,-91,-92,-98],
      mf_high: [-24,-22,-20,-18,-16,-14,-12,-10,-8,-6,-4,-2,0,0,-2,-5,-10,-16,-25,-31,-40,-52,-70,-69,-83],
      ff_high: [-23,-21,-19,-17,-15,-13,-11,-9,-7,-5,-4,-2,-1,0,-1,-5,-9,-15,-22,-28,-36,-45,-63,-61,-74],
      noise_low: [-73,-73,-73,-73,-73,-73,-73,-79,-74,-69,-67,-62,-63,-59,-58,-54,-50,-46,-42,-36,-33,-27,-18,-14,-13],
      noise_high: [-74,-74,-74,-74,-74,-74,-74,-74,-74,-74,-74,-74,-70,-64,-66,-63,-61,-58,-54,-50,-47,-44,-40,-33,-29] },
    trombone: { n: 99, lo: 40, hi: 72, regLow: 47.9, regHigh: 64.1, even: 1.0, attack: 0.12, release: 0.28, bite: 0.98, vibRate: 5.5, vibDepth: 0.0, shimLow: 0.05, shimMid: 0.15, shimHigh: 0.28,
      pp_low: [-11,-9,-7,-5,-3,-3,-2,-1,0,-2,-4,-6,-13,-20,-37,-47,-58,-60,-69,-71,-72,-67,-74,-73,-74],
      mf_low: [-15,-13,-11,-9,-6,-5,-4,-2,0,-1,-1,-1,-4,-9,-14,-21,-29,-39,-52,-62,-72,-74,-80,-81,-85],
      ff_low: [-14,-12,-10,-8,-6,-6,-5,-4,-1,-2,-2,0,-4,-5,-8,-10,-13,-18,-24,-29,-35,-42,-53,-62,-73],
      pp_high: [-14,-12,-10,-8,-6,-4,-2,0,0,0,-1,-4,-10,-18,-30,-40,-55,-62,-71,-75,-75,-74,-81,-80,-81],
      mf_high: [-17,-15,-13,-11,-9,-7,-5,-3,-2,0,0,0,-2,-6,-10,-15,-22,-30,-41,-51,-64,-72,-78,-80,-88],
      ff_high: [-18,-16,-14,-12,-10,-8,-6,-4,-2,-1,0,0,-2,-4,-6,-8,-11,-14,-20,-25,-30,-35,-44,-53,-64],
      noise_low: [-63,-63,-63,-63,-63,-62,-63,-61,-56,-55,-54,-51,-48,-46,-42,-38,-34,-32,-27,-22,-17,-14,-11,-10,-10],
      noise_high: [-65,-65,-65,-65,-65,-65,-65,-65,-65,-67,-65,-58,-59,-58,-56,-53,-50,-48,-44,-36,-30,-24,-22,-19,-14] },
    tuba: { n: 100, lo: 26, hi: 60, regLow: 34.3, regHigh: 52.3, even: 1.4, attack: 0.05, release: 0.205, bite: 0.98, vibRate: 3.16, vibDepth: 0.0, shimLow: 0.12, shimMid: 0.47, shimHigh: 0.26,
      pp_low: [-13,-8,-5,-4,-2,-2,-1,0,-2,-9,-17,-23,-30,-32,-34,-36,-38,-40,-42,-44,-46,-48,-50,-52,-54],
      mf_low: [-16,-12,-10,-7,-4,-3,-2,0,0,-4,-11,-17,-23,-32,-41,-45,-45,-47,-49,-51,-53,-55,-57,-59,-61],
      ff_low: [-23,-19,-16,-13,-10,-8,-6,-2,0,-1,-3,-6,-8,-11,-17,-20,-31,-46,-47,-54,-54,-56,-58,-60,-62],
      pp_high: [-10,-8,-6,-4,-2,0,0,-1,-2,-7,-16,-23,-30,-39,-40,-42,-44,-46,-48,-50,-52,-54,-56,-58,-60],
      mf_high: [-12,-10,-8,-6,-4,-3,-2,0,0,-3,-12,-17,-23,-34,-45,-47,-50,-52,-56,-58,-60,-62,-64,-66,-68],
      ff_high: [-19,-17,-15,-13,-11,-8,-5,-3,0,0,-2,-5,-8,-12,-19,-24,-34,-48,-55,-59,-61,-62,-63,-65,-67],
      noise_low: [-35,-35,-35,-35,-35,-42,-39,-38,-37,-33,-28,-27,-21,-20,-21,-19,-16,-11,-7,-8,-8,-8,-8,-8,-8],
      noise_high: [-60,-60,-60,-60,-60,-60,-60,-60,-56,-53,-51,-48,-48,-44,-40,-35,-28,-21,-16,-14,-12,-11,-11,-11,-11] },
  };
  const SCALARS = ["lo", "hi", "regLow", "regHigh", "even", "attack", "release", "bite", "vibRate", "vibDepth", "shimLow", "shimMid",
    "shimHigh"];
  const ENVS = ["pp_low", "mf_low", "ff_low", "pp_high", "mf_high", "ff_high", "noise_low", "noise_high"];
  const NB = BANDS.length, VECTOR_LENGTH = ENVS.length * NB + SCALARS.length, LEVEL = 0.19;   // -19 dB at 0.6, with the band
  const NOISE_CAL = 20;           // the analysis's between-harmonic reading -> a noise density (set by measuring renders)
  const SHIM_CAL = 1.6;         // the wavering's depth -> as the analysis reads it back (set by measuring renders)
  const REGIONS = [1000, 4000];  // the shimmer's three regions: under 1 kHz, 1-4, over 4

  const vector = (name) => { const r = typeof name === "string" ? RECIPES[name] : name; return [...ENVS.flatMap((e) => r[e]), ...SCALARS.map((k) => r[k])]; };
  function fromVector(v) {
    const r = {};
    ENVS.forEach((e, i) => (r[e] = v.slice(i * NB, (i + 1) * NB)));
    SCALARS.forEach((k, i) => (r[k] = v[ENVS.length * NB + i]));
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
  const regU = (r, note) => Math.min(1, Math.max(0, (note - r.regLow) / Math.max(1, r.regHigh - r.regLow)));
  const atVel = (r, vel, note) => {                 // the envelope at a loudness (pp at 0, mf at 0.5, ff at 1) and pitch
    const v = Math.min(1, Math.max(0, vel)), u = regU(r, note);
    const at = (reg) => (v < 0.5 ? mix(r["pp_" + reg], r["mf_" + reg], v / 0.5) : mix(r["mf_" + reg], r["ff_" + reg], (v - 0.5) / 0.5));
    return mix(at("low"), at("high"), u);
  };

  /* the note's wave, one cycle per region (under 1 kHz, 1-4, over 4: each wavers on its own), from its harmonics'
     levels; tilt: dB per octave added (the onset's colour). Returns the tables and the gain that made the whole unit RMS */
  const TABLE = 32768;   // (long enough that reading it linearly adds no hiss of its own: images 80 dB down)
  function cycles(r, env, f, tilt, phases, split = true) {
    const K = Math.min(TABLE / 2 - 1, Math.floor(Math.min(16000, 0.45 * D.SR) / f));
    const hollow = Math.min(1, Math.max(0, (800 - f) / 400));     // the even-harmonic gap: low notes (measured under 400 Hz)
    const parts = split ? 3 : 1, re = [], im = [];
    for (let p = 0; p < parts; p++) { re.push(F(TABLE)); im.push(F(TABLE)); }
    let power = 0;
    for (let k = 1; k <= K; k++) {
      let db = bandDb(env, k * f) + tilt * Math.log2(k);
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

  /* slow random wavering, unit standard deviation, a new value every 64 samples smoothed over ~25 ms */
  function wander(rng, n) {
    const m = Math.ceil(n / 64) + 2, out = F(m), a = Math.exp(-64 / (0.025 * D.SR));
    let y = 0; const scale = Math.sqrt((1 + a) / (1 - a));
    for (let i = 0; i < 40; i++) y = a * y + (1 - a) * rng.normal();
    for (let i = 0; i < m; i++) { y = a * y + (1 - a) * rng.normal(); out[i] = y * scale; }
    return out;
  }

  /* one note. opt: { timbre (a name, blend, vector or recipe; cello if none), seed, vibrato (cents, a player's, added
     to the recipe's), rate (Hz) } */
  function render(note, dur, vel, opt = {}) {
    const r = timbre(opt.timbre || "cello"), rng = new D.Noise(((opt.seed || 1) * 2654435761 + note * 97) >>> 0);
    const f = 440 * Math.pow(2, (note - 69) / 12), env = atVel(r, vel, note);
    const phases = F(TABLE / 2); for (let k = 0; k < phases.length; k++) phases[k] = rng.uniform(0, TAU);
    const steady = cycles(r, env, f, 0, phases), onset = cycles(r, env, f, 6 * Math.log2(Math.max(0.25, r.bite || 1)), phases, false).tables[0];
    const [t0, t1, t2] = steady.tables;
    const attack = Math.max(0.01, r.attack), release = Math.max(0.03, r.release);
    const tauA = attack / 2.3, tauR = release / 3.45, hold = Math.max(dur, attack), n = Math.trunc((hold + 4 * tauR + 0.02) * SR);
    const depth = (r.vibDepth || 0) + (opt.vibrato || 0), rate = opt.rate || r.vibRate || 5.5;
    const shim = [r.shimLow || 0, r.shimMid || 0, r.shimHigh || 0].map((v) => v * SHIM_CAL), wv = shim.map(() => wander(rng, n));
    const lnTen = Math.log(10) / 20;
    const out = F(n);
    let ph = 0, drift = 0, g0 = 1, g1 = 1, g2 = 1;
    const inc = (f * TABLE) / SR, vibPh = rng.uniform(0, TAU);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      if ((i & 63) === 0) {
        drift += 0.02 * (rng.normal() - drift * 0.5);                          // a player's pitch never holds still
        const j = i >> 6;
        g0 = Math.exp(lnTen * shim[0] * wv[0][j]); g1 = Math.exp(lnTen * shim[1] * wv[1][j]); g2 = Math.exp(lnTen * shim[2] * wv[2][j]);
      }
      const vib = depth * Math.min(1, Math.max(0, (t - 0.15) / 0.35)) * Math.sin(TAU * rate * t + vibPh) + 1.5 * drift;
      ph += inc * Math.pow(2, vib / 1200);
      if (ph >= TABLE) ph -= TABLE;
      const j = Math.trunc(ph), fr = ph - j, j2 = (j + 1) & (TABLE - 1);
      const a = g0 * (t0[j] + (t0[j2] - t0[j]) * fr) + g1 * (t1[j] + (t1[j2] - t1[j]) * fr) + g2 * (t2[j] + (t2[j2] - t2[j]) * fr);
      const b = onset[j] + (onset[j2] - onset[j]) * fr;
      const w = Math.exp(-t / Math.max(0.02, tauA));                       // the onset's colour fades as it speaks
      const amp = (1 - Math.exp(-t / tauA)) * (t > hold ? Math.exp(-(t - hold) / tauR) : 1);
      out[i] = (a * (1 - w) + b * w) * amp;
    }
    // the air between the harmonics (bow, breath): its own spectrum, measured band by band against the harmonics',
    // a little more at the onset; it wavers with the top region
    const u = regU(r, note), nenv = mix(r.noise_low, r.noise_high, u), m = 8192, db = F(m / 2 + 1);
    // harmonic power per Hz around f, in the steady table's units: (a^2 g^2 / 2 per harmonic) over f Hz; white noise of
    // unit variance through a filter |H|^2 has (2/SR)|H|^2 per Hz
    const base = 20 * Math.log10(steady.gain) - 3 - 10 * Math.log10(f) + 10 * Math.log10(SR / 2) + NOISE_CAL;
    for (let k = 0; k <= m / 2; k++) { const fk = Math.max(20, (k * SR) / m); db[k] = bandDb(env, fk) + bandDb(nenv, fk) + base; }
    const shaped = D.synth.convolveIR(rng.normals(n), D.synth.minimumPhase(db, m));
    let want = 0; for (let k = 0; k <= m / 2; k++) want += Math.pow(10, db[k] / 10);
    want *= 2 / m;                                   // (minimumPhase gives its shape at unit peak: set the level here)
    let got = 0; for (let i = 0; i < n; i++) got += shaped[i] * shaped[i];
    const ng = Math.sqrt(want / (got / n + 1e-30));
    for (let i = 0; i < n; i++) shaped[i] *= ng;
    const burst = Math.max(0, (r.bite || 1) - 1) * 3;
    for (let i = 0; i < n; i++) {
      const t = i / SR, amp = (1 - Math.exp(-t / tauA)) * (t > hold ? Math.exp(-(t - hold) / tauR) : 1);
      out[i] += shaped[i] * amp * (1 + burst * Math.exp(-t / 0.05)) * Math.exp(lnTen * shim[2] * wv[2][i >> 6]);
    }
    const k = LEVEL * vel; for (let i = 0; i < n; i++) out[i] *= k;
    return out;
  }

  D.orchestra = { RECIPES, BANDS, SCALARS, ENVS, VECTOR_LENGTH, NAMES: Object.keys(RECIPES), vector, fromVector, timbre, render };
})(globalThis.DUSK = globalThis.DUSK || {});
