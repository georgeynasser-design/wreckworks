// Upgrades: photo mode. Everything but the world disappears; frame the shot (drag to look round, scroll to move in, zoom,
// tilt, height), choose the light and a look, and save it at up to twice the screen's sharpness. The picture is exactly
// what's on screen. Esc puts everything back as it was, the time of day included.
const W = window.__ww, app = W.app, view = W.view, cv = $id('cv');
function $id(i) { return document.getElementById(i); }
const LOOKS = [['Natural', ''], ['Vivid', 'saturate(1.45) contrast(1.08)'], ['Film', 'sepia(.22) saturate(1.15) contrast(1.06) brightness(1.04)'], ['Cold', 'saturate(.8) hue-rotate(-12deg) brightness(1.03) contrast(1.08)'], ['Old photo', 'sepia(.85) contrast(1.1) brightness(.97)'], ['Black and white', 'grayscale(1) contrast(1.22)']];
const css = document.createElement('style');
css.textContent = `
#app.upPhoto > *:not(#cv):not(#upPhotoBar):not(#toast) { visibility: hidden !important; }
#upPhotoBar { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 30; width: min(640px, calc(100vw - 20px)); box-sizing: border-box; padding: 10px 12px; border-radius: 8px; background: rgba(13,17,21,.8); border: 1px solid var(--line); transition: opacity .3s; }
#upPhotoBar.dim { opacity: .12; } #upPhotoBar:hover, #upPhotoBar:focus-within:not(.dim) { opacity: 1; }
#upPhotoBar .sl { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px 14px; margin-bottom: 9px; } #upPhotoBar label { font: 500 11px var(--f-mono); color: #b9c4cd; display: block; } #upPhotoBar input { width: 100%; margin: 3px 0 0; accent-color: var(--amber); height: 22px; }
#upPhotoBar .bt { display: flex; gap: 7px; flex-wrap: wrap; } #upPhotoBar button { flex: 1 1 auto; min-height: 38px; font-size: 14px; letter-spacing: .06em; text-transform: uppercase; padding: 6px 11px; border-radius: 4px; border: 1px solid var(--line); background: var(--panel2); white-space: nowrap; }
#upPhotoBar button.go { background: var(--amber); color: var(--amber-ink); border-color: var(--amber); }
#upFlash { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; z-index: 31; }
@media (max-width: 560px) { #upPhotoBar .sl { grid-template-columns: 1fr 1fr; } }`;
document.head.appendChild(css);
const bar = document.createElement('div'); bar.id = 'upPhotoBar'; bar.hidden = true;
bar.innerHTML = `<div class="sl"><label>Zoom<input type="range" id="upPZoom" min="0" max="100" value="0"></label><label>Tilt<input type="range" id="upPTilt" min="-45" max="45" value="0"></label><label>Height<input type="range" id="upPHigh" min="-100" max="100" value="0"></label><label id="upPTimeL">Time of day<input type="range" id="upPTime" min="0" max="99" value="25"></label></div>
<div class="bt"><button class="go" id="upShot">Take photo</button><button id="upPPause">Pause</button><button id="upPLook">Look: Natural</button><button id="upPBig">Size: 1x</button><button id="upPExit">Exit</button></div>`;
$id('app').appendChild(bar);
const flash = document.createElement('div'); flash.id = 'upFlash'; document.body.appendChild(flash);
let on = false, wasPaused = false, dimT = 0, look = 0, big = false, zoom = 1, tilt = 0, high = 0, fov0 = 55, sky0 = null, timed = false;
const wake = ms => { clearTimeout(dimT); bar.classList.remove('dim'); dimT = setTimeout(() => bar.classList.add('dim'), ms); };
const label = () => { $id('upPPause').textContent = app.paused ? 'Play' : 'Pause'; $id('upPLook').textContent = 'Look: ' + LOOKS[look][0]; $id('upPBig').textContent = 'Size: ' + (big ? '2x' : '1x'); };
function setPaused(p) { if (!!app.paused !== p) $id('bPause').click(); label(); }
function frameUp() { for (const [i, v] of [['upPZoom', 0], ['upPTilt', 0], ['upPHigh', 0]]) $id(i).value = v; zoom = 1; tilt = high = 0; }
function enter() {
  if (on) return; if (app.mode !== 'run') W.setMode('run');
  on = true; wasPaused = !!app.paused; view.applyView(); fov0 = view.camera.fov; frameUp(); look = 0; timed = false; sky0 = UP.sky.peek();
  const sc = W.SCENES[app.scene] || {}; $id('upPTimeL').hidden = !!(view.space || sc.planet); cv.style.filter = '';
  $id('upPTime').value = Math.round((sky0.cyc ? sky0.ph : {day: .27, sunset: .55, night: .78}[sky0.tod] || .27) * 100);
  $id('app').classList.add('upPhoto'); bar.hidden = false; label(); wake(6000);
}
function exit() {
  if (!on) return; on = false; clearTimeout(dimT); $id('app').classList.remove('upPhoto'); bar.hidden = true; cv.style.filter = ''; view.applyView();
  if (timed) UP.sky.back(sky0); setPaused(wasPaused);
}
Naval.on('camera', c => {
  if (!on) return; c.fov = 2 * Math.atan(Math.tan(fov0 * Math.PI / 360) / zoom) * 180 / Math.PI; c.updateProjectionMatrix();
  if (high) { c.position.y += high; const s = app.sim, g = s && s.ground ? s.terrain.h(c.position.x, c.position.z) + .4 : -1e9; if (c.position.y < g) c.position.y = g; if (!app.cockpit && s && s.com) c.lookAt(W.cam.tx, W.cam.ty, W.cam.tz); }
  if (tilt) c.rotateZ(tilt); c.updateMatrixWorld();
});
const draw = () => { if (view.sceneKey === 'world' && typeof World !== 'undefined' && view.env && view.env.visible) World.render(view); else view.renderer.render(view.scene, view.camera); };
function shoot() {
  const R = view.renderer, now = R.getPixelRatio(), pr = view.prTop || now, k = big ? Math.min(2, 8000 / (view.w * pr), 8000 / (view.h * pr)) : 1, out = document.createElement('canvas');
  // draw a fresh frame and copy it at once, before the browser clears the drawing buffer; the look is painted in as it's copied
  try {
    if (pr * k !== now) { R.setPixelRatio(pr * k); R.setSize(view.w, view.h, false); } draw();   // always at full sharpness
    out.width = cv.width; out.height = cv.height; const g = out.getContext('2d'); if (LOOKS[look][1]) g.filter = LOOKS[look][1]; g.drawImage(cv, 0, 0);
  } catch (e) { UP.toast('Couldn\'t take the photo'); return null; } finally { if (pr * k !== now) { R.setPixelRatio(now); R.setSize(view.w, view.h, false); draw(); } }
  const d = new Date(), z = n => String(n).padStart(2, '0'), sc = (W.SCENES[app.scene] && W.SCENES[app.scene].n || 'Wreckworks').replace(/[^\w ]+/g, '').trim().replace(/ +/g, '-');
  out.toBlob(b => {
    if (!b) { UP.toast('Couldn\'t save the photo'); return; } const a = document.createElement('a'); a.href = URL.createObjectURL(b);
    a.download = `wreckworks-${sc}-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.png`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    UP.toast(`Photo saved (${out.width} x ${out.height})`);
  }, 'image/png');
  flash.style.transition = 'none'; flash.style.opacity = '.8'; requestAnimationFrame(() => { flash.style.transition = 'opacity .35s'; flash.style.opacity = '0'; });
  return out;
}
$id('upPZoom').oninput = e => { zoom = Math.pow(8, e.target.value / 100); wake(4000); };
$id('upPTilt').oninput = e => { const v = +e.target.value; tilt = Math.abs(v) < 2 ? 0 : -v * Math.PI / 180; wake(4000); };
$id('upPHigh').oninput = e => { const v = e.target.value / 100; high = Math.sign(v) * v * v * Math.max(6, W.cam.dist * 1.6); wake(4000); };
$id('upPTime').oninput = e => { timed = true; UP.sky.phase(e.target.value / 100); wake(4000); };
$id('upPLook').onclick = () => { look = (look + 1) % LOOKS.length; cv.style.filter = LOOKS[look][1]; label(); wake(4000); };
$id('upPBig').onclick = () => { big = !big; label(); wake(4000); };
$id('upShot').onclick = shoot; $id('upPExit').onclick = exit; $id('upPPause').onclick = () => setPaused(!app.paused);
bar.addEventListener('pointerenter', () => { clearTimeout(dimT); bar.classList.remove('dim'); }); bar.addEventListener('pointerdown', () => wake(6000)); bar.addEventListener('pointerleave', () => wake(1500));
const b = document.createElement('button'); b.className = 'ic'; b.id = 'bPhoto'; b.title = 'Photo mode: hide everything, frame the shot and save a picture'; b.setAttribute('aria-label', 'Photo mode');
b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
document.querySelector('#top .top-r').insertBefore(b, $id('bPause')); b.onclick = enter;
addEventListener('keydown', e => {
  if (!on) return;
  if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); exit(); }
  else if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); e.stopImmediatePropagation(); shoot(); }
}, true);
// leaving the run or changing place ends the shoot
Naval.on('view', v => { if (on && app.mode !== 'run') exit(); });
UP.photo = {enter, exit, shoot, on: () => on};
