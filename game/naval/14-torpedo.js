// ======================= Torpedoes, depth charges, mines and underwater blasts =======================
// Everything that swims or sinks here is a plain object in Naval.st(sim).torp, not a physics node: it is stepped once a
// frame after the physics, so ten torpedoes cost next to nothing and they vanish with the sim. Only the blast at the end
// touches the physics. A shot is sent to other players once and every game runs its own copy.

// sp m/s, turn rad/s, range m, arm m; R, S the blast; hurt, lift, hole what a hull right over it takes; fool: the chance
// that a noisemaker works on it; len and rad are its size
const KIND = {
  torp:  {n: 'torpedo',        sp: 25, acc: 14, turn: .75, range: 1300, arm: 12, R: 7,   S: 43, hurt: 17, lift: 7,   hole: .8, fool: .75, rate: 46},
  htorp: {n: 'heavy torpedo',  sp: 18, acc: 8,  turn: .55, range: 1900, arm: 16, R: 9,   S: 56, hurt: 25, lift: 11,  hole: 1,  fool: .12, rate: 60, wake: 1},
  light: {n: 'light torpedo',  sp: 27, acc: 16, turn: 1.05, range: 800, arm: 8,  R: 5.4, S: 34, hurt: 12, lift: 4.5, hole: .5, fool: .8,  rate: 34},
  scav:  {n: 'rocket torpedo', sp: 95, acc: 60, turn: .11, range: 1100, arm: 25, R: 6.4, S: 42, hurt: 17, lift: 5,   hole: .8, fool: 0,   rate: 130, straight: 1},
};
const DC = {R: 8, S: 42, hurt: 30, lift: 4.5, hole: .55, sink: 5}, HH = {R: 3.2, S: 26, hurt: 26, lift: 1, hole: .5, sink: 8, n: 12, ring: 4.8}, MINE = {R: 7, S: 42, hurt: 16, lift: 6.5, hole: .75, arm: 3, life: 300, max: 24, deep: .75};
const RELOAD = {torp: 9, htorp: 22, dtorp: 18, scav: 20, dcrack: 1.1, dcgun: 4.5, hedge: 12, asroc: 15, smine: 1.2};
const STOCK = {dtorp: 3, dcrack: 6, smine: 6}, REGEN = {dcrack: 8, smine: 25};   // parts that hold several shots, and seconds per shot put back
const TKIND = {torp: 'torp', htorp: 'htorp', dtorp: 'light', scav: 'scav'};
const TORPS = ['torp', 'htorp', 'dtorp', 'scav'], DEPTHS = ['dcrack', 'dcgun', 'hedge', 'asroc', 'smine'], MINEW = TORPS.concat(DEPTHS);
const DSET = [0, 10, 20, 40, 80];   // depth charge settings; 0 = automatic
const hyp = Math.hypot, PI = Math.PI, r1 = x => Math.round(x * 10) / 10, r2v = v => v.map(x => Math.round(x * 100) / 100);
const wrap = a => { a = (a + PI) % (2 * PI); return a < 0 ? a + PI : a - PI; };
const wetSim = sim => sim.water > -1e8 && sim.g > 0;
const bedAt = (sim, x, z) => sim.ground ? sim.terrain.h(x, z) : -1e9;
const num = (x, lim) => typeof x === 'number' && isFinite(x) && Math.abs(x) <= lim;
const vec3 = (a, lim) => Array.isArray(a) && a.length === 3 && a.every(x => num(x, lim));

function st(sim) { const N = Naval.st(sim); return N.torp || (N.torp = {T: [], C: [], R: [], M: [], fx: [], q: [], near: [], nearT: 0, id: 1, set: 0, cyc: 0}); }
Naval.torps = sim => { const N = sim && sim.nav && sim.nav.torp; return N ? N.T : []; };
Naval.seaMines = sim => { const N = sim && sim.nav && sim.nav.torp; return N ? N.M : []; };

// ---------- who is where ----------
const peerOf = sid => { try { const R = Net.peers().find(R => R.ghost && R.ghost.sid === sid); return R ? R.peer : ''; } catch (e) { return ''; } };
function sidOf(sim, peer) {
  if (typeof peer !== 'string' || !peer) return -1;
  if (peer === Net.myPeer()) return sim.player;
  const R = Net.peers().find(R => R.peer === peer); return R && R.ghost ? R.ghost.sid : -1;
}
const alive = (sim, sid) => { const S = sim.structs[sid]; return !!S && S.blocks.some(b => !sim.blocks[b].dead); };
// a structure that a torpedo could swim to: some of it is in the water
function afloat(sim, sid) { const o = Naval.body(sim, sid); return !!o && o.lo < sim.seaAt(o.c[0], o.c[2]) + .4; }
// computer-run ships on one side don't shoot each other
function friends(sim, a, b) {
  if (a === b) return true;
  const A = sim.structs[a], B = sim.structs[b]; if (!A || !B) return false;
  if (Naval.friendly) return !!Naval.friendly(sim, a, b);
  if (A.foe && B.foe) return A.foe.side === B.foe.side;
  return !!((A.foe && A.foe.side === 0 && B.player) || (B.foe && B.foe.side === 0 && A.player));   // side 0 fights with you
}
function noiseOf(sim, sid) {
  const L = Naval.st(sim).noise, v = L ? L[sid] : undefined; if (typeof v === 'number') return clamp(v, 0, 1);
  const o = Naval.body(sim, sid); return o ? Math.min(1, .15 + hyp(o.v[0], o.v[2]) / 14) : 0;
}
// contacts the player's sensors hold; if there are no sensors in this build, whatever is near enough to notice
function contacts(sim) {
  if (Naval.contacts) { const L = Naval.contacts(sim); if (L) return L; }
  return Naval.vessels(sim).filter(S => S.id !== sim.player).map(S => { const o = Naval.body(sim, S.id); return o && {sid: S.id, p: o.c, v: o.v, kind: o.hi < sim.seaAt(o.c[0], o.c[2]) - .3 ? 'sub' : o.lo > sim.seaAt(o.c[0], o.c[2]) + 2 ? 'air' : 'ship', q: 1}; }).filter(Boolean);
}
// what a shot from this block goes for: {sid} and/or {p}. The lock first, then the target map, then the best contact ahead
function pick(sim, b, dir, o) {
  const B = sim.blocks[b]; if (B.sid !== sim.player) { const F = sim.structs[B.sid].foe; return F && F.tgt !== undefined && alive(sim, F.tgt) ? {sid: F.tgt} : null; }
  const c = Naval.pos(sim, b), G = sim.mtgt;
  if (!o.sub && sim.lock.locked && sim.lock.sid >= 0 && afloat(sim, sim.lock.sid)) return {sid: sim.lock.sid};
  let best = null, bs = -1e9;
  for (const C of contacts(sim)) {
    if (!C || !C.p || C.sid === sim.player || (C.kind !== 'sub' && (o.sub || C.kind !== 'ship')) || !(C.sid >= 0) || friends(sim, sim.player, C.sid) || !alive(sim, C.sid)) continue;
    const dx = C.p[0] - c[0], dz = C.p[2] - c[2], d = hyp(dx, dz); if (d > o.range) continue;
    const cos = (dx * dir[0] + dz * dir[2]) / (d * hyp(dir[0], dir[2]) || 1); if (o.cone !== undefined && cos < o.cone) continue;
    const s = cos * 1.5 - d / 500 + (C.kind === 'sub' ? .1 : 0); if (s > bs) { bs = s; best = C; }
  }
  if (best && o.sub) return {sid: best.sid, p: best.p.slice()};
  if (G) { if (G.sid !== undefined && alive(sim, G.sid) && G.sid !== sim.player) return {sid: G.sid}; if (G.p) return {p: G.p.slice()}; }
  if (o.sub && sim.lock.locked && sim.lock.sid >= 0 && afloat(sim, sim.lock.sid)) return {sid: sim.lock.sid};
  return best ? {sid: best.sid} : null;
}

// ---------- underwater blasts ----------
// Water doesn't squash, so a blast carries further and shoves harder than in air, and there is nothing to burn
Naval.on('blast', (sim, x, y, z, R, S) => {
  if (!wetSim(sim) || R > 60) return; const d = sim.depthAt(x, y, z); if (!(d > .3)) return;
  const k = Math.min(1, d / 1.5); return {R: R * (1 + .35 * k), S: S * (1 + .25 * k)};
});
Naval.on('explode', (sim, x, y, z, R, S) => {
  if (!wetSim(sim)) return; const d = sim.depthAt(x, y, z), N = st(sim);
  if (d > .3) { N.fx.push({t: sim.time, p: [x, y, z], R, d}); if (N.fx.length > 14) N.fx.shift(); }
  // mines and swimming torpedoes caught in it go too
  if (d > -2) {
    for (const M of N.M) if (!M.go && hyp(M.p[0] - x, M.p[1] - y, M.p[2] - z) < R * .75) M.go = .12 + Math.random() * .15;
    for (const T of N.T) if (T.t > .5 && !T.shot && hyp(T.p[0] - x, T.p[1] - y, T.p[2] - z) < R * .5) T.shot = true;
  }
});
// no fireball under water: throw away the flames an explosion makes there (the column and bubbles are drawn below), and
// shake the camera only if it was near
const explode0 = Sim.prototype.explode;
Sim.prototype.explode = function (x, y, z, R, S, src) {
  if (!wetSim(this) || !(this.depthAt(x, y, z) > .3)) return explode0.call(this, x, y, z, R, S, src);
  const n0 = this.parts.length, s0 = this.shake;
  explode0.call(this, x, y, z, R, S, src);
  if (this.parts.length > n0) this.parts.length = n0;
  const c = this.com; this.shake = Math.min(1.5, s0 + .9 * clamp(1 - hyp(c[0] - x, c[1] - y, c[2] - z) / 220, 0, 1));
};
// what a charge does to hulls: the shock opens plates close by, and the rising bubble heaves the middle of the ship up
// while the ends stay down, which is what breaks its back
function hullBlow(sim, p, K, src) {
  const rh = K.R * .95, rl = K.R * 1.9, w2 = K.R * K.R * .55, sh = sim.shieldT > 0;
  for (const S of sim.structs) {
    if (!S || S.ghost || !S.blocks.length || S.id === sim.projS) continue;
    const i0 = sim.blocks[S.blocks[0]].n[0]; if (hyp(sim.px[i0] - p[0], sim.pz[i0] - p[2]) > 90 + rl) continue;
    const o = Naval.body(sim, S.id); if (!o || hyp(o.c[0] - p[0], o.c[1] - p[1], o.c[2] - p[2]) > o.r + rl) continue;
    if (sim.inv === 2 || (sim.inv === 1 && S.id === sim.player)) continue;
    const q = sh && S.id === sim.player ? .1 : 1, hit = [];
    for (const b of S.blocks) {
      const B = sim.blocks[b]; if (B.dead) continue; const a = B.n[0], c = B.n[7];
      const x = (sim.px[a] + sim.px[c]) / 2 - p[0], y = (sim.py[a] + sim.py[c]) / 2 - p[1], z = (sim.pz[a] + sim.pz[c]) / 2 - p[2], d = hyp(x, y, z);
      if (d > rl) continue;
      const up = y > -.5 ? K.lift * q * Math.exp(-(x * x + z * z) / w2) * (1 - d / rl) * 1.6 : 0;
      if (up > .02) for (let k = 0; k < 8; k++) sim.vy[B.n[k]] += up;
      if (d < rh) hit.push([b, d]);
    }
    if (!hit.length) continue;
    sim.wake(S.id); hit.sort((m, n) => m[1] - n[1]);
    for (const [b, d] of hit) { const f = 1 - d / rh; sim.hurt(b, K.hurt * q * f * Math.sqrt(f) * (.7 + Math.random() * .6), src); }
    if (Naval.floodAt && q === 1) hit.slice(0, 10).forEach(([b, d], k) => { try { Naval.floodAt(sim, b, clamp(K.hole * (1 - d / rh) * (1 - k * .06), .05, 1)); } catch (e) { Naval.oops('floodAt', e); } });
  }
}
function meanV(sim, S) { let M = 0, x = 0, y = 0, z = 0; for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; for (const i of B.n) { const m = sim.nm[i]; if (m > 1e8) continue; M += m; x += sim.vx[i] * m; y += sim.vy[i] * m; z += sim.vz[i] * m; } } M = M || 1; return [x / M, y / M, z / M]; }
function shoved(sim, p, r) { const L = []; for (const S of sim.structs) { if (!S || S.ghost || !S.blocks.length || S.id === sim.projS) continue; const o = Naval.body(sim, S.id); if (o && hyp(o.c[0] - p[0], o.c[1] - p[1], o.c[2] - p[2]) < o.r + r) L.push({S, v: meanV(sim, S)}); } return L; }
function blow(sim, p, K, src, ev) {
  // the sim's own explosion pushes and breaks, then the hull damage on top. No crater or fire: it's under water
  const L = shoved(sim, p, K.R * 2.2);
  hullBlow(sim, p, K, src);
  sim.explode(p[0], p[1], p[2], K.R, K.S, src);
  // the ship bends and breaks from the difference between its middle and its ends; it shouldn't take off as a whole
  for (const o of L) { const v = meanV(sim, o.S); for (let a = 0; a < 3; a++) v[a] -= o.v[a]; const s = hyp(...v), k = s > K.lift * .55 ? 1 - K.lift * .55 / s : 0; if (k) for (const b of o.S.blocks) { const B = sim.blocks[b]; if (!B.dead) for (const i of B.n) { sim.vx[i] -= v[0] * k; sim.vy[i] -= v[1] * k; sim.vz[i] -= v[2] * k; } } }
  Naval.emit(sim, ev, p, {R: K.R, k: src.k, mine: src.by === sim.me && src.sid === sim.player});
}

