# Flight Simulator

A flight simulator that runs in the browser. Fly airliners, warbirds, business jets and fighters over real
satellite imagery, real terrain and every paved runway on Earth, with combat missions for the military aircraft.

**Play:** open the GitHub Pages site for this repository (Settings → Pages shows the address).

## Controls (default)

| Key | Action |
|---|---|
| W S or ↑ ↓ | Pitch |
| A D or ← → | Roll |
| Q E | Rudder |
| Shift / Ctrl (or + −, PgUp PgDn) | Throttle |
| G | Landing gear |
| F / V | Flaps down / up |
| B | Wheel brakes |
| Tab, 1–5 | Camera views |
| Space | Guns |
| Enter | Fire missile (the weapon is chosen automatically for the target; R switches type) |
| T / U | Next target / designate what you are looking at (anything: aircraft, ships, vehicles, a ground point) |
| K, Shift+K | Radar range, radar on/standby |
| J | Target camera (picture-in-picture) |
| Z, hold X | Zoom 1×–8×, zoom in close |
| N | Drop bomb (follow the CCIP pipper) |
| C | Flares |
| Esc | Menu |

The full list is in the sim's Help screen.

## Running it locally

It needs to be served over HTTP (ES modules don't load from `file://`):

```
python serve.py
```

then open http://127.0.0.1:8130/. On Windows, `launch.pyw` does the same and opens it in its own window.

## Data

Elevation: AWS / Mapzen Terrain Tiles (SRTM, GMTED, ETOPO). Imagery: Esri World Imagery, EOX Sentinel-2
cloudless (contains modified Copernicus Sentinel data), OpenStreetMap. Buildings and roads: © OpenStreetMap
contributors (ODbL) via the Overpass API. Runways: OurAirports (public domain). Rendering: three.js.
