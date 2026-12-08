// Wreckworks desktop app.
//
// The app is a thin shell. The game itself (index.html and friends) is published to a static web host, and the
// shell keeps a copy of the newest version on disk:
//   - on launch it checks the host's version.json (a few seconds at most), downloads a newer game if there is
//     one, checks every file against the manifest's SHA-256, then starts;
//   - while running it checks again every few minutes and offers "Restart to update" when a new version lands;
//   - with no network it starts the newest copy it has (or the one bundled with the installer).
// So publishing an update means building dist/ and putting it on the host; no one reinstalls anything.
const {app, BrowserWindow, protocol, ipcMain, dialog, shell, net, screen, clipboard} = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const fss = require('node:fs');
const crypto = require('node:crypto');

const pkg = require('../package.json');
const UPDATE_URL = (process.env.WRECKWORKS_UPDATE_URL || (pkg.wreckworks && pkg.wreckworks.updateUrl) || '').replace(/\/?$/, '/');
const CHECK_EVERY_MS = (Number(process.env.WRECKWORKS_CHECK_SECONDS) || 300) * 1000;
const LAUNCH_WAIT_MS = 5000;

const BUNDLED = path.join(__dirname, '..', 'dist');
const CACHE = () => path.join(app.getPath('userData'), 'game');

// WRECKWORKS_PROFILE runs a second copy with its own saves and name, e.g. to try multiplayer on one computer
if (process.env.WRECKWORKS_PROFILE) app.setPath('userData', path.join(app.getPath('appData'), 'Wreckworks-' + process.env.WRECKWORKS_PROFILE.replace(/[^a-z0-9-]/gi, '')));

protocol.registerSchemesAsPrivileged([{scheme: 'app', privileges: {standard: true, secure: true, supportFetchAPI: true, stream: true}}]);

let active = null;   // {dir, manifest}
let win = null;
let pending = null;  // a downloaded update waiting for a restart

async function readManifest(dir) {
  try {
    const m = JSON.parse(await fs.readFile(path.join(dir, 'version.json'), 'utf8'));
    return m && typeof m.build === 'string' && m.files && typeof m.files === 'object' ? m : null;
  } catch (e) { return null; }
}
const newer = (a, b) => !b || (Date.parse(a.builtAt) || 0) > (Date.parse(b.builtAt) || 0);

// the newest game on disk: the downloaded one, unless the installer brought a newer one
async function pickActive() {
  let best = null;
  const bundled = await readManifest(BUNDLED);
  if (bundled) best = {dir: BUNDLED, manifest: bundled};
  try {
    const cur = JSON.parse(await fs.readFile(path.join(CACHE(), 'current.json'), 'utf8'));
    const dir = path.join(CACHE(), String(cur.build).replace(/[^a-z0-9]/gi, ''));
    const m = await readManifest(dir);
    if (m && (await verifyDir(dir, m)) && (!best || newer(m, best.manifest))) best = {dir, manifest: m};
  } catch (e) {}
  return best;
}

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
function safeRel(f) {
  if (typeof f !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(f) || f.split('/').some(p => p === '..' || p === '' || p === '.')) return null;
  return f;
}
async function verifyDir(dir, m) {
  try {
    for (const [f, h] of Object.entries(m.files)) { if (!safeRel(f) || sha256(await fs.readFile(path.join(dir, f))) !== h) return false; }
    return true;
  } catch (e) { return false; }
}

async function fetchBuf(url, timeoutMs) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await net.fetch(url, {signal: ctl.signal, cache: 'no-store'});
    if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
    return Buffer.from(await r.arrayBuffer());
  } finally { clearTimeout(t); }
}

