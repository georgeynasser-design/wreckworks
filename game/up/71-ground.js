// Upgrades: vehicle ground physics for the physics modes. Real: tyres that heat, wear and burst, grip that falls with load and
// slip, surfaces, water on the road, brake fade. Arcade (the player only): strong grip, held drifts, boost, tidy jumps, and a
// flip back onto the wheels. How the hooks work: game/up/PHYSICS.md.
const X = UP.now, cl = (v, a, b) => v < a ? a : v > b ? b : v, G9 = 9.81;
const alive = (s, w) => (s.nf[w.hubA] & NF_ALIVE) && s.awakeS[s.ns[w.hubA]] && w.rim.length > 0;
const mounted = (s, w) => w.mount >= 0 && !s.blocks[w.mount].dead;
const ghost = (s, w) => { const S = s.structs[w.sid]; return !!(S && S.ghost) || (w.mount >= 0 && !!s.blocks[w.mount].ghost); };
// a turning force tf (N m, forward roll positive) between a wheel and the block that carries it, the way Sim.wheelForces does it
function twist(s, w, tf) {
  const {px, py, pz, fx, fy, fz} = s, A = w.hubA, B = w.hubB, rim = w.rim;
  let ax = px[B] - px[A], ay = py[B] - py[A], az = pz[B] - pz[A]; const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
  const cx = (px[A] + px[B]) / 2, cy = (py[A] + py[B]) / 2, cz = (pz[A] + pz[B]) / 2, tau = -tf * w.side, N = s.blocks[w.mount].n;
  for (let g = 0; g < 2; g++) {
    const L = g ? N : rim, n = g ? 8 : rim.length, per = (g ? -tau : tau) / n;
    for (let k = 0; k < n; k++) {
      const i = L[k]; let rx = px[i] - cx, ry = py[i] - cy, rz = pz[i] - cz;
      const ra = rx * ax + ry * ay + rz * az; rx -= ra * ax; ry -= ra * ay; rz -= ra * az;
      const R2 = rx * rx + ry * ry + rz * rz; if (R2 < 1e-3) continue;
      const q = per / R2; fx[i] += q * (ay * rz - az * ry); fy[i] += q * (az * rx - ax * rz); fz[i] += q * (ax * ry - ay * rx);
    }
  }
}

// ======================= Ultra realistic =======================
const fLoad = PHYS.feature('real', 'tyreload', 'Tyre load and slip', 'Tyres grip best at about 12% slip and less when sliding, and an overloaded tyre grips less for its load');
const fHeat = PHYS.feature('real', 'tyreheat', 'Tyre heat and wear', 'Sliding heats and wears tyres. Cold or overheated ones grip less');
const fFlat = PHYS.feature('real', 'tyreburst', 'Punctures', 'A badly overheated, worn out or hard-hit tyre bursts, drags and loses grip');
const fSurf = PHYS.feature('real', 'surfaces', 'Surfaces', 'Tarmac, dirt, grass, sand, snow and ice each grip and drag in their own way');
const fAqua = PHYS.feature('real', 'aquaplane', 'Aquaplaning', 'On a wet road tyres start to float at about 90 km/h, sooner if worn or soft');
const fFade = PHYS.feature('real', 'brakefade', 'Brake heat and fade', 'Brakes sized for the load on each wheel, that weaken when they get very hot');
// grip in the dry (tarmac 1), rolling resistance, hard road?, share left when wet
const SF = {
  tarmac: ['Tarmac', 1, .012, 1, .72], concrete: ['Concrete', .95, .012, 1, .74], rock: ['Rock', .85, .02, 1, .65], salt: ['Salt flat', .75, .015, 1, .5],
  gravel: ['Gravel', .58, .03, 0, .9], dirt: ['Dirt', .68, .035, 0, .62], grass: ['Grass', .52, .05, 0, .58], mud: ['Mud', .4, .08, 0, .8],
  sand: ['Sand', .52, .1, 0, 1.05], dust: ['Dust', .55, .05, 0, 1], snow: ['Snow', .25, .035, 0, .8], ice: ['Ice', .1, .006, 1, .6]};
