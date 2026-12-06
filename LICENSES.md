# Licenses of code and assets

RAINBOUND's own code: MIT (see `LICENSE`).

## Code

| Component | Where | License |
|---|---|---|
| Procedural Tokyo (city renderer, streaming, meshing, materials, traffic, trains) | `src/city/plateau/` (vendored, modified; changes marked `RAINBOUND:`) | MIT © 2026 Yong Su — `src/city/plateau/LICENSE` |
| three.js | npm `three` 0.186.1 | MIT |
| postprocessing | npm `postprocessing` 6.39.5 | Zlib |
| N8AO | npm `n8ao` 2.0.1 | CC0 |
| takram three-geospatial (atmosphere, clouds, effects) | npm `@takram/three-*` | MIT |
| ez-tree | npm `@dgreenheck/ez-tree` 1.1.0 | MIT |
| earcut | npm `earcut` 3.2.4 | ISC |

## Data and assets

| Asset | Where | Source | License / terms |
|---|---|---|---|
| Shinjuku city tiles (buildings, roads, props, terrain, rails, roads graph) | `public/tiles/shinjuku/` | Compiled by Procedural Tokyo from **Project PLATEAU** (MLIT Japan), **OpenStreetMap**, **GSI** elevation | PLATEAU: open data under MLIT's terms (attribution "Project PLATEAU, MLIT"); OpenStreetMap: **ODbL 1.0** (© OpenStreetMap contributors — the compiled tiles are a derived database, offered under the ODbL); GSI: Geospatial Information Authority of Japan terms (attribution). |
| Roof and wall photo atlases | `public/tiles/shinjuku/r_*.jpg, w_*.jpg` | PLATEAU textured LOD2 models | PLATEAU terms (attribution) |
| Aerial photo of the ground | `public/ortho/shinjuku/` | GSI seamless photo tiles | GSI terms (attribution) |
| Facade and ground textures | `public/textures/` | Poly Haven | CC0 (see `public/textures/LICENSE.md`) |
| Cloud shape volumes, weather map, blue noise | `public/assets/takram/` | takram three-geospatial | MIT |
| Player character `hero-mixamo.glb` and clips `anim-mixamo.glb` | `public/models/`, built by `tools/build-mixamo.mjs` from the project owner's own Mixamo downloads (character Ch20, 14 animations) | Adobe Mixamo | Mixamo terms: free to use in projects, including commercial; **not** to be redistributed as standalone assets. The FBX sources are not in the repository. Checked December 2026 against Adobe's Mixamo FAQ (helpx.adobe.com/creative-cloud/faq/mixamo-faq.html) and the Mixamo licensing FAQ on the Adobe community: characters and animations are royalty-free in personal, commercial and non-profit projects, games included; no credit required; what is excluded is distributing or selling the character or animation files themselves. A web game has to send the GLB to the browser, which is ordinary use inside a game; a public repository that offers the files for download is closer to free distribution of the files, so the repository should be private. |
| Fallback character `hero.glb` (body, rig, clothes, hair, clips) | `public/models/hero.glb`, built by `tools/build-character.mjs` | MakeHuman system assets (CC0), fitted and exported by [kblood/CharacterCreator](https://github.com/kblood/CharacterCreator) `output/` | CC0-1.0 (per that project's LICENSE-NOTES: generated files from CC0 sources are CC0). No GPL code from that project is used. |
| Mt Fuji | `src/city/fuji.ts` | procedural | own work (MIT) |
| All sound and music | `src/audio/AudioEngine.ts` | synthesised at runtime (noise, oscillators) | own work (MIT) — no samples, no third-party music |

Attribution shown in the game: title screen credit line and Settings → Credits.
