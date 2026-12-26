// ======================= Naval: sailing, mooring and fittings =======================
// Sails take their pull from the wind the boat feels (true wind less its own speed), trim themselves, luff when pointed too
// high and tear in a gale. Also the ship's anchor, navigation lights, searchlight, horn and lifeboat.
//
// How a sail's force reaches the hull: standing rigging. A quarter of it bends the mast (the blocks the sail hangs on); the
// rest goes through the shrouds and stays into the hull as the same push and the same heeling moment, shared over a sample
// of its blocks. So a boat heels exactly as if it were pushed at the sail's height, but the mast only snaps in a storm.
const rad = Math.PI / 180;
const SAIL = {
  gain: 1.7,        // block hulls drag several times what a fair hull does, so sails pull harder than their area says to match
  mast: .1,        // share of the load the mast itself carries
  helm: .1,         // sail balance: turning moment per newton of wind on the sails, times the ship's length
  // tables: [apparent wind angle off the bow (degrees), value]. lim: luffs closer than this. rip: wind pressure (Pa) it holds
  square: {lim: 57, w: 7, h: 4, rip: 520, cl: [[0, 0], [52, 0], [62, .55], [75, 1.05], [95, 1.2], [120, 1.05], [150, .5], [180, 0]], cd: [[0, .16], [50, .16], [62, .3], [80, .38], [100, .55], [130, .95], [155, 1.25], [180, 1.35]]},
  lateen: {lim: 24, w: 5, h: 7.2, rip: 620, cl: [[0, 0], [17, .1], [25, 1.1], [32, 1.4], [45, 1.5], [65, 1.4], [90, 1.1], [120, .75], [150, .35], [180, 0]], cd: [[0, .05], [20, .07], [30, .13], [45, .17], [70, .24], [95, .4], [125, .7], [155, 1], [180, 1.1]]},
  spin: {lim: 82, w: 7.4, h: 8, rip: 165, cl: [[0, 0], [78, 0], [92, .7], [110, 1.15], [135, 1], [160, .45], [180, 0]], cd: [[0, .22], [75, .22], [95, .6], [120, .95], [150, 1.3], [180, 1.45]]},
};
const look = (T, x) => { let i = 1; while (i < T.length - 1 && x > T[i][0]) i++; const a = T[i - 1], b = T[i]; return a[1] + (b[1] - a[1]) * clamp((x - a[0]) / (b[0] - a[0]), 0, 1); };
const MOOR = {hold: 20000, max: 165, fall: 9, haul: 4.5, windlass: 13000, k: 3500};
const state = sim => { const N = Naval.st(sim); return N.sail || (N.sail = {set: {}, n: 0, idx: new Int32Array(1024), f: new Float32Array(3072), luffT: -9}); };
const alive = (sim, b) => !sim.blocks[b].dead;
const RIG = B => B.bt.sail || B.t === 'mast';

// ---------- the wind ----------
// The sea breeze: what a sailing ship gets when the wind setting is Calm. Everyone's sea clock agrees, so friends share it.
function breeze(sim) {
  const S = state(sim); if (S.wind) return S.wind;   // (tests can fix it)
  const t = sim.seaT || 0, d = .6 + .3 * Math.sin(t * .013) + .07 * Math.sin(t * .11), v = 7 + .7 * Math.sin(t * .05) + .4 * Math.sin(t * .31);
  return [Math.cos(d) * v, 0, Math.sin(d) * v];
}
// the wind sails feel: the real one, or the breeze when that's calm
const sailWind = sim => sim.rho > 0 && sim.water > -1e8 && Math.hypot(sim.wind[0], sim.wind[2]) < .5 && sim.weather !== 'storm' ? breeze(sim) : sim.wind;
Naval.sailWind = sailWind;

// ---------- what a vessel's rig is made of ----------
// where a block sits in its build. A remote player's blocks don't carry it, so work it out from where they are.
function coords(sim, S) {
  const out = new Map(); let ref = -1;
  for (const b of S.blocks) {
    const B = sim.blocks[b]; if (B.dead) continue;
    if (!B.ghost) { out.set(b, [B.gi, B.gj, B.gk]); continue; }
    if (ref < 0) ref = b; sim.basis(ref);
    let x = 0, y = 0, z = 0; for (const i of B.n) { x += sim.px[i] / 8; y += sim.py[i] / 8; z += sim.pz[i] / 8; }
    const o = ref * 9, X = sim.bax; x -= sim.bc[ref * 3]; y -= sim.bc[ref * 3 + 1]; z -= sim.bc[ref * 3 + 2];
    out.set(b, [0, 3, 6].map(a => Math.round(x * X[o + a] + y * X[o + a + 1] + z * X[o + a + 2])));
  }
  return out;
}
function rigOf(sim, sid) {
  const S = sim.structs[sid]; let n = 0; for (const b of S.blocks) if (alive(sim, b)) n++;
  const R0 = S._rig; if (R0 && R0.n === n) return R0;
  const C = coords(sim, S), at = new Map(), hull = [], sails = [], tops = new Map(), R = S._rig = {n, sails, C, hull, stays: []};
  let i0 = 1e9, i1 = -1e9, k0 = 1e9, k1 = -1e9;
  for (const [b, c] of C) {
    const B = sim.blocks[b]; at.set(c.join(), b);
    if (B.bt.sail) sails.push(b);
    if (RIG(B)) { const k = c[0] + ',' + c[2], t = tops.get(k); if (t === undefined || C.get(t)[1] < c[1]) tops.set(k, b); }
    else { hull.push(b); i0 = Math.min(i0, c[0]); i1 = Math.max(i1, c[0]); k0 = Math.min(k0, c[2]); k1 = Math.max(k1, c[2]); }
  }
  R.L = hull.length ? i1 - i0 + 1 : 1; R.mid = hull.length ? (k0 + k1) / 2 : 0; R.half = hull.length ? (k1 - k0 + 1) / 2 : .5;
  // each sail: how much room hangs below it (a yard lower than the sail is deep goes up on a pole of its own), and the
  // blocks of its mast, which bend with it
  for (const b of sails) {
    const B = sim.blocks[b], c = C.get(b), K = SAIL[B.bt.sail], s = B.sl; let gap = 0;
    while (gap < 9) { const o = at.get(c[0] + ',' + (c[1] - gap - 1) + ',' + c[2]); if (o !== undefined && sim.blocks[o].t !== 'mast') break; gap++; }
    s.top = B.bt.sail === 'lateen' ? K.h : .3 + Math.max(0, K.h - gap - .2); s.bot = B.bt.sail === 'lateen' ? -.1 : s.top - K.h;
    s.col = [b]; for (let d = 1; d < 9; d++) for (const g of [-d, d]) { const o = at.get(c[0] + ',' + (c[1] + g) + ',' + c[2]); if (o !== undefined && RIG(sim.blocks[o]) && c[1] + g + .5 >= c[1] + s.bot && c[1] + g - .5 <= c[1] + s.top) s.col.push(o); }
  }
  // the hull blocks the rigging pulls on: up to 24, spread along the ship
  const H = (hull.length ? hull : sails).slice().sort((a, b) => { const p = C.get(a), q = C.get(b); return p[0] - q[0] || p[2] - q[2] || p[1] - q[1]; }), step = Math.max(1, H.length / 24);
  R.H = []; for (let x = 0; x < H.length; x += step) R.H.push(H[Math.floor(x)]);
  // shrouds to both sides, and stays fore and aft, from the top of every mast
  if (hull.length > 3) for (const [, t] of tops) {
    const c = C.get(t), best = (ok, score) => { let w = -1, ws = -1e9; for (const b of hull) { const q = C.get(b); if (q[1] >= c[1] - 1 || !ok(q)) continue; const s = score(q); if (s > ws) { ws = s; w = b; } } return w; };
    if (c[1] - Math.min(...hull.map(b => C.get(b)[1])) < 3) continue;
    for (const sd of [-1, 1]) for (const di of [-1, 1]) { const w = best(q => q[0] === c[0] + di && (q[2] - c[2]) * sd > 0, q => (q[2] - c[2]) * sd * 10 + q[1]); if (w >= 0) R.stays.push([t, 0, .4, 0, w, 0, .5, sd * .45]); }
    const f = best(q => q[0] > c[0] + 1, q => q[0] * 10 + q[1] - Math.abs(q[2] - c[2]) * 20), a = best(q => q[0] < c[0] - 1, q => -q[0] * 10 + q[1] - Math.abs(q[2] - c[2]) * 20);
    if (f >= 0) R.stays.push([t, 0, .45, 0, f, .4, .5, 0]); if (a >= 0) R.stays.push([t, 0, .45, 0, a, -.4, .5, 0]);
  }
  return R;
}