const SCENE = {arena: 'dirt', mars: 'sand', moon: 'dust', titan: 'sand', ocean: 'sand', deep: 'sand', harbour: 'concrete'};
const WORLD = ['mud', 'grass', 'grass', 'dirt', 'mud', 'sand', 'sand', 'rock', 'snow', 'tarmac', 'concrete', 'gravel', 'salt', 'dirt', 'grass'];   // in the order of WorldGen.SURF
const COLD = {moon: 0, mars: -20, titan: -20, orbit: 0};
const SLIP = .12;
// [warm from, hot from, grip lost when cold], by compound: hard, road, soft, slick, off-road, winter
const WARM = [[60, 125, .12], [45, 110, .09], [50, 105, .13], [70, 120, .25], [35, 100, .07], [5, 75, .05]];
const TS = [.5, .6, 1.5, 1.8, .8, 1.1];   // how fast each compound wears
const wetNow = s => s.weather === 'rain' ? 1 : s.weather === 'storm' ? 1.25 : 0;
function surfUnder(s, w) {
  const st = PHYS.st(s); let k = st.surf || SCENE[s.sceneKey] || 'tarmac';
  const x = s.px[w.hubA], z = s.pz[w.hubA];
  if (!st.surf && s.sceneKey === 'world' && typeof WorldGen !== 'undefined') k = WORLD[WorldGen.surfaceAt(x, z)] || 'grass';
  // snow covers everything; on hard roads there are patches of ice under it, some 10 m across
  if (!st.surf && s.weather === 'snow') k = SF[k][3] && Math.sin(x * .11 + 1.7 * Math.sin(z * .07)) * Math.sin(z * .13 + 1.3 * Math.sin(x * .05)) > .62 ? 'ice' : 'snow';
  return SF[k] || SF.tarmac;
}
function rec(s, w) {
  const e = w.x ? w.x.e : null, T0 = COLD[s.sceneKey] !== undefined ? COLD[s.sceneKey] : s.weather === 'snow' ? -4 : wetNow(s) ? 14 : 20;
  return w.gr = {T: T0 + 8, wear: 0, flat: 0, bt: T0, amb: T0, surf: SF.tarmac, g: 1, sl: .76, slip: 0, vs: 0, heat: 0, bheat: 0, N: w.Ns || 0, aq: 0, hot: 0, br: 1, rr: 0, vy: undefined, t: 0,
    N0: w.track ? 6000 : e ? 4500 * (e.R / .8) * (e.W / .4) * Math.sqrt(e.p / 2.2) : 4500, c: e ? e.comp : 1, p: e ? e.p : 2.2, ww: e ? e.W / .4 : 1};
}
function burst(s, w, G, why) {
  if (G.flat || w.track || !fFlat.on || (s.inv && s.invN(w.hubA))) return; G.flat = 1;
  const x = s.px[w.hubA], y = s.py[w.hubA], z = s.pz[w.hubA]; for (let k = 0; k < 6; k++) s.puff(x, y, z, 'smoke', (Math.random() - .5) * 5, 1 + Math.random() * 2, (Math.random() - .5) * 5, .7, .9);
  if (w.sid === s.player) UP.toast('Tyre burst: ' + why);
}
let turn = 0;
PHYS.on('real', 'frame', (s, dt) => {
  const st = PHYS.st(s), L = st.gw || (st.gw = []); L.length = 0; if (!(dt > 0)) return;
  const wet = wetNow(s), n = s.wheels.length; turn++;
  for (let q = 0; q < n; q++) {
    const w = s.wheels[q]; if (!alive(s, w) || ghost(s, w)) continue;
    const G = w.gr || rec(s, w), e = w.x ? w.x.e : null; L.push(w);
    if (s.ground && (!G.t || (turn + q) % 8 === 0)) { G.t = 1; G.surf = surfUnder(s, w); }
    const S = fSurf.on ? G.surf : SF.tarmac, A = w.hubA, v = Math.hypot(s.vx[A], s.vz[A]); G.N += (w.Ns - G.N) * Math.min(1, dt * 12);
    let g = e && fLoad.on ? .7 : 1;   // custom tyres grip about half as much again as their numbers say: this brings a road tyre to 1 g
    // surface and water
    if (fSurf.on) {
      let m = S[1]; if (wet) m *= S[4];
      if (e) { const C = WHEELX.COMPS[e.comp]; m *= S === SF.snow || S === SF.ice ? cl(C.snow / .38, .5, 1.7) : wet ? C.wet / .62 : S[3] ? 1 : Math.sqrt(C.snow / .38); m = Math.min(m, 1.15); m *= w.x.G.clear / (w.ty.pk || 1); }
      else m /= Math.max(.05, s.grip);
      g *= m;
    }
    // rubber floats up on the water: NASA's 63 km/h x sqrt(bar) for a tyre in standing water, a little later on a rainy road
    G.aq = 0;
    if (fAqua.on && wet && S[3] && !w.track && s.g > 0) { const va = 17.5 * Math.sqrt(G.p) / Math.pow(G.ww, .3) * (1 - .25 * G.wear) / Math.sqrt(wet); G.aq = cl((v - va) / 9, 0, 1); g *= 1 - .8 * G.aq; }
    // load: a tyre pressed harder than it was made for grips less for each newton
    if (fLoad.on && G.N > 1) g *= cl(Math.pow(G.N / G.N0, -.13), .62, 1.05);
    G.sl = S[3] ? (S === SF.ice ? .62 : .76) : .7;   // (a locked plain tyre keeps all its rubber points down, so it grips more than these say)
    if (fHeat.on) {
      // heat per newton of load, so a big truck's big tyres warm like a car's. Surface rubber takes about .35 J/K for each newton
      const f = Math.min(1.5, g), use = Math.min(1, G.N / 200), per = f * G.heat / dt;
      G.T += cl((per * .5 + .035 * v * use) / .35 * dt, 0, 60); const cool = .03 + .0045 * v * s.rho / 1.225 + (wet ? .05 : 0) + (S === SF.snow || S === SF.ice ? .06 : 0);
      G.T += (G.amb - G.T) * Math.min(.5, cool * dt); G.T = Math.min(G.T, 320);
      const W = WARM[G.c] || WARM[1];
      if (G.T < W[0]) g *= 1 - W[2] * Math.min(1, (W[0] - G.T) / 60); else if (G.T > W[1]) g *= 1 - .35 * Math.min(1, (G.T - W[1]) / 80);
      if (!w.track) G.wear = Math.min(1, G.wear + per * dt * (TS[G.c] || 1) / 9000 * (S[3] ? 1 : .3) * (1 + Math.max(0, G.T - W[1]) / 25));
      g *= 1 - .18 * G.wear * G.wear;
      G.hot = G.T > W[1] + 85 ? G.hot + dt : 0; if (G.hot > 1.5) burst(s, w, G, 'overheated'); else if (G.wear >= 1) burst(s, w, G, 'worn through');
    }
    G.heat = 0;
    if (G.flat) g *= .55;
    // rolling resistance: heavier wheels sink deeper into soft ground; a flat tyre drags
    G.rr = (fSurf.on ? Math.max(0, S[2] - .008) * (S[3] || w.track ? 1 : cl(Math.pow(G.N / G.N0, .3) * Math.sqrt(G.p / 2.2), .6, 1.6)) * (w.track ? .5 : 1) : 0) + (G.flat ? .14 : 0);
    // brakes: heat from what they turn into it. About .2 J/K for each newton they carry: one stop from 100 km/h adds some 80 degrees
    if (fFade.on) {
      const big = e ? Math.max(.4, e.brk / 2600) : 1; G.bt += G.bheat / Math.max(900, G.N0 * .55, G.N * .55) / (.2 * big); G.bt += (G.amb - G.bt) * Math.min(.5, (.012 + .0011 * v * (s.rho > 0 ? 1 : .1)) * dt);
      G.bt = Math.min(G.bt, 1000); G.br = 1 - .62 * cl((G.bt - 380) / 380, 0, 1);
    } else G.br = 1;
    G.bheat = 0; G.g = cl(g, .02, 2.2);
    if (!isFinite(G.T + G.wear + G.bt + G.g)) w.gr = null;
  }
});
PHYS.on('real', 'forces', (s, h) => {
  const L = s.phs.gw; if (!L) return; const {vx, vy, vz, px, py, pz, fx, fz, nm} = s, I = s.input;
  for (let q = 0; q < L.length; q++) {
    const w = L[q], G = w.gr, A = w.hubA, B = w.hubB; if (!G || !(s.nf[A] & NF_ALIVE)) continue;
    let ax = px[B] - px[A], ay = py[B] - py[A], az = pz[B] - pz[A]; const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
    const ux = (vx[A] + vx[B]) / 2, uy = (vy[A] + vy[B]) / 2, uz = (vz[A] + vz[B]) / 2, om = -w.om * w.side, V = Math.hypot(ux, uz), N = w.Ns;
    // the slide of the contact patch over the ground, along and across together
    let vs = 0, side = 0; const d2 = ax * ax + az * az;
    if (N > 5 && d2 > .09) { const R = w.Rr / Math.sqrt(d2), ry = -d2 * R, rx = ax * ay * R, rz = az * ay * R; const qx = ux + om * (ay * rz - az * ry), qz = uz + om * (ax * ry - ay * rx); vs = Math.hypot(qx, qz); side = (qx * ax + qz * az) / Math.sqrt(d2); }
    G.vs += (vs - G.vs) * Math.min(1, h / .02); const sl = G.vs / Math.max(V, 3); G.slip = sl;
    let g = G.g;
    // a custom tyre has its own slip curve (Sim.tyrePatch)
    if (fLoad.on && w.ty.std) g *= sl <= SLIP ? .86 + .14 * sl / SLIP : G.sl + (1 - G.sl) * Math.exp((SLIP - sl) / .22);
    // plain tyres touch the road one rubber point at a time, and those bend sideways before they bite, so a rolling one corners on
    // under half of its grip. This adds the side force a whole contact patch would give, on the same curve
    if (fLoad.on && w.ty.std && !w.track && vs > .02) { const F = .6 * g * N * Math.min(1, sl / SLIP), k = Math.min(F / Math.max(vs, G.vs), .4 * (nm[A] + nm[B]) / h) * side / 2 / Math.sqrt(d2); fx[A] -= k * ax; fz[A] -= k * az; fx[B] -= k * ax; fz[B] -= k * az; }
    w.ty.gk = g; if (N > 5 && G.vs > .25) G.heat += Math.min(G.vs, 40) * h;
    if (G.rr > 0 && N > 5 && V > .02) { const k = Math.min(G.rr * N / Math.max(V, .6), .4 * (nm[A] + nm[B]) / h) / 2; fx[A] -= k * ux; fz[A] -= k * uz; fx[B] -= k * ux; fz[B] -= k * uz; }
    if (!fFade.on || w.sid !== s.player || !mounted(s, w)) continue;
    const bk = I.brake ? 1 : s.iceBrake || 0; if (!(bk > 0)) continue;
    const c = cl(w.om / 1.2, -1, 1);
    if (w.x) { const T = w.x.e.brk * w.brkF * bk * w.absF; if (T > 0) { G.bheat += T * G.br * Math.abs(w.om) * h; if (G.br < .999) twist(s, w, c * T * (1 - G.br)); } } else {
      // plain wheels: a load-sensing valve sets the pressure for a dry road, so on a slippery one they still lock
      const T = Math.max(150, 1.02 * N * w.Rr) * bk * G.br; G.bheat += T * Math.abs(w.om) * h; twist(s, w, c * (WHEEL.BRAKE * bk - T));
    }
  }
});
PHYS.on('real', 'after', (s, dt) => {   // a wheel stopped dead by a drop or a blow can burst its tyre
  const L = s.phs && s.phs.gw; if (!L) return;
  for (const w of L) { const G = w.gr; if (!G) continue; const A = w.hubA, vx = s.vx[A], vy = s.vy[A], vz = s.vz[A]; if (G.vy !== undefined && G.t > .5 && fFlat.on && !G.flat && Math.hypot(vx - G.vx, vy - G.vy, vz - G.vz) > 11 * cl(Math.sqrt(G.p / 2.2), .7, 1.2)) burst(s, w, G, 'hit too hard'); G.vx = vx; G.vy = vy; G.vz = vz; }
});
const mineW = s => { const L = s.phs && s.phs.gw; return L ? L.filter(w => w.sid === s.player && w.gr && mounted(s, w)) : []; };
PHYS.hud('real', 'tyres', s => {
  if (!fHeat.on) return null; const L = mineW(s).filter(w => !w.track); if (!L.length) return null; let T = -99, wr = 0, fl = 0, o = 0; for (const w of L) { const G = w.gr, W = WARM[G.c] || WARM[1]; if (G.T > T) T = G.T; wr = Math.max(wr, G.wear); fl += G.flat; o = Math.max(o, (G.T - W[1]) / 80); }
  const W = WARM[L[0].gr.c] || WARM[1];
  return {label: fl ? 'Tyres: ' + fl + ' flat' : o > 0 ? 'Tyres too hot' : T < W[0] - 15 ? 'Tyres cold' : 'Tyres', value: Math.round(T) + '° ' + Math.round((1 - wr) * 100) + '%', bar: 1 - wr, warn: fl > 0 || o > 0 || wr > .75};
});
PHYS.hud('real', 'road', s => { if (!fSurf.on || X.air) return null; const L = mineW(s); if (!L.length) return null; let aq = 0, G = L[0].gr; for (const w of L) aq = Math.max(aq, w.gr.aq); return {label: 'Ground', value: aq > .15 ? 'Aquaplaning' : (wetNow(s) && G.surf !== SF.snow ? 'Wet ' + G.surf[0].toLowerCase() : G.surf[0]), warn: aq > .15 || G.surf === SF.ice}; });
PHYS.hud('real', 'brakes', s => { if (!fFade.on) return null; let T = 0; for (const w of mineW(s)) T = Math.max(T, w.gr.bt); return T > 180 ? {label: T > 400 ? 'Brakes fading' : 'Brakes', value: Math.round(T) + '°', bar: T / 800, warn: T > 400} : null; });

