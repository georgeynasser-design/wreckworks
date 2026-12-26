// Submarines: ballast, trim, dive planes, the depth keeper, pressure, the periscope and the snorkel.
//
// How a boat dives. A block-built hull displaces far more water than it weighs, so a tank that only gave up its own cubic
// metre would never sink it. A ballast tank here works for the hull round it: up to CAP kg of water per cubic metre of
// tank. The setting (B.balFill, 0..1) means the same on every boat: half is neutral, full is a little heavy. The weight of
// that water is taken off the buoyancy of the whole hull, sharing it out along the boat so that it also trims her level.
// Shared like that it is a smooth push with no strain on the joints, where tonnes on one tank would tear it out.
const RHO = 1000, CAP = 12000, DEG = Math.PI / 180;
const PERI = 8, SNORK = 5;                 // how far each mast reaches (m)
const T_FLOOD = 9.5, T_BLOW = 11, T_EM = 1.2, T_AIR = 25;   // seconds: tanks empty to full, full to empty, emergency, recharging the flasks
const RIDE = .28;                          // share of a surfaced submarine's volume that stays out of the water
const SOFT = 60;                           // depth an ordinary hollow block holds to (m)
const smoothT = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
Object.assign(BT.ballast, {d: 'Hold ] to flood it and dive, [ to blow it and rise. One takes about 12 blocks of hull down: fit one forward and one aft and they trim the boat level too.'});
Object.assign(BT.bballast, {d: 'Main ballast: does the work of two and a half tanks, enough for about 29 blocks of hull.'});
Object.assign(BT.airflask, {d: 'Compressed air for blowing ballast. Tanks blow faster, and Backspace does one emergency blow that throws you to the surface. Refills up top.'});
Object.assign(BT.periscope, {d: 'Look out from just below the surface: F7 raises a mast up to 8 m and moves the view up it. Wheel to zoom.'});
Object.assign(BT.snorkel, {d: 'A 5 m mast that lets combustion and jet engines breathe while the boat is under. It leaves a small wake that sharp eyes and radar can spot.'});

const sst = sim => { const n = Naval.st(sim); return n.sub || (n.sub = {base: new Float64Array(0), wr: null}); };
const mineOrFoe = (sim, sid) => { const S = sim.structs[sid]; return !!S && !S.ghost && (sid === sim.player || !!S.foe); };
const invin = (sim, sid) => sim.inv === 2 || (sim.inv === 1 && sid === sim.player);

// ---------- blocks ----------
Naval.on('block', (sim, B) => {
  if (B.bt.plane) {
    // hinged like a control flap: the water step's wing forces do the rest
    const o = WING_OR[(B.rot | 0) % 6]; B.rot = (B.rot | 0) % 6; B.wc = o[0]; B.wn = o[1]; B.sh = [.5, .5, .5]; B.sh[o[1]] = .1; B.aero = 3; B.cl0 = 0; B.area = 2; B.def = 0;
  }
});

// ---------- one boat, one frame ----------
function rebuild(sim, S, C) {
  const n = [], X = [], Y = [], Z = [], L = [], bal = [], pl = []; let vol = 0, x = 0, y = 0, z = 0;
  for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; L.push(b); x += B.gi + .5; y += B.gj + .5; z += B.gk + .5; vol += B.vol0 || 0; if (B.bt.bal) bal.push(b); if (B.bt.plane) pl.push(b); }
  C.nb = L.length; C.bal = bal; C.pl = pl; if (!L.length) return;
  x /= L.length; y /= L.length; z /= L.length;
  for (const b of L) { const B = sim.blocks[b]; for (let q = 0; q < 8; q++) { n.push(B.n[q]); X.push(B.gi + (q & 1) - x); Y.push(B.gj + ((q >> 1) & 1) - y); Z.push(B.gk + ((q >> 2) & 1) - z); } }
  C.n = Int32Array.from(n); C.X = Float32Array.from(X); C.Y = Float32Array.from(Y); C.Z = Float32Array.from(Z); C.o = [x, y, z]; C.L = L; C.vol = vol;
  // the boat's axes come from a few undamaged blocks near its middle
  C.refs = L.filter(b => !BT[sim.blocks[b].t].plane).sort((a, b) => { const A = sim.blocks[a], B = sim.blocks[b]; return Math.abs(A.gi + .5 - x) + Math.abs(A.gj + .5 - y) + Math.abs(A.gk + .5 - z) - Math.abs(B.gi + .5 - x) - Math.abs(B.gj + .5 - y) - Math.abs(B.gk + .5 - z); }).slice(0, 5);
  // a submarine is one long smooth body, not a stack of cubes: the faces that lead and trail as it goes ahead count for little
  if (bal.length && (pl.length || L.some(b => sim.blocks[b].bt.crush || sim.blocks[b].mat === 'phull'))) for (const b of L) { const B = sim.blocks[b]; if (B._sl || B.aero !== 1) continue; B._sl = true; const k = B.bt.hull || B.bt.wt || B.form || B.bt.eng ? .13 : .3, F = B.cdF, T = B.cdR; B.cdF = [k, k, ...(F ? F.slice(2) : [1, 1, 1, 1])]; B.cdR = [k, k, ...(T ? T.slice(2) : [1, 1, 1, 1])]; }
  C.has = {trim: Naval.has(sim, 'trimctl', S.id), air: L.filter(b => sim.blocks[b].bt.air).length};
}
// net lift (kg) at a ballast setting: all the spare buoyancy when empty, neutral at half, E heavy when full. Gentle round neutral.
const netOf = (u, W, E) => { if (u >= .5) return -E * (2 * u - 1); const q = 1 - 2 * u, e = Math.min(E, W); return (W - e) * q * q * q + e * q; };
const fillOf = (N, W, E) => { let a = 0, b = 1; for (let k = 0; k < 16; k++) { const m = (a + b) / 2; if (netOf(m, W, E) > N) a = m; else b = m; } return (a + b) / 2; };
const A4 = [new Float64Array(5), new Float64Array(5), new Float64Array(5), new Float64Array(5)];
function solve4(A, out) {
  for (let i = 0; i < 4; i++) {
    let p = i; for (let r = i + 1; r < 4; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-9) return false; const t = A[i]; A[i] = A[p]; A[p] = t;
    for (let r = 0; r < 4; r++) if (r !== i) { const f = A[r][i] / A[i][i]; if (f) for (let c = i; c < 5; c++) A[r][c] -= f * A[i][c]; }
  }
  for (let i = 0; i < 4; i++) out[i] = A[i][4] / A[i][i];
  return true;
}
const _s = new Float64Array(4);

