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

**Airports and airline flights:** choose *Airline flight*, a destination, a load factor and a flight number, and
start *At a gate, engines off*. Real terminals, stands and taxiways come from OpenStreetMap. Passengers board over
the jet bridge (9 opens the doors; . speeds boarding up ×10 / ×60). Then push back (7), ask for a taxi route (6) and
follow the green centreline lights to the red stop bar at the hold line. Taxi assist (8) holds the speed, or drives
the route for you. After landing, ask for a route to a stand (6), stop on the docking display's STOP mark, set the
parking brake and open the doors. The result screen scores the landing, the passengers and the timing.

| Key | Action |
|---|---|
| 6 | Taxi route from ground control |
| 7 | Pushback (A/D swing the tail) |
| 8 | Taxi assist: speed hold → auto-taxi → off |
| 9 | Doors and jet bridge |
| 0 | Operations panel |
| Shift+P | Autopilot NAV (flight plan, then the approach) |
| . | Boarding time ×10 / ×60, or time ×2 / ×4 in cruise with the autopilot on |

**Boeing 787-9 Dreamliner:** in a United-style livery: blue belly, engines and tail with a globe, raked wingtips
that flex upward, serrated engine nacelles and the 787's large windows. Its flight deck has five large landscape
screens (PFD with a flight-info strip, navigation display, EICAS, an electronic checklist and systems page), a
standby instrument, keypads and cursor controls on the pedestal, and a head-up display for each pilot that lines
up with the outside view. While an airliner boards or unloads at a gate, its cargo doors open, belt loaders (and a
container loader on wide-bodies) drive up, and baggage trains loop around the aircraft, stopping at the loaders
while bags ride up the belt. The *Dreamliner to Hawaii* mission (SFO to Honolulu) shows all of it.

**Landmarks:** famous places are modelled by hand and stand where they really are. They are fitted to their
OpenStreetMap footprints, and the generic buildings underneath them are left out. Most of them light up at night.
- Rome: the Colosseum, St Peter's Basilica and Square, the Pantheon, the Vittoriano, Castel Sant'Angelo.
- Paris: the Eiffel Tower, the Arc de Triomphe, Notre-Dame, the Louvre Pyramid, Sacré-Cœur.
- London: Big Ben, the London Eye, Tower Bridge.
- New York: the Statue of Liberty, the Empire State Building.
- San Francisco: the Golden Gate Bridge.
- Sydney: the Opera House, the Harbour Bridge.
- Elsewhere: the Leaning Tower of Pisa, the Giza pyramids and Sphinx, the Burj Khalifa, the Taj Mahal, Christ the
  Redeemer, the Space Needle, the CN Tower, the Brandenburg Gate, the Sagrada Família.

Mission waypoints accept a landmark name (e.g. `COLOSSEUM 1500`). Ready-made tours:
- *Paris to Rome*: an A320 from CDG to Fiumicino.
- *Rome sightseeing*.
- *Paris by night*.
- *Thames run*.
- *Hudson River tour*.
- *Under the Golden Gate*.
- *The Pyramids*.
- *Sydney Harbour*.

**Mission designer:** *My missions* lets you build your own: aircraft, departure airport and start (gate, runway,
final, in the air), destination, passengers and cargo, waypoints, the end condition (park at a gate, land, reach
the runway), time of day, weather, wind, a time limit and a callsign. Missions are saved in the browser and can be
exported and imported as JSON. A few ready-made ones are included (SFO–LAX shuttle, taxi practice, island hopper,
transatlantic, pattern work).

