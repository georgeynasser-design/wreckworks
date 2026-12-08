// Renders desktop/icon.svg to desktop/icon.png (1024 px) with Electron's own Chromium. Run: npx electron scripts/render-icon.js
// The window is 1024x512 and the icon is drawn in two halves, because a 1024 px tall window can be cut to the
// screen's height.
const {app, BrowserWindow, nativeImage} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const svg = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'icon.svg'), 'utf8').replace('<svg ', '<svg width="1024" height="1024" ');
const S = 1024, H = 512;
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const w = new BrowserWindow({width: S, height: H, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: {offscreen: true}});
  const rows = [];
  for (const top of [0, H]) {
    await w.loadURL('data:text/html,' + encodeURIComponent(`<html><body style="margin:0;overflow:hidden;background:transparent"><div style="margin-top:-${top}px">${svg}</div></body></html>`));
    await new Promise(r => setTimeout(r, 500));
    const img = await w.webContents.capturePage({x: 0, y: 0, width: S, height: H});
    const sz = img.getSize();
    if (sz.width !== S || sz.height !== H) { console.error('half came out ' + sz.width + 'x' + sz.height); app.exit(1); return; }
    rows.push(img.toBitmap());
  }
  const out = nativeImage.createFromBitmap(Buffer.concat(rows), {width: S, height: S});
  fs.writeFileSync(path.join(__dirname, '..', 'desktop', 'icon.png'), out.toPNG());
  console.log('wrote desktop/icon.png', out.getSize());
  // Linux desktops look icons up by size and ignore 1024 px, so the package also carries the standard sizes
  const dir = path.join(__dirname, '..', 'desktop', 'icons');
  fs.mkdirSync(dir, {recursive: true});
  for (const n of [16, 24, 32, 48, 64, 128, 256, 512]) fs.writeFileSync(path.join(dir, n + 'x' + n + '.png'), out.resize({width: n, height: n, quality: 'best'}).toPNG());
  console.log('wrote desktop/icons/ (16 to 512 px)');
  app.quit();
});
