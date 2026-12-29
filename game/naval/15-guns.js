// ======================= Naval guns and missiles =======================
// Deck guns, battleship turrets, broadside cannon, the close-in gun, sea-skimming, vertical-launch and anti-air missiles.
// Shells and missiles here are plain objects, not physics points: they are moved once a frame and their whole path is traced
// against the blocks, so they can be fast, fly for kilometres, and cost nothing in the 960 Hz step.
//   st.shells: {k: 'd' deck | 'b' heavy | 'r' round shot, p, v, sid, by, t, ...}     st.msl: {id, kind, p, v, d, sp, sid, by, tgt, at, ...}
const GUN = {
  // v: muzzle speed, sig: spread (one standard deviation, radians), slew/lift: turning speeds (rad/s), lo/hi: elevation limits,
  // arc: how far it can turn from its arrow, J: recoil (N s a shot), R/S: blast
  deckgun:   {v: 440, sig: .0016, rate: 1.5, slew: 1.5,  lift: 1.1, lo: -.17, hi: 1.35, arc: 2.75, range: 1600, tol: .02,  J: 900,  R: 4.4, S: 20, dmg: 6},
  bigturret: {v: 255, sig: .0023, rate: 9,   slew: .42,  lift: .3,  lo: -.09, hi: .72,  arc: 2.5,  range: 2600, tol: .014, J: 6500, R: 6, S: 31, dmg: 15},
  broadside: {v: 240, sig: .006,  rate: 5,   slew: .5,   lift: .5,  lo: -.17, hi: .2,   arc: .18,  range: 520,  tol: .06,  J: 1100, dmg: 24},
  ciws:      {slew: 8, lift: 7, lo: -.35, hi: 1.45, arc: 9, range: 350, tol: .09, burst: 5, cool: 3.5, dps: 9, kill: 1.55},
  sam:       {slew: 2.4, lift: 2, lo: .12, hi: 1.3, arc: 9, range: 1800, tol: .5},
};
const MIS = {
  // v0: off the launcher, acc/top: motor, turn: rad/s, life: s of fuel, cells: rounds a block holds, load: s to bring one back
  asm: {n: 'anti-ship missile', v0: 30, acc: 120, top: 245, turn: 1.35, life: 17, R: 6.8, S: 38, fuse: 0,   cells: 2, load: 13, gap: .5, range: 3000, len: 1.25},
  vls: {n: 'missile',           v0: 16, acc: 130, top: 290, turn: 2.1,  life: 17, R: 6,   S: 32, fuse: 3,   cells: 4, load: 9,  gap: .45, range: 3000, len: 1.1},
  sam: {n: 'anti-air missile',  v0: 60, acc: 330, top: 540, turn: 3.4,  life: 6,  R: 5.5, S: 30, fuse: 5.5, cells: 4, load: 5,  gap: .5, range: 1800, len: .75},
};
const NAMES = {d: 'deck gun', b: 'battleship guns', r: 'broadside'}, KIND = {d: 'deckgun', b: 'bigturret', r: 'broadside'};
const TURRETS = ['deckgun', 'bigturret', 'ciws', 'sam', 'broadside'], CELLS = ['asm', 'vls', 'sam'];
const rnd = a => (Math.random() - .5) * 2 * a, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), r1 = x => Math.round(x * 10) / 10, r3 = x => Math.round(x * 1000) / 1000;
const len3 = a => Math.hypot(a[0], a[1], a[2]), dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const state = sim => { const n = Naval.st(sim); return n.gun || (n.gun = {shells: [], msl: [], trc: [], cols: [], kicks: [], thr: new Map(), id: 1, rate: new Map(), cam: null, aim: null, warnT: 0}); };
const live = (sim, sid) => { const S = sim.structs[sid]; return !!S && S.blocks.some(b => !sim.blocks[b].dead); };
const list = (sim, k) => Naval.st(sim).parts[k] || [];
// shots are announced once, by the game that runs the ship they came from
const mine = (sim, sid) => sid === sim.player;
const srcOf = (S, k) => ({by: S.by, k, sid: S.sid});

const ARM = {armor: 1, hhull: 1};   // what counts as armour plate, shapes of it included
// ---------- who and where ----------
// where a vessel is right now, how it moves, and whether it is flying or under water
function track(sim, sid) {
  const o = Naval.body(sim, sid); if (!o) return null;
  const a = Math.max(0, Math.min(.12, sim.time - o.t)), p = [o.c[0] + o.v[0] * a, o.c[1] + o.v[1] * a, o.c[2] + o.v[2] * a], sea = sim.seaAt(p[0], p[2]);
  let air = false;
  if (p[1] > sea + 7) { const h = sim.ground ? sim.terrain.h(p[0], p[2]) : -1e9; air = p[1] > Math.max(sea, h) + 7 && o.lo > Math.max(sea, h) + 1.5; }
  const sub = o.hi < sea - .3, v = o.v.slice();
  if (!air && !sub && o.lo < sea + 1) { v[1] = 0; p[1] = Math.max(p[1], sim.water + .6); }   // a ship: don't chase it up and down the waves, and aim above the water
  return {sid, p, v, air, sub, r: o.r, n: o.n, M: o.M, lo: o.lo, hi: o.hi};
}
// computer-run ships fight whoever isn't on their side; other players are only enemies of what they shoot at
function hostile(sim, a, b) {
  if (a === b) return false; const A = sim.structs[a], B = sim.structs[b]; if (!A || !B) return false;
  if (A.foe && B.foe) return A.foe.side !== B.foe.side;
  const F = A.foe || B.foe, O = A.foe ? B : A;
  if (F) return (O.player || O.ghost) && F.side !== 0;   // side 0 is the player's
  if (A.player && B.ghost) return (sim.lock.locked && sim.lock.sid === b) || !!(sim.lastHit && sim.lastHit.by && sim.lastHit.by === B.peer && sim.time - sim.lastHit.t < 20);
  return false;
}
// can the ship that fired (or its missile's seeker) see that vessel?
function sees(sim, from, sid, p) {
  const S = sim.structs[sid]; if (!S || !live(sim, sid)) return false;
  if (sim.inSmoke(p)) return false;
  if (from === sim.player) return !Naval.ask('hidden', sim, S, p);
  if (Naval.canDetect) { try { const q = Naval.canDetect(sim, from, sid); if (typeof q === 'number' && q < .12) return false; } catch (e) { Naval.oops('canDetect', e); } }
  return true;
}
// firing gives a cloaked ship away (the sensors also hear the event itself)
const reveal = (sim, sid) => { if (Naval.reveal) { try { Naval.reveal(sim, sid); } catch (e) { Naval.oops('reveal', e); } } };
const flood = (sim, b, a) => { if (Naval.floodAt && !sim.blocks[b].ghost) { try { Naval.floodAt(sim, b, a); } catch (e) { Naval.oops('floodAt', e); } } };

// ---------- aiming ----------
// which way to point so a shell of speed v lands on T, which moves at rv relative to the gun: leads it and allows for the drop
function solve(o, v, T, rv, g) {
  let t = dist3(o, T) / v, x = 0, y = 0, z = 0, L = 1;
  for (let k = 0; k < 7; k++) { x = T[0] + rv[0] * t - o[0]; y = T[1] + rv[1] * t - o[1] + .5 * g * t * t; z = T[2] + rv[2] * t - o[2]; L = Math.hypot(x, y, z) || 1; t = L / v; if (!(t < 40)) return null; }
  return {d: [x / L, y / L, z / L], t};
}
// what the player's guns point at when nothing gives them an order: the lock, the spot picked on the map, or where the camera looks
function playerAim(sim, st) {
  if (st.aimT === sim.time) return st.aim; st.aimT = sim.time; st.free = null;
  const L = sim.lock, G = sim.mtgt;
  if (L.sid >= 0 && L.c && live(sim, L.sid)) return st.aim = {tgt: L.sid};
  if (G && G.sid !== undefined && live(sim, G.sid)) return st.aim = {tgt: G.sid};
  if (G && G.p) return st.aim = {at: G.p};
  const C = st.cam; if (!C) return st.aim = null;
  const c = sim.com, az = Math.atan2(C.d[2], C.d[0]);
  // the nearest thing to the middle of the picture, if anything is close to it
  let best = -1, bd = 1e9;
  for (const T of sim.tgts) {
    const dx = T.c[0] - c[0], dz = T.c[2] - c[2], D = Math.hypot(dx, dz); if (D < 15 || D > 2600) continue;
    const off = Math.abs(wrap(Math.atan2(dz, dx) - az)); if (off < Math.max(.03, 7 / D) && off < bd && Math.abs(Math.atan2(T.c[1] - c[1], D) - Math.asin(clamp(C.d[1], -1, 1))) < .5) { bd = off; best = T.sid; }
  }
  if (best >= 0) return st.aim = {tgt: best};
  // looking up: shoot along the view. Otherwise the steeper you look down, the shorter the range
  if (C.d[1] > .04) return st.aim = {dir: C.d};
  const down = Math.asin(-Math.min(0, C.d[1])), R = clamp(62 / Math.tan(Math.max(.035, down - .09)), 60, 1600), x = c[0] + Math.cos(az) * R, z = c[2] + Math.sin(az) * R;
  st.free = [x, 0, z]; st.free[1] = Math.max(sim.seaAt(x, z), sim.ground ? sim.terrain.h(x, z) : -1e9, -1e6);
  return st.aim = {at: st.free};
}
const orderOf = (sim, st, B) => B.sid === sim.player ? playerAim(sim, st) : B.ord && sim.time < B.ord.t ? B.ord : null;
// one turret: work out where it wants to point and swing towards it (yaw and elevation separately, each at its own speed)
function aimTurret(sim, b, B, G, O, dt) {
  sim.basis(b); const c = sim.bc, k = b * 3, D = DIRS[B.rot % 6], ar = v3n(sim.localDir(b, D[0], D[1], D[2], [0, 0, 0])), flat = Math.hypot(ar[0], ar[2]), aa = Math.atan2(ar[2], ar[0]);
  let want = null, T = null; B.tof = 0;
  if (O) {
    if (O.tgt !== undefined && O.tgt >= 0) { T = track(sim, O.tgt); if (T) { T.v2 = T.v; } }
    else if (O.at) T = {p: O.at, v: [0, 0, 0]};
    if (T && G.v) {
      const vb = sim.blockVel(b, [0, 0, 0]), S = solve([c[k], c[k + 1] + .3, c[k + 2]], G.v, T.p, [T.v[0] - vb[0], T.v[1] - vb[1], T.v[2] - vb[2]], sim.g);
      if (S) { want = S.d; B.tof = S.t; }
    } else if (T) want = v3n([T.p[0] - c[k], T.p[1] - c[k + 1], T.p[2] - c[k + 2]]);
    else if (O.dir) want = v3n(O.dir.slice());
  }
  B.bears = !!want;
  if (!want) want = ar;
  let wa = Math.atan2(want[2], want[0]), wp = Math.asin(clamp(want[1], -1, 1));
  if (flat > .3) { const off = wrap(wa - aa); if (Math.abs(off) > G.arc) { B.bears = false; wa = G === GUN.broadside ? aa : aa + Math.sign(off) * G.arc; } }
  const lp = clamp(wp, B.bears || flat < .3 ? G.lo : Math.asin(ar[1]) - .02, G.hi); if (Math.abs(lp - wp) > .05) B.bears = false; wp = lp;
  if (!B.aim) B.aim = ar.slice();
  // turn the way that stays inside its arc, so an aft turret never swings through the funnel
  let a0 = Math.atan2(B.aim[2], B.aim[0]), p0 = Math.asin(clamp(B.aim[1], -1, 1)), da = wrap(wa - a0);
  if (flat > .3 && G.arc < Math.PI) da = wrap(wa - aa) - wrap(a0 - aa);
  const dp = wp - p0, e = Math.min(1, dt * 9);
  a0 += clamp(da * e, -G.slew * dt, G.slew * dt); p0 += clamp(dp * e, -G.lift * dt, G.lift * dt);
  const cp = Math.cos(p0); B.aim = [Math.cos(a0) * cp, Math.sin(p0), Math.sin(a0) * cp]; B.want = want;
  B.onT = Math.abs(da * cp) < G.tol && Math.abs(dp) < G.tol;
}
const muzzleWet = (sim, b) => { sim.basis(b); const c = sim.bc, k = b * 3; return c[k + 1] + .3 < sim.seaAt(c[k], c[k + 2]); };
const down = (sim, B) => { const S = sim.structs[B.sid]; return !S || S.empT > 0 || (B.sid === sim.player && sim.empT > 0); };

