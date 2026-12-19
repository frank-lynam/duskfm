/* The person in the room: the sounds a person makes when they're not saying words. So far the hum (tuned by the
   owner's ear over three rounds): a buzzing glottal pulse (synth.js's, the choir's) through a nose (resonances at the
   murmur, ~260 Hz, and 2.25/2.75 kHz; the closed lips' notch at 1 kHz), expressing each note rather than hitting it,
   with a little "fullness" (a chest, warmer resonances, some of the measured moan's air, gestures.js: 0.2 of the way).
   And the whistle (tuned the same way, against the owner's own whistling: see whistle()). Other voices (a vowel
   choir, whispers, mouth percussion) are drafted outside the package until they're good; they add themselves to
   D.vocal.MOUTHS.
   render(kind, note, dur, vel, opt): opt { seed (a song's), from (the note before, when this one follows it), gap
   (seconds since it ended), full (0..1: the hum's fullness), harm, sloppy, air (the whistle's) }. */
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
    let [x, n, r] = buzz(note, dur, opt, full);
    const S = D.synth;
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
  /* The voice before its mouth (the hum's, and the choir's): [x, n, r]. A singer (the choir) passes opt.vib (vibrato
     cents), vrate, wanC (how loosely they hold the pitch), airK (breath), det (cents off) and soft (how gently in: a
     slower swell, more and deeper scoops from below; the owner's ear put it near 2). */
  function buzz(note, dur, opt, full) {
    const r = humSeed(opt, note), S = D.synth, hold = Math.max(0.1, dur), rel = 0.18, n = Math.trunc((hold + rel + 0.05) * SR);
    const f0 = D.midiHz(note), tab = S.glottalTable(Math.max(1, Math.min(80, Math.trunc((6000 + 2000 * Math.max(0, Math.min(1, +full || 0))) / f0)))), T = S.TABLE;
    const legato = opt.from != null && (opt.gap ?? 0) < 0.25;
    // the way in (cents over t)
    let way;
    if (legato) { const d = 100 * (opt.from - note), tg = r.uniform(0.09, 0.16); way = (t) => (t < tg ? d * (1 - (3 * (t / tg) ** 2 - 2 * (t / tg) ** 3)) : 0); }
    else {
      const sf = opt.soft ?? 0, k = r.choices(["slide", "straight", "above", "swing"], [0.35 + 0.3 * Math.min(1, sf), 0.3 * Math.max(0, 1 - sf), 0.1, 0.25]);
      if (k === "slide") { const d = -r.uniform(50, 90) * (1 + 0.4 * sf), tg = r.uniform(0.15, 0.28) * (1 + 0.6 * sf); way = (t) => (t < tg ? d * (1 - Math.sin((Math.PI / 2) * (t / tg))) : 0); }
      else if (k === "straight") { const d = -r.uniform(5, 15), tg = 0.05; way = (t) => (t < tg ? d * (1 - t / tg) : 0); }
      else if (k === "above") { const d = r.uniform(25, 45), tg = r.uniform(0.1, 0.18); way = (t) => (t < tg ? d * (1 - (3 * (t / tg) ** 2 - 2 * (t / tg) ** 3)) : 0); }
      else { const d = -r.uniform(40, 70), w = TAU * r.uniform(3.5, 4.5), z = 0.55, wd = w * Math.sqrt(1 - z * z); way = (t) => d * Math.exp(-z * w * t) * (Math.cos(wd * t) + (z / Math.sqrt(1 - z * z)) * Math.sin(wd * t)); }
    }
    const sag = hold > 0.8 ? -r.uniform(3, 8) : 0, longish = Math.min(1, Math.max(0, (hold - 0.45) / 0.8));
    const wan = wander(r, n, 0.3), jit = wander(r, n, 0.004), sh = wander(r, n, 0.03), vr = wander(r, n, 0.5);
    const vDepth = (opt.vib ? r.uniform(0.75, 1.25) * opt.vib : r.uniform(9, 16)) * longish, vp0 = r.uniform(0, TAU), vRate0 = opt.vrate ?? 5.6, wanC = opt.wanC ?? 3, airK = opt.airK ?? 1, det = opt.det ?? 0;
    const soft = opt.soft ?? 0, peakAt = Math.min(0.5, 0.25 + 0.25 * hold) * hold, swellBy = Math.min(0.8, r.uniform(0.25, 0.45) * (0.4 + 0.6 * longish) + 0.3 * soft);
    const att = soft ? Math.min((0.04 + 0.22 * soft) * r.uniform(0.7, 1.3), hold * 0.6) : 0.04, attK = soft ? 1.5 : 1;
    let x = new Float64Array(n), lp = 0, acc = 0, f = f0, vp = vp0, bright = 0.5, air = 0.06, swell = 1;
    const lpA = Math.exp((-TAU * 700) / SR);
    for (let i = 0; i < n; i++) {
      const t = i / SR, j = i >> 6;
      if ((i & 15) === 0) {
        const u = Math.min(1, t / hold);
        swell = t < peakAt ? 1 - swellBy + swellBy * Math.sin((Math.PI / 2) * (t / peakAt)) : 1 - 0.5 * swellBy * ((t - peakAt) / Math.max(0.05, hold - peakAt));
        bright = 0.35 + 0.65 * Math.max(0, Math.min(1, (swell - (1 - swellBy)) / Math.max(1e-3, swellBy)));
        air = airK * (0.04 + 0.08 * (1 - bright)) + (t > hold ? 0.15 : 0);
        const bloom = Math.max(0, Math.min(1, (t - 0.25) / Math.max(0.3, hold * 0.7)));
        vp += (TAU * (vRate0 - 0.8 * bloom) * (1 + 0.08 * vr[j]) * 16) / SR;
        const vs = Math.sin(vp);
        const c = det + way(t) + sag * Math.sin(Math.PI * u) + wanC * wan[j] + 0.9 * jit[j] + vDepth * bloom * (vs > 0 ? 0.55 * vs : vs);
        f = f0 * Math.pow(2, c / 1200);
      }
      acc += f / SR; acc -= Math.floor(acc);
      const g = tab[Math.floor(acc * T) % T] * (1 + 0.06 * sh[j]);
      lp = lpA * lp + (1 - lpA) * g;
      const src = lp + bright * (g - lp);             // brighter as it swells: more of the buzz's top through
      const a = Math.min(1, t / att) ** attK * (t > hold ? Math.exp(-(t - hold) / (rel / 3)) : 1);
      x[i] = (src * swell + (acc < 0.55 ? air * r.normal() : 0) * (0.6 + 0.4 * swell)) * a + (t > hold ? 0.03 * r.normal() * Math.exp(-(t - hold) / 0.09) : 0);
    }
    return [x, n, r];
  }
  const FULL = 0.2;                                  // the owner's number, by ear (0 the plain buzz .. 1 too far)
  const hum = (note, dur, vel, opt = {}) => humExpressive(note, dur, vel, opt, opt.full ?? FULL);



  // the air under a voice: a few seconds of the measured breath, made once for a song's seed and read from anywhere
  // in it (making it fresh for every note cost more than the note)
  const beds = new Map();
  function airBed(seed) {
    const key = Math.abs(Math.round(seed)) % 8;
    if (!beds.has(key)) {
      const x = D.gestures.make("breath", 7919 + key, { dur: 4, dark: 6, flicker: 0.8 }), m = Math.trunc(0.05 * SR);
      for (let i = 0; i < m; i++) { const u = i / m; x[i] = x[i] * u + x[x.length - m + i] * (1 - u); }   // a seamless loop
      const y = x.subarray(0, x.length - m);
      let e = 0; for (const v of y) e += v * v;
      beds.set(key, { x: y, n: y.length, rms: Math.sqrt(e / y.length + 1e-20) });
    }
    return beds.get(key);
  }

  // a two-pole band-pass (constant peak gain), its coefficients for centre fc and bandwidth bw
  function bp(fc, bw) {
    const w = (TAU * Math.min(fc, SR * 0.45)) / SR, q = Math.max(0.5, fc / bw), al = Math.sin(w) / (2 * q), a0 = 1 + al;
    return { b0: al / a0, a1: (-2 * Math.cos(w)) / a0, a2: (1 - al) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
  }
  function bpStep(c, x) {
    const y = c.b0 * x - c.b0 * c.x2 - c.a1 * c.y1 - c.a2 * c.y2;
    c.x2 = c.x1; c.x1 = x; c.y2 = c.y1; c.y1 = y;
    return y;
  }

  // the measured breath under a sound: a puff in, steady, more as it lets go
  function addAir(out, n, hold, r, opt, db, puff) {
    const bed = airBed(opt.seed ?? 1), g = Math.pow(10, (db + (opt.breath || 0)) / 20) / bed.rms;
    for (let i = 0, b = r.randint(0, bed.n - 1); i < n; i++, b = b + 1 < bed.n ? b + 1 : 0) {
      const t = i / SR, env = Math.min(1, t / 0.03) * (t < 0.12 ? puff - (puff - 1) * t / 0.12 : 1) * (t > hold ? 1.6 * Math.exp(-(t - hold) / 0.12) : 1);
      out[i] += bed.x[b] * g * env;
    }
  }

  // how the owner whistles (measured from his recording, 12 notes): in from 75-135 cents below (or 20-85 above, a third
  // of the time), over about 100 ms; landing off the note (10-40 cents, each note its own); wandering 10-30 cents as
  // it's held; no vibrato, a 2-cent flutter; between close notes a quick slide that still starts a little under
  function movesLike(r, note, hold, opt) {
    const sl = opt.sloppy ?? 1;                       // 1: as he whistles; less: the same habits, closer to the note
    const legato = opt.from != null && (opt.gap ?? 0) < 0.25, land = 18 * sl * r.normal();
    let way;
    if (legato) { const d = 100 * (opt.from - note) * r.uniform(0.6, 1), tg = r.uniform(0.04, 0.09); way = (t) => (t < tg ? d * (1 - (3 * (t / tg) ** 2 - 2 * (t / tg) ** 3)) : 0); }
    else {
      const k = r.choices(["below", "above", "straight"], [0.6, 0.3, 0.1]);
      const d = (k === "below" ? -r.uniform(70, 140) : k === "above" ? r.uniform(20, 85) : -r.uniform(0, 15)) * (0.5 + 0.5 * sl), tg = r.uniform(0.07, 0.15);
      way = (t) => (t < tg ? d * (1 - Math.sin((Math.PI / 2) * (t / tg))) : 0);
    }
    const n = Math.trunc((hold + 0.4) * SR), wan = wander(r, n, 0.12), jit = wander(r, n, 0.02), depth = r.uniform(8, 22) * sl;
    return {
      cents(t) { const j = Math.min(wan.length - 1, Math.trunc((t * SR) / 64)); return way(t) + land * Math.min(1, t / 0.1) + depth * wan[j] + 2 * jit[j]; },
      swell: (t) => 1 - 0.06 * Math.max(0, (t - 0.1) / Math.max(0.1, hold)),
    };
  }
  const whistleNote = (note) => { while (note < 79) note += 12; while (note > 98) note -= 12; return note; };   // G5 up: where whistled tunes sit
  const whistleFrom = (opt, note) => {             // the note before, folded the same way, kept within an octave of this one
    if (opt.from == null) return opt;
    let fm = whistleNote(opt.from); while (fm - note > 12) fm -= 12; while (note - fm > 12) fm += 12;
    return Object.assign({}, opt, { from: fm });
  };
  /* ---- the whistle (tuned by the owner over three rounds, against his own recording) ----
     The air ringing: noise through a very narrow resonance that follows the pitch (a whistle's tone is air), a steadier
     sine inside it, a breathy "chiff" before the tone locks; an octave and a twelfth over it, imperfect (each a little
     out of tune, drifting and fluttering on its own, in its own air: opt.harm, 0.3); his pitch habits, aimed better
     (opt.sloppy, 0.4 of his). */
  function whistle(note, dur, vel, opt = {}) {
    note = whistleNote(note); opt = whistleFrom(opt, note);
    const r = humSeed(opt, note), hold = Math.max(0.08, dur), n = Math.trunc((hold + 0.15) * SR), f0 = D.midiHz(note), mv = movesLike(r, note, hold, Object.assign({ sloppy: 0.4 }, opt));
    const att = 0.1, airy = opt.air ?? 1;               // opt.air: how much of it is air (his recording is about 0.15)
    const x = new Float64Array(n), c = bp(f0, f0 / 120), wide = bp(f0, f0 / 6), fl = wander(r, n, 0.03);
    const harm = opt.harm ?? 0.3, H = [[2, 0.2, 9, 0.35], [3, 0.08, 16, 0.5]].map(([k, g, cents, flut]) =>
      ({ k, g: g * harm, off: r.uniform(-1, 1) * cents * 0.5, det: wander(r, n, 0.15), amp: wander(r, n, 0.04), cents, flut, p: r.uniform(0, 1), c: bp(k * f0, (k * f0) / 70), f: k * f0 }));
    let p = 0, f = f0, sw = 1;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      if ((i & 15) === 0) { f = f0 * Math.pow(2, mv.cents(t) / 1200); sw = mv.swell(t); const a = bp(f, f / 120), b = bp(f, f / 6); c.b0 = a.b0; c.a1 = a.a1; c.a2 = a.a2; wide.b0 = b.b0; wide.a1 = b.a1; wide.a2 = b.a2; }
      p += f / SR; p -= Math.floor(p);
      const lock = Math.min(1, t / 0.05), z = r.normal();
      const tone = 0.55 * Math.sin(TAU * p) * lock + airy * (9 * bpStep(c, z) * (0.5 + 0.5 * lock) + 0.6 * bpStep(wide, z) * (1.4 - lock));
      const a = Math.sin((Math.PI / 2) * Math.min(1, t / att)) ** 2 * (t > hold ? Math.exp(-(t - hold) / 0.035) : 1);
      let over = 0;
      if (harm > 0) for (const h of H) {
        const j = i >> 6;
        if ((i & 15) === 0) { h.f = h.k * f * Math.pow(2, (h.off + h.cents * 0.6 * h.det[j]) / 1200); const q = bp(h.f, h.f / 70); h.c.b0 = q.b0; h.c.a1 = q.a1; h.c.a2 = q.a2; }
        h.p += h.f / SR; h.p -= Math.floor(h.p);
        over += h.g * (1 + h.flut * h.amp[j]) * (0.5 * Math.sin(TAU * h.p) * lock + 6 * bpStep(h.c, r.normal())) * (0.6 + 0.6 * sw);
      }
      x[i] = (tone + over) * sw * a * (1 + 0.08 * fl[i >> 6]);
    }
    addAir(x, n, hold, r, opt, -34, 1.5);
    return toLevel(x, vel, -24);
  }


  /* ---- the vowel choir: a few people singing "oo", "oh" or "ah" (tuned by the owner's ear, and their wife's: "not an
     organ"). Each singer is their own person: their own throat (the vowel's formants 0.9-1.1x), up to 12 cents off,
     a singer's vibrato (wider and slower than the hum's, at their own rate), breath in the voice, a loose hold on the
     pitch; they ease into each note (soft, near 2: a slow swell, scooping up from below), up to 20 ms apart a singer.
     opt.singers (3-6) and opt.soft come from the song. */
  const OPEN = { oo: [[330, 80], [870, 100], [2250, 140], [3300, 200]], oh: [[460, 80], [820, 90], [2600, 160], [3400, 220]],
    ah: [[720, 90], [1150, 110], [2500, 150], [3450, 220]] };
  function singer(note, dur, vel, opt) {
    const q = new D.Noise(((opt.seed ?? 1) * 7919 + 13) >>> 0), S = D.synth;
    const o = Object.assign({}, opt, { vib: q.uniform(28, 45), vrate: q.uniform(4.9, 6.1), wanC: 7, airK: q.uniform(2, 3.2), det: q.uniform(-12, 12) });
    let [x] = buzz(note, dur, o, 0.3);
    const throat = q.uniform(0.9, 1.1) * (note > 62 ? 1.12 : 1);
    for (const [fc, bw] of OPEN[opt.vowel] || OPEN.ah) x = S.resonate(x, fc * throat * (1 + 0.04 * q.normal()), bw * q.uniform(1, 1.5));
    return toLevel(x, vel);
  }
  const sung = new Map();                            // a choir holding a chord sings it again as the progression comes round: made once
  function vowels(note, dur, vel, opt = {}) {
    const key = [note, dur.toFixed(4), vel.toFixed(3), opt.vowel, opt.seed, opt.singers, opt.soft, opt.from, opt.gap == null ? "" : opt.gap.toFixed(3)].join();
    let x = sung.get(key);
    if (x) { sung.delete(key); sung.set(key, x); return Float64Array.from(x); }
    x = choir(note, dur, vel, opt);
    sung.set(key, x); if (sung.size > 64) sung.delete(sung.keys().next().value);
    return Float64Array.from(x);
  }
  function choir(note, dur, vel, opt) {
    const k = opt.singers ?? 4, spread = 0.02 * k, out = new Float64Array(Math.trunc((Math.max(0.1, dur) + 0.3 + spread) * SR));
    const q = new D.Noise(((opt.seed ?? 1) * 104729 + Math.round(note)) >>> 0), o = Object.assign({ soft: 2 }, opt);
    for (let s = 0; s < k; s++) {
      const late = Math.trunc((s ? q.uniform(0.01, spread) : 0) * SR);
      const y = singer(note, dur, vel * q.uniform(0.8, 1), Object.assign({}, o, { seed: (opt.seed ?? 1) * 7 + s * 101 + 1 }));
      for (let i = 0; i < y.length && i + late < out.length; i++) out[i + late] += y[i] / Math.sqrt(k);
    }
    return toLevel(out, vel, -22);
  }
  const MOUTHS = { hum, whistle, vowels }, KINDS = ["hum", "whistle", "vowels"];
  const render = (kind, note, dur, vel, opt) => MOUTHS[kind](note, dur, vel, opt || {});
  D.vocal = { KINDS, MOUTHS, render, hum, kit: { wander, biquad, closeMouth, envelope, toLevel, humSeed, airBed, addAir, bp, bpStep, movesLike } };
})(globalThis.DUSK = globalThis.DUSK || {});
