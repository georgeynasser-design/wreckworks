// Upgrades: walking around inside your own sub or ship, in first person, while it sails.
// You move in the vessel's own grid, not in the world: the floor stays under your feet while she dives, turns or rolls, and
// nothing jitters at speed. Rooms are the closed-off empty cells inside the hull, at least two blocks high to stand in.
const W = window.__ww, app = W.app, $ = id => document.getElementById(id), keys = W.keys, cam = W.cam, stick = W.stick, touch = W.touch, Chars = W.Chars;
const cl = (v, a, b) => v < a ? a : v > b ? b : v, K = (i, j, k) => (i + 200) * 160000 + (j + 200) * 400 + k + 200;
const R = .25, TALL = 1.68, EYE = 1.52, LOW = .92, LOWEYE = .76;   // the walker's radius, height and eye height; crouched
const A = {on: false, sim: null, sid: -1, p: [0, 0, 0], v: [0, 0, 0], yaw: 0, pit: 0, gnd: true, crouch: 0, bob: 0, drive: 0, rud: 0, thr: 0, tele: 0, refs: [], refT: 0, map: new Map(), room: new Set(), stand: [], n: -1, t: 0, near: null, cy: 0, cp: 0};
const Q = {q: new THREE.Quaternion(), p: new THREE.Vector3(), v: new THREE.Vector3(), init: false}, V3 = THREE.Vector3;
UP.aboard = () => A.on;
const mine = s => s && s.structs[s.player] && !s.structs[s.player].foe ? s.structs[s.player].blocks : null;

// ---------- what is solid and what is a room ----------
function plan(s) {
  const L = mine(s); A.map.clear(); A.room.clear(); A.stand.length = 0; if (!L) return;
  let a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9], n = 0;
  for (const x of L) { const B = s.blocks[x]; if (B.dead) continue; n++; const g = [Math.round(B.gi), Math.round(B.gj), Math.round(B.gk)]; A.map.set(K(g[0], g[1], g[2]), x); for (let q = 0; q < 3; q++) { a[q] = Math.min(a[q], g[q]); b[q] = Math.max(b[q], g[q]); } }
  A.lo = a; A.hi = b; if (n < 20) return;
  const vol = (b[0] - a[0] + 3) * (b[1] - a[1] + 3) * (b[2] - a[2] + 3); if (!(vol < 90000)) return;
  // the outside is whatever empty space can be reached from beyond the hull
  const out = new Set(), st = [[a[0] - 1, a[1] - 1, a[2] - 1]]; out.add(K(...st[0]));
  while (st.length) { const c = st.pop(); for (let q = 0; q < 6; q++) { const d = c.slice(), ax = q >> 1; d[ax] += q & 1 ? 1 : -1; if (d[ax] < a[ax] - 1 || d[ax] > b[ax] + 1) continue; const k = K(d[0], d[1], d[2]); if (out.has(k) || A.map.has(k)) continue; out.add(k); st.push(d); } }
  for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) for (let k = a[2]; k <= b[2]; k++) { const c = K(i, j, k); if (!A.map.has(c) && !out.has(c)) A.room.add(c); }
  for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) for (let k = a[2]; k <= b[2]; k++) if (A.room.has(K(i, j, k)) && A.room.has(K(i, j + 1, k)) && A.map.has(K(i, j - 1, k))) A.stand.push([i, j, k]);
  // a ladder under each hatch in a deck, down to the floor
  for (const h of Naval.hatch.all(s)) { const B = s.blocks[h], up = DIRS[B.rot | 0][1]; let n = 0; if (up) while (n < 5 && !A.map.has(K(Math.round(B.gi), Math.round(B.gj) - up * (n + 1), Math.round(B.gk)))) n++; B.lad = n < 5 ? n : 0; }
}
const shaft = (x, y, z) => { const i = Math.floor(x), k = Math.floor(z), j = Math.floor(y + .1); for (let q = -2; q < 5; q++) { const b = A.map.get(K(i, j + q, k)); if (b !== undefined && A.sim.blocks[b].bt.hatch && DIRS[A.sim.blocks[b].rot | 0][1]) return true; } return false; };
const roomy = () => A.stand.length >= 2;
let fresh = false;
function check(s, dt) {
  if (A.sim !== s) { leave(null); A.sim = s; A.n = -1; A.t = 0; fresh = true; }
  if ((A.t -= dt) > 0) return; A.t = A.on ? .25 : .6;
  const L = mine(s); let n = s.player * 1e5; if (L) for (const b of L) if (!s.blocks[b].dead) n++;
  if (n !== A.n) { const was = roomy(); A.n = n; plan(s); A.refT = 0; if (was !== roomy() || fresh) Naval.updateActs(); fresh = false; }   // a new run always asks again: the buttons were set before this sim was known
}

