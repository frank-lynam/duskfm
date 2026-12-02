/* The presets and the seasons: shared by the engine, the page and the Python side (which reads the object below
   as JSON, so keep it JSON: double quotes, no comments inside, no trailing commas). */
(globalThis.DUSK = globalThis.DUSK || {}).DIALS =
{
  "presets": {"lofi": [0.0, 0.45], "chillhop": [0.12, 0.65], "chillwave": [0.5, 0.45],
              "synthwave": [0.92, 0.6], "nightdrive": [1.0, 0.85], "ambient": [0.45, 0.0]},
  "preset_names": {"lofi": "lo-fi", "chillhop": "chillhop", "chillwave": "chillwave", "synthwave": "synthwave",
                   "nightdrive": "night drive", "ambient": "ambient"},
  "moods": ["spring", "summer", "fall", "winter"],
  "default_sheen": 0.5,
  "default_breath": 0.35,
  "default_band": 0.5
}
;
