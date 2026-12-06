// Records a real in-game flight as a video: the game is stepped frame by frame at a fixed time step (so the
// motion is exactly what a player at a steady frame rate would see, however slow the machine renders), with
// scripted keys and mouse, and the frames are put together with ffmpeg.
//
//   node tools/video.mjs <url> <out.mp4> [shot]       shots: city (default), clouds
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const url = process.argv[2] || 'http://127.0.0.1:5291/?quality=medium';
const out = process.argv[3] || 'screenshots/flight.mp4';
const shot = process.argv[4] || 'city';
const FPS = +(process.env.FPS || 24), W = +(process.env.W || 960), H = +(process.env.H || 540);
const frames = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-video-'));

// a script: [seconds, keys held, mouse dx per frame, mouse dy per frame]
const SHOTS = {
  city: {
    setup: { hour: 17.7, phase: 'heavy', rain: 0.7, at: 'spawn' },
    script: [
      [1.2, [], 0, 0],
      [0.1, ['KeyF'], 0, 0],
      [1.6, [], 0, 0],
      [2.2, ['KeyW', 'Space'], 0, 0],
      [3.5, ['KeyW', 'ShiftLeft'], 0, 0],
      [2.4, ['KeyW', 'ShiftLeft'], -2.2, 0],
      [3.0, ['KeyW', 'ShiftLeft'], 0, 0.4],
      [2.0, ['KeyW'], 1.6, 0],
      [2.5, [], 0, 0],
    ],
  },
  clouds: {
    setup: { hour: 17.4, phase: 'storm', rain: 0.95, pos: [0, 1120, 300], heading: -1.9, fly: true },
    script: [
      [1.0, ['KeyW'], 0, 0],
      [16, ['KeyW', 'Space'], 0, -0.25],
      [4, ['KeyW', 'ShiftLeft'], 0.6, 0.15],
      [3, [], 0, 0],
    ],
  },
};
const S = SHOTS[shot];

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 3600000,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => !document.querySelector('#play')?.disabled, { timeout: 900000, polling: 500 });
await page.click('#play');
await page.evaluate((st) => {
  const g = window.__game, p = g.player, w = g.weather;
  g.manual = true;
  g.settings.hour = st.hour; g.settings.timeSpeed = 0;
  w.auto = false; w.set(st.phase);
  Object.assign(w.state, { rain: st.rain, wet: Math.min(1, st.rain * 1.4), cover: 0.93, storm: Math.max(0, (st.rain - 0.45) / 0.5) });
  w.power = st.rain;
  if (st.pos) { p.position.set(...st.pos); p.heading = st.heading; p.velocity.set(0, 0, 0); p.setState('fly'); }
  g.cam.snapBehind(p.heading);
  document.querySelector('#hud').classList.add('off');
}, S.setup);
// let the world settle (tiles, clouds' temporal history)
for (let i = 0; i < 20; i++) await page.evaluate(() => window.__game.stepFrame(1 / 30));
let n = 0;
const held = new Set();
for (const [seconds, keys, dx, dy] of S.script) {
  for (const k of held) if (!keys.includes(k)) { await page.keyboard.up(k); held.delete(k); }
  for (const k of keys) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
  const count = Math.round(seconds * FPS);
  for (let f = 0; f < count; f++) {
    await page.evaluate((dt, dx, dy) => { const g = window.__game; g.input.mouseDX = dx; g.input.mouseDY = dy; if (dx || dy) g.input.lastMouse = performance.now(); g.stepFrame(dt); }, 1 / FPS, dx, dy);
    await page.screenshot({ path: path.join(frames, `f${String(n++).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 90 });
    if (n % 48 === 0) console.log(`${n} frames`);
  }
}
await browser.close();
fs.mkdirSync(path.dirname(out), { recursive: true });
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(frames, 'f%05d.jpg'), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
fs.rmSync(frames, { recursive: true, force: true });
console.log(`wrote ${out} (${n} frames at ${FPS} fps)`);