// download the host's newest game if it is newer than what we run; returns the new {dir, manifest} or null
async function downloadUpdate(timeoutMs) {
  if (!UPDATE_URL || !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(UPDATE_URL)) return null;
  const remote = JSON.parse((await fetchBuf(UPDATE_URL + 'version.json?t=' + Date.now(), timeoutMs)).toString('utf8'));
  if (!remote || typeof remote.build !== 'string' || !/^[a-z0-9]{6,64}$/i.test(remote.build) || !remote.files) return null;
  const have = pending ? pending.manifest : active && active.manifest;
  if (have && (remote.build === have.build || !newer(remote, have))) return null;
  const dir = path.join(CACHE(), remote.build), tmp = dir + '.part';
  await fs.rm(tmp, {recursive: true, force: true});
  for (const [f, h] of Object.entries(remote.files)) {
    if (!safeRel(f) || !/^[a-f0-9]{64}$/.test(h)) throw new Error('bad file entry in version.json: ' + f);
    const buf = await fetchBuf(UPDATE_URL + f + '?v=' + remote.build, 60000);
    if (sha256(buf) !== h) throw new Error('checksum mismatch for ' + f);
    await fs.mkdir(path.dirname(path.join(tmp, f)), {recursive: true});
    await fs.writeFile(path.join(tmp, f), buf);
  }
  await fs.writeFile(path.join(tmp, 'version.json'), JSON.stringify(remote, null, 2));
  await fs.rm(dir, {recursive: true, force: true});
  await fs.rename(tmp, dir);
  await fs.writeFile(path.join(CACHE(), 'current.json'), JSON.stringify({build: remote.build}));
  pruneOld(remote.build).catch(() => {});
  return {dir, manifest: remote};
}
// keep the running version and the new one; remove anything older
async function pruneOld(keep) {
  const running = active && active.dir !== BUNDLED ? path.basename(active.dir) : '';
  for (const d of await fs.readdir(CACHE())) {
    if (d === keep || d === running || d === 'current.json') continue;
    await fs.rm(path.join(CACHE(), d), {recursive: true, force: true});
  }
}

const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.wav': 'audio/wav'};
function serve(req) {
  const u = new URL(req.url);
  if (u.host !== 'wreckworks') return new Response('not found', {status: 404});
  let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
  if (!safeRel(rel) || !active) return new Response('not found', {status: 404});
  const file = path.join(active.dir, rel);
  if (!file.startsWith(active.dir + path.sep) || !fss.existsSync(file)) return new Response('not found', {status: 404});
  return new Response(fss.readFileSync(file), {headers: {'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store'}});
}

// window size, position and fullscreen are remembered between launches
const WIN_FILE = () => path.join(app.getPath('userData'), 'window.json');
function loadBounds() {
  try {
    const b = JSON.parse(fss.readFileSync(WIN_FILE(), 'utf8'));
    if (!b || !(b.width >= 800 && b.height >= 520)) return {};
    // only reuse the position if it is still on a connected screen
    const onScreen = screen.getAllDisplays().some(d => b.x >= d.workArea.x - 50 && b.y >= d.workArea.y - 50 && b.x < d.workArea.x + d.workArea.width - 100 && b.y < d.workArea.y + d.workArea.height - 100);
    return onScreen ? b : {width: b.width, height: b.height, maximized: b.maximized, fullscreen: b.fullscreen};
  } catch (e) { return {}; }
}
function saveBounds() {
  if (!win || win.isDestroyed()) return;
  const b = win.getNormalBounds();
  try { fss.writeFileSync(WIN_FILE(), JSON.stringify({x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized(), fullscreen: win.isFullScreen()})); } catch (e) {}
}

function createWindow() {
  const B = loadBounds();
  win = new BrowserWindow({
    x: B.x, y: B.y, width: B.width || 1400, height: B.height || 860, minWidth: 800, minHeight: 520, title: 'Wreckworks', backgroundColor: '#0d1115', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false},
  });
  win.once('ready-to-show', () => { if (B.maximized) win.maximize(); if (B.fullscreen) win.setFullScreen(true); win.show(); });
  win.on('close', saveBounds);
  // F11 toggles fullscreen (the game itself uses most other keys)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  });
  // the game lives at app://wreckworks/; anything else opens in the player's browser (https only)
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://wreckworks/')) { e.preventDefault(); if (url.startsWith('https://')) shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({url}) => { if (url.startsWith('https://')) shell.openExternal(url); return {action: 'deny'}; });
  win.webContents.on('did-finish-load', () => { if (pending) win.webContents.send('update-ready', pending.manifest.version); });
  win.loadURL('app://wreckworks/index.html');
  if (process.env.WRECKWORKS_SELFTEST) selfTest(Number(process.env.WRECKWORKS_SELFTEST) || 15);
}

