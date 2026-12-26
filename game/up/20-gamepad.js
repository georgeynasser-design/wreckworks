// Upgrades: controllers. PlayStation, Xbox or anything the browser calls a standard gamepad. In a run the sticks and
// triggers drive, fly, sail and walk with their full range; in the builder, menus and panels the left stick moves a
// cursor and the D-pad hops from button to button, so nothing needs a mouse. Buttons that already have a key press that
// key, so they do whatever it does for the build you're in.
const W = window.__ww, app = W.app, cam = W.cam, X = UP.now, $ = id => document.getElementById(id), cl = (v, a, b) => v < a ? a : v > b ? b : v;
const css = document.createElement('style');
css.textContent = `
#upCur { position: fixed; left: 0; top: 0; width: 26px; height: 26px; margin: -13px 0 0 -13px; z-index: 90; pointer-events: none; border: 2.5px solid var(--amber); border-radius: 50%; box-shadow: 0 0 0 1.5px rgba(0,0,0,.65), inset 0 0 0 1px rgba(0,0,0,.5); }
#upCur::after { content: ''; position: absolute; left: 50%; top: 50%; width: 4px; height: 4px; margin: -2px; border-radius: 50%; background: #fff; box-shadow: 0 0 2px #000; } #upCur.dn { transform-origin: center; border-width: 5px; }
.upPadOn { outline: 2.5px solid var(--amber) !important; outline-offset: 2px; }
#upPadTip { position: absolute; left: 50%; top: 108px; transform: translateX(-50%); z-index: 6; pointer-events: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 5px 13px; max-width: min(760px, 92vw); padding: 7px 13px; border-radius: 6px; background: rgba(13,17,21,.82); border: 1px solid var(--line); font-size: 14px; letter-spacing: .03em; opacity: 0; transition: opacity .3s; } #upPadTip.on { opacity: 1; } #upPadTip b { color: var(--amber); margin-right: 5px; }`;
document.head.appendChild(css);
const cur = document.createElement('div'); cur.id = 'upCur'; cur.hidden = true; document.body.appendChild(cur);
const tip = document.createElement('div'); tip.id = 'upPadTip'; $('app').appendChild(tip);

