/* The page's audio worker: renders bars off the main thread and hands them over (transferred, not copied). */
(function (D) {
  "use strict";
  let station = null, slow = 1;          // slow: act a device this many times slower (#slow=4, for testing)
  self.onmessage = (m) => {
    const msg = m.data;
    try {
      if (msg.op === "start") { station = new D.Station(msg.settings || {}); slow = Math.max(1, Number((msg.settings || {}).slow) || 1); }
      else if (msg.op === "set" && station) station.set(msg.settings || {});
      else if (msg.op === "bar" && station) {
        const t0 = performance.now();
        const [l, r] = station.bar();
        let ms = performance.now() - t0;
        if (slow > 1) { const until = performance.now() + ms * (slow - 1); while (performance.now() < until) { /* a slower device */ } ms = performance.now() - t0; }
        const L = Float32Array.from(l), R = Float32Array.from(r);
        self.postMessage({ op: "bar", id: msg.id, L, R, ms, state: station.state() }, [L.buffer, R.buffer]);
      }
    } catch (e) {
      self.postMessage({ op: "error", id: msg.id, message: String(e && e.stack || e) });
    }
  };
})(globalThis.DUSK);
