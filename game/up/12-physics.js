// Upgrades: physics modes. Standard is the game as it always was; Arcade is forgiving and quick; Ultra realistic adds what the
// real thing would do. This file is the switch, the list of effects you can turn off, the readout and Arcade's boost. The
// effects themselves are in 7x-*.js. How to add one: game/up/PHYSICS.md.
const W = window.__ww, app = W.app, $ = id => document.getElementById(id), X = UP.now;
const NAMES = {'': 'Standard', arcade: 'Arcade', real: 'Ultra realistic'};
const NOTES = {
  '': 'The usual Wreckworks physics.',
  arcade: 'Quick and forgiving: strong grip and easy drifts, boost (hold Shift in a car, or Caps Lock), steadier flying, tougher vehicles.',
  real: 'As close to the real thing as we can get: tyres heat and wear, wings stall and buffet, hulls drag and slam, metal cracks with wear. Harder to drive.'};
PHYS.st = s => s.phs || (s.phs = {});   // a place for the modules to keep things that belong to one world
PHYS.name = m => NAMES[m || ''];
PHYS.mine = s => { const S = s.structs[s.player]; return S ? S.blocks : []; };

// ---------- effects the player can turn off: const f = PHYS.feature('real', 'tyreheat', 'Tyre heat', 'note'); if (f.on) ... ----------
const feats = [], off = UP.ld('wreckworks3d.physOff', {}) || {};
PHYS.feature = (mode, id, name, note) => { const f = {mode, id, name, note: note || '', on: !off[mode + '.' + id]}; feats.push(f); return f; };

// ---------- the readout: PHYS.hud('real', 'tyres', s => null | {label, value, bar: 0..1, warn}) ----------
const huds = [];
PHYS.hud = (mode, id, fn) => huds.push({mode, id, fn, el: null, bad: 0});

// ---------- the switch ----------
const css = document.createElement('style');
css.textContent = `#phHud { position: absolute; left: 12px; top: 106px; z-index: 2; pointer-events: none; min-width: 132px; padding: 6px 9px 7px; border-left: 3px solid #4fd1c5; background: rgba(10,14,18,.66); font: 500 11px var(--f-mono); color: #dce6ec; display: grid; gap: 3px; }
#phHud.arc { border-color: var(--amber); } #phHud b { font: 700 11px var(--f-disp); letter-spacing: .1em; text-transform: uppercase; color: var(--dim); }
#phHud div { display: grid; grid-template-columns: 1fr auto; gap: 0 12px; } #phHud i { grid-column: 1 / 3; height: 3px; background: #26303a; } #phHud i::after { content: ''; display: block; height: 100%; width: calc(var(--v) * 100%); background: #4fd1c5; }
#phHud .w, #phHud .w span { color: #ff7a66; } #phHud .w i::after { background: #ff5a43; } #phHud span { color: var(--dim); }
@media (max-width: 520px) { #phHud { font-size: 10px; min-width: 104px; padding: 4px 7px; } }
#phFx { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; } #phFx .btn { font-size: 11px; padding: 5px 8px; }`;
document.head.appendChild(css);
const hud = document.createElement('div'); hud.id = 'phHud'; hud.hidden = true; $('app').appendChild(hud);
const box = document.createElement('div');
box.innerHTML = '<h3>Physics</h3><div class="row" id="phMode"></div><p class="note" id="phNote" style="margin-top:6px"></p><div id="phFx"></div>';
{ const g = [...document.querySelectorAll('#sheet h3')].find(h => h.textContent.trim() === 'Gravity'), at = g && g.parentElement; if (at) at.before(box); else $('sheet').prepend(box); }
for (const m of ['arcade', '', 'real']) { const b = document.createElement('button'); b.className = 'btn'; b.dataset.m = m; b.textContent = NAMES[m]; b.onclick = () => PHYS.set(m); $('phMode').appendChild(b); }
function draw() {
  for (const b of $('phMode').children) { b.classList.toggle('on', b.dataset.m === PHYS.mode); b.setAttribute('aria-pressed', b.dataset.m === PHYS.mode); }
  $('phNote').textContent = NOTES[PHYS.mode] + (PHYS.mode ? ' Best times are kept apart for each mode. Tap an effect to turn it off:' : '');
  const L = $('phFx'); L.innerHTML = '';
  for (const f of feats) if (f.mode === PHYS.mode) {
    const b = document.createElement('button'); b.className = 'btn' + (f.on ? ' on' : ''); b.textContent = f.name; b.title = f.note; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', f.on);
    b.onclick = () => { f.on = !f.on; const k = f.mode + '.' + f.id; if (f.on) delete off[k]; else off[k] = 1; UP.sv('wreckworks3d.physOff', off); draw(); UP.toast(f.name + (f.on ? ' on' : ' off') + (f.note ? ': ' + f.note : '')); }; L.appendChild(b);
  }
}
PHYS.set = m => {
  if (!(m in NAMES)) m = ''; if (m === PHYS.mode) return;
  if (typeof Derby !== 'undefined' && Derby.inRound && Derby.inRound()) { UP.toast('Finish the round first'); return; }
  PHYS.mode = m; UP.sv('wreckworks3d.phys', m); draw(); if (app.mode === 'run') Naval.restart();
  UP.toast('Physics: ' + NAMES[m]);
};
{ const m = UP.ld('wreckworks3d.phys', ''); if (m === 'arcade' || m === 'real') PHYS.mode = m; }
// the first world was made before the modules were here: once they all are, make it again in the mode you left it in
setTimeout(() => { draw(); if (PHYS.mode && app.mode === 'run') Naval.restart(); }, 0);
UP.help('Physics modes', 'Settings, <b>Physics</b>: <b>Arcade</b> is quick and forgiving, <b>Standard</b> is the usual game, <b>Ultra realistic</b> adds what the real thing would do. Each has a list of effects you can turn off one by one. Everyone online plays with their own setting, and best times are kept apart.');

