/* The orchestra: eleven instruments as points in one space of numbers, so any blend of them plays too (half cello,
   half trombone is a real instrument here, not two playing at once).

   Each recipe is the median of many notes (93 to 352 each) from the University of Iowa's instrument recordings
   (theremin.music.uiowa.edu/MIS.html), measured, never shipped: no single note can be rebuilt from them.
   - pp_low .. ff_high: the harmonics' level wherever they fall, in third-octave bands 63 Hz .. 10 kHz, as a density
     (each harmonic's power over the spacing between harmonics, dB from the loudest band), so a body's resonance reads
     the same under a low note's many harmonics as under a high note's few: what makes a cello a cello whatever note it
     plays. One for each loudness (pp, mf, ff) in each half of its range (low, high: centred on the MIDI notes regLow
     and regHigh), since an instrument's colour moves with both. Where no harmonic was measured (below the lowest
     note, above the top), the nearest band falls 6 dB an octave.
   - even: how much quieter the 2nd, 4th and 6th harmonics are than their neighbours, in the low notes (a clarinet's
     -20 dB: its hollow sound). noise: the air between the harmonics (bow, breath). bite: the onset's brightness
     against the steady note (above 1: a breathy or scratchy start; below: brass speaking dark). attack and release:
     seconds to within 6 dB of full, and from the end to -30 dB. vibRate (Hz), vibDepth (cents): what the recordings
     did (most of Iowa's strings and brass were recorded without vibrato; opt.vibrato adds a player's).
   A timbre is a recipe, a blend ({ cello: 0.5, trombone: 0.5 }) or a vector (vector() / fromVector(): every number
   in one array, VECTOR_LENGTH long, for exploring the space). The blend is of the numbers, band by band in dB. */
