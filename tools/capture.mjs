// Frame-accurate capture of a page that animates in the browser: virtual clock + scripted actions + drags.
// Usage: node tools/capture.mjs spec.json outDir [--only id,id] [--page path-or-url] [--timers]
// Each clip lands in outDir/<id>/0000.jpg, 0001.jpg, ... Spec fields: see examples/capture.json and the README.
import { launch, sleep } from './cdp.mjs';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2), flag = n => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const allTimers = args.includes('--timers') && !!args.splice(args.indexOf('--timers'), 1);
const only = flag('--only'), pageArg = flag('--page');
const [specPath, outRoot] = args;
if (!specPath || !outRoot) { console.error('usage: node tools/capture.mjs spec.json outDir [--only id,id] [--page path-or-url] [--timers]'); process.exit(1); }
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
const clips = (Array.isArray(spec) ? spec : spec.clips).filter(s => !only || only.split(',').includes(s.id));
const toUrl = (p, base) => /^(https?|file|data|about):/i.test(p) ? p : pathToFileURL(resolve(base, p.replace(/^~(?=\/|\\|$)/, homedir()))).href;

// Injected before any page script runs. performance.now, Date and requestAnimationFrame always follow the
// virtual clock; setTimeout/setInterval only when timers are on. Time moves only when __vt.step(ms) is called.
const VT = timers => `(()=>{if(window.__vt)return;const TIMERS=${!!timers};
let t=0,rid=0,tid=0,rafRuns=0,timerRuns=0;const base=Date.now(),RD=Date,raf=new Map(),tq=new Map();
performance.now=()=>t;
function VDate(...a){if(!new.target)return new RD(base+t).toString();return a.length?new RD(...a):new RD(base+t)}
VDate.prototype=RD.prototype;VDate.now=()=>base+t;VDate.parse=RD.parse;VDate.UTC=RD.UTC;try{window.Date=VDate}catch{}
window.requestAnimationFrame=cb=>{raf.set(++rid,cb);return rid};window.cancelAnimationFrame=i=>{raf.delete(i)};
const run=(fn,a)=>{try{typeof fn==='function'?fn(...a):(0,eval)(String(fn))}catch(e){console.error(e)}};
if(TIMERS){const add=(fn,ms,a,rep)=>{const d=Math.max(0,+ms||0),id=++tid;tq.set(id,{fn,a,due:t+d,every:rep?Math.max(1,d):0,seq:id});return id};
 window.setTimeout=(fn,ms,...a)=>add(fn,ms,a,false);window.setInterval=(fn,ms,...a)=>add(fn,ms,a,true);
 window.clearTimeout=window.clearInterval=id=>{tq.delete(id)}}
window.__vt={step(dt){const end=t+dt;
 if(TIMERS)for(let g=0;g<10000;g++){let n=null;for(const[id,x]of tq)if(x.due<=end&&(!n||x.due<n[1].due||(x.due===n[1].due&&x.seq<n[1].seq)))n=[id,x];
  if(!n)break;const[id,x]=n;t=Math.max(t,x.due);if(x.every){x.due+=x.every;x.seq=++tid}else tq.delete(id);timerRuns++;run(x.fn,x.a)}
 t=end;const cbs=[...raf.values()];raf.clear();for(const cb of cbs){try{cb(t)}catch(e){console.error(e)}}rafRuns+=cbs.length;return cbs.length},
 get t(){return t},stats(){return{rafRuns,timerRuns,raf:raf.size,timers:tq.size,TIMERS}}};})();`;

