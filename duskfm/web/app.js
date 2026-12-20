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
    breath: num(hash.get("breath") ?? saved.breath, DUSK.DIALS.default_breath), twist: num(hash.get("twist") ?? saved.twist, DUSK.DIALS.default_twist), rain: num(saved.rain, 0), boost: num(saved.boost, 0), volume: num(saved.volume, 0.8),
    seed: hash.has("seed") ? Number(hash.get("seed")) : null,
    flavour: hash.get("flavour") ?? saved.flavour ?? null,              // chiptune, vaporwave, darkwave: set by their presets
  };
  const tuned = DUSK.readCode(hash.get("u"));          // a station code (#u=...): its seed and its dials
  if (tuned) { Object.assign(S, tuned); S.sheenSet = true; }
  if (!MOODS.includes(S.mood)) S.mood = null;
  if (!Object.values(FLAVOURS).includes(S.flavour)) S.flavour = null;
  const keep = () => { try { localStorage.setItem("duskfm", JSON.stringify({ style: S.style, energy: S.energy, sheen: S.sheen, sheenSet: S.sheenSet, breath: S.breath, twist: S.twist, flavour: S.flavour, mood: S.mood, drift: S.drift, rain: S.rain, boost: S.boost, volume: S.volume })); } catch (e) { /* private mode: fine */ } };

  let ctx = null, gain = null, analyser = null, scope = null, worker = null, started = false, playing = false;
  let nextTime = 0, pending = false, pendingGen = -1, gen = 0, ready = [], holding = false, restUntil = 0, tuneMsg = 0, dropouts = 0;
  const queued = [];                                 // {src, start, end, gen}
  let lastState = null, rate = 0;                   // how many times real time the engine renders here (smoothed)
  let workerUrl = null, restartTimer = null, restartFailures = 0, lastRestartAt = 0, failedWorker = null;

  /* Diagnostics: what happened, kept on the device (the last 200 lines, in localStorage), so a stop on a phone can be
     told afterwards: the footer's "copy diagnostics" puts it on the clipboard. And a watchdog: an engine that hasn't
     answered for 10 s while the music runs dry is restarted from its seed; already-scheduled audio keeps playing. */
  const LOGKEY = "duskfm-log";
  const diag = (() => { try { return JSON.parse(localStorage.getItem(LOGKEY) || "[]"); } catch (e) { return []; } })();
  function note(text) {
    const ahead = ctx && !holding ? (nextTime - ctx.currentTime).toFixed(1) : "-";
    diag.push(`${new Date().toISOString().slice(5, 19)} ${text} [${playing ? "playing" : "paused"}, ctx ${ctx ? ctx.state : "none"}, ` +
              `ahead ${ahead}s, rate ${rate ? rate.toFixed(1) : "?"}x, pending ${pending}]`);
    if (diag.length > 200) diag.splice(0, diag.length - 200);
    try { localStorage.setItem(LOGKEY, JSON.stringify(diag)); } catch (e) { /* full or private: the copy in memory still works */ }
  }
  let pendingSince = 0;
  function scheduleEngineRestart(why) {
    if (restartTimer) return;
    if (performance.now() - lastRestartAt > 30000) restartFailures = 0;   // only sustained health resets the backoff
    const delay = Math.min(10000, 500 * (2 ** restartFailures));
    restartFailures += 1;
    pending = true; pendingSince = performance.now();   // hold the pump while the old worker is quiescent
    note(`${why}; restarting in ${delay} ms`);
    showError("The engine hiccuped; restarting it while the scheduled music plays…");
    restartTimer = setTimeout(() => { restartTimer = null; restartEngine(why); }, delay);
  }
  function restartEngine(why) {
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
    lastRestartAt = performance.now();
    note("restarting the engine from the station seed: " + why + "; scheduled audio continues");
    try { worker.terminate(); } catch (e) { /* gone already */ }
    if (workerUrl) { URL.revokeObjectURL(workerUrl); workerUrl = null; }
    gen++; pending = false; pendingGen = -1; pendingSince = 0; ready = []; restUntil = 0; failedWorker = null;
    try {
      worker = makeWorker();
      worker.postMessage({ op: "start", id: gen, settings: { ...settings(), seed: lastState ? lastState.seed : S.seed } });
      pump();
    } catch (e) {
      worker = null;
      note("engine restart failed: " + e);
      scheduleEngineRestart("it could not restart");
    }
  }
  setInterval(() => {
    if (!worker || !playing) return;
    if (pending && performance.now() - pendingSince > 10000 && (!ctx || holding || nextTime - ctx.currentTime < 3))
      scheduleEngineRestart(`no bar for ${((performance.now() - pendingSince) / 1000).toFixed(0)} s`);
    if (ctx && ctx.state !== "running" && !document.hidden) { note("audio was " + ctx.state + ": resuming"); ctx.resume(); }
  }, 2000);
  document.addEventListener("visibilitychange", () => note(document.hidden ? "page hidden" : "page shown"));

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
    workerUrl = url;
    const w = new Worker(url);
    w.onmessage = (m) => { if (worker === w) onWorker(m); };   // a terminated worker cannot touch its replacement
    w.onerror = (e) => {
      if (worker !== w) return;
      failedWorker = w;
      note("engine crashed: " + (e.message || e)); showError("The engine stopped: " + (e.message || e) + " (restarting it)");
      scheduleEngineRestart("it crashed");
    };
    return w;
  }

  function settings() { return { style: S.style, energy: S.energy, sheen: S.sheen, breath: S.breath, twist: S.twist, flavour: S.flavour, mood: S.mood, drift: S.drift, rain: S.rain, boost: S.boost }; }

  function setupAudio() {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "playback" });
    ctx.onstatechange = () => note("audio " + ctx.state);
    gain = ctx.createGain();
    gain.gain.value = S.volume * S.volume;
    analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.82;
    gain.connect(analyser);
    scope = ctx.createAnalyser();             // the oscilloscope's window: long enough (~170 ms) to see a wobble
    scope.fftSize = 8192;
    gain.connect(scope);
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
    note(`page opened: duskfm ${VERSION}, ${navigator.userAgent.slice(0, 80)}`);
    worker = makeWorker();
    worker.postMessage({ op: "start", id: gen, settings: { ...settings(), seed: S.seed, slow: num(hash.get("slow"), 1) } });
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
    if (out.srcObject || out.src) out.play().catch((e) => note("the audio element wouldn't play: " + e));
    playing = true;
    note("play");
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
    note("pause");
    playing = false;
    if (ctx) ctx.suspend();
    const out = $("out");
    if (out.src || out.srcObject) out.pause();         // (the phone's media controls show it paused)
    ui();
  }

  function request() {
    if (pending || !worker || restartTimer) return;
    pending = true; pendingGen = gen; pendingSince = performance.now();
    worker.postMessage({ op: "bar", id: gen });
  }

  function pump() {
    if (pending || !worker || restartTimer) return;
    if (!ctx) { if (readySecs() < PREBUFFER) request(); return; }       // not playing yet: getting ready
    if (holding) { request(); return; }                                 // tapped: filling up before it sounds
    const have = nextTime - ctx.currentTime;
    if (have > 4 && performance.now() < restUntil) return;              // comfortably ahead: give the device a breather
    if (playing && have < ahead()) request();
  }

  function onWorker(m) {
    const msg = m.data;
    if (msg.op === "error") {
      failedWorker = worker;               // any error can leave partial state; only a replacement worker clears it
      note("engine error: " + msg.message);
      showError("The engine hit a problem: " + msg.message);
      scheduleEngineRestart("it hit an error");
      return;
    }
    if (msg.op !== "bar" || failedWorker === worker) return;
    if (!pending || msg.id !== pendingGen) return;                       // duplicate or unrelated: leave the request alone
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }   // a healthy answer cancels a watchdog restart
    pending = false; pendingGen = -1; showError("");
    if (msg.id !== gen) { pump(); return; }      // obsolete render finished: now request only the latest generation
    if (msg.ms > 0) {
      const now = msg.L.length / SR / (msg.ms / 1000);
      rate = rate ? rate * 0.7 + now * 0.3 : now;
      perf();
    }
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
    if (playing && nextTime > 0 && nextTime < ctx.currentTime - 0.01) {    // it ran dry: a gap was heard
      dropouts++; note(`dropout: ran dry ${(ctx.currentTime - nextTime).toFixed(1)} s`);
    }
    const at = Math.max(nextTime, ctx.currentTime + 0.05);
    src.start(at);
    const item = { src, start: at, end: at + n / SR, gen };
    queued.push(item);
    src.onended = () => { const i = queued.indexOf(item); if (i >= 0) queued.splice(i, 1); pump(); };
    nextTime = item.end;
    const state = msg.state;
    const showWhenPlaying = () => {
      if (item.gen !== gen || !queued.includes(item)) return;
      if (!playing || !ctx || ctx.state !== "running") { setTimeout(showWhenPlaying, 250); return; }
      const remaining = item.start - ctx.currentTime;
      if (remaining > 0.05) { setTimeout(showWhenPlaying, Math.max(30, remaining * 1000)); return; }
      showState(state);
    };
    setTimeout(showWhenPlaying, Math.max(0, (at - ctx.currentTime) * 1000 + 30));
  }

  /* a new song: what's queued is dropped, except the bar that's sounding and the one after it (so there's music to
     play while the new song is made: the change lands a bar later, without a gap) */
  function flush() {
    note("new song (flush)");
    gen++;                                       // an in-flight old bar finishes before the latest generation is requested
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
    note("set " + JSON.stringify(change));
    if (worker) worker.postMessage({ op: "set", id: gen, settings: change });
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
    $("twist").value = S.twist;
    $("twistname").textContent = S.twist < 0.15 ? "flow" : S.twist < 0.4 ? "steady" : S.twist <= 0.6 ? "as written" : S.twist < 0.85 ? "lively" : "wild";
    $("volume").value = S.volume; $("volv").textContent = Math.round(S.volume * 100) + "%";
    $("rain").value = S.rain; $("rainv").textContent = S.rain ? Math.round(S.rain * 100) + "%" : "off";
    $("boost").value = S.boost; $("boostv").textContent = S.boost ? "+" + S.boost + " dB" : "off";
    const fl = S.flavour && Object.keys(FLAVOURS).find((k) => FLAVOURS[k] === S.flavour);
    $("tunevals").textContent = [fl ? PRESET_NAMES[fl] : styleName(S.style, S.energy), (S.energy < 0.12 ? "no drums" : $("energyname").textContent + " energy"), $("sheenname").textContent,
      S.breath >= 0.03 ? $("breathname").textContent : "", Math.abs(S.twist - 0.5) > 0.1 ? $("twistname").textContent : "", S.rain ? "rain " + $("rainv").textContent : "", S.boost ? "boost " + $("boostv").textContent : ""]
      .filter(Boolean).join(" · ");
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
  function preset(name) { [S.style, S.energy, S.sheen, S.twist] = PRESETS[name]; S.sheenSet = true; S.flavour = FLAVOURS[name] || null; send({ preset: name }); flush(); keep(); dials(); }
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

  async function copyDiag() {                         // the diagnostics log, with where things stand now
    const st = window.duskfm.status(), text = `duskfm ${VERSION} diagnostics\nnow: ${JSON.stringify(st)}\n` + diag.join("\n");
    try { await navigator.clipboard.writeText(text); $("diag").textContent = "copied"; }
    catch (e) { showError(text); $("diag").textContent = "shown above"; }   // no clipboard here: select it by hand
    setTimeout(() => { $("diag").textContent = "Copy diagnostics"; }, 1500);
  }

  // a style's colours: the lo-fi, chillwave and synthwave palettes blended as the page blends them by the dial
  function styleColours(st) {
    const w = { lofi: Math.max(0, 1 - st / 0.5), chill: 1 - Math.abs(st - 0.5) / 0.5, synth: Math.max(0, (st - 0.5) / 0.5) }, out = {};
    for (const x of ["glow", "glow2", "card"]) out[x] = hex([0, 1, 2].map((i) => Object.entries(w).reduce((a, [k, v]) => a + v * palRGB[k][x][i], 0)));
    return out;
  }
  const TAGLINES = { lofi: "dusty beats", chillhop: "head-nod", chillwave: "hazy dusk", synthwave: "neon night", nightdrive: "open highway",
    ambient: "drift away", chiptune: "8-bit", vaporwave: "the mall at 3am", darkwave: "cold and driving", dubstep: "the drop",
    citypop: "Tokyo, 1983", dnb: "rolling at 174", otherwave: "from elsewhere", kosmische: "Berlin, 1974", dubtechno: "echoes in fog",
    pulse: "patterns phasing", balearic: "sunset terrace", futuregarage: "night bus, rain" };

  function build() {
    themeLoop();
    $("seed").onclick = shareCode;
    $("diag").onclick = copyDiag;
    $("ver").textContent = "v" + VERSION;
    for (const [k, [st]] of Object.entries(PRESETS)) {     // a tile in its own scene's colours; a tap tunes in and plays
      const b = document.createElement("button"), pal = FLAVOURS[k] ? PAL[FL_PAL[FLAVOURS[k]]] : styleColours(st);
      b.className = "station"; b.dataset.p = k;
      b.style.setProperty("--a", pal.glow); b.style.setProperty("--b", pal.glow2); b.style.setProperty("--c", pal.card);
      const n = document.createElement("span"), t = document.createElement("span");
      n.className = "n"; n.textContent = PRESET_NAMES[k]; t.className = "t"; t.textContent = TAGLINES[k] || "";
      b.append(n, t);
      b.onclick = () => { preset(k); if (!playing) start(); };
      $("presets").appendChild(b);
    }
    const tune = $("tune");                          // the dials stay open or folded as you left them
    const wide = window.matchMedia && window.matchMedia("(min-width: 900px) and (min-aspect-ratio: 5/4)").matches;   // (a computer has room for them: open until folded)
    try { const was = localStorage.getItem("duskfm-tune"); tune.open = was === null ? wide : was === "open"; } catch (e) { tune.open = wide; }
    tune.addEventListener("toggle", () => { try { localStorage.setItem("duskfm-tune", tune.open ? "open" : ""); } catch (e) { /* fine */ } });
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
    $("twist").oninput = (e) => { S.twist = Number(e.target.value); send({ twist: S.twist }); dials(); };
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
      else if (k === "t" || k === "T") { S.twist = Math.min(1, Math.max(0, Math.round((S.twist + (k === "t" ? 0.1 : -0.1)) * 100) / 100)); send({ twist: S.twist }); dials(); }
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
  /* The look follows the music. Palettes (colour tokens on :root) for lo-fi (warm browns, amber), chillwave (the
     dusk the page always had), synthwave (deep night, hot pink and cyan) and the four flavours, blended by the style
     dial (or a flavour) and eased, so a change glides over a second or two. */
  const PAL = {
    lofi:  { bg: "#17110d", bg2: "#221912", card: "#2a1f17", line: "#4a372a", text: "#f4e8d8", dim: "#bba58c", glow: "#ffb26b", glow2: "#e8835e", cool: "#9db4a0", sky: "#3a2418" },
    chill: { bg: "#14111f", bg2: "#1d1830", card: "#221c38", line: "#3a3058", text: "#efe7ff", dim: "#a99cc9", glow: "#ff9f6b", glow2: "#ff5fa2", cool: "#7c8cff", sky: "#2b2050" },
    synth: { bg: "#0b0819", bg2: "#140f2e", card: "#19123a", line: "#3a2a72", text: "#f3eaff", dim: "#a99cdc", glow: "#ff3fb8", glow2: "#26d6ff", cool: "#7c5cff", sky: "#2a0f4a" },
    chip:  { bg: "#0a0a1c", bg2: "#12123a", card: "#16163f", line: "#30307e", text: "#fcfcfc", dim: "#a8a8dc", glow: "#fc4040", glow2: "#fcd840", cool: "#40e070", sky: "#1a1a5a" },
    vapor: { bg: "#1d1530", bg2: "#291e44", card: "#2e2250", line: "#5e4c92", text: "#fff0fb", dim: "#d6badf", glow: "#ff9ad5", glow2: "#7ef3ff", cool: "#b49cff", sky: "#5a3a7a" },
    dark:  { bg: "#0b0608", bg2: "#160b0f", card: "#1a0d12", line: "#40181f", text: "#f6e6e8", dim: "#b38d94", glow: "#ff2a3a", glow2: "#ff7a3a", cool: "#9a2040", sky: "#3a0a12" },
    dub:   { bg: "#060906", bg2: "#0e150e", card: "#111a11", line: "#25401f", text: "#ecffe6", dim: "#a0c296", glow: "#a8ff1a", glow2: "#c04dff", cool: "#00ffc8", sky: "#14301a" },
    dnb:   { bg: "#050d14", bg2: "#0a1824", card: "#0d1f2e", line: "#1d4a5e", text: "#e6f8ff", dim: "#8fb8c8", glow: "#2ee6d6", glow2: "#4d8bff", cool: "#9b7bff", sky: "#0b2a3a" },
    otherwave: { bg: "#03100e", bg2: "#071c19", card: "#0a2420", line: "#1b4a42", text: "#e6fff6", dim: "#8fc4b6", glow: "#6dffb8", glow2: "#b27dff", cool: "#3fd8ff", sky: "#0a2a2a" },
    kosmo: { bg: "#05070f", bg2: "#0b1020", card: "#0e1428", line: "#253056", text: "#eef2ff", dim: "#9aa6cc", glow: "#ffb347", glow2: "#5ad1ff", cool: "#9c7bff", sky: "#101a3a" },
    dubt:  { bg: "#0a0c0e", bg2: "#12161a", card: "#161b20", line: "#2c353e", text: "#e8eef2", dim: "#9aa7b2", glow: "#7fb2d9", glow2: "#c8d6e0", cool: "#4f7d9c", sky: "#1a222a" },
    pulse: { bg: "#14110c", bg2: "#1e1a12", card: "#241f16", line: "#4a4030", text: "#fbf5e8", dim: "#c4b79a", glow: "#f2c46d", glow2: "#e07a4f", cool: "#8fbf9f", sky: "#2e2618" },
    bale:  { bg: "#1a0f14", bg2: "#26151c", card: "#2c1820", line: "#553040", text: "#fff1e8", dim: "#d9b3a6", glow: "#ff9a5c", glow2: "#ffd27a", cool: "#3fb8b0", sky: "#5a2a3a" },
    garage: { bg: "#07080d", bg2: "#0d0f18", card: "#11131f", line: "#262a40", text: "#e9ecf5", dim: "#98a0b8", glow: "#ffb35c", glow2: "#8a9bff", cool: "#5ad1c0", sky: "#141a2e" },
    city:  { bg: "#10122a", bg2: "#1a1c3e", card: "#1f2148", line: "#3e3f7a", text: "#fff4ec", dim: "#c9b8d6", glow: "#ff7e67", glow2: "#ffc94d", cool: "#4fd6c8", sky: "#3b2a66" },
  };
  const FL_PAL = { chip: "chip", vapor: "vapor", dark: "dark", dub: "dub", dnb: "dnb", city: "city", otherwave: "otherwave", kosmo: "kosmo", dubt: "dubt", pulse: "pulse", bale: "bale", garage: "garage" };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const hex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
  const KEYS = Object.keys(PAL.lofi), palRGB = {};
  for (const [k, v] of Object.entries(PAL)) palRGB[k] = Object.fromEntries(KEYS.map((x) => [x, rgb(v[x])]));
  // the scenes' weights by the dial (lo-fi, chillwave, synthwave: linear between 0, 0.5 and 1), a flavour taking over
  function sceneWeights() {
    const st = Math.min(1, Math.max(0, S.style)), w = { lofi: Math.max(0, 1 - st / 0.5), chill: 1 - Math.abs(st - 0.5) / 0.5, synth: Math.max(0, (st - 0.5) / 0.5) };
    const fl = FL_PAL[S.flavour];
    for (const k of ["chip", "vapor", "dark", "dub", "dnb", "city", "otherwave", "kosmo", "dubt", "pulse", "bale", "garage"]) w[k] = 0;
    if (fl) { for (const k of Object.keys(w)) w[k] = 0; w[fl] = 1; }
    return w;
  }
  let theme = null;
  function themeLoop() {
    let last = performance.now();
    const meta = document.querySelector('meta[name="theme-color"]');
    const tick = () => {
      requestAnimationFrame(tick);
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      const w = sceneWeights(), target = Object.fromEntries(KEYS.map((x) => [x, [0, 0, 0]]));
      for (const [k, wk] of Object.entries(w)) if (wk > 0) for (const x of KEYS) for (let c = 0; c < 3; c++) target[x][c] += palRGB[k][x][c] * wk;
      if (!theme) theme = JSON.parse(JSON.stringify(target));
      let moved = 0;
      const a = Math.min(1, dt * 2.2);
      for (const x of KEYS) for (let c = 0; c < 3; c++) { const d = target[x][c] - theme[x][c]; theme[x][c] += d * a; moved = Math.max(moved, Math.abs(d)); }
      if (moved > 0.4 || !tick.done) {
        const root = document.documentElement.style;
        for (const x of KEYS) root.setProperty("--" + x, hex(theme[x]));
        if (meta) meta.setAttribute("content", hex(theme.bg));
        tick.done = moved <= 0.4;
      }
    };
    tick();
  }

  /* The visualizer: a scene for each style, cross-faded by the same weights. Lo-fi: the bars, and a record spinning
     at 33 1/3. Chillwave: a sun sinking into waves that swell with the bass. Synthwave: the outrun sun and grid.
     Chiptune: pixel bars under pixel stars. Vaporwave: a checkerboard floor, a wireframe pyramid turning, scanlines.
     Darkwave: a skyline under a red sun, lightning on the hard hits. Dubstep: an oscilloscope, the wobble itself.
     Drum & bass: a tunnel of rings rushing at you. City pop: Tokyo bay at sunset, the skyline lit by the music.
     Otherwave: the overtone ladder, twelve strings each standing in its own harmonic (the throat singer's), lit by the music.
     Kosmische: a sequencer's wheel of sixteen steps among drifting stars. Dub techno: echoes spreading through fog.
     Pulse: two rings of twelve, one slowly slipping behind the other. Balearic: a low sun over the sea. Future garage:
     rain falling past the city's lights, blurred.
     The canvas is the page's whole background, and the page takes the leading scene's skin. Reduced motion: things hold still. */
  function draw() {
    const cv = $("viz"), g = cv.getContext("2d"), win = document.querySelector(".window");
    const bins = new Uint8Array(analyser.frequencyBinCount), wave = new Float32Array(scope.fftSize);
    let scopeGain = 4;
    const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const shown = { lofi: 0, chill: 0, synth: 0, chip: 0, vapor: 0, dark: 0, dub: 0, dnb: 0, city: 0, otherwave: 0, kosmo: 0, dubt: 0, pulse: 0, bale: 0, garage: 0 };
    let fy = 0, fh = 200, fx = 0, fw = 400, fl = 0, u = 1;  // the clear window's middle, height, centre, width and left edge on screen (a
                                                     // computer's wide layout: the right of the screen): each scene centres on it
    let scroll = 0, floor = 0, kickAvg = 0, pulse = 0, hit = 0, last = performance.now(), clock = 0, spin = 0;
    const css = (k) => (theme ? hex(theme[k]) : PAL.chill[k]);
    const skyline = Array.from({ length: 28 }, (_, i) => 0.25 + 0.7 * Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1));
    const stars = Array.from({ length: 40 }, (_, i) => [Math.abs(Math.sin(i * 78.233) * 9631.7) % 1, Math.abs(Math.sin(i * 39.425) * 1731.3) % 1]);
    const bars = (w, h, x0, alpha) => {
      const n = 48, grad = g.createLinearGradient(x0, 0, w, 0), bw = (w - x0) / n, barH = Math.min(h, Math.max(48, h * 0.28));
      grad.addColorStop(0, css("glow")); grad.addColorStop(1, css("glow2")); g.fillStyle = grad;
      for (let i = 0; i < n; i++) {
        const lo = Math.floor(Math.pow(i / n, 2) * bins.length * 0.5), hi = Math.max(lo + 1, Math.floor(Math.pow((i + 1) / n, 2) * bins.length * 0.5));
        let v = 0; for (let j = lo; j < hi; j++) v = Math.max(v, bins[j]);
        const bh = Math.max(2, (v / 255) * barH);
        g.globalAlpha = (0.35 + 0.65 * (v / 255)) * alpha;
        g.fillRect(x0 + i * bw + 1, h - bh, bw - 2, bh);
      }
    };
    const SCENES = {
      lofi(w, h, a) {                                // the record, then the bars beside it
        const r = Math.min(fw * 0.3, fh * 0.42), cx = fx, cy = fy;
        g.globalAlpha = a;
        g.fillStyle = "#0c0a09"; g.beginPath(); g.arc(cx, cy, r, 0, 2 * Math.PI); g.fill();
        g.strokeStyle = css("line"); g.lineWidth = 0.6;
        for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(cx, cy, r * (0.45 + k * 0.11), 0, 2 * Math.PI); g.stroke(); }
        g.strokeStyle = "rgba(255,255,255,0.18)"; g.lineWidth = 2;               // the light catching it, turning
        g.beginPath(); g.arc(cx, cy, r * 0.8, spin, spin + 0.6); g.stroke();
        g.fillStyle = css("glow"); g.beginPath(); g.arc(cx, cy, r * 0.32, 0, 2 * Math.PI); g.fill();
        g.fillStyle = "#0c0a09"; g.beginPath(); g.arc(cx, cy, 2, 0, 2 * Math.PI); g.fill();
        bars(w, h, fl, a);
      },
      chill(w, h, a) {                               // a pastel sun sinking into waves
        const hz = fy + fh * 0.15, r = Math.min(fw * 0.3, fh * 0.55) * (1 + 0.04 * pulse), cx = fx;
        g.globalAlpha = a;
        const sun = g.createRadialGradient(cx, hz, r * 0.2, cx, hz, r * 1.6);
        sun.addColorStop(0, css("glow")); sun.addColorStop(0.55, css("glow2")); sun.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = sun; g.fillRect(0, 0, w, hz);
        g.fillStyle = css("glow"); g.beginPath(); g.arc(cx, hz, r, Math.PI, 0); g.fill();
        for (let k = 0; k < 6; k++) {                // the waves: sines, slower and bigger toward you, swelling with the bass
          const y0 = hz + 6 + k * (h - hz) / 6, amp = (1.5 + k * 1.2) * (1 + 1.5 * kickAvg), sp = 0.6 + k * 0.25;
          g.strokeStyle = k % 2 ? css("cool") : css("glow2"); g.globalAlpha = a * (0.35 + 0.1 * k); g.lineWidth = 1 + k * 0.25;
          g.beginPath();
          for (let x = 0; x <= w; x += 6) { const y = y0 + amp * Math.sin(x / (30 + k * 12) + clock * sp + k); x ? g.lineTo(x, y) : g.moveTo(x, y); }
          g.stroke();
        }
        g.globalAlpha = a * 0.6; g.fillStyle = css("glow");        // its reflection, glinting
        for (let k = 0; k < 7; k++) { const y = hz + 4 + k * 6, half = r * (0.9 - k * 0.11) * (0.8 + 0.2 * Math.sin(clock * 3 + k)); g.fillRect(cx - half, y, 2 * half, 1.5); }
      },
      synth(w, h, a) {                               // the outrun sun and grid (its lines come toward you, like a road)
        const horizon = fy + fh * 0.3, cx = fx, r = Math.min(fw * 0.36, fh * 0.75) * (1 + 0.06 * pulse);
        g.globalAlpha = a;
        const sun = g.createLinearGradient(0, horizon - r, 0, horizon);
        sun.addColorStop(0, "#ffd36b"); sun.addColorStop(0.55, css("glow")); sun.addColorStop(1, css("glow2") === "#26d6ff" ? "#ff5fa2" : css("glow"));
        g.save(); g.beginPath(); g.arc(cx, horizon, r, Math.PI, 0); g.closePath(); g.clip();
        g.fillStyle = sun; g.fillRect(cx - r, horizon - r, 2 * r, r);
        g.globalCompositeOperation = "destination-out";
        for (let k = 0; k < 6; k++) { const y = horizon - r * (0.42 - k * 0.075), th = 1 + k * 1.1; if (y < horizon) g.fillRect(cx - r, y, 2 * r, th); }
        g.restore(); g.globalAlpha = a;
        g.save(); g.beginPath(); g.rect(0, horizon, w, h - horizon); g.clip();
        g.strokeStyle = css("glow"); g.globalAlpha = a * (0.45 + 0.55 * Math.min(1, pulse)); g.lineWidth = 1; g.shadowColor = css("glow"); g.shadowBlur = 6 * a;
        g.beginPath();
        for (let k = -14; k <= 14; k++) { g.moveTo(cx + k * fw * 0.02, horizon); g.lineTo(cx + k * fw * 0.22, h); }
        for (let k = 0; k < 9; k++) { const z = (k + scroll) / 9, y = horizon + (h - horizon) * Math.pow(z, 2.2); g.moveTo(0, y); g.lineTo(w, y); }
        g.stroke(); g.restore();
        g.globalAlpha = a * 0.9; g.fillStyle = css("glow2"); g.fillRect(0, horizon - 0.5, w, 1);
      },
      chip(w, h, a) {                                // pixels: stars, a scrolling ground, chunky bars
        const P = 6; g.globalAlpha = a;
        for (const [sx, sy] of stars) { const tw = (Math.sin(clock * 3 + sx * 40) + 1) / 2; g.globalAlpha = a * (0.3 + 0.7 * tw); g.fillStyle = css("text"); g.fillRect(Math.floor(sx * w / P) * P, Math.floor(sy * h * 0.45 / P) * P, P / 2, P / 2); }
        g.globalAlpha = a; g.fillStyle = css("cool");
        for (let x = -P * 2; x < w; x += P * 4) g.fillRect(Math.floor((x - scroll * P * 4)), h - P, P * 2, P);
        const n = Math.floor(w / (P * 3)), cols = [css("glow"), css("glow2"), css("cool")];
        for (let i = 0; i < n; i++) {
          const j = Math.floor(Math.pow(i / n, 1.6) * bins.length * 0.45), v = bins[j] / 255, cells = Math.round(v * (h * 0.7) / P);
          for (let c = 0; c < cells; c++) { g.fillStyle = cols[c < cells * 0.5 ? 2 : c < cells * 0.8 ? 1 : 0]; g.fillRect(i * P * 3, h - 2 * P - (c + 1) * P, P * 2, P - 1); }
        }
      },
      vapor(w, h, a) {                               // the checkerboard floor, a wireframe pyramid turning, scanlines
        const hz = Math.min(h * 0.9, fy + fh * 0.3); g.globalAlpha = a;
        const sky = g.createLinearGradient(0, 0, 0, hz); sky.addColorStop(0, "rgba(0,0,0,0)"); sky.addColorStop(1, css("glow")); g.globalAlpha = a * 0.5; g.fillStyle = sky; g.fillRect(0, 0, w, hz);
        g.globalAlpha = a;
        g.save(); g.beginPath(); g.rect(0, hz, w, h - hz); g.clip();
        for (let row = -2; row < 9; row++) {            // rows come toward you; the scroll runs over two rows, so the colours line up when it wraps
          const z0 = (row + floor) / 8, z1 = (row + 1 + floor) / 8;
          if (z1 <= 0 || z0 >= 1.1) continue;
          const y0 = hz + (h - hz) * Math.pow(Math.max(0, z0), 1.8), y1 = hz + (h - hz) * Math.pow(z1, 1.8);
          for (let col = -16; col < 16; col++) {
            const xs = (z) => fx + col * fw * 0.08 * (0.15 + z * 1.2), xe = (z) => fx + (col + 1) * fw * 0.08 * (0.15 + z * 1.2);
            g.fillStyle = ((row + col) % 2 + 2) % 2 ? css("glow") : css("glow2"); g.globalAlpha = a * 0.55;
            g.beginPath(); g.moveTo(xs(Math.max(0, z0)), y0); g.lineTo(xe(Math.max(0, z0)), y0); g.lineTo(xe(z1), y1); g.lineTo(xs(z1), y1); g.fill();
          }
        }
        g.restore();
        const ang = clock * 0.5, cx = fx, cy = fy - fh * 0.05, s2 = Math.min(fw * 0.3, fh * 0.45) * (1 + 0.05 * pulse);
        const P3 = [[0, -1, 0], [-1, 0.7, -1], [1, 0.7, -1], [1, 0.7, 1], [-1, 0.7, 1]].map(([x, y, z]) => { const X = x * Math.cos(ang) - z * Math.sin(ang), Z = x * Math.sin(ang) + z * Math.cos(ang), k = 3 / (4 + Z); return [cx + X * s2 * k, cy + y * s2 * k * 0.8]; });
        g.globalAlpha = a; g.strokeStyle = css("text"); g.lineWidth = 1.2;
        g.beginPath(); for (const [i, j] of [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [2, 3], [3, 4], [4, 1]]) { g.moveTo(...P3[i]); g.lineTo(...P3[j]); } g.stroke();
        g.globalAlpha = a * 0.08; g.fillStyle = "#000"; for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
        if (hit > 0.5) { const y = Math.floor((clock * 997) % h); g.globalAlpha = a * 0.6; g.drawImage(cv, 0, y * (cv.height / h), cv.width, 6 * (cv.height / h), 8, y, w, 6); }   // a glitch
      },
      dark(w, h, a) {                                // a skyline under a red sun, lightning on the hard hits
        const hz = h * 0.78; g.globalAlpha = a;
        const sky = g.createLinearGradient(0, 0, 0, hz); sky.addColorStop(0, "rgba(0,0,0,0)"); sky.addColorStop(1, css("glow")); g.globalAlpha = a * 0.55; g.fillStyle = sky; g.fillRect(0, 0, w, hz);
        g.globalAlpha = a; g.fillStyle = css("glow"); g.beginPath(); g.arc(fx + fw * 0.12, fy + fh * 0.35, Math.min(fw * 0.32, fh * 0.6) * (1 + 0.05 * pulse), Math.PI, 0); g.fill();
        if (hit > 0.7) { g.globalAlpha = a * 0.5 * hit; g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, hz); }
        const bw = w / skyline.length; g.globalAlpha = a; g.fillStyle = "#050203";
        const city = Math.max(h * 0.2, (h - fy - fh * 0.2) * 0.95);          // the towers rise to just under the sun
        skyline.forEach((bh, i) => g.fillRect(i * bw, h - bh * city, bw + 1, bh * city));
        skyline.forEach((bh, i) => { for (let y = h - bh * city + 5; y < h - 4; y += 7) for (let x = i * bw + 3; x < (i + 1) * bw - 3; x += 6) { const on = Math.sin(x * 13.1 + y * 7.7 + Math.floor(clock * 0.7 + x) * 3.3) > 0.55; if (on) { g.fillStyle = css("glow2"); g.globalAlpha = a * 0.6; g.fillRect(x, y, 2, 2); } } });
      },
      dub(w, h, a) {                                 // the oscilloscope: the waveform, the wobble itself
        let peak = 0; for (let i = 0; i < wave.length; i += 8) peak = Math.max(peak, Math.abs(wave[i]));
        if (peak > 0.002) scopeGain += (Math.min(40, 0.8 / peak) - scopeGain) * 0.08;
        g.globalAlpha = a * 0.25; g.strokeStyle = css("line"); g.lineWidth = 1; g.beginPath();
        for (let x = 0; x <= w; x += w / 10) { g.moveTo(x, 0); g.lineTo(x, h); } for (let y = 0; y <= h; y += h / 4) { g.moveTo(0, y); g.lineTo(w, y); } g.stroke();
        for (const [col, off, lw, al] of [[css("glow2"), 3, 1.5, 0.45], [css("glow"), 0, 2 + 2 * Math.min(1, pulse), 1]]) {
          g.globalAlpha = a * al; g.strokeStyle = col; g.lineWidth = lw; g.shadowColor = col; g.shadowBlur = 10 * a; g.beginPath();
          for (let i = 0; i < wave.length; i += 8) { const x = (i / (wave.length - 1)) * w, y = h / 2 + Math.max(-1, Math.min(1, wave[i] * scopeGain)) * h * 0.46 + off; i ? g.lineTo(x, y) : g.moveTo(x, y); }
          g.stroke(); g.shadowBlur = 0;
        }
      },
      dnb(w, h, a) {                                 // a tunnel of rings rushing at you: each lit by its band, the kick a flash
        const cx = fx, cy = fy, R = Math.hypot(fw, h) * 0.6, N = 14, ph = (clock * (0.55 + 0.5 * kickAvg)) % 1;
        for (let k = N - 1; k >= 0; k--) {
          const d = (k + 1 - ph) / N, r = R * Math.pow(d, 2.2), j = Math.min(bins.length - 1, Math.floor(Math.pow(1 - d, 1.5) * bins.length * 0.45));
          const v = bins[j] / 255;
          g.globalAlpha = a * (0.12 + 0.75 * v) * Math.min(1, d * 3); g.strokeStyle = k % 3 ? css("glow") : css("glow2");
          g.lineWidth = 1 + 3 * d * (1 + pulse); g.shadowColor = g.strokeStyle; g.shadowBlur = 8 * a * v;
          g.beginPath(); g.ellipse(cx, cy, r, r * 0.62, 0, 0, 2 * Math.PI); g.stroke();
        }
        g.shadowBlur = 0; g.globalAlpha = a * (0.25 + 0.5 * pulse); g.fillStyle = css("cool");
        g.beginPath(); g.arc(cx, cy, 3 + 10 * pulse, 0, 2 * Math.PI); g.fill();   // the far end of the tunnel
      },
      otherwave(w, h, a) {                               // the overtone ladder: string k stands in its k-th mode, lit by its band
        const N = 12, top = fy - fh * 0.42, gap = (fh * 0.84) / (N - 1), x0 = fl + fw * 0.08, x1 = fl + fw * 0.92;
        for (let k = 1; k <= N; k++) {
          const y = top + (k - 1) * gap, v = bins[Math.min(bins.length - 1, Math.floor(((k + 1) / (N + 2)) * bins.length * 0.35))] / 255;
          const amp = gap * 0.45 * (0.15 + v) * (still ? 0.6 : Math.sin(clock * (1.5 + k * 0.35)));
          g.globalAlpha = a * (0.25 + 0.7 * v); g.strokeStyle = k === 7 || k === 11 ? css("glow2") : css("glow");
          g.lineWidth = 1 + 1.5 * v; g.shadowColor = g.strokeStyle; g.shadowBlur = 10 * a * v;
          g.beginPath();
          for (let s2 = 0; s2 <= 96; s2++) { const t = s2 / 96, x = x0 + (x1 - x0) * t; g.lineTo(x, y + amp * Math.sin(Math.PI * k * t)); }
          g.stroke();
          g.globalAlpha = a * 0.5; g.fillStyle = css("cool");          // the nodes: where the string stands still
          for (let j = 1; j < k; j++) g.fillRect(x0 + ((x1 - x0) * j) / k - 1, y - 1, 2, 2);
        }
        g.shadowBlur = 0;
      },
      kosmo(w, h, a) {                               // the sequencer's wheel: sixteen steps, the one playing lit, among stars
        const cx = fx, cy = fy, r = Math.min(fw * 0.32, fh * 0.42), step = Math.floor(floor * 8) % 16;
        g.fillStyle = css("text");
        stars.forEach(([sx, sy], k) => { const d = ((sy + clock * 0.02 * (1 + (k % 3))) % 1); g.globalAlpha = a * 0.5 * d; g.fillRect(fl + ((sx - 0.5) * (0.3 + d) + 0.5) * fw, ((d - 0.5) * 1.4 + 0.5) * h, 1 + d, 1 + d); });
        for (let k = 0; k < 16; k++) {
          const ang = -Math.PI / 2 + (k / 16) * 2 * Math.PI, v = bins[Math.floor((k / 16) * bins.length * 0.3)] / 255, on = k === step;
          g.globalAlpha = a * (on ? 1 : 0.25 + 0.6 * v); g.fillStyle = on ? css("glow") : k % 4 ? css("glow2") : css("cool");
          g.shadowColor = g.fillStyle; g.shadowBlur = on ? 14 * a : 4 * v * a;
          g.beginPath(); g.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, ((on ? 6 : 3) + 4 * v) * u, 0, 2 * Math.PI); g.fill();
        }
        g.shadowBlur = 0; g.globalAlpha = a * 0.35; g.strokeStyle = css("glow"); g.lineWidth = 1 + 2 * pulse;
        g.beginPath(); g.arc(cx, cy, r * (0.55 + 0.1 * kickAvg), 0, 2 * Math.PI); g.stroke();
      },
      dubt(w, h, a) {                                // echoes spreading through fog
        const cx = fx, cy = fy, R = Math.min(fw, fh * 1.6) * 0.55;
        const fog = g.createRadialGradient(cx, cy, 0, cx, cy, R); fog.addColorStop(0, css("sky")); fog.addColorStop(1, "rgba(0,0,0,0)");
        g.globalAlpha = a * 0.8; g.fillStyle = fog; g.fillRect(cx - R, cy - R, 2 * R, 2 * R);
        for (let k = 0; k < 7; k++) {
          const ph = (scroll * 0.5 + k / 7) % 1, v = bins[Math.floor(((k + 2) / 12) * bins.length * 0.25)] / 255;
          g.globalAlpha = a * (1 - ph) * (0.25 + 0.6 * v); g.strokeStyle = k % 2 ? css("glow2") : css("glow"); g.lineWidth = (1 + 2 * (1 - ph)) * u;
          g.beginPath(); g.ellipse(cx, cy, R * ph, R * ph * 0.45, 0, 0, 2 * Math.PI); g.stroke();
        }
      },
      pulse(w, h, a) {                               // two rings of twelve: the outer slipping behind the inner, step by step
        const cx = fx, cy = fy, r = Math.min(fw * 0.3, fh * 0.42), lag = (clock * 0.05) % 1;
        for (const [rr, off, col] of [[r, 0, "glow"], [r * 0.72, lag * 2 * Math.PI / 12, "glow2"]]) for (let k = 0; k < 12; k++) {
          const ang = -Math.PI / 2 + (k / 12) * 2 * Math.PI + off, v = bins[Math.floor(((k % 6) / 6) * bins.length * 0.3 + 2)] / 255, now = Math.floor(floor * 4 + k) % 12 === 0;
          g.globalAlpha = a * (now ? 0.95 : 0.3 + 0.6 * v); g.fillStyle = css(col);
          g.beginPath(); g.arc(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr, (3 + 5 * v + (now ? 3 : 0)) * u, 0, 2 * Math.PI); g.fill();
        }
      },
      bale(w, h, a) {                                // a low sun over the sea, the swell lit by the music
        const horizon = fy + fh * 0.2, cx = fx, r = Math.min(fw * 0.28, fh * 0.5);
        const sky = g.createLinearGradient(0, horizon - fh, 0, horizon); sky.addColorStop(0, "rgba(0,0,0,0)"); sky.addColorStop(1, css("sky"));
        g.globalAlpha = a; g.fillStyle = sky; g.fillRect(0, horizon - fh, w, fh);
        const sun = g.createLinearGradient(0, horizon - r, 0, horizon); sun.addColorStop(0, css("glow2")); sun.addColorStop(1, css("glow"));
        g.fillStyle = sun; g.beginPath(); g.arc(cx, horizon, r, Math.PI, 0); g.fill();
        g.globalAlpha = a * 0.92; g.fillStyle = css("bg"); g.fillRect(0, horizon, w, h - horizon);
        for (let k = 0; k < 10; k++) {
          const y = horizon + 4 + k * 6, v = bins[Math.floor((k / 10) * bins.length * 0.3)] / 255, half = r * (0.9 - k * 0.07) * (0.7 + 0.5 * v);
          g.globalAlpha = a * (0.6 - k * 0.05); g.fillStyle = k % 2 ? css("glow2") : css("glow");
          g.fillRect(cx - half + 6 * Math.sin(clock * 0.8 + k), y, 2 * half, 1.5);
        }
      },
      garage(w, h, a) {                              // rain past the city's lights, out of focus
        for (let k = 0; k < 14; k++) {
          const x = fl + ((Math.sin(k * 12.9898) * 43758.5453) % 1 + 1) % 1 * fw, y = fy + (((Math.sin(k * 78.233) * 9631.7) % 1 + 1) % 1 - 0.5) * fh;
          const v = bins[Math.floor((k / 14) * bins.length * 0.4)] / 255, rad = (10 + 26 * (((k * 7) % 5) / 4)) * u;
          const b = g.createRadialGradient(x, y, 0, x, y, rad); b.addColorStop(0, k % 3 ? css("glow") : css("glow2")); b.addColorStop(1, "rgba(0,0,0,0)");
          g.globalAlpha = a * (0.15 + 0.5 * v); g.fillStyle = b; g.fillRect(x - rad, y - rad, 2 * rad, 2 * rad);
        }
        g.strokeStyle = css("dim"); g.lineWidth = 1;
        for (let k = 0; k < 60; k++) {
          const x = fl + ((k * 0.618) % 1) * fw + 20 * Math.sin(k), y = (((k * 0.377) + clock * (0.35 + (k % 4) * 0.08)) % 1) * h;
          g.globalAlpha = a * 0.25; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 2 * u, y + 12 * u); g.stroke();
        }
      },
      city(w, h, a) {                                // Tokyo bay at sunset: the striped sun, the skyline lit by the music, the water
        const horizon = fy + fh * 0.25, cx = fx, r = Math.min(fw * 0.3, fh * 0.6);
        g.globalAlpha = a;
        const sky = g.createLinearGradient(0, 0, 0, horizon); sky.addColorStop(0, css("sky")); sky.addColorStop(1, css("glow"));
        g.globalAlpha = a * 0.55; g.fillStyle = sky; g.fillRect(0, 0, w, horizon); g.globalAlpha = a;
        const sun = g.createLinearGradient(0, horizon - r, 0, horizon); sun.addColorStop(0, css("glow2")); sun.addColorStop(1, css("glow"));
        g.fillStyle = sun; g.beginPath(); g.arc(cx, horizon - r * 0.15, r, Math.PI, 0); g.fill();
        g.fillStyle = css("sky");                    // the sun's stripes, thicker toward the horizon
        for (let k = 0; k < 5; k++) { const y = horizon - r * 0.15 - r * (0.42 - k * 0.09); g.fillRect(cx - r, y, 2 * r, 1.5 + k * 1.3); }
        const n = skyline.length, bw = w / n;        // the skyline: windows lighting with their band of the spectrum
        for (let i = 0; i < n; i++) {
          const bh = fh * 0.55 * skyline[i] * (0.6 + 0.4 * ((i * 7) % 5) / 4), x = i * bw, top = horizon - bh;
          g.globalAlpha = a; g.fillStyle = css("bg2"); g.fillRect(x, top, bw - 1, bh);
          const v = bins[Math.floor((i / n) * bins.length * 0.4)] / 255;
          g.fillStyle = (i % 3) ? css("glow2") : css("cool");
          for (let y = top + 4; y < horizon - 4; y += 7) for (let wx = x + 3; wx < x + bw - 4; wx += 6) {
            const lit = Math.abs(Math.sin(wx * 12.9898 + y * 78.233) * 43758.5453) % 1;
            if (lit < v * 0.9) { g.globalAlpha = a * (0.5 + 0.5 * v); g.fillRect(wx, y, 2, 3); }
          }
        }
        g.globalAlpha = a * 0.9; g.fillStyle = css("bg"); g.fillRect(0, horizon, w, h - horizon);   // the bay
        for (let k = 0; k < 9; k++) {                // the sun on the water, rippling with the bass
          const y = horizon + 5 + k * 7, half = r * (0.75 - k * 0.07) * (0.8 + 0.25 * Math.sin(clock * 2.5 + k) + 0.3 * kickAvg);
          g.globalAlpha = a * (0.55 - k * 0.05); g.fillStyle = k % 2 ? css("glow2") : css("glow"); g.fillRect(cx - half, y, 2 * half, 1.5);
        }
        const car = ((clock * 0.12) % 1.2 - 0.1) * w;   // a car's lights on the bridge, now and then
        g.globalAlpha = a * 0.8; g.fillStyle = css("glow"); g.fillRect(car, horizon - 2, 14, 2); g.fillStyle = css("text"); g.fillRect(car + 14, horizon - 2, 3, 2);
      },
    };
    const frame = () => {
      requestAnimationFrame(frame);
      if (document.hidden) return;
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      const target = sceneWeights(), ease = Math.min(1, dt * 2.2);
      for (const k of Object.keys(shown)) { shown[k] += (target[k] - shown[k]) * ease; if (shown[k] < 0.003) shown[k] = 0; }
      let top = "chill", most = 0; for (const k of Object.keys(shown)) if (shown[k] > most) { most = shown[k]; top = k; }
      if (document.documentElement.dataset.skin !== top) document.documentElement.dataset.skin = top;   // the page's skin follows the scene
      const w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1, wr = win.getBoundingClientRect();
      fh = wr.height; fy = Math.max(fh * 0.4, Math.min(h - fh * 0.4, wr.top + fh / 2));   // follows the page as it scrolls, never off screen
      fw = wr.width > 0.8 * w ? w : wr.width; fl = fw === w ? 0 : wr.left; fx = fl + fw / 2;   // (a phone's window spans the screen)
      u = Math.max(1, Math.min(fw, fh) / 320);         // small things grow with a big window
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      analyser.getByteFrequencyData(bins); if (shown.dub > 0) scope.getFloatTimeDomainData(wave);
      let low = 0; for (let j = 1; j < 6; j++) low += bins[j]; low /= 5 * 255;     // the kick's band
      kickAvg += (low - kickAvg) * Math.min(1, dt * 4);
      const kick = Math.max(0, low - kickAvg) * 4;
      pulse = Math.max(pulse * Math.exp(-dt * 7), kick); hit = Math.max(hit * Math.exp(-dt * 9), kick > 0.9 ? 1 : 0);
      const tempo = (lastState && lastState.tempo) || 100;
      if (!still && playing) { scroll = (scroll + dt * tempo / 60) % 1; floor = (floor + dt * tempo / 60) % 2; clock += dt; spin = (spin + dt * 2 * Math.PI * 33.3 / 60) % (2 * Math.PI); }
      for (const k of Object.keys(SCENES)) if (shown[k] > 0) { g.save(); SCENES[k](w, h, shown[k]); g.restore(); }
      g.globalAlpha = 1;
    };
    frame();
  }

  build();
  boot();
  // what's going on, for tests and the curious (read-only)
  window.duskfm = { diagnostics: () => diag.slice(), status: () => ({ playing, started, queued: queued.length, ready: readySecs(), ahead: ctx && !holding ? nextTime - ctx.currentTime : 0, holding, dropouts, rate,
    pending, generation: gen, restarting: Boolean(restartTimer), failed: Boolean(failedWorker), state: lastState, settings: { ...S }, time: ctx ? ctx.currentTime : 0 }) };
})();