// ---------- the vessel's frame at your place: averaged over the blocks round you, so a soft hull doesn't shake the view ----------
const e1 = new V3(), e2 = new V3(), e3 = new V3(), o = new V3(), m4 = new THREE.Matrix4(), qn = new THREE.Quaternion(), vb = [0, 0, 0], vm = new V3();
function frame(s, dt) {
  if ((A.refT -= dt) <= 0) {
    A.refT = .5; const [x, y, z] = A.p, L = [];
    for (const b of mine(s) || []) { const B = s.blocks[b]; if (B.dead || B.bt.orient || B.bt.act) continue; const d = (B.gi + .5 - x) ** 2 + (B.gj + .5 - y) ** 2 + (B.gk + .5 - z) ** 2; if (d < 30) L.push([d, b]); }
    L.sort((p, q) => p[0] - q[0]); A.refs = L.slice(0, 14).map(q => q[1]);
  }
  let n = 0; e1.set(0, 0, 0); e2.set(0, 0, 0); o.set(0, 0, 0); vm.set(0, 0, 0);
  for (const b of A.refs) {
    const B = s.blocks[b]; if (B.dead) continue; s.bst[b] = -1; s.basis(b); if (s.bdeg[b]) continue; const X = s.bax, k = b * 9, c = b * 3, dx = A.p[0] - B.gi - .5, dy = A.p[1] - B.gj - .5, dz = A.p[2] - B.gk - .5;
    e1.x += X[k]; e1.y += X[k + 1]; e1.z += X[k + 2]; e2.x += X[k + 3]; e2.y += X[k + 4]; e2.z += X[k + 5];
    o.x += s.bc[c] + X[k] * dx + X[k + 3] * dy + X[k + 6] * dz; o.y += s.bc[c + 1] + X[k + 1] * dx + X[k + 4] * dy + X[k + 7] * dz; o.z += s.bc[c + 2] + X[k + 2] * dx + X[k + 5] * dy + X[k + 8] * dz;
    s.blockVel(b, vb); vm.x += vb[0]; vm.y += vb[1]; vm.z += vb[2]; n++;
  }
  if (!n) return false;
  o.multiplyScalar(1 / n); vm.multiplyScalar(1 / n); e1.normalize(); e2.addScaledVector(e1, -e1.dot(e2)).normalize(); e3.crossVectors(e1, e2);
  if (!isFinite(o.x + e1.x + e2.x)) return false;
  m4.makeBasis(e1, e2, e3); qn.setFromRotationMatrix(m4);
  if (!Q.init) { Q.q.copy(qn); Q.init = true; } else Q.q.slerp(qn, 1 - Math.exp(-dt * 22));
  Q.p.copy(o); Q.v.copy(vm); return true;
}

