# RAINBOUND — project requirements and rules

雨が降ると、僕は空を飛ぶ。 / When it rains, I fly.

A free-flight exploration game in the browser. No combat, no enemies, no missions, no score: flying, exploring,
resting. The stronger the rain, the stronger a person's power of flight. Rain, usually a nuisance, is the gift
of freedom here. Success = the player wants to keep flying with no reward, and thinks of this game when it rains.

## Requirements (summary of the original brief)

- **Stack**: Three.js, TypeScript, Vite, WebGL (WebGPU only if proven), Web Audio, GLTF/GLB character, high-quality
  post-processing. PC browsers on macOS and Windows; deployable to Vercel; no paid API, no login, no game server.
  Primary target: **Apple Silicon Macs** at a stable frame rate.
- **Character**: the brief asked for an ordinary young man in everyday clothes (no suit, cape, wings, jetpack); in 2.0
  the owner chose the Mixamo character **Ch20** (racing suit, helmet) as the hero — owner's decision, keep it. The CC0
  MakeHuman young man (hoodie, jeans) stays as the fallback. Never a cube or a crude mannequin.
- **Flight pose**: head and face lead, facing the direction of travel; torso near horizontal with a natural tilt;
  arms close to the body, elbows softly bent, hands by the waist; legs trailing behind; the whole body banks in
  turns; flatter when accelerating, upper body rises when slowing; near-upright relaxed pose when hovering. Hair and
  clothes react to the wind. Swimming through the air, not cutting it. **Never** the superman fists-forward pose.
- **Flight physics**: smooth acceleration/deceleration, inertial turns, natural bank, free climb/descent, hover, low
  flight, flight between towers, take-off and landing on ground and rooftops, collision with buildings and terrain,
  smooth ground↔flight transitions, gentle slowdown without input, not too fast (the view must be enjoyable).
  **All numbers in one config file** (`src/config/flight.ts`).
- **Camera**: third-person, whole body visible from behind, slightly above, wide view ahead, smooth follow and
  rotation with lag, FOV with speed, mouse look, wheel zoom, no clipping into buildings, settles when input stops.
  The character must not fill the screen. Limited shake and motion blur (no motion sickness). Inspiration: the
  flight camera of a well-known superhero game trailer — no copyrighted characters, suits, systems or assets.
- **City**: Tokyo-inspired, realistic; PLATEAU and open map data where possible. Shinjuku-style towers,
  Shibuya-style crossings and screens, residential streets, alleys and shopping streets, konbini and vending
  machines, stations and moving trains, cars, a river and bridges, parks and trees, rooftops of many heights,
  street lights, traffic lights, Japanese signs, distant mountains and skyline. Small but complete first, extensible
  later. No identical boxes; believable from the air, near the ground, and from a rooftop.
- **Weather ↔ flight**: clear → cloudy → light rain → heavy rain → storm → clearing, as a continuous intensity.
  Balance: clear 25 km/h low over the city; light rain 40 km/h mid altitude; heavy rain 60 km/h into the cloud deck;
  storm 80 km/h above the cloud tops. Stronger rain = more acceleration, climb and ceiling. No sudden falls or speed
  jumps when the weather changes. Above the clouds the stored power is kept. Manual weather change for dev/enjoyment.
- **Above the clouds**: enter a dense deck (limited view, enveloping clouds, rain and wind sound, soft scattering);
  break through to a bright, warm, open sea of clouds, rain sound fading, sun and cloud shadows, Mt Fuji in the
  distance. Continuous — no loading or teleport — up and back down into the rain.
- **Rooftop rest**: land on rooftops; stand, walk, sit, lie and look at the sky, watch the city and the night, listen
  to the rain, move the camera, take off again. Sitting/lying hides the HUD (view mode). Light and weather keep
  changing. Rest is a complete healing experience in itself.