// ---------- reading it ----------
const N = {X: 0, O: 1, SQ: 2, TR: 3, L1: 4, R1: 5, L2: 6, R2: 7, CR: 8, OP: 9, L3: 10, R3: 11, U: 12, D: 13, L: 14, R: 15, PS: 16, TP: 17};
const PSN = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3'], XBN = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS'];
const P = {on: false, ps: true, lx: 0, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0, b: new Array(18).fill(false), was: new Array(18).fill(false), used: 0, raw: null};
const nm = k => (P.ps ? PSN : XBN)[N[k]];
const dead = (x, y) => { const l = Math.hypot(x, y), d = .13; if (l < d) return [0, 0]; const k = Math.min(1, (l - d) / (.95 - d)); return [x / l * k, y / l * k]; };
function read() {
  let g = null; try { for (const p of navigator.getGamepads()) if (p && p.connected && p.buttons.length >= 10 && (!g || p.timestamp > g.timestamp)) g = p; } catch (e) { return false; }
  P.raw = g; if (!g) return false;
  const a = g.axes, B = i => { const b = g.buttons[i]; return !!b && (b.pressed || b.value > .5); }, V = i => { const b = g.buttons[i]; return b ? b.value || (b.pressed ? 1 : 0) : 0; };
  P.ps = !/xbox|xinput|045e|microsoft/i.test(g.id); const b = P.b; let rx, ry;
  if (g.mapping === 'standard' || a.length < 6) { for (let i = 0; i < 18; i++) b[i] = B(i); P.l2 = V(6); P.r2 = V(7); rx = a[2] || 0; ry = a[3] || 0; }
  else {   // a pad the browser didn't sort out for us: the order Linux gives them in (triggers are axes, so is the D-pad)
    const ps = /054c|sony|dual|wireless controller/i.test(g.id), map = ps ? [0, 1, 3, 2, 4, 5, 6, 7, 8, 9, 11, 12] : [0, 1, 2, 3, 4, 5, -1, -1, 6, 7, 9, 10]; for (let i = 0; i < 12; i++) b[i] = map[i] >= 0 && B(map[i]);
    const seen = P.tr || (P.tr = [false, false]), tv = (k, v) => { if (v) seen[k] = true; return seen[k] ? (v + 1) / 2 : 0; }; P.l2 = tv(0, a[2]); P.r2 = tv(1, a[5]); rx = a[3] || 0; ry = a[4] || 0;
    const hx = a[6] || 0, hy = a[7] || 0; b[12] = hy < -.5; b[13] = hy > .5; b[14] = hx < -.5; b[15] = hx > .5; b[16] = B(ps ? 10 : 8); b[17] = ps && B(13); b[6] = P.l2 > .5; b[7] = P.r2 > .5;
  }
  if (P.l2 < .04) P.l2 = 0; if (P.r2 < .04) P.r2 = 0;
  [P.lx, P.ly] = dead(a[0] || 0, a[1] || 0); [P.rx, P.ry] = dead(rx, ry); return true;
}
const hit = k => P.b[N[k]] && !P.was[N[k]], let_ = k => !P.b[N[k]] && P.was[N[k]];
// ---------- keys pressed on its behalf ----------
const vk = new Map();
function key(code, on) { if (!!vk.get(code) === on) return; vk.set(code, on); window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', {code, key: code, bubbles: true, cancelable: true})); }
const tap = code => { key(code, true); key(code, false); };
const drop = () => { for (const [c, on] of vk) if (on) key(c, false); };
// ---------- a mouse made of a stick ----------
const PID = 7777; let cap = null; for (const f of ['setPointerCapture', 'releasePointerCapture']) { const o = Element.prototype[f]; Element.prototype[f] = function (id) { if (id === PID) { cap = f[0] === 's' ? this : null; return; } return o.call(this, id); }; }
let mx = innerWidth / 2, my = innerHeight / 2, over = null, press = null, lit = null, forced = false, rep = 0;
const fire = (el, type, btn) => el.dispatchEvent(new PointerEvent(type, {pointerId: PID, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true, clientX: mx, clientY: my, button: type === 'pointermove' ? -1 : btn || 0, buttons: press ? (btn === 2 ? 2 : 1) : 0}));
const CLICK = 'button, select, input, textarea, a, label, summary, [role=button], [data-t], [data-p], [data-tod], [data-k]';
function hover() {
  const el = document.elementFromPoint(cl(mx, 0, innerWidth - 1), cl(my, 0, innerHeight - 1)); over = el; const t = el && el.id !== 'cv' ? el.closest(CLICK) : null;
  if (t !== lit) { if (lit) lit.classList.remove('upPadOn'); lit = t; if (t) t.classList.add('upPadOn'); } return el;
}
function setRange(el) { const r = el.getBoundingClientRect(), a = +el.min || 0, b = el.max === '' ? 100 : +el.max; el.value = a + (b - a) * cl((mx - r.left - 8) / (r.width - 16), 0, 1); el.dispatchEvent(new Event('input', {bubbles: true})); }
function down(btn) { const el = hover(); if (!el) return; press = {el, btn}; cur.classList.add('dn'); fire(el, 'pointerdown', btn); const r = el.closest('input[type=range]'); if (r) { press.range = r; setRange(r); } }
function up() {
  if (!press) return; const p = press, el = cap || p.el; press = null; cur.classList.remove('dn'); fire(el, 'pointerup', p.btn); if (cap) { const c = cap; cap = null; c.dispatchEvent(new PointerEvent('lostpointercapture', {pointerId: PID})); }
  if (p.range) { p.range.dispatchEvent(new Event('change', {bubbles: true})); return; }
  if (p.btn === 0 && el.id !== 'cv' && p.el.isConnected) { const h = hover(); if (h && (h === p.el || p.el.contains(h) || h.contains(p.el))) { const s = p.el.closest('select'); if (s) { s.focus(); step(s, 1); } else p.el.click(); } }
}
function step(s, d) { let i = s.selectedIndex; do i += d; while (s.options[i] && s.options[i].disabled); if (s.options[i]) { s.selectedIndex = i; s.dispatchEvent(new Event('change', {bubbles: true})); } }
const shown = el => { if (!el || el.hidden) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
// the next button that way: near in the direction pressed, and not far off to the side
function hop(dx, dy) {
  const top = panel(), L = [...(top || document).querySelectorAll(CLICK)]; let best = null, bs = 1e9;
  for (const el of L) {
    if (el === lit || el.disabled || !shown(el) || (el.tagName === 'LABEL' && el.querySelector('input,select'))) continue; const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const L0 = lit ? lit.getBoundingClientRect() : {left: mx, right: mx, top: my, bottom: my}, along = dx ? (x - mx) * dx : (y - my) * dy; if (along < 4) continue;
    const off = dx ? Math.max(0, r.top - L0.bottom, L0.top - r.bottom) + Math.abs(y - my) * .25 : Math.max(0, r.left - L0.right, L0.left - r.right) + Math.abs(x - mx) * .25, s = along + off * 3; if (s < bs) { bs = s; best = el; }
  }
  if (!best) return; best.scrollIntoView({block: 'nearest', inline: 'nearest'}); const r = best.getBoundingClientRect(); mx = r.left + r.width / 2; my = r.top + r.height / 2; hover();
}
function scrollable(el, dy) { for (; el && el !== document.body; el = el.parentElement) { const s = getComputedStyle(el); if (el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(s.overflowY)) return [el, 1]; if (!dy && el.scrollWidth > el.clientWidth + 4 && /auto|scroll/.test(s.overflowX)) return [el, 0]; } return null; }
// whatever is open on top of the game and wants a pointer
const PANELS = ['upHelp', 'upHub', 'upMore', 'upPhotoBar', 'nbattle', 'engset', 'eng', 'bcfg', 'sheet', 'net', 'garage', 'derby', 'tmap', 'omap'];
function panel() { for (const id of PANELS) { const el = $(id); if (el && shown(el) && !(id === 'derby' && W.Derby.phase() === 'f')) return el; } return typeof Designer !== 'undefined' && Designer.isOpen() ? document.body : null; }
function back() {
  const p = panel(); if (!p) return false; if (p.id === 'upMore') { p.hidden = true; return true; } if (p.id === 'sheet') { $('bSet').click(); return true; }
  const b = [...p.querySelectorAll('button')].find(b => shown(b) && (/^(close|exit|done|×|✕)$/i.test(b.textContent.trim()) || /close/i.test(b.id + (b.getAttribute('aria-label') || '')))); if (b) b.click(); else { tap('Escape'); if (shown(p) && p !== document.body) p.hidden = true; } return true;
}
// ---------- the action buttons of a run: left and right choose one, up presses it ----------
let chip = null, chipT = 0; const chips = () => [...document.querySelectorAll('#acts button')].filter(shown);
function pick(d) { const L = chips(); if (!L.length) return; let i = L.indexOf(chip); i = i < 0 ? (d > 0 ? 0 : L.length - 1) : chipT > 0 ? (i + d + L.length) % L.length : i; if (chip) chip.classList.remove('upPadOn'); chip = L[i]; chip.classList.add('upPadOn'); chip.scrollIntoView({block: 'nearest', inline: 'nearest'}); chipT = 5; }
let chipDn = null;
function chipPress(on) {
  if (on) { if (!chip || !shown(chip)) { chip = null; pick(1); return; } chipT = 5; chip.classList.add('upPadOn'); const r = chip.getBoundingClientRect(); mx = r.left + r.width / 2; my = r.top + r.height / 2; chipDn = chip; fire(chip, 'pointerdown', 0); }
  else if (chipDn) { const c = chipDn; chipDn = null; fire(c, 'pointerup', 0); if (cap) { cap = null; c.dispatchEvent(new PointerEvent('lostpointercapture', {pointerId: PID})); } c.click(); }
}
// ---------- the buzz ----------
let buzz = UP.ld('wreckworks3d.buzz', true) !== false, shake0 = 0, alive0 = 0, marks0 = 0, busy = 0; UP.toggle('Controller vibration', 'upBuzzB', () => buzz, v => { buzz = v; UP.sv('wreckworks3d.buzz', v); if (v) rumble(.5, 200); });
function rumble(k, ms) { const g = P.raw, v = g && g.vibrationActuator, t = performance.now(); if (!buzz || !v || !v.playEffect || (t < busy && k < .6)) return; busy = t + ms * .6; UP.lastRumble = k; try { const r = v.playEffect('dual-rumble', {duration: ms, strongMagnitude: cl(k, 0, 1), weakMagnitude: cl(k * .7, 0, 1)}); if (r && r.catch) r.catch(() => {}); } catch (e) {} }
// ---------- hints ----------
let tipK = '', tipT = 0;
function hint(k) {
  if (k === tipK) return; tipK = k; const h = {
    build: [['✕X', 'Place'], ['SQ', 'Remove'], ['TR', 'Turn part'], ['L3', 'Tip part'], ['L1', 'Undo'], ['R1', 'Redo'], ['L2', 'Zoom out'], ['R2', 'Zoom in'], ['CR', 'Test it']],
    land: [['R2', 'Go'], ['L2', 'Back'], ['X', 'Brake'], ['SQ', 'Fire'], ['TR', 'Get out'], ['R3', 'Camera'], ['L3', 'Cursor'], ['CR', 'Build'], ['OP', 'Menu']],
    air: [['R2', 'More throttle'], ['L2', 'Less'], ['L1', 'Yaw left'], ['R1', 'Yaw right'], ['SQ', 'Fire'], ['TR', 'Get out'], ['R3', 'Camera'], ['CR', 'Build'], ['OP', 'Menu']],
    foot: [['X', 'Jump'], ['TR', 'Get in'], ['L1', 'Place block'], ['R1', 'Remove block'], ['CR', 'Build'], ['OP', 'Menu']], menu: [['X', 'Choose'], ['O', 'Close']]}[k];
  tip.innerHTML = h.map(([b, t]) => `<span><b>${nm(b.replace('✕', ''))}</b>${t}</span>`).join('') + (k !== 'build' && k !== 'menu' && chips().length ? '<span><b>◀ ▶</b>Pick an action</span><span><b>▲</b>Use it</span>' : ''); tip.classList.add('on'); tipT = 7;
}
// ---------- every frame ----------
const act = () => { const L = document.activeElement; if (L && L.blur && /INPUT|SELECT|TEXTAREA/.test(L.tagName) && !panel()) L.blur(); };
let last = 0, thr = false, kind = '';
const isFoot = () => !!(W.Chars.on || W.Chars.active());
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
  const ok = read(); if (!ok) { if (P.on) { P.on = false; end(); drop(); UP.toast('Controller disconnected'); if (app.mode === 'run' && !app.paused) $('bPause').click(); } return; }
  if (!P.on) { P.on = true; P.b.forEach((v, i) => P.was[i] = v); tipK = ''; UP.toast(P.ps ? 'PlayStation controller connected' : 'Controller connected'); }
  if (P.lx || P.ly || P.rx || P.ry || P.l2 || P.r2 || P.b.some(Boolean)) P.used = now;
  if ((tipT -= dt) <= 0) tip.classList.remove('on'); if (chipT > 0 && (chipT -= dt) <= 0 && chip) chip.classList.remove('upPadOn');
  const top = panel(), build = app.mode === 'build', point = build || !!top || forced; P.point = point;
  if (now - P.used < 1000 || !tipK) hint(top ? 'menu' : build ? 'build' : isFoot() ? 'foot' : X.flyer ? 'air' : 'land');
  if (hit('CR') || hit('TP')) { drop(); end(); act(); (build ? $('mRun') : $('mBuild')).click(); }
  else if (hit('OP')) { drop(); if (!back()) $('bHub').click(); }
  else if (point) pointer(dt, now, build, top); else { if (!cur.hidden) end(); run(dt); }
  for (let i = 0; i < 18; i++) P.was[i] = P.b[i]; feel();
}
function end() { up(); cur.hidden = true; forced = false; if (lit) { lit.classList.remove('upPadOn'); lit = null; } }
function look(dt) { const kx = P.rx * Math.abs(P.rx) * 3.1 * dt, ky = P.ry * Math.abs(P.ry) * 2.1 * dt; if (!kx && !ky) return; cam.yaw += kx; cam.pitch = cl(cam.pitch + ky, app.mode === 'build' ? -1.3 : -.3, 1.45); if (app.mode === 'run' && app.chase) cam.ryaw += kx; }
function pointer(dt, now, build, top) {
  if (cur.hidden) { drop(); cur.hidden = false; if (!build || mx < 20) { mx = innerWidth / 2; my = innerHeight / 2; } }
  if (thr) { thr = false; app.throttle = 0; }
  const sp = Math.hypot(P.lx, P.ly), v = (180 + 900 * sp * sp) * dt; if (sp) { mx = cl(mx + P.lx * v, 0, innerWidth - 2); my = cl(my + P.ly * v, 0, innerHeight - 2); }
  const dx = P.b[N.R] - P.b[N.L], dy = P.b[N.D] - P.b[N.U];
  if (dx || dy) { if (hit('U') || hit('D') || hit('L') || hit('R') || now > rep) { const S = document.activeElement; rep = now + (hit('U') || hit('D') || hit('L') || hit('R') ? 380 : 120); if (lit && lit.type === 'range' && dx) { const s = +lit.step || 1; lit.value = +lit.value + dx * Math.max(s, ((+lit.max || 100) - (+lit.min || 0)) / 25); lit.dispatchEvent(new Event('input', {bubbles: true})); lit.dispatchEvent(new Event('change', {bubbles: true})); } else if (lit && lit === S && lit.tagName === 'SELECT' && dy) step(lit, dy); else hop(dx, dx ? 0 : dy); } }
  const el = press ? null : hover(); if (sp || P.rx || P.ry || dx || dy || hit('TR')) fire(cap || (press ? press.el : over) || document.body, 'pointermove', press ? press.btn : 0); if (press && press.range && sp) setRange(press.range);
  cur.style.left = mx + 'px'; cur.style.top = my + 'px';
  // right stick: turn the view, or scroll whatever's under the cursor
  const S = (P.rx || P.ry) && over && over.id !== 'cv' ? scrollable(over, P.ry) : null; if (S) { if (S[1]) S[0].scrollTop += P.ry * 900 * dt; else S[0].scrollLeft += (P.rx || P.ry) * 900 * dt; } else if (!top) look(dt);
  if (P.r2 || P.l2) cam.dist = cl(cam.dist * Math.exp((P.l2 - P.r2) * 1.6 * dt), 4, 160);
  if (hit('X') && !press) down(0); if (let_('X') && press && press.btn === 0) up();
  if (hit('SQ') && !press && build && !top) down(2); if (let_('SQ') && press && press.btn === 2) up();
  if (hit('O') && !back() && forced) end();
  if (!top && build) { if (hit('TR')) tap('KeyR'); if (hit('L3')) tap('KeyF'); if (hit('R3')) tap('KeyM'); if (hit('L1')) $('tUndo').click(); if (hit('R1')) $('tRedo').click(); }
  else if (!build && !top && hit('L3')) end();
}
function run(dt) {
  const foot = isFoot(), re = UP.replay(); act(); look(dt);
  if (foot) { for (const [c, on] of [['KeyW', P.ly < -.35], ['KeyS', P.ly > .35], ['KeyA', P.lx < -.35], ['KeyD', P.lx > .35], ['ShiftLeft', Math.hypot(P.lx, P.ly) > .93 || P.r2 > .4], ['ControlLeft', P.l2 > .4]]) key(c, on); kind = 'foot'; }
  else if (kind === 'foot') { drop(); kind = ''; }
  key('Space', P.b[N.X]); if (hit('TR')) tap('KeyF'); if (hit('R3')) tap('KeyC'); if (hit('L3')) { drop(); forced = true; return; }
  key('KeyG', P.b[N.SQ]); key('KeyY', P.b[N.O]); if (re) { if (hit('O')) tap('Escape'); return; }
  key('KeyQ', P.b[N.L1]); key('KeyE', P.b[N.R1]);
  if (hit('L')) pick(-1); if (hit('R')) pick(1); if (hit('U')) chipPress(true); if (let_('U')) chipPress(false); if (hit('D')) tap('KeyH');
}
// the sticks and triggers go in on top of the keys, before steering help and easy flying have their say
Naval.on('input', (s, a, dt) => {
  if (!P.on || P.point || s !== app.sim || isFoot() || UP.replay() || W.Derby.frozen()) return; const I = s.input, y = -P.ly, S = s.structs[s.player];
  I.steer = cl(I.steer + P.lx, -1, 1); I.roll = cl(I.roll + P.lx, -1, 1); I.pitch += y; I.stickP = cl(I.stickP + y, -1, 1); if (s.boat || s.hovercraft) I.yaw = cl(I.yaw + P.lx, -1, 1);
  const go = P.r2 - P.l2, air = X.flyer || !s.ground;
  if (air) { if (go) { a.throttle = cl(a.throttle + go * dt * .75, 0, 1); I.throttle = a.throttle; } if (X.wheels && !X.air && P.l2 > .3 && a.throttle < .02) I.brake = true; thr = false; }
  else { I.drive = cl(I.drive + go, -1, 1); if (P.r2) { thr = true; a.throttle = I.throttle = P.r2; } else if (thr) { thr = false; a.throttle = I.throttle = 0; } }
});
function feel() {
  const s = app.sim; if (app.mode !== 'run' || !s || app.paused) { shake0 = 0; return; } const k = s.shake || 0; if (k > shake0 + .12) rumble(cl(k * .9, .25, 1), 140 + k * 220); shake0 = k;
  if (X.sim === s && X.alive < alive0) rumble(.8, 260); alive0 = X.alive; const m = UP.marks ? UP.marks.length : 0; if (m > marks0) rumble(.55, 160); marks0 = m;
}
UP.pad = P; requestAnimationFrame(frame);
UP.help('Controller', 'Plug in or pair a PlayStation or Xbox controller and press a button. (Names here are PlayStation\'s: ✕ is A, ○ is B, □ is X, △ is Y on Xbox.)<br><b>Driving and boats:</b> left stick steers, <b>R2</b> goes, <b>L2</b> reverses, <b>✕</b> brakes. <b>Flying:</b> left stick pitches and rolls, <b>R2</b> and <b>L2</b> raise and lower the throttle, <b>L1</b> and <b>R1</b> yaw.<br><b>□</b> fires, <b>○</b> launches missiles, <b>△</b> gets in or out, right stick looks round, <b>R3</b> changes camera, D-pad down flips you upright. D-pad left and right choose one of the action buttons, up uses it.<br><b>On foot:</b> left stick walks (all the way to run), <b>✕</b> jumps, <b>L1</b> places and <b>R1</b> removes a block.<br><b>Building and menus:</b> left stick moves the cursor, D-pad hops between buttons, <b>✕</b> clicks or places, <b>□</b> removes, <b>△</b> turns the part, <b>L3</b> tips it, <b>R3</b> mirrors, <b>L1</b> and <b>R1</b> undo and redo, <b>R2</b> and <b>L2</b> zoom. <b>Create</b> or the touchpad swaps between building and testing; <b>Options</b> opens the menu; <b>L3</b> in a run gives you the cursor.');
