// Headless screenshot of a page: node tools/shot.mjs <url> <out.png> [waitSeconds] [width] [height]
import puppeteer from 'puppeteer-core';
const [url, out, wait = '20', w = '1280', h = '720'] = process.argv.slice(2);
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', `--window-size=${w},${h}`],
});
const page = await browser.newPage();
await page.setViewport({ width: +w, height: +h });
const logs = [];
page.on('console', (m) => { const t = m.text(); logs.push(t); if (!/progress/.test(t) || process.env.VERBOSE) console.log('[page]', t.slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await new Promise((r) => setTimeout(r, +wait * 1000));
const frames = await page.evaluate(() => (window.__frames ? window.__frames() : -1)).catch(() => -2);
console.log('frames rendered:', frames);
if (process.env.EVAL) console.log('eval:', await page.evaluate(process.env.EVAL).catch((e) => 'ERR ' + e.message));
await page.screenshot({ path: out });
await browser.close();
