/* A station: a composer and its engine with the dials as live settings. The page's worker and the Node runner
   both drive one of these, so the browser, the command line and housefm play the same thing. */
(function (D) {
  "use strict";
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v)));

  class Station {
    constructor({ seed = null, style = 0.0, energy = 0.45, drift = false, mood = null, rain = 0.0, boost = 0.0, sheen = D.DIALS.default_sheen, breath = D.DIALS.default_breath, band = D.DIALS.default_band } = {}) {
      this.comp = new D.Composer({ seed, style: clamp(style, 0, 1), energy: clamp(energy, 0, 1), drift: !!drift,
        mood: D.MOODS[mood] ? mood : null, sheen: clamp(sheen ?? D.DIALS.default_sheen, 0, 1), breath: clamp(breath ?? D.DIALS.default_breath, 0, 1), band: clamp(band ?? D.DIALS.default_band, 0, 1) });
      this.eng = new D.Engine(this.comp, { rain: clamp(rain, 0, 1), boost: clamp(boost, 0, 18) });
      if (D.gestures) D.gestures.warm();          // breaths' air, made before the music starts
      if (D.weird) D.weird.warm();
      if (D.synth.warm) D.synth.warm();      // every instrument once, so the first bars play as fast as the rest
    }
    /* style, energy, sheen, drift, mood ("" or null for none), rain, boost, preset, next. A new mood or preset starts a new
       song at the next bar. Returns whether what's already rendered ought to be thrown away (a new song). */
    set(s) {
      const c = this.comp;
      let fresh = false;
      if (s.mood !== undefined && (s.mood || null) !== c.mood && (s.mood in D.MOODS || !s.mood)) {
        c.mood = s.mood || null; c.skip = true; fresh = true;
      }
      if (s.preset in D.PRESETS) { [c.style, c.energy] = D.PRESETS[s.preset]; c.skip = true; fresh = true; }
      if (s.style !== undefined && s.style !== null) c.style = clamp(s.style, 0, 1);
      if (s.energy !== undefined && s.energy !== null) c.energy = clamp(s.energy, 0, 1);
      if (s.drift !== undefined && s.drift !== null) c.drift = !!s.drift;
      if (s.sheen !== undefined && s.sheen !== null) c.sheen = clamp(s.sheen, 0, 1);
      if (s.breath !== undefined && s.breath !== null) c.breath = clamp(s.breath, 0, 1);
      if (s.band !== undefined && s.band !== null) c.band = clamp(s.band, 0, 1);
      if (s.rain !== undefined && s.rain !== null) this.eng.rain = clamp(s.rain, 0, 1);
      if (s.boost !== undefined && s.boost !== null) this.eng.boost = clamp(s.boost, 0, 18);
      if (s.next) { c.skip = true; fresh = true; }
      return fresh;
    }
    bar() { return this.eng.renderBar(); }
    state() {
      const c = this.comp, e = this.eng;
      return { seed: c.seed, style: c.style, energy: c.energy, drift: c.drift, mood: c.mood, sheen: c.sheen, breath: c.breath, band: c.band, rain: e.rain, boost: e.boost,
        tempo: c.tempo, label: e.label, section: e.section, name: D.styleName(c.style, c.energy), code: D.stationCode(c) };
    }
  }
  D.Station = Station;
  D.VERSION = "1.5.1";
})(globalThis.DUSK = globalThis.DUSK || {});
