// Upgrades: the Play menu (where to go and what to take), a Help panel with topics and search, volume and a frame counter.
// Uses only window.__ww and the page, so it sits beside the engine rather than inside it.
const W = window.__ww, app = W.app, $ = id => document.getElementById(id);
const ld = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
const sv = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const toast = t => { const el = $('toast'); if (!el) return; el.textContent = t; el.classList.remove('off'); clearTimeout(toast.h); toast.h = setTimeout(() => el.classList.add('off'), 2400); };
UP.toast = toast; UP.ld = ld; UP.sv = sv; UP.esc = esc;

// ---------- styles ----------
const css = document.createElement('style');
css.textContent = `
.upov { position: absolute; inset: 0; z-index: 20; display: grid; place-items: center; background: rgba(5,8,11,.62); backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px); padding: 12px; box-sizing: border-box; }
.upov > .glass { width: min(980px, 100%); max-height: 100%; overflow: auto; box-sizing: border-box; padding: 16px 18px 18px; display: flex; flex-direction: column; gap: 14px; }
.uph { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.uph h2 { margin: 0; font-size: 24px; letter-spacing: .12em; text-transform: uppercase; } .uph h2 span { color: var(--amber); }
.uph small { color: var(--dim); font: 400 12px var(--f-mono); }
.upx { width: 36px; height: 36px; border-radius: 4px; background: var(--panel2); border: 1px solid var(--line); font-size: 18px; line-height: 1; }
.upsec h3 { margin: 0 0 8px; font-size: 13px; letter-spacing: .14em; text-transform: uppercase; color: var(--dim); }
.upgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 8px; }
.upcard { position: relative; text-align: left; border: 1px solid var(--line); border-radius: 6px; padding: 54px 10px 9px; min-height: 104px; overflow: hidden; background: var(--panel2); display: flex; flex-direction: column; gap: 3px; }
.upcard::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 48px; background: var(--art); }
.upcard::after { content: ''; position: absolute; left: 0; right: 0; top: 34px; height: 14px; background: linear-gradient(transparent, var(--panel2)); }
.upcard b { position: relative; font-size: 16px; letter-spacing: .04em; z-index: 1; } .upcard small { position: relative; z-index: 1; color: var(--dim); font: 400 11px/1.35 var(--f-mono); }
.upcard em { position: absolute; z-index: 2; right: 7px; top: 7px; font: 700 10px var(--f-disp); letter-spacing: .12em; text-transform: uppercase; background: var(--amber); color: var(--amber-ink); padding: 2px 6px; border-radius: 2px; font-style: normal; }
.upcard.on { border-color: var(--amber); box-shadow: 0 0 0 1px var(--amber) inset; } .upcard.cur::after { background: linear-gradient(transparent, var(--panel2)); }
.upcard i { position: absolute; z-index: 2; left: 8px; top: 8px; font: 700 10px var(--f-disp); letter-spacing: .1em; text-transform: uppercase; background: rgba(0,0,0,.55); color: #fff; padding: 2px 6px; border-radius: 2px; font-style: normal; }
.upchips { display: flex; flex-wrap: wrap; gap: 6px; } .upchips .lab { width: 100%; font: 500 11px var(--f-mono); color: var(--dim); margin-top: 4px; }
.upchip { border: 1px solid var(--line); background: var(--panel2); border-radius: 999px; padding: 6px 12px; font-size: 14px; }
.upchip.on { background: var(--amber); color: var(--amber-ink); border-color: var(--amber); }
.upfoot { display: flex; gap: 8px; justify-content: flex-end; align-items: center; flex-wrap: wrap; position: sticky; bottom: -18px; margin: 0 -18px -18px; padding: 10px 18px 14px; background: linear-gradient(transparent, var(--panel) 30%); }
.upfoot .sum { margin-right: auto; color: var(--dim); font: 400 12px var(--f-mono); } .upfoot .sum b { color: var(--text); font-weight: 500; }
.upbig { font-size: 17px; letter-spacing: .1em; text-transform: uppercase; padding: 11px 22px; border-radius: 4px; border: 1px solid var(--line); background: var(--panel2); }
.upbig.go { background: var(--amber); color: var(--amber-ink); border-color: var(--amber); }
#upHelp .tabs { display: flex; flex-wrap: wrap; gap: 6px; } #upHelp input { width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 4px; border: 1px solid var(--line); background: var(--ink); color: var(--text); font: 400 14px var(--f-mono); user-select: text; -webkit-user-select: text; }
#upHelp .body { display: flex; flex-direction: column; gap: 10px; font: 400 13px/1.55 var(--f-mono); color: #c9d3db; user-select: text; -webkit-user-select: text; }
#upHelp .body p { margin: 0; } #upHelp .body b { color: var(--amber); font-weight: 600; } #upHelp mark { background: rgba(255,176,46,.35); color: inherit; border-radius: 2px; }
#upHelp .empty { color: var(--dim); }
#upFps { position: absolute; right: 12px; bottom: calc(var(--dockH, 200px) + 12px); z-index: 4; pointer-events: none; font: 500 12px var(--f-mono); color: var(--dim); background: rgba(13,17,21,.7); padding: 3px 7px; border-radius: 3px; }
#upFps.bad { color: var(--danger); } #upFps.meh { color: var(--amber); }
#upVolW { display: flex; align-items: center; gap: 10px; } #upVolW input { flex: 1; } #upVolW b { font: 500 13px var(--f-mono); min-width: 40px; text-align: right; }
@media (max-width: 560px) { .upgrid { grid-template-columns: repeat(2, 1fr); } .upcard { min-height: 92px; padding-top: 48px; } .upcard::before { height: 42px; } .uph h2 { font-size: 20px; } }
`;
document.head.appendChild(css);

