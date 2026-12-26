// Moving and steering on water: propellers, jets, pods, paddles, oars, rudders, hydrofoils, and the ship's bridge.
//
// Once a frame, look() works out each vessel's mass, centre, spin and heading, and what it is being asked to do: a throttle
// and a helm, both -1..1, from the player's controls or from S.foe. Every part then works out its own force from that. The
// helm always means "swing the bow right (+) or left (-)", going ahead or astern, whatever the part and wherever it sits.
//
// Big forces would tear a block off, so an engine pushes at most LOC through its own block. The rest, and everything from
// rudders and foils, is added to a total for the vessel and given to the whole of it once a frame as the change in speed
// and spin a rigid body would get (kick). That puts no strain on anything and costs nothing during the substeps.
const LOC = 6000, LOCW = 3000;   // N through one block (a wooden one)
const RIDE = 1.2, STRUT = 2.1;   // hydrofoils: how far the hull flies above the water; how far the wing hangs below its block's middle
const FOIL_K = 100;              // N of lift per (m/s)² from one foil at most: 15.6 kN at 45 km/h
const PI2 = Math.PI * 2, ZERO = [0, 0, 0];
const sgn = v => v < 0 ? -1 : 1, dead = (v, d) => Math.abs(v) < d ? 0 : v - d * sgn(v);

// v: speed (m/s) where it stops pushing; sp: spool rate (full power per second); back: share of its thrust going astern;
// R: reach of the propeller round its middle; y: how far that sits above the block's middle; diff: how hard a pair, one each
// side, works against each other to turn; loud: 0..1; cav: loses its grip near the surface; sw: how far it swings (rad)
const KIND = {
  screw:     {v: 26, sp: .9, back: .7, R: .6, y: 0, diff: .8, loud: .7, cav: 1},
  bigscrew:  {v: 23, sp: .3, back: .65, R: 1.5, y: 0, diff: .8, loud: 1, cav: 1},
  pumpjet:   {v: 25, sp: .7, back: .5, R: .45, y: 0, diff: .8, loud: .13},
  waterjet:  {v: 62, sp: 1.5, back: .5, R: .3, y: -.35, diff: .7, loud: .45, sw: .45},
  outboard:  {v: 27, sp: 2, back: .6, R: .35, y: -1, diff: .5, loud: .55, cav: 1, sw: .6},
  azipod:    {v: 18, sp: 1, back: .8, R: .5, y: -.1, loud: .5, cav: 1, pod: 1},
  bowthrust: {v: 9, sp: 2.5, back: 1, R: .4, y: 0, loud: .5, bow: 1},
  paddle:    {v: 10, sp: .5, back: .85, R: 1.3, y: 0, diff: 1, loud: .35, wheel: 1},
  oar:       {v: 4.5, sp: 1.6, back: .8, R: 1, y: 0, diff: 1, loud: .07, wheel: 1, row: 1},
};
Object.assign(BT.rudder, {d: 'Turns you with A/D, ahead or astern. Needs to be underwater and moving; best right behind a propeller. Always stands upright.'});
Object.assign(BT.hydrofoil, {d: 'An underwater wing on a strut. Past about 45 km/h a set of them lifts the hull clear and holds it level. Spread at least three under the hull, and hang the propeller deep.'});

const st = sim => { const N = Naval.st(sim); return N.drive || (N.drive = {fr: 1, V: new Map()}); };

// ---------- one vessel, once a frame ----------
function layout(sim, S, V, live) {
  let g0 = 1e9, g1 = -1e9, hb = 1e9, n = 0, L = false, R = false, z = 0, zn = 0;
  const N = V.N = new Int32Array(live * 8);
  for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; for (let q = 0; q < 8; q++) N[n++] = B.n[q]; if (B.gi < g0) g0 = B.gi; if (B.gi > g1) g1 = B.gi; z += B.gk; zn++; const t = B.bt; if (!KIND[B.t] && !t.foil && !t.rud && !t.keel && (t.vol || 0) >= .3 && B.gj < hb) hb = B.gj; }
  z /= zn || 1;
  for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; const k = KIND[B.t]; if (k && k.diff && DIRS[B.rot % 6][0]) { if (B.gk < z - .5) L = true; else if (B.gk > z + .5) R = true; } }
  V.live = live; V.nb = S.blocks.length; V.len = g1 - g0 + 1; V.hb = hb; V.pair = L && R; V.ref = -1;
  V.rud = Naval.parts(sim, 'rud', S.id); V.foil = Naval.parts(sim, 'foil', S.id); V.planes = Naval.parts(sim, 'plane', S.id).length > 0;
}
function look(sim, sid, dt) {
  const D = st(sim); let V = D.V.get(sid); if (V && V.fr === D.fr) return V;
  const S = sim.structs[sid]; if (!S) return null;
  if (!V) D.V.set(sid, V = {sid, h: 0, F: [0, 0, 0], Q: [0, 0, 0], c: [0, 0, 0], v: [0, 0, 0], om: [0, 0, 0], f: [1, 0, 0], r: [0, 0, 1], up: 1, lift: 0, live: -1, row: 0});
  V.fr = D.fr; V.F[0] = V.F[1] = V.F[2] = V.Q[0] = V.Q[1] = V.Q[2] = 0;
  let live = 0; for (const b of S.blocks) if (!sim.blocks[b].dead) live++;
  if (!live) { V.M = 0; return V; }
  if (live !== V.live || S.blocks.length !== V.nb) layout(sim, S, V, live);
  // mass, centre, speed, then inertia and spin
  const N = V.N, nm = sim.nm, px = sim.px, py = sim.py, pz = sim.pz, vx = sim.vx, vy = sim.vy, vz = sim.vz;
  let M = 0, x = 0, y = 0, z = 0, a = 0, b = 0, c = 0;
  for (const i of N) { const m = nm[i]; if (m > 1e8) continue; M += m; x += px[i] * m; y += py[i] * m; z += pz[i] * m; a += vx[i] * m; b += vy[i] * m; c += vz[i] * m; }
  V.M = M; if (!(M > 0)) return V;
  x /= M; y /= M; z /= M; a /= M; b /= M; c /= M;
  let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0, lx = 0, ly = 0, lz = 0;
  for (const i of N) {
    const m = nm[i]; if (m > 1e8) continue; const X = px[i] - x, Y = py[i] - y, Z = pz[i] - z, P = (vx[i] - a) * m, Q = (vy[i] - b) * m, R = (vz[i] - c) * m;
    xx += m * X * X; yy += m * Y * Y; zz += m * Z * Z; xy += m * X * Y; xz += m * X * Z; yz += m * Y * Z; lx += Y * R - Z * Q; ly += Z * P - X * R; lz += X * Q - Y * P;
  }
  const A = yy + zz, B = xx + zz, C = xx + yy, i0 = B * C - yz * yz, i1 = xy * C + xz * yz, i2 = xy * yz + B * xz, det = A * i0 - xy * i1 - xz * i2;
  const I = V.I = det > 0 ? [i0 / det, i1 / det, i2 / det, (A * C - xz * xz) / det, (A * yz + xy * xz) / det, (A * B - xy * xy) / det] : [0, 0, 0, 0, 0, 0];
  V.c[0] = x; V.c[1] = y; V.c[2] = z; V.v[0] = a; V.v[1] = b; V.v[2] = c; turn(I, lx, ly, lz, V.om);
  // heading: the cockpit's forward, laid flat (a lost cockpit: any block of the build still faces the same way)
  let r = sid === sim.player ? sim.ref : V.ref;
  if (r < 0 || sim.blocks[r].dead || sim.blocks[r].sid !== sid) { r = -1; for (const q of S.blocks) { const O = sim.blocks[q]; if (O.dead) continue; if (r < 0) r = q; if (O.t === 'cockpit' || O.bt.seat) { r = q; break; } } V.ref = r; }
  sim.basis(r); const ax = sim.bax, o = r * 9, hl = Math.hypot(ax[o], ax[o + 2]);
  if (hl > .1) { V.f[0] = ax[o] / hl; V.f[2] = ax[o + 2] / hl; V.r[0] = -V.f[2]; V.r[2] = V.f[0]; }
  V.up = ax[o + 4];
  V.u = a * V.f[0] + c * V.f[2]; V.w = -V.om[1];   // speed ahead; turning right is +
  orders(sim, S, V, dt);
  return V;
}
function turn(I, x, y, z, o) { o[0] = I[0] * x + I[1] * y + I[2] * z; o[1] = I[1] * x + I[3] * y + I[4] * z; o[2] = I[2] * x + I[4] * y + I[5] * z; return o; }