// ---------- pushing on a hull ----------
// Forces are worked out once a frame into a flat list [node, fx, fy, fz] that the substeps only add on.
function addF(Q, i, x, y, z) {
  if (Q.n >= Q.idx.length) { const a = new Int32Array(Q.n * 2), f = new Float32Array(Q.n * 6); a.set(Q.idx); f.set(Q.f); Q.idx = a; Q.f = f; }
  const o = Q.n * 3; Q.idx[Q.n++] = i; Q.f[o] = x; Q.f[o + 1] = y; Q.f[o + 2] = z;
}
// the push F and moment T (about c) as forces on the hull sample: the same rigid load, spread by mass
function rigid(sim, Q, H, c, F, T) {
  let M = 0, x = 0, y = 0, z = 0; const nm = sim.nm, px = sim.px, py = sim.py, pz = sim.pz;
  for (const b of H) { const B = sim.blocks[b]; if (B.dead) continue; for (const i of B.n) { const m = nm[i]; M += m; x += m * px[i]; y += m * py[i]; z += m * pz[i]; } }
  if (!M) return; x /= M; y /= M; z /= M;
  // moment about the sample's own centre
  const rx = c[0] - x, ry = c[1] - y, rz = c[2] - z, tx = T[0] + ry * F[2] - rz * F[1], ty = T[1] + rz * F[0] - rx * F[2], tz = T[2] + rx * F[1] - ry * F[0];
  let a = 1e-3 * M, d = a, f = a, b2 = 0, c2 = 0, e = 0;   // inertia, with a little added so a one-block-wide hull still has some
  for (const b of H) { const B = sim.blocks[b]; if (B.dead) continue; for (const i of B.n) { const m = nm[i], X = px[i] - x, Y = py[i] - y, Z = pz[i] - z; a += m * (Y * Y + Z * Z); d += m * (X * X + Z * Z); f += m * (X * X + Y * Y); b2 -= m * X * Y; c2 -= m * X * Z; e -= m * Y * Z; } }
  const A = d * f - e * e, B1 = c2 * e - b2 * f, C1 = b2 * e - c2 * d, D = a * A + b2 * B1 + c2 * C1; if (!(Math.abs(D) > 1e-9)) return;
  const wx = (A * tx + B1 * ty + C1 * tz) / D, wy = (B1 * tx + (a * f - c2 * c2) * ty + (b2 * c2 - a * e) * tz) / D, wz = (C1 * tx + (b2 * c2 - a * e) * ty + (a * d - b2 * b2) * tz) / D;
  const ax = F[0] / M, ay = F[1] / M, az = F[2] / M;
  for (const b of H) { const B = sim.blocks[b]; if (B.dead) continue; for (const i of B.n) { const m = nm[i], X = px[i] - x, Y = py[i] - y, Z = pz[i] - z; addF(Q, i, m * (ax + wy * Z - wz * Y), m * (ay + wz * X - wx * Z), m * (az + wx * Y - wy * X)); } }
}

// ---------- one sail ----------
Naval.on('block', (sim, B) => {
  if (B.bt.sail) B.sl = {hoist: 1, ang: .4, bel: 1, luff: 0, load: 0, wear: 0, torn: false, beta: 180, side: 1, F: [0, 0, 0], ce: [0, 0, 0], top: .3, bot: -3.7, col: []};
  if (B.bt.moor) B.an = {st: 0, p: [0, 0, 0], S: 0, H: 0};
  // slim spars: they catch little wind, shelter nothing and make little fuss in the water
  if (RIG(B) && !B.ghost) { B.cdF = [.07, .07, .07, .07, .07, .07]; B.cdR = B.cdF; B.farea = [0, 0, 0, 0, 0, 0]; }
});
// the wind on a sail in its own axes: sets beta (0 dead ahead .. 180 dead astern), side (which side is downwind), the trim
// and the state the model draws from. Returns the force in s.F at s.ce.
const _v = [0, 0, 0];
function sailStep(sim, B, b, W, want, dt) {
  const s = B.sl, K = SAIL[B.bt.sail], F = s.F; sim.basis(b); sim.blockVel(b, _v);
  s.hoist += clamp(want - s.hoist, -dt * .45, dt * .45);
  const o = b * 9, X = sim.bax, xx = X[o], xy = X[o + 1], xz = X[o + 2], yx = X[o + 3], yy = X[o + 4], yz = X[o + 5], zx = X[o + 6], zy = X[o + 7], zz = X[o + 8], c = sim.bc, o3 = b * 3;
  const mid = B.bt.sail === 'lateen' ? K.h * .4 * s.hoist : s.top - K.h * .5 * s.hoist, ce = s.ce;
  ce[0] = c[o3] + yx * mid; ce[1] = c[o3 + 1] + yy * mid; ce[2] = c[o3 + 2] + yz * mid;
  F[0] = F[1] = F[2] = 0;
  let wx = W[0] - _v[0], wy = W[1] - _v[1], wz = W[2] - _v[2];
  s.aw = [wx, wz];
  const up = wx * yx + wy * yy + wz * yz; wx -= up * yx; wy -= up * yy; wz -= up * yz;   // wind along the mast does nothing: a heeled boat spills it
  const V = Math.hypot(wx, wy, wz), f = wx * xx + wy * xy + wz * xz, l = wx * zx + wy * zy + wz * zz;
  s.beta = V > .3 ? Math.atan2(Math.abs(l), -f) / rad : s.beta; if (Math.abs(l) > .12 * V + .05) s.side = l > 0 ? 1 : -1;
  // trim: a boom out to leeward, a yard braced round square to the wind it wants
  const tr = B.bt.sail === 'lateen' ? clamp(s.beta * .5 - 2, 5, 82) : clamp((180 - s.beta) * .52, 0, 56);
  s.ang += clamp(s.side * tr * rad - s.ang, -dt * 1.7, dt * 1.7); s.bel += clamp(s.side - s.bel, -dt * 3.5, dt * 3.5);
  const rh = sim.rho * Math.exp(-Math.max(0, ce[1]) / 8500), q = .5 * rh * V * V; s.q = q; s.V = V;
  // under water it catches nothing
  const half = K.h * .5 * s.hoist, dry = sim.water > -1e8 ? clamp((ce[1] + half - sim.seaAt(ce[0], ce[2])) / (2 * half + .1), 0, 1) : 1; s.dry = dry;
  const set = dry < .5 ? 0 : s.hoist * dry, lf = s.beta < K.lim && q > 1.5 && set > .1 ? 1 : 0;
  s.luff += (lf - s.luff) * Math.min(1, dt * 4); s.load += ((lf ? .15 : 1) * q - s.load) * Math.min(1, dt * 4);
  const A = B.bt.sA * SAIL.gain * (s.torn ? .08 : 1) * set, cl = look(K.cl, s.beta), cd = look(K.cd, s.beta); s.A = B.bt.sA * SAIL.gain * set * (s.torn ? 0 : 1);
  if (V < .2 || !A) return 0;
  // drag along the wind, lift square to it on the side that has some forward in it
  let Lx = yy * wz - yz * wy, Ly = yz * wx - yx * wz, Lz = yx * wy - yy * wx; if (Lx * xx + Ly * xy + Lz * xz < 0) { Lx = -Lx; Ly = -Ly; Lz = -Lz; }
  const k = q * A / V; F[0] = k * (cl * Lx + cd * wx); F[1] = k * (cl * Ly + cd * wy); F[2] = k * (cl * Lz + cd * wz);
  return q * A;
}
function tear(sim, B, s) {
  s.torn = true; Naval.emit(sim, 'sailluff', s.ce, {torn: 1, mine: B.sid === sim.player ? 1 : 0, n: B.bt.n});
  for (let k = 0; k < 6; k++) sim.puff(s.ce[0], s.ce[1], s.ce[2], 'cloud', (Math.random() - .5) * 5, Math.random() * 2, (Math.random() - .5) * 5, .5, 1);
}

