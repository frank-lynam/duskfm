/* The page's audio worker: renders bars off the main thread and hands them over (transferred, not copied). */
(function (D) {
  "use strict";
  let station = null;
  self.onmessage = (m) => {
    const msg = m.data;
    try {
      if (msg.op === "start") station = new D.Station(msg.settings || {});
      else if (msg.op === "set" && station) station.set(msg.settings || {});
      else if (msg.op === "bar" && station) {
        const t0 = performance.now();
        const [l, r] = station.bar();
        const ms = performance.now() - t0;
        const L = Float32Array.from(l), R = Float32Array.from(r);
        self.postMessage({ op: "bar", id: msg.id, L, R, ms, state: station.state() }, [L.buffer, R.buffer]);
      }
    } catch (e) {
      self.postMessage({ op: "error", message: String(e && e.stack || e) });
    }
  };
})(globalThis.DUSK);
