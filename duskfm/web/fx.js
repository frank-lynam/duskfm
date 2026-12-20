/* Effects that run as a stream: each keeps its state between blocks, so nothing clicks at a block's edge.
   Stereo is a pair of Float64Arrays, [left, right].

   Tape (wow and flutter), chorus, reverb (a generated impulse response, FFT convolution with its tail carried),
   a warm low-pass, vinyl crackle and hiss, rain made of drops, wind, the sea, and the master: compression, boost
   and a soft limiter. */
(function (D) {
  "use strict";
  const { SR, butter, sosfilt, sosState, fft, pow2, lfilter } = D;
  const TAU = 2 * Math.PI;
  const F = (n) => new Float64Array(n);
  const int = Math.trunc;
  const stereo = (n) => [F(n), F(n)];

  /* A stereo Butterworth filter whose cutoff can change between blocks, its state carried across. */
  class Filter {
    constructor(kind, cutoff, order = 2) {
      this.kind = kind; this.order = order; this.cutoff = null; this.zi = null;
      this.set(cutoff);
    }
    set(cutoff) {
      if (String(cutoff) === String(this.cutoff)) return;
      this.cutoff = cutoff;
      this.sos = butter(this.order, cutoff, this.kind);
      if (this.zi === null) this.zi = [sosState(this.sos), sosState(this.sos)];
    }
    run(x) { return [sosfilt(this.sos, x[0], this.zi[0]), sosfilt(this.sos, x[1], this.zi[1])]; }
  }

  /* A delay line read at a moving (fractional) position: chorus, and tape's wow and flutter. delay(i, c) in samples. */
  class ModDelay {
    constructor(maxDelayS) { this.h = int(maxDelayS * SR) + 4; this.hist = stereo(this.h); }
    skip(x) {                                 // bypassed audio still feeds the delay line: no stale burst on return
      const h = this.h, n = x[0].length;
      for (let c = 0; c < 2; c++) {
        const buf = F(h + n);
        buf.set(this.hist[c]); buf.set(x[c], h);
        this.hist[c] = buf.slice(buf.length - h);
      }
    }
    run(x, delay) {
      const h = this.h, n = x[0].length, out = stereo(n);
      for (let c = 0; c < 2; c++) {
        const buf = F(h + n);
        buf.set(this.hist[c]); buf.set(x[c], h);
        for (let i = 0; i < n; i++) {
          let idx = i + h - delay(i, c);
          idx = idx < 0 ? 0 : idx > buf.length - 2 ? buf.length - 2 : idx;
          const i0 = Math.floor(idx), fr = idx - i0;
          out[c][i] = buf[i0] * (1 - fr) + buf[i0 + 1] * fr;
        }
        this.hist[c] = buf.slice(buf.length - h);
      }
      return out;
    }
  }

  class Tape {
    constructor(rng) {
      this.line = new ModDelay(0.03); this.phase = 0.0; this.wowRate = 0.35 + rng.random() * 0.3;
      this.level = null; this.depth = null; this.targetDepth = null; this.depthRate = 0; this.ramping = false;
    }
    run(x, depth) {
      const target = depth > 0.001 ? 1 : 0, targetDepth = target ? depth : 0, n = x[0].length;
      if (this.level === null) {
        this.level = target; this.depth = targetDepth; this.targetDepth = targetDepth;
      }
      if (this.targetDepth !== targetDepth) {               // a dial move during a ramp starts a fresh, smooth rate
        this.targetDepth = targetDepth;
        if (this.ramping) this.depthRate = (targetDepth - this.depth) / (SR * 0.01);
      }
      if (this.level !== target && !this.ramping) {
        this.ramping = true;
        this.depthRate = (targetDepth - this.depth) / (SR * 0.01);
      }
      if (!this.ramping) { this.level = target; this.depth = targetDepth; }
      if (!this.ramping && this.level === 0 && target === 0) {   // steady bypass: dry, but keep time/history moving
        this.phase += n / SR;
        this.line.skip(x);
        return x;
      }
      let levels = null, depths = null;
      if (this.ramping) {
        levels = F(n); depths = F(n);
        let level = this.level, amount = this.depth;
        const levelStep = 1 / (SR * 0.01), depthStep = Math.abs(this.depthRate);
        for (let i = 0; i < n; i++) {
          level += Math.max(-levelStep, Math.min(levelStep, target - level));
          amount += Math.max(-depthStep, Math.min(depthStep, targetDepth - amount));
          levels[i] = level; depths[i] = amount;
        }
        this.level = level; this.depth = amount;
        if (level === target && amount === targetDepth) { this.ramping = false; this.depthRate = 0; }
      }
      const p0 = this.phase, d = F(n);
      for (let i = 0; i < n; i++) {
        const t = p0 + i / SR, amount = depths ? depths[i] : targetDepth;
        d[i] = ((6 + amount * Math.sin(TAU * this.wowRate * t) + amount * 0.015 * Math.sin(TAU * 7.3 * t)) * SR) / 1000;
      }
      this.phase = p0 + (n - 1) / SR + 1 / SR;
      const wet = this.line.run(x, (i) => d[i]);
      if (!levels) return wet;
      const out = stereo(n);
      for (let i = 0; i < n; i++) {
        const m = levels[i];
        for (let c = 0; c < 2; c++) out[c][i] = x[c][i] * (1 - m) + wet[c][i] * m;
      }
      return out;
    }
  }

  class Chorus {
    constructor() { this.line = new ModDelay(0.04); this.phase = 0.0; this.level = null; this.ramping = false; }
    run(x, mix) {
      const target = Math.max(0, mix), n = x[0].length;
      if (this.level === null) { this.level = target; this.ramping = false; }
      const edge = (this.level <= 0.001) !== (target <= 0.001);
      if (edge) this.ramping = true;
      else if (!this.ramping) this.level = target;
      else if (this.level === target) this.ramping = false;
      const crossing = this.ramping;
      if (!crossing) this.level = target;
      if (!crossing && this.level <= 0.001 && target <= 0.001) {
        this.phase += n / SR;
        this.line.skip(x);
        return x;
      }
      const p0 = this.phase;
      this.phase = p0 + (n - 1) / SR + 1 / SR;
      const wet = this.line.run(x, (i, c) => ((12 + 1.5 * Math.sin(TAU * 0.5 * (p0 + i / SR) + (c ? 1.7 : 0))) * SR) / 1000);
      const out = stereo(n);
      if (!crossing) {
        for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) out[c][i] = x[c][i] * (1 - target * 0.5) + wet[c][i] * target * 0.7;
        return out;
      }
      const step = 1 / (SR * 0.01);
      for (let i = 0; i < n; i++) {
        this.level += Math.max(-step, Math.min(step, target - this.level));
        if (this.level === target) this.ramping = false;
        const m = this.level;
        for (let c = 0; c < 2; c++) out[c][i] = x[c][i] * (1 - m * 0.5) + wet[c][i] * m * 0.7;
      }
      return out;
    }
  }

  /* Convolution with a generated room: decaying noise, darker as it fades, different on each side. */
  class Reverb {
    // 2.5 s: past it the tail is 68 dB down, and a bar plus the tail then always fits one 2^18 FFT (2.8 s needed
    // twice that at slow tempos)
    constructor(rng, seconds = 2.5, decay = 2.2) {
      const n = int(seconds * SR);
      const ir = stereo(n);
      for (let i = 0; i < n; i++) {
        const env = Math.exp((-i / SR) * (6.9 / decay));
        ir[0][i] = rng.normal() * env; ir[1][i] = rng.normal() * env;
      }
      const dark = butter(1, 2500, "low");
      for (let c = 0; c < 2; c++) {
        const dk = sosfilt(dark, ir[c]);
        let ss = 0;
        for (let i = 0; i < n; i++) {
          const k = Math.exp((-i / SR) * 3);
          ir[c][i] = i < int(0.012 * SR) ? 0 : ir[c][i] * k + dk[i] * (1 - k);
          ss += ir[c][i] * ir[c][i];
        }
        const g = 0.5 / Math.sqrt(ss);
        for (let i = 0; i < n; i++) ir[c][i] *= g;
      }
      this.ir = ir;
      this.tail = stereo(n - 1);
      this.spectra = new Map();
    }
    spectrum(m) {                                     // both channels' responses, transformed once per size
      let s = this.spectra.get(m);
      if (!s) {
        const re = F(m), im = F(m);
        re.set(this.ir[0]); im.set(this.ir[1]);
        fft(re, im, false);
        const hl = [F(m), F(m)], hr = [F(m), F(m)];
        for (let k = 0; k < m; k++) {
          const j = (m - k) & (m - 1);
          hl[0][k] = (re[k] + re[j]) / 2; hl[1][k] = (im[k] - im[j]) / 2;
          hr[0][k] = (im[k] + im[j]) / 2; hr[1][k] = (re[j] - re[k]) / 2;
        }
        s = { hl, hr };
        this.spectra.set(m, s);
      }
      return s;
    }
    run(x) {
      const n = x[0].length, N = this.ir[0].length, total = n + N - 1, m = pow2(total);
      const { hl, hr } = this.spectrum(m);
      const re = F(m), im = F(m);
      re.set(x[0]); im.set(x[1]);
      fft(re, im, false);
      const yr = F(m), yi = F(m);
      for (let k = 0; k < m; k++) {
        const j = (m - k) & (m - 1);
        const lr = (re[k] + re[j]) / 2, li = (im[k] - im[j]) / 2;          // the left channel's spectrum
        const rr = (im[k] + im[j]) / 2, ri = (re[j] - re[k]) / 2;          // the right's
        const al = lr * hl[0][k] - li * hl[1][k], bl = lr * hl[1][k] + li * hl[0][k];
        const ar = rr * hr[0][k] - ri * hr[1][k], br = rr * hr[1][k] + ri * hr[0][k];
        yr[k] = al - br; yi[k] = bl + ar;                                  // left + i right
      }
      fft(yr, yi, true);
      const wet = [yr, yi], out = stereo(n), tail = stereo(N - 1);
      for (let c = 0; c < 2; c++) {
        const w = wet[c], old = this.tail[c];
        for (let i = 0; i < N - 1; i++) w[i] += old[i];
        out[c].set(w.subarray(0, n));
        tail[c].set(w.subarray(n, n + N - 1));
      }
      this.tail = tail;
      return out;
    }
  }

  /* Vinyl: hiss and crackle, a little uneven so it never loops. */
  class Dust {
    constructor(rng) { this.rng = rng; this.hissF = new Filter("band", [800, 5000]); this.popF = new Filter("band", [600, 3000]); }
    run(n, amount) {
      if (amount <= 0.001) return stereo(n);
      const rng = this.rng;
      const hiss = this.hissF.run([rng.normals(n), rng.normals(n)]);
      const pops = stereo(n);
      const k = rng.poisson((n / SR) * 5);
      for (let q = 0; q < k; q++) {
        const i = rng.integers(0, n), length = rng.integers(10, 120), g = rng.uniform(0.03, 0.15), side = rng.integers(0, 2);
        for (let j = 0; j < length && i + j < n; j++) pops[side][i + j] += rng.normal() * Math.exp(-j / (length / 4)) * g;
      }
      const pf = this.popF.run(pops);
      for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) hiss[c][i] = (hiss[c][i] * 0.012 + pf[c][i] * 0.25) * amount;
      return hiss;
    }
  }

  const RAIN_LEVEL = 1.07;
  /* Rain, as thousands of drops: a distant wash that swells with the gusts, a patter of small drops (each a tick of
     its own pitch, scattered across the field), a few close plinks a second, and a low drumming on a roof. */
  class Rain {
    constructor(rng) {
      this.rng = rng; this.t = 0.0;
      this.gust = [rng.uniform(0, TAU), rng.uniform(0, TAU)];
      this.wash = new Filter("band", [300, 3800]);
      this.roof = new Filter("band", [90, 380]);
      this.ticks = [new Filter("band", [1000, 2400], 1), new Filter("band", [2000, 4200], 1), new Filter("band", [600, 1400], 1)];
      this.carry = stereo(0);
    }
    run(n, amount) {
      if (amount <= 0.001) return stereo(n);
      const rng = this.rng, t0 = this.t, swell = F(n);
      let mean = 0;
      for (let i = 0; i < n; i++) {
        const t = t0 + i / SR;
        swell[i] = 0.8 + 0.14 * Math.sin(TAU * 0.06 * t + this.gust[0]) + 0.08 * Math.sin(TAU * 0.17 * t + this.gust[1]);
        mean += swell[i];
      }
      mean /= n;
      this.t = t0 + (n - 1) / SR + 1 / SR;
      const wash = this.wash.run([rng.normals(n), rng.normals(n)]);
      const roof = this.roof.run([rng.normals(n), rng.normals(n)]);
      const patter = stereo(n);
      for (const bank of this.ticks) {
        const hits = stereo(n), k = rng.poisson((n / SR) * 180 * mean);
        for (let q = 0; q < k; q++) {
          const at = rng.integers(0, n), side = rng.random();
          const size = Math.min(rng.pareto(2.5), 1.5) * 0.35 + 0.05;
          hits[0][at] += size * Math.sqrt(1 - side);
          hits[1][at] += size * Math.sqrt(side);
        }
        const rung = bank.run(hits);
        for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) patter[c][i] += rung[c][i];
      }
      const extra = int(0.05 * SR), buf = stereo(n + extra);
      for (let c = 0; c < 2; c++) buf[c].set(this.carry[c].subarray(0, Math.min(this.carry[c].length, n + extra)));
      const drops = rng.poisson((n / SR) * 6 * mean);
      for (let q = 0; q < drops; q++) {
        const i = rng.integers(0, n), f0 = rng.uniform(900, 2600), side = rng.random();
        const m = int(rng.uniform(0.012, 0.03) * SR), loud = Math.pow(rng.uniform(0.2, 1.0), 2);
        const last = (m - 1) / SR, gl = Math.sqrt(1 - side), gr = Math.sqrt(side);
        let acc = 0;
        for (let j = 0; j < m; j++) {
          const tt = j / SR;
          acc += f0 * (1 + (0.4 * tt) / last);
          const v = Math.sin((TAU * acc) / SR) * Math.exp(-tt / (m / SR / 4)) * Math.min(tt / 0.0015, 1) * loud;
          buf[0][i + j] += v * gl; buf[1][i + j] += v * gr;
        }
      }
      this.carry = [buf[0].slice(n), buf[1].slice(n)];
      const out = stereo(n), g = RAIN_LEVEL * amount;
      for (let c = 0; c < 2; c++) {
        for (let i = 0; i < n; i++) {
          out[c][i] = (wash[c][i] * swell[i] * 0.05 + roof[c][i] * swell[i] * 0.05 + patter[c][i] * 0.9 + buf[c][i] * 0.035) * g;
        }
      }
      return out;
    }
  }

  /* Wind for the colder seasons: low, breathy noise in gusts, the gusts a little brighter than the lulls. */
  class Wind {
    constructor(rng) {
      this.rng = rng; this.t = 0.0;
      this.phase = [rng.uniform(0, TAU), rng.uniform(0, TAU), rng.uniform(0, TAU)];
      this.low = new Filter("band", [90, 450]);
      this.gust = new Filter("band", [250, 900]);
    }
    run(n, amount) {
      if (amount <= 0.001) return stereo(n);
      const t0 = this.t;
      this.t = t0 + (n - 1) / SR + 1 / SR;
      const noise = [this.rng.normals(n), this.rng.normals(n)];
      const lo = this.low.run(noise), gu = this.gust.run(noise), out = stereo(n), ph = this.phase;
      for (let i = 0; i < n; i++) {
        const t = t0 + i / SR;
        let sw = 0.55 + 0.25 * Math.sin(TAU * 0.071 * t + ph[0]) + 0.2 * Math.sin(TAU * 0.13 * t + ph[1]);
        sw = Math.min(1.0, Math.max(0.1, sw));
        const pan = 0.5 + 0.3 * Math.sin(TAU * 0.043 * t + ph[2]);
        out[0][i] = (lo[0][i] * sw + gu[0][i] * sw * sw * 0.6) * (1.2 - pan) * 0.4 * amount;
        out[1][i] = (lo[1][i] * sw + gu[1][i] * sw * sw * 0.6) * (0.2 + pan) * 0.4 * amount;
      }
      return out;
    }
  }

  /* The sea for summer: a wave every eight or nine seconds over a low, steady rumble. Kept below 2.5 kHz. */
  class Waves {
    constructor(rng) {
      this.rng = rng; this.t = 0.0;
      this.period = rng.uniform(7.5, 9.5);
      this.wash = new Filter("band", [180, 2200]);
      this.rumble = new Filter("low", 160);
    }
    run(n, amount) {
      if (amount <= 0.001) return stereo(n);
      const t0 = this.t;
      this.t = t0 + (n - 1) / SR + 1 / SR;
      const noise = [this.rng.normals(n), this.rng.normals(n)];
      const wa = this.wash.run(noise), ru = this.rumble.run(noise), out = stereo(n), P = this.period;
      for (let i = 0; i < n; i++) {
        const t = t0 + i / SR, cycle = (t / P) % 1.0;
        const rise = cycle < 0.35 ? (cycle / 0.35) ** 2 : Math.exp(-(cycle - 0.35) * 4.5);
        const s = 0.15 * Math.sin((TAU * t) / P);
        out[0][i] = (wa[0][i] * rise * (0.85 + s) + ru[0][i] * 0.5) * 0.25 * amount;
        out[1][i] = (wa[1][i] * rise * (0.85 - s) + ru[1][i] * 0.5) * 0.25 * amount;
      }
      return out;
    }
  }

  /* The last stage: `boost` (dB) driven into a compressor and a soft limiter: louder without clipping. */
  class Master {
    constructor() { this.alpha = Math.exp(-1 / (0.08 * SR)); this.zi = [0]; }
    run(x, boostDb) {
      const n = x[0].length, g = Math.pow(10, boostDb / 20), sq = F(n);
      for (let i = 0; i < n; i++) { const l = x[0][i] * g, r = x[1][i] * g; sq[i] = Math.max(l * l, r * r); }
      const env = lfilter([1 - this.alpha], [1, -this.alpha], sq, this.zi);
      const thresh = Math.pow(10, -16 / 20), makeup = 1 + (Math.min(boostDb, 18) / 18) * 0.4, ceiling = 0.97, out = stereo(n);
      for (let i = 0; i < n; i++) {
        const rms = Math.sqrt(Math.max(env[i], 1e-12));
        const gain = (rms > thresh ? Math.pow(thresh / rms, 1 - 1 / 3) : 1.0) * g * makeup;
        out[0][i] = ceiling * Math.tanh((x[0][i] * gain) / ceiling);
        out[1][i] = ceiling * Math.tanh((x[1][i] * gain) / ceiling);
      }
      return out;
    }
  }

  D.fx = { Filter, ModDelay, Tape, Chorus, Reverb, Dust, Rain, Wind, Waves, Master, RAIN_LEVEL, stereo };
})(globalThis.DUSK = globalThis.DUSK || {});