// ---------- walking: a box in the grid, one axis at a time ----------
const hits = (x, y, z, h) => {
  const i0 = Math.floor(x - R), i1 = Math.floor(x + R), k0 = Math.floor(z - R), k1 = Math.floor(z + R), j0 = Math.floor(y + .02), j1 = Math.floor(y + h);
  for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) { const b = A.map.get(K(i, j, k)); if (b !== undefined && !A.sim.blocks[b].hopen) return true; }
  return false;
};
function walk(s, dt) {
  const f = cl((keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + stick.y, -1, 1), d = cl((keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + stick.x, -1, 1), run = keys.ShiftLeft || keys.ShiftRight, up = keys.Space || touch.jump, low = keys.ControlLeft || keys.ControlRight;
  const P = A.p, U = A.v; const wantLow = low || (A.crouch > .5 && hits(P[0], P[1], P[2], TALL)); A.crouch += ((wantLow ? 1 : 0) - A.crouch) * Math.min(1, dt * 10); const h = wantLow ? LOW : TALL;
  let fx = Math.cos(A.yaw), fz = Math.sin(A.yaw), x = fx * f - fz * d, z = fz * f + fx * d; const l = Math.hypot(x, z), sp = wantLow ? 1.4 : run ? 4.6 : 2.7; if (l > 1) { x /= l; z /= l; }
  const g = 1 - Math.exp(-dt * (A.gnd ? 14 : 5)); U[0] += (x * sp - U[0]) * g; U[2] += (z * sp - U[2]) * g; U[1] -= 9.81 * dt;
  if (up && A.gnd) { U[1] = 3.4; A.gnd = false; A.airT = 0; } A.airT = A.gnd ? 0 : (A.airT || 0) + dt;
  // a shaft, or a step up: keep Space held against a wall and you climb it
  const wall = hits(P[0] + fx * .2, P[1], P[2] + fz * .2, h) || hits(P[0] - fx * .2, P[1], P[2] - fz * .2, h) || hits(P[0] - fz * .2, P[1], P[2] + fx * .2, h) || hits(P[0] + fz * .2, P[1], P[2] - fx * .2, h);
  const lad = shaft(P[0], P[1], P[2]); if (lad && up) for (const ax of [0, 2]) U[ax] = cl((Math.floor(P[ax]) + .5 - P[ax]) * 9, -2, 2);   // on the ladder: to the middle of the shaft, clear of the rim
  if (up && (wall || lad) && !A.gnd && A.airT > .12) U[1] = Math.max(U[1], 2.1); else if (lad && !A.gnd && U[1] < -1.8) U[1] = -1.8;   // slide down a ladder, don't fall
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(U[0]), Math.abs(U[1]), Math.abs(U[2])) * dt / .2)), t = dt / steps; let gnd = false;
  for (let q = 0; q < steps; q++) {
    for (const ax of [0, 2]) { const w = P[ax]; P[ax] += U[ax] * t; if (hits(P[0], P[1], P[2], h)) { P[ax] = w; U[ax] = 0; } }
    const w = P[1]; P[1] += U[1] * t; if (hits(P[0], P[1], P[2], h)) { if (U[1] < 0) { P[1] = Math.floor(w + .02); if (hits(P[0], P[1], P[2], h)) P[1] = w; gnd = true; } else P[1] = w; U[1] = 0; }
  }
  A.gnd = gnd; const v = Math.hypot(U[0], U[2]), b0 = A.bob; if (gnd) A.bob += v * dt * 2.3; if (gnd && v > .8 && Math.floor(b0 / Math.PI) !== Math.floor(A.bob / Math.PI)) step(v);
  // out through an open hatch: you're on foot in the ordinary way from there
  const ck = K(Math.floor(P[0]), Math.floor(P[1] + .12), Math.floor(P[2])); if (!A.map.has(ck) && !A.room.has(ck) && Naval.hatch.all(s).some(b => s.blocks[b].hopen)) A.out = (A.out || 0) + dt; else A.out = 0;
  // through a hole in the hull and gone
  return P[1] > A.lo[1] - 3 && P[0] > A.lo[0] - 3 && P[0] < A.hi[0] + 4 && P[2] > A.lo[2] - 3 && P[2] < A.hi[2] + 4;
}
function step(v) {
  const S = W.Sound; if (!S || !S.ctx || !S.master || !app.sound) return; const c = S.ctx, t = c.currentTime, n = c.sampleRate * .09 | 0, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0), w = 900 + Math.random() * 250;
  for (let i = 0; i < n; i++) { const q = i / n; d[i] = ((Math.random() * 2 - 1) * Math.pow(1 - q, 6) + Math.sin(i / c.sampleRate * w * 6.28) * .25 * Math.pow(1 - q, 3)); }   // boots on steel plate
  const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); src.buffer = b; f.type = 'lowpass'; f.frequency.value = 1500; g.gain.value = Math.min(.12, .04 + v * .015); src.connect(f); f.connect(g); g.connect(S.master); src.start(t);
}

