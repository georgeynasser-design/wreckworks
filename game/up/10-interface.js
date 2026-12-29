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
.upsplit { overflow: hidden !important; height: min(760px, 100%); }
.upscroll { flex: 1; min-height: 0; overflow: auto; margin: 0 -6px; padding: 2px 6px 8px; touch-action: pan-y; overscroll-behavior: contain; } .upscroll h3 { margin: 14px 0 8px; font-size: 13px; letter-spacing: .14em; text-transform: uppercase; color: var(--dim); }
.uptabs { display: flex; gap: 2px; border-bottom: 1px solid var(--line); overflow-x: auto; scrollbar-width: none; flex: none; } .uptabs button { flex: none; border: 0; border-bottom: 3px solid transparent; background: none; color: var(--dim); padding: 8px 12px; font-size: 15px; font-weight: 700; letter-spacing: .06em; } .uptabs button.on { color: var(--amber); border-bottom-color: var(--amber); }
.upveh { display: grid; grid-template-columns: repeat(auto-fill, minmax(124px, 1fr)); gap: 8px; } .upv { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel2); min-width: 0; } .upv img { width: 100%; max-width: 132px; aspect-ratio: 4 / 3; object-fit: contain; border-radius: 4px; background: radial-gradient(circle at 50% 40%, #2a3641, #10151a); } .upv b { font-size: 14px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .upv small { color: var(--dim); font: 400 11px var(--f-mono); } .upv.on { border-color: var(--amber); box-shadow: 0 0 0 1px var(--amber) inset; }
.upgrid.wide { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); } .upnone { font: 400 13px/1.5 var(--f-mono); color: var(--dim); } .upnone b { color: var(--text); }
#upHelp section h3 { margin: 6px 0 4px; font: 700 15px var(--f-disp); letter-spacing: .08em; text-transform: uppercase; color: var(--text); }
#upMore { position: absolute; right: 8px; top: 48px; z-index: 12; display: grid; gap: 4px; padding: 6px; border-radius: 6px; background: var(--panel); border: 1px solid var(--line); } #upMore button { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border: 0; border-radius: 4px; background: var(--panel2); font-size: 15px; text-align: left; } #upMore svg { width: 18px; height: 18px; stroke: currentColor; fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
#bMore { display: none; }
@media (max-width: 760px) { #bMore { display: grid; } #bPhoto, #bHelp, #bReset { display: none; } }
@media (max-width: 430px) { .brand i { display: none; } #top .ic { width: 30px; } #top { gap: 5px; padding-left: 8px; padding-right: 8px; } .seg button { padding: 7px 9px; } }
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
.upfoot { display: flex; gap: 8px; justify-content: flex-end; align-items: center; flex: none; border-top: 1px solid var(--line); padding-top: 10px; }
.upfoot .sum { flex: 1; min-width: 0; color: var(--dim); font: 400 12px var(--f-mono); } .upfoot .sum b { color: var(--text); font-weight: 500; }
.upbig { font-size: 17px; letter-spacing: .1em; text-transform: uppercase; padding: 11px 22px; border-radius: 4px; border: 1px solid var(--line); background: var(--panel2); }
.upbig.go { background: var(--amber); color: var(--amber-ink); border-color: var(--amber); }
#upHelp .tabs { display: flex; flex-wrap: wrap; gap: 6px; } #upHelp input { width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 4px; border: 1px solid var(--line); background: var(--ink); color: var(--text); font: 400 14px var(--f-mono); user-select: text; -webkit-user-select: text; }
#upHelp .body { display: flex; flex-direction: column; gap: 10px; font: 400 13px/1.55 var(--f-mono); color: #c9d3db; user-select: text; -webkit-user-select: text; }
#upHelp .body p { margin: 0; } #upHelp .body b { color: var(--amber); font-weight: 600; } #upHelp mark { background: rgba(255,176,46,.35); color: inherit; border-radius: 2px; }
#upHelp .empty { color: var(--dim); }
#upFps { position: absolute; right: 12px; bottom: calc(var(--dockH, 200px) + 12px); z-index: 4; pointer-events: none; font: 500 12px var(--f-mono); color: var(--dim); background: rgba(13,17,21,.7); padding: 3px 7px; border-radius: 3px; }
#upFps.bad { color: var(--danger); } #upFps.meh { color: var(--amber); }
#upSwitches { display: flex; flex-wrap: wrap; gap: 6px; }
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
  ['Warships', ['torpedoboat', 'subhunter', 'destroyer', 'battleship', 'fireship', 'spyship', 'ghostship', 'minisub', 'attacksub', 'walksub']],
  ['Space', ['rocket', 'ionship']],
];
// the scene a vehicle suits, offered when the player picks it while somewhere it can't work
const SUITS = {Water: 'harbour', Warships: 'ocean', Space: 'orbit'};
const kindOf = k => { for (const [n, l] of KIND) if (l.includes(k)) return n; return 'More'; };

const hub = document.createElement('div'); hub.className = 'upov'; hub.id = 'upHub'; hub.hidden = true;
hub.innerHTML = `<div class="glass upsplit" role="dialog" aria-modal="true" aria-labelledby="upHubT">
  <div class="uph"><h2 id="upHubT">Where <span>to?</span></h2><button class="upx" id="upHubX" aria-label="Close">✕</button></div>
  <div class="uptabs" role="tablist" id="upTabs"></div>
  <div class="upscroll" id="upPane"></div>
  <div class="upfoot"><div class="sum" id="upSum"></div><button class="upbig" id="upBuild">Build</button><button class="upbig go" id="upGo">Drive</button></div>
</div>`;
$('app').appendChild(hub);
// things to do: each picks a place that suits it and opens the right panel (or starts the race) on arrival
const DO = {
  race: {n: 'Race', d: 'Run the gates against the clock. Your best time is kept for each place.', art: 'linear-gradient(135deg, #e8463a 0 12%, #fff 12% 24%, #e8463a 24% 36%, #fff 36% 48%, #30353c 48%)', btn: 'rRace', go: 'Race'},
  derby: {n: 'Demolition derby', d: 'Last car moving wins. Alone against driven cars, or with friends.', art: 'radial-gradient(circle at 50% 130%, #ffb02e 0 35%, transparent 36%), linear-gradient(#5d5446, #8a7f6e)', sc: 'arena', pr: 'derby', btn: 'rDerby', go: 'To the arena'},
  battle: {n: 'Sea battle', d: 'Fleet battles, convoys, raids and submarine hunts.', art: 'linear-gradient(#c96a3a, #e8b070 46%, #1f4f7a 47%, #0d3552)', sc: 'ocean', pr: 'destroyer', btn: 'rNaval', go: 'To sea'},
};
let pick = {sc: null, pr: null, sv: null, act: null}, tabH = 'place';
const thumb = (key, make) => { try { return W.buildThumb(key, make()); } catch (e) { return ''; } };
const scOK = k => W.SCENES[k] && !W.SCENES[k].hidden && k !== 'arena';
function renderHub(keep) {
  const pane = $('upPane'), top = keep ? pane.scrollTop : 0, saves = W.garage();
  $('upTabs').innerHTML = [['place', 'Places'], ['take', 'Vehicles'], ['mine', 'My builds'], ['do', 'Things to do']].map(([k, n]) => `<button role="tab" aria-selected="${k === tabH}" class="${k === tabH ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('');
  let h = '';
  if (tabH === 'place') h = '<div class="upgrid">' + Object.keys(W.SCENES).filter(scOK).map(k => {
    const s = W.SCENES[k], d = SC[k] || ['', 'linear-gradient(#556, #223)'], g = s.g;
    const tag = s.space ? 'Zero-g' : g && Math.abs(g - 9.81) > .5 ? 'Gravity ' + Math.round(g / 9.81 * 100) + '%' : '';
    return `<button class="upcard${k === pick.sc ? ' on' : ''}" data-k="${k}" style="--art:${d[1]}">${NEW[k] ? '<em>New</em>' : ''}${k === app.scene ? '<i>You\'re here</i>' : tag ? `<i>${tag}</i>` : ''}<b>${esc(s.n)}</b><small>${esc(d[0])}</small></button>`;
  }).join('') + '</div>';
  else if (tabH === 'take') {
    const groups = {}; for (const k in W.PRESETS) (groups[kindOf(k)] = groups[kindOf(k)] || []).push(k);
    h = `<div class="upveh"><button class="upv${!pick.pr && !pick.sv ? ' on' : ''}" data-p=""><img alt="" src="${thumb('cur' + app.cells.size + ':' + (app.hist || []).length, () => W.cellsArr())}"><b>What I have now</b></button></div>`;
    for (const n of [...KIND.map(x => x[0]), 'More']) if (groups[n]) h += `<h3>${n}</h3><div class="upveh">` + groups[n].map(k => `<button class="upv${pick.pr === k ? ' on' : ''}" data-p="${k}"><img alt="" loading="lazy" src="${thumb('p:' + k, () => W.PRESETS[k].make())}"><b>${esc(W.PRESETS[k].n)}</b></button>`).join('') + '</div>';
  } else if (tabH === 'mine') h = saves.length ? '<div class="upveh">' + saves.map((g, i) => { const r = W.decode(g.code); return `<button class="upv${pick.sv === i ? ' on' : ''}" data-s="${i}"><img alt="" src="${r && r.cells ? thumb(g.code, () => r.cells) : ''}"><b>${esc(g.name)}</b><small>${r && r.cells ? r.cells.length + ' blocks' : ''}</small></button>`; }).join('') + '</div>'
    : '<p class="upnone">No saved builds yet. In the builder, open <b>Garage</b>, name your build and press Save, and it shows up here.</p>';
  else h = '<div class="upgrid wide">' + Object.keys(DO).filter(k => $(DO[k].btn)).map(k => `<button class="upcard${pick.act === k ? ' on' : ''}" data-do="${k}" style="--art:${DO[k].art}"><b>${DO[k].n}</b><small>${DO[k].d}</small></button>`).join('') + '</div>';
  pane.innerHTML = h; pane.scrollTop = top;
  const A = pick.act && DO[pick.act], sN = W.SCENES[A && A.sc || pick.sc], pN = pick.sv !== null && saves[pick.sv] ? saves[pick.sv].name : pick.pr ? W.PRESETS[pick.pr].n : 'your current build';
  $('upSum').innerHTML = `${A ? `<b>${esc(A.n)}</b>: ` : ''}<b>${esc(pN)}</b> in <b>${esc(sN ? sN.n : '')}</b>`;
  $('upGo').textContent = A ? A.go : 'Go';
}
function openHub(t) {
  pick = {sc: scOK(app.scene) ? app.scene : 'proving', pr: null, sv: null, act: null}; tabH = typeof t === 'string' ? t : 'place';
  for (const id of ['sheet', 'net', 'derby', 'garage', 'nbattle']) { const el = $(id); if (el) el.hidden = true; }
  $('bSet').classList.remove('on'); renderHub(); hub.hidden = false; setTimeout(() => { const b = hub.querySelector('.upcard.on') || $('upGo'); if (b) b.focus({preventScroll: true}); }, 0);
}
const closeHub = () => { hub.hidden = true; sv('wreckworks3d.hubSeen', 2); };
// a ship in a field won't float and a rocket ship needs room: when the place can't work for the vehicle, move to one that does
function suit(k) {
  const want = SUITS[kindOf(k)], s = W.SCENES[pick.sc]; if (!want || !W.SCENES[want] || !s) return;
  const wet = s.water !== undefined || s.naval || s.world, dry = kindOf(k) === 'Space' ? s.space || s.planet || s.world : wet; if (!dry) pick.sc = want;
}
hub.addEventListener('click', e => {
  if (e.target === hub) { closeHub(); return; }
  const b = e.target.closest('button'); if (!b) return; const D = b.dataset;
  if (D.tab) { tabH = D.tab; renderHub(); return; }
  if (D.k) { const twice = pick.sc === D.k && e.detail > 1; pick.sc = D.k; pick.act = null; if (twice) go('run'); else renderHub(true); }
  else if (D.p !== undefined) { pick.pr = D.p || null; pick.sv = null; if (pick.pr) suit(pick.pr); if (e.detail > 1) go('run'); else renderHub(true); }
  else if (D.s !== undefined) { pick.sv = +D.s; pick.pr = null; if (e.detail > 1) go('run'); else renderHub(true); }
  else if (D.do) { pick.act = pick.act === D.do ? null : D.do; if (pick.act && DO[D.do].pr && !pick.pr && pick.sv === null) pick.pr = DO[D.do].pr; renderHub(true); }
});
function go(mode) {
  const p = pick, A = mode === 'run' && p.act ? DO[p.act] : null, sc = A && A.sc || p.sc; closeHub();
  const sv0 = p.sv !== null ? W.garage()[p.sv] : null;
  // the build first, then one world: loading it after the scene would build the place twice
  let name = 'Your build';
  if (sv0) { if (!W.takeSave(sv0)) return; name = sv0.name; } else if (p.pr) { W.takePreset(p.pr, true); name = W.PRESETS[p.pr].n; }
  if (mode === 'build') { if (sc !== app.scene) W.goScene(sc); W.setMode('build'); toast(name + ' in the builder'); return; }
  if (sc !== app.scene) W.goScene(sc); else if (app.mode !== 'run') W.setMode('run'); else W.startRun();
  if (A) { const b = $(A.btn); setTimeout(() => { if (b && !b.classList.contains('on')) b.click(); }, 60); }
  toast(name + ' · ' + W.SCENES[app.scene].n);
}
$('upHubX').onclick = closeHub; $('upGo').onclick = () => go('run'); $('upBuild').onclick = () => go('build');

// a Play button in the top bar, and the brand opens it too
const tr = document.querySelector('#top .top-r');
const pb = document.createElement('button'); pb.className = 'ic'; pb.id = 'bHub'; pb.title = 'Places and vehicles'; pb.setAttribute('aria-label', 'Choose a place and a vehicle');
pb.innerHTML = '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><path d="M14 14l6 3-6 3z"/></svg>';
tr.insertBefore(pb, tr.firstChild); pb.onclick = () => hub.hidden ? openHub() : closeHub();
const brand = document.querySelector('#top .brand'); if (brand) { brand.style.cursor = 'pointer'; brand.title = 'Places and vehicles'; brand.addEventListener('click', openHub); }

// phones have no room for every button: the less-used ones fold into one, so Settings always stays on screen
const mb = document.createElement('button'); mb.className = 'ic'; mb.id = 'bMore'; mb.title = 'More'; mb.setAttribute('aria-label', 'More buttons');
mb.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="4"/></svg>'; tr.insertBefore(mb, $('bSet'));
const mm = document.createElement('div'); mm.id = 'upMore'; mm.hidden = true; $('app').appendChild(mm);
mb.onclick = e => {
  e.stopPropagation(); if (!mm.hidden) { mm.hidden = true; return; } mm.innerHTML = '';
  for (const [id, n] of [['bReset', 'Reset'], ['bPhoto', 'Photo mode'], ['bHelp', 'Help']]) { const o = $(id); if (!o) continue; const b = document.createElement('button'); b.innerHTML = o.innerHTML + '<span>' + n + '</span>'; b.onclick = () => { mm.hidden = true; o.click(); }; mm.appendChild(b); }
  mm.hidden = false;
};
addEventListener('pointerdown', e => { if (!mm.hidden && !mm.contains(e.target) && !mb.contains(e.target)) mm.hidden = true; }, true);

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
    const t = p.textContent, m = t.match(/^\s*([A-Z][A-Za-z\- ]{2,22}?)(?: \([^)]*\))?:/);
    topics.push({t: m ? m[1] : 'Basics', h: p.innerHTML});
  }
  topics.push({t: 'Menus', h: 'The grid button at the top (or the Wreckworks name) opens Places and vehicles. <b>F1</b> opens this help. <b>Tab</b> switches between building and driving. In the builder, <b>Shift+click</b> fills the box between your last part and the one you click (Shift and right-click clears it), and <b>Ctrl+Y</b> redoes. <b>Enter</b> chats when you\'re online. <b>Esc</b> closes any of these panels.'});
  // the sheet keeps a short pointer instead of the wall of text
  box.innerHTML = '<h3>Controls</h3><button class="btn" id="upHelpOpen">Open help and controls (F1)</button>';
  $('upHelpOpen').onclick = () => { $('sheet').hidden = true; openHelp(); };
})();
// about 27 notes in seven groups; anything new lands in More
const GROUP = {Start: ['Basics', 'Controller', 'Menus', 'Run tools', 'Minimap'], Build: ['Build', 'Shapes', 'Welding', 'Sharing', 'Moving parts', 'Configure'], Engines: ['Engines', 'Jets', 'Tanks', 'Rotors', 'Tail rotor', 'Wings'], Fight: ['Combat', 'Guns', 'Target map', 'Your own missiles'], Sea: ['Boats', 'Submarines', 'Sea weapons', 'Radar and stealth', 'Sea battles'], Worlds: ['Other worlds', 'Earth orbit', 'On foot', 'The ground gives way']};
const groupOf = t => { for (const k in GROUP) if (GROUP[k].includes(t)) return k; return 'More'; };
let tab = 'Start';
UP.help = (t, h) => topics.push({t, h});   // other upgrades add their own notes
function renderHelp() {
  const q = $('upHelpQ').value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
  const tabs = [...Object.keys(GROUP), 'More'].filter(k => topics.some(x => groupOf(x.t) === k));
  $('upHelpTabs').innerHTML = q ? '' : tabs.map(t => `<button class="upchip${t === tab ? ' on' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('');
  const text = x => (x.t + ' ' + x.h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&')).toLowerCase();
  const list = q ? topics.filter(x => { const t = text(x); return words.every(w => t.includes(w)); }) : topics.filter(x => groupOf(x.t) === tab);
  const rx = q && new RegExp('(' + words.map(w => esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
  const mark = h => rx ? h.replace(/(<[^>]*>)|([^<]+)/g, (m, tg, tx) => tg || tx.replace(rx, '<mark>$1</mark>')) : h;
  // the notes open with their own topic ("Boats: ..."): the heading says it instead
  const strip = x => x.h.replace(new RegExp('^\\s*' + x.t + '( \\([^)]*\\))?:\\s*'), '');
  $('upHelpBody').innerHTML = list.length ? list.map(x => `<section><h3>${esc(x.t)}</h3><p>${mark(strip(x))}</p></section>`).join('') : '<p class="empty">Nothing about that. Try a shorter word.</p>';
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

// keys: while a panel is open the game doesn't see them; F1 opens help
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
  // sounds under water don't go through the master volume: they get the same volume and mute here
  const wet = () => { Naval.wetVol = app.sound ? vol : 0; if (Naval.soundWet && S.ctx) Naval.soundWet.gain.setTargetAtTime(BASE * Naval.wetVol, S.ctx.currentTime, .04); };
  const apply = () => { wet(); $('upVol').value = vol; $('upVolV').textContent = Math.round(vol * 100) + '%'; if (S.master && app.sound) S.master.gain.setTargetAtTime(BASE * vol, S.ctx.currentTime, .03); };
  // Sound makes its master gain on the first tap; set ours once it exists, and again whenever sound is switched back on
  S.mute = on => { S.on = on; wet(); if (on) S.init(); if (S.master) S.master.gain.setTargetAtTime(on ? BASE * vol : 0, S.ctx.currentTime, .05); };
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

// other upgrades add an on/off switch to Settings with this: name, button id, get(), set(v), a note
UP.toggle = (name, id, get, set, note) => {
  let box = $('upSwitches'); if (!box) { const h = $('upFpsB'), at = h && h.closest('.row').parentElement; if (!at) return; box = document.createElement('div'); box.innerHTML = '<h3>Extras</h3><div id="upSwitches"></div>'; at.after(box); box = $('upSwitches'); }
  const b = document.createElement('button'); b.className = 'btn'; b.id = id; if (note) b.title = note; b.setAttribute('role', 'switch'); const sync = () => { const v = !!get(); b.classList.toggle('on', v); b.setAttribute('aria-checked', v); b.textContent = name + (v ? ': on' : ': off'); };
  b.onclick = () => { set(!get()); sync(); }; box.appendChild(b); sync();
};

// ---------- first time: the Play menu opens by itself once (and once more for players from before it existed) ----------
if (+ld('wreckworks3d.hubSeen', 0) < 2 && !navigator.webdriver && !/[?&]nohub\b/.test(location.search)) setTimeout(openHub, 900);