// ---------- once a frame: every vessel ----------
Naval.on('world', (sim, cells, opts) => {
  const P = Naval.st(sim).parts;
  if (P.sail) sim.boat = true;
  // a lifeboat is a seat, but not the one you start in
  if (sim.ref >= 0 && sim.blocks[sim.ref].bt.life) { const h = sim.structs[sim.player].blocks.find(b => { const B = sim.blocks[b]; return !B.bt.life && (B.t === 'cockpit' || B.bt.seat); }); if (h !== undefined) { sim.seatPref = h; sim.ref = h; } }
});
Naval.on('frame', (sim, dt) => {
  const N = Naval.st(sim), P = N.parts, Q = state(sim); Q.n = 0;
  if (P.sail || P.moor || P.life) for (const S of sim.structs) if (S && S.blocks.length && (S.player || S.foe) && !S.ghost) vessel(sim, S, Q, dt);
  if (P.slight) for (const b of P.slight) { const B = sim.blocks[b]; if (!B.dead && !B.ghost) swing(sim, B, b, dt); }
});
Naval.on('forces', sim => {
  const Q = sim.nav && sim.nav.sail; if (!Q || !Q.n) return;
  const I = Q.idx, f = Q.f, fx = sim.fx, fy = sim.fy, fz = sim.fz;
  for (let k = 0, o = 0; k < Q.n; k++, o += 3) { const i = I[k]; fx[i] += f[o]; fy[i] += f[o + 1]; fz[i] += f[o + 2]; }
});
function vessel(sim, S, Q, dt) {
  const mine = S.id === sim.player, R = rigOf(sim, S.id), P = Naval.st(sim).parts; if (!R.n) return;
  const F = [0, 0, 0], T = [0, 0, 0], o = Naval.body(sim, S.id); if (!o) return; const c = o.c;
  const push = (f, p, k) => { const x = f[0] * k, y = f[1] * k, z = f[2] * k, rx = p[0] - c[0], ry = p[1] - c[1], rz = p[2] - c[2]; F[0] += x; F[1] += y; F[2] += z; T[0] += ry * z - rz * y; T[1] += rz * x - rx * z; T[2] += rx * y - ry * x; };
  let any = false;
  if (R.sails.length) {
    const calm = sim.wind, W = sailWind(sim); if (mine && W !== calm) sim.wind = W.slice();   // flags, smoke and spray go with it
    const want = S.foe ? (S.foe.thr > .05 ? 1 : S.foe.thr < -.05 ? 0 : S.foe.thr === undefined ? 1 : 0) : Q.set[S.id] === undefined ? 1 : Q.set[S.id];
    let press = 0, up = null;
    for (const b of R.sails) {
      const B = sim.blocks[b]; if (B.dead) continue; const s = B.sl, qa = sailStep(sim, B, b, W, want, dt), K = SAIL[B.bt.sail];
      if (!up) { const a = b * 9; up = [sim.bax[a + 3], sim.bax[a + 4], sim.bax[a + 5]]; }
      if (!qa) continue; any = true; press += s.torn ? 0 : qa;
      push(s.F, s.ce, 1 - SAIL.mast);
      let n = 0; for (const x of s.col) if (alive(sim, x)) n++;
      const k = SAIL.mast / (n * 8); for (const x of s.col) if (alive(sim, x)) for (const i of sim.blocks[x].n) addF(Q, i, s.F[0] * k, s.F[1] * k, s.F[2] * k);
      // a gale tears it, sooner with more of it up
      const over = s.q * s.dry * (.45 + .55 * s.hoist) / K.rip; if (!s.torn && s.hoist > .15 && !(sim.inv && mine)) { s.wear = Math.max(0, s.wear + dt * (over > 1 ? (over - 1) * 2 + .15 : -.05)); if (s.wear > 1) tear(sim, B, s); }
      if (s.luff > .6 && !s.lf) { s.lf = 1; if (sim.time - Q.luffT > 2.5) { Q.luffT = sim.time; Naval.emit(sim, 'sailluff', s.ce, {mine: mine ? 1 : 0}); } } else if (s.luff < .25) s.lf = 0;
    }
    if (up) {
      // the crew balances the sails, so she doesn't spin round her mast: only a little of that moment is left. Backing the
      // jib or easing the main turns her instead, even with no rudder (and helps one through a tack)
      const ty = T[0] * up[0] + T[1] * up[1] + T[2] * up[2], I = sim.input, st = S.foe ? clamp(+S.foe.helm || 0, -1, 1) : mine ? clamp(I.steer + (I.yaw || 0), -1, 1) : 0;
      const k = -.9 / (1 - SAIL.mast) * ty - st * SAIL.helm * press * R.L; T[0] += up[0] * k; T[1] += up[1] * k; T[2] += up[2] * k;
    }
  }
  if (P.moor) for (const b of P.moor) { const B = sim.blocks[b]; if (!B.dead && B.sid === S.id && B.an.st) { moorStep(sim, B, b, o, dt, push, Q); any = true; } }
  if (P.life) lifeStep(sim, S, R, o, Q, dt, mine);
  if (any && sim.awakeS[S.id]) rigid(sim, Q, R.H, c, F, T); else if (any) sim.wake(S.id);
}
Naval.on('level', (s, B) => B.sl ? Math.round(clamp(B.sl.hoist, 0, 1) * 15) + (B.sl.torn ? 16 : 0) : B.an ? (B.an.st ? 1 : 0) : B.bt.nlight ? side(s, B, s.blocks.indexOf(B)) : undefined);
Naval.on('ghostLevel', (sim, B, b, lv) => {
  if (B.sl) { B.sl.hoist = (lv & 15) / 15; B.sl.torn = lv > 15; }
  else if (B.bt.nlight) B.nsd = lv < 3 ? lv : 0;
  else if (B.an) {   // a friend's anchor: straight to the bottom under where it was let go
    if (lv && !B.an.st) { const p = Naval.pos(sim, b); B.an.st = 2; B.an.p = [p[0], sim.ground ? sim.terrain.h(p[0], p[2]) : p[1] - 20, p[2]]; B.an.S = (p[1] - B.an.p[1]) * 1.25 + 14; B.an.H = 1500; }
    else if (!lv) B.an.st = 0;
  }
});

// sails up and down, in thirds: furled, reefed, full
const SETS = [0, .5, 1], SETN = ['Sails furled', 'Sails reefed', 'Full sail'];
const setOf = s => { const v = state(s).set[s.player]; return v === undefined ? 2 : SETS.indexOf(v); };
const setSail = (s, d) => { const n = clamp(setOf(s) + d, 0, 2); if (n !== setOf(s)) { state(s).set[s.player] = SETS[n]; Naval.toast(SETN[n]); } };
Naval.action({id: 'sailup', label: s => setOf(s) === 0 ? 'Set reefed sail' : 'Full sail', key: 'PageUp', cap: 'PgUp', when: s => Naval.has(s, 'sail') && setOf(s) < 2, press(s) { setSail(s, 1); Naval.updateActs(); }});
Naval.action({id: 'saildn', label: s => setOf(s) === 2 ? 'Reef sails' : 'Furl sails', key: 'PageDown', cap: 'PgDn', when: s => Naval.has(s, 'sail') && setOf(s) > 0, press(s) { setSail(s, -1); Naval.updateActs(); }});

// ---------- the anchor ----------
// The chain is a catenary: the horizontal pull H that makes a chain of weight w and length S, hung over a drop Y, reach X.
// Slack chain lies on the bottom and pulls gently; the further she lies back, the more of it lifts and the harder it holds.
function chain(w, Y, S, X) {
  if (X <= S - Y || S <= Y) return S <= Y ? {H: MOOR.k * Math.max(0, Math.hypot(X, Y) - S), a: 0, s: S} : {H: 0, a: 0, s: Y};
  const af = (S * S - Y * Y) / (2 * Y), reach = a => S - Math.sqrt(Y * Y + 2 * Y * a) + a * Math.acosh(1 + Y / a), Xf = reach(af);
  if (X >= Xf) return {H: w * af + MOOR.k * (X - Xf), a: af, s: S};
  let lo = 0, hi = af; for (let k = 0; k < 22; k++) { const m = (lo + hi) / 2; if (reach(m) < X) lo = m; else hi = m; }
  return {H: w * lo, a: lo, s: Math.sqrt(Y * Y + 2 * Y * lo)};
}
function moorStep(sim, B, b, o, dt, push, Q) {
  const A = B.an, p = A.p, c = Naval.pos(sim, b), bed = sim.ground ? sim.terrain.h(p[0], p[2]) : -1e9, w = clamp(o.M * .03, 60, 360); A.w = w;
  let dx = p[0] - c[0], dz = p[2] - c[2], X = Math.hypot(dx, dz), Y = Math.max(.5, c[1] - p[1]); A.H = 0;
  if (A.st === 1) {   // falling
    const wet = p[1] < sim.seaAt(p[0], p[2]); A.vy = Math.min(wet ? MOOR.fall : 40, (A.vy || 0) + 9.8 * dt); if (wet && !A.spl) { A.spl = 1; for (let k = 0; k < 14; k++) sim.puff(p[0], sim.water + .1, p[2], 'splash', (Math.random() - .5) * 3, 2 + Math.random() * 3, (Math.random() - .5) * 3, .4, .9); }
    p[1] -= A.vy * dt; A.S = Math.hypot(X, c[1] - p[1]) + .5;
    if (p[1] <= bed) { p[1] = bed; A.st = 2; A.S = Math.max(A.S, Y); Naval.emit(sim, 'anchor', p, {k: 'bite', mine: B.sid === sim.player ? 1 : 0}); }
    else if (A.S > MOOR.max) { A.st = 3; if (B.sid === sim.player) Naval.toast('Too deep here: the anchor didn\'t reach the bottom'); }
    return;
  }
  if (A.st === 3) {   // weighing: heave her up over it, then break it out
    const T = A.T || 0; if (T < MOOR.windlass) A.S = Math.max(1, A.S - dt * (MOOR.haul + A.S * .03));
    if (A.S < Y + 1.5 || p[1] > bed + .5) {
      const d = Math.hypot(X, c[1] - p[1]), v = 5 + d * .12, k = Math.min(1, v * dt / Math.max(.1, d)); p[0] -= dx * k; p[1] += (c[1] - p[1]) * k; p[2] -= dz * k; A.S = d; A.T = 0;
      if (p[1] < bed) p[1] = bed; if (d < 1.4) { A.st = 0; Naval.emit(sim, 'anchor', c, {k: 'home'}); }
      return;
    }
  } else {   // veer enough chain to lie flat at the anchor: about five times the depth inshore, less where it's deep
    const want = Math.min(MOOR.max, Y * (1.18 + 2.2 / (1 + Y * .12)) + 8); if (A.S < want) A.S = Math.min(want, A.S + 11 * dt);
    p[1] = bed;
  }
  const q = chain(w, Y, A.S, X); if (X < .05) return; const ux = dx / X, uz = dz / X;
  // damp only while it pulls: the chain dragging through mud and water
  let H = q.H; const away = -(o.v[0] * ux + o.v[2] * uz); if (H > 0) H = Math.max(0, H + clamp(away * o.M * .35, -H, .4 * MOOR.hold));
  // past its hold the anchor ploughs along the bottom after her
  A.drag = false; if (q.H > MOOR.hold) { const m = Math.min(X, (q.H - MOOR.hold) / MOOR.k + .02, 4 * dt + .001); p[0] -= ux * m; p[2] -= uz * m; A.drag = true; A.moved = (A.moved || 0) + m; if (A.moved > 1.5 && sim.time - (A.dt || -99) > 12) { A.dt = sim.time; Naval.emit(sim, 'anchor', c, {k: 'drag', mine: B.sid === sim.player ? 1 : 0}); } }
  H = Math.min(H, MOOR.hold * 1.05); A.H = H; A.a = q.a; A.T = H + w * Y;
  const V = Math.min(w * q.s, o.M * sim.g * .1), f = [ux * H, -V, uz * H]; push(f, c, .75);
  for (const i of B.n) addF(Q, i, f[0] / 32, f[1] / 32, f[2] / 32);
}
const moors = s => Naval.parts(s, 'moor', s.player), down = s => moors(s).some(b => { const a = s.blocks[b].an; return a.st === 1 || a.st === 2; });
Naval.action({id: 'anchor', label: s => down(s) ? 'Weigh anchor' : 'Drop anchor', key: 'Backslash', cap: '\\', when: s => Naval.has(s, 'moor') && s.ground, on: down,
  badge: s => { let m = 0; for (const b of moors(s)) { const a = s.blocks[b].an; if (a.st) m = Math.max(m, a.S); } return m ? Math.round(m) + ' m' : ''; },
  press(s) { Naval.anchor(s, s.player, !down(s)); }});