// ---------- getting up from the helm and sitting down again ----------
const seatOf = B => !B.dead && (B.t === 'cockpit' || B.bt.seat);
function helm(s, far) { let best = -1, bd = far; for (const b of mine(s) || []) { const B = s.blocks[b]; if (!seatOf(B)) continue; const d = Math.hypot(B.gi + .5 - A.p[0], B.gj + .3 - A.p[1], B.gk + .5 - A.p[2]); if (d < bd) { bd = d; best = b; } } return best; }
const ORDER = [-1, -.5, 0, .3, .6, 1], SAY = ['Full astern', 'Half astern', 'Stop', 'Slow ahead', 'Half ahead', 'Full ahead'];
function enter(s, at) {
  A.t = 0; A.n = -1; check(s, 0); if (!roomy()) { UP.toast('No room to stand in here: leave a closed space two blocks high'); return; }
  const B = s.ref >= 0 && s.blocks[s.ref], H = at === undefined ? B : s.blocks[at], c = H ? [H.gi, H.gj, H.gk] : A.stand[0]; let best = A.stand[0], bd = 1e9;
  for (const q of A.stand) { const d = Math.hypot(q[0] - c[0], (q[1] - c[1]) * 1.5, q[2] - c[2]); if (d < bd) { bd = d; best = q; } }
  A.p = [best[0] + .5, best[1] + .01, best[2] + .5]; A.v = [0, 0, 0]; A.yaw = 0; A.pit = 0; A.gnd = true; A.crouch = 0; Q.init = false; A.refT = 0; A.cy = cam.yaw; A.cp = cam.pitch;
  // face the way the boat goes
  const D = B && s.frame ? s.frame : null; if (D) { s.basis(s.ref); const X = s.bax, k = s.ref * 9; A.yaw = Math.atan2(D[0] * X[k + 6] + D[1] * X[k + 7] + D[2] * X[k + 8], D[0] * X[k] + D[1] * X[k + 1] + D[2] * X[k + 2]); }
  const want = Math.abs(A.last || 0) > .2 ? A.last : app.throttle > .1 ? app.throttle : 0; let q = 2; ORDER.forEach((v, i) => { if (Math.abs(v - want) < Math.abs(ORDER[q] - want)) q = i; }); A.tele = q; A.rud = 0; A.thr = app.throttle;
  A.on = true; lit(true); app.cockpit = false; Naval.updateActs(); hudEl.hidden = false;
  UP.toast('WASD to walk, drag or click to look round, Space to jump or climb, Ctrl to crouch. F next to the helm to steer again');
}
function leave(s) {
  if (!A.on) return; A.on = false; A.near = null; lit(false); hudEl.hidden = true; if (document.pointerLockElement) document.exitPointerLock();
  W.view.camera.up.set(0, 1, 0); W.view.camera.near = .1; W.view.camera.updateProjectionMatrix(); if (s) Naval.setThrottle(A.thr); Naval.updateActs();
}
function sit(s) {
  const b = helm(s, 2.1); if (b < 0) { UP.toast('Walk up to the helm to steer'); return; }
  s.seatPref = b; s.ref = b; leave(s);
}
// up through the hatch: only with the top of the boat out of the water
function outside(s) {
  let top = -1e9, at = null; for (const b of mine(s) || []) { const B = s.blocks[b]; if (B.dead || B.bt.peri || B.bt.small) continue; s.basis(b); if (s.bc[b * 3 + 1] > top) { top = s.bc[b * 3 + 1]; at = b; } }
  if (at === null) return; const c = at * 3, x = s.bc[c], z = s.bc[c + 2]; if (s.water > -1e8 && top < s.seaAt(x, z) + .3) { UP.toast('The hatch is under water: surface first ([ blows the tanks)'); return; }
  leave(s); A.dist = cam.dist; Chars.toggle(s); const p = Chars.pos(); if (Chars.on) { p.set(x, top + .65, z); Chars.vel().set(s.vel[0], s.vel[1], s.vel[2]); }
}
// Space climbs in here and is the jetpack out there: whoever comes up a ladder holding it has to let go before it counts again
let dropped = false;
function dropJump() { if (keys.Space) dropped = true; keys.Space = 0; touch.jump = false; }
window.addEventListener('keydown', e => { if (e.code !== 'Space' || !dropped) return; if (e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); } else dropped = false; }, true);
window.addEventListener('keyup', e => { if (e.code === 'Space') dropped = false; }, true);
window.addEventListener('blur', () => { dropped = false; });
// F on deck, or anywhere against the hull: back in through the hatch (a seat in reach still wins: that puts you at the controls)
const toggle0 = Chars.toggle;
Chars.toggle = s => {
  if (Chars.on && s && s === A.sim && roomy()) {
    const p = Chars.pos(); let near = 1e9, seat = 1e9;
    for (const b of mine(s) || []) { const B = s.blocks[b]; if (B.dead) continue; s.basis(b); const c = b * 3, d = Math.hypot(s.bc[c] - p.x, s.bc[c + 1] - p.y - .8, s.bc[c + 2] - p.z); near = Math.min(near, d); if (seatOf(B)) seat = Math.min(seat, d); }
    let hb = -1, hd = 3; for (const b of Naval.hatch.all(s)) { const c = b * 3, d = Math.hypot(s.bc[c] - p.x, s.bc[c + 1] - p.y, s.bc[c + 2] - p.z); if (d < hd) { hd = d; hb = b; } }
    if (hb >= 0) { Chars.reset(); if (A.dist) cam.dist = A.dist; Naval.hatch.set(s, hb, true); enter(s, hb); return; }
    if (near < 2.2 && seat > 2.4) { Chars.reset(); if (A.dist) cam.dist = A.dist; enter(s); return; }
  }
  return toggle0(s);
};
Naval.action({id: 'aboard', key: 'KeyF', cap: 'F', when: s => A.sim === s && (A.on || roomy()) && !Chars.on && !Chars.riding, label: s => !A.on ? 'Walk inside' : helm(s, 2.1) >= 0 ? 'Take the helm' : 'Find the helm', on: s => A.on && helm(s, 2.1) >= 0, press: s => A.on ? sit(s) : enter(s)});
// E: the hatch you're looking at, or the one you're standing under. A boat without one still has a way up when she's surfaced
function aim(s, far) {
  const h = EYE + (LOWEYE - EYE) * A.crouch; let x = A.p[0], y = A.p[1] + h, z = A.p[2]; const cx = Math.cos(A.yaw) * Math.cos(A.pit) * .08, cy = Math.sin(A.pit) * .08, cz = Math.sin(A.yaw) * Math.cos(A.pit) * .08;
  for (let q = 0; q < far / .08; q++) { x += cx; y += cy; z += cz; const n = A.map.get(K(Math.floor(x), Math.floor(y), Math.floor(z))); if (n !== undefined && s.blocks[n] && !s.blocks[n].dead) return n; } return -1;
}
function myHatch(s) {
  const b = aim(s, 2.8); if (b >= 0 && s.blocks[b].bt.hatch) return b;
  let best = -1, bd = 1.3; for (const q of Naval.hatch.all(s)) { const B = s.blocks[q], d = Math.hypot(B.gi + .5 - A.p[0], Math.max(0, Math.abs(B.gj + .5 - A.p[1] - 1) - 1.4), B.gk + .5 - A.p[2]); if (d < bd) { bd = d; best = q; } } return best;
}
function work(s) {
  const L = Naval.hatch.all(s); if (!L.length) { outside(s); return; } const b = myHatch(s); if (b < 0) { UP.toast('Walk up to a hatch'); return; }
  const B = s.blocks[b]; if (B.hopen && hits2(B)) { UP.toast('You\'re in the way'); return; } Naval.hatch.set(s, b, !B.hopen);
  if (B.hopen) { s.basis(b); const c = b * 3, x = s.bc[c], z = s.bc[c + 2]; UP.toast(s.water > -1e8 && s.bc[c + 1] < s.seaAt(x, z) ? 'Hatch open under water!' : DIRS[B.rot | 0][1] ? 'Hatch open: hold Space to climb' : 'Hatch open'); }
}
const hits2 = B => Math.abs(B.gi + .5 - A.p[0]) < .5 + R && Math.abs(B.gk + .5 - A.p[2]) < .5 + R && A.p[1] < B.gj + 1 && A.p[1] + TALL > B.gj;
Naval.action({id: 'hatch', key: 'KeyE', cap: 'E', label: s => { if (!Naval.has(s, 'hatch', s.player)) return 'Go up on deck'; const b = myHatch(s); return b < 0 ? 'Find a hatch' : s.blocks[b].hopen ? 'Close hatch' : 'Open hatch'; }, when: s => A.on && A.sim === s, press: s => work(s)});