(function (D) {
  "use strict";
  const { SR } = D, TAU = 2 * Math.PI, F = (n) => new Float64Array(n);
  const BANDS = [63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000,
    6300, 8000, 10000];
  const LB = BANDS.map(Math.log2);
  const RECIPES = {
    violin: { n: 288, lo: 56, hi: 102, regLow: 68.9, regHigh: 84.0, even: 1.2, noise: -45.9, attack: 0.42, release: 0.705, bite: 0.93, vibRate: 4.14, vibDepth: 0.0,
      pp_low: [-14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -0.5, -1.5, -4.3, -6.9, -11.9, -14.0, -16.0, -18.6, -23.2, -29.1, -33.8, -47.1, -57.8, -67.7, -71.0],
      mf_low: [-14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -0.3, -0.9, -3.9, -6.8, -10.4, -13.1, -11.8, -11.8, -15.8, -21.2, -25.7, -35.4, -46.7, -50.5, -57.2],
      ff_low: [-14.5, -12.5, -10.5, -8.5, -6.5, -4.5, -2.5, -0.5, 0.0, -1.0, -4.0, -4.7, -8.5, -12.6, -10.8, -10.2, -9.8, -17.0, -17.6, -28.0, -37.2, -47.7, -53.5],
      pp_high: [-22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -2.9, -4.7, -6.2, -6.1, -7.7, -11.3, -17.9, -24.1, -34.3, -41.0, -48.1],
      mf_high: [-22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -2.0, -2.5, -2.9, -2.7, -4.8, -7.0, -13.2, -17.8, -26.5, -33.4, -38.6],
      ff_high: [-22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -3.5, -4.5, -5.8, -5.1, -6.6, -11.2, -13.6, -20.0, -26.1, -30.4, -34.7] },
    cello: { n: 352, lo: 38, hi: 79, regLow: 50.2, regHigh: 65.5, even: -0.3, noise: -34.4, attack: 0.435, release: 0.46, bite: 1.04, vibRate: 3.17, vibDepth: 0.0,
      pp_low: [-10.2, -8.2, -3.9, -1.4, 0.0, -0.1, -2.0, -3.9, -7.9, -12.1, -14.0, -10.4, -16.5, -19.0, -21.0, -23.0, -33.5, -48.2, -54.3, -63.4, -64.4, -64.5, -73.8],
      mf_low: [-8.2, -6.2, -4.2, -1.8, -0.6, 0.0, -1.2, -3.1, -4.6, -8.6, -11.0, -5.7, -10.2, -11.4, -14.4, -13.8, -24.8, -38.8, -46.8, -52.7, -53.9, -59.9, -70.4],
      ff_low: [-7.4, -5.4, -3.4, -2.0, -1.3, 0.0, -1.9, -2.7, -3.5, -7.6, -9.0, -5.6, -8.2, -9.0, -9.7, -10.6, -21.2, -33.3, -40.3, -47.5, -49.2, -52.8, -63.9],
      pp_high: [-12.5, -10.5, -8.5, -6.5, -4.5, -2.5, -0.5, -0.5, 0.0, -1.9, -3.3, -3.1, -4.3, -6.6, -9.7, -9.2, -18.4, -28.0, -39.3, -45.9, -50.4, -53.9, -64.7],
      mf_high: [-12.3, -10.3, -8.3, -6.3, -4.3, -2.3, -0.3, -0.8, -0.5, -0.3, 0.0, -1.4, -2.2, -3.9, -4.3, -3.8, -14.8, -22.2, -31.5, -38.4, -41.0, -46.2, -60.1],
      ff_high: [-13.2, -11.2, -9.2, -7.2, -5.2, -3.2, -1.2, -0.4, 0.0, -0.2, -1.1, -2.0, -3.4, -3.7, -3.8, -4.1, -10.1, -19.7, -28.4, -36.0, -37.2, -43.7, -51.8] },
    flute: { n: 114, lo: 59, hi: 96, regLow: 68.0, regHigh: 87.2, even: -0.9, noise: -29.6, attack: 0.155, release: 0.235, bite: 1.62, vibRate: 4.81, vibDepth: 11.6,
      pp_low: [-16.5, -14.5, -12.5, -10.5, -8.5, -6.5, -4.5, -2.5, -0.5, 0.0, -4.6, -11.1, -11.8, -15.4, -17.1, -27.0, -34.2, -46.5, -53.1, -59.6, -64.5, -66.8, -66.6],
      mf_low: [-16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -1.6, -3.6, -6.8, -10.7, -12.5, -15.7, -20.4, -31.2, -39.5, -46.9, -51.9, -57.6, -62.7, -62.9],
      ff_low: [-17.1, -15.1, -13.1, -11.1, -9.1, -7.1, -5.1, -3.1, -1.1, -0.3, 0.0, -2.4, -3.9, -7.3, -11.7, -15.9, -21.0, -29.8, -40.5, -43.9, -53.0, -56.1, -55.2],
      pp_high: [-26.0, -24.0, -22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -5.1, -12.2, -17.9, -26.7, -32.8, -38.7, -46.7, -51.2, -56.3],
      mf_high: [-26.0, -24.0, -22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -2.5, -4.3, -10.7, -18.5, -26.2, -32.5, -40.0, -44.0, -48.0],
      ff_high: [-26.0, -24.0, -22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -1.7, -5.4, -12.1, -17.0, -25.2, -34.6, -39.6, -44.0, -44.9] },
    oboe: { n: 97, lo: 58, hi: 92, regLow: 68.0, regHigh: 84.1, even: 0.8, noise: -49.5, attack: 0.04, release: 0.12, bite: 1.04, vibRate: 5.5, vibDepth: 0.0,
      pp_low: [-17.7, -15.7, -13.7, -11.7, -9.7, -7.7, -5.7, -3.7, -1.7, -1.1, -1.6, -2.4, -1.3, 0.0, -10.9, -23.4, -29.8, -36.5, -40.7, -48.8, -59.0, -62.2, -66.4],
      mf_low: [-26.7, -24.7, -22.7, -20.7, -18.7, -16.7, -14.7, -12.7, -10.7, -10.1, -8.4, -5.0, -3.1, 0.0, -3.1, -17.5, -26.3, -22.4, -29.1, -46.7, -55.0, -64.7, -66.4],
      ff_low: [-27.8, -25.8, -23.8, -21.8, -19.8, -17.8, -15.8, -13.8, -11.8, -9.8, -9.2, -7.7, -3.6, 0.0, -6.7, -21.3, -24.3, -20.4, -27.2, -32.4, -43.7, -54.8, -58.9],
      pp_high: [-26.0, -24.0, -22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -1.9, -8.2, -17.1, -27.6, -29.8, -40.9, -50.3, -55.5, -60.5],
      mf_high: [-26.0, -24.0, -22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -2.8, -8.5, -14.0, -18.9, -23.8, -31.5, -45.5, -61.4, -63.4],
      ff_high: [-24.8, -22.8, -20.8, -18.8, -16.8, -14.8, -12.8, -10.8, -8.8, -6.8, -4.8, -2.8, -0.8, 0.0, -3.1, -6.7, -10.4, -14.8, -17.4, -21.1, -38.6, -49.8, -55.6] },
    clarinet: { n: 139, lo: 51, hi: 95, regLow: 60.9, regHigh: 84.1, even: -20.1, noise: -38.5, attack: 0.07, release: 0.08, bite: 1.3, vibRate: 5.5, vibDepth: 0.0,
      pp_low: [-12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -8.7, -12.8, -12.4, -17.4, -18.9, -23.2, -35.8, -43.1, -46.7, -42.6, -43.7, -52.3, -56.6, -59.6, -59.7, -61.1],
      mf_low: [-12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -5.9, -4.4, -2.2, -5.4, -1.0, -2.2, -6.7, -11.4, -19.3, -21.3, -25.7, -36.2, -46.5, -56.9, -58.3, -60.9],
      ff_low: [-12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -6.0, -5.5, -3.3, -5.8, -0.5, -1.4, -4.0, -5.5, -15.1, -16.6, -22.2, -27.9, -38.8, -49.0, -52.2, -55.1],
      pp_high: [-24.0, -22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -1.7, -6.9, -12.3, -27.3, -34.2, -46.0, -52.3, -57.8, -62.7, -64.1],
      mf_high: [-24.0, -22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -4.2, -5.4, -5.0, -11.9, -16.8, -25.5, -33.3, -44.5, -48.5, -55.6],
      ff_high: [-24.0, -22.0, -20.0, -18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -0.8, -3.4, -8.9, -14.7, -13.9, -18.5, -25.9, -41.0, -42.7, -49.8] },
    bassoon: { n: 107, lo: 34, hi: 74, regLow: 44.0, regHigh: 65.6, even: 2.3, noise: -33.1, attack: 0.02, release: 0.12, bite: 0.82, vibRate: 3.99, vibDepth: 0.0,
      pp_low: [-16.5, -14.5, -12.5, -11.9, -11.2, -9.4, -8.8, -6.3, -3.2, 0.0, -9.8, -18.1, -35.2, -34.3, -50.0, -51.1, -66.5, -65.9, -68.7, -77.4, -82.0, -84.3, -86.3],
      mf_low: [-18.9, -16.9, -14.9, -15.9, -16.6, -15.1, -13.0, -10.1, -5.3, 0.0, -9.6, -18.5, -25.1, -21.5, -39.6, -38.0, -57.3, -58.8, -59.3, -68.0, -79.7, -84.2, -86.2],
      ff_low: [-19.2, -17.2, -15.2, -13.2, -15.3, -14.2, -11.9, -8.2, -3.0, 0.0, -10.4, -18.6, -23.1, -19.7, -32.4, -35.4, -44.6, -48.6, -50.0, -54.3, -64.3, -72.7, -74.7],
      pp_high: [-17.6, -15.6, -13.6, -11.6, -9.6, -7.6, -5.6, -3.6, -0.4, 0.0, -3.2, -9.9, -23.5, -26.1, -43.2, -44.1, -56.8, -56.8, -60.4, -67.6, -76.4, -81.8, -81.4],
      mf_high: [-16.8, -14.8, -12.8, -10.8, -8.8, -6.8, -4.8, -2.8, -0.8, 0.0, -1.9, -6.5, -11.6, -17.2, -29.0, -35.4, -48.5, -50.0, -56.1, -61.7, -69.4, -74.3, -75.9],
      ff_high: [-17.5, -15.5, -13.5, -11.5, -9.5, -7.5, -5.5, -3.5, -1.5, 0.0, -1.8, -8.5, -12.2, -14.1, -25.6, -28.8, -39.9, -42.0, -45.5, -51.9, -63.2, -67.0, -65.4] },
    sax: { n: 192, lo: 49, hi: 80, regLow: 56.5, regHigh: 72.7, even: 0.3, noise: -36.4, attack: 0.1, release: 0.25, bite: 1.52, vibRate: 4.75, vibDepth: 0.0,
      pp_low: [-11.5, -9.5, -7.5, -5.5, -3.5, -1.4, 0.0, -0.6, -2.1, -5.4, -15.4, -26.7, -31.0, -33.3, -39.0, -46.0, -45.4, -52.5, -64.4, -68.1, -65.7, -74.8, -78.4],
      mf_low: [-10.2, -8.2, -6.2, -4.2, -2.2, -1.4, -0.6, 0.0, -0.9, -3.4, -7.2, -16.2, -19.0, -20.2, -22.8, -29.0, -27.8, -33.9, -46.0, -54.7, -50.5, -61.6, -66.9],
      ff_low: [-10.9, -8.9, -6.9, -4.9, -2.9, -1.4, -0.6, 0.0, -1.2, -3.5, -7.3, -14.3, -15.8, -18.7, -21.0, -25.3, -24.3, -29.8, -41.2, -52.2, -46.1, -52.1, -61.3],
      pp_high: [-16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -4.1, -7.8, -13.2, -18.3, -22.2, -25.6, -27.7, -36.2, -45.6, -53.6, -55.9, -54.4, -64.7, -71.7],
      mf_high: [-16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -2.7, -6.7, -8.2, -10.7, -15.8, -18.6, -21.6, -21.5, -26.6, -39.1, -45.4, -48.2, -55.9, -55.5],
      ff_high: [-16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -3.6, -7.1, -8.8, -11.9, -14.6, -17.6, -21.6, -20.5, -24.0, -35.3, -46.2, -44.7, -50.1, -53.0] },
    horn: { n: 93, lo: 34, hi: 77, regLow: 45.9, regHigh: 70.0, even: 1.0, noise: -33.6, attack: 0.02, release: 0.07, bite: 0.85, vibRate: 4.02, vibDepth: 0.0,
      pp_low: [-16.8, -14.8, -12.8, -10.8, -8.1, -5.3, -2.2, -1.0, 0.0, -0.6, -3.7, -11.5, -16.2, -26.5, -31.4, -42.3, -55.4, -68.6, -76.3, -73.8, -83.5, -83.5, -85.5],
      mf_low: [-16.8, -14.8, -12.8, -10.8, -8.1, -5.3, -2.2, -1.0, 0.0, -0.6, -3.7, -11.5, -16.2, -26.5, -31.4, -42.3, -55.4, -68.6, -76.3, -73.8, -83.5, -83.5, -85.5],
      ff_low: [-17.8, -15.8, -13.8, -11.9, -9.5, -6.9, -4.1, -2.0, -0.1, 0.0, -2.4, -7.8, -11.8, -19.3, -22.3, -21.7, -31.1, -44.2, -57.1, -52.1, -59.5, -68.4, -72.2],
      pp_high: [-18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -3.0, -8.0, -15.1, -22.8, -32.2, -37.9, -51.3, -68.3, -74.1, -74.5, -79.1, -81.4, -87.8],
      mf_high: [-18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -2.4, -7.1, -13.3, -20.3, -26.4, -32.1, -42.9, -56.4, -65.6, -73.2, -79.6, -84.3, -89.4],
      ff_high: [-18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -1.5, -4.4, -8.5, -13.4, -16.4, -18.1, -23.7, -33.2, -38.3, -43.0, -48.7, -58.0, -66.2] },
    trumpet: { n: 212, lo: 52, hi: 86, regLow: 60.1, regHigh: 78.1, even: 1.4, noise: -46.0, attack: 0.02, release: 0.17, bite: 0.83, vibRate: 4.77, vibDepth: 4.1,
      pp_low: [-20.3, -18.3, -16.3, -14.3, -12.3, -10.3, -10.3, -10.2, -6.9, -5.3, -4.6, -3.1, -1.3, 0.0, -5.5, -14.9, -26.4, -40.3, -53.3, -60.3, -72.7, -83.9, -92.3],
      mf_low: [-26.6, -24.6, -22.6, -20.6, -18.6, -16.6, -15.2, -13.4, -8.7, -6.8, -5.4, -3.4, -1.3, 0.0, -3.8, -8.1, -14.9, -22.5, -34.7, -43.7, -53.8, -68.7, -88.7],
      ff_low: [-26.5, -24.5, -22.5, -20.5, -18.5, -16.5, -14.9, -12.9, -9.4, -6.8, -5.3, -3.1, -1.2, 0.0, -3.8, -7.3, -13.1, -19.2, -27.0, -34.7, -42.6, -53.5, -72.5],
      pp_high: [-22.5, -20.5, -18.5, -16.5, -14.5, -12.5, -10.5, -8.5, -6.5, -4.5, -2.5, -1.0, 0.0, -0.5, -3.2, -10.0, -17.6, -28.6, -41.1, -50.5, -64.1, -77.7, -92.5],
      mf_high: [-24.5, -22.5, -20.5, -18.5, -16.5, -14.5, -12.5, -10.5, -8.5, -6.5, -4.5, -2.3, -0.5, 0.0, -1.6, -5.3, -9.9, -16.4, -25.1, -31.1, -40.4, -52.0, -69.9],
      ff_high: [-23.3, -21.3, -19.3, -17.3, -15.3, -13.3, -11.3, -9.3, -7.3, -5.3, -4.2, -2.3, -0.8, 0.0, -1.4, -5.0, -9.1, -14.8, -22.1, -28.3, -35.8, -45.3, -63.3] },
    trombone: { n: 99, lo: 40, hi: 72, regLow: 47.9, regHigh: 64.1, even: 1.0, noise: -40.0, attack: 0.12, release: 0.28, bite: 0.98, vibRate: 5.5, vibDepth: 0.0,
      pp_low: [-11.3, -9.3, -7.3, -5.3, -3.2, -2.6, -2.0, -1.4, 0.0, -2.1, -3.5, -5.9, -13.3, -20.5, -37.0, -47.2, -57.6, -59.9, -69.1, -71.3, -72.1, -66.3, -75.3],
      mf_low: [-14.7, -12.7, -10.7, -8.7, -6.4, -4.8, -4.4, -2.5, 0.0, -0.6, -0.7, -0.7, -4.5, -8.7, -14.2, -20.8, -28.6, -39.0, -52.1, -62.3, -73.2, -74.0, -81.5],
      ff_low: [-13.7, -11.7, -9.7, -7.7, -6.4, -5.8, -5.1, -3.6, -0.9, -1.7, -1.5, 0.0, -3.5, -5.2, -8.2, -10.0, -13.3, -18.2, -23.5, -28.8, -34.7, -41.5, -51.9],
      pp_high: [-14.5, -12.5, -10.5, -8.5, -6.5, -4.5, -2.5, -0.5, 0.0, -0.2, -1.0, -3.8, -9.8, -18.0, -29.8, -40.2, -54.7, -62.2, -70.8, -74.9, -75.1, -74.0, -80.7],
      mf_high: [-17.4, -15.4, -13.4, -11.4, -9.4, -7.4, -5.4, -3.4, -2.1, -0.1, 0.0, -0.2, -2.5, -5.7, -9.7, -14.7, -21.5, -30.2, -40.9, -50.8, -64.4, -72.4, -78.3],
      ff_high: [-18.0, -16.0, -14.0, -12.0, -10.0, -8.0, -6.0, -4.0, -2.0, -0.6, 0.0, -0.2, -1.5, -3.6, -5.5, -7.7, -10.7, -14.2, -19.5, -24.7, -29.6, -34.7, -43.8] },
    tuba: { n: 100, lo: 26, hi: 60, regLow: 34.3, regHigh: 52.3, even: 1.4, noise: -40.0, attack: 0.05, release: 0.205, bite: 0.98, vibRate: 3.16, vibDepth: 0.0,
      pp_low: [-13.1, -8.1, -5.1, -3.5, -2.4, -1.7, -0.6, 0.0, -2.4, -8.6, -16.9, -23.4, -29.8, -33.3, -38.0, -37.8, -40.2, -41.0, -43.0, -45.0, -47.0, -49.0, -51.0],
      mf_low: [-16.5, -12.1, -9.9, -6.9, -4.4, -3.4, -2.2, -0.1, 0.0, -3.9, -11.3, -16.8, -23.4, -32.5, -43.5, -44.8, -49.5, -51.2, -51.4, -51.9, -53.9, -55.9, -57.9],
      ff_low: [-22.9, -18.8, -15.7, -13.2, -10.2, -7.8, -5.6, -2.4, 0.0, -0.6, -2.8, -5.5, -7.9, -10.7, -16.6, -20.5, -30.7, -49.6, -47.1, -49.1, -51.1, -53.1, -55.1],
      pp_high: [-10.0, -8.0, -6.0, -4.0, -2.0, 0.0, -0.3, -0.8, -2.3, -6.7, -16.2, -23.4, -29.7, -38.6, -42.0, -46.0, -48.9, -50.8, -50.6, -52.0, -50.9, -51.9, -52.7],
      mf_high: [-12.1, -10.1, -8.1, -6.1, -4.1, -2.8, -1.5, -0.3, 0.0, -3.0, -12.2, -16.7, -22.9, -34.0, -44.7, -46.8, -50.7, -56.1, -56.7, -56.6, -58.1, -56.8, -58.4],
      ff_high: [-18.8, -16.8, -14.8, -12.8, -10.8, -8.1, -5.3, -2.8, 0.0, -0.1, -2.2, -5.3, -8.4, -11.9, -18.8, -24.0, -33.7, -47.8, -54.8, -59.8, -65.1, -66.2, -64.4] },
  };
  const SCALARS = ["lo", "hi", "regLow", "regHigh", "even", "noise", "attack", "release", "bite", "vibRate", "vibDepth"];
  const ENVS = ["pp_low", "mf_low", "ff_low", "pp_high", "mf_high", "ff_high"];
  const NB = BANDS.length, VECTOR_LENGTH = ENVS.length * NB + SCALARS.length, LEVEL = 0.19;   // -19 dB at 0.6, with the band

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
    if (x >= LB[NB - 1]) return bands[NB - 1] - 6 * (x - LB[NB - 1]);
    let i = 0; while (LB[i + 1] < x) i++;
    return bands[i] + ((bands[i + 1] - bands[i]) * (x - LB[i])) / (LB[i + 1] - LB[i]);
  };
  const mix = (a, b, u) => a.map((x, i) => x + (b[i] - x) * u);
  const atVel = (r, vel, note) => {                 // the envelope at a loudness (pp at 0, mf at 0.5, ff at 1) and pitch
    const v = Math.min(1, Math.max(0, vel)), u = Math.min(1, Math.max(0, (note - r.regLow) / Math.max(1, r.regHigh - r.regLow)));
    const at = (reg) => (v < 0.5 ? mix(r["pp_" + reg], r["mf_" + reg], v / 0.5) : mix(r["mf_" + reg], r["ff_" + reg], (v - 0.5) / 0.5));
    return mix(at("low"), at("high"), u);
  };

  /* one cycle of the note's wave, from its harmonics' levels (tilt: dB per octave added, for the onset's colour) */
  const TABLE = 4096;
  function cycle(r, env, f, tilt, phases) {
    const re = F(TABLE), im = F(TABLE), K = Math.min(TABLE / 2 - 1, Math.floor(Math.min(10000, 0.45 * SR) / f));
    const hollow = Math.min(1, Math.max(0, (800 - f) / 400));     // the even-harmonic gap: low notes (measured under 400 Hz)
    for (let k = 1; k <= K; k++) {
      let db = bandDb(env, k * f) + tilt * Math.log2(k);
      if (k % 2 === 0 && k <= 10) db += r.even * hollow * (1 - (k - 2) / 10);
      const a = Math.pow(10, db / 20);
      re[k] = a * Math.cos(phases[k]); im[k] = a * Math.sin(phases[k]);
      re[TABLE - k] = re[k]; im[TABLE - k] = -im[k];
    }
    D.fft(re, im, true);
    let p = 0; for (let i = 0; i < TABLE; i++) p += re[i] * re[i];
    const g = 1 / Math.sqrt(p / TABLE + 1e-30);
    for (let i = 0; i < TABLE; i++) re[i] *= g;
    return re;                                       // unit RMS
  }

  /* one note. opt: { timbre (a name, blend, vector or recipe; cello if none), seed, vibrato (cents, a player's, added
     to the recipe's), rate (Hz) } */
  function render(note, dur, vel, opt = {}) {
    const r = timbre(opt.timbre || "cello"), rng = new D.Noise(((opt.seed || 1) * 2654435761 + note * 97) >>> 0);
    const f = 440 * Math.pow(2, (note - 69) / 12), env = atVel(r, vel, note);
    const phases = F(TABLE / 2); for (let k = 0; k < phases.length; k++) phases[k] = rng.uniform(0, TAU);
    const steady = cycle(r, env, f, 0, phases), onset = cycle(r, env, f, 6 * Math.log2(Math.max(0.25, r.bite || 1)), phases);
    const attack = Math.max(0.01, r.attack), release = Math.max(0.03, r.release);
    const tauA = attack / 2.3, tauR = release / 3.45, hold = Math.max(dur, attack), n = Math.trunc((hold + 4 * tauR + 0.02) * SR);
    const depth = (r.vibDepth || 0) + (opt.vibrato || 0), rate = opt.rate || r.vibRate || 5.5;
    const out = F(n);
    let ph = 0, drift = 0;
    const inc = (f * TABLE) / SR, vibPh = rng.uniform(0, TAU);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      if ((i & 63) === 0) drift += 0.02 * (rng.normal() - drift * 0.5);       // a player's pitch never holds still
      const vib = depth * Math.min(1, Math.max(0, (t - 0.15) / 0.35)) * Math.sin(TAU * rate * t + vibPh) + 1.5 * drift;
      ph += inc * Math.pow(2, vib / 1200);
      if (ph >= TABLE) ph -= TABLE;
      const j = Math.trunc(ph), fr = ph - j, j2 = (j + 1) & (TABLE - 1);
      const a = steady[j] + (steady[j2] - steady[j]) * fr, b = onset[j] + (onset[j2] - onset[j]) * fr;
      const w = Math.exp(-t / Math.max(0.02, tauA));                       // the onset's colour fades as it speaks
      const amp = (1 - Math.exp(-t / tauA)) * (t > hold ? Math.exp(-(t - hold) / tauR) : 1);
      out[i] = (a * (1 - w) + b * w) * amp;
    }
    // the air between the harmonics (bow, breath), shaped like the instrument, a little more at the onset
    const nl = Math.pow(10, (r.noise || -60) / 20);
    if (nl > 1e-4) {
      const m = 8192, db = F(m / 2 + 1);
      for (let k = 0; k <= m / 2; k++) db[k] = bandDb(env, Math.max(20, (k * SR) / m)) - bandDb(env, 2000);
      const shaped = D.synth.convolveIR(rng.normals(n), D.synth.minimumPhase(db, m));
      let p = 0; for (let i = 0; i < n; i++) p += shaped[i] * shaped[i];
      const g = nl * 2 / Math.sqrt(p / n + 1e-30), burst = Math.max(0, (r.bite || 1) - 1) * 3;
      for (let i = 0; i < n; i++) {
        const t = i / SR, amp = (1 - Math.exp(-t / tauA)) * (t > hold ? Math.exp(-(t - hold) / tauR) : 1);
        out[i] += shaped[i] * g * amp * (1 + burst * Math.exp(-t / 0.05));
      }
    }
    const k = LEVEL * vel; for (let i = 0; i < n; i++) out[i] *= k;
    return out;
  }

  D.orchestra = { RECIPES, BANDS, SCALARS, ENVS, VECTOR_LENGTH, NAMES: Object.keys(RECIPES), vector, fromVector, timbre, render };
})(globalThis.DUSK = globalThis.DUSK || {});