function boat(sim, sid, S, dt) {
  const C = S.sub || (S.sub = {u: 0, N: null, air: 1, I: 0, Ip: 0, hold: false, zt: 0, k: 0, tb: -1}), G = sst(sim), blocks = sim.blocks;
  if (sim.time - C.tb > .25 || sim.time < C.tb || C.tb < 0) { C.tb = sim.time; rebuild(sim, S, C); }
  if (!C.nb || !C.refs.length) return;
  if (!sim.awakeS[sid]) { C.asleep = true; return; }
  if (G.base.length < sim.nvol.length) { const b = new Float64Array(sim.nvol.length), w = new sim.nvol.constructor(sim.nvol.length).fill(NaN); if (G.wr) { b.set(G.base); w.set(G.wr); } G.base = b; G.wr = w; }
  const {n, X, Y, Z} = C, cnt = n.length, base = G.base, wr = G.wr, nvol = sim.nvol, nm = sim.nm, px = sim.px, py = sim.py, pz = sim.pz, vx = sim.vx, vy = sim.vy, vz = sim.vz;
  // the tanks' own volume first (what the core would do after this hook, which would undo the sharing out below)
  if (C.can) for (const b of C.bal) { const B = blocks[b]; if (!B.dead) B.balFill = clamp(C.u + (C.u > .02 ? .18 * (C.tf || 0) * Math.sign(B.gi + .5 - C.o[0] - (C.mX || 0)) : 0), 0, 1); }
  else for (const b of C.bal) blocks[b].balFill = 0;
  for (const b of C.L) { const B = blocks[b]; if (B.dead) continue; const f = 1 - (1 - (B.flood || 0)) * (1 - (B.balFill || 0)); if (f === B._ff) continue; B._ff = f; const v = (B.vol0 || 0) / 8 * (1 - f); for (let j = 0; j < 8; j++) nvol[B.n[j]] = v; }
  // axes
  let fx = 0, fy = 0, fz = 0, ux = 0, uy = 0, uz = 0;
  for (const b of C.refs) { if (blocks[b].dead) continue; sim.basis(b); const o = b * 9, A = sim.bax; fx += A[o]; fy += A[o + 1]; fz += A[o + 2]; ux += A[o + 3]; uy += A[o + 4]; uz += A[o + 5]; }
  let l = Math.hypot(fx, fy, fz); if (l < 1e-6) return; fx /= l; fy /= l; fz /= l;
  l = ux * fx + uy * fy + uz * fz; ux -= l * fx; uy -= l * fy; uz -= l * fz; l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
  const rx = fy * uz - fz * uy, ry = fz * ux - fx * uz, rz = fx * uy - fy * ux;
  // everything about the boat in one pass. nvol is what the core and the float module left there, unless it's still what
  // this wrote last frame: then the real figure is the one kept in base
  let M = 0, mX = 0, mY = 0, mZ = 0, cx = 0, cy = 0, cz = 0, Vx = 0, Vy = 0, Vz = 0, mXX = 0, mYY = 0, mZZ = 0, Lp = 0, Lr = 0, Ly = 0, hi = -1e9, lo = 1e9;
  let load = 0; for (const b of C.L) load += blocks[b]._lw || 0;   // sea water that has got inside is real weight on the blocks (the float module's)
  let V = 0, bX = 0, bY = 0, bZ = 0, bXX = 0, bYY = 0, bZZ = 0, bXY = 0, bXZ = 0, bYZ = 0, wetV = 0;
  const sea = sim.seaAt(C.cx === undefined ? px[n[0]] : C.cx, C.cz === undefined ? pz[n[0]] : C.cz);
  for (let k = 0; k < cnt; k++) {
    const i = n[k], m = nm[i], x = X[k], y = Y[k], z = Z[k];
    if (nvol[i] !== wr[i]) base[i] = nvol[i];
    const v = base[i], a = vx[i], b = vy[i], c = vz[i], vf = a * fx + b * fy + c * fz, vu = a * ux + b * uy + c * uz, vr = a * rx + b * ry + c * rz, h = py[i];
    M += m; mX += m * x; mY += m * y; mZ += m * z; cx += m * px[i]; cy += m * h; cz += m * pz[i]; Vx += m * a; Vy += m * b; Vz += m * c;
    mXX += m * x * x; mYY += m * y * y; mZZ += m * z * z; Lp += m * (x * vu - y * vf); Lr += m * (y * vr - z * vu); Ly += m * (x * vr - z * vf);
    V += v; bX += v * x; bY += v * y; bZ += v * z; bXX += v * x * x; bYY += v * y * y; bZZ += v * z * z; bXY += v * x * y; bXZ += v * x * z; bYZ += v * y * z;
    const d = sea - h; wetV += v * (d >= .45 ? 1 : d <= -.05 ? 0 : (d + .05) / .5); if (h > hi) hi = h; if (h < lo) lo = h;
  }
  if (!(M > 1) || !(V > 1e-4)) return;
  mX /= M; mY /= M; mZ /= M; cx /= M; cy /= M; cz /= M; Vx /= M; Vy /= M; Vz /= M;
  const Vf = Vx * fx + Vy * fy + Vz * fz, Vu = Vx * ux + Vy * uy + Vz * uz, Vr = Vx * rx + Vy * ry + Vz * rz;
  const Jx = mXX - M * mX * mX, Jy = mYY - M * mY * mY, Jz = mZZ - M * mZ * mZ;
  const Ip = Math.max(1, Jx + Jy), Ir = Math.max(1, Jy + Jz), Iy = Math.max(1, Jx + Jz);
  const q = (Lp - M * (mX * Vu - mY * Vf)) / Ip, p = (Lr - M * (mY * Vr - mZ * Vu)) / Ir, yr = (Ly - M * (mX * Vr - mZ * Vf)) / Iy;   // nose up, roll right, turn right (rad/s)
  const pitch = Math.asin(clamp(fy, -1, 1)), roll = Math.atan2(-ry, uy);
  C.cx = cx; C.cz = cz;
  const g = sim.g, z = sim.water - cy, vd = -Vy, topD = sea - hi, wf = wetV / V, w = smoothT(.85, .99, wf), under = wf > .985 && topD > .25;

  // ---- ballast ----
  let units = 0, tank = 0, lostF = 0;
  for (const b of C.bal) { const B = blocks[b]; if (!B.dead) { units += B.bt.vol; tank += (B.vol0 || 0) * (B._ff || 0); } }
  // everything the hull would displace with no water in it. Watertight spaces may add to it, so it's measured, and remembered
  // per cubic metre of block: a flooding compartment must cost buoyancy, not quietly change what neutral means
  const kv = (V + tank) / Math.max(.1, C.vol); C.kV = Math.max(C.kV || 0, kv);
  const Vint = C.kV * C.vol, disp = RHO * Vint, M0 = M - load, W = disp - M0, E = Math.min(.6 * M0, .1 * disp), wetIn = Math.max(0, Vint - V - tank), leak = RHO * wetIn + load;
  // a boat with tanks enough to dive keeps some water in them even when "empty": it sits low and steady on the surface like a
  // submarine instead of bobbing about like a cork. An emergency blow empties the lot
  const Wr = units * CAP >= W + .6 * E ? Math.min(W, Math.max(RIDE * disp, 1.5 * E)) : W;
  const cap = units * CAP, foe = S.foe, player = sid === sim.player && !foe, I = sim.input, dead = player && sim.empT > 0;
  C.need = units ? W <= 0 ? -1 : cap < W + .6 * E ? Math.ceil((W + .6 * E - cap) / CAP) : 0 : 0;
  C.heavy = W <= 0 ? Math.ceil(-W / 800) : 0;
  let flood = false, blow = false, stick = 0, deep = null;
  if (foe) {
    stick = clamp(+foe.dive || 0, -1, 1);
    if (Number.isFinite(foe.depth)) { deep = foe.depth; if (deep <= .5) blow = C.u > 0; else if (!under && !C.hold) flood = true; }
  } else if (player && !dead) { flood = Naval.held('flood'); blow = Naval.held('blow'); stick = clamp(I.stickP !== undefined ? I.stickP : I.pitch || 0, -1, 1); if (Math.abs(stick) < .04) stick = 0; }
  if (S.subCmd) { flood = S.subCmd > 0; blow = S.subCmd < 0; }      // for tests and other modules: 1 flood, -1 blow
  const keep = (C.has.trim || deep !== null) && !dead, can = units > 0 && W > 0;
  if (C.N === null) C.N = Math.max(0, Wr);
  // a computer-run boat that was asleep down there wakes up trimmed
  if (C.asleep) { C.asleep = false; if (under && can) { C.u = .5; C.N = leak; C.hold = false; C.I = 0; } }
  if (can) {
    if (C.em) { blow = true; flood = false; if (wf < .8 || C.u <= 0 && topD < 0) C.em = false; }
    const Emax = Math.max(1, E), slew = dt * Math.max(2.5 * Emax, C.em || !under ? W / 1.2 : 0);
    // keeper: once you let go of the tanks under water it holds the depth you'd coast to
    if (flood || blow || !keep) C.hold = false;
    else if (!C.hold && under) { C.hold = true; C.grab = 4; C.I = clamp(C.I, -.5, .5); }
    else if (C.hold && wf < .7) C.hold = false;
    let want;
    if (C.hold) {
      // let go of the stick and it first stops rising or sinking, then holds the depth it stopped at
      if (stick) C.grab = 4; else if (deep !== null) { C.zt = deep; C.grab = 0; } else if (C.grab > 0 && Math.abs(vd) < .1) C.grab = 0;
      if (C.grab > 0) { C.zt = z; C.grab -= stick ? 0 : dt; }
      // keep the top of the boat under the swell and the keel off the sea bed
      const zTop = hi - cy + .8 + (sim._seaA || 0) * .7, zBed = sim.water - sim.terrain.h(cx, cz) - (cy - lo) - 1.5; C.zt = Math.max(Math.min(C.zt, zBed), zTop);
      const e = C.zt - z, free = stick || C.grab > 0, vs = stick ? vd : clamp(e * .6, -1.7, 1.7), acc = (vs - vd) * 1.6 + .6 * vs;
      if (!free && Math.abs(e) < 3) C.I = clamp(C.I + clamp(e, -1, 1) * .22 * dt, -1.5, 1.5);
      // water that has got in is pumped against, as far as the tanks go
      want = -M * (acc + C.I) / g + leak; want = clamp(want, -E, Math.min(Wr, 2 * E + leak)); C.err = e;
    } else {
      const u0 = C.u;
      if (flood) C.u = Math.min(1, C.u + dt / T_FLOOD);
      else if (blow) C.u = Math.max(0, C.u - dt / (C.em ? T_EM : T_BLOW / (1 + .5 * Math.min(3, C.has.air))));
      else if (Math.abs(C.u - .5) < .06) C.u += clamp(.5 - C.u, -dt * .05, dt * .05);   // let go near neutral and it settles there
      if (player && (u0 < .02 && flood && !C.saidD)) { C.saidD = true; Naval.emit(sim, 'dive', [cx, cy, cz], {sid, mine: true}); }
      if (C.u <= 0) C.saidD = false;
      want = netOf(C.u, C.em ? Math.min(W, Wr * 1.4) : Wr, E);
      // under water the air can only throw her up so hard (at the surface she floats on all of it)
      const T = C.em ? Math.min(W, Wr * 1.4) : Wr; want = Math.min(want, T + (Math.min(T, (C.em ? 2.2 : .9) * M + leak) - T) * w); C.err = 0;
    }
    want = Math.max(want, W - cap);
    C.N += clamp(want - C.N, -slew, slew);
    if (C.hold) C.u = fillOf(C.N, Wr, E);
    if (blow && C.u > 0 && (C.bt = (C.bt || 0) - dt) <= 0) { C.bt = C.em ? .12 : .5; if (!C.wasBlow) Naval.emit(sim, 'blow', [cx, cy, cz], {sid, em: C.em ? 1 : 0}); bubbles(sim, C, C.em ? 5 : 2); }
    C.wasBlow = blow && C.u > 0;
  } else { C.N = W; C.hold = false; }
  // the flasks refill at the surface, or through a snorkel
  if ((!under && !C.em || S.snorkOK) && C.air < 1) C.air = Math.min(1, C.air + dt / T_AIR);

  // ---- where the lift goes: enough of it, and in the right place to hold her level ----
  const share = can ? clamp(1 - C.N / Math.max(1, W), 0, 1.5) : 0, gg = smoothT(.25, .65, share);
  const R = Math.max(.02 * V, (M0 + C.N) / RHO - wetIn);      // cubic metres that should be left holding her up
  let tp = 0;                                                    // the pitch being asked for
  const way = Math.abs(Vf);
  if (stick) tp = -stick * (way > 1.2 && C.pl.length ? 28 : 8) * DEG;
  else if (C.hold && way > 2.5 && Math.abs(C.err) > 2) tp = -Math.sign(C.err) * Math.min(12, (Math.abs(C.err) - 2) * 3) * DEG * Math.sign(Vf);
  C.tp = (C.tp || 0) + clamp(tp - (C.tp || 0), -dt * .35, dt * .35); tp = C.tp;
  if (can && share > .001) {
    let fa = units * .2 * 12; for (const b of C.bal) if (!blocks[b].dead) fa += .6 * 12 * blocks[b].bt.vol * Math.abs(blocks[b].gi + .5 - C.o[0] - mX);   // m³·m the tanks can move fore and aft
    const nx = bX / V - mX, ny = bY / V - mY, nz = bZ / V - mZ, RW = R * RHO * g;
    let ax = 0, az = 0;
    if (keep || stick) {
      if (keep && !stick) C.Ip = clamp(C.Ip + (tp - pitch) * .25 * dt * w, -.4, .4);
      ax = Ip * (1.2 * (tp - pitch) - 1.6 * q + C.Ip) / RW;
      if (keep) az = clamp(Ir * (1.2 * roll + 1.2 * p) / RW, -.35, .35);
    }
    const lim = fa / Math.max(.1, R), dx = clamp(ax - nx, -lim, lim), dy = clamp(clamp(ny, .3, .6) - ny, -1.2, 1.2), dz = clamp(az - nz, -1.2, 1.2);
    const Tx = mX + nx + gg * dx, Ty = mY + ny + gg * dy, Tz = mZ + nz + gg * dz;
    C.tf = clamp(-(ax * R) / fa, -1, 1) * gg;
    const A = A4; A[0][0] = V; A[0][1] = A[1][0] = bX; A[0][2] = A[2][0] = bY; A[0][3] = A[3][0] = bZ; A[1][1] = bXX + 1e-6; A[2][2] = bYY + 1e-6; A[3][3] = bZZ + 1e-6; A[1][2] = A[2][1] = bXY; A[1][3] = A[3][1] = bXZ; A[2][3] = A[3][2] = bYZ;
    A[0][4] = V - R; A[1][4] = bX - R * Tx; A[2][4] = bY - R * Ty; A[3][4] = bZ - R * Tz;
    if (solve4(A, _s)) {
      const a = _s[0], b = _s[1], c = _s[2], d = _s[3];
      for (let k = 0; k < cnt; k++) { const i = n[k]; let L = a + b * X[k] + c * Y[k] + d * Z[k]; L = L < -1 ? -1 : L > 2.5 ? 2.5 : L; nvol[i] = base[i] * (1 - L); wr[i] = nvol[i]; }
      C.on = true;
    }
  } else if (C.on) { C.on = false; for (let k = 0; k < cnt; k++) { const i = n[k]; nvol[i] = base[i]; wr[i] = NaN; } }
  C.can = can; C.mX = mX;

  // ---- dive planes ----
  for (const b of C.pl) {
    const B = blocks[b]; if (B.dead) continue;
    const arm = B.gi + .5 - C.o[0] - mX, sg = (Math.abs(arm) < .8 ? 1 : Math.sign(arm)) * (Vf < -.4 ? -1 : 1);
    const cmd = stick || keep ? clamp(2.4 * (tp - pitch) - 1.3 * q, -1, 1) : clamp(-.9 * pitch - .9 * q, -.6, .6);
    B.def += clamp((dead ? 0 : cmd * .42 * sg) - B.def, -dt * 1.6, dt * 1.6);
  }

  // ---- the water round a submerged hull ----
  // The engine damps every rise and fall as if waves were made, which a hull well under doesn't do: give most of that back
  // (never all of it), damp roll and yaw, and let the hull's own lift carry it the way it points.
  if (w > 0) {
    const kw = w * dt, vyb = Vy * 4 * kw * (C.hold || stick || C.em ? .85 : .5);
    const lift = Math.min(.4, .13 * way * kw), kn = -Vu * lift, ks = -Vr * Math.min(.4, .16 * way * kw);
    const dp = q * 2 * kw, dr = -p * 1.4 * kw, dy = -yr * .5 * kw;
    const ex = ux * kn + rx * ks, ey = uy * kn + ry * ks + vyb, ez = uz * kn + rz * ks;
    for (let k = 0; k < cnt; k++) {
      const i = n[k], x = X[k] - mX, y = Y[k] - mY, zz = Z[k] - mZ, f = -dp * y - dy * zz, u = dp * x - dr * zz, r = dr * y + dy * x;
      vx[i] += ex + f * fx + u * ux + r * rx; vy[i] += ey + f * fy + u * uy + r * ry; vz[i] += ez + f * fz + u * uz + r * rz;
    }
  }
  S.under = under;
  // more water in her than the tanks can ever lift: she's lost
  if (can && S.fl && leak > Wr * 1.4 && wf > .8) { C.lost = (C.lost || 0) + dt; if (C.lost > 3 && !S.sinking) { S.sinking = S.fl.doomed = true; S.fl.doomT = sim.time; Naval.emit(sim, 'sinking', [cx, cy, cz], {sid, mine: player}); } if (C.lost > 9 && !S.sunk) { S.sunk = true; Naval.emit(sim, 'sunk', [cx, cy, cz], {sid, mine: player}); if (player && sim === Naval.app.sim) Fight.wrecked('sunk'); } } else C.lost = 0;
  C.z = z; C.vd = vd; C.M = M; C.W = W; C.E = E; C.flooded = leak / 1000; C.Wr = Wr; C.pitch = pitch; C.roll = roll; C.Vf = Vf; C.topD = topD; C.under = under; C.wf = wf; C.units = units; C.keep = keep; C.ho = hi - cy;
}
function bubbles(sim, C, k) {
  for (const b of C.bal) for (let j = 0; j < k; j++) {
    if (sim.blocks[b].dead || Math.random() < .3) continue; sim.basis(b); const o = b * 3, x = sim.bc[o] + (Math.random() - .5) * 1.6, y = sim.bc[o + 1] + (Math.random() - .5), zz = sim.bc[o + 2] + (Math.random() - .5) * 2.4;
    if (sim.depthAt(x, y, zz) > 0) sim.puff(x, y, zz, 'gas', (Math.random() - .5) * 2 + sim.vel[0] * .5, 1.5 + Math.random() * 2.5, (Math.random() - .5) * 2 + sim.vel[2] * .5, k > 3 ? .8 + Math.random() * .8 : .35 + Math.random() * .4, 1 + Math.random());
    else sim.puff(x, y + .5, zz, 'splash', (Math.random() - .5) * 3, 3 + Math.random() * 3, (Math.random() - .5) * 3, .5, .8);
  }
}

