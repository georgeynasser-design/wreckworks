// Upgrades: sea physics for the Arcade and Ultra realistic modes. The naval modules already do buoyancy, hull drag, flooding,
// screws, rudders, sails and ballast; this adds what they leave out. Once a frame look() works out each vessel's mass, axes,
// spin and how she sits in the water; the effects turn that into one push and one turning effort for the whole hull, and the
// forces hook gives every node its share (its mass x (a + alpha x r)): that strains no joint, and the turning part is a pure couple.
const G9 = 9.81, sm = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const R = (id, n, d) => PHYS.feature('real', id, n, d), A = (id, n, d) => PHYS.feature('arcade', id, n, d);
const fWave = R('seawave', 'Hull speed', 'A hull makes its own waves: drag climbs steeply near the speed set by its length'),
  fPlane = R('seaplane', 'Planing', 'Light fast hulls climb over their bow wave and skim'),
  fMass = R('seamass', 'Water weight', 'A ship has to shift the water round her: slower to start, stop and turn'),
  fRoll = R('searoll', 'Rolling', 'Ships roll at their own pace and lean outward in a turn'),
  fSlam = R('seaslam', 'Slamming', 'A bow that lifts clear of a wave hits hard coming down'),
  fProp = R('seaprop', 'Cavitation', 'Propellers lose grip when pushed hard at low speed or near the surface, and walk the stern sideways going astern'),
  fShal = R('seashallow', 'Shallow water', 'Close to the bottom a hull squats and drags'),
  fCur = R('seacurrent', 'Currents', 'A gentle current in open sea'),
  fSub = R('seasub', 'Deep pressure', 'Pressure squeezes a submarine, so she gets heavier as she goes down; colder layers hold her up');
const aGo = A('seago', 'Quick boats', 'More push off the line, tighter turns and quicker stops afloat'),
  aSkip = A('seaskip', 'Wave skipping', 'Small boats plane early, hop off waves and land level'),
  aUp = A('seaup', 'Stay upright', 'Flatter turns, and a capsized boat rolls back over by herself'),
  aSub = A('seahold', 'Easy depth', 'Submarines hold their depth when you let go, with or without a trim computer');

// speed (m/s) at which each propeller has nothing left to bite on; the ones not here don't cavitate
const PITCH = {marine: 26, screw: 26, bigscrew: 23, outboard: 27, azipod: 18};
const AFLOAT = b => { const t = b.bt; return t.eng === 'marine' || !!t.naval && !!(t.hull || t.wt || t.eng || t.sail || t.bal || t.foil); };

