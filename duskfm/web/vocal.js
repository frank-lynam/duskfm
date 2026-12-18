/* Wordless voices: the sounds a person makes when they're not saying words, built on the breath (gestures.js) so they
   keep its human air. One way of making a voice, several mouths:

   - hum: a closed mouth, the sound out of the nose. The voice's harmonics weighed by a nasal murmur (a resonance near
     270 Hz, ~100 Hz wide: the warm body), the closed lips' zero (a notch near 1 kHz: what makes it "mm", not "oo"),
     faint resonances at 2.2 and 2.7 kHz (20-25 dB down) and a gentle low-pass from 1.3 kHz. Textbook /m/ values.
   (kinds: hum, vowels, whistle, whispers, mkick, msnare, mhat; "choir" and "whisper" were taken by others)
   - vowels: an open mouth on a vowel (oo, oh or ah: their first three formants), two singers a few cents apart on each
     note, slow to swell, more air: a chord of them is a vowel pad.
   - whistle: one partial (and a trace of its octave) high up, with a narrow hiss of air around it that follows the
     pitch; quick little slides between notes.
   - whispers: no voice at all, only air through a vowel's formants, tilted by the note so a phrase of them rises and
     falls.
   - mkick, msnare, mhat: mouth percussion. A lip burst ("b": a low thump and a pop), a "pf"/"k" (a burst of air
     through the mouth's formants) and a "ts" (a hiss through the teeth).

   Every voiced one does pitch as voices do: a phrase's first note scoops up from below; a note that follows another
   closely glides from it (60-120 ms, sometimes a few cents past); a vibrato that waits, its speed and width
   wandering, leaning below the note; a slow wander and a quick jitter under it all; the harmonics' levels fluttering.
   And under every one, the measured breath: louder as the voice is softer, a puff at a phrase's start, more as the
   note lets go. Never clean.

   render(kind, note, dur, vel, opt): opt { seed (a song's), from (the note before, when this one follows it), gap
   (seconds since it ended), breath (dB more air), vowel (vowels, whispers: "oo", "oh", "ah") }. */