// let go or weigh every anchor of a vessel (computer-run ships can call it too)
Naval.anchor = (s, sid, drop) => {
  for (const b of Naval.parts(s, 'moor', sid)) {
    const B = s.blocks[b], A = B.an, p = Naval.pos(s, b);
    if (drop && A.st === 0) { A.st = 1; A.p = [p[0], p[1] - .6, p[2]]; A.vy = 0; A.spl = 0; A.moved = 0; A.S = 1; Naval.emit(s, 'anchor', p, {k: 'drop'}); }
    else if (drop && A.st === 3) A.st = 2;
    else if (!drop && (A.st === 1 || A.st === 2)) { A.st = 3; Naval.emit(s, 'anchor', p, {k: 'weigh'}); }
  }
};

// ---------- searchlight, horn, lights ----------
function swing(sim, B, b, dt) {
  const D = DIRS[(B.rot | 0) % 6], rest = sim.localDir(b, D[0], D[1], D[2], [0, 0, 0]), p = Naval.pos(sim, b); let t = null;
  if (B.sid === sim.player) { const L = sim.lock; if (L && L.sid >= 0 && L.c) t = L.c; }
  else if (sim.structs[B.sid] && sim.structs[B.sid].foe) { const c = sim.com; if (Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) < 500) t = c; }
  let w = t ? v3n([t[0] - p[0], t[1] - p[1], t[2] - p[2]]) : v3n(rest.slice()); if (!B.aim) B.aim = v3n(rest.slice());
  const a = B.aim, dt2 = a[0] * w[0] + a[1] * w[1] + a[2] * w[2]; if (dt2 < -.98) w = v3n([-a[2], .1, a[0]]);   // the long way round, not through itself
  const an = Math.acos(clamp(dt2, -1, 1)), k = an < 1e-3 ? 1 : Math.min(1, 1.3 * dt / an); B.aim = v3n([a[0] + (w[0] - a[0]) * k, a[1] + (w[1] - a[1]) * k, a[2] + (w[2] - a[2]) * k]);
}
const honk = (sim, p, big, sid) => Naval.emit(sim, 'horn', p, {big, sid});
let honkT = -9;
Naval.action({id: 'horn', label: 'Horn', key: 'Insert', cap: 'Ins', when: s => Naval.has(s, 'horn'), press(s) {
  if (Math.abs(s.time - honkT) < 1) return; honkT = s.time;
  const p = Naval.pos(s, Naval.parts(s, 'horn', s.player)[0]), o = Naval.body(s, s.player), big = Math.round(clamp((o ? o.M : 0) / 60000, 0, 1) * 10) / 10;   // the bigger the ship the deeper the note
  honk(s, p, big, s.player); Naval.send(s, 'horn', p, {b: big});
}});
Naval.on('net', (sim, kind, p, d, who) => {
  if (kind !== 'horn' || !Array.isArray(p) || p.length < 3 || !p.every(x => typeof x === 'number' && isFinite(x))) return;
  const H = state(sim).horns || (state(sim).horns = {}); if (sim.time - (H[who.sid] === undefined ? -9 : H[who.sid]) < .8) return; H[who.sid] = sim.time;
  honk(sim, p, typeof d.b === 'number' && isFinite(d.b) ? clamp(d.b, 0, 1) : 0, who.sid);
});
// 1 port (red), 2 starboard (green), 0 amidships (white)
function side(sim, B, b) {
  if (B.ghost) return B.nsd || 0; if (B.nsd !== undefined) return B.nsd;
  const S = sim.structs[B.sid]; if (!S) return 0; const R = rigOf(sim, B.sid), d = B.gk - R.mid; return B.nsd = d < -.6 ? 1 : d > .6 ? 2 : 0;
}

// ---------- the lifeboat ----------
Object.assign(BT.lifeboat, {seat: 1});
// a block lets go of its ship and becomes a vessel of its own
function cutLoose(sim, b) {
  const B = sim.blocks[b], S = sim.structs[B.sid], sid = sim.newStruct(), T = sim.structs[sid];
  for (const l of B.welds) if (!(sim.lf[l] & LF_BROKEN)) { sim.lf[l] |= LF_BROKEN; sim.nbroken++; }
  T.fam = S.fam === undefined ? B.sid : S.fam; T.splitT = S.splitT = sim.time; T.blocks.push(b); S.blocks = S.blocks.filter(x => x !== b);
  const old = B.sid; B.sid = sid; for (const i of B.n) { sim.ns[i] = sid; sim.vy[i] += 1.5; }
  sim.expDirty.add(old); sim.expDirty.add(sid); sim.dirtyAct = true; sim.dirtyS = true; return sid;
}
// going down: four fifths of the hull under for two seconds. A submarine under water is only sinking if it's flooded too
function sinking(sim, S, R, dt) {
  if ((S._sinkC = (S._sinkC || 0) - dt) > 0) return false; S._sinkC = .2;
  if (S.sunk) return true;
  let n = 0, u = 0, fl = 0, sub = false;
  for (const b of R.hull) { const B = sim.blocks[b]; if (B.dead || B.bt.life) continue; n++; if (B.bt.bal) sub = true; if (B.flood > .5) fl++; const i = B.n[0], j = B.n[7]; if (sim.depthAt((sim.px[i] + sim.px[j]) / 2, (sim.py[i] + sim.py[j]) / 2, (sim.pz[i] + sim.pz[j]) / 2) > .35) u++; }
  S._sinkT = n > 1 && u / n > .8 && (!sub || S.sinking || fl / n > .35) ? (S._sinkT || 0) + .2 : 0; return S._sinkT >= 2;
}
function lifeStep(sim, S, R, o, Q, dt, mine) {
  if (!(sim.water > -1e8)) return;
  const L = Naval.parts(sim, 'life', S.id); if (!L.length) return;
  if (R.n > L.length) {
    if (!sinking(sim, S, R, dt)) return;
    const ids = L.map(b => cutLoose(sim, b)); S._rig = null;
    if (mine && sim.adoptStruct(ids[0])) { state(sim).set[sim.player] = 1; Naval.emit(sim, 'sinking', o.c, {life: 1}); Naval.toast('Your ship is going down: you got away in the lifeboat. Row with W/S and A/D.'); if (Naval.updateActs) Naval.updateActs(); }
    return;
  }
  // on its own: rows slowly, and always comes back upright
  const b = L[0], B = sim.blocks[b]; sim.basis(b); const a = b * 9, X = sim.bax, wet = sim.wetOf(b); if (wet <= 0) return;
  const I = sim.input, dr = mine ? clamp(I.drive || 0, -1, 1) : 0, st = mine ? clamp(I.steer || 0, -1, 1) : 0, F = 300 * dr, T = [X[a + 5] * 700, -st * 130, -X[a + 3] * 700];
  if (dr || st) sim.wake(S.id);
  let hx = X[a], hz = X[a + 2]; const h = Math.hypot(hx, hz) || 1; hx /= h; hz /= h;
  rigid(sim, Q, [b], [sim.bc[b * 3], sim.bc[b * 3 + 1], sim.bc[b * 3 + 2]], [hx * F, 0, hz * F], T);
}

