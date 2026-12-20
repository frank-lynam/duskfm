/* A station: a composer and its engine with the dials as live settings. The page's worker and the Node runner
   both drive one of these, so the browser, the command line and housefm play the same thing. */
(function (D) {
  "use strict";
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v)));

  class Station {
    constructor({ seed = null, flavour = null, style = 0.0, energy = 0.45, drift = false, mood = null, rain = 0.0, boost = 0.0, sheen = D.DIALS.default_sheen, breath = D.DIALS.default_breath, twist = D.DIALS.default_twist } = {}) {
      const outside = D.synth.captureState();
      try {
        this.comp = new D.Composer({ seed, flavour, style: clamp(style, 0, 1), energy: clamp(energy, 0, 1), drift: !!drift,
          mood: D.MOODS[mood] ? mood : null, sheen: clamp(sheen ?? D.DIALS.default_sheen, 0, 1), breath: clamp(breath ?? D.DIALS.default_breath, 0, 1), twist: clamp(twist ?? D.DIALS.default_twist, 0, 1) });
        this.eng = new D.Engine(this.comp, { rain: clamp(rain, 0, 1), boost: clamp(boost, 0, 18) });
        D.synth.restoreState(this.eng.synthState);   // warm from this station's seed, never the outside one-off stream
        if (D.gestures) D.gestures.warm();          // breaths' air, made before the music starts
        if (D.weird) D.weird.warm();
        if (D.synth.warm) D.synth.warm();      // every instrument once, so the first bars play as fast as the rest
        this.eng.synthState = D.synth.captureState();   // warming is part of this station's deterministic start
      } finally { D.synth.restoreState(outside); }
    }
    /* style, energy, sheen, breath, twist, drift, mood ("" or null for none), rain, boost, preset, next. A new mood or preset starts a new
       song at the next bar. Returns whether what's already rendered ought to be thrown away (a new song). */
    set(s) {
      const c = this.comp;
      let fresh = false;
      if (s.mood !== undefined && (s.mood || null) !== c.mood && (s.mood in D.MOODS || !s.mood)) {
        c.mood = s.mood || null; c.skip = true; fresh = true;
      }
      if (s.preset in D.PRESETS) {                  // a preset: its dials, and its flavour (chiptune, vaporwave, darkwave; or none)
        const [st, en, sh, tw] = D.PRESETS[s.preset];
        c.style = st; c.energy = en; if (sh !== undefined) c.sheen = sh; if (tw !== undefined) c.twist = tw; c.flavour = (D.DIALS.flavours || {})[s.preset] || null; c.skip = true; fresh = true;
      }
      if (s.style !== undefined && s.style !== null) c.style = clamp(s.style, 0, 1);
      if (s.energy !== undefined && s.energy !== null) c.energy = clamp(s.energy, 0, 1);
      if (s.drift !== undefined && s.drift !== null) c.drift = !!s.drift;
      if (s.sheen !== undefined && s.sheen !== null) c.sheen = clamp(s.sheen, 0, 1);
      if (s.breath !== undefined && s.breath !== null) c.breath = clamp(s.breath, 0, 1);
      if (s.twist !== undefined && s.twist !== null) c.twist = clamp(s.twist, 0, 1);      // flow (0) .. as written (0.5) .. wild (1): from the next song
      if (s.rain !== undefined && s.rain !== null) this.eng.rain = clamp(s.rain, 0, 1);
      if (s.boost !== undefined && s.boost !== null) this.eng.boost = clamp(s.boost, 0, 18);
      if (s.next) { c.skip = true; fresh = true; }
      if (s.lift) { c.liftWanted = true; fresh = true; }         // the lift button: a build, then the drop (soon: so, fresh)
      return fresh;
    }
    bar() { return this.eng.renderBar(); }
    state() {
      const c = this.comp, e = this.eng;
      return { seed: c.seed, flavour: c.flavour, style: c.style, energy: c.energy, drift: c.drift, mood: c.mood, sheen: c.sheen, breath: c.breath, twist: c.twist, rain: e.rain, boost: e.boost,
        tempo: c.tempo, label: e.label, section: e.section, name: D.styleName(c.style, c.energy), code: D.stationCode(c) };
    }
  }
  D.Station = Station;
  D.VERSION = "2026.12.20.1";
})(globalThis.DUSK = globalThis.DUSK || {});