// ---------- pressure ----------
// what a block holds to. Hollow blocks crush; solid ones and open fittings have nothing in them to squeeze.
// Weapons built into the hull (tubes, launch cells) are as strong as the pressure hull.
function limOf(B) {
  if (B._cr !== undefined) return B._cr;
  const bt = B.bt; let v = Infinity;
  if (bt.crush) v = bt.crush; else if (B.mat === 'phull') v = 260; else if (B.mat === 'hull' || B.mat === 'hhull' || B.mat === 'stealth') v = SOFT; else if (bt.unsink || B.t === 'foam' || B.mat === 'foam') v = 200;
  else if (bt.wpn && bt.wt) v = 260;
  else if (bt.wt || (B.vol0 || 0) >= .6) v = SOFT;
  return B._cr = v;
}
function pressure(sim, sid, S, dt) {
  const K = S.press || (S.press = {t: 0, lim: Infinity, r: 0, cr: 0, acc: 0});
  K.cr -= dt; if ((K.t -= dt) > 0) return; const step = .25; K.t = step;
  let lim = Infinity, worst = 0; const over = [];
  for (const b of S.blocks) {
    const B = sim.blocks[b]; if (B.dead) continue; const L = limOf(B); if (L === Infinity || (B.flood || 0) > .6) continue;   // already full of sea: nothing left to crush
    if (L < lim) lim = L; const i = B.n[0], j = B.n[7], d = sim.water - (sim.py[i] + sim.py[j]) / 2, r = d / L; if (r > worst) worst = r; if (r > 1.04) over.push(b, r);
  }
  K.lim = lim; K.r = worst;
  if (worst > .92 && K.cr <= 0) {
    K.cr = clamp(5 - (worst - .92) * 25, .8, 5) * (.7 + .6 * Math.random()); const b = over.length ? over[2 * Math.floor(Math.random() * over.length / 2)] : S.blocks[0];
    Naval.emit(sim, 'crush', Naval.pos(sim, b), {k: 'creak', v: clamp((worst - .92) * 3, .15, 1), sid});
    if (sid === sim.player && !K.said) { K.said = true; Naval.toast('The hull is creaking: ' + (lim > SOFT ? 'come up' : 'only pressure hull goes deeper than ' + SOFT + ' m')); }
  }
  if (worst < .8) K.said = false;
  if (!over.length || invin(sim, sid)) { K.acc = 0; return; }
  // a few seconds of grace at the limit, then plates go one at a time, faster the deeper she is
  K.acc += step * (.12 + (worst - 1.04) * 5); let guard = 0;
  while (K.acc >= 1 && guard++ < 4) {
    K.acc -= 1; const j = 2 * Math.floor(Math.random() * over.length / 2), b = over[j], r = over[j + 1], B = sim.blocks[b]; if (B.dead) continue;
    const at = Naval.pos(sim, b), leak = clamp(.25 + (r - 1) * .8, .25, 1);
    sim.hurt(b, 1.2 + (r - 1) * 5, {by: '', k: 'crush'});
    if (!B.dead) { if (Naval.floodAt) Naval.floodAt(sim, b, leak); else B.flood = Math.min(1, (B.flood || 0) + leak); }
    Naval.emit(sim, 'crush', at, {k: 'buckle', v: clamp(.4 + (r - 1), .4, 1), sid});
    for (let k = 0; k < 6; k++) sim.puff(at[0], at[1], at[2], 'gas', (Math.random() - .5) * 4, 1 + Math.random() * 3, (Math.random() - .5) * 4, .4, 1);
  }
}

