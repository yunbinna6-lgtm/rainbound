// End-to-end smoke test in headless Chrome (software WebGL): loads the game, plays through take-off,
// flight, a rooftop landing, sitting, lying down, and a climb above the clouds, checks the player's state
// at each step, and saves screenshots to screenshots/smoke-*.png.
//
//   npm run dev        (in another shell)
//   node tools/smoke.mjs [url]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const url = process.argv[2] || 'http://127.0.0.1:5280/?quality=low';
const W = +(process.env.W || 960), H = +(process.env.H || 540);
fs.mkdirSync('screenshots', { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: W, height: H });
const errors = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /warn/i.test(m.type())) { if (!/GL Driver|favicon|404/.test(t)) errors.push(t); } });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const g = (expr) => page.evaluate(expr);
const state = () => g(`(() => { const p = __game.player; return p ? { s: p.state, x: +p.position.x.toFixed(1), y: +p.position.y.toFixed(1), z: +p.position.z.toFixed(1), v: +p.speed.toFixed(2), floor: +p.floor.toFixed(1) } : null })()`);
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failures++; };
const shot = async (name) => { await page.screenshot({ path: `screenshots/smoke-${name}.png` }); console.log(`      screenshots/smoke-${name}.png`); };
// sim helpers: frames are slow in software rendering, so wait on the game's own clock
const waitFrames = async (n) => { const f0 = await g('__game.renderer.info.render.frame ?? 0'); void f0; await sleep(n * (+process.env.FRAME || 1.2)); };

await page.goto(url, { waitUntil: 'load', timeout: 120000 });
const t0 = Date.now();
await page.waitForFunction(() => !document.querySelector('#play')?.disabled, { timeout: 600000, polling: 1000 });
console.log(`loaded in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
await waitFrames(4);
await shot('1-title');

await page.click('#play');
await waitFrames(4);
let s = await state();
check(s && s.s === 'ground' && s.y > 40, `spawned on a rooftop (state ${s?.s}, y ${s?.y}, floor ${s?.floor})`);
await shot('2-rooftop');

// walk a little
await page.keyboard.down('KeyW'); await waitFrames(4); await page.keyboard.up('KeyW');
const s2 = await state();
check(Math.hypot(s2.x - s.x, s2.z - s.z) > 0.3 && s2.s === 'ground', `walks on the roof (moved ${Math.hypot(s2.x - s.x, s2.z - s.z).toFixed(2)} m, still ${s2.s})`);

// take off and fly forward
await page.keyboard.press('KeyF');
// (a short crouch first: the take-off state, then flight)
for (let i = 0; i < 12 && (await state()).s !== 'fly'; i++) await waitFrames(1);
s = await state();
check(s.s === 'fly', `F takes off (state ${s.s})`);
await page.keyboard.down('Space'); await waitFrames(5); await page.keyboard.up('Space');
const sUp = await state();
check(sUp.y > s.y + 1, `Space climbs (${s.y} -> ${sUp.y})`);
await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft'); await waitFrames(10);
s = await state();
check(s.v > 3, `flies forward (speed ${s.v} m/s)`);
await shot('3-flight');
await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
await waitFrames(8);
s = await state();
check(s.s === 'fly', `glides to a hover without input (speed ${s.v})`);

// land: F, then wait for the touchdown
await page.keyboard.press('KeyF');
for (let i = 0; i < 40 && (await state()).s !== 'ground'; i++) await waitFrames(1);
s = await state();
check(s.s === 'ground', `F lands (state ${s.s}, y ${s.y}, floor ${s.floor})`);

// sit and lie
await page.keyboard.press('KeyE'); await waitFrames(6);
s = await state();
check(s.s === 'sit', `E sits (state ${s.s})`);
await shot('4-sit');
await page.keyboard.press('KeyQ'); await waitFrames(6);
s = await state();
check(s.s === 'lie', `Q lies down (state ${s.s})`);
await shot('5-lie');
await page.keyboard.press('KeyF');
for (let i = 0; i < 12 && (await state()).s !== 'fly'; i++) await waitFrames(1);
s = await state();
check(s.s === 'fly', `F from lying takes off (state ${s.s})`);

// a storm, and up through the cloud deck (moved up by hand: the climb itself takes minutes)
await g(`(() => { const w = __game.weather; w.set('storm'); Object.assign(w.state, { rain: 0.95, cover: 0.9, storm: 1, wet: 1, base: 300, top: 1300 }); w.power = 0.95; })()`);
await g(`(() => { const p = __game.player; p.position.y = 700; p.velocity.set(0, 0, 0); })()`);
await waitFrames(5);
await shot('6-in-cloud');
await g(`(() => { const p = __game.player; p.position.y = 1420; p.velocity.set(0, 0, 0); })()`);
await page.keyboard.down('KeyW'); await waitFrames(6); await page.keyboard.up('KeyW');
s = await state();
check(s.y > 1300 && s.s === 'fly', `stays above the clouds in a storm (y ${s.y})`);
await shot('7-above-clouds');

// clear weather: the ceiling is low and the body sinks back gently, without falling
await g(`(() => { const w = __game.weather; w.set('clear'); w.state.rain = 0; w.power = 0; })()`);
await g(`(() => { const p = __game.player; p.position.y = 400; p.velocity.set(0, 0, 0); })()`);
const y0 = (await state()).y; await waitFrames(6); const s3 = await state();
check(s3.s === 'fly' && s3.y < y0 && y0 - s3.y < 60, `above the clear-weather ceiling it sinks gently (${y0} -> ${s3.y})`);

// wall collision: fly into the nearest tall building
const wall = await g(`(() => { const p = __game.player, c = __game.city.collision; const bs = c.buildingsNear(p.position.x, p.position.z, 300).filter(b => b.top - b.base > 30).sort((a, b) => Math.hypot(a.cx - p.position.x, a.cz - p.position.z) - Math.hypot(b.cx - p.position.x, b.cz - p.position.z)); return bs[0] ? { cx: bs[0].cx, cz: bs[0].cz, base: bs[0].base, top: bs[0].top } : null })()`);
if (wall) {
  await g(`(() => { const w = __game.weather; w.set('storm'); w.power = 0.95; const p = __game.player; p.position.set(${wall.cx} + 60, ${(wall.base + wall.top) / 2}, ${wall.cz}); p.velocity.set(-20, 0, 0); })()`);
  await waitFrames(10);
  const inside = await g(`__game.city.collision.solidAt(__game.player.position.x, __game.player.position.y + 0.9, __game.player.position.z)`);
  check(!inside, `flying into a building does not pass through it`);
}
// the camera right after a take-off beside the roof's housing: never pressed against a wall
const camGap = await g(`(() => { const c = __game.city.camera.position, p = __game.player.position; return c.distanceTo(p) })()`);
check(camGap > 2, `camera keeps its distance from the body (${camGap.toFixed(2)} m)`);
// solids on the roofs: the fences, condensers and housings are in the collision data
const solids = await g(`(() => { const p = __game.player.position, c = __game.city.collision; return c.buildingsNear(p.x, p.z, 400).filter(b => b.top - b.base < 4 && b.base > 45).length })()`);
check(solids > 20, `rooftop fences and equipment are solid (${solids} props near the player)`);
console.log(errors.length ? `console errors:\n  ${[...new Set(errors)].slice(0, 12).join('\n  ')}` : 'no console errors');
check(!errors.some((e) => /pageerror|Uncaught/.test(e)), 'no uncaught errors');
await browser.close();
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