// ---------- each frame ----------
Naval.on('input', (s, a, dt) => {
  check(s, dt); const I = s.input; if (!A.on) { if (Math.abs(I.drive) > .1 || I.brake) A.last = I.brake ? 0 : I.drive; else if (A.last) A.last *= Math.exp(-dt / 6); return; }
  if (!mine(s) || Chars.on || !A.map.size) { leave(s); return; }
  // she keeps the orders you left: arrow keys work the engine telegraph and the rudder from anywhere on board
  I.drive = I.pitch = I.stickP = I.roll = I.yaw = 0; const o = ORDER[A.tele]; I.drive = o; I.steer = A.rud; I.brake = false;
  if (A.thr > .02 || o > 0 && s.engines.some(e => !s.blocks[e.b].dead && !s.blocks[e.b].bt.naval && s.blocks[e.b].sid === s.player)) { const t = Math.max(0, o); A.thr = t; I.throttle = t; } if (a.throttle !== A.thr) Naval.setThrottle(A.thr);
});
function order(k) {
  if (k === 'ArrowUp' || k === 'ArrowDown') { A.tele = cl(A.tele + (k === 'ArrowUp' ? 1 : -1), 0, 5); UP.toast('Engine room: ' + SAY[A.tele].toLowerCase()); bell(); }
  else { A.rud = cl(Math.round((A.rud + (k === 'ArrowRight' ? .5 : -.5)) * 2) / 2, -1, 1); UP.toast('Rudder ' + (A.rud ? (Math.abs(A.rud) > .6 ? 'hard ' : 'half ') + (A.rud > 0 ? 'right' : 'left') : 'amidships')); }
}
function bell() { const S = W.Sound; if (!S || !S.ctx || !S.master || !app.sound) return; const c = S.ctx, t = c.currentTime; for (const q of [0, .16]) { const n = c.createOscillator(), g = c.createGain(); n.frequency.value = 1870; g.gain.setValueAtTime(.05, t + q); g.gain.exponentialRampToValueAtTime(.0005, t + q + .5); n.connect(g); g.connect(S.master); n.start(t + q); n.stop(t + q + .5); } }
addEventListener('keydown', e => { if (!A.on || app.mode !== 'run' || !/^Arrow/.test(e.code) || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '')) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) order(e.code); }, true);
// a click takes the mouse for looking round (Esc gives it back); dragging works too, and on a touch screen
const cv = W.view.renderer.domElement; let down = null;
cv.addEventListener('pointerdown', e => { down = e.pointerType === 'mouse' && e.button === 0 ? [e.clientX, e.clientY] : null; });
cv.addEventListener('pointerup', e => { if (A.on && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5 && cv.requestPointerLock && !document.pointerLockElement) { try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (x) {} } down = null; });
document.addEventListener('mousemove', e => { if (A.on && document.pointerLockElement === cv) { A.yaw += e.movementX * .0024; A.pit = cl(A.pit - e.movementY * .0024, -1.45, 1.45); } });
document.addEventListener('visibilitychange', () => { down = null; });

