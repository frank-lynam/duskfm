/* duskfm core: the random numbers and the signal processing everything else stands on.

   PyRandom is Python's random.Random, bit for bit (the Mersenne Twister and the same methods on top of it), so a
   seed plans the same music it always did. Noise is a fast seeded generator for the sound itself. The rest is the
   little DSP the instruments and effects need: Butterworth filters as second-order sections (designed the way
   scipy designs them), filtering with state carried between blocks, a radix-2 FFT and convolution by it. */
(function (D) {
  "use strict";
  const SR = 44100;
  D.SR = SR;

  // ---------------------------------------------------------------- Python's random.Random
  class PyRandom {
    constructor(seed) {
      this.mt = new Uint32Array(624);
      this.mti = 625;
      this.gaussNext = null;
      this.seed(seed);
    }
    initGenrand(s) {
      const mt = this.mt;
      mt[0] = s >>> 0;
      for (let i = 1; i < 624; i++) {
        const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
        mt[i] = (Math.imul(1812433253, p) + i) >>> 0;
      }
      this.mti = 624;
    }
    seed(n) {                                   // an integer, as Python seeds with one: its 32-bit words, low first
      n = Math.abs(Math.trunc(n));
      const key = [];
      if (n === 0) key.push(0);
      while (n > 0) { key.push(n % 4294967296 >>> 0); n = Math.floor(n / 4294967296); }
      this.initGenrand(19650218);
      const mt = this.mt, len = key.length;
      let i = 1, j = 0;
      for (let k = Math.max(624, len); k; k--) {
        const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
        mt[i] = ((mt[i] ^ Math.imul(p, 1664525)) + key[j] + j) >>> 0;
        i++; j++;
        if (i >= 624) { mt[0] = mt[623]; i = 1; }
        if (j >= len) j = 0;
      }
      for (let k = 623; k; k--) {
        const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
        mt[i] = ((mt[i] ^ Math.imul(p, 1566083941)) - i) >>> 0;
        i++;
        if (i >= 624) { mt[0] = mt[623]; i = 1; }
      }
      mt[0] = 0x80000000;
      this.gaussNext = null;
    }
    u32() {
      const mt = this.mt;
      if (this.mti >= 624) {
        let kk = 0, y;
        for (; kk < 624 - 397; kk++) {
          y = (mt[kk] & 0x80000000) | (mt[kk + 1] & 0x7fffffff);
          mt[kk] = mt[kk + 397] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
        }
        for (; kk < 623; kk++) {
          y = (mt[kk] & 0x80000000) | (mt[kk + 1] & 0x7fffffff);
          mt[kk] = mt[kk + (397 - 624)] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
        }
        y = (mt[623] & 0x80000000) | (mt[0] & 0x7fffffff);
        mt[623] = mt[396] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
        this.mti = 0;
      }
      let y = mt[this.mti++];
      y ^= y >>> 11;
      y ^= (y << 7) & 0x9d2c5680;
      y ^= (y << 15) & 0xefc60000;
      y ^= y >>> 18;
      return y >>> 0;
    }
    random() {
      const a = this.u32() >>> 5, b = this.u32() >>> 6;
      return (a * 67108864 + b) / 9007199254740992;
    }
    getrandbits(k) { return k === 0 ? 0 : this.u32() >>> (32 - k); }
    randbelow(n) {
      const k = 32 - Math.clz32(n);
      let r = this.getrandbits(k);
      while (r >= n) r = this.getrandbits(k);
      return r;
    }
    randrange(a, b) { return b === undefined ? this.randbelow(a) : a + this.randbelow(b - a); }
    randint(a, b) { return this.randrange(a, b + 1); }
    choice(seq) { return seq[this.randbelow(seq.length)]; }
    choices(pop, weights) {
      const cum = [];
      let s = 0;
      for (const w of weights) { s += w; cum.push(s); }
      const x = this.random() * (cum[cum.length - 1] + 0.0);
      let lo = 0, hi = pop.length - 1;                // bisect_right(cum, x, 0, n - 1)
      while (lo < hi) { const mid = (lo + hi) >> 1; if (x < cum[mid]) hi = mid; else lo = mid + 1; }
      return pop[lo];
    }
    uniform(a, b) { return a + (b - a) * this.random(); }
    gauss(mu, sigma) {
      let z = this.gaussNext;
      this.gaussNext = null;
      if (z === null) {
        const x2pi = this.random() * 2 * Math.PI, g2rad = Math.sqrt(-2.0 * Math.log(1.0 - this.random()));
        z = Math.cos(x2pi) * g2rad;
        this.gaussNext = Math.sin(x2pi) * g2rad;
      }
      return mu + z * sigma;
    }
    sample(pop, k) {                                  // small populations: Python's pool method
      const n = pop.length, pool = pop.slice(), out = [];
      for (let i = 0; i < k; i++) {
        const j = this.randbelow(n - i);
        out.push(pool[j]);
        pool[j] = pool[n - i - 1];
      }
      return out;
    }
  }
  D.PyRandom = PyRandom;

  D.freshSeed = function () {                         // what Python's SystemRandom().randrange(2 ** 31) is for
    const c = globalThis.crypto;
    if (c && c.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0] >>> 1;
    return Math.floor(Math.random() * 2147483648);
  };

  // Python's round(): halves go to the even neighbour, judged on the number's exact value
  D.pyRound = function (x, nd) {
    if (!nd) {
      const f = Math.floor(x), d = x - f;
      if (d === 0.5) return f % 2 === 0 ? f : f + 1;
      return Math.round(x);
    }
    const m = Math.pow(10, nd);
    // an exact tie (72.25 to one place) is a binary fraction over 2^(nd+1): only then is x * 10^nd exactly k + 0.5
    const exactTie = Number.isInteger(x * Math.pow(2, nd + 1)) && Math.abs(x) < 1e12 && (x * m) % 1 === 0.5;
    if (exactTie) {
      const f = Math.floor(x * m);
      return (f % 2 === 0 ? f : f + 1) / m;
    }
    return Number(x.toFixed(nd));
  };
  D.mod = (a, n) => ((a % n) + n) % n;

  // ---------------------------------------------------------------- noise for the sound: seeded, fast
  class Noise {
    constructor(seed) {
      let s = (Number(seed) >>> 0) ^ 0x9e3779b9;
      const next = () => {                             // splitmix32 to fill the state
        s = (s + 0x9e3779b9) >>> 0;
        let z = s;
        z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
        z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
        return (z ^ (z >>> 16)) >>> 0;
      };
      this.a = next(); this.b = next(); this.c = next(); this.d = next() || 1;
      this.spare = null;
    }
    u32() {                                           // sfc32
      let { a, b, c, d } = this;
      const t = (((a + b) >>> 0) + d) >>> 0;
      this.d = (d + 1) >>> 0;
      this.a = b ^ (b >>> 9);
      this.b = (c + (c << 3)) >>> 0;
      c = (c << 21) | (c >>> 11);
      this.c = (c + t) >>> 0;
      return t;
    }
    random() { return ((this.u32() >>> 5) * 67108864 + (this.u32() >>> 6)) / 9007199254740992; }
    uniform(a, b) { return a + (b - a) * this.random(); }
    integers(lo, hi) { return lo + Math.floor(this.random() * (hi - lo)); }   // hi excluded
    normal() {
      if (this.spare !== null) { const s = this.spare; this.spare = null; return s; }
      let u, v, q;
      do { u = this.random() * 2 - 1; v = this.random() * 2 - 1; q = u * u + v * v; } while (q >= 1 || q === 0);
      const m = Math.sqrt(-2 * Math.log(q) / q);
      this.spare = v * m;
      return u * m;
    }
    normals(n) { const out = new Float64Array(n); for (let i = 0; i < n; i++) out[i] = this.normal(); return out; }
    poisson(lam) {
      if (lam <= 0) return 0;
      if (lam > 40) return Math.max(0, Math.round(lam + Math.sqrt(lam) * this.normal()));
      const L = Math.exp(-lam);
      let k = 0, p = 1;
      do { k++; p *= this.random(); } while (p > L);
      return k - 1;
    }
    pareto(a) { return Math.pow(1 - this.random(), -1 / a) - 1; }      // numpy's (the Lomax distribution)
  }
  D.Noise = Noise;

  // ---------------------------------------------------------------- Butterworth filters, as scipy designs them
  const cx = (re, im = 0) => ({ re, im });
  const cadd = (a, b) => cx(a.re + b.re, a.im + b.im);
  const csub = (a, b) => cx(a.re - b.re, a.im - b.im);
  const cmul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
  const cdiv = (a, b) => { const d = b.re * b.re + b.im * b.im; return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d); };
  const cscale = (a, k) => cx(a.re * k, a.im * k);
  const csqrt = (a) => {
    const r = Math.hypot(a.re, a.im);
    let re = Math.sqrt((r + a.re) / 2), im = Math.sqrt(Math.max(0, (r - a.re) / 2));
    if (a.im < 0) im = -im;
    return cx(re, im);
  };
  const cprod = (list) => list.reduce((p, z) => cmul(p, z), cx(1));

  /* butter(order, cutoff, kind, fs): kind "low" | "high" | "band" (cutoff [lo, hi]). Returns second-order sections,
     each [b0, b1, b2, 1, a1, a2], like scipy.signal.butter(..., output="sos"). */
  const designCache = new Map();
  function butter(order, cutoff, kind, fs = SR) {
    const key = order + kind + cutoff + "@" + fs;
    const hit = designCache.get(key);
    if (hit) return hit;
    const fsd = 2.0;                                   // designed on normalized frequency, as scipy does
    const Wn = (Array.isArray(cutoff) ? cutoff : [cutoff]).map((f) => (2 * f) / fs);
    let p = [];
    for (let m = -order + 1; m < order; m += 2) {     // the analog prototype's poles
      const ang = (Math.PI * m) / (2 * order);
      p.push(cx(-Math.cos(ang), -Math.sin(ang)));
    }
    let z = [], k = 1;
    const warped = Wn.map((w) => 2 * fsd * Math.tan((Math.PI * w) / fsd));
    const degree = p.length - z.length;
    if (kind === "low") {
      z = z.map((q) => cscale(q, warped[0]));
      p = p.map((q) => cscale(q, warped[0]));
      k = k * Math.pow(warped[0], degree);
    } else if (kind === "high") {
      const num = cprod(z.map((q) => cscale(q, -1))), den = cprod(p.map((q) => cscale(q, -1)));
      k = k * cdiv(num, den).re;
      z = z.map((q) => cdiv(cx(warped[0]), q));
      p = p.map((q) => cdiv(cx(warped[0]), q));
      for (let i = 0; i < degree; i++) z.push(cx(0));
    } else {
      const bw = warped[1] - warped[0], wo = Math.sqrt(warped[0] * warped[1]);
      const split = (list) => {
        const out1 = [], out2 = [];
        for (const q of list) {
          const s = cscale(q, bw / 2), r = csqrt(csub(cmul(s, s), cx(wo * wo)));
          out1.push(cadd(s, r)); out2.push(csub(s, r));
        }
        return out1.concat(out2);
      };
      z = split(z);
      p = split(p);
      for (let i = 0; i < degree; i++) z.push(cx(0));
      k = k * Math.pow(bw, degree);
    }
    // bilinear transform
    const fs2 = 2 * fsd;
    const zd = z.map((q) => cdiv(cadd(cx(fs2), q), csub(cx(fs2), q)));
    const pd = p.map((q) => cdiv(cadd(cx(fs2), q), csub(cx(fs2), q)));
    while (zd.length < pd.length) zd.push(cx(-1));
    k = k * cdiv(cprod(z.map((q) => csub(cx(fs2), q))), cprod(p.map((q) => csub(cx(fs2), q)))).re;
    // pair into sections: conjugate poles together, real poles together; zeros (all real here) in pairs
    const used = new Array(pd.length).fill(false), pairs = [];
    for (let i = 0; i < pd.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      if (Math.abs(pd[i].im) > 1e-12) {
        let best = -1, bd = Infinity;
        for (let j = 0; j < pd.length; j++) {
          if (used[j]) continue;
          const d = Math.abs(pd[j].re - pd[i].re) + Math.abs(pd[j].im + pd[i].im);
          if (d < bd) { bd = d; best = j; }
        }
        used[best] = true;
        pairs.push([pd[i], pd[best]]);
      } else {
        let best = -1;
        for (let j = 0; j < pd.length; j++) if (!used[j] && Math.abs(pd[j].im) <= 1e-12) { best = j; break; }
        if (best >= 0) { used[best] = true; pairs.push([pd[i], pd[best]]); } else pairs.push([pd[i]]);
      }
    }
    const zr = zd.map((q) => q.re).sort((a, b) => a - b);
    const sos = pairs.map((pp, s) => {
      const a = pp.length === 2 ? [1, -(pp[0].re + pp[1].re), cmul(pp[0], pp[1]).re] : [1, -pp[0].re, 0];
      const z1 = zr[2 * s], z2 = pp.length === 2 ? zr[2 * s + 1] : undefined;
      const b = z2 === undefined ? [1, -z1, 0] : [1, -(z1 + z2), z1 * z2];
      return [b[0], b[1], b[2], a[0], a[1], a[2]];
    });
    for (let i = 0; i < 3; i++) sos[0][i] *= k;
    designCache.set(key, sos);
    return sos;
  }
  D.butter = butter;

  /* sosfilt: filter x through the sections; zi (one [z0, z1] per section) carries state between calls and is
     updated in place when given. */
  function sosfilt(sos, x, zi) {
    let y = Float64Array.from(x);
    for (let s = 0; s < sos.length; s++) {
      const [b0, b1, b2, , a1, a2] = sos[s];
      let z0 = zi ? zi[s][0] : 0, z1 = zi ? zi[s][1] : 0;
      for (let i = 0; i < y.length; i++) {
        const xi = y[i], yi = b0 * xi + z0;
        z0 = b1 * xi - a1 * yi + z1;
        z1 = b2 * xi - a2 * yi;
        y[i] = yi;
      }
      if (zi) { zi[s][0] = z0; zi[s][1] = z1; }
    }
    return y;
  }
  D.sosfilt = sosfilt;
  D.sosState = (sos) => sos.map(() => [0, 0]);

  /* lfilter(b, a, x, zi): direct form II transposed, a[0] normalised; zi (length max(len a, len b) - 1) updated */
  function lfilter(b, a, x, zi) {
    const n = Math.max(a.length, b.length);
    const bb = new Float64Array(n), aa = new Float64Array(n);
    for (let i = 0; i < b.length; i++) bb[i] = b[i] / a[0];
    for (let i = 0; i < a.length; i++) aa[i] = a[i] / a[0];
    const y = new Float64Array(x.length);
    if (n <= 3) {                                    // one- and two-pole filters, unrolled: most of what's filtered
      const b0 = bb[0], b1 = n > 1 ? bb[1] : 0, b2 = n > 2 ? bb[2] : 0, a1 = n > 1 ? aa[1] : 0, a2 = n > 2 ? aa[2] : 0;
      let z0 = zi && n > 1 ? zi[0] || 0 : 0, z1 = zi && n > 2 ? zi[1] || 0 : 0;
      for (let i = 0; i < x.length; i++) {
        const xi = x[i], yi = b0 * xi + z0;
        z0 = b1 * xi - a1 * yi + z1;
        z1 = b2 * xi - a2 * yi;
        y[i] = yi;
      }
      if (zi && n > 1) { zi[0] = z0; if (n > 2) zi[1] = z1; }
      return y;
    }
    const z = new Float64Array(n);
    if (zi) for (let i = 0; i < n - 1; i++) z[i] = zi[i] || 0;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i], yi = bb[0] * xi + z[0];
      for (let k = 1; k < n; k++) z[k - 1] = bb[k] * xi + z[k] - aa[k] * yi;
      y[i] = yi;
    }
    if (zi) for (let i = 0; i < n - 1; i++) zi[i] = z[i];
    return y;
  }
  D.lfilter = lfilter;

  // ---------------------------------------------------------------- FFT
  const twiddles = new Map();
  function fft(re, im, inverse) {                   // in place, length a power of two
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    let tw = twiddles.get(n);
    if (!tw) {
      tw = { c: new Float64Array(n / 2), s: new Float64Array(n / 2) };
      for (let i = 0; i < n / 2; i++) { tw.c[i] = Math.cos((2 * Math.PI * i) / n); tw.s[i] = Math.sin((2 * Math.PI * i) / n); }
      twiddles.set(n, tw);
    }
    const sgn = inverse ? 1 : -1;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const wr = tw.c[t], wi = sgn * tw.s[t];
          const i = start + k, j = i + half;
          const xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr;
          re[j] = re[i] - xr; im[j] = im[i] - xi;
          re[i] += xr; im[i] += xi;
        }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
  D.fft = fft;
  const pow2 = (n) => { let m = 1; while (m < n) m <<= 1; return m; };
  D.pow2 = pow2;

  function fftconvolve(a, b) {                       // full convolution, length a + b - 1
    const n = a.length + b.length - 1, m = pow2(n);
    const re = new Float64Array(m), im = new Float64Array(m);
    re.set(a); im.set(b);                            // both real: one transform, then separated
    fft(re, im, false);
    const pr = new Float64Array(m), pi = new Float64Array(m);
    for (let k = 0; k < m; k++) {
      const j = (m - k) & (m - 1);
      const ar = (re[k] + re[j]) / 2, ai = (im[k] - im[j]) / 2;      // A = (Z[k] + conj Z[-k]) / 2
      const br = (im[k] + im[j]) / 2, bi = (re[j] - re[k]) / 2;      // B = (Z[k] - conj Z[-k]) / 2i
      pr[k] = ar * br - ai * bi; pi[k] = ar * bi + ai * br;
    }
    fft(pr, pi, true);
    return pr.slice(0, n);
  }
  D.fftconvolve = fftconvolve;

  // ---------------------------------------------------------------- small array helpers
  D.interp = function (x, xp, fp, left, right) {    // numpy.interp, xp increasing
    const out = new Float64Array(x.length);
    const L = left === undefined ? fp[0] : left, R = right === undefined ? fp[fp.length - 1] : right;
    let j = 0;
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      if (v < xp[0]) { out[i] = L; continue; }
      if (v > xp[xp.length - 1]) { out[i] = R; continue; }
      if (v < xp[j]) j = 0;
      while (j < xp.length - 2 && v > xp[j + 1]) j++;
      const x0 = xp[j], x1 = xp[j + 1];
      out[i] = x1 === x0 ? fp[j + 1] : fp[j] + ((fp[j + 1] - fp[j]) * (v - x0)) / (x1 - x0);
      if (v === xp[xp.length - 1]) out[i] = fp[fp.length - 1];
    }
    return out;
  };
  D.cumsum = (x) => { const y = new Float64Array(x.length); let s = 0; for (let i = 0; i < x.length; i++) y[i] = s += x[i]; return y; };
  D.clip = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
})(globalThis.DUSK = globalThis.DUSK || {});
