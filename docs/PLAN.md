# Development plan and status

Approach: a **vertical slice** — one compact but realistic area (Shinjuku, ~3.4 × 2.8 km of real PLATEAU city) in
which every part of the experience works end to end: rooftop start → walk → take off → fly between towers → rain
gets stronger → into the cloud deck → above the clouds (Mt Fuji) → back down into the rain → land on a roof → sit,
lie down, watch the city at night. Breadth (more areas) comes after depth.

Legend: ✅ done and verified · 🟡 done, needs tuning on real hardware · ⬜ not done yet

## Phase 0 — analysis ✅
- Reference projects cloned and read; licenses checked; decisions in `docs/ANALYSIS.md`.
- Procedural Tokyo chosen as the city base (MIT; PLATEAU/OSM/GSI data); takram atmosphere and clouds; no Rapier.

## Phase 1 — human character, flight physics, third-person camera ✅
- `Player`: fixed-step (120 Hz) states ground / air / fly / landing / sit / lie; inertia, turn-rate limit, soft
  ceiling, ground cushion, wall sliding, auto-catch when walking off a roof. Unit-tested incl. frame-rate independence.
- `FlightCamera`: lagged follow, auto-recentre behind the flight direction, speed FOV, wheel zoom, three modes (C),
  ray-cast collision against buildings and ground, no shake or roll.
- All tunables in `src/config/flight.ts`.

## Phase 2 — Japanese city and collision ✅
- Shinjuku from PLATEAU: real buildings (LOD2 roofs with aerial photos, generated facades with windows and interiors),
  roads with Japanese markings, signs, vending machines, trees, utility poles, trains on the real lines, traffic,
  station structures, terrain; streamed 256 m tiles with LOD.
- `Collision`: building prisms from each tile (worker), floor / push-out / ray-cast / solid queries.

## Phase 3 — natural character model and flight animation ✅ 🟡
- MakeHuman-based young man (hoodie, jeans, sneakers, short hair), 1.75 m, CC0, built by `tools/build-character.mjs`.
- Clips for idle / walk / run / fall; procedural poses for cruise, fast glide, hover, sit, lie (role-based, any rig).
- Lean and bank on a hip pivot; hair and hoodie flutter in the airflow; clothes and hair darken and gloss when wet.
- 🟡 Pose angles and blend speeds should be tuned by eye in live play.

## Phase 4 — weather and flight power ✅
- Continuous intensity through clear → cloudy → light → heavy → storm → clearing (auto, or R / settings).
- Power follows the rain slowly (no sudden changes), is kept above the cloud base; the balance table of the brief
  (25 / 40 / 60 / 80 km/h, with ceilings below the deck, into it, above it). Unit-tested.

## Phase 5 — the cloud deck and above it ✅ 🟡
- Two volumetric layers driven by the weather (base ~300–420 m, tops ~1050–1300 m), the sky's whole dome.
- Rain thins inside the deck and stops above it; sound muffles in the cloud and opens out above; toast and chime on
  breaking through; procedural Mt Fuji at its true bearing and apparent size.
- 🟡 In software rendering the cloud pass's temporal upscaling smears fast camera moves; check on a real GPU.

## Phase 6 — rooftops and rest ✅
- Start on a rooftop east of the station facing the towers; land anywhere (F); sit (E), lie (Q); HUD hides itself
  while resting; the camera may look straight up while lying; time and weather keep moving.

## Phase 7 — graphics and sound ✅ 🟡
- Wet streets with puddles and drop rings, wet roofs with puddles, wet walls; all mirrored by the screen-space
  reflection pass. Post-process rain over the sky and the city, lit by sky and city glow. City glow on the night
  clouds. AO, bloom, AgX tone mapping, SMAA, atmosphere, aerial perspective, fog thickening with the rain.
- Sound and music synthesised in the browser: rain (hiss/body/roof patter/drops), wind by speed, city hum, cars,
  distant trains and level-crossing bells, thunder, generative piano + pad; separate volumes.
- 🟡 Audio mix levels were set by reasoning, not by ear (the build machine has no audio output) — tune on a Mac.

## Phase 8 — optimisation, tests, deployment ✅ 🟡
- Quality presets Low / Medium / High / Ultra + automatic stepping by measured frame rate; first guess from the GPU name.
- Tests: `npm test` (25 unit tests), `npm run typecheck`, `npm run build`, `node tools/smoke.mjs` (end-to-end in
  headless Chrome: rooftop spawn, walk, take-off, climb, flight, hover, landing, sit, lie, storm climb above the
  clouds, clear-weather ceiling, wall collision), `node tools/scenes.mjs` (screenshots of set scenes).
- Vercel: `vercel.json` (Vite, `dist`, cache headers). Static only; no server, no keys.
- 🟡 **Frame rate on Apple Silicon has not been measured**: the build machine renders in software. Expect Medium
  or High to be the comfortable preset on M1/M2 at ~1.0–1.35 pixel ratio; Auto steps down below 40 fps.

## Known gaps and next steps
- ⬜ Shibuya (Scramble Crossing, big screens) as a second area — `npm run fetch-city -- shibuya`, then an area switch.
- ⬜ A river with bridges in view (Shinjuku has Shinjuku Gyoen's ponds but no river); Chuo area has canals.
- ⬜ Rooftop edge sitting (legs over the edge) and a few idle gestures while resting.
- ⬜ Splashes on the ground around the player; drops running down window glass.
- ⬜ Gamepad support; key remapping UI (bindings live in `src/core/Input.ts`).
- ⬜ The 5.5 MB main bundle (ez-tree embeds its bark textures): split or lazy-load.

---

# RAINBOUND 2.0 (branch `feat/rainbound-2.0`)

Goal: not more features — the feel of flying, the camera, the character, the city's look and life. Report with
diagnosis, changes, before/after scenes and measurements: [`docs/2.0/REPORT.md`](2.0/REPORT.md).

- ✅ A. Baseline: 10 scenes captured from 1.0 (`docs/2.0/baseline`), cost measured, causes written down.
- ✅ B. Flight model (separate speed/direction easing, inertial turns, coordinated bank, attitude from climb and
  acceleration, take-off crouch, landing flare), free look, cinematic spring camera (4.4–6 m, 60–75°, side offset).
- ✅ C. Mixamo character Ch20 + 14 mocap clips (owner's choice); runtime retargeting; motion-aware flight poses.
- ✅ D. Rooftop fences/condensers/tanks/housings on LOD2 roofs, facade ageing, recessed windows, filmic grade.
- ✅ E. Pedestrians with umbrellas (instanced, road graph).
- ✅ F. World-space rain with splashes, soft cloud base, break-through light swell, clear air above the deck,
  wind panning and building pass-by sound, warmer pad.
- ✅ G. Per-feature graphics settings + 30 fps cinematic cap; unit tests (22), smoke test, scenes, video.
- ✅ H. Release 2.0.0: body kept crisp over the clouds (`ForegroundPass`), solid rooftop fences/parapets/equipment,
  camera lifts over walls after take-off, cleanup. Tag `v2.0.0`; the 1.0 main is kept as tag `v1.0.0`.
- 🟡 Real-GPU frame rates and the sound mix are unverified on this machine (see the report).
- 🟡 The Mixamo GLBs are in a public repository and served as files by the site: see `LICENSES.md`.
- ⬜ Next: foreground pass for the body in front of clouds; collision for rooftop props; closer-range pedestrians;
  foot IK; edge sitting with legs over the roof edge.