// ---------- masts: periscope and snorkel ----------
function masts(sim, sid, S, dt) {
  const move = (b, max, up, min) => {
    const B = sim.blocks[b]; if (B.dead) return -1e9; const p = Naval.pos(sim, b), dir = [0, 0, 0]; sim.localDir(b, 0, 1, 0, dir);
    const need = (sim.water > -1e8 ? sim.seaAt(p[0], p[2]) + 1.1 : -1e9) - p[1] - .5, want = up ? clamp(need, min, max) : 0;
    B.mast = (B.mast || 0) + clamp(want - (B.mast || 0), -dt * 3.5, dt * 3.5);
    const h = .55 + B.mast; return [p[0] + dir[0] * h, p[1] + dir[1] * h, p[2] + dir[2] * h, need];
  };
  S.scope = null; for (const b of Naval.parts(sim, 'peri', sid)) { const t = move(b, PERI, S.periUp, 1.5); if (!S.scope) S.scope = t; }
  let ok = false; const go = S.under;
  for (const b of Naval.parts(sim, 'snork', sid)) {
    const B = sim.blocks[b], t = move(b, SNORK, go && (B._nd === undefined || B._nd < SNORK + 1.5), 0); B._nd = t[3];
    if (go && B.mast > .2 && sim.depthAt(t[0], t[1], t[2]) < -.1) {
      ok = true; const v = Naval.body(sim, sid); if (v && Math.hypot(v.v[0], v.v[2]) > 2 && Math.random() < dt * 14) sim.puff(t[0], sim.seaAt(t[0], t[2]) + .05, t[2], 'splash', v.v[0] * .2 + (Math.random() - .5), 1 + Math.random(), v.v[2] * .2 + (Math.random() - .5), .3, .6);
    }
  }
  S.snorkOK = ok;
}
// combustion and jet engines need air: wholly under water without a snorkel, they stop
const gasping = (sim, sid) => { const S = sim.structs[sid]; return !!S && !!S.wet && !S.snorkOK; };
const wrap = (name, list, off) => {
  const f = Sim.prototype[name]; if (!f) return;
  Sim.prototype[name] = function (dt) {
    let held = null;
    for (const x of list(this)) if (x && !x.blown && gasping(this, x._sid)) { x.blown = true; (held || (held = [])).push(x); }
    try { return f.call(this, dt); } finally { if (held) for (const x of held) { x.blown = false; off(x); } }
  };
};
wrap('iceFrame', s => s.ices.map(b => { const E = s.blocks[b].ice; if (E) E._sid = s.blocks[b].sid; return E; }), E => { E.thr = E.thrW = 0; });
wrap('jetFrame', s => s.engines.map(e => { if (e.jet) e.jet._sid = s.blocks[e.b].sid; return e.jet; }), () => {});
Naval.on('engine', (sim, e, B, dt) => { if (e.type === 'jet' && gasping(sim, B.sid)) return Math.max(0, e.level - dt); });

