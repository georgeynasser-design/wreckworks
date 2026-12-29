// Upgrades: physics modes, part 4: strength, fatigue, heat, blasts and the crew (Ultra realistic); tough bodies that mend, big
// knock-back, big explosions and slow-motion crashes (Arcade). See game/up/PHYSICS.md.
//
// Strength is changed by scaling lbf (break) and lyf (yield) of single beams and welds. M[l] is the factor already in a beam, so
// a new factor is applied as new / old and whatever else set the beam's strength (block settings, wing joints) is kept.
const app = window.__ww.app, BROKEN = 1, WELD = 2, RIGID = 4, ALIVE = 1, STATIC = 2;
const fMat = PHYS.feature('real', 'materials', 'Materials', 'Steel and aluminium bend and soak up a crash, glass and stone shatter, carbon snaps; steel is stronger in a fast hit');
const fFat = PHYS.feature('real', 'fatigue', 'Metal fatigue', 'Working a part close to its limit again and again cracks it');
const fHeat = PHYS.feature('real', 'heat', 'Heat', 'Fire, exhaust, scraping and very fast flight heat parts; hot metal is weak');
const fBlast = PHYS.feature('real', 'blast', 'Real blasts', 'Blasts reflect off the ground, parts in front shield those behind, and fragments fly');
const fCrew = PHYS.feature('real', 'crew', 'Crew injuries', 'How hard the crash was on the people inside (only a readout)');
const fTough = PHYS.feature('arcade', 'tough', 'Tough vehicle', 'Your vehicle dents and bounces before it breaks');
const fMend = PHYS.feature('arcade', 'mend', 'Self-repair', 'Dents pop out after a few seconds without a hit (lost blocks stay lost)');
const fKnock = PHYS.feature('arcade', 'knock', 'Big knock-back', 'Vehicles are thrown apart when they hit each other');
const fBoom = PHYS.feature('arcade', 'boom', 'Big explosions', 'Bigger blasts that throw things further, with no extra damage');
const fSlow = PHYS.feature('arcade', 'slow', 'Slow-motion crashes', 'A moment of slow motion on a huge crash, when you play alone');

const clamp = (x, a, b) => x < a ? a : x > b ? b : x, inv = (s, n) => s.inv && s.invN(n);
// pe: how far it stretches before it fails, bf: break load, yf: yield (all times Standard); wf: welds; fat: how fast it tires; rate: how much
// stronger in a fast hit; crack: a block with this many broken beams falls apart (0: as usual); c: heat capacity J/kgK, k: conduction
const STEEL = {wf: 1.2, pe: 1.5, bf: 1.08, yf: 1, fat: 1, rate: .35, crack: 0, c: 500, k: .1, hot: [400, 1, 500, .78, 600, .47, 700, .23, 800, .11]};
const ALU = {wf: 1.2, pe: 1.4, bf: 1.05, yf: 1, fat: 1.6, rate: .08, crack: 0, c: 900, k: .3, hot: [180, 1, 250, .75, 350, .35, 500, .1]};
const stone = (o) => Object.assign({wf: .9, pe: .6, bf: 1, yf: 1.08, fat: 4, rate: .1, crack: 4, c: 850, k: .02, hot: [400, 1, 800, .4]}, o);
const poly = (o) => Object.assign({wf: 1, pe: 1, bf: 1, yf: 1, fat: .8, rate: .1, crack: 0, c: 1500, k: .01, hot: [90, 1, 200, .15]}, o);
const MT = {
  steel: STEEL, hull: STEEL, hhull: STEEL, armor: STEEL, alu: ALU,
  titan: Object.assign({}, STEEL, {pe: 1.3, rate: .15, c: 520, k: .05, hot: [350, 1, 600, .5, 900, .12]}), lead: Object.assign({}, ALU, {c: 130, fat: 1, hot: [150, 1, 320, .1]}),
  glass: stone({crack: 3, hot: [450, 1, 650, .4]}), ceramic: stone({crack: 3, hot: [1200, 1, 1700, .5]}), bglass: stone({crack: 5, hot: [450, 1, 650, .4]}), concrete: stone({}), brick: stone({}), ice: stone({crack: 3, c: 2000, hot: [30, 1, 80, .2]}),
  carbon: poly({pe: .4, bf: 1.1, yf: 1.1, fat: 2, crack: 6, c: 800, k: .03, hot: [180, 1, 350, .4, 700, .25]}),
  wood: poly({fat: 1.5, crack: 7, hot: [180, 1, 400, .35]}), plastic: poly({}), rubber: poly({fat: .2, hot: [120, 1, 300, .3]}), foam: poly({}), kevlar: poly({hot: [200, 1, 480, .2]}), tnt: poly({hot: [500, 1, 900, .5]}), anchor: stone({fat: 0, crack: 0}),
};
MT.phull = MT.titan; MT.teak = MT.wood; MT.stealth = MT.kevlar;
const ENG = Object.assign({}, STEEL, {hot: [1100, 1, 1500, .4]}), matOf = B => B.eng ? ENG : MT[B.mat] || ALU;
function hotK(L, T) {   // strength left at T degrees
  if (T <= L[0]) return 1; const n = L.length;
  for (let i = 2; i < n; i += 2) if (T < L[i]) return L[i - 1] + (L[i + 1] - L[i - 1]) * (T - L[i - 2]) / (L[i] - L[i - 2]);
  return L[n - 1];
}
const FL = {wood: 320, teak: 320, plastic: 320, foam: 320, rubber: 320, tnt: 320, carbon: 600};   // catches fire when this hot. Wings and flaps are carbon: a tail a few metres behind a jet gets hot, but doesn't burn

