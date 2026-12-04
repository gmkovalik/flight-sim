# Flight Simulator

A flight simulator that runs in the browser. Fly airliners, warbirds, business jets and fighters over real
satellite imagery, real terrain and every paved runway on Earth, with combat missions for the military aircraft.
You can also drive cars, a Humvee and an M1 Abrams, sail a destroyer, a patrol boat, a yacht or a container ship,
or command a Virginia-class submarine, in free mode or in a battle matched to the vehicle.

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

| O | Refuel and rearm (see below); Shift+O sends an air tanker home |
| . | Speed up refuelling time ×1 / ×10 / ×60 |

**Vehicles:** W/S drive or engine telegraph, A/D steer or rudder, B hand brake, mouse drag aims the turret,
Space fires the gun, Enter fires a missile, R switches weapon, C smoke/chaff/noisemakers.
Submarine: ↑/↓ order depth, P periscope depth, Shift+P surface, Space sonar ping, Enter torpedo.
Ships and the submarine: . sets time compression ×1 / ×2 / ×4 / ×8 (it drops back to ×1 on a threat).

**Inside views (key 1):** cars and the Humvee put you in the driver's seat, with a working speedometer, tachometer
and steering wheel. The M1 puts you in the driver's station, looking out through the three vision blocks. The
submarine opens its control room: sonar waterfalls, fire control, the nav chart, ship control and two photonics-mast
displays. Press 1 again for the Humvee roof gun, the tank gunner's sight or the periscope.

**Speeds:** the destroyer makes about 32 kt and the patrol boat about 35 kt. The container ship makes about 24 kt.
The Virginia does about 20 kt on the surface and about 35 kt deep, where it doesn't push a bow wave.
Under water you see the surface from below (Snell's window), shafts of sunlight, drifting particles and the real
sea bed. The light fades and turns blue with depth.

**Refuelling:** aircraft stop on an airfield, set the parking brake (Shift+B) and idle, then press O: a fuel
truck (and a weapons loader for military jets) drives up. In the air, O calls a KC-135 boom tanker (F-16, F-22,
A-10, B-52) or a KC-130J drogue tanker (F/A-18). Cars get directions to the nearest real petrol station from
OpenStreetMap. The Humvee and the tank get HEMTT supply trucks. Warships refuel at sea from a fleet oiler. The
yacht uses a fuel dock near the shore. The submarine is nuclear powered and never refuels.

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