**Air traffic control:** ` or ' opens the radio menu (or click RADIO in the ATC box at the top right), and 1–9
choose a call: IFR clearance, pushback, taxi, ready for departure, higher / lower, direct, descent, landing, going
around, mayday. Controllers hand you from Clearance to Ground, Tower, Departure, Center, Approach, Tower and
Ground, with voices, frequencies and squawk codes. They assign altitudes and headings, vector you onto the ILS and
call nearby traffic. *Set AP* copies the assignment to the autopilot. Altitude and heading deviations, speeding below
10,000 ft and taking off or landing without a clearance appear in the flight result. Light aircraft without a
destination fly VFR: the tower clears you off, then "call when you want to land".

**Nuclear weapons:** bombers carry B61 gravity bombs (Shift+N, drop above 900 m: drag chute, airburst at 550 m).
The submarine fires Tomahawk cruise missiles (conventional or W80 nuclear) and Mk 45 nuclear torpedoes. The Humvee
carries a Davy Crockett, and destroyers carry Tomahawks. A detonation brings a fireball, a condensation ring, a
mushroom cloud with its stem, a shock front that flattens buildings and trees as it spreads, scorched ground and a
camera shake.

**Submarine:** Space fires the selected weapon, R cycles torpedo / Harpoon / Tomahawk / nuclear Tomahawk / nuclear
torpedo, and Shift+Space pings the sonar. The Virginia-class model has an anechoic-tiled hull, a rounded sail with
bridge windows and raised masts, hull number 774 on both sides of the sail, bow planes, cruciform stern planes with
end plates, a pump-jet, payload-tube hatches, flank sonar arrays and a towed-array fairing.

**Under the sea:** warm shallow water has coral reefs (brain, staghorn and table corals, sea fans, sponges,
anemones, urchins, starfish), temperate coasts have kelp forests, and deeper water has rocks, sponges and the odd
shipwreck. The animals have lofted bodies, shaped fins and real eyes: schools of sardines, tangs, chromis, snapper,
clownfish, jacks and cod; reef sharks with gill slits; squid and a giant squid; jellyfish that glow in the dark;
manta rays; green turtles with scuted shells; and humpback whales. Below 250 m it gets dark: the sub's floodlight
comes on and bioluminescent snow drifts past.

**Vehicles:** cars have rounded bodies with wheel arches, a glass cabin with pillars, alloy wheels with brakes,
headlamps and tail lamps that light up at night, mirrors, door lines and number plates. The M1 and T-72 have road
wheels, tracks with links, sprockets, bolted skirt panels, stowage, antennas, smoke dischargers and unit numbers
(B-23 on the M1's turret and bumper, 512 on the T-72). The Humvee has a brush guard, mirrors, jerrycans, an antenna
and bumper codes. Paint, armour, track and interior surfaces are textured.

**Buildings:** heights come from the map (height, levels, min_height and roof:levels; building:part pieces give
complex buildings their real shape). Facades come from the building:material tag where it exists. Otherwise the
building type and the region decide: brick, ashlar stone with arched windows, Haussmann stone with iron balconies in
Paris, stucco with green shutters around the Mediterranean, clapboard houses in the Americas, concrete ribbon windows,
glass curtain walls and towers, apartment balconies, parking decks, and stone for churches. Shops and lobbies line
the ground floors. Roofs are tiled on slopes and gravel or membrane on flat tops, with lift overruns and plant on big
roofs. Windows light up at night. Full detail loads within a few kilometres. Beyond that, every building of 30 m
or 10 floors and up loads out to about 20 km, so city skylines (Manhattan, Chicago, Hong Kong...) stand on the
horizon as you approach.

**Walking.** Pick *Walk (on foot)* in the vehicle list. You start on the pavement of a named street in the town or
city the chosen airport serves. W/S walk, A/D turn, Shift runs until you're out of breath, Space jumps. Buildings,
deep water and cars block your way. Pedestrians walk the pavements near you and scatter from explosions. Everyone,
you included, is the same man in a black suit and sunglasses: a photo cut-out (`img/suitman.png`) turned to face
the camera, its legs and arms swinging at the hips and shoulders as he walks. Streets near the ground get asphalt,
kerbed pavements and centre lines.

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
