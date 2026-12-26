/* duskfm's engine checks (Node, nothing to install): every preset renders clean audio at a steady level, a seed
   replays exactly, songs hold together (a beat, a tune, a
   shape) and none comes round again, the instruments are what the household rated (in tune, no trills, a round pick,
   a ringing steel string, a real piano's harmonics), the mix leaves the kick room, and boost gets louder without
   clipping.

       node tests/test_engine.js */
"use strict";
const fs = require("fs");
const path = require("path");
const WEB = path.join(__dirname, "..", "duskfm", "web");
for (const f of ["dials.js", "core.js", "compose.js", "synth.js", "orchestra.js", "gestures.js", "vocal.js", "weird.js", "fx.js", "engine.js", "codes.js", "station.js"]) require(path.join(WEB, f));
const D = globalThis.DUSK;
const { SR, synth, fx, Engine, Noise } = D;
// most checks are of the base band: sheen, breath and the ensemble off unless a check turns them on
class Composer extends D.Composer { constructor(o = {}) { super({ sheen: 0, breath: 0, band: 0, ...o }); } }

let failed = false;
function check(name, cond, info = "") {
  console.log((cond ? "PASS " : "FAIL ") + name + (cond ? "" : "  " + JSON.stringify(info)));
  failed = failed || !cond;
}

// ---- measuring tools: what numpy and scipy did for the Python tests, written out
const sum = (a) => { let s = 0; for (const v of a) s += v; return s; };
const mean = (a) => sum(a) / a.length;
const maxAbs = (a) => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); return m; };
const rmsDb = (a) => { let s = 0; for (const v of a) s += v * v; return 20 * Math.log10(Math.sqrt(s / a.length) + 1e-12); };
const db = (v) => 20 * Math.log10(v);
const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
const median = (a) => percentile(a, 50);
function percentile(a, p) {
  const s = Float64Array.from(a).sort(), k = ((s.length - 1) * p) / 100, lo = Math.floor(k), hi = Math.ceil(k);
  return s[lo] + (s[hi] - s[lo]) * (k - lo);
}
/* power spectrum (|rfft|^2) of x, zero-padded to nfft (a power of two), with its frequencies */
function power(x, nfft) {
  nfft = nfft || D.pow2(x.length);
  const re = new Float64Array(nfft), im = new Float64Array(nfft);
  re.set(x.length > nfft ? x.subarray(0, nfft) : x);
  D.fft(re, im, false);
  const P = new Float64Array(nfft / 2 + 1), f = new Float64Array(nfft / 2 + 1);
  for (let k = 0; k <= nfft / 2; k++) { P[k] = re[k] * re[k] + im[k] * im[k]; f[k] = (k * SR) / nfft; }
  return { P, f };
}
const windowed = (x) => { const w = hann(x.length); return Float64Array.from(x, (v, i) => v * w[i]); };
// the first seed from `from` whose song has drums and a tune from bar `a` to bar `b` (songs start in many ways now, some
// sparse for a while: a measurement of the band needs the band playing)
function tuneful(opts, a, b, from = 1, leads = null) {
  for (let seed = from; ; seed++) {
    const c = new D.Composer({ ...opts, seed });
    let ok = true;
    for (let i = 0; i < b; i++) { c.nextBar(); if (i >= a) ok = ok && !!c.section.tune && !!c.section.drums && (c.section.layer ?? 1) >= 0.8 && (!leads || leads.includes(c.section.leadInst)); }
    if (ok) return seed;
  }
}
function bandShare(x, lo, hi) {
  const { P, f } = power(x);
  let a = 0, t = 0;
  for (let k = 0; k < P.length; k++) { t += P[k]; if (f[k] > lo && f[k] < hi) a += P[k]; }
  return a / t;
}
function centroid(x, nfft) { const { P, f } = power(x, nfft); let a = 0, t = 0; for (let k = 0; k < P.length; k++) { a += P[k] * f[k]; t += P[k]; } return a / t; }
/* the strongest bin within +-tol of each of f0's first k harmonics (magnitude) */
function harmonicPeaks(x, f0, count, nfft, tol = 0.03) {
  const { P, f } = power(windowed(x), nfft), out = [];
  for (let k = 1; k <= count; k++) {
    let m = 0;
    for (let j = 0; j < P.length; j++) if (f[j] > f0 * k * (1 - tol) && f[j] < f0 * k * (1 + tol)) m = Math.max(m, Math.sqrt(P[j]));
    out.push(m);
  }
  return out;
}
function hilbert(x) {                                 // the analytic signal
  const n = D.pow2(x.length), re = new Float64Array(n), im = new Float64Array(n);
  re.set(x);
  D.fft(re, im, false);
  for (let k = 1; k < n / 2; k++) { re[k] *= 2; im[k] *= 2; }
  for (let k = n / 2 + 1; k < n; k++) { re[k] = 0; im[k] = 0; }
  D.fft(re, im, true);
  return { re: re.subarray(0, x.length), im: im.subarray(0, x.length) };
}
function instFreq(x) {                                // instantaneous frequency (Hz), sample to sample
  const z = hilbert(x), out = new Float64Array(x.length - 1);
  let prev = Math.atan2(z.im[0], z.re[0]);
  for (let i = 1; i < x.length; i++) {
    const a = Math.atan2(z.im[i], z.re[i]);
    let d = a - prev;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    out[i - 1] = (d * SR) / (2 * Math.PI);
    prev = a;
  }
  return out;
}
function filtfilt(sos, x) { const y = D.sosfilt(sos, x).reverse(); return D.sosfilt(sos, y).reverse(); }
function polyfit2(y) {                                // least squares a + b k + c k^2 over k = 0..n-1; the fitted curve
  const n = y.length, S = new Float64Array(5), T = new Float64Array(3);
  for (let k = 0; k < n; k++) { let p = 1; for (let j = 0; j < 5; j++) { S[j] += p; if (j < 3) T[j] += p * y[k]; p *= k; } }
  const M = [[S[0], S[1], S[2], T[0]], [S[1], S[2], S[3], T[1]], [S[2], S[3], S[4], T[2]]];
  for (let i = 0; i < 3; i++) for (let r = i + 1; r < 3; r++) { const q = M[r][i] / M[i][i]; for (let c = i; c < 4; c++) M[r][c] -= q * M[i][c]; }
  const c = [0, 0, 0];
  for (let i = 2; i >= 0; i--) { let s = M[i][3]; for (let j = i + 1; j < 3; j++) s -= M[i][j] * c[j]; c[i] = s / M[i][i]; }
  return Float64Array.from({ length: n }, (_, k) => c[0] + c[1] * k + c[2] * k * k);
}
const slice = (x, a, b) => x.subarray(Math.trunc(a), Math.trunc(b));
const render = (inst, note, dur, vel, style) => synth.render(inst, note, dur, vel, style);

function bars(n, opts) {
  const eng = new Engine(new Composer({ seed: 1, ...opts }), opts);
  const L = [], R = [];
  for (let i = 0; i < n; i++) { const [l, r] = eng.renderBar(); L.push(l); R.push(r); }
  const cat = (xs) => { const o = new Float64Array(xs.reduce((a, x) => a + x.length, 0)); let p = 0; for (const x of xs) { o.set(x, p); p += x.length; } return o; };
  return { L: cat(L), R: cat(R), eng };
}
const both = (a) => { const o = new Float64Array(a.L.length * 2); o.set(a.L); o.set(a.R, a.L.length); return o; };

// ---------------------------------------------------------------- the whole: every preset
for (const [name, [s, e]] of Object.entries(D.PRESETS)) {
  const a = bars(10, { style: s, energy: e });
  const all = both(a), tail = both({ L: a.L.subarray(a.L.length / 3), R: a.R.subarray(a.R.length / 3) });
  check(`${name}: clean audio (no NaN, never past full scale), at a steady level (${rmsDb(tail).toFixed(1)} dBFS)`,
    all.every(Number.isFinite) && maxAbs(all) <= 1.0 && rmsDb(tail) > -24 && rmsDb(tail) < -12, [maxAbs(all), rmsDb(tail)]);
}
const fw = (s) => { const w = D.familyWeights(s); return Object.keys(w).reduce((a, b) => (w[b] > w[a] ? b : a)); };
check("the dial: lo-fi at one end, chillwave in the middle, synthwave at the other",
  fw(0) === "lofi" && fw(0.5) === "chillwave" && fw(1) === "synthwave");