// ---------- recoil ----------
// The kick goes into the whole ship as one rigid push and turn, over a few frames. Put on the turret alone it would tear it off;
// shared like this it strains nothing, and the ship heels over from it as it should.
function kick(sim, st, sid, p, d, J) { if (!sim.structs[sid] || sim.structs[sid].ghost) return; st.kicks.push({sid, p: p.slice(), J: [-d[0] * J, -d[1] * J * .4, -d[2] * J], t: 0, T: .16}); }
function kicks(sim, st, dt) {
  const px = sim.px, py = sim.py, pz = sim.pz, nm = sim.nm;
  for (let i = st.kicks.length - 1; i >= 0; i--) {
    const K = st.kicks[i], S = sim.structs[K.sid], o = S && !S.ghost ? Naval.body(sim, K.sid) : null; if (!o) { st.kicks.splice(i, 1); continue; }
    const f = Math.min(dt, K.T - K.t) / K.T; K.t += dt; if (K.t >= K.T) st.kicks.splice(i, 1);
    const c = o.c;
    if (!K.w) {
      const r = [K.p[0] - c[0], K.p[1] - c[1], K.p[2] - c[2]], J = K.J, L = [r[1] * J[2] - r[2] * J[1], r[2] * J[0] - r[0] * J[2], r[0] * J[1] - r[1] * J[0]], l = len3(L) || 1, u = [L[0] / l, L[1] / l, L[2] / l];
      let I = 1; for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; const n = B.n[0], m = nm[n] * 8, x = px[n] - c[0], y = py[n] - c[1], z = pz[n] - c[2], a = x * u[0] + y * u[1] + z * u[2]; I += m * (x * x + y * y + z * z - a * a + .4); }
      const w = Math.min(.8, l / I), q = Math.min(1, 4 * o.M / (len3(J) || 1)); K.w = [u[0] * w, u[1] * w, u[2] * w]; K.dv = [J[0] / o.M * q, J[1] / o.M * q, J[2] / o.M * q];
    }
    sim.wake(K.sid);
    const wx = K.w[0] * f, wy = K.w[1] * f, wz = K.w[2] * f, ax = K.dv[0] * f, ay = K.dv[1] * f, az = K.dv[2] * f;
    for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; for (let q = 0; q < 8; q++) { const n = B.n[q], x = px[n] - c[0], y = py[n] - c[1], z = pz[n] - c[2]; sim.vx[n] += ax + wy * z - wz * y; sim.vy[n] += ay + wz * x - wx * z; sim.vz[n] += az + wx * y - wy * x; } }
  }
}

// ---------- smoke, flash and splashes ----------
const room = (sim, k) => sim.parts.length < sim.partCap * (k || .75);
// coloured smoke that swells and drifts on the wind: c is [r, g, b]
function smoke(sim, x, y, z, vx, vy, vz, s, life, c) { if (room(sim)) sim.parts.push({t: 'trail', x, y, z, vx, vy, vz, life, max: life, s, c}); }
const POWDER = [.86, .85, .8], CORD = [.46, .44, .42], WHITE = [.93, .94, .96], GREY = [.62, .63, .66];
function flash(sim, o, d, v, s) {
  const f = (t, w, sp, z, l) => sim.puff(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t, 'fire', v[0] + d[0] * sp + rnd(w), v[1] + d[1] * sp + rnd(w), v[2] + d[2] * sp + rnd(w), z, l);
  f(s * .5, 0, 4, s * 2.6, .09); f(s, 0, 10, s * 1.9, .13); f(s * 1.7, 0, 14, s * 1.2, .16);
  for (let k = 0, n = Math.round(4 + s * 5); k < n; k++) f(s * .4, 5 * s, 12 + Math.random() * 26 * s, s * (.5 + Math.random() * .6), .12 + Math.random() * .22);
}
function splash(sim, st, x, z, s) {
  if (!(sim.water > -1e8)) return; const y = sim.seaAt(x, z);
  st.cols.push({x, y, z, s, t: 0, r: Math.random() * 6}); if (st.cols.length > 24) st.cols.shift();
  for (let k = 0, n = Math.round(5 + s * 7); k < n; k++) { const a = Math.random() * 6.283, w = Math.random() * s * 1.5, up = (4 + Math.random() * 5.5) * Math.sqrt(s) * 1.35; sim.puff(x, y + .2, z, 'splash', Math.cos(a) * w, up, Math.sin(a) * w, .3 + s * .38, .5 + up / 5.5); }
}

// ---------- shots in flight ----------
// blocks along a short path, nearest first, skipping the ship that fired; it ends at a shield bubble (sim.roundBounds first)
function cast(sim, o, d, L, skip) {
  let end = L, shield = null; const sb = sim.sbnd, cnt = sim.sbCnt, hits = [], px = sim.px, py = sim.py, pz = sim.pz;
  for (const S of sim.shieldList) { if (S.sid === skip) continue; const t = raySphere(o, d, S.c, S.r); if (t > 0 && t < end) { end = t; shield = S; } }
  for (let s = 0, n = Math.min(sim.structs.length, cnt.length); s < n; s++) {
    if (s === skip || !cnt[s]) continue;
    const cx = sb[s * 4] - o[0], cy = sb[s * 4 + 1] - o[1], cz = sb[s * 4 + 2] - o[2], r = sb[s * 4 + 3], t = Math.max(0, Math.min(end, cx * d[0] + cy * d[1] + cz * d[2]));
    const ex = cx - d[0] * t, ey = cy - d[1] * t, ez = cz - d[2] * t; if (ex * ex + ey * ey + ez * ez > r * r) continue;
    for (const b of sim.structs[s].blocks) {
      const B = sim.blocks[b]; if (B.dead || B.invisible) continue;
      const i = B.n[0], j = B.n[7], bx = (px[i] + px[j]) / 2 - o[0], by = (py[i] + py[j]) / 2 - o[1], bz = (pz[i] + pz[j]) / 2 - o[2], tt = bx * d[0] + by * d[1] + bz * d[2];
      if (tt < -1 || tt > end + 1 || bx * bx + by * by + bz * bz - tt * tt > 1.1) continue;
      const te = sim.rayBlock(b, o, d); if (te >= 0 && te <= end) hits.push({b, t: te});
    }
  }
  hits.sort((p, q) => p.t - q.t); return {hits, end, shield};
}
// where along the path the ground or the sea comes first: [distance, 'land' | 'sea'] or null
function floorHit(sim, a, z, L, wet) {
  let t = 2, k = null; const f = (h0, h1) => { const u = a[1] - h0, w = h1 - z[1]; return u <= 0 ? 0 : u / (u + Math.max(w, 1e-6)); };
  if (sim.ground && z[1] < (sim.terrain.max || 1e4) + 60) { const h = sim.terrain.h(z[0], z[2]); if (z[1] < h) { t = f(sim.terrain.h(a[0], a[2]), h); k = 'land'; } }
  if (!wet && sim.water > -1e8) { const h = sim.seaAt(z[0], z[2]); if (z[1] < h) { const u = f(sim.seaAt(a[0], a[2]), h); if (u < t) { t = u; k = 'sea'; } } }
  return k ? [t * L, k] : null;
}
function hitmark(sim, S, B) { const T = sim.structs[B.sid]; if (S.sid === sim.player && (B.ghost || (T && T.foe))) sim.events.push({t: 'hitmark'}); }
function shoot(sim, st, k, p, v, sid, by) { st.shells.push({k, p: p.slice(), v: v.slice(), sid, by, t: 0, pen: k === 'b' ? 3 : k === 'r' ? 6 : 1, keep: 1, tr: 0}); if (st.shells.length > 90) st.shells.shift(); }
function stepShells(sim, st, dt) {
  const L = st.shells, g = sim.g;
  for (let i = L.length - 1; i >= 0; i--) {
    const S = L[i], G = GUN[KIND[S.k]], p = S.p, v = S.v; S.t += dt;
    let done = S.t > 30;
    if (S.wet !== undefined) { S.wet += dt; const q = Math.exp(-dt * 5); v[0] *= q; v[1] *= q; v[2] *= q; if (S.wet > .35) done = true; }
    const q = [p[0] + v[0] * dt, p[1] + (v[1] - .5 * g * dt) * dt, p[2] + v[2] * dt]; v[1] -= g * dt;
    const seg = dist3(p, q); if (seg < 1e-5) { L.splice(i, 1); continue; }
    const d = [(q[0] - p[0]) / seg, (q[1] - p[1]) / seg, (q[2] - p[2]) / seg], F = floorHit(sim, p, q, seg, S.wet !== undefined), r = cast(sim, p, d, F ? Math.max(.01, F[0]) : seg, S.sid);
    const at = t => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
    const burst = (P, m) => { sim.explode(P[0], P[1], P[2], G.R * (m || 1), G.S * (m || 1), srcOf(S, NAMES[S.k])); done = true; };
    for (const h of r.hits) {
      if (S.fuse !== undefined && h.t > S.fuse) break;
      const B = sim.blocks[h.b], P = at(h.t); if (B.dead) continue;
      hitmark(sim, S, B); sim.spark(P[0], P[1], P[2], S.k === 'r' ? 5 : 8);
      const low = P[1] < sim.seaAt(P[0], P[2]) + 1.1;
      if (S.k === 'd') { if (!B.ghost) { sim.hurt(h.b, G.dmg, srcOf(S, NAMES.d)); if (low) flood(sim, h.b, .2); } burst(at(h.t + (ARM[B.mat] ? -.2 : .35)), ARM[B.mat] ? .72 : 1); break; }   // armour makes it burst on the outside
      if (S.k === 'b') {
        // heavy shells go through the deck and burst a few metres further in; armour uses up more of that
        if (!B.ghost) { sim.hurt(h.b, G.dmg, srcOf(S, NAMES.b)); if (low) flood(sim, h.b, .5); }
        S.pen -= ARM[B.mat] ? 2 : 1; if (S.fuse === undefined) S.fuse = h.t + 3.2;
        if (S.pen <= 0) { burst(at(h.t + .5), ARM[B.mat] ? .85 : 1); break; }
        continue;
      }
      // round shot: smashes through, losing some of its speed in each block
      if (B.ghost) { done = true; break; }
      sim.hurt(h.b, G.dmg * S.keep, srcOf(S, NAMES.r)); if (low) flood(sim, h.b, .35);
      for (let k = 0; k < 5; k++) sim.puff(P[0], P[1], P[2], 'dust', d[0] * 5 + rnd(3), 2 + rnd(2), d[2] * 5 + rnd(3), .35, .6);
      if (!B.dead) { let M = 0; for (const n of B.n) M += sim.nm[n]; const dv = 260 * S.keep / Math.max(M, 40); for (const n of B.n) { sim.vx[n] += d[0] * dv; sim.vy[n] += d[1] * dv; sim.vz[n] += d[2] * dv; } }
      S.keep *= .8; for (let a = 0; a < 3; a++) v[a] *= .86; if (--S.pen <= 0) { done = true; break; }
    }
    if (!done && S.fuse !== undefined) { if (S.fuse < r.end) burst(at(S.fuse)); else S.fuse -= seg; }
    if (!done && r.shield) { const P = at(r.end); sim.spark(P[0], P[1], P[2], 8); if (S.k === 'r') done = true; else burst(P, .6); }
    if (!done && F) {
      const P = at(F[0]);
      if (F[1] === 'land') { if (S.k === 'r') { sim.dust(P[0], P[1], P[2], 5); done = true; } else burst([P[0], P[1] + .2, P[2]]); }
      else {
        splash(sim, st, P[0], P[2], S.k === 'b' ? 2.7 : S.k === 'd' ? 1.15 : .75);
        // it carries on for a few metres under the surface: one that falls just short still holes the hull
        S.wet = 0; for (let a = 0; a < 3; a++) { p[a] = P[a]; v[a] *= .55; }
        if (S.k === 'b') for (const V of near(sim, P, 9)) { if (V !== S.sid) { burst([P[0], P[1] - 1.5, P[2]], .75); break; } }
        if (done) L.splice(i, 1); continue;
      }
    }
    if (done) { L.splice(i, 1); continue; }
    S.p = q;
    if (S.k === 'b' && S.wet === undefined && (S.tr -= dt) < 0) { S.tr = .07; smoke(sim, q[0], q[1], q[2], 0, 0, 0, .35, .9, GREY); }
  }
}
// structures whose bounding ball comes within r of a point
function near(sim, P, r) { const out = [], sb = sim.sbnd, cnt = sim.sbCnt; for (let s = 0; s < cnt.length; s++) if (cnt[s] && Math.hypot(sb[s * 4] - P[0], sb[s * 4 + 1] - P[1], sb[s * 4 + 2] - P[2]) < sb[s * 4 + 3] + r) out.push(s); return out; }