// ---------- launching ----------
// o: {kind, p, v, d (unit), sid, by, tgt, at, dep, chute}
function launch(sim, o) {
  const N = st(sim), K = KIND[o.kind];
  if (N.T.length >= 40) N.T.shift();
  const h = hyp(o.d[0], o.d[2]), yaw = h > .05 ? Math.atan2(o.d[2], o.d[0]) : o.yaw || 0;
  const T = {id: N.id++, kind: o.kind, K, p: o.p.slice(), v: o.v.slice(), d: o.d.slice(), yaw, pit: 0, sp: 0, sid: o.sid, by: o.by || '', tgt: o.tgt >= 0 ? o.tgt : -1, at: o.at || null, dep: o.dep || 3,
    t: 0, ran: 0, mode: 'air', wire: o.tgt >= 0, srch: !!o.srch, chute: !!o.chute, last: null, lastV: null, decoy: null, fool: 0, seen: new Set(), lis: Math.random() * .2, turnS: N.id & 1 ? 1 : -1, near: 1e9, spin: 0, shot: false};
  N.T.push(T); N.nearT = 0; return T;
}
// under the surface (or close to it) a tube works; well above it the torpedo would just fall on its nose
const tubeDry = (sim, p) => sim.depthAt(p[0], p[1], p[2]) < -1.6;
const vecTo = (sim, sid) => { const o = Naval.body(sim, sid); return o && o.c; };
const can = (sim, B) => !B.dead && !B.ghost && (B.sid !== sim.player || (sim.armed && sim.empT <= 0));
const said = {}; function tell(sim, B, t) { if (B.sid !== sim.player || !Naval.app || Naval.app.sim !== sim) return; const n = performance.now(); if (n - (said[t] || -9e9) < 2500) return; said[t] = n; Naval.toast(t); }

function fireTube(sim, b, o) {
  const B = sim.blocks[b], w = B.bt.wpn; if (!can(sim, B) || !(B.cool <= 0)) return false;
  if (!wetSim(sim)) { tell(sim, B, 'Torpedoes only work in water'); return false; }
  const kind = TKIND[w], K = KIND[kind], c = Naval.pos(sim, b), deck = w === 'dtorp';
  let d = o && o.dir && deck ? v3n(o.dir) : Naval.dir(sim, b);
  if (!deck && tubeDry(sim, c)) { tell(sim, B, 'Torpedo tube too high: it has to be at the waterline or under it'); return false; }
  const g = o && (o.tgt >= 0 || o.at) ? {sid: o.tgt, p: o.at} : pick(sim, b, d, {range: K.range, cone: kind === 'scav' ? .8 : -.2}) || {};
  if (deck && g.sid >= 0) { const q = vecTo(sim, g.sid); if (q) d = v3n([q[0] - c[0], 0, q[2] - c[2]]); }
  if (deck) {
    // three in a fan, a quarter of a second apart
    B.ammo = 3; B.cool = RELOAD.dtorp; const N = st(sim);
    for (let k = 0; k < 3; k++) N.q.push({t: sim.time + k * .28, b, k, d, g});
    return true;
  }
  B.cool = RELOAD[w]; B.openT = sim.time;
  shoot(sim, b, kind, d, g, 1.5, w === 'scav' ? 22 : 11, 0); return true;
}
function shoot(sim, b, kind, d, g, ahead, push, fan) {
  const B = sim.blocks[b], c = Naval.pos(sim, b), v = sim.blockVel(b, [0, 0, 0]);
  if (fan !== 0) { const a = Math.atan2(d[2], d[0]) + fan, h = hyp(d[0], d[2]); d = [Math.cos(a) * h, d[1], Math.sin(a) * h]; }
  const up = kind === 'light' ? 3.2 : 0, p = [c[0] + d[0] * ahead, c[1] + d[1] * ahead + (up ? .5 : 0), c[2] + d[2] * ahead], u = [v[0] + d[0] * push, v[1] + d[1] * push + up, v[2] + d[2] * push];
  const by = B.sid === sim.player ? sim.me : '', at = g.p ? g.p.slice() : null, T = launch(sim, {kind, p, v: u, d, sid: B.sid, by, tgt: g.sid === undefined ? -1 : g.sid, at});
  recoil(sim, B, d, kind === 'htorp' ? 1500 : kind === 'light' ? 300 : 800);
  Naval.emit(sim, 'torpfire', p, {kind, sid: B.sid, b, mine: B.sid === sim.player});
  if (B.sid === sim.player) { const a = at || (T.tgt >= 0 && !peerOf(T.tgt) ? vecTo(sim, T.tgt) : null); Naval.send(sim, 'torp', p, {w: kind, v: r2v(u), d: r2v(d), tg: peerOf(T.tgt), at: a ? a.map(r1) : undefined}); }
  return T;
}
function recoil(sim, B, d, J) { let M = 0; for (const i of B.n) M += sim.nm[i]; const k = Math.min(.6, J / Math.max(M, 1) * .1); for (const i of B.n) { sim.vx[i] -= d[0] * k; sim.vy[i] -= d[1] * k; sim.vz[i] -= d[2] * k; } }

// ---------- depth charges and hedgehogs ----------
const nextSet = sim => { const N = st(sim); N.set = (N.set + 1) % DSET.length; Naval.toast('Depth charges: ' + (N.set ? 'go off at ' + DSET[N.set] + ' m' : 'automatic, at the depth of the submarine you\'ve found')); };
// the submarine nearest under a point, that this side knows about
function subUnder(sim, x, z, sid, r) {
  let best = null, bd = r;
  const L = sid === sim.player ? contacts(sim).filter(C => C && C.kind === 'sub' && C.p && C.sid !== sid) : Naval.vessels(sim).filter(S => S.id !== sid && !friends(sim, sid, S.id) && Naval.submerged(sim, S.id)).map(S => ({sid: S.id, p: Naval.body(sim, S.id).c}));
  for (const C of L) { const d = hyp(C.p[0] - x, C.p[2] - z); if (d < bd) { bd = d; best = C; } }
  return best;
}
function setDepth(sim, x, z, sid, tgt) {
  const N = st(sim); if (sid === sim.player && N.set) return DSET[N.set];
  let p = tgt >= 0 ? vecTo(sim, tgt) : null; if (!p) { const C = subUnder(sim, x, z, sid, 120); if (C) p = C.p; }
  return p ? clamp(sim.seaAt(p[0], p[2]) - p[1], 4, 300) : 18;
}
function charge(sim, o) { const N = st(sim); if (N.C.length >= 120) N.C.shift(); const D = {id: N.id++, k: o.k, p: o.p.slice(), v: o.v.slice(), set: o.set || 0, auto: !!o.auto, sid: o.sid, by: o.by || '', t: 0, wait: o.wait || 0, a: Math.random() * 6, w: 2 + Math.random() * 4, wet: false}; N.C.push(D); N.nearT = 0; return D; }
function fireRack(sim, b, o) {
  const B = sim.blocks[b]; if (!can(sim, B) || !(B.cool <= 0) || !(B.ammo > 0)) return false;
  if (!wetSim(sim)) { tell(sim, B, 'Depth charges need water'); return false; }
  const c = Naval.pos(sim, b), d = Naval.dir(sim, b), v = sim.blockVel(b, [0, 0, 0]), p = [c[0] + d[0] * .9, c[1] + d[1] * .9, c[2] + d[2] * .9], u = [v[0] + d[0] * 2.5, v[1] + d[1] * 2.5, v[2] + d[2] * 2.5];
  B.cool = RELOAD.dcrack; B.ammo--; B.openT = sim.time;
  dropCharge(sim, B, p, u, o); return true;
}
function dropCharge(sim, B, p, u, o) {
  const set = setDepth(sim, p[0], p[2], B.sid, o && o.tgt), mine = B.sid === sim.player;
  charge(sim, {k: 'dc', p, v: u, set, auto: mine ? !st(sim).set : true, sid: B.sid, by: mine ? sim.me : ''});
  Naval.emit(sim, 'dcdrop', p, {sid: B.sid, mine}); if (mine) Naval.send(sim, 'dc', p, {v: r2v(u), s: r1(set)});
}
// velocity that lands a thrown thing on (x, z) at the surface, thrown up at about 50 degrees
function lob(sim, p, x, z) {
  const dx = x - p[0], dz = z - p[2], r = Math.max(1, hyp(dx, dz)), g = Math.max(.5, sim.g), e = .87, v = Math.sqrt(r * g / Math.sin(2 * e)), y = v * Math.sin(e), t = (y + Math.sqrt(Math.max(0, y * y + 2 * g * Math.max(0, p[1] - sim.water)))) / g;
  return [dx / t, y, dz / t];
}
function fireThrower(sim, b, o) {
  const B = sim.blocks[b]; if (!can(sim, B) || !(B.cool <= 0)) return false;
  if (!wetSim(sim)) { tell(sim, B, 'Depth charges need water'); return false; }
  const c = Naval.pos(sim, b), d = Naval.dir(sim, b), h = hyp(d[0], d[2]) || 1, v = sim.blockVel(b, [0, 0, 0]);
  const u = lob(sim, c, c[0] + d[0] / h * 60, c[2] + d[2] / h * 60); for (let a = 0; a < 3; a++) u[a] += v[a];
  const p = [c[0] + d[0] / h * .5, c[1] + .8, c[2] + d[2] / h * .5];
  B.cool = RELOAD.dcgun; recoil(sim, B, v3n(u), 900); for (let k = 0; k < 6; k++) sim.puff(p[0], p[1], p[2], 'smoke', u[0] * .15 + Math.random() - .5, u[1] * .15, u[2] * .15 + Math.random() - .5, .7, .9);
  dropCharge(sim, B, p, u, o); return true;
}
function hedge(sim, p, x, z, sid, by) {
  for (let k = 0; k < HH.n; k++) { const a = k / HH.n * 2 * PI, u = lob(sim, p, x + Math.cos(a) * HH.ring, z + Math.sin(a) * HH.ring); charge(sim, {k: 'hh', p, v: u, sid, by, wait: k * .05}); }
}
function fireHedge(sim, b, o) {
  const B = sim.blocks[b]; if (!can(sim, B) || !(B.cool <= 0)) return false;
  if (!wetSim(sim)) { tell(sim, B, 'The hedgehog needs water'); return false; }
  const c = Naval.pos(sim, b), d = Naval.dir(sim, b), h = hyp(d[0], d[2]) || 1, D = [d[0] / h, d[2] / h], p = [c[0] + D[0] * .3, c[1] + .7, c[2] + D[1] * .3]; let r = 45, off = 0;
  // it can shift its ring a little: nearer or further, and up to 20 degrees to the side, to where the target will be
  let q = o && o.tgt >= 0 ? Naval.body(sim, o.tgt) : null; if (!q && B.sid === sim.player) { const C = subUnder(sim, c[0] + D[0] * r, c[2] + D[1] * r, B.sid, 45); if (C && C.sid >= 0) q = Naval.body(sim, C.sid); }
  if (q) { const t = 3 + Math.max(0, sim.water - q.c[1]) / HH.sink, x = q.c[0] + q.v[0] * t - c[0], z = q.c[2] + q.v[2] * t - c[2]; r = clamp(hyp(x, z), 26, 75); off = clamp(wrap(Math.atan2(z, x) - Math.atan2(D[1], D[0])), -.35, .35); }
  const a = Math.atan2(D[1], D[0]) + off, X = c[0] + Math.cos(a) * r, Z = c[2] + Math.sin(a) * r, mine = B.sid === sim.player;
  B.cool = RELOAD.hedge; B.openT = sim.time; recoil(sim, B, [D[0] * .6, .8, D[1] * .6], 700);
  for (let k = 0; k < 10; k++) sim.puff(p[0], p[1], p[2], 'smoke', D[0] * 3 + Math.random() - .5, 2 + Math.random() * 2, D[1] * 3 + Math.random() - .5, .8, 1.1);
  hedge(sim, p, X, Z, B.sid, mine ? sim.me : ''); Naval.emit(sim, 'hedge', p, {sid: B.sid, mine});
  if (mine) Naval.send(sim, 'hedge', p, {x: r1(X), z: r1(Z)}); return true;
}

// ---------- the rocket that carries a torpedo ----------
function rocket(sim, o) { const N = st(sim), L = hyp(o.to[0] - o.p[0], o.to[2] - o.p[2]); if (N.R.length >= 12) N.R.shift(); const Q = {p0: o.p.slice(), p: o.p.slice(), v: [0, 0, 0], to: o.to.slice(), L, T: 1.4 + L / 115, h: clamp(L * .2, 24, 80), t: 0, sid: o.sid, by: o.by || '', tgt: o.tgt}; N.R.push(Q); return Q; }
function fireAsroc(sim, b, o) {
  const B = sim.blocks[b]; if (!can(sim, B) || !(B.cool <= 0)) return false;
  if (!wetSim(sim)) { tell(sim, B, 'Rocket depth charges need water'); return false; }
  const c = Naval.pos(sim, b), g = o && (o.tgt >= 0 || o.at) ? {sid: o.tgt, p: o.at} : pick(sim, b, Naval.dir(sim, b), {range: 900, sub: true});
  if (!g) { tell(sim, B, 'No submarine found yet. Ping with sonar, or pick a spot on the target map (`)'); return false; }
  const q = g.sid >= 0 ? Naval.body(sim, g.sid) : null; let to = q ? q.c.slice() : g.p.slice();
  let L = hyp(to[0] - c[0], to[2] - c[2]); if (q) { const t = 3 + L / 115; to = [to[0] + q.v[0] * t, 0, to[2] + q.v[2] * t]; L = hyp(to[0] - c[0], to[2] - c[2]); }
  if (L > 900) { tell(sim, B, 'Too far: the rocket reaches 900 m'); return false; }
  if (bedAt(sim, to[0], to[2]) > sim.water - 1.5) { tell(sim, B, 'That spot is too shallow for a torpedo'); return false; }
  to[1] = sim.water; const mine = B.sid === sim.player, d = v3n([to[0] - c[0], L * .8, to[2] - c[2]]), p = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
  B.cool = RELOAD.asroc; B.openT = sim.time; recoil(sim, B, d, 900);
  for (let k = 0; k < 14; k++) sim.puff(c[0], c[1], c[2], 'smoke', -d[0] * 6 + (Math.random() - .5) * 3, Math.random() * 2, -d[2] * 6 + (Math.random() - .5) * 3, .9, 1.4);
  const tgt = g.sid >= 0 ? g.sid : -1; rocket(sim, {p, to, sid: B.sid, by: mine ? sim.me : '', tgt});
  Naval.emit(sim, 'torpfire', p, {kind: 'asroc', sid: B.sid, mine}); sim.events.push({t: 'launch', x: p[0], y: p[1], z: p[2]});
  if (mine) Naval.send(sim, 'asroc', p, {to: to.map(r1), tg: peerOf(tgt)}); return true;
}