const H = {
  click: l => `(()=>{const bs=[...document.querySelectorAll('button,[role=button],a,summary,label')];const L=${JSON.stringify(l)};const b=bs.find(x=>x.textContent.trim()===L)||bs.find(x=>x.textContent.trim().startsWith(L))||bs.find(x=>x.textContent.includes(L))||document.querySelector(L.match(/^[#.\\[]/)?L:null);if(!b)return 'not found: '+L;b.click();return 'ok'})()`,
  set: (sel, v) => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'not found: '+${JSON.stringify(sel)};const P=e instanceof HTMLTextAreaElement?HTMLTextAreaElement:e instanceof HTMLSelectElement?HTMLSelectElement:HTMLInputElement;Object.getOwnPropertyDescriptor(P.prototype,'value').set.call(e,String(${JSON.stringify(v)}));e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return 'ok'})()`,
  hide: `(()=>{let s=document.getElementById('__hide');if(!s){s=document.createElement('style');s.id='__hide';document.head.appendChild(s)}s.textContent='body *{visibility:hidden !important;transition:none !important} canvas{visibility:visible !important}';return 1})()`,
  rect: sel => `(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()`,
};
const ease = (k, x) => k === 'lin' ? x : k === 'in' ? x * x * x : k === 'out' ? 1 - (1 - x) ** 3 : x < .5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;

const b = await launch();
const errs = []; b.on(m => { if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description?.slice(0, 200)); });
const step = (ms, sub = 2) => b.evaluate(`(()=>{let n=0;for(let i=0;i<${sub};i++)n=__vt.step(${ms / sub});return n})()`);
const mouse = (type, x, y, buttons = 1) => b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
const act = async (s, tag, a) => {
  if (a.click) console.log(s.id, tag, 'click', a.click, '->', await b.evaluate(H.click(a.click)));
  if (a.set) console.log(s.id, tag, 'set', a.set.join(' = '), '->', await b.evaluate(H.set(...a.set)));
  if (a.js) console.log(s.id, tag, 'js ->', await b.evaluate(a.js));
  if (a.key) for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: a.key });
};
let failed = 0;
for (const s of clips) {
  const t0 = Date.now(); errs.length = 0;
  const dir = `${outRoot}/${s.id}`; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const timers = allTimers || !!s.timers;
  const { identifier } = await b.send('Page.addScriptToEvaluateOnNewDocument', { source: VT(timers) });
  try {
    await b.setSize(s.w || 1920, s.h || 1080, s.dsf || 2);
    const url = pageArg ? toUrl(pageArg, process.cwd()) : toUrl(s.page || s.file, dirname(resolve(specPath)));
    await b.navigate(url);
    await sleep(s.loadWait ?? 2500);                       // real time: lets fetches, workers and WebGL set up
    for (let i = 0; i < (s.warm ?? 30); i++) await step(33);
    for (const a of (s.setup || [])) {                      // setup runs with virtual time advancing
      await act(s, 'setup', a);
      if (a.wait) for (let i = 0; i < a.wait / 33; i++) await step(33);
      if (a.real) await sleep(a.real);
    }
    if (s.hide !== false) await b.evaluate(H.hide);
    const r = s.clip || await b.evaluate(H.rect(s.sel || 'canvas'));
    if (!r) throw new Error(`nothing matches sel ${s.sel || 'canvas'} on ${url}`);
    const clip = { x: r[0], y: r[1], width: r[2], height: r[3], scale: 1 };
    const N = s.frames || 90, dt = (s.dt || 1000 / 30) * (s.speed || 1);
    const before = await b.evaluate('__vt.stats()');
    const hashes = new Set(); let dragging = false, rafPerStep = 0;
    for (let f = 0; f < N; f++) {
      for (const a of (s.at || [])) if (a.f === f) await act(s, 'f' + f, a);
      for (const rp of (s.ramp || [])) {                    // {sel, from, to, f0, f1, ease}
        const f0 = rp.f0 ?? 0, f1 = rp.f1 ?? N - 1; if (f < f0 || f > f1) continue;
        const x = ease(rp.ease || 'inout', (f - f0) / Math.max(1, f1 - f0));
        await b.evaluate(H.set(rp.sel, rp.from + (rp.to - rp.from) * x));
      }
      if (s.orbit) {                                        // {x, y, dx, dy, f0, f1, ease}: drag from (x, y) of the clip
        const o = s.orbit, f0 = o.f0 ?? 0, f1 = o.f1 ?? N - 1;
        const cx = clip.x + clip.width * (o.x ?? .5), cy = clip.y + clip.height * (o.y ?? .5);
        if (f === f0) { await mouse('mouseMoved', cx, cy, 0); await mouse('mousePressed', cx, cy); dragging = true; }
        if (dragging && f >= f0 && f <= f1) { const x = ease(o.ease || 'inout', (f - f0) / Math.max(1, f1 - f0)); await mouse('mouseMoved', cx + (o.dx || 0) * x, cy + (o.dy || 0) * x); }
        if (dragging && f === f1) { await mouse('mouseReleased', cx + (o.dx || 0), cy + (o.dy || 0), 0); dragging = false; }
      }
      for (const w of (s.wheel || [])) if (f >= (w.f0 ?? 0) && f <= (w.f1 ?? N - 1))
        await b.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: clip.x + clip.width / 2, y: clip.y + clip.height / 2, deltaX: 0, deltaY: w.dy });
      rafPerStep = Math.max(rafPerStep, await step(dt, s.sub || 2));
      if (s.realtime) await sleep(s.realtime);
      const file = `${dir}/${String(f).padStart(4, '0')}.jpg`;
      await b.shot(file, { format: 'jpeg', quality: s.quality || 88, clip });
      hashes.add(createHash('md5').update(readFileSync(file)).digest('hex'));
    }
    const st = await b.evaluate('__vt.stats()');
    // "moving" is the evidence that the virtual clock (or the scripted input) changed the picture.
    console.log(s.id, `frames ${N}`, `size ${Math.round(clip.width * (s.dsf || 2))}x${Math.round(clip.height * (s.dsf || 2))}`,
      `distinct ${hashes.size}/${N}`, `raf/step ${rafPerStep}`, `raf runs ${st.rafRuns - before.rafRuns}`,
      timers ? `timer runs ${st.timerRuns - before.timerRuns}` : 'timers real', `${((Date.now() - t0) / 1000).toFixed(1)} s`,
      hashes.size <= 1 ? 'STILL: nothing moved' : '', errs.length ? 'PAGE ERRORS: ' + errs.slice(0, 2).join(' | ') : '');
  } catch (e) { failed++; console.error(s.id, 'FAILED', e.message); }
  await b.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
}
await b.close();
process.exit(failed ? 1 : 0);