// what the vessel is asked to do
function orders(sim, S, V, dt) {
  let thr = 0, h = 0; V.ctl = true; V.emp = false;
  if (S.id === sim.player) {
    const I = sim.input, d = I.drive || 0; V.emp = sim.empT > 0;
    thr = Math.max(0, I.throttle || 0); h = clamp((I.steer || 0) + (I.yaw || 0), -1, 1);
    // W adds power with the throttle shut, S runs astern. A submarine under way keeps W and S for its dive planes.
    if (!(V.planes && thr > .02)) { if (d < -.05) thr = d; else if (d > thr) thr = d; }
    if (I.brake) thr = Math.abs(V.u) > .25 ? clamp(-V.u * .35, -1, 1) : 0;   // Space: stop, and hold still
  } else if (S.foe) { thr = clamp(+S.foe.thr || 0, -1, 1); h = clamp(+S.foe.helm || 0, -1, 1); V.emp = S.empT > 0; }
  else V.ctl = false;
  if (V.emp || !V.ctl) thr = h = 0;
  if ((thr || h) && !sim.awakeS[S.id]) sim.wake(S.id);
  // the helm goes over at a rate that suits the ship, and eases off as she reaches a comfortable rate of turn, so a small boat
  // isn't twitchy; with the helm let go it checks the swing and holds her straight
  V.thr = thr; V.ask = h; V.h += clamp(h - V.h, -dt * 4 / (1 + V.len / 12), dt * 4 / (1 + V.len / 12));
  V.wm = Math.min(.8, 6 / V.len, 7 / Math.max(1, Math.abs(V.u)));
  V.cmd = V.ctl && !V.emp ? clamp(V.h + .9 * (V.h - V.w / V.wm), -1, 1) : 0;
  // engines don't chase small wobbles: a drifting boat must stay quiet
  V.cmdE = Math.abs(V.h) > .02 ? V.cmd : Math.abs(thr) > .02 ? dead(V.cmd, .15) * .5 : 0;
}
// where a block sits: ahead (x) and to the right (z) of the centre of mass, and how fast it moves
const at = {x: 0, z: 0, p: [0, 0, 0], v: [0, 0, 0]};
function place(sim, V, b) {
  sim.basis(b); const c = sim.bc, o = b * 3, X = c[o] - V.c[0], Y = c[o + 1] - V.c[1], Z = c[o + 2] - V.c[2], w = V.om;
  at.p[0] = c[o]; at.p[1] = c[o + 1]; at.p[2] = c[o + 2]; at.x = X * V.f[0] + Z * V.f[2]; at.z = X * V.r[0] + Z * V.r[2];
  at.v[0] = V.v[0] + w[1] * Z - w[2] * Y; at.v[1] = V.v[1] + w[2] * X - w[0] * Z; at.v[2] = V.v[2] + w[0] * Y - w[1] * X;
  return at;
}
// add a force at a point to the vessel's total
function push(V, p, x, y, z) {
  const X = p[0] - V.c[0], Y = p[1] - V.c[1], Z = p[2] - V.c[2], F = V.F, Q = V.Q;
  F[0] += x; F[1] += y; F[2] += z; Q[0] += Y * z - Z * y; Q[1] += Z * x - X * z; Q[2] += X * y - Y * x; V.any = true;
}
const al = [0, 0, 0];
function kick(sim, V, dt) {
  if (!V.any) return; V.any = false; if (!sim.awakeS[V.sid]) return;
  const F = V.F, k = Math.min(1, 40 * V.M / (Math.hypot(F[0], F[1], F[2]) || 1)) * dt / V.M, x = F[0] * k, y = F[1] * k, z = F[2] * k, c = V.c;
  turn(V.I, V.Q[0], V.Q[1], V.Q[2], al); const q = Math.min(1, 6 / (Math.hypot(al[0], al[1], al[2]) || 1)) * dt, a = al[0] * q, b = al[1] * q, d = al[2] * q;
  const {nm, px, py, pz, vx, vy, vz} = sim;
  for (const i of V.N) { if (nm[i] > 1e8) continue; const X = px[i] - c[0], Y = py[i] - c[1], Z = pz[i] - c[2]; vx[i] += x + b * Z - d * Y; vy[i] += y + d * X - a * Z; vz[i] += z + a * Y - b * X; }
}