const ST = s => { const p = PHYS.st(s); return p.sea || (p.sea = {V: new Map(), L: [], fr: 0}); };
function layout(s, S, V, live) {
  const N = V.N = new Int32Array(live * 8); let n = 0, naval = 0; V.live = live; V.nb = S.blocks.length; V.eng = []; V.soft = []; V.foil = false; V.sail = false; V.ref = -1;
  for (const b of S.blocks) {
    const B = s.blocks[b]; if (B.dead) continue; for (let q = 0; q < 8; q++) N[n++] = B.n[q];
    if (AFLOAT(B)) naval++; if (B.bt.foil) V.foil = true; if (B.bt.sail) V.sail = true;
    if (B.t === 'cockpit' || B.bt.seat) V.ref = b; else if (V.ref < 0) V.ref = b;
  }
  for (const e of s.engines) { const B = s.blocks[e.b]; if (!B.dead && B.sid === S.id && !e.ghost && (e.type === 'marine' || Naval.engines[e.type])) V.eng.push(e); }
  V.ship = naval > 0;
  // A foam stem is torn off by the first wave it digs into. Here its load goes to the hull as a whole: the block itself feels
  // a twelfth of the drag and a quarter of the lift, and stem() below puts the rest on the ship as one push at the same place
  if (V.ship && s.ph) for (const b of S.blocks) { const B = s.blocks[b]; if (B.dead || B.mat !== 'foam' || B.aero !== 1 || !(B.exp & 1) || B.cdF && !B._stem) continue; if (!B._stem) { B._stem = true; B.cdF = [.08, .08, .15, .15, .15, .15]; B.cdR = B.cdF; B._lift = .75 * (B.vol0 || 0); if (B.vol0) { B.vol0 *= .25; for (let q = 0; q < 8; q++) s.nvol[B.n[q]] *= .25; } } V.soft.push(b); }
}
function look(s, S, dt) {
  const D = ST(s); let V = D.V.get(S.id);
  if (!V) D.V.set(S.id, V = {sid: S.id, live: -1, age: 0, c: [0, 0, 0], v: [0, 0, 0], a: [0, 0, 0], al: [0, 0, 0], F: [1, 0, 0], U: [0, 1, 0], S: [0, 0, 1], wv: [0, 0, 0], L: 0, B: 1, T: .3, air: 0, tip: 0, slam: 0, bd: 0, out: 0, hd: 1e9, ht: 0, cav: 0, vent: 0, thr: 0, pw: 1, hs: 0, on: false});
  V.fr = D.fr; V.on = false;
  let live = 0; for (const b of S.blocks) if (!s.blocks[b].dead) live++;
  if (!live) return null; if (live !== V.live || S.blocks.length !== V.nb) layout(s, S, V, live);
  if (!V.ship) return null;
  let ref = S.id === s.player && s.ref >= 0 && !s.blocks[s.ref].dead && s.blocks[s.ref].sid === S.id ? s.ref : V.ref; if (s.blocks[ref].dead) return null;
  s.basis(ref); const bx = s.bax, o = ref * 9, F = V.F, U = V.U, H = V.S; for (let k = 0; k < 3; k++) { F[k] = bx[o + k]; U[k] = bx[o + 3 + k]; H[k] = bx[o + 6 + k]; }
  const {nm, px, py, pz, vx, vy, vz, nvol, nsea} = s, N = V.N; let M = 0, x = 0, y = 0, z = 0, a = 0, b = 0, c = 0;
  for (let k = 0; k < N.length; k++) { const i = N[k], m = nm[i]; if (m > 1e8) continue; M += m; x += px[i] * m; y += py[i] * m; z += pz[i] * m; a += vx[i] * m; b += vy[i] * m; c += vz[i] * m; }
  if (!(M > 1)) return null; x /= M; y /= M; z /= M; a /= M; b /= M; c /= M;
  V.M = M; V.c[0] = x; V.c[1] = y; V.c[2] = z; V.v[0] = a; V.v[1] = b; V.v[2] = c;
  // in the ship's own axes: inertia, spin, the part under water
  let Ix = 1, Iy = 1, Iz = 1, Lx = 0, Ly = 0, Lz = 0, wet = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, dr = 0, cr = 0, xx = -1e9, bow = -9, lo = 1e9;
  for (let k = 0; k < N.length; k++) {
    const i = N[k], m = nm[i]; if (m > 1e8) continue; const X = px[i] - x, Y = py[i] - y, Z = pz[i] - z, P = vx[i] - a, Q = vy[i] - b, W = vz[i] - c;
    const f = X * F[0] + Y * F[1] + Z * F[2], u = X * U[0] + Y * U[1] + Z * U[2], r = X * H[0] + Y * H[1] + Z * H[2];
    const vf = P * F[0] + Q * F[1] + W * F[2], vu = P * U[0] + Q * U[1] + W * U[2], vr = P * H[0] + Q * H[1] + W * H[2];
    Ix += m * (u * u + r * r); Iy += m * (f * f + r * r); Iz += m * (f * f + u * u); Lx += m * (u * vr - r * vu); Ly += m * (r * vf - f * vr); Lz += m * (f * vu - u * vf);
    const d = nsea[i] - py[i]; if (py[i] < lo) lo = py[i];
    if (d > 0) { wet++; if (f < x0) x0 = f; if (f > x1) x1 = f; if (r < z0) z0 = r; if (r > z1) z1 = r; if (d > dr) dr = d; cr += 4 * m * r * r; }
    if (nvol[i] > .02) { if (f > xx + .6) { xx = f; bow = d; } else if (f > xx - .9) { if (f > xx) xx = f; if (d > bow) bow = d; } }
  }
  V.Ix = Ix; V.Iy = Iy; V.Iz = Iz; V.p = Lx / Ix; V.yr = Ly / Iy; V.q = Lz / Iz;   // spin about forward (right side down is +), up (left is +) and right (bow up is +)
  V.lo = lo; V.wet = wet / N.length; V.bow = bow; V.bx = xx; V.cr = cr; const e = V.age ? Math.min(1, dt * 2) : 1;
  if (wet) { V.L += (Math.max(1, x1 - x0) - V.L) * e; V.B += (Math.max(1, z1 - z0) - V.B) * e; V.T += (Math.max(.1, dr) - V.T) * e; }
  const hl = Math.hypot(F[0], F[2]); V.fx = hl > .05 ? F[0] / hl : 1; V.fz = hl > .05 ? F[2] / hl : 0;   // ahead, laid flat; right is (-fz, fx)
  V.u = a * V.fx + c * V.fz; V.s = -a * V.fz + c * V.fx;
  V.a[0] = V.a[1] = V.a[2] = V.al[0] = V.al[1] = V.al[2] = 0;
  // engines: how hard they push ahead, all told
  let T = 0, lv = 0; for (const q of V.eng) { const B = s.blocks[q.b]; if (B.dead) continue; const t = q.type === 'marine' ? q.T0 = Math.abs(q.level || 0) * 5500 : q.nT || 0, d = q.nd; T += d ? t * (d[0] * V.fx + d[2] * V.fz) : t; lv += q.type === 'marine' ? q.level || 0 : Math.abs(B.nL || 0); }
  V.Tn = T; V.thr = V.eng.length ? Math.min(1, lv / V.eng.length) : 0;
  if ((V.ht -= dt) <= 0) { V.ht = .25; V.hd = s.ground ? s.water - (s.hFast ? s.hFast(x, z) : s.terrain.h(x, z)) : 1e9; if (!isFinite(V.hd)) V.hd = 1e9; }
  V.age++; return V;
}
// accelerations in the ship's flat axes and spin accelerations about her own axes
const ahead = (V, x) => { V.a[0] += V.fx * x; V.a[2] += V.fz * x; }, side = (V, x) => { V.a[0] -= V.fz * x; V.a[2] += V.fx * x; };
const spin = (V, X, k) => { V.al[0] += X[0] * k; V.al[1] += X[1] * k; V.al[2] += X[2] * k; };
function done(V, D) {
  const a = V.a, l = V.al, p = Math.hypot(a[0], a[1], a[2]), q = Math.hypot(l[0], l[1], l[2]), qm = Math.min(8, 60 / (V.L + 2)); if (!isFinite(p + q) || p + q < 1e-6) return;
  if (p > 30) for (let k = 0; k < 3; k++) a[k] *= 30 / p; if (q > qm) for (let k = 0; k < 3; k++) l[k] *= qm / q;
  V.on = true; D.L.push(V);
}
PHYS.on('both', 'forces', (s, h) => {
  const D = s.phs && s.phs.sea; if (!D) return; const {nm, px, py, pz, fx, fy, fz} = s;
  for (let j = 0; j < D.L.length; j++) {
    const V = D.L[j], N = V.N, c = V.c, a = V.a, l = V.al; c[0] += V.v[0] * h; c[1] += V.v[1] * h; c[2] += V.v[2] * h;
    const cx = c[0], cy = c[1], cz = c[2], ax = a[0], ay = a[1], az = a[2], lx = l[0], ly = l[1], lz = l[2];
    for (let k = 0; k < N.length; k++) { const i = N[k], m = nm[i]; if (m > 1e8) continue; const X = px[i] - cx, Y = py[i] - cy, Z = pz[i] - cz; fx[i] += m * (ax + ly * Z - lz * Y); fy[i] += m * (ay + lz * X - lx * Z); fz[i] += m * (az + lx * Y - ly * X); }
  }
});
function stem(s, V, k, dt) {
  if (!V.soft.length) return; const u = Math.max(0, V.u); let f = 0, F = 0, tx = 0, tz = 0;
  for (const b of V.soft) {
    const B = s.blocks[b]; if (B.dead) continue; const i0 = B.n[0], i7 = B.n[7]; let w = 0;
    for (let q = 0; q < 8; q++) { const i = B.n[q]; w += clamp(2 * (s.nsea[i] - s.py[i]) + .5 + (q & 2 ? .5 : -.5), 0, 1) / 8; }
    const L = w * B._lift * (1 - (B.flood || 0)) * s.rhoW * s.g; f += w; F += L; tx -= ((s.pz[i0] + s.pz[i7]) / 2 - V.c[2]) * L; tz += ((s.px[i0] + s.px[i7]) / 2 - V.c[0]) * L;
  }
  V.a[1] += F / V.M; spin(V, V.F, (tx * V.F[0] + tz * V.F[2]) / V.Ix); spin(V, V.U, (tx * V.U[0] + tz * V.U[2]) / V.Iy); spin(V, V.S, (tx * V.S[0] + tz * V.S[2]) / V.Iz);
  ahead(V, -Math.min(k * .158 * s.rhoW * f * u * u / V.M, u / dt * .1));
}
const spray = (s, V, f, r, n, up) => { for (let k = 0; k < n; k++) { const w = r * (Math.random() * 2 - 1), x = V.c[0] + V.fx * f - V.fz * w, z = V.c[2] + V.fz * f + V.fx * w, o = Math.random() - .5; s.puff(x, s.seaAt(x, z) + .1, z, 'splash', V.v[0] * .5 - V.fz * (w + o) * 2, up * (.5 + Math.random()), V.v[2] * .5 + V.fx * (w + o) * 2, .5, .9); } };
const each = (s, dt, fn) => {
  const D = ST(s); D.L.length = 0; D.fr++; if (!(s.water > -1e8) || !(s.g > 0) || !(dt > 0)) return;
  for (const S of s.structs) { if (!S || !S.blocks.length || S.ghost || !(S.id === s.player || S.player || S.foe) || !s.awakeS[S.id]) continue; if (s.ph === 'arcade' && S.id !== s.player) continue; const V = look(s, S, dt); if (V && V.age > 1) { fn(s, S, V, dt); done(V, D); } }
  if (D.fr % 120 === 0) for (const [k, V] of D.V) if (V.fr !== D.fr) D.V.delete(k);
};

