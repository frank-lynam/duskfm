/* The engine: the composer's bars rendered to audio, bar by bar, with the effects that make lo-fi lo-fi and
   synthwave shine, both following the style dial. renderBar() returns [left, right] Float64Arrays. */
(function (D) {
  "use strict";
  const { SR, Noise, synth, fx } = D;
  const { Filter, Chorus, Dust, Master, Rain, Reverb, Tape, Waves, Wind, stereo } = fx;
  const F = (n) => new Float64Array(n);
  const int = Math.trunc;

  const BUS_OF = { breath: "melo", gasp: "melo", moan: "melo", hum: "melo", whistle: "melo", vowels: "pad", felt: "keys", rhodes: "keys", organ: "keys", poly: "keys", ebass: "bass", lead: "melo", jazzsax: "melo", orch: "melo", arp: "melo", pad: "pad", bass: "bass",
    guitar: "keys", eguitar: "melo", ooh: "pad",
    breathorgan: "pad", mandelbrot: "pad", rule110: "pad", sierpinski: "pad", life: "pad", collatz: "pad", farey: "pad", bifurcation: "pad", whisper: "pad",
    harp: "melo", bell: "melo", reed: "melo", glass: "melo", doppler: "melo", bubble: "drums", crumple: "drums", bounce: "drums", heart: "drums", clockwork: "drums", breathseq: "drums",
    besselkeys: "keys", chebyshev: "pad", euclidpluck: "melo", phaselead: "melo", lissajous: "melo", theremin: "melo", folder: "bass",
    computer: "melo", chirptom: "drums", shepard: "pad", vocobreath: "melo", breathchoir: "pad", vocoded: "melo",
    chiplead: "melo", chiparp: "keys", chitri: "bass", chiwbass: "bass", chipwave: "melo", chipbell: "keys", chipsweep: "melo", chiptom: "drums", chinoise: "drums", chihat: "drums", chikick: "drums", wobble: "bass", growl: "bass", dubsub: "bass", dubkick: "drums", dubsnare: "drums", impact: "drums", reese: "bass", talker: "bass", screech: "melo", laser: "melo", choir: "pad", strings: "pad", panflute: "melo", fretless: "bass", pickbass: "bass", slapbass: "bass", brass: "melo", pulsar: "drums", sun: "pad", rings: "melo", atp: "drums", merger: "bass", ice: "melo", fireflies: "melo", titan: "drums", kick: "drums", snare: "drums", hat: "drums", rim: "drums", shaker: "drums", throat: "bass", xeno: "drums",
    seq: "bass", seqhi: "melo", dubchord: "keys", marimba: "keys", conga: "drums" };
  const BUSES = ["keys", "pad", "melo", "drums", "bass"];
  const DUCK = { keys: 0.15, pad: 0.22, melo: 0.1, bass: 0.22 };      // how far each gives way to the kick (gently)
  const DRIVE = 0.55;                                                // into the tape: hot enough to warm, not to squash
  const MUD = 0.5;                                                   // the 150-420 Hz cut on keys and pads
  const SPACE = { kosmo: 1.5, dubt: 1.4, pulse: 1.1, garage: 1.3 };   // the smooth flavours' rooms: how much more reverb
  const SENDS = { keys: 0.22, pad: 0.5, melo: 0.42, drums: 0.06, bass: 0.0 };

  /* Notes land here at their times; what rings past the end of a bar carries into the next. */
  class Bus {
    constructor() { this.buf = stereo(SR * 4); this.len = 0; }
    grow(end) {
      if (end <= this.buf[0].length) return;
      let size = this.buf[0].length;
      while (size < end) size *= 2;
      const nb = stereo(size);
      nb[0].set(this.buf[0]); nb[1].set(this.buf[1]);
      this.buf = nb;
    }
    add(mono, at, pan, gain = 1.0) {
      const end = at + mono.length;
      this.grow(end);
      const ang = ((Math.min(1, Math.max(-1, pan)) + 1) * Math.PI) / 4, gl = Math.cos(ang) * gain, gr = Math.sin(ang) * gain;
      const L = this.buf[0], R = this.buf[1];
      for (let i = 0; i < mono.length; i++) { L[at + i] += mono[i] * gl; R[at + i] += mono[i] * gr; }
      if (end > this.len) this.len = end;
    }
    add2([l, r], at, gain = 1.0) {                    // already stereo (the ensemble's sounds place themselves)
      const end = at + l.length;
      this.grow(end);
      const L = this.buf[0], R = this.buf[1];
      for (let i = 0; i < l.length; i++) { L[at + i] += l[i] * gain; R[at + i] += r[i] * gain; }
      if (end > this.len) this.len = end;
    }
    take(n) {
      this.grow(n);
      const out = [this.buf[0].slice(0, n), this.buf[1].slice(0, n)];
      for (let c = 0; c < 2; c++) { this.buf[c].copyWithin(0, n); this.buf[c].fill(0, this.buf[c].length - n); }
      this.len = Math.max(0, this.len - n);
      return out;
    }
  }

  /* Gentle compression for the keys: a strike more than ~4 dB over the part's own running level is rounded 3:1,
     quickly in, slowly out, so it sits in the music. Its state runs on from bar to bar. */
  class Glue {
    constructor() { this.env = 0.0; this.avg = 1e-6; this.gain = 1.0; }
    run(x) {
      const n = x[0].length, B = 64;
      if (n === 0) return x;
      const k = Math.ceil(n / B);
      const att = Math.exp(-B / (0.003 * SR)), rel = Math.exp(-B / (0.15 * SR)), slow = Math.exp(-B / (3.0 * SR));
      const gains = F(k);
      let env = this.env, avg = this.avg;
      for (let b = 0; b < k; b++) {
        let peak = 0, ss = 0;
        for (let i = b * B; i < (b + 1) * B; i++) {
          const l = i < n ? x[0][i] : 0, r = i < n ? x[1][i] : 0;
          peak = Math.max(peak, Math.abs(l), Math.abs(r));
          ss += l * l + r * r;
        }
        const ms = ss / (2 * B);
        env = peak > env ? att * env + (1 - att) * peak : rel * env + (1 - rel) * peak;
        avg = slow * avg + (1 - slow) * ms;
        const thr = Math.sqrt(avg) * 2.2;
        gains[b] = env > thr ? Math.pow(env / thr, 1 / 3 - 1) : 1.0;
      }
      this.env = env; this.avg = avg;
      const xp = Float64Array.from({ length: k }, (_, b) => b * B + B / 2);
      const curve = D.interp(Float64Array.from({ length: n }, (_, i) => i), xp, gains, this.gain);
      this.gain = gains[k - 1];
      const out = stereo(n);
      for (let i = 0; i < n; i++) { out[0][i] = x[0][i] * curve[i]; out[1][i] = x[1][i] * curve[i]; }
      return out;
    }
  }

  class Engine {
    constructor(composer, { rain = 0.0, boost = 0.0, dust = null } = {}) {
      this.c = composer;
      const rng = new Noise(composer.seed), outside = synth.captureState();
      try {
        synth.seedNoise(composer.seed);
        this.synthState = synth.captureState();
      } finally { synth.restoreState(outside); }
      this.rain = rain; this.boost = boost; this.dustOverride = dust;
      this.buses = {};
      for (const k of BUSES) this.buses[k] = new Bus();
      this.reverb = new Reverb(rng); this.tape = new Tape(rng); this.chorus = new Chorus();
      this.dust = new Dust(rng); this.rainbed = new Rain(rng); this.master = new Master();
      this.beds = { wind: new Wind(rng), waves: new Waves(rng) };
      this.warm = new Filter("low", 6000);
      this.drumTone = new Filter("low", 9000);
      this.lowcut = new Filter("high", 28);
      this.keytone = new Filter("low", 3000, 1);
      this.mud = new Filter("band", [150, 420], 1);
      this.duck = F(0);
      this.glue = new Glue();
      this.label = ""; this.section = "";
      this.level = 1.0;
      this.clock = 0;                      // samples rendered so far
      this.tex = { rain: 0.0, dust: 1.0, wind: 0.0, waves: 0.0 };
      this.tone = 0.0; this.room = 1.0;
    }

    renderBar() {
      const outside = synth.captureState();
      synth.restoreState(this.synthState);
      try { return this.renderBarContinuous(); }
      finally {
        this.synthState = synth.captureState();
        synth.restoreState(outside);
      }
    }

    renderBarContinuous() {
      const bar = this.c.nextBar();
      this.label = bar.label; this.section = bar.section;
      const st = bar.style, sh = bar.sheen || 0, sw = D.synthness(st), fl = bar.flavour || null;   // fl: chip, vapor, dark   // sw: how far into synthwave (0 until 0.6)
      const n = Math.round(bar.seconds * SR);
      const beat = bar.seconds / (bar.meter === "3/4" ? 3 : bar.meter === "5/4" ? 5 : bar.meter === "7/8" ? 3.5 : 4);   // (12/8 is four beats of three)
      for (const e of bar.events) {
        const mono = synth.render(e.inst, e.note, e.dur, e.vel, st, sh, this.clock / SR + e.t, e.opt);
        const bus = this.buses[(e.inst === "orch" || e.inst === "jazzsax") && e.opt && e.opt.soft ? "pad" : BUS_OF[e.inst]];
        const at = int(e.t * SR);
        if (Array.isArray(mono)) { bus.add2(mono, at); continue; }
        bus.add(mono, at, e.pan);
        if (e.inst === "kick" || e.inst === "dubkick") this.pump(at, e.vel, fl === "dub" ? 0 : sw);
        if (e.inst === "lead" || e.inst === "arp") {                     // dotted-8th echoes
          const dark = synth.lowpass(mono, 2000);
          for (const [k, g] of [[1, 0.32], [2, 0.15]]) bus.add(dark, at + int(k * 0.75 * beat * SR), k === 1 ? -e.pan : e.pan, g);
        }
      }
      this.clock += n;
      const mix = {};
      for (const k of BUSES) mix[k] = this.buses[k].take(n);
      // the band breathes with the kick: room for the drum, and a pulse
      if (this.duck.length < n) { const d = F(n); d.set(this.duck); this.duck = d; }
      const duck = this.duck.subarray(0, n);
      for (const [k, depth] of Object.entries(DUCK)) {
        const dd = fl === "dub" ? (k === "bass" ? 0.55 : 0.45) : Math.min(0.8, depth * (1 + st * 0.5) * (1 - 0.45 * sw));   // dubstep: everything ducks hard under the kick   // synthwave: a soft breath, not a pump (a hard duck on every four-on-the-floor kick read as aggressive)
        for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) mix[k][c][i] *= 1 - dd * duck[i];
      }
      this.duck = this.duck.slice(n);
      const both = [F(n), F(n)];
      for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) both[c][i] = mix.keys[c][i] + mix.pad[c][i];
      const cut = this.mud.run(both);
      this.keytone.set(2400 + st * 5000 + 2600 * sh + 3000 * sw);
      for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) mix.keys[c][i] -= cut[c][i] * MUD;
      mix.keys = this.glue.run(this.keytone.run(mix.keys));
      const lofi = Math.max(0.0, 1 - st / 0.45);
      this.drumTone.set((st < 0.35 ? 6500 : 8000) + Math.max(sh, sw) * (14000 - (st < 0.35 ? 6500 : 8000)));
      mix.drums = this.crush(this.drumTone.run(mix.drums), lofi * 0.25);
      mix.pad = this.chorus.run(mix.pad, fl === "vapor" ? 0.95 : 0.3 + st * 0.5);
      if (fl === "dark" || fl === "dub") for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) mix.bass[c][i] = Math.tanh(mix.bass[c][i] * (fl === "dub" ? 2.8 : 2.2)) / 1.6;   // a distorted bass
      if (sh > 0) for (const k of ["keys", "melo", "pad"]) mix[k] = this.widen(k, mix[k], (k === "pad" ? 0.5 : 0.8) * sh);
      this.djSweep(mix, bar.sweep || 0, n);
      const level = { keys: 0.7, pad: 0.6 + st * 0.1, melo: 0.7 + 0.25 * sw, drums: 1.0 - st * 0.05, bass: fl === "otherwave" ? 0.6 : fl === "dubt" ? 0.45 : 0.25 + 0.6 * sw };   // (the throat singer is the otherwave's bass and half its tune)   // synthwave: the bass and drums drive   // a backing, driving: under the chords and the tune (it was the loudest thing, by 5-6 dB)
      const dry = stereo(n), send = stereo(n);
      for (const k of BUSES) {
        const g = level[k], s = g * (SENDS[k] + (k !== "bass" ? st * 0.18 + (k === "drums" ? 0 : 0.08 * sw) : 0)) * (fl === "chip" ? 0.2 : fl === "vapor" ? 2.2 : fl === "otherwave" ? 1.7 : SPACE[fl] || 1);   // otherwave: a much bigger space
        for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) { dry[c][i] += mix[k][c][i] * g; send[c][i] += mix[k][c][i] * s; }
      }
      if (bar.stutter) this.stutter(dry, beat);
      const wet = this.reverb.run(send);
      const tx = bar.texture;
      this.room += ((tx.room ?? 1.0) - this.room) * 0.2;
      this.tone += ((tx.tone ?? 0.0) - this.tone) * 0.2;
      const wg = (0.32 + st * 0.35) * this.room * (fl === "vapor" ? 1.6 : fl === "otherwave" ? 1.3 : fl in SPACE ? 1 + (SPACE[fl] - 1) * 0.4 : 1);
      let out = stereo(n);
      for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) out[c][i] = dry[c][i] + wet[c][i] * wg;
      const dusty = Math.max(1800.0, 4200 + Math.pow(st, 1.4) * 3800 + 5000 * sw + this.tone);
      const warmAt = dusty + sh * (Math.max(6000, 11000 + st * 3000 + this.tone) - dusty);   // sheen opens the top
      this.warm.set(fl === "vapor" ? Math.min(warmAt, 4500) : fl === "chip" ? 16000 : warmAt);  // vaporwave: the muffled mall
      out = this.tape.run(this.warm.run(out), fl === "vapor" ? 1.0 : fl === "chip" || fl === "otherwave" ? 0 : 0.15 * (1 - sw) + lofi * 0.85);   // (otherwave: no tape, no dust: clean, cold space)   // synthwave: no tape wobble; vaporwave: all of it
      if (sh > 0) out = this.air(out, 15 * sh);
      const drive = DRIVE * (1.0 + lofi * 0.3) * (fl === "dark" ? 1.6 : fl === "dub" ? 1.4 : 1);
      for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) out[c][i] = Math.tanh(out[c][i] * drive) / DRIVE;
      // the record's dust and the weather glide with the composer; your rain is the least it gets
      const ramp = (a0, a1, i) => a0 + (a1 - a0) * (n > 1 ? i / (n - 1) : 0);
      const tex = {};
      for (const k of Object.keys(this.tex)) tex[k] = [this.tex[k], tx[k] ?? this.tex[k]];
      const addBed = (bed, a0, a1) => {
        for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) out[c][i] += bed[c][i] * ramp(a0, a1, i);
      };
      const dust = this.dustOverride !== null && this.dustOverride !== undefined ? this.dustOverride
        : fl === "chip" || fl === "otherwave" || fl === "kosmo" || fl === "pulse" ? 0 : fl === "vapor" ? 0.4 : fl === "dubt" || fl === "garage" ? 0.6 : 0.25 * (1 - sw) + lofi * 0.75;   // dub techno's hiss, garage's crackle
      addBed(this.dust.run(n, dust * (1 - 0.55 * sh)), tex.dust[0], tex.dust[1]);
      const r0 = Math.max(this.rain, tex.rain[0]), r1 = Math.max(this.rain, tex.rain[1]);
      if (Math.max(r0, r1) > 0.001) addBed(this.rainbed.run(n, 1.0), r0, r1);
      for (const [k, bed] of Object.entries(this.beds)) {
        const [a0, a1] = tex[k];
        if (Math.max(a0, a1) > 0.001) addBed(bed.run(n, 1.0), a0, a1);
      }
      for (const k of Object.keys(tex)) this.tex[k] = tex[k][1];
      out = this.lowcut.run(out);
      let ss = 0;
      for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) { out[c][i] *= 0.65; ss += out[c][i] * out[c][i]; }
      const rms = Math.sqrt(ss / (2 * n)) + 1e-9;
      const want = Math.min(4.0, Math.max(0.4, Math.pow(10, -18 / 20) / rms));
      // down quickly when it's loud, up slowly when it's quiet: a breakdown stays a breakdown
      const start = this.level;
      this.level = this.level + (want - this.level) * (want < this.level ? 0.5 : 0.12);
      for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) out[c][i] *= ramp(start, this.level, i);
      const done = this.master.run(out, this.boost + 7 * sh);   // sheen: denser, like a finished record
      if (fl === "chip") {                          // the console's output: a few bits, held at half the sample rate
        for (let c = 0; c < 2; c++) { const x = done[c]; for (let i = 0; i < n; i += 2) { const v = Math.round(x[i] * 48) / 48; x[i] = v; if (i + 1 < n) x[i + 1] = v; } }
      }
      return done;
    }

    /* The DJ's sweep between songs (and in a build): the music (keys, pads, melody: never drums or bass, so the
       beat carries on) through a lowpass that closes as `to` rises (0 open .. 1 shut: about 16 kHz down to a few
       hundred Hz), gliding from the last bar's setting to this one's in steps across the bar. */
    djSweep(mix, to, n) {
      const from = this.swept || 0;
      this.swept = to;
      if (from < 0.005 && to < 0.005) { this.sweepF = null; return; }
      const cut = (v) => Math.max(200, 16000 * Math.pow(2, -6.5 * v));
      if (!this.sweepF) this.sweepF = { keys: new Filter("low", cut(from)), pad: new Filter("low", cut(from)), melo: new Filter("low", cut(from)) };
      const parts = 16, len = Math.ceil(n / parts);
      for (const k of ["keys", "pad", "melo"]) {
        const f = this.sweepF[k], out = [F(n), F(n)];
        for (let q = 0; q < parts; q++) {
          const a = q * len, b = Math.min(n, a + len);
          if (a >= b) break;
          f.set(Math.round(cut(from + (to - from) * ((q + 0.5) / parts)) / 10) * 10);   // (rounded: the designs are cached)
          const y = f.run([mix[k][0].subarray(a, b), mix[k][1].subarray(a, b)]);
          out[0].set(y[0], a); out[1].set(y[1], a);
        }
        mix[k] = out;
      }
    }

    /* a section's last half-bar caught and repeated, faster and faster (16ths, then 32nds), into the next */
    stutter(x, beat) {
      const n = x[0].length, from = n - int(2 * beat * SR);
      if (from <= 0) return;
      let i = from, len = int((beat / 4) * SR);
      const src = from - len;
      for (let rep = 0; i < n; rep++) {
        if (rep === 4 || rep === 10) len = Math.max(int(0.02 * SR), int(len / 2));
        for (let c = 0; c < 2; c++) for (let k = 0; k < len && i + k < n; k++) {
          const fade = Math.min(1, k / 64, (len - k) / 64);
          x[c][i + k] = x[c][src + k] * fade;
        }
        i += len;
      }
    }

    /* the polished sound's width: a mono-safe widener (the side gets a decorrelated copy of the middle, which
       cancels when the two are summed), per bus, its delay line carried from bar to bar */
    widen(key, x, amount) {
      this.wid = this.wid || {};
      const d1 = Math.trunc(0.011 * SR), d2 = Math.trunc(0.017 * SR), n = x[0].length;
      const m = new Float64Array(d2 + n);
      if (this.wid[key]) m.set(this.wid[key]);
      for (let i = 0; i < n; i++) m[d2 + i] = (x[0][i] + x[1][i]) / 2;
      this.wid[key] = m.slice(n);
      const out = [new Float64Array(n), new Float64Array(n)];
      for (let i = 0; i < n; i++) {
        const s = (m[d2 + i - d1] - m[i]) * amount * 0.5;
        out[0][i] = x[0][i] + s; out[1][i] = x[1][i] - s;
      }
      return out;
    }

    /* the polished sound's air: a high shelf from ~5 kHz (RBJ), its state carried */
    air(x, db) {
      const A = Math.pow(10, db / 40), w = (2 * Math.PI * 5000) / SR, c = Math.cos(w), al = (Math.sin(w) / 2) * Math.SQRT2, q = 2 * Math.sqrt(A) * al;
      const a0 = A + 1 - (A - 1) * c + q;
      const b = [(A * (A + 1 + (A - 1) * c + q)) / a0, (-2 * A * (A - 1 + (A + 1) * c)) / a0, (A * (A + 1 + (A - 1) * c - q)) / a0];
      const a = [1, (2 * (A - 1 - (A + 1) * c)) / a0, (A + 1 - (A - 1) * c - q) / a0];
      this.shelf = this.shelf || [[0, 0], [0, 0]];
      return [D.lfilter(b, a, x[0], this.shelf[0]), D.lfilter(b, a, x[1], this.shelf[1])];
    }

    pump(at, vel, sw = 0) {                          // synthwave: it swells in and out instead of snapping
      const a = int((0.004 + 0.03 * sw) * SR), h = int(0.03 * SR), r = int((0.2 + 0.1 * sw) * SR), g = Math.min(1.0, vel * 1.2), len = a + h + r;
      if (at + len > this.duck.length) { const d = F(at + len); d.set(this.duck); this.duck = d; }
      for (let i = 0; i < len; i++) {
        const v = (i < a ? (a > 1 ? i / (a - 1) : 1) : i < a + h ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - a - h)) / (r - 1))) * g;
        if (v > this.duck[at + i]) this.duck[at + i] = v;
      }
    }

    crush(x, amount) {                                // lo-fi drums: fewer bits and a lower sample rate, blended in
      if (amount <= 0.01) return x;
      const n = x[0].length, out = stereo(n), bits = 512;
      for (let c = 0; c < 2; c++) {
        for (let i = 0; i < n; i++) {
          const held = x[c][i - (i % 3)];
          out[c][i] = x[c][i] * (1 - amount) + (Math.round(held * bits) / bits) * amount;
        }
      }
      return out;
    }
  }

  D.Engine = Engine;
  D.engine = { Bus, Glue, BUS_OF, DUCK };
})(globalThis.DUSK = globalThis.DUSK || {});
