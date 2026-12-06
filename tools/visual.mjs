// Visual check: puts the player in a set of scenes (time, weather, place, camera) and saves a screenshot of
// each to screenshots/visual-<name>.png. Run with the dev server up: node tools/visual.mjs [url] [scene,...]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:5280/?quality=medium';
const only = process.argv[3]?.split(',');
const W = +(process.env.W || 1280), H = +(process.env.H || 720);
fs.mkdirSync('screenshots', { recursive: true });

// x, z are metres from Shinjuku Station; y is above sea level (ground ~ 35-40 m)
const SCENES = [
  { name: 'dusk-rooftop', hour: 18.6, phase: 'heavy', rain: 0.7, at: 'spawn', yaw: 0, pitch: 0.12, dist: 6 },
  { name: 'night-street', hour: 20.5, phase: 'heavy', rain: 0.7, wet: 1, at: 'street', near: [250, -250], lift: 3.5, state: 'fly', pitch: 0.1, dist: 5.5 },
  { name: 'night-flight', hour: 20.5, phase: 'storm', rain: 0.9, wet: 1, pos: [-300, 170, 120], heading: -1.4, state: 'fly', vel: [-14, 0, 2], pitch: 0.16, dist: 6.5 },
  { name: 'day-towers', hour: 15.5, phase: 'light', rain: 0.4, wet: 0.7, pos: [-420, 130, 60], heading: -1.5, state: 'fly', vel: [-8, 0, 0], pitch: 0.1, dist: 6 },
  { name: 'above-clouds', hour: 18.3, phase: 'storm', rain: 0.95, wet: 1, pos: [0, 1450, 300], heading: -1.9, state: 'fly', vel: [-12, 0, -4], pitch: -0.05, dist: 7 },
  { name: 'rooftop-sit', hour: 19.6, phase: 'light', rain: 0.4, wet: 0.9, at: 'spawn', state: 'sit', yaw: 0.6, pitch: 0.2, dist: 5 },
];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 900000,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) console.log('[error]', m.text().slice(0, 200)); });
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !document.querySelector('#play')?.disabled, { timeout: 600000, polling: 1000 });
await page.click('#play');
await sleep(3);
for (const sc of SCENES) {
  if (only && !only.includes(sc.name)) continue;
  await page.evaluate((sc) => {
    const g = window.__game, p = g.player, w = g.weather;
    g.settings.hour = sc.hour; g.settings.timeSpeed = 0;
    w.auto = false; w.set(sc.phase);
    Object.assign(w.state, { rain: sc.rain, wet: sc.wet ?? sc.rain * 1.4, cover: sc.rain > 0.05 ? 0.92 : 0.3, storm: Math.max(0, (sc.rain - 0.45) / 0.5) });
    w.power = sc.rain;
    if (sc.at === 'spawn') { const s = g.spawn; p.spawn(s.x, s.y, s.z, s.heading + (sc.yaw ?? 0)); }
    else if (sc.at === 'street') {
      // an open spot: no building within 9 m, along the longer clear direction
      const c = g.city.collision; let best = null;
      for (let r = 0; r < 200 && !best; r += 6) for (let a = 0; a < 6.28 && !best; a += 0.5) {
        const x = sc.near[0] + Math.cos(a) * r, z = sc.near[1] + Math.sin(a) * r;
        if (c.buildingsNear(x, z, 9).some((b) => b.inside(x, z) || Math.abs(b.cx - x) < b.w / 2 + 9 && Math.abs(b.cz - z) < b.d / 2 + 9)) continue;
        let free = 0, head = 0;
        for (let h = 0; h < 6.28; h += 0.4) { const d = c.raycast(x, c.groundAt(x, z) + 4, z, Math.sin(h), 0, Math.cos(h), 80, 0.3); if (d > free) { free = d; head = h; } }
        if (free > 40) best = { x, z, head };
      }
      best ??= { x: sc.near[0], z: sc.near[1], head: 0 };
      p.position.set(best.x, g.city.collision.groundAt(best.x, best.z) + sc.lift, best.z); p.heading = best.head; p.setState(sc.state);
    }
    else { p.position.set(...sc.pos); p.heading = sc.heading; p.setState(sc.state); }
    if (sc.state === 'sit' || sc.state === 'lie') p.setState(sc.state);
    p.velocity.set(...(sc.vel ?? [0, 0, 0]));
    g.cam.snapBehind(p.heading + (sc.yaw ?? 0) * 0);
    g.cam.pitch = sc.pitch;
    g.cam.wantDistance = sc.dist; g.cam.distance = sc.dist;
    document.querySelector('#hud').style.opacity = '1';
  }, sc);
  await sleep(+(process.env.SETTLE || 40)); // (software rendering: a few frames a second at best)
  await page.screenshot({ path: `screenshots/visual-${sc.name}.png` });
  const info = await page.evaluate(() => { const g = window.__game; return `fps ${g.fps.toFixed(1)} · player ${g.player.state} ${g.player.position.toArray().map((v) => v.toFixed(0))}`; });
  console.log(`screenshots/visual-${sc.name}.png  (${info})`);
}
await browser.close();