// ---------- engines ----------
const inWater = sim => sim.water > -1e8 && sim.g > 0;
Naval.on('engine', (sim, e, B, dt) => {
  const K = KIND[B.t];
  // a computer-run ship can use the old boat propeller too
  if (!K) { const S = e.type === 'marine' && B.sid !== sim.player && sim.structs[B.sid]; return S && S.foe ? e.level + clamp((S.empT > 0 ? 0 : Math.max(0, +S.foe.thr || 0)) - e.level, -dt * 2.5, dt * 2.5) : undefined; }
  const V = look(sim, B.sid, dt), D = DIRS[e.rot]; if (!V || !V.M) return 0;
  const P = place(sim, V, e.b), d = e.nd || (e.nd = [1, 0, 0]), rl = Math.max(1, Math.hypot(P.x, P.z)), sx = clamp(P.x, -1, 1);
  const free = B.cfg && B.cfg.m && B.sid === sim.player;   // on its own key: leave the level to that
  let t = 0, a = 0;
  if (K.pod) {
    // push along the throttle, plus whatever swings the bow; turn the pod the short way and run it backwards if that's quicker
    let X = V.thr - V.cmdE * P.z / rl, Z = V.cmdE * P.x / rl; t = Math.min(1, Math.hypot(X, Z));
    a = t > .02 ? Math.atan2(Z, X) : B.nA || 0; let da = Math.atan2(Math.sin(a - (B.nA || 0)), Math.cos(a - (B.nA || 0)));
    if (Math.abs(da) > Math.PI / 2 + .1) { da -= Math.PI * sgn(da); t = -t; }
    B.nA = (B.nA || 0) + clamp(da, -dt * 2, dt * 2); t *= Math.max(0, Math.cos(da));
    B.nA = Math.atan2(Math.sin(B.nA), Math.cos(B.nA));
    local(sim, e.b, Math.cos(B.nA), 0, Math.sin(B.nA), d);
  } else if (K.bow) {
    local(sim, e.b, 0, 0, 1, d);
    t = Math.abs(V.h) > .02 && Math.abs(P.x) > .7 ? V.cmd * sgn(P.x) * Math.max(0, 1 - Math.abs(V.u) / K.v) : 0;
  } else {
    // along the hull it drives (an arrow facing aft just runs the other way round); across it, it's a thruster
    const pair = V.pair && Math.abs(P.z) > .5, run = Math.min(1, Math.abs(V.u) / 6);
    t = V.thr * D[0] + V.cmdE * D[2] * P.x / rl + (D[1] ? Math.abs(V.thr) : 0);
    if (D[0] && pair && K.diff) t -= V.cmdE * sgn(P.z) * D[0] * K.diff * (V.rud.length && !K.wheel ? 1 - .6 * run : 1 - .3 * run);
    if (K.sw) {
      // a boat at rest with nothing else to turn her: a touch of power, so that the swung jet does something
      if (!pair && Math.abs(V.thr) < .3 && !V.rud.length && V.ctl && Math.abs(V.h) > .05 && D[0]) t = (V.thr < -.02 ? -1 : 1) * Math.max(Math.abs(V.thr), .3 * Math.abs(V.h)) * D[0];
      const want = D[1] ? 0 : V.cmd * sx * sgn(t) * K.sw; B.nA = (B.nA || 0) + clamp(want - (B.nA || 0), -dt * 1.8, dt * 1.8);
    }
    const s = K.sw ? Math.sin(B.nA) : 0, c = K.sw ? Math.cos(B.nA) : 1;
    // swung about the block's upright axis: B.nA > 0 turns the push towards the right
    local(sim, e.b, D[0] * c - D[2] * s, D[1], D[2] * c + D[0] * s, d);
  }
  t = clamp(t, -1, 1); if (B.sid === sim.player && B.cfg) t = clamp(sim.engCfg(B, t), -1, 1); if (V.emp || (!V.ctl && !free)) t = 0;
  e.ask = Math.abs(t);   // for the combustion engine turning it, if there is one
  let l = B.nL || 0; l += clamp(t - l, -dt * K.sp, dt * K.sp); if (Math.abs(l) < .001) l = 0; B.nL = l;
  // grip on the water
  let wet = 0, cav = 0, dep = -9;
  if (inWater(sim)) {
    sim.basis(e.b); const X = sim.bax, o = e.b * 9 + 3; dep = sim.depthAt(P.p[0] + X[o] * K.y, P.p[1] + X[o + 1] * K.y, P.p[2] + X[o + 2] * K.y);
    if (K.wheel) wet = K.row ? clamp(1 - Math.abs(dep + .1) / 1.2, 0, 1) : dep < 0 ? clamp(1 + dep / K.R, 0, 1) ** .6 : clamp(1.15 - .5 * dep, .2, 1);   // a drowned paddle pushes both ways at once
    else wet = clamp((dep + K.R) / (1.4 * K.R), 0, 1);
    // run hard near the surface, a propeller sucks down air and its blades boil the water: less push, more noise
    if (K.cav && wet > 0) cav = clamp((Math.abs(l) - .55) / .45, 0, 1) * clamp(1.2 - (dep - K.R * .5) / 2, 0, 1);
  }
  B.nWet = wet; B.nCav = cav; B.nDep = dep;
  const va = (P.v[0] * d[0] + P.v[1] * d[1] + P.v[2] * d[2]) * sgn(l);
  let T = BT[B.t].T * l * (l < 0 ? K.back : 1) * wet * (1 - .25 * cav) * clamp(1 - va / K.v, 0, 1.2);
  // on a combustion engine's shaft: the push that power makes (on top of its own motor's, unless it was ticked by hand)
  if (e.iceB !== undefined && B.sid === sim.player) { const W = wet > 0 ? sim.propThrust(e, e.icePow || 0, va, 1) * (l < 0 ? K.back : 1) * (1 - .25 * cav) : 0; T = sgn(l) * (e.iceA ? sim.propBoth(T * sgn(l), W) : W); }
  if (K.row) { T *= stroke(V); }
  const loc = B.bt.mat === 'wood' ? LOCW : LOC, near = clamp(T, -loc, loc); e.nF = near; e.nT = T;
  if (T !== near) push(V, P.p, d[0] * (T - near), d[1] * (T - near), d[2] * (T - near));
  // a propeller hung deep would stand a light boat on her tail: most of that is trimmed out, as a real hull's shape does
  // (not when she's flying: then the drag is down there too)
  const hy = (P.p[1] - V.c[1]) * T * .8 * (1 - (V.lift || 0)); if (Math.abs(hy) > 50) { V.Q[0] -= hy * d[2]; V.Q[2] += hy * d[0]; V.any = true; }
  return l;
});
// all the oars of a vessel pull together: hard on the stroke, nothing on the way back
const stroke = V => .15 + 2.67 * Math.max(0, Math.sin(V.row));
function local(sim, b, x, y, z, o) { sim.localDir(b, x, y, z, o); return o; }
for (const k of ['screw', 'pumpjet', 'waterjet', 'outboard', 'azipod', 'bowthrust', 'paddle', 'oar'])
  Naval.engines[k] = (sim, e, B, d) => { const n = e.nd; if (!n) return 0; d[0] = n[0]; d[1] = n[1]; d[2] = n[2]; return e.nF || 0; };

// ---------- rudders ----------
// force per (m/s)² on a plate at an angle to the flow: rises to a stall at about 25°, then falls away to a flat plate's drag
function plate(sn, cs) { const a = Math.abs(sn), l = a < .42 ? 3.2 * a : Math.max(1.05, 1.344 - (a - .42) * 1.6); return l * sgn(sn) * Math.max(.25, Math.abs(cs)); }
function behind(sim, b, B) {
  // the propellers whose wash runs over this rudder
  const L = []; for (const e of sim.engines) { const E = sim.blocks[e.b]; if (E.sid !== B.sid || E.ghost || !KIND[E.t] || !DIRS[e.rot][0]) continue; const r = E.bt.big ? 1.6 : .6, dx = E.gi - B.gi; if (dx > 0 && dx <= 3 && Math.abs(E.gj - B.gj) <= r && Math.abs(E.gk - B.gk) <= r) L.push(e); }
  return L;
}
function rudders(sim, V, dt) {
  for (const b of V.rud) {
    const B = sim.blocks[b]; if (B.dead) continue;
    const P = place(sim, V, b); if (!B.wash) B.wash = behind(sim, b, B);
    const X = sim.bax, o = b * 9, wet = inWater(sim) ? clamp(sim.depthAt(P.p[0], P.p[1], P.p[2]) + .5, 0, 1) : 0;
    const f0 = X[o], f1 = X[o + 1], f2 = X[o + 2], s0 = X[o + 6], s1 = X[o + 7], s2 = X[o + 8];
    let u = P.v[0] * f0 + P.v[1] * f1 + P.v[2] * f2; const s = P.v[0] * s0 + P.v[1] * s1 + P.v[2] * s2;
    for (const e of B.wash) { const E = sim.blocks[e.b]; if (E.dead || E.sid !== B.sid || !(e.nT * DIRS[e.rot][0] > 0)) continue; const A = E.bt.big ? 7 : 1.1; u += (Math.sqrt(u * u + 2 * Math.abs(e.nT) / (1000 * A)) - Math.abs(u)) * .9; }
    // one at the bow feels the water from whichever way the bow is swinging, which would drag it round further: it turns with
    // the flow first, then puts its angle on from there
    const flow = P.x > 0 && Math.abs(u) > .5 ? clamp(Math.atan2(s * sgn(u), Math.abs(u)) * Math.min(1, P.x), -.7, .7) * sgn(u) : 0;
    // which way to put it over: a rudder behind the middle pushes the stern out, one ahead pulls the bow in, and going
    // astern the water comes from the other side
    const want = V.ctl && !V.emp ? V.cmd * clamp(P.x, -1, 1) * clamp(u / .5, -1, 1) * .6 + flow : B.nA || 0, rate = dt * 1.8 / (1 + V.len / 25);
    B.nA = (B.nA || 0) + clamp(want - (B.nA || 0), -rate, rate);
    const V2 = u * u + s * s; if (!wet || V2 < .01) continue;
    const c = Math.cos(B.nA), n = Math.sin(B.nA), sp = Math.sqrt(V2), vn = (-u * n + s * c) / sp, vc = (u * c + s * n) / sp;
    let F = -115 * wet * V2 * plate(vn, vc); F = clamp(F, -4e4, 4e4);
    // never more than would stop the ship's sideways slip there within a few frames
    const lim = Math.max(3000, V.M * 6); F = clamp(F, -lim, lim);
    const drag = -F * n * .35;   // most of the push is sideways; a third of the drag a flat plate would have
    push(V, P.p, s0 * F * c + f0 * drag, s1 * F * c + f1 * drag, s2 * F * c + f2 * drag); B.nF = F;
  }
}

