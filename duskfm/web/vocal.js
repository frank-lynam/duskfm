/* The person in the room: the sounds a person makes when they're not saying words. So far the hum (tuned by the
   owner's ear over three rounds): a buzzing glottal pulse (synth.js's, the choir's) through a nose (resonances at the
   murmur, ~260 Hz, and 2.25/2.75 kHz; the closed lips' notch at 1 kHz), expressing each note rather than hitting it,
   with a little "fullness" (a chest, warmer resonances, some of the measured moan's air, gestures.js: 0.2 of the way).
   Other voices (a whistle, a vowel choir, whispers, mouth percussion) are drafted outside the package until they're
   good; they add themselves to D.vocal.MOUTHS.
   render(kind, note, dur, vel, opt): opt { seed (a song's), from (the note before, when this one follows it), gap
   (seconds since it ended), full (0..1: the hum's fullness) }. */
(function (D) {
  "use strict";
  const { SR } = D, TAU = 2 * Math.PI;

  // a slow random line, unit size, a new value every 64 samples smoothed over tau seconds
  function wander(r, n, tau) {
    const m = Math.ceil(n / 64) + 2, out = new Float64Array(m), a = Math.exp(-64 / (tau * SR)), scale = Math.sqrt((1 + a) / (1 - a));
    let y = 0;
    for (let i = 0; i < 30; i++) y = a * y + (1 - a) * r.normal();
    for (let i = 0; i < m; i++) { y = a * y + (1 - a) * r.normal(); out[i] = y * scale; }
    return out;
  }

  /* ---- the hum ---- */
  // an RBJ biquad, run over x in place: kind "peak" (gain dB), "notch", "low"
  function biquad(x, kind, fc, q, gain = 0) {
    const w = (TAU * fc) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, gain / 40);
    let b0, b1, b2, a0, a1, a2;
    if (kind === "peak") { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else if (kind === "notch") { b0 = 1; b1 = -2 * c; b2 = 1; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const y = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = y; x[i] = y;
    }
    return x;
  }
  const closeMouth = (x) => { biquad(x, "peak", 270, 1.4, 6); biquad(x, "notch", 1000, 1.6); biquad(x, "peak", 2300, 3, -4); return biquad(biquad(x, "low", 2400, 0.7), "low", 2400, 0.7); };
  const envelope = (x, hold, att = 0.05, rel = 0.12) => {
    for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] *= Math.min(1, t / att) * (t > hold ? Math.exp(-(t - hold) / (rel / 3)) : 1); }
    const fade = Math.min(x.length, Math.trunc(0.006 * SR)); for (let i = 0; i < fade; i++) x[x.length - 1 - i] *= i / fade;
    return x;
  };
  const toLevel = (x, vel, at = -20) => {           // the held part at a level (rms), so the four compare fairly
    let e = 0, m = 0; for (let i = Math.trunc(0.1 * SR); i < x.length; i++) { e += x[i] * x[i]; m++; }
    const g = (vel / 0.6) * Math.pow(10, at / 20) / Math.sqrt(e / Math.max(1, m) + 1e-20);
    for (let i = 0; i < x.length; i++) x[i] *= g;
    return x;
  };
  const humSeed = (opt, note) => new D.Noise(((opt.seed ?? 1) * 2654435761 + Math.round(note * 31)) >>> 0);

  // the measured moan (gestures.js) held on the note, its colour steady, through a closed mouth: the nose's murmur up,
  // the lips' notch at 1 kHz, the top rolled off (the hum's fullness mixes some of it in)
  // made once per note (a few seconds, looped) and kept for the next 48 notes asked for: making a moan per note cost
  // more than all the rest of the hum
  const moans = new Map();
  function moanBed(note) {
    if (!moans.has(note)) {
      const x = D.gestures.make("moan", 7 + note, { dur: 1.6, f0: D.midiHz(note), contour: () => 0, steady: true, dark: 3, flicker: 0.5 });
      closeMouth(x);
      const m = Math.trunc(0.08 * SR);
      for (let i = 0; i < m; i++) { const u = i / m; x[i] = x[i] * u + x[x.length - m + i] * (1 - u); }   // a seamless loop
      moans.set(note, Float32Array.from(x.subarray(0, x.length - m)));
      if (moans.size > 48) moans.delete(moans.keys().next().value);
    }
    return moans.get(note);
  }
  function closedMoan(note, dur, vel, opt = {}) {
    const r = humSeed(opt, note), hold = Math.max(0.1, dur), bed = moanBed(Math.round(note)), n = Math.trunc((hold + 0.2) * SR), x = new Float64Array(n);
    for (let i = 0, b = r.randint(0, bed.length - 1); i < n; i++, b = b + 1 < bed.length ? b + 1 : 0) x[i] = bed[b];
    return toLevel(envelope(x, hold), vel);
  }
  /* The hum: the buzz through a nose, expressing the note rather than hitting it. Each note's way in is its own (a slow slide up, nearly
     straight, from just above, or the swing over), a long note sags a hair flat in its middle; it swells after it
     starts and brightens as it grows (more of the buzz through), easing back nasal and breathy; its vibrato blooms,
     widening and slowing, on long notes only; it lets go on an exhale. full (0..1) gives it more voice: a chest
     under it, wider warmer resonances, more harmonics, and some of the held moan's own air. */
  function humExpressive(note, dur, vel, opt, full) {
    const r = humSeed(opt, note), S = D.synth, hold = Math.max(0.1, dur), rel = 0.18, n = Math.trunc((hold + rel + 0.05) * SR);
    const f0 = D.midiHz(note), tab = S.glottalTable(Math.max(1, Math.min(80, Math.trunc((6000 + 2000 * Math.max(0, Math.min(1, +full || 0))) / f0)))), T = S.TABLE;
    const legato = opt.from != null && (opt.gap ?? 0) < 0.25;
    // the way in (cents over t)
    let way;
    if (legato) { const d = 100 * (opt.from - note), tg = r.uniform(0.09, 0.16); way = (t) => (t < tg ? d * (1 - (3 * (t / tg) ** 2 - 2 * (t / tg) ** 3)) : 0); }
    else {
      const k = r.choices(["slide", "straight", "above", "swing"], [0.35, 0.3, 0.1, 0.25]);
      if (k === "slide") { const d = -r.uniform(50, 90), tg = r.uniform(0.15, 0.28); way = (t) => (t < tg ? d * (1 - Math.sin((Math.PI / 2) * (t / tg))) : 0); }
      else if (k === "straight") { const d = -r.uniform(5, 15), tg = 0.05; way = (t) => (t < tg ? d * (1 - t / tg) : 0); }
      else if (k === "above") { const d = r.uniform(25, 45), tg = r.uniform(0.1, 0.18); way = (t) => (t < tg ? d * (1 - (3 * (t / tg) ** 2 - 2 * (t / tg) ** 3)) : 0); }
      else { const d = -r.uniform(40, 70), w = TAU * r.uniform(3.5, 4.5), z = 0.55, wd = w * Math.sqrt(1 - z * z); way = (t) => d * Math.exp(-z * w * t) * (Math.cos(wd * t) + (z / Math.sqrt(1 - z * z)) * Math.sin(wd * t)); }
    }
    const sag = hold > 0.8 ? -r.uniform(3, 8) : 0, longish = Math.min(1, Math.max(0, (hold - 0.45) / 0.8));
    const wan = wander(r, n, 0.3), jit = wander(r, n, 0.004), sh = wander(r, n, 0.03), vr = wander(r, n, 0.5);
    const vDepth = r.uniform(9, 16) * longish, vp0 = r.uniform(0, TAU);
    const peakAt = Math.min(0.5, 0.25 + 0.25 * hold) * hold, swellBy = r.uniform(0.25, 0.45) * (0.4 + 0.6 * longish);
    let x = new Float64Array(n), lp = 0, acc = 0, f = f0, vp = vp0, bright = 0.5, air = 0.06, swell = 1;
    const lpA = Math.exp((-TAU * 700) / SR);
    for (let i = 0; i < n; i++) {
      const t = i / SR, j = i >> 6;
      if ((i & 15) === 0) {
        const u = Math.min(1, t / hold);
        swell = t < peakAt ? 1 - swellBy + swellBy * Math.sin((Math.PI / 2) * (t / peakAt)) : 1 - 0.5 * swellBy * ((t - peakAt) / Math.max(0.05, hold - peakAt));
        bright = 0.35 + 0.65 * Math.max(0, Math.min(1, (swell - (1 - swellBy)) / Math.max(1e-3, swellBy)));
        air = 0.04 + 0.08 * (1 - bright) + (t > hold ? 0.15 : 0);
        const bloom = Math.max(0, Math.min(1, (t - 0.25) / Math.max(0.3, hold * 0.7)));
        vp += (TAU * (5.6 - 0.8 * bloom) * (1 + 0.08 * vr[j]) * 16) / SR;
        const vs = Math.sin(vp);
        const c = way(t) + sag * Math.sin(Math.PI * u) + 3 * wan[j] + 0.9 * jit[j] + vDepth * bloom * (vs > 0 ? 0.55 * vs : vs);
        f = f0 * Math.pow(2, c / 1200);
      }
      acc += f / SR; acc -= Math.floor(acc);
      const g = tab[Math.floor(acc * T) % T] * (1 + 0.06 * sh[j]);
      lp = lpA * lp + (1 - lpA) * g;
      const src = lp + bright * (g - lp);             // brighter as it swells: more of the buzz's top through
      const a = Math.min(1, t / 0.04) * (t > hold ? Math.exp(-(t - hold) / (rel / 3)) : 1);
      x[i] = (src * swell + (acc < 0.55 ? air * r.normal() : 0) * (0.6 + 0.4 * swell)) * a + (t > hold ? 0.03 * r.normal() * Math.exp(-(t - hold) / 0.09) : 0);
    }
    // fullness (0 = E .. 1 = F): a chest under the nose, wider warmer resonances, and the moan's own air
    const w = Math.max(0, Math.min(1, +full || 0)), mix = (a, b) => a + (b - a) * w;
    const chest = w > 0 ? S.resonate(Float64Array.from(x), 150, 110) : null;
    x = S.resonate(x, mix(260, 270) * (1 + 0.04 * r.normal()), mix(90, 120));
    if (chest) for (let i = 0; i < n; i++) x[i] += 0.35 * w * chest[i];
    for (const [fc, bw] of [[mix(2250, 2200), mix(250, 320)], [mix(2750, 2800), mix(300, 380)]]) x = S.resonate(x, fc * (1 + 0.04 * r.normal()), bw);
    biquad(x, "notch", 1000, mix(1.4, 1.2));
    if (w > 0) {
      const m = closedMoan(note, dur, vel, opt);
      toLevel(x, vel);
      for (let i = 0; i < n && i < m.length; i++) x[i] = (1 - 0.15 * w) * x[i] + 0.35 * w * m[i];
    }
    const fade = Math.min(n, Math.trunc(0.006 * SR)); for (let i = 0; i < fade; i++) x[n - 1 - i] *= i / fade;
    return toLevel(x, vel);
  }
  const FULL = 0.2;                                  // the owner's number, by ear (0 the plain buzz .. 1 too far)
  const hum = (note, dur, vel, opt = {}) => humExpressive(note, dur, vel, opt, opt.full ?? FULL);



  const MOUTHS = { hum }, KINDS = ["hum"];
  const render = (kind, note, dur, vel, opt) => MOUTHS[kind](note, dur, vel, opt || {});
  D.vocal = { KINDS, MOUTHS, render, hum, kit: { wander, biquad, closeMouth, envelope, toLevel, humSeed } };
})(globalThis.DUSK = globalThis.DUSK || {});
