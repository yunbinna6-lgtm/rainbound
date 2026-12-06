// Takes a compiled city area from Procedural Tokyo's published build (the gh-pages branch of
// github.com/jeantimex/tokyo) into public/tiles/<area> and public/ortho/<area>, without the GBs of raw PLATEAU data.
//
//   node tools/fetch-city.mjs shinjuku        (areas: tokyo shiba shibuya shinjuku chiyoda chuo fujinomiya)
//
// To compile an area yourself (any PLATEAU city), use that project's pipeline: npm run fetch / compile.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const area = process.argv[2] || 'shinjuku';
const ROOT = path.resolve(import.meta.dirname, '..'), CACHE = path.join(ROOT, 'tools/.cache/tokyo-pages');
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });
if (!fs.existsSync(CACHE)) {
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  run(`git clone -q --filter=blob:none --no-checkout --depth 1 -b gh-pages https://github.com/jeantimex/tokyo "${CACHE}"`);
}
run(`git sparse-checkout set --no-cone tiles/${area}/ ortho/${area}/`, CACHE);
run('git checkout -q gh-pages', CACHE);
for (const dir of ['tiles', 'ortho']) {
  const from = path.join(CACHE, dir, area), to = path.join(ROOT, 'public', dir, area);
  if (!fs.existsSync(from)) { console.warn(`no ${dir}/${area} in the published build`); continue; }
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  console.log(`public/${dir}/${area}`);
}
const list = path.join(ROOT, 'public/tiles/areas.json');
const areas = fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')) : [];
if (!areas.some((a) => a.id === area)) { areas.push({ id: area, name: area[0].toUpperCase() + area.slice(1) }); fs.writeFileSync(list, JSON.stringify(areas)); }
