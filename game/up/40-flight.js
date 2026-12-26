// Upgrades: a flight HUD for anything with wings, rotors or jets: attitude and pitch ladder, flight path marker, airspeed,
// height above the ground, climb rate, angle of attack, and STALL / PULL UP warnings with a beep.
const W = window.__ww, app = W.app, $ = id => document.getElementById(id);
const css = document.createElement('style');
css.textContent = `#upFhud { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -54%); width: 420px; height: 300px; pointer-events: none; z-index: 2; }
@media (max-width: 560px) { #upFhud { width: 300px; height: 220px; } }`;
document.head.appendChild(css);
const cv = document.createElement('canvas'); cv.id = 'upFhud'; cv.hidden = true; $('app').appendChild(cv);
const g = cv.getContext('2d');
const X = UP.now;
let on = UP.ld('wreckworks3d.fhud', true) !== false, vis = 0, beepT = 0;
UP.toggle('Flight display', 'upFhudB', () => on, v => { on = v; UP.sv('wreckworks3d.fhud', v); });
// ---------- easy flying: the stick sets a bank and a climb instead of turning the controls directly; let go and it levels out ----------
let easy = UP.ld('wreckworks3d.easyfly', false) === true, thI = 0, easyS = null;
const cl = (v, a, b) => v < a ? a : v > b ? b : v;
const rotor = s => s.blocks.some(B => !B.dead && B.sid === s.player && (B.bt.crotor || B.bt.rotor));
let rot = false, rotT = 0, hinted = false;
Naval.on('input', (s, a, dt) => {
  if (s !== easyS) { easyS = s; thI = 0; rotT = 0; }
  if (!hinted && !easy && X.flyer && X.wing >= 4 && X.airT > 3 && X.gap > 8) { hinted = true; if (UP.ld('wreckworks3d.easyfly', null) === null) UP.toast('Hard to fly? Press = for easy flying: let go of the stick and it levels out'); }
  if (!easy || !X.flyer || X.wing < 4 || X.airT < .8 || !s.frame || !s.ground || UP.foot() || s.rho === 0) { thI = 0; return; }
  if ((rotT -= dt) <= 0) { rotT = 2; rot = rotor(s); }
  const I = s.input, f = s.frame, v = s.vel, om = s.omega || [0, 0, 0], sp = Math.hypot(v[0], v[1], v[2]);
  const side = cl(I.roll, -1, 1), fwd = cl(I.stickP === undefined ? I.pitch + a.trim : I.stickP, -1, 1);
  const phi = Math.atan2(-f[7], f[4]), th = Math.asin(cl(f[1], -1, 1));
  let want;
  if (rot) want = -fwd * .3;   // a helicopter tilts the way it should go
  else {
    const climb = -fwd * Math.max(6, sp * .32), low = sp < 16 ? .12 : 0, e = cl((climb - v[1]) / Math.max(sp, 14), -.6, .6);
    thI = cl(thI + e * dt * .9, -.5, .45); want = cl(thI + e * .8, -.6, .5) - low;
  }
  I.roll = cl((side * (rot ? .3 : .85) - phi) * 1.5 - om[0] * .55, -1, 1);
  I.pitch = cl(-((want - th) * 2.4 - om[2] * .9), -1, 1) - (rot ? 0 : a.trim * .5);
  if (!rot && Math.abs(phi) > .12 && !I.yaw) I.yaw = cl(phi * .25, -.3, .3);   // a little rudder into the turn
});
Naval.action({id: 'easyfly', label: 'Easy flying', key: 'Backslash', cap: '\\', when: s => X.flyer && X.wing >= 4 && s.ground && s.rho > 0, on: () => easy, press: () => { easy = !easy; UP.sv('wreckworks3d.easyfly', easy); UP.toast(easy ? 'Easy flying on: the stick sets your bank and climb, let go to level out' : 'Easy flying off: you have the controls'); }});
UP.help('Flying', '<b>Backslash</b> (or the Easy flying button) turns on easy flying: the stick sets how far you bank and how fast you climb, and letting go levels you out. In the flight display the green circle is where you\'re really going: keep it above the horizon line to climb. <b>STALL</b> means push the nose down and add throttle; <b>PULL UP</b> means the ground is a few seconds away. Every landing gets a score, best with a gentle, level touch.');
function beep(f, len) {
  const S = W.Sound; if (!S || !S.ctx || !S.master || !app.sound) return;
  const c = S.ctx, o = c.createOscillator(), gn = c.createGain(), t = c.currentTime;
  o.type = 'square'; o.frequency.value = f; gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(.08, t + .01); gn.gain.setValueAtTime(.08, t + len); gn.gain.linearRampToValueAtTime(0, t + len + .02);
  o.connect(gn); gn.connect(S.master); o.start(t); o.stop(t + len + .05);
}
const MONO = getComputedStyle(document.documentElement).getPropertyValue('--f-mono') || 'monospace', DISP = getComputedStyle(document.documentElement).getPropertyValue('--f-disp') || 'sans-serif';
const AMB = '#ffb02e', GRN = '#7dffb0', RED = '#ff5a43';
Naval.on('view', (view, sim, dt) => {
  const fr = sim && sim.frame, v = sim && sim.vel, sp = v ? Math.hypot(v[0], v[1], v[2]) : 0;
  // flying machines only, in the air or running up for take-off; it stays a moment after touchdown
  const want = on && X.flyer && fr && v && app.mode === 'run' && !UP.foot() && !UP.replay() && (sim.ground ? X.airT > .8 && X.gap > 1.2 || sp > 18 : false);
  vis = want ? 1.2 : vis - dt; const show = vis > 0 && app.mode === 'run' && fr && v && on && !UP.foot() && !UP.replay();
  if (cv.hidden === !!show) cv.hidden = !show; if (!show) return;
  const agl = sim.ground ? Math.max(0, X.gap) : null;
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
  const stall = sim.rho > .05 && !rot && X.airT > 1 && agl > 3 && sp > 6 && vf > 0 && aoa * deg > 15;
  const tti = agl !== null && v[1] < -4 ? agl / -v[1] : 99, pull = tti < 5 && (sp > 30 || v[1] < -14) && agl < 600 && agl > 2 && -v[1] > sp * .12;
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