// ---------- drawing ----------
let shared = null;
function art() {
  if (shared) return shared;
  // sailcloth: sewn panels, with a row of reef points
  const cloth = (rows, stripes) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
    if (stripes) { g.fillStyle = 'rgba(255,255,255,1)'; g.fillRect(0, 0, 256, 256); }
    for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(90,80,60,${Math.random() * .035})`; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 14, 1); }
    g.strokeStyle = 'rgba(80,70,50,.28)'; g.lineWidth = 1.5; for (let k = 1; k < rows; k++) { const y = k * 256 / rows; g.beginPath(); if (stripes) { g.moveTo(y, 0); g.lineTo(y, 256); } else { g.moveTo(0, y); g.lineTo(256, y); } g.stroke(); }
    if (!stripes) { g.fillStyle = 'rgba(70,60,40,.55)'; for (let k = 0; k < 14; k++) g.fillRect(9 + k * 18, 92, 2, 9); }
    g.strokeStyle = 'rgba(80,70,50,.4)'; g.lineWidth = 5; g.strokeRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
  };
  const halo = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.18, 'rgba(255,255,255,.55)'); r.addColorStop(.5, 'rgba(255,255,255,.12)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  return shared = {cloth: cloth(8), balloon: cloth(8, true), halo, mats: new Map(), sails: [], halos: {}};
}
const PORT = 0xff3326, STBD = 0x2bff6a, WHITE = 0xfff3d6;
function sailMat(B) {
  const A = art(), kind = B.bt.sail, col = B.paint && PAINTS[B.paint] ? PAINTS[B.paint] : B.bt.col, k = (kind === 'spin' ? 's' : 'c') + col; let m = A.mats.get(k);
  // canvas glows a little with the light behind it
  if (!m) { const c = new THREE.Color(col); m = new THREE.MeshStandardMaterial({color: kind === 'spin' ? 0xffffff : c, map: kind === 'spin' ? A.balloon : A.cloth, vertexColors: kind === 'spin', roughness: .92, metalness: 0, side: THREE.DoubleSide, emissive: c, emissiveIntensity: .1}); A.mats.set(k, m); }
  return m;
}
const NU = 10, NV = 9;
function clothGeo(B) {
  const g = new THREE.PlaneGeometry(1, 1, NU, NV); g.attributes.position.setUsage(THREE.DynamicDrawUsage); g.attributes.normal.setUsage(THREE.DynamicDrawUsage);
  if (B.bt.sail === 'spin') {   // gores in two colours
    const c = new THREE.Color(B.paint && PAINTS[B.paint] ? PAINTS[B.paint] : B.bt.col), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const u = i % (NU + 1), w = (Math.floor(u / 2) % 2) === 1; a[i * 3] = w ? .95 : c.r; a[i * 3 + 1] = w ? .95 : c.g; a[i * 3 + 2] = w ? .95 : c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 11); return g;
}
// where the cloth is now: row v from the head (or yard) down to the foot, u across it
function shapeSail(o, B, t) {
  const s = B.sl, K = SAIL[B.bt.sail], kind = B.bt.sail, p = o.cloth.geometry.attributes.position, a = p.array, h = Math.max(.02, s.hoist), full = clamp(Math.sqrt(s.load / 45), 0, 1.25), ph = o.b * 1.7;
  const ca = Math.cos(s.ang), sa = Math.sin(s.ang), fl = s.luff * .26 + (s.torn ? .3 : 0) + .012; let k = 0;
  for (let j = 0; j <= NV; j++) {
    const v = j / NV;
    for (let i = 0; i <= NU; i++, k += 3) {
      const u = i / NU; let y, along, out, c;
      if (kind === 'lateen') {   // luff up the mast, boom along the foot, a curved leech
        const e = 1 - v; c = K.w * Math.pow(1 - e, .8) + .18; along = .12 + u * c; y = s.bot + e * K.h * h - .12 * u * (1 - u) * (v > .95 ? 1 : 0);
        out = s.bel * full * .13 * c * Math.sin(Math.PI * Math.pow(u, .72)) * (.35 + .65 * Math.sin(Math.PI * clamp(e * .85 + .12, 0, 1)));
        out += fl * u * (.4 + e) * (Math.sin(t * 11 - u * 7 + v * 3 + ph) + .5 * Math.sin(t * 19 - u * 11 + ph));
        out += sa > 0 ? .02 : -.02; a[k] = -ca * along + sa * out; a[k + 1] = y; a[k + 2] = sa * along + ca * out; continue;
      }
      const m = u * 2 - 1;
      if (kind === 'square') {   // hangs from the yard, a little wider at the foot, the foot arched up
        c = K.w * .5 * (.92 + .08 * v) * (1 - .05 * full * Math.sin(Math.PI * v)); along = m * c; y = s.top - v * K.h * h + (v > .5 ? .3 * (1 - m * m) * (v - .5) * 2 * h : 0);
        out = .16 + full * .95 * h * Math.sin(Math.PI * Math.min(1, v * .8 + .02)) * (1 - .75 * m * m) + full * .25 * v;
      } else {   // a balloon: round shoulders, then in to the two clews
        const w = v < .55 ? Math.sin(clamp(v / .55, 0, 1) * Math.PI / 2) : 1 - .16 * (v - .55) / .45; c = K.w * .5 * (.06 + .94 * w) * (.8 + .2 * Math.min(1, full)); along = m * c; y = s.top - v * K.h * h + (v > .6 ? .7 * (1 - m * m) * (v - .6) / .4 * h : 0);
        out = .3 + full * 2.5 * Math.sin(Math.PI * clamp(v * .78 + .1, 0, 1)) * (1 - .72 * m * m) + .5 * v;
      }
      out += fl * (.3 + v) * (Math.sin(t * 8 - v * 6 + u * 9 + ph) + .5 * Math.sin(t * 15 + u * 13 - v * 4 + ph));
      a[k] = ca * out - sa * along; a[k + 1] = y; a[k + 2] = sa * out + ca * along;
    }
  }
  p.needsUpdate = true; o.cloth.geometry.computeVertexNormals();
}
function sailModel(o, B, kit) {
  const {M, G, mk, body, PI} = kit, g = o.g, A = art(), kind = B.bt.sail, K = SAIL[kind], wood = wooden(kit), s = B.sl;
  o.frame = 'block'; o.pole = mk(g, G.cyl, wood, [0, 0, 0], [.1, 1, .1]); mk(g, G.cyl, M.gun, [0, 0, 0], [.15, .1, .15]);
  o.sp = new THREE.Group(); g.add(o.sp);
  if (kind === 'lateen') { mk(o.sp, G.cyl, wood, [-K.w / 2 - .05, 0, 0], [.065, K.w + .3, .065], [0, 0, PI / 2]); o.roll = mk(o.sp, G.cyl, sailMat(B), [-K.w / 2, .14, 0], [.15, K.w * .92, .15], [0, 0, PI / 2]); mk(o.sp, G.sph, M.gun, [-K.w - .2, 0, 0], [.08, .08, .08]); }
  else {
    const L = kind === 'square' ? K.w + .5 : 1.2; mk(o.sp, G.cyl, wood, [.12, 0, 0], [kind === 'square' ? .09 : .05, L, .09], [PI / 2, 0, 0]);
    if (kind === 'square') for (const z of [-1, 1]) mk(o.sp, G.cyl, M.gun, [.12, 0, z * (L / 2 - .1)], [.1, .1, .1], [PI / 2, 0, 0]);
    o.roll = mk(o.sp, G.cyl, sailMat(B), [.12, kind === 'square' ? .1 : -.7, 0], kind === 'square' ? [.17, K.w * .94, .17] : [.13, 1.5, .13], kind === 'square' ? [PI / 2, 0, 0] : [0, 0, 0]);
  }
  o.cloth = new THREE.Mesh(clothGeo(B), sailMat(B)); o.cloth.castShadow = true; o.cloth.receiveShadow = true; g.add(o.cloth); A.sails.push(o); o.tick = o.b % 7;
  shapeSail(o, B, 0);
  o.anim = (o, B, sim, dt) => {
    const app = Naval.app, run = app && app.mode === 'run', S = sim.structs[B.sid];
    if (!o.fit || o.fitN !== (S && S._rig && S._rig.n)) { const R = S ? rigOf(sim, B.sid) : null; o.fitN = R && R.n; o.fit = true;   // the pole that carries a sail standing higher than its block
      const lo = -.5, hi = kind === 'lateen' ? K.h + .15 : Math.max(.5, s.top + .25); o.pole.scale.set(.1, hi - lo, .1); o.pole.position.y = (hi + lo) / 2; o.sp.position.y = kind === 'lateen' ? s.bot - .08 : s.top; }
    // a remote player's sails, and a wreck's, trim to the wind here; the builder shows them drawing nicely
    if (!run) { s.ang += (.45 - s.ang) * .1; s.load += (22 - s.load) * .1; s.luff = 0; s.hoist = 1; s.bel = 1; }
    else if (!(S && (S.player || S.foe) && !S.ghost)) { const h = s.hoist; sailStep(sim, B, o.b, sailWind(sim), h, dt || 0); }
    o.sp.rotation.y = kind === 'lateen' ? s.ang : -s.ang;
    const furl = 1 - s.hoist; o.roll.visible = furl > .08; o.cloth.visible = s.hoist > .04 && !(run && s.dry === 0 && B.ghost); const rr = kind === 'spin' ? .13 : .07 + .12 * Math.sqrt(furl); o.roll.scale.x = rr; o.roll.scale.z = rr;
    if (!o.cloth.visible) return;
    if (s.torn && !o.rag) { o.rag = true; const I = o.cloth.geometry.index.array, keep = []; for (let q = 0; q < I.length; q += 6) { const row = Math.floor(q / 6 / NU), col = (q / 6) % NU; if (Math.abs(Math.sin(row * 12.9 + col * 78.2 + o.b)) > .3 + .5 * row / NV) for (let e = 0; e < 6; e++) keep.push(I[q + e]); } o.cloth.geometry.setIndex(keep); }
    const cam = Naval.view.camera.position, k = o.b * 3, d = Math.hypot(sim.bc[k] - cam.x, sim.bc[k + 1] - cam.y, sim.bc[k + 2] - cam.z);
    if (d < 140 || (d < 500 && ++o.tick % 6 === 0)) shapeSail(o, B, sim.time);
  };
}
let woodM = null; const wooden = kit => woodM || (woodM = kit.std(0x9a6b3c, .75, .02));
for (const k of ['sqsail', 'lateen', 'spinnaker']) Naval.models[k] = sailModel;
Naval.models.mast = (o, B, kit) => {
  const {M, G, mk, body} = kit, g = o.g; o.frame = 'block'; mk(g, G.cyl, body(B, wooden(kit)), [0, 0, 0], [.15, 1, .15]); for (const y of [-.34, .34]) mk(g, G.cyl, M.gun, [0, y, 0], [.165, .06, .165]);
};
// a stockless-looking admiralty anchor, 1 m tall, ring at the top (y 0) and crown at the bottom
function anchorMesh(kit) {
  const {M, G, mk, PI} = kit, g = new THREE.Group(), m = M.gun; mk(g, G.tor, m, [0, -.07, 0], [.08, .08, .08]); mk(g, G.cyl, m, [0, -.5, 0], [.045, .78, .045]); mk(g, G.cyl, m, [0, -.22, 0], [.03, .62, .03], [PI / 2, 0, 0]);
  for (const z of [-.31, .31]) mk(g, G.sph, m, [0, -.22, z], [.05, .05, .05]);
  for (const s of [-1, 1]) { mk(g, G.box, m, [s * .15, -.84, 0], [.36, .08, .08], [0, 0, s * .42]); mk(g, G.box, m, [s * .33, -.68, 0], [.05, .24, .2], [0, 0, -s * .5]); }
  return g;
}
Naval.models.seaanchor = (o, B, kit) => {
  const {M, G, mk, body, PI} = kit, g = o.g, bm = body(B, M.slate); o.frame = 'block';
  mk(g, G.box, M.dark, [0, -.44, 0], [.96, .12, .96]); for (const z of [-.36, .36]) mk(g, G.box, bm, [-.12, -.12, z], [.46, .56, .1]);
  o.drum = mk(g, G.cyl, M.steel, [-.12, .02, 0], [.2, .62, .2], [PI / 2, 0, 0]); for (const z of [-.26, 0, .26]) mk(g, G.tor, M.gun, [-.12, .02, z], [.2, .2, .3]);
  mk(g, G.box, bm, [.3, .1, 0], [.12, .9, .12]); mk(g, G.box, bm, [.38, .5, 0], [.28, .1, .1]);
  o.stock = anchorMesh(kit); o.stock.position.set(.46, .46, 0); o.stock.scale.setScalar(.85); g.add(o.stock);
  o.anim = (o, B, sim, dt) => { o.stock.visible = !B.an.st; const S = B.an.S || 0; if (B.an.st) o.drum.rotation.y += (S - (o.S0 || S)) * 4; o.S0 = S; };
};
Naval.models.navlight = (o, B, kit) => {
  const {M, G, mk, glow} = kit, g = o.g; o.frame = 'block'; const A = art();
  mk(g, G.cyl, M.dark, [0, -.45, 0], [.2, .1, .2]); mk(g, G.cyl, M.gun, [0, -.32, 0], [.08, .2, .08]); o.lamp = mk(g, G.cyl, M.gWarm, [0, -.1, 0], [.12, .24, .12]); mk(g, G.cone, M.gun, [0, .08, 0], [.17, .12, .17]);
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) mk(g, G.box, M.gun, [x * .14, -.1, z * .14], [.02, .28, .02]);
  o.sd = -1; o.anim = (o, B, sim) => {
    const sd = side(sim, B, o.b);
    if (sd !== o.sd) {
      o.sd = sd; const c = [WHITE, PORT, STBD][sd]; o.lamp.material = A.halos['m' + sd] || (A.halos['m' + sd] = glow(c));
      const m = A.halos[sd] || (A.halos[sd] = new THREE.SpriteMaterial({map: A.halo, color: c, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false})); if (o.halo) g.remove(o.halo); o.halo = new THREE.Sprite(m); o.halo.position.y = -.1; g.add(o.halo);
    }
    const V = Naval.view, k = o.b * 3, c = V.camera.position, d = Math.hypot(sim.bc[k] - c.x, sim.bc[k + 1] - c.y, sim.bc[k + 2] - c.z), n = V.tod === 'night' ? 2.4 : V.tod === 'sunset' ? 1.7 : .9; o.halo.scale.setScalar(n * (1 + Math.min(4, d * .012)));   // seen from far off
  };
};
Naval.models.searchlight = (o, B, kit) => {
  const {M, G, mk, cylX, body, turret} = kit, bm = body(B, M.white);
  turret(o, B, (yaw, pitch) => {
    for (const z of [-.33, .33]) mk(yaw, G.box, M.gun, [0, .05, z], [.12, .5, .05]); pitch.position.y = .2;
    cylX(pitch, bm, -.22, .26, .29); cylX(pitch, M.gun, .24, .3, .31); mk(pitch, G.sph, bm, [-.22, 0, 0], [.14, .27, .27]); o.lens = mk(pitch, G.disc, M.gWarm, [.306, 0, 0], [.27, .27, .27], [0, Math.PI / 2, 0]);
    // the beam: additive, fading to nothing along its length
    const L = 90, g = new THREE.CylinderGeometry(4.2, .26, L, 20, 6, true), p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const f = 1 - (p.getY(i) / L + .5), q = f * f * .5; c[i * 3] = q; c[i * 3 + 1] = q * .96; c[i * 3 + 2] = q * .82; } g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    o.beamM = new THREE.MeshBasicMaterial({vertexColors: true, transparent: true, opacity: .3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false});
    o.beam = new THREE.Mesh(g, o.beamM); o.beam.rotation.z = -Math.PI / 2; o.beam.position.x = .3 + L / 2; o.beam.frustumCulled = false; pitch.add(o.beam); art().sails.push({g: o.g, cloth: o.beam});
  });
  o.anim = (o, B) => { const t = Naval.view.tod, run = Naval.app && Naval.app.mode === 'run'; o.beam.visible = !!run; o.beamM.opacity = t === 'night' ? .55 : t === 'sunset' ? .3 : .1; };
};
Naval.models.horn = (o, B, kit) => {
  const {M, G, mk, cylX, body, PI} = kit, g = o.g, bm = body(B, M.brass || M.copper); o.frame = 'block'; mk(g, G.box, M.dark, [0, -.45, 0], [.6, .1, .7]); mk(g, G.cyl, M.gun, [-.1, -.28, 0], [.1, .28, .1]); mk(g, G.box, M.gun, [-.2, -.1, 0], [.2, .16, .6]);
  o.tr = []; for (const [z, L] of [[-.18, .62], [.18, .48]]) { const t = new THREE.Group(); t.position.set(-.12, -.08, z); g.add(t); cylX(t, bm, 0, L * .6, .05); mk(t, G.bell, bm, [L * .8, 0, 0], [.4, .7, .4], [0, 0, PI / 2]); o.tr.push(t); }
  o.anim = (o, B, sim) => { const e = sim.events.find(e => e.t === 'horn' && e.sid === B.sid); if (e) o.hT = sim.time + .9; const on = o.hT > sim.time; for (const t of o.tr) t.scale.setScalar(on ? 1 + .05 * Math.sin(sim.time * 90) : 1); };
};
// a clinker-built open boat, 2.1 m long
let boatG = null;
function boatGeo() {
  if (boatG) return boatG; const P = [], I = [], ns = 12, nr = 10;
  for (let i = 0; i <= ns; i++) { const x = i / ns * 2 - 1, w = .46 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x), 2.6)), .6) + .015, sh = .12 * x * x, d = .5 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x), 4)), .5) + .06; for (let j = 0; j <= nr; j++) { const a = j / nr * Math.PI, c = Math.cos(a); P.push(x * 1.05, .1 + sh - d * Math.pow(Math.sin(a), .7), -Math.sign(c) * Math.pow(Math.abs(c), .75) * w); } }
  for (let i = 0; i < ns; i++) for (let j = 0; j < nr; j++) { const a = i * (nr + 1) + j, b = a + nr + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
  boatG = new THREE.BufferGeometry(); boatG.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); boatG.setIndex(I); boatG.computeVertexNormals(); return boatG;
}
Naval.models.lifeboat = (o, B, kit) => {
  const {M, G, mk, PI} = kit, g = o.g; o.frame = 'block'; const A = art(), k = 'boat' + (B.paint | 0); let m = A.mats.get(k); if (!m) { m = new THREE.MeshStandardMaterial({color: B.paint && PAINTS[B.paint] ? PAINTS[B.paint] : 0xff7b39, roughness: .6, side: THREE.DoubleSide}); A.mats.set(k, m); }
  const h = new THREE.Mesh(boatGeo(), m); h.castShadow = true; g.add(h); const w = wooden(kit); for (const x of [-.5, 0, .5]) mk(g, G.box, w, [x, -.02, 0], [.16, .04, .8]);
  mk(g, G.box, M.white, [0, -.3, 0], [1.3, .04, .5]); for (const s of [-1, 1]) { mk(g, G.cyl, w, [.05, .08, s * .3], [.02, 1.5, .02], [0, 0, PI / 2]); mk(g, G.box, w, [.86, .08, s * .3], [.3, .02, .1]); for (const x of [-.55, 0, .55]) mk(g, G.sph, M.white, [x, .04, s * .48], [.06, .06, .06]); }
  o.oars = null;
};

// ---------- rigging, chains and the anchor on the bottom: drawn each frame for the whole scene ----------
let D = null;
const LINKS = 760, ROPES = 220;
function draw(view) {
  if (D && D.scene === view.scene) return D;
  const kit = PartKit.KIT(); if (!kit.M) return null;
  const im = (g, m, n) => { const x = new THREE.InstancedMesh(g, m, n); x.frustumCulled = false; x.count = 0; x.castShadow = true; view.scene.add(x); return x; };
  const link = new THREE.TorusGeometry(.085, .026, 6, 10); link.scale(1, 1.6, 1);
  D = {scene: view.scene, kit, link: im(link, kit.M.steel, LINKS), rope: im(new THREE.CylinderGeometry(1, 1, 1, 5, 1, true), new THREE.MeshStandardMaterial({color: 0x3b3329, roughness: .95}), ROPES), anchors: [], spot: null, m: new THREE.Matrix4(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), up: new THREE.Vector3(0, 1, 0), A: new THREE.Vector3(), B: new THREE.Vector3(), C: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1)};
  return D;
}
function drawChain(sim, X, n, A, c) {
  // from the anchor's ring along the bottom, then up the curve to the ship; one link every .28 m, fewer on a long one
  const p = A.p, dx = c[0] - p[0], dz = c[2] - p[2], R = Math.hypot(dx, dz), Y = c[1] - p[1], pts = [], bed = A.st === 2;
  const S = Math.max(A.S, Math.hypot(R, Y)), N = Math.min(LINKS - n, Math.ceil(S / .28)); if (N < 2) return n;
  let a = bed && A.H > 0 ? Math.max(.05, A.a || 0) : .05; const s = bed ? Math.min(S, Math.sqrt(Y * Y + 2 * Y * a)) : S, lie = bed ? Math.min(S - s, R) : 0, xs = a * Math.asinh(s / a), ys = a * (Math.cosh(xs / a) - 1);
  const ux = R > .01 ? dx / R : 1, uz = R > .01 ? dz / R : 0, kx = xs > .01 ? (R - lie) / xs : 0, ky = ys > .01 ? Y / ys : 1;
  const at = d => { if (!bed) { const f = d / S, sag = Math.min(1.5, S * .02) * 4 * f * (1 - f); return [p[0] + dx * f, p[1] + Y * f, p[2] + dz * f + sag * 0]; } if (d <= S - s) { const f = lie * d / Math.max(.01, S - s), w = Math.sin(d * .5) * clamp((S - s - lie) * .15, 0, 1.2); const x = p[0] + ux * f - uz * w, z = p[2] + uz * f + ux * w; return [x, p[1] + .06, z]; } const q = d - (S - s), x = a * Math.asinh(q / a); return [p[0] + ux * (lie + x * kx), p[1] + .06 + a * (Math.cosh(x / a) - 1) * ky, p[2] + uz * (lie + x * kx)]; };
  let u = at(0); const g = S / N;
  for (let i = 1; i <= N; i++) { const v = at(i * g); X.A.set(u[0], u[1], u[2]); X.B.set(v[0], v[1], v[2]); X.C.subVectors(X.B, X.A); const L = X.C.length() || .01; X.C.divideScalar(L); X.q.setFromUnitVectors(X.up, X.C); if (i & 1) X.q.multiply(X.q2.setFromAxisAngle(X.up, Math.PI / 2)); X.A.add(X.B).multiplyScalar(.5); const k = Math.max(1, L / .28); X.m.compose(X.A, X.q, X.s.set(Math.min(1.7, k), k * 1.06, Math.min(1.7, k))); X.link.setMatrixAt(n++, X.m); u = v; }
  return n;
}
const pt = (sim, b, x, y, z, v) => { sim.basis(b); const a = b * 9, k = b * 3, X = sim.bax, c = sim.bc; return v.set(c[k] + X[a] * x + X[a + 3] * y + X[a + 6] * z, c[k + 1] + X[a + 1] * x + X[a + 4] * y + X[a + 7] * z, c[k + 2] + X[a + 2] * x + X[a + 5] * y + X[a + 8] * z); };
Naval.on('view', (view, sim, dt) => {
  const P = sim.nav ? sim.nav.parts : {}; if (!D && !P.sail && !P.moor && !P.slight && !P.mast) return;
  const X = draw(view); if (!X) return; let n = 0, r = 0, k = 0; const cam = view.camera.position;
  if (P.sail || P.mast) for (const S of sim.structs) {
    if (!S || !S.blocks.length || !(S.player || S.ghost || S.foe)) continue; const R = rigOf(sim, S.id);
    for (const [t, x1, y1, z1, w, x2, y2, z2] of R.stays) {
      if (r >= ROPES || !alive(sim, t) || !alive(sim, w)) continue; const s = sim.blocks[t].sl;
      pt(sim, t, x1, s ? Math.max(y1, (sim.blocks[t].bt.sail === 'lateen' ? 7.3 : s.top + .2)) : y1, z1, X.A); pt(sim, w, x2, y2, z2, X.B); if (X.A.distanceToSquared(cam) > 90000) break;
      X.C.subVectors(X.B, X.A); const L = X.C.length(); if (L < .5 || L > 40) continue; X.C.divideScalar(L); X.q.setFromUnitVectors(X.up, X.C); X.A.add(X.B).multiplyScalar(.5); X.m.compose(X.A, X.q, X.s.set(.018, L, .018)); X.rope.setMatrixAt(r++, X.m);
    }
  }
  if (P.moor) for (const b of P.moor) {
    const B = sim.blocks[b]; if (B.dead || !B.an || !B.an.st) continue; const c = pt(sim, b, .4, -.2, 0, X.A); n = drawChain(sim, X, n, B.an, [c.x, c.y, c.z]);
    let g = X.anchors[k]; if (!g) { g = X.anchors[k] = anchorMesh(X.kit); g.scale.setScalar(1.5); view.scene.add(g); } k++; g.visible = true; g.position.set(B.an.p[0], B.an.p[1] + .1, B.an.p[2]);
    if (B.an.st === 2) { const a = Math.atan2(-(B.sid ? sim.bc[b * 3 + 2] - B.an.p[2] : 0), sim.bc[b * 3] - B.an.p[0]); g.rotation.set(0, a, -1.25); g.position.y += .25; } else { g.rotation.set(0, sim.time * .7, 0); }
  }
  for (; k < X.anchors.length; k++) X.anchors[k].visible = false;
  X.link.count = n; X.link.instanceMatrix.needsUpdate = true; X.rope.count = r; X.rope.instanceMatrix.needsUpdate = true;
  // the nearest searchlight throws real light too (one lamp, and not on the low settings)
  let best = -1, bd = 1e9; if (P.slight && view.spotCap !== 0) for (const b of P.slight) { const B = sim.blocks[b]; if (B.dead) continue; const d = Math.hypot(sim.bc[b * 3] - cam.x, sim.bc[b * 3 + 2] - cam.z); if (d < bd) { bd = d; best = b; } }
  if (best >= 0 && bd < 400) {
    if (!X.spot) { X.spot = new THREE.SpotLight(0xfff1d0, 0, 260, .075, .6, 1); view.scene.add(X.spot); view.scene.add(X.spot.target); }
    const p = Naval.pos(sim, best), d = Naval.dir(sim, best); X.spot.visible = true; X.spot.intensity = view.tod === 'night' ? 5 : view.tod === 'sunset' ? 2.5 : .8; X.spot.position.set(p[0] + d[0] * .6, p[1] + .2, p[2] + d[2] * .6); X.spot.target.position.set(p[0] + d[0] * 40, p[1] + d[1] * 40, p[2] + d[2] * 40); X.spot.target.updateMatrixWorld();
  } else if (X.spot) X.spot.visible = false;
  // cloth of sails that are gone
  if (shared && (shared.t = (shared.t || 0) - dt) < 0) { shared.t = 4; shared.sails = shared.sails.filter(o => { if (o.g.parent) return true; o.cloth.geometry.dispose(); return false; }); }
});

// ---------- the wind dial ----------
let dial = null;
Naval.on('ready', () => {
  const st = document.createElement('style'); st.textContent = '#windD{position:absolute;left:12px;top:150px;width:104px;padding:6px 6px 7px;border-radius:14px;background:linear-gradient(180deg,rgba(24,31,39,.86),rgba(13,18,23,.9));border:1px solid rgba(255,255,255,.08);pointer-events:none;text-align:center;color:#eef2f5}#windD canvas{width:92px;height:92px;display:block;margin:auto}#windD b{display:block;font:600 11.5px/1.25 var(--f-disp)}#windD small{display:block;font:500 10px/1.3 var(--f-mono);color:var(--dim)}@media (max-width:700px),(max-height:520px){#windD{top:96px;width:76px;padding:4px}#windD canvas{width:66px;height:66px}}';
  document.head.appendChild(st); const el = document.createElement('div'); el.id = 'windD'; el.hidden = true; el.innerHTML = '<canvas width="184" height="184" role="img" aria-label="Wind dial"></canvas><b></b><small></small>'; const h = document.getElementById('hud'); (h && h.parentNode || document.body).appendChild(el); dial = {el, g: el.firstChild.getContext('2d'), n: el.children[1], s: el.children[2]};
});
const POINTS = [[35, 'Head to wind'], [58, 'Close-hauled'], [80, 'Close reach'], [102, 'Beam reach'], [152, 'Broad reach'], [181, 'Running']];
// the wind as the player's boat has it: angles off the bow in radians, + to starboard, of where it comes from
Naval.windOn = s => { const f = s.frame, W = sailWind(s); if (!f) return null; const h = Math.hypot(f[0], f[2]) || 1, fx = f[0] / h, fz = f[2] / h, rel = (x, z) => ({v: Math.hypot(x, z), a: Math.atan2(-(z * fx - x * fz), -(x * fx + z * fz))}), t = rel(W[0], W[2]), a = rel(W[0] - s.vel[0], W[2] - s.vel[2]); return {t, a, name: POINTS.find(p => Math.abs(t.a) / rad < p[0])[1]}; };
Naval.on('hud', s => {
  if (!dial) return; const on = Naval.has(s, 'sail'), w = on ? Naval.windOn(s) : null; if (dial.el.hidden === !!w) dial.el.hidden = !w; if (!w) return;
  const g = dial.g, sq = Naval.parts(s, 'sail', s.player).every(b => s.blocks[b].bt.sail !== 'lateen'), lim = (sq ? 70 : 45) * rad; g.setTransform(1, 0, 0, 1, 92, 92); g.clearRect(-92, -92, 184, 184);
  g.fillStyle = 'rgba(255,255,255,.05)'; g.beginPath(); g.arc(0, 0, 82, 0, 7); g.fill(); g.fillStyle = 'rgba(232,70,58,.24)'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 82, w.t.a - Math.PI / 2 - lim, w.t.a - Math.PI / 2 + lim); g.fill();   // where she can't point
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6, r = k % 3 ? 76 : 70; g.beginPath(); g.moveTo(Math.sin(a) * r, -Math.cos(a) * r); g.lineTo(Math.sin(a) * 82, -Math.cos(a) * 82); g.stroke(); }
  g.fillStyle = '#c4ced8'; g.beginPath(); g.moveTo(0, -36); g.quadraticCurveTo(17, -8, 11, 32); g.lineTo(-11, 32); g.quadraticCurveTo(-17, -8, 0, -36); g.fill();
  g.strokeStyle = '#5a4630'; g.lineWidth = 4; for (const b of Naval.parts(s, 'sail', s.player).slice(0, 1)) { const B = s.blocks[b], a = B.sl.ang, lat = B.bt.sail === 'lateen'; g.beginPath(); if (lat) { g.moveTo(0, -10); g.lineTo(Math.sin(a) * 38, -10 + Math.cos(a) * 38); } else { g.moveTo(-Math.cos(a) * 26, -4 - Math.sin(a) * -26 * -1); g.lineTo(Math.cos(a) * 26, -4 + Math.sin(a) * 26); } g.stroke(); }
  const arrow = (a, c, r0, r1, wd) => { g.save(); g.rotate(a); g.strokeStyle = g.fillStyle = c; g.lineWidth = wd; g.beginPath(); g.moveTo(0, -r1); g.lineTo(0, -r0 - 10); g.stroke(); g.beginPath(); g.moveTo(0, -r0); g.lineTo(-wd * 1.9, -r0 - 15); g.lineTo(wd * 1.9, -r0 - 15); g.fill(); g.restore(); };
  arrow(w.t.a, '#5fb8ff', 40, 84, 5); arrow(w.a.a, '#ffb02e', 48, 80, 3.5);
  const m = Naval.parts(s, 'sail', s.player).filter(b => s.blocks[b].sl.torn).length; dial.n.textContent = setOf(s) === 0 ? 'Furled' : w.name; dial.s.textContent = m ? m + (m > 1 ? ' sails torn' : ' sail torn') : Math.round(w.t.v * 3.6) + ' · ' + Math.round(w.a.v * 3.6) + ' km/h'; dial.s.style.color = m ? 'var(--danger)' : '';
  dial.el.title = 'Blue: the wind. Amber: the wind you feel. Red: too close to the wind to sail';
});
Naval.on('event', e => {
  if (e.t === 'sailluff' && e.mine) { if (e.torn) Naval.toast(e.n + ' torn: too much wind. Reef or furl before it blows'); }
  else if (e.t === 'anchor' && e.mine) { if (e.k === 'drag') Naval.toast('The anchor is dragging'); }
});

// ---------- presets ----------
PRESETS.sloop = {n: 'Sloop', make() {
  const f = P();
  f.box('hull', -4, 3, 0, 0, -1, 1).box('hull', 4, 5, 0, 0, 0, 0)('hull', 4, 0, -1)('hull', 4, 0, 1);
  f.box('deck', -3, 3, 1, 1, -1, 1)('deck', 4, 1, 0).box('keel', -2, 1, -1, -1, 0, 0).box('keel', -1, 0, -2, -2, 0, 0);
  f('rudder', -4, -1, 0, 2)('helm', -3, 2, 0)('mast', 1, 2, 0)('lateen', 1, 3, 0)('seaanchor', 5, 1, 0)('navlight', 3, 2, -1)('navlight', 3, 2, 1)('horn', -2, 2, 1);
  return f.cells();
}};
PRESETS.galleon = {n: 'Galleon', make() {
  const f = P();
  f.box('hull', -6, 5, 0, 0, -1, 1).box('lead', -5, 5, 0, 0, 0, 0).box('hull', 6, 7, 0, 0, 0, 0).box('keel', -3, 2, -1, -1, 0, 0);
  f.box('hull', -6, 4, 1, 1, -2, -2).box('hull', -6, 4, 1, 1, 2, 2).box('deck', -6, 5, 1, 1, -1, 1).box('hull', 6, 8, 1, 1, 0, 0);
  f.box('deck', -6, -5, 2, 2, -2, 2)('helm', -5, 3, 0)('rudder', -7, 0, 0, 2)('rudder', -7, 1, 0, 2);
  for (const i of [-3, -1, 1, 3]) f('broadside', i, 2, -2, 5)('broadside', i, 2, 2, 4);
  for (const [i, h] of [[-4, 6], [0, 7], [4, 6]]) f.box('mast', i, i, 2, h - 1, 0, 0)('sqsail', i, h, 0).box('mast', i, i, h + 1, h + 3, 0, 0)('sqsail', i, h + 4, 0);
  f('seaanchor', 6, 2, 0)('lifeboat', -6, 3, 0)('navlight', 4, 2, -2)('navlight', 4, 2, 2)('horn', -5, 3, 1);
  return f.cells();
}};