// WRECKWORKS_SELFTEST=<seconds>: run for that long, print what the game shows (version, online status, players), quit
function selfTest(seconds) {
  setTimeout(async () => {
    const out = {active: active && active.manifest.build, pending: pending && pending.manifest.build};
    try {
      out.page = await win.webContents.executeJavaScript(`({version: document.querySelector('meta[name=wreckworks-version]')?.content,
        status: document.getElementById('nStatus')?.textContent, players: document.getElementById('nPlayers')?.innerText,
        log: document.getElementById('nLog')?.innerText, updateBanner: !!document.getElementById('wwUpdate'), appPanel: document.querySelector('#sheet > div')?.innerText, errors: window.__wwErrors || []})`);
      // WRECKWORKS_SELFTEST_IMPORT=<backup file>: press Paste backup with that file on the clipboard (the clipboard is put back after)
      if (process.env.WRECKWORKS_SELFTEST_IMPORT) {
        const before = String(await clipboard.readText() || '');
        await clipboard.writeText(fss.readFileSync(process.env.WRECKWORKS_SELFTEST_IMPORT, 'utf8'));
        await win.webContents.executeJavaScript(`[...document.querySelectorAll('#garage button')].find(b => b.textContent === 'Paste backup').click()`);
        await new Promise(r => setTimeout(r, 1500));
        await clipboard.writeText(before);
        out.imported = await win.webContents.executeJavaScript(`({code: document.getElementById('gCode')?.value.slice(0, 40), garage: document.getElementById('gList')?.innerText, toast: document.getElementById('toast')?.textContent})`);
      }
      if (out.page.updateBanner) {   // press "Restart now" and see which version comes up
        await win.webContents.executeJavaScript(`document.querySelector('#wwUpdate button').click()`);
        await new Promise(r => setTimeout(r, 5000));
        out.afterRestart = await win.webContents.executeJavaScript(`document.querySelector('meta[name=wreckworks-version]')?.content`);
      }
    } catch (e) { out.error = e.message; }
    console.log('SELFTEST ' + JSON.stringify(out));
    app.quit();
  }, seconds * 1000);
}

async function checkLater() {
  try {
    const u = await downloadUpdate(30000);
    if (u) { pending = u; if (win && !win.isDestroyed()) win.webContents.send('update-ready', u.manifest.version); }
  } catch (e) { console.warn('[update]', e.message); }
}

ipcMain.handle('app-info', () => ({app: app.getVersion(), game: active && active.manifest.version, build: active && active.manifest.build, builtAt: active && active.manifest.builtAt, pending: pending && pending.manifest.version}));
// "Check for updates" in Settings: returns 'ready' (banner shown), 'latest', or 'offline'
ipcMain.handle('check-update', async () => {
  try { const u = await downloadUpdate(30000); if (u) { pending = u; win.webContents.send('update-ready', u.manifest.version); return 'ready'; } return pending ? 'ready' : 'latest'; }
  catch (e) { return 'offline'; }
});
// only for the Garage's Paste backup button, and only when pressed; capped so a huge clipboard can't stall the page
// (clipboard reads are asynchronous in this Electron version; await works either way)
ipcMain.handle('read-clipboard', async e => win && !win.isDestroyed() && e.sender.id === win.webContents.id ? String(await clipboard.readText() || '').slice(0, 50e6) : '');
ipcMain.handle('restart-to-update', () => { if (pending) { active = pending; pending = null; win.loadURL('app://wreckworks/index.html'); } });
ipcMain.handle('save-file', async (e, name, data) => {
  if (typeof name !== 'string' || typeof data !== 'string' || data.length > 50e6) return 'error';
  const r = await dialog.showSaveDialog(win, {defaultPath: path.basename(name), filters: [{name: 'Wreckworks backup', extensions: ['json']}, {name: 'All files', extensions: ['*']}]});
  if (r.canceled || !r.filePath) return 'cancelled';
  await fs.writeFile(r.filePath, data, 'utf8');
  return 'saved';
});

// one copy at a time (a second launch brings the first window forward); separate profiles may run side by side
const gotLock = !!process.env.WRECKWORKS_PROFILE || app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(async () => {
  if (!gotLock) return;
  await fs.mkdir(CACHE(), {recursive: true});
  active = await pickActive();
  // a quick look for an update before the first window, so most players start on the newest game
  try { const u = await downloadUpdate(LAUNCH_WAIT_MS); if (u) active = u; } catch (e) { console.warn('[update]', e.message); }
  if (!active) { dialog.showErrorBox('Wreckworks', 'The game could not be loaded. Connect to the internet and start Wreckworks again.'); app.quit(); return; }
  protocol.handle('app', serve);
  createWindow();
  setInterval(checkLater, CHECK_EVERY_MS);
});
app.on('window-all-closed', () => app.quit());
