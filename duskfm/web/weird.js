/* The band, beyond instruments: sounds built from ideas and processes, rated by the household round by round (all
   "keep it, love it"). Beds that hold the harmony (harmonics weighted by your breaths' spectra, by Mandelbrot escape
   counts, by Rule 110, Pascal's triangle mod 2, Conway's Life, Collatz stopping times; partials on a Farey sequence or
   splitting down the logistic map's road to chaos; air shaped by the Mandelbrot set), a string plucked into the shape
   of a Julia set, a golden-ratio bell, glass rain from the logistic map, a reed made of the Lorenz attractor, and
   sound objects: tuned bubbles, crumpling, a bouncing ball, a heartbeat, clockwork, chopped breath, a chord flying
   past. render(kind, note, dur, vel, opt) -> [left, right]; opt.chord (MIDI notes) for the chordal ones. */
(function (D) {
  "use strict";
  const { SR } = D, TAU = 2 * Math.PI, F = (n) => new Float64Array(n), hz = (m) => D.midiHz(m);
  const scale2 = ([L, R], g) => { let p = 0; for (let i = 0; i < L.length; i++) p = Math.max(p, Math.abs(L[i]), Math.abs(R[i])); const k = g / (p || 1); for (let i = 0; i < L.length; i++) { L[i] *= k; R[i] *= k; } return [L, R]; };
  const envAR = (i, n, hold, att, rel) => Math.min(1, i / SR / att) * (i < hold ? 1 : Math.exp(-(i - hold) / SR / rel));

  /* additive, fast: partials as rotating phasors (no sine per sample); weights [left, right] from amps(t) every 64
     samples, glided; freq(t) optional (pitches that move) */
  function additive(n, freqs, amps, hold, att, rel, freqAt) {
    const P = freqs.length, cr = F(P), ci = F(P), wr = F(P), wi = F(P), al = F(P), ar = F(P), L = F(n), R = F(n);
    for (let p = 0; p < P; p++) { cr[p] = Math.cos(p * 1.7); ci[p] = Math.sin(p * 1.7); }
    let tl = F(P), tr = F(P), fq = freqs;
    for (let i = 0; i < n; i++) {
      if (i % 64 === 0) {
        [tl, tr] = amps(i / SR);
        if (freqAt) fq = freqAt(i / SR);
        for (let p = 0; p < P; p++) { const f = fq[p], w = f > 0 && f < 11000 ? (TAU * f) / SR : 0; wr[p] = Math.cos(w); wi[p] = Math.sin(w); if (!w) { tl[p] = 0; tr[p] = 0; } }
        for (let p = 0; p < P; p++) { const m = Math.hypot(cr[p], ci[p]) || 1; cr[p] /= m; ci[p] /= m; }   // keep the phasors on the circle
      }
      let sl = 0, sr = 0;
      for (let p = 0; p < P; p++) {
        const x = cr[p] * wr[p] - ci[p] * wi[p]; ci[p] = cr[p] * wi[p] + ci[p] * wr[p]; cr[p] = x;
        al[p] += (tl[p] - al[p]) * 0.004; ar[p] += (tr[p] - ar[p]) * 0.004;
        sl += al[p] * ci[p]; sr += ar[p] * ci[p];
      }
      const e = envAR(i, n, hold, att, rel); L[i] = sl * e; R[i] = sr * e;
    }
    return [L, R];
  }
  const harmonics = (chord, maxH, top = 7000) => { const fr = [], who = []; chord.forEach((m, j) => { const f = hz(m); for (let k = 1; k <= maxH && f * k < top; k++) { fr.push(f * k); who.push([j, k]); } }); return [fr, who]; };

  // your breaths' averaged spectrum (the 47 family), as a weight at a frequency and a moment
  let BG = null;
  const BAND = new Map();                           // a frequency's band, found once
  const breathW = (u, fr) => {
    if (!BG) { const G = D.gestures.DATA.breath.families.find((x) => x.count === 47), NB = G.bands[0].length; BG = { G, NB, E: Array.from({ length: NB + 1 }, (_, i) => 80 * Math.pow(12000 / 80, i / NB)) }; }
    const { G, NB, E } = BG; let b = BAND.get(fr);
    if (b === undefined) { b = 0; while (b < NB - 1 && E[b + 1] < fr) b++; BAND.set(fr, b); }
    const x = Math.min(11, Math.max(0, u * 11)), i = Math.floor(x), w = x - i;
    return Math.pow(10, (G.bands[i][b] * (1 - w) + G.bands[Math.min(11, i + 1)][b] * w) / 40);
  };
  let WB = null;                                    // the air bank summed in fours (a quarter of the work), made once
  const whisperBank = () => {
    if (WB) return WB;
    const bank = D.gestures.airBank(), E = D.gestures.EDGES, out = [], centre = [];
    for (let b = 0; b < bank.length; b += 4) {
      const y = new Float32Array(bank.find((x) => x).length); let k = 0;
      for (let q = b; q < Math.min(bank.length, b + 4); q++) if (bank[q]) { const x = bank[q]; for (let i = 0; i < y.length; i++) y[i] += x[i]; k++; }
      if (k) { out.push(y); centre.push(Math.sqrt(E[b] * E[Math.min(bank.length, b + 4)])); }
    }
    return (WB = { bank: out, centre });
  };
  const STOPS = new Map();                          // Collatz stopping times, worked out once each
  const collatzStop = (x0) => { let n = STOPS.get(x0); if (n !== undefined) return n; let x = x0, s = 0; while (x !== 1 && s < 300) { x = x % 2 ? 3 * x + 1 : x / 2; s++; } if (STOPS.size > 50000) STOPS.clear(); STOPS.set(x0, s); return s; };
  const esc = (cr, ci, max = 160) => { let x = 0, y = 0, k = 0; for (; k < max && x * x + y * y < 4; k++) { const t = x * x - y * y + cr; y = 2 * x * y + ci; x = t; } return k; };

  // ---- beds: a chord, a bar or more
  function bed(kind, chord, dur, opt) {
    const n = Math.trunc((dur + 1.2) * SR), hold = Math.trunc(dur * SR), seed = opt.seed ?? 1;
    if (kind === "breathorgan") {
      const [fr, who] = harmonics(chord, 24);
      return additive(n, fr, (t) => { const u = ((t * 0.7) % 1), a = Float64Array.from(fr, (f, p) => breathW(u, f) / Math.sqrt(who[p][1])); return [a, Float64Array.from(a, (v, p) => v * ((who[p][0] + who[p][1]) % 2 ? 1.3 : 0.7))]; }, hold, 0.6, 0.6);
    }
    if (kind === "mandelbrot") {
      const [fr, who] = harmonics(chord, 16), base = [[-0.7436, 0.1318], [-0.16, 1.035], [-1.25, 0.02]][seed % 3];
      return additive(n, fr, (t) => { const ang = (t / Math.max(1, dur)) * 1.2, a = F(fr.length), b = F(fr.length);
        for (let p = 0; p < fr.length; p++) { const k = who[p][1], d = 0.004 * k, e = esc(base[0] + d * Math.cos(ang + who[p][0]), base[1] + d * Math.sin(ang + who[p][0])); a[p] = (e >= 160 ? 0.15 : Math.min(1, e / 60)) / Math.sqrt(k); b[p] = a[p] * (k % 3 === 0 ? 0.4 : 1); if (k % 3 === 1) a[p] *= 0.4; }
        return [a, b]; }, hold, 0.08, 0.5);
    }
    if (kind === "rule110" || kind === "sierpinski" || kind === "life" || kind === "collatz") {
      const H = 24, [fr, who] = harmonics(chord, H); let cells = Array.from({ length: H }, (_, k) => ((seed * 2654435761) >>> k) & 1), last = -1, g = null;
      return additive(n, fr, (t) => {
        const on = F(H + 1), on2 = F(H + 1);
        if (kind === "rule110") { const gen = Math.floor(t * 25); while (last < gen) { last++; cells = cells.map((_, k) => (110 >> (cells[(k + H - 1) % H] * 4 + cells[k] * 2 + cells[(k + 1) % H])) & 1); } for (let k = 1; k <= H; k++) on[k] = on2[k] = cells[k - 1]; }
        if (kind === "sierpinski") { const row = 16 + (seed % 16) + Math.floor(t * 6); for (let k = 1; k <= H; k++) on[k] = on2[k] = ((row & (k - 1)) === k - 1) ? 1 : 0; }
        if (kind === "life") {
          if (!g) { const r = new D.Noise(seed); g = Array.from({ length: 16 }, () => Array.from({ length: H }, () => (r.random() < 0.32 ? 1 : 0))); }
          const gen = Math.floor(t * 12); while (last < gen) { last++; g = g.map((row, y) => row.map((c, x) => { let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dy || dx) s += g[(y + dy + 16) % 16][(x + dx + H) % H]; return s === 3 || (c && s === 2) ? 1 : 0; })); }
          for (let k = 1; k <= H; k++) { let a = 0, b = 0; for (let y = 0; y < 16; y++) (y < 8 ? (a += g[y][k - 1]) : (b += g[y][k - 1])); on[k] = a / 8; on2[k] = b / 8; }
        }
        if (kind === "collatz") { const base = 27 + seed * 13 + Math.floor(t * 20), stop = collatzStop; for (let k = 1; k <= H; k++) { on[k] = Math.pow(stop(base * k) / 120, 2); on2[k] = Math.pow(stop(base + k) / 120, 2); } }
        on[1] = Math.max(on[1], 0.8); on2[1] = Math.max(on2[1], 0.8);
        const a = Float64Array.from(fr, (f, p) => on[who[p][1]] / Math.sqrt(who[p][1])), b = Float64Array.from(fr, (f, p) => on2[who[p][1]] / Math.sqrt(who[p][1]));
        return [a, b];
      }, hold, 0.1, 0.5);
    }
    if (kind === "farey") {
      const fx = []; for (let q = 1; q <= 7; q++) for (let p = 0; p <= q; p++) { const gcd = (a, b) => (b ? gcd(b, a % b) : a); if (gcd(p, q) === 1) fx.push(p / q); }
      const f0 = hz(chord[0]), fr = fx.map((x) => f0 * (1 + x));
      return additive(n, fr, (t) => [Float64Array.from(fx, (x, k) => (0.5 + 0.5 * Math.sin(TAU * (0.2 + 0.07 * k) * t + k)) / Math.sqrt(1 + 6 * Math.abs(x - 0.5))), Float64Array.from(fx, (x, k) => (0.5 + 0.5 * Math.sin(TAU * (0.25 + 0.05 * k) * t + 2 * k)) / Math.sqrt(1 + 6 * Math.abs(x - 0.5)))], hold, 0.4, 0.8);
    }
    if (kind === "bifurcation") {
      const V = 8, f0 = hz(chord[0]), attract = (r) => { let x = 0.5; for (let k = 0; k < 400; k++) x = r * x * (1 - x); const o = []; for (let k = 0; k < V; k++) { x = r * x * (1 - x); o.push(x); } return o; };
      const fq = (t) => { const u = Math.min(1, t / Math.max(0.5, dur)); return attract(2.9 + 0.665 * Math.pow(u, 0.7)).map((x) => f0 * Math.pow(2, (x - 0.65) * 1.4)); };
      return additive(n, fq(0), () => { const a = F(V).fill(1 / V); return [a, Float64Array.from(a, (v, k) => v * (k % 2 ? 1.2 : 0.8))]; }, hold, 0.15, 0.6, fq);
    }
    if (kind === "whisper") {                        // air only: the gestures' air bank (in fours), its bands set by Mandelbrot escape counts, leaning to the chord
      const W = whisperBank(), NG = W.bank.length, L = F(n), R = F(n), lv = F(NG), lr = F(NG), gl = F(NG), gr = F(NG), len = W.bank[0].length;
      const tones = chord.map(hz), near = (c) => { let best = 0.4; for (const f of tones) { const k = c / f, d = Math.abs(k - Math.round(k)); if (Math.round(k) >= 1) best = Math.max(best, 1 + 3 * Math.max(0, 1 - d * 6)); } return best; };
      const off = (seed * 7919) % len, B = 512;
      for (let i0 = 0; i0 < n; i0 += B) {
        const ang = (i0 / n) * 1.5;
        for (let g = 0; g < NG; g++) { const c = W.centre[g], d = 0.006 * (g + 1), e1 = esc(-0.7436 + d * Math.cos(ang), 0.1318 + d * Math.sin(ang), 80), e2 = esc(-0.7436 + d * Math.cos(-ang), 0.1318 + d * Math.sin(-ang), 80); lv[g] = (e1 >= 80 ? 0.1 : e1 / 80) * near(c) / Math.sqrt(c / 150); lr[g] = (e2 >= 80 ? 0.1 : e2 / 80) * near(c) / Math.sqrt(c / 150); }
        for (let i = i0; i < Math.min(n, i0 + B); i++) {
          let sl = 0, sr = 0; const j = (off + i) % len, j2 = (off + i + 9973) % len;
          for (let g = 0; g < NG; g++) { gl[g] += (lv[g] - gl[g]) * 0.002; gr[g] += (lr[g] - gr[g]) * 0.002; sl += W.bank[g][j] * gl[g]; sr += W.bank[g][j2] * gr[g]; }
          const e = envAR(i, n, hold, 0.3, 0.6); L[i] = sl * e; R[i] = sr * e;
        }
      }
      return [L, R];
    }
    return [F(n), F(n)];
  }

  // ---- a string plucked into the shape of a Julia set (half a turn of its outline: one repeat of its shape)
  const JC = [[-0.8, 0.156], [-0.4, 0.6], [0.285, 0.01], [-0.70176, -0.3842], [-0.835, -0.2321], [0.355, 0.355], [-0.54, 0.54], [-0.12, 0.75]];
  const jcache = new Map();
  function juliaRadius([cr, ci]) {
    const key = cr + "," + ci; if (jcache.has(key)) return jcache.get(key);
    const T = 1024, r = new D.Noise(7), rad = F(T).fill(-1), N = 30000, pts = [];
    let zr = 1, zi = 0;
    for (let k = 0; k < N + 200; k++) { const ar = zr - cr, ai = zi - ci, m = Math.sqrt(Math.hypot(ar, ai)), th = Math.atan2(ai, ar) / 2, s = r.random() < 0.5 ? 1 : -1; zr = s * m * Math.cos(th); zi = s * m * Math.sin(th); if (k >= 200) pts.push(zr, zi); }
    let mx = 0, my = 0; for (let k = 0; k < pts.length; k += 2) { mx += pts[k]; my += pts[k + 1]; } mx /= N; my /= N;
    for (let k = 0; k < pts.length; k += 2) { const a = Math.atan2(pts[k + 1] - my, pts[k] - mx), b = Math.floor(((a + Math.PI) / TAU) * T) % T; rad[b] = Math.max(rad[b], Math.hypot(pts[k] - mx, pts[k + 1] - my)); }
    for (let b = 0; b < T; b++) if (rad[b] < 0) { let l = b, h = b; while (rad[(l + T) % T] < 0) l--; while (rad[h % T] < 0) h++; rad[b] = rad[(l + T) % T] + (rad[h % T] - rad[(l + T) % T]) * ((b - l) / (h - l)); }
    let m = 0; for (const v of rad) m += v; m /= T; for (let b = 0; b < T; b++) rad[b] -= m;
    jcache.set(key, rad); return rad;
  }
  function juliaHarp(f, dur, seed) {
    const rad = juliaRadius(JC[seed % JC.length]), period = Math.trunc(SR / f) + 2, burst = F(period);
    for (let i = 0; i < period; i++) burst[i] = rad[Math.floor((i / period) * 512)];
    let m = 0; for (const v of burst) m = Math.max(m, Math.abs(v)); for (let i = 0; i < period; i++) burst[i] /= m || 1;
    const s = D.synth.waveguide(f, dur + 2, D.synth.lowpass(burst, 5000), 3.5, 0.9, 2500), hold = Math.trunc((dur + 0.6) * SR);
    for (let i = 0; i < s.length; i++) s[i] *= Math.min(1, i / 200) * (i < hold ? 1 : Math.exp(-(i - hold) / SR * 5));
    return [s, Float64Array.from(s)];
  }
  // ---- a bell whose overtones are powers of the golden ratio
  const PHI = (1 + Math.sqrt(5)) / 2;
  function goldenBell(f, dur) {
    const n = Math.trunc((dur + 2.5) * SR), fr = [], P = [];
    for (let k = 0; k < 8; k++) { const fk = f * Math.pow(PHI, k); if (fk > 11000) break; fr.push(fk); P.push(k); }
    return additive(n, fr, (t) => [Float64Array.from(P, (k) => Math.pow(0.62, k) * Math.exp(-t * (0.9 + 1.6 * k))), Float64Array.from(P, (k) => Math.pow(0.62, k) * Math.exp(-t * (0.9 + 1.6 * k)) * (k % 2 ? 1.2 : 0.8))], n, 0.002, 1);
  }
  // ---- glass rain: the logistic map at its edge of chaos choosing when pings fall and which chord tone each rings
  function glass(chord, dur, seed) {
    const n = Math.trunc((dur + 1.2) * SR), L = F(n), R = F(n), rr = 3.71 + 0.27 * (seed % 7) / 7, tones = chord.map(hz);
    let x = 0.31 + 0.05 * (seed % 5), t = 0;
    while (t < dur) {
      x = rr * x * (1 - x);
      const note = tones[Math.floor(x * tones.length * 2) % tones.length] * (x > 0.6 ? 4 : x < 0.2 ? 1 : 2), len = 0.05 + 0.3 * x, a = 0.2 + 0.8 * x, pan = x * 2 - 1, i0 = Math.trunc(t * SR), m = Math.trunc(len * 4 * SR);
      const w = (TAU * note) / SR, w2 = (TAU * note * 2.76) / SR;
      for (let i = 0; i < m && i0 + i < n; i++) { const e = a * Math.exp(-i / SR / len) * Math.min(1, i / 44), s = Math.sin(w * i + 0.6 * Math.sin(w2 * i) * Math.exp(-i / SR * 30)); L[i0 + i] += s * e * (1 - pan); R[i0 + i] += s * e * (1 + pan); }
      t += 0.06 + 0.22 * Math.abs(Math.sin(31 * x));
    }
    return [L, R];
  }
  // ---- a reed made of the Lorenz attractor, its orbit sped up to the note (it flips wings, chaotically)
  function reed(f, dur) {
    const n = Math.trunc((dur + 0.5) * SR), L = F(n), R = F(n), hold = Math.trunc(dur * SR), h = (f * 0.66) / SR / 4;
    let x = 1, y = 1, z = 20;
    for (let i = 0; i < n; i++) { for (let s = 0; s < 4; s++) { const dx = 10 * (y - x), dy = x * (28 - z) - y, dz = x * y - (8 / 3) * z; x += h * dx; y += h * dy; z += h * dz; } L[i] = x / 20; R[i] = y / 27; }
    const lp = (a) => D.synth.highpass(D.synth.lowpass(a, Math.min(5000, f * 8)), 40), l = lp(L), r = lp(R);
    for (let i = 0; i < n; i++) { const e = envAR(i, n, hold, 0.04, 0.2); l[i] *= e; r[i] *= e; }
    return [l, r];
  }
  // ---- sound objects
  function bubble(f0, seed) {
    const n = Math.trunc(0.12 * SR), L = F(n), R = F(n), damp = 0.043 * f0 + 0.0014 * Math.pow(f0, 1.5), rise = 0.1 * damp, pan = (((seed * 9301 + 49297) % 233280) / 233280) * 1.6 - 0.8;
    let ph = 0; for (let i = 0; i < n; i++) { const t = i / SR; ph += (f0 * (1 + rise * t)) / SR; const s = Math.sin(TAU * ph) * Math.exp(-damp * t) * Math.min(1, t / 0.0005); L[i] = s * (1 - pan); R[i] = s * (1 + pan); }
    return [L, R];
  }
  function crumple(seed) {
    const r = new D.Noise(seed), len = 0.2, n = Math.trunc((len + 0.05) * SR), L = F(n), R = F(n); let t = 0;
    while (t < len) { const size = Math.min(8, Math.pow(1 - r.random(), -1 / 1.4)) * Math.exp(-t / (len * 0.35)), fc = 1200 + 4500 * r.random(), m = Math.trunc((0.001 + 0.003 * r.random()) * SR), i0 = Math.trunc(t * SR), pan = r.random();
      for (let i = 0; i < m && i0 + i < n; i++) { const s = r.normal() * size * Math.exp(-i / (m / 3)) * Math.sin((TAU * fc * i) / SR); L[i0 + i] += s * (1 - pan); R[i0 + i] += s * pan; } t += Math.pow(r.random(), 2) * 0.004 + 0.0004; }
    return [D.synth.bandpass(L, 700, 7000), D.synth.bandpass(R, 700, 7000)];
  }
  function bounce(seed) {
    const r = new D.Noise(seed), n = Math.trunc(1.6 * SR), L = F(n), R = F(n), e = 0.76 + 0.06 * r.random(); let t = 0, gap = 0.3, a = 1;
    while (gap > 0.008 && t < 1.5) { const i0 = Math.trunc(t * SR), m = Math.trunc(0.05 * SR), pan = 0.3 * Math.sin(t * 9);
      for (let i = 0; i < m && i0 + i < n; i++) { const tt = i / SR, s = a * (Math.sin(TAU * 820 * tt) * Math.exp(-tt * 90) + 0.6 * Math.sin(TAU * 2310 * tt) * Math.exp(-tt * 160) + 0.3 * r.normal() * Math.exp(-tt * 900)); L[i0 + i] += s * (1 - pan); R[i0 + i] += s * (1 + pan); }
      t += gap; gap *= e; a *= Math.sqrt(e); }
    return [L, R];
  }
  function heart() {
    const n = Math.trunc(0.45 * SR), L = F(n);
    for (const [at, f, g] of [[0, 55, 1], [0.16, 70, 0.6]]) { const i0 = Math.trunc(at * SR); for (let i = 0; i < Math.trunc(0.2 * SR) && i0 + i < n; i++) { const t = i / SR; L[i0 + i] += g * Math.sin(TAU * f * t * (1 + 0.6 * Math.exp(-t * 40))) * Math.exp(-t * 18) * Math.min(1, t / 0.004); } }
    return [L, Float64Array.from(L)];
  }
  function clockwork(beat, seed) {                   // one bar of three meshing gears (3, 4, 5 teeth a beat)
    const r = new D.Noise(seed), n = Math.trunc((4 * beat + 0.2) * SR), L = F(n), R = F(n);
    [[3, 2900, -0.6], [4, 4100, 0.6], [5, 1700, 0]].forEach(([teeth, f, pan]) => {
      for (let k = 0; k < 4 * teeth; k++) { const t = Math.max(0, (k * beat) / teeth + 0.002 * r.normal()), i0 = Math.trunc(t * SR), m = Math.trunc(0.03 * SR), a = (k % teeth === 0 ? 1 : 0.55) * (0.8 + 0.4 * r.random());
        for (let i = 0; i < m && i0 + i < n; i++) { const tt = i / SR, s = a * (Math.sin(TAU * f * tt) * Math.exp(-tt * 300) + 0.4 * Math.sin(TAU * f * 1.48 * tt) * Math.exp(-tt * 420) + 0.2 * r.normal() * Math.exp(-tt * 2000)); L[i0 + i] += s * (1 - pan); R[i0 + i] += s * (1 + pan); } }
    });
    return [L, R];
  }
  const CHOPS = new Map();                           // four short breaths a song, made once each
  const chop = (key, m) => {
    const k = key + ":" + m; if (CHOPS.has(k)) return CHOPS.get(k);
    if (CHOPS.size > 32) CHOPS.delete(CHOPS.keys().next().value);
    const y = D.gestures.make("breath", key, { dur: m / SR, dark: 2 }); CHOPS.set(k, y); return y;
  };
  const SEQ = [1, 0.3, 0.6, 0.3, 1, 0.3, 0.8, 0.5, 1, 0.3, 0.6, 0.3, 1, 0.6, 0.8, 0.4];
  function breathSeq(chord, beat, seed) {            // one bar: your breaths chopped into 16ths, each rung on a chord tone
    const step = beat / 4, n = Math.trunc((4 * beat + 0.4) * SR), L = F(n), R = F(n), tones = chord.map(hz);
    for (let s = 0; s < 16; s++) {
      const f = tones[(s * 3) % tones.length] * 2, i0 = Math.trunc(s * step * SR), m = Math.trunc(step * SR * 1.6), seg = chop(seed * 4 + (s % 4), m);
      const rr = Math.exp((-Math.PI * 60) / SR), y = D.lfilter([1 - rr], [1, -2 * rr * Math.cos((TAU * f) / SR), rr * rr], seg), pan = Math.sin(s * 0.9) * 0.6, a = SEQ[s];
      for (let i = 0; i < m && i0 + i < n; i++) { const g = a * Math.min(1, i / (0.004 * SR)) * Math.exp(-i / SR / (step * 0.45)), v = (y[i] * 6 + seg[i] * 0.4) * g; L[i0 + i] += v * (1 - pan); R[i0 + i] += v * (1 + pan); }
    }
    return [L, R];
  }
  function doppler(chord) {                          // a chord flying past your head
    const dur = 3, n = Math.trunc(dur * SR), L = F(n), R = F(n), c = 343, v = 18, ph = F(chord.length), tones = chord.map(hz); let zl = 0, zr = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR - dur / 2, x = v * t, d = Math.hypot(x, 2.5), k = c / (c + (v * x) / d), pan = Math.sin(Math.atan2(x, 2.5));
      let s = 0; tones.forEach((f, j) => { ph[j] += (f * k) / SR; s += Math.sin(TAU * ph[j]) + 0.3 * Math.sin(TAU * 2 * ph[j] + j); });
      const g = 1 / (0.5 + d * 0.4), al = Math.exp(-(TAU * Math.max(800, 9000 / (1 + d * 0.3))) / SR);
      zl = (1 - al) * s * g * (1 - pan) + al * zl; zr = (1 - al) * s * g * (1 + pan) + al * zr; L[i] = zl; R[i] = zr;
    }
    return [L, R];
  }

  // peaks, set by ear against the band (none of them the loudest thing)
  const LEVEL = { breathorgan: 0.16, mandelbrot: 0.13, rule110: 0.12, sierpinski: 0.12, life: 0.09, collatz: 0.075, farey: 0.11, bifurcation: 0.1, whisper: 0.12,
    harp: 0.16, bell: 0.16, glass: 0.11, reed: 0.2, bubble: 0.1, crumple: 0.2, bounce: 0.22, heart: 0.3, clockwork: 0.1, breathseq: 0.16, doppler: 0.16 };
  const BEDS = ["breathorgan", "mandelbrot", "rule110", "sierpinski", "life", "collatz", "farey", "bifurcation", "whisper"];
  function render(kind, note, dur, vel, opt = {}) {
    const seed = opt.seed ?? 1, chord = opt.chord || [note];
    let out;
    if (BEDS.includes(kind)) out = bed(kind, chord, dur, opt);
    else if (kind === "harp") out = juliaHarp(hz(note), dur, seed);
    else if (kind === "bell") out = goldenBell(hz(note), dur);
    else if (kind === "glass") out = glass(chord, dur, seed);
    else if (kind === "reed") out = reed(hz(note), dur);
    else if (kind === "bubble") out = bubble(hz(note), seed);
    else if (kind === "crumple") out = crumple(seed);
    else if (kind === "bounce") out = bounce(seed);
    else if (kind === "heart") out = heart();
    else if (kind === "clockwork") out = clockwork(opt.beat || 0.7, seed);
    else if (kind === "breathseq") out = breathSeq(chord, opt.beat || 0.7, seed);
    else if (kind === "doppler") out = doppler(chord);
    else return [F(1), F(1)];
    return scale2(out, vel * LEVEL[kind]);
  }
  D.weird = { render, BEDS, LEVEL, KINDS: Object.keys(LEVEL), warm: () => whisperBank() };
})(globalThis.DUSK = globalThis.DUSK || {});