// ---------- every frame ----------
Naval.on('frame', (sim, dt) => {
  if (!(dt > 0)) return;
  const wet = sim.water > -1e8 && sim.g > 0, P = Naval.st(sim).parts, done = new Set(), kinds = [];
  for (let sid = 1; sid < sim.structs.length; sid++) { const S = sim.structs[sid]; if (S && S.ghost) S.periUp = !!(S.nv && S.nv.pu === 1); else if (mineOrFoe(sim, sid)) kinds.push(sid); }
  if (wet) for (const f of ['bal', 'plane']) for (const b of P[f] || []) { const B = sim.blocks[b]; if (!B.dead && !done.has(B.sid) && mineOrFoe(sim, B.sid)) { done.add(B.sid); boat(sim, B.sid, sim.structs[B.sid], dt); } }
  for (const sid of kinds) {
    const S = sim.structs[sid]; if (!wet) { S.under = S.wet = false; S.snorkOK = false; if (P.peri) masts(sim, sid, S, dt); continue; }
    const o = Naval.body(sim, sid); if (!o) continue;
    S.wet = o.hi < sim.seaAt(o.c[0], o.c[2]) - .1; if (!done.has(sid)) S.under = S.wet;
    if (P.peri || P.snork) masts(sim, sid, S, dt);
    if (sim.water - o.lo > SOFT * .8) pressure(sim, sid, S, dt); else if (S.press) S.press.r = 0;
  }
});
Naval.on('level', (s, B) => {
  if (B.bt.plane) return Math.round(16 + clamp(B.def / .42, -1, 1) * 15);
  if (B.bt.bal) return Math.round((B.balFill || 0) * 31);
  if (B.bt.peri || B.bt.snork) return Math.round(clamp((B.mast || 0) / PERI, 0, 1) * 31);
});
Naval.on('ghostLevel', (sim, B, b, lv) => {
  if (B.bt.plane) B.def = (lv - 16) / 15 * .42; else if (B.bt.bal) B.balFill = lv / 31; else if (B.bt.peri || B.bt.snork) B.mast = lv / 31 * PERI;
});
Naval.on('presence', (sim, nv) => { const S = sim.structs[sim.player]; if (S && S.periUp) nv.pu = 1; });

// ---------- controls ----------
const mine = s => s.structs[s.player], hasSub = s => Naval.has(s, 'bal') && s.water > -1e8 && s.g > 0;
const cantDive = s => { const C = mine(s) && mine(s).sub; return C && (C.heavy ? 'Too heavy to float: add about ' + C.heavy + ' more hull block' + (C.heavy > 1 ? 's' : '') : C.need > 0 ? 'Needs about ' + C.need + ' more ballast tank' + (C.need > 1 ? 's' : '') + ' to dive' : ''); };
Naval.action({id: 'flood', label: 'Dive', key: 'BracketRight', cap: ']', hold: true, when: hasSub, press: s => { const t = cantDive(s); if (t) Naval.toast(t); }, badge: s => { const C = mine(s).sub; return C ? Math.round(C.u * 100) + '%' : ''; }});
Naval.action({id: 'blow', label: 'Rise', key: 'BracketLeft', cap: '[', hold: true, when: hasSub});
Naval.action({id: 'eblow', label: 'Emergency blow', key: 'Backspace', cap: '⌫', when: s => hasSub(s) && Naval.has(s, 'air'), badge: s => { const C = mine(s).sub; return C && C.air < 1 ? Math.round(C.air * 100) + '%' : ''; }, press: s => {
  const S = mine(s), C = S.sub; if (!C) return;
  if (C.air < 1) return Naval.toast(C.under ? 'Air flasks are empty: they refill at the surface' : 'Air flasks are refilling');
  if (!C.under && C.u <= .05) return Naval.toast('Already on the surface');
  C.em = true; C.air = 0; C.hold = false; C.wasBlow = false; C.bt = 0;
}});
Naval.action({id: 'peri', label: 'Periscope', key: 'F7', cap: 'F7', when: s => Naval.has(s, 'peri'), on: s => !!mine(s).periUp, press: s => { if (Scope.on) Scope.close(); else Scope.open(s); }});

// ---------- the periscope view ----------
const Scope = {
  on: false, zoom: 1.5, Z: [1.5, 3, 6, 12], sim: null,
  open(s) {
    const S = mine(s), t = S && S.scope; if (!t) return;
    const deep = t[3] - PERI; if (deep > 0) { Naval.toast('Too deep for the periscope: come up ' + Math.ceil(deep) + ' m'); return; }
    const cam = Naval.cam, app = Naval.app, fr = s.frame; this.el();
    this.on = true; this.sim = s; S.periUp = true; this.zoom = 1.5; this.save = {yaw: cam.yaw, pitch: cam.pitch, chase: app.chase};
    this.yaw = fr ? Math.atan2(fr[2], fr[0]) : cam.yaw + Math.PI; this.pitch = 0; app.chase = false; cam.ryaw = 0; cam.pitch = .3; this.cy = cam.yaw; this.cp = cam.pitch;
  },
  close() {
    if (!this.on) return; this.on = false; const S = this.sim && mine(this.sim); if (S) S.periUp = false;
    const cam = Naval.cam, sv = this.save; cam.pitch = sv.pitch; cam.yaw = sv.yaw; Naval.app.chase = sv.chase; cam.ryaw = 0;
    if (this.box) this.box.hidden = true; if (Naval.view.applyView) Naval.view.applyView();
  },
  step(d) { const k = clamp(this.Z.indexOf(this.zoom) + d, 0, this.Z.length - 1); this.zoom = this.Z[k]; },
  el() {
    if (this.box) { this.box.hidden = false; return; }
    const css = document.createElement('style'); css.textContent = `#scopeV { position: absolute; inset: 0; pointer-events: none; } #scopeV canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
#scopeV .zb { position: absolute; right: 14px; top: 50%; display: flex; flex-direction: column; gap: 8px; transform: translateY(-70%); } #scopeV .zb button { pointer-events: auto; width: 46px; height: 46px; border-radius: 50%; border: 1px solid rgba(141,232,180,.5); background: rgba(8,20,16,.75); color: #8de8b4; font: 600 20px var(--f-mono); }`;
    document.head.appendChild(css);
    const box = this.box = document.createElement('div'); box.id = 'scopeV'; box.innerHTML = '<canvas aria-hidden="true"></canvas><div class="zb"><button aria-label="Zoom in">+</button><button aria-label="Zoom out">−</button><button aria-label="Lower the periscope">×</button></div>';
    const cv = document.getElementById('cv'); cv.after(box); this.cv = box.firstChild; const b = box.querySelectorAll('button');
    [() => this.step(1), () => this.step(-1), () => this.close()].forEach((f, i) => b[i].addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); f(); }));
    cv.addEventListener('wheel', e => { if (!this.on) return; e.preventDefault(); e.stopImmediatePropagation(); if (performance.now() - (this.wt || 0) < 140) return; this.wt = performance.now(); this.step(e.deltaY < 0 ? 1 : -1); }, {passive: false, capture: true});
  },
  camera(c, s) {
    const S = mine(s), t = S && S.scope, cam = Naval.cam;
    if (!Array.isArray(t) || s !== this.sim || !S.periUp) { this.close(); return false; }
    // dragging turns the scope (finer when zoomed in); the chase camera stays where it was
    this.yaw += (cam.yaw - this.cy) / this.zoom * 1.5; this.pitch = clamp(this.pitch - (cam.pitch - this.cp) / this.zoom * 1.5, -.35, .6); cam.yaw = this.cy; cam.pitch = this.cp;
    const v = Naval.view; if (v.applyView) v.applyView();
    c.fov = 2 * Math.atan(Math.tan(c.fov * Math.PI / 360) / this.zoom) * 180 / Math.PI; c.updateProjectionMatrix();
    c.up.set(0, 1, 0); c.position.set(t[0], t[1] + .1, t[2]); const cp = Math.cos(this.pitch); c.lookAt(t[0] + Math.cos(this.yaw) * cp, t[1] + .1 + Math.sin(this.pitch), t[2] + Math.sin(this.yaw) * cp);
    this.draw(c, s, t); return true;
  },
  draw(c, s, t) {
    const cv = this.cv, W = cv.clientWidth, H = cv.clientHeight, r = Math.min(2, devicePixelRatio || 1); if (!W) return;
    if (cv.width !== Math.round(W * r) || cv.height !== Math.round(H * r)) { cv.width = Math.round(W * r); cv.height = Math.round(H * r); }
    const x = cv.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, W, H);
    // the controls cover the bottom of the picture, so the scope's middle is where the camera looks, not the canvas's middle
    const shift = Naval.view.shift || 0, X0 = W / 2, Y0 = H / 2 - shift, R = Math.max(110, Math.min(W * .47, Y0 * .93));
    x.fillStyle = '#040807'; x.beginPath(); x.rect(0, 0, W, H); x.arc(X0, Y0, R, 0, Math.PI * 2, true); x.fill('evenodd');
    const g = x.createRadialGradient(X0, Y0, R * .72, X0, Y0, R); g.addColorStop(0, 'rgba(4,8,7,0)'); g.addColorStop(1, 'rgba(4,8,7,.85)'); x.fillStyle = g; x.beginPath(); x.arc(X0, Y0, R + 1, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(141,232,180,.8)'; x.fillStyle = '#8de8b4'; x.lineWidth = 1; x.beginPath(); x.moveTo(X0 - R * .8, Y0); x.lineTo(X0 - 12, Y0); x.moveTo(X0 + 12, Y0); x.lineTo(X0 + R * .8, Y0); x.moveTo(X0, Y0 - R * .5); x.lineTo(X0, Y0 - 12); x.moveTo(X0, Y0 + 12); x.lineTo(X0, Y0 + R * .72);
    for (let k = 1; k <= 8; k++) { const d = R * .09 * k, h = k % 2 ? 4 : 8; x.moveTo(X0 - 12 - d, Y0 - h); x.lineTo(X0 - 12 - d, Y0 + h); x.moveTo(X0 + 12 + d, Y0 - h); x.lineTo(X0 + 12 + d, Y0 + h); if (k < 7) { x.moveTo(X0 - h, Y0 + 12 + d); x.lineTo(X0 + h, Y0 + 12 + d); } } x.stroke();
    // bearings round the top: north is -z, as on the compass
    const brg = ((Math.atan2(Math.cos(this.yaw), -Math.sin(this.yaw)) * 180 / Math.PI) % 360 + 360) % 360, half = 26, ppd = R * 1.25 / (half * 2), yb = Y0 - R * .7;
    x.font = '600 12px monospace'; x.textAlign = 'center'; x.beginPath();
    for (let d = Math.ceil((brg - half) / 2) * 2; d <= brg + half; d += 2) { const a = X0 + (d - brg) * ppd, big = d % 10 === 0; x.moveTo(a, yb); x.lineTo(a, yb + (big ? 11 : 5)); if (big) x.fillText(String((d % 360 + 360) % 360).padStart(3, '0'), a, yb - 5); } x.stroke();
    x.beginPath(); x.moveTo(X0, yb + 14); x.lineTo(X0 - 5, yb + 22); x.lineTo(X0 + 5, yb + 22); x.fill();
    x.font = '600 15px monospace'; x.fillText(String(Math.round(brg) % 360).padStart(3, '0') + '°   ×' + this.zoom, X0, Y0 + R * .85);
    if (s.depthAt(t[0], t[1], t[2]) > -.15) { x.fillStyle = '#ffb02e'; x.fillText(t[3] > PERI ? 'TOO DEEP: COME UP ' + Math.ceil(t[3] - PERI) + ' m' : 'RAISING', X0, Y0 - R * .3); }
  },
};