// ---------- guns ----------
// give a turret something to aim at (a computer-run ship calls fire() every frame it wants to shoot; the player's follow their own aim)
function order(sim, B, o) { if (o && B.sid !== sim.player && ((o.tgt !== undefined && o.tgt >= 0) || o.at || o.dir)) B.ord = {tgt: o.tgt, at: o.at, dir: o.dir, t: sim.time + 1.5}; }
const ready = (sim, B) => !B.dead && !B.ghost && !(B.cool > 0) && !down(sim, B);
function gunShot(sim, st, b, k, side, ahead) {
  const B = sim.blocks[b], G = GUN[KIND[k]]; sim.basis(b); const c = sim.bc, i = b * 3, v = sim.blockVel(b, [0, 0, 0]);
  const a = B.onT && B.bears && B.want ? B.want : B.aim, h = Math.hypot(a[0], a[2]) || 1, sx = -a[2] / h, sz = a[0] / h;
  const o = [c[i] + a[0] * ahead + sx * side, c[i + 1] + a[1] * ahead + .3, c[i + 2] + a[2] * ahead + sz * side], d = sim.spreadDir(a, G.sig), V = [v[0] + d[0] * G.v, v[1] + d[1] * G.v, v[2] + d[2] * G.v].map(r1);
  shoot(sim, st, k, o, V, B.sid, B.sid === sim.player ? sim.me : ''); kick(sim, st, B.sid, o, d, G.J); gunFx(sim, st, k, o, d, v, B, B.sid); reveal(sim, B.sid);
  if (mine(sim, B.sid)) Naval.send(sim, 'gs', o, {v: V, g: k});
}
// what a shot looks and sounds like (mine, a computer-run ship's or another player's)
function gunFx(sim, st, k, o, d, v, B, sid) {
  const t = sim.time;
  if (k === 'd') { flash(sim, o, d, v, .55); for (let q = 0; q < 4; q++) smoke(sim, o[0], o[1], o[2], v[0] + d[0] * (3 + q * 3) + rnd(1), v[1] + d[1] * 6 + .4, v[2] + d[2] * (3 + q * 3) + rnd(1), .34, 1.4, GREY); if (B) B.shotT = t; }
  else if (k === 'b') {
    flash(sim, o, d, v, 1.9); sim.shake = Math.min(1.5, sim.shake + (Math.hypot(o[0] - sim.com[0], o[2] - sim.com[2]) < 60 ? .35 : 0));
    for (let q = 0; q < 13; q++) { const s = 4 + Math.random() * 24; smoke(sim, o[0] + d[0] * q * .3, o[1] + d[1] * q * .3, o[2] + d[2] * q * .3, v[0] + d[0] * s + rnd(4), v[1] + d[1] * s + rnd(2) + 1, v[2] + d[2] * s + rnd(4), .9 + Math.random() * .6, 2.6 + Math.random() * 1.8, CORD); }
  } else {
    flash(sim, o, d, v, .7);
    for (let q = 0; q < 10; q++) { const s = 2 + Math.random() * 15; smoke(sim, o[0] + d[0] * q * .15, o[1], o[2] + d[2] * q * .15, v[0] + d[0] * s + rnd(1.6), v[1] + d[1] * s + rnd(.8) + .3, v[2] + d[2] * s + rnd(1.6), .75 + Math.random() * .5, 4 + Math.random() * 3.5, POWDER); }
    if (B) B.shotT = t;
  }
  Naval.emit(sim, KIND[k], o, {sid});
}
Naval.weapon('deckgun', {range: GUN.deckgun.range, kind: 'gun', key: 'fire', fire(sim, b, o) {
  const B = sim.blocks[b]; order(sim, B, o); if (!ready(sim, B) || !B.aim || !B.onT || (B.sid === sim.player && playerAim(sim, state(sim)) && !B.bears) || (B.sid !== sim.player && B.ord && !B.bears) || muzzleWet(sim, b)) return false;
  B.cool = GUN.deckgun.rate; gunShot(sim, state(sim), b, 'd', 0, 2); return true;
}});
Naval.weapon('bigturret', {range: GUN.bigturret.range, kind: 'gun', key: 'fire', fire(sim, b, o) {
  const B = sim.blocks[b]; order(sim, B, o); if (!ready(sim, B) || !B.aim || !B.onT || (B.sid === sim.player && playerAim(sim, state(sim)) && !B.bears) || (B.sid !== sim.player && B.ord && !B.bears) || muzzleWet(sim, b)) return false;
  B.cool = GUN.bigturret.rate; B.salvo = [0, .16, .32]; return true;
}});
// a broadside: each gun waits its turn, so the shots run down the side from bow to stern
Naval.weapon('broad', {range: GUN.broadside.range, kind: 'gun', key: 'fire', fire(sim, b, o) {
  const B = sim.blocks[b]; order(sim, B, o); if (!ready(sim, B) || B.wait !== undefined || !B.aim) return false;
  if (B.sid !== sim.player && o && (o.tgt >= 0 || o.at || o.dir) && !B.bears) return false;
  let rank = 0; for (const x of list(sim, 'broadside')) { const X = sim.blocks[x]; if (x !== b && !X.dead && X.sid === B.sid && X.rot % 6 === B.rot % 6 && (X.gi > B.gi || (X.gi === B.gi && (X.gk > B.gk || (X.gk === B.gk && X.gj > B.gj))))) rank++; }
  B.wait = rank * .13 + Math.random() * .04; return true;
}});
// which broadside guns the player's G fires: the side that bears on the target or the way you're looking, or all of them
function broadsides(sim, st) {
  const L = list(sim, 'broadside').filter(b => { const B = sim.blocks[b]; return !B.dead && B.sid === sim.player; }); if (!L.length) return L;
  const A = playerAim(sim, st); let d = null;
  if (A) { if (A.dir) d = A.dir; else { const T = A.at ? A.at : (track(sim, A.tgt) || {}).p; if (T) d = v3n([T[0] - sim.com[0], 0, T[2] - sim.com[2]]); } }
  const R = d ? L.filter(b => { sim.basis(b); const D = DIRS[sim.blocks[b].rot % 6], a = sim.localDir(b, D[0], D[1], D[2], [0, 0, 0]); return a[0] * d[0] + a[2] * d[2] > .3; }) : [];
  return R.length ? R : L;
}

// ---------- close-in gun ----------
// everything flying at vessel sid that it could shoot down, soonest first (worked out once a frame per vessel)
function threats(sim, st, sid) {
  const c = st.thr.get(sid); if (c && c.t === sim.time) return c.L;
  const o = Naval.body(sim, sid), L = []; st.thr.set(sid, {t: sim.time, L}); if (!o) return L;
  const add = (ref, p, v, own, k, hp, kill) => {
    if (own === sid) return; const x = p[0] - o.c[0], y = p[1] - o.c[1], z = p[2] - o.c[2], D = Math.hypot(x, y, z); if (D > GUN.ciws.range + 40) return;
    const u = v[0] - o.v[0], w = v[1] - o.v[1], q = v[2] - o.v[2], vv = u * u + w * w + q * q || 1, t = -(x * u + y * w + z * q) / vv; if (t < -.02 || t > 5) return;
    if (Math.hypot(x + u * t, y + w * t, z + q * t) > o.r + 14) return;
    L.push({ref, p, v, D, t, k, hp, kill});
  };
  const node = (n, k, hp, S) => { if (!(sim.nf[n] & NF_ALIVE)) return; const T = sim.boomTag.get(n); add(n, [sim.px[n], sim.py[n], sim.pz[n]], [sim.vx[n], sim.vy[n], sim.vz[n]], S !== undefined ? S : T ? T.sid : -1, k, hp, () => { const p = [sim.px[n], sim.py[n], sim.pz[n]]; if (dist3(p, o.c) > o.r + 7) sim.mhit.add(n); else { sim.killNode(n); sim.boomTag.delete(n); fizz(sim, p); } }); };
  for (const M of sim.missiles) node(M.n, 'missile', M.dumb ? .8 : 1, M.sid);
  for (const n of sim.bombs || []) node(n, 'bomb', 1.1);
  for (const n of sim.shells || []) node(n, 'shell', .7);
  for (const M of st.msl) if (!M.dead && !M.wet) add(M, M.p, M.v, M.sid, 'asm', 1, () => { endMissile(sim, st, M, dist3(M.p, o.c) > o.r + 7); if (mine(sim, sid) && M.net) Naval.send(sim, 'gx', M.p, {i: M.net}); });
  L.sort((a, b) => a.t - b.t); return L;
}
function fizz(sim, p) { sim.spark(p[0], p[1], p[2], 12); for (let k = 0; k < 5; k++) sim.puff(p[0], p[1], p[2], 'fire', rnd(5), rnd(5), rnd(5), 1, .25); smoke(sim, p[0], p[1], p[2], 0, 1, 0, 1, 1.5, GREY); sim.events.push({t: 'fizzle', x: p[0], y: p[1], z: p[2]}); }
function closeIn(sim, st, b, B, dt) {
  const G = GUN.ciws, sid = B.sid, was = B.gun; B.spin = Math.max(0, (B.spin || 0) - dt * 1.5); B.heat = B.heat || 0; B.gun = false;
  if (down(sim, B) || (sid === sim.player && !sim.armed) || (B.cfg && B.cfg.m === 4) || !live(sim, sid)) { B.tgtP = null; return; }
  if (B.over) { B.heat -= dt * G.burst / G.cool; if (B.heat <= 0) { B.heat = 0; B.over = false; } }
  sim.basis(b); const c = sim.bc, k = b * 3, o = [c[k], c[k + 1] + .35, c[k + 2]];
  // incoming first: the one that arrives soonest and that fewer of our other guns are on already
  let T = null, bs = 1e9; const L = threats(sim, st, sid);
  for (const X of L) { const s = X.t + .5 * (X.on || 0) + (X.ref === B.last ? -.25 : 0) + dist3(X.p, o) / 2000; if (s < bs) { bs = s; T = X; } }
  // the player's trigger (G, or the key set for this gun): it shoots where the other guns aim. Incoming missiles still come first
  const M = !T && sid === sim.player && !(B.cfg && B.cfg.m === 3) && sim.bOn(B, !!sim.aux.fire, sim.armed) ? playerAim(sim, st) : null;
  if (T) { T.on = (T.on || 0) + 1; B.last = T.ref; } else if (!M) {
    // nothing incoming: aircraft and small craft that belong to an enemy
    if ((B.lookT = (B.lookT || 0) - dt) <= 0) { B.lookT = .3 + Math.random() * .1; B.prey = -1; let bd = G.range; for (const S of Naval.vessels(sim)) { if (S.id === sid || !hostile(sim, sid, S.id)) continue; const Q = track(sim, S.id); if (!Q || Q.sub || !(Q.air || Q.n <= 60) || !sees(sim, sid, S.id, Q.p)) continue; const D = dist3(Q.p, o); if (D < bd) { bd = D; B.prey = S.id; } } }
    if (B.prey >= 0) { const Q = track(sim, B.prey); if (Q && dist3(Q.p, o) < G.range + 20) T = {p: Q.p, v: Q.v, D: dist3(Q.p, o), prey: Q}; }
  }
  if (M) {
    aimTurret(sim, b, B, G, M, dt); if (B.over || !(B.onT || was) || muzzleWet(sim, b)) return;
    B.spin = Math.min(1, B.spin + dt * 9); if (B.spin < .5) return;
    const m = burst(sim, st, B, o, dt); if ((B.hitT = (B.hitT || 0) - dt) <= 0) { B.hitT = .1; bite(sim, st, B, m); }
    return;
  }
  if (!T) { B.ord = null; aimTurret(sim, b, B, G, null, dt * .25); return; }
  const D = dist3(T.p, o), lead = D / 950; aimTurret(sim, b, B, G, {dir: [T.p[0] + T.v[0] * lead - o[0], T.p[1] + T.v[1] * lead - o[1], T.p[2] + T.v[2] * lead - o[2]]}, dt);
  if (!B.onT || !B.bears || B.over || D > G.range || muzzleWet(sim, b)) return;
  B.spin = Math.min(1, B.spin + dt * 9); if (B.spin < .5) return;
  const m = burst(sim, st, B, o, dt);
  if (!T.prey) { const kps = G.kill / T.hp * (1.25 - .75 * D / G.range); if (Math.random() < 1 - Math.exp(-kps * dt)) { T.kill(); L.splice(L.indexOf(T), 1); if (sid === sim.player) st.saves = (st.saves || 0) + 1; } return; }
  // a craft: real hits, ten times a second
  if ((B.hitT = (B.hitT || 0) - dt) <= 0) {
    B.hitT = .1; bite(sim, st, B, m);
  }
}
// it is firing: heat, tracers, and word to the other players. Gives back where the muzzle is
function burst(sim, st, B, o, dt) {
  B.gun = true; B.heat += dt; if (B.heat >= GUN.ciws.burst) B.over = true;
  const a = B.aim, m = [o[0] + a[0] * 1.15, o[1] + a[1] * 1.15, o[2] + a[2] * 1.15];
  spray(sim, st, B, m, a, dt); if ((B.sayT = (B.sayT || 0) - dt) <= 0) { B.sayT = .5; if (mine(sim, B.sid)) Naval.send(sim, 'gc', m, {v: a.map(r3)}); }
  return m;
}
// a tenth of a second's worth of hits on whatever the stream meets first: a block, the ground or the water
function bite(sim, st, B, m) {
  const G = GUN.ciws, sid = B.sid; if (!st.bounds) { sim.roundBounds(); st.bounds = true; }
  const d = sim.spreadDir(B.aim, .01), r = cast(sim, m, d, G.range, sid), h = r.hits[0], at = t => [m[0] + d[0] * t, m[1] + d[1] * t, m[2] + d[2] * t], far = h ? h.t : r.end;
  for (let t = 0; t < far; t += 25) {
    const L = Math.min(25, far - t), z = at(t + L), f = floorHit(sim, at(t), z, L); if (!f) continue;
    const q = at(t + f[0]); if (f[1] === 'sea') for (let k = 0; k < 3; k++) sim.puff(q[0], q[1], q[2], 'splash', rnd(1), 4 + Math.random() * 3, rnd(1), .5, .5); else { sim.spark(q[0], q[1] + .1, q[2], 3); smoke(sim, q[0], q[1] + .2, q[2], rnd(1), 1.5, rnd(1), .4, .8, GREY); }
    return;
  }
  if (!h) return; const X = sim.blocks[h.b], q = at(h.t); hitmark(sim, {sid}, X); sim.spark(q[0], q[1], q[2], 3); if (!X.ghost) sim.hurt(h.b, G.dps * .1, {by: sid === sim.player ? sim.me : '', k: 'close-in gun', sid});
}
function spray(sim, st, B, m, a, dt) {
  B.trT = (B.trT || 0) - dt;
  while (B.trT <= 0) { B.trT += .03; const d = sim.spreadDir(a, .009), e = Math.random() * .03; st.trc.push({p: [m[0] + d[0] * e * 900, m[1] + d[1] * e * 900, m[2] + d[2] * e * 900], v: [d[0] * 900, d[1] * 900, d[2] * 900], t: .42}); if (st.trc.length > 110) st.trc.shift(); }
  if (Math.random() < .7) sim.puff(m[0], m[1], m[2], 'fire', a[0] * 14, a[1] * 14, a[2] * 14, .4 + Math.random() * .3, .05);
  if (Math.random() < .25) smoke(sim, m[0], m[1], m[2], a[0] * 4, a[1] * 4 + .5, a[2] * 4, .16, .8, GREY);
  if ((B.evT = (B.evT || 0) - dt) <= 0) { B.evT = .12; Naval.emit(sim, 'ciws', m, {sid: B.sid}); }
}
Naval.weapon('ciws', {range: GUN.ciws.range, kind: 'gun', key: null, fire() { return false; }});   // it works by itself and on the fire key, see closeIn

