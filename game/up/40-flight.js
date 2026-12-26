// Upgrades: a flight HUD for anything with wings, rotors or jets: attitude and pitch ladder, flight path marker, airspeed,
// height above the ground, climb rate, angle of attack, and STALL / PULL UP warnings with a beep.
const W = window.__ww, app = W.app, $ = id => document.getElementById(id);
const css = document.createElement('style');
css.textContent = `#upFhud { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -54%); width: 420px; height: 300px; pointer-events: none; z-index: 2; }
@media (max-width: 560px) { #upFhud { width: 300px; height: 220px; } }`;
document.head.appendChild(css);
const cv = document.createElement('canvas'); cv.id = 'upFhud'; cv.hidden = true; $('app').appendChild(cv);
const g = cv.getContext('2d');
let on = UP.ld('wreckworks3d.fhud', true) !== false, flyer = false, flyT = 0, simRef = null, beepT = 0;
// the setting
(function () {
  const fb = $('upFpsB'); const host = fb ? fb.closest('div').parentElement : null; if (!host) return;
  const d = document.createElement('div'); d.innerHTML = '<h3>Flight HUD</h3><div class="row"><button class="btn" id="upFhudB"></button></div>';
  host.after(d); const b = $('upFhudB');
  const sync = () => { b.classList.toggle('on', on); b.textContent = on ? 'Flight HUD: on' : 'Flight HUD: off'; };
  b.onclick = () => { on = !on; UP.sv('wreckworks3d.fhud', on); sync(); }; sync();
})();
// is the player's build something that flies? (wings, rotors, jets, rockets or balloons) — checked now and then, builds change
function flies(sim) {
  for (const B of sim.blocks) { if (B.dead || B.sid !== sim.player) continue; const bt = B.bt || {}; if (bt.aero || bt.rotor || bt.crotor || bt.tjet || bt.jet || bt.cwing || bt.wing || (bt.eng && bt.T && bt.dir)) return true; }
  return false;
}
function beep(f, len) {
  const S = W.Sound; if (!S || !S.ctx || !S.master || !app.sound) return;
  const c = S.ctx, o = c.createOscillator(), gn = c.createGain(), t = c.currentTime;
  o.type = 'square'; o.frequency.value = f; gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(.08, t + .01); gn.gain.setValueAtTime(.08, t + len); gn.gain.linearRampToValueAtTime(0, t + len + .02);
  o.connect(gn); gn.connect(S.master); o.start(t); o.stop(t + len + .05);
}
const MONO = getComputedStyle(document.documentElement).getPropertyValue('--f-mono') || 'monospace', DISP = getComputedStyle(document.documentElement).getPropertyValue('--f-disp') || 'sans-serif';
const AMB = '#ffb02e', GRN = '#7dffb0', RED = '#ff5a43';
Naval.on('view', (view, sim, dt) => {
  if (sim !== simRef) { simRef = sim; flyT = 0; }
  if (sim && (flyT -= dt) <= 0) { flyT = 2; flyer = flies(sim); }
  const fr = sim && sim.frame, v = sim && sim.vel;
  const onFoot = typeof Chars !== 'undefined' && Chars.on;
  let show = on && flyer && fr && v && app.mode === 'run' && !onFoot && !(sim.rho === 0 && !sim.ground);
  let agl = null;
  if (show && sim.ground && sim.terrain) agl = sim.com[1] - Math.max(sim.terrain.h(sim.com[0], sim.com[2]), sim.water > -1e9 ? sim.water : -1e9);
  const sp = v ? Math.hypot(v[0], v[1], v[2]) : 0;
  if (show && agl !== null && agl < 2.5 && sp < 14) show = false;   // parked or taxiing
  if (cv.hidden === !!show) cv.hidden = !show;
  if (!show) return;
  // sizes
  const r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), Wd = Math.round(r.width * dpr), Ht = Math.round(r.height * dpr);
  if (cv.width !== Wd || cv.height !== Ht) { cv.width = Wd; cv.height = Ht; }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); const w = r.width, h = r.height, cx = w / 2, cy = h / 2;
  g.clearRect(0, 0, w, h);
  // attitude from the build's axes: fwd = fr[0..2], up = fr[3..5], right = fr[6..8]
  const pitch = Math.asin(Math.max(-1, Math.min(1, fr[1]))), roll = Math.atan2(-fr[7], fr[4]);
  const vf = v[0] * fr[0] + v[1] * fr[1] + v[2] * fr[2], vu = v[0] * fr[3] + v[1] * fr[4] + v[2] * fr[5], vr = v[0] * fr[6] + v[1] * fr[7] + v[2] * fr[8];
  const aoa = sp > 3 ? Math.atan2(-vu, Math.max(.1, vf)) : 0, slip = sp > 3 ? Math.atan2(vr, Math.max(.1, vf)) : 0;
  const PPD = h / 70;    // pixels per degree on the ladder
  const deg = 180 / Math.PI;
  g.lineWidth = 1.6; g.font = '600 11px ' + MONO; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 3;
  // pitch ladder, rolled
  g.save(); g.beginPath(); g.rect(cx - 120, cy - h * .42, 240, h * .84); g.clip();
  g.translate(cx, cy); g.rotate(-roll);
  for (let p = -90; p <= 90; p += 10) {
    const y = (pitch * deg - p) * PPD; if (Math.abs(y) > h * .6) continue;
    g.strokeStyle = GRN; g.fillStyle = GRN;
    if (p === 0) { g.beginPath(); g.moveTo(-150, y); g.lineTo(-28, y); g.moveTo(28, y); g.lineTo(150, y); g.stroke(); continue; }
    g.setLineDash(p < 0 ? [6, 5] : []);
    g.beginPath(); g.moveTo(-62, y + (p > 0 ? 6 : -6)); g.lineTo(-62, y); g.lineTo(-26, y); g.moveTo(26, y); g.lineTo(62, y); g.lineTo(62, y + (p > 0 ? 6 : -6)); g.stroke();
    g.setLineDash([]); g.textAlign = 'right'; g.fillText(Math.abs(p), -66, y); g.textAlign = 'left'; g.fillText(Math.abs(p), 66, y);
  }
  g.restore();
  // the aircraft symbol (fixed) and the flight path marker (where you're really going)
  g.strokeStyle = AMB; g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(cx - 34, cy); g.lineTo(cx - 12, cy); g.lineTo(cx - 6, cy + 6); g.moveTo(cx + 34, cy); g.lineTo(cx + 12, cy); g.lineTo(cx + 6, cy + 6); g.stroke();
  g.beginPath(); g.arc(cx, cy, 2, 0, 7); g.stroke();
  if (sp > 6) {
    const fx = cx + Math.max(-100, Math.min(100, slip * deg * PPD)), fy = cy + Math.max(-h * .4, Math.min(h * .4, aoa * deg * PPD));
    g.strokeStyle = GRN; g.lineWidth = 1.8; g.beginPath(); g.arc(fx, fy, 6, 0, 7); g.moveTo(fx - 14, fy); g.lineTo(fx - 6, fy); g.moveTo(fx + 6, fy); g.lineTo(fx + 14, fy); g.moveTo(fx, fy - 6); g.lineTo(fx, fy - 12); g.stroke();
  }
  // bank scale on top
  g.save(); g.translate(cx, cy); g.strokeStyle = GRN; g.lineWidth = 1.4;
  for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const t = a / deg - Math.PI / 2, R = h * .46, L = a % 30 === 0 ? 9 : 5; g.beginPath(); g.moveTo(Math.cos(t) * R, Math.sin(t) * R); g.lineTo(Math.cos(t) * (R - L), Math.sin(t) * (R - L)); g.stroke(); }
  g.rotate(-roll); g.fillStyle = GRN; g.beginPath(); g.moveTo(0, -h * .46 + 10); g.lineTo(-5, -h * .46 + 18); g.lineTo(5, -h * .46 + 18); g.closePath(); g.fill(); g.restore();
  // boxes: airspeed (left), height (right), climb rate under it, angle of attack under speed
  const box = (x, y, txt, sub, col, al) => {
    g.textAlign = al; g.fillStyle = 'rgba(8,12,16,.55)'; g.shadowBlur = 0; const bw = 78; g.fillRect(al === 'left' ? x : x - bw, y - 14, bw, 28);
    g.strokeStyle = col; g.lineWidth = 1.2; g.strokeRect(al === 'left' ? x : x - bw, y - 14, bw, 28); g.shadowBlur = 3;
    g.fillStyle = col; g.font = '600 15px ' + MONO; g.fillText(txt, al === 'left' ? x + 7 : x - 7, y + 1);
    g.font = '500 10px ' + MONO; g.fillStyle = 'rgba(220,235,240,.85)'; g.fillText(sub, al === 'left' ? x + 2 : x - 2, y + 24);
  };
  const stall = (agl === null || agl > 3) && sp > 6 && aoa * deg > 15;
  const tti = agl !== null && v[1] < -4 ? agl / -v[1] : 99, pull = tti < 5 && (sp > 30 || v[1] < -14) && agl < 600;
  box(8, cy, Math.round(sp * 3.6) + '', 'KM/H', stall ? RED : GRN, 'left');
  box(w - 8, cy, agl === null ? '—' : agl >= 10000 ? (agl / 1000).toFixed(1) + 'k' : Math.round(agl) + '', 'M ABOVE GROUND', pull ? RED : GRN, 'right');
  g.textAlign = 'right'; g.fillStyle = v[1] < -15 ? AMB : GRN; g.font = '600 12px ' + MONO;
  g.fillText((v[1] >= 0 ? '▲ ' : '▼ ') + Math.abs(v[1]).toFixed(v[1] > -10 && v[1] < 10 ? 1 : 0) + ' m/s', w - 8, cy + 44);
  g.textAlign = 'left'; g.fillStyle = stall ? RED : aoa * deg > 11 ? AMB : GRN; g.fillText('α ' + (Math.round(aoa * deg) || 0) + '°', 8, cy + 44);
  // warnings
  const warn = pull ? 'PULL UP' : stall ? 'STALL' : null;
  if (warn && (performance.now() / 280 | 0) % 2 === 0) {
    g.textAlign = 'center'; g.font = '700 22px ' + DISP; g.fillStyle = RED; g.fillText(warn, cx, cy + h * .3);
  }
  if (warn && !W.app.paused && (beepT -= dt) <= 0) { beepT = pull ? .32 : .55; beep(pull ? 880 : 620, pull ? .12 : .18); }
  if (!warn) beepT = 0;
});
