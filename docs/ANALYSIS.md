# Phase 0 — reference projects: analysis and decisions

Each project was cloned and its structure, source, license and way of running were read. The question for each:
what does RAINBOUND take, and is it compatible (technology and license)?

| Project | License | What it is | Decision |
|---|---|---|---|
| [jeantimex/tokyo](https://github.com/jeantimex/tokyo) (Procedural Tokyo) | MIT (code); data: PLATEAU, OSM (ODbL), GSI | three.js 0.186 + pmndrs postprocessing + takram atmosphere/clouds. An offline compiler turns PLATEAU CityGML, OSM and GSI elevation into 256 m binary tiles; the client streams and meshes them in workers. Facades with windows and interiors, LOD2 roofs with aerial photos, roads with markings, signs, trains on real lines, traffic, night lights, water mirrors, window SSR, volumetric clouds. | **Base of the city.** Its `src/world` and `src/shared` are vendored into `src/city/plateau` (MIT notice kept) and wrapped by `CityWorld`. The compiled Shinjuku area is taken from the project's published build (its `gh-pages` branch) — the raw PLATEAU download is 1–4 GB per area and is not needed for the game. Small, marked changes (`RAINBOUND:` comments): collision footprints from the tile worker, wet ground/roofs/walls, city glow on night clouds. |
| [takram three-geospatial](https://github.com/takram-design-engineering/three-geospatial) | MIT | Physically based atmosphere (Bruneton), volumetric clouds with shadows, aerial perspective. | **Used** (npm packages, through Procedural Tokyo). Cloud layers are driven by the weather (base/top altitude, density, coverage) so the player can fly into and out of the deck. |
| [pmndrs/postprocessing](https://github.com/pmndrs/postprocessing) | Zlib | Effect composer. | **Used** (bloom, SMAA, tone mapping, the rain overlay pass). |
| [mrdoob/three.js](https://github.com/mrdoob/three.js) | MIT | Renderer. | **Used**, pinned to 0.186.1 (the version the city code is written against). |
| [swift502/Sketchbook](https://github.com/swift502/Sketchbook) | MIT | three.js + cannon.js sandbox: character state machine, spring-based camera and character rotation, vehicles. | **Ideas only**: the state-machine structure and spring-damped orientation inspired `Player` and the camera. No code copied (old three.js, webpack, cannon). |
| [pmndrs/ecctrl](https://github.com/pmndrs/ecctrl) | MIT | React-three-fiber + Rapier floating capsule controller. | **Not used**: requires React/R3F and Rapier. Its Quaternius animation library (CC0) was examined; the character's own CC0 clips were used instead. |
| [gubs1888/Swing-city](https://github.com/gubs1888/Swing-city) | MIT | Web-swinging prototype, procedural city boxes. | **Not used** (different traversal; procedural box city is below the quality target). |
| [jonnyleigh/flight-simulator](https://github.com/jonnyleigh/flight-simulator) | none stated | Aircraft flight sim. | **Not used** (no license; aircraft physics does not match human flight). |
| [kiarashfa/Samurai](https://github.com/kiarashfa/Samurai) | MIT | Action game with Mixamo FBX characters. | **Not used** (Mixamo assets cannot be redistributed as files in a public repository). |

## Physics engine

Rapier was considered and **not used**. The world is thousands of extruded building footprints streamed in and out;
the player is a single capsule. A purpose-built prism collider (`src/world/Collision.ts`: footprint polygons, base,
top, a 16 m spatial hash per tile) answers floor height, wall push-out and camera ray-casts in microseconds, with no
WASM, no collider rebuilds on streaming, and is unit-tested.

## Character

No suitable realistic CC0 character was reachable from the build machine (asset stores are not reachable; only
GitHub/npm). Found: **kblood/CharacterCreator** publishes GLBs generated only from **MakeHuman CC0 assets** (body, rig,
weights, clothes, hair) and declares those outputs CC0-1.0 (its code is GPL; no code is used). `tools/build-character.mjs`
bakes a young male shape from the morph targets (and moves the joints the way MakeHuman does), removes skin under the
clothes, merges hoodie, jeans, sneakers and short hair onto one skeleton, keeps its CC0 locomotion clips, and writes
a 2.7 MB `public/models/hero.glb`. Flight, hover, sitting and lying poses are procedural (`src/character/poses.ts`).

## WebGPU

Not used: the city renderer and takram effects are WebGL (the takram WebGPU path is still experimental). WebGL 2 is
supported by Safari, Chrome, Edge and Firefox on macOS and Windows.

## Iron Man trailer reference

Used only as a description of camera feel (behind and above, full body, sense of space between towers, smooth turns).
Nothing from it is reproduced.