// ---------- mines ----------
function mine(sim, o) { const N = st(sim); while (N.M.length >= MINE.max) N.M.shift(); const M = {id: N.id++, p: o.p.slice(), v: o.v.slice(), bed: 0, t: 0, sid: o.sid, by: o.by || '', moored: false, go: 0, a: Math.random() * 6}; N.M.push(M); N.nearT = 0; return M; }
function fireMine(sim, b) {
  const B = sim.blocks[b]; if (!can(sim, B) || !(B.cool <= 0) || !(B.ammo > 0)) return false;
  const c = Naval.pos(sim, b), d = Naval.dir(sim, b), v = sim.blockVel(b, [0, 0, 0]), p = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
  if (!wetSim(sim) || sim.water - bedAt(sim, p[0], p[2]) < 2) { tell(sim, B, 'Too shallow to moor a mine here'); return false; }
  const u = [v[0] * .4 + d[0] * 2, d[1] * 2, v[2] * .4 + d[2] * 2]; B.cool = RELOAD.smine; B.ammo--; B.openT = sim.time;
  mine(sim, {p, v: u, sid: B.sid, by: B.sid === sim.player ? sim.me : ''}); Naval.emit(sim, 'minelay', p, {sid: B.sid, mine: B.sid === sim.player});
  if (B.sid === sim.player) Naval.send(sim, 'mine', p, {v: r2v(u)}); return true;
}

Naval.weapon('torp', {fire: fireTube, range: 700, kind: 'torpedo', key: 'torpedo'});
Naval.weapon('htorp', {fire: fireTube, range: 900, kind: 'torpedo', key: 'torpedo'});
Naval.weapon('dtorp', {fire: fireTube, range: 500, kind: 'torpedo', key: 'torpedo'});
Naval.weapon('scav', {fire: fireTube, range: 600, kind: 'torpedo', key: 'torpedo'});
Naval.weapon('dcrack', {fire: fireRack, range: 25, kind: 'depth', key: 'depth'});
Naval.weapon('dcgun', {fire: fireThrower, range: 75, kind: 'depth', key: 'depth'});
Naval.weapon('hedge', {fire: fireHedge, range: 75, kind: 'depth', key: 'depth'});
Naval.weapon('asroc', {fire: fireAsroc, range: 900, kind: 'depth', key: 'depth'});
Naval.weapon('smine', {fire: fireMine, range: 0, kind: 'mine', key: 'depth'});

// ---------- each frame, before the physics: reloads, turrets, and the rest of a spread ----------
Naval.on('block', (sim, B, b) => { if (B.bt.naval && MINEW.includes(B.bt.wpn)) { B.cool = 0; B.regen = 0; B.ammo = STOCK[B.bt.wpn] || 1; B.openT = -99; (st(sim).guns || (st(sim).guns = [])).push(b); } });
Naval.on('frame', (sim, dt) => {
  const N = sim.nav && sim.nav.torp; if (!N) return;
  for (const b of N.guns || []) {
    const B = sim.blocks[b]; if (!B || B.dead || B.ghost) continue; const w = B.bt.wpn;
    if (B.cool > 0) { B.cool -= dt; if (B.cool <= 0 && w === 'dtorp') B.ammo = 3; }
    if (REGEN[w] && B.ammo < STOCK[w] && (B.regen += dt) >= REGEN[w]) { B.regen = 0; B.ammo++; }
    if (w === 'dtorp' || w === 'asroc') swing(sim, b, B, w, dt);
  }
  for (let k = N.q.length - 1; k >= 0; k--) { const Q = N.q[k], B = sim.blocks[Q.b]; if (B.dead) { N.q.splice(k, 1); continue; } if (sim.time < Q.t) continue; N.q.splice(k, 1); B.ammo = Math.max(0, B.ammo - 1); B.openT = sim.time; shoot(sim, Q.b, 'light', Q.d, Q.g, 1.3, 12, (Q.k - 1) * .16); }
});
function swing(sim, b, B, w, dt) {
  sim.basis(b); const arrow = sim.localDir(b, ...DIRS[(B.rot | 0) % 6], [0, 0, 0]); let want = arrow;
  if ((B.tgT = (B.tgT || 0) - dt) <= 0) { B.tgT = .4; const g = pick(sim, b, arrow, {range: 900, sub: w === 'asroc'}); B.tgSid = g && g.sid >= 0 ? g.sid : -1; B.tgP = g && g.p ? g.p : null; }
  const q = B.tgSid >= 0 ? vecTo(sim, B.tgSid) : B.tgP;
  if (q) { const c = sim.bc, x = q[0] - c[b * 3], z = q[2] - c[b * 3 + 2], h = hyp(x, z) || 1; want = [x / h, 0, z / h]; }
  if (w === 'asroc') { const h = hyp(want[0], want[2]) || 1; want = v3n([want[0] / h, .75, want[2] / h]); }
  if (!B.aim) B.aim = want.slice(); const k = Math.min(1, dt * 3), A = B.aim; for (let a = 0; a < 3; a++) A[a] += (want[a] - A[a]) * k;
  if (hyp(A[0], A[2]) < .05) { A[0] += .1 * -want[2]; A[2] += .1 * want[0]; }   // never stuck pointing straight up half way round
  B.aim = v3n(A);
}

// ---------- each frame, after the physics: everything in the water moves ----------
function splash(sim, p, n, v) { const y = sim.seaAt(p[0], p[2]); for (let k = 0; k < n; k++) sim.puff(p[0], y + .15, p[2], 'splash', (Math.random() - .5) * 3, 2 + Math.random() * v, (Math.random() - .5) * 3, .8, 1.1); }
// structures close enough to matter to anything of ours, looked up five times a second
function nearList(sim, N) {
  if (sim.time < N.nearT) return N.near; N.nearT = sim.time + .2; const pts = [], out = [];
  for (const L of [N.T, N.C, N.M]) for (const o of L) pts.push(o.p);
  for (const S of sim.structs) {
    if (!S || !S.blocks.length || S.id === sim.projS || S.flare) continue; let i = -1; for (const b of S.blocks) if (!sim.blocks[b].dead) { i = sim.blocks[b].n[0]; break; } if (i < 0) continue;
    const x = sim.px[i], z = sim.pz[i]; if (pts.some(p => Math.abs(p[0] - x) < 95 && Math.abs(p[2] - z) < 95)) out.push(S.id);
  }
  return N.near = out;
}
// nearest hull block to the path a -> p: [distance from the block's middle, block, structure's body], skipping one structure
const HIT = {d: 1e9, b: -1, o: null, sid: -1};
function hullNear(sim, N, a, p, skip, reach) {
  HIT.d = 1e9; HIT.b = -1; const ex = p[0] - a[0], ey = p[1] - a[1], ez = p[2] - a[2], e2 = ex * ex + ey * ey + ez * ez || 1e-9;
  for (const sid of nearList(sim, N)) {
    if (sid === skip) continue; const o = Naval.body(sim, sid); if (!o) continue; const age = sim.time - o.t;
    if (hyp(o.c[0] + o.v[0] * age - p[0], o.c[1] + o.v[1] * age - p[1], o.c[2] + o.v[2] * age - p[2]) > o.r + reach + 1) continue;
    for (const b of sim.structs[sid].blocks) {
      const B = sim.blocks[b]; if (B.dead) continue; const i = B.n[0], j = B.n[7];
      const x = (sim.px[i] + sim.px[j]) / 2 - a[0], y = (sim.py[i] + sim.py[j]) / 2 - a[1], z = (sim.pz[i] + sim.pz[j]) / 2 - a[2];
      const t = clamp((x * ex + y * ey + z * ez) / e2, 0, 1), d = hyp(x - ex * t, y - ey * t, z - ez * t);
      if (d < HIT.d) { HIT.d = d; HIT.b = b; HIT.o = o; HIT.sid = sid; }
    }
  }
  return HIT;
}

// what it hears: the loudest thing ahead of it that isn't its own side
function listen(sim, T) {
  let best = -1, bs = .02; const wide = T.srch ? .1 : .55;
  for (const S of Naval.vessels(sim)) {
    if (S.id === T.sid || friends(sim, T.sid, S.id) || !afloat(sim, S.id)) continue; const o = Naval.body(sim, S.id), n = noiseOf(sim, S.id);
    const x = o.c[0] - T.p[0], z = o.c[2] - T.p[2], d = hyp(x, z, o.c[1] - T.p[1]), reach = 80 + 420 * n; if (d > reach) continue;
    const cos = (x * Math.cos(T.yaw) + z * Math.sin(T.yaw)) / (hyp(x, z) || 1); if (cos < wide && d > 25) continue;
    const s = (n + .15) * (1 - d / reach) * (1 + cos); if (s > bs) { bs = s; best = S.id; }
  }
  return best;
}
// can it still follow this target? Steered from the ship for its first 600 m, then it has to hear it
function hears(sim, T, d) { return d < 90 || (T.wire && T.ran < 600) || d < 90 + 460 * noiseOf(sim, T.tgt); }