// ---------- the camera under water ----------
// Below with the boat, above when she's up, and never in the band where the waves wash over the lens.
let camUnder = false;
// one you can walk around in: a control room with windows, a bulkhead with a doorway, and an engine room (game/up/85-aboard.js)
PRESETS.walksub = {n: 'Walk-in submarine', make() {
  const f = P();
  for (let i = -6; i <= 5; i++) {
    f.box('phull', i, i, -1, -1, -1, 1).box('phull', i, i, 2, 2, -1, 1);
    for (const k of [-2, 2]) { f.box('phull', i, i, 0, 1, k, k); if (i % 2 || i === -6) f('phull', i, -1, k)('phull', i, 2, k); }
  }
  for (const i of [2, 4]) for (const k of [-2, 2]) f('bglass', i, 1, k);                  // windows
  f.box('phull', 6, 6, 0, 1, -1, 1).box('phull', -7, -7, 0, 1, -1, 1);                    // the ends of the rooms
  f.box('bulkhead', -1, -1, 0, 1, -1, -1).box('bulkhead', -1, -1, 0, 1, 1, 1);            // the doorway is between them
  // control room: the helm up front, sonar and depth keeper either side
  f('hatch', 3, 2, 0, 1);                                                                 // up to the deck
  f('conn', 5, 0, 0)('sonar', 5, 0, -1)('trimctl', 5, 0, 1);
  // engine room: air, pumps
  f('airflask', -6, 0, -1)('airflask', -6, 0, 1)('pump', -3, 0, -1)('pump', -3, 0, 1);
  // ballast fore and aft of the rooms, then the bow with its tubes and the tail
  for (const [i, e] of [[7, 8], [-8, -9]]) { f.box('bballast', i, i, 0, 0, -1, 1)('bballast', i, 1, 0); f('phull', i, 1, -1)('phull', i, 1, 1); f('phull', e, 0, 0)('phull', e, 1, 0); }
  f('nose', 9, 0, 0)('nose', 9, 1, 0)('torptube', 8, 0, 1)('torptube', 8, 0, -1);
  f('taper', -9, 0, 1, 2)('taper', -9, 0, -1, 2)('taper', -10, 1, 0, 2)('pumpjet', -10, 0, 0)('pumpjet', -9, 1, 1)('pumpjet', -9, 1, -1);
  // the sail
  f.box('phull', 0, 2, 3, 3, 0, 0)('phull', 1, 4, 0)('phull', 0, 4, 0)('periscope', 1, 5, 0);
  for (const k of [-2, 2]) f('diveplane', 7, 0, k)('diveplane', -8, 0, k);
  f('rudder', -9, 2, 0, 2)('rudder', -9, -1, 0, 2);
  return f.cells();
}};
Naval.on('camera', (c, s, app, dt) => {
  if (Scope.on && Scope.camera(c, s)) return;
  if (!(s.water > -1e8) || app.cockpit) return;
  const o = Naval.body(s, s.player); if (!o) return;
  const p = c.position, h = s.seaAt(p.x, p.z), up = .7 + (s._seaA || 0) * .15, dn = 1.1 + (s._seaA || 0) * .15, top = s.seaAt(o.c[0], o.c[2]) - o.hi; let y = p.y;
  {
    if (top > (camUnder ? .2 : .9)) { camUnder = true; y = Math.min(y, h - dn); }
    else if (camUnder || p.y < h + up) { const low = p.y < h - dn - (camUnder ? 0 : 1); camUnder = low; y = low ? Math.min(y, h - dn) : Math.max(y, h + up); }
  }
  if (y === p.y) return;
  const gh = s.ground ? s.terrain.h(p.x, p.z) + .6 : -1e9; p.y = Math.max(y, gh); const m = Naval.cam; c.lookAt(m.tx, m.ty, m.tz);
});