// ======================= Ultra realistic =======================
function real(s, S, V, dt) {
  const g = s.g, M = V.M, u = V.u, au = Math.abs(u), up = V.U[1], sub = S.sub && S.sub.bal && S.sub.bal.length > 0, under = V.wet > .97, roll = Math.atan2(-V.S[1], up);
  if (V.wet <= 0) { V.wv[0] = u; V.wv[1] = V.s; V.wv[2] = V.yr; V.cav = V.vent = 0; V.out = 1; return; }
  const w = Math.min(1, V.wet * 6), L = Math.max(1, V.L), push = Math.abs(V.Tn) / M; stem(s, V, 1, dt);
  // ---- wave-making and planing. Drag goes by the Froude number of the waterline; lift by that of the ship's displacement ----
  const fr = au / Math.sqrt(g * L), fv = au / Math.sqrt(g * Math.cbrt(M / s.rhoW)), pl = fPlane.on && !V.foil && !under && up > .5 && u > 0 ? sm(1.6, 3.4, fv) : 0;
  V.pl = pl; V.vh = .4 * Math.sqrt(g * L); let drag = 0;
  if (fWave.on && !under) { drag = g * .06 * sm(.24, .56, fr) * (1 - .85 * pl); if (V.sail) drag *= .4; else if (push > .02) drag = Math.min(drag, push * .2); }
  if (fPlane.on && !V.foil && !under && u > 0 && up > .5) {
    const hump = sm(1.1, 2, fv) * (1 - .7 * sm(2.2, 3.6, fv)); V.a[1] += g * .5 * pl * w * sm(.3, .75, V.pw);   // (no higher than leaves her propellers in the water)
    spin(V, V.S, clamp(M * g * L * L / (12 * Math.max(.4, V.T)) * .05 * hump / V.Iz * w, 0, .6));   // she sits back on her stern going over the hump
  }
  if (pl > 0) spin(V, V.F, -clamp(roll * 9 + V.p * 2, -3, 3) * pl);   // water rushing past a planing bottom holds it level
  // a real hull flares and carries its deck edge high, so it stiffens as it heels; one made of cubes only gets easier to tip
  if (!under && !sub && fRoll.on) {
    const pit = Math.asin(clamp(V.F[1], -1, 1)), ar = Math.abs(roll), ap = Math.abs(pit), e = 1 - sm(20000, 60000, M);
    if (ar > .35 && ar < 1.9) spin(V, V.F, -Math.sign(roll) * Math.min(5, (ar - .35) * 9) * e - V.p * 1.5);
    if (ap > .3) spin(V, V.S, clamp(-Math.sign(pit) * (ap - .3) * 7 - V.q * 1.5, -3, 3) * e);
  }
  // ---- the bottom close under the keel ----
  if (fShal.on && V.hd < V.T * 4 && V.hd > 0) {
    const k = sm(4, 1.2, V.hd / Math.max(.2, V.T)), fh = Math.min(1, u * u / (g * Math.max(.5, V.hd))); V.a[1] -= g * .07 * k * fh * w;
    drag += Math.min(g * .05 * k * fh + .02 * k * u * u, push > .02 ? push * .35 : 1);
  }
  if (drag) ahead(V, -Math.sign(u) * Math.min(drag * w, au / dt * .2));
  // ---- the water she has to carry with her: kept as a lump of water tied to the hull, so no momentum is made or lost ----
  if (fMass.on) {
    const k = (1 - Math.exp(-8 * dt)) / dt, W = V.wv, j = (q, v, C) => { const J = C / (1 + C) * (v - W[q]) * k; W[q] += J * dt / C; return J; };
    ahead(V, -j(0, u, .2) * w); side(V, -j(1, V.s, .7) * w); spin(V, V.U, -j(2, V.yr, .4) * w);
  }
  // ---- rolling: the water step damps a roll far more than a real hull would. Give some of that back, then add bilge drag ----
  if (fRoll.on && !under && up > .3) {
    const p = V.p; spin(V, V.F, Math.min(.5 * V.cr / V.Ix, 6) * p * clamp(1 - Math.abs(p) / .5, 0, 1) - .5 * Math.abs(p) * p);
    spin(V, V.F, clamp(M * u * V.yr * .35 * V.T / V.Ix, -.5, .5) * w * (1 - sm(.1, .2, Math.abs(roll))));   // yr is + to the left: she leans right, outward
  }
  // ---- slamming ----
  if (V.bd0 !== undefined && !under) {
    const rate = (V.bow - V.bd0) / dt; if (V.bow < Math.min(.15, .25 * V.T)) V.out = .5; else V.out -= dt;
    if (fSlam.on && V.out > 0 && V.bow > .02 && rate > 1.2 && V.slam <= 0) { V.slam = .14; V.sk = clamp(1.6 * (rate - 1) ** 1.5, 0, 7); V.out = 0; spray(s, V, V.bx, V.B * .5, Math.min(14, 3 + V.sk * 2 | 0), 2 + V.sk * .6); if (S.id === s.player) s.shake = Math.max(s.shake, Math.min(.3, V.sk * .04)); }
  }
  V.bd0 = V.bow;
  if (V.slam > 0) { V.slam -= dt; const k = V.sk * .35; V.a[1] += k; ahead(V, -Math.sign(u) * Math.min(k * .4, au * 2)); spin(V, V.S, clamp(M * k * V.bx * .6 / V.Iz, 0, 1.2)); }
  // ---- propellers ----
  let cav = 0, ven = 0, n = 0, pw = 0;
  for (const e of V.eng) {
    const B = s.blocks[e.b], v = PITCH[e.type]; if (B.dead) continue; if (!fProp.on || !v) { e.sk = 1; continue; }
    const mar = e.type === 'marine', l = mar ? e.level || 0 : B.nL || 0, al = Math.abs(l); let wt = B.nWet, dep = B.nDep;
    if (mar) { let d = 0, f = 0; for (let q = 0; q < 8; q++) { const i = B.n[q], r = s.nsea[i] - s.py[i]; d += r / 8; f += clamp((r + .05) * 2, 0, 1) / 8; } dep = d; wt = f; }
    if (wt === undefined) { e.sk = 1; continue; }
    const c = sm(.62, 1.05, al * clamp(1 - u * Math.sign(l) / v, 0, 1.2)) * clamp(1 - (dep || 0) / 14, 0, 1), sucks = clamp((.5 - wt) / .4, 0, 1) * sm(.3, .8, al); pw += wt;
    e.vn = (e.vn || 0) + (sucks - (e.vn || 0)) * Math.min(1, dt * (sucks > (e.vn || 0) ? 6 : .9)); e.sk = 1 - .16 * c - .35 * e.vn; cav += c; ven += e.vn; n++;
    const T = mar ? 0 : e.nT || 0, far = T - (e.nF || 0), d = e.nd; s.basis(e.b); const o = e.b * 3, X = s.bc[o] - V.c[0], Z = s.bc[o + 2] - V.c[2];
    if (far && d) { const k = -(1 - e.sk) * far; V.a[0] += d[0] * k / M; V.a[2] += d[2] * k / M; V.al[1] += (Z * d[0] - X * d[2]) * k / V.Iy; }
    // going astern the blades push the stern to port, unless a pair turning opposite ways cancel out
    const run = mar ? 0 : T * (d ? d[0] * V.fx + d[2] * V.fz : 0);
    if (run < 0) { const f = X * V.fx + Z * V.fz, r = -X * V.fz + Z * V.fx, q = Math.abs(r) > .6 ? Math.sign(r) : 1, k = .035 * -run * q * clamp(1 - Math.max(0, u) / 6, 0, 1); side(V, -k / M); V.al[1] += f * k / V.Iy; }
    if ((e.vn > .3 || c > .6 && dep < 1.5) && Math.random() < dt * 10) { const x = s.bc[o], z = s.bc[o + 2]; s.puff(x - V.fx, s.seaAt(x, z) + .05, z - V.fz, 'splash', -V.fx * 2 + Math.random() - .5, .8 + Math.random(), -V.fz * 2 + Math.random() - .5, .4, .8); }
  }
  if (n) V.pw += (pw / n - V.pw) * Math.min(1, dt * 6);
  V.cav += ((n ? cav / n : 0) - V.cav) * Math.min(1, dt * 4); V.vent += ((n ? ven / n : 0) - V.vent) * Math.min(1, dt * 4);
  // ---- current: the drag she would feel from water moving past, less the drag the water step already gave her ----
  if (fCur.on && s.water === 0 && V.hd > 12 && s._seaA > 0) {
    const c = .4 * sm(12, 25, V.hd), t = .9 + .5 * Math.sin((s.seaT || 0) * .008), cx = Math.cos(t) * c, cz = Math.sin(t) * c, cf = cx * V.fx + cz * V.fz, cs = -cx * V.fz + cz * V.fx, k = .214 * s.rhoW * V.T / M;
    const f = -k * V.B * .3 * ((u - cf) * Math.abs(u - cf) - u * au), r = -k * L * ((V.s - cs) * Math.abs(V.s - cs) - V.s * Math.abs(V.s)); ahead(V, clamp(f, -.12, .12)); side(V, clamp(r, -.12, .12));
  }
  // ---- submarines ----
  if (sub && fSub.on) { const z = s.water - V.c[1]; if (z > 2) V.a[1] += g * (.004 * (sm(18, 22, z) + sm(45, 50, z)) - .0005 * Math.min(200, z - 2)); V.z = z; }
}
PHYS.on('real', 'thrust', (s, e, B, T) => e.sk !== undefined && e.sk < 1 ? T * e.sk : T);
PHYS.on('real', 'frame', (s, dt) => each(s, dt, real));

