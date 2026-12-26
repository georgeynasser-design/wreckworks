// Upgrades: a score for every landing, for anything that flies, on any world: how gently, how level, and whether it all stayed on.
const W = window.__ww, app = W.app, X = UP.now, $ = id => document.getElementById(id);
const css = document.createElement('style');
css.textContent = `#upLand { position: absolute; left: 50%; top: 150px; transform: translate(-50%, -6px); z-index: 5; pointer-events: none; text-align: center; opacity: 0; transition: opacity .35s, transform .35s; } #upLand.on { opacity: 1; transform: translate(-50%, 0); }
#upLand b { display: block; font: 700 32px var(--f-disp); letter-spacing: .08em; text-transform: uppercase; text-shadow: 0 2px 8px rgba(0,0,0,.7); } #upLand small { display: inline-block; margin-top: 4px; font: 500 12px var(--f-mono); color: #dfe7ee; background: rgba(13,17,21,.7); padding: 3px 8px; border-radius: 3px; }`;
document.head.appendChild(css);
const el = document.createElement('div'); el.id = 'upLand'; el.innerHTML = '<b></b><small></small>'; $('app').appendChild(el);
const RATE = [[1.2, 'Butter', '#7dffb0'], [2.6, 'Smooth', '#7dffb0'], [4.5, 'Good', '#ffd23f'], [8, 'Hard', '#ffb02e'], [1e9, 'Crash', '#ff5a43']];
const best = UP.ld('wreckworks3d.landBest', {}) || {}; let simRef = null, top = 0, up = 0, fall = [], hit = null, hideT = 0;
Naval.on('after', (s, dt) => {
  if (s !== app.sim) return; if (s !== simRef) { simRef = s; top = up = 0; fall = []; hit = null; }
  if (app.mode !== 'run' || UP.foot() || UP.replay() || !s.ground || !X.flyer || !s.frame) { up = 0; hit = null; return; }
  const v = s.vel, f = s.frame;
  if (X.air) { up += dt; top = Math.max(top, X.gap); fall.push(-v[1]); if (fall.length > 14) fall.shift(); }
  // the moment it touches after a real flight; judged a second and a half later, so parts that fall off count
  if (!X.air && up > 5 && top > 8 && !hit) hit = {t: 1.5, vy: Math.max(0, ...fall), vh: Math.hypot(v[0], v[2]), n: X.alive, wet: X.wet, lvl: Math.max(f[4], f[1]), side: s.time};
  if (!X.air) { up = 0; top = 0; fall.length = 0; }
  if (!hit || (hit.t -= dt) > 0) return;
  const h = hit; hit = null; let alive = 0; for (const b of s.structs[s.player].blocks) if (!s.blocks[b].dead) alive++;
  const lost = Math.max(0, h.n - alive), lvl = Math.min(h.lvl, Math.max(f[4], f[1]));   // a rocket stands on its tail: nose up is level for it
  let r = RATE.findIndex(x => h.vy < x[0]); if (lost > 0 && r < 3) r = 3; if (lost > h.n * .15 || lvl < .3) r = 4; else if (lvl < .75 && r < 3) r = 3;
  const p = r === 4 ? 0 : Math.max(5, Math.round(100 - h.vy * 11 - (1 - lvl) * 60 - lost * 6)), key = PHYS.key(app.scene), old = best[key] || 0; if (p > old) { best[key] = p; UP.sv('wreckworks3d.landBest', best); }
  el.children[0].textContent = RATE[r][1] + (h.wet ? ' splashdown' : ' landing'); el.children[0].style.color = RATE[r][2];
  el.children[1].textContent = `${h.vy.toFixed(1)} m/s down · ${Math.round(h.vh * 3.6)} km/h${lost ? ' · lost ' + lost + (lost > 1 ? ' parts' : ' part') : ''} · ${p}/100${p > old && p ? ' · best here' : old ? ' · best ' + old : ''}`;
  el.classList.add('on'); clearTimeout(hideT); hideT = setTimeout(() => el.classList.remove('on'), 4500); UP.lastLanding = {r: RATE[r][1], p, vy: h.vy, lost};
  if (r < 3 && W.Sound.beep) [660, 880, 1100].slice(0, 3 - r).forEach((hz, i) => setTimeout(() => W.Sound.beep(hz, .1), i * 95));
});