// ---------- one world's numbers ----------
const grow = (a, n, v) => { const b = new Float32Array(n); if (v) b.fill(v); if (a) b.set(a); return b; };
function st(s) {
  const P = PHYS.st(s), C = P.crash || (P.crash = {nL: 0, nB: 0, capL: 0, capB: 0, tick: 0, at: 0, worst: 0, w1: 0, hotB: -1, hotT: 0, anyHot: false, crew: {v: null, a: [0, 0, 0], g: 0, peak: 0, lvl: 0, t: -9}, hitT: -9, dmg: 0, dents: -1, pend: [], kt: new Map(), kb: new Map()});
  if (C.capL < s.capL) { C.capL = s.capL; C.F = grow(C.F, s.capL); C.R = grow(C.R, s.capL); C.M = grow(C.M, s.capL, 1); C.E = grow(C.E, s.capL, 1); }
  if (C.capB < s.capB) { C.capB = s.capB; C.U = grow(C.U, s.capB); C.H = grow(C.H, s.capB, 1); C.Q = grow(C.Q, s.capB); C.K = grow(C.K, s.capB, 1); }
  return C;
}
function setM(s, C, l, m) { const o = C.M[l]; if (Math.abs(m - o) < .003) return; const k = m / o; s.lbf[l] *= k; s.lyf[l] *= k; C.M[l] = m; }
// a beam has its block's strength; a weld is as strong as the weaker (hotter) of the two it joins
function relink(s, C, b) {
  const B = s.blocks[b], K = C.K, F = C.F, lf = s.lf, la = s.la, lb = s.lb, nb = s.nb, k = K[b];
  for (const l of B.links) if (!(lf[l] & BROKEN)) setM(s, C, l, k * (1 - .45 * F[l]));
  for (const l of B.welds) if (!(lf[l] & BROKEN)) { const p = nb[la[l]], q = nb[lb[l]], o = p === b ? q : p; setM(s, C, l, Math.min(k, o >= 0 ? K[o] : k) * (1 - .45 * F[l])); }
  const G = B.wg; if (G && G.ok) { const i = G.blocks.indexOf(b), W = G.phK || (G.phK = new Float32Array(G.blocks.length).fill(1)); if (i >= 0 && Math.abs(W[i] - k) > .003) { G.S[i] *= k / W[i]; W[i] = k; } }
}
const vehicle = (s, sid) => { const S = s.structs[sid]; if (!S || !S.blocks.length) return false; if (sid === s.player || S.foe || S.peer) return true; if (S.phV === undefined) S.phV = S.blocks.some(b => { const t = s.blocks[b].bt; return t.eng || t.wheel || t.ice || t.seat || s.blocks[b].ghost; }) || s.wheels.some(w => w.sid === sid); return S.phV; };
function bodyV(s, sid) {   // mass, velocity and centre of a structure
  let M = 0, x = 0, y = 0, z = 0, cx = 0, cy = 0, cz = 0, fix = false;
  for (const b of s.structs[sid].blocks) { const B = s.blocks[b]; if (B.dead) continue; for (let q = 0; q < 8; q++) { const i = B.n[q], m = s.nm[i]; if (s.nf[i] & STATIC) { fix = true; continue; } M += m; x += s.vx[i] * m; y += s.vy[i] * m; z += s.vz[i] * m; cx += s.px[i] * m; cy += s.py[i] * m; cz += s.pz[i] * m; } }
  return M > 0 ? {M, fix, v: [x / M, y / M, z / M], c: [cx / M, cy / M, cz / M]} : null;
}
function shove(s, sid, x, y, z) {   // the whole structure at once, so it bends nothing
  const ns = s.ns, nf = s.nf; if (!isFinite(x + y + z)) return; s.wake(sid);
  for (let i = 0, n = s.nN; i < n; i++) if (ns[i] === sid && (nf[i] & ALIVE) && !(nf[i] & STATIC)) { s.vx[i] += x; s.vy[i] += y; s.vz[i] += z; }
}