// ---------- Arcade's boost: a meter that fills by itself and faster when you drive with style ----------
// PHYS.boost(s) is how hard it is pushing right now (0..1); PHYS.addBoost(s, x) fills the meter (a good drift, a landed jump)
PHYS.boost = s => s.ph === 'arcade' && s.phs && s.phs.boost ? s.phs.boost.now : 0;
PHYS.addBoost = (s, x) => { if (s.ph !== 'arcade') return; const B = PHYS.st(s).boost; if (B) B.fuel = Math.min(1, B.fuel + x); };
const fBoost = PHYS.feature('arcade', 'boost', 'Boost', 'Hold Shift in a car, or Caps Lock in anything, for extra push');
PHYS.on('arcade', 'input', (s, dt, I) => {
  const B = PHYS.st(s).boost || (PHYS.st(s).boost = {fuel: 1, now: 0, dry: 0});
  const car = X.wheels > 0 && !X.flyer && !X.wet, want = fBoost.on && !UP.foot() && s.empT <= 0 && (Naval.held('phBoost') || (car && (W.keys.ShiftLeft || W.keys.ShiftRight)));
  if (B.dry > 0) B.dry -= dt;
  const go = want && B.fuel > 0 && B.dry <= 0; B.now += ((go ? 1 : 0) - B.now) * Math.min(1, dt * (go ? 9 : 5)); if (B.now < .01) B.now = 0;
  if (go) { B.fuel = Math.max(0, B.fuel - dt / 3.2); if (!B.fuel) B.dry = .8; } else B.fuel = Math.min(1, B.fuel + dt / 11);
});
Naval.action({id: 'phBoost', label: 'Boost', key: 'CapsLock', cap: '⇪', hold: true, when: s => s.ph === 'arcade' && fBoost.on && PHYS.mine(s).length > 0, on: s => PHYS.boost(s) > .3, badge: s => { const B = s.phs && s.phs.boost; return B ? Math.round(B.fuel * 100) + '%' : ''; }});
PHYS.hud('arcade', 'boost', s => { const B = s.phs && s.phs.boost; return B && fBoost.on ? {label: 'Boost', value: Math.round(B.fuel * 100) + '%', bar: B.fuel, warn: B.fuel < .15} : null; });

// ---------- drawing the readout, ten times a second; the dock puts it with the other panels on the left ----------
Naval.on('hud', s => {
  const show = !!s.ph && app.mode === 'run' && !UP.foot() && !UP.replay(); let n = 0;
  if (show) for (const h of huds) {
    let r = null; if (h.mode === s.ph && h.bad < 3) try { r = h.fn(s); } catch (e) { h.bad++; console.error('physics readout ' + h.id, e); }
    if (!r) { if (h.el) h.el.hidden = true; continue; }
    if (!h.el) { h.el = document.createElement('div'); h.el.innerHTML = '<span></span><em style="font-style:normal"></em><i></i>'; hud.appendChild(h.el); }
    const [a, b, c] = h.el.children, v = String(r.value); h.el.hidden = false; n++; h.el.className = r.warn ? 'w' : '';
    if (a.textContent !== r.label) a.textContent = r.label; if (b.textContent !== v) b.textContent = v;
    c.hidden = r.bar === undefined; if (r.bar !== undefined) c.style.setProperty('--v', Math.max(0, Math.min(1, r.bar)).toFixed(2));
  }
  if (hud.hidden === n > 0) { hud.hidden = !n; Naval.dock(); }   // placed in the same frame it appears, never over the logo
  if (n) hud.className = s.ph === 'arcade' ? 'arc' : '';
});
// others online see which physics you're using
Naval.on('presence', (s, nv) => { if (s.ph) nv.ph = s.ph === 'real' ? 2 : 1; });