// ---------- the Play menu ----------
// what each scene is like, and a little painted strip for its card (CSS only: no images)
const SC = {
  proving: ['Wide test ground with a runway, ramps and things to smash.', 'linear-gradient(#8fb4d6, #cfd8de 60%, #a59f92 61%, #8d877b)'],
  city: ['Towers, roads and a lot of glass. Drive through it, or into it.', 'linear-gradient(#a9c3da, #dfe6ea 55%, #5a6470 56%, #3a4048)'],
  orbit: ['Zero-g among rocks and a space station. No air, no up.', 'radial-gradient(circle at 70% 120%, #3d7cc9 0 40%, transparent 41%), linear-gradient(#02040a, #0b1530)'],
  harbour: ['Calm water, docks and a beach. Good for first boats.', 'linear-gradient(#9cc6e4, #d8e8f0 50%, #2f7fa8 51%, #1e5f86)'],
  stunt: ['Ramps, loops and big air.', 'linear-gradient(#f3c98b, #f7e2bd 55%, #b9a07a 56%, #8e7756)'],
  arena: ['A walled bowl for demolition derby.', 'linear-gradient(#c9c1b3, #ece6da 50%, #8a7f6e 51%, #5d5446)'],
  flat: ['Nothing but flat ground. Test a build without distractions.', 'linear-gradient(#b7cbe0, #e3eaf0 62%, #9aa39a 63%, #7b847b)'],
  world: ['Kilometres of hills, towns, airfields, rivers and roads. Climb 25 km to reach space.', 'linear-gradient(#7fb0e0, #cde3f2 52%, #6f9a5a 53%, #4d7a3f)'],
  moon: ['Low gravity, no air, long jumps.', 'radial-gradient(circle at 80% 30%, #3d7cc9 0 9%, transparent 10%), linear-gradient(#000, #111 55%, #b9b7b0 56%, #8a8880)'],
  mars: ['Thin air, red dust and a third of Earth\'s gravity.', 'linear-gradient(#d9a37a, #e8c3a0 55%, #b5552b 56%, #7e3618)'],
  titan: ['Thick air and low gravity: almost anything can fly. Methane lakes.', 'linear-gradient(#c98d3c, #e2b46a 55%, #6d5126 56%, #4a3618)'],
  leo: ['In orbit above Earth. Burn forward to climb, back to drop.', 'radial-gradient(circle at 50% 160%, #3d7cc9 0 62%, #8ec5ff 63%, transparent 66%), linear-gradient(#000, #050a18)'],
  ocean: ['Open sea, islands and enemy fleets. Bring a ship.', 'linear-gradient(#7fa9cc, #c4d8e6 46%, #1f5f8a 47%, #0d3552)'],
};
const NEW = {ocean: 1};
// vehicles by kind; anything not listed shows under More, so new presets still appear
const KIND = [
  ['Land', ['buggy', 'rammer', 'derby', 'shockrover', 'towtruck', 'turret', 'tank', 'tracktank', 'crane']],
  ['Air', ['plane', 'jet', 'gearjet', 'bomber', 'gunship', 'blimp', 'skydiver']],
  ['Water', ['speedboat', 'hovercraft', 'liferaft', 'trawler', 'speedcat', 'foiler', 'steamer', 'sloop', 'galleon', 'whaler']],
  ['Warships', ['torpedoboat', 'subhunter', 'destroyer', 'battleship', 'fireship', 'spyship', 'ghostship', 'minisub', 'attacksub']],
  ['Space', ['rocket', 'ionship']],
];
// the scene a vehicle suits, offered when the player picks it while somewhere it can't work
const SUITS = {Water: 'harbour', Warships: 'ocean', Space: 'orbit'};
const kindOf = k => { for (const [n, l] of KIND) if (l.includes(k)) return n; return 'More'; };