{
  let lo = 0, hi = 0, top = 0;
  // eight songs each, the record's dust off (its crackle is all treble, on purpose: this is about the music)
  for (const sd of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const sw = bars(24, { seed: sd, style: 1, energy: 0.6, dust: 0 }).L.subarray(SR * 20);
    // clarity above the bass: the share above 3 kHz of what's above 200 Hz (the bass's level mustn't decide it)
    const lf = bars(24, { seed: sd, style: 0, energy: 0.6, dust: 0 }).L.subarray(SR * 20);
    lo += bandShare(lf, 3000, SR) / bandShare(lf, 200, SR);
    hi += bandShare(sw, 3000, SR) / bandShare(sw, 200, SR);
    top += bandShare(sw, 6000, SR);
  }
  // (it was 1.5-1.9 times clearer when lo-fi's bass drowned its middle; with the bass a backing, lo-fi's own colour shows.
  // Most of synthwave's treble was its snare's hissing room and clap, which the house heard as loud cymbals: with that
  // gone (1.15.2) it sits about half as bright as lo-fi above 3 kHz, smooth rather than dull; under 0.4 would be dull)
  check(`synthwave is smooth, not dull (${(hi / lo).toFixed(2)} times lo-fi's share above 3 kHz, of what's above 200 Hz; songs vary)`, hi > lo * 0.4, [lo, hi]);
  check(`nothing shrill: under 1% of the energy above 6 kHz, even at synthwave (${(top / 8 * 100).toFixed(3)}%)`, top / 8 < 0.01, top);
}
{
  const cent = {};
  for (const dr of ["hat", "shaker", "rim", "snare"]) cent[dr] = Math.round(centroid(render(dr, 60, 0.2, 0.7, 1.0)));
  check("the drums are soft-edged: no cymbal sizzle (every drum's centre of brightness under 5 kHz)", Object.values(cent).every((c) => c < 5000), cent);
}
{
  const a1 = bars(6, { seed: 42 }), a2 = bars(6, { seed: 42 }), a3 = bars(6, { seed: 43 });
  const same = a1.L.length === a2.L.length && a1.L.every((v, i) => v === a2.L[i]) && a1.R.every((v, i) => v === a2.R[i]);
  const differ = a1.L.subarray(0, SR).some((v, i) => v !== a3.L[i]);
  check("a seed replays exactly; another seed doesn't", same && differ);
}
{
  const same = (a, b) => a[0].length === b[0].length && a.every((ch, c) => ch.every((v, i) => v === b[c][i]));
  const make = (seed) => new Engine(new Composer({ seed }), {});
  const a = make(42), b = make(43);
  const a1 = a.renderBar(), b1 = b.renderBar(), a2 = a.renderBar(), b2 = b.renderBar();
  const controlA = make(42), expectedA1 = controlA.renderBar(), expectedA2 = controlA.renderBar();
  const controlB = make(43), expectedB1 = controlB.renderBar(), expectedB2 = controlB.renderBar();
  check("interleaved engines keep their own seeded synth state",
    same(a1, expectedA1) && same(a2, expectedA2) && same(b1, expectedB1) && same(b2, expectedB2));
}
{
  const same = (a, b) => a[0].length === b[0].length && a.every((ch, c) => ch.every((v, i) => v === b[c][i]));
  const st = new D.Station({ seed: 42 });
  st.bar();
  D.synth.render("felt", 60, 0.2, 0.6, 0.3);   // a one-off note must not consume the station's next-bar state
  const actual = st.bar();
  const control = new D.Station({ seed: 42 });
  control.bar();
  const expected = control.bar();
  check("a one-off note doesn't change the station's next bar", same(actual, expected));
}
{
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const note = () => D.synth.render("felt", 60, 0.2, 0.6, 0.3);
  synth.seedNoise(123);
  const expected1 = note(), expected2 = note();
  synth.seedNoise(123);
  const actual1 = note(), st = new D.Station({ seed: 42 });
  st.bar();
  const actual2 = note();
  check("engine construction and bars don't consume the varying one-off render stream",
    same(actual1, expected1) && same(actual2, expected2) && !same(actual1, actual2));
}
{
  const tp = new fx.Tape(new Noise(1));
  const n = SR * 4, ys = [];
  for (let i = 0; i < n; i += 4096) {
    const m = Math.min(4096, n - i), x = Float64Array.from({ length: m }, (_, k) => Math.sin((2 * Math.PI * 440 * (i + k)) / SR));
    ys.push(tp.run([x, x], 1.0)[0]);
  }
  const y = new Float64Array(n);
  let p = 0;
  for (const b of ys) { y.set(b, p); p += b.length; }
  const fr = instFreq(y.subarray(SR, n - SR / 2)).subarray(SR / 4, -SR / 4);
  let worst = 0;
  for (const v of fr) worst = Math.max(worst, Math.abs(1200 * Math.log2(Math.max(v, 1) / 440)));
  // per-sample frequency is noisy; a short average shows the wobble
  const sm = [];
  for (let i = 0; i + 441 <= fr.length; i += 441) sm.push(1200 * Math.log2(mean(fr.subarray(i, i + 441)) / 440));
  const cents = Math.max(...sm.map(Math.abs));
  check(`tape wobble like worn tape, not seasick (lo-fi end: +-${cents.toFixed(0)} cents)`, cents < 10, cents);
}
{
  const n = 256, x = [Float64Array.from({ length: n }, (_, i) => i + 1), Float64Array.from({ length: n }, (_, i) => -(i + 1))];
  const results = {};
  for (const [name, effect] of [["tape", new fx.Tape(new Noise(1))], ["chorus", new fx.Chorus()]]) {
    const before = effect.phase, y = effect.run(x, 0), h = effect.line.h, take = Math.min(h, n);
    let history = true;
    for (let c = 0; c < 2; c++) {
      const expected = new Float64Array(h);   // zero-padded history followed by the newest dry samples
      expected.set(x[c].slice(n - take), h - take);
      history = history && effect.line.hist[c].every((v, i) => v === expected[i]);
    }
    results[name] = y === x && Math.abs(effect.phase - before - n / SR) < 1e-12 && history;
  }
  check("tape and chorus bypass stays dry but advances phase/history",
    results.tape && results.chorus, results);
}
{
  const n = 256, blocks = Array.from({ length: 6 }, (_, b) => [0, 1].map((c) =>
    Float64Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 440 * (b * n + i) / SR + c * 0.2))));
  const results = {};
  for (const [name, effect, active] of [["tape", new fx.Tape(new Noise(1)), 1], ["chorus", new fx.Chorus(), 0.8]]) {
    effect.run(blocks[0], active);
    let previous = effect.run(blocks[1], active);
    const jumps = [], depths = [], expectedDepths = [1 - n / (SR * 0.01), 0, n / (SR * 0.01), 1];
    for (const [b, depth] of [[2, 0], [3, 0], [4, active], [5, active]]) {   // short blocks: both ramps span calls
      const y = effect.run(blocks[b], depth);
      jumps.push(Math.abs(y[0][0] - previous[0][n - 1]));
      if (name === "tape") depths.push(effect.depth);
      previous = y;
    }
    const depthOK = name !== "tape" || depths.every((value, i) => Math.abs(value - expectedDepths[i]) < 1e-9);
    results[name] = { jumps, depths, pass: jumps.every((jump) => jump < 0.08) && depthOK };
  }
  check("tape and chorus crossfade both bypass edges across short blocks without a click",
    results.tape.pass && results.chorus.pass, results);
}
{
  const cv = new Composer({ seed: 3, style: 0.3 });
  let rubs = 0;
  for (let i = 0; i < 150; i++) { cv.nextBar(); for (let k = 1; k < cv.voicing.length; k++) if (cv.voicing[k] - cv.voicing[k - 1] === 1) { rubs++; break; } }
  check("no chord voiced with two notes a semitone apart", rubs === 0, rubs);
}
{
  const tuned = {};
  for (const name of ["guitar", "felt", "organ", "poly", "lead"]) {
    const x = slice(render(name, 57, 1.0, 0.7, 0.3), 0.2 * SR, 0.7 * SR);
    const { P, f } = power(windowed(x), D.pow2(x.length));
    let best = 0, bf = 0;
    for (let k = 0; k < P.length; k++) if (f[k] > 150 && f[k] < 300 && P[k] > best) { best = P[k]; bf = f[k]; }
    // a zero-padded bin is ~1.3 Hz here: refine with the neighbours (parabolic)
    const k = Math.round((bf * D.pow2(x.length)) / SR), a = Math.sqrt(P[k - 1]), b = Math.sqrt(P[k]), c = Math.sqrt(P[k + 1]);
    const off = (0.5 * (a - c)) / (a - 2 * b + c);
    tuned[name] = Math.round(1200 * Math.log2(((k + off) * SR) / D.pow2(x.length) / 220));
  }
  check("the instruments are in tune (A3, in cents off)", Object.values(tuned).every((c) => Math.abs(c) <= 5), tuned);
}
{
  const chords = [], tune = [];
  for (const sty of [0.0, 0.5, 1.0]) {
    const rc = new Composer({ seed: 21, style: sty, energy: 0.45 });
    for (let i = 0; i < 80; i++) {
      for (const ev of rc.nextBar().events) {
        if (["felt", "organ", "poly", "pad", "guitar", "ooh", "arp"].includes(ev.inst)) chords.push(ev.note);
        else if (ev.inst === "lead" || ev.inst === "eguitar" || ev.inst === rc.section.leadInst) tune.push(ev.note);
      }
    }
  }
  check("a low, warm register: chords around middle C, nothing above D5, tunes no higher than C5",
    median(chords) >= 55 && median(chords) <= 64 && Math.max(...chords) <= 74 && Math.max(...tune) <= 72, [median(chords), Math.max(...chords), Math.max(...tune)]);
}
{
  const wobble = (x, a = 0.6, b = 1.4) => {               // volume wobble at 2-12 Hz, the note's own fade taken out
    const z = hilbert(x), env = Float64Array.from(z.re, (r, i) => Math.hypot(r, z.im[i])).subarray(Math.trunc(a * SR), Math.trunc(b * SR));
    const le = Float64Array.from(env, (v) => Math.log(v + 1e-9)), fit = polyfit2(le);
    for (let i = 0; i < le.length; i++) le[i] -= fit[i];
    const wl = windowed(le);
    let m = 0;
    for (let k = 1; (k * SR) / le.length < 12; k++) {       // numpy's bins (len points, not padded): a direct DFT
      if ((k * SR) / le.length <= 2) continue;
      let re = 0, im = 0;
      for (let i = 0; i < wl.length; i++) { const a = (-2 * Math.PI * k * i) / wl.length; re += wl[i] * Math.cos(a); im += wl[i] * Math.sin(a); }
      m = Math.max(m, Math.hypot(re, im));
    }
    return 100 * (Math.exp((m * 4) / le.length) - 1);
  };
  const w = {};
  synth.seedNoise(1);           // the lead's wandering from its start (where it sits decides its twin saws' shimmer)
  for (const i of ["felt", "organ", "pad", "poly", "arp", "lead", "guitar", "eguitar", "ooh"]) {
    w[i] = Math.round(wobble(render(i, 60, 3.5, 0.65, 0.3), ...(i === "pad" || i === "ooh" ? [1.5, 3.0] : [0.6, 1.4])) * 10) / 10;
  }
  // (the organ's level swirls on purpose: its rotating speaker, the Hammond the household chose; checked below)
  check("no instrument trills (volume wobbling over 3%: the old piano's 7% and pad's 28% did)", Object.entries(w).every(([k, v]) => k === "organ" || v < 3), w);
  globalThis.ORGAN_SWIRL = w.organ;
}
{
  const used = new Set();
  for (const sty of [0.0, 0.2, 0.4, 0.6]) for (const seed of [11, 12]) {   // (the organ: now and then, so two sessions)
    const bc = new Composer({ seed, style: sty, energy: 0.55 });
    for (let i = 0; i < 120; i++) for (const ev of bc.nextBar().events) used.add(ev.inst);
  }
  check("the household's choices: the felt piano and organ play; nothing high and glassy (bell, kalimba, vibraphone)",
    used.has("felt") && used.has("organ") && !["keys", "bell", "kalimba", "vibes"].some((x) => used.has(x)), [...used].sort());
}
{
  const lineups = new Set();
  let rainy = 0, seen = 0;
  for (const sd of [5, 6, 7]) {
    const c = new Composer({ seed: sd, style: 0.2, energy: 0.55 });
    for (let i = 0; i < 200; i++) { const b = c.nextBar(); lineups.add(b.label.split(" · ").pop()); rainy += b.texture.rain > 0.05; seen++; }
  }
  check(`the band changes: ${lineups.size} line-ups in ${seen} bars, rain for ${rainy} of them`, lineups.size >= 6 && rainy > 0 && rainy < seen / 2);
}
{
  // the cosmos (weird.js, simulated from real physics: a pulsar, the Sun's p-modes, Saturn's rings, ATP synthase, two black
  // holes merging, lake ice, fireflies, rain on Titan): each renders clean and quick, and the band plays them where they fit
  const W = D.weird, ch = [57, 60, 64, 67], beat = 0.6, NEW = ["pulsar", "sun", "rings", "atp", "merger", "ice", "fireflies", "titan"];
  let clean = true, slow = 0;
  for (const [k, note, dur, opt] of [["pulsar", 60, 2.4, { beat, spin: 2, dm: 0.4 }], ["sun", 57, 2.4, { chord: ch }], ["rings", 57, 2.4, { chord: ch }], ["atp", 57, 2.4, { chord: ch, beat }],
    ["merger", 33, 4.8, { beat, q: 3 }], ["ice", 60, 1, { h: 12, beat }], ["fireflies", 60, 2.4, { chord: ch, beat, sync: 0.9 }], ["titan", 60, 2.4, { beat, rate: 6 }]]) {
    const t0 = Date.now(), [L, R] = W.render(k, note, dur, 1, { seed: 3, ...opt }); slow = Math.max(slow, Date.now() - t0);
    clean = clean && L.every(Number.isFinite) && R.every(Number.isFinite) && maxAbs(L) > 0.01 && Math.max(maxAbs(L), maxAbs(R)) <= W.LEVEL[k] + 1e-9;
  }
  const where = {};
  for (const [name, [style, energy]] of Object.entries(D.PRESETS)) {
    const flavour = (D.DIALS.flavours || {})[name] || null, got = new Set();
    for (let seed = 1; seed <= 6; seed++) { const c = new D.Composer({ seed, flavour, style, energy }); for (let b = 0; b < 200; b++) for (const e of c.nextBar().events) if (NEW.includes(e.inst)) got.add(e.inst); }
    where[name] = [...got];
  }
  const has = (preset, k) => where[preset].includes(k);
  check(`the cosmos: eight sounds from real physics, clean (the slowest ${slow} ms), each where it fits (rings at chillwave, fireflies at lo-fi, the merger at synthwave, none in chiptune)`,
    clean && slow < 400 && has("chillwave", "rings") && has("lofi", "fireflies") && has("synthwave", "merger") && has("ambient", "rings") && where.chiptune.length === 0
    && NEW.every((k) => Object.values(where).some((w) => w.includes(k))), where);
}
{
  // songs within a style differ (the owner: "they all sound kind of same-y"): each preset's 12 songs draw several
  // forms, beats and tempos, and different subsets of the band (no two share more than 90% of their instruments)
  const out = [];
  let ok = true;
  for (const [name, [style, energy]] of Object.entries(D.PRESETS)) {
    const flavour = (D.DIALS.flavours || {})[name] || null, songs = [];
    for (let seed = 1; songs.length < 12; seed++) {
      const c = new D.Composer({ seed, flavour, style, energy });
      let cur = null;
      for (let n = 0; n < 300 && songs.length < 12; n++) {
        const b = c.nextBar();
        if (!cur || cur.song !== c.song) { if (cur) { songs.push(cur); if (songs.length % 4 === 0) break; } cur = { song: c.song, insts: new Set(), tempo: Math.round(c.tempo) }; }
        for (const e of b.events) cur.insts.add(e.inst);
      }
    }
    const forms = new Set(songs.map((x) => x.song.form)).size, beats = new Set(songs.map((x) => JSON.stringify(x.song.kit.kick))).size;
    const tempos = songs.map((x) => x.tempo), spread = Math.max(...tempos) - Math.min(...tempos);
    let same = 0;
    for (let a = 0; a < songs.length; a++) for (let b = a + 1; b < songs.length; b++) {
      const A = songs[a].insts, B = songs[b].insts; let k = 0; for (const x of A) if (B.has(x)) k++;
      same = Math.max(same, k / (A.size + B.size - k));
    }
    // (ambient barely has a beat; dubstep is 140, half-time, drum & bass 174, dub techno 116-122, future garage 132-140, by definition;
    // a style held to a narrow band of tempos spreads over half of it: pulse 100-112, balearic 98-108, kosmische 112-124,
    // otherwave 88-100, city pop 104-118. Twelve draws from a 10-12 BPM band span 8 only by luck: on 1.21.0, seven in
    // ten other samples of twelve balearic songs didn't. Pulse is one small ensemble (marimbas, as chiptune is its console))
    const narrow = { pulse: 6, balearic: 5, kosmische: 6, otherwave: 6, citypop: 7 };
    const fine = forms >= 3 && beats >= (name === "ambient" ? 1 : 4) && spread >= (["dubstep", "dnb", "dubtechno", "futuregarage"].includes(name) ? 0 : narrow[name] ?? 8)
      && same < (name === "chiptune" || name === "pulse" ? 1.01 : 0.95);
    ok = ok && fine;
    out.push(`${name} ${forms}/${beats}/${spread}`);
    if (!fine) out.push(["<-", forms, beats, spread, same.toFixed(2)]);
  }
  check(`songs within a style differ: forms/beats/BPM spread over 12 songs: ${out.join(", ")}`, ok, out);
}
{
  // songs: a few minutes that belong together (one key, one beat, one tune), each different from the last
  const songs = [];
  let shapeOk = true, keyOk = true, beatOk = true, tuneOk = true, bassOk = true, bassSeen = 0;
  const why = [];
  for (const [sd, sty] of [[9, 0.0], [10, 0.1], [11, 0.3]]) {
    const comp = new Composer({ seed: sd, style: sty, energy: 0.5 });
    let song = null, kinds = [], key = null, grooves = {};
    for (let n = 0; n < 170; n++) {
      const b = comp.nextBar();
      const s = comp.section, i = comp.barInSection - 1, beat = b.seconds / 4;
      if (comp.song !== song) {
        if (song !== null) shapeOk = shapeOk && kinds[0] === "intro" && kinds[kinds.length - 1] === "outro" && kinds.includes("groove") && (kinds.includes("lift") || song.form === "sketch");
        song = comp.song; kinds = []; key = comp.tonic;
        songs.push(JSON.stringify([sd, song.prog, song.kit.kick, song.phrases.A]));
      }
      if (i === 0) { kinds.push(s.kind); grooves = {}; }
      keyOk = keyOk && comp.tonic === key;
      if (s.kind === "groove" || s.kind === "lift") {
        grooves[i] = b;
        if (i >= 2 && i % 4 === 2) {
          // the loop comes round, give or take the one kick a bar the band puts under the tune's pushed note (playing together)
          const kicks = (bar) => bar.events.filter((e) => e.inst === "kick").map((e) => (e.t * 4) / bar.seconds);
          const was = kicks(grooves[i - 2]), now = kicks(b), extra = (p, q) => p.filter((x) => !q.some((y) => Math.abs(x - y) < 0.04)).length;
          beatOk = beatOk && was.length >= 1 && extra(was, now) <= 1 && extra(now, was) <= 1;
        }
        if (s.tune && [4, 5, 6].includes(i)) {
          const tune = (bar) => bar.events.slice().sort((x, y) => x.t - y.t).filter((e) => e.pan === 0.12).map((e) => e.note);
          const a = tune(b), z = tune(grooves[i - 4]);
          tuneOk = tuneOk && a.length > 0 && a.join() === z.join();
        }
      }
      const tonic = ((s.mode === "major" ? comp.tonic : comp.tonic + 9) + (s.shift || 0)) % 12;   // (a key change moves it)
      const root = s.leadsTo !== null && i === s.bars - 1 ? s.leadsTo + 7 : tonic + s.prog[i % s.prog.length][0];
      const line = b.events.filter((e) => e.inst === "bass").sort((x, y) => x.t - y.t);
      line.forEach((e, n2) => {
        bassSeen++;
        const rel = D.mod(e.note - root, 12);
        const step = n2 === line.length - 1 && e.t > 3.4 * beat && e.vel <= 0.6 && e.dur < 0.6 * beat;
        const ok = n2 === 0 ? rel === 0 : rel === 0 || rel === 7 || step;
        bassOk = bassOk && ok;
        if (!ok) why.push([sd, s.kind, i, n2, rel]);
      });
    }
  }
  check(`songs have a shape (intro, groove, the lift unless it's a sketch, outro) and hold their key: ${songs.length} songs`, shapeOk && keyOk && songs.length >= 9, [shapeOk, keyOk, songs.length]);
  check("a song keeps its beat (the kick's two-bar loop) and its tune (the phrase comes back)", beatOk && tuneOk, [beatOk, tuneOk]);
  check("no song comes round again: each has its own chords, beat and tune", new Set(songs).size === songs.length);
  check("the bass plays the root on the one, then roots, fifths and octaves; a passing step only on the last 8th, softly", bassOk && bassSeen > 300, [bassSeen, why.slice(0, 6)]);
}
{
  // rich instruments, not a "bing": a real piano's and bass's many harmonics
  const harmonics = (inst, m) => {
    const f0 = 440 * Math.pow(2, (m - 69) / 12), count = Math.min(29, Math.floor(15000 / f0)), acc = new Float64Array(count);
    for (let r = 0; r < 6; r++) {
      const h = harmonicPeaks(slice(render(inst, m, 1.5, 0.65, 0.0), 0, 0.3 * SR), f0, count, 1 << 16);
      for (let k = 0; k < count; k++) acc[k] += h[k] * h[k];
    }
    const a = Array.from(acc, (v) => Math.sqrt(v / 6)), top = Math.max(...a);
    return a.map((v) => db(v / top + 1e-12));
  };
  const rich = {};
  for (const m of [33, 40]) rich["bass " + m] = harmonics("bass", m).filter((v) => v > -30).length;
  const upright = [0, -7, -15, -24, -26];
  const h = harmonics("felt", 60), piano = h.slice(0, 5).map((v) => v - h[0]);
  const fallsLike = piano.every((v, k) => Math.abs(v - upright[k]) < 8) && piano.every((v, k) => k === 0 || v - piano[k - 1] < 3);
  check(`the bass is rich (${JSON.stringify(rich)}), and the piano's harmonics fall like a real upright's (${piano.map((v) => v.toFixed(0)).join(", ")} dB; real ${upright.join(", ")})`,
    Math.min(...Object.values(rich)) >= 8 && fallsLike, piano);
}
{
  // the guitar plays real shapes: standard tuning, one note per string, within four frets (or open), root in the bass
  const T = D.TUNING;
  const place = (k, rest) => {
    if (!rest.length) return [[]];
    const out = [];
    for (let s = k; s < 6; s++) {
      const fret = rest[0] - T[s];
      if (fret >= 0 && fret <= 12) for (const more of place(s + 1, rest.slice(1))) out.push([[s, fret], ...more]);
    }
    return out;
  };
  const fingerable = (notes) => place(0, notes).some((way) => { const fr = way.map(([, f]) => f).filter((f) => f > 0); return !fr.length || Math.max(...fr) - Math.min(...fr) <= 3; });
  const bad = [];
  let total = 0;
  for (let r = 0; r < 12; r++) {
    for (const q of Object.keys(D.QUALITY)) {
      for (const [, notes] of D.guitarShapes(r, q)) {
        total++;
        const need = D.QUALITY[q].slice(0, 4).filter((i) => [3, 4, 10, 11].includes(i)).map((i) => (r + i) % 12);
        const pcs = new Set(notes.map((n) => n % 12));
        if (!fingerable(notes) || notes[0] % 12 !== r || !need.every((x) => pcs.has(x))) bad.push([r, q, notes]);
      }
    }
  }
  let played = 0;
  for (let sd = 0; sd < 200 && !played; sd++) {
    const c = new Composer({ seed: sd, style: 0.1, energy: 0.6 });
    c.nextBar();
    if (c.song.comp === "pick" || c.song.comp === "strum") for (let i = 0; i < 12; i++) played += c.nextBar().events.filter((e) => e.inst === "guitar").length;
  }
  check(`the guitar plays shapes a guitarist could finger (standard tuning, within four frets, root in the bass): ${total} shapes`, !bad.length && played > 0, bad.slice(0, 3));
}
{
  // moods: a season laid over any style
  for (const mood of D.DIALS.moods) {
    let ok = true, label = "", level = 0;
    for (const st of [0.0, 0.5, 1.0]) {
      const a = bars(12, { seed: 5, style: st, energy: 0.5, mood });
      const x = both(a);
      level = rmsDb(both({ L: a.L.subarray(SR * 8), R: a.R.subarray(SR * 8) }));
      label = a.eng.label;
      ok = ok && x.every(Number.isFinite) && maxAbs(x) <= 0.97 && level > -24 && level < -12 && label.includes(`· ${mood} ·`) && bandShare(a.L, 6000, SR) < 0.01;
      if (!ok) break;
    }
    check(`${mood}: clean, steady, named, nothing shrill, at lo-fi, chillwave and synthwave (${label.split(" · ")[0]}: ${level.toFixed(1)} dBFS)`, ok, label);
  }
  const lean = {};
  for (const mood of [null, ...D.DIALS.moods]) {
    let major = 0, tempo = 0, voices = 0, n = 0;
    const rainy = new Set(), air = new Set();
    for (const st of [0.0, 0.5, 1.0]) {
      for (let sd = 0; sd < 8; sd++) {
        const c = new Composer({ seed: sd, style: st, energy: 0.5, mood });
        c.nextBar();
        const base = new Composer({ seed: sd, style: st, energy: 0.5 });
        major += c.song.mode === "major";
        tempo += c.tempo / base.tempo;
        for (let i = 0; i < 60; i++) {
          const bar = c.nextBar();
          voices += c.section.ooh ? 1 : 0;
          rainy.add(bar.texture.rain > 0.05);
          for (const k of ["wind", "waves"]) if (bar.texture[k] > 0.05) air.add(k);
        }
        n++;
      }
    }
    lean[mood] = [major / n, tempo / n, voices, rainy.has(true), [...air].sort().join()];
  }
  const [sp, su, fa, wi, no] = ["spring", "summer", "fall", "winter", null].map((m) => lean[m]);
  check(`the seasons lean their way at every style: winter at ${(wi[1] * 100).toFixed(0)}% of the tempo, summer ${(su[1] * 100).toFixed(0)}%`,
    Math.min(sp[0], su[0]) > no[0] && no[0] > Math.max(fa[0], wi[0]) && wi[1] < 0.93 && su[1] > 1.03 && wi[2] > no[2], lean);
  check("and the weather: spring and autumn showers, a dry summer by the sea, a windy winter",
    sp[3] && fa[3] && !su[3] && !wi[3] && su[4] === "waves" && wi[4] === "wind" && fa[4] === "wind", lean);
  const mc = new Composer({ seed: 3, style: 0.2, energy: 0.5 });
  for (let i = 0; i < 10; i++) mc.nextBar();
  mc.mood = "winter";
  let waited = 0;
  for (let k = 1; k < 40; k++) { mc.nextBar(); if (mc.song.mood === "winter") { waited = k; break; } }
  check(`a new mood wraps up the song and the next one is in it (${waited} bars later)`, waited > 0 && waited <= 20);
}
{
  const block = SR / 4;
  const run = (bed, amount) => {
    const L = new Float64Array(block * 80);
    for (let i = 0; i < 80; i++) L.set(bed.run(block, amount)[0], i * block);
    return L;
  };
  const airs = [run(new fx.Wind(new Noise(1)), 1.0), run(new fx.Waves(new Noise(1)), 1.0)];
  const cents = airs.map((x) => Math.round(centroid(x)));
  const edges = airs.map((x) => {
    const d = Float64Array.from({ length: x.length - 1 }, (_, i) => Math.abs(x[i + 1] - x[i]));
    let m = 0;
    for (let i = block - 1; i < d.length; i += block) m = Math.max(m, d[i]);
    return m / percentile(d, 99.9);
  });
  check(`the air is low and soft: wind and waves centred at ${cents[0]} and ${cents[1]} Hz, no clicks between blocks`, Math.max(...cents) < 1800 && Math.max(...edges) < 1.0, [cents, edges]);
  const wet = run(new fx.Rain(new Noise(4)), 0.4).subarray(SR);
  const halves = [];
  for (let i = 0; i + SR / 2 <= wet.length; i += SR / 2) halves.push(rmsDb(wet.subarray(i, i + SR / 2)));
  const speech = bandShare(wet, 300, 3400);
  const crest = db(maxAbs(wet) / Math.sqrt(mean(Float64Array.from(wet, (v) => v * v))));
  const d = Float64Array.from({ length: wet.length - 1 }, (_, i) => Math.abs(wet[i + 1] - wet[i]));
  let edge = 0;
  for (let i = block - 1; i < d.length; i += block) edge = Math.max(edge, d[i]);
  check(`rain sounds like rain: it swells with the gusts (${(Math.max(...halves) - Math.min(...halves)).toFixed(1)} dB), ${(speech * 100).toFixed(0)}% of it where speech is, drops but nothing sharp (peaks ${crest.toFixed(0)} dB over its level), no clicks between blocks`,
    Math.max(...halves) - Math.min(...halves) > 3 && speech > 0.6 && crest < 22 && edge <= percentile(d, 99.99));
}
{
  // the nylon guitar plucks like real ones; the lead wanders note to note but never bends
  synth.seedNoise(3);           // (the lead's wandering from a known start: how far it strays is the noise's luck)
  const f0 = 440 * Math.pow(2, (66 - 69) / 12), real = [0, -20, -31, -33];
  const plucks = [0, 1, 2, 3].map(() => render("guitar", 66, 2.0, 0.55, 0.0));
  const nh = [0, 0, 0, 0];
  for (const x of plucks) { const h = harmonicPeaks(slice(x, 0.05 * SR, 0.15 * SR), f0, 4, 1 << 16), top = Math.max(...h); h.forEach((v, k) => { nh[k] += db(v / top) / 4; }); }
  const fall = mean(plucks.map((x) => rmsDb(slice(x, 0.05 * SR, 0.3 * SR)) - rmsDb(slice(x, 1.0 * SR, 1.5 * SR))));
  const lead = filtfilt(D.butter(2, [310, 350], "band"), render("lead", 64, 2.0, 0.6, 0.9));
  const fi = instFreq(lead).subarray(0.3 * SR, 1.8 * SR);
  const sm = [];
  for (let i = 0; i + 441 <= fi.length; i += 441) sm.push(mean(fi.subarray(i, i + 441)));
  const med = median(sm), cents = sm.map((v) => 1200 * Math.log2(v / med)), mc = mean(cents);
  const bend = Math.sqrt(mean(cents.map((c) => (c - mc) ** 2)));
  const differ = (a, b) => a.subarray(0, 20000).some((v, i) => Math.abs(v - b[i]) > 1e-6);
  const leads = [render("lead", 64, 1.0, 0.6, 0.9), render("lead", 64, 1.0, 0.6, 0.9)];
  check(`the nylon guitar plucks like a real one (harmonics ${nh.map((v) => v.toFixed(0)).join(", ")} dB, real ${real.join(", ")}; ${fall.toFixed(0)} dB down after a second, real ~13), no two alike; the lead wanders note to note but bends only ${bend.toFixed(1)} cents`,
    nh.every((v, k) => Math.abs(v - real[k]) < 10) && fall > 8 && fall < 26 && differ(plucks[0], plucks[1]) && differ(leads[0], leads[1]) && bend < 3, [nh, fall, bend]);
}
{
  const organHarmonics = () => {                  // its drawbars' partials (16', 8', 5 1/3', 4', 2 2/3', 2') within 30 dB
    const x = slice(render("organ", 60, 1.5, 0.6, 0.0), 0.4 * SR, 1.2 * SR);
    const at = (f) => { let re = 0, im = 0; for (let i = 0; i < x.length; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length), a = (2 * Math.PI * f * i) / SR; re += x[i] * w * Math.cos(a); im += x[i] * w * Math.sin(a); } return Math.hypot(re, im); };
    const h = [0.5, 1, 1.5, 2, 3, 4].map((k) => at(261.6 * k)), top = Math.max(...h);
    return h.filter((v) => db(v / top) > -30).length;
  };
  const stops = Math.min(...[0, 1, 2, 3].map(organHarmonics));
  const o1 = render("organ", 60, 1.0, 0.6, 0.0), o2 = render("organ", 60, 1.0, 0.6, 0.0);
  const v1 = render("ooh", 64, 1.5, 0.5, 0.5), v2 = render("ooh", 64, 1.5, 0.5, 0.5);
  const differ = (a, b) => a.subarray(0, 20000).some((v, i) => Math.abs(v - b[i]) > 1e-6);
  check(`the organ is a Hammond, alive (${stops} of its drawbars' partials within 30 dB, its rotating speaker swirling the level ${globalThis.ORGAN_SWIRL}%) and the voices human; neither repeats itself exactly`,
    stops >= 4 && globalThis.ORGAN_SWIRL > 3 && globalThis.ORGAN_SWIRL < 40 && differ(o1, o2) && differ(v1, v2), [stops, globalThis.ORGAN_SWIRL]);
}
{
  // the keys sit in the music: the glue rounds a strike's jab
  const n = SR * 6, strikes = new Float64Array(n);
  for (let k = 0; k < 12; k++) for (let i = 0; i < SR / 2; i++) { const t = i / SR; strikes[k * SR / 2 + i] = Math.sin(2 * Math.PI * 220 * t) * (0.25 + 0.75 * Math.exp(-t * 40)) * 0.1; }
  const glue = new D.engine.Glue(), glued = new Float64Array(n);
  for (let i = 0; i < n; i += 4096) glued.set(glue.run([strikes.subarray(i, i + 4096), strikes.subarray(i, i + 4096)])[0], i);
  const jab = (x) => {
    const w = SR / 100, y = x.subarray(SR), env = [];
    for (let i = 0; i + w <= y.length; i += w) env.push(Math.sqrt(mean(Float64Array.from(y.subarray(i, i + w), (v) => v * v))));
    return db(percentile(env, 99.5) / Math.sqrt(mean(Float64Array.from(y, (v) => v * v))));
  };
  // (one glue, its state running on as in the engine: the Python check restarted it every block, which read 6.3)
  check(`strikes sit in the music: the glue takes a strike's jab from ${jab(strikes).toFixed(1)} to ${jab(glued).toFixed(1)} dB over its level`, jab(glued) < jab(strikes) - 1.2 && glued.every(Number.isFinite));
}
{
  const startBrightness = (inst, st) => mean([59, 62, 64, 67, 69].map((m) => centroid(windowed(slice(render(inst, m, 1.2, 0.6, st), 0, 0.025 * SR)), 4096)));
  const e = Math.round(startBrightness("eguitar", 0.6));
  check(`the electric guitar's pick is round: its notes start at ${e} Hz (it was ~2400)`, e < 1200);
  const steel = (m, st) => {
    const x = render("eguitar", m, 2.0, 0.6, st), f0 = 440 * Math.pow(2, (m - 69) / 12);
    const lvl = (a, b) => rmsDb(slice(x, a * SR, b * SR));
    const seg = slice(x, 0.5 * SR, 1.5 * SR);
    const h = harmonicPeaks(seg, f0, 4, 1 << 17, 0.02), top = Math.max(...h);
    const { P, f } = power(windowed(seg), 1 << 17);
    let pk = 0, pf = f0;
    for (let k = 0; k < P.length; k++) if (f[k] > f0 * 0.97 && f[k] < f0 * 1.03 && P[k] > pk) { pk = P[k]; pf = f[k]; }
    return [lvl(0.05, 0.3) - lvl(1.0, 1.5), Math.min(...h.slice(1).map((v) => db(v / top))), 1200 * Math.log2(pf / f0)];
  };
  const rings = [];
  for (const m of [57, 64, 69]) for (const st of [0.5, 0.9]) rings.push(steel(m, st));
  check(`the electric guitar rings like a steel string: ${Math.max(...rings.map((r) => r[0])).toFixed(0)} dB down after a second at most (real ~8), its 2nd-4th harmonics within ${(-Math.min(...rings.map((r) => r[1]))).toFixed(0)} dB a second in, in tune within ${Math.max(...rings.map((r) => Math.abs(r[2]))).toFixed(1)} cents`,
    Math.max(...rings.map((r) => r[0])) < 16 && Math.min(...rings.map((r) => r[1])) > -40 && Math.max(...rings.map((r) => Math.abs(r[2]))) < 3, rings);
}
{
  const calm = [];
  for (const st of [0.0, 0.5, 0.85, 1.0]) for (const sd of [1, 2, 3]) { const c = new Composer({ seed: sd, style: st, energy: 0.13 }); for (let i = 0; i < 24; i++) calm.push(...c.nextBar().events); }
  const bc = new Composer({ seed: 1, style: 0.85, energy: 0.6 });
  let busy = 0;
  for (let i = 0; i < 24; i++) for (const e of bc.nextBar().events) if (e.inst === "kick") busy = Math.max(busy, e.vel);
  const kicks = calm.filter((e) => e.inst === "kick").map((e) => Math.round(e.vel * 10) / 10);
  check(`low energy plays a quiet kit: a rim click, no snare, kicks no harder than ${Math.max(...kicks)} (a driving song's ${busy.toFixed(2)})`,
    kicks.length > 0 && !calm.some((e) => e.inst === "snare") && Math.max(...kicks) <= busy - 0.1);
}
{
  const rubs = [];
  let longNotes = 0, repeats = 0;
  for (let sd = 0; sd < 40; sd++) {
    const comp = new Composer({ seed: sd, style: (sd % 8) / 8, energy: 0.3 + (sd % 5) * 0.15 });
    comp.nextBar();
    const tonic = comp.song.mode === "major" ? comp.tonic : (comp.tonic + 9) % 12;
    for (const [name, phrase] of Object.entries(comp.song.phrases)) {
      phrase.forEach((notes, k) => {
        const prog = name[0] === "C" ? comp.song.bridge : comp.song.prog;      // the bridge's tune is over the bridge's chords
        const [degree, quality] = prog[k % prog.length];
        const chord = new Set(D.QUALITY[quality].slice(0, 4).map((x) => (degree + x) % 12));
        notes.forEach(([at, length, note], n) => {
          if (length >= 1 || at % 1 === 0) {
            longNotes++;
            if (chord.has(D.mod(note - tonic - 1, 12)) && !chord.has(D.mod(note - tonic, 12))) rubs.push([sd, name, k, note]);
          }
          if (note < 52 || note > 72) rubs.push([sd, name, k, note, "range"]);   // (each song its own register: E3 to C5)
          if (n >= 2 && notes[n - 1][2] === notes[n - 2][2] && notes[n - 1][2] === note) repeats++;
        });
      });
    }
  }
  check(`tunes rest on the chord: none of ${longNotes} long or on-the-beat notes rubs a semitone above a chord note; none stuck on one note`, !rubs.length && repeats === 0 && longNotes > 500, [rubs.slice(0, 5), repeats, longNotes]);
}
{
  const eng = new Engine(new Composer({ seed: 1 }));
  eng.pump(1000, 0.85);
  const d = eng.duck;
  check("the band ducks under the kick: down within 5 ms, back within a quarter second",
    d[1000 + Math.trunc(0.005 * SR)] > 0.95 && d[1000 + Math.trunc(0.12 * SR)] > 0.3 && d.length < 1000 + 0.25 * SR && d[d.length - 1] < 0.01);
  const a = bars(22, { style: 0.0, energy: 0.45 });
  const x = Float64Array.from(a.L.subarray(SR * 14), (v, i) => (v + a.R[SR * 14 + i]) / 2);
  const low = [], w = hann(4096), hop = 1024;
  for (let s = 0; s + 4096 <= x.length; s += hop) {
    const { P, f } = power(Float64Array.from(x.subarray(s, s + 4096), (v, i) => v * w[i]), 4096);
    let e = 0;
    for (let k = 0; k < P.length; k++) if (f[k] > 40 && f[k] < 110) e += P[k];
    low.push(e);
  }
  const punch = 10 * Math.log10(percentile(low, 95) / median(low));
  check(`the kick stands clear of the bass (the low end's peaks ${punch.toFixed(1)} dB over its usual level; real lo-fi ~9, the old mix 6)`, punch > 7.5);
}
{
  // the owner: "the kick is dominating too much in synthwave and night drive". The kick against the rest of the band,
  // by what each voice puts out: synthwave and night drive's sits below lo-fi's (it was 3 dB above it)
  const real = synth.render;
  const kickVsBand = (style, energy, which = "kick") => {
    let k = 0, rest = 0;
    synth.render = (inst, ...a) => { const y = real(inst, ...a); let e = 0;
      if (Array.isArray(y)) for (let i = 0; i < y[0].length; i++) e += (y[0][i] ** 2 + y[1][i] ** 2) / 2; else for (let i = 0; i < y.length; i++) e += y[i] ** 2;
      if (inst === which) k += e; else rest += e; return y; };
    for (const seed of [3, 8]) { const st = new D.Station({ seed, style, energy }); for (let b = 0; b < 16; b++) st.bar(); }
    synth.render = real;
    return 10 * Math.log10(k / rest);
  };
  const lofi = kickVsBand(0.0, 0.45), sw = kickVsBand(0.92, 0.6), nd = kickVsBand(1.0, 0.85);
  check(`the kick sits back in synthwave (${sw.toFixed(1)} dB under the band) and night drive (${nd.toFixed(1)}), below lo-fi's (${lofi.toFixed(1)})`,
    sw < lofi - 2 && nd < lofi - 3, [lofi, sw, nd]);
  // the owner: "it sounds like cymbals, they're really loud": it was synthwave's snare (its hissing room and clap),
  // the loudest voice in the band at -3 dB. It backs the band now
  const snSw = kickVsBand(0.92, 0.6, "snare"), snNd = kickVsBand(1.0, 0.85, "snare");
  check(`synthwave's snare backs the band (${snSw.toFixed(1)} dB; night drive ${snNd.toFixed(1)}; it was -3)`, snSw < -8 && snNd < -8, [snSw, snNd]);
}
{
  const quiet = bars(8, { seed: 3 }), loud = bars(8, { seed: 3, boost: 12 });
  const q = rmsDb(quiet.L.subarray(SR * 4)), l = rmsDb(loud.L.subarray(SR * 4));
  check(`boost: louder (${q.toFixed(1)} -> ${l.toFixed(1)} dBFS) and still never past full scale`, l > q + 5 && maxAbs(both(loud)) <= 0.97);
}
{
  // sheen: 0 is the dusty sound; 1 is the polished sound measured from
  // the "Time" mix: airy, wide, a held sub, denser, songs that sway
  const sd0 = tuneful({ style: 0.4, energy: 0.55, sheen: 1 }, 5, 22, 21);
  const dusty = bars(22, { seed: sd0, style: 0.4, energy: 0.55 }), shiny = bars(22, { seed: sd0, style: 0.4, energy: 0.55, sheen: 1 });
  const tail = (a) => ({ L: a.L.subarray(SR * 10), R: a.R.subarray(SR * 10) });
  const d = tail(dusty), sh = tail(shiny);
  const side = (a) => {                            // the mids' width: side against middle, 200 Hz-2 kHz
    const s3 = D.butter(2, [200, 2000], "band");
    const M = D.sosfilt(s3, Float64Array.from(a.L, (v, i) => (v + a.R[i]) / 2)), S2 = D.sosfilt(s3, Float64Array.from(a.L, (v, i) => (v - a.R[i]) / 2));
    return 10 * Math.log10(mean(Float64Array.from(S2, (v) => v * v)) / mean(Float64Array.from(M, (v) => v * v)));
  };
  const airD = bandShare(d.L, 6000, SR), airS = bandShare(sh.L, 6000, SR);
  check(`sheen 1 is airy but never shrill (${(airD * 100).toFixed(3)}% -> ${(airS * 100).toFixed(3)}% of it above 6 kHz; the "Time" mix 0.11-0.34%), wide (mids ${side(d).toFixed(1)} -> ${side(sh).toFixed(1)} dB side to middle; the mix -5 to -13) and denser (${rmsDb(both(d)).toFixed(1)} -> ${rmsDb(both(sh)).toFixed(1)} dBFS)`,
    airS > airD * 4 && airS < 0.006 && side(sh) > -10 && side(sh) > side(d) + 4 && rmsDb(both(sh)) > rmsDb(both(d)) + 2 && maxAbs(both(shiny)) <= 0.97 && both(shiny).every(Number.isFinite));
  let sway = 0, songs = 0;
  const held = { 0: [], 1: [] };
  for (let sd = 0; sd < 12; sd++) {
    const c = new Composer({ seed: sd, style: 0.4, energy: 0.55, sheen: 1 });
    let last = null;
    for (let i = 0; i < 100; i++) {
      const b = c.nextBar();
      if (c.song !== last) { last = c.song; songs++; sway += c.song.vamp; }
      if (c.song.vamp && c.section.kind === "groove") {
        const i2 = c.barInSection - 1, deg = c.section.prog[Math.floor(i2 / 2) % 2][0];
        const root = (c.song.mode === "major" ? c.tonic : (c.tonic + 9) % 12) + deg;
        const first = b.events.filter((e) => e.inst === "bass").sort((x, y) => x.t - y.t)[0];
        if (first && D.mod(first.note - root, 12) !== 0 && !(c.section.leadsTo !== null && i2 === c.section.bars - 1)) sway = -999;
      }
    }
  }
  for (const shv of [0, 1]) for (let sd = 0; sd < 24; sd++) {   // (24 songs: a dozen is too few to tell a rhythm from luck)
    const c = new Composer({ seed: sd, style: 0.4, energy: 0.55, sheen: shv });
    for (let i = 0; i < 100; i++) { const b = c.nextBar(); for (const e of b.events) if (e.inst === "bass") held[shv].push(e.dur / (b.seconds / 4)); }
  }
  const hold0 = mean(held[0]), hold1 = mean(held[1]);
  check(`with sheen, songs sway between two chords (${sway} of ${songs}); the bass keeps its rhythm (${hold0.toFixed(2)} -> ${hold1.toFixed(2)} beats a note)`,
    sway > songs * 0.4 && Math.abs(hold1 - hold0) < 0.2, [sway, songs, hold0, hold1]);
}
{
  // the balance, as heard (K-weighted, as loudness meters weigh it): the bass is a backing under the chords and the tune,
  // never the loudest thing (it was, by 5-6 dB: "a single note for a whole note ... it drowns out the harmony")
  const shelfK = (() => { const A = Math.pow(10, 4 / 40), w = (2 * Math.PI * 1500) / SR, c = Math.cos(w), al = (Math.sin(w) / 2) * Math.SQRT2, q = 2 * Math.sqrt(A) * al, a0 = A + 1 - (A - 1) * c + q;
    return [[(A * (A + 1 + (A - 1) * c + q)) / a0, (-2 * A * (A - 1 + (A + 1) * c)) / a0, (A * (A + 1 + (A - 1) * c - q)) / a0], [1, (2 * (A - 1 - (A + 1) * c)) / a0, (A + 1 - (A - 1) * c - q) / a0]]; })();
  const heard = (x) => { const y = D.sosfilt(D.butter(2, 38, "high"), D.lfilter(shelfK[0], shelfK[1], x)); return 10 * Math.log10(mean(Float64Array.from(y, (v) => v * v)) + 1e-20); };
  const realRender = synth.render, groups = { bass: ["bass"], chords: ["felt", "organ", "poly", "guitar", "pad"], tune: ["lead", "eguitar"] };
  const share = {};
  for (const [style, seed] of [[0.0, tuneful({ style: 0.0, energy: 0.5, sheen: 0.5 }, 6, 16, 3)], [0.4, tuneful({ style: 0.4, energy: 0.5, sheen: 0.5 }, 6, 16, 21, ["lead", "eguitar"])]]) {
    const run = (muted) => {
      synth.render = (inst, ...a) => { const y = realRender(inst, ...a); return muted.includes(inst) ? new Float64Array(y.length) : y; };
      const x = bars(16, { seed, style, energy: 0.5, sheen: 0.5 });
      synth.render = realRender;
      return x.L.subarray(SR * 12);
    };
    const full = run([]), whole = heard(full);
    for (const [g, insts] of Object.entries(groups)) {
      const w = run(insts);
      share[`${g}@${style}`] = heard(Float64Array.from(full, (v, i) => v - w[i])) - whole;
    }
  }
  const under = share["bass@0"] < share["chords@0"] - 1 && share["bass@0.4"] < share["chords@0.4"] - 1 && share["bass@0.4"] < share["tune@0.4"] - 1;
  check(`the bass is a backing, under the harmony and the tune (as heard, dB from the whole: lo-fi bass ${share["bass@0"].toFixed(1)}, chords ${share["chords@0"].toFixed(1)}; chillwave bass ${share["bass@0.4"].toFixed(1)}, chords ${share["chords@0.4"].toFixed(1)}, tune ${share["tune@0.4"].toFixed(1)})`,
    under, share);
}
{
  // breaths, gasps and moans: their own layer, from measured averages (never a recording); the breath dial changes
  // nothing else (every seed composes the same music), and at 0 there are none
  const G = ["breath", "gasp", "moan"];
  let same = true, none = true;
  const counts = { breath: 0, gasp: 0, moan: 0 }, leads = [];
  for (const sd of [21, 3]) {
    const a = new Composer({ seed: sd, style: 0.4, energy: 0.55, sheen: 0.5, breath: 0 }), b = new Composer({ seed: sd, style: 0.4, energy: 0.55, sheen: 0.5, breath: 0.6 });
    let clock = 0;
    for (let i = 0; i < 60; i++) {
      const x = a.nextBar(), y = b.nextBar();
      if (x.events.some((e) => G.includes(e.inst))) none = false;
      if (JSON.stringify(x.events) !== JSON.stringify(y.events.filter((e) => !G.includes(e.inst)))) same = false;
      const tune = y.events.filter((e) => e.pan === 0.12 && !G.includes(e.inst)).map((e) => clock + e.t);
      for (const e of y.events) if (G.includes(e.inst)) { counts[e.inst]++; leads.push([clock + e.t, e.dur]); }
      clock += y.seconds;
    }
  }
  const data = D.gestures.DATA, fams = [...data.breath.families, ...data.moan.families].map((f) => f.count);
  const real = synth.render, rmsOn = (insts) => {
    synth.render = (inst, ...a) => { const y = real(inst, ...a); return insts.includes(inst) ? y : new Float64Array(y.length); };
    const x = bars(14, { seed: 21, style: 0.4, energy: 0.55, sheen: 1, breath: 0.35 }).L.subarray(SR * 6);
    synth.render = real;
    const act = x.filter((v) => Math.abs(v) > 2e-4);
    return rmsDb(act);
  };
  const lc = new Composer({ seed: 21, style: 0.4, energy: 0.55, sheen: 1 }); lc.nextBar();
  const her = rmsOn(lc.song.leads), them = rmsOn(G);   // (the song's own tune)
  const y = D.gestures.render("moan", 69, 1.1, 1, { seed: 3 });
  check(`breaths, gasps and moans: none at 0, the music unchanged with them (${counts.breath} breaths, ${counts.gasp} gasps, ${counts.moan} moans in 120 bars), ${(her - them).toFixed(1)} dB under the tune, made from averages of ${Math.min(...fams)} or more recordings`,
    none && same && counts.breath > 10 && counts.gasp > 2 && her - them > 4 && her - them < 13 && Math.min(...fams) >= 10 && y.every(Number.isFinite), [none, same, counts, her - them, fams]);
}
{
  // the person in the room (vocal.js): its voices (the hum, the whistle, the choir) clean and quick, the hum a hum (its body near 270 Hz, the closed lips' notch near
  // 1 kHz); songs have it now and then, and it doesn't always carry the tune
  const V = D.vocal;
  for (const k of V.KINDS) for (const note of [48, 60, 72]) synth.render(k, note, 0.2, 0.6, 0.3, 0.5, 0, { seed: 4 });   // (each note's held moan is made once: as a song goes)
  const t0 = Date.now();
  let clean = true, secs = 0; const levels = {};
  for (const k of V.KINDS) for (const note of [48, 60, 72]) {
    const x = synth.render(k, note, 1, 0.6, 0.3, 0.5, 0, { seed: 4 });
    secs += x.length / SR; clean = clean && x.every(Number.isFinite) && maxAbs(x) <= 0.97;
    levels[k] = Math.max(levels[k] ?? -99, rmsDb(x));
  }
  const speed = secs / ((Date.now() - t0) / 1000), N = 32768, x = synth.render("hum", 48, 1.2, 0.6, 0.3, 0.5, 0, { seed: 4 });
  const re = new Float64Array(N), im = new Float64Array(N), w = hann(N), a = Math.trunc(0.25 * SR);
  for (let i = 0; i < N; i++) re[i] = (x[a + i] || 0) * w[i];
  D.fft(re, im, false);
  const band = (lo, hi) => { let p = 0; for (let k = Math.round((lo * N) / SR); k <= Math.round((hi * N) / SR); k++) p += re[k] * re[k] + im[k] * im[k]; return 10 * Math.log10(p + 1e-30); };
  const notch = band(240, 300) - band(980, 1080);
  const kinds = {}, roles = new Set(); let songs = 0, withVox = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const c = new D.Composer({ seed, style: 0.12, energy: 0.65, sheen: 0.2 });
    for (let b = 0; b < 30; b++) c.nextBar();
    songs++;
    if (c.song.vox) { withVox++; kinds[c.song.vox.kind] = 1; if (c.song.vox.kind === "hum") roles.add(c.song.vox.role); }
  }
  // the choir sings its vowel (an "ah" opens up 600-1300 Hz that an "oo" keeps closed), as several people: they come in gently
  const spec = (v) => { const y = synth.render("vowels", 57, 1.5, 0.6, 0.3, 0.5, 0, { seed: 4, vowel: v, singers: 4 }), M = 16384, re2 = new Float64Array(M), im2 = new Float64Array(M), w2 = hann(M), a2 = Math.trunc(0.6 * SR);
    for (let i = 0; i < M; i++) re2[i] = (y[a2 + i] || 0) * w2[i];
    D.fft(re2, im2, false);
    const b2 = (lo, hi) => { let p = 0; for (let k = Math.round((lo * M) / SR); k <= Math.round((hi * M) / SR); k++) p += re2[k] * re2[k] + im2[k] * im2[k]; return 10 * Math.log10(p + 1e-30); };
    const ms = (t0, t1) => { let p = 0; for (let i = Math.trunc(t0 * SR); i < Math.trunc(t1 * SR); i++) p += y[i] * y[i]; return 10 * Math.log10(p / ((t1 - t0) * SR) + 1e-30); };
    return [b2(600, 1300) - b2(180, 420), ms(0.6, 1.0) - ms(0, 0.06)]; };
  const [ah, ahIn] = spec("ah"), [oo] = spec("oo"), open = ah - oo;
  check(`the person in the room: ${V.KINDS.length} voices clean (${Object.entries(levels).map(([k, v]) => k + " " + v.toFixed(0)).join(", ")} dB), ${speed.toFixed(0)} times real time; the hum ${notch.toFixed(0)} dB lower at 1 kHz than at its 270 Hz body; ${withVox} of ${songs} songs have one (${Object.keys(kinds).join(", ")}), the hum ${[...roles].join(", ")}; the choir's "ah" ${open.toFixed(0)} dB more open than its "oo", easing in (${ahIn.toFixed(0)} dB in its first 60 ms)`,
    clean && speed > 20 && Object.values(levels).every((v) => v > -40 && v < -12) && notch > 15 && withVox > 4 && withVox < songs && Object.keys(kinds).every((k) => V.KINDS.includes(k)) && kinds.hum && roles.size >= 2 && open > 6 && ahIn > 6,
    [clean, speed, levels, notch, open, ahIn, withVox, kinds, [...roles]]);
}
{
  // the countermelody: in some songs, when a tune comes round again, a second line plays with it: on the chord's
  // tones, a third or sixth under the tune where they meet (never a unison, fifth or second's rub), mostly moving
  // against it; named on the label; and the rest of the song plays the same with it or without (its own randomness)
  const mod12 = (a) => ((a % 12) + 12) % 12, LEADS = ["felt", "guitar", "organ", "eguitar", "lead", "jazzsax", "orch"];
  let songs = 0, withCm = 0, notes = 0, good = 0, bad = 0, moves = 0, against = 0, named = false;
  const play = (off) => {
    const orig = D.Composer.prototype.countermelody, bars = [];
    if (off) D.Composer.prototype.countermelody = () => [];
    for (let seed = 1; seed <= 16; seed++) {
      const c = new D.Composer({ seed, style: 0.45, energy: 0.5 }), seen = new Set();
      for (let b = 0; b < 120; b++) {
        const bar = c.nextBar(), song = c.song, beat = 60 / c.tempo, C = song.cm, mine = (e) => C && e.inst === C.inst && e.pan === -0.25;
        bars.push(bar.events.filter((e) => !mine(e)).map((e) => `${e.inst}${e.note}@${e.t.toFixed(4)}`).join(","));
        if (off) continue;
        seen.add(song);   // (a song decides on its countermelody at its first tune)
        const cm = bar.events.filter(mine), tune = bar.events.filter((e) => LEADS.includes(e.inst) && e.pan === 0.12);
        if (cm.length && bar.label.includes("countermelody")) named = true;
        let prev = null, prevT = null;
        for (const x of cm) {
          const on = tune.filter((t) => t.t <= x.t + 0.03 && t.t + t.dur > x.t + 0.03).pop() || tune.find((t) => t.t > x.t && t.t < x.t + beat);
          if (!on) { prev = x.note; continue; }
          notes++;
          const iv = mod12(on.note - x.note);
          if ([3, 4, 8, 9].includes(iv)) good++;
          if ([0, 7, 1, 2, 10, 11].includes(iv)) bad++;
          if (prev !== null && prevT !== null && on.note !== prevT && x.note !== prev) { moves++; if (Math.sign(x.note - prev) !== Math.sign(on.note - prevT)) against++; }
          prev = x.note; prevT = on.note;
        }
      }
      if (!off) for (const song of seen) { songs++; if (song.cm) withCm++; }
    }
    D.Composer.prototype.countermelody = orig;
    return bars;
  };
  const a = play(false), b = play(true), same = a.every((x, k) => x === b[k]);
  check(`countermelody: in ${withCm} of ${songs} songs; ${(100 * good / notes).toFixed(0)}% of ${notes} notes a third or sixth under the tune, ${bad} a unison, fifth or rub; ${(100 * against / moves).toFixed(0)}% of its moves against the tune; named; the song the same without it`,
    withCm >= songs * 0.25 && withCm <= songs * 0.7 && notes > 200 && good / notes > 0.9 && bad === 0 && against / moves > 0.55 && named && same, { withCm, songs, good, notes, bad, against, moves, named, same });
}
{
  // meters: most songs in four, some a 12/8 shuffle (each beat in three), at the gentle end now and then a waltz or five, rarely 7/8,
  // 9/8 or 6/8; some a 3+3+2 groove;
  // a bar is that many beats long, the kick starts it, the hats sit on the meter's grid, and it all plays clean
  const P = D.PRESETS.chillhop, seen = {}; let fits = true, grid = true;
  for (let seed = 1; seed <= 40; seed++) {
    const c = new D.Composer({ seed, style: P[0], energy: P[1], sheen: P[2], twist: P[3] });
    for (let b = 0; b < 12; b++) {
      const bar = c.nextBar(), beat = 60 / c.tempo, n = { "3/4": 3, "5/4": 5, "7/8": 3.5, "9/8": 3, "6/8": 2 }[bar.meter] || 4;
      if (b === 0) (seen[bar.meter] = seen[bar.meter] || []).push(seed);
      if (bar.meter === "3+3+2") { const kk = bar.events.filter((e) => e.inst === "kick").map((e) => e.t / beat); grid = grid && (!kk.length || kk.some((t) => Math.abs(t - 1.5) < 0.05)); }
      fits = fits && Math.abs(bar.seconds - n * beat) < 1e-6 && bar.events.every((e) => e.t >= 0 && e.t < bar.seconds);
      const unit = ["12/8", "9/8", "6/8"].includes(bar.meter) ? beat / 3 : beat / 2;
      if (bar.meter !== "4/4") for (const e of bar.events) if (e.inst === "hat" || e.inst === "kick") grid = grid && Math.abs(e.t / unit - Math.round(e.t / unit)) < 0.02 / unit + 0.01;
    }
  }
  const N = { "3/4": 3, "5/4": 5, "7/8": 3.5, "9/8": 3, "6/8": 2 }, U = { "12/8": 3, "9/8": 3, "6/8": 3 };
  for (const m of ["7/8", "3+3+2", "9/8", "6/8"]) {                // (the rare ones: the first found; 9/8 and 6/8 each beat in three)
    for (let seed = 41; !seen[m] && seed < 900; seed++) {
      const c = new D.Composer({ seed, style: P[0], energy: P[1], sheen: P[2], twist: P[3] });
      if (c.nextBar().meter !== m) continue;
      seen[m] = [seed];
      for (let b = 0; b < 8; b++) {
        const bar = c.nextBar(), beat = 60 / c.tempo, unit = beat / (U[m] || 2);
        fits = fits && Math.abs(bar.seconds - (N[m] || 4) * beat) < 1e-6 && bar.events.every((e) => e.t >= 0 && e.t < bar.seconds);
        for (const e of bar.events) if (e.inst === "hat" || e.inst === "kick") grid = grid && Math.abs(e.t / unit - Math.round(e.t / unit)) < 0.02 / unit + 0.01;
      }
    }
  }
  let clean = true;
  for (const m of ["3/4", "5/4", "12/8", "7/8", "3+3+2", "9/8", "6/8"]) {
    const st = new D.Station({ seed: seen[m][0], style: P[0], energy: P[1], sheen: P[2], twist: P[3] });
    for (let b = 0; b < 10; b++) { const [l] = st.bar(); clean = clean && l.every(Number.isFinite) && maxAbs(l) <= 0.97; }
    clean = clean && st.state().label.includes(`(${m})`);
  }
  check(`meters: ${Object.entries(seen).map(([m, v]) => `${m} ${v.length}`).join(", ")} of 40 chillhop songs (7/8 the first of the rare ones found); bars the meter's length, kicks and hats on its grid, clean, named`,
    ["4/4", "3/4", "12/8", "5/4", "7/8", "3+3+2", "9/8", "6/8"].every((m) => seen[m]) && seen["4/4"].length > 20 && fits && grid && clean, [seen, fits, grid, clean]);
}
{
  // the orchestra: twelve instruments as points in one space of numbers (orchestra.js), measured from many recordings;
  // every one plays clean near the house level, a blend sits between its ends, and a recipe is its vector
  const O = D.orchestra, N = 16384;
  const centroid = (x) => {
    const re = new Float64Array(N), im = new Float64Array(N), w = hann(N), a = Math.trunc(0.3 * SR);
    for (let i = 0; i < N; i++) re[i] = (x[a + i] || 0) * w[i];
    D.fft(re, im, false);
    let num = 0, den = 0;
    for (let k = 1; k < N / 2; k++) { const p = re[k] * re[k] + im[k] * im[k]; num += Math.log2((k * SR) / N) * p; den += p; }
    return num / den;                                // octaves (log2 Hz), power-weighted
  };
  let clean = true; const levels = [], t0 = Date.now(); let secs = 0;
  for (const name of O.NAMES) {
    const r = O.RECIPES[name], note = Math.round((r.regLow + r.regHigh) / 2), x = synth.render(name, note, 1.5, 0.6, 0);
    secs += x.length / SR; clean = clean && x.every(Number.isFinite) && maxAbs(x) <= 0.97;
    levels.push(rmsDb(x.subarray(Math.trunc(0.4 * SR), Math.trunc(1.4 * SR))));
  }
  const speed = secs / ((Date.now() - t0) / 1000);
  const cello = centroid(synth.render("cello", 50, 1.5, 0.6, 0)), bone = centroid(synth.render("trombone", 50, 1.5, 0.6, 0));
  const half = centroid(synth.render("orch", 50, 1.5, 0.6, 0, 0, 0, { timbre: { cello: 0.5, trombone: 0.5 } }));
  const between = (half - cello) * (half - bone) < 0;
  const same = JSON.stringify(O.vector(O.timbre(O.vector("cello")))) === JSON.stringify(O.vector("cello"))
    && O.vector("cello").length === O.VECTOR_LENGTH && O.NAMES.every((n) => O.RECIPES[n].n >= 10);
  const soft = rmsDb(synth.render("trumpet", 64, 1, 0.2, 0)), loud = rmsDb(synth.render("trumpet", 64, 1, 0.9, 0));
  check(`the orchestra: ${O.NAMES.length} instruments clean at ${Math.min(...levels).toFixed(0)} to ${Math.max(...levels).toFixed(0)} dB, half cello half trombone between them (${(2 ** cello).toFixed(0)} / ${(2 ** half).toFixed(0)} / ${(2 ** bone).toFixed(0)} Hz centroid), a recipe is its vector, louder played louder, ${speed.toFixed(0)} times real time`,
    O.NAMES.length === 12 && clean && Math.min(...levels) > -24 && Math.max(...levels) < -15 && between && same && loud - soft > 6 && speed > 10,
    [clean, levels, cello, half, bone, same, soft, loud, speed]);
}
{
  // played as jazz, on any instrument: it scoops up into the note (starts flat), and a loud one growls (a hum beating
  // against the tone: sidebands 25-40 Hz from the fundamental); a plain note does neither
  const O = D.orchestra, f0 = 440 * Math.pow(2, (52 - 69) / 12), N = 4096;
  const pitch = (x, t) => {                            // cents from f0: the strongest peak near it, 85 ms window
    const re = new Float64Array(N), im = new Float64Array(N), w = hann(N), a = Math.trunc(t * SR);
    for (let i = 0; i < N; i++) re[i] = (x[a + i] || 0) * w[i];
    const M = 1 << 17, R = new Float64Array(M), I = new Float64Array(M); R.set(re); D.fft(R, I, false);
    let best = 0, bk = 0;
    for (let k = Math.floor((f0 * 0.9 * M) / SR); k < (f0 * 1.1 * M) / SR; k++) { const p = R[k] * R[k] + I[k] * I[k]; if (p > best) { best = p; bk = k; } }
    return 1200 * Math.log2((bk * SR) / M / f0);
  };
  const side = (x) => {                                // dB: the strongest sideband 15-45 Hz above f0, against f0
    const n = 1 << 16, re = new Float64Array(n), im = new Float64Array(n), w = hann(n), a = Math.trunc(0.5 * SR);
    for (let i = 0; i < n; i++) re[i] = (x[a + i] || 0) * w[i];
    D.fft(re, im, false);
    const p = (lo, hi) => { let m = 0; for (let k = Math.floor((lo * n) / SR); k < (hi * n) / SR; k++) m = Math.max(m, re[k] * re[k] + im[k] * im[k]); return m; };
    return 10 * Math.log10(p(f0 + 15, f0 + 45) / p(f0 - 3, f0 + 3));
  };
  const plain = O.render(52, 2.2, 0.95, { timbre: "tenorsax", seed: 2 }), jazz = O.render(52, 2.2, 0.95, { timbre: "tenorsax", seed: 2, play: "jazz", scoopChance: 1 });
  const soft = O.render(52, 2.2, 0.3, { timbre: "violin", seed: 2, play: "jazz" });
  const scoop = pitch(jazz, 0), steady = pitch(plain, 0), sj = side(jazz), sp = side(plain), ss = side(soft);
  check(`played as jazz: a scoop up into the note (${scoop.toFixed(0)} cents at its start, plain ${steady.toFixed(0)}), a growl when loud (sidebands ${sj.toFixed(0)} dB, plain ${sp.toFixed(0)}, soft ${ss.toFixed(0)}), on any instrument`,
    scoop < -6 && Math.abs(steady) < 8 && sj - sp > 10 && sj - ss > 10 && O.RECIPES.tenorsax && jazz.every(Number.isFinite),
    [scoop, steady, sj, sp, ss]);
  // and in songs: a lo-fi song's tune now and then, a city pop song's some of the time, on the tenor played as jazz
  const sax = (o) => { for (let seed = 1; seed <= 20; seed++) { const c = new Composer({ seed, ...o, energy: 0.45 }); for (let b = 0; b < 40; b++)
    if (c.nextBar().events.some((e) => e.inst === "jazzsax" || e.opt && e.opt.timbre && e.opt.timbre.tenorsax > 0.5)) return true; } return false; };
  const high = synth.render("jazzsax", 88, 0.5, 0.6, 0);
  check("the tenor sax takes the tune in some songs (lo-fi, city pop), kept in its range",
    sax({ style: 0.1 }) && sax({ style: 0.5, flavour: "city" }) && high.every(Number.isFinite) && maxAbs(high) > 0.01);
  // lo-fi's orchestra sits in the background (soft: warmer, quieter); the instruments recorded played straight get a
  // player's vibrato from the composer, the recipes staying as measured
  const vPlain = O.render(69, 1.5, 0.6, { timbre: "violin", seed: 1 }), vSoft = O.render(69, 1.5, 0.6, { timbre: "violin", seed: 1, soft: true });
  let orchEvs = 0, nSoft = 0, vib = 0, straight = 0;
  for (let seed = 1; seed <= 40 && orchEvs < 200; seed++) {
    const c = new Composer({ seed, style: 0.1, energy: 0.5 });
    for (let i = 0; i < 12; i++) for (const e of c.nextBar().events) if (e.inst === "orch" && e.opt) {
      orchEvs++; nSoft += !!e.opt.soft;
      if (["violin", "cello", "oboe", "clarinet", "horn"].includes(c.song.orch && c.song.orch.main)) { straight++; vib += e.opt.vibrato > 0; }
    }
  }
  check(`orchestra in lo-fi's background: softer (${rmsDb(vSoft).toFixed(1)} vs ${rmsDb(vPlain).toFixed(1)} dB) and warmer (${Math.round(centroid(vSoft))} vs ${Math.round(centroid(vPlain))} Hz), ${nSoft}/${orchEvs} lo-fi notes soft; a player's vibrato on ${vib}/${straight} notes of the instruments recorded straight, the recipes as measured`,
    rmsDb(vSoft) < rmsDb(vPlain) - 1 && centroid(vSoft) < centroid(vPlain) && orchEvs > 0 && nSoft === orchEvs && straight > 0 && vib === straight
      && O.RECIPES.violin.vibDepth === 0,
    [rmsDb(vSoft), rmsDb(vPlain), centroid(vSoft), centroid(vPlain), orchEvs, nSoft, vib, straight]);
}
{
  // the ensemble (always on; 0 here, for the test, leaves it out): each song draws a line-up from weird.js, by section, and the music the
  // composer writes is the same note for note (the ensemble has its own randomness)
  const W = new Set(D.weird.KINDS), plan = (band) => { const c = new Composer({ seed: 5, style: 0.3, energy: 0.6, band }), out = [], used = new Set(); let stut = 0;
    for (let i = 0; i < 160; i++) { const b = c.nextBar(); stut += b.stutter ? 1 : 0; for (const e of b.events) { if (W.has(e.inst)) used.add(e.inst); else out.push([e.inst, e.note, e.t.toFixed(6), e.vel.toFixed(6)].join()); } }
    return { out: out.join("|"), used, stut }; };
  const off = plan(0), on = plan(1);
  const kinds = new Set();
  for (let seed = 1; seed <= 6; seed++) { const c = new Composer({ seed, style: seed / 6, energy: 0.6, band: 1 }); for (let i = 0; i < 120; i++) for (const e of c.nextBar().events) if (W.has(e.inst)) kinds.add(e.inst); }
  const t0 = Date.now(); let ok = true, secs = 0;
  const st = new D.Station({ seed: 13, style: 0.9, energy: 0.65 });
  for (let i = 0; i < 16; i++) { const [l, r] = st.bar(); secs += l.length / SR; ok = ok && l.every(Number.isFinite) && maxAbs(l) <= 0.97 && maxAbs(r) <= 0.97; }
  const x = secs / ((Date.now() - t0) / 1000);
  check(`the ensemble: none without it, the music unchanged with it, ${kinds.size} of ${W.size} sounds heard in six songs, clean, ${x.toFixed(1)} times real time with all of it`,
    off.used.size === 0 && off.stut === 0 && on.used.size >= 4 && off.out === on.out && kinds.size >= 14 && ok && x > 2.5, [off.used.size, on.used.size, kinds.size, off.out === on.out, ok, x]);
}
{
  const st = new D.Station({ seed: 8, style: 0.2 });
  st.bar();
  const fresh = st.set({ mood: "fall" }), again = st.set({ mood: "fall" }), dial = st.set({ style: 0.3 });
  st.bar();
  check("a station: a new season starts a new song (and says so); the same one again or a dial move doesn't", fresh && !again && !dial && st.state().label.includes("· fall ·"));
  const t0 = Date.now();
  let secs = 0;
  for (let i = 0; i < 8; i++) secs += st.bar()[0].length / SR;
  const x = secs / ((Date.now() - t0) / 1000);
  check(`faster than real time, with room to spare (${x.toFixed(1)} times here)`, x > 3, x);
}

