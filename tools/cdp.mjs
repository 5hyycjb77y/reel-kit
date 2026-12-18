// Minimal Chrome DevTools Protocol driver. No npm packages: Node 22+ has global WebSocket and fetch.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, delimiter } from 'node:path';

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Chrome, Chromium, Edge or Brave. Set CHROME to skip the search.
export function findChrome() {
  const env = process.env.CHROME || process.env.CHROME_PATH;
  if (env) { if (existsSync(env)) return env; throw new Error(`CHROME is set to ${env}, which does not exist`); }
  const P = process.platform, list = [];
  if (P === 'darwin') {
    for (const root of ['/Applications', join(homedir(), 'Applications')]) list.push(
      `${root}/Google Chrome.app/Contents/MacOS/Google Chrome`,
      `${root}/Chromium.app/Contents/MacOS/Chromium`,
      `${root}/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary`,
      `${root}/Microsoft Edge.app/Contents/MacOS/Microsoft Edge`,
      `${root}/Brave Browser.app/Contents/MacOS/Brave Browser`);
  } else if (P === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) list.push(
      join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(r, 'Chromium', 'Application', 'chrome.exe'),
      join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      join(r, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'));
  } else {
    list.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
      '/snap/bin/chromium', '/usr/bin/microsoft-edge', '/usr/bin/brave-browser', '/opt/google/chrome/chrome');
  }
  const names = P === 'win32' ? ['chrome.exe', 'msedge.exe'] : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'];
  for (const dir of (process.env.PATH || '').split(delimiter)) for (const n of names) if (dir) list.push(join(dir, n));
  const hit = list.find(p => existsSync(p));
  if (!hit) throw new Error('No Chrome found. Install Chrome or Chromium, or set CHROME=/path/to/chrome');
  return hit;
}

// Launch headless Chrome on a free port, with a throwaway profile. Extra flags: CHROME_FLAGS="--no-sandbox ...".
export async function launch({ w = 1920, h = 1080 } = {}) {
  if (typeof WebSocket === 'undefined') throw new Error(`Node ${process.version} has no global WebSocket: use Node 22 or newer`);
  const profile = mkdtempSync(join(tmpdir(), 'reel-kit-chrome-'));
  const extra = (process.env.CHROME_FLAGS || '').split(/\s+/).filter(Boolean);
  const proc = spawn(findChrome(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    `--window-size=${w},${h}`, '--hide-scrollbars', '--mute-audio', '--no-first-run',
    '--no-default-browser-check', '--allow-file-access-from-files', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...extra, 'about:blank'
  ], { stdio: 'ignore' });
  let exited = null; proc.on('exit', c => { exited = c; });
  // Chrome writes the port it picked into DevToolsActivePort.
  let port, page;
  for (let i = 0; i < 300 && !page; i++) {
    if (exited !== null) throw new Error(`Chrome exited (${exited}) before it was ready. On Linux try CHROME_FLAGS=--no-sandbox`);
    try {
      port ||= +readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      page = targets.find(t => t.type === 'page');
    } catch {}
    if (!page) await sleep(100);
  }
  if (!page) { proc.kill('SIGKILL'); throw new Error('Chrome did not open a debugging port within 30 s'); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const listeners = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    else if (m.method) listeners.forEach(l => l(m));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const on = f => { listeners.push(f); return () => listeners.splice(listeners.indexOf(f), 1); };
  await send('Page.enable'); await send('Runtime.enable');
  const setSize = (W, H, s = 1) => send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: s, mobile: false });
  await setSize(w, h);
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const navigate = async (url, timeout = 60000) => {
    let off, timer; const loaded = new Promise((res, rej) => {
      off = on(m => { if (m.method === 'Page.loadEventFired') res(); });
      timer = setTimeout(() => rej(new Error(`no load event from ${url} after ${timeout / 1000} s`)), timeout);
    });
    try {
      const r = await send('Page.navigate', { url });
      if (r.errorText) throw new Error(`navigate ${url}: ${r.errorText}`);
      await loaded;
    } finally { off(); clearTimeout(timer); }
  };
  const shot = async (path, opts = {}) => {
    const r = await send('Page.captureScreenshot', { format: opts.format || 'png', quality: opts.quality, clip: opts.clip, captureBeyondViewport: false, optimizeForSpeed: true });
    writeFileSync(path, Buffer.from(r.data, 'base64'));
  };
  const close = async () => {  // await it: removes the throwaway profile once Chrome has gone
    try { ws.close(); } catch {}
    if (exited === null) { const gone = new Promise(r => proc.once('exit', r)); proc.kill('SIGKILL'); await gone; }
    await sleep(150);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  };
  return { send, on, evaluate, navigate, shot, close, setSize };
}