const hub = document.createElement('div'); hub.className = 'upov'; hub.id = 'upHub'; hub.hidden = true;
hub.innerHTML = `<div class="glass" role="dialog" aria-modal="true" aria-labelledby="upHubT">
  <div class="uph"><div><h2 id="upHubT">Where <span>to?</span></h2><small>Pick a place and something to take, then drive it or build on it.</small></div><button class="upx" id="upHubX" aria-label="Close">✕</button></div>
  <div class="upsec"><h3>Place</h3><div class="upgrid" id="upScenes"></div></div>
  <div class="upsec"><h3>Take</h3><div class="upchips" id="upTake"></div></div>
  <div class="upfoot"><div class="sum" id="upSum"></div><button class="upbig" id="upHelpB">Controls</button><button class="upbig" id="upBuild">Build</button><button class="upbig go" id="upGo">Drive</button></div>
</div>`;
$('app').appendChild(hub);
let pick = {sc: null, pr: null};
function renderHub() {
  const scs = Object.keys(W.SCENES).filter(k => !W.SCENES[k].hidden && k !== 'arena');
  $('upScenes').innerHTML = scs.map(k => {
    const s = W.SCENES[k], d = SC[k] || ['', 'linear-gradient(#556, #223)'], g = s.g;
    const tag = s.space ? 'Zero-g' : g && Math.abs(g - 9.81) > .5 ? (g / 9.81).toFixed(2).replace(/0$/, '') + ' g' : '';
    return `<button class="upcard${k === pick.sc ? ' on' : ''}" data-k="${k}" style="--art:${d[1]}">${NEW[k] ? '<em>New</em>' : ''}${k === app.scene ? '<i>You\'re here</i>' : tag ? `<i>${tag}</i>` : ''}<b>${esc(s.n)}</b><small>${esc(d[0])}</small></button>`;
  }).join('');
  const groups = {}; for (const k in W.PRESETS) (groups[kindOf(k)] = groups[kindOf(k)] || []).push(k);
  let h = `<button class="upchip${pick.pr === null ? ' on' : ''}" data-p="">My build</button>`;
  for (const n of [...KIND.map(x => x[0]), 'More']) if (groups[n]) h += `<div class="lab">${n}</div>` + groups[n].map(k => `<button class="upchip${pick.pr === k ? ' on' : ''}" data-p="${k}">${esc(W.PRESETS[k].n)}</button>`).join('');
  $('upTake').innerHTML = h;
  const sN = W.SCENES[pick.sc] ? W.SCENES[pick.sc].n : '', pN = pick.pr ? W.PRESETS[pick.pr].n : 'your own build';
  $('upSum').innerHTML = `<b>${esc(pN)}</b> in <b>${esc(sN)}</b>`;
}
function openHub() {
  pick = {sc: W.SCENES[app.scene] && !W.SCENES[app.scene].hidden && app.scene !== 'arena' ? app.scene : 'proving', pr: null};
  for (const id of ['sheet', 'net', 'derby', 'garage', 'nbattle']) { const el = $(id); if (el) el.hidden = true; }
  renderHub(); hub.hidden = false; setTimeout(() => { const b = hub.querySelector('.upcard.on'); if (b) b.focus(); }, 0);
}
const closeHub = () => { hub.hidden = true; sv('wreckworks3d.hubSeen', 2); };
hub.addEventListener('click', e => {
  if (e.target === hub) { closeHub(); return; }
  const c = e.target.closest('.upcard'); if (c) { pick.sc = c.dataset.k; renderHub(); return; }
  const p = e.target.closest('.upchip');
  if (p) {
    pick.pr = p.dataset.p || null;
    // a ship in a field won't float: move the place to one that suits it, once
    const want = pick.pr && SUITS[kindOf(pick.pr)], s = W.SCENES[pick.sc];
    if (want && W.SCENES[want] && s && s.water === undefined && !s.naval) pick.sc = want;
    renderHub();
  }
});
function go(mode) {
  const p = pick; closeHub();
  if (p.sc && p.sc !== app.scene) W.goScene(p.sc);
  if (p.pr) { W.setCells(W.PRESETS[p.pr].make()); W.changed(); }
  if (mode === 'build') W.setMode('build');
  else if (app.mode !== 'run' || p.pr) W.startRun();
  if (mode !== 'build' && app.mode !== 'run') W.setMode('run');
  toast((p.pr ? W.PRESETS[p.pr].n : 'Your build') + ' · ' + W.SCENES[app.scene].n);
}
$('upHubX').onclick = closeHub; $('upGo').onclick = () => go('run'); $('upBuild').onclick = () => go('build');
$('upHelpB').onclick = () => { closeHub(); openHelp(); };

