// Upgrades: physics modes, flight. Ultra realistic: a standard atmosphere, drag near the speed of sound, stalls that hang on,
// span and ground effect, turbulence, propeller and rotor effects, slow jets and what G does to the pilot. Arcade: the plane
// flies itself steady and turns where you bank it, helicopters hold height, landings are soft. Hooks: game/up/PHYSICS.md.
// Everything per vehicle lives in a record R (see survey); turning moments go on as an angular acceleration of the whole
// vehicle (force = mass x (a x r) on every node about its centre of mass), which is a pure couple and doesn't strain it.
const W = window.__ww, app = W.app, X = UP.now;
const cl = (v, a, b) => v < a ? a : v > b ? b : v, ss = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x), DEG = 180 / Math.PI;
const F = (id, name, note) => PHYS.feature('real', id, name, note);
const fAtm = F('airatm', 'Thin air and Mach', 'Air density and the speed of sound change with height; drag climbs near Mach 1');
const fStall = F('airstall', 'Deep stalls', 'Wings shake before they stall, drop a wing, and need the nose well down to recover');
const fSpan = F('airspan', 'Span and ground effect', 'Long wings waste less push; close to the ground there is more lift and less drag');
const fTurb = F('airturb', 'Turbulence', 'Gusts that grow with wind and storms, and warm air rising over land');
const fProp = F('airprop', 'Propeller pull', 'Torque, swirling propwash and the spinning blades pull the nose about: use the rudder');
const fJet = F('airjet', 'Slow jets', 'Jet engines take seconds to spool up');
const fHeli = F('airheli', 'Rotor limits', 'Dropping into your own downwash loses lift; so does flying too fast');
const fPilot = F('airpilot', 'Pilot limits', 'Pulling high G for long greys out your sight and weakens the controls');
const A_ = (id, name, note) => PHYS.feature('arcade', id, name, note);
const aSteady = A_('airsteady', 'Steady flying', 'Planes bank and turn on their own, level out when you let go, and never spin. Hold boost and a side to roll right over');
const aTake = A_('airtake', 'Short take-offs', 'Extra push and lift on the runway');
const aHover = A_('airhover', 'Hover help', 'Helicopters hold their height near hover power; more or less throttle climbs or sinks');
const aSoft = A_('airsoft', 'Soft landings', 'A cushion slows the last few metres down');

// ---------- turbulence: six slow waves, all much longer than a vehicle, carried along by the wind ----------
const GM = [500, 270, 150, 85, 52, 34].map((L, i) => {
  const a = 1.3 + i * 2.4, e = [.25, -.4, .35, -.2, .45, -.3][i], c = Math.sqrt(1 - e * e), kx = Math.cos(a) * c, ky = e, kz = Math.sin(a) * c, q = 2 * Math.PI / L;
  let nx = -Math.sin(a), ny = 0, nz = Math.cos(a); if (i & 1) { const x = ky * nz - kz * ny, y = kz * nx - kx * nz, z = kx * ny - ky * nx; nx = x; ny = y; nz = z; }   // sideways to the wave: air doesn't pile up
  return {kx: kx * q, ky: ky * q, kz: kz * q, nx, ny, nz, a: Math.cbrt(L / 500) * .75, w: .15 + .12 * i, p: i * 1.7};
});
function gust(s, A, R) {
  const g = R.g, G = R.gg, c = R.c; g[0] = g[1] = g[2] = 0; G.fill(0); R.sh = 1; R.turb = 0;
  if (!fTurb.on || s.rho < .01 || !s.ground) return;
  const w = Math.hypot(s.wind[0], s.wind[2]), h = Math.max(0, R.agl), storm = s.weather === 'storm';
  R.sh = cl(Math.pow((h + 3) / 40, .14), .7, 1.25);   // wind is slower near the ground
  const sg = (.22 + .1 * w + (storm ? 1.3 : s.weather === 'rain' ? .3 : 0)) * Math.max(.3, 1 / (1 + h / 500)), vy = Math.min(1, .15 + h / 25); R.turb = sg;
  const x = c[0] - A.adv[0], y = c[1], z = c[2] - A.adv[2], t = s.time;
  for (const m of GM) {
    const ph = m.kx * x + m.ky * y + m.kz * z + m.w * t + m.p, S = Math.sin(ph) * m.a * sg, C = Math.cos(ph) * m.a * sg, ny = m.ny * vy;
    g[0] += m.nx * S; g[1] += ny * S; g[2] += m.nz * S;
    G[0] += m.nx * C * m.kx; G[1] += m.nx * C * m.ky; G[2] += m.nx * C * m.kz; G[3] += ny * C * m.kx; G[4] += ny * C * m.ky; G[5] += ny * C * m.kz; G[6] += m.nz * C * m.kx; G[7] += m.nz * C * m.ky; G[8] += m.nz * C * m.kz;
  }
  // thermals: one in each 700 m square of dry land
  if (h > 30 && h < 1500 && !storm && s.weather !== 'rain' && s.weather !== 'snow' && !R.sea) {
    const i = Math.floor(c[0] / 700), j = Math.floor(c[2] / 700), r1 = Math.abs(Math.sin(i * 127.1 + j * 311.7) * 43758.5) % 1, r2 = Math.abs(Math.sin(i * 269.5 + j * 183.3) * 43758.5) % 1;
    const dx = c[0] - (i + .25 + .5 * r1) * 700, dz = c[2] - (j + .25 + .5 * r2) * 700, q = (dx * dx + dz * dz) / 9000;
    g[1] += (2.4 * Math.exp(-q) - .12) * ss((h - 30) / 150) * (1 - ss((h - 1000) / 500));
  }
}

