// Composite an edit into numbered JPEG frames with compositor.html in headless Chrome.
// Usage: node tools/render.mjs edl.json outDir [--from N] [--to N] [--step N] [--fonts dir]
// Font files (.ttf .otf .woff .woff2) are read from the kit's fonts/ folder, from --fonts and from EDL.fontDir.
import { launch, sleep } from './cdp.mjs';
import { readFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve, basename, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args.splice(i, 2)[1]; };
const from = +flag('--from', 0), to = +flag('--to', -1), stepN = +flag('--step', 1), fontArg = flag('--fonts', null);
const [edlPath, outDir] = args;
if (!edlPath || !outDir) { console.error('usage: node tools/render.mjs edl.json outDir [--from N] [--to N] [--step N] [--fonts dir]'); process.exit(1); }
const HERE = dirname(fileURLToPath(import.meta.url));
const EDL = JSON.parse(readFileSync(edlPath, 'utf8'));
const framesDir = resolve(dirname(resolve(edlPath)), EDL.frames);
EDL.framesUrl = pathToFileURL(framesDir).href;
const counts = {};
for (const s of EDL.shots) if (s.clip) {
  if (!counts[s.clip]) {
    const d = join(framesDir, s.clip);
    if (!existsSync(d)) throw new Error(`missing clip ${s.clip}: no folder ${d}`);
    counts[s.clip] = readdirSync(d).filter(f => f.endsWith('.jpg')).length;
    if (!counts[s.clip]) throw new Error(`clip ${s.clip} has no frames in ${d}`);
  }
  s.n = counts[s.clip];
}
// Font files: family = name before the first - _ or [ (Oswald-Bold.ttf -> Oswald, BebasNeue-Regular.otf -> Bebas Neue).
const split = n => n.replace(/([a-z])([A-Z][a-z])/g, '$1 $2');
EDL.fontFiles = [];
for (const dir of [join(HERE, '..', 'fonts'), fontArg, EDL.fontDir && resolve(dirname(resolve(edlPath)), EDL.fontDir)].filter(Boolean)) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).sort()) {
    if (!/\.(ttf|otf|woff2?)$/i.test(f)) continue;
    const stem = basename(f, extname(f)), [fam, style = ''] = stem.split(/[-_\[]/);
    EDL.fontFiles.push({ family: split(fam), style, url: pathToFileURL(join(dir, f)).href, role: /mono|code|consol/i.test(stem) ? 'hud' : 'display' });
  }
}
const W = EDL.w || 1920, H = EDL.h || 1080, FPS = EDL.fps || 30;
mkdirSync(outDir, { recursive: true });
const b = await launch({ w: W, h: H });
await b.setSize(W, H, 1);
const errs = []; b.on(m => {
  if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description?.slice(0, 300));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errs.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
});
await b.navigate(pathToFileURL(join(HERE, 'compositor.html')).href);
await sleep(200);
const info = await b.evaluate(`setup(${JSON.stringify(EDL)})`);
console.log(`edit ${EDL.duration} s, ${W}x${H} @ ${FPS} fps, ${EDL.shots.length} shots; fonts:`,
  Object.entries(info.fonts).map(([k, v]) => `${k}=${v}`).join(' '), EDL.fontFiles.length ? `(files: ${EDL.fontFiles.map(f => basename(fileURLToPath(f.url))).join(', ')})` : '');
const total = Math.round(EDL.duration * FPS), end = to < 0 ? total : Math.min(to, total);
const t0 = Date.now();
for (let f = from; f < end; f += stepN) {
  await b.evaluate(`renderFrame(${f})`);
  await b.shot(`${outDir}/${String(f).padStart(5, '0')}.jpg`, { format: 'jpeg', quality: 93 });
  if (f % 150 === 0) console.log('frame', f, '/', end, ((Date.now() - t0) / 1000).toFixed(0) + ' s');
}
if (errs.length) console.log('ERRORS', errs.slice(0, 3));
console.log('done', Math.ceil((end - from) / stepN), 'frames in', ((Date.now() - t0) / 1000).toFixed(0) + ' s ->', outDir);
await b.close();