// ---------- missiles ----------
Naval.asms = sim => state(sim).msl.filter(M => !M.dead);
// what a missile fired from block b should go for: {tgt} or {at}, or null
function pick(sim, st, B, o, kind) {
  const ok = T => !!T && !T.sub && (kind === 'sam' ? T.air : kind === 'asm' ? !T.air : true), D = MIS[kind].range;
  const from = B.sid === sim.player ? sim.com : (Naval.body(sim, B.sid) || {c: [0, 0, 0]}).c, inR = p => Math.hypot(p[0] - from[0], p[2] - from[2]) < D;
  if (o && o.tgt !== undefined && o.tgt >= 0) { const T = track(sim, o.tgt); return ok(T) && inR(T.p) ? {tgt: o.tgt} : null; }
  if (o && o.at) return kind !== 'sam' && inR(o.at) ? {at: o.at.slice()} : null;
  if (B.sid !== sim.player) return null;
  const L = sim.lock, G = sim.mtgt;
  if (L.locked && L.sid >= 0) { const T = track(sim, L.sid); if (ok(T)) return {tgt: L.sid}; if (kind !== 'sam') return null; }
  if (G && kind !== 'sam') { if (G.sid !== undefined) { const T = track(sim, G.sid); if (ok(T) && inR(T.p)) return {tgt: G.sid}; } else if (G.p && inR(G.p)) return {at: G.p.slice()}; }
  // no lock: the contact nearest to where you're looking
  const f = st.cam ? st.cam.d : [sim.frame[0], sim.frame[1], sim.frame[2]], fl = Math.hypot(f[0], f[2]) || 1; let best = null, bs = .5;
  const rate = (p, r) => { const x = p[0] - from[0], z = p[2] - from[2], d = Math.hypot(x, z); if (d < 25 || d > D) return; const s = (x * f[0] + z * f[2]) / d / fl - d / 12000; if (s > bs) { bs = s; best = r; } };
  let K = null; if (Naval.contacts) { try { K = Naval.contacts(sim); } catch (e) { Naval.oops('contacts', e); } }
  if (Array.isArray(K) && K.length) for (const C of K) {
    if (!C || !C.p || C.kind === 'torp' || C.kind === 'missile' || C.kind === 'sub') continue;
    if (C.sid >= 0 && sim.structs[C.sid]) { const T = track(sim, C.sid); if (ok(T) && C.sid !== sim.player && !friend(sim, C.sid)) rate(C.p, {tgt: C.sid}); }
    else if (C.kind === 'false' && kind === 'asm') rate(C.p, {at: C.p.slice()});   // a jammer's ghost ship takes a real missile
  } else for (const S of Naval.vessels(sim)) { if (S.player || friend(sim, S.id)) continue; const T = track(sim, S.id); if (ok(T) && sees(sim, sim.player, S.id, T.p)) rate(T.p, {tgt: S.id}); }
  return best;
}
const friend = (sim, sid) => { const S = sim.structs[sid]; return !!(S && S.foe && !hostile(sim, S.id, sim.player)); };
const peerOf = (sim, sid) => { const S = sim.structs[sid]; return S && S.ghost && S.peer ? S.peer : ''; };
function launch(sim, st, kind, p, v, d, sid, by, T, net) {
  const M = {id: st.id++, net: net || 0, kind, p: p.slice(), v: v.slice(), d: d.slice(), sp: len3(v), t: 0, sid, by, tgt: T && T.tgt !== undefined ? T.tgt : -1, at: T && T.at ? T.at.slice() : null, lp: null, seen: new Set(), dec: null, lost: false,
    pop: Math.random() < .5, side: Math.random() < .5 ? 1 : -1, tr: 0, chk: 0, air: 0, wet: kind === 'vls' && p[1] < sim.seaAt(p[0], p[2])};
  st.msl.push(M); if (st.msl.length > 28) endMissile(sim, st, st.msl.find(x => !x.dead), false);
  return M;
}
function endMissile(sim, st, M, boom) { if (!M || M.dead) return; M.dead = true; const W = MIS[M.kind]; if (boom) sim.explode(M.p[0], M.p[1], M.p[2], W.R * .8, W.S * .7, srcOf(M, W.n)); else fizz(sim, M.p); }
function fireCell(sim, b, o, kind) {
  const B = sim.blocks[b], st = state(sim), W = MIS[kind], S = sim.structs[B.sid], me = B.sid === sim.player; if (B.dead || B.ghost || down(sim, B) || (B.cool || 0) > 0) return false;
  const gap = S.gap || (S.gap = {}); if (gap[kind] > sim.time) return false;   // one after another down the ship, not all at once
  sim.basis(b); const c = sim.bc, k = b * 3, C = [c[k], c[k + 1], c[k + 2]], depth = sim.depthAt(C[0], C[1], C[2]);
  if (kind !== 'vls' && depth > .2) return false;
  if (B.ammo === undefined) B.ammo = W.cells; if (B.ammo < 1) return false;
  if (depth > 30) { if (me) st.why = 'Too deep to launch: come up above 30 m'; return false; }
  const T = pick(sim, st, B, o, kind); if (!T) { if (me && !st.why) st.why = kind === 'sam' ? 'No aircraft in reach for your anti-air missiles' : 'No target: lock on to something, find it on radar, or pick a spot on the target map'; return false; }
  st.why = null; st.shot = sim.time;
  B.ammo--; B.load = B.load || 0; gap[kind] = sim.time + W.gap; B.cool = W.gap * .8; B.shotT = sim.time; B.cell = W.cells - 1 - B.ammo;
  const v = sim.blockVel(b, [0, 0, 0]); let d, p;
  if (kind === 'vls') { d = v3n(sim.localDir(b, 0, 1, 0, [0, 0, 0])); if (d[1] < .3) d = [0, 1, 0]; const q = B.cell; const s = sim.localDir(b, 1, 0, 0, [0, 0, 0]), u = sim.localDir(b, 0, 0, 1, [0, 0, 0]), x = q & 1 ? .22 : -.22, z = q & 2 ? .22 : -.22; p = [C[0] + d[0] * .9 + s[0] * x + u[0] * z, C[1] + d[1] * .9 + s[1] * x + u[1] * z, C[2] + d[2] * .9 + s[2] * x + u[2] * z]; }
  else { d = B.aim && kind === 'sam' ? B.aim.slice() : Naval.dir(sim, b); if (kind === 'asm') d = v3n([d[0], Math.max(d[1], .3), d[2]]); p = [C[0] + d[0] * 1.2, C[1] + d[1] * 1.2 + .25, C[2] + d[2] * 1.2]; }
  const V = [v[0] + d[0] * W.v0, v[1] + d[1] * W.v0, v[2] + d[2] * W.v0].map(r1), net = me ? 1 + Math.floor(Math.random() * 1e9) : 0, M = launch(sim, st, kind, p, V, d, B.sid, me ? sim.me : '', T, net);
  launchFx(sim, st, M, d, v); kick(sim, st, B.sid, p, d, 120); reveal(sim, B.sid);
  if (me) { const tr = T.tgt !== undefined ? track(sim, T.tgt) : null, at = T.at || (tr ? tr.p : p); Naval.send(sim, 'gm', p, {v: V, g: kind[0], i: net, tg: T.tgt !== undefined ? peerOf(sim, T.tgt) : '', at: at.map(r1)}); }
  return true;
}
function launchFx(sim, st, M, d, v) {
  const p = M.p;
  if (M.wet) { for (let k = 0; k < 10; k++) sim.puff(p[0], p[1], p[2], 'splash', rnd(2), 1 + Math.random() * 2, rnd(2), .5, .4); }
  else {
    flash(sim, p, [-d[0], -d[1], -d[2]], v, .5);
    for (let k = 0; k < 14; k++) { const a = Math.random() * 6.283, s = 2 + Math.random() * 5; smoke(sim, p[0], p[1], p[2], v[0] - d[0] * 3 + Math.cos(a) * s, v[1] + Math.random() * 1.5, v[2] - d[2] * 3 + Math.sin(a) * s, .6 + Math.random() * .4, 2 + Math.random() * 1.5, WHITE); }
  }
  Naval.emit(sim, {asm: 'asmfire', vls: 'vlsfire', sam: 'samfire'}[M.kind], p, {wet: M.wet ? 1 : 0, sid: M.sid});
}
Naval.weapon('asm', {range: MIS.asm.range, kind: 'missile', key: 'missile', fire: (sim, b, o) => fireCell(sim, b, o, 'asm')});
Naval.weapon('vls', {range: MIS.vls.range, kind: 'missile', key: 'missile', fire: (sim, b, o) => fireCell(sim, b, o, 'vls')});
Naval.weapon('sam', {range: MIS.sam.range, kind: 'missile', key: 'missile', fire: (sim, b, o) => { order(sim, sim.blocks[b], o); return fireCell(sim, b, o, 'sam'); }});