- **Graphics**: PBR, realistic facades and windows, HDR light, physical sun, real-time shadows, wet asphalt and
  puddles, reflections, volumetric clouds, atmospheric scattering, distance fog, AO, bloom, filmic tone mapping,
  rain particles, natural and city light through the day, natural animation. Warm shop light against cold rain light
  at night; bright warm openness above the clouds. **Avoid** excess neon, exaggerated cyberpunk, cartoon looks, low
  poly / voxel styles. Presets Low / Medium / High / Ultra with automatic adjustment.
- **Sound**: rain, wind by speed, distant cars, Japanese trains, city ambience, quiet rooftop space, cloud/above-cloud
  changes. Emotional ambient / piano music; **no unlicensed music**. Separate music and ambience volume.
- **Controls**: WASD move/fly · mouse look/steer · Space up · Ctrl down · Shift boost · F take off/land · E sit ·
  Q lie down · C camera mode · R weather · H HUD · Esc pause. Listed in settings.
- **UI**: clean. HUD: weather, altitude, speed, flight power, settings. No health, combat UI, score or quests. Title
  screen over a rainy Japanese city; Play starts on a rooftop overlooking the city.

## Development rules

- Keep the game runnable at every step; never break what works when adding a feature.
- Record the plan and status in `docs/PLAN.md`; record licenses of code and assets in `LICENSES.md`.
- Pin dependency versions (exact versions in `package.json`).
- Physics is frame-rate independent (fixed step, `FLIGHT.fixedStep`).
- City rendering uses instancing, LOD and culling (inherited from the city renderer); measure performance.
- Before reporting: `npm run typecheck`, `npm test`, `npm run build`, and the headless smoke test
  (`node tools/smoke.mjs` with the dev server running). Check camera collision, landing and state transitions.
- **Never report a feature as done that is not implemented.** Known gaps go in `docs/PLAN.md`.

## Layout

```
src/
  main.ts               entry
  game/Game.ts          owns everything, runs the frame; spawn.ts picks the starting rooftop
  config/flight.ts      every flight and camera number
  player/Player.ts      states and physics (ground, air, fly, landing, sit, lie)
  camera/FlightCamera.ts
  character/            Character (GLB + clips + procedural poses + retargeting), profiles.ts, rig.ts (bone roles),
                        poses.ts, ForegroundPass (the body drawn crisp after the clouds)
  weather/              Weather (cycle, power), RainPass (world-space rain and splashes)
  audio/AudioEngine.ts  all sound and music, synthesised
  city/                 City interface, CityWorld adapter, fuji.ts; plateau/ = vendored Procedural Tokyo (MIT)
  world/Collision.ts    building prisms from the city tiles
  core/                 Input, Quality presets, Settings
  ui/                   UI (title, HUD, pause, settings), style.css
public/
  tiles/shinjuku, ortho/shinjuku   compiled city (PLATEAU / OSM / GSI)
  textures/, assets/takram         CC0 textures; cloud noise volumes
  models/hero-mixamo.glb           the hero (Mixamo Ch20; tools/build-mixamo.mjs from the owner's FBX, not in git)
  models/anim-mixamo.glb           Mixamo skeleton + 14 clips (drives other rigs by retargeting)
  models/hero.glb                  CC0 fallback character (tools/build-character.mjs)
tools/  build-mixamo.mjs, build-character.mjs, fetch-city.mjs, smoke.mjs, scenes.mjs (10 comparison scenes),
        video.mjs (fixed-step flight video)
tests/  vitest unit tests (collision, weather/power, player physics)
```

## Swapping parts

- **Character**: add a `CharacterProfile` (`src/character/profiles.ts`): model URL, `RigMap` (`rig.ts`; Mixamo and
  MakeHuman maps included), clip names, hip offsets. Clips for another skeleton can be retargeted
  (`profile.animations`). Poses are written per bone role, not per bone name. Mixamo FBX → GLB:
  `npm i --no-save fbx2gltf && node tools/build-mixamo.mjs <folder of .fbx> <character.fbx>`.
- **City**: another PLATEAU area: compile it with Procedural Tokyo's pipeline (or `npm run fetch-city -- <area>` to
  take it from that project's published build), then change `area` in `Game`. Another kind of city: implement the
  `City` interface (`src/city/City.ts`).
