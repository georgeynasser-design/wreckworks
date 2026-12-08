// Bridges the few things the game page may ask of the desktop app: saving a backup file, and the
// "update ready" banner. Nothing else from Node or Electron reaches the page.
const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('wreckworksHost', {
  desktop: true,
  saveFile: (name, data) => ipcRenderer.invoke('save-file', String(name), String(data)),
});

// an "App" section at the top of the game's Settings panel: versions, Check for updates, fullscreen hint
window.addEventListener('DOMContentLoaded', async () => {
  const sheet = document.getElementById('sheet');
  if (!sheet) return;
  let info = {};
  try { info = await ipcRenderer.invoke('app-info'); } catch (e) {}
  const box = document.createElement('div');
  const h = document.createElement('h3'); h.textContent = 'App';
  const p = document.createElement('p'); p.className = 'note';
  const when = info.builtAt ? new Date(info.builtAt).toLocaleDateString() : '';
  p.textContent = 'Game version ' + (info.game || '?') + (when ? ' (' + when + ')' : '') + ' · app ' + (info.app || '?') + '. Updates download by themselves. F11 switches fullscreen.';
  const row = document.createElement('div'); row.className = 'row'; row.style.marginTop = '6px';
  const btn = document.createElement('button'); btn.className = 'btn'; btn.textContent = 'Check for updates';
  const st = document.createElement('span'); st.className = 'note'; st.style.alignSelf = 'center';
  btn.onclick = async () => {
    btn.disabled = true; st.textContent = 'Checking…';
    const r = await ipcRenderer.invoke('check-update').catch(() => 'offline');
    st.textContent = r === 'ready' ? 'A new version is ready: use the banner at the top.' : r === 'latest' ? 'You have the newest version.' : 'Couldn’t check: no internet?';
    btn.disabled = false;
  };
  row.append(btn, st);
  box.append(h, p, row);
  sheet.prepend(box);
});

// "Bring your builds over" in the Garage: a backup made with Back up all in Wreckworks on Claude comes in by
// Paste backup (the backup is often on the clipboard already) or by dropping the file on the window. Both go
// through the game's own restore, which merges and never replaces.
function importBackupText(t) {
  const box = document.getElementById('gCode'), go = document.getElementById('gImport');
  if (!box || !go) return;
  box.value = String(t || '').trim();
  go.click();
}
window.addEventListener('DOMContentLoaded', () => {
  const garage = document.getElementById('garage');
  if (!garage) return;
  const box = document.createElement('div');
  const h = document.createElement('h3'); h.textContent = 'Bring your builds over';
  const p = document.createElement('p'); p.className = 'note'; p.style.marginBottom = '6px';
  p.textContent = 'From Wreckworks on Claude: open Garage there and press Back up all. Then press Paste backup here, or drop the backup file on this window. Your builds, engines, wings, guns, rotors and best times come across; nothing here is replaced.';
  const row = document.createElement('div'); row.className = 'row';
  const btn = document.createElement('button'); btn.className = 'btn go'; btn.style.marginLeft = '0'; btn.textContent = 'Paste backup';
  btn.onclick = async () => {
    const t = await ipcRenderer.invoke('read-clipboard').catch(() => '');
    if (!t || !t.trim().startsWith('{')) { importBackupText(''); const b = document.getElementById('gCode'); if (b) { b.placeholder = 'No backup on the clipboard. Press Back up all in Wreckworks on Claude, then try again, or paste it here.'; b.focus(); } return; }
    importBackupText(t);
  };
  row.append(btn);
  box.append(h, p, row);
  garage.prepend(box);
});
window.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', e => {
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (!f) return;
  e.preventDefault();
  if (f.size > 50e6) return;
  f.text().then(importBackupText).catch(() => {});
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