// ---------- hydrofoils ----------
// Each foil holds its own corner of the hull at the flying height above the water it sees, which keeps the craft level as
// well. It can only make so much lift at a given speed, so she rises as she gathers way and settles as she loses it.
function foils(sim, V, dt) {
  const L = V.foil; if (!L.length) return; const wat = inWater(sim);
  let n = 0, a = 1e-3, b = 0, c = 0, d = .5, e = 0, f = .5; const on = wat && V.up > .5;
  for (const k of L) { const B = sim.blocks[k]; if (B.dead) { B.nl = 0; continue; } const P = place(sim, V, k); B.fx = P.x; B.fz = P.z; n++; a++; b += P.x; c += P.z; d += P.x * P.x; e += P.x * P.z; f += P.z * P.z; }
  if (!n) return;
  // each foil's share of the weight, so that together they lift through the centre of mass (least squares)
  const A0 = d * f - e * e, A1 = c * e - b * f, A2 = b * e - c * d, det = a * A0 + b * A1 + c * A2 || 1, w0 = A0 / det, w1 = A1 / det, w2 = A2 / det;
  const bank = clamp(V.u * V.w / 9.81 * .6, -.16, .16), g = sim.g; let sum = 0, full = 0;
  for (const k of L) {
    const B = sim.blocks[k]; if (B.dead) continue; const P = place(sim, V, k), p = P.p; if (!wat) { B.nl = 0; continue; }
    const s = sim.seaAt(p[0], p[2]); B.sea = B.sea === undefined ? s : B.sea + (s - B.sea) * Math.min(1, dt / .3);
    const dep = s - (p[1] - STRUT), u = P.v[0] * V.f[0] + P.v[2] * V.f[2], side = P.v[0] * V.r[0] + P.v[2] * V.r[2];
    const wet = clamp(dep / .45, 0, 1), max = FOIL_K * u * Math.abs(u) * wet;
    // flying height of this block: the hull's bottom RIDE clear, but never so high that the wing comes out
    const goal = B.sea + Math.min(B.gj - V.hb + .5 + RIDE, STRUT - .5) - B.fz * bank, er = goal - p[1], share = Math.max(0, w0 + w1 * B.fx + w2 * B.fz);
    // under the water altogether (a submarine, or a wreck) they just trail
    const q = on && u > 0 ? clamp(1 - (er - 3) / 1.5, 0, 1) : 0;
    const need = share * V.M * (g + clamp(9 * er, -5, 3.5) + (B.fi || 0) - 5.5 * P.v[1]) * q, lift = clamp(need, -.35 * Math.max(0, max), Math.min(6e4, Math.max(0, max)));
    B.nl = (B.nl || 0) + (lift - (B.nl || 0)) * Math.min(1, dt / .05); sum += B.nl; if (max > need) full += share;
    // trim out whatever still floats or drags, foil by foil
    B.fi = max > need && Math.abs(er) < .8 ? clamp((B.fi || 0) + er * 3.5 * dt, -5, 5) : (B.fi || 0) * Math.max(0, 1 - dt); B.nLift = max > 0 ? clamp(B.nl / 15000, -1, 1) : 0;
    const sw = clamp((dep + .3) / STRUT, 0, 1), drag = -sgn(u) * Math.min(V.M * 3, .06 * Math.abs(B.nl) + 1.1 * u * u * sw);
    const ls = V.M * .25 / (dt * 60) * 8 / n, sf = clamp(-260 * sw * Math.abs(u) * (side - V.h * V.wm * B.fx), -ls, ls);   // the struts grip sideways like a keel, and turn with the helm
    push(V, p, V.f[0] * drag + V.r[0] * sf, B.nl, V.f[2] * drag + V.r[2] * sf);
  }
  V.lift = clamp(sum / (V.M * (g || 1)), 0, 1); V.fly = full > .8;
}

Naval.on('frame', (sim, dt) => {
  const D = st(sim), P = Naval.st(sim).parts, noise = Naval.st(sim).noise || (Naval.st(sim).noise = {}); if (!(dt > 0)) return;
  // everything with a rudder or a foil, even with no engine (a sailing boat)
  for (const k of ['rud', 'foil']) if (P[k]) for (const b of P[k]) { const B = sim.blocks[b]; if (!B.dead && !B.ghost) look(sim, B.sid, dt); }
  for (const [sid, V] of D.V) {
    if (V.fr !== D.fr) { D.V.delete(sid); continue; } if (!(V.M > 0)) continue;
    rudders(sim, V, dt); foils(sim, V, dt); kick(sim, V, dt);
  }
  // how loud each vessel is: quiet share of quiet share, so ten propellers aren't ten times as loud as one
  const Q = D.q || (D.q = new Map()); Q.clear();
  for (const S of sim.structs) if (S && (S.player || S.ghost || S.foe)) Q.set(S.id, 1);
  for (const e of sim.engines) {
    const B = sim.blocks[e.b], q = Q.get(B.sid); if (q === undefined || B.dead) continue; const K = KIND[B.t], l = K ? Math.abs(B.nL || 0) : e.level || 0;
    let n = 0; if (K) n = l > .01 ? K.loud * (.12 + .88 * l) * (B.ghost ? 1 : .2 + .8 * (B.nWet || 0)) * (1 + .35 * (B.nCav || 0)) : 0; else if (e.type === 'marine') n = .5 * l; else if (e.type !== 'ion' && e.type !== 'rcs') n = .25 * l;
    Q.set(B.sid, q * (1 - Math.min(.95, n)));
  }
  for (const b of sim.ices) { const B = sim.blocks[b], q = Q.get(B.sid); if (q !== undefined && !B.dead && (B.ghost ? B.iceLv > 0 : B.ice && B.ice.rpm > 100)) Q.set(B.sid, q * .75); }
  for (const k in noise) if (!Q.has(+k)) delete noise[k];
  for (const [sid, q] of Q) {
    // water rushing past the hull
    const V = D.V.get(sid), o = V && V.M ? V.v : (Naval.body(sim, sid) || {v: ZERO}).v, u = Math.hypot(o[0], o[1], o[2]); noise[sid] = clamp(1 - q * (1 - Math.min(.45, (u / 28) ** 2 * .5)), 0, 1);
  }
  splash(sim, dt);
});
Naval.on('after', (sim, dt) => {
  const D = st(sim); D.fr++;
  for (const V of D.V.values()) V.row = (V.row + dt * PI2 / 2.1) % PI2;
});
// update() ends with fire and smoke from every running engine it doesn't know is something else. Hide these ones from it:
// missileHits comes just before that and updateParts just after.
const _mh = Sim.prototype.missileHits, _up = Sim.prototype.updateParts;
Sim.prototype.missileHits = function (...a) {
  const P = this.nav && this.nav.parts.eng; if (P) for (const b of P) { const e = this.blocks[b].eng; if (e && KIND[this.blocks[b].t]) { e.nk = e.level; e.level = 0; } }
  return _mh.apply(this, a);
};
Sim.prototype.updateParts = function (dt) {
  const P = this.nav && this.nav.parts.eng; if (P) for (const b of P) { const e = this.blocks[b].eng; if (e && e.nk !== undefined) { e.level = e.nk; e.nk = undefined; } }
  return _up.call(this, dt);
};
// spray where a propeller or paddle works near the surface
function splash(sim, dt) {
  const L = Naval.st(sim).parts.eng; if (!L || !inWater(sim)) return;
  for (const b of L) {
    const B = sim.blocks[b], K = KIND[B.t], l = B.nL || 0; if (!K || B.dead || !B.eng || Math.abs(l) < .15 || K.pod || K.bow || B.nDep > 1.1 || !B.nWet || Math.random() > Math.abs(l) * dt * (K.wheel ? 26 : 16)) continue;
    const d = B.eng.nd; if (!d) continue; sim.basis(b); const c = sim.bc, o = b * 3, back = K.row ? 0 : K.wheel ? 1.1 : .9, s = -sgn(l), j = B.t === 'waterjet' ? 7 : 3, R = () => Math.random() - .5;
    const x = c[o] + d[0] * back * s + (K.row ? sim.bax[b * 9 + 6] * 2 * (B.oarS || 1) : 0), z = c[o + 2] + d[2] * back * s + (K.row ? sim.bax[b * 9 + 8] * 2 * (B.oarS || 1) : 0); if (K.row && stroke(D0(sim, B)) < 1) continue;
    sim.puff(x + R() * .4, sim.seaAt(x, z) + .05, z + R() * .4, 'splash', d[0] * j * s + R(), 1.2 + Math.random() * 1.6, d[2] * j * s + R(), .3 + .15 * Math.abs(l), .6);
  }
}
const D0 = (sim, B) => st(sim).V.get(B.sid) || {row: 0};

