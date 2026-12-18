/* The Node runner: duskfm's engine for programs that aren't a browser (the duskfm command, housefm).

   One JSON command a line on stdin; replies on stdout, each a JSON line, and for audio that line is followed by its
   frames of interleaved stereo PCM ("s16": 16-bit little-endian, "f32": 32-bit float).
     {"op": "start", "seed": 1, "style": 0, "energy": 0.45, "drift": false, "mood": null, "rain": 0, "boost": 0, "format": "s16"}
     {"op": "set", "style": 0.5, ...}         (also sheen, breath, twist, band, mood, preset, next, drift, rain, boost; no reply)
     {"op": "bar"}                            -> {"frames": n, "state": {...}} + n frames
     {"op": "note", "inst": "felt", "note": 60, "dur": 1, "vel": 0.6, "style": 0} -> {"frames": n} + n frames (one note)
       (an orchestra instrument by name, "cello", or "orch" with "timbre": {"cello": 0.5, "trombone": 0.5}; "vibrato": cents; "play": "jazz")
     {"op": "info"}                           -> {"version", "presets", "moods", "instruments"} */
"use strict";
const path = require("path");
const readline = require("readline");
for (const f of ["dials.js", "core.js", "compose.js", "synth.js", "orchestra.js", "gestures.js", "vocal.js", "weird.js", "fx.js", "engine.js", "codes.js", "station.js"]) require(path.join(__dirname, f));
const D = globalThis.DUSK;

function pcm(l, r, format) {
  const n = l.length;
  if (format === "f32") {
    const out = new Float32Array(2 * n);
    for (let i = 0; i < n; i++) { out[2 * i] = l[i]; out[2 * i + 1] = r[i]; }
    return Buffer.from(out.buffer);
  }
  const out = new Int16Array(2 * n);                 // (every platform Node runs on is little-endian)
  for (let i = 0; i < n; i++) {
    out[2 * i] = Math.round(Math.max(-1, Math.min(1, l[i])) * 32767);
    out[2 * i + 1] = Math.round(Math.max(-1, Math.min(1, r[i])) * 32767);
  }
  return Buffer.from(out.buffer);
}

function send(head, body) {
  return new Promise((resolve) => {
    const ok = process.stdout.write(JSON.stringify(head) + "\n");
    const ok2 = body ? process.stdout.write(body) : true;
    if (ok && ok2) resolve(); else process.stdout.once("drain", resolve);
  });
}

async function main() {
  let station = null, format = "s16";
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let cmd;
    try { cmd = JSON.parse(line); } catch (e) { await send({ error: "not JSON: " + line.slice(0, 80) }); continue; }
    try {
      if (cmd.op === "start") {
        format = cmd.format === "f32" ? "f32" : "s16";
        station = new D.Station(cmd);
      } else if (cmd.op === "set") {
        if (station) station.set(cmd);
      } else if (cmd.op === "bar") {
        if (!station) station = new D.Station({});
        const [l, r] = station.bar();
        await send({ frames: l.length, state: station.state() }, pcm(l, r, format));
      } else if (cmd.op === "note") {
        if (!D.synth.TONAL[cmd.inst] && !D.synth.DRUMS[cmd.inst] && cmd.inst !== "bass" && cmd.inst !== "eguitar" && D.weird.LEVEL[cmd.inst] === undefined
          && cmd.inst !== "orch" && !D.orchestra.RECIPES[cmd.inst] && !D.vocal.KINDS.includes(cmd.inst)) throw new Error("no such instrument: " + cmd.inst);
        const x = D.synth.render(cmd.inst, Number(cmd.note ?? 60), Number(cmd.dur ?? 1), Number(cmd.vel ?? 0.6), Number(cmd.style ?? 0), 0, 0, { chord: cmd.chord, beat: cmd.beat, seed: cmd.seed, timbre: cmd.timbre, vibrato: cmd.vibrato, play: cmd.play, vowel: cmd.vowel });
        const [l, r] = Array.isArray(x) ? x : [x, x];
        await send({ frames: l.length }, pcm(l, r, cmd.format === "f32" ? "f32" : format));
      } else if (cmd.op === "info") {
        await send({ version: D.VERSION, presets: D.PRESETS, moods: Object.keys(D.MOODS),
          instruments: [...Object.keys(D.synth.TONAL), "bass", "eguitar", ...Object.keys(D.synth.DRUMS), ...D.weird.KINDS, ...D.orchestra.NAMES, "orch", ...D.vocal.KINDS] });
      } else {
        await send({ error: "unknown op: " + cmd.op });
      }
    } catch (e) {
      await send({ error: String(e && e.message || e) });
    }
  }
}
main();
