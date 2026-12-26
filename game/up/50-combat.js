// Upgrades: fights you can read. Red marks round the middle of the screen point at whatever just hit you (shots as well as
// blasts), your own hits tick and kills ring, the edges darken when you're nearly wrecked, and shaking can be turned off.
const W = window.__ww, app = W.app, X = UP.now, $ = id => document.getElementById(id);
app.shakeK = UP.ld('wreckworks3d.shake', true) === false ? 0 : 1;
UP.toggle('Camera shake', 'upShakeB', () => app.shakeK > 0, v => { app.shakeK = v ? 1 : 0; UP.sv('wreckworks3d.shake', v); });
const css = document.createElement('style');
css.textContent = `#upDmg { position: absolute; left: 50%; top: 50%; width: 340px; height: 340px; transform: translate(-50%, -50%); pointer-events: none; z-index: 2; }
#upLow { position: absolute; inset: 0; pointer-events: none; z-index: 1; opacity: 0; transition: opacity .5s; background: radial-gradient(ellipse at center, transparent 52%, rgba(190,20,10,.5)); }`;
document.head.appendChild(css);
const low = document.createElement('div'); low.id = 'upLow'; $('app').appendChild(low);
const cv = document.createElement('canvas'); cv.id = 'upDmg'; cv.width = cv.height = 680; cv.hidden = true; $('app').appendChild(cv);
const g = cv.getContext('2d'), marks = []; let cam = null, simRef = null;
// one mark per direction: a burst from the same place brightens it instead of piling up
function mark(x, z, k) { const c = app.sim.com, a = Math.atan2(z - c[2], x - c[0]); for (const m of marks) { if (Math.abs(Math.atan2(Math.sin(m.a - a), Math.cos(m.a - a))) < .35) { m.x = x; m.z = z; m.a = a; m.k = Math.min(1, m.k + k * .5); m.life = 1.5; return; } } marks.push({x, z, a, k: Math.min(1, k), life: 1.5}); if (marks.length > 8) marks.shift(); }
UP.marks = marks;
Naval.on('explode', (s, x, y, z, R) => { if (s !== app.sim || app.mode !== 'run' || !s.com) return; const d = Math.hypot(x - s.com[0], y - s.com[1], z - s.com[2]); if (d < Math.max(9, R * 4) && d > 1) mark(x, z, .3 + R / d); });
// shots: the hit block's damage carries who fired; point at them, or at the side it struck if nobody's known
const hurt0 = Sim.prototype.hurt; let hurtT = 0;
Sim.prototype.hurt = function (b, amt, src) {
  const r = hurt0.call(this, b, amt, src);
  if (this === app.sim && src && (src.sid !== undefined && src.sid >= 0 ? src.sid !== this.player : src.by && src.by !== this.me) && amt > .02 && this.time - hurtT > .08) {
    const B = this.blocks[b]; if (B && B.sid === this.player) { hurtT = this.time; const n = B.n[0]; let x = this.px[n], z = this.pz[n]; const S = src.sid !== undefined ? this.structs[src.sid] : null, p = S && this.targetPos ? this.targetPos(src.sid) : null; if (p) { x = p[0]; z = p[2]; } mark(x, z, .25 + Math.min(.5, amt * .3)); }
  }
  return r;
};
Naval.on('camera', c => { cam = c; });
const dir = new THREE.Vector3(); let shownLow = 0;
Naval.on('view', (view, s, dt) => {
  if (s !== simRef) { simRef = s; marks.length = 0; }
  const run = app.mode === 'run' && s && !UP.replay();
  const h = run && !UP.foot() && X.n0 > 6 ? X.alive / X.n0 : 1, L = h < .45 && X.t > 2 ? Math.min(1, (.45 - h) * 4 + .3) : 0; if (Math.abs(L - shownLow) > .04) { shownLow = L; low.style.opacity = L; }
  if (!run || !cam || !marks.length) { if (!cv.hidden) cv.hidden = true; return; }
  cv.hidden = false; g.clearRect(0, 0, 680, 680); cam.getWorldDirection(dir); const ch = Math.atan2(dir.z, dir.x), c = s.com; g.lineCap = 'round';
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i]; if ((m.life -= dt) <= 0) { marks.splice(i, 1); continue; }
    const a = Math.atan2(m.z - c[2], m.x - c[0]) - ch - Math.PI / 2, al = Math.min(1, m.life / .7) * (.4 + m.k * .6), w = .16 + m.k * .16;
    g.strokeStyle = `rgba(255,50,30,${al * .22})`; g.lineWidth = 34; g.beginPath(); g.arc(340, 340, 300, a - w, a + w); g.stroke(); g.strokeStyle = `rgba(255,86,60,${al})`; g.lineWidth = 9; g.beginPath(); g.arc(340, 340, 300, a - w, a + w); g.stroke();
    g.save(); g.translate(340 + Math.cos(a) * 322, 340 + Math.sin(a) * 322); g.rotate(a); g.fillStyle = `rgba(255,86,60,${al})`; g.beginPath(); g.moveTo(12, 0); g.lineTo(-6, -11); g.lineTo(-6, 11); g.fill(); g.restore();
  }
});
