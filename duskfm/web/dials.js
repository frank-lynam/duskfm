/* The presets (each station's style, energy, sheen and twist: picking one moves those dials there; breath is the
   listener's own) and the seasons: shared by the engine, the page and the Python side (which reads the object below
   as JSON, so keep it JSON: double quotes, no comments inside, no trailing commas). */
(globalThis.DUSK = globalThis.DUSK || {}).DIALS =
{
  "presets": {"lofi": [0.0, 0.45, 0.15, 0.5], "chillhop": [0.12, 0.65, 0.2, 0.5], "chillwave": [0.5, 0.45, 0.5, 0.5],
              "synthwave": [0.92, 0.6, 0.75, 0.5], "nightdrive": [1.0, 0.85, 0.7, 0.55], "ambient": [0.45, 0.0, 0.4, 0.25],
              "chiptune": [0.9, 0.8, 0.0, 0.55], "vaporwave": [0.45, 0.35, 0.35, 0.5], "citypop": [0.75, 0.7, 0.8, 0.5],
              "darkwave": [1.0, 0.95, 0.3, 0.6], "dubstep": [1.0, 0.9, 0.4, 0.65], "dnb": [0.55, 0.85, 0.45, 0.6], "otherwave": [0.6, 0.6, 0.1, 0.35],
              "kosmische": [0.8, 0.55, 0.3, 0.25], "dubtechno": [0.6, 0.6, 0.2, 0.25], "pulse": [0.4, 0.5, 0.2, 0.3], "balearic": [0.35, 0.5, 0.55, 0.35], "futuregarage": [0.5, 0.7, 0.5, 0.4]},
  "preset_names": {"lofi": "lo-fi", "chillhop": "chillhop", "chillwave": "chillwave", "synthwave": "synthwave",
                   "nightdrive": "night drive", "ambient": "ambient", "chiptune": "chiptune", "vaporwave": "vaporwave",
                   "citypop": "city pop", "darkwave": "darkwave", "dubstep": "dubstep", "dnb": "drum & bass", "otherwave": "otherwave",
                   "kosmische": "kosmische", "dubtechno": "dub techno", "pulse": "pulse", "balearic": "balearic", "futuregarage": "future garage"},
  "flavours": {"chiptune": "chip", "vaporwave": "vapor", "darkwave": "dark", "dubstep": "dub", "dnb": "dnb", "citypop": "city", "otherwave": "otherwave",
                "kosmische": "kosmo", "dubtechno": "dubt", "pulse": "pulse", "balearic": "bale", "futuregarage": "garage"},
  "moods": ["spring", "summer", "fall", "winter"],
  "default_sheen": 0.5,
  "default_breath": 0,
  "default_twist": 0.5
}
;