// ======================= Arcade: the player's own vessel only =======================
function arcade(s, S, V, dt) {
  if (S.foe || S.sunk) return;
  const g = s.g, M = V.M, I = s.input, u = V.u, au = Math.abs(u), up = V.U[1], L = Math.max(1, V.L), wet = V.wet > .01, under = V.wet > .97, w = Math.min(1, V.wet * 8), small = 1 - sm(8000, 30000, M), dead = s.empT > 0;
  const helm = dead ? 0 : clamp((I.steer || 0) + (I.yaw || 0), -1, 1), vh = 1.25 * Math.sqrt(L), b = PHYS.boost(s), roll = Math.atan2(-V.S[1], up), pit = Math.asin(clamp(V.F[1], -1, 1));
  if (wet) { if (V.air > .5) PHYS.addBoost(s, Math.min(.25, V.air * .1)); V.air = 0; } else V.air += dt;
  if (b > 0 && (wet || V.air < 1)) ahead(V, b * (2 + 3 * small) * (wet ? 1 : .4));
  stem(s, V, .5, dt);
  V.hs += clamp(helm - V.hs, -dt * 3, dt * 3);
  if (wet && aGo.on) {
    const T = V.Tn / M, d = Math.sign(T), v = u * d;
    if (T) ahead(V, d * (Math.abs(T) * (.35 + .9 * Math.exp(-((Math.max(0, v) / vh) ** 2))) + .5 * V.thr * clamp(1 - v / vh, 0, 1)) * w);
    else if (V.sail && u > .2 && !I.brake) ahead(V, .1);
    if (I.brake) ahead(V, -clamp(u * 1.2, -2.5, 2.5) * w);
    const wm = Math.min(1, 9 / L, 9 / Math.max(4, au)) * clamp((au + .8) / 3, .25, 1);
    const am = Math.min(2.5, 12 / Math.max(5, au));   // easy on the bow at speed
    if (Math.abs(helm) > .03) spin(V, V.U, clamp(-(V.hs * wm + V.yr) * 4, -am, am) * w);
    side(V, -clamp(V.s * 1.3, -6, 6) * w);
  }
  if (aSkip.on && !V.foil && !under && up > .4) {
    const fv = u / Math.sqrt(g * Math.cbrt(M / s.rhoW)), pl = sm(.9, 2.2, fv) * small; V.pl = pl;
    if (wet) V.a[1] += g * .6 * pl * w * (1 - sm(.5, 2.5, V.v[1])); else if (V.air < 3) V.a[1] += g * .15;
    if (!wet || V.air) { const gap = V.lo - s.seaAt(V.c[0], V.c[2]); if (V.v[1] < -1.5 && gap < 3) V.a[1] += clamp((-1.5 - V.v[1]) * 6, 0, 22); }
  }
  if (aUp.on) {
    if (up > .2) {
      const lean = clamp(-u * V.yr * .012, -.07, .07) * small;   // a touch into the turn
      if (!V.sail || Math.abs(roll) > .2) spin(V, V.F, clamp((lean - roll) * 10 - V.p * 5, -8, 8));
      if (!wet && !under) spin(V, V.S, clamp((.09 - pit) * 7 - V.q * 3.5, -3, 3)); else if (!under && Math.abs(pit) > .15) spin(V, V.S, clamp((Math.sign(pit) * .15 - pit) * 7 - V.q * 1.5, -3, 3));
      V.tip = 0;
    } else if (wet && (V.tip += dt) > .6) { const t = roll < 0 ? 1 : -1; spin(V, V.F, clamp((t * 1.3 - V.p) * 5, -4, 4)); spin(V, V.S, clamp(-pit * 2 - V.q * 2, -2, 2)); if (!S.sub) V.a[1] += g * .25; }
  }
  // the depth keeper a trim computer gives: S.sub.has is made afresh several times a second, so answer for it as it's set
  const C = S.sub; if (C && C.has && !C._ph) { let h = C.has; C._ph = true; const own = h.trim; Object.defineProperty(C, 'has', {configurable: true, enumerable: true, get: () => h, set: v => { if (aSub.on && s.ph === 'arcade' && !S.foe) v.trim = true; h = v; }}); if (!own && aSub.on) h.trim = true; }
}
PHYS.on('arcade', 'frame', (s, dt) => each(s, dt, arcade));

