// Upgrades: the derby cars have drivers. Each picks someone to ram (each other as well as you), backs off after a hit for a
// run-up, keeps out of the walls and wrestles free when stuck. They push on the ground like any car, so a wrecked or
// upside-down one goes nowhere.
const W = window.__ww, app = W.app, Derby = W.Derby, TEMP = [[1.1, 15, 1.7], [.85, 12, .8], [1, 14, 2.4], [1.2, 13, 1.2], [.95, 16, 1.6]];   // [push, top speed m/s, how much they like going for you]
const D = new Map(); let simRef = null;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
function setup(s, C, i) {
  const L = C.blocks.map(b => s.blocks[b]), gi = L.map(B => B.gi), a = Math.max(...gi), b = Math.min(...gi), nodes = [], wh = s.wheels.filter(w => w.sid === C.sid);
  for (const B of L) for (const n of B.n) nodes.push(n); const uniq = [...new Set(nodes)], rims = []; for (const w of wh) rims.push(w.hubA, w.hubB, ...w.rim);
  return {i, T: TEMP[i % TEMP.length], front: L.filter(B => B.gi === a), back: L.filter(B => B.gi === b), nodes: uniq, rims, wh, mode: 'go', t: 0, stuck: 0, turn: 1, tgt: null, think: 0, p: [0, 0, 0], v: [0, 0, 0], f: [1, 0, 0], up: 1, thr: 0, smoke: 0};
}
function mid(s, L, o) { let x = 0, y = 0, z = 0, n = 0; for (const B of L) { if (B.dead) continue; for (const i of B.n) { x += s.px[i]; y += s.py[i]; z += s.pz[i]; n++; } } if (!n) return false; o[0] = x / n; o[1] = y / n; o[2] = z / n; return true; }
const A = [0, 0, 0], B0 = [0, 0, 0];
Naval.on('frame', (s, dt) => {
  if (s !== app.sim || !(dt > 0)) return; if (s !== simRef) { simRef = s; D.clear(); }
  const cars = app.scene === 'arena' ? Derby.cars() : []; if (!cars.length || Derby.phase() === 'c') return;
  const live = Derby.phase() === 'f';
  for (const C of cars) if (!D.has(C)) D.set(C, setup(s, C, D.size));
  for (const C of cars) {
    const d = D.get(C); let x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0, n = 0;
    for (const i of d.nodes) { if (!(s.nf[i] & NF_ALIVE) || s.ns[i] !== C.sid) continue; x += s.px[i]; y += s.py[i]; z += s.pz[i]; vx += s.vx[i]; vy += s.vy[i]; vz += s.vz[i]; n++; }
    d.n = n; if (!n) continue; d.p = [x / n, y / n, z / n]; d.v = [vx / n, vy / n, vz / n];
    if (mid(s, d.front, A) && mid(s, d.back, B0)) { const l = Math.hypot(A[0] - B0[0], A[1] - B0[1], A[2] - B0[2]) || 1; d.f = [(A[0] - B0[0]) / l, (A[1] - B0[1]) / l, (A[2] - B0[2]) / l]; }
    const ck = C.cock.find(b => !s.blocks[b].dead); if (ck !== undefined) { s.basis(ck); d.up = s.bax[ck * 9 + 4]; } else d.up = -1;
  }
  for (const C of cars) {
    const d = D.get(C); if (!d.n) continue;
    if (C.out) { if ((d.smoke -= dt) < 0) { d.smoke = .12; s.puff(d.p[0], d.p[1] + .8, d.p[2], 'smoke', (Math.random() - .5) * .6, 1.6, (Math.random() - .5) * .6, .7, 2.2); } continue; }
    if (!live) continue; if (!s.awakeS[C.sid]) s.wake(C.sid);
    d.still = Math.hypot(d.v[0], d.v[2]) < 1.2 ? (d.still || 0) + dt : 0; if (d.still > 9) { C.dnf = true; continue; }   // last car moving wins
    const g = s.terrain.h(d.p[0], d.p[2]), turning = d.wh.filter(w => s.nf[w.hubA] & NF_ALIVE && s.ns[w.hubA] === C.sid).length;
    if (d.up < .5 || d.p[1] - g > 2.6 || turning < 2) continue;   // needs wheels, and needs them on the ground
    const hd = Math.atan2(d.f[2], d.f[0]), sp = d.v[0] * Math.cos(hd) + d.v[2] * Math.sin(hd), r = Math.hypot(d.p[0], d.p[2]); d.t -= dt;
    // the two keenest left always come for you, so sitting still is no way to win
    const keen = !Derby.meOut() && s.com && cars.filter(o => !o.out && D.get(o).n && D.get(o).T[2] > d.T[2]).length < 2;
    if ((d.think -= dt) <= 0) {   // who next: near ones first, a taste for you, and not everybody on the same car
      d.think = 1.2 + Math.random(); let bw = -1; d.tgt = null; const opts = cars.filter(o => !keen && o !== C && !o.out && D.get(o).n).map(o => [D.get(o).p, 1, o]); if (!Derby.meOut() && s.com) opts.push([s.com, d.T[2], 'me']);
      for (const [p, k, o] of opts) { const crowd = [...D.values()].filter(q => q !== d && q.who === o).length, w = k / (12 + Math.hypot(p[0] - d.p[0], p[2] - d.p[2])) / (1 + crowd * .8) * (.7 + Math.random() * .6); if (w > bw) { bw = w; d.who = o; d.tgt = o === 'me' ? () => s.com : () => D.get(o).p; } }
    }
    let tx = 0, tz = 0; if (d.tgt) { const p = d.tgt(); tx = p[0]; tz = p[2]; } if (r > 47 && Math.cos(Math.atan2(d.p[2], d.p[0]) - hd) > .2) { tx = tz = 0; }
    const dist = Math.hypot(tx - d.p[0], tz - d.p[2]), err = wrap(Math.atan2(tz - d.p[2], tx - d.p[0]) - hd);
    // pushing does nothing: once it's had its hit, it backs off for another run-up
    if (d.mode === 'go') { d.lean = d.tgt && dist < 6.5 && r < 52 ? (d.lean || 0) + dt : 0; if (d.lean > .9) { d.lean = 0; d.mode = 'back'; d.t = 1.8 + Math.random() * .9; d.turn = Math.random() < .5 ? -.35 : .35; } }
    if (d.mode === 'go') { d.stuck = Math.abs(sp) < 1.6 ? d.stuck + dt : 0; if (d.stuck > .55 && d.was) { d.mode = 'back'; d.t = .9 + Math.random() * .8; d.turn = Math.random() < .5 ? -1 : 1; d.stuck = 0; } else if (dist < 14 && Math.abs(err) > 1.9) { d.mode = 'back'; d.t = 1; d.turn = err > 0 ? -1 : 1; } }
    else if (d.t <= 0) { d.mode = 'go'; d.stuck = -.7; }
    d.was = true; const back = d.mode === 'back', want = back ? -10 : d.T[1] * (Math.abs(err) > 1 ? .5 : 1), acc = Math.max(-9, Math.min(8 * d.T[0], (want - sp) * 3)) * Math.min(1, turning / 3);
    // turns like a car: only while rolling, tighter when slow
    const wr = Math.max(-1.7, Math.min(1.7, back ? d.turn * 1.1 : err * 2.4)) * Math.min(1, Math.abs(sp) / 3.5 + .12), have = yaw(s, d), dw = Math.max(-7 * dt, Math.min(7 * dt, wr - have)), c = Math.cos(hd), q = Math.sin(hd), side = -d.v[0] * q + d.v[2] * c, grip = -Math.max(-7 * dt, Math.min(7 * dt, side * dt * 4));
    const ax = acc * dt * c - grip * q, az = acc * dt * q + grip * c;
    for (const L of [d.nodes, d.rims]) for (const i of L) { if (!(s.nf[i] & NF_ALIVE) || s.ns[i] !== C.sid) continue; s.vx[i] += ax - dw * (s.pz[i] - d.p[2]); s.vz[i] += az + dw * (s.px[i] - d.p[0]); }
  }
});
// how fast it's turning (about up, heading rate)
function yaw(s, d) { let a = 0, b = 0; for (const i of d.nodes) { if (!(s.nf[i] & NF_ALIVE)) continue; const x = s.px[i] - d.p[0], z = s.pz[i] - d.p[2]; a += x * (s.vz[i] - d.v[2]) - z * (s.vx[i] - d.v[0]); b += x * x + z * z; } return b ? a / b : 0; }
UP.derby = () => [...D.values()].map(d => ({p: d.p.map(Math.round), sp: Math.round(Math.hypot(d.v[0], d.v[2]) * 3.6), up: +d.up.toFixed(1), mode: d.mode}));