// what the seeker knows: it can lose a target that hides (cloak, smoke, stealth) and be pulled off by decoys
function seek(sim, st, M) {
  if (M.dec) { if (dist3(M.dec.p, M.p) < 30 || !(Naval.decoys || []).includes(M.dec)) { M.lp = M.dec.p.slice(); M.dec = null; M.lost = true; } return; }
  let T = M.tgt >= 0 ? track(sim, M.tgt) : null;
  if (T && !T.sub && sees(sim, M.sid, M.tgt, T.p)) M.lost = false; else if (M.tgt >= 0) M.lost = true;
  for (const D of Naval.decoys || []) {
    if (!D || !D.p || (D.sim && D.sim !== sim) || D.kind !== 'chaff' || D.sid === M.sid || M.seen.has(D)) continue;
    if (dist3(D.p, M.p) > 650 || (T && dist3(D.p, T.p) > 220)) continue;
    M.seen.add(D); if (Math.random() < (M.kind === 'asm' ? .5 : .4)) { M.dec = D; M.lost = false; return; }
  }
  if (T && T.air && sim.flareN.length && !M.flr) { const n = sim.flareN[sim.flareN.length - 1].n, q = [sim.px[n], sim.py[n], sim.pz[n]]; if (dist3(q, T.p) < 120) { M.flr = 1; if (Math.random() < .5) { M.lost = true; M.tgt = -1; M.lp = q; return; } } }
  // lost it, or fired without one: whatever enemy it finds in front of it
  if ((M.lost || (M.tgt < 0 && !M.at)) && M.air > 1.5) {
    let bd = 900; for (const S of Naval.vessels(sim)) { if (S.id === M.sid || (S.foe && sim.structs[M.sid] && !hostile(sim, S.id, M.sid))) continue; const Q = track(sim, S.id); if (!Q || Q.sub || Q.air !== (M.kind === 'sam') && M.kind !== 'vls') continue; const x = Q.p[0] - M.p[0], y = Q.p[1] - M.p[1], z = Q.p[2] - M.p[2], D = Math.hypot(x, y, z); if (D < bd && (x * M.d[0] + z * M.d[2]) / D > .8 && sees(sim, M.sid, S.id, Q.p)) { bd = D; M.tgt = S.id; M.lost = false; } }
  }
}
function stepMissiles(sim, st, dt) {
  const L = st.msl;
  for (let i = L.length - 1; i >= 0; i--) {
    const M = L[i]; if (M.dead) { L.splice(i, 1); continue; }
    const W = MIS[M.kind], p = M.p; M.t += dt; const sea = sim.seaAt(p[0], p[2]);
    // out of the water: from now on it's a rocket
    if (M.wet && p[1] > sea) { M.wet = false; splash(sim, st, p[0], p[2], 1.7); M.sp = Math.max(M.sp, 26); launchFx(sim, st, M, [0, 1, 0], [0, 0, 0]); }
    if (!M.wet) M.air += dt;
    if ((M.chk -= dt) <= 0) { M.chk = .2; seek(sim, st, M); }
    let T = null, Tv = null, tr = null;
    if (M.dec) T = M.dec.p; else if (M.tgt >= 0 && !M.lost) { tr = track(sim, M.tgt); if (tr) { T = tr.p; Tv = tr.v; M.lp = [T[0], T[1], T[2]]; } } else if (M.lost && M.lp) T = M.lp; else if (M.at) T = M.at;
    if (T && M.lost && Math.hypot(T[0] - p[0], T[2] - p[2]) < 45) { M.lp = null; M.tgt = -1; T = null; }   // where it last saw it: nothing there, so straight on
    const fuel = M.air < W.life, D = T ? Math.hypot(T[0] - p[0], T[2] - p[2]) : 1e9; let w = M.d.slice();
    if (M.wet) w = [0, 1, 0];
    else if (!fuel) w = [M.d[0], M.d[1] - dt * 1.2, M.d[2]];
    else if (M.kind === 'vls' && M.air < .75) w = [0, 1, 0];
    else if (M.kind === 'sam' && M.air < .2) w = M.d;
    else {
      let x = M.d[0], z = M.d[2], aim = null;
      if (T) { const tg = Math.min(5, dist3(T, p) / Math.max(90, M.sp)), V = Tv || [0, 0, 0]; aim = [T[0] + V[0] * tg, T[1] + V[1] * tg, T[2] + V[2] * tg]; x = aim[0] - p[0]; z = aim[2] - p[2]; }
      const l = Math.hypot(x, z) || 1; x /= l; z /= l;
      if (M.kind === 'asm') {
        // up off the rail, then down to three metres over the waves (or the ground), looking far enough ahead to climb over an island
        let up;
        if (M.air < .7) up = .38;
        else {
          const H = (s, a) => { const X = p[0] + M.d[0] * s, Z = p[2] + M.d[2] * s, g = sim.ground ? sim.terrain.h(X, Z) : -1e9, y = sim.seaAt(X, Z); return (Math.max(g + (g > y ? 5 : 3), y + 3) + a - p[1]) / Math.max(12, s); };
          up = clamp(Math.max(H(M.sp * .16, 0) * .9, H(M.sp * .5, 0), H(M.sp * 1, -1), H(M.sp * 1.8, -2)), -.3, .85);
          if (aim && D < 520) {
            const steep = (aim[1] + .3 - p[1]) / Math.max(D, 1);
            if (M.pop) { if (D > 230) up = Math.max(up, clamp((sim.water + 38 - p[1]) / 90, -.1, .5)); else if (D < 175 || p[1] > sim.water + 30) up = steep; }
            else if (D < 150 && !(up > .15)) up = steep;
          }
        }
        const h = 1 / Math.hypot(1, up); w = [x * h, up * h, z * h];
      } else if (aim) {
        // ships and places: come down on them from above. Aircraft: straight at where they will be
        const hi = tr && tr.air || M.kind === 'sam' ? 0 : clamp(D * .55 - 14, 0, 150); w = v3n([aim[0] - p[0], aim[1] + hi - p[1], aim[2] - p[2]]);
      } else w = v3n([x, clamp((sim.water + 40 - p[1]) / 100, -.3, .4), z]);
    }
    // turn towards it, no faster than its fins allow
    { const c = clamp(M.d[0] * w[0] + M.d[1] * w[1] + M.d[2] * w[2], -1, 1), a = Math.acos(c), k = W.turn * clamp(M.sp / 120, .45, 1) * dt * (M.wet ? 2 : 1);
      if (a > 1e-4) { if (c < -.999) w = v3n([-M.d[2] * M.side, .2, M.d[0] * M.side]); const f = Math.min(1, k / a), s = Math.sin(a) || 1, q0 = Math.abs(c) > .9995 ? 1 - f : Math.sin((1 - f) * a) / s, q1 = Math.abs(c) > .9995 ? f : Math.sin(f * a) / s; M.d = v3n([M.d[0] * q0 + w[0] * q1, M.d[1] * q0 + w[1] * q1, M.d[2] * q0 + w[2] * q1]); } }
    M.sp = M.wet ? Math.min(30, M.sp + 26 * dt) : fuel ? Math.min(W.top, M.sp + W.acc * dt) : Math.max(60, M.sp - 40 * dt);
    const v = M.v = [M.d[0] * M.sp, M.d[1] * M.sp, M.d[2] * M.sp], q = [p[0] + v[0] * dt, p[1] + v[1] * dt, p[2] + v[2] * dt], seg = dist3(p, q) || 1e-6;
    const F = floorHit(sim, p, q, seg, M.wet || M.air < .3), r = cast(sim, p, M.d, F ? Math.max(.01, F[0]) : seg, M.sid), at = t => [p[0] + M.d[0] * t, p[1] + M.d[1] * t, p[2] + M.d[2] * t];
    let P = null;
    const h = r.hits[0];
    if (h) { const B = sim.blocks[h.b]; hitmark(sim, M, B); P = at(h.t + (B.ghost ? 0 : .7)); if (!B.ghost) { sim.hurt(h.b, 8, srcOf(M, W.n)); if (P[1] < sim.seaAt(P[0], P[2]) + 1.4) flood(sim, h.b, .6); } }
    else if (r.shield) P = at(r.end);
    else if (F) { P = at(F[0]); if (F[1] === 'sea') splash(sim, st, P[0], P[2], 1.6); }
    else if (W.fuse && tr && T) {
      // aircraft: near enough is good enough. Its closest point during this frame
      const x = T[0] - p[0], y = T[1] - p[1], z = T[2] - p[2], u = v[0] - tr.v[0], o = v[1] - tr.v[1], n = v[2] - tr.v[2], vv = u * u + o * o + n * n || 1, tc = clamp((x * u + y * o + z * n) / vv, 0, dt);
      if (tr.air && Math.hypot(x - u * tc, y - o * tc, z - n * tc) < W.fuse) { P = at(M.sp * tc); hitmark(sim, M, sim.blocks[sim.structs[M.tgt].blocks[0]]); }
    } else if (M.at && !M.dec && dist3(M.at, q) < 4) P = q;
    if (P) { M.p = P; M.dead = true; sim.explode(P[0], P[1], P[2], W.R, W.S, srcOf(M, W.n)); L.splice(i, 1); continue; }
    M.p = q;
    // exhaust
    if ((M.tr -= dt) <= 0) {
      M.tr = M.air < 2.2 || sim.parts.length < 500 ? .035 : .08; const b = [q[0] - M.d[0] * W.len, q[1] - M.d[1] * W.len, q[2] - M.d[2] * W.len];
      if (M.wet) sim.puff(b[0], b[1], b[2], 'splash', rnd(1.5), 1 + Math.random() * 2, rnd(1.5), .4, .5);
      else if (fuel) { sim.puff(b[0], b[1], b[2], 'fire', v[0] * .75, v[1] * .75, v[2] * .75, .75, .08); smoke(sim, b[0], b[1], b[2], rnd(.6), rnd(.6), rnd(.6), M.air < 1.5 ? .42 : .24, M.air < 1.5 ? 3.2 : 1.5, WHITE); }
    }
  }
}

// ---------- every frame ----------
Naval.on('block', (sim, B) => { if (CELLS.includes(B.t)) { B.ammo = MIS[B.t].cells; B.load = 0; } if (TURRETS.includes(B.t) || CELLS.includes(B.t)) { B.rot = B.rot | 0; B.cool = 0; } });
Naval.on('input', (s, app, dt, o) => {
  const st = state(s); if (o.view && o.view.camera) { const d = _cd || (_cd = new THREE.Vector3()); o.view.camera.getWorldDirection(d); const p = o.view.camera.position; st.cam = {p: [p.x, p.y, p.z], d: [d.x, d.y, d.z]}; }
  if (o.chars || !s.armed) return;
  if (Naval.held('navguns')) s.aux.fire = true; if (Naval.held('navmsl')) s.aux.missile = true;
});
let _cd = null;
Naval.on('frame', (sim, dt) => {
  const W = Naval.st(sim).parts; if (!TURRETS.some(k => W[k]) && !W.asm && !W.vls) return;
  const st = state(sim), can = sim.armed && !(sim.empT > 0), P = sim.player; st.bounds = false;
  for (const k of TURRETS) for (const b of W[k] || []) {
    const B = sim.blocks[b]; if (B.dead) continue;
    if (B.ghost) { if (B.sprayT > 0) { B.sprayT -= dt; B.spin = 1; if (B.aim) { sim.basis(b); const c = sim.bc, i = b * 3; spray(sim, st, B, [c[i] + B.aim[0] * 1.15, c[i + 1] + .35 + B.aim[1] * 1.15, c[i + 2] + B.aim[2] * 1.15], B.aim, dt); } } else B.spin = 0; continue; }
    B.cool = Math.max(0, (B.cool || 0) - dt);
    if (k === 'ciws') { closeIn(sim, st, b, B, dt); continue; }
    if (k === 'sam') { let O = orderOf(sim, st, B); if (O && O.tgt >= 0) { const T = track(sim, O.tgt); if (!T || !T.air) O = null; } else O = null; aimTurret(sim, b, B, GUN.sam, O, dt); continue; }
    aimTurret(sim, b, B, GUN[k], orderOf(sim, st, B), dt);
    if (B.salvo) { for (let q = 0; q < B.salvo.length; q++) B.salvo[q] -= dt; if (B.salvo[0] <= 0) { B.salvo.shift(); const n = 2 - B.salvo.length, sd = [-.58, .58, 0][n]; (B.gunT || (B.gunT = [-9, -9, -9]))[n] = sim.time; gunShot(sim, st, b, 'b', sd, 3.4); if (!B.salvo.length) B.salvo = null; } }
    if (B.wait !== undefined && (B.wait -= dt) <= 0) { B.wait = undefined; if (!down(sim, B) && !muzzleWet(sim, b)) { B.cool = GUN.broadside.rate; B.onT = true; gunShot(sim, st, b, 'r', 0, 1.35); } }
  }
  for (const k of CELLS) for (const b of W[k] || []) { const B = sim.blocks[b]; if (B.dead || B.ghost) continue; if (k !== 'sam') B.cool = Math.max(0, (B.cool || 0) - dt); if (B.ammo < MIS[k].cells && (B.load += dt) >= MIS[k].load) { B.load = 0; B.ammo++; } }
  // the player's keys
  const fire = can && !!sim.aux.fire, alt = can && !!sim.aux.missile; st.why = null;
  for (const k of ['deckgun', 'bigturret']) for (const b of W[k] || []) { const B = sim.blocks[b]; if (B.sid === P && !B.dead && !B.ghost && sim.bOn(B, fire, can)) Naval.weapons[k].fire(sim, b); }
  if (W.broadside) { const all = list(sim, 'broadside'); if (fire) for (const b of broadsides(sim, st)) { const B = sim.blocks[b]; if (sim.bOn(B, true, can)) Naval.weapons.broad.fire(sim, b); } else for (const b of all) { const B = sim.blocks[b]; if (B.sid === P && !B.dead && !B.ghost && B.cfg && B.cfg.m && sim.bOn(B, false, can)) Naval.weapons.broad.fire(sim, b); } }
  let shot = false; for (const k of CELLS) for (const b of W[k] || []) { const B = sim.blocks[b]; if (B.sid === P && !B.dead && !B.ghost && sim.bOn(B, alt, can) && Naval.weapons[k].fire(sim, b)) shot = true; }
  if (alt && !shot && st.why && !(st.shot > sim.time - 2) && !(st.toldT > sim.time)) { st.toldT = sim.time + 4; Naval.toast(st.why); }
  if (st.kicks.length) kicks(sim, st, dt);
});
Naval.on('after', (sim, dt) => {
  const n = Naval.st(sim).gun; if (!n) return;
  if (n.shells.length || n.msl.length) { sim.roundBounds(); stepShells(sim, n, dt); stepMissiles(sim, n, dt); }
  for (let i = n.trc.length - 1; i >= 0; i--) { const T = n.trc[i]; T.t -= dt; T.v[1] -= sim.g * dt; for (let a = 0; a < 3; a++) T.p[a] += T.v[a] * dt; if (T.t <= 0 || T.p[1] < sim.water) n.trc.splice(i, 1); }
  for (let i = n.cols.length - 1; i >= 0; i--) { const C = n.cols[i]; C.t += dt; if (C.t > 1.1 + C.s * .75) n.cols.splice(i, 1); }
});
Naval.on('lockWeapon', sim => ['deckgun', 'bigturret', 'asm', 'vls', 'sam', 'broadside', 'ciws'].some(k => Naval.has(sim, k)) ? true : undefined);
// other players see how many rounds are left (lids and tubes) and when the close-in gun is firing
Naval.on('level', (s, B) => B.t === 'ciws' ? (B.gun ? 31 : 0) : CELLS.includes(B.t) ? Math.max(0, Math.min(31, B.ammo | 0)) : undefined);
Naval.on('ghostLevel', (sim, B, b, lv) => { if (CELLS.includes(B.t)) B.ammo = lv; else if (B.t === 'ciws' && lv > 15) B.sprayT = Math.max(B.sprayT || 0, .15); });

