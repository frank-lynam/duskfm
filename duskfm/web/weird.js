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
      // (the chop can come back a sample short of m: dur m / SR, truncated again in make; past its end was NaN, and a
      // NaN in the effects silenced the station for good)
      for (let i = 0; i < seg.length && i0 + i < n; i++) { const g = a * Math.min(1, i / (0.004 * SR)) * Math.exp(-i / SR / (step * 0.45)), v = (y[i] * 6 + seg[i] * 0.4) * g; L[i0 + i] += v * (1 - pan); R[i0 + i] += v * (1 + pan); }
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
  // ---- retro-futuristic: the synthwave end's instruments, each an 80s machine or a sci-fi sound built on maths
  const env = (i, hold, a, r) => Math.min(1, i / (a * SR)) * (i < hold ? 1 : Math.exp(-(i - hold) / (r * SR)));
  const mono2 = (x) => [x, Float64Array.from(x)];
  // Bessel keys: two-operator FM (the 1983 electric piano); its overtones at f +- k*fm, each J_k of the bend's depth,
  // so its brightness follows a Bessel curve as the bend decays; a 14:1 pair is the tine's ping; a swaying copy (chorus)
  function besselKeys(f, dur) {
    const n = Math.trunc((dur + 0.9) * SR), hold = Math.trunc(dur * SR), y = F(n), w = (TAU * f) / SR, w14 = 14 * w;
    for (let i = 0; i < n; i++) {
      const t = i / SR, I = 1.6 * Math.exp(-t * 2.2) + 0.3, I2 = 2.5 * Math.exp(-t * 18), ph = w * i;
      y[i] = (Math.sin(ph + I * Math.sin(ph)) * Math.exp(-t * 1.1) + (I2 > 0.01 ? 0.35 * Math.sin(ph + I2 * Math.sin(w14 * i)) * Math.exp(-t * 6) : 0)) * env(i, hold, 0.002, 0.25);
    }
    const x = D.synth.lowpass(y, 6000), L = F(n), Rr = F(n);
    for (let i = 0; i < n; i++) { const k = i - Math.trunc((0.006 + 0.002 * Math.sin((TAU * 0.6 * i) / SR)) * SR), d = k >= 0 ? x[k] : 0; L[i] = x[i] + 0.5 * d; Rr[i] = 1.3 * x[i] - 0.3 * d; }
    return [L, Rr];
  }
  // Chebyshev chords: a cosine through T_n (T_n(cos x) = cos(n x): each adds exactly harmonic n), the recipe
  // morphing from soft (odd harmonics) to brassy (all) through the note
  function chebyshev(f, dur) {
    const n = Math.trunc((dur + 0.3) * SR), hold = Math.trunc(dur * SR), y = F(n), w = (TAU * f) / SR, T = F(8);
    for (let i = 0; i < n; i++) {
      const u = Math.min(1, i / SR / Math.max(0.2, dur)), x = Math.cos(w * i);
      T[0] = 1; T[1] = x; for (let k = 2; k <= 7; k++) T[k] = 2 * x * T[k - 1] - T[k - 2];
      y[i] = (T[1] + 0.5 * u * T[2] + 0.4 * T[3] + 0.35 * u * T[4] + 0.25 * T[5] + 0.2 * u * T[6] + 0.15 * u * T[7]) * env(i, hold, 0.004, 0.1);
    }
    return mono2(D.synth.lowpass(y, 6000));
  }
  // the Euclid arp's pluck: a square whose pulse narrows as it rings
  function euclidPluck(f, vel) {
    const n = Math.trunc(0.45 * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / SR; ph = (ph + f / SR) % 1; y[i] = (ph < 0.5 - 0.3 * Math.exp(-t * 20) ? 1 : -1) * Math.exp(-t * 9) * Math.min(1, t / 0.002); }
    return mono2(D.synth.lowpass(y, 3000 + 4000 * vel));
  }
  // Bjorklund: k hits spread as evenly as possible over n steps (a Euclidean rhythm), starting on a hit
  const euclid = (k, n) => { const o = []; let b = 0; for (let i = 0; i < n; i++) { b += k; o.push(b >= n ? 1 : 0); if (b >= n) b -= n; } const r = o.indexOf(1); return o.slice(r).concat(o.slice(0, r)); };
  // phase distortion (the 1984 Casio trick): a cosine on a warped clock sharpens into a resonant peak, no filter
  function phaseLead(f, dur) {
    const n = Math.trunc((dur + 0.3) * SR), hold = Math.trunc(dur * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, res = 1 + 7 * Math.exp(-t * 3.5) + 1.5 * Math.sin(TAU * 0.5 * t) ** 2; ph = (ph + f / SR) % 1;
      y[i] = (1 - ph) * (2 * Math.cos(TAU * ph * res) - 1) * env(i, hold, 0.005, 0.1);   // the window: a sawtooth per cycle
    }
    return mono2(D.synth.highpass(D.synth.lowpass(y, 7000), 60));
  }
  // the Lissajous lead: two saws a fifth apart, one leaning to each ear (a Lissajous figure in stereo), gliding in
  function lissajous(f, dur, from) {
    const n = Math.trunc((dur + 0.3) * SR), hold = Math.trunc(dur * SR), L = F(n), Rr = F(n); let a = 0, b = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, fr = f + ((from || f) - f) * Math.exp(-t * 18); a = (a + fr / SR) % 1; b = (b + (fr * 1.4983) / SR) % 1;
      const e = env(i, hold, 0.01, 0.15); L[i] = ((2 * a - 1) + 0.4 * (2 * b - 1)) * e; Rr[i] = (0.7 * (2 * b - 1) + 0.5 * (2 * a - 1)) * e;
    }
    return [D.synth.lowpass(L, 3500), D.synth.lowpass(Rr, 3500)];
  }
  // the theremin: a pure tone that swoops in from the last note and sways
  function theremin(f, dur, from) {
    const n = Math.trunc((dur + 0.3) * SR), hold = Math.trunc(dur * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, fr = (f + ((from || f) - f) * Math.exp(-t * 9)) * (1 + 0.009 * Math.sin(TAU * 5.5 * t) * Math.min(1, t / 0.4)); ph += (TAU * fr) / SR;
      y[i] = (Math.sin(ph) + 0.12 * Math.sin(2 * ph) + 0.05 * Math.sin(3 * ph)) * env(i, hold, 0.05, 0.2);
    }
    return mono2(y);
  }
  // the wavefolder bass: a sine folded back on itself, sin(k sin x) (a Bessel series), harmonics blooming as k falls
  function folder(f, dur) {
    const n = Math.trunc((dur + 0.15) * SR), hold = Math.trunc(dur * SR), y = F(n), w = (TAU * f) / SR;
    for (let i = 0; i < n; i++) { const t = i / SR, k = 1 + 3.5 * Math.exp(-t * 9), ph = w * i; y[i] = (Math.sin(k * Math.sin(ph)) * 0.7 + 0.5 * Math.sin(ph)) * env(i, hold, 0.003, 0.04); }
    return mono2(D.synth.lowpass(y, 2500));
  }
  // the computer thinking: two sines multiplied (ring modulation: their sum and difference), a short bleep
  function computer(f, x) {
    const n = Math.trunc(0.12 * SR), L = F(n), Rr = F(n), g = f * (1.5 + x), p = Math.sin(x * 7) * 0.7;
    for (let i = 0; i < n; i++) { const t = i / SR, v = Math.sin(TAU * f * t) * Math.sin(TAU * g * t) * Math.exp(-t * 35) * Math.min(1, t / 0.001); L[i] = v * (1 - p); Rr[i] = v * (1 + p); }
    return [L, Rr];
  }
  // chirp toms (the 1981 electronic kit): a sine whose pitch falls exponentially, with a click
  function chirpTom(f, seed) {
    const r = new D.Noise(seed), n = Math.trunc(0.6 * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / SR; ph += (TAU * f * (1 + 1.2 * Math.exp(-t * 14))) / SR; y[i] = Math.sin(ph) * Math.exp(-t * 6) + r.normal() * Math.exp(-t * 120) * 0.3; }
    return mono2(y);
  }
  // the Shepard riser (Shepard and Risset): octaves gliding up forever under a bell curve, climbing, never arriving
  function shepard(dur) {
    const n = Math.trunc(dur * SR), y = F(n), K = 8, ph = F(K);
    for (let i = 0; i < n; i++) {
      const t = i / SR, u = t / dur; let s = 0;
      for (let k = 0; k < K; k++) { const pos = (k + u) % K, a = Math.exp(-((pos - K / 2) ** 2) / 3.5); ph[k] += (TAU * 40 * Math.pow(2, pos)) / SR; s += a * Math.sin(ph[k]); }
      y[i] = s * Math.min(1, t / 0.5) * Math.min(1, (n - i) / (0.05 * SR));
    }
    return mono2(y);
  }
  // the vocoder: the modulator split into log-spaced bands, each band's loudness followed and laid onto the same
  // band of the carrier (a supersaw chord), with a little of the modulator's own air on top
  function carrier(chord, n, seed) {
    const r = new D.Noise(seed), y = F(n);
    for (const m of chord) for (const c of [-6, 0, 6]) { const f = hz(m) * Math.pow(2, c / 1200); let ph = r.random(); for (let i = 0; i < n; i++) { ph = (ph + f / SR) % 1; y[i] += 2 * ph - 1; } }
    return y;
  }
  function vocode(mod, car, bands = 22, smooth = 60, air = 0.6) {
    const n = Math.min(mod.length, car.length), out = F(n), a = Math.exp(-1 / (SR / smooth));
    let mpk = 0; for (let i = 0; i < n; i++) mpk = Math.max(mpk, Math.abs(mod[i]));
    for (let b = 0; b < bands; b++) {
      const f1 = 90 * Math.pow(8000 / 90, b / bands), f2 = 90 * Math.pow(8000 / 90, (b + 1) / bands);
      const m = D.synth.bandpass(mod.subarray(0, n), f1, f2), c = D.synth.bandpass(car.subarray(0, n), f1, f2); let e = 0;
      for (let i = 0; i < n; i++) { e = Math.max(Math.abs(m[i]), e * a); out[i] += (c[i] * e) / (mpk || 1) * 6; }
    }
    const hiss = D.synth.highpass(mod.subarray(0, n), 5000);
    for (let i = 0; i < n; i++) out[i] += hiss[i] * air;
    return out;
  }
  // a breath, gasp or moan through the vocoder, onto a chord (an octave up, where a voice sits)
  function vocoded(kind, note, dur, opt) {
    const m = D.gestures.render(kind, note, dur, 1, opt), chord = (opt.vocode || [note]).map((x) => x + 12);
    return mono2(vocode(m, carrier(chord, m.length, opt.seed ?? 1)));
  }
  // the machine breathing: a bar of short breaths in 8ths (from the breath sequencer's chops), vocoded onto the chord
  function vocoBreath(chord, beat, seed) {
    const step = beat / 2, n = Math.trunc((4 * beat + 0.4) * SR), mod = F(n);
    for (let s = 0; s < 8; s++) {
      const seg = chop(seed * 4 + (s % 4), Math.trunc(step * 0.9 * SR)), i0 = Math.trunc(s * step * SR), a = s % 2 ? 0.6 : 1;
      for (let i = 0; i < seg.length && i0 + i < n; i++) mod[i0 + i] += seg[i] * a * Math.min(1, i / (0.004 * SR)) * Math.exp(-i / SR / (step * 0.5));
    }
    return mono2(vocode(mod, carrier(chord.map((x) => x + 12), n, seed), 14, 60, 0.4));
  }
  // a choir of breaths: one long breath over the bar, low and slow (16 bands, followed gently)
  function breathChoir(chord, dur, seed) {
    const m = D.gestures.render("breath", chord[0], dur + 0.4, 1, { seed });
    return mono2(vocode(m, carrier(chord, m.length, seed), 16, 25, 0.3));
  }

  // ---- chiptune: the 8-bit console's voices (pulse waves of a few duty cycles, a 4-bit triangle, shift-register noise)
  const pulse = (ph, duty) => ((ph % 1) < duty ? 1 : -1);
  // the lead: a 25% pulse, narrowing to 12.5% as it rings, stepped in volume like the hardware's 4-bit envelope
  // (a song picks its lead's voice: "half", a 50% square, hollow; "thin", 12.5% all through, with the delayed
  // vibrato the composers wrote in by hand, a step of pitch at a time)
  function chipLead(f, dur, voice) {
    const n = Math.trunc((dur + 0.1) * SR), hold = Math.trunc(dur * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, vib = voice === "thin" && t > 0.15 ? Math.pow(2, (Math.round(Math.sin(TAU * 6 * t) * 2) * 0.2) / 12) : 1; ph += (f * vib) / SR;
      const vol = Math.round(15 * env(i, hold, 0.002, 0.05) * (0.8 + 0.2 * Math.exp(-t * 3))) / 15;
      y[i] = pulse(ph, voice === "half" ? 0.5 : voice === "thin" ? 0.125 : t < 0.08 ? 0.25 : 0.125) * vol;
    }
    return mono2(y);
  }
  // chords the way the chip played them, one voice: a 32nd-note arpeggio round the chord's notes (fakes the polyphony)
  function chipArp(chord, dur, beat) {
    const n = Math.trunc((dur + 0.05) * SR), y = F(n), step = Math.max(0.03, beat / 8), tones = chord.map(hz); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, f = tones[Math.floor(t / step) % tones.length]; ph += f / SR;
      y[i] = pulse(ph, 0.5) * Math.round(15 * Math.min(1, t / 0.003) * Math.min(1, (n - i) / (0.02 * SR)) * (0.75 + 0.25 * Math.exp(-t * 2))) / 15;
    }
    return mono2(y);
  }
  // the triangle: 32 steps up and down, 4 bits (its steps are the sound)
  function chipTri(f, dur) {
    const n = Math.trunc((dur + 0.02) * SR), hold = Math.trunc(dur * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) { ph = (ph + f / SR) % 1; const s4 = Math.floor(ph * 32), v = s4 < 16 ? s4 : 31 - s4; y[i] = (v / 7.5 - 1) * (i < hold ? 1 : Math.max(0, 1 - (i - hold) / (0.02 * SR))); }
    return mono2(y);
  }
  // shift-register noise: a 15-bit register, its two low bits XORed back in at the top each clock (bit 6 for the
  // short, metallic mode), clocked at a rate that sets its colour
  function lfsrNoise(n, rate, short, seed) {
    const y = F(n); let reg = (seed * 2654435761) & 0x7fff || 1, acc = 0, out = 1;
    for (let i = 0; i < n; i++) {
      acc += rate / SR;
      while (acc >= 1) { acc -= 1; const fb = (reg ^ (reg >> (short ? 6 : 1))) & 1; reg = (reg >> 1) | (fb << 14); out = reg & 1 ? 1 : -1; }
      y[i] = out;
    }
    return y;
  }
  function chipNoise(kind, seed) {             // "snare": the long mode, low; "hat": the short mode, high and brief
    const hat = kind === "hat", n = Math.trunc((hat ? 0.06 : 0.18) * SR), y = lfsrNoise(n, hat ? 40000 : 9000, hat, seed);
    for (let i = 0; i < n; i++) y[i] *= Math.round(15 * Math.exp(-i / SR * (hat ? 60 : 18))) / 15;
    return mono2(y);
  }
  // the wave channel: 32 steps of 4 bits, a shape the song chooses (a soft saw, a hollow, a bell-ish one), for its
  // counter-lines and, in some songs, the bass
  const WAVES = { saw: (x) => 1 - 2 * x, hollow: (x) => (x < 0.25 || (x >= 0.5 && x < 0.75) ? 1 : -1) * 0.8,
    bell: (x) => Math.sin(TAU * x) * 0.7 + Math.sin(TAU * 3 * x) * 0.3, organ: (x) => Math.sin(TAU * x) * 0.6 + Math.sin(TAU * 2 * x) * 0.4 };
  function chipWave(f, dur, shape) {
    const w = WAVES[shape] || WAVES.saw, table = Array.from({ length: 32 }, (_, k) => Math.round((w(k / 32) + 1) * 7.5) / 7.5 - 1);
    const n = Math.trunc((dur + 0.03) * SR), hold = Math.trunc(dur * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) { ph = (ph + f / SR) % 1; y[i] = table[Math.floor(ph * 32)] * (i < hold ? 1 : Math.max(0, 1 - (i - hold) / (0.03 * SR))) * (i < 0.003 * SR ? i / (0.003 * SR) : 1); }
    return mono2(y);
  }
  // a pluck: a 12.5% pulse that decays in volume steps, fast (the arpeggios and the bleeps)
  function chipBell(f) {
    const n = Math.trunc(0.22 * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) { ph += f / SR; y[i] = pulse(ph, 0.125) * Math.round(15 * Math.exp(-i / SR * 16)) / 15; }
    return mono2(y);
  }
  // the sweep unit: a pulse whose pitch slides up (a riser) or down (a fall, a zap)
  function chipSweep(f, dur, up) {
    const n = Math.trunc(dur * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / n, g = up ? Math.pow(2, 2 * t) : Math.pow(2, -3 * t); ph += (f * g) / SR; y[i] = pulse(ph, 0.25) * Math.round(15 * (up ? 0.4 + 0.6 * t : 1 - t)) / 15; }
    return mono2(y);
  }
  // a tom from the triangle: a short drop from its note
  function chipTom(f) {
    const n = Math.trunc(0.14 * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / SR; ph = (ph + f * (1 + Math.exp(-t * 25)) / SR) % 1; const s4 = Math.floor(ph * 32), v = s4 < 16 ? s4 : 31 - s4; y[i] = (v / 7.5 - 1) * Math.round(15 * Math.exp(-t * 18)) / 15; }
    return mono2(y);
  }
  function chipKick() {                          // the triangle, dropping fast: the console's kick
    const n = Math.trunc(0.16 * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / SR; ph = (ph + 180 * Math.exp(-t * 30) / SR + 45 / SR) % 1; const s4 = Math.floor(ph * 32), v = s4 < 16 ? s4 : 31 - s4; y[i] = (v / 7.5 - 1) * Math.round(15 * Math.exp(-t * 14)) / 15; }
    return mono2(y);
  }

  // ---- dubstep: the wobble (a resonant filter swept by an LFO locked to the tempo, its rate changing beat by beat),
  // the growl (FM through a vowel filter morphing o to ee: "yoy"), and the sub
  function svf() { let low = 0, band = 0; return (x, fc, q) => { const f1 = 2 * Math.sin(Math.PI * Math.min(fc, SR / 7) / SR); const high = x - low - q * band; band += f1 * high; low += f1 * band; return [low, band]; }; }
  // rates: cycles of the LFO per beat, one for each of the bar's four beats (1 quarters, 2 8ths, 3 triplets, 4 16ths, 6 16th triplets)
  // heavy: three detuned saws a side and a square an octave down, through a resonant filter, folded and clipped; the
  // sub under it stays pure and in the middle
  function wobble(f, dur, beat, rates) {
    const n = Math.trunc((dur + 0.05) * SR), L = F(n), R = F(n), fl = svf(), fr = svf(), ph = new Float64Array(7); let lfo = 0;
    const det = [1, 1.006, 0.994, 1.011, 0.989, 1.003, 0.997];
    for (let i = 0; i < n; i++) {
      const t = i / SR, k = Math.min(3, Math.floor(t / beat)); lfo += (rates[k] / beat) / SR;
      for (let j = 0; j < 7; j++) ph[j] = (ph[j] + (f * det[j]) / SR) % 1;
      const sq = ((f * 0.5 * t) % 1) < 0.5 ? 1 : -1, l = 0.5 - 0.5 * Math.cos(TAU * lfo);
      const left = (2 * ph[0] - 1) + (2 * ph[1] - 1) + (2 * ph[3] - 1) + 0.9 * sq, right = (2 * ph[0] - 1) + (2 * ph[2] - 1) + (2 * ph[4] - 1) + 0.9 * sq;
      const fc = 70 + 4200 * l ** 1.5, q = 0.22;
      const [lo] = fl(left, fc, q), [ro] = fr(right, fc, q);
      const fold = (x) => Math.tanh(Math.sin(x * 2.2) * 1.4 + x * 0.9);              // folded, then clipped: the teeth
      const sub = Math.sin(TAU * f * 0.5 * t) * 0.85, e = Math.min(1, i / (0.003 * SR)) * Math.min(1, (n - i) / (0.01 * SR));
      L[i] = (fold(lo * 1.2) * 0.85 + sub) * e; R[i] = (fold(ro * 1.2) * 0.85 + sub) * e;
    }
    return [L, R];
  }
  function growl(f, dur, beat, rates) {
    const n = Math.trunc((dur + 0.05) * SR), L = F(n), R = F(n), f1 = svf(), f2 = svf(), f3 = svf(); let ph = 0, lfo = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, k = Math.min(3, Math.floor(t / beat)); lfo += (rates[k] / beat) / SR;
      const l = 0.5 - 0.5 * Math.cos(TAU * lfo); ph += (TAU * f) / SR;
      const x = Math.sin(ph + (2 + 7 * l) * Math.sin(ph * 0.5 + 1.5 * Math.sin(ph * 2))) + 0.6 * Math.sin(ph * 0.5);   // FM, deeper: its sidebands Bessel's again
      const [, b1] = f1(x, 500 - 200 * l, 0.2), [, b2] = f2(x, 900 + 1400 * l, 0.2), [, b3] = f3(x, 2500 + 800 * l, 0.3);   // o (500, 900) to ee (300, 2300), and a snarl
      const v = Math.tanh((b1 + 0.9 * b2 + 0.4 * b3) * 3.4), sub = 0.75 * Math.sin(ph * 0.5);
      const e = Math.min(1, i / (0.003 * SR)) * Math.min(1, (n - i) / (0.01 * SR)), w = 0.25 * Math.tanh(b3 * 3);
      L[i] = (v + w + sub) * e; R[i] = (v - w + sub) * e;
    }
    return [L, R];
  }
  // the drop's drums: a boom (a sine falling 150 to 42 Hz, clipped, long) and a fat snare (a body at 190 Hz, noise, a
  // clap), and the impact when the drop lands (a boom, longer, and a noise falling away)
  function dubKick(seed) {
    const n = Math.trunc(0.7 * SR), y = F(n), r = new D.Noise(seed); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR; ph += (TAU * (42 + 108 * Math.exp(-t * 28))) / SR;
      y[i] = Math.tanh(Math.sin(ph) * 2.4 * Math.exp(-t * 4.2)) + (r.random() * 2 - 1) * Math.exp(-t * 300) * 0.5;
    }
    return mono2(y);
  }
  function dubSnare(seed) {
    const n = Math.trunc(0.45 * SR), L = F(n), R = F(n), r = new D.Noise(seed); let ph = 0, lp = 0, lpR = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR; ph += (TAU * (190 + 60 * Math.exp(-t * 40))) / SR;
      const body = Math.sin(ph) * Math.exp(-t * 18), clap = [0, 0.011, 0.022].reduce((a, d) => a + (t >= d ? Math.exp(-(t - d) * 90) : 0), 0);
      const nL = r.random() * 2 - 1, nR = r.random() * 2 - 1; lp += 0.55 * (nL - lp); lpR += 0.55 * (nR - lpR);
      const tail = Math.exp(-t * 9);
      L[i] = Math.tanh(body * 1.6 + lp * (tail * 0.9 + clap * 0.6) * 1.4); R[i] = Math.tanh(body * 1.6 + lpR * (tail * 0.9 + clap * 0.6) * 1.4);
    }
    return [L, R];
  }
  function impact(seed) {
    const n = Math.trunc(2.6 * SR), L = F(n), R = F(n), r = new D.Noise(seed); let ph = 0, a = 0, b = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR; ph += (TAU * (32 + 90 * Math.exp(-t * 12))) / SR;
      const boom = Math.tanh(Math.sin(ph) * 3 * Math.exp(-t * 1.6));
      const k = 0.5 * Math.exp(-t * 2.5) + 0.02; a += k * (r.random() * 2 - 1 - a); b += k * (r.random() * 2 - 1 - b);   // the noise darkens as it falls
      const nz = Math.exp(-t * 1.8) * 0.9;
      L[i] = boom + a * nz; R[i] = boom + b * nz;
    }
    return [L, R];
  }
  function dubSub(f, dur) {
    const n = Math.trunc((dur + 0.1) * SR), hold = Math.trunc(dur * SR), y = F(n);
    for (let i = 0; i < n; i++) y[i] = Math.sin((TAU * f * i) / SR) * env(i, hold, 0.01, 0.08);
    return mono2(y);
  }

  // ---- more of the drop, so songs differ: the reese (three saws a hair apart, phasing, darkly filtered at half the
  // wobble's rate: it rolls rather than wubs), the talker (a buzz through two vowel formants, opening from "oo" to a
  // new vowel each LFO cycle: "wow, wah, wee"), the screech (FM, high, bending down into a ring), the laser (a sine
  // falling three octaves)
  function reese(f, dur, beat, rates) {
    const n = Math.trunc((dur + 0.05) * SR), L = F(n), R = F(n), fl = svf(), fr = svf(); let a = 0, b = 0, c = 0, lfo = 0, sp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, k = Math.min(3, Math.floor(t / beat)); lfo += (rates[k] / beat / 2) / SR;
      a = (a + (f * 1.009) / SR) % 1; b = (b + (f * 0.991) / SR) % 1; c = (c + (f * 1.0025) / SR) % 1; sp += (TAU * f * 0.5) / SR;
      const l = 0.5 - 0.5 * Math.cos(TAU * lfo), fc = 160 + 1500 * l * l;
      const [lo] = fl((2 * a - 1) + 0.7 * (2 * c - 1), fc, 0.32), [ro] = fr((2 * b - 1) + 0.7 * (2 * c - 1), fc, 0.32);
      const sub = Math.sin(sp) * 0.8, e = Math.min(1, i / (0.004 * SR)) * Math.min(1, (n - i) / (0.01 * SR));
      L[i] = (Math.tanh(lo * 2.2) * 0.8 + sub) * e; R[i] = (Math.tanh(ro * 2.2) * 0.8 + sub) * e;
    }
    return [L, R];
  }
  const VOWELS = { oo: [325, 700], oh: [450, 800], ah: [800, 1150], eh: [530, 1850], ee: [300, 2300] }, OPEN = ["ah", "ee", "oh", "eh", "ah", "ee"];
  function talker(f, dur, beat, rates, seed) {
    const n = Math.trunc((dur + 0.05) * SR), L = F(n), R = F(n), a1 = svf(), a2 = svf(), b1 = svf(), b2 = svf(); let p1 = 0, p2 = 0, lfo = 0, sp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, k = Math.min(3, Math.floor(t / beat)); lfo += (rates[k] / beat) / SR;
      const v = VOWELS[OPEN[(Math.floor(lfo) + seed) % OPEN.length]], m = Math.sin(Math.PI * (lfo % 1)) ** 2, oo = VOWELS.oo;
      const F1 = oo[0] + (v[0] - oo[0]) * m, F2 = oo[1] + (v[1] - oo[1]) * m;
      p1 = (p1 + (f * 1.004) / SR) % 1; p2 = (p2 + (f * 0.996) / SR) % 1; sp += (TAU * f * 0.5) / SR;
      const xl = 2 * p1 - 1 + (p2 < 0.5 ? 0.5 : -0.5), xr = 2 * p2 - 1 + (p1 < 0.5 ? 0.5 : -0.5);
      const [, l1] = a1(xl, F1, 0.14), [, l2] = a2(xl, F2, 0.14), [, r1] = b1(xr, F1 * 1.02, 0.14), [, r2] = b2(xr, F2 * 0.98, 0.14);
      const sub = 0.75 * Math.sin(sp), e = Math.min(1, i / (0.003 * SR)) * Math.min(1, (n - i) / (0.01 * SR));
      L[i] = (Math.tanh((l1 + 0.8 * l2) * 2.6) + sub) * e; R[i] = (Math.tanh((r1 + 0.8 * r2) * 2.6) + sub) * e;
    }
    return [L, R];
  }
  function screech(f, dur) {
    const n = Math.trunc((dur + 0.12) * SR), hold = Math.trunc(dur * SR), y = F(n), bp = svf(); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, fr = f * (1 + 0.5 * Math.exp(-t * 14)); ph += (TAU * fr) / SR;
      const x = Math.sin(ph + (2.5 + 1.5 * Math.sin(TAU * 7 * t)) * Math.sin(ph * 1.5)) * Math.sin(ph * 0.707 + 0.3);
      const [, b] = bp(x, 2400, 0.5); y[i] = Math.tanh((b * 1.5 + x * 0.4) * 2) * env(i, hold, 0.004, 0.06);
    }
    return mono2(y);
  }
  function laser(f, seed) {
    const n = Math.trunc(0.4 * SR), L = F(n), R = F(n), side = seed % 2 ? 1 : -1; let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / SR, fr = f * (1 + 7 * Math.exp(-t * 12)); ph += (TAU * fr) / SR; const v = Math.sin(ph + 1.2 * Math.sin(ph * 2)) * Math.exp(-t * 7) * Math.min(1, t / 0.002), p = side * (1 - 2 * t / 0.4); L[i] = v * (1 - 0.7 * p); R[i] = v * (1 + 0.7 * p); }
    return [L, R];
  }

  // ---- vaporwave's mall and darkwave's cold room: the choir (the 80s machine's "aah": saws through three vowel
  // formants, slow in), the string machine (saws an octave apart through the ensemble: three delays swayed by a slow
  // and a fast LFO, 120 degrees apart), the pan flute (a near-sine, breath round the note, a chiff, late vibrato),
  // the fretless (a sine that "mwah"s: its harmonics swell after the attack, sliding in from the last note), and the
  // pick bass (a bright plucked saw, high in the mix, chorused wide: the post-punk bass)
  function choir(f, dur) {
    const n = Math.trunc((dur + 0.8) * SR), hold = Math.trunc(dur * SR), L = F(n), R = F(n), dets = [0.994, 1, 1.006], ph = F(6);
    const FC = [730, 1090, 2440, 730 * 1.01, 1090 * 1.01, 2440 * 1.01], Q = [0.09, 0.1, 0.12, 0.09, 0.1, 0.12], G = [1, 1, 0.5, 1, 1, 0.5];
    const K = FC.map((fc) => 2 * Math.sin((Math.PI * fc) / SR)), lo = F(6), bd = F(6);
    for (let i = 0; i < n; i++) {
      const t = i / SR, vib = 1 + 0.004 * Math.sin(TAU * 5.2 * t) * Math.min(1, t / 0.8); let xl = 0, xr = 0;
      for (let j = 0; j < 3; j++) { ph[j] = (ph[j] + (f * dets[j] * vib) / SR) % 1; ph[j + 3] = (ph[j + 3] + (f * dets[2 - j] * 1.0015 * vib) / SR) % 1; xl += 2 * ph[j] - 1; xr += 2 * ph[j + 3] - 1; }
      let l = 0, r = 0;
      for (let k = 0; k < 6; k++) { const x = k < 3 ? xl : xr, hi = x - lo[k] - Q[k] * bd[k]; bd[k] += K[k] * hi; lo[k] += K[k] * bd[k]; if (k < 3) l += bd[k] * G[k]; else r += bd[k] * G[k]; }
      const e = env(i, hold, 0.45, 0.5); L[i] = l * e; R[i] = r * e;
    }
    return [L, R];
  }
  function strings(f, dur) {
    const n = Math.trunc((dur + 0.6) * SR), hold = Math.trunc(dur * SR), x = F(n); let a = 0, b = 0;
    for (let i = 0; i < n; i++) { a = (a + f / SR) % 1; b = (b + (f * 2.003) / SR) % 1; x[i] = ((2 * a - 1) + 0.6 * (2 * b - 1)) * env(i, hold, 0.18, 0.4); }
    const y = D.synth.lowpass(x, 3200), L = F(n), R = F(n), dl = F(3);
    for (let i = 0; i < n; i++) {
      const t = i / SR; let l = 0, r = 0;
      if (i % 8 === 0) for (let k = 0; k < 3; k++) dl[k] = (0.008 + 0.0025 * Math.sin(TAU * 0.6 * t + (k * TAU) / 3) + 0.0004 * Math.sin(TAU * 6 * t + (k * TAU) / 3)) * SR;   // (the sway is slow: every 8 samples is plenty)
      for (let k = 0; k < 3; k++) {
        const j = i - dl[k], j0 = Math.floor(j), fr = j - j0;
        const v = j0 >= 0 && j0 + 1 < n ? y[j0] * (1 - fr) + y[j0 + 1] * fr : 0;
        if (k === 0) l += v; else if (k === 1) r += v; else { l += 0.5 * v; r += 0.5 * v; }
      }
      L[i] = l; R[i] = r;
    }
    return [L, R];
  }
  function panflute(f, dur, from, seed) {
    const n = Math.trunc((dur + 0.3) * SR), hold = Math.trunc(dur * SR), y = F(n), r = new D.Noise(seed), bp = svf(), ch = svf(); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, fr = (f + ((from || f) - f) * Math.exp(-t * 25)) * (1 + 0.007 * Math.sin(TAU * 5 * t) * Math.min(1, Math.max(0, t - 0.25) / 0.4)); ph += (TAU * fr) / SR;
      const nz = r.random() * 2 - 1, [, breath] = bp(nz, fr, 0.25), [, chiff] = ch(nz, fr * 3, 0.6);
      y[i] = (Math.sin(ph) + 0.1 * Math.sin(2 * ph) + 0.35 * breath + 0.8 * chiff * Math.exp(-t * 40)) * env(i, hold, 0.06, 0.18);
    }
    return mono2(y);
  }
  function fretless(f, dur, from) {
    const n = Math.trunc((dur + 0.15) * SR), hold = Math.trunc(dur * SR), y = F(n); let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, fr = f + ((from || f) - f) * Math.exp(-t * 18), mwah = Math.min(1, t / 0.07) * Math.exp(-t * 3.5); ph += (TAU * fr) / SR;
      y[i] = Math.tanh(Math.sin(ph) + (0.15 + 0.5 * mwah) * Math.sin(2 * ph) + 0.3 * mwah * Math.sin(3 * ph) + 0.1 * mwah * Math.sin(4 * ph)) * env(i, hold, 0.008, 0.06);
    }
    return mono2(y);
  }
  function pickbass(f, dur, seed) {
    const n = Math.trunc((dur + 0.15) * SR), hold = Math.trunc(dur * SR), x = F(n), r = new D.Noise(seed), lp = svf(); let a = 0, b = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR; a = (a + f / SR) % 1; b = (b + (f * 1.004) / SR) % 1;
      const [lo] = lp((2 * a - 1) + 0.5 * (2 * b - 1) + (r.random() * 2 - 1) * Math.exp(-t * 400), 700 + 3800 * Math.exp(-t * 7), 0.5);
      x[i] = Math.tanh(lo * 1.6) * env(i, hold, 0.002, 0.05);
    }
    const L = F(n), R = F(n);
    for (let i = 0; i < n; i++) { const d = Math.trunc((0.007 + 0.003 * Math.sin((TAU * 0.8 * i) / SR)) * SR), w = i >= d ? x[i - d] : 0; L[i] = x[i] + 0.6 * w; R[i] = x[i] - 0.6 * w; }
    return [L, R];
  }

  const LEVEL = { breathorgan: 0.16, mandelbrot: 0.13, rule110: 0.12, sierpinski: 0.12, life: 0.09, collatz: 0.075, farey: 0.11, bifurcation: 0.1, whisper: 0.12,
    harp: 0.16, bell: 0.16, glass: 0.11, reed: 0.2, bubble: 0.1, crumple: 0.2, bounce: 0.22, heart: 0.3, clockwork: 0.1, breathseq: 0.16, doppler: 0.16,
    besselkeys: 0.14, chebyshev: 0.1, euclidpluck: 0.2, phaselead: 0.18, lissajous: 0.17, theremin: 0.16, folder: 0.5, computer: 0.12,
    chirptom: 0.32, shepard: 0.12, vocobreath: 0.17, breathchoir: 0.13, vocoded: 0.2,
    chiplead: 0.16, chiparp: 0.12, chitri: 0.42, chipwave: 0.2, chiwbass: 0.3, chipbell: 0.12, chipsweep: 0.1, chiptom: 0.35, chinoise: 0.22, chihat: 0.1, chikick: 0.5, wobble: 0.5, growl: 0.45, dubsub: 0.6, dubkick: 0.62, dubsnare: 0.42, impact: 0.55,
    reese: 0.5, talker: 0.45, screech: 0.15, laser: 0.13, choir: 0.12, strings: 0.11, panflute: 0.17, fretless: 0.45, pickbass: 0.36 };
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
    else if (kind === "besselkeys") out = besselKeys(hz(note), dur);
    else if (kind === "chebyshev") out = chebyshev(hz(note), dur);
    else if (kind === "euclidpluck") out = euclidPluck(hz(note), vel);
    else if (kind === "phaselead") out = phaseLead(hz(note), dur);
    else if (kind === "lissajous") out = lissajous(hz(note), dur, opt.from && hz(opt.from));
    else if (kind === "theremin") out = theremin(hz(note), dur, opt.from && hz(opt.from));
    else if (kind === "folder") out = folder(hz(note), dur);
    else if (kind === "computer") out = computer(hz(note), opt.x ?? 0.5);
    else if (kind === "chirptom") out = chirpTom(hz(note), seed);
    else if (kind === "shepard") out = shepard(dur);
    else if (kind === "vocobreath") out = vocoBreath(chord, opt.beat || 0.6, seed);
    else if (kind === "breathchoir") out = breathChoir(chord, dur, seed);
    else if (kind === "vocoded") out = vocoded(opt.kind || "breath", note, dur, opt);
    else if (kind === "chiplead") out = chipLead(hz(note), dur, opt.voice);
    else if (kind === "chiparp") out = chipArp(chord, dur, opt.beat || 0.5);
    else if (kind === "chitri") out = chipTri(hz(note), dur);
    else if (kind === "chinoise") out = chipNoise("snare", seed);
    else if (kind === "chihat") out = chipNoise("hat", seed);
    else if (kind === "chikick") out = chipKick();
    else if (kind === "chipwave" || kind === "chiwbass") out = chipWave(hz(note), dur, kind === "chiwbass" ? "saw" : opt.shape);
    else if (kind === "chipbell") out = chipBell(hz(note));
    else if (kind === "chipsweep") out = chipSweep(hz(note), Math.min(dur, 4), !!opt.up);
    else if (kind === "chiptom") out = chipTom(hz(note));
    else if (kind === "wobble") out = wobble(hz(note), dur, opt.beat || 0.43, opt.rates || [2, 2, 4, 4]);
    else if (kind === "growl") out = growl(hz(note), dur, opt.beat || 0.43, opt.rates || [1, 2, 2, 4]);
    else if (kind === "dubsub") out = dubSub(hz(note), dur);
    else if (kind === "dubkick") out = dubKick(seed);
    else if (kind === "dubsnare") out = dubSnare(seed);
    else if (kind === "impact") out = impact(seed);
    else if (kind === "reese") out = reese(hz(note), dur, opt.beat || 0.43, opt.rates || [1, 1, 2, 2]);
    else if (kind === "talker") out = talker(hz(note), dur, opt.beat || 0.43, opt.rates || [1, 2, 1, 2], seed % 6);
    else if (kind === "screech") out = screech(hz(note), dur);
    else if (kind === "laser") out = laser(hz(note), seed);
    else if (kind === "choir") out = choir(hz(note), dur);
    else if (kind === "strings") out = strings(hz(note), dur);
    else if (kind === "panflute") out = panflute(hz(note), dur, opt.from && hz(opt.from), seed);
    else if (kind === "fretless") out = fretless(hz(note), dur, opt.from && hz(opt.from));
    else if (kind === "pickbass") out = pickbass(hz(note), dur, seed);
    else return [F(1), F(1)];
    return scale2(out, vel * LEVEL[kind]);
  }
  D.weird = { render, BEDS, LEVEL, KINDS: Object.keys(LEVEL), euclid, warm: () => whisperBank() };
})(globalThis.DUSK = globalThis.DUSK || {});