{
  // past synthwave, four flavours, each its own: chiptune only the console's voices; vaporwave slowed and pitched
  // down; darkwave the wavefolder bass; dubstep at 140, half-time, the wobble and growl in its drops
  const insts = (preset, bars = 60) => { const st = new D.Station({ seed: 3 }); st.set({ preset }); const got = new Set(); let tempo = 0, ok = true;
    const real = synth.render; synth.render = (k, ...a) => { got.add(k); return real(k, ...a); };
    for (let b = 0; b < bars; b++) { const [l] = st.bar(); tempo = st.state().tempo; ok = ok && l.every(Number.isFinite) && maxAbs(l) <= 0.97; }
    synth.render = real; return { got, tempo, ok, label: st.state().label }; };
  const chip = insts("chiptune"), vapor = insts("vaporwave"), dark = insts("darkwave"), dub = insts("dubstep");
  const CHIP = new Set(["chiplead", "chiparp", "chitri", "chiwbass", "chipwave", "chipbell", "chipsweep", "chiptom", "chinoise", "chihat", "chikick"]);
  check(`flavours: chiptune all console voices (${Math.round(chip.tempo)} BPM), vaporwave slowed (${Math.round(vapor.tempo)}), darkwave's own bass (${Math.round(dark.tempo)}), dubstep's drop basses traded at ${Math.round(dub.tempo)}; all clean and named`,
    [...chip.got].every((k) => CHIP.has(k)) && chip.got.has("chiparp") && chip.tempo > 120 && vapor.tempo < 85 && (dark.got.has("folder") || dark.got.has("pickbass"))
    && ["wobble", "growl", "reese", "talker"].filter((k) => dub.got.has(k)).length >= 2 && dub.tempo >= 138 && dub.tempo <= 142
    && [chip, vapor, dark, dub].every((x) => x.ok) && chip.label.startsWith("chiptune") && dub.label.startsWith("dubstep"),
    [[...chip.got], chip.tempo, vapor.tempo, [...dark.got].includes("folder"), [...dub.got], dub.tempo]);
}
{
  // the two newest: drum & bass, a breakbeat at 172-176 over a band at half that (the label says what the feet feel),
  // the sub or a reese rolling under it; city pop at 104-118, the slap bass, the DX7, brass stabs
  const run = (preset, bars = 64) => { const st = new D.Station({ seed: 5 }); st.set({ preset }); const got = new Set(); let ok = true, kicks = 0, secs = 0;
    const real = synth.render; synth.render = (k, ...a) => { got.add(k); return real(k, ...a); };
    for (let b = 0; b < bars; b++) { const [l] = st.bar(); secs += l.length / SR; ok = ok && l.every(Number.isFinite) && maxAbs(l) <= 0.97; }
    synth.render = real; return { got, ok, label: st.state().label, tempo: st.state().tempo }; };
  const dnb = run("dnb"), city = run("citypop"), bpm = (x) => Number((x.label.match(/(\d+) BPM/) || [])[1]);
  check(`drum & bass at ${bpm(dnb)} BPM (the band at ${Math.round(dnb.tempo)}) with ${["dubsub", "reese"].filter((k) => dnb.got.has(k)).join(", ")}; city pop at ${bpm(city)} with ${["slapbass", "brass", "besselkeys"].filter((k) => city.got.has(k)).join(", ")}; both clean and named`,
    dnb.ok && city.ok && bpm(dnb) >= 172 && bpm(dnb) <= 176 && dnb.label.startsWith("drum & bass") && (dnb.got.has("dubsub") || dnb.got.has("reese"))
    && bpm(city) >= 104 && bpm(city) <= 118 && city.label.startsWith("city pop") && ["slapbass", "brass", "besselkeys"].every((k) => city.got.has(k)),
    [dnb.label, [...dnb.got], city.label, [...city.got]]);
}
{
  // otherwave: no drums and no bass at all; the throat sings one harmonic of the drone (the overtone path), xeno
  // percussion (modal drums, bars, bowls) plays Euclid and Fibonacci rhythms; 88-100 BPM, clean, named
  const st = new D.Station({ seed: 9 }); st.set({ preset: "otherwave" }); const got = new Set(), sung = new Set(); let ok = true;
  const real = synth.render; synth.render = (k, ...a) => { got.add(k); if (k === "throat") for (const [, h] of (a.find((o) => o && o.path) || {}).path || []) sung.add(h); return real(k, ...a); };
  for (let b = 0; b < 64; b++) { const [l] = st.bar(); ok = ok && l.every(Number.isFinite) && maxAbs(l) <= 0.97; }
  synth.render = real;
  const label = st.state().label, bpm = Number((label.match(/(\d+) BPM/) || [])[1]);
  const banned = ["kick", "snare", "hat", "rim", "shaker", "bass", "folder", "dubkick", "dubsnare"].filter((k) => got.has(k));
  // the throat's sung harmonic: on a C2 drone asked for the 8th, that overtone stands well over its neighbours
  const f0 = D.midiHz(36), [tl] = D.weird.render("throat", 36, 1.2, 1, { path: [[0, 8]], beat: 0.5, seed: 3 }), seg = tl.subarray(Math.floor(SR * 0.4), Math.floor(SR * 1.0));
  const mag = (f) => { let re = 0, im = 0; for (let n = 0; n < seg.length; n++) { const p = (2 * Math.PI * f * n) / SR, w = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (seg.length - 1)); re += seg[n] * w * Math.cos(p); im += seg[n] * w * Math.sin(p); } return Math.hypot(re, im); };
  const peak = mag(8 * f0), side = Math.max(mag(7 * f0), mag(9 * f0));
  // with taste: only harmonics that belong to the chord (never the 7th, 11th or 13th: the owner found those sour)
  const sour = [...sung].filter((h) => ![3, 4, 6, 8, 9, 10, 12, 16].includes(h));
  check(`otherwave at ${bpm} BPM with ${[...got].filter((k) => ["throat", "xeno", "theremin", "lissajous", "phaselead", "bell"].includes(k)).join(", ")}; no ${banned.length ? banned.join(", ") : "drums or bass"}; the throat's 8th harmonic ${(20 * Math.log10(peak / side)).toFixed(0)} dB over its neighbours; it sings harmonics ${[...sung].sort((a, b) => a - b).join(" ")}`,
    ok && label.startsWith("otherwave") && bpm >= 88 && bpm <= 100 && got.has("throat") && got.has("xeno") && !banned.length && peak > side * 4 && sung.size >= 3 && !sour.length,
    [label, [...got], banned, sour]);
}
{
  // the smooth five: each named, clean, at its tempo (the feet's, from the label), with its own voices and without what it leaves out
  const run = (preset, seed = 4) => { const st = new D.Station({ seed }); st.set({ preset }); const got = new Set(); let ok = true;
    const real = synth.render; synth.render = (k, ...a) => { got.add(k); return real(k, ...a); };
    for (let b = 0; b < 72; b++) { const [l] = st.bar(); ok = ok && l.every(Number.isFinite) && maxAbs(l) <= 0.97; }
    synth.render = real; const label = st.state().label; return { got, ok, label, bpm: Number((label.match(/(\d+) BPM/) || [])[1]) }; };
  const SPEC = {
    kosmische: { name: "kosmische", bpm: [112, 124], has: ["seq"], not: ["snare", "hat", "bass"] },
    dubtechno: { name: "dub techno", bpm: [116, 122], has: ["dubchord", "dubsub", "kick"], not: ["bass", "lead", "felt", "harp"] },
    pulse: { name: "pulse", bpm: [100, 112], has: ["marimba", "felt"], not: ["kick", "snare", "hat", "bass"] },
    balearic: { name: "balearic", bpm: [98, 108], has: ["guitar", "conga", "shaker", "fretless"], not: ["snare", "bass"] },
    futuregarage: { name: "future garage", bpm: [132, 140], has: ["vowels", "kick", "snare", "hat"], not: ["bass"] },
  };
  const res = Object.fromEntries(Object.keys(SPEC).map((k) => [k, run(k)]));
  const bad = Object.entries(SPEC).filter(([k, x]) => { const r = res[k];
    return !(r.ok && r.label.startsWith(x.name) && r.bpm >= x.bpm[0] && r.bpm <= x.bpm[1] && x.has.every((i) => r.got.has(i)) && !x.not.some((i) => r.got.has(i))); });
  check(`the smooth five: ${Object.entries(res).map(([k, r]) => `${SPEC[k].name} at ${r.bpm}`).join(", ")}; each clean, with its own voices (the sequencer, dub chords, marimbas, congas, vocal chops)`,
    !bad.length, bad.map(([k]) => [k, res[k].label, [...res[k].got]]));
}
{
  // the twist dial: flow has no lifts, builds, stutters or key changes and holds one tempo from song to song; the middle
  // is the music as it was (lifts, a stutter now and then); wild has builds before its lifts and stutters far more often
  const shape = (twist) => { const kinds = new Map(); let stut = 0, keys = 0; const tempos = new Set();
    for (let seed = 1; seed <= 3; seed++) { const c = new D.Composer({ seed, style: 0.5, energy: 0.6, twist }); let sec = null;
      for (let b = 0; b < 200; b++) { const bar = c.nextBar(); if (bar.stutter) stut++; if (c.section !== sec) { sec = c.section; kinds.set(sec.kind, (kinds.get(sec.kind) || 0) + 1); if (sec.shift) keys++; }
        if (seed === 1 && c.songsDone > 1) tempos.add(Math.round(bar.tempo)); } }
    return { lift: kinds.get("lift") || 0, build: kinds.get("build") || 0, breakdown: kinds.get("breakdown") || 0, stut, keys, tempos: tempos.size }; };
  const f = shape(0), m = shape(0.5), w = shape(1);
  check(`twist: flow ${JSON.stringify(f)}, as written ${JSON.stringify(m)}, wild ${JSON.stringify(w)}`,
    f.lift === 0 && f.build === 0 && f.stut === 0 && f.keys === 0 && f.tempos <= 1 && m.lift > 0 && w.build > 0 && w.stut > 2 * m.stut && w.lift >= m.lift,
    [f, m, w]);
  const st = new D.Station({ seed: 2, twist: 0.1 }); st.set({ twist: 0.9 });
  check("the station takes the twist, says it, and keeps it in range", st.state().twist === 0.9 && (st.set({ twist: 7 }), st.state().twist === 1));
}
{
  // each flavour's songs pick their own voices, so a flavour isn't one sound: across songs, dubstep's drop has more
  // basses than the wobble and growl (a reese, a talker; a screech, lasers), vaporwave more than its keys and reed (a
  // choir, a string machine, a pan flute, a fretless), darkwave a pick bass and strings, chiptune three leads
  const voices = (flavour, style, energy) => { const got = new Set(); for (let seed = 1; seed <= 8; seed++) { const c = new D.Composer({ seed, flavour, style, energy });
    for (let b = 0; b < 120; b++) for (const e of c.nextBar().events) got.add(e.inst + (e.opt && e.opt.voice ? ":" + e.opt.voice : "")); } return got; };
  const dub = voices("dub", 1, 0.9), vap = voices("vapor", 0.45, 0.35), dk = voices("dark", 1, 0.95), ch = voices("chip", 0.9, 0.8);
  const has = (set, ks) => ks.filter((k) => set.has(k));
  check(`flavours vary song to song: dubstep ${has(dub, ["wobble", "growl", "reese", "talker", "screech", "laser"]).join(", ")}; vaporwave ${has(vap, ["besselkeys", "choir", "strings", "reed", "panflute", "fretless"]).join(", ")}; darkwave ${has(dk, ["folder", "pickbass", "strings"]).join(", ")}; chiptune ${[...ch].filter((k) => k.startsWith("chiplead")).length} leads`,
    has(dub, ["wobble", "growl", "reese", "talker", "screech", "laser"]).length >= 5 && has(vap, ["besselkeys", "choir", "strings", "reed", "panflute", "fretless"]).length >= 5
    && has(dk, ["folder", "pickbass", "strings"]).length === 3 && [...ch].filter((k) => k.startsWith("chiplead")).length === 3, [[...dub], [...vap], [...dk], [...ch]]);
}
{
  // the breath sequencer at any tempo: its chops can come back a sample short, and reading past one was a NaN that
  // silenced the station for good (seed 2's vaporwave, bar 34)
  let bad = [];
  for (let k = 0; k < 60; k++) { const beat = 0.42 + k * 0.0123, [L, R] = D.weird.render("breathseq", 54, 4 * beat, 0.85, { seed: 889588 + k, chord: [54, 58, 61, 63], beat });
    if (!L.every(Number.isFinite) || !R.every(Number.isFinite)) bad.push(beat.toFixed(4)); }
  const [L] = D.weird.render("breathseq", 54, 3.409, 0.85, { seed: 889588, chord: [54, 58, 61, 63], beat: 0.8522727272727272 });
  check(`the breath sequencer is finite at every tempo (${bad.length} bad of 60, and the one that silenced vaporwave)`, !bad.length && L.every(Number.isFinite), bad);
}
{
  // the chaos glass is a signature, not a staple: in about a song in seven at full band, never two songs running
  let songs = 0, glassy = 0, twice = 0;
  for (let seed = 1; seed <= 12; seed++) { const c = new D.Composer({ seed, style: 0.5, energy: 0.6, band: 1 }); let last = null, prev = false;
    for (let b = 0; b < 400; b++) { c.nextBar(); if (c.lineup && c.lineup !== last) { last = c.lineup; songs++; const g = !!c.lineup.roles.glass; glassy += g; twice += g && prev; prev = g; } } }
  check(`the chaos glass is rare: ${glassy} of ${songs} songs, never two running`, songs >= 30 && glassy >= 1 && glassy / songs < 0.22 && twice === 0, [glassy, songs, twice]);
}
{
  // a set, not separate songs: the next song in a related key, the beat and a filter sweep through the handover; the
  // lift button: a two-bar build (a snare roll), then the lift
  const st = new D.Station({ seed: 4, style: 0.9, energy: 0.7 }), kinds = [];
  for (let b = 0; b < 16; b++) { if (b === 6) st.set({ lift: true }); st.bar(); kinds.push(st.state().section); }
  const at = kinds.indexOf("build");
  const c = new Composer({ seed: 9, style: 0.5, energy: 0.6 }), steps = new Set(); let lastSong = null, lastTonic = null, sweepOut = 0, drumsOut = 0, outros = 0;
  for (let b = 0; b < 400; b++) {
    const bar = c.nextBar();
    if (c.song !== lastSong) { if (lastSong) steps.add(D.mod(c.tonic - lastTonic, 12)); lastSong = c.song; lastTonic = c.tonic; }
    if (bar.section === "outro") { outros++; sweepOut += bar.sweep > 0; drumsOut += bar.events.some((e) => e.inst === "kick"); }
  }
  const quiet = new Composer({ seed: 9, style: 0.5, energy: 0.3 }); let quietSweep = 0;
  for (let b = 0; b < 200; b++) quietSweep += quiet.nextBar().sweep > 0;
  check(`a set: the next song a fourth, a fifth, a step or the same key away (${[...steps].join(", ")} semitones), the kick and a sweep through the outro at medium energy (none when it's calm); the lift button: two bars of build, then the lift`,
    [...steps].every((d) => [0, 2, 4, 5, 7, 9].includes(d)) && steps.size >= 2 && sweepOut === outros && drumsOut === outros && outros > 0 && quietSweep === 0
    && at >= 6 && at <= 8 && kinds[at + 1] === "build" && kinds[at + 2] === "lift", [kinds, [...steps], sweepOut, drumsOut, outros, quietSweep]);
}
{
  // the retro-futurists: only toward synthwave (none below style 0.6), and there, many of them
  const RETRO = new Set(["euclidpluck", "besselkeys", "chebyshev", "phaselead", "lissajous", "theremin", "folder", "computer", "chirptom", "shepard", "vocobreath", "breathchoir", "vocoded"]);
  const heard = (style) => { const got = new Set(); for (let seed = 1; seed <= 6; seed++) { const c = new D.Composer({ seed, style, energy: 0.7, breath: 0.6 }); for (let i = 0; i < 80; i++) for (const e of c.nextBar().events) if (RETRO.has(e.inst)) got.add(e.inst); } return got; };
  const lo = heard(0.3), hi = heard(1.0);
  check(`the retro-futurists play toward synthwave (${hi.size} of ${RETRO.size} at the top in six songs), never at lo-fi or chill`, lo.size === 0 && hi.size >= 9, [[...lo], [...hi]]);
}
{
  const st = new D.Station({ seed: 7, style: 0.5, energy: 0.6, sheen: 0.2, breath: 0, mood: "winter", twist: 0.2 });
  const code = st.state().code, back = D.readCode(code);
  check(`a station code holds the seed and the dials, the twist too (${code}), and reads back`, code === "00000007-809933004033"
    && back.seed === 7 && back.style === 0.5 && back.energy === 0.6 && back.mood === "winter" && back.twist === 0.2 && D.readCode("1234") === null, [code, back]);
}
{
  // The A theme is the source material: B turns its contour over (or round), B2 the same with A2's ending, and the
  // bridge carries the theme into its own harmony; none of them only repeats a section already heard. (About a third of
  // songs answer A with a new tune instead: tuneWay.develops.)
  let linked = 0, transformed = 0, bounded = true, distinct = 0;
  const rhythm = (p) => p.map((bar) => bar.map((e) => e[0] + ":" + e[1]).join(",")).join("|");
  for (let seed = 1; seed <= 16; seed++) {
    const c = new Composer({ seed, style: 0.35, energy: 0.55 });
    c.nextBar();
    const p = c.song.phrases;
    linked += rhythm(p.A) === rhythm(p.B) && rhythm(p.A2) === rhythm(p.B2);
    transformed += p.A.some((bar, bi) => bar.some((e, k) => p.B[bi][k] && e[2] !== p.B[bi][k][2]));
    for (const name of ["A", "A2", "B", "B2", "C", "C2"]) for (const bar of p[name]) for (const e of bar) bounded = bounded && Number.isFinite(e[2]) && e[2] >= 52 && e[2] <= 72;
    const heard = ["A", "A2", "B", "B2", "C", "C2"].filter((n) => p[n]).map((n) => JSON.stringify(p[n].map((bar) => bar.map((e) => e[2]))));
    distinct += new Set(heard).size === heard.length;
  }
  check("themes develop rather than restart: shared rhythm, transformed contour, bounded notes, no section a copy",
    linked >= 8 && transformed >= 12 && bounded && distinct >= 14, { linked, transformed, bounded, distinct });
}
{
  // Voice-leading is a global choice across successive chords, not four unrelated close-position stacks.
  let totalMotion = 0, worstMotion = 0, transitions = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const c = new Composer({ seed, style: 0.45, energy: 0.5 });
    c.key = new Set([0, 2, 4, 5, 7, 9, 11]);
    const chords = [[60, "maj7"], [65, "maj7"], [67, "7"], [62, "m7"], [60, "maj7"]];
    let previous = null;
    for (const [root, quality] of chords) {
      const notes = c.voice(D.QUALITY ? D.QUALITY[quality].map((n) => root + n) : [root, root + 4, root + 7, root + 11], root, quality).slice();
      if (previous) {
        const motion = notes.reduce((sum, n, i) => sum + Math.abs(n - previous[Math.min(i, previous.length - 1)]), 0) / notes.length;
        totalMotion += motion; worstMotion = Math.max(worstMotion, motion); transitions++;
      }
      previous = notes;
    }
  }
  const averageMotion = totalMotion / transitions;
  check("successive chord voicings prefer smooth voice motion", averageMotion < 5.5 && worstMotion < 12,
    { averageMotion, worstMotion, transitions });
}
{
  // Some loops earn their return with a dominant seventh aimed at the opening harmony.
  let cadences = 0, valid = true;
  for (let seed = 1; seed <= 40; seed++) {
    const c = new Composer({ seed, style: 0.55, energy: 0.7, twist: 0.7 });
    c.nextBar();
    const p = c.song.prog;
    if (p[3][1] === "7" && p[3][0] === D.mod(p[0][0] + 7, 12)) cadences++;
    else if (p[3][1] === "7" && p[3][0] !== D.mod(p[0][0] + 7, 12)) valid = false;
  }
  check("generated harmony sometimes builds a dominant-to-opening cadence", cadences >= 6 && valid, { cadences, valid });
}
{
  // the band plays together (the owner's rule: every part emphasises the music): on the beat the tune sings the chord
  // it's over, the kick lands under its pushed notes, its held notes don't rub a semitone against the chords; every
  // song locks at least half way
  let onb = 0, onbIn = 0, push = 0, pushK = 0, held = 0, rub = 0, locks = [], orders = [];
  for (let seed = 1; seed <= 16; seed++) {
    const c = new Composer({ seed, style: 0.5, energy: 0.5, sheen: 0.2 });
    for (let n = 0; n < 40; n++) {
      const b = c.nextBar(), s = c.section, beat = b.seconds / 4;
      if (c.song.lock !== undefined && !locks.includes(c.song.lock)) locks.push(c.song.lock);
      if (!s.melody) continue;
      const tune = b.events.filter((x) => x.inst === s.leadInst && x.pan === 0.12), kicks = b.events.filter((x) => x.inst === "kick").map((x) => x.t), comp = b.events.filter((x) => x.inst === s.comp);
      for (const x of tune) {
        const pcs = new Set(comp.filter((y) => y.t <= x.t + 0.02 && y.t + y.dur > x.t).map((y) => D.mod(y.note, 12))), f = x.t / beat - Math.round(x.t / beat);
        if (Math.abs(f) < 0.08 && pcs.size) { onb++; if (pcs.has(D.mod(x.note, 12))) onbIn++; }
        if (Math.abs(f) > 0.2 && x.dur >= 0.45 * beat) { push++; if (kicks.some((k) => Math.abs(k - x.t) < 0.08)) pushK++; }
        if (x.dur >= 0.95 * beat) { held++; if ([...pcs].some((p) => [1, 11].includes(D.mod(x.note - p, 12)))) rub++; }
      }
    }
  }
  const a = onbIn / onb, k = pushK / Math.max(1, push), q = rub / held;
  // and the ensemble builds on purpose: the ground, then what plays with the drums, then what answers the tune, the sparkle last
  const STAGE = { bed: 0, cheb: 0, keys: 1, kit: 1, driver: 1, euclid: 1, folder: 1, toms: 1, harp: 2, counter: 2, rings: 2, fireflies: 2, titan: 2, glass: 3, candy: 3, riser: 3 };
  for (let seed = 1; seed <= 12; seed++) { const c = new Composer({ seed, style: seed / 12, energy: 0.6, band: 1 }); for (let n = 0; n < 60; n++) { c.nextBar(); if (c.lineup && !orders.includes(c.lineup.order)) orders.push(c.lineup.order); } }
  const built = orders.length >= 8 && orders.every((o) => o.every((r, j) => j === 0 || STAGE[o[j - 1]] <= STAGE[r]));
  check(`playing together: ${(100 * a).toFixed(0)}% of the tune's on-beat notes in the chord, ${(100 * k).toFixed(0)}% of its pushed notes with a kick, ${(100 * q).toFixed(1)}% of its held notes rubbing; every song locked ${Math.min(...locks).toFixed(2)} or more; ${orders.length} ensembles built ground first, sparkle last`,
    a > 0.85 && k > 0.15 && q < 0.05 && locks.length >= 4 && Math.min(...locks) >= 0.5 && built, { a, k, q, locks, orders });
}
{
  // otherwave, all one (the owner: "integration up to a million"): its low drum plays the tune's rhythm, its throat
  // harmonises the tune (a third or sixth from it), its plate figure is the tune's own opening bar; locked all the way
  const [st, en, sh, tw] = D.PRESETS.otherwave, LEADS = new Set(["theremin", "lissajous", "phaselead", "bell"]);
  let drums = 0, on = 0, tb = 0, locked = true, clean = true;
  for (const seed of [3, 8, 21, 5]) {
    const c = new Composer({ seed, flavour: "otherwave", style: st, energy: en, sheen: sh, twist: tw });
    for (let b = 0; b < 48; b++) {
      const bar = c.nextBar(), beat = bar.seconds / 4, tune = bar.events.filter((e) => LEADS.has(e.inst) && Math.abs(e.pan - 0.12) < 1e-9);
      locked = locked && c.song.lock === 1;
      if (!tune.length) continue; tb++;
      for (const e of bar.events) if (e.inst === "xeno" && e.opt && e.opt.kind === "drum") { drums++; if (tune.some((x) => Math.abs(x.t - e.t) < 0.13 * beat)) on++; }
      const th = bar.events.find((e) => e.inst === "throat");
      if (th && th.opt.path.length) clean = clean && th.opt.path.every(([, h]) => [3, 4, 6, 8, 9, 10, 12, 16].includes(h));
    }
  }
  check(`otherwave is all one: its low drum on the tune's notes ${(100 * on / drums).toFixed(0)}% of the time (${tb} bars with a tune), the throat on its chord-true harmonics, every song locked all the way`,
    on / drums > 0.8 && tb > 40 && locked && clean, [on, drums, tb, locked, clean]);
}
{
  // The electric piano: round played soft, the pickup's bark played hard (brighter in its first 0.3 s),
  // the fundamental leading; a regular in lo-fi, the felt piano still its own
  const head = (x) => x.subarray(0, Math.trunc(0.3 * SR));
  const soft = render("rhodes", 60, 1.0, 0.35, 0.0), hard = render("rhodes", 60, 1.0, 0.9, 0.0);
  const f0 = D.midiHz(60), peaks = harmonicPeaks(hard.subarray(Math.trunc(0.05 * SR), Math.trunc(0.8 * SR)), f0, 3);
  const cSoft = centroid(head(soft)), cHard = centroid(head(hard)), cLate = centroid(hard.subarray(Math.trunc(0.8 * SR), Math.trunc(1.1 * SR)));
  let seen = 0, felt = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const c = new Composer({ seed, style: 0.05, energy: 0.5 }), insts = new Set();
    for (let i = 0; i < 8; i++) c.nextBar().events.forEach((e) => insts.add(e.inst));
    seen += insts.has("rhodes"); felt += insts.has("felt");
  }
  check(`rhodes: the bark played hard (${Math.round(cSoft)} -> ${Math.round(cHard)} Hz in the first 0.3 s, ${Math.round(cLate)} Hz once it settles), the fundamental leading; in ${seen}/20 lo-fi songs, the felt piano in ${felt}`,
    soft.every(Number.isFinite) && hard.every(Number.isFinite) && maxAbs(hard) <= 1 && peaks[0] > peaks[1]
      && cHard > 1.2 * cSoft && seen >= 4 && felt > seen,
    { cSoft, cHard, cLate, peaks, seen, felt });
}
{
  // synthwave's new edges: the supersaw pad blooms (more of it above 1.5 kHz at 0.7 s than at its start), the poly and the bass get an
  // octave down at the synthwave end (the bass only where it lands above 40 Hz), the arp an octave-up shimmer
  const at = (x, a, b) => x.subarray(Math.trunc(a * SR), Math.trunc(b * SR));
  const pad = render("pad", 57, 2.0, 0.7, 1.0), bloom = bandShare(at(pad, 0.6, 0.9), 1500, 8000) / bandShare(at(pad, 0.05, 0.25), 1500, 8000);
  const sub = (inst, note, style) => { const x = at(render(inst, note, 1.0, 0.8, style), 0.05, 0.6), f = D.midiHz(note);
    return harmonicPeaks(x, f / 2, 1)[0] / harmonicPeaks(x, f, 1)[0]; };
  const poly = sub("poly", 48, 1.0) / sub("poly", 48, 0.0), bassHi = sub("bass", 45, 1.0) / sub("bass", 45, 0.7), bassLo = sub("bass", 33, 1.0) / sub("bass", 33, 0.7);
  const oct = (style) => { const p = harmonicPeaks(render("arp", 64, 0.3, 0.8, style), D.midiHz(64), 2); return p[1] / p[0]; }, arp = oct(1.0) / oct(0.0);
  check(`synthwave: the pad blooms (x${bloom.toFixed(2)} more above 1.5 kHz at 0.7 s), poly sub x${poly.toFixed(1)}, bass sub x${bassHi.toFixed(1)} at 110 Hz and x${bassLo.toFixed(1)} at 55 Hz, the arp's octave x${arp.toFixed(2)}`,
    bloom > 1.5 && poly > 1.5 && bassHi > 1.5 && bassLo < 1.2 && arp > 1.3, { bloom, poly, bassHi, bassLo, arp });
}
{
  // Berlin sequencer (kosmische): stereo detune, accent brightens, and polymetric cycles appear across seeds
  const plain = synth.render("seq", 48, 0.25, 0.8, 0.8, 0, 0, { cut: 0.4, env: 0.5, pan: 0, accent: 0 });
  const acc = synth.render("seq", 48, 0.25, 0.8, 0.8, 0, 0, { cut: 0.4, env: 0.5, pan: 0, accent: 1 });
  const stereoDiff = plain[0].some((v, i) => Math.abs(v - plain[1][i]) > 1e-4);
  const cPlain = centroid(plain[0]), cAcc = centroid(acc[0]);
  let poly = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const c = new Composer({ seed, flavour: "kosmo", style: 0.8, energy: 0.55 });
    c.nextBar();
    if (c.song.kosmo && c.song.kosmo.pat.length !== 16) poly++;
  }
  check(`kosmische seq: stereo width, accent opens filter (${Math.round(cPlain)}->${Math.round(cAcc)} Hz), polymetric cycles in ${poly}/20 songs`,
    stereoDiff && cAcc > cPlain && poly >= 2, { stereoDiff, cPlain, cAcc, poly });
}
console.log(failed ? "FAILED" : "ALL PASSED");
process.exit(failed ? 1 : 0);