// a Play button in the top bar, and the brand opens it too
const tr = document.querySelector('#top .top-r');
const pb = document.createElement('button'); pb.className = 'ic'; pb.id = 'bHub'; pb.title = 'Places and vehicles (M in the builder)'; pb.setAttribute('aria-label', 'Choose a place and a vehicle');
pb.innerHTML = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><path d="M14 14l6 3-6 3z"/></svg>';
tr.insertBefore(pb, tr.firstChild); pb.onclick = () => hub.hidden ? openHub() : closeHub();
const brand = document.querySelector('#top .brand'); if (brand) { brand.style.cursor = 'pointer'; brand.title = 'Places and vehicles'; brand.addEventListener('click', openHub); }

// ---------- Help: the settings sheet's long controls list, as topics with search ----------
const help = document.createElement('div'); help.className = 'upov'; help.id = 'upHelp'; help.hidden = true;
help.innerHTML = `<div class="glass" role="dialog" aria-modal="true" aria-labelledby="upHelpT">
  <div class="uph"><div><h2 id="upHelpT">Help <span>and controls</span></h2><small>F1 opens this from anywhere.</small></div><button class="upx" id="upHelpX" aria-label="Close">✕</button></div>
  <input id="upHelpQ" type="search" placeholder="Search: try 'brake', 'torpedo' or 'weld'" aria-label="Search the help">
  <div class="tabs" id="upHelpTabs"></div><div class="body" id="upHelpBody"></div></div>`;
