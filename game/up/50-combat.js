// Upgrades: blasts you can feel. Nearby explosions shake the camera (a few small turns of the view, never a move, so it
// can't knock the chase camera off), and a red marker round the middle of the screen shows which way a close one came from.
const W = window.__ww, app = W.app, $ = id => document.getElementById(id);
let shake = UP.ld('wreckworks3d.shake', true) !== false, trauma = 0, t = 0;
(function () {
  const fb = $('upFhudB') || $('upFpsB'); const host = fb ? fb.closest('div').parentElement : null; if (!host) return;
  const d = document.createElement('div'); d.innerHTML = '<h3>Camera shake</h3><div class="row"><button class="btn" id="upShakeB"></button></div>';
  host.after(d); const b = $('upShakeB');
  const sync = () => { b.classList.toggle('on', shake); b.textContent = shake ? 'Shake from blasts: on' : 'Shake from blasts: off'; };
  b.onclick = () => { shake = !shake; UP.sv('wreckworks3d.shake', shake); sync(); }; sync();
})();
const css = document.createElement('style');
css.textContent = '#upDmg { position: absolute; left: 50%; top: 50%; width: 300px; height: 300px; transform: translate(-50%, -50%); pointer-events: none; z-index: 2; }';
document.head.appendChild(css);
const cv = document.createElement('canvas'); cv.id = 'upDmg'; cv.width = cv.height = 520; $('app').appendChild(cv);
const g = cv.getContext('2d'); const marks = [];   // {a: world bearing (rad), k: strength 0..1, life}
let cam = null;
Naval.on('explode', (sim, x, y, z, R, S) => {
  if (sim !== app.sim || app.mode !== 'run') return;
  const c = sim.com; if (!c) return;
  const d = Math.hypot(x - c[0], y - c[1], z - c[2]);
  const reach = Math.max(18, R * 12);
  if (d < reach) trauma = Math.min(1, trauma + Math.min(.85, (R * 1.6 + 1) / Math.max(2, d)) * (1 - d / reach) * 1.2);
  if (d < Math.max(10, R * 5) && d > .5) marks.push({x, z, k: Math.min(1, (R * 2) / d + .25), life: 1.6});
  while (marks.length > 8) marks.shift();
});
Naval.on('camera', (camera, sim, a, dt) => {
  cam = camera; t += dt;
  if (shake && trauma > .002) {
    // smooth noise from a few sines; the amount goes with trauma squared, so small bumps stay small
    const k = trauma * trauma, n = (f, p) => Math.sin(t * f + p) * .6 + Math.sin(t * f * 2.13 + p * 1.7) * .4;
    camera.rotateX(n(31, 0) * .045 * k); camera.rotateY(n(27, 2) * .045 * k); camera.rotateZ(n(23, 4) * .06 * k);
  }
  trauma = Math.max(0, trauma - dt * 1.25);
});
Naval.on('view', (view, sim, dt) => {
  const live = marks.length && app.mode === 'run' && cam;
  if (!live) { if (cv.style.display !== 'none') { g.clearRect(0, 0, 520, 520); cv.style.display = 'none'; } return; }
  cv.style.display = '';
  g.clearRect(0, 0, 520, 520);
  const dir = new THREE.Vector3(); cam.getWorldDirection(dir); const ch = Math.atan2(dir.z, dir.x);
  const c = sim.com;
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i]; m.life -= dt; if (m.life <= 0) { marks.splice(i, 1); continue; }
    // bearing of the blast from you, relative to where the camera looks; 0 = ahead, drawn at the top
    const b = Math.atan2(m.z - c[2], m.x - c[0]) - ch, al = Math.min(1, m.life / .6) * (.35 + m.k * .65);
    const a0 = b - Math.PI / 2;
    g.lineCap = 'round';
    for (const [wid, col] of [[22, `rgba(255,60,40,${al * .25})`], [9, `rgba(255,80,55,${al})`]]) {
      g.strokeStyle = col; g.lineWidth = wid; g.beginPath(); g.arc(260, 260, 215, a0 - .32 - m.k * .2, a0 + .32 + m.k * .2); g.stroke();
    }
  }
});
