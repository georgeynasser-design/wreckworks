// Upgrades: photo mode. The camera button hides every panel and readout so only the world and your build are left;
// "Take photo" saves a PNG of exactly that, at the screen's full sharpness. Esc or Exit brings everything back.
const W = window.__ww, app = W.app, view = W.view, $ = id => document.getElementById(id);
const css = document.createElement('style');
css.textContent = `
#app.upPhoto > *:not(#cv):not(#upPhotoBar):not(#toast) { visibility: hidden !important; }
#upPhotoBar { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 30; display: flex; gap: 8px; padding: 8px; border-radius: 8px; background: rgba(13,17,21,.72); border: 1px solid var(--line); transition: opacity .3s; }
#upPhotoBar.dim { opacity: .18; } #upPhotoBar:hover { opacity: 1; }
#upPhotoBar button { font-size: 15px; letter-spacing: .08em; text-transform: uppercase; padding: 9px 14px; border-radius: 4px; border: 1px solid var(--line); background: var(--panel2); }
#upPhotoBar button.go { background: var(--amber); color: var(--amber-ink); border-color: var(--amber); }
#upFlash { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; z-index: 31; transition: opacity .35s; }`;
document.head.appendChild(css);
const bar = document.createElement('div'); bar.id = 'upPhotoBar'; bar.hidden = true;
bar.innerHTML = '<button class="go" id="upShot">Take photo</button><button id="upPPause">Pause</button><button id="upPExit">Exit</button>';
$('app').appendChild(bar);
const flash = document.createElement('div'); flash.id = 'upFlash'; document.body.appendChild(flash);
let on = false, wasPaused = false, dimT = 0;
const pauseBtn = $('bPause');
function setPaused(p) { if (!!app.paused !== p && pauseBtn) pauseBtn.click(); $('upPPause').textContent = app.paused ? 'Play' : 'Pause'; }
function enter() {
  if (app.mode !== 'run') W.setMode('run');
  on = true; wasPaused = !!app.paused; $('app').classList.add('upPhoto'); bar.hidden = false; bar.classList.remove('dim');
  $('upPPause').textContent = app.paused ? 'Play' : 'Pause'; clearTimeout(dimT); dimT = setTimeout(() => bar.classList.add('dim'), 2500);
}
function exit() { on = false; $('app').classList.remove('upPhoto'); bar.hidden = true; setPaused(wasPaused); }
function shoot() {
  // draw a fresh frame and read it straight back, before the browser clears the drawing buffer
  let url = '';
  try {
    if (view.sceneKey === 'world' && typeof World !== 'undefined' && view.env && view.env.visible) World.render(view); else view.renderer.render(view.scene, view.camera);
    url = view.renderer.domElement.toDataURL('image/png');
  } catch (e) { UP.toast('Couldn\'t take the photo'); return; }
  const bin = atob(url.split(',')[1]), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const blob = new Blob([u8], {type: 'image/png'}), a = document.createElement('a'), d = new Date();
  const sc = (W.SCENES[app.scene] && W.SCENES[app.scene].n || 'Wreckworks').replace(/[^\w ]+/g, '').trim().replace(/ +/g, '-');
  a.href = URL.createObjectURL(blob); a.download = `wreckworks-${sc}-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}.png`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  flash.style.transition = 'none'; flash.style.opacity = '.8'; requestAnimationFrame(() => { flash.style.transition = 'opacity .35s'; flash.style.opacity = '0'; });
  UP.toast('Photo saved');
}
$('upShot').onclick = shoot; $('upPExit').onclick = exit; $('upPPause').onclick = () => setPaused(!app.paused);
bar.addEventListener('pointerenter', () => { clearTimeout(dimT); bar.classList.remove('dim'); });
bar.addEventListener('pointerleave', () => { clearTimeout(dimT); dimT = setTimeout(() => bar.classList.add('dim'), 1500); });
const tr = document.querySelector('#top .top-r');
const b = document.createElement('button'); b.className = 'ic'; b.id = 'bPhoto'; b.title = 'Photo mode: hide everything and take a picture'; b.setAttribute('aria-label', 'Photo mode');
b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
tr.insertBefore(b, $('bPause')); b.onclick = enter;
addEventListener('keydown', e => {
  if (!on) return;
  if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); exit(); }
  else if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); e.stopImmediatePropagation(); shoot(); }
}, true);
UP.photo = {enter, exit, shoot};