const AIM = [0, 0, 0];
function aimFor(sim, T) {
  const K = T.K, p = T.p;
  if (T.decoy) {
    const D = T.decoy; if (!(Naval.decoys || []).includes(D)) { T.decoy = null; T.fool = 5; T.srch = true; T.tgt = -1; T.wire = false; return null; }
    if (hyp(D.p[0] - p[0], D.p[1] - p[1], D.p[2] - p[2]) < 4) { if (T.ran > K.arm && Math.random() < .35) T.shot = true; T.decoy = null; T.fool = 6; T.srch = true; T.tgt = -1; T.wire = false; return null; }   // it sometimes goes off there
    AIM[0] = D.p[0]; AIM[1] = Math.min(D.p[1], sim.water - 1.5); AIM[2] = D.p[2]; return AIM;
  }
  if (T.tgt >= 0) {
    const o = Naval.body(sim, T.tgt), sea = o ? sim.seaAt(o.c[0], o.c[2]) : 0;
    if (!o || o.lo > sea + 1.5) { T.tgt = -1; T.srch = true; return null; }
    const age = sim.time - o.t, cx = o.c[0] + o.v[0] * age, cy = o.c[1] + o.v[1] * age, cz = o.c[2] + o.v[2] * age, d = hyp(cx - p[0], cy - p[1], cz - p[2]);
    if (hears(sim, T, d)) {
      if (!T.last) { T.last = [0, 0, 0]; T.lastV = [0, 0, 0]; }
      T.last[0] = cx; T.last[1] = cy; T.last[2] = cz; T.lastV[0] = o.v[0]; T.lastV[2] = o.v[2]; T.lastT = sim.time;
      let t = d / K.sp; for (let k = 0; k < 2; k++) t = Math.min(40, hyp(cx + o.v[0] * t - p[0], cz + o.v[2] * t - p[2]) / K.sp);
      AIM[0] = cx + o.v[0] * t; AIM[2] = cz + o.v[2] * t;
      // a heavy one follows the wake: once near, it swings in from astern of a moving ship
      if (K.wake && d < 160 && d > 28) { const s = hyp(o.v[0], o.v[2]); if (s > 2 && s < K.sp * .7) { const k = Math.min(40, d * .3) / s; AIM[0] -= o.v[0] * k; AIM[2] -= o.v[2] * k; } }
      // under a ship's keel to break its back; straight at a submarine
      AIM[1] = o.hi < sea - .3 ? cy : o.lo - .5; if (d > 70 && o.hi >= sea - .3) AIM[1] = Math.min(AIM[1], sim.water - T.dep);
      return AIM;
    }
    if (!T.last) { T.tgt = -1; return null; }
    const e = Math.min(8, sim.time - T.lastT); AIM[0] = T.last[0] + T.lastV[0] * e; AIM[1] = T.last[1]; AIM[2] = T.last[2] + T.lastV[2] * e;
    if (hyp(AIM[0] - p[0], AIM[2] - p[2]) < 22) { T.tgt = -1; T.wire = false; T.srch = true; return null; }
    return AIM;
  }
  if (T.at) { AIM[0] = T.at[0]; AIM[1] = sim.water - T.dep; AIM[2] = T.at[2]; if (hyp(AIM[0] - p[0], AIM[2] - p[2]) < 22) { T.at = null; T.srch = true; return null; } return AIM; }
  return null;
}
function stepTorp(sim, N, T, dt) {
  const K = T.K, p = T.p, a = [p[0], p[1], p[2]]; T.t += dt;
  const src = {by: T.by, k: K.n, sid: T.sid}, boom = () => { blow(sim, [p[0], p[1], p[2]], K, src, 'torpblast'); return true; };
  if (T.shot) return T.ran > 3 || T.mode === 'air' ? boom() : true;
  const sea = sim.seaAt(p[0], p[2]);
  if (T.mode === 'air') {
    const g = sim.g;
    if (T.chute) { const k = 1 - Math.exp(-dt * 1.6); T.v[0] += (sim.wind[0] * .3 - T.v[0]) * k; T.v[1] += (-11 - T.v[1]) * k; T.v[2] += (sim.wind[2] * .3 - T.v[2]) * k; }
    else T.v[1] -= g * dt;
    for (let q = 0; q < 3; q++) p[q] += T.v[q] * dt;
    const s = hyp(T.v[0], T.v[1], T.v[2]) || 1;
    if (T.chute) { const k = Math.min(1, dt * 2); T.d = v3n([T.d[0] * (1 - k) + .15 * k, T.d[1] * (1 - k) - k, T.d[2] * (1 - k)]); } else if (T.t > .15 && !T.leap) { const k = Math.min(1, dt * 3), v = T.v; T.d = v3n([T.d[0] + (v[0] / s - T.d[0]) * k, T.d[1] + (v[1] / s - T.d[1]) * k, T.d[2] + (v[2] / s - T.d[2]) * k]); }
    if (T.t > .4 && !T.leap) { const h = hullNear(sim, N, a, p, T.sid, 2); if (h.d < .75) return boom(); }
    if (p[1] < bedAt(sim, p[0], p[2]) + .1) { sim.dust(p[0], p[1], p[2], 4); Naval.emit(sim, 'dcdrop', p, {dud: 1}); return true; }
    if (p[1] < sea - .1) {
      if (s > 130) { splash(sim, p, 14, 7); return true; }   // it broke up on the surface
      if (!T.leap || s > 6) splash(sim, p, T.leap ? 4 : 12, 5);
      T.mode = 'run'; T.chute = false; T.leap = false; T.sp = Math.min(hyp(T.v[0], T.v[2]) + Math.abs(T.v[1]) * .3, K.sp); T.pit = clamp(Math.atan2(T.v[1], Math.max(2, hyp(T.v[0], T.v[2]))), -.7, 0);
      if (!T.ran) Naval.emit(sim, 'torprun', p, {kind: T.kind, sid: T.sid});
    }
    return false;
  }
  if (T.mode === 'dead') { T.pit = Math.max(-1.2, T.pit - dt * .5); T.sp = Math.max(0, T.sp - 12 * dt); p[0] += T.d[0] * T.sp * dt; p[2] += T.d[2] * T.sp * dt; p[1] -= 2.5 * dt; T.d = [Math.cos(T.pit) * Math.cos(T.yaw), Math.sin(T.pit), Math.cos(T.pit) * Math.sin(T.yaw)]; T.v = [T.d[0] * T.sp, -2.5, T.d[2] * T.sp]; return (T.end = (T.end || 0) + dt) > 6 || p[1] < bedAt(sim, p[0], p[2]) + .2; }
  // ears and decoys, a few times a second
  T.fool = Math.max(0, T.fool - dt);
  if ((T.lis -= dt) <= 0) {
    T.lis = .22;
    if (!T.decoy && Naval.decoys) for (const D of Naval.decoys) {
      if (!D || D.kind !== 'noise' || !D.p || D.sid === T.sid || T.seen.has(D)) continue; const x = D.p[0] - p[0], z = D.p[2] - p[2], d = hyp(x, z); if (d > 230 || (x * Math.cos(T.yaw) + z * Math.sin(T.yaw)) / (d || 1) < .15) continue;
      // it wises up: each noisemaker after the first is half as likely to work, and so is any when the real hull is close and loud
      const n = T.seen.size, q = T.tgt >= 0 ? Naval.body(sim, T.tgt) : null, close = q && hyp(q.c[0] - p[0], q.c[2] - p[2]) < 40; T.seen.add(D); if (Math.random() < K.fool * Math.pow(.45, n) * (close ? .5 : 1)) { T.decoy = D; T.wire = false; break; }
    }
    if (T.tgt < 0 && !T.decoy && T.fool <= 0 && !K.straight && T.ran > 5) { const s = listen(sim, T); if (s >= 0) { T.tgt = s; T.at = null; T.srch = false; T.last = null; } }
    if (T.tgt < 0 && !T.at && !T.srch && T.ran > 550 && !K.straight) T.srch = true;
  }
  const A = aimFor(sim, T), bed0 = bedAt(sim, p[0], p[2]); let yw = sim.water - T.dep, turn = 0;
  if (A) {
    const x = A[0] - p[0], z = A[2] - p[2], d = hyp(x, z), e = wrap(Math.atan2(z, x) - T.yaw), rc = T.sp / K.turn;
    // too close to turn onto it: run out and come round again
    if (T.away) { if (d > rc * 2.1 || Math.abs(e) < .5) T.away = false; } else if (d < rc * 1.7 && Math.abs(e) > 1.15 && !K.straight) T.away = true;
    // a rocket torpedo swings onto its course at a crawl before the motor lights, and hardly turns after that
    const kt = K.straight && T.ran < 14 ? 1.1 : K.turn; if (!T.away && !(K.straight && Math.abs(e) > 1)) turn = clamp(e * 3, -kt, kt);
    yw = d < 90 || A[1] < yw ? A[1] : yw;
  } else if (T.srch) { turn = T.turnS * K.turn * .55; if (T.last) yw = clamp(T.last[1], bed0 + 2, sim.water - 2.5); else yw = sim.water - 4 - 10 * (.5 - .5 * Math.cos(T.t * .25)); }
  T.yaw += turn * dt; T.sp += clamp((K.straight && T.ran < 14 ? 18 : K.sp) - T.sp, -30 * dt, K.acc * dt);
  // stay off the bottom and under the surface
  const cy = Math.cos(T.yaw), sy = Math.sin(T.yaw), la = T.sp * .8, bed1 = bedAt(sim, p[0] + cy * la, p[2] + sy * la), bed = Math.max(bed0, bed1);
  yw = Math.min(Math.max(yw, bed + 1.1), sea - .8);
  const wp = clamp((yw - p[1]) / Math.max(3.5, T.sp * .32), -.65, .65); T.pit += clamp(wp - T.pit, -1.9 * dt, 1.9 * dt);
  const cp = Math.cos(T.pit); T.d = [cp * cy, Math.sin(T.pit), cp * sy]; T.v = [T.d[0] * T.sp, T.d[1] * T.sp, T.d[2] * T.sp];
  for (let q = 0; q < 3; q++) p[q] += T.v[q] * dt; T.ran += T.sp * dt; T.spin += dt * (8 + T.sp);
  const armed = T.ran > K.arm;
  // hulls
  const h = hullNear(sim, N, a, p, T.sid, 4);
  if (h.b >= 0) {
    const o = h.o, x = o.c[0] - p[0], z = o.c[2] - p[2], past = x * cy + z * sy < .4;
    if (h.d < .95 || (h.d < 2.7 && past) || (T.near < 2.2 && h.d > T.near + .25)) {
      if (armed) return boom();
      if (h.d < .95) { if (T.by === sim.me && T.sid === sim.player && Naval.app && Naval.app.sim === sim) Naval.toast('Too close: torpedoes arm after ' + K.arm + ' m'); T.mode = 'dead'; }
    }
    T.near = h.d;
  } else T.near = 1e9;
  // out of the water: it falls back in
  const s2 = sim.seaAt(p[0], p[2]); if (p[1] > s2 - .05) { T.mode = 'air'; T.leap = true; T.v[1] = Math.min(T.v[1], 5); return false; }
  const b2 = bedAt(sim, p[0], p[2]);
  if (p[1] < b2 + .2) { if (s2 - b2 < 1.1 || bed1 - bed0 > la * .8 || T.pit < -.45) { if (armed) return boom(); sim.dust(p[0], p[1], p[2], 3); return true; } p[1] = b2 + .2; T.pit = Math.max(T.pit, .1); }
  if (Math.abs(p[0]) > sim.lim || Math.abs(p[2]) > sim.lim) return true;
  if (T.ran > K.range) T.mode = 'dead';
  return false;
}
function stepCharge(sim, N, D, dt) {
  if (D.wait > 0) { D.wait -= dt; return false; }
  const p = D.p, a = [p[0], p[1], p[2]], v = D.v, hh = D.k === 'hh', K = hh ? HH : DC; D.t += dt; D.a += D.w * dt;
  const sea = sim.seaAt(p[0], p[2]), wet = p[1] < sea; if (wet && !D.wet) { D.wet = true; splash(sim, p, hh ? 4 : 9, hh ? 3 : 4); }
  if (wet) { const k = 1 - Math.exp(-dt * 2.6); v[0] -= v[0] * k; v[2] -= v[2] * k; v[1] += (-K.sink - v[1]) * k; } else v[1] -= sim.g * dt;
  for (let q = 0; q < 3; q++) p[q] += v[q] * dt;
  const src = {by: D.by, k: hh ? 'hedgehog' : 'depth charge', sid: D.sid}, bang = () => { blow(sim, p.slice(), K, src, 'dcblast'); return true; }, dep = sea - p[1];
  const h = hullNear(sim, N, a, p, D.sid, 3); if (D.t > .5 && h.d < (hh ? 1.05 : 1.7) && (hh || dep > .5)) return bang();
  if (!hh) {
    if (D.auto && dep > 1 && (D.lk = (D.lk || 0) - dt) <= 0) { D.lk = .5; const C = subUnder(sim, p[0], p[2], D.sid, 70); if (C) D.set = clamp(sim.seaAt(C.p[0], C.p[2]) - C.p[1], 4, 300); }
    if (dep > .5 && dep >= D.set) return bang();
  }
  if (p[1] < bedAt(sim, p[0], p[2]) + .3) { if (!hh && dep > 2.5) return bang(); sim.dust(p[0], p[1], p[2], 2); return true; }
  return D.t > 90;
}
function stepRocket(sim, N, Q, dt) {
  Q.t += dt; const u = Math.min(1, Q.t / Q.T), k = u * (.6 + .4 * u), y = 4 * Q.h * k * (1 - k * .88);
  const x = Q.p0[0] + (Q.to[0] - Q.p0[0]) * k, z = Q.p0[2] + (Q.to[2] - Q.p0[2]) * k, ny = Q.p0[1] + (Q.to[1] - Q.p0[1]) * k + y, p = Q.p;
  Q.v = [(x - p[0]) / dt, (ny - p[1]) / dt, (z - p[2]) / dt]; p[0] = x; p[1] = ny; p[2] = z; const d = v3n(Q.v); Q.d = d;
  if (u < .55) { sim.puff(x - d[0], ny - d[1], z - d[2], 'fire', -d[0] * 10, -d[1] * 10, -d[2] * 10, .6, .16); sim.puff(x - d[0] * 1.6, ny - d[1] * 1.6, z - d[2] * 1.6, 'smoke', 0, .4, 0, .9, 1.8); }
  if (u < 1) return false;
  for (let i = 0; i < 6; i++) sim.puff(x, ny, z, 'smoke', (Math.random() - .5) * 6, (Math.random() - .5) * 6, (Math.random() - .5) * 6, .8, .8);
  launch(sim, {kind: 'light', p, v: [d[0] * 14, -4, d[2] * 14], d, yaw: Math.atan2(d[2], d[0]), sid: Q.sid, by: Q.by, tgt: Q.tgt, at: Q.tgt >= 0 ? null : Q.to, chute: true, srch: true}); return true;
}
function stepMine(sim, N, M, dt) {
  const p = M.p; M.t += dt; const y0 = sim.water - MINE.deep, src = {by: M.by, k: 'sea mine', sid: M.sid};
  if (M.go) { M.go -= dt; if (M.go <= 0) { blow(sim, p.slice(), MINE, src, 'torpblast'); return true; } return false; }
  if (!M.moored) {
    const wet = p[1] < sim.seaAt(p[0], p[2]), v = M.v; if (wet) { const k = 1 - Math.exp(-dt * 2.5); v[0] -= v[0] * k; v[2] -= v[2] * k; v[1] += (clamp((y0 - p[1]) * 2, -2, 2) - v[1]) * k; if (!M.wet) { M.wet = true; splash(sim, p, 8, 4); } } else v[1] -= sim.g * dt;
    for (let q = 0; q < 3; q++) p[q] += v[q] * dt;
    M.bed = bedAt(sim, p[0], p[2]); if (p[1] < M.bed + .4) { p[1] = M.bed + .4; if (y0 < M.bed + .5) return true; }
    if (wet && Math.abs(p[1] - y0) < .1 && hyp(v[0], v[2]) < .15) { M.moored = true; M.x = p[0]; M.z = p[2]; }
  } else { const t = sim.time * .7 + M.a; p[0] = M.x + Math.sin(t) * .15; p[2] = M.z + Math.cos(t * .8) * .15; p[1] = y0 + clamp(sim.seaAt(M.x, M.z) - sim.water, -.8, .25) * .7; }
  if (M.t > MINE.life) return true;
  if (M.t < MINE.arm) return false;
  if ((M.ck = (M.ck || 0) - dt) <= 0) { M.ck = .05; if (hullNear(sim, N, p, p, -1, 2.5).d < 1.45) { M.go = .02; return false; } }
  // gunfire sets it off
  const hit = (x, y, z, vx, vy, vz) => { const e = (vx * vx + vy * vy + vz * vz) * dt * dt || 1e-9, rx = p[0] - x, ry = p[1] - y, rz = p[2] - z, t = clamp((rx * vx + ry * vy + rz * vz) * dt / e, -1, 0) * dt; return hyp(rx - vx * t, ry - vy * t, rz - vz * t) < .85; };
  for (const L of [sim.bullets, sim.balls]) for (const i of L) if ((sim.nf[i] & NF_ALIVE) && hit(sim.px[i], sim.py[i], sim.pz[i], sim.vx[i], sim.vy[i], sim.vz[i])) { M.go = .02; return false; }
  for (const R of sim.rounds) if (hit(R.x, R.y, R.z, R.vx, R.vy, R.vz)) { M.go = .02; return false; }
  for (const Z of sim.beams) if (Z.kind !== 'arc' && Z.b && hyp(Z.b[0] - p[0], Z.b[1] - p[1], Z.b[2] - p[2]) < 1.1) { M.go = .05; return false; }
  return false;
}
Naval.on('after', (sim, dt) => {
  const N = sim.nav && sim.nav.torp; if (!N || dt <= 0) return;
  for (const [L, f] of [[N.T, stepTorp], [N.C, stepCharge], [N.R, stepRocket], [N.M, stepMine]]) {
    if (!L.length) continue;
    // a blast can push new things into these lists or mark others, so take things out by themselves afterwards
    for (const o of L.slice()) { let end = false; try { end = f(sim, N, o, dt); } catch (e) { Naval.oops('torpedo', e); end = true; } if (end) o.gone = true; }
    for (let k = L.length - 1; k >= 0; k--) if (L[k].gone) L.splice(k, 1);
  }
  if (N.T.length) for (const T of N.T) T.tgtP = null;
  while (N.fx.length && sim.time - N.fx[0].t > 5) N.fx.shift();
});