// ======================= Arcade: the player's vehicle only =======================
const aGrip = PHYS.feature('arcade', 'grip', 'Grip and quick steering', 'Strong tyres, brakes and pull, and steering that answers at once');
const aDrift = PHYS.feature('arcade', 'drift', 'Easy drifts', 'Tap the brake while turning at speed: it slides, holds its angle and fills boost. Straighten up to end it');
const aAir = PHYS.feature('arcade', 'jumps', 'Jump help', 'Levels a jumping car, lets you turn it gently in the air (Brake + steer rolls it), and softens the landing');
const aFlip = PHYS.feature('arcade', 'flip', 'Flip back over', 'A car stuck on its roof rolls back onto its wheels');
const aDown = PHYS.feature('arcade', 'downforce', 'Planted', 'Extra downforce with speed, so cars hold on over bumps and round loops');
const lifts = s => s.engines.some(e => { const B = s.blocks[e.b], D = DIRS[e.rot]; return !B.dead && B.sid === s.player && D && Math.abs(D[1]) > .5; });
function scan(s, Q) {   // the vehicle's mass points, its size, and whether it is a car at all: only when it has changed
  const L = PHYS.mine(s), N = []; for (const b of L) { const B = s.blocks[b]; if (!B.dead && !B.ghost) for (const i of B.n) if (!(s.nf[i] & NF_STATIC)) N.push(i); }
  let m = 0, r = 1; for (const i of N) { m += s.nm[i]; r = Math.max(r, Math.hypot(s.px[i] - s.com[0], s.py[i] - s.com[1], s.pz[i] - s.com[2])); }
  Q.N = Int32Array.from(N); loose(Q, false); Q.k = m > 0 ? cl(s.mass / m, 1, 2.5) : 0; Q.r = r; Q.W = s.wheels.filter(w => w.sid === s.player && mounted(s, w)); Q.lift = lifts(s);
  Q.push = s.engines.some(e => { const B = s.blocks[e.b]; return !B.dead && B.sid === s.player && !B.bt.naval; });   // wings and an engine: maybe a plane
  Q.lift = Q.lift || s.balloons.some(b => { const B = s.blocks[b]; return B && B.sid === s.player && !B.dead; });
}
// Sim.wheelDamp holds each wheel against its mount, which also brakes the whole car's roll: let go of it while a flip or a jump turns it
function loose(Q, on) { if (Q.lo === on) return; Q.lo = on; for (const w of Q.W) { if (on) { if (w.dmpC > 0) { w.dC0 = w.dmpC; w.dmpC = 0; } } else if (w.dC0) { w.dmpC = w.dC0; w.dC0 = 0; } } }
const stop = Q => { Q.on = false; Q.a[0] = Q.a[1] = Q.a[2] = Q.w[0] = Q.w[1] = Q.w[2] = 0; };
PHYS.on('arcade', 'input', (s, dt, I) => {
  const Q = PHYS.st(s).car; if (!Q || s.structs[s.player].foe) return; const v = Q.v || 0, sN = Q.steer = cl(I.steer / Math.max(.16, 1 / (1 + Math.pow(Math.max(0, v - 9) / 16, 1.4))), -1, 1);
  Q.brake = !!I.brake; Q.drive = I.drive; Q.pitch = I.pitch; Q.held = I.brake ? Q.held + dt : 0;
  if (!aDrift.on || !Q.car || s.empT > 0) { Q.dr = 0; return; }
  if (!Q.dr && Q.ground > .1 && I.brake && Q.held < .4 && Math.abs(sN) > .3 && Q.vf > 8) { Q.dr = Math.sign(sN); Q.dt = 0; Q.off = 0; Q.dv = v; }
  if (Q.dr) {
    Q.dt += dt; const a = sN * Q.dr; Q.off = Math.abs(sN) < .12 ? Q.off + dt : a < -.5 ? Q.off + dt * .8 : 0;
    if (Q.off > .3 && a < -.5) { Q.dr = -Q.dr; Q.off = 0; }   // steer the other way and hold it: the slide swings over
    else if (Q.off > .3 || Q.vf < 4.5 || Q.airT > .5 || (Q.held > .5 && !(I.drive > 0))) Q.dr = 0;
    if (Q.dr) I.brake = false;
  }
});
PHYS.on('arcade', 'frame', (s, dt) => {
  const st = PHYS.st(s), Q = st.car || (st.car = {a: [0, 0, 0], w: [0, 0, 0], N: new Int32Array(0), W: [], om: [0, 0, 0], pf: null, n: -1, dr: 0, held: 0, ground: 0, airT: 0, still: 0, flip: 0, steer: 0, drive: 0, pitch: 0, slide: 0, ang: 0, vf: 0, v: 0});
  const F = s.frame, P = s.structs[s.player]; if (!F || !P || !(dt > 0) || !s.vel) { stop(Q); return; }
  const key = P.blocks.length * 1e5 + s.nbroken * 7 + s.wheels.length + s.player * 1e8; if (key !== Q.n || (Q.t = (Q.t || 0) + dt) > 1) { Q.n = key; Q.t = 0; scan(s, Q); }
  const a = Q.a, W = Q.w, v = s.vel, g = s.g, u0 = F[3], u1 = F[4], u2 = F[5], f0 = F[0], f1 = F[1], f2 = F[2], r0 = F[6], r1 = F[7], r2 = F[8]; a[0] = a[1] = a[2] = W[0] = W[1] = W[2] = 0;
  // how it is turning, from its own axes
  if (Q.pf && Q.ref === s.ref) { let x = 0, y = 0, z = 0; const p = Q.pf; for (let k = 0; k < 9; k += 3) { x += p[k + 1] * F[k + 2] - p[k + 2] * F[k + 1]; y += p[k + 2] * F[k] - p[k] * F[k + 2]; z += p[k] * F[k + 1] - p[k + 1] * F[k]; } const k = Math.min(1, dt * 25), i = 1 / (2 * dt); Q.om[0] += (x * i - Q.om[0]) * k; Q.om[1] += (y * i - Q.om[1]) * k; Q.om[2] += (z * i - Q.om[2]) * k; }
  Q.pf = F; Q.ref = s.ref;
  let load = 0, on = 0, drv = 0; for (const w of Q.W) { if (!alive(s, w)) continue; if (w.Ns > 20) { on++; load += w.Ns; } if (w.motor || w.iceT) drv++; }
  Q.car = Q.W.length >= 2 && !X.flyer && !X.wet && (X.wing < 3 || (drv > 0 && X.wing < 8 && !Q.push)) && !Q.lift && !P.foe && s.empT <= 0 && s.g > .5 && Q.N.length > 0; const grd = on >= Math.min(2, Q.W.length);
  if (grd) { Q.ground += dt; Q.airT = 0; } else { Q.ground = Math.max(0, Math.min(Q.ground, .12) - dt); Q.airT += dt; if (Q.airT <= dt * 1.5) Q.hold = Q.pitch; }
  const vf = v[0] * f0 + v[1] * f1 + v[2] * f2, vr = v[0] * r0 + v[1] * r1 + v[2] * r2, sp = Math.hypot(vf, vr); Q.v = Math.hypot(v[0], v[2]); Q.vf = vf;
  // tyres: strong, and weather matters about half as much
  Q.slide += ((Q.dr ? 1 : 0) - Q.slide) * Math.min(1, dt * (Q.dr ? 12 : 4));
  for (const w of Q.W) { const T = w.ty; if (!aGrip.on || P.foe) { T.gk = Q.car && Q.slide > .02 ? 1 - .55 * Q.slide : undefined; continue; } const k = w.x ? 1.25 * Math.pow(w.x.G.clear / (T.pk || 1), .55) : 1.4 * Math.pow(Math.max(.1, s.grip), -.55); T.gk = k * (1 - .65 * Q.slide); }
  if (!Q.car) { Q.dr = 0; Q.flip = 0; loose(Q, false); Q.on = false; return; } Q.on = true;
  const om = Q.om, wu = om[0] * u0 + om[1] * u1 + om[2] * u2, wf = om[0] * f0 + om[1] * f1 + om[2] * f2, wr = om[0] * r0 + om[1] * r1 + om[2] * r2, am = 4 * G9 / Q.r;
  const sN = Q.steer, drive = Q.drive, B = PHYS.boost(s); let af = 0, ar = 0, au = 0, tu = 0, tf = 0, tr = 0; Q.ang = sp > 4 ? Math.abs(Math.atan2(vr, vf)) * 57.3 : 0;
  if (grd) {
    const V = Math.max(sp, 1), q = Math.min(1, sp / 5);
    if (Q.dr) {
      // held drift: nose this far inside the way it is going, on a curve set by the steering
      const d = Q.dr, k = sN * d, sl = Math.atan2(-vr, vf) * d, path = (.42 + .33 * k) * G9, want = .5 + .24 * k, wt = d * (path / V + cl(want - sl, -.6, .6) * 3.2);
      tu = -(wt + wu) * 9;
      const px = path * d * .8, c = vf / V, n = vr / V;   // sideways of the way it is going (right positive), and along it to keep the speed up
      let al = drive > 0 ? cl((Math.max(Q.dv * .97, 15) - sp) * 1.2, 0, .75 * G9) * drive : -.05 * G9;
      af = al * c - px * n; ar = al * n + px * c;
      if (Q.ang > 12) PHYS.addBoost(s, dt * .2 * Math.min(1.4, Q.ang / 28));
    } else if (aGrip.on) {
      const wt = sN * Math.sign(vf || 1) * Math.min(sp / (4.5 + Q.r), 1.25 * G9 / V);
      tu = -(wt + wu) * 7 * q * (Math.abs(sN) > .02 || Math.abs(wu) > .15 ? 1 : .3); ar = -cl(vr * 4.5, -G9, G9) * q;
    }
    if (aGrip.on && !Q.dr) {
      if (drv && drive) af += drive * vf >= -1 ? drive * .42 * G9 * cl(1.25 - Math.abs(vf) / (drive > 0 ? 40 : 14), 0, 1) : drive * .5 * G9;
      if (Q.brake && sp > .3) af -= cl(vf * 5, -.45 * G9, .45 * G9);
    }
    // the wheels' motors drag past their top speed: the push makes up for that too
    if (B > 0) { let dr = 0; for (const w of Q.W) if (!w.x && w.motor && !s.ices.length && drive > 0) dr += cl((w.om - (w.track ? 30 : w.omax)) * WHEEL.TMAX / 5, 0, WHEEL.TMAX) / w.Rr; af += B * (.95 * G9 * cl((78 - vf) / 14, 0, 1) + dr / Math.max(1, s.mass)); }
    if (aDown.on) au -= G9 * (.08 + .35 * Math.min(1, sp * sp / 900));
    // hold it upright against rolling over in a hard turn
    tf = -wf * 4; if (s.ground && s.terrain && u1 > .3 && s.com[1] - s.terrain.h(s.com[0], s.com[2]) < Q.r + 1) {
      const T = s.terrain, x = s.com[0], z = s.com[2], nx = (T.h(x - 1, z) - T.h(x + 1, z)) / 2, nz = (T.h(x, z - 1) - T.h(x, z + 1)) / 2, nl = 1 / Math.sqrt(1 + nx * nx + nz * nz);
      const ex = (u1 * nz - u2) * nl, ey = (u2 * nx - u0 * nz) * nl, ez = (u0 - u1 * nx) * nl; tf += cl((ex * f0 + ey * f1 + ez * f2) * 22, -5, 5);
    }
  } else if (aAir.on && Q.airT > .12 && X.gap > .25) {
    const pit = Math.abs(Q.pitch - (Q.hold || 0)) > .3 ? Q.pitch : 0; if (!Q.pitch) Q.hold = 0;
    const roll = Q.brake ? sN : 0, yaw = Q.brake ? 0 : sN, lev = pit || roll ? 0 : 1;
    // level: up toward straight up, nose along the way it is flying down to a third of a right angle
    const ex = -u2, ez = u0; tf = (ex * f0 + ez * f2) * 7 * lev; tr = (ex * r0 + ez * r2) * 7 * lev;
    tf += (roll * 3.2 - wf) * 3; tr += (-pit * 2.4 - wr) * 3; tu = (-yaw * 1.6 - wu) * 2.5;
    if (B > 0) af += B * .35 * G9;
    // a soft landing: ease off all but 5 m/s of the fall over the last of the drop
    const vy = v[1]; if (vy < -5.5 && u1 > .5 && X.gap < 30 && X.gap / -vy < .3) { const lift = cl((vy * vy - 25) / (2 * Math.max(.3, X.gap)) + g, 0, 4.5 * G9); a[1] += Math.min(lift, (-vy - 5) / dt * .5); }
  }
  // on its roof or side and nearly still: lift it and roll it over
  if (Q.flip > 0) {
    Q.flip -= dt; const c = u1, ax = Math.hypot(u0, u2), hy = Q.fy + Math.min(2.2, .5 + Q.r * .5);
    if (c > .93 && Math.hypot(om[0], om[1], om[2]) < 1.2) Q.flip = 0;
    else { af = ar = au = tu = tr = 0; a[0] = -v[0] * 3; a[2] = -v[2] * 3; a[1] = c < .8 ? cl(g + (hy - s.com[1]) * 14 - v[1] * 5, 0, 3 * G9) : cl(g * .8 - v[1] * 3, 0, 2 * G9); const an = Math.acos(cl(c, -1, 1));
      // turn about its own length when it is over sideways, about whichever way is shorter otherwise
      let ex = -u2, ez = u0; const el = ax > .15 ? ax : 0; if (el) { ex /= el; ez /= el; } else { ex = f0 * Q.side; ez = f2 * Q.side; }
      if (c < .2) { const fl = Math.hypot(f0, f2); if (fl > .3) { ex = f0 / fl * Q.side; ez = f2 / fl * Q.side; } }   // from right over, keep rolling the same way
      W[0] = (ex * Math.min(3.2, an * 3) - om[0]) * 8; W[1] = -om[1] * 6; W[2] = (ez * Math.min(3.2, an * 3) - om[2]) * 8; tf = 0; }
    Q.still = 0;
  } else if (aFlip.on && u1 < .35 && Math.hypot(v[0], v[1], v[2]) < 1.2 && X.gap < 1.5) { Q.still += dt; if (Q.still > 1.3) { Q.flip = 2.6; Q.fy = s.com[1]; Q.side = u0 * f2 - u2 * f0 >= 0 ? 1 : -1; Q.still = -2.5; } } else if (Q.still > 0) Q.still = 0; else if (Q.still < 0) Q.still = Math.min(0, Q.still + dt);
  loose(Q, Q.flip > 0 || (aAir.on && Q.airT > .12 && X.gap > .6));
  a[0] += f0 * af + r0 * ar + u0 * au; a[1] += f1 * af + r1 * ar + u1 * au; a[2] += f2 * af + r2 * ar + u2 * au;
  W[0] += u0 * tu + f0 * tf + r0 * tr; W[1] += u1 * tu + f1 * tf + r1 * tr; W[2] += u2 * tu + f2 * tf + r2 * tr;
  const A = Math.hypot(a[0], a[1], a[2]), M = Math.hypot(W[0], W[1], W[2]); if (!isFinite(A + M)) { stop(Q); return; }
  if (A > 5 * G9) for (let k = 0; k < 3; k++) a[k] *= 5 * G9 / A; if (M > am) for (let k = 0; k < 3; k++) W[k] *= am / M;
  Q.x = s.com[0]; Q.y = s.com[1]; Q.z = s.com[2]; if (A + M < 1e-3) Q.on = false;
});
PHYS.on('arcade', 'forces', (s, h) => {
  const Q = s.phs.car; if (!Q || !Q.on) return; const {px, py, pz, fx, fy, fz, nm, nf} = s, N = Q.N, k = Q.k, v = s.vel, a = Q.a, W = Q.w;
  const cx = Q.x += v[0] * h, cy = Q.y += v[1] * h, cz = Q.z += v[2] * h, a0 = a[0], a1 = a[1], a2 = a[2], w0 = W[0], w1 = W[1], w2 = W[2];
  for (let j = 0; j < N.length; j++) {
    const i = N[j]; if (!(nf[i] & NF_ALIVE)) continue; const m = nm[i] * k, x = px[i] - cx, y = py[i] - cy, z = pz[i] - cz;
    fx[i] += m * (a0 + w1 * z - w2 * y); fy[i] += m * (a1 + w2 * x - w0 * z); fz[i] += m * (a2 + w0 * y - w1 * x);
  }
});
PHYS.hud('arcade', 'drift', s => { const Q = s.phs && s.phs.car; return Q && Q.dr && Q.ang > 8 ? {label: 'Drift', value: Math.round(Q.ang) + '°', bar: Q.ang / 60} : null; });
UP.help('Driving in the physics modes', '<b>Arcade</b>: tap Brake while turning at speed to start a drift; steer to widen or tighten it, straighten to end it. It fills boost. In the air, steer to turn, and hold Brake to roll instead. On its roof, a car flips back by itself. <b>Ultra realistic</b>: warm your tyres before pushing hard, brake early on wet or loose ground, slow down in rain (over about 90 km/h tyres float on the water), and rest hot brakes. Landing from a big drop can burst a tyre.');
