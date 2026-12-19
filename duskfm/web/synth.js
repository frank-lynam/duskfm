/* The instruments: every sound built from oscillators and noise, one note at a time (mono Float64Arrays).

   Each is shaped the way the real thing is, and the piano and guitars were measured against real single-note
   recordings and rated by ear: strings whose loop filter is set from real ring times (waveguide), struck by a felt
   hammer, plucked by a fingernail or a pick, through a soundboard, a guitar's body, or a pickup, valve amp and speaker
   cabinet; the bass a plucked string summed from its partials; synths that start bright and settle, and a lead that
   wanders; a choir of three; drums from the partials a head, a wood block or a cymbal rings with. Highs fade first;
   nothing high or sharp lingers. No samples anywhere: the recordings were only measured. */
(function (D) {
  "use strict";
  const { SR, butter, sosfilt, lfilter, fft, pow2, fftconvolve, Noise, midiHz } = D;
  const TAU = 2 * Math.PI;
  const F = (n) => new Float64Array(n);
  const int = Math.trunc;

  function tAxis(seconds) {
    const n = Math.max(1, int(seconds * SR)), t = F(n);
    for (let i = 0; i < n; i++) t[i] = i / SR;
    return t;
  }

  function adsr(n, a, d, s, r, hold) {
    const env = F(n);
    const A = Math.max(1, int(a * SR)), Dn = Math.max(1, int(d * SR)), R = Math.max(1, int(r * SR));
    hold = Math.max(1, Math.min(hold, n));
    const segLen = A + Dn;
    const seg = (i) => (i < A ? i / A : 1 - (1 - s) * (1 - Math.exp((-5 * (i - A)) / Dn)));
    const k = Math.min(hold, segLen);
    for (let i = 0; i < k; i++) env[i] = seg(i);
    for (let i = segLen; i < hold; i++) env[i] = s;
    const level = env[hold - 1];
    const tail = Math.min(R, n - hold);
    for (let i = 0; i < tail; i++) env[hold + i] = level * Math.exp((-5 * i) / R);
    return env;
  }

  const TABLE = 2048;
  const sawTables = new Map();
  function sawTable(h) {
    let tab = sawTables.get(h);
    if (tab) return tab;
    tab = F(TABLE);
    for (let k = 1; k <= h; k++) for (let i = 0; i < TABLE; i++) tab[i] += Math.sin((TAU * k * i) / TABLE) / k;
    for (let i = 0; i < TABLE; i++) tab[i] *= 0.55;
    sawTables.set(h, tab);
    return tab;
  }
  function readTable(table, pos01) {                 // pos01 in [0, 1)
    const pos = pos01 * TABLE, i = Math.floor(pos), frac = pos - i;
    return table[i % TABLE] * (1 - frac) + table[(i + 1) % TABLE] * frac;
  }
  const frac1 = (x) => x - Math.floor(x);
  /* A saw with harmonics up to ~9 kHz, read from a cached one-cycle table. t: times (or, with freq 1, phases). */
  function saw(freq, t, phase = 0.0) {
    const table = sawTable(Math.max(1, Math.min(40, int(9000 / freq)))), out = F(t.length), p = phase / TAU;
    for (let i = 0; i < t.length; i++) out[i] = readTable(table, frac1(freq * t[i] + p));
    return out;
  }

  const lowpass = (x, cutoff, order = 2) => sosfilt(butter(order, Math.min(cutoff, SR * 0.45), "low"), x);
  const highpass = (x, cutoff, order = 2) => sosfilt(butter(order, cutoff, "high"), x);
  const bandpass = (x, lo, hi, order = 2) => sosfilt(butter(order, [lo, Math.min(hi, SR * 0.45)], "band"), x);

  let RNG = new Noise(0);
  const noise = (n) => RNG.normals(n);

  const absMax = (x, end = x.length) => { let m = 0; for (let i = 0; i < Math.min(end, x.length); i++) { const v = Math.abs(x[i]); if (v > m) m = v; } return m; };
  const scale = (x, k) => { for (let i = 0; i < x.length; i++) x[i] *= k; return x; };
  const add = (a, b, ka = 1, kb = 1) => { const o = F(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] * ka + b[i] * kb; return o; };

  function warmth(x, drive = 1.4, lean = 0.12) {
    const peak = absMax(x) + 1e-9, tl = Math.tanh(drive * lean), norm = peak / drive / (1 - tl * tl), out = F(x.length);
    for (let i = 0; i < x.length; i++) out[i] = (Math.tanh(drive * (x[i] / peak + lean)) - tl) * norm;
    return out;
  }

  function settle(x, t, bright, dark, rate) {
    const a = lowpass(x, bright), b = lowpass(x, dark), out = F(x.length);
    for (let i = 0; i < x.length; i++) { const k = Math.exp(-t[i] * rate); out[i] = a[i] * k + b[i] * (1 - k); }
    return out;
  }

  function modes(t, f, ratios, amps, rates) {
    const out = F(t.length);
    for (let j = 0; j < ratios.length; j++) {
      const w = TAU * f * ratios[j];
      for (let i = 0; i < t.length; i++) out[i] += amps[j] * Math.sin(w * t[i]) * Math.exp(-t[i] * rates[j]);
    }
    return out;
  }

  const PAD = 0.68, POLY = 0.15, ARP = 0.48, LEAD = 0.3, OOH = 0.1, SHAKER = 1.43, ORGAN = 0.2;   // organ, poly, lead: down (they dominated)
  const FELT_LEVEL = 0.708, GTR_LEVEL = 0.225, EGTR_CLEAN = 0.2, EGTR_CRUNCH = 0.13;
  const RING = 4.5;

  /* A struck or plucked string, summed from its partials (each a little sharp, on several strings a cent or so
     apart, fading at its own rate in two stages); each partial computed only while audible. */
  function strings(f, partials, amp, decay, after, detunes, rng, n, B = 0.0) {
    const out = F(n);
    for (let k = 1; k <= partials; k++) {
      const fk = k * f * Math.sqrt(1 + B * k * k);
      if (fk > 9000) break;
      const a = amp(k, fk), r = decay(k, fk);
      if (a < 1e-4) continue;
      const m = Math.min(n, int(SR * Math.min(RING, 9.0 / (r * after))));
      const phase = rng.uniform(0, TAU);
      const g = a / detunes.length, k1 = Math.exp(-r / SR), k2 = Math.exp(-(r * after) / SR);
      for (const c of detunes) {                     // each string a rotating phasor, its two decays by recurrence
        const w = (TAU * fk * Math.pow(2, c / 1200)) / SR, cw = Math.cos(w), sw = Math.sin(w);
        let re = Math.cos(phase), im = Math.sin(phase), e1 = (1 - after) * g, e2 = after * g;
        for (let i = 0; i < m; i++) {
          out[i] += (e1 + e2) * im;
          const nr = re * cw - im * sw;
          im = re * sw + im * cw;
          re = nr;
          e1 *= k1; e2 *= k2;
        }
      }
    }
    return out;
  }

  function hammer(p, tau) {
    const n = int(p) + 2, out = F(n);
    let mean = 0;
    for (let i = 0; i < n; i++) { const t = (i - n / 2) / SR; out[i] = 1 / (1 + (t / tau) ** 2); mean += out[i]; }
    mean /= n;
    for (let i = 0; i < n; i++) out[i] -= mean;
    return out;
  }

  /* A string as a loop one period long through a one-pole loop filter set from real ring times; re-pitched exactly. */
  function waveguide(f, seconds, burst, t60Low, t60High, at = 3000.0) {
    const g = Math.pow(10, -3 / (f * t60Low));
    const want = Math.pow(10, -3 / (f * t60High)) / g;
    const w = (TAU * Math.min(at, SR * 0.45)) / SR;
    let lo = 0.0, hi = 0.999;
    for (let i = 0; i < 50; i++) {
      const a = (lo + hi) / 2;
      if ((1 - a) / Math.sqrt(1 - 2 * a * Math.cos(w) + a * a) > want) lo = a; else hi = a;
    }
    const a = (lo + hi) / 2;
    const w0 = (TAU * f) / SR;
    // the filter's own delay at the note: -angle(g(1-a) / (1 - a e^{-i w0})) / w0
    const dre = 1 - a * Math.cos(w0), dim = a * Math.sin(w0);
    const tau = Math.atan2(dim, dre) / w0;
    const p = Math.max(2, Math.round(SR / f - tau));
    const total = int(seconds * SR);
    const passes = Math.floor(total / p) + 2;
    const out = F(passes * p);
    for (let i = 0; i < p; i++) out[i] = burst[i % burst.length];
    const b0 = g * (1 - a);
    let y = 0;
    for (let i = p; i < out.length; i++) { y = b0 * out[i - p] + a * y; out[i] = y; }
    // re-pitched: read at f / (SR / (p + tau)) samples per sample
    const ratio = f / (SR / (p + tau)), res = F(total), last = out.length - 1;
    for (let i = 0; i < total; i++) {
      const pos = i * ratio;
      if (pos >= last) { res[i] = out[last]; continue; }
      const j = Math.floor(pos), fr = pos - j;
      res[i] = out[j] + (out[j + 1] - out[j]) * fr;
    }
    return res;
  }

  function peaking(x, f0, gainDb, q) {
    const A = Math.pow(10, gainDb / 40), w = (TAU * f0) / SR, al = Math.sin(w) / (2 * q), c = Math.cos(w);
    const a0 = 1 + al / A;
    return lfilter([(1 + al * A) / a0, (-2 * c) / a0, (1 - al * A) / a0], [1, (-2 * c) / a0, (1 - al / A) / a0], x);
  }

  function felt(f, dur, vel) {
    const m = 69 + 12 * Math.log2(f / 440);
    const p = SR / f;
    const tau = 0.00045 * (1.6 - vel) * Math.pow(262 / f, 0.6);
    const t60 = Math.min(14, Math.max(1.2, 4.5 * Math.pow(262 / f, 0.6)));
    const seconds = dur + 2.0;
    let tone = F(int(seconds * SR));
    const count = m < 34 ? 1 : m < 46 ? 2 : 3;
    for (const c of [0.0, 0.3, -0.2].slice(0, count)) {
      const burst = hammer(p, tau), grit = noise(int(p) + 2);
      for (let i = 0; i < burst.length; i++) burst[i] += 0.06 * grit[i];
      const s = waveguide(f * Math.pow(2, c / 1200), seconds, burst, t60, t60 * 0.45, 2500);
      for (let i = 0; i < Math.min(s.length, tone.length); i++) tone[i] += s[i];
    }
    tone = peaking(peaking(tone, 110, 3, 0.8), 260, 2, 0.9);
    const kn = int(0.03 * SR), knock = lowpass(noise(kn), 250), top = absMax(tone, int(0.1 * SR));
    for (let i = 0; i < Math.min(kn, tone.length); i++) tone[i] += knock[i] * Math.exp((-i / SR) * 120) * 0.04 * top;
    const hold = Math.min(int(dur * SR), tone.length), pedal = Math.exp(-6 / SR);
    for (let i = hold, g = 1; i < tone.length; i++, g *= pedal) tone[i] *= g;
    for (let i = 0; i < 0.004 * SR; i++) tone[i] *= Math.min(i / (0.004 * SR), 1);
    return scale(tone, (1 / (absMax(tone, int(0.3 * SR)) + 1e-9)) * vel * FELT_LEVEL);
  }

  function smoothNoise(n, rate) {
    const k = Math.max(2, int((n / SR) * rate) + 2), pts = noise(k), out = F(n), stepx = n / (k - 1);
    for (let i = 0; i < n; i++) {
      const pos = i / stepx, j = Math.min(k - 2, Math.floor(pos)), fr = pos - j;
      out[i] = pts[j] + (pts[j + 1] - pts[j]) * fr;
    }
    return out;
  }

  // read x through a delay that moves (in samples, fractional): a chorus's sweep, a rotating speaker's Doppler
  function moving(x, delay) {
    const y = F(x.length);
    for (let i = 0; i < x.length; i++) {
      const p = i - delay[i], j = Math.floor(p), fr = p - j;
      y[i] = j >= 0 && j + 1 < x.length ? x[j] * (1 - fr) + x[j + 1] * fr : 0;
    }
    return y;
  }

  /* A tonewheel organ as it's heard (chosen by the household over the old seven held sines, and over a pipe organ):
     drawbars 16' 8' 5 1/3' 4' and a whisper of 2 2/3', each wheel a slightly rounded-off sine a cent or so off;
     percussion (the third harmonic, ringing off fast) and key click on each note; the scanner chorus (a delay swept
     seven times a second, mixed with the dry); then the speaker: below 800 Hz the drum, above it the horn, each
     turning at chorale speed, the horn's Doppler and level swirling; then the preamp's valve drive. It eases off
     after the attack, as a player backs off the swell pedal, so a held chord sits under the music. */
  const ORGAN_BARS = [[0.5, 0.55], [1, 1.0], [1.5, 0.5], [2, 0.6], [3, 0.12]];
  function organ(f, dur, vel) {
    const n = int((dur + 0.5) * SR), hold = int(dur * SR), tone = F(n);
    for (const [h, g] of ORGAN_BARS) {
      const fh = f * h * Math.pow(2, (RNG.random() - 0.5) * 2 / 1200), w = (TAU * fh) / SR;
      if (fh > 6000) continue;
      const ph = RNG.random() * TAU, cw = Math.cos(w), sw = Math.sin(w);
      let c = Math.cos(ph), sn = Math.sin(ph);           // a rotating phasor: sin and its 3rd from one rotation
      for (let i = 0; i < n; i++) {
        const x = c * cw - sn * sw; sn = c * sw + sn * cw; c = x;
        if ((i & 1023) === 0) { const m = Math.hypot(c, sn); c /= m; sn /= m; }
        tone[i] += g * (sn * (1.12 - 0.16 * sn * sn));   // sin + 0.04 sin 3x, as 3 sin - 4 sin^3
      }
    }
    { const w = (TAU * f * 3) / SR, cw = Math.cos(w), sw = Math.sin(w), dk = Math.exp(-1 / SR / 0.22);   // percussion
      let c = 1, sn = 0, e = 0.55;
      for (let i = 0; i < n && e > 1e-5; i++) { tone[i] += e * sn; const x = c * cw - sn * sw; sn = c * sw + sn * cw; c = x; e *= dk; } }
    const click = bandpass(noise(int(0.006 * SR)), 900, 7000);
    for (let i = 0; i < click.length && i < n; i++) tone[i] += 0.35 * click[i] * Math.exp(-i / (0.0015 * SR));
    for (let i = 0; i < n; i++) tone[i] *= Math.min(1, i / (0.003 * SR)) * (i < hold ? 1 : Math.exp(-(i - hold) / SR / 0.06));
    const sweep = F(n);                                  // the scanner chorus
    for (let i = 0; i < n; i++) sweep[i] = (0.55 + 0.5 * Math.sin((TAU * 6.9 * i) / SR)) * 0.001 * SR;   // (the LFOs: cheap enough as they are)
    const wet = moving(tone, sweep), ch = F(n);
    for (let i = 0; i < n; i++) ch[i] = 0.55 * (tone[i] + wet[i]);
    const drum = lowpass(ch, 800), horn = F(n), a0 = RNG.random() * TAU, b0 = RNG.random() * TAU, hd = F(n);
    for (let i = 0; i < n; i++) horn[i] = ch[i] - drum[i];   // the horn: all the drum doesn't take (no hole at the crossover)
    for (let i = 0; i < n; i++) hd[i] = (1 + Math.sin((TAU * 0.83 * i) / SR + a0)) * 0.00035 * SR;
    const hornD = moving(horn, hd), out = F(n);
    let pk = 0;
    for (let i = 0; i < n; i++) {
      out[i] = drum[i] * (1 + 0.07 * Math.sin((TAU * 0.71 * i) / SR + b0)) + hornD[i] * (0.9 + 0.22 * Math.sin((TAU * 0.83 * i) / SR + a0 + 0.6));
      pk = Math.max(pk, Math.abs(out[i]));
    }
    const k = 1.6 / (pk || 1);
    for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * k) * (0.6 + 0.4 * Math.exp(-i / SR / 1.4));   // valve drive
    const y = lowpass(out, 5500);
    for (let i = 0; i < n; i++) y[i] *= vel * ORGAN;
    return y;
  }

  function pad(f, dur, vel, style = 0) {
    const t = tAxis(dur + 2.0), n = t.length, phase = F(n), sw = D.synthness(style);
    let acc = 0;
    for (let i = 0; i < n; i++) { acc += f * (1 + 0.001 * Math.sin(TAU * 0.13 * t[i])); phase[i] = acc / SR; }
    const tab = sawTable(40), raw = F(n);
    for (let i = 0; i < n; i++) {
      raw[i] = readTable(tab, frac1(phase[i])) * 0.6 + readTable(tab, frac1(2 * phase[i])) * 0.16
        + 0.45 * Math.sin(Math.PI * 2 * phase[i] * 0.5) + 0.2 * Math.sin(TAU * phase[i]);
    }
    let tone = warmth(lowpass(raw, 850 + 1.8 * f, 2), 1.2, 0.1);
    if (sw > 0) {                                    // synthwave's pad: a supersaw, seven saws spread a few cents, bright
      const sup = F(n), det = [-14, -9, -4, 0, 4, 9, 14];
      det.forEach((c, k) => { const s = saw(f * Math.pow(2, c / 1200), t, k * 0.9); for (let i = 0; i < n; i++) sup[i] += s[i] / det.length; });
      const bright = warmth(lowpass(sup, 2200 + 2 * f, 2), 1.2, 0.1);
      for (let i = 0; i < n; i++) tone[i] = tone[i] * (1 - sw) + bright[i] * 2.6 * sw;
    }
    const env = adsr(n, 0.9 - 0.6 * sw, 1.0, 0.8, 1.6, int(dur * SR));
    for (let i = 0; i < n; i++) tone[i] *= env[i] * vel * PAD;
    return tone;
  }

  /* Two saws a hair apart, and a third an exact octave up (more voice without more beating: detuned saws spread
     wider made the chord's level wobble, which the household rates against), and a trace of sub */
  function poly(f, dur, vel, style = 0) {
    const t = tAxis(dur + 0.9), n = t.length, sw = D.synthness(style);
    const a = saw(f, t), b = saw(f * 1.0015, t, 1.0), c = saw(2 * f, t, 2.3), raw = F(n);
    for (let i = 0; i < n; i++) raw[i] = (a[i] + b[i]) * 0.45 + c[i] * 0.1 + 0.08 * Math.sin(Math.PI * f * t[i]);
    const tone = warmth(settle(raw, t, 2400 + 2 * f + 2600 * sw, 1500 + 2 * f + 1600 * sw, 4), 1.3, 0.12);
    const env = adsr(n, 0.02, 1.2, 0.4, 0.6, int(dur * SR));     // eases down across the bar, not held flat
    for (let i = 0; i < n; i++) tone[i] *= env[i] * vel * POLY;
    return tone;
  }

  function arp(f, dur, vel) {
    const t = tAxis(dur + 0.3), n = t.length;
    const s = saw(f, t), s2 = saw(f, t, Math.PI), raw = F(n);
    for (let i = 0; i < n; i++) raw[i] = s[i] * 0.7 + (s[i] - s2[i]) * 0.45;
    const st = settle(raw, t, 3000 + f, 1100 + f, 12);
    for (let i = 0; i < n; i++) st[i] += 0.2 * Math.sin(TAU * f * t[i]);
    const tone = warmth(st, 1.3, 0.12), env = adsr(n, 0.02, 0.22, 0.35, 0.25, int(dur * SR));
    for (let i = 0; i < n; i++) tone[i] *= env[i] * vel * ARP;
    return tone;
  }

  /* A resonant two-pole and a one-pole in series, cutoff moving, updated every block, state carried */
  function movingLowpass(x, cutoff, res, block = 128) {
    const y = F(x.length), q = 0.707 + 3.5 * res;
    let z1 = 0, z2 = 0, o = 0;
    for (let i = 0; i < x.length; i += block) {
      const fc = Math.min(SR * 0.45, Math.max(30, cutoff[Math.min(cutoff.length - 1, i + (block >> 1))]));
      const w = (TAU * fc) / SR, al = Math.sin(w) / (2 * q), c = Math.cos(w);
      const b0 = (1 - c) / 2 / (1 + al), b1 = (1 - c) / (1 + al), b2 = b0;
      const a1 = (-2 * c) / (1 + al), a2 = (1 - al) / (1 + al);
      const g = 1 - Math.exp(-w);
      const end = Math.min(x.length, i + block);
      for (let j = i; j < end; j++) {
        const xi = Math.tanh(x[j]);
        const s = b0 * xi + z1;
        z1 = b1 * xi - a1 * s + z2;
        z2 = b2 * xi - a2 * s;
        o = g * s + (1 - g) * o;
        y[j] = o;
      }
    }
    return y;
  }

  const RANGES = { pulse: [0.0, 1.0], spread: [3.0, 7.0], open: [1400.0, 3000.0], res: [0.25, 0.45], drive: [0.6, 1.2] };
  class Wander {
    constructor() { this.at = {}; for (const [k, [lo, hi]] of Object.entries(RANGES)) this.at[k] = (lo + hi) / 2; }
    step() {
      const d = noise(5);
      Object.entries(RANGES).forEach(([k, [lo, hi]], i) => {
        const v = this.at[k] + d[i] * 0.06 * (hi - lo);
        this.at[k] = lo <= v && v <= hi ? v : lo + Math.abs(D.mod(v - lo, 2 * (hi - lo)) - (hi - lo));
      });
      return { ...this.at };
    }
  }
  let WANDER = new Wander();

  function seedNoise(seed) {
    RNG = new Noise((Number(seed) ^ 0x5bd1e995) >>> 0); WANDER = new Wander();
    VOX = new Noise((Number(seed) ^ 0x2545f491) >>> 0); lastSung = null; lastEnd = -1;   // the singer's own
  }

  function lead(f, dur, vel, settings) {
    const w = settings || WANDER.step();
    const t = tAxis(dur + 0.5), n = t.length;
    const sn = smoothNoise(n, 3), phase = F(n), phase2 = F(n);
    let a1 = 0, a2 = 0;
    const spread = Math.pow(2, w.spread / 1200);
    for (let i = 0; i < n; i++) {
      const pitch = f * (1 + 0.0006 * sn[i]);
      a1 += pitch; a2 += pitch * spread;
      phase[i] = a1 / SR; phase2[i] = a2 / SR + 0.37;
    }
    const tab = sawTable(40), osc = F(n), cutoff = F(n);
    for (let i = 0; i < n; i++) {
      const s1 = readTable(tab, frac1(phase[i]));
      const twins = 0.6 * s1 + 0.6 * readTable(tab, frac1(phase2[i]));
      const fat = s1 - readTable(tab, frac1(phase[i] + 0.45)) + 0.35 * Math.sign(Math.sin(Math.PI * phase[i]));
      osc[i] = (twins * (1 - w.pulse) + fat * w.pulse) * w.drive;
      const env = Math.min(t[i] / 0.01, 1) * (0.37 + 0.63 * Math.exp(-Math.max(t[i] - 0.01, 0) / 0.37));
      cutoff[i] = f * 2.0 + w.open * env * (0.6 + 0.6 * vel);
    }
    const y = movingLowpass(osc, cutoff, w.res);
    const hold = int(dur * SR);
    for (let i = 0; i < n; i++) {
      let amp = Math.min(t[i] / 0.012, 1);
      if (i >= hold) amp *= Math.exp(-(t[i] - t[hold]) / 0.15);
      y[i] = Math.tanh(y[i] * amp * 1.5);
    }
    return scale(y, (1 / (absMax(y, int(0.3 * SR)) + 1e-9)) * vel * LEAD);
  }

  const ringCache = new Map();
  function ebassRing(f, v) {
    const key = f + "/" + v;
    if (ringCache.has(key)) return ringCache.get(key);
    const m = 69 + 12 * Math.log2(f / 440);
    const rng = new Noise(Math.round(m * 8) * 17 + int(v * 8));
    const n = int(2.6 * SR), soft = 500 + 700 * v;
    const amp = (k, fk) => {
      const pluck = Math.abs(Math.sin(Math.PI * k * 0.23)), pickup = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * k * 0.16));
      return (pluck * pickup) / Math.pow(k, 0.8) / Math.sqrt(1 + Math.pow(fk / soft, 3));
    };
    const decay = (k, fk) => 0.9 * (1 + Math.pow(fk / 350, 1.3));
    let tone = strings(f, 24, amp, decay, 0.3, [0.0, 0.4], rng, n, 0.00004);
    const fn = int(0.03 * SR), finger = sosfilt(butter(2, [50, 500], "band"), rng.normals(fn));
    for (let i = 0; i < fn; i++) tone[i] += finger[i] * Math.exp((-i / SR) * 120) * 0.05;
    const g = 1.6 / Math.max(1e-9, absMax(tone));
    for (let i = 0; i < n; i++) tone[i] = Math.tanh(tone[i] * g) * Math.min(i / (0.008 * SR), 1);
    let ms = 0;
    for (let i = 0; i < SR / 2; i++) ms += tone[i] * tone[i];
    scale(tone, 1 / Math.max(1e-9, Math.sqrt(ms / (SR / 2))));
    if (ringCache.size >= 48) ringCache.delete(ringCache.keys().next().value);
    ringCache.set(key, tone);
    return tone;
  }

  function ebass(f, dur, vel) {
    const v = Math.min(1.0, Math.max(0.125, Math.round(vel * 8) / 8));
    const ring = ebassRing(Math.round(f * 1000) / 1000, v);
    const n = Math.min(ring.length, int((dur + 0.2) * SR)), hold = Math.min(int(dur * SR), n), out = F(n), g = (vel / v) * 0.2;
    for (let i = 0; i < n; i++) out[i] = ring[i] * g * (i >= hold ? Math.exp((-(i - hold) / SR) * 30) : 1);
    return out;
  }

  function bass(f, dur, vel, style = 0.0, sheen = 0.0) {
    let tone = ebass(f, dur, vel);
    if (sheen > 0) {                                 // a little deep sine under it (only while the note sounds)
      const n = tone.length, hold = int(dur * SR), out = F(n), k = 0.1 * sheen;
      for (let i = 0; i < n; i++) {
        const t = i / SR, a = Math.min(1, t / 0.01) * (i < hold ? 1 : Math.exp(-(i - hold) / SR * 25));
        out[i] = tone[i] + Math.sin(TAU * f * t) * a * vel * k;
      }
      tone = out;
    }
    if (style > 0.6) {
      const t = tAxis(dur + 0.2).subarray(0, tone.length), n = t.length;
      const sw = D.synthness(style), st = settle(saw(f, t), t, 1500 + 2200 * sw, 650 + 500 * sw, 7 + 8 * sw);
      for (let i = 0; i < n; i++) st[i] = st[i] * 1.3 + 0.6 * Math.sin(TAU * f * t[i]);
      const firm = warmth(st, 1.4, 0.15), env = adsr(n, 0.008, 0.3, 0.85, 0.1, int(dur * SR));
      const k = Math.min(1.0, (style - 0.6) * 2.5), out = F(tone.length);
      for (let i = 0; i < n; i++) out[i] = tone[i] * (1 - k) + firm[i] * 1.1 * env[i] * vel * 0.6 * k;
      tone = out;
    }
    return tone;
  }

  // ---- filters from magnitude curves, and convolving by them
  function irfftReal(spec, n) {                     // inverse of a real, even spectrum given on 0..n/2
    const re = F(n), im = F(n);
    for (let k = 0; k <= n / 2; k++) { re[k] = spec[k]; if (k > 0 && k < n / 2) re[n - k] = spec[k]; }
    fft(re, im, true);
    return re;
  }
  function minimumPhase(db, n = 8192) {
    const logmag = F(n / 2 + 1);
    for (let k = 0; k <= n / 2; k++) logmag[k] = Math.log(Math.max(Math.pow(10, db[k] / 20), 1e-6));
    const cep = irfftReal(logmag, n);
    const re = F(n), im = F(n);
    re[0] = cep[0];
    for (let i = 1; i < n / 2; i++) re[i] = 2 * cep[i];
    re[n / 2] = cep[n / 2];
    fft(re, im, false);                              // rfft(fold), then exp, then back
    const er = F(n), ei = F(n);
    for (let k = 0; k <= n / 2; k++) {
      const mag = Math.exp(re[k]);
      const ph = k === 0 || k === n / 2 ? 0 : im[k];
      er[k] = mag * Math.cos(ph); ei[k] = mag * Math.sin(ph);
      if (k > 0 && k < n / 2) { er[n - k] = er[k]; ei[n - k] = -ei[k]; }
    }
    fft(er, ei, true);
    const ir = er.slice(0, 2048);
    const peak = absMax(ir);
    for (let i = 0; i < 2048; i++) ir[i] *= (0.5 - 0.5 * Math.cos((TAU * (i + 2048)) / 4095)) / peak;
    return ir;
  }
  const rfftfreq = (n) => { const f = F(n / 2 + 1); for (let k = 0; k <= n / 2; k++) f[k] = (k * SR) / n; return f; };

  /* Convolution with a short impulse response (a body, a cabinet), by overlap-add with its spectrum cached. */
  const irSpectra = new WeakMap();
  function convolveIR(x, h) {
    const M = pow2(Math.max(4 * h.length, 1024)), L = M - h.length + 1;
    let H = irSpectra.get(h);
    if (!H) {
      const re = F(M), im = F(M);
      re.set(h);
      fft(re, im, false);
      H = { re, im };
      irSpectra.set(h, H);
    }
    const out = F(x.length), re = F(M), im = F(M);
    for (let start = 0; start < x.length; start += 2 * L) {
      // two blocks per transform: one in the real part, the next in the imaginary part (H is real in time)
      re.fill(0); im.fill(0);
      re.set(x.subarray(start, Math.min(x.length, start + L)));
      if (start + L < x.length) im.set(x.subarray(start + L, Math.min(x.length, start + 2 * L)));
      fft(re, im, false);
      for (let k = 0; k < M; k++) {
        const a = re[k], b = im[k];
        re[k] = a * H.re[k] - b * H.im[k];
        im[k] = a * H.im[k] + b * H.re[k];
      }
      fft(re, im, true);
      for (let i = 0; i < M && start + i < x.length; i++) out[start + i] += re[i];
      for (let i = 0; i < M && start + L + i < x.length; i++) out[start + L + i] += im[i];
    }
    return out;
  }

  const NYLON_BODY = [[80, 4], [100, 8], [125, 8], [160, 8], [200, 8], [250, 8], [315, 8], [400, 8], [500, 8], [630, -1],
    [800, -6], [1000, -6], [1250, -7], [1600, -4], [2000, -7], [2500, -8], [3150, -8], [4000, -8], [5000, -8], [6300, -8]];
  let nylon = null;
  function nylonBody() {
    if (nylon) return nylon;
    const n = 8192, fr = rfftfreq(n);
    const xs = Float64Array.from(fr, (v) => Math.log2(Math.max(v, 20)));
    const db = D.interp(xs, NYLON_BODY.map(([b]) => Math.log2(b)), NYLON_BODY.map(([, v]) => v), 4, -8);
    return (nylon = minimumPhase(db, n));
  }

  function guitar(f, dur, vel) {
    const p = SR / f, len = int(p) + 2, tri = F(len);
    let mean = 0;
    for (let i = 0; i < len; i++) { const k = i / p; tri[i] = k < 0.17 ? k / 0.17 : (1 - k) / 0.83; mean += tri[i]; }
    mean /= len;
    for (let i = 0; i < len; i++) tri[i] -= mean;
    const burst = lowpass(tri, 2600 * (0.7 + 0.6 * vel), 2), grit = noise(len);
    for (let i = 0; i < len; i++) burst[i] += 0.12 * grit[i];
    scale(burst, 1 / (absMax(burst) + 1e-9));
    const seconds = dur + 1.5;
    let s = add(waveguide(f, seconds, burst, 4.0, 1.6, 2000), waveguide(f, seconds, burst, 1.8, 0.72, 2000), 0.6, 0.4);
    s = peaking(peaking(peaking(s, 100, 5, 1.5), 210, 3, 1.5), 420, 2, 1.2);
    s = convolveIR(s, nylonBody());
    const cn = int(0.004 * SR), click = highpass(noise(cn), 2500), top = absMax(s, int(0.1 * SR));
    for (let i = 0; i < Math.min(cn, s.length); i++) s[i] += click[i] * Math.exp((-i / SR) * 900) * 0.25 * top;
    const hold = Math.min(int(dur * SR), s.length);
    for (let i = 0; i < s.length; i++) s[i] *= Math.min(i / (0.007 * SR), 1) * (i >= hold ? Math.exp((-(i - hold) / SR) * 8) : 1);
    return scale(s, (1 / (absMax(s, int(0.3 * SR)) + 1e-9)) * vel * GTR_LEVEL);
  }

  function comb(x, delay) {
    const out = F(x.length);
    for (let i = 0; i < x.length; i++) {
      const pos = i - delay;
      let v = 0;
      if (pos >= 0) { const j = Math.floor(pos), fr = pos - j; v = j + 1 < x.length ? x[j] + (x[j + 1] - x[j]) * fr : x[j]; }
      out[i] = x[i] - v;
    }
    return out;
  }

  function resonantLowpass(x, f0, q) {               // scipy's bilinear (no prewarp) of w0^2 / (s^2 + s w0/q + w0^2)
    const w0 = TAU * f0, K = 2 * SR;
    const a0 = K * K + (w0 / q) * K + w0 * w0;
    return lfilter([(w0 * w0) / a0, (2 * w0 * w0) / a0, (w0 * w0) / a0],
      [1, (-2 * K * K + 2 * w0 * w0) / a0, (K * K - (w0 / q) * K + w0 * w0) / a0], x);
  }

  const cabinets = {};
  function cabinet(big) {
    if (cabinets[big]) return cabinets[big];
    const n = 8192, f = rfftfreq(n), db = F(f.length);
    for (let k = 0; k < f.length; k++) {
      const fk = f[k], lf = Math.log2(Math.max(fk, 1)), win = (lo, hi) => (fk > lo && fk < hi ? 1 : 0);
      if (big) {
        db[k] = -12 * Math.log2(Math.max(1, 75 / Math.max(fk, 1)))
          + 4 * Math.exp(-((lf - Math.log2(100)) ** 2) / 0.1) + 3 * Math.exp(-((lf - Math.log2(350)) ** 2) / 0.4)
          + 5 * Math.exp(-((lf - Math.log2(2000)) ** 2) / 0.2) + 1.5 * Math.sin((lf - Math.log2(1000)) * 9) * win(1200, 4000)
          - 30 * Math.log2(Math.max(1, fk / 4000));
      } else {
        db[k] = -12 * Math.log2(Math.max(1, 80 / Math.max(fk, 1)))
          + 3 * Math.exp(-((lf - Math.log2(115)) ** 2) / 0.1) + 4 * Math.exp(-((lf - Math.log2(2400)) ** 2) / 0.25)
          + 1.5 * Math.sin((lf - Math.log2(1000)) * 9) * win(1200, 4500)
          - 24 * Math.log2(Math.max(1, fk / 4500));
      }
    }
    return (cabinets[big] = minimumPhase(db, n));
  }

  function valve(x, gain, bias = 0.12) {
    const tb = Math.tanh(bias), k = 1 / Math.sqrt(gain), out = F(x.length);
    for (let i = 0; i < x.length; i++) out[i] = (Math.tanh(gain * x[i] + bias) - tb) * k;
    return out;
  }

  function movingMean(x, k) {
    const n = x.length, c = F(n + 1), out = F(n);
    for (let i = 0; i < n; i++) c[i + 1] = c[i] + x[i];
    for (let i = 0; i < n; i++) {
      const lo = Math.max(0, i - (k >> 1)), hi = Math.min(n, i + (k >> 1) + 1);
      out[i] = (c[hi] - c[lo]) / (hi - lo);
    }
    return out;
  }

  function guitarAmp(x, crunch) {
    x = Float64Array.from(x, (v) => v * 0.3);
    for (const g of crunch ? [16, 6] : [1.5]) {
      x = valve(x, g);
      x = highpass(x, 60, 1);
      x = lowpass(x, 7000, 1);
    }
    x = peaking(x, 100, crunch ? 2 : 1, 0.7);
    x = peaking(x, 650, crunch ? 2 : 0, 0.6);
    x = peaking(x, 2800, crunch ? -1 : 0, 0.7);
    let ms = 0;
    for (let i = 0; i < x.length; i++) ms += x[i] * x[i];
    x = valve(scale(x, 0.25 / (Math.sqrt(ms / x.length) + 1e-9)), 1.5, 0.05);
    const sq = Float64Array.from(x, (v) => v * v), level = movingMean(movingMean(sq, 441).map(Math.sqrt), 2205);
    let lm = 0;
    for (let i = 0; i < level.length; i++) lm += level[i];
    lm /= level.length;
    for (let i = 0; i < x.length; i++) x[i] /= 1 + (0.25 * level[i]) / (lm + 1e-9);
    x = convolveIR(x, cabinet(crunch));
    const out = Float64Array.from(x);
    for (const [ms2, g] of [[6.5, 0.18], [11, 0.12], [17, 0.08]]) {
      const d = int((ms2 / 1000) * SR);
      for (let i = d; i < x.length; i++) out[i] += x[i - d] * g;
    }
    return out;
  }

  function eguitar(f, dur, vel, style = 0.6) {
    const p = SR / f, len = int(p) + 2, raw = F(len), grit = noise(len);
    let mean = 0;
    for (let i = 0; i < len; i++) { const k = i / p; raw[i] = k < 0.14 ? k / 0.14 : (1 - k) / 0.86; mean += raw[i]; }
    mean /= len;
    for (let i = 0; i < len; i++) raw[i] = raw[i] - mean + 0.08 * grit[i];
    const burst = lowpass(raw, 4000 * (0.6 + 0.6 * vel), 2);
    const s = waveguide(f, dur + 1.2, scale(burst, 1 / (absMax(burst) + 1e-9)), 7.0, 1.4);
    const sig = F(s.length), kd = (0.25 * SR) / (TAU * 1500);
    for (let i = 0; i < s.length; i++) sig[i] = s[i] + kd * (s[i] - (i ? s[i - 1] : 0));
    const c1 = comb(sig, 2 * 0.12 * p), c2 = comb(sig, 2 * 0.15 * p);
    const heard = resonantLowpass(add(c1, c2, 0.5, 0.5), 3600, 1.6);
    const hold = Math.min(int(dur * SR), heard.length);
    for (let i = 0; i < heard.length; i++) heard[i] *= Math.min(i / (0.006 * SR), 1) * (i >= hold ? Math.exp((-(i - hold) / SR) * 10) : 1);
    scale(heard, (1 / (absMax(heard, int(0.3 * SR)) + 1e-9)) * vel);
    const crunch = style >= 0.65;
    return scale(guitarAmp(heard, crunch), vel * (crunch ? EGTR_CRUNCH : EGTR_CLEAN));
  }

  const VOWELS = { oo: [330, 820, 2350, 3300], ah: [700, 1150, 2500, 3400] };
  const glottalTables = new Map();
  function glottalTable(h) {
    if (glottalTables.has(h)) return glottalTables.get(h);
    const flow = F(TABLE);
    for (let i = 0; i < TABLE; i++) {
      const th = i / TABLE;
      flow[i] = th < 0.4 ? 0.5 * (1 - Math.cos((Math.PI * th) / 0.4)) : th < 0.6 ? Math.cos((Math.PI * (th - 0.4)) / 0.4) : 0.0;
    }
    const re = F(TABLE), im = F(TABLE);                // np.gradient: central inside, one-sided at the ends
    re[0] = flow[1] - flow[0];
    re[TABLE - 1] = flow[TABLE - 1] - flow[TABLE - 2];
    for (let i = 1; i < TABLE - 1; i++) re[i] = (flow[i + 1] - flow[i - 1]) / 2;
    fft(re, im, false);
    for (let k = h + 1; k <= TABLE - h - 1; k++) { re[k] = 0; im[k] = 0; }
    im[0] = 0;
    if (h < TABLE / 2) { re[TABLE / 2] = 0; im[TABLE / 2] = 0; }
    fft(re, im, true);
    scale(re, 1 / absMax(re));
    glottalTables.set(h, re);
    return re;
  }

  function resonate(x, fc, bw) {
    const r = Math.exp((-Math.PI * bw) / SR);
    return lfilter([1 - r], [1.0, -2 * r * Math.cos((TAU * fc) / SR), r * r], x);
  }

  function ooh(f, dur, vel, vowel = "oo") {
    const t = tAxis(dur + 1.2), n = t.length, hold = int(dur * SR), out = F(n);
    for (const [cents, size, late, w] of [[0, 0.97, 0.0, 0.9], [0, 1.0, 0.04, 1.0], [0, 1.04, 0.09, 0.85]]) {
      const jit = smoothNoise(n, f), shim = smoothNoise(n, f);
      const tab = glottalTable(Math.max(1, Math.min(60, int(8000 / f))));
      const breath = bandpass(noise(n), 400, 5000);
      let voice = F(n), acc = 0;
      const f0 = f * Math.pow(2, cents / 1200);
      for (let i = 0; i < n; i++) {
        acc += f0 * (1 + 0.003 * jit[i]);
        const ph = frac1(acc / SR);
        voice[i] = tab[Math.floor(ph * TABLE) % TABLE] * (1 + 0.05 * shim[i]) + (ph < 0.6 ? breath[i] * 0.18 : 0);
      }
      VOWELS[vowel].forEach((fc, j) => { voice = resonate(voice, fc * size, [80, 100, 140, 200][j]); });
      let ms = 0;
      const a = n >> 2, b = n >> 1;
      for (let i = a; i < b; i++) ms += voice[i] * voice[i];
      const g = w / (Math.sqrt(ms / Math.max(1, b - a)) + 1e-12);
      for (let i = 0; i < n; i++) out[i] += voice[i] * g * Math.min(1, Math.max(0, (t[i] - late) / 0.6));
    }
    // a backing that breathes: each chord swells in over the first part of the bar and eases down toward the next, so the
    // choir isn't one held note after another (it was: "a single note for a whole note ... drowns out the harmony")
    const env = F(n), up = Math.max(0.2, 0.4 * dur);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      env[i] = t < up ? Math.sin((Math.PI / 2) * (t / up)) ** 2 : t < dur ? 1 - 0.65 * ((t - up) / Math.max(0.05, dur - up)) : 0.35 * Math.exp(-(t - dur) / 0.35);
    }
    for (let i = 0; i < n; i++) out[i] *= env[i] * vel * OOH;
    return out;
  }

  // --- drums: (velocity, style) -> samples
  function kick(vel, style) {
    const t = tAxis(0.5), n = t.length, out = F(n), sw = D.synthness(style);
    const shell = modes(t, 55, [1.59, 2.14, 2.65], [0.22, 0.14, 0.08], [28, 36, 45]);
    const click = lowpass(highpass(noise(n), 1000), 3000);
    let acc = 0;
    const tb = Math.tanh(0.15);
    for (let i = 0; i < n; i++) {
      acc += 50 + (45 + style * 25 * (1 - 0.5 * sw)) * Math.exp(-t[i] * (70 - 25 * sw));
      const body = Math.sin((TAU * acc) / SR) * Math.exp(-t[i] * (8 - style * 2.5 + 3 * sw));
      const x = (body + shell[i] * (1 - 0.5 * sw) + click[i] * Math.exp(-t[i] * 300) * (0.04 + style * 0.08) * (1 - 0.8 * sw)) * (1.6 + style) * (1 - 0.55 * sw);
      const fade = sw > 0 ? Math.min(1, t[i] / (0.0015 + 0.004 * sw)) : 1;
      out[i] = (Math.tanh(x + 0.15) - tb) * fade * vel * 0.6 * (1 - 0.55 * sw);   // synthwave: round and soft (a sine that's barely driven, a gentle front, a shorter boom), and quieter: a squashed, square kick read as aggressive however quiet
    }
    return out;
  }

  function snare(vel, style, sheen = 0) {
    const t = tAxis(style < 0.7 ? 0.35 : 0.8), n = t.length;
    const head = modes(t, 185, [1, 1.59, 2.14, 2.30, 2.65], [1, 0.5, 0.35, 0.25, 0.18], [25, 32, 40, 46, 55]);
    const wires = bandpass(noise(n), 800, (style < 0.7 ? 3500 : 2600) + sheen * (9000 - (style < 0.7 ? 3500 : 2600))), wr = style < 0.7 ? 20 : 13;
    let hit = F(n);
    for (let i = 0; i < n; i++) {
      const w = wires[i] * (0.55 * Math.exp(-t[i] * 25) + 0.45 * Math.exp(-t[i] * wr));
      hit[i] = (head[i] * 0.55 + w * 0.6) * Math.min(t[i] / 0.006, 1);
    }
    if (style > 0.7) {
      const m = int(0.5 * SR), ir = lowpass(noise(m), 3200);      // a dark room: a white-noise one hissed like a crash cymbal
      for (let i = 0; i < m; i++) ir[i] *= Math.exp((-i / SR) * 6);
      const room = fftconvolve(hit, ir);
      const sw = D.synthness(style), gate = 0.25 + 0.12 * sw;     // synthwave's snare: a big room, cut off hard
      if (sw > 0) {                                    // and a clap on it: three quick slaps of filtered noise
        const clap = bandpass(noise(n), 900, 2600);
        for (let i = 0; i < n; i++) {
          const tt = t[i], e = [0, 0.011, 0.022].reduce((a, d) => a + (tt >= d ? Math.exp(-(tt - d) * (d === 0.022 ? 18 : 120)) : 0), 0);
          hit[i] += clap[i] * e * 0.3 * sw;
        }
      }
      for (let i = 0; i < n; i++) hit[i] = (hit[i] + room[i] * 0.06 * (1 + 0.5 * sw)) * Math.min(1, Math.max(0, 1 - (t[i] - gate) / 0.06));   // (the room is loud: a little goes a long way)
    }
    return scale(hit, vel * (style < 0.4 ? 0.68 : 0.9) * (1 - 0.5 * D.synthness(style)));   // synthwave's was the loudest thing in the band
  }

  function hat(vel, style, sheen = 0) {
    const t = tAxis(0.09), n = t.length;
    const metal = modes(t, 1000, [3.15, 3.73, 4.27, 4.91, 5.62], [0.5, 0.4, 0.35, 0.25, 0.2], [55, 60, 65, 70, 80]);
    const hiss = bandpass(noise(n), 2500, 6000);
    const y = lowpass(add(hiss, metal, 0.8, 0.05), 5000);
    if (sheen > 0) {                                 // with sheen: a crisp tick up to 12 kHz, blended in
      const crisp = highpass(lowpass(add(bandpass(noise(n), 5000, 12000), metal, 0.8, 0.05), 13000), 3000);
      for (let i = 0; i < n; i++) y[i] = y[i] * (1 - sheen) + crisp[i] * 1.8 * sheen;
    }
    for (let i = 0; i < n; i++) y[i] *= Math.min(t[i] / 0.004, 1) * Math.exp(-t[i] * 50) * vel * 0.52;
    return y;
  }

  function rim(vel, style) {
    const t = tAxis(0.08), n = t.length;
    const wood = modes(t, 520, [1, 2.76, 5.4], [1, 0.4, 0.12], [70, 110, 160]), air = bandpass(noise(n), 1000, 3000), out = F(n);
    for (let i = 0; i < n; i++) out[i] = (wood[i] * 0.5 + air[i] * 0.15 * Math.exp(-t[i] * 200)) * Math.min(t[i] / 0.004, 1) * vel * 0.45;
    return out;
  }

  function shaker(vel, style) {
    const t = tAxis(0.11), n = t.length, a = noise(n), b = noise(n), grains = F(n);
    for (let i = 0; i < n; i++) grains[i] = (Math.abs(a[i]) > 2.0 ? b[i] : 0) * Math.min(t[i] / 0.02, 1) * Math.exp(-t[i] * 35);
    return scale(bandpass(grains, 2500, 6000), vel * SHAKER);
  }

  /* The singer: a woman's voice built the way voices are, and rated by the household against real singers round by
     round: a Liljencrants-Fant vocal-fold pulse (its shape from one number, Rd: low is pressed, high soft and breathy),
     each cycle a little irregular in length and loudness, breath riding on each opening, through a cascade of five
     vocal-tract resonances (Klatt's; a woman's shorter tract, so all a little higher than a man's) on "ah". She sings:
     notes close behind another glide from it (legato); a phrase after a rest comes in on breath, the voice blooming in
     under it and falling into the note from above; vibrato blooms on a held note; a slow drift; a sag as she lets go.
     She has her own seeded randomness (so a seed replays her, and nothing else changes). */
  const LF_TABLE = 2048;
  const lfTables = new Map();
  function lfTable(Rd, harmonics) {                  // one cycle of the pulse for this Rd, band-limited (cached)
    const key = Rd.toFixed(2) + "/" + harmonics;
    if (lfTables.has(key)) return lfTables.get(key);
    const Ra = (-1 + 4.8 * Rd) / 100, Rk = (22.4 + 11.8 * Rd) / 100;
    const Rg = Rk / (4 * ((0.11 * Rd) / (0.5 + 1.2 * Rk) - Ra));
    const tp = 1 / (2 * Rg), te = tp * (1 + Rk), ta = Math.max(Ra, 0.002), tc = 1;
    let eps = 1 / ta;
    for (let i = 0; i < 40; i++) eps = (1 - Math.exp(-eps * (tc - te))) / ta;
    const wg = Math.PI / tp;
    const shape = (alpha) => {
      const g = F(LF_TABLE), Ee = -Math.exp(alpha * te) * Math.sin(wg * te);
      for (let i = 0; i < LF_TABLE; i++) {
        const t = i / LF_TABLE;
        g[i] = t < te ? Math.exp(alpha * t) * Math.sin(wg * t) : (Ee / (eps * ta)) * (Math.exp(-eps * (t - te)) - Math.exp(-eps * (tc - te)));
      }
      return g;
    };
    let lo = -50, hi = 50;                           // alpha: the flow returns to where it started over a cycle
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (shape(mid).reduce((p, q) => p + q, 0) > 0) hi = mid; else lo = mid; }
    const g = shape((lo + hi) / 2), re = Float64Array.from(g), im = F(LF_TABLE);
    fft(re, im, false);
    for (let k = harmonics + 1; k <= LF_TABLE - harmonics - 1; k++) { re[k] = 0; im[k] = 0; }
    re[0] = 0; im[0] = 0;
    fft(re, im, true);
    scale(re, 1 / absMax(re));
    const flow = F(LF_TABLE);                        // the flow itself, for the breath to ride on
    let acc = 0;
    for (let i = 0; i < LF_TABLE; i++) { acc += g[i]; flow[i] = acc; }
    let fmin = Infinity, fmax = 0;
    for (const v of flow) fmin = Math.min(fmin, v);
    for (let i = 0; i < LF_TABLE; i++) { flow[i] -= fmin; fmax = Math.max(fmax, flow[i]); }
    for (let i = 0; i < LF_TABLE; i++) flow[i] /= fmax || 1;
    const out = { d: re, flow };
    lfTables.set(key, out);
    return out;
  }
  function klattCascade(x, forms) {                  // Klatt's resonators: unity gain at 0 Hz, in series as a tract is
    let y = x;
    for (const [fc, bw] of forms) {
      const C = -Math.exp((-2 * Math.PI * bw) / SR), B = 2 * Math.exp((-Math.PI * bw) / SR) * Math.cos((TAU * fc) / SR), A = 1 - B - C;
      const out = F(y.length);
      let y1 = 0, y2 = 0;
      for (let i = 0; i < y.length; i++) { const v = A * y[i] + B * y1 + C * y2; out[i] = v; y2 = y1; y1 = v; }
      y = out;
    }
    return y;
  }
  const AH = [[800, 80], [1200, 100], [2800, 160], [3600, 220], [4600, 260]];
  let VOX = new Noise(77), lastSung = null, lastEnd = -1;   // her randomness; the last note sung, and when it ended (s)
  const vsmooth = (n, rate) => {
    const k = Math.max(2, int((n / SR) * rate) + 2), p = VOX.normals(k), out = F(n), st = n / (k - 1);
    for (let i = 0; i < n; i++) { const pos = i / st, j = Math.min(k - 2, Math.floor(pos)), fr = pos - j; out[i] = p[j] + (p[j + 1] - p[j]) * fr; }
    return out;
  };
  const SINGER = 0.41;                               // forward in the mix, as the track's voice is (8 dB up on her first take)
  const FEM = 1.1, HUSK = 0.4, FRY = 0.1;            // a woman's tract; a little breath; a trace of roughness

  function sing(f, dur, vel, at = 0) {
    const breath = 0.35 + 0.9 * HUSK, tail = 0.35, n = int((dur + tail) * SR), hold = Math.min(n, int(dur * SR));
    const legato = lastSung && Math.abs(Math.log2(lastSung / f)) < 1 && at - lastEnd < 0.15;
    const fresh = !legato;                           // after a rest: in on breath, falling into the note
    const glideFrom = legato ? 1200 * Math.log2(lastSung / f) : 70 + 80 * VOX.random();
    const glideT = fresh ? 0.09 + 0.06 * VOX.random() : 0.05 + 0.05 * VOX.random();
    const sighT = fresh ? 0.1 + 0.06 * VOX.random() : 0;
    const vRate = 4.6 + 0.6 * VOX.random(), vDepth = dur > 0.35 ? 18 + 18 * VOX.random() : 7, vDelay = 0.12 + 0.15 * VOX.random();
    const drift = vsmooth(n, 1.5), wob = vsmooth(n, 3), amp = vsmooth(n, 4);
    lastSung = f; lastEnd = at + dur;
    const hcount = Math.max(1, Math.min(60, int(9000 / f)));
    const src = F(n), breathy = F(n), air = bandpass(VOX.normals(n), 300, 9000);
    let ph = 0, cycJ = 1, cycA = 1, Rd = 1.0, alt = 1, tab = lfTable(Rd, hcount);
    const fryT = 0.05 + 0.04 * VOX.random();
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      let cents = glideFrom * Math.exp(-t / glideT) + 6 * drift[i];
      cents += vDepth * Math.min(1, Math.max(0, (t - vDelay) / 0.25)) * Math.sin(TAU * vRate * t + 0.3 * wob[i]);
      if (i > hold) cents -= Math.min(30, ((i - hold) / SR) * 120);
      ph += (f * Math.pow(2, cents / 1200) * cycJ) / SR;
      if (ph >= 1) {                                 // a new cycle: its own length and strength
        ph -= 1;
        cycJ = 1 + 0.005 * VOX.normal(); cycA = 1 + 0.04 * VOX.normal();
        alt = -alt;
        const creak = FRY * Math.max(0, 1 - t / fryT);
        if (creak > 0.05) { cycJ *= 1 - 0.45 * creak * (0.6 + 0.8 * VOX.random()); cycA *= 1 - 0.5 * creak * VOX.random(); }
        cycA *= 1 + alt * (0.12 * FRY + 0.35 * creak);
        const env = i < hold ? Math.min(1, t / 0.08) : Math.exp(-(i - hold) / SR / 0.1);
        const rd = 1.3 + 0.6 * HUSK + 0.9 * (1 - env);              // soft at the edges, fuller in the body
        if (Math.abs(rd - Rd) > 0.05) { Rd = Math.round(rd * 20) / 20; tab = lfTable(Rd, hcount); }
      }
      const k = Math.floor(ph * LF_TABLE) % LF_TABLE;
      src[i] = tab.d[k] * cycA * (1 + 0.03 * amp[i]);
      breathy[i] = air[i] * (0.25 + tab.flow[k]);
    }
    // the tract: "ah", her first resonance lifted to the note when the note is above it (as a soprano does)
    const forms = AH.map(([fc, bw], j) => [j === 0 ? Math.max(fc * FEM, f * 1.05) : j === 1 && f * 2 > fc * FEM ? Math.max(fc * FEM, f * 1.9) : fc * FEM,
      bw + (j < 2 ? f * 0.04 : 0) + 30 * HUSK]);
    const x = F(n), hhh = sighT ? bandpass(VOX.normals(n), 400, 7000) : null;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      if (!sighT) { x[i] = src[i] + breathy[i] * breath * 0.25; continue; }
      const voiced = Math.min(1, Math.max(0, (t - 0.03) / sighT)) ** 2;
      const lead = Math.min(1, t / 0.03) * (0.25 + 0.75 * Math.exp(-Math.max(0, t - 0.04) / (sighT * 0.9)));
      x[i] = src[i] * voiced + breathy[i] * breath * 0.25 + hhh[i] * lead * 0.06;
    }
    const y = klattCascade(x, forms);
    let peak = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      y[i] *= Math.min(1, t / (sighT ? 0.02 : 0.07)) ** 1.5 * (i < hold ? 1 : Math.exp(-(i - hold) / SR / 0.12));
      if (i < 0.4 * SR) peak = Math.max(peak, Math.abs(y[i]));
    }
    const pre = int(0.03 * SR);
    for (let i = 0; i < pre && i < n; i++) y[i] += air[i] * 0.02 * breath * (i / pre) * peak;
    return scale(y, (vel * SINGER) / (peak + 1e-9));
  }

  const TONAL = { felt, organ, ebass, pad, poly, arp, lead, ooh, guitar, voice: sing };
  const DRUMS = { kick, snare, hat, rim, shaker };

  function render(inst, note, dur, vel, style, sheen = 0, at = 0, opt = null) {
    if (inst === "breath" || inst === "gasp" || inst === "moan") return D.gestures.render(inst, note, dur, vel, opt || {});
    if (D.vocal && D.vocal.KINDS.includes(inst)) return D.vocal.render(inst, note, dur, vel, opt || {});
    if (D.weird && D.weird.LEVEL[inst] !== undefined) return D.weird.render(inst, note, dur, vel, opt || {});   // [left, right]
    if (DRUMS[inst]) return DRUMS[inst](vel, style, sheen);
    if (inst === "jazzsax" && D.orchestra) {           // a song's tenor sax: played as jazz, kept in the horn's range
      while (note > 77) note -= 12;
      while (note < 46) note += 12;
      return D.orchestra.render(note, dur, vel, Object.assign({ play: "jazz" }, opt, { timbre: "tenorsax" }));
    }
    if (D.orchestra && (inst === "orch" || D.orchestra.RECIPES[inst]))      // orch: opt.timbre, any blend of them
      return D.orchestra.render(note, dur, vel, Object.assign({}, opt, { timbre: inst === "orch" ? opt && opt.timbre : inst }));
    if (inst === "bass") return bass(midiHz(note), dur, vel, style, sheen);
    if (inst === "eguitar") return eguitar(midiHz(note), dur, vel, style);
    if (inst === "voice") return sing(midiHz(note), dur, vel, at);
    if (inst === "pad" || inst === "poly") return TONAL[inst](midiHz(note), dur, vel, style);
    return TONAL[inst](midiHz(note), dur, vel);
  }

  /* Every instrument once, briefly, thrown away: the browser compiles each one's code and its tables are made before
     the music starts, rather than in the first half-minute of play, which a slower phone heard as stutter */
  function warm() {
    const t = (inst, note, opt) => { try { render(inst, note, 0.25, 0.5, 0.5, 0.5, 0, opt); } catch (e) { /* warming is best effort */ } };
    for (const inst of Object.keys(TONAL).concat(Object.keys(DRUMS), ["bass", "eguitar"])) t(inst, 60);
    if (D.weird) for (const k of D.weird.KINDS) t(k, 60, { chord: [57, 60, 64, 67], beat: 0.7, seed: 1 });
    if (D.gestures) for (const k of ["breath", "gasp", "moan"]) t(k, 64, { seed: 1 });
    if (D.vocal) for (const k of D.vocal.KINDS) t(k, 64, { seed: 1 });
  }

  D.synth = { warm, render, seedNoise, lowpass, highpass, bandpass, waveguide, minimumPhase, convolveIR, tAxis, adsr, saw, warmth,
    TONAL, DRUMS, lead, sing, noise: (n) => noise(n), glottalTable, resonate, TABLE };
})(globalThis.DUSK = globalThis.DUSK || {});