// ---------- depth HUD ----------
const Hud = {el: null, f: {}};
function hudBuild() {
  const css = document.createElement('style'); css.textContent = `#subHud { position: absolute; left: 12px; top: 118px; width: 158px; box-sizing: border-box; background: rgba(13,17,21,.74); border-left: 3px solid #4fd1c5; padding: 7px 9px; pointer-events: none; font: 500 12px/1.45 var(--f-mono); color: var(--text); font-variant-numeric: tabular-nums; }
#subHud div { display: flex; justify-content: space-between; } #subHud small { color: var(--dim); font-size: 11px; } #subHud b { font-weight: 600; } #subHud .big b { font-size: 21px; line-height: 1.15; }
#subHud .bar { display: block; position: relative; height: 9px; margin: 4px 0 5px; background: rgba(255,255,255,.1); border-radius: 2px; overflow: hidden; } #subHud .bar i { position: absolute; left: 0; top: 0; bottom: 0; background: #4d9fc9; } #subHud .bar u { position: absolute; left: 50%; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--text); }
#subHud p { margin: 5px 0 0; color: var(--amber); font-weight: 600; } #subHud p.bad { color: var(--danger); } #subHud p:empty { display: none; }
@media (max-width: 520px) { #subHud { width: 138px; font-size: 11px; padding: 5px 7px; } }`;
  document.head.appendChild(css); const e = Hud.el = document.createElement('div'); e.id = 'subHud'; e.hidden = true;
  e.innerHTML = '<div class="big"><small>Depth</small><b data-k="z"></b></div><div><small>Rate</small><b data-k="v"></b></div><div data-k="bl"><small>Ballast</small><b data-k="u"></b></div><span class="bar" data-k="bar"><i></i><u></u></span><div><small>Sea bed</small><b data-k="bed"></b></div><div data-k="tl"><small>Test depth</small><b data-k="t"></b></div><p data-k="msg" aria-live="polite"></p>';
  const ref = document.getElementById('hud'); (ref ? ref.parentNode : document.body).insertBefore(e, ref ? ref.nextSibling : null);
  for (const x of e.querySelectorAll('[data-k]')) Hud.f[x.dataset.k] = x;
}
const setT = (e, t) => { if (e.textContent !== t) e.textContent = t; };
function testDepth(sim, S) { let l = Infinity; for (const b of S.blocks) { const B = sim.blocks[b]; if (!B.dead && !((B.flood || 0) > .6)) l = Math.min(l, limOf(B)); } return l; }
Naval.on('hud', (s) => {
  if (!Hud.el) hudBuild(); const S = mine(s), f = Hud.f, wet = s.water > -1e8 && s.g > 0, C = S && S.sub, sub = wet && Naval.has(s, 'bal'), show = !!S && wet && !(Naval.app && Naval.app.scene === 'leo') && (sub || !!S.wet);
  Hud.el.hidden = !show; if (!show) return;
  // sit under the main read-outs however many rows they take
  // (Naval.dock in the core places this panel)
  const c = s.com, z = s.water - c[1], v = s.vel[1], bed = c[1] - s.terrain.h(c[0], c[2]), K = S.press; if ((Hud.n = (Hud.n || 0) + 1) % 5 === 1) Hud.lim = testDepth(s, S);
  setT(f.z, (z > .05 ? z.toFixed(z < 100 ? 1 : 0) : '0.0') + ' m'); setT(f.v, (Math.abs(v) < .05 ? '' : v > 0 ? '▲ ' : '▼ ') + Math.abs(v).toFixed(1) + ' m/s');
  setT(f.bed, bed > 500 ? '—' : Math.max(0, bed).toFixed(0) + ' m below'); f.tl.hidden = !(Hud.lim < 1e4); if (Hud.lim < 1e4) setT(f.t, Hud.lim + ' m');
  f.bl.hidden = f.bar.hidden = !sub;
  if (sub && C) { setT(f.u, C.hold ? 'HOLD ' + C.zt.toFixed(0) + ' m' : Math.abs(C.u - .5) < .02 ? 'neutral' : Math.round(C.u * 100) + '%'); f.bar.firstChild.style.width = (C.u * 100).toFixed(1) + '%'; }
  let m = '', bad = false; const r = Math.max(K ? K.r : 0, z > 5 ? z / Hud.lim : 0);
  if (K && K.r > 1.04) { m = 'HULL BUCKLING: come up'; bad = true; } else if (r > .92) { m = 'Hull creaking: too deep'; bad = r > 1; }
  else if (C && C.em) m = 'EMERGENCY BLOW'; else if (sub && C && C.flooded > .4) { m = 'Taking on water: ' + C.flooded.toFixed(1) + ' t'; bad = true; }
  else if (gasping(s, s.player) && (s.ices.length || s.hasJet)) m = 'Engine has no air' + (Naval.has(s, 'snork') ? ': rise to ' + SNORK + ' m to snorkel' : '');
  else if (sub && (m = cantDive(s) || '')) bad = false; else if (S.under && bed - (C ? 1 : 0) < 6) m = 'Sea bed close';
  setT(f.msg, m); f.msg.classList.toggle('bad', bad);
  // the main altitude read-out stops at 0 at the surface
  if (z > .5 && S.wet) setT(document.getElementById('hAlt'), '−' + Math.round(z) + ' m');
});
Naval.on('view', (view, sim) => { const a = Naval.app; if (Scope.on && (a.mode !== 'run' || sim !== Scope.sim)) Scope.close(); if (Hud.el && a.mode !== 'run') Hud.el.hidden = true; });

