/* The page: the engine runs in a worker (made from the source embedded in this page, so it works from a saved
   file with no server), bars come back as audio and are scheduled end to end, a few seconds ahead. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const PRESETS = DUSK.DIALS.presets, PRESET_NAMES = DUSK.DIALS.preset_names, MOODS = DUSK.DIALS.moods, FLAVOURS = DUSK.DIALS.flavours || {};
  const AHEAD = 7;                                   // seconds of music kept rendered ahead (20 on a slower device)
  const PREBUFFER = 20;                              // seconds made ready before play is pressed
  const START = 8;                                   // play waits for at least this much (15 on a slower device)
  const TUNING = ["tuning in…", "faint signal", "locking on", "from the other side"];
  const SR = 44100;
  const VERSION = "__VERSION__";

  const saved = (() => { try { return JSON.parse(localStorage.getItem("duskfm") || "{}"); } catch (e) { return {}; } })();
  const hash = new URLSearchParams(location.hash.slice(1));
  const num = (v, d) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? d : Number(v));
  const S = {
    style: num(hash.get("style") ?? saved.style, 0.0), energy: num(hash.get("energy") ?? saved.energy, 0.45),
    mood: hash.get("mood") ?? saved.mood ?? null, drift: (hash.get("drift") ?? saved.drift) === true || hash.get("drift") === "1",
    // (a sheen saved before it had a default isn't a choice: only a dial someone moved is kept)
    sheen: num(hash.get("sheen") ?? (saved.sheenSet ? saved.sheen : null), DUSK.DIALS.default_sheen),
    breath: num(hash.get("breath") ?? saved.breath, DUSK.DIALS.default_breath), rain: num(saved.rain, 0), boost: num(saved.boost, 0), volume: num(saved.volume, 0.8),
    seed: hash.has("seed") ? Number(hash.get("seed")) : null,
    flavour: hash.get("flavour") ?? saved.flavour ?? null,              // chiptune, vaporwave, darkwave: set by their presets
  };
  const tuned = DUSK.readCode(hash.get("u"));          // a station code (#u=...): its seed and its dials
  if (tuned) { Object.assign(S, tuned); S.sheenSet = true; }
  if (!MOODS.includes(S.mood)) S.mood = null;
  if (!Object.values(FLAVOURS).includes(S.flavour)) S.flavour = null;
  const keep = () => { try { localStorage.setItem("duskfm", JSON.stringify({ style: S.style, energy: S.energy, sheen: S.sheen, sheenSet: S.sheenSet, breath: S.breath, flavour: S.flavour, mood: S.mood, drift: S.drift, rain: S.rain, boost: S.boost, volume: S.volume })); } catch (e) { /* private mode: fine */ } };

  let ctx = null, gain = null, analyser = null, worker = null, started = false, playing = false;
  let nextTime = 0, pending = false, gen = 0, ready = [], holding = false, restUntil = 0, tuneMsg = 0, dropouts = 0;
  const queued = [];                                 // {src, start, end}
  let lastState = null, rate = 0;                   // how many times real time the engine renders here (smoothed)

  function styleName(st, e) {
    if (e < 0.12) return "ambient";
    if (st < 0.3) return e > 0.6 ? "chillhop" : "lo-fi";
    if (st < 0.7) return "chillwave";
    return e > 0.78 ? "night drive" : "synthwave";
  }

  function showError(msg) { const el = $("err"); el.textContent = msg; el.style.display = msg ? "block" : "none"; }

  function makeWorker() {
    const src = $("dusk-engine").textContent;
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    const w = new Worker(url);
    w.onmessage = onWorker;
    w.onerror = (e) => showError("The engine stopped: " + (e.message || e));
    return w;
  }

  function settings() { return { style: S.style, energy: S.energy, sheen: S.sheen, breath: S.breath, flavour: S.flavour, mood: S.mood, drift: S.drift, rain: S.rain, boost: S.boost }; }

  function setupAudio() {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "playback" });
    gain = ctx.createGain();
    gain.gain.value = S.volume * S.volume;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.82;
    gain.connect(analyser);
    /* On a phone, the music goes straight to the speaker, and an <audio> element loops ten seconds of silence beside
       it, so the phone treats the page as media (lock-screen controls, playing on in the background). It used to
       play the music itself as a live stream, but Android plays a stream through its call-audio path, whose buffer
       starts small and grows only after it has stuttered: the first half-minute stuttered. #route=stream: the old way. */
    const out = $("out"), phone = /Android|iPhone|iPad/.test(navigator.userAgent);
    if (phone && hash.get("route") === "stream" && ctx.createMediaStreamDestination && "srcObject" in out) {
      const dest = ctx.createMediaStreamDestination();
      analyser.connect(dest);
      out.srcObject = dest.stream;
      out.play().catch(() => { analyser.disconnect(); analyser.connect(ctx.destination); });
      return;
    }
    analyser.connect(ctx.destination);
    if (phone) { out.src = silence(10); out.loop = true; out.play().catch(() => {}); }
  }

  function silence(seconds) {                          // a quiet WAV, made here (no file to fetch): 8 kHz, 8-bit
    const n = Math.round(8000 * seconds), b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    const str = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
    str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true);
    v.setUint16(34, 8, true); str(36, "data"); v.setUint32(40, n, true); b.fill(128, 44);
    return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
  }

  /* The engine starts as the page loads: it has music ready before play is pressed (only the speakers wait for a
     tap), so play starts from a full buffer instead of stuttering while a slow device catches up. */
  function boot() {
    worker = makeWorker();
    worker.postMessage({ op: "start", settings: { ...settings(), seed: S.seed, slow: num(hash.get("slow"), 1) } });
    setInterval(pump, 250);
    setInterval(() => { if (rate) perf(); }, 1000);
    pump();
  }
  const readySecs = () => ready.reduce((a, b) => a + b.L.length / SR, 0);
  // how far ahead to keep: more on a device that only just keeps up
  const ahead = () => (rate && rate < 2 ? 20 : AHEAD);

  /* Play starts from a real buffer: tapped before enough has come in, it waits (tuning in) until there is, so a phone
     isn't playing from a few seconds' margin while its engine races to catch up. */
  const startNeed = () => (rate && rate < 2 ? 15 : START);   // a slower device: more in hand before it sounds
  function start() {
    if (!ctx) {
      started = true;
      setupAudio();
      draw();
      holding = true;
    }
    ctx.resume();
    const out = $("out");
    if (out.srcObject || out.src) out.play().catch(() => {});
    playing = true;
    ui();
    release();
    pump();
  }
  function release() {                               // enough has come in: on air
    if (!holding) return;
    if (readySecs() < startNeed()) { tuning(); return; }
    holding = false;
    nextTime = ctx.currentTime + 0.1;
    for (const b of ready.splice(0)) schedule(b);   // what was made while the page waited
  }
  function tuning() {
    const pct = Math.min(99, Math.round((100 * readySecs()) / startNeed()));
    $("label").textContent = `receiving… ${pct}%`;
    $("band").textContent = TUNING[Math.floor(tuneMsg++ / 6) % TUNING.length];
  }

  function pause() {
    playing = false;
    if (ctx) ctx.suspend();
    const out = $("out");
    if (out.src || out.srcObject) out.pause();         // (the phone's media controls show it paused)
    ui();
  }

  function request() { pending = true; worker.postMessage({ op: "bar", id: gen }); }

  function pump() {
    if (pending || !worker) return;
    if (!ctx) { if (readySecs() < PREBUFFER) request(); return; }       // not playing yet: getting ready
    if (holding) { request(); return; }                                 // tapped: filling up before it sounds
    const have = nextTime - ctx.currentTime;
    if (have > 4 && performance.now() < restUntil) return;              // comfortably ahead: give the device a breather
    if (playing && have < ahead()) request();
  }

  function onWorker(m) {
    const msg = m.data;
    if (msg.op === "error") { pending = false; showError("The engine hit a problem: " + msg.message); return; }
    if (msg.op !== "bar") return;
    pending = false;
    if (msg.ms > 0) {
      const now = msg.L.length / SR / (msg.ms / 1000);
      rate = rate ? rate * 0.7 + now * 0.3 : now;
      perf();
    }
    if (msg.id !== gen) { pump(); return; }         // rendered before a skip: not wanted
    if (!ctx || holding) ready.push(msg); else schedule(msg);
    if (holding && playing) release();
    // comfortably ahead, the engine rests between bars (half as long as a bar took), so the device isn't flat out
    if (ctx && !holding) restUntil = performance.now() + msg.ms * 0.5;
    pump();
  }

  function schedule(msg) {
    const n = msg.L.length;
    const buf = ctx.createBuffer(2, n, SR);
    buf.copyToChannel(msg.L, 0);
    buf.copyToChannel(msg.R, 1);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(gain);
    if (playing && nextTime > 0 && nextTime < ctx.currentTime - 0.01) dropouts++;   // it ran dry: a gap was heard
    const at = Math.max(nextTime, ctx.currentTime + 0.05);
    src.start(at);
    const item = { src, start: at, end: at + n / SR };
    queued.push(item);
    src.onended = () => { const i = queued.indexOf(item); if (i >= 0) queued.splice(i, 1); pump(); };
    nextTime = item.end;
    const state = msg.state;
    setTimeout(() => { if (queued.includes(item) || ctx.currentTime >= item.start) showState(state); }, Math.max(0, (at - ctx.currentTime) * 1000));
  }

  /* a new song: what's queued is dropped, except the bar that's sounding and the one after it (so there's music to
     play while the new song is made: the change lands a bar later, without a gap) */
  function flush() {
    gen++;
    pending = false;
    if (!ctx || holding) { ready = []; pump(); return; }
    $("band").textContent = "retuning…";
    const now = ctx.currentTime;
    let keepUntil = now + 0.05, next = false;
    for (const q of queued.slice()) {
      if (q.start <= now) keepUntil = Math.max(keepUntil, q.end);
      else if (!next && q.start <= keepUntil + 0.01) { next = true; keepUntil = q.end; }
      else { try { q.src.stop(); } catch (e) { /* already stopped */ } queued.splice(queued.indexOf(q), 1); }
    }
    nextTime = keepUntil;
    pump();
  }

  function send(change) {
    if (worker) worker.postMessage({ op: "set", settings: change });
    keep();
  }

  function showState(st) {
    lastState = st;
    const [head, ...rest] = st.label.split(" · ");
    const band = rest.pop() || "";
    $("label").textContent = [head, ...rest.filter((x) => !/BPM$/.test(x))].join(" · ");
    $("band").textContent = band;
    $("section").textContent = st.section || "—";
    $("tempo").textContent = Math.round(st.tempo) + " BPM";
    $("seed").textContent = "universe " + st.code;
    $("seed").dataset.code = st.code;
    if (st.drift) { S.style = st.style; S.energy = st.energy; dials(); }
    if ("mediaSession" in navigator && window.MediaMetadata) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: head + (st.mood ? " · " + st.mood : ""), artist: "duskfm · from the other side", album: band });
    }
  }

  function perf() {
    const el = $("perf"), have = ctx && !holding ? Math.max(0, nextTime - ctx.currentTime) : readySecs();
    el.textContent = `engine ${rate >= 10 ? Math.round(rate) : rate.toFixed(1)}× real time · ${Math.round(have)} s ${ctx && !holding ? "ahead" : "received"}${dropouts ? ` · ${dropouts} dropout${dropouts > 1 ? "s" : ""}` : ""}`;
    el.className = rate < 1.05 ? "behind" : rate < 1.5 ? "tight" : "";
    el.title = rate < 1.05 ? "This device can't make the music as fast as it plays: expect gaps. Fewer other tabs or apps may help."
      : rate < 1.5 ? "Keeping up, with little to spare." : "Comfortably ahead.";
  }

  // ---- controls
  function dials() {
    $("style").value = S.style; $("energy").value = S.energy;
    $("stylename").textContent = styleName(S.style, S.energy);
    $("energyname").textContent = S.energy < 0.12 ? "no drums" : Math.round(S.energy * 100) + "%";
    $("sheen").value = S.sheen;
    $("sheenname").textContent = S.sheen < 0.05 ? "dusty" : S.sheen < 0.7 ? "a little sheen" : "polished";
    $("breath").value = S.breath;
    $("breathname").textContent = S.breath < 0.03 ? "none" : S.breath < 0.45 ? "breathy" : S.breath < 0.8 ? "breaths and sighs" : "expressive";
    $("volume").value = S.volume; $("volv").textContent = Math.round(S.volume * 100) + "%";
    $("rain").value = S.rain; $("rainv").textContent = S.rain ? Math.round(S.rain * 100) + "%" : "off";
    $("boost").value = S.boost; $("boostv").textContent = S.boost ? "+" + S.boost + " dB" : "off";
    for (const b of $("presets").children) {
      const [s, e] = PRESETS[b.dataset.p];
      b.setAttribute("aria-pressed", String(Math.abs(s - S.style) < 0.005 && Math.abs(e - S.energy) < 0.005 && (FLAVOURS[b.dataset.p] || null) === (S.flavour || null)));
    }
    for (const b of $("moods").children) b.setAttribute("aria-pressed", String((b.dataset.m || null) === S.mood));
    $("drift").setAttribute("aria-pressed", String(S.drift));
  }

  function ui() {
    $("play").setAttribute("aria-label", playing ? "Pause" : "Play");
    $("playicon").setAttribute("d", playing ? "M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z" : "M7 4.5v15l13-7.5z");
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  }

  function setStyle(v) { S.style = Math.min(1, Math.max(0, v)); send({ style: S.style }); dials(); }
  function setEnergy(v) { S.energy = Math.min(1, Math.max(0, v)); send({ energy: S.energy }); dials(); }
  function setSheen(v) { S.sheenSet = true; S.sheen = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100; send({ sheen: S.sheen }); dials(); }
  function setVolume(v) {
    S.volume = Math.min(1, Math.max(0, v));
    if (gain) gain.gain.setTargetAtTime(S.volume * S.volume, ctx.currentTime, 0.03);
    keep(); dials();
  }
  function preset(name) { [S.style, S.energy] = PRESETS[name]; S.flavour = FLAVOURS[name] || null; send({ preset: name }); flush(); keep(); dials(); }
  function mood(m) { if ((m || null) === S.mood) return; S.mood = m || null; send({ mood: S.mood || "" }); flush(); dials(); }
  function next() { send({ next: true }); flush(); }
  function lift() { send({ lift: true }); flush(); }       // a build, then the drop: from the bar after this one

  async function shareCode() {                        // the footer's universe: a link that tunes this station again
    const code = $("seed").dataset.code;
    if (!code) return;
    const link = location.href.split("#")[0] + "#u=" + code, was = $("seed").textContent;
    try { await navigator.clipboard.writeText(link); $("seed").textContent = "link copied"; }
    catch (e) { $("seed").textContent = code; }
    setTimeout(() => { $("seed").textContent = was; }, 1500);
  }

  function build() {
    $("seed").onclick = shareCode;
    $("ver").textContent = "v" + VERSION;
    for (const [k] of Object.entries(PRESETS)) {
      const b = document.createElement("button");
      b.className = "chip"; b.textContent = PRESET_NAMES[k]; b.dataset.p = k;
      b.onclick = () => preset(k);
      $("presets").appendChild(b);
    }
    for (const m of [null, ...MOODS]) {
      const b = document.createElement("button");
      b.className = "chip"; b.textContent = m || "none"; b.dataset.m = m || "";
      b.onclick = () => mood(m);
      $("moods").appendChild(b);
    }
    $("play").onclick = () => (playing ? pause() : start());
    $("next").onclick = next;
    $("lift").onclick = lift;
    $("drift").onclick = () => { S.drift = !S.drift; send({ drift: S.drift }); dials(); };
    $("style").oninput = (e) => setStyle(Number(e.target.value));
    $("energy").oninput = (e) => setEnergy(Number(e.target.value));
    $("sheen").oninput = (e) => setSheen(Number(e.target.value));
    $("breath").oninput = (e) => { S.breath = Number(e.target.value); send({ breath: S.breath }); dials(); };
    $("volume").oninput = (e) => setVolume(Number(e.target.value));
    $("rain").oninput = (e) => { S.rain = Number(e.target.value); send({ rain: S.rain }); dials(); };
    $("boost").oninput = (e) => { S.boost = Number(e.target.value); send({ boost: S.boost }); dials(); };
    if ("mediaSession" in navigator) {
      const ms = navigator.mediaSession;
      try {
        ms.setActionHandler("play", start);
        ms.setActionHandler("pause", pause);
        ms.setActionHandler("nexttrack", next);
        try { ms.setActionHandler("previoustrack", lift); } catch (e) { /* not on every browser */ }   // the wheel's back button: lift
      } catch (e) { /* not every action is known everywhere */ }
    }
    // where it's installable (an https host that serves its service worker), it keeps itself for offline use
    const sw = document.querySelector('meta[name="duskfm-offline"]');
    if (sw && "serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register(sw.content).catch(() => {});
    // save the page itself, to open later with no connection (it's one file: everything is in it)
    if (location.protocol.startsWith("http")) {
      const b = $("save");
      b.hidden = false;
      b.onclick = async () => {
        try {
          const text = await (await fetch(location.href.split("#")[0], { cache: "no-store" })).text();
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([text], { type: "text/html" }));
          a.download = "duskfm.html";
          document.body.appendChild(a); a.click(); a.remove();
        } catch (e) { showError("Couldn't save the page: " + e); }
      };
    }
    document.addEventListener("keydown", (e) => {
      if (e.target.tagName === "INPUT" && e.key.startsWith("Arrow")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key;
      if (k === " ") { e.preventDefault(); playing ? pause() : start(); }
      else if (k === "ArrowRight") setStyle(S.style + 0.1);
      else if (k === "ArrowLeft") setStyle(S.style - 0.1);
      else if (k === "ArrowUp") { e.preventDefault(); setEnergy(S.energy + 0.1); }
      else if (k === "ArrowDown") { e.preventDefault(); setEnergy(S.energy - 0.1); }
      else if (k === "n") next();
      else if (k === ".") setSheen(S.sheen + 0.1);
      else if (k === ",") setSheen(S.sheen - 0.1);
      else if (k === "d") $("drift").click();
      else if (k === "m") mood([null, ...MOODS][([null, ...MOODS].indexOf(S.mood) + 1) % 5]);
      else if (k === "r") { const lv = [0, 0.35, 0.7]; S.rain = lv[(lv.indexOf(lv.reduce((a, b) => (Math.abs(b - S.rain) < Math.abs(a - S.rain) ? b : a))) + 1) % 3]; send({ rain: S.rain }); dials(); }
      else if (k === "+" || k === "=") setVolume(S.volume + 0.05);
      else if (k === "-" || k === "_") setVolume(S.volume - 0.05);
      else if ("123456789".includes(k) && k.length === 1) preset(Object.keys(PRESETS)[Number(k) - 1]);
    });
    dials();
    ui();
  }

  // ---- a little light to watch: the music's spectrum, softly
  /* The visualizer: frequency bars; past the middle of the style dial they fade into an outrun scene (a striped sun
     setting on the horizon, swelling with the kick, and a neon grid rushing toward you at the song's tempo), the
     canvas growing to hold it. Lo-fi keeps the bars as they were. Reduced motion: the grid holds still. */
  function draw() {
    const cv = $("viz"), g = cv.getContext("2d");
    const bins = new Uint8Array(analyser.frequencyBinCount);
    const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let scroll = 0, kickAvg = 0, pulse = 0, last = performance.now(), shown = 0;
    const synthness = (st) => { const x = Math.min(1, Math.max(0, (st - 0.6) / 0.4)); return x * x * (3 - 2 * x); };
    const frame = () => {
      requestAnimationFrame(frame);
      if (document.hidden) return;
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      shown += (synthness(S.style) - shown) * Math.min(1, dt * 3);       // the scene eases in and out as the dial moves
      const sw = shown < 0.01 ? 0 : shown, cssH = Math.round(48 + 112 * sw);
      if (cv.style.height !== cssH + "px") cv.style.height = cssH + "px";
      const w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      analyser.getByteFrequencyData(bins);
      if (sw > 0) {
        let low = 0; for (let j = 1; j < 6; j++) low += bins[j]; low /= 5 * 255;   // the kick's band
        kickAvg += (low - kickAvg) * Math.min(1, dt * 4);
        pulse = Math.max(pulse * Math.exp(-dt * 7), Math.max(0, low - kickAvg) * 4);
        const tempo = (lastState && lastState.tempo) || 110;
        if (!still && playing) scroll = (scroll + dt * tempo / 60) % 1;            // one grid line a beat
        g.globalAlpha = sw;
        const horizon = h * 0.56, cx = w / 2;
        // the sun: warm at the top to pink at the horizon, cut by stripes that widen toward the bottom
        const r = Math.min(w * 0.22, horizon * 0.92) * (1 + 0.06 * pulse);
        const sun = g.createLinearGradient(0, horizon - r, 0, horizon);
        sun.addColorStop(0, "#ffd36b"); sun.addColorStop(0.55, "#ff9f6b"); sun.addColorStop(1, "#ff5fa2");
        g.save(); g.beginPath(); g.arc(cx, horizon, r, Math.PI, 0); g.closePath(); g.clip();
        g.fillStyle = sun; g.fillRect(cx - r, horizon - r, 2 * r, r);
        g.globalCompositeOperation = "destination-out";
        for (let k = 0; k < 6; k++) { const y = horizon - r * (0.42 - k * 0.075), th = 1 + k * 1.1; if (y < horizon) g.fillRect(cx - r, y, 2 * r, th); }
        g.restore(); g.globalAlpha = sw;
        // the grid: lines from the vanishing point, and rows rushing in (spaced as if on a plane receding)
        g.save(); g.beginPath(); g.rect(0, horizon, w, h - horizon); g.clip();
        const ink = 0.45 + 0.55 * Math.min(1, pulse);
        g.strokeStyle = `rgba(255, 95, 162, ${ink})`; g.lineWidth = 1; g.shadowColor = "#ff5fa2"; g.shadowBlur = 6 * sw;
        g.beginPath();
        for (let k = -10; k <= 10; k++) { g.moveTo(cx + k * w * 0.02, horizon); g.lineTo(cx + k * w * 0.22, h); }
        for (let k = 0; k < 9; k++) { const z = (k + 1 - scroll) / 9, y = horizon + (h - horizon) * Math.pow(z, 2.2); g.moveTo(0, y); g.lineTo(w, y); }
        g.stroke(); g.restore();
        g.globalAlpha = sw * 0.9; g.fillStyle = "#7c8cff"; g.fillRect(0, horizon - 0.5, w, 1);   // the horizon's line
      }
      const n = 48, grad = g.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "#ff9f6b"); grad.addColorStop(1, "#ff5fa2");
      g.fillStyle = grad;
      const bw = w / n, barH = Math.min(h, 48);
      for (let i = 0; i < n; i++) {
        const lo = Math.floor(Math.pow(i / n, 2) * bins.length * 0.5), hi = Math.max(lo + 1, Math.floor(Math.pow((i + 1) / n, 2) * bins.length * 0.5));
        let v = 0;
        for (let j = lo; j < hi; j++) v = Math.max(v, bins[j]);
        const bh = Math.max(2, (v / 255) * barH);
        g.globalAlpha = (0.35 + 0.65 * (v / 255)) * (1 - sw);
        g.fillRect(i * bw + 1, h - bh, bw - 2, bh);
      }
      g.globalAlpha = 1;
    };
    frame();
  }

  build();
  boot();
  // what's going on, for tests and the curious (read-only)
  window.duskfm = { status: () => ({ playing, started, queued: queued.length, ready: readySecs(), ahead: ctx && !holding ? nextTime - ctx.currentTime : 0, holding, dropouts, rate,
    state: lastState, settings: { ...S }, rate, time: ctx ? ctx.currentTime : 0 }) };
})();