// ---------- which vehicles fly: a record for each awake one with wings or engines ----------
const state = s => { const P = PHYS.st(s); return P.air || (P.air = {t: 0, R: [], P: [], adv: [0, 0, 0], h: .001, n: 0, fade: 0, blood: 1, nz: 1, boomT: 0, key: '', thI: 0}); };
function survey(s, A) {
  const real = s.ph === 'real', old = new Map(A.R.map(R => [R.sid, R])), ids = new Set(); A.R = []; A.P = [];
  for (const b of s.actB) { const B = s.blocks[b]; if (!B.dead && !B.ghost && (B.aero >= 2 || B.cw || B.eng) && (real || B.sid === s.player)) ids.add(B.sid); }
  if (!real) ids.add(s.player);
  for (const sid of ids) {
    const S = s.structs[sid]; if (!S) continue;
    const o = old.get(sid), R = o || {sid, c: [0, 0, 0], v: [0, 0, 0], om: [0, 0, 0], I: new Float64Array(9), al: [0, 0, 0], ac: [0, 0, 0], M: [0, 0, 0], g: [0, 0, 0], gg: new Float64Array(9), sh: 1, isa: 1, bk: 1, mach: 0, pg: 1, wv: 0, ck: 1, agl: 1e4, gnd: -1e9, buf: 0, stall: 0, turb: 0, push: false, ph: sid * 1.7, side: sid % 2 ? 1 : -1};
    const N = []; R.E = []; R.blocks = S.blocks; R.wing = R.area = 0; let up = 0, fw = 0; R.rotor = R.balloon = R.rocket = 0; const wings = [];
    for (const b of S.blocks) {
      const B = s.blocks[b]; if (B.dead || B.ghost) continue;
      for (const n of B.n) if (!(s.nf[n] & NF_STATIC)) N.push(n);
      if (B.bt.balloon) R.balloon++; if (B.aero >= 2 || B.cw) { wings.push(b); R.wing++; if (B.wn === 1) R.area += B.area || 1; }
    }
    R.N = Int32Array.from(N);
    for (const e of s.engines) {
      const B = s.blocks[e.b]; if (B.sid !== sid || B.dead || e.ghost || e.type === 'marine' || B.bt.naval || Naval.engines[e.type]) continue;
      const D = DIRS[e.rot], T = e.T || 1; if (D[0] > .5) fw += T; if (D[1] > .5) up += T;
      if (e.type === 'rotor' || e.type === 'crotor') { if (D[1] > .5) R.rotor++; }
      else if (D[1] > .5 && e.type !== 'ion' && e.type !== 'rcs') R.rocket++;
      const kind = e.type === 'prop' ? 1 : e.type === 'jet' ? 2 : e.type === 'tjet' || e.type === 'edf' ? 3 : e.type === 'rotor' || e.type === 'crotor' ? 4 : e.type === 'trotor' ? 5 : 0;
      const E = e._air || (e._air = {k: 1, n: e.level || 0, d: [0, 0, 0], dv: 0, vrs: 0, rb: 0}); E.e = e; E.kind = kind; E.B = B; E.D = D; E.r = e.type === 'crotor' && e.rx ? e.rx.d.R || 3 : kind === 4 ? 3.4 : e.big ? 1.6 : .9;
      E.A = kind === 1 ? (e.big ? 8 : 2.5) : Math.PI * E.r * E.r; E.w = e.big ? 180 : 280; E.Ip = e.big ? 6 : 1.2; E.dir = B.gk > .7 ? 1 : B.gk < -.7 ? -1 : 1;   // props out on the wings turn opposite ways
      R.E.push(E);
    }
    R.up = up; R.fw = fw;
    if (real) panels(s, A, R, wings);
    A.R.push(R);
  }
}
// wing panels, gathered into surfaces (same way up, side by side, a one-block fuselage between them allowed) for their span
function panels(s, A, R, wings) {
  const at = new Map(), seen = new Set(), key = (n, x, y, z) => n + '|' + x + '|' + y + '|' + z, r = Math.round;
  for (const b of wings) { const B = s.blocks[b]; if (!B.cw) at.set(key(B.wn, r(B.gi), r(B.gj), r(B.gk)), b); }
  const put = (b, sp, ar, y) => {
    const B = s.blocks[b], p = B._ap || (B._ap = {sep: 0}); p.b = b; p.B = B; p.R = R; p.sp = Math.max(1, sp); p.y = y; p.side = y < 0 ? -1 : 1; p.on = .25 - .014 * p.side * R.side; p.K = 1 / (Math.PI * .85 * cl(ar, 1.2, 25)); p.E = null; p.up = B.wn === 1;
    for (const E of R.E) if (E.kind === 1) { const C = E.B, D = E.D, x = B.gi - C.gi, yy = B.gj - C.gj, z = B.gk - C.gk, al = x * D[0] + yy * D[1] + z * D[2], q = x * x + yy * yy + z * z - al * al; if (al < 0 && al > -14 && q < (E.r + .5) ** 2) p.E = E; }
    A.P.push(p);
  };
  for (const b of wings) {
    const B0 = s.blocks[b]; if (B0.cw) { put(b, (B0.cw.A || 6) * (B0.cw.chord || 1), B0.cw.A || 6, B0.gk); continue; } if (seen.has(b)) continue;
    const L = [b], sa = 3 - B0.wc - B0.wn, ca = B0.wc; seen.add(b);
    for (let i = 0; i < L.length; i++) { const B = s.blocks[L[i]], g = [r(B.gi), r(B.gj), r(B.gk)];
      for (const [a, d] of [[sa, 1], [sa, -1], [sa, 2], [sa, -2], [ca, 1], [ca, -1]]) { const q = g.slice(); q[a] += d; const n = at.get(key(B0.wn, q[0], q[1], q[2])); if (n !== undefined && !seen.has(n)) { seen.add(n); L.push(n); } } }
    const G = ['gi', 'gj', 'gk'][sa]; let lo = 1e9, hi = -1e9; for (const n of L) { const v = s.blocks[n][G]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const sp = hi - lo + 1, ar = sp * sp / (L.length * (B0.area || 1)) * (sp > 3 ? 1 : 1.4);
    for (const n of L) put(n, sp, ar, (s.blocks[n][G] - (lo + hi) / 2) / sp * 2);
  }
}
// where a vehicle is, how fast it goes and turns, and its inertia (upside down, ready to use)
function body(s, R) {
  const N = R.N, m = s.nm, px = s.px, py = s.py, pz = s.pz, vx = s.vx, vy = s.vy, vz = s.vz, c = R.c, v = R.v; let M = 0, a = 0, b = 0, d = 0, e = 0, f = 0, g = 0;
  for (let k = 0; k < N.length; k++) { const i = N[k], w = m[i]; M += w; a += w * px[i]; b += w * py[i]; d += w * pz[i]; e += w * vx[i]; f += w * vy[i]; g += w * vz[i]; }
  if (!(M > 0)) { R.ok = false; return; }
  c[0] = a / M; c[1] = b / M; c[2] = d / M; v[0] = e / M; v[1] = f / M; v[2] = g / M; R.m = M;
  let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0, lx = 0, ly = 0, lz = 0;
  for (let k = 0; k < N.length; k++) {
    const i = N[k], w = m[i], x = px[i] - c[0], y = py[i] - c[1], z = pz[i] - c[2], p = vx[i] - v[0], q = vy[i] - v[1], r = vz[i] - v[2];
    xx += w * (y * y + z * z); yy += w * (x * x + z * z); zz += w * (x * x + y * y); xy -= w * x * y; xz -= w * x * z; yz -= w * y * z;
    lx += w * (y * r - z * q); ly += w * (z * p - x * r); lz += w * (x * q - y * p);
  }
  const A = yy * zz - yz * yz, B = xz * yz - xy * zz, C = xy * yz - xz * yy, D = xx * A + xy * B + xz * C, I = R.I;
  R.ok = D > 1e-6 * M * M * M && isFinite(D); if (!R.ok) return;
  I[0] = A / D; I[1] = I[3] = B / D; I[2] = I[6] = C / D; I[4] = (xx * zz - xz * xz) / D; I[5] = I[7] = (xy * xz - xx * yz) / D; I[8] = (xx * yy - xy * xy) / D;
  for (let k = 0; k < 3; k++) R.om[k] = I[k * 3] * lx + I[k * 3 + 1] * ly + I[k * 3 + 2] * lz;
}

// ---------- once a frame ----------
const sound = (s, y) => s.sceneKey === 'mars' ? 240 : s.sceneKey === 'titan' ? 194 : Math.sqrt(401.87 * (Math.max(216.65, (s.weather === 'snow' ? 268 : 288.15) - .0065 * Math.max(0, y))));
const isa = y => (y < 11000 ? Math.pow(Math.max(.01, 1 - 2.25577e-5 * y), 4.2559) : .2971 * Math.exp((11000 - y) / 6341.6)) / Math.exp(-y / 8500);   // real density over the game's
const ts = [0, 0, 0], d3 = [0, 0, 0];
PHYS.on('both', 'frame', (s, dt) => {
  const A = state(s), real = s.ph === 'real';
  A.t -= dt; const key = s.player + '/' + s.actB.length; if (A.t <= 0 || key !== A.key) { A.t = .5; A.key = key; survey(s, A); }
  A.adv[0] += s.wind[0] * dt; A.adv[2] += s.wind[2] * dt; A.dt = dt;
  for (const R of A.R) {
    R.push = false; R.ac[0] = R.ac[1] = R.ac[2] = 0; if (!s.awakeS[R.sid] || !R.N.length) { R.ok = false; continue; }
    body(s, R); if (!R.ok) continue;
    const c = R.c, v = R.v, W0 = s.wind; R.sea = false; R.gnd = -1e9;
    if (s.ground) { const g = s.hFast(c[0], c[2]); R.sea = s.water > g; R.gnd = Math.max(g, s.water > -1e8 ? s.water : -1e9); } R.agl = R.gnd > -1e8 ? c[1] - R.gnd : 1e4;
    if (real) airReal(s, A, R, dt, Math.hypot(v[0] - W0[0], v[1] - W0[1], v[2] - W0[2]));
    else if (R.sid === s.player) arcade(s, A, R, dt);
  }
  if (real) pilot(s, A, dt);
});
function airReal(s, A, R, dt, V) {
  const y = R.c[1], rho = s.rho; R.isa = 1; R.bk = 1; R.pg = 1; R.wv = 0; R.ck = 1; R.a = sound(s, y); R.mach = rho > .001 ? V / R.a : 0;
  if (fAtm.on && rho > .001) {
    if (rho > 1 && rho < 1.5) R.isa = isa(Math.max(0, y));
    const M = R.mach; R.bk = R.isa * (M < .7 ? 1 : M < 1.1 ? 1 + 1.1 * ss((M - .7) / .4) : 1 + 1.1 / Math.sqrt(1 + (M - 1.1) * 1.8));
    R.pg = M < .8 ? 1 / Math.sqrt(1 - M * M) : M < 1.2 ? 1.667 - (M - .8) * 1.5 : Math.min(1.067, 1.25 / Math.sqrt(M * M - 1)); R.pg = Math.min(1.5, R.pg);
    R.wv = M < .72 ? 0 : M < 1.1 ? .045 * ss((M - .72) / .38) : .045 * Math.min(1, .458 / Math.sqrt(M * M - 1)); R.ck = 1 - .4 * ss((M - .8) / .2);
    shock(s, A, R, dt, V);
  }
  gust(s, A, R);
  const Q = R.M, om = R.om, k = Math.min(1, dt * 12); let mx = 0, my = 0, mz = 0;
  for (const E of R.E) {
    const e = E.e; E.k = 1; E.dv = 0; if (E.B.dead || !E.kind) continue;
    const D = E.D, d = E.d; s.basis(e.b); s.localDir(e.b, D[0], D[1], D[2], d); s.blockVel(e.b, d3); E.k = R.isa;
    const T = e.level > .001 ? Math.max(0, e.thrust || 0) : 0, ux = d3[0] - s.wind[0] - R.g[0], uy = d3[1] - s.wind[1] - R.g[1], uz = d3[2] - s.wind[2] - R.g[2], va = ux * d[0] + uy * d[1] + uz * d[2];
    const cx = ux - va * d[0], cy = uy - va * d[1], cz = uz - va * d[2], rh = Math.max(.02, rho * Math.exp(-Math.max(0, y) / 8500) * R.isa), vt = Math.hypot(cx, cy, cz);
    if (E.kind === 1 && fProp.on && rho > .001 && T > 0) {
      const vp = Math.max(0, va); E.dv = Math.sqrt(vp * vp + 2 * T / (rh * E.A)) - vp;
      const q = -E.dir * T * (vp + E.dv / 2) / (.75 * E.w), pf = -E.dir * T * E.r * .6 / 140 * Math.min(1, 40 / Math.max(vt, 1)), gy = -E.dir * E.Ip * E.w * e.level;
      // torque about the shaft; P-factor (the blade going down bites harder); a turning shaft pushes back at right angles
      mx += q * d[0] + pf * cx + gy * (om[1] * d[2] - om[2] * d[1]); my += q * d[1] + pf * cy + gy * (om[2] * d[0] - om[0] * d[2]); mz += q * d[2] + pf * cz + gy * (om[0] * d[1] - om[1] * d[0]);
    } else if (E.kind === 2 && fJet.on) {
      const L = Math.max(0, e.level); E.n += L > E.n ? Math.min(L - E.n, dt * (.12 + .45 * E.n)) : Math.max(L - E.n, -dt * .5);
      const M = R.a ? Math.max(0, va) / R.a : 0; E.k *= (L > .001 ? Math.min(1, E.n / L) : 1) * cl(1 - .28 * M + .3 * M * M, .85, 1.3);   // inlet drag first, then ram
    } else if (E.kind === 4 && fHeli.on && T > 0 && d[1] > .3) {
      const vh = Math.sqrt(T / (2 * rh * E.A)) + .1, x = -va / vh, tip = e.rx && e.rx.d.e ? e.rx.d.e.tipM * 3.4 : 210;
      E.vrs += (ss((x - .55) / .4) * (1 - ss((x - 1.6) / .5)) * (1 - ss((vt / vh - .4) / .6)) - E.vrs) * Math.min(1, dt * 3);   // in its own downwash
      const lift = .95 + .15 * ss(vt / (1.6 * vh)) - .05 * ss((vt - 45) / 30), climb = e.type === 'rotor' && va > 0 ? 1 / (1 + .35 * va / vh) : 1; E.rb = cl((vt - .34 * tip) / 22, 0, 1.4);
      const n = E.vrs * Math.sin(s.time * 23 + R.ph) * .12; E.k *= lift * climb * (1 - .42 * E.vrs + n) * (1 - .28 * E.rb);
      if (E.rb > 0 && vt > 1) { const f = T * E.r * .07 * E.rb / vt; mx += f * (-cx + .7 * (cy * d[2] - cz * d[1])); my += f * (-cy + .7 * (cz * d[0] - cx * d[2])); mz += f * (-cz + .7 * (cx * d[1] - cy * d[0])); }   // the blade going back stalls: rolls and pitches up
    }
  }
  Q[0] += (mx - Q[0]) * k; Q[1] += (my - Q[1]) * k; Q[2] += (mz - Q[2]) * k;
  R.push = Math.abs(Q[0]) + Math.abs(Q[1]) + Math.abs(Q[2]) > 1; if (R.push) turnBy(R, Q, 4);
}
function turnBy(R, Q, max) {   // moment (N m) to angular acceleration, limited
  const I = R.I, a = R.al; for (let k = 0; k < 3; k++) a[k] = I[k * 3] * Q[0] + I[k * 3 + 1] * Q[1] + I[k * 3 + 2] * Q[2];
  const l = Math.hypot(a[0], a[1], a[2]); if (l > max) { a[0] *= max / l; a[1] *= max / l; a[2] *= max / l; } if (!isFinite(l)) a[0] = a[1] = a[2] = 0;
}
// the cloud round a vehicle close to the speed of sound, and the bang as it goes through
function shock(s, A, R, dt, V) {
  const M = R.mach, v = R.v; if (R.sid !== s.player) return;
  if (M > .94 && M < 1.08 && V > 1) {
    const x = v[0] / V, y = v[1] / V, z = v[2] / V, l = Math.hypot(x, z) || 1, r = 1.5 + Math.cbrt(R.N.length / 8) * .8;
    for (let k = 0; k < 4; k++) { const a = Math.random() * 6.283, p = Math.cos(a) * r, q = Math.sin(a) * r, rx = -z / l * p - x * y / l * q, ry = l * q, rz = x / l * p - z * y / l * q; s.puff(R.c[0] + rx - x, R.c[1] + ry - y, R.c[2] + rz - z, 'gas', v[0] * .93 + rx * 3, v[1] * .93 + ry * 3, v[2] * .93 + rz * 3, .9, .22); }
  }
  A.boomT -= dt;
  if (M > 1.02 && !A.sup) { A.sup = true; if (A.boomT <= 0) { A.boomT = 6; s.shake = Math.max(s.shake, .5); const S = W.Sound; if (S && S.thunder) S.thunder(35); for (let k = 0; k < 22; k++) { const a = k / 22 * 6.283; s.puff(R.c[0], R.c[1], R.c[2], 'gas', v[0] * .8 + Math.cos(a) * 26, v[1] * .8 + Math.sin(a) * 26, v[2] * .8 + Math.cos(a * 2) * 6, 1.4, .5); } } } else if (M < .97) A.sup = false;
}

// ---------- Ultra realistic: the force on each wing panel, worked out again ----------
const DEF = [0, 0, 0];
PHYS.on('real', 'aero', s => {
  const A = state(s), P = A.P, rho = s.rho; if (rho <= 0) return;
  const baf = s.baf, bc = s.bc, ax = s.bax, W0 = s.wind, dt = Math.min(.02, A.h * 4), t = s.time + (s.subN % 64) * A.h, stall = fStall.on, span = fSpan.on, turb = fTurb.on;
  for (const R of A.R) { R._b = 0; if (R.ok && R.bk !== 1) for (const b of R.blocks) { const B = s.blocks[b]; if (B.dead || B.aero >= 2 || B.cw) continue; baf[b * 3] *= R.bk; baf[b * 3 + 1] *= R.bk; baf[b * 3 + 2] *= R.bk; } }
  for (let i = 0; i < P.length; i++) {
    const p = P[i], B = p.B, R = p.R; if (B.dead || B.ghost || !R.ok || B.sid !== R.sid) continue;
    const b = p.b, o = b * 3, y = bc[o + 1]; if (y < s.water - .2) continue;
    const v = s.blockVel(b, DEF), g = R.g, G = R.gg; let wx = W0[0] * R.sh - v[0], wy = W0[1] - v[1], wz = W0[2] * R.sh - v[2];
    if (turb) { const X0 = bc[o] - R.c[0], Y0 = y - R.c[1], Z0 = bc[o + 2] - R.c[2]; wx += g[0] + G[0] * X0 + G[1] * Y0 + G[2] * Z0; wy += g[1] + G[3] * X0 + G[4] * Y0 + G[5] * Z0; wz += g[2] + G[6] * X0 + G[7] * Y0 + G[8] * Z0; }
    const E = p.E; if (E && E.dv > .5) {   // in the propwash: faster air, turning with the blades
      const d = E.d, j = E.e.b * 3, x = bc[o] - bc[j], q = y - bc[j + 1], z = bc[o + 2] - bc[j + 2], f = E.dv * .6, w = E.dir * E.dv * (p.up ? .012 : .05);
      wx += -d[0] * f + w * (d[1] * z - d[2] * q); wy += -d[1] * f + w * (d[2] * x - d[0] * z); wz += -d[2] * f + w * (d[0] * q - d[1] * x);
    }
    const rh = rho * Math.exp(-Math.max(0, y) / 8500) * R.isa, hb = p.up && span ? Math.max(.03, (y - R.gnd) / p.sp) : 9, q16 = 256 * hb * hb, gi = hb < 2 ? q16 / (1 + q16) : 1, gl = hb < 1.5 ? 1 + .16 * Math.exp(-4.5 * hb) : 1;
    if (B.cw) { s.cwingForce(b, B, wx, wy, wz, rh, d3, false); const u = ss((Math.abs(B.alpha) - .23) / .08); if (u > R._b) R._b = u; const n = (stall ? 1 + .12 * u * Math.sin(t * 58 + p.side * 1.3 + R.ph) : 1) * gl; baf[o] = d3[0] * n; baf[o + 1] = d3[1] * n; baf[o + 2] = d3[2] * n; continue; }
    const o9 = b * 9, c = o9 + B.wc * 3, n = o9 + B.wn * 3, cx = ax[c], cy = ax[c + 1], cz = ax[c + 2], nx = ax[n], ny = ax[n + 1], nz = ax[n + 2];
    let sx = ny * cz - nz * cy, sy = nz * cx - nx * cz, sz = nx * cy - ny * cx; const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1; sx /= sl; sy /= sl; sz /= sl;
    const w = wx * sx + wy * sy + wz * sz, qx = wx - w * sx, qy = wy - w * sy, qz = wz - w * sz, V2 = qx * qx + qy * qy + qz * qz; if (V2 < .04) { baf[o] = baf[o + 1] = baf[o + 2] = 0; continue; }
    const V = Math.sqrt(V2), flap = B.aero === 3; let al = Math.atan2(qx * nx + qy * ny + qz * nz, -(qx * cx + qy * cy + qz * cz)) + (flap ? B.def * R.ck : 0); if (al > Math.PI) al -= 2 * Math.PI; else if (al < -Math.PI) al += 2 * Math.PI;
    B.alpha = al; const aa = Math.abs(al), S = Math.sin(al), lin = cl(((flap ? 0 : B.cl0) + 4.6 * al) * R.pg * gl, -1.9, 1.9);
    // separation: it starts later than it lets go (hysteresis), and takes a moment
    const u = ss((aa - p.on) / .13); let sep = p.sep;
    if (stall) { const dn = ss((aa - p.on + .075) / .13), T = sep < u ? u : sep > dn ? dn : sep; sep += (T - sep) * Math.min(1, dt / (.06 + 2.5 / V)); if (!(sep >= 0)) sep = 0; } else sep = u;
    if (aa > 1.57) sep = 1; p.sep = sep;
    const k = span ? .007 + p.K * gi : .045; let CL = lin * (1 - sep) + 1.05 * Math.sin(2 * al) * sep, CD = (.012 + k * lin * lin) * (1 - sep) + (.03 + 1.25 * S * S) * sep + R.wv;
    if (p.up && V > 7) { const e = Math.max(ss((aa - p.on + .045) / .05) * .5, sep); if (e > R._b && !flap) R._b = e; if (stall && e > 0) CL *= 1 + .15 * e * (Math.sin(t * 57 + p.side * 1.1 + R.ph) * .6 + Math.sin(t * 91 + p.y * 2) * .4); }
    let lx = sy * qz - sz * qy, ly = sz * qx - sx * qz, lz = sx * qy - sy * qx; const ll = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1, q = .5 * rh * V2 * (B.area || 1), fl = q * CL / ll, fd = q * CD / V, sk = .5 * rh * .01 * Math.abs(w) * w;
    baf[o] = fl * lx + fd * qx + sk * sx; baf[o + 1] = fl * ly + fd * qy + sk * sy; baf[o + 2] = fl * lz + fd * qz + sk * sz;
  }
  for (const R of A.R) R.buf += (R._b - R.buf) * .15;
});
PHYS.on('both', 'thrust', (s, e, B, T) => e._air && s.phs && s.ph === 'real' ? T * e._air.k : T);

// ---------- every substep: the couple and the shared push, on every node by its mass ----------
PHYS.on('both', 'forces', (s, h) => {
  const A = s.phs && s.phs.air; if (!A) return; A.h = h;
  for (let r = 0; r < A.R.length; r++) {
    const R = A.R[r]; if (!R.ok || !R.push) continue;
    const c = R.c, N = R.N, a = R.al, u = R.ac, nm = s.nm, px = s.px, py = s.py, pz = s.pz, fx = s.fx, fy = s.fy, fz = s.fz, a0 = a[0], a1 = a[1], a2 = a[2], u0 = u[0], u1 = u[1], u2 = u[2];
    c[0] += R.v[0] * h; c[1] += R.v[1] * h; c[2] += R.v[2] * h; const c0 = c[0], c1 = c[1], c2 = c[2];
    for (let k = 0; k < N.length; k++) { const i = N[k], m = nm[i], x = px[i] - c0, y = py[i] - c1, z = pz[i] - c2; fx[i] += m * (u0 + a1 * z - a2 * y); fy[i] += m * (u1 + a2 * x - a0 * z); fz[i] += m * (u2 + a0 * y - a1 * x); }
  }
});

// ---------- the pilot: G, grey-out and weaker arms ----------
const vig = document.createElement('div'); vig.id = 'phGrey'; vig.setAttribute('aria-hidden', 'true');
vig.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1;opacity:0;background:radial-gradient(ellipse at center, rgba(8,10,14,.25) 0%, rgba(8,10,14,.6) 45%, rgba(4,5,8,.96) 100%)';
{ const a = document.getElementById('app'); if (a) a.appendChild(vig); } let shown = 0;
const grey = v => { v = v < .01 ? 0 : Math.round(v * 50) / 50; if (v !== shown) { shown = v; vig.style.opacity = v; } };
function pilot(s, A, dt) {
  const f = s.frame, v = s.vel; let nz = 1;
  if (f && A.pv && dt > 0) { nz = (((v[0] - A.pv[0]) * f[3] + (v[1] - A.pv[1]) * f[4] + (v[2] - A.pv[2]) * f[5]) / dt + s.g * f[4]) / 9.81; }
  A.pv = [v[0], v[1], v[2]]; if (!isFinite(nz)) nz = 1; A.nz += (cl(nz, -12, 14) - A.nz) * Math.min(1, dt * 7);
  const fly = fPilot.on && X.flyer && X.airT > .8, over = fly ? Math.max(0, A.nz - 4.8, (-A.nz - 2.5) * 1.3) : 0;
  A.blood = cl(A.blood + (over > 0 ? -over * .085 : .3) * dt, 0, 1); A.fade = ss((.75 - A.blood) / .75);
}
// drawing it is left to the view, so it also clears when you leave the world or the mode
Naval.on('view', (view, s) => { const A = s && s.ph === 'real' && s.phs && s.phs.air; grey(A && app.mode === 'run' && !UP.foot() && !UP.replay() ? A.fade * .78 : 0); });
PHYS.on('real', 'input', (s, dt, I) => {
  const A = state(s), P = A.R.find(R => R.sid === s.player); if (P && P.buf > .25 && X.airT > .8 && fStall.on) s.shake = Math.max(s.shake, .1 * P.buf);
  if (A.fade > .02 && X.airT > .8) { const k = 1 - .55 * A.fade; I.pitch *= k; I.roll *= k; I.yaw *= k; }
});
const mineR = s => { const A = s.phs && s.phs.air; return A && A.R.find(R => R.sid === s.player && R.ok); };
PHYS.hud('real', 'airg', s => X.flyer && X.airT > .8 && fPilot.on ? {label: 'G', value: s.phs.air.nz.toFixed(1), bar: s.phs.air.blood, warn: s.phs.air.blood < .7} : null);
PHYS.hud('real', 'airmach', s => { const R = fAtm.on && mineR(s); return R && R.mach > .5 && X.air ? {label: 'Mach', value: R.mach.toFixed(2), warn: R.mach > .85 && R.mach < 1.1} : null; });
PHYS.hud('real', 'airstall', s => { const R = mineR(s); if (!R || !X.flyer || X.airT < .8) return null; if (fHeli.on && R.E.some(E => E.vrs > .3)) return {label: 'Rotor', value: 'own wash', warn: true}; if (fHeli.on && R.E.some(E => E.rb > .1)) return {label: 'Rotor', value: 'too fast', warn: true}; return !R.rotor && R.wing >= 4 && R.buf > .2 ? {label: 'Wing', value: R.buf > .55 ? 'stall' : 'buffet', warn: true} : null; });

// ---------- Arcade ----------
const kind = R => R.rotor ? 'heli' : R.balloon ? 'blimp' : R.wing >= 4 && R.area * 350 > R.m && R.fw >= R.up && R.fw > 0 ? 'plane' : R.rocket && R.up > R.m * 8 ? 'rocket' : '';
let easyT = 0, easy = false;
PHYS.on('arcade', 'input', (s, dt, I) => {
  const A = state(s), R = mineR(s), f = s.frame; A.on = false; if (!R || !f || UP.foot() || (s.structs[s.player] || {}).foe || s.empT > 0) return;
  const K = A.kind = kind(R), v = s.vel, om = s.omega, sp = Math.hypot(v[0], v[1], v[2]), stick = cl(I.stickP === undefined ? I.pitch + (app.trim || 0) : I.stickP, -1, 1), side = cl(I.roll, -1, 1);
  if ((easyT -= dt) <= 0) { easyT = 1; easy = UP.ld('wreckworks3d.easyfly', false) === true; }
  A.stick = stick; A.thr = I.throttle; const air = X.airT > .15 || X.gap > 1; if (!air) { A.thI = 0; A.airT = 0; if (A.int) A.int[0] = A.int[1] = A.int[2] = 0; } else A.airT = (A.airT || 0) + dt;
  if (!K || !(s.rho > .001) || !s.ground) return;
  if (K === 'heli') {
    // near hover power it holds its height; above and below that the throttle sets how fast it climbs or sinks
    if (!aHover.on || !air || I.throttle < .06) return; let Tm = 0; for (const E of R.E) if (E.kind === 4 && E.D[1] > .5) Tm += E.e.level > .1 && E.e.thrust > 0 ? E.e.thrust / E.e.level : E.e.T || 0;
    if (!(Tm > 0)) return; const hv = s.mass * s.g / (Tm * Math.max(.6, f[4])), d = I.throttle - s.mass * s.g / Tm, want = Math.abs(d) < .1 ? 0 : (d - Math.sign(d) * .1) * (d > 0 ? 34 : 16);
    I.throttle = cl(hv * (1 + (want - v[1]) * .16), .05, 1); return;
  }
  if (!aSteady.on || !air || (K !== 'plane' && K !== 'rocket')) return;
  const phi = Math.atan2(-f[7], f[4]), th = Math.asin(cl(f[1], -1, 1)), W_ = A.want || (A.want = [0, 0, 0]);
  if (K === 'rocket') { const g = 1.6; W_[0] = cl((side * .6 - phi) * g, -1.2, 1.2) * cl(Math.cos(th) * 2, 0, 1); W_[1] = -cl(I.yaw, -1, 1) * .8; W_[2] = cl((-stick * .6 - th) * g, -1.2, 1.2); A.auth = .7; A.on = true; A.turn = 0; return; }
  const vf = v[0] * f[0] + v[1] * f[1] + v[2] * f[2], vu = v[0] * f[3] + v[1] * f[4] + v[2] * f[5], vr = v[0] * f[6] + v[1] * f[7] + v[2] * f[8], al = sp > 4 ? Math.atan2(-vu, Math.max(1, vf)) : 0, slip = sp > 6 ? cl(Math.atan2(vr, Math.max(1, vf)), -.6, .6) : 0;
  A.auth = cl((sp / 20) ** 2, .4, 1) * Math.min(1, A.airT / .5); A.on = true; A.mild = easy; A.slip = slip;
  const loop = f[4] < .35 && Math.abs(stick) > .3, bs = PHYS.boost(s) > .3 && side; let p;
  if (bs) p = side * 4.2; else if (loop) p = side * 1.2; else p = side ? cl((side * 1.13 - phi) * 2.6, -2.4, 2.4) : cl(-phi * 1.5, -1.1, 1.1);
  p *= bs ? 1 : cl(Math.cos(th) * 1.6, 0, 1);
  const lim = cl(phi, -1.13, 1.13), w = loop || bs ? 0 : 1.25 * s.g * Math.tan(lim) / Math.max(sp, 16) * cl(Math.cos(th) * 1.5, 0, 1); A.turn = w;
  let q = w * Math.sin(phi), up = 0;   // up: how fast the nose should rise against the horizon
  if (Math.abs(stick) > .05) { q -= stick * Math.min(1.35, 5.2 * 9.81 / Math.max(sp, 20)); A.thI *= 1 - dt; }
  else { const e = cl(-v[1] / Math.max(sp, 14), -.5, .5); A.thI = cl(A.thI + e * dt * .5, -.12, .22); const lo = aSoft.on && X.gap < 9 && v[1] < 0 ? .07 : -.35; up = cl((cl(A.thI + e * .7, lo, .35) - th) * (lo > 0 ? 2.5 : 1.4), -.5, .5); q += up * Math.cos(phi); }
  if (sp > 6 && X.gap > 5) { q = Math.min(q, (.22 - al) * 4); q = Math.max(q, (-.17 - al) * 4); }   // never past the stall: it sinks instead
  const y = -w * Math.cos(phi) - cl(I.yaw, -1, 1) * .7 - slip * 1.6 + up * Math.sin(phi); W_[0] = p; W_[1] = y; W_[2] = q;
  if (easy) return;   // easy flying has the stick: only steady what it does
  I.roll = cl((p - om[0]) * .7 + p * .15, -1, 1); I.pitch = cl(-(q - om[2]) * 2, -1, 1) - (app.trim || 0) * .7; I.yaw = cl(-(y - om[1]) * .7, -1, 1);
});
function arcade(s, A, R, dt) {
  const f = s.frame, ac = R.ac, v = R.v, al = R.al, bo = PHYS.boost(s); al[0] = al[1] = al[2] = 0; if (!f || (s.structs[s.player] || {}).foe) return;
  const K = kind(R), g = s.g, sp = Math.hypot(v[0], v[1], v[2]), air = X.airT > .15 || X.gap > 1, gas = s.rho > .001 && s.ground;
  if (bo > 0 && (K || ((s.g === 0 || !s.ground) && !R.sea))) {
    const a = 9 * bo * cl((230 - sp) / 90, 0, 1), up = K === 'rocket'; let x = f[up ? 3 : 0], y = f[up ? 4 : 1], z = f[up ? 5 : 2]; if (K === 'heli') { const l = Math.hypot(x, z) || 1; x /= l; z /= l; y = 0; } const m = K === 'heli' ? .7 : 1; ac[0] += x * a * m; ac[1] += y * a * m; ac[2] += z * a * m;
  }
  if (gas && K === 'plane' && aTake.on && !air && A.thr > .5 && sp < 45) {
    let T = 0; for (const E of R.E) if (E.D[0] > .5) T += Math.max(0, E.e.thrust || 0); const a = Math.min(10, .45 * T / s.mass) * cl((45 - sp) / 15, 0, 1); ac[0] += f[0] * a; ac[2] += f[2] * a;
    if (A.stick < -.1 && sp > 12) ac[1] += g * .5 * cl((sp - 12) / 12, 0, 1) * -A.stick;
  }
  if (gas && K === 'plane' && !air && aSoft.on && sp > 2 && f[4] > .5) {   // rolling out: hard braking or a dropped wing doesn't tip it over
    const o = R.om, pit = f[1] < -.05 ? cl((-.05 - f[1]) * 60 - (o[0] * f[6] + o[1] * f[7] + o[2] * f[8]) * 6, 0, 14) : 0, rl = Math.abs(f[7]) > .07 ? cl((f[7] - Math.sign(f[7]) * .07) * 60 - (o[0] * f[0] + o[1] * f[1] + o[2] * f[2]) * 6, -14, 14) : 0;
    for (let i = 0; i < 3; i++) al[i] = f[6 + i] * pit + f[i] * rl;
  }
  if (gas && A.on && air && aSteady.on) {
    const w = A.want, o = R.om, mild = A.mild && K === 'plane', k = (mild ? 1.5 : 6) * A.auth, a0 = o[0] * f[0] + o[1] * f[1] + o[2] * f[2], a1 = o[0] * f[3] + o[1] * f[4] + o[2] * f[5], a2 = o[0] * f[6] + o[1] * f[7] + o[2] * f[8];
    const J = A.int || (A.int = [0, 0, 0]);
    // the steady part works off whatever the wings push back with; it fades in with the speed and is small next to what a hard turn needs
    J[0] = mild ? 0 : cl(J[0] + (w[0] - a0) * dt * 14, -8, 8) * (1 - dt); J[1] = mild ? 0 : cl(J[1] + (w[1] - a1) * dt * 25, -10, 10) * (1 - dt); J[2] = mild ? 0 : cl(J[2] + (w[2] - a2) * dt * 45, -24, 24) * (1 - dt);
    const x = mild ? 0 : cl((w[0] - a0) * k * 2.4, -32, 32) + J[0] * A.auth, y = cl((w[1] - a1) * k * (mild ? 1 : 1.6), -8, 8) + J[1] * A.auth, z = mild ? 0 : cl((w[2] - a2) * k * 2.5, -16, 16) + J[2] * A.auth; for (let i = 0; i < 3; i++) al[i] = x * f[i] + y * f[3 + i] + z * f[6 + i];
    if (K === 'plane' && !mild) {
      const vr = v[0] * f[6] + v[1] * f[7] + v[2] * f[8], fly = cl(sp / 22, 0, 1) ** 2, S = cl(-vr * 1.2, -8, 8) * A.auth; ac[0] += f[6] * S; ac[1] += f[7] * S; ac[2] += f[8] * S;
      if (A.turn && f[4] > .1) {   // the pull round a turn, and the lift a banked wing gives away
        const l = Math.hypot(v[0], v[2]) || 1, phi = Math.atan2(-f[7], f[4]), c = cl(A.turn * Math.max(sp, 16) - g * Math.sin(cl(phi, -1.13, 1.13)), -18, 18) * fly * .9; ac[0] += -v[2] / l * c; ac[2] += v[0] / l * c; ac[1] += (g * (1 - f[4]) * .95 + (Math.abs(A.stick) < .1 ? cl(-v[1] * .9, 0, 7) : 0)) * fly;
      }
      if (A.stick < -.1) { const n = -A.stick * 1.3 * g * fly; ac[0] += f[3] * n; ac[1] += f[4] * n; ac[2] += f[5] * n; }   // pulls tighter than the wings alone could
      if (A.thr > .5 && f[1] > 0) { const n = g * f[1] * .6 * cl((90 - sp) / 40, 0, 1); ac[0] += f[0] * n; ac[1] += f[1] * n; ac[2] += f[2] * n; }   // climbs without losing its speed
    }
  }
  if (gas && air && aSoft.on && K && K !== 'blimp' && f[4] > .7 && X.gap < 14 && v[1] < 0 && !(A.stick > .5 && sp > 25)) { const lim = -(.8 + X.gap * .5); if (v[1] < lim) ac[1] += Math.min((lim - v[1]) * 9, 2.4 * g); }
  R.push = true;
}
PHYS.hud('arcade', 'airhold', s => { const A = s.phs && s.phs.air; return A && A.kind === 'heli' && aHover.on && X.airT > .8 && A.thr > .06 && Math.abs(s.vel[1]) < 1.5 ? {label: 'Height', value: 'held'} : null; });
UP.help('Flying in each physics mode', '<b>Arcade</b>: bank and the plane turns; let go and it levels out; hold boost and a side to roll right over. Helicopters hold their height near hover power. <b>Ultra realistic</b>: a shake means the wing is about to stall, so ease the nose down. Propeller planes swing left at full power and low speed: use Q and E. Don’t drop a helicopter straight down fast: fly forward out of your own wash.');