// thin parts: the water gets round them (a plain block is dragged like a brick), and they hide nothing behind them
const THIN = {screw: .06, bigscrew: .2, pumpjet: .3, outboard: .2, azipod: .25, paddle: .12, oar: .05, rudder: .03, hydrofoil: .04};
Naval.on('block', (sim, B, b) => {
  const t = THIN[B.t]; if (t) { B.cdF = B.cdR = [t, t, t, t, t, t]; B.farea = [0, 0, 0, 0, 0, 0]; }
  if (B.t === 'waterjet') { const f = (B.rot | 0) % 6; B.cdR = [1, 1, 1, 1, 1, 1]; if (f < 6) B.cdR[[1, 3, 0, 2, 5, 4][f]] = .06; }   // its jet fills the hollow behind the stern
  if (B.t === 'rudder') { B.cdF = B.cdR = [.03, .03, .3, .3, 0, 0]; }   // its sideways force is worked out above
});

// ---------- other players ----------
// five bits: how fast it's turning and which way, and for the parts that swing, how far over (outboards and jets 5 steps, pods 10)
const five = v => Math.max(0, Math.min(30, Math.round(15 + clamp(v, -1, 1) * 15)));
const LV = [-1, -.4, 0, .33, .66, 1], near = (l, L) => { let k = 0; L.forEach((v, i) => { if (Math.abs(v - l) < Math.abs(L[k] - l)) k = i; }); return k; };
Naval.on('level', (sim, B) => {
  const K = KIND[B.t]; if (B.bt.rud) return five((B.nA || 0) / .6); if (B.bt.foil) return five(B.nLift || 0); if (!K) return undefined;
  const l = B.nL || 0; if (K.sw) return near(l, LV) * 5 + Math.round((clamp((B.nA || 0) / K.sw, -1, 1) + 1) * 2);
  if (K.pod) { const a = (B.nA || 0) + (l < 0 ? Math.PI : 0), k = Math.round(a / PI2 * 10); return ((k % 10) + 10) % 10 + 10 * (Math.abs(l) < .15 ? 0 : Math.abs(l) < .7 ? 1 : 2); }
  return five(l);
});
Naval.on('ghostLevel', (sim, B, b, lv) => {
  const K = KIND[B.t]; lv = Math.max(0, Math.min(30, lv | 0)); const v = (lv - 15) / 15;
  if (B.bt.rud) B.nA = v * .6; else if (B.bt.foil) B.nLift = v; else if (!K) return;
  else if (K.sw) { B.nL = LV[Math.min(5, Math.floor(lv / 5))]; B.nA = (lv % 5 - 2) / 2 * K.sw; }
  else if (K.pod) { B.nL = Math.min(2, Math.floor(lv / 10)) / 2; B.nA = (lv % 10) / 10 * PI2; }
  else B.nL = v;
});

// ---------- models ----------
const geo = {};   // shapes made once
// a propeller blade: twisted and swept, standing out from the shaft (the y axis)
function bladeGeo(kit, r0, r1, chord, pitch, skew) {
  const key = [r0, r1, chord, pitch, skew].join(); if (geo[key]) return geo[key];
  const NR = 8, NC = 5, P = [], I = [];
  for (let i = 0; i <= NR; i++) {
    const t = i / NR, r = r0 + (r1 - r0) * t, w = chord * Math.max(.12, Math.sin(Math.PI * (.2 + .78 * t)) ** .7), tw = Math.atan(pitch / (PI2 * r)), a0 = skew * t * t;
    for (let j = 0; j <= NC; j++) { const s = (j / NC - .5) * w, a = a0 + s * Math.cos(tw) / Math.max(r, .12), camber = .05 * w * (1 - (2 * j / NC - 1) ** 2); P.push(Math.cos(a) * r, s * Math.sin(tw) + camber, Math.sin(a) * r); }
  }
  for (let i = 0; i < NR; i++) for (let j = 0; j < NC; j++) { const a = i * (NC + 1) + j, b = a + NC + 1; I.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); g.computeVertexNormals(); return geo[key] = g;
}
// a streamlined section (chord 1 along x, front at +x/2, thickness th) pulled out 1 m along z
function foilGeo(th) {
  const key = 'foil' + th; if (geo[key]) return geo[key]; const s = new THREE.Shape(), N = 10, y = x => 5 * th * (.2969 * Math.sqrt(x) - .126 * x - .3516 * x * x + .2843 * x ** 3 - .1036 * x ** 4);
  for (let i = 0; i <= N; i++) { const x = (i / N) ** 1.6; i ? s.lineTo(.5 - x, y(x)) : s.moveTo(.5, 0); } for (let i = N - 1; i > 0; i--) { const x = (i / N) ** 1.6; s.lineTo(.5 - x, -y(x)); }
  const g = new THREE.ExtrudeGeometry(s, {depth: 1, bevelEnabled: false, curveSegments: 1}); g.translate(0, 0, -.5); return geo[key] = g;
}
const tube = (r0, r1, l) => { const k = 'tube' + [r0, r1, l]; return geo[k] || (geo[k] = new THREE.CylinderGeometry(r0, r1, l, 24, 1, true)); };
let MM = null;
function mats(kit) {
  if (MM) return MM; const M = kit.M, D = THREE.DoubleSide, two = m => { m = m.clone(); m.side = D; return m; };
  return MM = {bronze: kit.std(0xc58a3e, .28, .7, {side: D}), black: two(kit.std(0x23282e, .5, .4)), shell: two(M.gun), steel: two(M.steel), wash: new THREE.MeshBasicMaterial({color: 0xe8f6fb, transparent: true, opacity: .4, depthWrite: false, side: D}), plank: kit.std(0xa9794a, .8, 0), dplank: kit.std(0x6d4a2a, .85, 0), canvas: kit.std(0xe9e2d0, .9, 0), brass: kit.std(0xc9a24a, .3, .8), lamp: kit.glow(0xffe2a0)};
}
const grp = (p, x, y, z) => { const g = new THREE.Group(); g.position.set(x || 0, y || 0, z || 0); p.add(g); return g; };
function wheelOf(kit, par, mat, n, r0, r1, chord, pitch, skew) { const g = bladeGeo(kit, r0, r1, chord, pitch, skew); for (let k = 0; k < n; k++) kit.mk(par, g, mat, null, null, [0, k / n * PI2, 0]); }
// parts with an up and a down: posed on the block's own axes, then turned so that +x of the returned group is the arrow
function upright(o, B) { o.frame = 'nav'; const g = grp(o.g), r = (B.rot | 0) % 6; g.rotation.set(0, [0, 0, Math.PI, 0, -Math.PI / 2, Math.PI / 2][r], r === 1 ? Math.PI / 2 : r === 3 ? -Math.PI / 2 : 0); return g; }
const spin = (o, B, dt, k) => { const l = B.nL || 0; o.sL = (o.sL || 0) + (l - (o.sL || 0)) * Math.min(1, dt * 6); return o.a = ((o.a || 0) + dt * o.sL * k) % (PI2 * 50); };
const ease = (o, k, v, dt, w) => { const c = o[k] === undefined ? v : o[k]; let d = v - c; if (w) d = Math.atan2(Math.sin(d), Math.cos(d)); return o[k] = c + d * Math.min(1, dt * 8); };
const hand = B => (B.gk || 0) < 0 ? -1 : 1;   // the port and starboard propellers turn opposite ways

