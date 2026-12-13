/* Station codes, shared by the engine (a station's state says its code) and the page (which reads one from #u=). */
(function (D) {
  "use strict";
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v)));
  /* A station code: the seed and the dials in one string, "5f3a09c2-0073801a000080": eight hex digits of seed, then a
     byte each for style, energy, sheen and breath (0-255 for 0-1), then the season (0 none, 1-4 as in dials.js), then the flavour (FLAV's index, one hex digit), then a byte for the
     twist (flow 0 .. wild 255).
     It tunes the same station again, in the same version of duskfm. */
  const DIALS5 = ["style", "energy", "sheen", "breath"], FLAV = [null, "chip", "vapor", "dark", "dub", "dnb", "city", "otherwave", "kosmo", "dubt", "pulse", "bale", "garage"];
  D.stationCode = (s) => {
    const hex = (v, w) => Math.max(0, Math.round(v)).toString(16).padStart(w, "0").slice(-w);
    const mood = D.DIALS.moods.indexOf(s.mood) + 1;
    return hex(Number(s.seed) >>> 0, 8) + "-" + DIALS5.map((k) => hex(clamp(s[k] ?? 0, 0, 1) * 255, 2)).join("") + hex(mood, 1) + hex(FLAV.indexOf(s.flavour || null), 1) + hex(clamp(s.twist ?? 0.5, 0, 1) * 255, 2);
  };
  D.readCode = (text) => {                         // -> {seed, style, ..., mood}, or null if it isn't one
    const m = /^([0-9a-f]{8})-?([0-9a-f]{12})$/i.exec(String(text || "").trim());
    if (!m) return null;
    const h = (m[1] + m[2]).toLowerCase();
    const out = { seed: parseInt(h.slice(0, 8), 16) };
    DIALS5.forEach((k, i) => { out[k] = Math.round((parseInt(h.slice(8 + 2 * i, 10 + 2 * i), 16) / 255) * 100) / 100; });
    out.mood = D.DIALS.moods[parseInt(h[16], 16) - 1] || null;
    out.flavour = FLAV[parseInt(h[17], 16)] || null;
    out.twist = Math.round((parseInt(h.slice(18, 20), 16) / 255) * 100) / 100;
    return out;
  };
})(globalThis.DUSK = globalThis.DUSK || {});
