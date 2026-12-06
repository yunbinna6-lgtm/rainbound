# RAINBOUND

### 雨が降ると、僕は空を飛ぶ。
### When it rains, I fly.

A free-flight game over a rainy Tokyo, in the browser. No enemies, no missions, no score — only flying, exploring
and resting on rooftops. The harder it rains, the stronger you fly: in a downpour you can rise through the cloud
deck into the light above it, and come back down into the wet, glowing city.

The city is Shinjuku, built from Japan's open 3D city model (Project PLATEAU) and OpenStreetMap by
[Procedural Tokyo](https://github.com/jeantimex/tokyo).

## Play

```bash
npm install
npm run dev          # http://localhost:5280
```

Chrome, Edge, Safari or Firefox on macOS or Windows (WebGL 2). Click **PLAY**; the mouse is captured for looking
around (Esc releases it and pauses).

| Key | Action |
|---|---|
| W A S D | walk · fly |
| Mouse | look · steer (looking down while flying forward dives) |
| Right mouse / Alt (hold) | free look: look around, the flight keeps its course |
| Space | climb (on the ground: jump) |
| Ctrl | descend |
| Shift | boost · run |
| F | take off · land |
| E | sit |
| Q | lie down and look at the sky |
| C | camera mode (follow / wide / close) |
| Wheel | camera distance |
| R | next weather |
| H | hide the HUD |
| Esc | pause, settings |
| \` | performance overlay |

Weather drifts by itself (clear → cloudy → light rain → heavy rain → storm → clearing). Flight power follows the rain:
about 25 km/h low over the roofs when it is dry, up to 80 km/h and above the clouds in a storm.

URL options: `?quality=low|medium|high|ultra`.

## Build, test, deploy

```bash
npm run typecheck
npm test                       # unit tests (collision, weather & flight power, player physics)
npm run build                  # → dist/
node tools/smoke.mjs           # end-to-end in headless Chrome (needs `npm run dev` running)
node tools/scenes.mjs <url> <prefix>   # the 10 comparison scenes as screenshots
node tools/video.mjs <url> <out.mp4>    # a flight video from real frames (fixed time step)
```

**Vercel**: import the repository; the settings come from `vercel.json` (framework Vite, build `npm run build`,
output `dist`). Everything is static — no server, no API keys.

## Project

- Requirements and rules: [`CLAUDE.md`](CLAUDE.md)
- Plan and status, known gaps: [`docs/PLAN.md`](docs/PLAN.md)
- Reference project analysis: [`docs/ANALYSIS.md`](docs/ANALYSIS.md)
- Licenses of code and data: [`LICENSES.md`](LICENSES.md)
- Flight and camera tuning: [`src/config/flight.ts`](src/config/flight.ts)

## Credits

3D city model: Project PLATEAU (MLIT Japan) · elevation and aerial photos: GSI Japan · roads, rails and places:
© OpenStreetMap contributors (ODbL) · city renderer: Procedural Tokyo (MIT) · atmosphere and clouds: takram
three-geospatial (MIT) · textures: Poly Haven (CC0) · character: MakeHuman assets (CC0) via kblood/CharacterCreator ·
sound and music: synthesised in the browser.