// ---------- other players' shots ----------
const vec = (a, lim) => Array.isArray(a) && a.length === 3 && a.every(x => typeof x === 'number' && isFinite(x) && Math.abs(x) <= lim);
Naval.on('net', (sim, kind, p, e, from) => {
  if (kind !== 'gs' && kind !== 'gm' && kind !== 'gx' && kind !== 'gc') return;
  const st = state(sim), sid = from.sid; if (!(sid >= 0) || !sim.structs[sid]) return;
  // nobody fires more than a whole fleet could: a bucket of 40 shots that refills at 20 a second
  const now = sim.time, Q = st.rate.get(sid) || {n: 40, t: now}; Q.n = Math.min(40, Q.n + Math.max(0, now - Q.t) * 20); Q.t = now; st.rate.set(sid, Q); if (Q.n < 1) return; Q.n--;
  if (kind === 'gx') { const M = st.msl.find(m => m.net && m.net === e.i && m.tgt === sid); if (M) endMissile(sim, st, M, true); return; }   // only the ship it was after can say it shot it down
  const o = Naval.body(sim, sid); if (!o || dist3(o.c, p) > o.r + 60) return;
  const nearest = t => { let B = null, bd = 16; for (const b of list(sim, t)) { const X = sim.blocks[b]; if (X.dead || X.sid !== sid) continue; const i = X.n[0], d = Math.hypot(sim.px[i] - p[0], sim.py[i] - p[1], sim.pz[i] - p[2]); if (d < bd) { bd = d; B = X; } } return B; };
  if (kind === 'gs') {
    const k = e.g; if (!vec(e.v, 700) || !(k === 'd' || k === 'b' || k === 'r')) return; const s = len3(e.v); if (s < 60 || s > GUN[KIND[k]].v + 160) return;
    const B = nearest(KIND[k]); if (B && k === 'b') { const L = B.gunT || (B.gunT = [-9, -9, -9]); B.gn = ((B.gn || 0) + 1) % 3; L[B.gn] = now; }
    shoot(sim, st, k, p, e.v, sid, from.by); gunFx(sim, st, k, p, v3n(e.v.slice()), o.v, k === 'b' ? null : B, sid); return;
  }
  if (kind === 'gm') {
    const k = {a: 'asm', v: 'vls', s: 'sam'}[e.g]; if (!k || !vec(e.v, 500) || !vec(e.at, 9000)) return;
    const tg = typeof e.tg === 'string' ? e.tg.slice(0, 80) : ''; let T = {at: e.at};
    if (tg && tg === Net.myPeer()) T = {tgt: sim.player}; else if (tg) { const S = sim.structs.find(S => S && S.ghost && S.peer === tg && live(sim, S.id)); if (S) T = {tgt: S.id}; }
    const M = launch(sim, st, k, p, e.v, v3n(e.v.slice()), sid, from.by, T, typeof e.i === 'number' && isFinite(e.i) ? e.i : 0); launchFx(sim, st, M, M.d, o.v); const B = nearest(k); if (B) B.shotT = now; return;
  }
  const B = nearest('ciws'); if (B && vec(e.v, 1.01) && len3(e.v) > .5) { B.aim = v3n(e.v.slice()); B.sprayT = .55; }
});

// ---------- buttons, reload readout, warning ----------
const own = (s, ks) => { const out = []; for (const k of ks) for (const b of list(s, k)) { const B = s.blocks[b]; if (B.sid === s.player && !B.dead && !B.ghost) out.push(B); } return out; };
const GK = ['deckgun', 'bigturret', 'broadside', 'ciws'];
// close-in guns alone need this button only where the engine's own Fire button isn't showing and they have no key of their own
const ownFire = s => { const f = document.querySelector('.act[data-a="fire"]'); return (!f || f.hidden) && own(s, ['ciws']).some(B => !(B.cfg && B.cfg.m)); };
Naval.action({id: 'navguns', key: 'KeyG', cap: 'G', hold: true, share: true, when: s => GK.some(k => k !== 'ciws' && Naval.has(s, k)) || ownFire(s),
  label: s => Naval.has(s, 'bigturret') ? 'Main guns' : Naval.has(s, 'deckgun') ? 'Deck guns' : Naval.has(s, 'broadside') ? 'Broadside' : 'Close-in guns',
  badge(s) { const L = own(s, GK), wait = B => B.t === 'ciws' ? (B.over ? B.heat * GUN.ciws.cool / GUN.ciws.burst : 0) : B.cool || 0, n = L.filter(B => !(wait(B) > 0)).length; return !L.length ? '' : n ? n + '/' + L.length : Math.ceil(Math.min(...L.map(wait))) + ' s'; }});
Naval.action({id: 'navmsl', key: 'KeyY', cap: 'Y', hold: true, share: true, when: s => CELLS.some(k => Naval.has(s, k)), label: 'Missiles',
  badge(s) { const L = own(s, CELLS), n = L.reduce((a, B) => a + (B.ammo || 0), 0); return !L.length ? '' : n || Math.ceil(Math.min(...L.map(B => MIS[B.t].load - B.load))) + ' s'; }});
// the engine only offers its target map to mortars and seekers; ship guns and missiles use it too
Naval.action({id: 'navmap', key: 'Backquote', cap: '`', label: 'Target map', when: s => { const el = document.querySelector('.act[data-a="tmap"]'); return !!el && el.hidden && ['deckgun', 'bigturret', 'asm', 'vls'].some(k => Naval.has(s, k)); },
  press() { const el = document.querySelector('.act[data-a="tmap"]'); if (el) el.dispatchEvent(new PointerEvent('pointerdown', {cancelable: true})); }, on: () => { const m = document.getElementById('tmap'); return !!m && !m.hidden; }});
let warnEl = null, warnTxt = '', alarm = 0;
function incoming(sim) { let n = 0, near = null, bd = 1e9; const st = Naval.st(sim).gun; if (st) for (const M of st.msl) if (M.tgt === sim.player && !M.dead && !M.dec && !M.lost) { n++; const d = dist3(M.p, sim.com); if (d < bd) { bd = d; near = M; } } return near ? {n, d: bd, M: near} : null; }
Naval.on('hud', (sim, app) => {
  const I = app.mode === 'run' ? incoming(sim) : null; let t = '';
  if (I) { const st = state(sim), f = st.cam ? st.cam.d : [1, 0, 0], a = Math.atan2(I.M.p[2] - sim.com[2], I.M.p[0] - sim.com[0]) - Math.atan2(f[2], f[0]); t = (I.n > 1 ? I.n + ' missiles ' : 'Missile ') + '↑↗→↘↓↙←↖'[Math.round(((a % 6.283) + 6.283) % 6.283 / (Math.PI / 4)) % 8] + ' ' + Math.round(I.d / 10) * 10 + ' m' + (Naval.has(sim, 'chaff') ? ' · chaff 7' : ''); }
  if (t) { const o = document.querySelector('#nwarn, .nwarn'); if (o && !o.hidden && o.textContent.includes('Missile')) t = ''; }   // the radar set is already calling it out
  if (!warnEl && t) { const w = document.getElementById('warn'); if (!w) return; warnEl = document.createElement('div'); warnEl.id = 'gwarn'; warnEl.setAttribute('aria-live', 'assertive'); warnEl.style.cssText = "position:absolute;left:50%;transform:translateX(-50%);pointer-events:none;z-index:1;font:700 15px/1 var(--f-disp);letter-spacing:.14em;text-transform:uppercase;padding:6px 12px;border-radius:6px;background:rgba(255,90,67,.88);color:#1a0502;white-space:nowrap"; w.parentNode.insertBefore(warnEl, w.nextSibling); }
  if (!warnEl) return; if (t !== warnTxt) { warnTxt = t; warnEl.textContent = t; warnEl.hidden = !t; }
  if (t) { const w = document.getElementById('warn'); warnEl.style.top = w.offsetTop + (w.offsetHeight ? w.offsetHeight + 5 : 0) + 'px'; }
  if (t && (alarm -= .1) <= 0) { alarm = clamp(I.d / 500, .15, .8); Sound.beep(1180, .08); }
});