// ---------- other players ----------
Naval.on('net', (sim, kind, p, e, who) => {
  if (!wetSim(sim) || (kind !== 'torp' && kind !== 'dc' && kind !== 'hedge' && kind !== 'asroc' && kind !== 'mine')) return;
  const N = st(sim), sid = who.sid, by = who.by, own = L => L.filter(o => o.by === by).length;
  // their part that fired opens or empties on this screen as well
  const show = w => { if (!(sid >= 0) || !sim.W[w]) return; let best = null, bd = 9; for (const b of sim.W[w]) { const B = sim.blocks[b]; if (B.dead || B.sid !== sid) continue; const i = B.n[0], d = hyp(sim.px[i] - p[0], sim.py[i] - p[1], sim.pz[i] - p[2]); if (d < bd) { bd = d; best = B; } } if (best) best.openT = sim.time; };
  if (kind === 'torp') {
    if (typeof e.w !== 'string' || !Object.prototype.hasOwnProperty.call(KIND, e.w) || !vec3(e.v, 1500) || !vec3(e.d, 2) || hyp(...e.d) < .5 || own(N.T) >= 16) return;
    const at = vec3(e.at, 12000) ? e.at.slice() : null;
    launch(sim, {kind: e.w, p, v: e.v, d: v3n(e.d), sid, by, tgt: sidOf(sim, e.tg), at}); show(e.w === 'light' ? 'dtorp' : e.w); Naval.emit(sim, 'torpfire', p, {kind: e.w, sid});
  } else if (kind === 'dc') {
    if (!vec3(e.v, 600) || !num(e.s, 400) || own(N.C) >= 40) return;
    charge(sim, {k: 'dc', p, v: e.v, set: clamp(e.s, 3, 300), sid, by}); show('dcrack'); show('dcgun'); Naval.emit(sim, 'dcdrop', p, {sid});
  } else if (kind === 'hedge') {
    if (!num(e.x, 12000) || !num(e.z, 12000) || hyp(e.x - p[0], e.z - p[2]) > 120 || own(N.C) >= 40) return;
    hedge(sim, p, e.x, e.z, sid, by); show('hedge'); Naval.emit(sim, 'hedge', p, {sid});
  } else if (kind === 'asroc') {
    if (!vec3(e.to, 12000) || hyp(e.to[0] - p[0], e.to[2] - p[2]) > 1000 || own(N.R) >= 6) return;
    rocket(sim, {p, to: [e.to[0], sim.water, e.to[2]], sid, by, tgt: sidOf(sim, e.tg)}); show('asroc'); Naval.emit(sim, 'torpfire', p, {kind: 'asroc', sid}); sim.events.push({t: 'launch', x: p[0], y: p[1], z: p[2]});
  } else { if (!vec3(e.v, 600) || own(N.M) >= 12) return; mine(sim, {p, v: e.v, sid, by}); show('smine'); Naval.emit(sim, 'minelay', p, {sid}); }
});
// how full each launcher is, for other screens: shots left in the low bits
const loaded = B => STOCK[B.bt.wpn] ? (B.bt.wpn === 'dtorp' && B.cool > 0 && B.ammo >= 3 ? 0 : B.ammo | 0) : B.cool > 0 ? 0 : 1;
Naval.on('level', (s, B) => B.bt.wpn && MINEW.includes(B.bt.wpn) ? loaded(B) : undefined);
Naval.on('ghostLevel', (sim, B, b, lv) => { if (B.bt.wpn && MINEW.includes(B.bt.wpn)) { B.cool = lv ? 0 : 1; B.ammo = Math.min(lv, STOCK[B.bt.wpn] || 1); } });

// ---------- the player's keys and buttons ----------
const mineOf = (sim, w) => { const L = sim.W[w], out = []; if (L) for (const b of L) { const B = sim.blocks[b]; if (!B.dead && !B.ghost && B.sid === sim.player) out.push(b); } return out; };
const all = (sim, ws) => { const out = []; for (const w of ws) out.push(...mineOf(sim, w)); return out; };
const ready = (sim, b) => { const B = sim.blocks[b]; return B.cool <= 0 && (B.ammo === undefined || B.ammo > 0); };
const readyN = (sim, ws) => all(sim, ws).filter(b => ready(sim, b)).length;
// ready count, or how long until the next one
function count(sim, ws) {
  const L = all(sim, ws), n = L.filter(b => ready(sim, b)).length; if (n || !L.length) return n + (L.length > 1 ? '/' + L.length : '');
  let t = 99; for (const b of L) { const B = sim.blocks[b]; t = Math.min(t, B.ammo > 0 || !REGEN[B.bt.wpn] ? B.cool : REGEN[B.bt.wpn] - B.regen); } return Math.ceil(t) + ' s';
}
const stock = (sim, w) => mineOf(sim, w).reduce((n, b) => n + (sim.blocks[b].ammo | 0), 0);
function fireAll(sim, ws) { let n = 0; for (const b of all(sim, ws)) if (ready(sim, b) && Naval.weapons[sim.blocks[b].bt.wpn].fire(sim, b, {})) n++; return n; }
function nextTorp(sim) {
  const L = all(sim, TORPS), N = st(sim); if (!L.length) return false;
  for (let k = 0; k < L.length; k++) { const i = (N.cyc + k) % L.length, b = L[i]; if (!ready(sim, b)) continue; if (Naval.weapons[sim.blocks[b].bt.wpn].fire(sim, b, {})) { N.cyc = i + 1; return true; } }
  return false;
}
const NM = {dcrack: 'Depth charges', dcgun: 'Depth charges', hedge: 'Hedgehog', asroc: 'Rocket charge', smine: 'Sea mine'};
const kinds = sim => { const o = []; if (mineOf(sim, 'dcrack').length || mineOf(sim, 'dcgun').length) o.push('dcrack'); for (const w of ['hedge', 'asroc', 'smine']) if (mineOf(sim, w).length) o.push(w); return o; };
Naval.action({id: 'torp', label: 'Torpedo', key: 'Slash', cap: '/', when: s => all(s, TORPS).length > 0, press: s => { nextTorp(s); }, badge: s => count(s, TORPS)});
// the - key drops charges; on a ship without any it works the next thing it has. Each other weapon has its own button too
Naval.action({id: 'depth', label: s => NM[kinds(s)[0]] || 'Depth charges', key: 'Minus', cap: '-', when: s => kinds(s).length > 0,
  press: s => { const k = kinds(s)[0]; fireAll(s, k === 'dcrack' ? ['dcrack', 'dcgun'] : [k]); },
  badge: s => { const k = kinds(s)[0]; return k === 'dcrack' && mineOf(s, 'dcrack').length ? stock(s, 'dcrack') + readyN(s, ['dcgun']) : k === 'smine' ? stock(s, 'smine') : count(s, k === 'dcrack' ? ['dcgun'] : [k]); }});
for (const w of ['hedge', 'asroc', 'smine']) Naval.action({id: w, label: NM[w], when: s => { const k = kinds(s); return k.includes(w) && k[0] !== w; }, press: s => { fireAll(s, [w]); }, badge: s => w === 'smine' ? stock(s, w) : count(s, [w])});
Naval.action({id: 'dcset', label: s => 'Depth: ' + (st(s).set ? DSET[st(s).set] + ' m' : 'auto'), key: 'F8', cap: 'F8', when: s => kinds(s)[0] === 'dcrack', press: s => nextSet(s)});
Naval.on('lockWeapon', sim => all(sim, TORPS).length || mineOf(sim, 'asroc').length ? true : undefined);

// ---------- warning: a torpedo is after you ----------
let warnEl = null, beepT = 0;
Naval.on('boot', () => {
  const s = document.createElement('style'); s.textContent = '#torpWarn { position: absolute; left: 50%; top: 150px; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; padding: 6px 14px 6px 8px; border-radius: 8px; background: rgba(6,42,56,.9); border: 1px solid #ff5a43; color: #ffd9d2; font: 700 14px/1.1 var(--f-disp); letter-spacing: .08em; text-transform: uppercase; white-space: nowrap; pointer-events: none; z-index: 2; } #torpWarn[hidden] { display: none; } #torpWarn i { width: 30px; height: 30px; border-radius: 50%; border: 2px solid #ff5a43; position: relative; flex: none; } #torpWarn i::after { content: ""; position: absolute; left: 50%; top: 2px; margin-left: -5px; border: 5px solid transparent; border-top: 0; border-bottom: 11px solid #ff5a43; } #torpWarn.close { background: rgba(170,30,14,.94); } @media (max-width: 520px) { #torpWarn { font-size: 12px; top: 176px; } }';
  document.head.appendChild(s); warnEl = document.createElement('div'); warnEl.id = 'torpWarn'; warnEl.hidden = true; warnEl.innerHTML = '<i></i><span></span>';
  const w = document.getElementById('warn'); (w && w.parentNode || document.body).appendChild(warnEl);
});
// the torpedo nearest to the player that is really after them
Naval.torpThreat = sim => { let best = null, bd = 700; for (const T of Naval.torps(sim)) { if (T.sid === sim.player || T.mode === 'dead' || T.tgt !== sim.player || T.decoy) continue; const d = hyp(T.p[0] - sim.com[0], T.p[1] - sim.com[1], T.p[2] - sim.com[2]); if (d < bd) { bd = d; best = T; } } return best && {T: best, d: bd}; };
Naval.on('hud', sim => {
  // a ship with working sonar gets its warning from there
  const X = warnEl && !Naval.sonarWarns ? Naval.torpThreat(sim) : null; if (!warnEl) return;
  if (!X) { if (!warnEl.hidden) warnEl.hidden = true; return; }
  const f = new THREE.Vector3(); Naval.view.camera.getWorldDirection(f); const a = Math.atan2(X.T.p[2] - sim.com[2], X.T.p[0] - sim.com[0]) - Math.atan2(f.z, f.x);
  warnEl.hidden = false; warnEl.firstChild.style.transform = 'rotate(' + Math.round(a * 180 / PI) + 'deg)'; const t = (X.T.kind === 'scav' ? 'Rocket torpedo ' : 'Torpedo ') + Math.round(X.d) + ' m' + (Naval.has(sim, 'noise') ? ' · noisemaker 7' : ''); if (warnEl.lastChild.textContent !== t) warnEl.lastChild.textContent = t;
  warnEl.classList.toggle('close', X.d < 120); if ((beepT -= .1) <= 0) { beepT = clamp(X.d / 260, .2, 1.1); if (Sound.beep) Sound.beep(760, .07); }
});

