// The ten comparison scenes (RAINBOUND 2.0 brief §17), rendered the same way for any version of the game:
// same place, weather, hour and camera. The scene's state is re-applied every few hundred milliseconds while
// the frame settles, so a flying pose stays a flying pose even in slow software rendering.
//
//   node tools/scenes.mjs <url> <out-prefix> [scene,...]
//   e.g. node tools/scenes.mjs "http://127.0.0.1:5280/?quality=medium" screenshots/after
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] || 'http://127.0.0.1:5280/?quality=medium';
const prefix = process.argv[3] || 'screenshots/scene';
const only = process.argv[4]?.split(',');
const W = +(process.env.W || 1280), H = +(process.env.H || 720), SETTLE = +(process.env.SETTLE || 30);
fs.mkdirSync(path.dirname(prefix), { recursive: true });

// positions: metres from Shinjuku Station (x east, z south), y above sea level; heading 0 = +z (south)
export const SCENES = [
  { n: 1, name: 'title', title: true, hour: 17.6, phase: 'heavy', rain: 0.68 },
  { n: 2, name: 'ground-body', hour: 17.6, phase: 'heavy', rain: 0.68, at: 'spawn', state: 'ground', camYaw: 2.6, pitch: 0.05, dist: 4.2 },
  { n: 3, name: 'flight-pose', hour: 17.6, phase: 'heavy', rain: 0.68, pos: [-150, 160, -40], heading: -1.57, state: 'fly', speed: 13, camYaw: 0.55, pitch: 0.08, dist: 5 },
  { n: 4, name: 'towers', hour: 17.6, phase: 'heavy', rain: 0.68, pos: [-560, 120, 40], heading: -1.57, state: 'fly', speed: 15, pitch: 0.1, dist: 5.5 },
  { n: 5, name: 'alley-low', hour: 18.8, phase: 'light', rain: 0.45, at: 'street', near: [240, -480], lift: 6, state: 'fly', speed: 8, pitch: 0.12, dist: 5 },
  { n: 6, name: 'storm', hour: 19.5, phase: 'storm', rain: 0.95, pos: [-300, 200, 140], heading: -1.4, state: 'fly', speed: 18, pitch: 0.14, dist: 5.5 },
  { n: 7, name: 'cloud-entry', hour: 17.6, phase: 'storm', rain: 0.95, pos: [0, 340, 300], heading: -1.9, state: 'fly', speed: 10, vy: 6, pitch: 0.25, dist: 5 },
  { n: 8, name: 'above-clouds', hour: 17.6, phase: 'storm', rain: 0.95, pos: [0, 1420, 300], heading: -1.9, state: 'fly', speed: 12, pitch: -0.05, dist: 5.5 },
  { n: 9, name: 'rooftop-landing', hour: 18.4, phase: 'heavy', rain: 0.68, at: 'spawn', state: 'ground', camYaw: 0.4, pitch: 0.35, dist: 5 },
  { n: 10, name: 'rooftop-view', hour: 19.4, phase: 'light', rain: 0.4, at: 'spawn', state: 'sit', camYaw: 0.5, pitch: 0.18, dist: 4.5 },
];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 1800000,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errors = new Set();
page.on('pageerror', (e) => errors.add('pageerror ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404|GL Driver/.test(m.text())) errors.add(m.text().slice(0, 200)); });
// count frames for any version of the game: every requestAnimationFrame callback is one frame
await page.evaluateOnNewDocument(() => {
  const raf = window.requestAnimationFrame.bind(window);
  window.__frameCount = 0;
  window.requestAnimationFrame = (cb) => raf((t) => { window.__frameCount++; cb(t); });
});
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const t0 = Date.now();
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !document.querySelector('#play')?.disabled, { timeout: 900000, polling: 500 });
const loadSeconds = (Date.now() - t0) / 1000;
console.log(`ready in ${loadSeconds.toFixed(1)} s`);

const apply = (sc) => page.evaluate((sc) => {
  const g = window.__game, p = g.player, w = g.weather;
  g.settings.hour = sc.hour; g.settings.timeSpeed = 0;
  w.auto = false;
  if (w.target?.name !== sc.phase) w.set(sc.phase);
  Object.assign(w.state, { rain: sc.rain, wet: Math.min(1, sc.rain * 1.4), cover: 0.92, storm: Math.max(0, (sc.rain - 0.45) / 0.5) });
  w.power = sc.rain;
  if (sc.title) return;
  if (!sc._placed) {
    if (sc.at === 'spawn') { const s = g.spawn; sc.pos = [s.x, s.y, s.z]; sc.heading = s.heading; }
    else if (sc.at === 'street') {
      const c = g.city.collision; let best = null;
      for (let r = 0; r < 220 && !best; r += 6) for (let a = 0; a < 6.28 && !best; a += 0.5) {
        const x = sc.near[0] + Math.cos(a) * r, z = sc.near[1] + Math.sin(a) * r;
        if (c.buildingsNear(x, z, 6).some((b) => b.inside(x, z) || (Math.abs(b.cx - x) < b.w / 2 + 6 && Math.abs(b.cz - z) < b.d / 2 + 6))) continue;
        let free = 0, head = 0;
        for (let h = 0; h < 6.28; h += 0.3) { const d = c.raycast(x, c.groundAt(x, z) + 4, z, Math.sin(h), 0, Math.cos(h), 80, 0.3); if (d > free) { free = d; head = h; } }
        if (free > 45) best = { x, z, head };
      }
      best ??= { x: sc.near[0], z: sc.near[1], head: 0 };
      sc.pos = [best.x, g.city.collision.groundAt(best.x, best.z) + sc.lift, best.z]; sc.heading = best.head;
    }
    sc._placed = true;
  }
  p.position.set(...sc.pos);
  p.heading = sc.heading;
  if (p.state !== sc.state) p.setState(sc.state);
  const v = sc.speed ?? 0;
  p.velocity.set(Math.sin(sc.heading) * v, sc.vy ?? 0, Math.cos(sc.heading) * v);
  p.syncFlight?.();
  if (!sc._cam) { g.cam.snapBehind(sc.heading + (sc.camYaw ?? 0)); g.cam.pitch = sc.pitch; sc._cam = true; }
  if ('wantDistance' in g.cam) { g.cam.wantDistance = sc.dist; g.cam.distance = sc.dist; }
  if (g.cam.setDistance) g.cam.setDistance(sc.dist);
  const hud = document.querySelector('#hud'); if (hud) hud.style.opacity = '1';
  return sc;
}, sc);

const frameTimes = [];
let played = false;
for (const sc of SCENES) {
  if (only && !only.includes(sc.name)) continue;
  if (!sc.title && !played) { await page.click('#play'); played = true; await sleep(2); }
  let state = sc;
  const end = Date.now() + SETTLE * 1000;
  const f0 = await page.evaluate(() => performance.now());
  let frames0 = await page.evaluate(() => window.__frameCount ?? 0);
  while (Date.now() < end) { state = (await apply(state)) ?? state; await sleep(0.3); }
  const frames1 = await page.evaluate(() => window.__frameCount ?? 0), f1 = await page.evaluate(() => performance.now());
  if (frames1 > frames0) frameTimes.push((f1 - f0) / (frames1 - frames0));
  const file = `${prefix}-${String(sc.n).padStart(2, '0')}-${sc.name}.png`;
  await page.screenshot({ path: file });
  console.log(file);
}
const stats = await page.evaluate(() => { const r = window.__game.renderer.info.render; return { calls: r.calls, triangles: r.triangles }; });
const summary = { url, loadSeconds, msPerFrameSoftware: frameTimes.length ? +(frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length).toFixed(0) : null, lastFrame: stats, errors: [...errors] };
fs.writeFileSync(`${prefix}-metrics.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
await browser.close();
