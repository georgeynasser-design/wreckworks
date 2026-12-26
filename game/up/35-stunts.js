// Upgrades: stunt scores. Drifts, jumps, flips, loops and rolls are noticed and scored, strung together into combos, and the
// best combo on each map is kept. A stunt only counts if you come out of it in one piece.
const W = window.__ww, app = W.app, X = UP.now, $ = id => document.getElementById(id), TAU = Math.PI * 2;
const css = document.createElement('style');
css.textContent = `#upStunt { position: absolute; left: 50%; top: 22%; transform: translateX(-50%); z-index: 4; pointer-events: none; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 2px; transition: opacity .3s; text-shadow: 0 2px 8px rgba(0,0,0,.75); }
#upStunt.off { opacity: 0; } #upStunt b { font: 700 30px var(--f-disp); letter-spacing: .06em; color: var(--amber); } #upStunt span { font: 600 17px var(--f-disp); letter-spacing: .05em; color: #fff; } #upStunt small { font: 500 12px var(--f-mono); color: #d8e1e8; } #upStunt.lost b { color: var(--danger); text-decoration: line-through; }`;
document.head.appendChild(css);
const el = document.createElement('div'); el.id = 'upStunt'; el.className = 'off'; el.innerHTML = '<b></b><span></span><small></small>'; $('app').appendChild(el); const [E1, E2, E3] = el.children;
let on = UP.ld('wreckworks3d.stunts', true) !== false; UP.toggle('Stunt scores', 'upStuntB', () => on, v => { on = v; UP.sv('wreckworks3d.stunts', v); if (!v) el.classList.add('off'); });
const best = UP.ld('wreckworks3d.stuntBest', {}) || {};
let c = null, sim = null, dr = 0, drT = 0, off = null, rot = [0, 0, 0], live = '', hide = 0;
const pts = n => Math.round(n).toLocaleString('en-AU');
const total = () => { if (!c) return 0; let s = 0; for (const x of c.list) s += x.p; return s * Math.min(8, c.list.length); };
function add(n, p) { if (!c) c = {list: [], t: 0}; const same = c.list.find(x => x.n === n); c.list.push({n, p: same ? p * .6 : p}); c.t = 2.6; draw(); }
function draw() {
  const L = c ? c.list : []; if (!L.length && !live) return; el.classList.remove('off', 'lost');
  E1.textContent = pts(total() + 0) + (L.length > 1 ? '  ×' + Math.min(8, L.length) : ''); E1.hidden = !L.length;
  E2.textContent = live || L.slice(-3).map(x => x.n).join(' + '); E3.textContent = best[PHYS.key(app.scene)] ? 'Best here ' + pts(best[PHYS.key(app.scene)]) : ''; hide = 1.4;
}
function bank() {
  const t = total(); if (!c) return; const L = c.list; c = null; if (!L.length) return;
  const nb = t > (best[PHYS.key(app.scene)] || 0); if (nb) { best[PHYS.key(app.scene)] = Math.round(t); UP.sv('wreckworks3d.stuntBest', best); }
  E1.hidden = false; E1.textContent = '+' + pts(t); E2.textContent = L.slice(-4).map(x => x.n).join(' + '); E3.textContent = nb ? 'New best here' : ''; hide = 2; if (W.Sound.beep) { W.Sound.beep(660, .08); setTimeout(() => W.Sound.beep(nb ? 990 : 880, .14), 90); }
}
function lose() { if (!c || !c.list.length) { c = null; return; } c = null; el.classList.add('lost'); E2.textContent = 'Wrecked it'; hide = 1.6; }
Naval.on('after', (s, dt) => {
  if (s !== app.sim) return;
  if (s !== sim) { sim = s; c = null; dr = 0; off = null; rot = [0, 0, 0]; live = ''; el.classList.add('off'); }
  if (!on || app.mode !== 'run' || UP.foot() || UP.replay() || !s.frame || !s.vel || X.t < 1.5) return;
  const f = s.frame, v = s.vel, sp = Math.hypot(v[0], v[2]), dead0 = X.dead || 0, om = s.omega || [0, 0, 0];
  live = '';
  // drifting: going one way, pointing another, wheels down
  if (X.wheels >= 3 && !X.air && sp > 7 && f[4] > .7 && s.ground) {
    const fl = Math.hypot(f[0], f[2]) || 1, a = Math.acos(Math.max(-1, Math.min(1, (f[0] * v[0] + f[2] * v[2]) / fl / sp))) * 180 / Math.PI;
    if (a > 14 && a < 130) { dr += a * sp * dt * .32; drT = .45; } else drT -= dt;
  } else drT -= dt * 2;
  if (dr > 40) live = 'Drift ' + pts(dr);
  if (drT <= 0 && dr > 0) { if (dr > 60) add(dr > 1500 ? 'Monster drift' : dr > 600 ? 'Long drift' : 'Drift', dr); dr = 0; live = ''; }
  // in the air: turns add up; a car's jump is scored when it lands on its wheels, a plane's figures as it completes them
  if (X.air) {
    if (!off) { off = {x: s.com[0], z: s.com[2], y: s.com[1], top: s.com[1], n: X.alive}; rot = [0, 0, 0]; }
    off.top = Math.max(off.top, s.com[1]); for (let k = 0; k < 3; k++) rot[k] += om[k] * dt;
    if (X.flyer && X.airT > 3) {
      if (Math.abs(rot[0]) > TAU * .97) { add('Barrel roll', 250); rot[0] = 0; } if (Math.abs(rot[2]) > TAU * .97) { add('Loop', 600); rot[2] = 0; }
      if (Math.abs(om[0]) < .25) rot[0] *= Math.exp(-dt * 1.2); if (Math.abs(om[2]) < .12) rot[2] *= Math.exp(-dt * .8);
      if (X.gap < 8 && X.gap > 1 && sp > 55 && s.ground) { off.lp = (off.lp || 0) + dt; live = 'Low pass ' + off.lp.toFixed(1) + ' s'; } else if (off.lp > 1.2) { add('Low pass', off.lp * 120); off.lp = 0; } else off.lp = 0;
    } else if (X.airT > .7 && X.wheels) live = 'Air ' + X.airT.toFixed(1) + ' s';
    if (X.airT > .3) off.t = X.airT;
  } else if (off && X.gndT > .3) {
    const d = Math.hypot(s.com[0] - off.x, s.com[2] - off.z), ok = f[4] > .4, o = off; off = null; live = '';
    if (!X.flyer && X.wheels && o.t > .7) {
      if (!ok) lose(); else {
        const fl = Math.round(Math.abs(rot[2]) / TAU), rl = Math.round(Math.abs(rot[0]) / TAU), sn = Math.floor(Math.abs(rot[1]) / Math.PI + .15);
        if (fl) add((fl > 1 ? fl + ' × ' : '') + (rot[2] > 0 ? 'Backflip' : 'Front flip'), 800 * fl * fl); if (rl) add((rl > 1 ? rl + ' × ' : '') + 'Barrel roll', 700 * rl * rl); if (sn) add('Spin ' + sn * 180, 200 * sn);
        add(o.t > 3 ? 'Huge air' : o.t > 1.6 ? 'Big air' : 'Jump', o.t * 100 + d * 4);
      }
    }
  }
  if (live) draw();
  if (c && !live) { if ((c.t -= dt) <= 0) bank(); }
  if (!c && !live && (hide -= dt) <= 0) el.classList.add('off');
});
UP.stunt = () => ({c, dr, best});