// ---------- models ----------
Object.assign(Naval.models, {
  ballast: (o, B, k) => tankModel(o, B, k, false), bballast: (o, B, k) => tankModel(o, B, k, true),
  airflask(o, B, {M, G, mk, body, plate}) {
    const g = o.g; plate(g, M.dark, -.44, .1);
    for (const z of [-.25, .25]) for (const y of [-.17, .27]) { mk(g, G.cyl, body(B, M.white), [0, y, z], [.2, .62, .2], [0, 0, Math.PI / 2]); for (const s of [-1, 1]) mk(g, G.sph, body(B, M.white), [s * .31, y, z], [.13, .2, .2]); mk(g, G.cyl, M.amber, [.12, y, z], [.206, .05, .206], [0, 0, Math.PI / 2]); }
    mk(g, G.box, M.dark, [-.12, .05, 0], [.06, .84, .92]); mk(g, G.cyl8, M.copper, [.45, .05, 0], [.03, .62, .03]); mk(g, G.sph, M.red, [.45, .4, 0], [.07, .07, .07]);
  },
  trimctl(o, B, {M, G, mk, body, plate}) {
    const g = o.g; plate(g, M.dark, -.42, .16); mk(g, G.box, body(B, M.slate), [0, -.05, 0], [.82, .6, .86]);
    mk(g, G.cyl, M.dark, [.42, .02, 0], [.27, .05, .27], [0, 0, Math.PI / 2]); mk(g, G.disc, M.gDim, [.452, .02, 0], [.23, .23, .23], [0, Math.PI / 2, 0]);
    const n = o.needle = new THREE.Group(); n.position.set(.462, .02, 0); g.add(n); mk(n, G.box, M.gTeal, [0, .08, 0], [.01, .2, .025]); mk(g, G.dome, M.gTeal, [-.2, .25, .25], [.07, .07, .07]);
    for (const z of [-.3, 0, .3]) mk(g, G.cyl8, M.copper, [-.2, .3, z], [.035, .16, .035]);
    o.anim = (o, B, sim) => { const S = sim.structs[B.sid], C = S && S.sub; o.needle.rotation.x = C ? clamp(C.z / 60, 0, 1) * 5 - 2.5 : -2.5; };
  },
  diveplane(o, B, {M, G, mk, body}) {
    // drawn lying flat, nose along +x, then stood the way it was placed
    const g = o.g, h = new THREE.Group(), w = WING_OR[(B.rot | 0) % 6], ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], C = ax[w[0]], N = ax[w[1]], m = new THREE.Matrix4();
    const S = [C[1] * N[2] - C[2] * N[1], C[2] * N[0] - C[0] * N[2], C[0] * N[1] - C[1] * N[0]]; m.makeBasis(new THREE.Vector3(...C), new THREE.Vector3(...N), new THREE.Vector3(...S)); h.quaternion.setFromRotationMatrix(m); g.add(h);
    mk(h, G.cyl, M.gun, [.08, 0, 0], [.07, 1, .07], [Math.PI / 2, 0, 0]); const f = o.fin = new THREE.Group(); f.position.x = .08; h.add(f); const b = body(B, M.ti);
    mk(f, G.cyl, b, [.16, 0, 0], [.09, .98, .2], [Math.PI / 2, 0, Math.PI / 2]); mk(f, G.box, b, [-.04, 0, 0], [.4, .16, .98]); mk(f, G.box, b, [-.3, 0, 0], [.22, .1, .98]); mk(f, G.box, M.amber, [-.45, 0, 0], [.1, .045, .98]);
    o.anim = (o, B) => { o.fin.rotation.z = B.def || 0; };
  },
  periscope(o, B, {M, G, mk, body, plate}) {
    const g = o.g; plate(g, M.dark, -.44, .12); mk(g, G.cyl, body(B, M.slate), [0, -.08, 0], [.3, .66, .3]); mk(g, G.tor, M.steel, [0, .25, 0], [.29, .29, .5], [Math.PI / 2, 0, 0]);
    o.tube = mk(g, G.cyl, M.steel, [0, .3, 0], [.13, 1, .13]); o.tube2 = mk(g, G.cyl, M.chrome, [0, .3, 0], [.085, 1, .085]); const h = o.head = new THREE.Group(); g.add(h);
    mk(h, G.cyl, M.gun, [0, 0, 0], [.12, .3, .12]); mk(h, G.dome, M.gun, [0, .15, 0], [.12, .1, .12]); mk(h, G.box, M.dark, [.09, .02, 0], [.1, .16, .15]); mk(h, G.disc, M.gBlue, [.145, .02, 0], [.05, .05, .05], [0, Math.PI / 2, 0]);
    o.anim = (o, B, sim) => { mastPose(o, B.mast || 0); if (sim && B.sid === sim.player && Scope.on) { const m = o.g.matrix.elements; o.head.rotation.y = Math.atan2(-(Math.cos(Scope.yaw) * m[8] + Math.sin(Scope.yaw) * m[10]), Math.cos(Scope.yaw) * m[0] + Math.sin(Scope.yaw) * m[2]); o.head.visible = false; } else { o.head.visible = true; o.head.rotation.y = B.mast > .3 && sim ? Math.sin(sim.time * .5) * 1.2 : 0; } };
    mastPose(o, 0);
  },
  snorkel(o, B, {M, G, mk, body, plate}) {
    const g = o.g; plate(g, M.dark, -.44, .12); mk(g, G.box, body(B, M.slate), [0, -.1, 0], [.66, .6, .5]); mk(g, G.cyl, M.gun, [-.1, .24, 0], [.22, .1, .22]);
    o.tube = mk(g, G.cyl, M.steel, [0, .3, 0], [.16, 1, .16]); o.tube2 = mk(g, G.cyl, M.gun, [0, .3, 0], [.12, 1, .12]); const h = o.head = new THREE.Group(); g.add(h);
    mk(h, G.cyl, body(B, M.gun), [0, 0, 0], [.2, .24, .2]); mk(h, G.dome, M.red, [0, .12, 0], [.2, .12, .2]); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; mk(h, G.box, M.dark, [Math.cos(a) * .2, 0, Math.sin(a) * .2], [.03, .16, .07], [0, -a, 0]); }
    o.anim = (o, B) => mastPose(o, B.mast || 0); mastPose(o, 0);
  },
  conn(o, B, {M, G, mk, body}) {
    // the sail: a streamlined fin with a small open bridge on top, windows forward
    const g = o.g, b = body(B, M.slate);
    mk(g, G.box, b, [0, -.02, 0], [.62, .96, .66]); mk(g, G.cyl, b, [.3, -.02, 0], [.2, .96, .33]); mk(g, G.cyl, b, [-.31, -.02, 0], [.19, .96, .33]);
    mk(g, G.box, M.dark, [.02, .47, 0], [.6, .03, .5]); mk(g, G.box, b, [.36, .54, 0], [.06, .16, .5]); for (const z of [-.28, .28]) mk(g, G.box, b, [.08, .52, z], [.58, .1, .05]);
    mk(g, G.cyl, M.dark, [.305, .24, 0], [.2, .13, .335]); for (const z of [-.16, 0, .16]) mk(g, G.box, M.gWarm, [.49 - Math.abs(z) * .35, .24, z], [.04, .08, .09], [0, -z * 2, 0]);
    mk(g, G.box, M.amber, [0, -.42, 0], [.9, .03, .675]); mk(g, G.cyl8, M.steel, [-.22, .75, .12], [.018, .56, .018]);
  },
});
function tankModel(o, B, {M, G, mk, body}, big) {
  const g = o.g, b = body(B, big ? M.slate : M.steel);
  mk(g, G.cyl, b, [0, 0, 0], [.47, .94, .47], [0, 0, Math.PI / 2]); mk(g, G.box, b, [0, 0, 0], [.92, .7, .98]); mk(g, G.box, b, [0, 0, 0], [.92, .98, .7]);
  for (const x of big ? [-.44, -.15, .15, .44] : [-.44, .44]) mk(g, G.box, M.dark, [x, 0, 0], [.07, 1, .74]), mk(g, G.box, M.dark, [x, 0, 0], [.07, .74, 1]);
  for (const s of [-1, 1]) { mk(g, G.box, M.dark, [0, .08, s * .495], [.13, .52, .02]); mk(g, G.box, M.gDim, [0, .08, s * .507], [.08, .46, .01]); }
  o.lv = [-1, 1].map(s => mk(g, G.box, M.gCyan, [0, 0, s * .513], [.075, .01, .01]));
  for (const s of [-1, 1]) for (const x of big ? [-.3, 0, .3] : [-.22, .22]) mk(g, G.box, M.dark, [x, -.38, s * .4], [.16, .06, .24]);   // flood holes
  o.anim = (o, B) => { const f = Math.max(.01, B.balFill || 0) * .45; for (const m of o.lv) { m.scale.y = f; m.position.y = -.145 + f / 2; } };
}
function mastPose(o, h) {
  const a = Math.min(h, 4.2), top = .42 + h; o.tube.scale.y = Math.max(.05, a + .1); o.tube.position.y = .25 + a / 2; o.tube2.visible = h > .3; o.tube2.scale.y = Math.max(.05, h); o.tube2.position.y = .3 + h / 2; o.head.position.y = top;
}

// ---------- ready-made boats ----------
PRESETS.minisub = {n: 'Mini submarine', make() {
  const f = P();
  // spine: nose, tanks fore and aft, the works in the middle, tail and pump-jet
  f('nose', 4, 0, 0)('phull', 3, 0, 0)('bballast', 2, 0, 0)('trimctl', 1, 0, 0)('phull', 0, 0, 0)('airflask', -1, 0, 0)('bballast', -2, 0, 0)('phull', -3, 0, 0)('taper', -4, 0, 0, 2)('pumpjet', -5, 0, 0);
  f.box('phull', -2, 2, 0, 0, 1, 1).box('phull', -2, 2, 0, 0, -1, -1).box('phull', -2, 2, -1, -1, 0, 0).box('phull', -2, 2, 1, 1, 0, 0);
  f('conn', 0, 2, 0)('periscope', -1, 2, 0);
  for (const k of [-1, 1]) f('diveplane', 3, 0, k)('diveplane', -3, 0, k)('rudder', -4, k, 0, 2);
  return f.cells();
}};
PRESETS.attacksub = {n: 'Attack submarine', make() {
  const f = P();
  // the pressure hull: square amidships, rounded off to a cross fore and aft
  f.box('phull', -4, 3, -1, 1, -1, 1);
  for (const i of [-6, -5, 4, 5]) f('phull', i, 0, 0)('phull', i, 1, 0)('phull', i, -1, 0)('phull', i, 0, 1)('phull', i, 0, -1);
  f.box('bballast', 3, 4, 0, 0, 0, 0).box('bballast', -5, -4, 0, 0, 0, 0)('ballast', 0, -1, 0)('trimctl', 1, 0, 0)('airflask', -1, 0, 0)('airflask', -2, 0, 0)('pump', 0, 0, 0)('sonar', 5, -1, 0);
  // bow: two tubes either side of a round nose
  f('nose', 6, 0, 0)('nose', 6, 1, 0)('torptube', 6, 0, 1)('torptube', 6, 0, -1)('nose', 6, -1, 0);
  f('taper', -7, 0, 0, 2)('taper', -7, 1, 0, 2)('taper', -7, 0, 1, 2)('taper', -7, 0, -1, 2)('taper', -7, -1, 0, 2)('pumpjet', -8, 0, 0);
  // the sail, with its masts, and launch cells in the back
  f('phull', 1, 2, 0)('phull', 2, 2, 0)('phull', 1, 3, 0)('conn', 2, 3, 0)('periscope', 1, 4, 0)('vls', -2, 1, 0)('vls', -3, 1, 0);
  for (const k of [-2, 2]) f('diveplane', 5, 0, k)('diveplane', -6, 0, k);
  f('rudder', -6, 2, 0, 2)('rudder', -6, -2, 0, 2);
  return f.cells();
}};
