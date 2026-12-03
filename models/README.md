# Real aircraft models

Drop glTF binary files (`.glb`) here to replace the built-in procedural aircraft.

1. Download a model you are allowed to use (for example a free, CC-licensed aircraft from Sketchfab, exported as glTF Binary).
2. Copy it into this folder, e.g. `c172.glb`.
3. List it in `index.json` under the aircraft id:

```json
{
  "c172": { "file": "c172.glb", "rotY": 0 },
  "b38m": { "file": "737max.glb", "rotY": 90 }
}
```

- `rotY` (degrees) turns the model so its nose points forward. Try 0, 90, 180 or 270.
- The model is scaled automatically to the real aircraft length (`lengthM` overrides it).
- `y` and `z` (metres) nudge it up or back if the wheels do not sit on the ground.

Aircraft ids: c172, extra, p51, kingair, cj4, a320, b738, b38m, b77w, b744, a388, c130, b52, f16, f18, f22, su27, a10.
