/* The presets and the seasons: shared by the engine, the page and the Python side (which reads the object below
   as JSON, so keep it JSON: double quotes, no comments inside, no trailing commas). */
(globalThis.DUSK = globalThis.DUSK || {}).DIALS =
{
  "presets": {"lofi": [0.0, 0.45], "chillhop": [0.12, 0.65], "chillwave": [0.5, 0.45],
              "synthwave": [0.92, 0.6], "nightdrive": [1.0, 0.85], "ambient": [0.45, 0.0],
              "chiptune": [0.9, 0.8], "vaporwave": [0.45, 0.35], "citypop": [0.75, 0.7],
              "darkwave": [1.0, 0.95], "dubstep": [1.0, 0.9], "dnb": [0.55, 0.85], "otherwave": [0.6, 0.6]},
  "preset_names": {"lofi": "lo-fi", "chillhop": "chillhop", "chillwave": "chillwave", "synthwave": "synthwave",
                   "nightdrive": "night drive", "ambient": "ambient", "chiptune": "chiptune", "vaporwave": "vaporwave",
                   "citypop": "city pop", "darkwave": "darkwave", "dubstep": "dubstep", "dnb": "drum & bass", "otherwave": "otherwave"},
  "flavours": {"chiptune": "chip", "vaporwave": "vapor", "darkwave": "dark", "dubstep": "dub", "dnb": "dnb", "citypop": "city", "otherwave": "otherwave"},
  "moods": ["spring", "summer", "fall", "winter"],
  "default_sheen": 0.5,
  "default_breath": 0
}
;