// ======================= Ultra realistic =======================
// how each block's material fails, set once for every block as it appears (ships and props too)
function materials(s, C) {
  const on = fMat.on; if (C.matOn !== on) { C.nB = 0; C.matOn = on; }
  if (!C.base) C.base = [];
  for (; C.nB < s.blocks.length; C.nB++) {
    const b = C.nB, B = s.blocks[b]; if (B.ghost || B.dead) continue; const m = matOf(B), o = C.base[b] || (C.base[b] = {lim: B.limit, pe: 1, bf: 1, yf: 1}), pe = on ? m.pe : 1, bf = on ? m.bf : 1, yf = on ? m.yf : 1;
    if (pe !== o.pe || bf !== o.bf || yf !== o.yf) { for (const l of B.links) { s.lpe[l] *= pe / o.pe; if (s.lbf[l] < 1e11) { s.lbf[l] *= bf / o.bf; s.lyf[l] = Math.min(s.lyf[l] * yf / o.yf, Math.max(s.lyf[l], s.lbf[l])); } } o.pe = pe; o.bf = bf; o.yf = yf; }
    // welds: only once both blocks are here
    for (const l of B.welds) { const p = s.nb[s.la[l]], q = s.nb[s.lb[l]], i = p === b ? q : p; if (i < 0 || i > b || s.lbf[l] > 1e11) continue; const w = on ? Math.min(m.wf, matOf(s.blocks[i]).wf) : 1; s.lbf[l] *= w / C.E[l]; C.E[l] = w; }
    B.limit = on && m.crack && B.bt.cat !== 5 ? Math.min(o.lim, m.crack) : o.lim;
  }
}
// strain rate: how fast a block is being squashed (its four long diagonals), 1/s. Steel gets up to a third stronger.
function rates(s, C) {
  const vx = s.vx, vy = s.vy, vz = s.vz, px = s.px, py = s.py, pz = s.pz, Q = C.Q, K = C.K, H = C.H, on = fMat.on;
  for (const b of s.actB) {
    const B = s.blocks[b]; if (B.dead || B.ghost) continue; const n = B.n; let r = 0;
    if (on) for (let q = 0; q < 4; q++) { const i = n[q], j = n[7 - q], dx = px[j] - px[i], dy = py[j] - py[i], dz = pz[j] - pz[i], v = Math.abs((vx[j] - vx[i]) * dx + (vy[j] - vy[i]) * dy + (vz[j] - vz[i]) * dz) / (dx * dx + dy * dy + dz * dz + .1); if (v > r) r = v; }
    const q = r > 1 && r < 1e4 ? Math.min(1, Math.log10(r) / 1.5) : 0; Q[b] = q > Q[b] ? q : Q[b] * .7; if (Q[b] < .02) Q[b] = 0;
    const k = H[b] * (1 + (Q[b] ? matOf(B).rate * Q[b] : 0)); if (Math.abs(k - K[b]) > .01 || (K[b] !== k && !Q[b])) { K[b] = k; relink(s, C, b); }
  }
}
// fatigue: damage builds with every swing of load above 65% of what the part can take, much faster near the limit. A steady load
// does nothing, and one that never gets there never fails. Large builds are gone through over several frames.
const F0 = .65;
function fatigue(s, C) {
  const L = s.actL, N = s.nActL, lf = s.lf, ls = s.ls, F = C.F, R = C.R, str = s.str * s.strK, blocks = s.blocks, nb = s.nb, la = s.la, per = Math.max(1200, Math.ceil(N / 8));
  let i = C.at; if (i >= N) i = 0; const end = Math.min(N, i + per);
  for (; i < end; i++) {
    const l = L[i], f = lf[l]; if (f & BROKEN) continue;
    let T = ls[l], cap; if (T < 0) T = -T * (f & WELD ? 1 : 1 / s.lcf[l]);
    cap = (f & (WELD | RIGID) ? s.lbf[l] : s.lyf[l]) * str; const r = T > cap ? 1 : T / cap, d = r - R[l]; R[l] = r;
    if (F[l] > C.w1 && s.ns[la[l]] === s.player) C.w1 = F[l];
    if (r < F0 || (d < .02 && d > -.02)) continue;
    const b = nb[la[l]], o = nb[s.lb[l]]; if (b < 0 || o < 0 || inv(s, la[l])) continue; const B = blocks[b]; if (B.unbreakable || B.ghost) continue;
    const x = (r - F0) / (1 - F0), D = F[l] + .12 * Math.min(Math.abs(d), 1 - F0) * x * x * Math.max(matOf(B).fat, matOf(blocks[o]).fat);
    if (D >= 1) { F[l] = 0; s.breakLink(l); C.cracks = (C.cracks || 0) + 1; continue; }
    F[l] = D; if (D > .04) setM(s, C, l, Math.min(C.K[b], C.K[o]) * (1 - .45 * D));
  }
  C.at = end >= N ? 0 : end; if (!C.at) { C.worst = C.w1; C.w1 = 0; }
}