// ======================= How it all looks =======================
// ---------- geometry ----------
// one geometry out of several, each moved and coloured, so a whole torpedo is one draw call
function fuse(list) {
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [g0, hex, m] of list) {
    const g = g0.index ? g0.toNonIndexed() : g0.clone(); if (m) g.applyMatrix4(m); c.set(hex); const P = g.attributes.position.array, Q = g.attributes.normal.array;
    for (let i = 0; i < P.length; i++) { pos.push(P[i]); nor.push(Q[i]); } for (let i = 0; i < P.length / 3; i++) col.push(c.r, c.g, c.b); g.dispose();
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g;
}
const M4 = (x, y, z, rx, ry, rz, sx, sy, sz) => new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)), new THREE.Vector3(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz));
const lathe = (pts, n) => new THREE.LatheGeometry(pts.map(q => new THREE.Vector2(q[0], q[1])), n || 18);
let GEO = null;
function geos() {
  if (GEO) return GEO; const G = GEO = {}, box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 14), sph = new THREE.SphereGeometry(1, 18, 12);
  // a torpedo of length L and radius r, nose along +y, tail (and propellers) at -L/2
  const fish = (L, r, body, nose, band, pointed) => {
    const h = L / 2, prof = pointed ? [[r * .3, h], [r * .34, h - .04], [r * .7, h - L * .16], [r, h - L * .34], [r, -h + L * .1], [r * .8, -h + .05], [0, -h + .05]] : [[0, h], [r * .5, h - r * .12], [r * .85, h - r * .45], [r, h - r], [r, -h + r * 3], [r * .62, -h + r * 1.1], [r * .3, -h + .02], [0, -h]];
    const cut = prof.findIndex(q => q[1] < h - (pointed ? L * .3 : r * .9)), P = [[lathe(prof.slice(cut).reverse()), body], [lathe(prof.slice(0, cut + 1).reverse()), nose]];
    if (pointed) P.push([cyl, 0x20262b, M4(0, h + .02, 0, 0, 0, 0, r * .42, .05, r * .42)], [cyl, 0x2a2f35, M4(0, -h + .06, 0, 0, 0, 0, r * .6, .2, r * .6)]);
    P.push([cyl, band, M4(0, h - L * .3, 0, 0, 0, 0, r * 1.02, .07, r * 1.02)], [cyl, 0x20262b, M4(0, -L * .12, 0, 0, 0, 0, r * 1.015, .03, r * 1.015)]);
    for (let k = 0; k < 4; k++) { const a = k * PI / 2; P.push([box, 0x2b3239, M4(Math.cos(a) * r * .95, -h + r * 1.35, Math.sin(a) * r * .95, 0, -a, 0, r * 1.2, r * 1.3, .03)]); }
    if (!pointed) P.push([new THREE.TorusGeometry(r * 1.02, .025, 6, 20), 0x2b3239, M4(0, -h + r * .5, 0, PI / 2)]);
    return fuse(P);
  };
  G.torp = fish(2.7, .2, 0x5c6a4a, 0xc9402c, 0xe6b23a); G.htorp = fish(3.7, .31, 0x39434d, 0xe0a82e, 0xc9402c); G.light = fish(1.8, .15, 0xb9c3cc, 0xe0672e, 0x30353c); G.scav = fish(3.1, .21, 0xd8dde2, 0xe8463a, 0x20262b, true);
  const bl = []; for (let k = 0; k < 5; k++) { const a = k / 5 * 2 * PI; bl.push([box, 0xc98a45, M4(Math.cos(a) * .5, 0, Math.sin(a) * .5, .7, -a, 0, .85, .07, .42)]); } bl.push([sph, 0x8a5a26, M4(0, -.1, 0, 0, 0, 0, .28, .5, .28)]); G.prop = fuse(bl);
  // a depth charge: a drum lying along z, with its rims and pistol
  G.drum = fuse([[cyl, 0x4a5a34, M4(0, 0, 0, PI / 2, 0, 0, .27, .8, .27)], [cyl, 0x323c24, M4(0, 0, .39, PI / 2, 0, 0, .285, .04, .285)], [cyl, 0x323c24, M4(0, 0, -.39, PI / 2, 0, 0, .285, .04, .285)], [cyl, 0x323c24, M4(0, 0, 0, PI / 2, 0, 0, .28, .05, .28)], [cyl, 0xc98a45, M4(0, 0, .42, PI / 2, 0, 0, .09, .05, .09)], [cyl, 0xe6b23a, M4(0, 0, .2, PI / 2, 0, 0, .274, .05, .274)]]);
  G.bomb = fuse([[lathe([[0, -.2], [.05, -.2], [.1, -.02], [.1, .14], [.06, .22], [0, .23]], 12), 0x4a5a34], [cyl, 0xe6b23a, M4(0, .1, 0, 0, 0, 0, .104, .03, .104)], [cyl, 0x7d8894, M4(0, -.35, 0, 0, 0, 0, .025, .34, .025)], [cyl, 0x2b3239, M4(0, -.5, 0, 0, 0, 0, .09, .1, .09)]]);
  // a horned mine
  const mn = [[sph, 0x2b3036, M4(0, 0, 0, 0, 0, 0, .5, .5, .5)], [cyl, 0x6b2a1e, M4(0, 0, 0, 0, 0, 0, .508, .07, .508)], [cyl, 0x4b5158, M4(0, -.5, 0, 0, 0, 0, .13, .12, .13)]], horn = (x, y, z) => { const v = new THREE.Vector3(x, y, z).normalize(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v); mn.push([cyl, 0x9aa3ad, new THREE.Matrix4().compose(v.clone().multiplyScalar(.56), q, new THREE.Vector3(.055, .16, .055))], [sph, 0xc9402c, new THREE.Matrix4().compose(v.multiplyScalar(.65), q, new THREE.Vector3(.055, .05, .055))]); };
  horn(0, 1, 0); for (let k = 0; k < 5; k++) { const a = k / 5 * 2 * PI; horn(Math.cos(a), .75, Math.sin(a)); horn(Math.cos(a + .6), -.45, Math.sin(a + .6)); } G.mine = fuse(mn);
  G.link = new THREE.TorusGeometry(.09, .024, 5, 10); G.link.scale(1, 1.75, 1); G.sinker = fuse([[box, 0x4b5158, M4(0, .2, 0, 0, 0, 0, .8, .4, .8)], [cyl, 0x2b3036, M4(0, .45, 0, 0, 0, 0, .12, .14, .12)]]);
  G.rocket = fuse([[lathe([[0, -1.25], [.17, -1.25], [.17, .7], [.12, 1], [0, 1.2]], 16), 0xd8dde2], [cyl, 0xe0672e, M4(0, .55, 0, 0, 0, 0, .175, .08, .175)], [cyl, 0x20262b, M4(0, -.2, 0, 0, 0, 0, .175, .05, .175)]].concat([0, 1, 2, 3].map(k => [box, 0x4a5866, M4(Math.cos(k * PI / 2) * .27, -1.05, Math.sin(k * PI / 2) * .27, 0, -k * PI / 2, 0, .26, .36, .03)])));
  G.chute = new THREE.SphereGeometry(1, 14, 7, 0, 2 * PI, 0, PI * .42);
  return G;
}