const MD = Naval.models;
MD.screw = (o, B, kit) => {
  const {M, G, mk, body} = kit, m = mats(kit), g = o.g;
  mk(g, G.box, body(B, M.gun), [0, .3, 0], [.34, .4, .34]); mk(g, G.cone, body(B, M.gun), [0, -.02, 0], [.2, .24, .2], [Math.PI, 0, 0]);
  mk(g, G.cyl, M.steel, [0, .1, 0], [.07, .8, .07]);
  for (const a of [-.62, .62]) { const s = mk(g, G.box, body(B, M.gun), [Math.sin(a) * .27, .16, Math.cos(a) * .27], [.05, .16, .5], [0, a, 0]); s.rotation.x = 0; }   // the A-bracket
  mk(g, G.cyl, M.dark, [0, .08, 0], [.12, .24, .12]);
  o.rot = grp(g, 0, -.2, 0); mk(o.rot, G.cyl, m.bronze, [0, 0, 0], [.13, .26, .13]); mk(o.rot, G.cone, m.bronze, [0, -.22, 0], [.13, .2, .13], [Math.PI, 0, 0]);
  wheelOf(kit, o.rot, m.bronze, 4, .1, .68, .5, 1.1, .5);
  o.anim = (o, B, sim, dt) => { o.rot.rotation.y = hand(B) * spin(o, B, dt, 26); };
};
MD.bigscrew = (o, B, kit) => {
  const {M, G, mk, body} = kit, m = mats(kit), g = o.g;
  mk(g, G.box, body(B, M.gun), [0, .28, 0], [.7, .44, .7]); mk(g, G.cyl, body(B, M.gun), [0, .02, 0], [.32, .3, .32]); mk(g, G.tor, M.dark, [0, -.1, 0], [.3, .3, .5], [Math.PI / 2, 0, 0]);
  o.rot = grp(g, 0, -.3, 0); mk(o.rot, G.cyl, m.bronze, [0, 0, 0], [.28, .46, .28]); mk(o.rot, G.dome, m.bronze, [0, -.23, 0], [.28, .34, .28], [Math.PI, 0, 0]);
  for (let k = 0; k < 8; k++) mk(o.rot, G.cyl8, M.dark, [Math.cos(k / 8 * PI2) * .2, .24, Math.sin(k / 8 * PI2) * .2], [.025, .05, .025]);
  wheelOf(kit, o.rot, m.bronze, 5, .22, 1.5, .95, 2.4, .55);
  o.anim = (o, B, sim, dt) => { o.rot.rotation.y = hand(B) * spin(o, B, dt, 13); };
};
MD.pumpjet = (o, B, kit) => {
  const {M, G, mk, body} = kit, m = mats(kit), g = o.g, sh = body(B, M.gun) === M.gun ? m.black : body(B, M.gun);
  mk(g, G.cyl, body(B, M.gun), [0, .36, 0], [.3, .28, .3]); mk(g, G.cone, M.dark, [0, -.3, 0], [.16, .7, .16], [Math.PI, 0, 0]);
  mk(g, tube(.5, .4, .72), sh, [0, -.16, 0]); mk(g, tube(.45, .37, .72), m.black, [0, -.16, 0]);
  mk(g, G.tor, M.dark, [0, .2, 0], [.475, .475, .35], [Math.PI / 2, 0, 0]); mk(g, G.tor, M.dark, [0, -.52, 0], [.385, .385, .25], [Math.PI / 2, 0, 0]);
  for (let k = 0; k < 7; k++) { const a = k / 7 * PI2; mk(g, G.box, M.steel, [Math.cos(a) * .3, .12, Math.sin(a) * .3], [.34, .16, .025], [0, -a, 0]); }   // the fixed vanes
  o.rot = grp(g, 0, -.16, 0); mk(o.rot, G.cyl, M.steel, [0, 0, 0], [.14, .16, .14]); wheelOf(kit, o.rot, m.steel, 9, .12, .4, .2, .8, .35);
  o.anim = (o, B, sim, dt) => { o.rot.rotation.y = spin(o, B, dt, 34); };
};
MD.waterjet = (o, B, kit) => {
  const {M, G, mk, body, cylX} = kit, m = mats(kit), g = upright(o, B);
  mk(g, G.box, body(B, M.blue), [.14, 0, 0], [.7, .86, .86]); mk(g, G.box, M.dark, [.14, .44, 0], [.56, .06, .6]); mk(g, G.box, M.dark, [-.23, 0, 0], [.06, .94, .94]);
  for (let k = 0; k < 5; k++) mk(g, G.box, M.steel, [.16, -.46, -.28 + k * .14], [.62, .04, .035]);   // the grille over its intake
  for (const y of [-.36, .36]) for (const z of [-.36, .36]) cylX(g, M.steel, -.3, -.24, .04, y, z);
  cylX(g, M.gun, -.42, -.24, .32); o.noz = grp(g, -.38, 0, 0); cylX(o.noz, M.steel, -.4, .02, .23, 0, 0, tube(1, 1.2, 1)).material = m.steel; mk(o.noz, G.tor, M.dark, [-.4, 0, 0], [.235, .235, .3], [0, Math.PI / 2, 0]);
  o.rot = grp(o.noz, -.1, 0, 0); for (let k = 0; k < 6; k++) mk(o.rot, G.box, m.bronze, [0, 0, 0], [.03, .42, .07], [k / 6 * Math.PI, .5, 0]);
  for (const z of [-.36, .36]) { const r = cylX(g, M.chrome, -.62, -.24, .02, .1, z); r.castShadow = false; }
  o.bucket = grp(o.noz, -.24, .24, 0); mk(o.bucket, G.box, M.red, [-.24, .02, 0], [.34, .05, .56]); mk(o.bucket, G.box, M.red, [-.4, -.1, 0], [.05, .28, .56]); for (const z of [-.27, .27]) mk(o.bucket, G.box, M.red, [-.2, -.06, z], [.4, .16, .03]);
  o.jet = mk(o.noz, G.cone, m.wash, [-1.3, 0, 0], [.3, 1.8, .3], [0, 0, -Math.PI / 2]); o.jet.visible = false;
  o.anim = (o, B, sim, dt) => { o.rot.rotation.x = spin(o, B, dt, 40); const l = o.sL; o.noz.rotation.y = -ease(o, 'st', B.nA || 0, dt); o.bucket.rotation.z = ease(o, 'bk', l < -.05 ? 1.05 : 0, dt); o.jet.visible = l > .08; if (o.jet.visible) { const k = l * (.85 + Math.random() * .3); o.jet.scale.set(.2 + .1 * l, .4 + 1.7 * k, .2 + .1 * l); o.jet.position.x = -.42 - (.4 + 1.7 * k) / 2; } };
};
MD.outboard = (o, B, kit) => {
  const {M, G, mk, body, cylX} = kit, m = mats(kit), g = upright(o, B), cw = body(B, M.gun);
  for (const z of [-.2, .2]) mk(g, G.box, M.dark, [.42, -.12, z], [.16, .62, .07]); mk(g, G.box, M.steel, [.44, .12, 0], [.1, .08, .5]);   // the clamp on the transom
  const s = o.sw = grp(g, .3, 0, 0); mk(s, G.cyl, M.steel, [0, -.1, 0], [.05, .6, .05]);
  mk(s, G.box, cw, [-.26, .22, 0], [.6, .36, .46]); mk(s, G.sph, cw, [-.26, .4, 0], [.33, .15, .25]); mk(s, G.sph, cw, [-.5, .22, 0], [.14, .24, .23]);
  mk(s, G.box, M.red, [-.26, .2, 0], [.61, .06, .47]); mk(s, G.box, M.white, [-.26, .13, 0], [.61, .025, .47]); mk(s, G.box, M.dark, [-.26, 0, 0], [.5, .1, .38]);
  for (let k = 0; k < 4; k++) for (const z of [-.232, .232]) mk(s, G.box, M.dark, [-.1 - k * .07, .33, z], [.035, .1, .01]);
  mk(s, foilGeo(.3), cw, [-.24, -.5, 0], [.34, .55, .95], [Math.PI / 2, 0, 0]); mk(s, G.box, M.steel, [-.32, -.78, 0], [.56, .025, .3]);   // leg, and the plate that keeps air out of the propeller
  mk(s, foilGeo(.2), cw, [-.24, -1.22, 0], [.3, .5, .34], [Math.PI / 2, 0, 0]); cylX(s, cw, -.42, -.06, .095, -1); mk(s, G.sph, cw, [-.06, -1, 0], [.17, .095, .095]);
  o.rot = grp(s, -.5, -1, 0); o.rot.rotation.order = 'XYZ'; const p = grp(o.rot); p.rotation.z = -Math.PI / 2; mk(p, G.cyl, M.dark, [0, 0, 0], [.08, .2, .08]); wheelOf(kit, p, m.steel, 3, .07, .29, .26, .5, .5);
  o.anim = (o, B, sim, dt) => { o.rot.rotation.x = spin(o, B, dt, 38); o.sw.rotation.y = -ease(o, 'st', B.nA || 0, dt); o.sw.position.y = Math.sin(sim.time * 60 + o.b) * .004 * (.4 + Math.abs(o.sL)); };
};
MD.azipod = (o, B, kit) => {
  const {M, G, mk, body, cylX} = kit, m = mats(kit), g = o.g, c = body(B, M.white);
  mk(g, G.cyl, M.dark, [0, .46, 0], [.44, .08, .44]); mk(g, G.tor, M.amber, [0, .42, 0], [.4, .4, .3], [Math.PI / 2, 0, 0]);
  const s = o.sw = grp(g); mk(s, foilGeo(.3), c, [-.06, .2, 0], [.6, 1, .5], [Math.PI / 2, 0, 0]); cylX(s, c, -.44, .24, .21, -.14); mk(s, G.sph, c, [-.44, -.14, 0], [.26, .21, .21]);
  mk(s, foilGeo(.16), c, [-.36, -.42, 0], [.3, .8, .3], [Math.PI / 2, 0, 0]); cylX(s, M.red, .05, .1, .215, -.14); cylX(s, M.dark, .22, .28, .19, -.14);
  o.rot = grp(s, .37, -.14, 0); const p = grp(o.rot); p.rotation.z = -Math.PI / 2; mk(p, G.cyl, m.bronze, [0, 0, 0], [.13, .2, .13]); mk(p, G.dome, m.bronze, [0, .1, 0], [.13, .16, .13]); wheelOf(kit, p, m.bronze, 4, .1, .5, .34, .9, .4);
  o.anim = (o, B, sim, dt) => { o.rot.rotation.x = spin(o, B, dt, 28); o.sw.rotation.y = -ease(o, 'st', B.nA || 0, dt, true); };
};
MD.bowthrust = (o, B, kit) => {
  const {M, G, mk, body} = kit, m = mats(kit), g = o.g, c = body(B, M.slate); o.frame = 'nav';
  for (const y of [-.44, .44]) mk(g, G.box, c, [0, y, 0], [1, .12, 1]); for (const x of [-.44, .44]) mk(g, G.box, c, [x, 0, 0], [.12, .78, 1]);
  for (const x of [-.31, .31]) for (const y of [-.31, .31]) mk(g, G.box, c, [x, y, 0], [.24, .1, .98], [0, 0, x * y > 0 ? -Math.PI / 4 : Math.PI / 4]);
  mk(g, tube(.37, .37, .98), m.shell, null, null, [Math.PI / 2, 0, 0]);
  for (const z of [-.49, .49]) { mk(g, G.tor, M.amber, [0, 0, z], [.38, .38, .4]); for (let k = -2; k <= 2; k++) mk(g, G.box, M.dark, [k * .13, 0, z * .97], [.022, .74 * Math.sqrt(1 - (k * .13 / .4) ** 2), .03]); }
  mk(g, G.box, M.dark, [0, .18, 0], [.12, .36, .16]); mk(g, G.sph, M.steel, null, [.12, .12, .24]);
  o.rot = grp(g); const p = grp(o.rot); p.rotation.x = Math.PI / 2; p.position.z = .16; wheelOf(kit, p, m.bronze, 4, .08, .34, .24, .5, .3);
  o.anim = (o, B, sim, dt) => { o.rot.rotation.z = spin(o, B, dt, 34); };
};
MD.paddle = (o, B, kit) => {
  const {M, G, mk, body, merged} = kit, m = mats(kit), g = upright(o, B), red = body(B, M.red), R = 1.3, N = 12;
  mk(g, G.box, M.dark, [0, 0, 0], [.3, .3, .96]); mk(g, G.cyl, M.steel, [0, 0, 0], [.09, 1.02, .09], [Math.PI / 2, 0, 0]);
  o.rot = grp(g); for (const z of [-.36, .36]) {
    for (const r of [R - .08, R * .62]) mk(o.rot, G.tor, red, [0, 0, z], [r, r, .4]); mk(o.rot, G.cyl, m.brass, [0, 0, z], [.2, .1, .2], [Math.PI / 2, 0, 0]);
    if (!geo.spokes) geo.spokes = (() => { const L = []; for (let k = 0; k < N; k++) L.push(k); const a = merged([[.62, 0, 0, 1.16, .06, .05]]), P = [], Q = []; for (const k of L) { const c = Math.cos(k / N * PI2), s = Math.sin(k / N * PI2), p = a.attributes.position.array, n = a.attributes.normal.array; for (let i = 0; i < p.length; i += 3) { P.push(p[i] * c - p[i + 1] * s, p[i] * s + p[i + 1] * c, p[i + 2]); Q.push(n[i] * c - n[i + 1] * s, n[i] * s + n[i + 1] * c, n[i + 2]); } } const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); b.setAttribute('normal', new THREE.Float32BufferAttribute(Q, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); return b; })();
    mk(o.rot, geo.spokes, red, [0, 0, z]);
  }
  for (let k = 0; k < N; k++) { const a = k / N * PI2; mk(o.rot, G.box, k % 2 ? m.plank : m.dplank, [Math.cos(a) * (R - .16), Math.sin(a) * (R - .16), 0], [.34, .05, .84], [0, 0, a]); }   // the floats
  o.anim = (o, B, sim, dt) => { o.rot.rotation.z = -spin(o, B, dt, 6.5); };
};
MD.oar = (o, B, kit) => {
  const {M, G, mk, body} = kit, m = mats(kit), g = o.g, w = body(B, m.plank); o.frame = 'nav'; const back = DIRS[(B.rot | 0) % 6][0] < 0 ? -1 : 1;
  mk(g, G.box, w, [0, -.42, 0], [1, .14, 1]); const side = o.side = grp(g);
  mk(side, G.box, w, [0, -.08, .44], [1, .62, .1]); mk(side, G.box, m.dplank, [0, .25, .44], [1, .07, .18]); mk(side, G.box, m.dplank, [0, -.12, -.1], [.24, .06, .9]); mk(side, G.box, m.dplank, [0, -.26, -.1], [.08, .24, .7]);
  o.oars = [-.31, .02, .35].map(x => { const a = grp(side, x, .32, .44); mk(side, G.cyl, m.brass, [x, .3, .44], [.05, .1, .05]); mk(a, G.cyl, m.plank, [0, 0, 1.05], [.03, 3, .03], [Math.PI / 2, 0, 0]); mk(a, G.cyl, m.dplank, [0, 0, -.42], [.045, .22, .045], [Math.PI / 2, 0, 0]); const bl = grp(a, 0, 0, 2.62); mk(bl, G.box, m.canvas, [0, 0, 0], [.03, .22, .62]); mk(bl, G.box, M.red, [0, 0, .2], [.034, .222, .1]); return {a, bl}; });
  o.anim = (o, B, sim, dt) => {
    // which side of the boat it's on: away from the middle of the vessel
    if (!o.sd || (o.sdT = (o.sdT || 0) - dt) < 0) { o.sdT = 2; const c = Naval.body(sim, B.sid), X = sim.bax, k = o.b * 9; let z = 1; if (c) z = (sim.bc[o.b * 3] - c.c[0]) * X[k + 6] + (sim.bc[o.b * 3 + 1] - c.c[1]) * X[k + 7] + (sim.bc[o.b * 3 + 2] - c.c[2]) * X[k + 8]; o.sd = B.oarS = z < -.2 ? -1 : 1; o.side.scale.z = 1; o.side.rotation.y = o.sd < 0 ? Math.PI : 0; }
    spin(o, B, dt, 1); const V = st(sim).V.get(B.sid), l = o.sL, on = Math.min(1, Math.abs(l) * 3), ph = V ? V.row : sim.time * PI2 / 2.1 % PI2, dir = (l < 0 ? -1 : 1) * back;
    // the blade is in the water while sin(ph) > 0, sweeping aft; then it lifts and comes forward again
    const sweep = -Math.cos(ph) * .55 * dir * on * o.sd, dip = .36 + (Math.sin(ph) > 0 ? .1 : -.2) * Math.abs(Math.sin(ph)) * on - .12 * (1 - on);
    for (const q of o.oars) { q.a.rotation.set(dip, -sweep, 0, 'YXZ'); q.bl.rotation.z = Math.sin(ph) < 0 ? on * 1.2 : 0; }
  };
};
MD.rudder = (o, B, kit) => {
  const {M, G, mk, body} = kit, g = o.g, c = body(B, M.orange); o.frame = 'nav';
  mk(g, G.box, M.gun, [.3, .46, 0], [.34, .08, .3]); mk(g, G.cyl, M.steel, [.26, .3, 0], [.06, .4, .06]); mk(g, G.box, M.gun, [.44, -.38, 0], [.12, .1, .12]);
  const s = o.sw = grp(g, .26, 0, 0); mk(s, foilGeo(.17), c, [-.26, -.06, 0], [.98, 1, .86], [Math.PI / 2, 0, 0]);
  for (const y of [-.49, .37]) mk(s, G.box, M.dark, [-.27, y, 0], [.96, .035, .13]); mk(s, G.cyl, M.dark, [0, -.06, 0], [.075, .86, .075]); mk(s, G.box, M.steel, [-.6, -.36, 0], [.2, .14, .05]);
  o.anim = (o, B, sim, dt) => { o.sw.rotation.y = -ease(o, 'st', B.nA || 0, dt); };
};
MD.hydrofoil = (o, B, kit) => {
  const {M, G, mk, body} = kit, g = o.g, c = body(B, M.ti); o.frame = 'nav'; const y = -STRUT;
  mk(g, G.box, M.gun, [0, .4, 0], [.8, .2, .5]); mk(g, G.box, c, [0, .22, 0], [.62, .18, .24]); for (const x of [-.32, .32]) for (const z of [-.19, .19]) mk(g, G.cyl8, M.steel, [x, .29, z], [.04, .04, .04]);
  mk(g, foilGeo(.2), c, [0, (y + .3) / 2, 0], [.42, 1, STRUT + .3], [Math.PI / 2, 0, 0]);
  for (let k = 0; k < 4; k++) mk(g, G.box, k % 2 ? M.white : M.red, [.02, y + .62 + k * .16, 0], [.36, .05, .092]);   // draught marks
  mk(g, G.sph, c, [.02, y, 0], [.46, .1, .1]);
  for (const s of [-1, 1]) { const w = grp(g, 0, y, 0); w.rotation.x = s * -.1; mk(w, foilGeo(.12), c, [0, 0, s * .48], [.44, 1, .9]); mk(w, foilGeo(.12), M.red, [-.03, .05, s * .94], [.34, 1, .16], [s * .9, 0, 0]); }
  o.flap = grp(g, -.2, y, 0); for (const s of [-1, 1]) mk(o.flap, G.box, M.amber, [-.07, 0, s * .46], [.16, .018, .72], [s * -.1, 0, 0]);
  o.anim = (o, B, sim, dt) => { o.flap.rotation.z = ease(o, 'st', clamp(B.nLift || 0, -1, 1) * .45, dt); };
};
MD.helm = (o, B, kit) => {
  const {M, G, mk, body, merged} = kit, m = mats(kit), g = o.g, c = body(B, M.white); o.frame = 'block';
  mk(g, G.box, c, [0, -.27, 0], [.98, .46, .98]); mk(g, G.box, M.dark, [0, -.47, 0], [1, .06, 1]); mk(g, G.box, M.red, [0, -.38, 0], [.986, .05, .986]);
  if (!geo.posts) geo.posts = merged([[.44, .18, .44, .07, .46, .07], [.44, .18, -.44, .07, .46, .07], [-.44, .18, .44, .07, .46, .07], [-.44, .18, -.44, .07, .46, .07], [.45, .18, .15, .04, .46, .035], [.45, .18, -.15, .04, .46, .035], [0, .18, .455, .04, .46, .03], [0, .18, -.455, .04, .46, .03]]);
  mk(g, geo.posts, c); mk(g, G.box, M.glass, [0, .17, 0], [.9, .44, .9]);
  mk(g, G.box, c, [.03, .43, 0], [1.1, .07, 1.06]); mk(g, G.box, M.dark, [.56, .39, 0], [.06, .05, 1.0]); mk(g, G.box, M.slate, [-.05, .49, 0], [.6, .05, .6]);
  mk(g, G.box, M.slate, [.26, -.02, 0], [.22, .14, .74]); mk(g, G.box, M.gTeal, [.24, .055, .2], [.12, .01, .2]); mk(g, G.box, M.gAmber, [.24, .055, -.22], [.08, .01, .14]);   // the chart table and its instruments
  o.wheel = grp(g, .1, .08, 0); o.wheel.rotation.y = Math.PI / 2; mk(o.wheel, G.tor, m.plank, null, [.15, .15, .15]); for (let k = 0; k < 4; k++) mk(o.wheel, G.cyl8, m.plank, null, [.012, .4, .012], [0, 0, k / 4 * Math.PI]); mk(g, G.cyl, m.brass, [.13, -.06, 0], [.035, .28, .035]);
  mk(g, G.box, m.dplank, [-.495, -.1, .2], [.02, .72, .3]); mk(g, G.sph, m.brass, [-.51, -.08, .1], [.02, .02, .02]);
  mk(g, G.cyl, M.steel, [-.2, .7, .18], [.018, .42, .018]); mk(g, G.sph, m.lamp, [-.2, .92, .18], [.035, .035, .035]); mk(g, G.cyl, m.brass, [-.2, .56, -.2], [.05, .1, .05]);
  o.anim = (o, B, sim, dt) => { const V = st(sim).V.get(B.sid); o.wheel.rotation.x = -ease(o, 'st', V ? V.h : 0, dt) * 2.4; };
};

