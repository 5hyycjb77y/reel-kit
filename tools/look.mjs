// Look at a page before writing a capture spec: lists its buttons, inputs and canvases, and saves a screenshot.
// Usage: node tools/look.mjs path-or-url [shot.jpg] [--wait ms]
import { launch, sleep } from './cdp.mjs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
const args = process.argv.slice(2); const wi = args.indexOf('--wait'); const wait = wi < 0 ? 2500 : +args.splice(wi, 2)[1];
const [page, out = 'look.jpg'] = args;
if (!page) { console.error('usage: node tools/look.mjs path-or-url [shot.jpg] [--wait ms]'); process.exit(1); }
const url = /^(https?|file):/i.test(page) ? page : pathToFileURL(resolve(page.replace(/^~(?=\/|\\|$)/, homedir()))).href;
const b = await launch();
const errs = []; b.on(m => { if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description?.slice(0, 200)); });
await b.navigate(url); await sleep(wait);
await b.shot(out, { format: 'jpeg', quality: 75 });
const ui = await b.evaluate(`(()=>{const vis=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0};
 return {
  buttons:[...document.querySelectorAll('button,[role=button]')].filter(vis).map(x=>x.textContent.trim().replace(/\\s+/g,' ').slice(0,40)).filter(Boolean),
  inputs:[...document.querySelectorAll('input,select,textarea')].filter(vis).map(x=>(x.id?'#'+x.id:x.name?'[name='+x.name+']':x.tagName.toLowerCase())+' '+(x.type||'')+(x.type==='range'?' ['+x.min+'..'+x.max+'] = '+x.value:'')),
  canvases:[...document.querySelectorAll('canvas')].filter(vis).map(c=>{const r=c.getBoundingClientRect();return (c.id?'#'+c.id:'canvas')+' at '+Math.round(r.x)+','+Math.round(r.y)+' '+Math.round(r.width)+'x'+Math.round(r.height)})}})()`);
console.log(JSON.stringify(ui, null, 1));
if (errs.length) console.log('page errors:', errs.slice(0, 3).join(' | '));
console.log('screenshot:', out);
await b.close();
