// Bridges the few things the game page may ask of the desktop app: saving a backup file, and the
// "update ready" banner. Nothing else from Node or Electron reaches the page.
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('wreckworksHost', {
  desktop: true,
  saveFile: (name, data) => ipcRenderer.invoke('save-file', String(name), String(data)),
});

ipcRenderer.on('update-ready', (e, version) => {
  const show = () => {
    if (document.getElementById('wwUpdate')) return;
    const bar = document.createElement('div');
    bar.id = 'wwUpdate';
    bar.setAttribute('role', 'status');
    bar.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:99;display:flex;gap:10px;align-items:center;' +
      'background:#ffb02e;color:#1a1204;font:700 14px/1.2 "Barlow Condensed",Arial,sans-serif;letter-spacing:.06em;padding:8px 10px 8px 14px;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.4)';
    const txt = document.createElement('span');
    txt.textContent = 'A new version of Wreckworks is ready.';
    const go = document.createElement('button');
    go.textContent = 'Restart now';
    go.style.cssText = 'border:0;border-radius:7px;background:#1a1204;color:#ffb02e;font:inherit;padding:6px 10px;cursor:pointer';
    go.onclick = () => ipcRenderer.invoke('restart-to-update');
    const later = document.createElement('button');
    later.textContent = 'Later';
    later.style.cssText = 'border:0;background:none;color:#1a1204;font:inherit;padding:6px;cursor:pointer;text-decoration:underline';
    later.onclick = () => bar.remove();
    bar.append(txt, go, later);
    document.body.appendChild(bar);
  };
  if (document.body) show(); else window.addEventListener('DOMContentLoaded', show);
});