// ---------- drawing ----------
let V = null;   // instanced meshes, made the first time they are needed and kept for good
function gear(view) {
  const add = c => new THREE.MeshBasicMaterial({color: c, transparent: true, opacity: .95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false});
  const im = (g, m, n) => { const M = new THREE.InstancedMesh(g, m, n); M.frustumCulled = false; M.count = 0; view.scene.add(M); return M; };
  // a missile, pointing up its y axis, 2.5 m long: body, dark nose, orange band, four fins at the tail and four small wings
  const parts = [], part = (g, c) => { g = g.toNonIndexed ? g.toNonIndexed() : g; parts.push([g, new THREE.Color(c)]); };
  const cy = (r0, r1, y0, y1, c) => { const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, 12); g.translate(0, (y0 + y1) / 2, 0); part(g, c); };
  cy(.13, .15, -1.25, -1.05, 0x2a2f35); cy(.15, .15, -1.05, .75, 0xe4e9ee); cy(.152, .152, .5, .6, 0xe0672e); cy(.15, .09, .75, 1.1, 0x3a4149); cy(.09, .01, 1.1, 1.3, 0x3a4149);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; for (const [w, h, y] of [[.3, .3, -1], [.24, .42, -.1]]) { const g = new THREE.BoxGeometry(w, h, .025); g.translate(.13 + w / 2, y, 0); g.rotateY(a); part(g, 0x7d8894); } }
  const pos = [], nor = [], col = []; for (const [g, c] of parts) { pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b); g.dispose(); }
  const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); mg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); mg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const fl = new THREE.ConeGeometry(.16, 1, 10, 1, true); fl.rotateX(Math.PI); fl.translate(0, -.5, 0);
  // a column of water: narrow waist, ragged spreading crown
  const lp = [[.5, 0], [.3, .08], [.2, .3], [.2, .55], [.3, .8], [.26, .93], [.1, 1]].map(q => new THREE.Vector2(q[0], q[1])), cg = new THREE.LatheGeometry(lp, 11), cp = cg.attributes.position;
  for (let i = 0; i < cp.count; i++) { const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), a = Math.atan2(z, x), k = 1 + .22 * Math.sin(a * 3 + y * 9) + .12 * Math.sin(a * 5 - y * 14); cp.setX(i, x * k); cp.setZ(i, z * k); cp.setY(i, y * (1 + (y > .7 ? .12 * Math.sin(a * 4) : 0))); } cg.computeVertexNormals();
  const rg = new THREE.RingGeometry(.86, 1, 40); rg.rotateX(-Math.PI / 2); const tk = []; for (let k = 0; k < 4; k++) { const g = new THREE.PlaneGeometry(.34, .07); g.rotateX(-Math.PI / 2); g.translate(1, 0, 0); g.rotateY(k * Math.PI / 2); tk.push(g); }
  const mark = new THREE.Group(), mm = new THREE.MeshBasicMaterial({color: 0xffb02e, transparent: true, opacity: .6, depthTest: false, depthWrite: false, toneMapped: false}); mark.add(new THREE.Mesh(rg, mm)); for (const g of tk) mark.add(new THREE.Mesh(g, mm)); mark.visible = false; mark.renderOrder = 5; view.scene.add(mark);
  const streak = new THREE.CylinderGeometry(.5, .12, 1, 6); streak.translate(0, -.5, 0);
  V = {scene: view.scene, mis: im(mg, new THREE.MeshStandardMaterial({vertexColors: true, roughness: .45, metalness: .25}), 28), flame: im(fl, add(0xffb860), 28), glow: im(streak, add(0xffffff), 200), ball: im(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshStandardMaterial({color: 0x1c2024, roughness: .6, metalness: .4}), 90),
    col: im(cg, new THREE.MeshStandardMaterial({color: 0xf2f8fb, roughness: .95, metalness: 0, transparent: true, opacity: .86, side: THREE.DoubleSide}), 24), mark, mm};
  V.mis.castShadow = true;
}
const _m = new THREE.Matrix4(), _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _c = new THREE.Color();
function put(mesh, i, p, d, w, l) {
  _Y.set(d[0], d[1], d[2]).normalize(); if (Math.abs(_Y.y) > .9) _X.set(1, 0, 0); else _X.set(0, 1, 0);
  _X.addScaledVector(_Y, -_X.dot(_Y)).normalize(); _Z.crossVectors(_X, _Y); _X.multiplyScalar(w); _Z.multiplyScalar(w); _Y.multiplyScalar(l); _m.makeBasis(_X, _Y, _Z); _m.setPosition(p[0], p[1], p[2]); mesh.setMatrixAt(i, _m);
}
Naval.on('view', (view, sim, dt) => {
  const st = sim && Naval.st(sim).gun, off = !st || view.previewMode || view.replayT !== undefined || view.replayN !== undefined;
  if (off || !(st.shells.length || st.msl.length || st.trc.length || st.cols.length || st.free)) { if (V) { for (const k of ['mis', 'flame', 'glow', 'ball', 'col']) V[k].count = 0; V.mark.visible = false; } return; }
  if (!V) gear(view);
  const C = view.camera.position, thick = (p, w) => Math.max(w, Math.hypot(p[0] - C.x, p[1] - C.y, p[2] - C.z) * .0021);   // keep far-off shots visible
  let g = 0, b = 0, m = 0; const col = (r, G, B) => { _c.setRGB(r, G, B); V.glow.setColorAt(g, _c); };
  for (const S of st.shells) {
    if (S.wet !== undefined) continue; const big = S.k === 'b';
    if (S.k !== 'r') { put(V.glow, g, S.p, S.v, thick(S.p, big ? .5 : .26), Math.min(S.t * 200, big ? 11 : 9)); col(1, big ? .42 : .62, big ? .14 : .22); g++; }
    if (b < 90) { put(V.ball, b, S.p, S.v, S.k === 'r' ? thick(S.p, .17) : big ? .24 : .09, S.k === 'r' ? thick(S.p, .17) : big ? .62 : .24); b++; }
  }
  for (const T of st.trc) { if (g >= 200) break; put(V.glow, g, T.p, T.v, thick(T.p, .1), 7); col(1, .8, .32); g++; }
  for (const M of st.msl) { if (M.dead || m >= 28) continue; const s = MIS[M.kind].len / 1.25; put(V.mis, m, M.p, M.d, Math.max(s, 1), s); const L = M.wet || M.air > MIS[M.kind].life ? .001 : (1.7 + Math.random() * .8) * s; put(V.flame, m, [M.p[0] - M.d[0] * 1.2 * s, M.p[1] - M.d[1] * 1.2 * s, M.p[2] - M.d[2] * 1.2 * s], M.d, thick(M.p, .9), L); m++; }
  let n = 0; for (const Q of st.cols) { const T = 1.1 + Q.s * .75, u = Q.t / T, h = Q.s * 5.6 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(u, .62))), .8), w = Q.s * (.75 + u * 1.5) * Math.min(1, (1 - u) * 3); _m.makeRotationY(Q.r); _m.scale(_X.set(w, Math.max(.01, h), w)); _m.setPosition(Q.x, Q.y - .2, Q.z); V.col.setMatrixAt(n++, _m); }
  for (const [k, c] of [['mis', m], ['flame', m], ['glow', g], ['ball', b], ['col', n]]) { V[k].count = c; V[k].instanceMatrix.needsUpdate = true; if (V[k].instanceColor) V[k].instanceColor.needsUpdate = true; }
  // no lock and no map target: a ring on the water shows where the guns are ranged, green once they point there
  const F = st.free && sim.armed && (Naval.has(sim, 'deckgun') || Naval.has(sim, 'bigturret') || Naval.has(sim, 'ciws') && sim.aux.fire) ? st.free : null; V.mark.visible = !!F;
  if (F) { const s = Math.max(2.2, Math.hypot(F[0] - C.x, F[2] - C.z) * .014); V.mark.position.set(F[0], F[1] + .4, F[2]); V.mark.scale.set(s, 1, s); V.mark.rotation.y = 0; const on = own(sim, ['deckgun', 'bigturret']).some(B => B.onT && B.bears); V.mm.color.setHex(on ? 0x6fe39a : 0xffb02e); }
});

