// Upgrades: a score for every touchdown, for planes, helicopters, rockets and landers on any world. Comes down gently and
// level and it's a butter landing; too fast and it's a crash landing. The best on each world is kept.
const W = window.__ww, app = W.app, $ = id => document.getElementById(id);
const css = document.createElement('style');
css.textContent = `#upLand { position: absolute; left: 50%; top: 150px; transform: translate(-50%, -6px); z-index: 5; pointer-events: none; text-align: center; opacity: 0; transition: opacity .35s, transform .35s; }
#upLand.on { opacity: 1; transform: translate(-50%, 0); }
#upLand b { display: block; font: 700 30px var(--f-disp); letter-spacing: .1em; text-transform: uppercase; text-shadow: 0 2px 8px rgba(0,0,0,.7); }
#upLand small { display: inline-block; margin-top: 4px; font: 500 12px var(--f-mono); color: #dfe7ee; background: rgba(13,17,21,.7); padding: 3px 8px; border-radius: 3px; }`;
document.head.appendChild(css);
const el = document.createElement('div'); el.id = 'upLand'; el.innerHTML = '<b></b><small></small>'; $('app').appendChild(el);
const RATE = [[1.6, 'Butter landing', '#7dffb0', 100], [3.2, 'Smooth landing', '#7dffb0', 80], [5.5, 'Good landing', '#ffd23f', 60], [9, 'Hard landing', '#ffb02e', 35], [1e9, 'Crash landing', '#ff5a43', 0]];
let simRef = null, air = 0, hist = [], hideT = 0, cool = 0;
const best = UP.ld('wreckworks3d.landBest', {}) || {};
Naval.on('after', (sim, dt) => {
  if (sim !== app.sim) return;
  if (sim !== simRef) { simRef = sim; air = 0; hist = []; cool = 2; }
  if (cool > 0) { cool -= dt; return; }
  const onFoot = typeof Chars !== 'undefined' && Chars.on;
  if (app.mode !== 'run' || onFoot || !sim.ground || !sim.terrain || !sim.vel || (typeof Replay !== 'undefined' && Replay.on)) { air = 0; return; }
  const c = sim.com, v = sim.vel, gh = sim.terrain.h(c[0], c[2]), wl = sim.water > -1e9 ? sim.water : -1e9, agl = c[1] - Math.max(gh, wl);
  hist.push([v[1], Math.hypot(v[0], v[2])]); if (hist.length > 30) hist.shift();
  if (agl > 7) { air += dt; return; }
  if (agl >= 2.2) { if (air) air += dt; return; }   // on the way down: keep counting
  // touched down after a real flight (8 s up, more than 7 m above the ground)
  if (air > 8 && agl < 2.2) {
    let vy = 0, vh = 0; for (const [a, b] of hist) { vy = Math.max(vy, -a); vh = Math.max(vh, b); }
    const lvl = sim.frame ? sim.frame[4] : 1;   // up axis' height: 1 is level
    let r = RATE.findIndex(x => vy < x[0]); if (lvl < .7 && r < 3) r = 3; if (lvl < .2) r = 4;
    const [, name, col, pts0] = RATE[r], wet = wl > gh && c[1] - wl < 2.2;
    const pts = Math.max(0, Math.round(pts0 - (vh > 70 ? (vh - 70) * .5 : 0)));
    const key = app.scene, prev = best[key] || 0, isBest = pts > prev && pts > 0;
    if (isBest) { best[key] = pts; UP.sv('wreckworks3d.landBest', best); }
    el.querySelector('b').textContent = (wet ? name.replace('landing', 'splashdown') : name);
    el.querySelector('b').style.color = col;
    el.querySelector('small').textContent = `${vy.toFixed(1)} m/s down · ${Math.round(vh * 3.6)} km/h along · ${pts} points${isBest ? ' · best here!' : prev ? ' · best ' + prev : ''}`;
    el.classList.add('on'); clearTimeout(hideT); hideT = setTimeout(() => el.classList.remove('on'), 4200);
    const S = W.Sound; if (S && S.ctx && S.master && app.sound && r < 3) {
      const t = S.ctx.currentTime; [523, 659, 784].slice(0, 3 - Math.min(2, r)).forEach((f, i) => { const o = S.ctx.createOscillator(), g = S.ctx.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0, t + i * .09); g.gain.linearRampToValueAtTime(.07, t + i * .09 + .01); g.gain.linearRampToValueAtTime(0, t + i * .09 + .25); o.connect(g); g.connect(S.master); o.start(t + i * .09); o.stop(t + i * .09 + .3); });
    }
  }
  air = 0;
});