const eye = new V3(), dir = new V3(), look = new V3(), upv = new V3(), tmp = new V3();
Naval.on('camera', (c, s, a, dt) => {
  if (!A.on || s !== A.sim) return;
  // dragging turns the ordinary camera: the same turn is used here
  let dy = cam.yaw - A.cy; const dp = cam.pitch - A.cp; A.cy = cam.yaw; if (Math.abs(dy) < 1 && !document.pointerLockElement) { A.yaw += dy * .55; A.pit = cl(A.pit + dp * -.75, -1.45, 1.45); }
  cam.pitch = .4; A.cp = .4;
  if (!a.paused && !walk(s, Math.min(dt, .05))) { leave(s); UP.toast('Out through the hole!'); Chars.toggle(s); return; }
  if (!frame(s, dt)) { leave(s); return; }
  if (A.out > .1) { A.out = 0; const x = Q.p.clone(), v = Q.v.clone(); leave(s); A.dist = cam.dist; Chars.toggle(s); dropJump(); if (Chars.on) { Chars.pos().copy(x); Chars.pos().y += .1; Chars.vel().copy(v); } UP.toast('On deck. F by the hatch goes back in'); return; }
  const h = EYE + (LOWEYE - EYE) * A.crouch + (A.gnd ? Math.abs(Math.sin(A.bob)) * .035 * Math.min(1, Math.hypot(A.v[0], A.v[2]) / 2) : 0);
  upv.set(0, 1, 0).applyQuaternion(Q.q); eye.copy(Q.p).addScaledVector(upv, h);
  dir.set(Math.cos(A.yaw) * Math.cos(A.pit), Math.sin(A.pit), Math.sin(A.yaw) * Math.cos(A.pit)).applyQuaternion(Q.q);
  if (c.near !== .04) { c.near = .04; c.updateProjectionMatrix(); }
  c.position.copy(eye); c.up.copy(upv); c.lookAt(look.copy(eye).add(dir)); c.updateMatrixWorld();
  light(s);
});