// ---------- bubbles, foam and spray ----------
// A pool of points with its own simple motion. Two layers, because the water surface is drawn between them: what is under
// it goes first and shows through, what is on or above it goes after
const CAP = 4200, BUB = 0, SPRAY = 1, MIST = 2, FOAM = 3;
let V = null;
function initView(view) {
  const G = geos(), mat = o => new THREE.MeshStandardMaterial(Object.assign({vertexColors: true, roughness: .45, metalness: .35}, o || {})), im = (g, m, n) => { const x = new THREE.InstancedMesh(g, m, n); x.frustumCulled = false; x.castShadow = true; x.count = 0; x.visible = false; view.scene.add(x); return x; }, mt = mat();
  V = {view, mt, im: {torp: im(G.torp, mt, 40), htorp: im(G.htorp, mt, 16), light: im(G.light, mt, 40), scav: im(G.scav, mt, 16), prop: im(G.prop, mat({metalness: .7, roughness: .3}), 80), drum: im(G.drum, mt, 64), bomb: im(G.bomb, mt, 64), mine: im(G.mine, mt, 24), link: im(G.link, new THREE.MeshStandardMaterial({color: 0x4b5158, roughness: .6, metalness: .6}), 1400), sinker: im(G.sinker, mt, 24), rocket: im(G.rocket, mt, 12),
    chute: im(G.chute, new THREE.MeshStandardMaterial({color: 0xf2f4f7, roughness: .8, side: THREE.DoubleSide}), 12)}, cnt: {},
    n: 0, k: new Uint8Array(CAP), x: new Float32Array(CAP * 3), v: new Float32Array(CAP * 3), l: new Float32Array(CAP), m: new Float32Array(CAP), s: new Float32Array(CAP), sim: null, t: 0, fxN: 0};
  V.lo = new Particles(view, false, CAP); V.hi = new Particles(view, false, CAP); V.lo.pts.renderOrder = 1; V.hi.pts.renderOrder = 3; V.lo.geo.setDrawRange(0, 0); V.hi.geo.setDrawRange(0, 0);
  // the gas around a rocket torpedo, the flash bubble of a blast, and the ring of white water it throws out
  const glass = c => new THREE.MeshBasicMaterial({color: c, transparent: true, opacity: .3, depthWrite: false, side: THREE.DoubleSide}); V.cav = im(new THREE.SphereGeometry(1, 16, 12), glass(0xd6f3ff), 16); V.cav.castShadow = false; V.cav.renderOrder = 1;
  V.balls = []; for (let k = 0; k < 6; k++) { const b = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glass(0xe6fbff)), r = new THREE.Mesh(new THREE.RingGeometry(.8, 1, 56), glass(0xf4fcff)); r.rotation.x = -PI / 2; r.renderOrder = 3; b.renderOrder = 1; b.visible = r.visible = false; b.frustumCulled = r.frustumCulled = false; view.scene.add(b); view.scene.add(r); V.balls.push([b, r]); }
}
function bit(k, x, y, z, vx, vy, vz, s, life) {
  let i = V.n; if (i >= CAP) { i = Math.floor(Math.random() * CAP); } else V.n++;
  V.k[i] = k; V.x[i * 3] = x; V.x[i * 3 + 1] = y; V.x[i * 3 + 2] = z; V.v[i * 3] = vx; V.v[i * 3 + 1] = vy; V.v[i * 3 + 2] = vz; V.s[i] = s; V.l[i] = V.m[i] = life;
}
function moveBits(sim, dt) {
  const X = V.x, U = V.v, L = V.l, g = sim.g, d1 = Math.pow(.25, dt), d2 = Math.pow(.35, dt), d3 = Math.pow(.2, dt);
  for (let i = V.n - 1; i >= 0; i--) {
    const j = i * 3; let dead = (L[i] -= dt) <= 0; const k = V.k[i];
    if (!dead) {
      X[j] += U[j] * dt; X[j + 1] += U[j + 1] * dt; X[j + 2] += U[j + 2] * dt;
      if (k === BUB) { U[j] *= d1; U[j + 2] *= d1; U[j + 1] += (1.6 + V.s[i] * 2 - U[j + 1]) * Math.min(1, dt * 3); if (X[j + 1] > sim.seaAt(X[j], X[j + 2]) - .1) { if (Math.random() < .3) { V.k[i] = FOAM; L[i] = V.m[i] = 2.5 + Math.random() * 3; V.s[i] = Math.min(2.4, V.s[i] * 2 + .35); U[j] = (Math.random() - .5) * .8; U[j + 2] = (Math.random() - .5) * .8; } else dead = true; } }
      else if (k === SPRAY) { U[j + 1] -= g * dt; if (U[j + 1] < 0 && X[j + 1] < sim.seaAt(X[j], X[j + 2])) { if (Math.random() < .25) { V.k[i] = FOAM; L[i] = V.m[i] = 2 + Math.random() * 3; V.s[i] = Math.min(2.6, V.s[i] * 1.4); U[j] *= .15; U[j + 2] *= .15; } else dead = true; } }
      else if (k === MIST) { U[j] = sim.wind[0] * .5 + (U[j] - sim.wind[0] * .5) * d2; U[j + 1] = U[j + 1] * d2 - g * .12 * dt; U[j + 2] = sim.wind[2] * .5 + (U[j + 2] - sim.wind[2] * .5) * d2; }
      else { U[j] *= d3; U[j + 2] *= d3; X[j + 1] = sim.seaAt(X[j], X[j + 2]) + .06; }
    }
    if (dead) { const q = --V.n, w = q * 3; if (q !== i) { V.k[i] = V.k[q]; L[i] = L[q]; V.m[i] = V.m[q]; V.s[i] = V.s[q]; for (let a = 0; a < 3; a++) { X[j + a] = X[w + a]; U[j + a] = U[w + a]; } } }
  }
}
function drawBits(view) {
  const sc = view.h / (2 * Math.tan(55 * PI / 360)) * view.dotK(), A = V.lo, B = V.hi; A.u.scale.value = B.u.scale.value = sc; let na = 0, nb = 0; const night = view.tod === 'night' ? .35 : view.tod === 'sunset' ? .8 : 1;
  for (let i = 0; i < V.n; i++) {
    const k = V.k[i], t = V.l[i] / V.m[i], P = k === BUB ? A : B, n = k === BUB ? na++ : nb++, j = i * 3, s = V.s[i];
    P.p[n * 3] = V.x[j]; P.p[n * 3 + 1] = V.x[j + 1]; P.p[n * 3 + 2] = V.x[j + 2]; const c = n * 4;
    if (k === BUB) { P.c[c] = .8 * night; P.c[c + 1] = .95 * night; P.c[c + 2] = night; P.c[c + 3] = .6 * Math.min(1, t * 2); P.s[n] = s * (1.3 - .3 * t); }
    else { const w = (k === FOAM ? .93 : .97) * night; P.c[c] = w; P.c[c + 1] = w; P.c[c + 2] = Math.min(1, w * 1.03); P.c[c + 3] = k === FOAM ? .55 * Math.min(1, t * 1.4) : k === MIST ? .42 * t : .8 * Math.min(1, t * 2.5); P.s[n] = k === FOAM ? s * (2 - t) : k === MIST ? s * (2.4 - 1.4 * t) : s; }
  }
  for (const [P, n] of [[A, na], [B, nb]]) { if (!n && !P.had) continue; P.had = n; P.geo.setDrawRange(0, n); for (const a of ['position', 'pcol', 'size']) P.geo.attributes[a].needsUpdate = true; }
}
// a blast's water: the column, the mist round it, the ring of foam and the bubbles still coming up
function burstFx(sim, F, q) {
  const [x, y, z] = F.p, sea = sim.seaAt(x, z), R = F.R, far = 1 / (1 + F.d / 14), H = clamp(R * 2.6, 6, 32) * far, g = Math.max(1, sim.g), v0 = Math.sqrt(2 * g * H), rnd = Math.random;
  if (F.d < 45) {
    for (let k = 0, n = 190 * q * Math.min(1, R / 7); k < n; k++) { const a = rnd() * 6.283, c = Math.sqrt(rnd()), h = Math.pow(rnd(), .6), w = R * .2 * c; bit(SPRAY, x + Math.cos(a) * w, sea, z + Math.sin(a) * w, Math.cos(a) * c * (1.2 + (1 - h) * R * .55), v0 * (.25 + .75 * h * (1 - c * .3)), Math.sin(a) * c * (1.2 + (1 - h) * R * .55), .5 + rnd() * R * .16, 5); }
    for (let k = 0, n = 70 * q * Math.min(1, R / 7); k < n; k++) { const a = rnd() * 6.283, h = rnd(), w = R * .16; bit(MIST, x + Math.cos(a) * w, sea + h * H * .3, z + Math.sin(a) * w, Math.cos(a) * (1 + rnd() * 2), v0 * .7 * h, Math.sin(a) * (1 + rnd() * 2), R * (.22 + rnd() * .2), 1.8 + rnd() * 1.8); }
  }
  for (let k = 0, n = 90 * q; k < n; k++) { const a = rnd() * 6.283, w = R * (.3 + rnd() * .5), s = R * (.6 + rnd() * .9) * Math.sqrt(far); bit(FOAM, x + Math.cos(a) * w, sea, z + Math.sin(a) * w, Math.cos(a) * s, 0, Math.sin(a) * s, .7 + rnd() * R * .2, 3 + rnd() * 5); }
  for (let k = 0, n = 130 * q; k < n; k++) { const a = rnd() * 6.283, u = rnd() * 2 - 1, s = Math.sqrt(1 - u * u), w = R * .45 * Math.cbrt(rnd()); bit(BUB, x + Math.cos(a) * s * w, Math.min(sea - .2, y + u * w), z + Math.sin(a) * s * w, Math.cos(a) * s * R * .5, u * R * .4 + 1, Math.sin(a) * s * R * .5, .15 + rnd() * .5, 2 + rnd() * (2 + F.d * .4)); }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _q2 = new THREE.Quaternion();
function put(name, x, y, z, s) { const M = V.im[name], n = V.cnt[name] | 0; if (n >= M.instanceMatrix.count) return; _m.compose(_p.set(x, y, z), _q, typeof s === 'number' ? _s.set(s, s, s) : _s.set(s[0], s[1], s[2])); M.setMatrixAt(n, _m); V.cnt[name] = n + 1; }
Naval.on('view', (view, sim, dt) => {
  const N = sim.nav && sim.nav.torp, busy = N && (N.T.length || N.C.length || N.R.length || N.M.length || N.fx.length);
  if (!V) { if (!busy) return; initView(view); }
  if (V.sim !== sim) { V.sim = sim; V.n = 0; V.t = sim.time; V.seen = new WeakSet(); }
  else if (!busy && !V.n && !V.on) return;
  const step = clamp(sim.time - V.t, 0, .1); V.t = sim.time; V.on = busy; for (const k in V.im) V.cnt[k] = 0; let nc = 0;
  const cam = view.camera.position, ql = view.quality === 'superlow' ? .2 : view.quality === 'low' ? .45 : view.quality === 'medium' ? .75 : 1, show = busy && view.replayT === undefined;
  if (show) {
    for (const T of N.T) {
      const p = T.p, K = T.K, L = T.kind === 'htorp' ? 3.7 : T.kind === 'light' ? 1.8 : T.kind === 'scav' ? 3.1 : 2.7, r = T.kind === 'htorp' ? .31 : T.kind === 'light' ? .15 : .2, d = T.d;
      _d.set(d[0], d[1], d[2]).normalize(); _q.setFromUnitVectors(_up, _d); put(T.kind, p[0], p[1], p[2], 1);
      if (T.kind !== 'scav') { _q2.setFromAxisAngle(_up, T.spin * 1.7); _q.multiply(_q2); put('prop', p[0] - d[0] * (L / 2 + .03), p[1] - d[1] * (L / 2 + .03), p[2] - d[2] * (L / 2 + .03), r * .95); _q2.setFromAxisAngle(_up, -T.spin * 3.4); _q.multiply(_q2); put('prop', p[0] - d[0] * (L / 2 - .08), p[1] - d[1] * (L / 2 - .08), p[2] - d[2] * (L / 2 - .08), r * 1.05); }
      else if (T.mode === 'run' && nc < 16) { const w = 1 + Math.random() * .12; _m.compose(_p.set(p[0] - d[0] * .5, p[1] - d[1] * .5, p[2] - d[2] * .5), _q, _s.set(.42 * w, 2.5, .42 * w)); V.cav.setMatrixAt(nc++, _m); }
      if (T.chute) { _q.identity(); put('chute', p[0], p[1] + 2.6, p[2], [1.5, 1.2, 1.5]); }
      if (T.mode === 'run' && step > 0) {
        const far = hyp(cam.x - p[0], cam.y - p[1], cam.z - p[2]), rt = K.rate * ql * (far > 400 ? .12 : far > 160 ? .4 : 1) * step, bx = p[0] - d[0] * L * .55, by = p[1] - d[1] * L * .55, bz = p[2] - d[2] * L * .55;
        for (let k = rt + Math.random(); k >= 1; k--) { const b = Math.random() * T.sp * step, j = T.kind === 'scav' ? .55 : .25; bit(BUB, bx - d[0] * b + (Math.random() - .5) * j, by - d[1] * b + (Math.random() - .5) * j, bz - d[2] * b + (Math.random() - .5) * j, -d[0] * 2 + (Math.random() - .5) * 1.2, Math.random() * .6, -d[2] * 2 + (Math.random() - .5) * 1.2, (T.kind === 'scav' ? .25 : .1) + Math.random() * .22, 2.2 + Math.random() * 1.6); }
        // the track on top of the water: a line of fizz that shows where it has been
        if (far < 700 && sim.water - p[1] < 14) for (let k = (T.kind === 'scav' ? 40 : 11) * ql * step + Math.random(); k >= 1; k--) { const b = Math.random() * T.sp * step + 2; bit(FOAM, p[0] - d[0] * b + (Math.random() - .5) * .6, sim.water, p[2] - d[2] * b + (Math.random() - .5) * .6, (Math.random() - .5) * .5, 0, (Math.random() - .5) * .5, .45 + Math.random() * .4, 4 + Math.random() * 4); }
      }
    }
    for (const D of N.C) if (!(D.wait > 0)) {
      const p = D.p; if (D.k === 'hh') { const v = hyp(...D.v) || 1; _d.set(D.v[0] / v, D.v[1] / v, D.v[2] / v); _q.setFromUnitVectors(_up, _d); put('bomb', p[0], p[1], p[2], 1.25); } else { _q.setFromEuler(new THREE.Euler(D.a * .4, D.a * .15, D.a)); put('drum', p[0], p[1], p[2], .8); }
      if (D.wet && step > 0 && Math.random() < 14 * step * ql) bit(BUB, p[0], p[1] + .3, p[2], (Math.random() - .5) * .5, 1, (Math.random() - .5) * .5, .1 + Math.random() * .15, 6);
    }
    for (const Q of N.R) if (Q.d) { _d.set(Q.d[0], Q.d[1], Q.d[2]); _q.setFromUnitVectors(_up, _d); put('rocket', Q.p[0], Q.p[1], Q.p[2], 1); }
    for (const M of N.M) {
      const p = M.p; _q.setFromEuler(new THREE.Euler(Math.sin(sim.time * .9 + M.a) * .12, M.a, Math.cos(sim.time * .7 + M.a) * .12)); put('mine', p[0], p[1], p[2], .92);
      if (!M.wet || p[1] - M.bed > 150) continue;
      // its chain, link by link, near enough to see (every other link turned a quarter)
      const mx = M.moored ? M.x : p[0], mz = M.moored ? M.z : p[2], H = p[1] - .55 - M.bed; _q.identity(); put('sinker', mx, M.bed, mz, 1); if (hyp(cam.x - p[0], cam.y - p[1], cam.z - p[2]) > 180) continue;
      const n = Math.min(90, Math.ceil(H / .25)), hh = H / n; for (let k = 0; k < n; k++) { const f = (k + .5) / n; _q.setFromAxisAngle(_up, k & 1 ? PI / 2 : 0); put('link', mx + (p[0] - mx) * f, M.bed + .5 + (H - .1) * f, mz + (p[2] - mz) * f, [1, hh / .25, 1]); }
    }
    for (const F of N.fx) if (!V.seen.has(F)) { V.seen.add(F); burstFx(sim, F, ql * (hyp(cam.x - F.p[0], cam.z - F.p[2]) > 500 ? .4 : 1)); }
  }
  for (const k in V.im) { const M = V.im[k], n = V.cnt[k]; if (n || M.visible) { M.count = n; M.visible = n > 0; M.instanceMatrix.needsUpdate = true; } }
  V.cav.count = nc; V.cav.visible = nc > 0; if (nc) V.cav.instanceMatrix.needsUpdate = true;
  // the bubble swells in a tenth of a second, sags and swells again as it rises; the ring runs out over the surface
  V.balls.forEach(([b, r], i) => {
    const F = show ? N.fx[N.fx.length - 1 - i] : null, t = F ? sim.time - F.t : 9; b.visible = t < 1.1; r.visible = t < 1.6 && F.d < 40; if (!F) return;
    if (b.visible) { const s = F.R * .55 * (t < .12 ? t / .12 : .55 + .45 * Math.abs(Math.cos((t - .12) * 4.2))) * (1 - t * .5); b.position.set(F.p[0], Math.min(sim.water, F.p[1] + t * 3), F.p[2]); b.scale.setScalar(Math.max(.05, s)); b.material.opacity = .55 * (1 - t / 1.1); }
    if (r.visible) { const k = t / 1.6; r.position.set(F.p[0], sim.seaAt(F.p[0], F.p[2]) + .12, F.p[2]); r.scale.setScalar(F.R * (.4 + 2.3 * Math.sqrt(k))); r.material.opacity = .6 * (1 - k) * (1 - k); }
  });
  if (V.n || V.had) { V.had = V.n; moveBits(sim, step); drawBits(view); }
});

// ---------- the parts themselves ----------
// a group whose +x is the part's arrow and +y the block's own up side (the part frame has y along the arrow)
function upright(o, B) { const g = new THREE.Group(), s = B.rot === 2 || B.rot === 4 ? -1 : 1; g.matrixAutoUpdate = false; g.matrix.makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, s), new THREE.Vector3(s, 0, 0)); o.g.add(g); return g; }
const vmat = () => V3M || (V3M = new THREE.MeshStandardMaterial({vertexColors: true, roughness: .5, metalness: .35})); let V3M = null;
const open = (sim, B, hold) => { const t = sim.time - (B.openT === undefined ? -99 : B.openT); return t < 0 ? 0 : t < .15 ? t / .15 : t < hold ? 1 : clamp(1 - (t - hold) / .8, 0, 1); };
// a barrel you can see into: rim, dark bore, and the nose of what is loaded in it
function bore(kit, g, r, y, col) { const {mk, G, M} = kit; mk(g, G.tor, M.chrome, [0, y, 0], [r, r, .5], [PI / 2, 0, 0]); mk(g, G.disc, M.dark, [0, y - .03, 0], [r, r, r], [-PI / 2, 0, 0]); return mk(g, G.sph, col, [0, y - .1, 0], [r * .82, r * .9, r * .82]); }
Naval.models.torptube = (o, B, kit) => {
  const {mk, G, M, body} = kit, g = o.g, bm = body(B, M.slate);
  mk(g, G.cyl, bm, [0, 0, 0], [.44, .96, .44]); for (const y of [-.36, 0, .34]) mk(g, G.cyl, M.gun, [0, y, 0], [.47, .07, .47]);
  for (const x of [-.4, .4]) for (const z of [-.4, .4]) mk(g, G.box, M.gun, [x, 0, z], [.14, .9, .14]);
  // breech: a round door with a locking wheel
  mk(g, G.cyl, M.steel, [0, -.49, 0], [.4, .05, .4]); mk(g, G.tor, M.red, [0, -.53, 0], [.2, .2, .35], [PI / 2, 0, 0]); mk(g, G.box, M.red, [0, -.53, 0], [.38, .02, .03]);
  cylPipe(kit, g, .47, .2);
  o.nose = bore(kit, g, .33, .5, M.red);
  o.door = new THREE.Group(); o.door.position.set(-.36, .515, 0); g.add(o.door); mk(o.door, G.cyl, bm, [.36, .02, 0], [.36, .045, .36]); mk(o.door, G.sph, bm, [.36, .03, 0], [.28, .07, .28]); mk(o.door, G.cyl, M.dark, [0, 0, 0], [.05, .26, .05], [PI / 2, 0, 0]);
  o.anim = (o, B, sim) => { const k = open(sim, B, 1.6); o.door.rotation.z = k * 1.95; o.nose.visible = loaded(B) > 0; };
};
function cylPipe(kit, g, x, r) { const {mk, G, M} = kit; mk(g, G.cyl8, M.copper, [x, 0, r], [.03, .8, .03]); mk(g, G.sph, M.copper, [x, .4, r], [.045, .045, .045]); mk(g, G.sph, M.copper, [x, -.4, r], [.045, .045, .045]); }
Naval.models.htorptube = (o, B, kit) => {
  const {mk, G, M, body} = kit, g = o.g, bm = body(B, M.gun);
  mk(g, G.hex, bm, [0, 0, 0], [.52, .94, .52]); for (const y of [-.4, -.13, .14, .4]) mk(g, G.hex, M.dark, [0, y, 0], [.545, .06, .545]);
  for (let k = 0; k < 6; k++) { const a = k * PI / 3 + PI / 6; mk(g, G.box, k % 2 ? M.amber : M.steel, [Math.sin(a) * .47, .27, Math.cos(a) * .47], [.2, .12, .02], [0, a, 0]); }
  mk(g, G.cyl, M.steel, [0, -.49, 0], [.44, .05, .44]); for (let k = 0; k < 8; k++) mk(g, G.cyl8, M.dark, [Math.cos(k * PI / 4) * .36, -.52, Math.sin(k * PI / 4) * .36], [.04, .04, .04]); mk(g, G.tor, M.amber, [0, -.53, 0], [.2, .2, .4], [PI / 2, 0, 0]);
  o.nose = bore(kit, g, .41, .5, M.amber);
  o.doors = [-1, 1].map(s => { const h = new THREE.Group(); h.position.set(s * .45, .51, 0); g.add(h); mk(h, G.box, bm, [-s * .22, .03, 0], [.44, .05, .84]); mk(h, G.box, M.dark, [-s * .22, .06, 0], [.3, .02, .5]); mk(h, G.cyl8, M.steel, [0, 0, 0], [.045, .8, .045], [PI / 2, 0, 0]); h.userData.s = s; return h; });
  o.anim = (o, B, sim) => { const k = open(sim, B, 2.2); for (const h of o.doors) h.rotation.z = -h.userData.s * k * 1.9; o.nose.visible = loaded(B) > 0; };
};
Naval.models.supercav = (o, B, kit) => {
  const {mk, G, M, body, PI} = kit, g = o.g, bm = body(B, M.white);
  mk(g, G.cyl, bm, [0, .02, 0], [.42, .92, .42]); mk(g, G.cyl, M.red, [0, .3, 0], [.43, .12, .43]); mk(g, G.cyl, M.red, [0, -.2, 0], [.43, .05, .43]);
  for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4; mk(g, G.box, M.dark, [Math.cos(a) * .44, -.02, Math.sin(a) * .44], [.1, .86, .1], [0, -a, 0]); mk(g, G.nozzle, M.dark, [Math.cos(a) * .26, -.44, Math.sin(a) * .26], [.32, .5, .32]); }
  mk(g, G.tor, M.chrome, [0, .48, 0], [.33, .33, .5], [PI / 2, 0, 0]); mk(g, G.disc, M.dark, [0, .485, 0], [.33, .33, .33], [-PI / 2, 0, 0]);
  o.nose = new THREE.Group(); g.add(o.nose); mk(o.nose, G.cone, M.red, [0, .6, 0], [.24, .5, .24]); mk(o.nose, G.cyl, M.dark, [0, .8, 0], [.07, .05, .07]);
  o.glow = mk(g, G.disc, M.aFlame, [0, -.52, 0], [.4, .4, .4], [PI / 2, 0, 0]); o.glow.visible = false;
  o.anim = (o, B, sim) => { o.nose.visible = loaded(B) > 0; const t = sim.time - (B.openT === undefined ? -99 : B.openT); o.glow.visible = t >= 0 && t < .5; };
};
Naval.models.deckt = (o, B, kit) => {
  const {mk, G, M, body, cylX, turret} = kit; o.tb = [];
  turret(o, B, (yaw, pitch) => {
    const bm = body(B, M.slate); mk(yaw, G.cyl, M.gun, [0, -.12, 0], [.36, .16, .36]); mk(yaw, G.box, bm, [-.08, .02, 0], [.5, .16, .84]); mk(yaw, G.box, M.dark, [-.42, .16, .42], [.22, .34, .16]);
    for (const [y, z] of [[.14, -.29], [.14, .29], [.42, 0]]) {
      cylX(pitch, bm, -.75, .78, .17, y, z); for (const x of [-.55, 0, .55]) cylX(pitch, M.gun, x - .03, x + .03, .185, y, z); cylX(pitch, M.dark, .78, .8, .15, y, z); cylX(pitch, M.steel, -.8, -.75, .13, y, z);
      o.tb.push(mk(pitch, G.sph, M.orange, [.77, y, z], [.13, .12, .12]));
    }
    mk(pitch, G.box, M.gun, [0, .2, 0], [.3, .3, .2]);
  });
  o.anim = (o, B) => { const n = loaded(B) || (B.cool > RELOAD.dtorp - 1 ? B.ammo : 0); o.tb.forEach((m, i) => { m.visible = i < n; }); };
};
const cellsIn = (ks, x0, dx, y0, dy) => ks.map(k => [x0 - (k % 3) * dx, y0 + (k > 2 ? dy : 0)]);
Naval.models.dcrack = (o, B, kit) => {
  const {mk, G, M, body} = kit, g = upright(o, B), bm = body(B, M.olive), dr = geos().drum;
  for (const z of [-.46, .46]) { mk(g, G.box, bm, [0, -.42, z], [1, .08, .08]); mk(g, G.box, bm, [-.02, -.06, z], [.96, .05, .06], [0, 0, -.05]); mk(g, G.box, bm, [-.04, .32, z], [.9, .05, .06], [0, 0, -.05]); for (const x of [-.44, 0, .42]) mk(g, G.box, M.gun, [x, -.04, z], [.06, .8, .05]); }
  for (const x of [-.44, .42]) mk(g, G.box, M.gun, [x, -.42, 0], [.06, .06, .9]); mk(g, G.box, M.steel, [-.47, .1, 0], [.03, .5, .8]);
  o.gate = new THREE.Group(); o.gate.position.set(.48, -.4, 0); g.add(o.gate); mk(o.gate, G.box, M.amber, [0, .12, 0], [.04, .24, .5]);
  o.drums = cellsIn([0, 1, 2, 3, 4, 5], .3, .31, -.23, .38).map(([x, y]) => { const m = mk(g, dr, vmat(), [x, y, 0], [.54, .54, .98]); m.userData.x = x; return m; });
  // the row rolls down to the gate as one goes over the stern
  o.anim = (o, B, sim) => { const n = Math.min(6, B.ammo | 0), k = open(sim, B, .35), t = clamp((sim.time - (B.openT === undefined ? -99 : B.openT)) / .6, 0, 1); o.gate.rotation.z = -k * 1.4; o.drums.forEach((m, i) => { m.visible = i < n; m.position.x = m.userData.x - (1 - t) * .31; m.rotation.z = (1 - t) * 2; }); };
};
Naval.models.dcgun = (o, B, kit) => {
  const {mk, G, M, body} = kit, g = upright(o, B), bm = body(B, M.olive); mk(g, G.box, M.dark, [0, -.46, 0], [.9, .08, .9]); mk(g, G.cyl, M.gun, [-.05, -.36, 0], [.3, .14, .3]);
  o.arm = new THREE.Group(); o.arm.position.set(-.05, -.3, 0); o.arm.rotation.z = -.72; g.add(o.arm);
  mk(o.arm, G.cyl, bm, [0, .22, 0], [.17, .5, .17]); mk(o.arm, G.cyl, M.gun, [0, .46, 0], [.2, .06, .2]); mk(o.arm, G.cyl, M.steel, [-.24, .12, 0], [.1, .36, .1]); mk(o.arm, G.sph, M.steel, [-.24, .3, 0], [.1, .1, .1]); mk(o.arm, G.cyl, M.copper, [-.12, .08, 0], [.03, .2, .03], [0, 0, PI / 2]);
  o.load = new THREE.Group(); o.arm.add(o.load); mk(o.load, G.cyl, M.steel, [0, .52, 0], [.07, .1, .07]); for (const z of [-.24, .24]) mk(o.load, G.tor, M.steel, [0, .74, z], [.22, .22, .3]); mk(o.load, geos().drum, vmat(), [0, .74, 0], [.76, .76, .95]);
  o.anim = (o, B) => { o.load.visible = loaded(B) > 0; const k = clamp((B.cool || 0) - (RELOAD.dcgun - .5), 0, .5); o.arm.position.y = -.3 - k * .2; };
};
Naval.models.hedgehog = (o, B, kit) => {
  const {mk, G, M, body} = kit, g = upright(o, B); mk(g, G.box, body(B, M.olive), [0, -.4, 0], [.96, .2, .96]); mk(g, G.box, M.dark, [0, -.29, 0], [.88, .04, .88]);
  for (const z of [-.44, .44]) mk(g, G.box, M.gun, [0, -.22, z], [.8, .16, .04]);
  const bg = geos().bomb, rows = []; for (let r = 0; r < 4; r++) { const P = []; for (let k = 0; k < 3; k++) P.push([bg, 0xffffff, M4(.34 - r * .23 + .1, .08 + .02 * r, (k - 1) * .29, 0, 0, -.5 + .06 * r, .92, .92, .92)]); rows.push(keepCol(P)); mk(g, G.box, M.steel, [.34 - r * .23, -.24, 0], [.05, .08, .8]); }
  o.rows = rows.map(x => mk(g, x, vmat())); o.anim = (o, B, sim) => { const t = sim.time - (B.openT === undefined ? -99 : B.openT), on = loaded(B) > 0; o.rows.forEach((m, i) => { m.visible = on || (t >= 0 && t < .08 + i * .15); }); };
};
// like fuse, but keeps the colours the pieces already have
function keepCol(list) { const pos = [], nor = [], col = []; for (const [g0, , m] of list) { const g = g0.clone().applyMatrix4(m); for (const [a, k] of [[pos, 'position'], [nor, 'normal'], [col, 'color']]) { const A = g.attributes[k].array; for (let i = 0; i < A.length; i++) a.push(A[i]); } g.dispose(); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g; }
Naval.models.asroc = (o, B, kit) => {
  const {mk, G, M, body, turret} = kit; o.lids = [];
  turret(o, B, (yaw, pitch) => {
    const bm = body(B, M.slate); mk(yaw, G.cyl, M.gun, [0, -.1, 0], [.34, .2, .34]); for (const z of [-.44, .44]) mk(yaw, G.box, M.gun, [-.05, .14, z], [.4, .5, .07]); mk(pitch, G.cyl8, M.dark, [0, .22, 0], [.07, .92, .07], [PI / 2, 0, 0]);
    for (const y of [.03, .41]) for (const z of [-.2, .2]) { mk(pitch, G.box, bm, [.05, y, z], [1.3, .35, .37]); mk(pitch, G.box, M.dark, [.68, y, z], [.04, .37, .39]); mk(pitch, G.box, M.dark, [-.6, y, z], [.04, .37, .39]); const h = new THREE.Group(); h.position.set(.71, y + .16, z); pitch.add(h); mk(h, G.box, M.orange, [0, -.16, 0], [.03, .3, .32]); mk(pitch, G.cone, M.white, [.69, y, z], [.12, .2, .12], [0, 0, -PI / 2]); o.lids.push(h); }
  });
  o.anim = (o, B, sim) => { const k = open(sim, B, 1.2), n = Math.floor((B.openT || 0) * 7) & 3; o.lids.forEach((h, i) => { h.rotation.z = i === n ? k * 2 : 0; }); };
};
Naval.models.seamine = (o, B, kit) => {
  const {mk, G, M, body} = kit, g = upright(o, B), bm = body(B, M.gun), mg = geos().mine; mk(g, G.box, bm, [0, -.44, 0], [.98, .1, .96]);
  for (const y of [-.36, .06]) for (const z of [-.16, .16]) mk(g, G.box, M.steel, [0, y, z], [1, .04, .05]); for (const z of [-.45, .45]) { for (const x of [-.44, .44]) mk(g, G.box, bm, [x, 0, z], [.07, .86, .07]); mk(g, G.box, bm, [0, .4, z], [.95, .06, .06]); mk(g, G.box, M.amber, [.46, -.1, z], [.03, .5, .03]); } for (const x of [-.44]) mk(g, G.box, bm, [x, .4, 0], [.06, .06, .9]);
  o.mines = cellsIn([0, 1, 2, 3, 4, 5], .3, .31, -.17, .41).map(([x, y], i) => { const m = mk(g, mg, vmat(), [x, y, 0], [.29, .29, .29], [0, i, 0]); m.userData.x = x; return m; });
  o.anim = (o, B, sim) => { const n = Math.min(6, B.ammo | 0), t = clamp((sim.time - (B.openT === undefined ? -99 : B.openT)) / .8, 0, 1); o.mines.forEach((m, i) => { m.visible = i < n; m.position.x = m.userData.x - (1 - t) * .31; }); };
};

// ---------- ready-made ships ----------
PRESETS.torpedoboat = {n: 'Torpedo boat', make() {
  const f = P();
  f.box('hull', -6, 5, 0, 0, -1, 1).box('hull', 6, 7, 0, 0, 0, 0).box('hull', -6, 4, 1, 1, -2, 2).box('hull', 5, 6, 1, 1, -1, 1)('hull', 7, 1, 0);
  f.box('keel', -5, 4, -1, -1, 0, 0);
  f('waterjet', -7, 0, -1, 0)('waterjet', -7, 0, 1, 0)('waterjet', -7, 0, 0, 0)('rudder', -7, -1, 0, 2)('hull', -6, -1, 0);
  f('helm', 1, 2, 0)('radar', 0, 2, 0)('deckt', 0, 2, -2, 0)('deckt', 0, 2, 2, 0)('noisemaker', -5, 2, 0)('autocannon', 4, 2, 0, 0)('torptube', 6, 1, -2, 0)('torptube', 6, 1, 2, 0)('hull', 5, 1, -2)('hull', 5, 1, 2);
  return f.cells();
}};
PRESETS.subhunter = {n: 'Submarine hunter', make() {
  const f = P();
  f.box('hull', -8, 7, 0, 0, -1, 1).box('hull', 8, 9, 0, 0, 0, 0).box('hull', -8, 7, 1, 1, -2, 2).box('hull', 8, 9, 1, 1, -1, 1)('hull', 10, 1, 0);
  f.box('keel', -4, 3, -1, -1, 0, 0);
  for (const k of [-2, 2]) f.box('hull', -8, -5, 0, 0, k, k)('bigscrew', -9, 0, k, 0);   // fast enough to run a submarine down
  f('rudder', -9, 0, 0, 2);
  f('helm', 2, 2, 0)('radar', 1, 3, 0)('hull', 1, 2, 0)('sonar', 5, -1, 0)('hedgehog', 6, 2, 0, 0)('asroc', 4, 2, 0, 0);
  f('dcrack', -8, 2, -1, 2)('dcrack', -8, 2, 1, 2)('dcgun', -4, 2, -2, 5)('dcgun', -4, 2, 2, 4)('deckt', -2, 2, 0, 0)('noisemaker', -6, 2, 0);
  return f.cells();
}};