$('app').appendChild(help);
const topics = [];
(function gather() {
  const ctl = [...document.querySelectorAll('#sheet h3')].find(h => h.textContent.trim() === 'Controls');
  const box = ctl && ctl.parentElement; if (!box) return;
  for (const p of box.querySelectorAll('p.note')) {
    const t = p.textContent, m = t.match(/^([A-Z][A-Za-z\- ]{2,22}):/);
    topics.push({t: m ? m[1] : 'Basics', h: p.innerHTML});
  }
  topics.push({t: 'Menus', h: '<b>M</b> or the grid button opens Places and vehicles. <b>F1</b> opens this help. <b>Tab</b> switches between building and driving. <b>Enter</b> chats when you\'re online. <b>Esc</b> closes any of these panels.'});
  // the sheet keeps a short pointer instead of the wall of text
  box.innerHTML = '<h3>Controls</h3><button class="btn" id="upHelpOpen">Open help and controls (F1)</button>';
  $('upHelpOpen').onclick = () => { $('sheet').hidden = true; openHelp(); };
})();
const order = []; for (const x of topics) if (!order.includes(x.t)) order.push(x.t);
let tab = 'Basics';
function renderHelp() {
  const q = $('upHelpQ').value.trim().toLowerCase();
  $('upHelpTabs').innerHTML = q ? '' : order.map(t => `<button class="upchip${t === tab ? ' on' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('');
  const list = q ? topics.filter(x => (x.t + ' ' + x.h.replace(/<[^>]+>/g, '')).toLowerCase().includes(q)) : topics.filter(x => x.t === tab);
  const mark = h => !q ? h : h.replace(/>([^<]+)</g, (m, s) => '>' + s.replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), x => `<mark>${x}</mark>`) + '<');
  $('upHelpBody').innerHTML = list.length ? list.map(x => `<p>${q ? `<b>${esc(x.t)} ·</b> ` : ''}${mark('>' + x.h + '<').slice(1, -1)}</p>`).join('') : '<p class="empty">Nothing about that. Try a shorter word.</p>';
}
function openHelp() { hub.hidden = true; renderHelp(); help.hidden = false; setTimeout(() => $('upHelpQ').focus(), 0); }
const closeHelp = () => { help.hidden = true; };
$('upHelpQ').addEventListener('input', renderHelp);
$('upHelpTabs').addEventListener('click', e => { const b = e.target.closest('.upchip'); if (b) { tab = b.dataset.t; renderHelp(); } });
$('upHelpX').onclick = closeHelp; help.addEventListener('click', e => { if (e.target === help) closeHelp(); });
const hb = document.createElement('button'); hb.className = 'ic'; hb.id = 'bHelp'; hb.title = 'Help and controls (F1)'; hb.setAttribute('aria-label', 'Help and controls');
hb.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14"/><path d="M12 17.5v.01"/></svg>';
tr.insertBefore(hb, $('bSet')); hb.onclick = () => help.hidden ? openHelp() : closeHelp();
UP.openHub = openHub; UP.openHelp = openHelp;

// keys: while a panel is open the game doesn't see them; M and F1 open them
addEventListener('keydown', e => {
  const open = !hub.hidden ? hub : !help.hidden ? help : null;
  if (open) {
    if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); open === hub ? closeHub() : closeHelp(); return; }
    if (e.code === 'Enter' && open === hub && !(e.target.closest && e.target.closest('button'))) { e.preventDefault(); e.stopImmediatePropagation(); go('run'); return; }
    if (!(e.target.matches && e.target.matches('input'))) e.stopImmediatePropagation();
    return;
  }
  if (e.target.matches && e.target.matches('select,input,textarea')) return;
  if (e.code === 'F1') { e.preventDefault(); e.stopImmediatePropagation(); openHelp(); }
  else if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && app.mode === 'build') { e.preventDefault(); e.stopImmediatePropagation(); openHub(); }
}, true);

// ---------- settings: volume and a frame counter ----------
(function settings() {
  const sb = $('sSound'); if (!sb) return;
  const row = sb.closest('div').parentElement;
  const vw = document.createElement('div');
  vw.innerHTML = `<h3>Volume</h3><div id="upVolW"><input id="upVol" type="range" min="0" max="1.5" step="0.05" aria-label="Volume"><b id="upVolV"></b></div>`;
  row.after(vw);
  const fw = document.createElement('div');
  fw.innerHTML = `<h3>Frame counter</h3><div class="row"><button class="btn" id="upFpsB">Show frames per second</button></div>`;
  vw.after(fw);
  let vol = +ld('wreckworks3d.vol', 1); if (!(vol >= 0 && vol <= 1.5)) vol = 1;
  const S = W.Sound, BASE = .55;
  const apply = () => { $('upVol').value = vol; $('upVolV').textContent = Math.round(vol * 100) + '%'; if (S.master && app.sound) S.master.gain.value = BASE * vol; };
  // Sound makes its master gain on the first tap; set ours once it exists, and again whenever sound is switched back on
  const mute = S.mute.bind(S); S.mute = on => { mute(on); if (on && S.master) setTimeout(() => { S.master.gain.value = BASE * vol; }, 30); };
  const init = S.init.bind(S); S.init = () => { const had = !!S.ctx; init(); if (!had && S.master) S.master.gain.value = BASE * vol; };
  $('upVol').addEventListener('input', e => { vol = +e.target.value; sv('wreckworks3d.vol', vol); apply(); if (vol > 0 && !app.sound) sb.click(); });
  apply();
  // frame counter, measured on our own animation frames so it shows what the screen really gets
  let on = !!ld('wreckworks3d.fps', false), n = 0, t0 = performance.now();
  const el = document.createElement('div'); el.id = 'upFps'; el.hidden = true; $('app').appendChild(el);
  const btn = $('upFpsB'), sync = () => { btn.classList.toggle('on', on); btn.textContent = on ? 'Frames per second: on' : 'Frames per second: off'; el.hidden = !on; };
  btn.onclick = () => { on = !on; sv('wreckworks3d.fps', on); sync(); };
  const tick = t => { n++; if (t - t0 > 500) { const f = n * 1000 / (t - t0); n = 0; t0 = t; if (on) { el.textContent = Math.round(f) + ' fps'; el.className = f < 25 ? 'bad' : f < 45 ? 'meh' : ''; } } requestAnimationFrame(tick); };
  requestAnimationFrame(tick); sync();
})();

// ---------- first time: the Play menu opens by itself once (and once more for players from before it existed) ----------
if (+ld('wreckworks3d.hubSeen', 0) < 2 && !navigator.webdriver && !/[?&]nohub\b/.test(location.search)) setTimeout(openHub, 900);