// ---------- lamps, and the water if she is flooding ----------
let lamps = null, pool = null, host = null;
function lit(on) {
  const sc = W.view.scene;
  if (!lamps) {
    lamps = [new THREE.PointLight(0xffe2b8, 0, 9, 1.6), new THREE.PointLight(0xffd0a0, 0, 8, 1.8)];
    pool = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({color: 0x2f7f95, transparent: true, opacity: .55, side: THREE.DoubleSide, depthWrite: false})); pool.rotation.x = -Math.PI / 2; pool.visible = false; pool.renderOrder = 6;
  }
  if (host !== sc) { host = sc; for (const l of lamps) sc.add(l); sc.add(pool); }
  if (!on) { for (const l of lamps) l.intensity = 0; pool.visible = false; }
}
function comp(s) { const S = s.structs[s.player], F = S && S.fl; if (!F || !F.comps) return null; const i = Math.floor(A.p[0]), j = Math.floor(A.p[1] + .3), k = Math.floor(A.p[2]); for (const C of F.comps) for (const q of C.cells) if (q[0] === i && q[2] === k && Math.abs(q[1] - j) < 1.5) return C; return null; }
let compT = 0, cur = null;
function light(s) {
  if (host !== W.view.scene) lit(true);
  // overhead where you stand, and one a little ahead: under the ceiling, so they light the walls and not the plating outside
  lamps[0].position.copy(Q.p).addScaledVector(upv, 1.75); lamps[0].intensity = 1.05; tmp.copy(dir).addScaledVector(upv, -dir.dot(upv)); lamps[1].position.copy(Q.p).addScaledVector(upv, 1.4).addScaledVector(tmp, 1.6); lamps[1].intensity = .55;
  if ((compT -= .016) <= 0) { compT = .3; cur = comp(s); } const wet = cur && !cur.gone && cur.fill > .02 && isFinite(cur.level) && cur.level > -1e8; pool.visible = !!wet; if (wet) pool.position.set(eye.x, cur.level, eye.z); A.wet = wet && eye.y < cur.level;
}
// inside a dry boat you are not under the sea, whatever the depth
const boxM = new THREE.Matrix4();
Naval.on('render', view => {
  if (A.on && !A.wet) view.waterY = -1e9;
  const D = Naval.ocean && Naval.ocean.drybox; if (!D) return; if (!A.on || !A.lo) { D.h.value.set(0, 0, 0); return; }
  // the box round the hull, in her own axes, that weed is cut out of
  const mx = i => (A.lo[i] + A.hi[i] + 1) / 2 - A.p[i]; boxM.compose(tmp.set(mx(0), mx(1), mx(2)).applyQuaternion(Q.q).add(Q.p), Q.q, look.set(1, 1, 1));
  D.m.value.copy(boxM).invert(); D.h.value.set((A.hi[0] - A.lo[0] + 1) / 2, (A.hi[1] - A.lo[1] + 1) / 2, (A.hi[2] - A.lo[2] + 1) / 2);
});

