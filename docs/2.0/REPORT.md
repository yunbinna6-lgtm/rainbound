# RAINBOUND 2.0 — diagnosis, changes, and comparison

Branch `feat/rainbound-2.0`. Everything below was measured or rendered from the game itself (headless Chrome,
software WebGL — see *Limits of the measurements*). Before/after pictures are the same scene, place, weather, hour
and camera: `docs/2.0/baseline/before-*.png` (1.0, `main`) and `docs/2.0/after/after-*.png` (2.0), made by
`tools/scenes.mjs`.

## Phase A — what was wrong with 1.0, and why

| Feedback | Cause found in 1.0 |
|---|---|
| Moving a 3D model through the air, not flying | Velocity was eased as one vector with a clamp: speed and direction changed together and linearly, so turns snapped to a constant rate and starts/stops were ramps. The body's pitch and bank came from a smoothed heading, not from the motion. |
| Not the cinematic camera | A lerped follow point with a fixed 6.2 m boom, a level 8° pitch and the body centred: from straight behind a flying body reads as a standing figure (see *before-03/04*). FOV 58° +9°. |
| Character looks and moves awkwardly | MakeHuman model with procedural walk/idle clips (generated, not captured) and stiff hand-written hover/sit poses; no take-off, landing or turning in the pose. |
| Toy-like buildings | Clean, uniform greys; flat windows (Procedural Tokyo's recessed-window variant was off); PLATEAU LOD2 roofs carry no rooftop equipment or fences (the generator only furnishes its own roofs) and their aerial photo is a blur close up. |
| Flat light and colour | Neutral grade (grade 0), bloom ×3, no colour separation between shade and light. |
| Empty city | Cars and trains only; no people. |
| Artificial rain and clouds | Rain was a screen-space overlay on five cylinders round the eye: no perspective, no depth, no splashes. Cloud base a hard flat plane; above the clouds the clouds' haze washed the view white. |

Rendering cost (1.0, Medium, 1280×720): ~470 draw calls and ~11 M triangles per frame (shadow, AO and reflection
passes included). Main bundle 5.54 MB (ez-tree's embedded bark textures). Dist 98 MB (city tiles 69 MB).

## Phases B–F — what changed

**Flight (Player.ts, flight.ts)** — speed and direction are eased separately: the speed with a critically damped
curve (an S-shaped gather and release, glide-out without input, a quicker brake when reversing), the direction with
its own angular velocity (rate-limited, heavier at speed), so a turn has an entry, a middle and an exit.
Coordinated bank (tan b = v·ω/g), body pitch from the flight path and from acceleration (flatter when gathering
speed, chest up when braking). Take-off crouch, landing flare, knees giving at touchdown. **Free look** (hold right
mouse button or Alt): the view roams, the flight keeps its course, and the view eases back on release. The 25–80 km/h
balance is unchanged. Tests: S-curve, glide, inertial arc, free look (`tests/player.test.ts`).

**Camera (FlightCamera.ts)** — orbits a point ahead of the body on critically damped springs (soft when hovering,
tight at speed); distance 4.4 m hovering → 6 m at top speed, plus stretch on acceleration; 1.1–1.8 m above the body's
centre; looks down ~15° in cruise and sits a little to one side, so the lying body reads in profile; FOV 60° → 75°
with speed; swings to the outside of turns; recentres behind the flight when the mouse rests; rest camera that
drifts slowly; no roll, no shake.

**Character (Character.ts, profiles.ts, build-mixamo.mjs)** — the user's Mixamo character (Ch20) and 14 Mixamo
motion-capture clips: idle ×2, walk, run, sprint, jump (take-off), fall, landing, floating (hover), sitting,
lying, treading water, stand-to-sit, sit-to-stand. Flight poses stay procedural (the brief's pose) and now answer the
motion: head into turns, legs swinging out of them, back arching on a climb, legs coming forward when braking. A
runtime retargeter (by bone role, with T-pose→A-pose alignment) lets the same clips drive any humanoid — the CC0
MakeHuman model is kept as the fallback and is animated by these clips too.

**City (materials.js, meshing.js, CityWorld.ts)** — rooftops of PLATEAU's detailed buildings get steel fences, rows of
condensers on bases, water tanks on frames, stair housings and vents; facades age (streaks under ledges, grime at the
foot and the eaves, a warm or cool cast per building); recessed windows on. Wet roofs and walls; puddles on roofs.
Filmic grade (gentle S-curve, warm lights / cool shades, a little less saturation, soft vignette), bloom halved,
slightly more exposure under a storm deck.

**Life (Pedestrians.ts)** — up to 420 people on the pavements near the player, walking the road graph, most under
umbrellas when it rains (clear vinyl, black, navy…), fewer at night; two instanced draw calls.

**Rain and clouds (RainPass.ts, CityWorld.ts, Game.ts)** — rain is now drops in the world: a camera-following box of
16k streaks, each as long as its motion relative to the camera (so they slant with the wind and stream past in
flight), as wide as a drop up close and never thinner than a pixel far away, depth-tested against the scene (they
pass behind walls, in front of the sky); splashes on the ground and roofs around the player. Soft, ragged cloud base
(density profile from zero at the base), breaking through the tops brings a swell of light and bloom with the chime,
and the haze clears above the deck.

**Sound (AudioEngine.ts)** — wind panned by the turn; a rush of air on the side of a building you pass close to (rays
to both sides); a warmer string-like pad (detuned saws, low-passed) instead of sine tones.

**Settings** — graphics preset + auto, and per-feature controls: render scale, shadows, clouds, AO, reflections,
water mirror, bloom, people, cars; a **30 fps cinematic** frame cap.

## Comparison (same scenes)

| # | Scene | 1.0 | 2.0 |
|---|---|---|---|
| 1 | Title over the rainy city | before-01 | after-01 |
| 2 | Character on the ground | before-02 | after-02 |
| 3 | Basic flight pose | before-03 (reads as standing) | after-03 (lying along the flight, seen from above-behind) |
| 4 | Between towers | before-04 | after-04 |
| 5 | Low flight in a street | before-05 | after-05 |
| 6 | Storm | before-06 | after-06 |
| 7 | Entering the cloud deck | before-07 | after-07 |
| 8 | Above the clouds | before-08 | after-08 |
| 9 | Rooftop landing | before-09 (bare slab) | after-09 (fence, condensers, housing) |
| 10 | Watching the city from a roof | before-10 | after-10 |

Video (real game frames, stepped at a fixed 1/24 s): `docs/2.0/after/flight-city.mp4`.

| Measure (headless, software WebGL, Medium, 1280×720) | 1.0 | 2.0 |
|---|---|---|
| Time to the Play button (warm cache) | 6.2 s | 8.4 s |
| Draw calls / triangles in the last frame | 477 / 11.1 M | 467 / 12.1 M |
| Software frame time (not a GPU number) | 5.8 s | 5.5 s |
| Main JS bundle | 5.54 MB | 5.57 MB |
| Character file | 2.7 MB (hero.glb) | 3.9 MB (hero-mixamo.glb) + 0.9 MB (anim-mixamo.glb) |

## Limits of the measurements — and what is not verified

- **No GPU here**: frames are rendered by SwiftShader (software), a few seconds each. The frame-time row only shows
  that 2.0 does not cost more than 1.0 in the same conditions; real frame rates on an Apple Silicon Mac must be read
  in the game (`\`` key: fps, draw calls, triangles).
- **Sound was not listened to**: there is no audio output on the build machine. Levels and timbres are set by
  reasoning; they need a listening pass.
- Not done in this pass: people are simple figures (good from the air and the roofs, not close up on the street);
  no IK for feet on uneven ground.

## Release 2.0.0 — fixes before the official release

| Issue | Cause | Fix | Checked by |
|---|---|---|---|
| Body semi-transparent and smeared above the clouds | The clouds are drawn at reduced resolution with temporal upscaling; their history was blended over the body | `ForegroundPass`: the body (layer 5) is drawn again after the clouds into its own target with depth, and composited with a depth test against the scene | Scene 8 from the production build, before/after crop: [`after/release-ghosting-before-after.png`](after/release-ghosting-before-after.png); smoke screenshot 7 |
| Rooftop fences and condensers had no collision | Props were render-only boxes | The tile mesher records each fence edge, parapet and roof equipment box as a solid prism; the worker adds them to the collision tiles | `tests/rooftop.test.ts` (fence stops a walker, a condenser can be stood on); smoke check "rooftop fences and equipment are solid" |
| Camera stuck to a building wall right after take-off | The boom was only shortened, never lifted, when a wall or housing was behind the body | If the free boom length is under 2.6 m the camera tries steeper pitches (0.25–1.1 rad) and eases over the obstacle; spawn now requires a free roof spot | `tests/rooftop.test.ts` (camera rises over a housing); smoke check "camera keeps its distance from the body" |

Flight numbers, graphics settings and the city look were not changed. Removed: the unused post-process rain
(`RainEffect`), the dev test pages, two old screenshot tools, and unused code (`addOverlayEffect`, `bankPerTurn`,
`ClipName`).
