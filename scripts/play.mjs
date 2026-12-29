// Plays the game in headless Chrome for testing: loads a page file, runs a script of steps in it, saves screenshots.
//   node scripts/play.mjs steps.js [page.html]     (page: default game/index.html; PLAY_QUERY='?room=x' adds to its address, PLAY_GPU=1 uses the real graphics card, for speed)
// steps.js exports an async function (default) given {ev, shot, wait, log}:
//   ev(code)          evaluate JavaScript in the page and return its value (await allowed; use window.__ww)
//   shot(file, [w,h]) save a PNG of the page
//   wait(ms)          let the game run
//   log(...)          print
//   cmd(method, params) a raw DevTools command (Profiler.start, Emulation...)
// At most 3 run at once on this computer (the rest queue), so many testers can share it.
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir, rm, mkdtemp, stat} from 'node:fs/promises';
import {pathToFileURL, fileURLToPath} from 'node:url';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [steps, page = path.join(root, 'game/index.html')] = process.argv.slice(2);
if (!steps) { console.error('usage: node scripts/play.mjs steps.js [page.html]'); process.exit(2); }

// ---- a slot, so only a few browsers run at a time ----
const [W, H, DPR] = (process.env.PLAY_SIZE || '1280x760x1').split('x').map(Number);   // PLAY_SIZE=2560x1440x1: page size and pixel ratio
const SLOTS = 3, lockRoot = path.join(os.tmpdir(), 'wreckworks-play-slots'); await mkdir(lockRoot, {recursive: true});
let slot = null;
for (let tries = 0; slot === null; tries++) {
  for (let i = 0; i < SLOTS && slot === null; i++) {
    const d = path.join(lockRoot, 's' + i);
    try { await mkdir(d); slot = d; } catch (e) { try { if (Date.now() - (await stat(d)).mtimeMs > 6 * 60e3) await rm(d, {recursive: true, force: true}); } catch (x) {} }
  }
  if (slot === null) await new Promise(r => setTimeout(r, 700 + Math.random() * 600));
}

const three = await readFile(path.join(root, 'node_modules/three/build/three.min.js'));
const server = createServer(async (q, r) => {
  try {
    if (q.url.startsWith('/three.min.js')) { r.setHeader('content-type', 'text/javascript'); r.end(three); return; }
    if (q.url === '/' || q.url.startsWith('/?')) {
      const html = (await readFile(page, 'utf8')).replace('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', '/three.min.js');
      r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(html); return;
    }
    // a built page (dist/index.html) brings its own scripts
    const f = path.join(path.dirname(path.resolve(page)), path.normalize(decodeURIComponent(q.url.split('?')[0])).replace(/^(\.\.[\/\\])+/, ''));
    if (/\.(js|json)$/.test(f)) { r.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : 'application/json'); r.end(await readFile(f)); return; }
    r.statusCode = 404; r.end();
  } catch (e) { r.statusCode = 500; r.end(String(e)); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const prof = await mkdtemp(path.join(os.tmpdir(), 'wwplay-'));
const chrome = spawn('google-chrome', ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', '--no-default-browser-check', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
  ...(process.env.PLAY_GPU ? ['--use-angle=gl-egl', '--enable-gpu', '--disable-gpu-vsync', '--disable-frame-rate-limit'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), '--ignore-gpu-blocklist', '--window-size=' + W + ',' + H, '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank'], {stdio: ['ignore', 'ignore', 'pipe']});
let ws, id = 0; const pend = new Map(), errs = [];
const done = async code => { try { chrome.kill('SIGKILL'); } catch (e) {} server.close(); await new Promise(r => setTimeout(r, 200)); await rm(prof, {recursive: true, force: true}).catch(() => {}); await rm(slot, {recursive: true, force: true}); process.exit(code); };
const guard = setTimeout(() => { console.error('play: gave up after 5 minutes'); done(3); }, 5 * 60e3); guard.unref();
process.on('SIGINT', () => done(130)); process.on('SIGTERM', () => done(143));
try {
  const wsUrl = await new Promise((ok, no) => { let b = ''; chrome.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); chrome.on('exit', () => no(new Error('chrome exited: ' + b.slice(-400)))); });
  const port = new URL(wsUrl).port, tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { const [ok, no] = pend.get(d.id); pend.delete(d.id); d.error ? no(new Error(d.error.message)) : ok(d.result); }
    else if (d.method === 'Runtime.exceptionThrown') { const x = d.params.exceptionDetails; errs.push((x.exception && x.exception.description || x.text) + ' @' + x.lineNumber); }
    else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errs.push('console.error: ' + d.params.args.map(a => a.description || a.value).join(' '));
  };
  const cmd = (method, params) => new Promise((ok, no) => { pend.set(++id, [ok, no]); ws.send(JSON.stringify({id, method, params: params || {}})); });
  await cmd('Runtime.enable'); await cmd('Page.enable');
  await cmd('Emulation.setDeviceMetricsOverride', {width: W, height: H, deviceScaleFactor: DPR, mobile: false});
  await cmd('Page.navigate', {url: url + (process.env.PLAY_QUERY || '')});
  const ev = async code => { const r = await cmd('Runtime.evaluate', {expression: `(async()=>{${/\breturn\b/.test(code) ? code : 'return (' + code + ')'}})()`, awaitPromise: true, returnByValue: true}); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text); return r.result.value; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  let up = false; for (let k = 0; k < 120 && !up; k++) { await wait(250); up = await ev('!!window.__ww').catch(() => false); }
  if (!up) { console.error('the game did not start'); errs.forEach(e => console.error(e)); await done(1); }
  const shot = async (file, size) => { if (size) { await cmd('Emulation.setDeviceMetricsOverride', {width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false}); await wait(400); } const r = await cmd('Page.captureScreenshot', {format: 'png'}); await mkdir(path.dirname(path.resolve(file)), {recursive: true}); await writeFile(file, Buffer.from(r.data, 'base64')); console.log('saved ' + file); };
  const fn = (await import(pathToFileURL(path.resolve(steps)).href)).default;
  await fn({ev, shot, wait, cmd, log: (...a) => console.log(...a)});
  if (errs.length) { console.log('PAGE ERRORS (' + errs.length + '):'); [...new Set(errs)].slice(0, 12).forEach(e => console.log('  ' + e)); }
  else console.log('no page errors');
  await done(errs.length ? 1 : 0);
} catch (e) { console.error(e.stack || e); errs.slice(0, 8).forEach(x => console.error('page: ' + x)); await done(1); }