// ---------- presets ----------
PRESETS.speedcat = {n: 'Speedcat', make() {
  const f = P();
  for (const k of [-2, 2]) { f.box('hull', -4, 3, 0, 0, k, k)('slope', 4, 0, k, 12)('waterjet', -5, 0, k, 0); f.box('alu', -4, 2, 1, 1, k, k)('slope', 3, 1, k, 0); }
  f.box('alu', -4, 2, 1, 1, -1, 1); for (const k of [-1, 0, 1]) f('slope', 3, 1, k, 0);
  f('cockpit', 0, 2, 0)('slope', 1, 2, 0, 0)('alu', -1, 2, 0)('slope', -2, 2, 0, 2);
  f.box('wing', -4, -4, 3, 3, -2, 2, 0)('alu', -4, 2, -2)('alu', -4, 2, 2);
  return f.cells();
}};
PRESETS.foiler = {n: 'Hydrofoil ferry', make() {
  const f = P();
  f.box('hull', -4, 3, 0, 0, -1, 1)('slope', 4, 0, 0, 12)('slope', 4, 0, -1, 12)('slope', 4, 0, 1, 12);
  f.box('alu', -3, 1, 1, 1, -1, 1)('helm', 2, 1, 0)('alu', 2, 1, -1)('alu', 2, 1, 1);
  for (const k of [-1, 1]) f.box('porthole', -2, 1, 1, 1, k, k);
  for (const i of [-3, 2]) for (const k of [-2, 2]) f('hull', i, 0, k)('hydrofoil', i, -1, k);
  for (const k of [-1, 1]) f('rudder', -4, -1, k, 2)('rudder', -4, -2, k, 2)('screw', -4, -3, k, 0);   // propellers deep enough to stay under when she flies, on legs that steer
  return f.cells();
}};
PRESETS.steamer = {n: 'Paddle steamer', make() {
  const f = P();
  f.box('hull', -6, 5, 0, 0, -1, 1)('slope', 6, 0, 0, 12)('hull', 6, 0, 0)('slope', 7, 0, 0, 12)('slope', 6, 0, 1, 6)('slope', 6, 0, -1, 18);
  f.box('deck', -6, 5, 1, 1, -1, 1)('deck', 6, 1, 0);
  f.box('wood', -4, 2, 2, 2, -1, 1)('helm', 2, 3, 0); f.box('deck', -4, 1, 3, 3, -1, 1);
  for (const k of [-2, 2]) f('paddle', 0, 0, k, 0);
  for (const i of [-1, 0]) f('cyl', i * 2, 4, 0, 1)('cyl', i * 2, 5, 0, 1);
  f('hull', -7, 0, 0)('rudder', -7, -1, 0, 2);
  return f.cells();
}};