// ---------- heat, 15 times a second. U[b] is degrees above a 20 degree day ----------
const V3 = [0, 0, 0], AXN = [0, 0, 1, 1, 2, 2];
function plumes(s, C, dt) {
  const bc = s.bc, U = C.U, P = s.player; let done = false;
  for (const e of s.engines) {
    if (e.ghost || !(e.level > .1) || !(e.thrust > 400) || (e.type !== 'rocket' && e.type !== 'jet' && e.type !== 'tjet')) continue;
    const E = s.blocks[e.b]; if (E.dead || !s.awakeS[E.sid]) continue;
    if (!done) { done = true; for (const b of s.actB) if (!s.blocks[b].dead) s.basis(b); }
    const D = window.__ww.phDirs[e.rot % 6]; s.localDir(e.b, D[0], D[1], D[2], V3); const dx = V3[0], dy = V3[1], dz = V3[2], o = e.b * 3, x0 = bc[o], y0 = bc[o + 1], z0 = bc[o + 2];
    const rk = e.type === 'rocket', len = Math.min(rk ? 12 : 8, (rk ? 2.5 : 2) + Math.sqrt(e.thrust / 12000) * (rk ? 3.5 : 2.5)), Tg = rk ? 2100 : 800; let near = 1e9;
    for (let pass = 0; pass < 2; pass++) for (const b of s.actB) {   // what it meets first shelters what is behind
      const B = s.blocks[b], k = b * 3, ax = bc[k] - x0, ay = bc[k + 1] - y0, az = bc[k + 2] - z0, x = -(ax * dx + ay * dy + az * dz); if (!(x > .6 && x < len) || B.dead || B.ghost) continue;
      const R = .6 + .15 * x, r2 = ax * ax + ay * ay + az * az - x * x; if (r2 > R * R) continue;
      if (!pass) { if (r2 < .5 && x < near) near = x; continue; }
      if (x > near + .6 || (B.sid === P && s.shieldT > 0) || inv(s, B.n[0])) continue;
      const f = (1 - x / len * .8) * (1 - Math.sqrt(Math.max(0, r2)) / (R + .6)); if (Tg * f > U[b]) U[b] += (Tg * f - U[b]) * (1 - Math.exp(-dt * f / (3.5 * cap(s, b, B))));
    }
  }
}
const cap = (s, b, B) => clamp(B.eng || B.tank ? 1.5 : s.nm[B.n[0]] * 8 * matOf(B).c / 4e4, .15, 6);
function heat(s, C, dt) {
  const U = C.U, H = C.H, blocks = s.blocks, px = s.px, py = s.py, pz = s.pz, P = s.player; let hot = -1, hT = 0, any = false;
  if (s.engines.length) plumes(s, C, dt);
  const M = s.mass || 1, sp = s.vel ? Math.hypot(s.vel[0], s.vel[1], s.vel[2]) : 0;
  if (!C.low) C.low = []; C.low.length = 0;
  for (const b of s.actB) {
    const B = blocks[b]; if (B.dead || B.ghost) continue; let u = U[b]; const n = B.n, i = n[0], cp = cap(s, b, B), y = py[i];
    const vx = s.vx[i], vy = s.vy[i], vz = s.vz[i], V = Math.sqrt(vx * vx + vy * vy + vz * vz), safe = B.sid === P && s.shieldT > 0;
    if (B.burn > 0 && !safe) u += (830 - u) * (1 - Math.exp(-dt / (28 * cp)));
    const rho = s.rho > 0 ? s.rho * Math.exp(-Math.max(0, y) / 8500) : 0;
    if (V > 180 && rho > 0 && B.exp && !safe && !inv(s, i)) {   // the air stopped by a leading face
      const T = V * V * .00045 - Math.min(70, y * .0065); let lead = 0; s.basis(b);
      for (let f = 0; f < 6; f++) if (B.exp & 1 << f) { const a = b * 9 + AXN[f] * 3, c = (f & 1 ? -1 : 1) * (s.bax[a] * vx + s.bax[a + 1] * vy + s.bax[a + 2] * vz) / V; if (c > lead) lead = c; }
      if (T > u) u += (T - u) * (1 - Math.exp(-dt * rho * V * (.2 + .8 * lead) / (22000 * cp)));
    }
    if (V > 7 && V < 400 && s.ground && s.g > 0 && B.sid === P && !B.wheelLinks) {   // scraping along
      let lo = i; for (let q = 1; q < 8; q++) if (py[n[q]] < py[lo]) lo = n[q];
      if (py[lo] - s.hFast(px[lo], pz[lo]) < .06 && !(py[lo] < s.water)) C.low.push(b);
    }
    if (u > .5) {
      const k = u + 293; u -= dt * (1.36e-11 * (k * k * k * k - 7.37e9) + u * (V > 180 ? 0 : .012 * (1 + Math.min(V, 60) / 20)) * rho / 1.225) / cp;
      if (y + .5 < s.water) { if (u > 150 && Math.random() < .3) s.puff(px[i], py[i] + .5, pz[i], 'gas', 0, 2, 0, .6, .7); u *= Math.exp(-dt / 1.2); }
      if (u < 0) u = 0; if (u > 40) any = true;
    }
    U[b] = u;
  }
  const L = C.low; if (L.length && sp > 7) { let W = 0; for (const w of s.wheels) if (w.sid === P && s.nf[w.hubA] & ALIVE) W++;   // wheels carry most of the weight
    const add = Math.min(60, .4 * M * 9.81 * sp * 12 / (L.length + 6 * W) / 1e4) * dt; for (const b of L) if (!inv(s, blocks[b].n[0])) { const B = blocks[b]; U[b] += add / cap(s, b, B); any = true; if (sp > 12 && MT[B.mat] && MT[B.mat].c === 500 && Math.random() < .25) s.spark(px[B.n[0]], py[B.n[0]], pz[B.n[0]], 2); } }
  if (any || C.anyHot) for (const b of s.actB) {
    const B = blocks[b]; if (B.dead || B.ghost) continue; const u = U[b];
    if (u > 40) {   // into the neighbours, through the welds (four to a face)
      const mk = matOf(B).k, ca = cap(s, b, B);
      for (const l of B.welds) { if (s.lf[l] & BROKEN) continue; const p = s.nb[s.la[l]], o = p === b ? s.nb[s.lb[l]] : p; if (o < 0 || !(U[o] < U[b])) continue; const O = blocks[o]; if (O.dead || O.ghost) continue; const d = (U[b] - U[o]) * Math.min(.08, Math.min(mk, matOf(O).k) * dt * .25); U[b] -= d; U[o] += d * ca / cap(s, o, O); }
      if (B.sid === P && u > hT) { hT = u; hot = b; }
      if (u > 500 && Math.random() < Math.min(.5, (u - 500) / 900)) { const i = B.n[Math.random() * 8 | 0]; s.puff(px[i], py[i], pz[i], 'flame', s.vx[i], s.vy[i], s.vz[i], .25 + u / 3000, .2); }
      if (u > FL[B.mat] && !(B.burn > 0) && !inv(s, B.n[0]) && Math.random() < dt) s.ignite(b, 2);
      if (u > 280 && B.boom && !B.fuse && !B.bt.nuke && !inv(s, B.n[0])) B.fuse = .5;
    }
    H[b] = u > 10 ? hotK(matOf(B).hot, u + 20) : 1;   // rates() puts it into the beams
  }
  C.anyHot = any; C.hotB = hot; C.hotT = hT;
}
// ---------- blasts ----------
const near = (s, x, y, z, R) => { const L = []; for (let b = 0; b < s.blocks.length; b++) { const B = s.blocks[b]; if (B.dead || B.ghost || B.invisible) continue; const i = B.n[0], j = B.n[7], X = (s.px[i] + s.px[j]) / 2 - x, Y = (s.py[i] + s.py[j]) / 2 - y, Z = (s.pz[i] + s.pz[j]) / 2 - z, d = Math.sqrt(X * X + Y * Y + Z * Z); if (d < R) L.push({b, X, Y, Z, d}); } return L.sort((p, q) => p.d - q.d); };
function realBlast(s, boom, x, y, z, R, S, src) {
  const C = st(s); let L = near(s, x, y, z, Math.min(R, 14) * 1.05); if (L.length > 160) L = L.slice(0, 160);
  const n = L.length, sv = [], sl = [], open = [];
  for (let i = 0; i < n; i++) {   // how many blocks stand between it and the blast
    const A = L[i]; let k = 0; if (A.d > 1.2) for (let j = 0; j < i && k < 3; j++) { const O = L[j]; if (O.d < .5 || O.d > A.d - .7) continue; const t = (O.X * A.X + O.Y * A.Y + O.Z * A.Z) / (A.d * A.d); if (t <= 0 || t >= 1) continue; const p = O.X - A.X * t, q = O.Y - A.Y * t, r = O.Z - A.Z * t; if (p * p + q * q + r * r < .3) k++; }
    A.f = k ? k === 1 ? .7 : k === 2 ? .5 : .38 : 1; if (!k) { open.push(A); continue; }
    const B = s.blocks[A.b]; for (const i of B.n) sv.push(i, s.vx[i], s.vy[i], s.vz[i], A.f);
    for (const l of B.links) if (!(s.lf[l] & BROKEN) && s.lbf[l] < 1e11 && Math.random() > A.f) { sl.push(l, s.lbf[l]); s.lbf[l] = 2e11; }
  }
  try { boom.call(s, x, y, z, R, S, src); } finally { for (let i = sl.length - 2; i >= 0; i -= 2) s.lbf[sl[i]] = sl[i + 1]; }
  for (let i = 0; i < sv.length; i += 5) { const n = sv[i], f = sv[i + 4]; s.vx[n] = sv[i + 1] + (s.vx[n] - sv[i + 1]) * f; s.vy[n] = sv[i + 2] + (s.vy[n] - sv[i + 2]) * f; s.vz[n] = sv[i + 3] + (s.vz[n] - sv[i + 3]) * f; }
  if (fHeat.on) for (const A of open) { const f = 1 - A.d / R; if (f > .3 && !inv(s, s.blocks[A.b].n[0]) && !(s.blocks[A.b].sid === s.player && s.shieldT > 0)) C.U[A.b] += 160 * f * f / cap(s, A.b, s.blocks[A.b]); }
  // fragments: a few reach past the blast and hit whatever is in the open there
  if (S > 15 && R > 3 && s.time - (C.fragT || -9) > .1) {
    C.fragT = s.time; const F = near(s, x, y, z, Math.min(30, R * 2.2)).filter(A => A.d > R * .7); let k = Math.min(4, F.length);
    while (k-- > 0) { const A = F[Math.random() * F.length | 0], B = s.blocks[A.b]; if (inv(s, B.n[0]) || (B.sid === s.player && s.shieldT > 0) || Math.random() > R / A.d) continue; s.hurt(A.b, .8, src); s.spark(x + A.X, y + A.Y, z + A.Z, 4); }
  }
}
PHYS.on('real', 'blast', (s, q) => {   // near the ground the reflected wave joins the first one
  if (!fBlast.on || !s.ground || !(q.R > 0)) return; const up = q.y - Math.max(s.hFast(q.x, q.z), s.water > -1e8 ? s.water : -1e9);
  q.S *= up < 0 ? 1 : 1.18 - .24 * clamp(up / (q.R * .8), 0, 1);
});
// ---------- the crew: the push on the cockpit, averaged over a twentieth of a second as crash tests do ----------
const HURT = ['Unhurt', 'Minor injuries', 'Serious injuries', 'Fatal injuries'];
function crew(s, C, dt) {
  const W = C.crew; if (W.p0 !== s.player) { W.p0 = s.player; W.b = -1; W.v = null; }
  if (!(W.b >= 0) && s.ref >= 0) { W.b = s.ref; W.v = null; } const b = W.b;   // the same seat all along, even if it comes off
  if (!(b >= 0) || !s.blocks[b] || !(dt > 0)) return; if (s.blocks[b].dead) { if (W.lvl < 3 && !inv(s, s.blocks[b].n[0])) { W.lvl = 3; W.t = s.time; } return; }
  const n = s.blocks[b].n; let x = 0, y = 0, z = 0, a = 0, c = 0, e = 0; for (let q = 0; q < 8; q++) { const i = n[q]; x += s.vx[i] / 8; y += s.vy[i] / 8; z += s.vz[i] / 8; a += s.px[i] / 8; c += s.py[i] / 8; e += s.pz[i] / 8; }
  if (W.v) {
    const p = W.p, jump = Math.hypot(a - p[0] - x * dt, c - p[1] - y * dt, e - p[2] - z * dt);
    if (jump < 1.2 + Math.hypot(W.v[0], W.v[1], W.v[2]) * .02) {   // not when the vehicle was picked up and put down
      const k = Math.min(1, dt / .05); W.a[0] += ((x - W.v[0]) / dt - W.a[0]) * k; W.a[1] += ((y - W.v[1]) / dt + s.g - W.a[1]) * k; W.a[2] += ((z - W.v[2]) / dt - W.a[2]) * k;
      W.g = Math.hypot(W.a[0], W.a[1], W.a[2]) / 9.81;
      const f = Math.exp(-dt / .15), D = W.d || (W.d = [0, 0, 0]); D[0] = D[0] * f + x - W.v[0]; D[1] = D[1] * f + y - W.v[1] + s.g * dt; D[2] = D[2] * f + z - W.v[2]; const dv = Math.hypot(D[0], D[1], D[2]);   // and how much speed was lost at once if (!(W.g < 1e5)) { W.a = [0, 0, 0]; W.g = 0; }
      if (s.time > .3 && !inv(s, n[0]) && !(s.shieldT > 0)) { if (W.g > W.peak) W.peak = W.g; const l1 = W.g > 60 ? 3 : W.g > 30 ? 2 : W.g > 14 ? 1 : 0, l2 = W.g < 12 ? 0 : dv > 21 ? 3 : dv > 12 ? 2 : dv > 7 ? 1 : 0; const l = Math.max(l1, l2); if (l > W.lvl) { W.lvl = l; W.t = s.time; } }
    } else W.a = [0, 0, 0];
  }
  W.v = [x, y, z]; W.p = [a, c, e];
}
function own(s, fn) { const boom = s.explode; s.explode = function (x, y, z, R, S, src) { return fn(this, boom, x, y, z, R, S, src); }; }   // this world only
if (!window.__ww.phDirs) window.__ww.phDirs = [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
PHYS.on('real', 'world', s => { const C = st(s); materials(s, C); own(s, (s, boom, x, y, z, R, S, src) => fBlast.on && R > 1 ? realBlast(s, boom, x, y, z, R, S, src) : boom.call(s, x, y, z, R, S, src)); });
PHYS.on('real', 'after', (s, dt) => {
  const C = st(s); C.tick++; if (C.nB !== s.blocks.length || C.matOn !== fMat.on) materials(s, C);
  if (fHeat.on) { C.ht = (C.ht || 0) + dt; if (C.tick % 4 === 0) { heat(s, C, Math.min(.2, C.ht)); C.ht = 0; } } else if (C.anyHot) { C.U.fill(0); C.H.fill(1); C.anyHot = false; C.hotT = 0; }
  rates(s, C); if (fFat.on) fatigue(s, C); else C.worst = 0; if (fCrew.on) crew(s, C, dt);
});
PHYS.hud('real', 'heat', s => { const C = s.phs && s.phs.crash; if (!C || !fHeat.on || !(C.hotT > 60) || !s.blocks[C.hotB]) return null; const w = hotK(matOf(s.blocks[C.hotB]).hot, C.hotT + 20); return {label: 'Hottest: ' + s.blocks[C.hotB].bt.n, value: Math.round(C.hotT + 20) + ' °C', bar: 1 - w, warn: w < .8}; });
PHYS.hud('real', 'fatigue', s => { const C = s.phs && s.phs.crash; return C && fFat.on && C.worst > .05 ? {label: 'Metal fatigue', value: Math.round(C.worst * 100) + '%', bar: C.worst, warn: C.worst > .6} : null; });
PHYS.hud('real', 'crew', s => { const C = s.phs && s.phs.crash, W = C && C.crew; return W && fCrew.on && (W.lvl || W.peak > 8) ? {label: 'Crew: ' + HURT[W.lvl], value: s.blocks[W.b] && s.blocks[W.b].dead ? 'seat crushed' : Math.round(W.peak) + ' g', warn: W.lvl > 1} : null; });

// ======================= Arcade =======================
const TOUGH = 2.2, STRETCH = 3;
function tough(s, C) {   // your vehicle only, and only while you are the one driving it; a piece that comes off is ordinary again
  const S = s.structs[s.player], on = fTough.on && S && !S.foe; if (C.own !== s.player || C.tOn !== on || C.nS !== (S ? S.blocks.length : 0)) { C.own = s.player; C.tOn = on; C.nS = S ? S.blocks.length : 0; const now = new Set(on ? S.blocks : []); for (const b of C.had || []) if (!now.has(b)) harden(s, C, b, 1); for (const b of now) harden(s, C, b, TOUGH); C.had = now; }
}
function harden(s, C, b, k) {
  const B = s.blocks[b]; if (B.ghost || B.dead) return; if (!C.base) C.base = []; const o = C.base[b] || (C.base[b] = {lim: B.limit}), e = k > 1 ? STRETCH : 1;
  C.K[b] = k; B.limit = k > 1 ? Math.round(o.lim * 1.25) : o.lim;
  for (const l of B.links) { if (s.lbf[l] < 1e11) setM(s, C, l, k); s.lpe[l] *= e / C.E[l]; C.E[l] = e; }
  for (const l of B.welds) if (s.lbf[l] < 1e11) setM(s, C, l, k);
  const G = B.wg; if (G && G.ok) relink(s, C, b);
}
// dents: how bent it is, and easing the beams back to the length they were built
function mend(s, C, dt) {
  const L = PHYS.mine(s), l0 = s.l0, l00 = s.l00, lps = s.lps, lf = s.lf, on = fMend.on && s.time - C.hitT > 3; let D = 0, br = 0;
  const k = on ? 1 - Math.exp(-dt * .45) : 0;
  for (const b of L) {
    const B = s.blocks[b]; if (B.dead || B.ghost) continue; br += B.broken; if (B.act) continue;
    for (const l of B.links) { if (lf[l] & (BROKEN | RIGID)) continue; const p = lps[l]; if (p <= 0) continue; D += p; if (on) { l0[l] += (l00[l] - l0[l]) * k; lps[l] = p < 2e-3 ? 0 : p * (1 - k); } }
    if (on && B.dmgAcc > 0) B.dmgAcc *= 1 - k;
  }
  if (C.dents >= 0 && (D > C.dents + .02 || br > C.br)) C.hitT = s.time;
  C.dents = D; C.br = br; C.dmg = L.length ? D / L.length : 0;
}
// vehicles that hit each other: a moment later, when the metal has given, both are thrown back (momentum is kept) and up a little
function knock(s, C) {
  const P = s.player, S = s.structs[P]; if (!S) return;
  for (let i = C.pend.length - 1; i >= 0; i--) {
    const K = C.pend[i]; if (s.time < K.t) continue; C.pend.splice(i, 1);
    const o = K.o, live = s.structs[o] && s.structs[o].blocks.some(b => !s.blocks[b].dead); if (K.p !== P || !live) continue;
    const m = K.mu * .8 * K.v, up = .2 * K.v, a = Math.min(11, m / K.A), b = Math.min(11, m / K.B);
    shove(s, P, -K.n[0] * a, Math.min(2.5, up * K.mu / K.A * 2), -K.n[2] * a); if (!K.gh) shove(s, o, K.n[0] * b, Math.min(3.5, up * K.mu / K.B * 2), K.n[2] * b);
    s.shake = Math.min(1.5, s.shake + K.v * .05);
  }
  const pn = s.pn, pb = s.pb, ns = s.ns, B = s.blocks;
  for (let p = 0; p < s.pairN; p++) {
    const a = ns[pn[p]], b = B[pb[p]].sid; if (a === b || (a !== P && b !== P)) continue; const o = a === P ? b : a; if ((C.kt.get(o) || -9) > s.time - .8 || !vehicle(s, o)) continue;
    const X = bodyV(s, P), Y = bodyV(s, o); if (!X || !Y || Y.fix || X.fix) { C.kt.set(o, s.time); continue; }
    const n = [Y.c[0] - X.c[0], 0, Y.c[2] - X.c[2]], d = Math.hypot(n[0], n[2]); if (d < .3) continue; n[0] /= d; n[2] /= d;
    const v = (X.v[0] - Y.v[0]) * n[0] + (X.v[2] - Y.v[2]) * n[2]; if (!(v > 4)) continue;
    C.kt.set(o, s.time); C.pend.push({t: s.time + .1, p: P, o, n, v: Math.min(v, 40), A: X.M, B: Y.M, mu: X.M * Y.M / (X.M + Y.M), gh: B[s.structs[o].blocks[0]].ghost});
  }
}
function bigBoom(s, boom, x, y, z, R, S, src) {
  const C = st(s); boom.call(s, x, y, z, R, S, src); if (!(R > 1.5)) return;
  const R2 = Math.min(R * 2.2, 40);
  for (let sid = 1; sid < s.structs.length; sid++) {
    const T = s.structs[sid]; if (!T.blocks.length || (sid === s.player && s.shieldT > 0)) continue; const f = T.blocks.find(b => !s.blocks[b].dead); if (f === undefined || s.blocks[f].ghost) continue;
    const i = s.blocks[f].n[0]; if (Math.hypot(s.px[i] - x, s.py[i] - y, s.pz[i] - z) > R2 + 25 || (!s.awakeS[sid] && R < 5)) continue;
    const Q = bodyV(s, sid); if (!Q || Q.fix) continue; const X = Q.c[0] - x, Y = Q.c[1] - y, Z = Q.c[2] - z, d = Math.hypot(X, Y, Z); if (d > R2) continue;
    let v = Math.min(9, S * .22) * (1 - d / R2) * clamp(Math.sqrt(900 / Q.M), .05, 1.3); const O = C.kb.get(sid), was = O && s.time - O.t < 1 ? O.v : 0; v = Math.min(v, 10 - was); if (!(v > .2)) continue; C.kb.set(sid, {t: s.time, v: was + v});
    const k = d > .1 ? v / d : 0; shove(s, sid, X * k, Math.max(0, Y * k) + v * .45, Z * k);
  }
  if (s.time - (C.bigT || -9) < .08 || s.lite) return; C.bigT = s.time; const w = Math.min(R, 14);
  for (let k = 0; k < 26; k++) { const a = Math.random() * 6.283, u = Math.random(), q = Math.sqrt(1 - u * u) * w * 1.3; s.puff(x, y + .5, z, 'fire', Math.cos(a) * q, u * w * 1.2 + 3, Math.sin(a) * q, 1.8 + Math.random() * w * .25, .7 + Math.random() * .5); }
  for (let k = 0; k < 14; k++) { const a = k / 14 * 6.283; s.puff(x, y + .4, z, 'smoke', Math.cos(a) * w * 1.6, 1.5 + Math.random() * 2, Math.sin(a) * w * 1.6, 2.4 + w * .15, 1.6 + Math.random()); }
  s.spark(x, y, z, 40);
}
// slow motion uses the game's own speed setting (app.ts), only when it is at normal speed and nobody else is here, and puts it back
// by the clock on the wall, so nothing that happens to the world can leave it stuck
let slowEl = null; const SLOW = .3, alone = () => { const N = window.__ww.Net; try { return !N || !N.peers || !N.peers().length; } catch (e) { return false; } };
function slowmo(s, C, dt) {
  const v = s.vel, o = C.sv; let huge = false; const n = s.structs[s.player] ? s.structs[s.player].blocks.length : 0, live = PHYS.mine(s).reduce((a, b) => a + (s.blocks[b].dead ? 0 : 1), 0);
  if (v) { if (o && dt > 0) { const j = Math.hypot(v[0] - o[0], v[1] - o[1], v[2] - o[2]); C.jolt = (C.jolt || 0) * Math.exp(-dt / .12) + (j < 60 ? j : 0); C.lost = (C.lost || 0) * Math.exp(-dt / .4) + Math.max(0, (C.live || live) - live); huge = C.jolt > 12 && (C.lost > 1.5 || C.jolt > 20); } C.sv = [v[0], v[1], v[2]]; }
  C.live = live;
  if (!huge || slowEl || s !== app.sim || app.ts !== 1 || app.paused || s.time < 1 || s.time - (C.slowT || -99) < 8 || !n || !alone()) return;
  C.slowT = s.time; C.slows = (C.slows || 0) + 1; app.ts = SLOW; slowEl = setTimeout(() => { slowEl = null; if (app.ts === SLOW) app.ts = 1; }, 650);
}
PHYS.on('arcade', 'world', s => { const C = st(s); tough(s, C); own(s, (s, boom, x, y, z, R, S, src) => fBoom.on ? bigBoom(s, boom, x, y, z, R, S, src) : boom.call(s, x, y, z, R, S, src)); });
PHYS.on('arcade', 'after', (s, dt) => {
  const C = st(s); C.tick++; tough(s, C); C.md = (C.md || 0) + dt; if (C.tick % 6 === 0) { mend(s, C, C.md); C.md = 0; }
  if (fKnock.on) knock(s, C); if (fSlow.on) slowmo(s, C, dt);
});
PHYS.hud('arcade', 'mend', s => { const C = s.phs && s.phs.crash; if (!C || !fMend.on || !(C.dmg > .15)) return null; const go = s.time - C.hitT > 3; return {label: go ? 'Repairing' : 'Dented', value: Math.round(Math.min(1, C.dmg / 4) * 100) + '%', bar: Math.min(1, C.dmg / 4), warn: !go}; });