// ---------- models ----------
// a solid between two outlines (lists of [x, z], same number of corners) at heights y0 and y1: sloped armour, flat facets
function slab(lo, hi, y0, y1) {
  const n = lo.length, P = [], tri = (a, b, c) => P.push(...a, ...b, ...c), L = lo.map(q => [q[0], y0, q[1]]), H = hi.map(q => [q[0], y1, q[1]]);
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(L[i], H[i], L[j]); tri(L[j], H[i], H[j]); }
  for (let i = 1; i < n - 1; i++) { tri(H[0], H[i + 1], H[i]); tri(L[0], L[i], L[i + 1]); }
  // outlines may run either way round: make every face look outward
  let vol = 0; for (let i = 0; i < P.length; i += 9) vol += P[i] * (P[i + 4] * P[i + 8] - P[i + 5] * P[i + 7]) - P[i + 1] * (P[i + 3] * P[i + 8] - P[i + 5] * P[i + 6]) + P[i + 2] * (P[i + 3] * P[i + 7] - P[i + 4] * P[i + 6]);
  if (vol < 0) for (let i = 0; i < P.length; i += 9) for (let a = 0; a < 3; a++) { const t = P[i + 3 + a]; P[i + 3 + a] = P[i + 6 + a]; P[i + 6 + a] = t; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g;
}
const geo = {}, once = (k, f) => geo[k] || (geo[k] = f());
// recoil of a barrel: back fast, forward slowly. t: s since the shot
const run = (t, T) => t < 0 || t > T ? 0 : t < .05 ? t / .05 : 1 - (t - .05) / (T - .05);
Naval.models.deckgun = (o, B, {M, G, mk, cylX, body, turret}) => {
  const c = body(B, M.slate);
  turret(o, B, (yaw, pitch) => {
    mk(yaw, G.cyl, M.dark, [0, -.2, 0], [.47, .12, .47]);
    mk(yaw, once('dg', () => slab([[-.46, -.36], [.3, -.4], [.52, -.2], [.52, .2], [.3, .4], [-.46, .36]], [[-.36, -.24], [.1, -.26], [.24, -.12], [.24, .12], [.1, .26], [-.36, .24]], -.14, .5)), c);
    mk(yaw, G.box, M.dark, [.37, .17, 0], [.2, .34, .17], [0, 0, .42]);   // the slot the gun rises through
    mk(yaw, G.box, M.dark, [-.2, .53, .1], [.14, .06, .12]); mk(yaw, G.sph, M.gun, [-.05, .5, -.13], [.09, .1, .09]); mk(yaw, G.box, M.steel, [-.47, .1, 0], [.03, .4, .3]);
    pitch.position.set(.1, .22, 0); o.bar = new THREE.Group(); pitch.add(o.bar);
    cylX(o.bar, M.gun, .1, .75, .085); cylX(o.bar, M.gun, .75, 2.05, .055); cylX(o.bar, M.dark, 1.15, 1.42, .08); cylX(o.bar, M.dark, 1.95, 2.12, .078);
  });
  o.anim = (o, B, sim) => { o.bar.position.x = -.34 * run(sim.time - (B.shotT === undefined ? -9 : B.shotT), .55); };
};
Naval.models.bigturret = (o, B, {M, G, mk, cylX, body, turret}) => {
  const c = body(B, M.slate);
  turret(o, B, (yaw, pitch) => {
    // the barbette fills the block; the house overhangs it on every side
    mk(o.g, G.cyl, c, [0, -.22, 0], [.98, .56, .98]); mk(o.g, G.cyl, M.dark, [0, .07, 0], [1.02, .05, 1.02]);
    mk(yaw, once('bt', () => slab([[-1.5, -.8], [-1.25, -1.12], [.75, -1.12], [1.28, -.74], [1.28, .74], [.75, 1.12], [-1.25, 1.12], [-1.5, .8]], [[-1.42, -.7], [-1.2, -.94], [.42, -.94], [.66, -.62], [.66, .62], [.42, .94], [-1.2, .94], [-1.42, .7]], .22, 1.12)), c);
    mk(yaw, once('bt2', () => slab([[-1.3, -.74], [.3, -.74], [.44, -.5], [.44, .5], [.3, .74], [-1.3, .74]], [[-1.22, -.66], [.22, -.66], [.34, -.44], [.34, .44], [.22, .66], [-1.22, .66]], 1.12, 1.19)), M.gun);
    // rangefinder arms, hatches, vents, a ladder up the back and rivet lines
    cylX(yaw, c, -1.02, -.72, .13, .92, 1.16).rotation.set(Math.PI / 2, 0, 0); cylX(yaw, c, -1.02, -.72, .13, .92, -1.16).rotation.set(Math.PI / 2, 0, 0);
    for (const z of [-1.33, 1.33]) mk(yaw, G.box, M.dark, [-.87, .92, z], [.17, .15, .05]);
    for (const [x, z] of [[-.75, -.35], [-.75, .35], [0, 0]]) { mk(yaw, G.cyl, M.gun, [x, 1.22, z], [.15, .07, .15]); mk(yaw, G.box, M.dark, [x, 1.27, z], [.2, .02, .04]); }
    for (let k = 0; k < 4; k++) mk(yaw, G.box, M.steel, [-1.5, .36 + k * .19, 0], [.05, .03, .34]);
    for (const z of [-.95, .95]) for (let k = 0; k < 5; k++) mk(yaw, G.box, M.dark, [-1 + k * .38, .6, z * 1.09], [.05, .05, .03]);
    pitch.position.set(.72, .66, 0); o.guns = [];
    for (const z of [-.58, .58, 0]) {
      mk(pitch, G.sph, M.dark, [.12, 0, z], [.27, .27, .25]);   // canvas boot where the gun enters the turret
      const g = new THREE.Group(); g.position.z = z; pitch.add(g); o.guns.push(g);
      cylX(g, M.gun, 0, .95, .17); cylX(g, M.gun, .95, 1.9, .135); cylX(g, M.gun, 1.9, 3, .105); cylX(g, M.dark, 2.88, 3.05, .125); cylX(g, M.gun, .9, 1, .19); cylX(g, M.gun, 1.86, 1.94, .15);
      mk(g, G.disc, M.dark, [3.055, 0, 0], [.075, .075, .075], [0, Math.PI / 2, 0]);
    }
  });
  o.anim = (o, B, sim) => { const T = B.gunT; for (let k = 0; k < 3; k++) o.guns[k].position.x = T ? -.75 * run(sim.time - T[k], 1.5) : 0; };
};
Naval.models.ciws = (o, B, {M, G, mk, cylX, body, turret}) => {
  const c = body(B, M.white);
  turret(o, B, (yaw, pitch) => {
    mk(yaw, G.box, M.slate, [0, -.12, 0], [.66, .14, .74]);
    for (const z of [-.33, .33]) mk(yaw, G.box, M.slate, [-.04, .16, z], [.4, .52, .08]);
    pitch.position.set(0, .26, 0);
    mk(pitch, G.cyl, c, [-.08, .34, 0], [.25, .56, .25]); mk(pitch, G.dome, c, [-.08, .62, 0], [.25, .25, .25]); mk(pitch, G.cyl, M.dark, [-.08, .1, 0], [.255, .03, .255]);
    cylX(pitch, M.dark, -.34, .2, .2, -.12); mk(pitch, G.box, M.gun, [-.05, -.05, 0], [.5, .26, .46]);
    o.brl = new THREE.Group(); pitch.add(o.brl); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; cylX(o.brl, M.dark, .2, 1.15, .027, Math.cos(a) * .07, Math.sin(a) * .07, G.cyl8); } cylX(o.brl, M.gun, .62, .67, .11); cylX(o.brl, M.gun, 1.06, 1.1, .11);
    mk(pitch, G.box, M.gRed, [.17, .3, 0], [.02, .05, .05]);
  });
  o.anim = (o, B, sim, dt) => { o.a = (o.a || 0) + dt * 45 * (B.spin || 0); o.brl.rotation.x = o.a; };
};
Naval.models.broadside = (o, B, {M, G, mk, cylX, body}) => {
  // a gun on its wooden truck: the frame is a turret's, so it can lift and swing a few degrees
  o.frame = 'turret'; o.yaw = new THREE.Group(); o.g.add(o.yaw); o.truck = new THREE.Group(); o.yaw.add(o.truck);
  const w = once('wood', () => new THREE.MeshStandardMaterial({color: 0x7a4f2c, roughness: .8, metalness: .02}));
  const c = B.paint ? body(B, w) : w;
  for (const z of [-.24, .24]) { mk(o.truck, G.box, c, [-.05, -.2, z], [.86, .2, .1]); mk(o.truck, G.box, c, [-.17, -.06, z], [.5, .12, .1]); mk(o.truck, G.box, c, [.02, .06, z], [.26, .14, .1]); }
  mk(o.truck, G.box, c, [.25, -.24, 0], [.1, .1, .5]); mk(o.truck, G.box, c, [-.38, -.24, 0], [.1, .1, .5]);
  for (const x of [.27, -.37]) for (const z of [-.36, .36]) mk(o.truck, G.cyl, M.dark, [x, -.36, z], [.13, .09, .13], [Math.PI / 2, 0, 0]);
  o.pitch = new THREE.Group(); o.pitch.position.y = .06; o.truck.add(o.pitch); const p = o.pitch, I = M.gun;
  cylX(p, I, -.42, .1, .185); cylX(p, I, .1, .62, .155); cylX(p, I, .62, 1.12, .125); cylX(p, M.dark, 1.08, 1.2, .16); mk(p, G.sph, I, [-.43, 0, 0], [.14, .18, .18]); mk(p, G.sph, I, [-.6, 0, 0], [.07, .07, .07]);
  for (const x of [-.2, .12, .6]) cylX(p, M.dark, x, x + .04, .2 - (x + .2) * .06); mk(p, G.cyl, I, [.02, 0, 0], [.05, .52, .05], [Math.PI / 2, 0, 0]); mk(p, G.disc, M.dark, [1.205, 0, 0], [.08, .08, .08], [0, Math.PI / 2, 0]);
  o.anim = (o, B, sim) => { o.truck.position.x = -.42 * run(sim.time - (B.shotT === undefined ? -9 : B.shotT), 2.2); };
};
Naval.models.asm = (o, B, {M, G, mk, cylX, body}) => {
  // two canisters side by side on a sloped cradle, muzzle caps that are gone once fired
  o.frame = 'turret'; o.yaw = new THREE.Group(); o.g.add(o.yaw); o.pitch = new THREE.Group(); o.yaw.add(o.pitch); const g = o.yaw, c = body(B, M.white);
  mk(g, G.box, M.slate, [0, -.44, 0], [.96, .12, .9]); for (const z of [-.36, .36]) { mk(g, G.box, M.slate, [.26, -.2, z], [.1, .42, .08]); mk(g, G.box, M.slate, [-.32, -.32, z], [.1, .2, .08]); }
  const t = new THREE.Group(); t.position.set(0, .02, 0); t.rotation.z = .24; g.add(t); o.caps = [];
  for (const z of [-.23, .23]) { cylX(t, c, -.72, .72, .2, .02, z); for (const x of [-.6, 0, .55]) cylX(t, M.slate, x, x + .07, .215, .02, z); mk(t, G.disc, M.dark, [.725, .02, z], [.17, .17, .17], [0, Math.PI / 2, 0]); cylX(t, M.dark, -.76, -.72, .17, .02, z); o.caps.push(cylX(t, M.orange, .72, .76, .19, .02, z)); }
  mk(t, G.box, M.dark, [0, -.2, 0], [1.1, .05, .7]);
  o.anim = (o, B) => { o.pitch.rotation.z = 0; const n = B.ammo === undefined ? 2 : B.ammo; o.caps[0].visible = n > 1; o.caps[1].visible = n > 0; };
};
Naval.models.vls = (o, B, {M, G, mk, body}) => {
  const g = o.g, c = body(B, M.slate); mk(g, G.box, c, [0, -.04, 0], [.99, .9, .99]); mk(g, G.box, M.dark, [0, .43, 0], [.97, .05, .97]); o.lids = []; o.tips = [];
  for (let k = 0; k < 4; k++) {
    const x = k & 1 ? .23 : -.23, z = k & 2 ? .23 : -.23, h = new THREE.Group(); h.position.set(x + (x > 0 ? .19 : -.19), .47, z); g.add(h);
    mk(h, G.box, c, [x > 0 ? -.19 : .19, .02, 0], [.38, .05, .38]); mk(h, G.box, M.amber, [x > 0 ? -.19 : .19, .05, 0], [.24, .012, .04]); o.lids.push({h, s: x > 0 ? -1 : 1, a: 0});
    mk(g, G.box, M.rubber, [x, .458, z], [.34, .01, .34]); o.tips.push(mk(g, G.dome, M.orange, [x, .45, z], [.12, .07, .12]));
  }
  mk(g, G.box, M.dark, [0, .465, 0], [.06, .05, .96]);
  // the lid of the cell that fired swings up, and stays up until it's reloaded
  o.anim = (o, B, sim, dt) => { const n = B.ammo === undefined ? 4 : B.ammo, q = 4 - n, rec = sim.time - (B.shotT === undefined ? -9 : B.shotT); for (let k = 0; k < 4; k++) { const L = o.lids[k], want = k < q && (rec < 2.5 || k === q - 1) ? 1.9 : 0; L.a += (want - L.a) * Math.min(1, dt * (want ? 22 : 3)); L.h.rotation.z = L.a * L.s; o.tips[k].visible = k >= q; } };
};
Naval.models.sam = (o, B, {M, G, mk, cylX, body, turret}) => {
  const c = body(B, M.slate);
  turret(o, B, (yaw, pitch) => {
    mk(yaw, G.cyl, M.gun, [0, .06, 0], [.17, .42, .17]); mk(yaw, G.box, c, [0, .24, 0], [.34, .3, .34]); pitch.position.set(0, .3, 0);
    mk(pitch, G.box, M.dark, [0, 0, 0], [.2, .16, .78]); o.rds = [];
    for (const z of [-.33, .33]) for (const y of [-.13, .17]) {
      mk(pitch, G.box, c, [0, y - .085, z], [1.05, .04, .07]); const r = new THREE.Group(); r.position.set(0, y, z); pitch.add(r); o.rds.push(r);
      cylX(r, M.white, -.55, .55, .058); mk(r, G.cone, M.red, [.65, 0, 0], [.058, .2, .058], [0, 0, -Math.PI / 2]); mk(r, G.box, M.steel, [-.46, 0, 0], [.15, .24, .015]); mk(r, G.box, M.steel, [-.46, 0, 0], [.15, .015, .24]); mk(r, G.box, M.steel, [.12, 0, 0], [.12, .2, .015]);
    }
  });
  o.anim = (o, B) => { const n = B.ammo === undefined ? 4 : B.ammo; o.rds.forEach((r, k) => { r.visible = k < n; }); };
};

Object.assign(BT.deckgun, {d: '100 mm quick-firing gun that aims itself at what you lock, out to 1.6 km. High-explosive shells, one every 1.5 s. Hold G.'});
Object.assign(BT.bigturret, {d: 'Three heavy guns in one armoured turret: 2.5 km, 9 s to reload, slow to turn. The broadside shoves the whole ship sideways, so put it on something big. G.'});
Object.assign(BT.broadside, {d: 'Muzzle-loading 24-pounder: a cloud of smoke and a round shot that goes through both sides. They fire one after another down the side you\'re looking at. 5 s to reload. G.'});
Object.assign(BT.ciws, {d: 'Works by itself: shreds missiles, rockets, bombs and enemy aircraft within 350 m. Hold G to fire it yourself where you look. It overheats after 5 s of firing.'});
Object.assign(BT.asm, {d: 'Two missiles that skim 3 m over the waves for up to 3 km. Hold Y. Needs a radar contact, a lock or a spot on the target map.'});
Object.assign(BT.vls, {d: 'Four missiles straight up out of the deck, or out of a submarine down to 30 m. Hold Y. Hits ships, aircraft and land.'});
Object.assign(BT.sam, {d: 'Four fast missiles that only go for things in the air, up to 1.8 km away. Hold Y.'});

// ---------- ready-made ships ----------
// decks and sides of plate round closed holds, so they float on the air inside and flood when holed
PRESETS.destroyer = {n: 'Destroyer', make() {
  const f = P();
  for (let i = -6; i <= 6; i++) f.box('hull', i, i, 0, 0, -1, 1)('hull', i, 1, -1)('hull', i, 1, 1).box('hull', i, i, 2, 2, -1, 1);
  for (const i of [-6, -2, 2, 6]) f('bulkhead', i, 1, 0);
  f('hull', 7, 0, 0).box('hull', 7, 8, 1, 2, 0, 0)('hull', 9, 2, 0)('hull', 7, 2, -1)('hull', 7, 2, 1).box('hull', -7, -7, 1, 2, -1, 1)('hull', -7, 0, 0);
  f.box('keel', -6, 4, -1, -1, 0, 0).box('hull', -4, 3, 1, 1, -2, -2).box('hull', -4, 3, 1, 1, 2, 2)('sonar', 5, -1, 0)('hull', -7, 1, -2)('hull', -7, 1, 2)('bigscrew', -7, 0, -2, 0)('bigscrew', -7, 0, 2, 0)('rudder', -8, 0, 0, 2)('pump', 0, 1, 0)('pump', -4, 1, 0);
  f('deckgun', 5, 3, 0, 0)('vls', 3, 3, 0)('alu', 1, 3, 0)('alu', 0, 3, 0)('helm', 1, 4, 0)('radar', 0, 4, 0)('asm', -1, 3, 1, 4)('asm', -1, 3, -1, 5)('chaff', -1, 3, 0)('alu', -3, 3, 0)('ciws', -3, 4, 0, 2)('deckgun', -5, 3, 0, 2);
  return f.cells();
}};
PRESETS.battleship = {n: 'Battleship', make() {
  const f = P(), h = 'hhull';
  for (let i = -4; i <= 3; i++) f.box(h, i, i, 0, 0, -2, 2)(h, i, 1, -2)(h, i, 1, 2).box(h, i, i, 2, 2, -2, 2);
  for (const i of [4, 5, -5]) f.box(h, i, i, 0, 0, -1, 1)(h, i, 1, -1)(h, i, 1, 1).box(h, i, i, 2, 2, -1, 1);
  f.box('bulkhead', 0, 0, 1, 1, -1, 1).box(h, 6, 6, 0, 2, 0, 0).box(h, 7, 7, 1, 2, 0, 0).box(h, -6, -6, 0, 1, -1, 1)(h, -6, 2, 0);
  f.box('keel', -3, 2, -1, -1, 0, 0)('bigscrew', -7, 0, 0, 0)('rudder', -6, -1, -1, 2)('rudder', -6, -1, 1, 2)('pump', 2, 1, 0)('pump', -3, 1, 0);
  f('bigturret', 3, 3, 0, 0)(h, 0, 3, 0)('bigturret', 0, 4, 0, 0)('bigturret', -4, 3, 0, 2);
  f.box('alu', -2, -2, 3, 3, -1, 1)('helm', -2, 4, 0)('bigradar', -2, 5, 0)('ciws', -2, 4, 1, 4)('ciws', -2, 4, -1, 5)('deckgun', -2, 3, 2, 4)('deckgun', -2, 3, -2, 5);
  return f.cells();
}};