// ---------- what you are looking at, and the orders ----------
const css = document.createElement('style');
css.textContent = `#abHud { position: absolute; inset: 0; pointer-events: none; z-index: 2; } #abHud i { position: absolute; left: 50%; top: 50%; width: 4px; height: 4px; margin: -2px; border-radius: 50%; background: rgba(255,255,255,.75); }
#abHud b { position: absolute; left: 50%; top: calc(50% + 16px); transform: translateX(-50%); font: 600 12px var(--f-mono); color: #eaf2f6; text-shadow: 0 1px 3px #000; white-space: nowrap; }
#abHud p { position: absolute; left: 50%; bottom: 150px; transform: translateX(-50%); margin: 0; font: 500 12px var(--f-mono); color: #dce6ec; background: rgba(10,14,18,.62); padding: 5px 10px; border-left: 3px solid var(--amber); white-space: nowrap; }
#abHud:not([hidden]) ~ #toast, #app:has(> #abHud:not([hidden])) #toast { bottom: calc(var(--dockH, 200px) + 52px); }
@media (max-width: 560px) { #abHud p { font-size: 10px; bottom: 190px; } }`;
document.head.appendChild(css);
const hudEl = document.createElement('div'); hudEl.id = 'abHud'; hudEl.hidden = true; hudEl.innerHTML = '<i></i><b></b><p></p>'; $('app').appendChild(hudEl);
const pct = x => Math.round(cl(x || 0, 0, 1) * 100) + '%';
function name(s, B) {
  const t = B.bt; if (seatOf(B)) return 'Helm: F to steer'; if (t.hatch) return 'Hatch, ' + (B.hopen ? 'open' : 'shut') + ': E'; if (t.bal) return t.n + ' ' + pct(B.balFill) + ' full'; if ((B.flood || 0) > .05) return t.n + ', flooding ' + pct(B.flood);
  if (B.broken > B.limit * .25) return t.n + ', damaged'; return t.n;
}
Naval.on('hud', s => {
  const go = document.querySelector('.act[data-a="getout"]'); if (go) { const hide = s === A.sim && !Chars.on && !Chars.riding && (A.on || roomy()); if ((go.style.display === 'none') !== hide) go.style.display = hide ? 'none' : ''; }
  const hud = $('subHud'); void hud; if (!A.on) return;
  const [i, b, p] = hudEl.children; void i; let txt = '', h = EYE + (LOWEYE - EYE) * A.crouch, x = A.p[0], y = A.p[1] + h, z = A.p[2]; const cx = Math.cos(A.yaw) * Math.cos(A.pit) * .08, cy = Math.sin(A.pit) * .08, cz = Math.sin(A.yaw) * Math.cos(A.pit) * .08;
  for (let q = 0; q < 34; q++) { x += cx; y += cy; z += cz; const n = A.map.get(K(Math.floor(x), Math.floor(y), Math.floor(z))); if (n !== undefined) { const B = s.blocks[n]; if (!B.dead) txt = name(s, B); break; } }
  if (b.textContent !== txt) b.textContent = txt;
  const sp = Math.round(Math.hypot(s.vel[0], s.vel[1], s.vel[2]) * 3.6), dep = s.water > -1e8 ? s.seaAt(Q.p.x, Q.p.z) - Q.p.y : 0, l = `${SAY[A.tele]} (↑↓) · rudder ${A.rud ? (Math.abs(A.rud) > .6 ? 'hard ' : 'half ') + (A.rud > 0 ? 'right' : 'left') : 'amidships'} (←→) · ${sp} km/h${dep > 2 ? ' · ' + dep.toFixed(0) + ' m down' : ''}`; if (p.textContent !== l) p.textContent = l;
});
// friends see you standing in your boat
const net0 = Chars.net; Chars.net = () => A.on ? [+Q.p.x.toFixed(2), +Q.p.y.toFixed(2), +Q.p.z.toFixed(2), +Math.atan2(dir.x, dir.z).toFixed(2), 0] : net0();
UP.help('Walking inside', 'In a sub or ship with a room in it (a closed space at least two blocks high), press <b>F</b> to leave the helm and walk around in first person. <b>WASD</b> walks, <b>Shift</b> runs, <b>Space</b> jumps, or climbs when held against a wall, <b>Ctrl</b> crouches; click to look with the mouse, or drag. She keeps going without you: <b>↑ ↓</b> set the engines and <b>← →</b> the rudder from anywhere on board, and <b>[ ]</b> still work the tanks. <b>F</b> at the helm steers again; <b>E</b> opens or shuts the <b>Hatch</b> in front of you (hold Space to climb its ladder); shut it before you dive. Try the <b>Walk-in submarine</b> in Warships.');
UP.aboardState = A;