// ======================= readouts =======================
const mine = s => { const D = s.phs && s.phs.sea, V = D && D.V.get(s.player); return V && V.ship && V.fr === D.fr && V.wet > .02 ? V : null; };
PHYS.hud('real', 'seaheel', s => { const V = mine(s); if (!V || !fRoll.on || V.wet > .97) return null; const d = Math.atan2(-V.S[1], V.U[1]) * 57.3, a = Math.abs(d); return {label: 'Heel', value: a < .5 ? '0°' : Math.round(a) + '° ' + (d > 0 ? 'stbd' : 'port'), bar: a / 45, warn: a > 25}; });
PHYS.hud('real', 'seaspeed', s => { const V = mine(s); if (!V || !fWave.on || V.wet > .97 || !V.vh) return null; const k = Math.abs(V.u) / V.vh; return {label: V.pl > .5 ? 'Planing' : 'Hull speed', value: Math.round(k * 100) + '%', bar: k, warn: false}; });
PHYS.hud('real', 'seacav', s => { const V = mine(s); if (!V || !fProp.on || !V.eng.length) return null; const k = Math.max(V.cav, V.vent); return k > .08 ? {label: V.vent > V.cav ? 'Prop sucking air' : 'Cavitation', value: Math.round(k * 100) + '%', bar: k, warn: k > .6} : null; });