(function (D) {
  "use strict";
  const { SR } = D, TAU = 2 * Math.PI;
  const LEVEL = { humE: 1, humF: 1, humA: 1, humB: 1, humC: 1, humD: 1, hum: 0.3, vowels: 0.16, whistle: 0.17, whispers: 0.5, mkick: 0.75, msnare: 0.5, mhat: 0.3 };

  // the weight of a resonance (a two-pole peak) at f: centre fc, bandwidth bw; 1 at its centre
  const peak = (f, fc, bw) => 1 / Math.sqrt(1 + Math.pow((f * f - fc * fc) / (f * bw), 2));
  const VOWELS = { oo: [[300, 80, 1], [870, 100, 0.5], [2240, 140, 0.12]], oh: [[450, 80, 1], [800, 90, 0.7], [2830, 160, 0.1]],
    ah: [[730, 90, 1], [1090, 110, 0.6], [2440, 150, 0.18]] };

  // a slow random line, unit size, a new value every 64 samples smoothed over tau seconds
  function wander(r, n, tau) {
    const m = Math.ceil(n / 64) + 2, out = new Float64Array(m), a = Math.exp(-64 / (tau * SR)), scale = Math.sqrt((1 + a) / (1 - a));
    let y = 0;
    for (let i = 0; i < 30; i++) y = a * y + (1 - a) * r.normal();
    for (let i = 0; i < m; i++) { y = a * y + (1 - a) * r.normal(); out[i] = y * scale; }
    return out;
  }

  // the air under a voice: a few seconds of the measured breath, made once for a song's seed and read from anywhere
  // in it (making it fresh for every note cost more than the note)
  const TAB = 2048, beds = new Map();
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

  /* The voice: harmonics weighed by shape(f) (the mouth), read from two one-period tables whose harmonics' levels
     differ a little, crossfaded by a slow wander; the pitch moving as a voice's does; the breath under it.
     v: { shape, top (Hz: the highest harmonic made), tilt (dB/octave), att, rel, vib (cents), vibDelay, airDb, detune
     (cents), puff, hiss (whistle: a narrow hiss following the pitch, dB) } */
  function voiced(note, dur, vel, opt, v) {
    const r = new D.Noise(((opt.seed ?? 1) * 2654435761 + Math.round(note * 31) + (v.salt || 0)) >>> 0);
    const f0 = D.midiHz(note) * Math.pow(2, (v.detune || 0) / 1200), hold = Math.max(0.08, dur), rel = v.rel, n = Math.trunc((hold + rel + 0.02) * SR);
    const soft = Math.max(0, Math.min(1, 1 - vel / 0.8));
    const tilt = v.tilt + 4 * soft, hk = Math.max(1, Math.floor(v.top / f0)), amp = new Float64Array(hk + 1);
    let pw = 0;
    for (let k = 1; k <= hk; k++) { amp[k] = Math.pow(k, -tilt / 6.02) * v.shape(k * f0); pw += amp[k] * amp[k] / 2; }
    for (let k = 1; k <= hk; k++) amp[k] /= Math.sqrt(pw);
    const tabs = [0, 1].map(() => {
      const tb = new Float64Array(TAB + 1);
      for (let k = 1; k <= hk; k++) {
        const a = amp[k] * (1 + Math.min(0.5, 0.06 * k) * r.normal()), w = (TAU * k) / TAB, p0 = r.uniform(0, TAU);
        for (let i = 0; i < TAB; i++) tb[i] += a * Math.sin(w * i + p0);
      }
      tb[TAB] = tb[0];
      return tb;
    });
    // pitch (cents): a scoop or a glide in, a little past it, the vibrato (late, wandering, leaning below), wander, jitter
    const glideFrom = opt.from != null && (opt.gap ?? 0) < 0.25 ? 100 * (opt.from - note) : null;
    const tG = (v.glide || 0.06) * (1 + r.uniform(0, 1)), over = glideFrom === null ? 0 : -Math.sign(glideFrom) * r.uniform(0, 8);
    const scoop = glideFrom === null ? -r.uniform(0.5, 1) * (v.scoop ?? 35) : glideFrom;
    const vRate = (v.vibRate || 5) + r.uniform(-0.6, 0.6), vDepth = v.vib * r.uniform(0.6, 1.2), vDelay = v.vibDelay + r.uniform(0, 0.15);
    const wR = wander(r, n, 0.4), wD = wander(r, n, 0.3), wan = wander(r, n, 0.08), jit = wander(r, n, 0.003), fl = wander(r, n, 0.05);
    const out = new Float64Array(n), A = tabs[0], B = tabs[1], hiss = v.hiss != null ? bp(f0, f0 * 0.08) : null, hg = Math.pow(10, (v.hiss || 0) / 20) * 8;
    let vp = r.uniform(0, TAU), f = f0, p = 0, mixAB = 0.5;
    for (let i = 0; i < n; i++) {
      const t = i / SR, j = i >> 6;
      if ((i & 15) === 0) {
        let c = 3 * wan[j] + 1.2 * jit[j];
        if (t < tG) { const u = t / tG; c += scoop * (1 - (3 * u * u - 2 * u * u * u)); }
        else if (t < tG * 2.5) c += over * Math.sin(Math.PI * (t - tG) / (tG * 1.5));
        vp += (TAU * vRate * (1 + 0.1 * wR[j]) * 16) / SR;
        const w = Math.sin(vp), on = Math.min(1, Math.max(0, (t - vDelay) / 0.4));
        c += on * vDepth * Math.max(0.2, 1 + 0.3 * wD[j]) * (w > 0 ? 0.45 * w : w);
        f = f0 * Math.pow(2, c / 1200);
        mixAB = 0.5 + 0.5 * Math.tanh(fl[j]);
        if (hiss) { const nh = bp(f, f * 0.08); hiss.b0 = nh.b0; hiss.a1 = nh.a1; hiss.a2 = nh.a2; }
      }
      p += (f * TAB) / SR; if (p >= TAB) p -= TAB;
      const q = p | 0, fr = p - q;
      let s = (A[q] + fr * (A[q + 1] - A[q])) * (1 - mixAB) + (B[q] + fr * (B[q + 1] - B[q])) * mixAB;
      if (hiss) s += hg * bpStep(hiss, r.normal());
      const a = Math.min(1, t / v.att) * (t > hold ? Math.exp(-(t - hold) / (rel / 3)) : 1);
      out[i] = s * a * Math.SQRT1_2;
    }
    addAir(out, n, hold, r, opt, v.airDb + 10 * soft, glideFrom === null ? v.puff ?? 2.2 : 1);
    return out;
  }

  // the measured breath under a sound: a puff in, steady, more as it lets go
  function addAir(out, n, hold, r, opt, db, puff) {
    const bed = airBed(opt.seed ?? 1), g = Math.pow(10, (db + (opt.breath || 0)) / 20) / bed.rms;
    for (let i = 0, b = r.randint(0, bed.n - 1); i < n; i++, b = b + 1 < bed.n ? b + 1 : 0) {
      const t = i / SR, env = Math.min(1, t / 0.03) * (t < 0.12 ? puff - (puff - 1) * t / 0.12 : 1) * (t > hold ? 1.6 * Math.exp(-(t - hold) / 0.12) : 1);
      out[i] += bed.x[b] * g * env;
    }
  }

  const finish = (out, kind, vel) => {
    const n = out.length, fade = Math.min(n, Math.trunc(0.006 * SR)), g = LEVEL[kind] * vel;
    for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
    for (let i = 0; i < n; i++) out[i] *= g;
    return out;
  };

  function hum(note, dur, vel, opt = {}) {
    const shape = (f) => (0.35 + 0.65 * peak(f, 270, 100) + 0.08 * peak(f, 2200, 200) + 0.06 * peak(f, 2700, 220))
      * (1 - 0.9 * peak(f, 1000, 150)) / Math.sqrt(1 + Math.pow(f / 1300, 4));
    return finish(voiced(note, dur, vel, opt, { shape, top: 3500, tilt: 12, att: 0.06, rel: 0.16, vib: 16, vibDelay: 0.25, airDb: -20 }), "hum", vel);
  }

  function choir(note, dur, vel, opt = {}) {
    const fm = VOWELS[opt.vowel] || VOWELS.oo;
    const shape = (f) => (0.04 + fm.reduce((s, [fc, bw, g]) => s + g * peak(f, fc, bw), 0)) / Math.sqrt(1 + Math.pow(f / 3800, 4));
    const v = { shape, top: 5000, tilt: 9, att: 0.28, rel: 0.4, vib: 10, vibDelay: 0.35, airDb: -16, puff: 1.3, scoop: 20 };
    const a = voiced(note, dur, vel, opt, Object.assign({}, v, { detune: -6, salt: 1 }));
    const b = voiced(note, dur, vel, opt, Object.assign({}, v, { detune: 7, salt: 2 }));
    for (let i = 0; i < a.length; i++) a[i] = (a[i] + b[i]) * Math.SQRT1_2;
    return finish(a, "vowels", vel);
  }

  function whistle(note, dur, vel, opt = {}) {
    while (note < 74) note += 12;                     // a whistle lives from about D5 up
    while (note > 98) note -= 12;
    const v = { shape: (f) => (f < D.midiHz(note) * 1.5 ? 1 : 0.06), top: 2.2 * D.midiHz(note), tilt: 0, att: 0.03, rel: 0.06, vib: 9, vibRate: 6,
      vibDelay: 0.2, airDb: -30, puff: 1.6, scoop: 50, glide: 0.035, hiss: -26 };
    return finish(voiced(note, dur, vel, Object.assign({}, opt, { from: opt.from != null ? opt.from + 12 * Math.round((note - opt.from) / 12) : null }), v), "whistle", vel);
  }

  function whisper(note, dur, vel, opt = {}) {
    const r = new D.Noise(((opt.seed ?? 1) * 40503 + Math.round(note * 17)) >>> 0);
    const fm = VOWELS[opt.vowel] || VOWELS.ah, tilt = Math.pow(2, (note - 64) / 12 * 0.35);   // higher notes: a smaller mouth
    const fs = fm.map(([fc, bw, g]) => [bp(fc * tilt, bw * 1.8), g]).concat([[bp(5200, 2500), 0.25]]);
    const hold = Math.max(0.1, dur), n = Math.trunc((hold + 0.3) * SR), out = new Float64Array(n), sw = wander(r, n, 0.1);
    for (let i = 0; i < n; i++) {
      const t = i / SR, x = r.normal();
      let s = 0;
      for (const [c, g] of fs) s += g * bpStep(c, x);
      const a = Math.min(1, t / 0.12) * (t > hold ? Math.exp(-(t - hold) / 0.08) : 1) * (1 + 0.15 * sw[i >> 6]);
      out[i] = s * a;
    }
    addAir(out, n, hold, r, opt, -14, 1.5);
    return finish(out, "whispers", vel);
  }

  // mouth percussion: short, and made fresh each time (they're cheap)
  function mouth(kind, vel, opt = {}) {
    const r = new D.Noise(((opt.seed ?? 1) * 7 + (opt.hit ?? 0) * 131 + kind.length * 1009) >>> 0);
    const len = { mkick: 0.22, msnare: 0.2, mhat: 0.09 }[kind], n = Math.trunc(len * SR), out = new Float64Array(n);
    if (kind === "mkick") {                           // "b": lips burst, a chest-low thump falling fast, a pop on top
      const f1 = r.uniform(70, 90), pop = bp(r.uniform(900, 1300), 600);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SR, f = f1 * (1 + 1.6 * Math.exp(-t / 0.015));
        ph += (TAU * f) / SR;
        out[i] = Math.sin(ph) * Math.exp(-t / 0.06) * Math.min(1, t / 0.002) + 0.6 * bpStep(pop, r.normal()) * Math.exp(-t / 0.006);
      }
    } else if (kind === "msnare") {                   // "pf" or "k": a burst of air through the mouth, a lip or tongue click first
      const f1 = bp(r.uniform(1500, 2200), 900), f2 = bp(r.uniform(3500, 4500), 2500), click = bp(r.uniform(2500, 3500), 1000);
      for (let i = 0; i < n; i++) {
        const t = i / SR, x = r.normal();
        out[i] = (bpStep(f1, x) + 0.6 * bpStep(f2, x)) * Math.min(1, t / 0.004) * Math.exp(-t / 0.045) + 1.5 * bpStep(click, x) * Math.exp(-t / 0.003);
      }
    } else {                                          // "ts": air through the teeth
      const f1 = bp(r.uniform(6500, 8500), 4000);
      for (let i = 0; i < n; i++) { const t = i / SR; out[i] = bpStep(f1, r.normal()) * Math.min(1, t / 0.003) * Math.exp(-t / 0.025); }
    }
    const fade = Math.trunc(0.004 * SR);
    for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
    let pk = 0; for (const v of out) pk = Math.max(pk, Math.abs(v));
    const g = (LEVEL[kind] * vel) / (pk || 1);
    for (let i = 0; i < n; i++) out[i] *= g;
    return out;
  }


  /* ---- the hum, four ways (lab: humA..humD; "hum" is whichever wins) ----
     All share how a hummed note's pitch moves: from under the note, up past it and back (a damped swing: about -60
     cents to +12, settled in a quarter second), or a glide from the note before; then a slow wander, a small late
     vibrato leaning below, and a jitter. */
  function humPitch(r, note, opt) {
    const glideFrom = opt.from != null && (opt.gap ?? 0) < 0.25 ? 100 * (opt.from - note) : null;
    const d0 = glideFrom ?? -r.uniform(40, 80), w = TAU * r.uniform(3.8, 5.2), z = r.uniform(0.4, 0.55), wd = w * Math.sqrt(1 - z * z);
    const n = Math.trunc(12 * SR), wan = wander(r, n, 0.25), jit = wander(r, n, 0.004);
    const vRate = 5 + r.uniform(-0.5, 0.5), vDepth = r.uniform(5, 10), vDelay = 0.45 + r.uniform(0, 0.2), vp = r.uniform(0, TAU);
    return (t) => {
      const j = Math.min(wan.length - 1, Math.trunc((t * SR) / 64));
      const swing = d0 * Math.exp(-z * w * t) * (Math.cos(wd * t) + (z / Math.sqrt(1 - z * z)) * Math.sin(wd * t));
      const on = Math.min(1, Math.max(0, (t - vDelay) / 0.5)), vs = Math.sin(vp + TAU * vRate * t);
      return swing + 2.5 * wan[j] + 0.8 * jit[j] + on * vDepth * (vs > 0 ? 0.5 * vs : vs);
    };
  }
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

  // A: the moan (the measured one, gestures.js), held: on the note, its colour steady, the hum's pitch
  function humA(note, dur, vel, opt = {}) {
    const r = humSeed(opt, note), hold = Math.max(0.1, dur);
    const x = D.gestures.make("moan", (opt.seed ?? 1) * 31 + Math.round(note), { dur: hold + 0.2, f0: D.midiHz(note), contour: humPitch(r, note, opt), steady: true, dark: 6, flicker: 0.5 });
    return toLevel(envelope(x, hold), vel);
  }
  // B: the same moan with the mouth closed: the nose's murmur up, the lips' notch at 1 kHz, the top rolled off
  function humB(note, dur, vel, opt = {}) {
    const r = humSeed(opt, note), hold = Math.max(0.1, dur);
    const x = D.gestures.make("moan", (opt.seed ?? 1) * 31 + Math.round(note), { dur: hold + 0.2, f0: D.midiHz(note), contour: humPitch(r, note, opt), steady: true, dark: 3, flicker: 0.5 });
    return toLevel(envelope(closeMouth(x), hold), vel);
  }
  // C: a buzzing glottal pulse (the choir's) through a nose: formants at the murmur and 2.2/2.7 kHz, the lips' notch,
  // and air only while the folds are open (a voice's breath, not a hiss beside it)
  function humC(note, dur, vel, opt = {}) {
    const r = humSeed(opt, note), S = D.synth, hold = Math.max(0.1, dur), n = Math.trunc((hold + 0.2) * SR), pitch = humPitch(r, note, opt);
    const f0 = D.midiHz(note), tab = S.glottalTable(Math.max(1, Math.min(60, Math.trunc(6000 / f0)))), T = S.TABLE, sh = wander(r, n, 0.03);
    let x = new Float64Array(n), acc = 0, f = f0;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) f = f0 * Math.pow(2, pitch(i / SR) / 1200);
      acc += f / SR; acc -= Math.floor(acc);
      x[i] = tab[Math.floor(acc * T) % T] * (1 + 0.06 * sh[i >> 6]) + (acc < 0.55 ? 0.05 * r.normal() : 0);
    }
    for (const [fc, bw] of [[260, 90], [2250, 250], [2750, 300]]) x = S.resonate(x, fc * (1 + 0.04 * r.normal()), bw);
    return toLevel(envelope(biquad(x, "notch", 1000, 1.4), hold), vel);
  }
  // D: B's body under C's buzz: the moan's air and colour, the glottal pulse's edge
  function humD(note, dur, vel, opt = {}) {
    const a = humB(note, dur, vel, opt), c = humC(note, dur, vel, opt);
    for (let i = 0; i < a.length; i++) a[i] = 0.75 * a[i] + 0.55 * (c[i] || 0);
    return toLevel(a, vel);
  }

  /* E and F: C, expressing the note rather than hitting it. Each note's way in is its own (a slow slide up, nearly
     straight, from just above, or the swing over), a long note sags a hair flat in its middle; it swells after it
     starts and brightens as it grows (more of the buzz through), easing back nasal and breathy; its vibrato blooms,
     widening and slowing, on long notes only; it lets go on an exhale. F has more voice: a chest under it, wider
     warmer resonances, more harmonics, and some of the moan's own air. */
  function humExpressive(note, dur, vel, opt, full) {
    const r = humSeed(opt, note), S = D.synth, hold = Math.max(0.1, dur), rel = 0.18, n = Math.trunc((hold + rel + 0.05) * SR);
    const f0 = D.midiHz(note), tab = S.glottalTable(Math.max(1, Math.min(80, Math.trunc((full ? 8000 : 6000) / f0)))), T = S.TABLE;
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
    const F = full ? [[150, 120, 0.5], [270, 120], [2200, 320], [2800, 380]] : [[260, 90], [2250, 250], [2750, 300]];
    if (full) {                                      // a chest under the nose: a low resonance in parallel
      const chest = S.resonate(Float64Array.from(x), 150, 110);
      x = S.resonate(x, 270 * (1 + 0.03 * r.normal()), 120);
      for (let i = 0; i < n; i++) x[i] += 0.35 * chest[i];
      for (const [fc, bw] of F.slice(2)) x = S.resonate(x, fc * (1 + 0.04 * r.normal()), bw);
    } else for (const [fc, bw] of F) x = S.resonate(x, fc * (1 + 0.04 * r.normal()), bw);
    biquad(x, "notch", 1000, full ? 1.2 : 1.4);
    if (full) {                                       // and the moan's own air, under it
      const m = humB(note, dur, vel, opt);
      toLevel(x, vel);
      for (let i = 0; i < n && i < m.length; i++) x[i] = 0.85 * x[i] + 0.35 * m[i];
    }
    const fade = Math.min(n, Math.trunc(0.006 * SR)); for (let i = 0; i < fade; i++) x[n - 1 - i] *= i / fade;
    return toLevel(x, vel);
  }
  const humE = (note, dur, vel, opt = {}) => humExpressive(note, dur, vel, opt, false);
  const humF = (note, dur, vel, opt = {}) => humExpressive(note, dur, vel, opt, true);

  const MOUTHS = { humE, humF, humA, humB, humC, humD, hum, vowels: choir, whistle, whispers: whisper };
  const KINDS = ["humE", "humF", "humA", "humB", "humC", "humD", "hum", "vowels", "whistle", "whispers", "mkick", "msnare", "mhat"];
  const render = (kind, note, dur, vel, opt) => (MOUTHS[kind] ? MOUTHS[kind](note, dur, vel, opt) : mouth(kind, vel, opt));
  D.vocal = { KINDS, VOWELS, LEVEL, render, hum, choir, whistle, whisper };
})(globalThis.DUSK = globalThis.DUSK || {});
