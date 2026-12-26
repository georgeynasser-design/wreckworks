// ---------- finding and hiding: radar, sonar, cloaks, jamming, decoys, sonobuoys and the scope ----------
// One set of rules decides who can find whom (radarOf, hearOf, eyeOf). The player's scope and Naval.canDetect, which
// computer-run ships use, both read them, so a cloak or a quiet engine works the same on everybody.
//
// For the other modules:
//   Naval.canDetect(sim, from, to)  0..1     Naval.contacts(sim)          what the player can see
//   Naval.selected(sim)  the contact picked on the scope, or null          Naval.select(sim, sid)
//   Naval.cloaked(sim, sid)  hidden right now                              Naval.revealed(sim, sid)  seen through its cloak: it just fired
//   Naval.reveal(sim, sid, seconds)                                        Naval.jammed(sim, from, to)  locks take three times as long
//   Naval.setRadar / setCloak / setJammer(sim, sid, on), Naval.ping(sim, sid), Naval.dropDecoys(sim, sid), Naval.dropBuoy(sim, sid)
//   Naval.radarWarn(sim, sid)  [{sid, a, q}]: radars that are looking at sid and their bearing (atan2(z, x))
//   Naval.sense.radar / .sonar / .eye(sim, from, to)  0..1, each sense on its own
//   Naval.decoys  [{p, v, t: seconds left, kind: 'chaff'|'noise', sid, id}]
const TAU = Math.PI * 2, LS = 'wreckworks3d.scope';
const EYE = 900, EYE_SUB = 40, BURN = 150, ESM = 1.5;                      // metres; how much further a radar is heard than it sees
const CLOAK = {use: 25, fill: 40, drop: 5}, TURN = 2.4;                    // seconds; TURN: one turn of an ordinary radar
const PING = {spd: 450, cd: 4, keep: 8}, JAM = {R: 3500, half: .35, cut: .5};   // JAM.half: half the width of its beam (rad)
const DEC = {chaff: 3, chaffT: 9, chaffR: 14, noise: 3, noiseT: 20, noiseR: 16, cd: .8}, BUOY = {n: 4, T: 240, R: 900, cd: 1.5};
const FIRED = new Set(['launch', 'auto', 'flak', 'rail', 'gun', 'mortar', 'cgun', 'torpfire', 'dcdrop', 'hedge', 'minelay', 'deckgun', 'bigturret', 'ciws', 'broadside', 'asmfire', 'vlsfire', 'samfire', 'harpoon', 'wcannon', 'greek', 'lance', 'kraken']);
const angD = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; return d; };
const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null;
const now = () => performance.now();
let uid = 0;
Naval.decoys = [];

// this sim's sensor state
const st = sim => { const N = Naval.st(sim); return N.sens || (N.sens = {own: [], sig: [], los: new Map(), see: new Map(), hgt: new Map(), tr: new Map(), objs: [], props: [], buoys: [], pings: [], fix: new Map(), jams: [], warn: [], list: [], vs: [],
  ang: 0, objT: 0, propT: 0, losN: 0, sigN: 0, foeT: 0, listT: 0, eyeT: 0, sel: null, selLost: 0, land: null, landI: 0, rng: -1, pinged: null, any: false, ms: 0, n: 0}); };
// one vessel's switches and charges. Radars start switched on; other players' come over the network (S.nv.sn)
const own = (sim, sid) => { const L = st(sim).own; return L[sid] || (L[sid] = {radar: true, jam: false, cloak: false, ch: 1, rev: -9, cdD: 0, cdB: 0, pingT: -9, pingR: -9, t0: 0, auto: 0}); };
const netBits = S => { const a = S && S.nv && S.nv.sn; return Array.isArray(a) ? [num(a[0], 0, 15) | 0, (num(a[1], 0, 100) || 0) / 100, (num(a[2], 0, 100) || 0) / 100] : null; };
const powered = (sim, sid) => !(sid === sim.player && sim.empT > 0) && !(sim.structs[sid] && sim.structs[sid].empT > 0);
const has = (sim, k, sid) => Naval.has(sim, k, sid);

// ---------- what a vessel looks like to a sensor ----------
const SHARP = new Set(['slope', 'corner', 'icorner', 'wedge', 'wedgetop', 'pyramid']);
const SOFT = {wood: .6, rubber: .6, foam: .5, glass: .7, kevlar: .7};
const WNOISE = {screw: 1, bigscrew: 1, marine: .85, outboard: .9, azipod: .8, waterjet: .7, paddle: .8, bowthrust: .5, pumpjet: .1, oar: .12};
// how many of a block's faces the sea and sky can reach (not the ones round a closed-in hold). Worked out again only when
// blocks have been lost
function faces(sim, S, n) {
  if (S._sfN === n || S.ghost) return; S._sfN = n;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], L = [];
  for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; L.push(B); const g = [B.gi, B.gj, B.gk]; for (let a = 0; a < 3; a++) { if (g[a] < lo[a]) lo[a] = g[a]; if (g[a] > hi[a]) hi[a] = g[a]; } }
  const X = hi[0] - lo[0] + 3, Y = hi[1] - lo[1] + 3, Z = hi[2] - lo[2] + 3; if (!L.length || !(X * Y * Z < 2e5)) { for (const B of L) B._sf = 2; return; }
  const at = (i, j, k) => ((i - lo[0] + 1) * Y + j - lo[1] + 1) * Z + k - lo[2] + 1, G = new Uint8Array(X * Y * Z), Q = [0]; for (const B of L) G[at(B.gi, B.gj, B.gk)] = 1;
  G[0] = 2; while (Q.length) { const q = Q.pop(), k = q % Z, r = (q - k) / Z, j = r % Y, i = (r - j) / Y; if (k > 0 && !G[q - 1]) { G[q - 1] = 2; Q.push(q - 1); } if (k < Z - 1 && !G[q + 1]) { G[q + 1] = 2; Q.push(q + 1); } if (j > 0 && !G[q - Z]) { G[q - Z] = 2; Q.push(q - Z); } if (j < Y - 1 && !G[q + Z]) { G[q + Z] = 2; Q.push(q + Z); } if (i > 0 && !G[q - Y * Z]) { G[q - Y * Z] = 2; Q.push(q - Y * Z); } if (i < X - 1 && !G[q + Y * Z]) { G[q + Y * Z] = 2; Q.push(q + Y * Z); } }
  for (const B of L) { let f = 0; for (const d of DIRS) if (G[at(B.gi + d[0], B.gj + d[1], B.gk + d[2])] === 2) f++; B._sf = f; }
}
// {n, A: outside area above water, refl: how well it reflects radar 0..1, an: share of the wet hull in anechoic tile, R: radar range, ...}
function sig(sim, sid) {
  const X = st(sim), c = X.sig[sid], S = sim.structs[sid]; if (!S) return null;
  if (c && sim.time - c.t < 1 && sim.time >= c.t) return c;
  if (c && X.sigN >= 2) return c;                                          // at most two looked at afresh in one frame
  X.sigN++;
  const o = Naval.body(sim, sid); if (!o) return X.sig[sid] = null;
  faces(sim, S, o.n);
  const sea = sim.seaAt(o.c[0], o.c[2]), py = sim.py, r = {t: sim.time, n: o.n, A: 0, refl: 1, an: 0, R: 0, sharp: false, up: false, wet: o.lo < sea - .1, son: 0, tow: 0, esm: false, mast: 0, eng: 0, cloak: false, jam: false, naval: false};
  let A = 0, Ar = 0, U = 0, Ua = 0;
  for (const b of S.blocks) {
    const B = sim.blocks[b]; if (B.dead || B.invisible) continue;
    const bt = B.bt, y = (py[B.n[0]] + py[B.n[7]]) / 2, f = B._sf === undefined ? 1.5 : B._sf;
    if (bt.naval) r.naval = true;
    if (y > sea + .2) { A += f; Ar += f * (bt.ram_ || B.mat === 'stealth' ? .05 : B.form && SHARP.has(B.fkey) ? .4 : SOFT[B.mat] || 1); if (bt.radar && bt.radar > r.R) { r.R = bt.radar; r.sharp = !!bt.sharp; } if (bt.jam) r.jam = true; }
    else { U += f; if (bt.anech) Ua += f; if (bt.sonar) { if (bt.tow) r.tow = bt.sonar; else r.son = Math.max(r.son, bt.sonar); r.tb = bt.tow ? b : r.tb; } }
    if (bt.tow && y > sea + .2 && y < sea + 3.5) { r.tow = bt.sonar; r.tb = b; }   // the winch can sit on a low stern: only the cable has to be wet
    if (bt.cloak) r.cloak = true;
    if (bt.radar || bt.sonar || bt.jam || bt.cloak) r.esm = true;
    if ((bt.peri || bt.snork) && y > sea - 10) { const top = Math.max(py[B.n[0]], py[B.n[7]]) + (B.mast || 0);   // B.mast: how far it is raised (the submarine module's)
      if (top > sea) r.mast = 1; }
  }
  r.A = A; r.refl = A > 0 ? Ar / A : 1; r.an = U > 0 ? Ua / U : 0; r.up = A > 0;
  if (S.ghost) { const q = netBits(S); if (q) { r.refl = 1 - q[1]; r.an = q[2]; } }
  for (const e of sim.engines) { const k = WNOISE[e.type]; if (k && e.b !== undefined && sim.blocks[e.b].sid === sid && !sim.blocks[e.b].dead) r.eng = Math.max(r.eng, k * Math.abs(e.level)); }
  return X.sig[sid] = r;
}
// how loud it is under water, 0..1: engines (written by the propeller module), less what its tiles soak up
function loud(sim, sid) {
  const s = sig(sim, sid), o = Naval.body(sim, sid); if (!s || !o) return 0;
  const N = Naval.st(sim).noise, raw = N && typeof N[sid] === 'number' && isFinite(N[sid]) ? N[sid] : s.eng;
  const flow = Math.min(.2, Math.pow(Math.hypot(o.v[0], o.v[2]) / 28, 2));   // water rushing past the hull
  return Math.max(0, Math.min(1, Math.max(raw, flow, .012))) * (1 - .6 * s.an);
}
// terrain height from a coarse grid that is filled in as it's needed (the open world's terrain is slow to work out)
function gh(sim, x, z) {
  const X = st(sim), c = sim.lim > 8000 ? 24 : 12, i = Math.round(x / c), j = Math.round(z / c), k = (i + 5000) * 10007 + j;
  let h = X.hgt.get(k); if (h === undefined) { if (X.hgt.size > 40000) X.hgt.clear(); h = sim.sceneKey === 'world' ? sim.hFast(i * c, j * c) : sim.terrain.h(i * c, j * c); X.hgt.set(k, h); }
  return h;
}
// is land in the way? {r: clear for radar and eyes, s: clear for sound under water}. Remembered for a second or so
function los(sim, a, b, oa, ob, tall) {
  if (!sim.ground) return {r: true, s: true};
  const X = st(sim), k = a * 8192 + b, L = X.los.get(k);
  if (L && sim.time - L.t < 1.3 && sim.time >= L.t) return L;
  if (L && X.losN >= 3) return L;                                          // three marches a frame at most
  X.losN++;
  const x0 = oa.c[0], z0 = oa.c[2], y0 = oa.hi + .5, dx = ob.c[0] - x0, dz = ob.c[2] - z0, y1 = (ob.hi === undefined ? ob.c[1] : ob.hi) + (tall || 0), d = Math.hypot(dx, dz), n = Math.max(3, Math.min(56, Math.ceil(d / 18)));
  let r = true, s = true; const w = sim.water > -1e8 ? sim.water - .4 : 1e9;
  for (let i = 1; i < n && (r || s); i++) { const f = i / n, h = gh(sim, x0 + dx * f, z0 + dz * f); if (h > y0 + (y1 - y0) * f) r = false; if (h > w) s = false; }
  const o = {t: sim.time + (uid++ % 7) * .04, r, s}; X.los.set(k, o); return o;
}

// ---------- the rules ----------
const radarOn = (sim, sid) => { const S = sim.structs[sid]; if (!S || !powered(sim, sid)) return false; if (S.ghost) { const q = netBits(S); return q ? !!(q[0] & 1) : true; } return own(sim, sid).radar; };
const jamOn = (sim, sid) => { const S = sim.structs[sid]; if (!S || !powered(sim, sid)) return false; if (S.ghost) { const q = netBits(S); return !!q && !!(q[0] & 4); } return own(sim, sid).jam; };
Naval.revealed = (sim, sid) => { const S = sim.structs[sid]; if (!S) return false; if (S.ghost) { const q = netBits(S); return !!q && !!(q[0] & 8); } return sim.time - own(sim, sid).rev < CLOAK.drop; };
Naval.cloaked = (sim, sid) => {
  const S = sim.structs[sid]; if (!S || !has(sim, 'cloak', sid)) return false;
  if (S.ghost) { const q = netBits(S); return !!q && !!(q[0] & 2); }
  return own(sim, sid).cloak && powered(sim, sid) && !Naval.revealed(sim, sid);
};
Naval.reveal = (sim, sid, sec) => { own(sim, sid).rev = sim.time - CLOAK.drop + (sec === undefined ? CLOAK.drop : sec); };
// is somebody jamming on (nearly) this bearing from here? The jammer's sid, or -1
function jamAt(sim, from, a, not) {
  const X = st(sim), o = Naval.body(sim, from); if (!o) return -1;
  for (const j of X.jams) { if (j === from || j === not) continue; const q = Naval.body(sim, j); if (!q || sides(sim, j) === sides(sim, from)) continue; const dx = q.c[0] - o.c[0], dz = q.c[2] - o.c[2]; if (dx * dx + dz * dz < JAM.R * JAM.R && Math.abs(angD(Math.atan2(dz, dx), a)) < JAM.half) return j; }
  return -1;
}
// side of a vessel: the player is 0, other players are each their own, computer-run ships say
const sides = (sim, sid) => { const S = sim.structs[sid]; return !S ? -1 : S.foe ? S.foe.side : S.player ? 0 : 1e4 + sid; };
Naval.jammed = (sim, from, to) => { if (!st(sim).jams.length) return false; const a = Naval.body(sim, from), b = Naval.body(sim, to); return !!a && !!b && jamAt(sim, from, Math.atan2(b.c[2] - a.c[2], b.c[0] - a.c[0])) >= 0; };
const rough = (sim, sharp) => {                                            // how much of a small echo the waves and weather hide
  const sea = Math.min(1, (sim._seaA || 0) / Sea.AMP), w = sim.weather; return (sea * .6 + (w === 'storm' ? .25 : w === 'rain' ? .15 : w === 'snow' ? .12 : 0)) * (sharp ? .35 : 1);
};
// how far radar set Rr can see a vessel (metres), before land gets in the way
function radarReach(sim, Rr, sharp, to) {
  const s = sig(sim, to), o = Naval.body(sim, to); if (!s || !o) return 0;
  const sea = sim.water > -1e8 ? sim.seaAt(o.c[0], o.c[2]) : -1e9, air = o.lo > sea + 4;
  if (!s.up || o.hi < sea + .15) return s.mast ? Rr * (sharp ? .4 : .16) * (1 - rough(sim, sharp) * .7) : 0;   // under water: only a mast shows
  const small = 1 - Math.min(1, s.A / 110), size = Math.max(.35, Math.min(1.15, Math.pow(s.A / 150, .4))), tall = air ? 1 : Math.max(.6, Math.min(1, .6 + (o.hi - sea) * .1));
  return Rr * size * tall * (.14 + .86 * s.refl) * (1 - (air ? .2 : 1) * small * rough(sim, sharp));
}
const qOf = (d, R) => d >= R ? 0 : Math.min(1, .3 + .8 * (1 - d / R));
// chance-free answers: 0 = not found, else how good the fix is
function radarOf(sim, from, to) {
  const f = sig(sim, from); if (!f || !f.R || !radarOn(sim, from)) return 0;
  const a = Naval.body(sim, from), b = Naval.body(sim, to); if (!a || !b) return 0;
  const dx = b.c[0] - a.c[0], dz = b.c[2] - a.c[2], d = Math.hypot(dx, b.c[1] - a.c[1], dz);
  let R = radarReach(sim, f.R, f.sharp, to); if (d > R) return 0;
  if (Naval.cloaked(sim, to) && d > BURN) return 0;
  if (st(sim).jams.length && jamAt(sim, from, Math.atan2(dz, dx)) >= 0) { R = Math.max(BURN, R * JAM.cut); if (d > R) return 0; }
  return los(sim, from, to, a, b).r ? qOf(d, R) : 0;
}
// how well a sonar hears just now, 0..1: your own speed and engines, and a rough sea, drown things out
function ears(sim, sid) {
  const o = Naval.body(sim, sid), s = sig(sim, sid); if (!o || !s) return {R: 0};
  const v = Math.hypot(o.v[0], o.v[2]), N = Naval.st(sim).noise, me = Math.min(1, (N && N[sid]) || s.eng), w = 1 - .3 * Math.min(1, (sim._seaA || 0) / Sea.AMP);
  const hull = s.son * Math.max(.12, (1 - .4 * me) / (1 + Math.pow(v / 7, 2)));
  const B = s.tow && s.tb !== undefined ? sim.blocks[s.tb] : null, out = B ? (B.ghost ? 1 : B.towL || 0) : 0, tow = s.tow * (.2 + .8 * out) * Math.max(.12, (1 - .12 * me) / (1 + Math.pow(v / 10, 2)));
  return {R: Math.max(hull, tow) * w, max: Math.max(s.son, s.tow)};
}
const hearing = nz => .04 + .96 * Math.pow(nz, .75);
function hearOf(sim, from, to) {
  const f = sig(sim, from), t = sig(sim, to); if (!f || !t || !t.wet) return 0;
  const a = Naval.body(sim, from), b = Naval.body(sim, to); if (!a || !b) return 0;
  const k = hearing(loud(sim, to)); let q = 0;
  if ((f.son || f.tow) && powered(sim, from)) { const R = ears(sim, from).R * k, d = Math.hypot(b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]); if (d < R && los(sim, from, to, a, b).s) q = qOf(d, R); }
  for (const u of st(sim).buoys) if (u.sid === from && u.wet) { const d = Math.hypot(b.c[0] - u.p[0], b.c[2] - u.p[2]); if (d < BUOY.R * k) q = Math.max(q, qOf(d, BUOY.R * k)); }
  return q;
}
const eyeRange = sim => { const w = sim.weather, n = Naval.view && Naval.view.tod === 'night'; return EYE * (w === 'storm' ? .45 : w === 'snow' ? .5 : w === 'rain' ? .7 : 1) * (n ? .4 : 1); };
function eyeOf(sim, from, to) {
  const a = Naval.body(sim, from), b = Naval.body(sim, to); if (!a || !b) return 0;
  const d = Math.hypot(b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]), sub = b.hi < sim.seaAt(b.c[0], b.c[2]) - .3, R = sub ? EYE_SUB : eyeRange(sim) * Math.max(.6, Math.min(1, .55 + b.n / 60));
  if (d > R || (!sub && sim.smokes.length && sim.smokeBetween(a.c, b.c))) return 0;
  return los(sim, from, to, a, b).r || sub ? qOf(d, R) : 0;
}
// a sonar ping's exact fix fades over a few seconds
const fixOf = (sim, from, to) => { const t = st(sim).fix.get(from * 8192 + to); return t === undefined || sim.time < t ? 0 : Math.max(0, .95 * (1 - (sim.time - t) / PING.keep)); };
Naval.sense = {radar: radarOf, sonar: hearOf, eye: eyeOf};                  // the separate answers, for tests and for ships that care which
Naval.canDetect = (sim, from, to) => {
  if (from === to || !sim.structs[from] || !sim.structs[to]) return 0;
  const X = st(sim), k = from * 8192 + to, c = X.see.get(k); if (c && sim.time - c.t < .3 && sim.time >= c.t) return c.q;
  const q = Math.max(radarOf(sim, from, to), hearOf(sim, from, to), eyeOf(sim, from, to), fixOf(sim, from, to));
  X.see.set(k, {t: sim.time + (uid++ % 5) * .03, q}); return q;
};
// a radar that is switched on is heard further than it can see
Naval.radarWarn = (sim, sid) => {
  const me = sig(sim, sid), a = Naval.body(sim, sid), out = []; if (!me || !a || !me.esm) return out;
  for (const v of st(sim).vs) {
    if (v === sid) continue; const s = sig(sim, v); if (!s || !s.R || !radarOn(sim, v) || Naval.cloaked(sim, v)) continue;
    const b = Naval.body(sim, v); if (!b) continue; const dx = b.c[0] - a.c[0], dz = b.c[2] - a.c[2], d = Math.hypot(dx, dz);
    if (d < s.R * ESM && a.hi > sim.seaAt(a.c[0], a.c[2]) && los(sim, sid, v, a, b).r) out.push({sid: v, a: Math.atan2(dz, dx), q: 1 - d / (s.R * ESM), sees: d < radarReach(sim, s.R, s.sharp, sid)});
  }
  return out;
};

// ---------- switches ----------
Naval.setRadar = (sim, sid, on) => { own(sim, sid).radar = !!on; };
Naval.setJammer = (sim, sid, on) => { own(sim, sid).jam = !!on && has(sim, 'jam', sid); };
Naval.setCloak = (sim, sid, on) => {
  const E = own(sim, sid); if (on === E.cloak || (on && (!has(sim, 'cloak', sid) || E.ch < .12 || !powered(sim, sid)))) return false;
  E.cloak = !!on; E.t0 = sim.time; const o = Naval.body(sim, sid); if (o) Naval.emit(sim, on ? 'cloakon' : 'cloakoff', o.c, {sid}); return true;
};
Naval.ping = (sim, sid) => {
  const E = own(sim, sid), s = sig(sim, sid), o = Naval.body(sim, sid); if (!s || !o || !(s.son || s.tow) || !powered(sim, sid) || sim.time - E.pingT < PING.cd) return false;
  E.pingT = sim.time; startPing(sim, sid, o.c, Math.max(s.son, s.tow * .6));
  if (sid === sim.player) Naval.send(sim, 'ping', o.c, {R: Math.round(Math.max(s.son, s.tow * .6))}); return true;
};
function startPing(sim, sid, p, R) { const L = st(sim).pings; L.push({sid, p: p.slice(), R, t0: sim.time, hit: new Set()}); if (L.length > 12) L.shift(); Naval.emit(sim, 'ping', p, {sid}); }
// chaff and noisemakers, both on one key. Each rack throws one
Naval.dropDecoys = (sim, sid, kind) => {
  const E = own(sim, sid), o = Naval.body(sim, sid); if (!o || sim.time < E.cdD) return false; let n = 0, bits = 0;
  for (const [k, flag] of [['chaff', 'chaff'], ['noise', 'noise']]) {
    if (kind && kind !== k) continue;
    if (k === 'noise' && !(o.lo < sim.seaAt(o.c[0], o.c[2]))) continue;
    if (k === 'chaff' && o.hi < sim.seaAt(o.c[0], o.c[2])) continue;       // foil is no use under water
    for (const b of Naval.parts(sim, flag, sid)) { const B = sim.blocks[b]; if (!(B.dcy > 0) || n >= 4) continue; B.dcy--; B.dcyK = sim.time; n++; bits |= k === 'chaff' ? 1 : 2; const p = Naval.pos(sim, b); spawnDecoy(sim, sid, k, p, o.v, o.c); break; }
  }
  if (n) { E.cdD = sim.time + DEC.cd; if (sid === sim.player) Naval.send(sim, 'dcy', o.c, {v: o.v.map(x => Math.round(x * 10) / 10), b: bits}); }
  return !!n;
};
function spawnDecoy(sim, sid, kind, p, v, c) {
  const a = Math.random() * TAU, D = {p: p.slice(), v: kind === 'chaff' ? [v[0] * .7 + Math.cos(a) * 9, 13, v[2] * .7 + Math.sin(a) * 9] : [v[0] * .3 + Math.cos(a) * 2, -1, v[2] * .3 + Math.sin(a) * 2], t: kind === 'chaff' ? DEC.chaffT : DEC.noiseT, kind, sid, id: ++uid, sim, n: -1, tried: new Set()};
  if (kind === 'chaff') {
    // a light point the engine's own homing missiles can chase, carried along with the cloud
    if (sim.projS < 0) sim.projS = sim.newStruct(); sim.wake(sim.projS);
    D.n = sim.addNode(D.p[0], D.p[1] + 1, D.p[2], .4, {r: .05, mu: .3, s: sim.projS, noSelf: true}); D.p[1] += 1;
  }
  Naval.decoys.push(D); if (Naval.decoys.length > 24) endDecoy(Naval.decoys.shift());
  Naval.emit(sim, kind === 'chaff' ? 'chaff' : 'noisemaker', p, {sid}); return D;
}
function endDecoy(D) { D.t = 0; if (D.n >= 0) { D.sim.killNode(D.n); D.n = -1; } }
Naval.dropBuoy = (sim, sid) => {
  const E = own(sim, sid); if (sim.time < E.cdB) return false;
  for (const b of Naval.parts(sim, 'sbuoy', sid)) {
    const B = sim.blocks[b]; if (!(B.dcy > 0)) continue; B.dcy--; E.cdB = sim.time + BUOY.cd;
    const p = Naval.pos(sim, b), o = Naval.body(sim, sid), x = p[0] - o.c[0], z = p[2] - o.c[2], l = Math.hypot(x, z) || 1, v = [o.v[0] * .5 + x / l * 7, o.v[1] + 5, o.v[2] * .5 + z / l * 7]; p[1] += .8;   // thrown clear of the ship
    addBuoy(sim, sid, p, v);
    if (sid === sim.player) Naval.send(sim, 'buoy', p, {v: v.map(x => Math.round(x * 10) / 10)}); return true;
  }
  return false;
};
function addBuoy(sim, sid, p, v) { const L = st(sim).buoys; L.push({p, v, sid, t: BUOY.T, wet: false, id: ++uid}); if (L.filter(u => u.sid === sid).length > 8) L.splice(L.findIndex(u => u.sid === sid), 1); }

// ---------- contacts ----------
// X.tr holds everything the player's sensors have found lately, by key: a structure's id, or an id of its own for shots and tricks
function put(sim, key, o) {
  const X = st(sim), c = X.tr.get(key), t = sim.time; o.t = t; o.key = key;
  // an exact fix beats a rough one for as long as it is fresh
  if (c && c.exact && !o.exact && t - c.t < c.keep * .8) { c.heard = t; return c; }
  if (c) { o.t1 = c.t1; o.name = o.name || c.name; Object.assign(c, o); return c; }
  o.t1 = t; X.tr.set(key, o); return o;
}
const nameOf = (sim, sid) => {
  const S = sim.structs[sid]; if (!S) return ''; if (S.foe) return String(S.foe.name || ''); if (!S.ghost) return '';
  if (typeof Net !== 'undefined') { const R = Net.peers().find(R => R.ghost && R.ghost.sid === sid); if (R) return R.name || ''; } return '';
};
// what a structure is: for its symbol and for other modules
function classOf(sim, sid) {
  const o = Naval.body(sim, sid), s = sig(sim, sid); if (!o || !s) return ['ship', 'ship'];
  const sea = sim.water > -1e8 ? sim.seaAt(o.c[0], o.c[2]) : -1e9, fl = sim.ground ? Math.max(sea, gh(sim, o.c[0], o.c[2])) : sea;
  if (o.lo > fl + 4) return ['air', 'air'];
  if (o.hi < sea - .1) return ['sub', s.mast ? 'peri' : 'sub'];
  return ['ship', o.n < 30 ? 'small' : 'ship'];
}
function found(sim, sid, src, q, exact, keep, extra) {
  const o = Naval.body(sim, sid); if (!o) return null; const [kind, cls] = classOf(sim, sid);
  return put(sim, sid, Object.assign({sid, kind, cls, src, q, exact, keep, p: o.c.slice(), v: o.v.slice(), err: 0, prop: !!(st(sim).propSet && st(sim).propSet.has(sid)), side: sides(sim, sid), name: q > .5 && cls !== 'peri' ? nameOf(sim, sid) : ''}, extra || {}));
}
function heard(sim, key, sid, p, v, q, kind, cls, extra) {
  const X = st(sim), me = Naval.body(sim, sim.player); if (!me) return null;
  let c = X.tr.get(key); const age = c && c.src === 'sonar' && !c.exact ? sim.time - c.t1 : 0, fz = c && c.fz || [(Math.random() - .5) * 2, (Math.random() - .5) * 2];
  // the bearing is good straight away; the range firms up as the track gets longer
  const e = Math.max(.08, Math.exp(-age * (.05 + .12 * q))), dx = p[0] - me.c[0], dz = p[2] - me.c[2], d = Math.hypot(dx, dz), a = Math.atan2(dz, dx) + fz[1] * .12 * (1 - q) * e, r = Math.max(8, d * (1 + fz[0] * .6 * e * (1.1 - q)));
  return put(sim, key, Object.assign({sid, kind: e > .55 && cls !== 'torp' ? 'sub' : kind, cls: e > .55 && cls !== 'torp' ? 'heard' : cls, src: 'sonar', q: q * (1 - .5 * e), exact: false, keep: 2, p: [me.c[0] + Math.cos(a) * r, p[1], me.c[2] + Math.sin(a) * r], v: e < .5 ? v.slice() : [0, 0, 0], a, err: 6 + d * .4 * e * (1.1 - q), fz, side: sid >= 0 ? sides(sim, sid) : 1, lvl: q, name: ''}, extra || {}));
}
Naval.contacts = sim => {
  const X = st(sim); if (X.lt === sim.time) return X.list; X.lt = sim.time; const L = X.list = [];
  for (const c of X.tr.values()) { if (c.prop) continue; const dt = Math.min(6, sim.time - c.t); L.push({sid: c.sid, p: [c.p[0] + c.v[0] * dt, c.p[1] + c.v[1] * dt, c.p[2] + c.v[2] * dt], v: c.v, kind: c.kind, src: c.src, q: c.q * Math.max(.2, 1 - (sim.time - c.t) / (c.keep * 1.5)), name: c.name || '', err: c.err || 0, side: c.side, key: c.key}); }
  return L;
};
const curP = (sim, c) => { const dt = Math.min(6, sim.time - c.t); return [c.p[0] + c.v[0] * dt, c.p[1] + c.v[1] * dt, c.p[2] + c.v[2] * dt]; };
Naval.selected = sim => { const X = st(sim), c = X.sel === null ? null : X.tr.get(X.sel); return c ? {sid: c.sid, p: curP(sim, c), v: c.v, kind: c.kind, src: c.src, q: c.q, name: c.name || '', key: c.key} : null; };
Naval.select = (sim, key) => { const X = st(sim); X.sel = key === undefined || key === null || key < 0 ? null : key; X.selLost = 0; };

// ---------- each frame ----------
Naval.on('block', (sim, B) => { if (B.bt.chaff) B.dcy = DEC.chaff; else if (B.bt.noise) B.dcy = DEC.noise; else if (B.bt.sbuoy) B.dcy = BUOY.n; });
Naval.on('world', (sim, cells, opts) => { if (!opts || !opts.noProps) { for (const D of Naval.decoys) D.t = 0; Naval.decoys.length = 0; } });

Naval.on('frame', (sim, dt) => {
  const X = st(sim); X.losN = 0; X.sigN = 0;
  // nothing naval here: leave the frame alone (other players' vehicles come and go, so look again now and then)
  if ((X.objT -= dt) <= 0) {
    X.objT = .4; X.vs = Naval.vessels(sim).map(S => S.id); const P = Naval.st(sim).parts; X.any = Object.keys(P).length > 0 || X.vs.some(v => sim.structs[v].foe);
    if (sim.structs.length > 4096) X.any = false;
  }
  if (!X.any) return;
  const t0 = now(), me = sim.player, E = own(sim, me), o = Naval.body(sim, me), s = sig(sim, me);
  X.jams.length = 0; for (const v of X.vs) if (jamOn(sim, v) && has(sim, 'jam', v)) X.jams.push(v);
  for (const v of X.vs) if (!sim.structs[v].ghost) upkeep(sim, X, v, dt);
  decoyStep(sim, X, dt); buoyStep(sim, X, dt); pingStep(sim, X);
  if (o && s) {
    listProps(sim, X, dt);
    if (s.R && radarOn(sim, me)) sweep(sim, X, s, o, dt); else X.swept = 0;
    // the slower looks take turns: one thing each frame
    const n = X.vs.length, i = X.n++ % Math.max(12, n); if (i < n && X.vs[i] !== me) look(sim, X, me, X.vs[i], s);
    if ((X.eyeT -= dt) <= 0) { X.eyeT = .25; if (s.esm) X.warn = Naval.radarWarn(sim, me); else X.warn.length = 0; shots(sim, X, me, s, o); }
  }
  for (const [k, c] of X.tr) if (sim.time - c.t > c.keep || (c.sid >= 0 && !Naval.body(sim, c.sid))) X.tr.delete(k);
  if (X.sel !== null) { if (X.tr.has(X.sel)) X.selLost = 0; else if ((X.selLost += dt) > 6) X.sel = null; }
  X.ms += (now() - t0 - X.ms) * .05;
});
// charges, refills, the towed cable, and what computer-run ships do with their kit
function upkeep(sim, X, v, dt) {
  const E = own(sim, v), S = sim.structs[v];
  if (E.cloak) { E.ch = Math.max(0, E.ch - dt / CLOAK.use); if (E.ch <= 0 || !has(sim, 'cloak', v)) Naval.setCloak(sim, v, false); }
  else E.ch = Math.min(1, E.ch + dt / CLOAK.fill);
  if (E.jam && !has(sim, 'jam', v)) E.jam = false;
  const P = Naval.st(sim).parts;
  for (const [k, max, T] of [['chaff', DEC.chaff, DEC.chaffR], ['noise', DEC.noise, DEC.noiseR], ['sbuoy', BUOY.n, 20]]) if (P[k]) for (const b of P[k]) { const B = sim.blocks[b]; if (B.sid !== v || B.dead || B.dcy >= max) continue; B.dcyT = (B.dcyT || 0) + dt; if (B.dcyT >= T) { B.dcyT = 0; B.dcy++; } }
  if (P.towsonar) for (const b of P.towsonar) { const B = sim.blocks[b]; if (B.sid !== v || B.dead) continue; const o = Naval.body(sim, v), wet = o && o.lo < sim.seaAt(o.c[0], o.c[2]); B.towL = Math.max(0, Math.min(1, (B.towL || 0) + (wet ? dt / 7 : -dt / 3))); }
  if (S.foe && S.foe.auto !== false && (E.auto -= dt) <= 0) { E.auto = .7 + Math.random() * .5; think(sim, X, v, E, S); }
}
function think(sim, X, v, E, S) {
  const o = Naval.body(sim, v); if (!o) return; let near = 1e9, seen = false;
  for (const w of X.vs) if (w !== v && sides(sim, w) !== S.foe.side) { const q = Naval.body(sim, w); if (!q) continue; const d = Math.hypot(q.c[0] - o.c[0], q.c[2] - o.c[2]); if (d < near) near = d; if (Naval.canDetect(sim, v, w) > 0) seen = true; }
  if (has(sim, 'cloak', v)) { if (!E.cloak && E.ch > .98 && near < 2500) Naval.setCloak(sim, v, true); }
  if (has(sim, 'jam', v)) E.jam = near < 1800 && !E.cloak;
  const s = sig(sim, v); if (s && (s.son || s.tow) && near < 2500 && !seen && sim.time - E.pingT > 14 && Math.random() < .25) Naval.ping(sim, v);
  let in1 = false, in2 = false;
  try {
    for (const T of (Naval.torps ? Naval.torps(sim) : null) || []) if (T.tgt === v && T.p && Math.hypot(T.p[0] - o.c[0], T.p[2] - o.c[2]) < 320) in1 = true;
    for (const T of (Naval.asms ? Naval.asms(sim) : null) || []) if (T.tgt === v && T.p && Math.hypot(T.p[0] - o.c[0], T.p[2] - o.c[2]) < 600) in2 = true;
  } catch (e) { Naval.oops('think', e); }
  for (const M of sim.missiles) if (M.tgt === v && M.decoy < 0 && !M.lost && Math.hypot(sim.px[M.n] - o.c[0], sim.pz[M.n] - o.c[2]) < 400) in2 = true;
  if (in1) Naval.dropDecoys(sim, v, 'noise'); if (in2) Naval.dropDecoys(sim, v, 'chaff');
}
// other things that echo: moored boats, wrecks and big floating pieces
function listProps(sim, X, dt) {
  if ((X.propT -= dt) > 0) return; X.propT = 2.5; X.props = [];
  if (!(sim.water > -1e8)) { X.propSet = new Set(); return; }
  for (const S of sim.structs) {
    if (!S || S.player || S.ghost || S.foe || S.id === sim.projS || S.blocks.length < 12 || S.flare) continue;
    const p = sim.targetPos(S.id); if (!p || p[1] > sim.water + 9 || p[1] < sim.water - 3 || gh(sim, p[0], p[2]) > sim.water) continue;
    X.props.push(S.id); if (X.props.length >= 40) break;
  }
  X.propSet = new Set(X.props);
}
// the radar turns: whatever the beam passes over this frame is looked at
function sweep(sim, X, s, o, dt) {
  const me = sim.player, step = TAU / TURN * dt, a0 = X.ang; X.ang = (X.ang + step) % TAU; X.swept = 1;
  const keep = s.sharp ? 1.3 : TURN * 2.1, over = a => s.sharp || (((a - a0) % TAU) + TAU) % TAU < step;
  const each = (sid) => {
    if (sid === me) return; const b = Naval.body(sim, sid); if (!b) return; const dx = b.c[0] - o.c[0], dz = b.c[2] - o.c[2];
    if (s.sharp ? (X.n + sid) % 9 : !over(Math.atan2(dz, dx))) return;
    const q = radarOf(sim, me, sid); if (q > 0) found(sim, sid, 'radar', q, true, keep);
  };
  for (const v of X.vs) each(v); for (const v of X.props) each(v);
  // missiles in the air: hard to see down among the waves unless the radar is a good one
  for (const M of X.air || []) { const a = Math.atan2(M.p[2] - o.c[2], M.p[0] - o.c[0]); if (over(a) && Math.hypot(M.p[0] - o.c[0], M.p[2] - o.c[2]) < s.R * (s.sharp ? .75 : .35) * (M.p[1] < sim.water + 8 && !s.sharp ? .45 : 1)) put(sim, M.key, {sid: -1, from: M.sid, tgt: M.tgt, kind: 'missile', cls: 'missile', src: 'radar', q: .8, exact: true, keep: s.sharp ? .6 : TURN * 1.4, p: M.p.slice(), v: M.v.slice(), err: 0, side: M.sid === me ? 0 : 1, name: ''}); }
  // jamming: the beam comes back full of ships that aren't there
  for (const j of X.jams) {
    if (j === me || sides(sim, j) === 0) continue; const b = Naval.body(sim, j); if (!b) continue; const dx = b.c[0] - o.c[0], dz = b.c[2] - o.c[2], d = Math.hypot(dx, dz), a = Math.atan2(dz, dx); if (d > JAM.R || !los(sim, me, j, o, b).r) continue;
    const G = X.fake || (X.fake = new Map()); let L = G.get(j); if (!L || sim.time - L.t > 9) { L = {t: sim.time, a: []}; for (let k = 0; k < 6; k++) L.a.push({k: -100 - (++uid), a: (Math.random() - .5) * 2 * JAM.half, r: 200 + Math.random() * Math.min(s.R * .9, 1900), v: [(Math.random() - .5) * 16, 0, (Math.random() - .5) * 16]}); G.set(j, L); }
    for (const F of L.a) { const fa = a + F.a; if (!(s.sharp ? X.n % 9 === 0 : over(((fa % TAU) + TAU) % TAU))) continue; const r = F.r, el = sim.time - L.t; put(sim, F.k, {sid: -1, kind: 'false', cls: Math.random() < .3 ? 'small' : 'ship', src: 'radar', q: .5, exact: true, keep, p: [o.c[0] + Math.cos(fa) * r + F.v[0] * el, sim.water, o.c[2] + Math.sin(fa) * r + F.v[2] * el], v: F.v, err: 0, side: 1, name: ''}); }
  }
  // now and then a wave top or a squall looks like something for one turn
  const ro = rough(sim, s.sharp); if (Math.random() < ro * dt * 1.6) { const a = X.ang, r = 60 + Math.random() * Math.random() * 1100; put(sim, -100 - (++uid), {sid: -1, kind: 'false', cls: 'small', src: 'radar', q: .2, exact: true, keep: TURN, p: [o.c[0] + Math.cos(a) * r, sim.water, o.c[2] + Math.sin(a) * r], v: [0, 0, 0], err: 0, side: 1, name: ''}); }
  // land echoes, a few bearings at a time and never more than half a millisecond's worth
  const N = 120, BN = 30, Rs = X.scopeR || s.R; if (!X.land || X.landR !== Rs) { X.land = new Uint8Array(N * BN); X.landR = Rs; X.landD = null; X.landI = Math.floor(X.ang / TAU * N); }
  if (sim.ground) { const t0 = now(), want = Math.floor(X.ang / TAU * N) % N; let g = 0; while (X.landI !== want && g++ < 14) { ray(sim, X, X.landI, N, BN, Rs, o); X.landI = (X.landI + 1) % N; if (now() - t0 > .4) break; } }
}
function ray(sim, X, i, N, BN, Rs, o) {
  const a = (i + .5) / N * TAU, ca = Math.cos(a), sa = Math.sin(a), y = o.hi + 1; let top = -1e9;
  for (let k = 0; k < BN; k++) {
    const r = (k + .5) / BN * Rs, h = gh(sim, o.c[0] + ca * r, o.c[2] + sa * r), el = (h - y) / r; let e = 0;
    if (h > sim.water + .4 && el > top - .002) e = Math.min(255, 90 + Math.max(0, el - top) * 1500 + (h - sim.water) * 2);
    if (h > sim.water && el > top) top = el; X.land[i * BN + k] = e;
  }
  (X.landD || (X.landD = [])).push(i);
}
// eyes and passive sonar, one vessel at a time
function look(sim, X, me, v, s) {
  const e = eyeOf(sim, me, v); if (e > 0) found(sim, v, 'eye', e, true, .9);
  if (s.son || s.tow || X.buoys.length) { const q = hearOf(sim, me, v); if (q > 0) { const o = Naval.body(sim, v), [k, c] = classOf(sim, v); heard(sim, v, v, o.c, o.v, q, k, c); } }
}
// torpedoes heard, missiles in the air, enemy noisemakers
function shots(sim, X, me, s, o) {
  let T = [], A = []; try { T = (Naval.torps && Naval.torps(sim)) || []; A = (Naval.asms && Naval.asms(sim)) || []; } catch (e) { Naval.oops('shots', e); }
  X.air = [];
  for (const M of A) if (M && M.p) { if (!M._sk) M._sk = -100 - (++uid); X.air.push({key: M._sk, p: M.p, v: M.v || [0, 0, 0], sid: M.sid, tgt: M.tgt}); }
  for (const M of sim.missiles) if (!M.dumb && (sim.nf[M.n] & NF_ALIVE)) { if (!M._sk) M._sk = -100 - (++uid); X.air.push({key: M._sk, p: [sim.px[M.n], sim.py[M.n], sim.pz[M.n]], v: [sim.vx[M.n], sim.vy[M.n], sim.vz[M.n]], sid: M.sid, tgt: M.tgt}); }
  const R = (s.son || s.tow) && powered(sim, me) ? ears(sim, me).R : 0;
  for (const t of T) {
    if (!t || !t.p) continue; if (!t._sk) t._sk = -100 - (++uid);
    const d = Math.hypot(t.p[0] - o.c[0], t.p[1] - o.c[1], t.p[2] - o.c[2]); let hear = d < Math.max(R, R ? 260 : 0) * .95;
    if (!hear) for (const u of X.buoys) if (u.sid === me && u.wet && Math.hypot(t.p[0] - u.p[0], t.p[2] - u.p[2]) < BUOY.R) hear = true;
    if (hear || t.sid === me) put(sim, t._sk, {sid: -1, from: t.sid, tgt: t.tgt, kind: 'torp', cls: 'torp', src: 'sonar', q: .9, exact: true, keep: .7, p: t.p.slice(), v: (t.v || [0, 0, 0]).slice(), err: 0, side: t.sid === me ? 0 : 1, name: ''});
  }
  if (R) for (const D of Naval.decoys) if (D.kind === 'noise' && D.t > 0 && D.sid !== me && D.sim === sim && Math.hypot(D.p[0] - o.c[0], D.p[2] - o.c[2]) < R) heard(sim, -100000 - D.id, -1, D.p, [0, 0, 0], .8, 'false', 'heard');
}
function pingStep(sim, X) {
  const me = sim.player;
  for (let i = X.pings.length - 1; i >= 0; i--) {
    const P = X.pings[i], r = (sim.time - P.t0) * PING.spd; if (r > P.R * 2) { X.pings.splice(i, 1); continue; }
    const test = sid => {
      if (sid === P.sid || P.hit.has(sid)) return; const b = Naval.body(sim, sid); if (!b) return; const d = Math.hypot(b.c[0] - P.p[0], b.c[1] - P.p[1], b.c[2] - P.p[2]); if (d > r) return; P.hit.add(sid);
      const t = sig(sim, sid), a = Naval.body(sim, P.sid); if (!t || !t.wet || !a || !los(sim, P.sid, sid, a, b).s) return;
      // the echo: smaller off tiles and small hulls
      if (d < P.R * (1 - .6 * t.an) * Math.max(.6, Math.min(1, .5 + t.n / 80))) { X.fix.set(P.sid * 8192 + sid, sim.time); if (P.sid === me) found(sim, sid, 'sonar', .95, true, PING.keep); }
      // everyone in earshot learns exactly who shouted
      X.fix.set(sid * 8192 + P.sid, sim.time);
      if (sid === me && P.sid !== me) { X.pinged = {sid: P.sid, t: sim.time, a: Math.atan2(P.p[2] - b.c[2], P.p[0] - b.c[0])}; const c = found(sim, P.sid, 'sonar', .9, true, PING.keep); if (c) c.p = P.p.slice(); Naval.emit(sim, 'pinged', b.c, {sid: P.sid}); }
    };
    for (const v of X.vs) test(v); if (P.sid === me) for (const v of X.props) test(v);
  }
}
function buoyStep(sim, X, dt) {
  for (let i = X.buoys.length - 1; i >= 0; i--) {
    const u = X.buoys[i]; if ((u.t -= dt) <= 0) { X.buoys.splice(i, 1); continue; }
    const w = sim.seaAt(u.p[0], u.p[2]), fl = sim.ground ? gh(sim, u.p[0], u.p[2]) : -1e9;
    if (!u.wet) { u.v[1] -= sim.g * dt; for (let a = 0; a < 3; a++) u.p[a] += u.v[a] * dt; if (u.p[1] <= Math.max(w, fl)) { if (fl > w) { u.p[1] = fl; X.buoys.splice(i, 1); continue; } u.wet = true; for (let k = 0; k < 10; k++) sim.puff(u.p[0], w + .1, u.p[2], 'splash', (Math.random() - .5) * 3, 2 + Math.random() * 3, (Math.random() - .5) * 3, .4, .8); } }
    else { u.p[0] += sim.wind[0] * .012 * dt; u.p[2] += sim.wind[2] * .012 * dt; u.p[1] = w; }
  }
}
function decoyStep(sim, X, dt) {
  const L = Naval.decoys;
  for (let i = L.length - 1; i >= 0; i--) {
    const D = L[i]; if (D.sim !== sim) continue; D.t -= dt; if (D.t <= 0) { endDecoy(D); L.splice(i, 1); continue; }
    const k = Math.exp(-dt * 1.7), W = D.kind === 'chaff' ? sim.wind : [0, 0, 0], sea = sim.water > -1e8 ? sim.seaAt(D.p[0], D.p[2]) : -1e9;
    D.v[0] = W[0] * .5 + (D.v[0] - W[0] * .5) * k; D.v[2] = W[2] * .5 + (D.v[2] - W[2] * .5) * k; D.v[1] = D.kind === 'chaff' ? -.9 + (D.v[1] + .9) * k : D.p[1] > sea ? D.v[1] - sim.g * dt : -.5 + (D.v[1] + .5) * k;
    for (let a = 0; a < 3; a++) D.p[a] += D.v[a] * dt;
    if (sim.ground) { const f = gh(sim, D.p[0], D.p[2]) + .4; if (D.p[1] < f) D.p[1] = f; } if (D.kind === 'chaff' && D.p[1] < sea + .5) D.p[1] = sea + .5;
    if (D.n >= 0) { const n = D.n; sim.px[n] = D.p[0]; sim.py[n] = D.p[1]; sim.pz[n] = D.p[2]; sim.vx[n] = D.v[0]; sim.vy[n] = D.v[1]; sim.vz[n] = D.v[2]; }
    if (D.kind === 'chaff') for (const M of sim.missiles) {
      if (M.tgt !== D.sid || M.decoy >= 0 || M.lost || D.tried.has(M)) continue; if (Math.hypot(sim.px[M.n] - D.p[0], sim.py[M.n] - D.p[1], sim.pz[M.n] - D.p[2]) > 320) continue;
      D.tried.add(M); if (Math.random() < .75) M.decoy = D.n;
    }
    else if (D.p[1] < sea && Math.random() < dt * 26) sim.puff(D.p[0] + (Math.random() - .5) * .5, D.p[1] + .3, D.p[2] + (Math.random() - .5) * .5, 'gas', (Math.random() - .5) * 1.4, 2.4 + Math.random(), (Math.random() - .5) * 1.4, .35 + Math.random() * .5, 1.6);
  }
}
// firing drops a cloak: any shot that starts from inside the vessel counts, whatever fired it
Naval.on('after', sim => {
  const X = st(sim); if (!X.any) return;
  for (const v of X.vs) {
    if (sim.structs[v].ghost || !own(sim, v).cloak) continue; const o = Naval.body(sim, v); if (!o) continue; let f = v === sim.player && !!(sim.laserOut || sim.flameOut);
    for (const e of sim.events) if (FIRED.has(e.t) && (e.sid === v || (e.sid === undefined && e.x !== undefined && Math.hypot(e.x - o.c[0], e.y - o.c[1], e.z - o.c[2]) < o.r + 3))) f = true;
    if (f) Naval.reveal(sim, v);
  }
});

// ---------- keeping things off lock-on, name tags and the minimap ----------
const hiddenFrom = (sim, S, d) => {
  if (!S || S.player) return false; const X = st(sim); if (!X.any) return false;
  if (d > BURN && Naval.cloaked(sim, S.id)) return true;
  if (!S.ghost && !S.foe) return false;
  const s = sig(sim, S.id); if (!s || !s.naval) return false;
  if (Naval.submerged(sim, S.id)) return !X.tr.has(S.id) && d > EYE_SUB;    // a submarine nobody has found
  return false;
};
Naval.on('hidden', (sim, S, p) => {
  if (!st(sim).any) return; const c = sim.com, d = Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]); if (hiddenFrom(sim, S, d)) return true;
  // stealth panels shorten the reach of lock-on as they do radar
  if (S.ghost || S.foe) { const s = sig(sim, S.id); if (s && s.naval && s.refl < .75 && d > Math.max(400, LOCK_RANGE * (.14 + .86 * s.refl))) return true; }
});
const lock0 = Naval.plainLock = Sim.prototype.updateLock;
Sim.prototype.updateLock = function (dt) {
  const X = st(this), L = this.lock; if (!X.any) return lock0.call(this, dt);
  const slow = L.sid >= 0 && X.jams.length && Naval.jammed(this, this.player, L.sid) ? 3 : 1, c = X.sel === null ? null : X.tr.get(X.sel);
  // the contact picked on the scope is the lock, wherever it is, as long as the fix is good enough to shoot at
  if (c && c.sid >= 0 && this.structs[c.sid] && this.empT <= 0 && this.frame && (c.exact || (c.q > .4 && c.err < 45)) && c.cls !== 'peri') {
    const p = this.targetPos(c.sid), was = L.locked; if ((this.tgtT -= dt) <= 0) { this.tgtT = .25; this.refreshTargets(); }
    if (p && !this.inSmoke(p) && !this.smokeBetween(this.com, p)) {
      if (L.sid !== c.sid) { L.sid = c.sid; L.p = 0; } else L.p = Math.min(1, L.p + dt / .8 / slow);
      L.locked = L.p >= 1; L.c = p; L.ghost = !!this.structs[c.sid].ghost; if (L.locked && !was) this.events.push({t: 'lock'}); return;
    }
  }
  if (slow > 1) { this.tgtT -= dt * (1 - 1 / slow); dt /= slow; }
  lock0.call(this, dt);
};
const peerHidden = R => { const s = Naval.app && Naval.app.sim; if (!s || !R || !R.ghost) return false; const S = s.structs[R.ghost.sid], p = R.o; if (!S || !p) return false; const c = s.com; return hiddenFrom(s, S, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])); };
if (typeof Net !== 'undefined') {
  const pl0 = Net.players, post0 = Net.post, pos0 = Net.positions;
  Net.players = function () { const L = pl0.call(this); if (Naval.app && Naval.app.sim && st(Naval.app.sim).any) for (const p of L) if (p.p && !p.foot && peerHidden(Net.peers().find(R => R.peer === p.peer))) { p.p = null; p.v = null; } return L; };
  Net.positions = function () { return Naval.app && Naval.app.sim && st(Naval.app.sim).any ? pos0.call(this).filter(q => !Net.peers().some(R => R.o && R.o[0] === q.x && R.o[2] === q.z && peerHidden(R))) : pos0.call(this); };
  Net.post = function (dt, t) { post0.call(this, dt, t); if (Naval.app && Naval.app.sim && st(Naval.app.sim).any) for (const R of Net.peers()) if (R.tag && !R.tag.hidden && peerHidden(R)) R.tag.hidden = true; };
}

// ---------- network ----------
Naval.on('presence', (sim, nv) => {
  const s = sig(sim, sim.player); if (!s || !s.naval) return; const E = own(sim, sim.player);
  const f = (s.R && radarOn(sim, sim.player) ? 1 : 0) | (Naval.cloaked(sim, sim.player) ? 2 : 0) | (jamOn(sim, sim.player) ? 4 : 0) | (E.cloak && Naval.revealed(sim, sim.player) ? 8 : 0);
  nv.sn = [f, Math.round((1 - s.refl) * 100), Math.round(s.an * 100)];
});
Naval.on('net', (sim, kind, p, d, from) => {
  const sid = from.sid; if (!(sid >= 0) || !sim.structs[sid]) return; const v = Array.isArray(d.v) && d.v.length === 3 && d.v.every(x => num(x, -400, 400) !== null) ? d.v.map(x => num(x, -400, 400)) : [0, 0, 0], E = own(sim, sid);
  if (kind === 'ping') { if (sim.time - E.pingT < PING.cd * .6) return; E.pingT = sim.time; startPing(sim, sid, p, num(d.R, 100, 2000) || 1200); }
  else if (kind === 'dcy') { if (sim.time < E.cdD) return; E.cdD = sim.time + DEC.cd * .6; const b = num(d.b, 0, 3) | 0; if (b & 1) spawnDecoy(sim, sid, 'chaff', p, v); if (b & 2) spawnDecoy(sim, sid, 'noise', p, v); }
  else if (kind === 'buoy') { if (sim.time < E.cdB) return; E.cdB = sim.time + BUOY.cd * .6; addBuoy(sim, sid, p.slice(), v.slice()); }
});
const lit = (sim, B) => {                                                   // is this part switched on (for its model and for other players)?
  if (B.ghost) return (B.nlv || 0) > 0; const bt = B.bt;
  if (bt.radar) return radarOn(sim, B.sid); if (bt.jam) return jamOn(sim, B.sid); if (bt.cloak) return own(sim, B.sid).cloak && powered(sim, B.sid); return powered(sim, B.sid);
};
Naval.on('level', (sim, B) => { const bt = B.bt; if (bt.radar || bt.jam || bt.cloak || bt.sonar) return lit(sim, B) ? 31 : 0; if (bt.chaff || bt.noise || bt.sbuoy) return B.dcy || 0; });
Naval.on('ghostLevel', (sim, B, b, lv) => { if (B.bt.chaff || B.bt.noise || B.bt.sbuoy) B.dcy = lv; });

// ---------- buttons ----------
const mine = k => sim => has(sim, k), ammo = (sim, ...ks) => { let n = 0; for (const k of ks) for (const b of Naval.parts(sim, k, sim.player)) n += sim.blocks[b].dcy || 0; return n; };
Naval.action({id: 'radar', label: 'Radar', key: 'F2', cap: 'F2', when: mine('radar'), on: s => radarOn(s, s.player), press(s) { const E = own(s, s.player); E.radar = !E.radar; Naval.toast(E.radar ? 'Radar on: you can see, and be heard' : 'Radar off: you\'re quiet, but blind past the horizon'); }});
Naval.action({id: 'ping', label: 'Ping', key: 'Quote', cap: '\'', when: mine('sonar'), badge: s => { const w = PING.cd - (s.time - own(s, s.player).pingT); return w > 0 ? Math.ceil(w) + ' s' : ''; }, press(s) { if (!Naval.ping(s, s.player) && s.time - own(s, s.player).pingT > PING.cd) Naval.toast('The sonar has to be under water'); }});
Naval.action({id: 'cloak', label: 'Cloak', key: 'F4', cap: 'F4', when: mine('cloak'), on: s => own(s, s.player).cloak, badge: s => { const E = own(s, s.player); return Naval.revealed(s, s.player) && E.cloak ? 'seen' : Math.round(E.ch * 100) + '%'; },
  press(s) { const E = own(s, s.player); if (!Naval.setCloak(s, s.player, !E.cloak)) Naval.toast('The cloak is still charging'); }});
Naval.action({id: 'jammer', label: 'Jammer', key: 'F6', cap: 'F6', when: mine('jam'), on: s => jamOn(s, s.player), press(s) { const E = own(s, s.player); E.jam = !E.jam; }});
Naval.action({id: 'decoys', label: 'Decoys', key: 'Digit7', cap: '7', share: true, when: s => has(s, 'chaff') || has(s, 'noise'), badge: s => '×' + ammo(s, 'chaff', 'noise'), press(s) { if (!Naval.dropDecoys(s, s.player) && !ammo(s, 'chaff', 'noise')) Naval.toast('Out of decoys: the launchers refill in a few seconds'); }});
Naval.action({id: 'buoy', label: 'Sonobuoy', key: 'End', cap: 'End', when: mine('sbuoy'), badge: s => '×' + ammo(s, 'sbuoy'), press(s) { if (!Naval.dropBuoy(s, s.player) && !ammo(s, 'sbuoy')) Naval.toast('Out of sonobuoys: one comes back every 20 s'); }});
const fine = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;   // a tap on the scope does this on a phone
Naval.action({id: 'nextc', label: 'Next contact', key: 'Home', cap: 'Home', when: s => fine && scopeKit(s) && pickable(s).length > 0, press(s) { const L = pickable(s), X = st(s), i = L.findIndex(c => c.key === X.sel); Naval.select(s, null); X.sel = L[(i + 1) % L.length].key; }});
const pickable = s => { const o = s.com, L = [...st(s).tr.values()].filter(c => c.side !== 0 && c.cls !== 'torp' && c.cls !== 'missile'); return L.sort((a, b) => Math.hypot(a.p[0] - o[0], a.p[2] - o[2]) - Math.hypot(b.p[0] - o[0], b.p[2] - o[2])); };
const scopeKit = s => has(s, 'radar') || has(s, 'sonar') || has(s, 'jam') || has(s, 'cloak') || has(s, 'sbuoy');

// ======================= the scope =======================
const UI = {hits: [], hd: 0, k: 0};
const css = `
#acts .act.nav em:empty { display: none; }
#nsc { position: absolute; left: 12px; top: 110px; width: 196px; height: 196px; z-index: 1; touch-action: none; user-select: none; -webkit-user-select: none; }
#nsc canvas { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; box-shadow: 0 10px 28px rgba(0,0,0,.42); cursor: pointer; touch-action: none; }
#nsc button { position: absolute; width: 28px; height: 28px; border-radius: 50%; padding: 0; display: grid; place-items: center; color: var(--text); font: 600 15px/1 var(--f-mono); background: linear-gradient(180deg, rgba(24,31,39,.92), rgba(13,18,23,.94)); border: 1px solid rgba(255,255,255,.1); box-shadow: 0 6px 16px rgba(0,0,0,.35); touch-action: manipulation; }
#nsc button:hover { color: var(--ok); }
#nsc .o { left: -2px; bottom: -2px; } #nsc .i { right: -2px; bottom: -2px; } #nsc .m { right: -2px; top: -2px; }
#nsc.min { width: auto !important; height: 36px !important; } #nsc.min canvas, #nsc.min .o, #nsc.min .i { display: none; }
#nsc.min .m { position: static; width: auto; height: 36px; padding: 0 12px; border-radius: 12px; color: var(--ok); font: 700 12px/1 var(--f-disp, sans-serif); letter-spacing: .08em; text-transform: uppercase; }
#nbrk { position: absolute; left: 0; top: 0; pointer-events: none; will-change: transform; --c: #4fd1c5; } #nbrk i { position: absolute; inset: 0; background: linear-gradient(var(--c),var(--c)) 0 0/10px 2px, linear-gradient(var(--c),var(--c)) 0 0/2px 10px, linear-gradient(var(--c),var(--c)) 100% 0/10px 2px, linear-gradient(var(--c),var(--c)) 100% 0/2px 10px, linear-gradient(var(--c),var(--c)) 0 100%/10px 2px, linear-gradient(var(--c),var(--c)) 0 100%/2px 10px, linear-gradient(var(--c),var(--c)) 100% 100%/10px 2px, linear-gradient(var(--c),var(--c)) 100% 100%/2px 10px; background-repeat: no-repeat; filter: drop-shadow(0 0 2px rgba(0,0,0,.7)); }
#nbrk.far i { background: var(--c); clip-path: polygon(50% 12%, 88% 82%, 50% 64%, 12% 82%); }
#nbrk b { position: absolute; left: 50%; bottom: 100%; transform: translateX(-50%); margin-bottom: 5px; white-space: nowrap; font: 600 11px/1.25 var(--f-mono); color: #dffaf6; background: rgba(6,16,18,.8); border: 1px solid var(--c); padding: 3px 7px; border-radius: 7px; }
#nwarn { position: absolute; left: 50%; top: 150px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 4px; pointer-events: none; z-index: 1; }
#nwarn div { font: 700 14px/1.2 var(--f-disp, sans-serif); letter-spacing: .05em; color: #fff; background: rgba(190,40,24,.88); padding: 4px 12px; border-radius: 6px; white-space: nowrap; } #nwarn .a { background: rgba(12,60,66,.9); color: #bff5ee; }
@media (max-width: 520px) { #nsc { width: 136px; height: 136px; } #nwarn { top: 112px; } #nwarn div { font-size: 13px; padding: 3px 9px; } #nbrk b { font-size: 10px; } }
@media (orientation: landscape) and (max-height: 520px) { #nsc { width: 118px; height: 118px; } #nsc button { width: 24px; height: 24px; } }`;
Naval.on('ready', () => {
  const app = document.getElementById('app'), tags = document.getElementById('tags'); if (!app || !tags) return;
  const sc = document.createElement('style'); sc.textContent = css; document.head.appendChild(sc);
  const el = (t, id, c) => { const e = document.createElement(t); if (id) e.id = id; if (c) e.className = c; return e; };
  const w = UI.w = el('div', 'nsc'), cv = UI.cv = el('canvas'); w.hidden = true; cv.setAttribute('aria-label', 'Radar and sonar scope. Tap a contact to select it, drag to move the scope.');
  const bt = (c, t, l, f) => { const b = el('button', '', c); b.textContent = t; b.title = l; b.setAttribute('aria-label', l); b.addEventListener('click', f); w.appendChild(b); return b; };
  w.appendChild(cv); bt('o', '−', 'Longer range', () => step(1)); bt('i', '+', 'Shorter range', () => step(-1));
  UI.m = bt('m', '–', 'Fold the scope away', () => { if (UI.drag > 6) return; UI.min = !UI.min; fold(); save(); });
  UI.br = el('div', 'nbrk'); UI.br.hidden = true; UI.br.append(el('i'), el('b')); UI.wn = el('div', 'nwarn'); UI.wn.hidden = true; UI.wn.setAttribute('aria-live', 'polite');
  tags.after(UI.br, w, UI.wn); UI.g = cv.getContext('2d');
  try { const q = JSON.parse(localStorage.getItem(LS)); if (q && typeof q === 'object') { UI.min = !!q.m; if (num(q.x, 0, 1) !== null && num(q.y, 0, 1) !== null) UI.pos = [num(q.x, 0, 1), num(q.y, 0, 1)]; } } catch (e) {}
  fold();
  // drag to move it, tap to pick a contact. The place is kept as a share of the free screen, so it stays on when the window changes
  let d = null;
  w.addEventListener('pointerdown', e => { if (e.target !== cv && e.target !== UI.m) return; UI.drag = 0; d = {x: e.clientX, y: e.clientY, l: w.offsetLeft, t: w.offsetTop, on: e.target}; if (e.target === cv) { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {} } });
  w.addEventListener('pointermove', e => { if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; UI.drag = Math.max(UI.drag, Math.hypot(dx, dy)); if (UI.drag <= 6) return; const W = app.clientWidth - w.offsetWidth, H = app.clientHeight - w.offsetHeight; UI.pos = [Math.max(0, Math.min(1, (d.l + dx) / Math.max(1, W))), Math.max(0, Math.min(1, (d.t + dy) / Math.max(1, H)))]; place(); });
  const end = e => { if (!d) return; const on = d.on; d = null; if (UI.drag > 6) { save(); return; } if (on === cv && e.type === 'pointerup') { const r = cv.getBoundingClientRect(); tap(e.clientX - r.left, e.clientY - r.top); } };
  w.addEventListener('pointerup', end); w.addEventListener('pointercancel', end);
});
const save = () => { try { localStorage.setItem(LS, JSON.stringify({m: UI.min ? 1 : 0, x: UI.pos ? +UI.pos[0].toFixed(3) : null, y: UI.pos ? +UI.pos[1].toFixed(3) : null})); } catch (e) {} };
function fold() { UI.w.classList.toggle('min', !!UI.min); UI.m.textContent = UI.min ? 'Scope' : '–'; UI.m.title = UI.min ? 'Open the scope' : 'Fold the scope away'; UI.m.setAttribute('aria-label', UI.m.title); place(); }
function place() {
  const app = document.getElementById('app'), w = UI.w; let x, y;
  if (UI.pos) { x = UI.pos[0] * (app.clientWidth - w.offsetWidth); y = UI.pos[1] * (app.clientHeight - w.offsetHeight); }
  else { w.dataset.free = ''; Naval.dock(); return; }
  w.dataset.free = '1';
  w.style.left = Math.round(x) + 'px'; w.style.top = Math.round(y) + 'px';
}
const RNG = [300, 600, 1200, 2200, 4500];
const maxR = s => { const q = sig(s, s.player); return Math.max(q ? q.R : 0, q ? q.son : 0, q ? q.tow : 0, 1200); };
const scopeR = s => { const X = st(s), m = maxR(s); let n = RNG.findIndex(r => r >= m * .98); if (n < 0) n = RNG.length - 1; if (X.rng < 0 || X.rng > n) return RNG[n]; return RNG[X.rng]; };
function step(d) { const s = Naval.app && Naval.app.sim; if (!s) return; const X = st(s), m = maxR(s), n = RNG.findIndex(r => r >= m * .98), i = RNG.indexOf(scopeR(s)); X.rng = Math.max(0, Math.min(n < 0 ? 4 : n, i + d)); }
function tap(x, y) {
  const s = Naval.app && Naval.app.sim; if (!s) return; const X = st(s); let best = null, bd = 20;
  for (const h of UI.hits) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h; } }
  if (!best) { X.sel = null; return; }
  if (X.sel === best.key) { X.sel = null; return; }
  X.sel = best.key; X.selLost = 0;
}

// drawing. The parts that don't change are drawn once each onto their own canvas
const make = (D, f) => { const c = document.createElement('canvas'); c.width = c.height = Math.round(D * UI.dpr); const g = c.getContext('2d'); g.scale(UI.dpr, UI.dpr); f(g, D / 2); return c; };
function layers(D) {
  UI.D = D; UI.dpr = Math.min(2, window.devicePixelRatio || 1); UI.cv.width = UI.cv.height = Math.round(D * UI.dpr);
  UI.disc = make(D, (g, r) => {
    const R = r - 13; g.beginPath(); g.arc(r, r, r - 1, 0, 7); g.fillStyle = 'rgba(9,15,18,.92)'; g.fill();
    const f = g.createRadialGradient(r, r, 0, r, r, R); f.addColorStop(0, '#0c2b2a'); f.addColorStop(.75, '#081d1f'); f.addColorStop(1, '#061417'); g.beginPath(); g.arc(r, r, R, 0, 7); g.fillStyle = f; g.fill();
    g.strokeStyle = 'rgba(98,220,198,.2)'; g.lineWidth = 1; for (const k of [.25, .5, .75]) { g.beginPath(); g.arc(r, r, R * k, 0, 7); g.stroke(); }
    g.strokeStyle = 'rgba(98,220,198,.45)'; g.beginPath(); g.arc(r, r, R, 0, 7); g.stroke(); g.strokeStyle = 'rgba(79,209,197,.5)'; g.beginPath(); g.arc(r, r, r - .75, 0, 7); g.stroke();
  });
  // bearing marks, north (-z) at the top of this canvas; it turns with the camera
  UI.bez = make(D, (g, r) => {
    const R = r - 13; g.translate(r, r); g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let a = 0; a < 360; a += 10) { const q = a * Math.PI / 180, s = Math.sin(q), c = -Math.cos(q), big = a % 30 === 0; if (a % 90) { g.strokeStyle = big ? 'rgba(200,245,236,.75)' : 'rgba(200,245,236,.32)'; g.lineWidth = 1; g.beginPath(); g.moveTo(s * (R + 1.5), c * (R + 1.5)); g.lineTo(s * (R + (big ? 7 : 4)), c * (R + (big ? 7 : 4))); g.stroke(); } if (big) { g.strokeStyle = 'rgba(98,220,198,.08)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(s * R, c * R); g.stroke(); } }
    g.font = '700 10px "Barlow Condensed", "Arial Narrow", sans-serif'; for (const [t, x, y] of [['N', 0, -1], ['E', 1, 0], ['S', 0, 1], ['W', -1, 0]]) { g.save(); g.translate(x * (R + 6.5), y * (R + 6.5)); g.rotate(Math.atan2(x, -y)); g.fillStyle = t === 'N' ? '#ff7a66' : '#d6f5ef'; g.fillText(t, 0, .5); g.restore(); }
  });
  // the beam (pointing along +x) and the glow it leaves behind it
  UI.beam = make(D, (g, r) => { const R = r - 14; g.translate(r, r); for (let i = 0; i < 46; i++) { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, -(i + 1.15) * .03, -i * .03); g.fillStyle = 'rgba(96,240,208,' + (.3 * Math.pow(1 - i / 46, 1.8)).toFixed(3) + ')'; g.fill(); } g.strokeStyle = 'rgba(190,255,240,.85)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(R, 0); g.stroke(); });
  UI.landC = make(D, () => {}); UI.landG = UI.landC.getContext('2d'); UI.landX = null;
}
const COL = {foe: '#ffb347', friend: '#6fe3ff', sub: '#8fb2ff', torp: '#ff5a43', missile: '#ff5a43', prop: 'rgba(170,200,196,.75)', heard: '#9fb6ff'};
function glyph(g, c, x, y, rot, hd) {
  const v = c.v, sp = Math.hypot(v[0], v[2]), dir = sp > .8 ? Math.atan2(v[2], v[0]) + rot : -Math.PI / 2;
  const col = c.prop ? COL.prop : c.side === 0 ? COL.friend : COL[c.cls] || COL.foe; g.fillStyle = g.strokeStyle = col; g.lineWidth = 1.5;
  if (c.cls === 'small' || c.cls === 'heard') { g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); return; }
  if (c.cls === 'peri') { g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x + 4, y); g.moveTo(x, y - 4); g.lineTo(x, y + 4); g.stroke(); return; }
  if (c.prop) { g.lineWidth = 1.2; g.strokeRect(x - 2.5, y - 2.5, 5, 5); return; }
  g.save(); g.translate(x, y); g.rotate(dir); g.beginPath();
  if (c.cls === 'air') { g.moveTo(6, 0); g.lineTo(-5, 5); g.lineTo(-2.5, 0); g.lineTo(-5, -5); g.closePath(); g.stroke(); }
  else if (c.cls === 'missile') { g.moveTo(6, 0); g.lineTo(-4, 2.4); g.lineTo(-4, -2.4); g.closePath(); g.fill(); }
  else if (c.cls === 'torp') { g.moveTo(6, 0); g.lineTo(0, 2.6); g.lineTo(-6, 2.6); g.lineTo(-6, -2.6); g.lineTo(0, -2.6); g.closePath(); g.fill(); }
  else if (c.cls === 'sub') { g.moveTo(6, 0); g.quadraticCurveTo(0, 5, -6, 0); g.quadraticCurveTo(0, -5, 6, 0); g.closePath(); g.stroke(); g.fillRect(-1, -1, 2, 2); }
  else { g.moveTo(7, 0); g.lineTo(3, 3); g.lineTo(-6, 3); g.lineTo(-6, -3); g.lineTo(3, -3); g.closePath(); g.fill(); }
  g.restore();
}
function draw(s, hd) {
  const D = UI.cv.clientWidth; if (D < 40) return; if (UI.D !== D) layers(D);
  const X = st(s), g = UI.g, r = D / 2, R = r - 13, rng = scopeR(s), k = R / rng, me = Naval.body(s, s.player); if (!me) return; X.scopeR = rng;
  const c0 = me.c, rot = -hd - Math.PI / 2, cr = Math.cos(rot), sr = Math.sin(rot), t = s.time, map = (x, z) => { const a = (x - c0[0]) * k, b = (z - c0[2]) * k; return [r + a * cr - b * sr, r + a * sr + b * cr]; };
  const q = sig(s, s.player), radar = !!(X.swept && q && q.R); g.setTransform(UI.dpr, 0, 0, UI.dpr, 0, 0); g.clearRect(0, 0, D, D); g.drawImage(UI.disc, 0, 0, D, D);
  // land, repainted where the beam has just been
  if (UI.landX !== X || UI.landR !== X.landR) { UI.landX = X; UI.landR = X.landR; UI.landG.clearRect(0, 0, D, D); if (X.landD) X.landD.length = 0; }
  if (X.landD && X.landD.length) {
    const L = UI.landG, N = 120, BN = 30, w = TAU / N, rk = R / BN; if (X.landD.length > N) X.landD.splice(0, X.landD.length - N);
    for (const i of X.landD.splice(0, 16)) {
      const a = i * w; L.globalCompositeOperation = 'destination-out'; L.beginPath(); L.moveTo(r, r); L.arc(r, r, R + 1, a, a + w); L.closePath(); L.fillStyle = '#000'; L.fill(); L.globalCompositeOperation = 'source-over';
      for (let b = 0; b < BN;) { const e = X.land[i * BN + b]; if (!e) { b++; continue; } let b1 = b + 1; while (b1 < BN && X.land[i * BN + b1] && Math.abs(X.land[i * BN + b1] - e) < 40) b1++; L.beginPath(); L.arc(r, r, (b + b1) / 2 * rk, a - .004, a + w + .004); L.lineWidth = (b1 - b) * rk + .4; L.strokeStyle = 'rgba(88,196,140,' + (.12 + e / 255 * .5).toFixed(2) + ')'; L.stroke(); b = b1; }
    }
  }
  g.save(); g.beginPath(); g.arc(r, r, R, 0, 7); g.clip();
  g.translate(r, r); g.rotate(rot); if (X.land) { g.globalAlpha = radar ? 1 : .35; g.drawImage(UI.landC, -r, -r, D, D); g.globalAlpha = 1; }
  // jammers: a bright strobe toward them, and snow around it
  for (const j of X.jams) {
    if (j === s.player || !q || !q.esm || sides(s, j) === 0) continue; const b = Naval.body(s, j); if (!b) continue; const dx = b.c[0] - c0[0], dz = b.c[2] - c0[2]; if (Math.hypot(dx, dz) > JAM.R) continue; const a = Math.atan2(dz, dx);
    g.fillStyle = 'rgba(190,120,255,' + (.1 + Math.random() * .08).toFixed(2) + ')'; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, a - JAM.half, a + JAM.half); g.fill();
    g.strokeStyle = 'rgba(222,180,255,.85)'; g.lineWidth = 1.5 + Math.random() * 1.5; g.beginPath(); g.moveTo(Math.cos(a) * 8, Math.sin(a) * 8); g.lineTo(Math.cos(a) * R, Math.sin(a) * R); g.stroke();
    if (radar) { g.fillStyle = 'rgba(214,255,240,.55)'; for (let i = 0; i < 46; i++) { const p = a + (Math.random() - .5) * 2 * JAM.half, d = Math.sqrt(Math.random()) * R; g.fillRect(Math.cos(p) * d, Math.sin(p) * d, 1.6, 1.6); } }
  }
  if (radar) { if (!q.sharp) { g.rotate(X.ang); g.drawImage(UI.beam, -r, -r, D, D); } else { g.strokeStyle = 'rgba(120,245,215,.22)'; g.lineWidth = 1.5; const f = (t * 1.4) % 1; g.beginPath(); g.arc(0, 0, R * f, 0, 7); g.stroke(); } }
  g.restore(); g.save(); g.beginPath(); g.arc(r, r, R, 0, 7); g.clip();
  // pings going out
  for (const P of X.pings) { if (P.sid !== s.player && X.pinged === null) continue; const [x, y] = map(P.p[0], P.p[2]), rr = (t - P.t0) * PING.spd * k, f = 1 - (t - P.t0) * PING.spd / (P.R * 2); g.strokeStyle = P.sid === s.player ? 'rgba(150,235,255,' + (f * .9).toFixed(2) + ')' : 'rgba(255,120,90,' + (f * .8).toFixed(2) + ')'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, Math.max(.1, rr), 0, 7); g.stroke(); }
  // sonobuoys and how far they listen
  for (const u of X.buoys) if (u.sid === s.player) { const [x, y] = map(u.p[0], u.p[2]); g.strokeStyle = 'rgba(255,140,80,.22)'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, BUOY.R * k * .5, 0, 7); g.stroke(); g.fillStyle = '#ff8a4c'; g.beginPath(); g.moveTo(x, y - 3.5); g.lineTo(x + 3.5, y); g.lineTo(x, y + 3.5); g.lineTo(x - 3.5, y); g.fill(); }
  // which way the vessel itself points
  if (s.frame) { const a = Math.atan2(s.frame[2], s.frame[0]) + rot; g.strokeStyle = 'rgba(255,214,140,.4)'; g.lineWidth = 1; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(r + Math.cos(a) * 9, r + Math.sin(a) * 9); g.lineTo(r + Math.cos(a) * R, r + Math.sin(a) * R); g.stroke(); g.setLineDash([]); g.save(); g.translate(r, r); g.rotate(a); g.fillStyle = '#ffd68c'; g.beginPath(); g.moveTo(7, 0); g.lineTo(-4, 3.6); g.lineTo(-2.2, 0); g.lineTo(-4, -3.6); g.fill(); g.restore(); }
  // contacts
  UI.hits.length = 0; let strips = null;
  for (const c of X.tr.values()) {
    const age = t - c.t, live = c.src !== 'radar' || (q && q.sharp), p = live ? curP(s, c) : c.p; let [x, y] = map(p[0], p[2]); const dx = x - r, dy = y - r, d = Math.hypot(dx, dy), off = d > R - 5;
    if (off) { if (c.key !== X.sel && c.cls !== 'torp') continue; x = r + dx / d * (R - 6); y = r + dy / d * (R - 6); }
    if (c.key !== -1) UI.hits.push({x, y, key: c.key});
    const f = c.src === 'radar' && !(q && q.sharp) ? Math.max(.12, 1 - age / c.keep) : Math.max(.3, 1 - age / c.keep * .8);
    if (c.src === 'sonar' && !c.exact) {   // a sound: a smudge on its bearing that tightens up
      (strips || (strips = [])).push([Math.atan2(dy, dx), c.lvl || c.q]); const er = Math.max(4, Math.min(R * .45, c.err * k)), gr = g.createRadialGradient(x, y, 0, x, y, er); gr.addColorStop(0, 'rgba(150,178,255,' + (.25 + c.q * .5).toFixed(2) + ')'); gr.addColorStop(1, 'rgba(150,178,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, er, 0, 7); g.fill(); if (c.q < .35) continue;
    }
    g.globalAlpha = f; if (c.src === 'radar' && age < .35 && !(q && q.sharp)) { g.fillStyle = 'rgba(200,255,240,' + (.5 - age * 1.3).toFixed(2) + ')'; g.beginPath(); g.arc(x, y, 9 - age * 9, 0, 7); g.fill(); }
    if (c.cls === 'torp' && c.side && Math.floor(t * 6) & 1) { g.globalAlpha = 1; g.strokeStyle = COL.torp; g.lineWidth = 1; g.beginPath(); g.moveTo(r, r); g.lineTo(x, y); g.stroke(); }
    glyph(g, c, x, y, rot, hd); g.globalAlpha = 1;
    if (c.key === X.sel) { g.strokeStyle = '#eafffb'; g.lineWidth = 1.4; g.beginPath(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .35; g.moveTo(x + Math.cos(a) * 9.5, y + Math.sin(a) * 9.5); g.arc(x, y, 9.5, a, a + .87); } g.stroke(); }
  }
  g.restore();
  // the rim: sounds by bearing (blue) and radars looking this way (red when they can see you)
  if (strips) for (const [a, l] of strips) { g.strokeStyle = 'rgba(150,178,255,' + (.35 + l * .6).toFixed(2) + ')'; g.lineWidth = 3.5; const w = .05 + (1 - l) * .16; g.beginPath(); g.arc(r, r, R - 1, a - w, a + w); g.stroke(); }
  for (const w of X.warn) { const a = w.a + rot; if (w.sees && Math.floor(t * 3) & 1) continue; g.fillStyle = w.sees ? '#ff5a43' : '#ffc04a'; const x = r + Math.cos(a) * (R - 3), y = r + Math.sin(a) * (R - 3); g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(-5, 0); g.lineTo(3, -4.5); g.lineTo(3, 4.5); g.fill(); g.restore(); }
  g.save(); g.translate(r, r); g.rotate(rot); g.drawImage(UI.bez, -r, -r, D, D); g.restore();
  // labels: the range, and what is switched on
  const pill = (txt, x, y, col) => { g.font = '600 9px "IBM Plex Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; const w = g.measureText(txt).width + 9; g.fillStyle = 'rgba(4,12,13,.8)'; g.beginPath(); if (g.roundRect) g.roundRect(x - w / 2, y - 6.5, w, 13, 6.5); else g.rect(x - w / 2, y - 6.5, w, 13); g.fill(); g.fillStyle = col; g.fillText(txt, x, y + .5); };
  pill(rng < 1000 ? rng + ' m' : rng / 1000 + ' km', r, 22, 'rgba(214,245,239,.85)');
  const hasR = has(s, 'radar'), hasS = has(s, 'sonar'), E = own(s, s.player), sub = me.hi < s.seaAt(me.c[0], me.c[2]);
  pill(!powered(s, s.player) ? 'NO POWER' : Naval.cloaked(s, s.player) ? 'CLOAKED ' + Math.ceil(E.ch * CLOAK.use) + ' s' : hasR && !E.radar ? 'RADAR OFF' : hasR && (sub || !radar) ? hasS ? 'SONAR' : 'NO RADAR HERE' : hasR ? hasS ? 'RADAR+SONAR' : 'RADAR' : hasS ? 'LISTENING' : 'WARNING ONLY', r, D - 22, Naval.cloaked(s, s.player) ? '#8fd0ff' : hasR && !E.radar ? '#ffc04a' : 'rgba(150,232,215,.85)');
}
// the bracket on the main view
const _p = new THREE.Vector3(), _d = new THREE.Vector3(), fmtD = d => d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(d < 10000 ? 2 : 1) + ' km';
const WHAT = {ship: 'Ship', small: 'Small craft', air: 'Aircraft', missile: 'Missile', peri: 'Periscope', sub: 'Submarine', heard: 'Something', torp: 'Torpedo'};
function bracket(s, cam) {
  const X = st(s), c = X.sel === null ? null : X.tr.get(X.sel), el = UI.br; if (!c) { el.hidden = true; return; }
  const p = curP(s, c), box = document.getElementById('tags'), W = box.clientWidth, H = box.clientHeight, me = s.com, d = Math.hypot(p[0] - me[0], p[1] - me[1], p[2] - me[2]);
  _p.set(p[0], p[1] + (c.kind === 'ship' ? 1.5 : 0), p[2]).project(cam); const behind = _p.z > 1; let x = _p.x, y = _p.y; if (behind) { x = -x; y = -y; }
  const out = behind || Math.abs(x) > .94 || Math.abs(y) > .84; let sz = Math.max(26, Math.min(120, 2600 / Math.max(20, d) + 22)), a = 0;
  if (out) { const m = Math.max(Math.abs(x) / .92, Math.abs(y) / .8) || 1; a = Math.atan2(x * W, y * H); x /= m; y /= m; if (behind && y > -.3) y = Math.min(y, .5); sz = 22; }
  el.hidden = false; el.className = out ? 'far' : ''; el.style.width = el.style.height = Math.round(sz) + 'px'; el.style.transform = `translate(${Math.round((x + 1) / 2 * W - sz / 2)}px, ${Math.round((1 - y) / 2 * H - sz / 2)}px)`; el.firstChild.style.transform = out ? 'rotate(' + a.toFixed(2) + 'rad)' : '';
  const old = s.time - c.t > TURN * 1.3, col = c.side === 0 ? '#6fe3ff' : old ? '#ffc04a' : '#4fd1c5'; if (UI.bc !== col) { UI.bc = col; el.style.setProperty('--c', col); }
  const sp = Math.hypot(c.v[0], c.v[2]) * 3.6, brg = String(Math.round((Math.atan2(p[0] - me[0], -(p[2] - me[2])) * 180 / Math.PI + 360) % 360)).padStart(3, '0');
  const lab = (c.name || (c.prop ? 'Drifting hull' : WHAT[c.cls] || 'Contact')) + ' · ' + (c.err > 40 ? '~' : '') + fmtD(d) + ' · ' + (c.err > 40 ? '' : Math.round(sp) + ' km/h · ') + brg + '°', b = el.lastChild; if (b.textContent !== lab) b.textContent = lab;
  // keep the label on the screen
  const bw = UI.bl === lab.length ? UI.bw : (UI.bl = lab.length, UI.bw = b.offsetWidth), cx = (x + 1) / 2 * W, sh = Math.max(6 - (cx - bw / 2), Math.min(0, W - 6 - (cx + bw / 2))); b.style.marginLeft = Math.round(cx - bw / 2 < 6 ? 6 - (cx - bw / 2) : Math.min(0, sh)) + 'px';
}
let beepT = 0;
function warnings(s, cam) {
  const X = st(s), me = s.com, L = []; let near = 1e9;
  cam.getWorldDirection(_d); const arrow = a => '↑↗→↘↓↙←↖'[Math.round((((a - Math.atan2(_d.z, _d.x)) % TAU) + TAU) % TAU / (Math.PI / 4)) % 8];
  for (const c of X.tr.values()) {
    if ((c.cls !== 'torp' && c.cls !== 'missile') || c.side === 0) continue; const p = curP(s, c), dx = me[0] - p[0], dz = me[2] - p[2], d = Math.hypot(dx, me[1] - p[1], dz), sp = Math.hypot(c.v[0], c.v[2]) || 1;
    const t = (dx * c.v[0] + dz * c.v[2]) / (sp * sp), miss = Math.hypot(dx - c.v[0] * t, dz - c.v[2] * t); if (c.tgt !== s.player && !(t > 0 && t < 30 && miss < 35)) continue;
    if (c.cls === 'missile' && s.missiles.some(M => M._sk === c.key)) continue;   // the game already warns about these
    if (d < near) near = d; L.push([d, '', (c.cls === 'torp' ? 'Torpedo ' : 'Missile ') + arrow(Math.atan2(-dz, -dx)) + ' ' + Math.round(d / 10) * 10 + ' m' + (has(s, c.cls === 'torp' ? 'noise' : 'chaff') ? ' · decoys 7' : '')]);
  }
  L.sort((a, b) => a[0] - b[0]); L.length = Math.min(L.length, 2);
  if (X.pinged && s.time - X.pinged.t < 4) L.push([0, 'a', 'Pinged from ' + arrow(X.pinged.a) + ' · they know where you are']);
  if (near < 1e9 && typeof Sound !== 'undefined' && s.time > beepT) { beepT = s.time + Math.max(.16, Math.min(.9, near / 500)); try { Sound.beep(880, .08); } catch (e) {} } else if (beepT > s.time + 2) beepT = 0;
  const key = L.map(q => q[1] + q[2]).join('|'); if (key === UI.wk) return; UI.wk = key; UI.wn.hidden = !L.length; UI.wn.textContent = ''; for (const q of L) { const d = document.createElement('div'); d.className = q[1]; d.textContent = q[2]; UI.wn.appendChild(d); }
}
const hideUI = () => { UI.w.hidden = UI.br.hidden = UI.wn.hidden = true; UI.wk = ''; };
Naval.on('hud', s => {
  if (!UI.w) return; const on = !UI.foot && scopeKit(s); UI.on = on; if (!on) { UI.w.hidden = true; if (st(s).sel === null) UI.br.hidden = true; }
  else if (UI.w.hidden) { UI.w.hidden = false; UI.D = 0; place(); } else if (!UI.pos && !(UI.pl = (UI.pl || 0) + 1 & 15)) place();
  const q = sig(s, s.player); Naval.sonarWarns = !!(UI.on && q && (q.son || q.tow) && powered(s, s.player));   // the torpedo module then leaves its own alarm off
  if (UI.on || st(s).pinged) warnings(s, Naval.view.camera);
});
Naval.on('input', (s, app, dt, o) => { UI.foot = !!o.chars; });

// ======================= what you see in the world =======================
const V3 = {};
function props3(view) {
  if (V3.g) return V3; const g = V3.g = new THREE.Group(), K = PartKit.KIT(), add = (c, o) => new THREE.MeshBasicMaterial(Object.assign({color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false}, o || {})); g.name = 'sensors'; view.scene.add(g);
  // chaff: a burst of foil that hangs and glitters. All the movement is in the shader, so a cloud costs nothing to update
  const N = 260, fm = new THREE.ShaderMaterial({transparent: true, depthWrite: false, uniforms: {t: {value: 0}, life: {value: DEC.chaffT}, px: {value: 600}},
    vertexShader: 'attribute vec4 sd; uniform float t; uniform float px; uniform float life; varying float a; varying float w; void main(){ float k = 1.0 - exp(-t * 2.2); vec3 p = position * k * (5.0 + 1.1 * t); p.y -= t * sd.w * .35; p.x += sin(t * 1.3 + sd.x) * .3; vec4 mv = modelViewMatrix * vec4(p, 1.0); w = pow(abs(sin(t * (3.0 + sd.y * 6.0) + sd.x)), 6.0); a = smoothstep(0.0, .12, t) * (1.0 - smoothstep(life * .6, life, t)); gl_Position = projectionMatrix * mv; gl_PointSize = clamp((.1 + .13 * sd.z) * px / -mv.z * (.6 + w * .8), 1.2, 16.0); }',
    fragmentShader: 'varying float a; varying float w; void main(){ vec2 q = abs(gl_PointCoord - .5); if (q.x + q.y * 2.2 > .5) discard; gl_FragColor = vec4(mix(vec3(.5,.56,.62), vec3(1.0,1.0,.96), w), a * (.45 + .55 * w)); }'});
  V3.chaff = []; for (let i = 0; i < 6; i++) { const G = new THREE.BufferGeometry(), p = new Float32Array(N * 3), s = new Float32Array(N * 4); for (let k = 0; k < N; k++) { const a = Math.random() * TAU, y = Math.random() * 2 - 1, r = Math.cbrt(Math.random()), c = Math.sqrt(1 - y * y); p[k * 3] = Math.cos(a) * c * r; p[k * 3 + 1] = y * r * .75; p[k * 3 + 2] = Math.sin(a) * c * r; s[k * 4] = Math.random() * 6.28; s[k * 4 + 1] = Math.random(); s[k * 4 + 2] = Math.random(); s[k * 4 + 3] = .5 + Math.random(); } G.setAttribute('position', new THREE.BufferAttribute(p, 3)); G.setAttribute('sd', new THREE.BufferAttribute(s, 4)); const m = new THREE.Points(G, fm.clone()); m.frustumCulled = false; m.visible = false; g.add(m); V3.chaff.push(m); }
  // canisters and buoys
  V3.can = new THREE.InstancedMesh(new THREE.CylinderGeometry(.13, .13, .6, 10), K.M.amber, 12); V3.can.count = 0; V3.can.frustumCulled = false; g.add(V3.can);
  V3.buoy = []; for (let i = 0; i < 16; i++) { const b = new THREE.Group(); K.mk(b, K.G.cyl, K.M.orange, [0, .05, 0], [.26, .7, .26]); K.mk(b, K.G.tor, K.M.dark, [0, .12, 0], [.3, .3, .9], [Math.PI / 2, 0, 0]); K.mk(b, K.G.cone, K.M.white, [0, .52, 0], [.22, .26, .22]); K.mk(b, K.G.cyl8, K.M.steel, [0, 1.05, 0], [.018, 1, .018]); b.lamp = K.mk(b, K.G.sph, K.M.gOrange, [0, 1.58, 0], [.07, .07, .07]); b.visible = false; g.add(b); V3.buoy.push(b); }
  // pings: a ring over the water and a faint shell under it
  const rg = new THREE.RingGeometry(.965, 1, 96), sh = new THREE.SphereGeometry(1, 32, 16); V3.ring = []; for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(rg, add(0x9fe8ff, {side: THREE.DoubleSide})), q = new THREE.Mesh(sh, view.fx && view.fx.shieldMat ? view.fx.shieldMat.clone() : add(0x9fe8ff)); m.rotation.x = -Math.PI / 2; if (q.material.uniforms) { q.material.uniforms.col.value = new THREE.Color(0x6fd0ff); q.material.side = THREE.DoubleSide; } m.frustumCulled = q.frustumCulled = false; m.visible = q.visible = false; m.renderOrder = 3; g.add(m); g.add(q); V3.ring.push([m, q]); }
  // the towed cable, and its yellow listening section
  const cg = new THREE.CylinderGeometry(1, 1, 1, 6); cg.translate(0, .5, 0); V3.cab = new THREE.InstancedMesh(cg, new THREE.MeshStandardMaterial({color: 0xffffff, roughness: .6}), 4 * 14); V3.cab.count = 0; V3.cab.frustumCulled = false; V3.cab.setColorAt(0, new THREE.Color(1, 1, 1)); g.add(V3.cab);
  // the cloak's shimmer: a thin skin of light over every block, with bands running through it
  const bx = new THREE.BoxGeometry(1.06, 1.06, 1.06); V3.gl = new THREE.InstancedBufferAttribute(new Float32Array(700), 1); bx.setAttribute('gl', V3.gl);
  V3.skin = new THREE.InstancedMesh(bx, new THREE.ShaderMaterial({transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: {t: {value: 0}},
    vertexShader: 'attribute float gl; varying float g; varying vec3 w; varying vec3 n; varying vec3 e; void main(){ g = gl; vec4 p = instanceMatrix * vec4(position, 1.0); w = p.xyz; n = normalize(mat3(instanceMatrix) * normal); e = normalize(cameraPosition - p.xyz); gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: 'uniform float t; varying float g; varying vec3 w; varying vec3 n; varying vec3 e; void main(){ float f = pow(1.0 - abs(dot(normalize(n), normalize(e))), 2.0); float b = pow(.5 + .5 * sin(w.y * 3.1 + w.x * 1.3 - t * 4.0 + sin(w.z * 2.0 + t) * 1.4), 8.0); vec2 q = abs(fract(vec2(w.x + w.y, w.z + w.y) * 2.0) - .5); float c = smoothstep(.46, .5, max(q.x, q.y)); vec3 k = mix(vec3(.16,.5,1.0), vec3(.45,.95,1.0), b); gl_FragColor = vec4(k * (.1 + .55 * f + .5 * b + .22 * c), 1.0) * min(g, 2.5); }'}), 700);
  V3.skin.count = 0; V3.skin.frustumCulled = false; g.add(V3.skin); return V3;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), YEL = new THREE.Color(0xffc23a), BLK = new THREE.Color(0x23292e);
Naval.on('view', (view, sim, dt) => {
  if (!UI.w) return; const run = Naval.app && Naval.app.mode === 'run' && Naval.app.sim === sim; if (!run) { hideUI(); if (V3.g) V3.g.visible = false; return; }
  const X = st(sim); if (!X.any && !V3.g) return; props3(view); V3.g.visible = true; const t = sim.time;
  // chaff and canisters
  let i = 0, nc = 0; for (const D of Naval.decoys) {
    if (D.sim !== sim || D.t <= 0) continue;
    if (D.kind === 'chaff') { const m = V3.chaff[i++]; if (!m) continue; m.visible = true; m.position.set(D.p[0], D.p[1], D.p[2]); m.material.uniforms.t.value = DEC.chaffT - D.t; m.material.uniforms.px.value = (view.h || 700) * 1.1; }
    else if (nc < 12) { _q.setFromAxisAngle(_a.set(.6, 0, .8), Math.sin(t * 3 + D.id) * .5); V3.can.setMatrixAt(nc++, _m.compose(_b.set(D.p[0], D.p[1], D.p[2]), _q, _c.set(1, 1, 1))); }
  }
  for (; i < V3.chaff.length; i++) V3.chaff[i].visible = false; V3.can.count = nc; V3.can.instanceMatrix.needsUpdate = true;
  V3.buoy.forEach((b, k) => { const u = X.buoys[k]; b.visible = !!u; if (!u) return; b.position.set(u.p[0], u.p[1] - .1, u.p[2]); b.rotation.set(Math.sin(t * 1.3 + u.id) * .12, 0, Math.cos(t * 1.1 + u.id) * .12); b.lamp.visible = (t + u.id * .37) % 1.4 < .25; });
  V3.ring.forEach(([m, q], k) => { const P = X.pings[X.pings.length - 1 - k], r = P ? (t - P.t0) * PING.spd : 0, on = !!P && r > 1; m.visible = on; q.visible = on && r < 500; if (!on) return; const f = Math.max(0, 1 - r / 900); m.visible = f > 0; m.position.set(P.p[0], sim.water + .35, P.p[2]); m.scale.setScalar(r); m.material.opacity = f * .75; q.position.set(P.p[0], P.p[1], P.p[2]); q.scale.setScalar(r); if (q.material.uniforms) q.material.uniforms.a.value = f * .28; else q.material.opacity = f * .06; });
  cables(sim, dt);
  // shimmer: it spreads out from the generator when the cloak comes on, and flares when something gives it away
  let n = 0; for (const v of X.vs) {
    const S = sim.structs[v]; if (!S) continue; const E = own(sim, v), on = S.ghost ? Naval.cloaked(sim, v) || Naval.revealed(sim, v) : E.cloak; E.sh = Math.max(0, Math.min(1, (E.sh || 0) + (on ? dt * 1.1 : -dt * 1.8))); if (E.sh <= 0) continue;
    const rev = Naval.revealed(sim, v), gen = Naval.parts(sim, 'cloak', v)[0], o = Naval.body(sim, v); if (!o) continue; const c = gen === undefined ? o.c : Naval.pos(sim, gen), rad = E.sh * (o.r * 2 + 3);
    for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead || B.invisible || B._sf === 0 || n >= 700) continue; sim.basis(b); const k = b * 3, a = b * 9, C = sim.bc, A = sim.bax, d = Math.hypot(C[k] - c[0], C[k + 1] - c[1], C[k + 2] - c[2]); if (d > rad) continue;
      _m.set(A[a], A[a + 3], A[a + 6], C[k], A[a + 1], A[a + 4], A[a + 7], C[k + 1], A[a + 2], A[a + 5], A[a + 8], C[k + 2], 0, 0, 0, 1); V3.skin.setMatrixAt(n, _m); V3.gl.array[n++] = (rev ? .25 + Math.random() * .3 : .9) + (E.sh < 1 ? 2.2 * Math.max(0, 1 - (rad - d) / 2.5) : 0); }
  }
  V3.skin.count = n; if (n) { V3.skin.instanceMatrix.needsUpdate = true; V3.gl.needsUpdate = true; V3.skin.material.uniforms.t.value = t; }
});
function cables(sim, dt) {
  const L = Naval.st(sim).parts.towsonar; let n = 0; if (L) for (const b of L) {
    const B = sim.blocks[b]; if (B.dead || n > 42) continue; const len = B.ghost ? 1 : B.towL || 0; if (len <= 0) { B.cab = null; continue; }
    const o = Naval.body(sim, B.sid); if (!o) continue; const p = Naval.pos(sim, b), seg = 60 * len / 14; if (!B.cab) B.cab = Array.from({length: 15}, () => p.slice());
    const C = B.cab; C[0] = p; const sp = Math.hypot(o.v[0], o.v[2]);
    for (let i = 1; i < 15; i++) { const a = C[i - 1], c = C[i], w = sim.seaAt(c[0], c[2]) - Math.min(7, i * 1.1) * Math.max(.35, 1 - sp / 18); c[1] += (w - c[1]) * Math.min(1, dt * 1.5); const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2], d = Math.hypot(dx, dy, dz); if (d > seg) { const k = seg / d; c[0] = a[0] + dx * k; c[1] = a[1] + dy * k; c[2] = a[2] + dz * k; }
      _a.set(a[0], a[1], a[2]); _b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); const l = _b.length(); if (l < .05) continue; _q.setFromUnitVectors(UP, _b.divideScalar(l)); const th = i > 10 ? .11 : .035; V3.cab.setMatrixAt(n, _m.compose(_a, _q, _c.set(th, l, th))); V3.cab.setColorAt(n++, i > 10 ? YEL : BLK); }
  }
  V3.cab.count = n; if (n) { V3.cab.instanceMatrix.needsUpdate = true; V3.cab.instanceColor.needsUpdate = true; }
}
// after the camera has been placed: the scope and the bracket
const look3 = new THREE.Vector3(); let odd = 0;
Naval.on('camera', (cam, sim, app, dt) => {
  if (!UI.w) return; const X = st(sim); if (X.sel !== null || !UI.br.hidden) bracket(sim, cam);
  if (UI.w.hidden || UI.min || (odd ^= 1)) return;
  cam.getWorldDirection(look3); const hd = Math.hypot(look3.x, look3.z) > .15 ? Math.atan2(look3.z, look3.x) : UI.hd; UI.hd = hd;
  const t0 = now(); draw(sim, hd); UI.k += (now() - t0 - UI.k) * .05;
});
Naval.sensorCost = sim => ({detect: st(sim).ms, draw: UI.k / 2});            // milliseconds a frame, averaged (the scope is drawn every second frame)

// ======================= models =======================
const spin = (o, k, want, dt, ease) => { o[k] = (o[k] || 0) + (want - (o[k] || 0)) * Math.min(1, dt * (ease || 1.5)); return o[k]; };
Naval.models.radar = (o, B, {M, G, mk, body, PI, merged}) => {
  const g = o.g, bm = body(B, M.steel); mk(g, G.box, bm, [0, -.41, 0], [.86, .18, .86]); mk(g, G.cyl, M.gun, [0, -.2, 0], [.2, .3, .2]); mk(g, G.cyl, M.dark, [0, -.03, 0], [.26, .08, .26]);
  mk(g, G.box, bm, [.3, -.24, 0], [.2, .2, .3]); o.led = mk(g, G.box, M.gTeal, [.41, -.24, 0], [.02, .06, .12]);
  const r = o.r = new THREE.Group(); g.add(r); mk(r, G.cyl, M.steel, [0, .08, 0], [.09, .2, .09]);
  // the bar: a shallow trough of slats, ribs behind it and the horn in front
  for (let i = -4; i <= 4; i++) { const z = i * .19, x = .1 - z * z * .16; mk(r, G.box, body(B, M.white), [x - .02, .3, z], [.05, .34, .2], [0, z * .35, 0]); }
  mk(r, merged([[-.06, .3, 0, .05, .06, 1.5], [-.1, .3, -.5, .12, .22, .04], [-.1, .3, 0, .12, .3, .05], [-.1, .3, .5, .12, .22, .04]]), M.dark);
  mk(r, G.box, M.dark, [.3, .14, 0], [.42, .04, .05]); mk(r, G.box, M.amber, [.5, .24, 0], [.09, .16, .12]);
  o.anim = (o, B, sim, dt) => { const on = lit(sim, B); r.rotation.y -= dt * spin(o, 'w', on ? TAU / TURN : 0, dt); o.led.material = on && sim.time % 1 < .6 ? M.gTeal : M.gDim; };
};
Naval.models.bigradar = (o, B, {M, G, mk, body, glow, PI}) => {
  // four flat faces that never turn: the beam is steered electronically, seen as light running over the elements
  const g = o.g, bm = body(B, M.slate); mk(g, G.box, bm, [0, -.38, 0], [1, .24, 1]); o.bars = [];
  const c = new THREE.CylinderGeometry(.44, .68, .8, 4); c.rotateY(PI / 4); mk(g, c, bm, [0, .12, 0]); mk(g, G.box, M.dark, [0, .55, 0], [.5, .07, .5]); mk(g, G.cyl8, M.steel, [.12, .72, .1], [.025, .3, .025]); mk(g, G.sph, M.white, [-.1, .64, -.08], [.12, .1, .12]);
  for (let k = 0; k < 4; k++) { const f = new THREE.Group(); f.rotation.y = k * PI / 2; g.add(f); const p = new THREE.Group(); p.position.set(.405, .12, 0); p.rotation.z = .21; f.add(p); mk(p, G.cyl8, M.dark, [0, 0, 0], [.3, .05, .3], [0, PI / 8, PI / 2]); for (let i = -2; i <= 2; i++) mk(p, G.box, M.steel, [.03, i * .1, 0], [.012, .012, .5 - Math.abs(i) * .06]); for (let i = -2; i <= 2; i++) mk(p, G.box, M.steel, [.03, 0, i * .1], [.012, .5 - Math.abs(i) * .06, .012]); const m = mk(p, G.box, M.gTeal, [.036, 0, 0], [.012, .03, .42]); o.bars.push(m); }
  o.lamp = mk(g, G.sph, M.gRed, [.12, .89, .1], [.045, .045, .045]);
  o.anim = (o, B, sim) => { const on = lit(sim, B), t = sim.time; o.bars.forEach((m, k) => { m.visible = on; const f = (t * 1.7 + k * .25) % 1; m.position.y = (f - .5) * .44; m.scale.z = .5 - Math.abs(f - .5) * .5; }); o.lamp.material = on && t % 1.2 < .6 ? M.gRed : M.gDim; };
};
Naval.models.sonar = (o, B, {M, G, mk, body, std, PI}) => {
  const g = o.g, bm = body(B, M.slate); mk(g, G.box, bm, [0, .3, 0], [1, .4, 1]); mk(g, G.cyl, M.dark, [0, .06, 0], [.47, .1, .47]);
  mk(g, G.dome, M.cyan, [0, .02, 0], [.46, .5, .46], [PI, 0, 0]); for (let k = 0; k < 12; k++) { const a = k / 12 * TAU; mk(g, G.box, M.dark, [Math.cos(a) * .42, -.14, Math.sin(a) * .42], [.05, .24, .09], [0, -a, .28]); }
  o.ring = mk(g, G.tor, M.gDim, [0, -.02, 0], [.47, .47, .5], [PI / 2, 0, 0]); o.p = mk(g, G.sph, M.add(0x7fe6ff), [0, -.15, 0], [.1, .1, .1]); o.p.visible = false;
  o.anim = (o, B, sim) => { const a = sim.time - own(sim, B.sid).pingT, on = a >= 0 && a < .7; o.p.visible = on; if (on) { o.p.scale.setScalar(.45 + a * 2.2); o.p.material.opacity = .8 * (1 - a / .7); } o.ring.material = on ? M.gCyan : lit(sim, B) && sim.time % 2 < .3 ? M.gTeal : M.gDim; };
};
Naval.models.towsonar = (o, B, {M, G, mk, cylX, body, PI}) => {
  // a winch: the drum thins out as the cable runs off it
  const g = o.g, bm = body(B, M.steel); mk(g, G.box, bm, [0, -.42, 0], [.98, .16, .98]); for (const z of [-.38, .38]) { mk(g, G.box, bm, [0, -.08, z], [.5, .56, .08]); mk(g, G.cyl, M.dark, [0, .08, z * 1.12], [.12, .06, .12], [PI / 2, 0, 0]); }
  const d = o.d = new THREE.Group(); d.position.y = .08; g.add(d); mk(d, G.cyl, M.dark, null, [.16, .7, .16], [PI / 2, 0, 0]); for (const z of [-.33, .33]) mk(d, G.cyl, M.chrome, [0, 0, z], [.42, .04, .42], [PI / 2, 0, 0]); for (let k = 0; k < 4; k++) for (const z of [-.36, .36]) mk(d, G.box, M.amber, [Math.cos(k * PI / 2) * .28, Math.sin(k * PI / 2) * .28, z], [.1, .1, .02]);
  o.c = mk(d, G.cyl, M.cyan, null, [.36, .62, .36], [PI / 2, 0, 0]); mk(g, G.tor, M.dark, [-.46, -.1, 0], [.13, .13, .8], [0, PI / 2, 0]);
  o.anim = (o, B, sim, dt) => { const L = B.ghost ? 1 : B.towL || 0; if (o.l === undefined) o.l = L; d.rotation.z += (L - o.l) * 40; o.l = L; const r = .38 - .18 * L; o.c.scale.set(r, .62, r); };
};
Naval.models.cloak = (o, B, {M, G, mk, body, glow, PI}) => {
  const g = o.g; mk(g, G.box, body(B, M.slate), [0, -.4, 0], [.98, .2, .98]); mk(g, G.cyl, M.dark, [0, -.26, 0], [.36, .1, .36]); for (const [x, z] of [[-.4, -.4], [.4, -.4], [-.4, .4], [.4, .4]]) { mk(g, G.box, M.gun, [x, -.02, z], [.1, .6, .1]); mk(g, G.box, M.copper, [x, .3, z], [.13, .06, .13]); }
  o.core = mk(g, G.sph, M.gDim, [0, .1, 0], [.12, .12, .12]); o.halo = mk(g, G.sph, M.add(0x4fa8ff), [0, .1, 0], [.2, .2, .2]); o.rs = [.42, .33, .24].map((r, i) => mk(g, G.tor, i === 1 ? M.copper : M.chrome, [0, .1, 0], [r, r, r * .9]));
  o.seg = [0, 1, 2, 3, 4].map(i => mk(g, G.box, M.gDim, [.495, -.4, (i - 2) * .16], [.015, .08, .12]));
  o.anim = (o, B, sim, dt) => {
    const on = lit(sim, B), E = own(sim, B.sid), w = spin(o, 'w', on ? 7 : .5, dt, 1.2), a = o.a = (o.a || 0) + dt * w; o.rs[0].rotation.set(a, a * .3, 0); o.rs[1].rotation.set(.8, a * 1.3, a * .2); o.rs[2].rotation.set(0, a * .5, -a * 1.7);
    const k = Math.min(1, w / 7); o.core.material = on ? M.gCyan : M.gDim; o.halo.visible = k > .15; o.halo.scale.setScalar(.16 + .1 * k + .025 * Math.sin(sim.time * 11)); o.halo.material.opacity = .55 * k; const ch = B.ghost ? 1 : E.ch; o.seg.forEach((m, i) => { m.material = ch > (i + .5) / 5 ? on ? M.gCyan : M.gTeal : M.gDim; });
  };
};
Naval.models.jammer = (o, B, {M, G, mk, cylX, body, glow, PI}) => {
  const g = o.g, vi = V3.vi || (V3.vi = glow(0xc58bff)); mk(g, G.box, body(B, M.gun), [0, -.36, 0], [.8, .28, .8]); mk(g, G.cyl, M.dark, [0, -.16, 0], [.24, .14, .24]);
  const r = o.r = new THREE.Group(); r.position.y = .14; g.add(r); mk(r, G.hex, body(B, M.slate), [0, 0, 0], [.24, .46, .24]);
  for (let k = 0; k < 3; k++) { const f = new THREE.Group(); f.rotation.y = k / 3 * TAU; r.add(f); mk(f, G.box, M.steel, [.36, 0, 0], [.36, .03, .03]); for (let i = 0; i < 4; i++) mk(f, G.box, M.white, [.27 + i * .08, 0, 0], [.018, .34 - i * .06, .018]); }
  o.cap = mk(r, G.dome, M.gDim, [0, .23, 0], [.17, .17, .17]); o.wv = [0, 1].map(() => { const m = mk(g, G.tor, M.add(0xb06cff), [0, .16, 0], [.3, .3, .4], [PI / 2, 0, 0]); m.visible = false; return m; });
  o.anim = (o, B, sim, dt) => { const on = lit(sim, B), t = sim.time; r.rotation.y += dt * spin(o, 'w', on ? 9 : 0, dt); o.cap.material = on && Math.random() < .8 ? vi : M.gDim; o.wv.forEach((m, i) => { m.visible = on; const f = (t * 1.6 + i * .5) % 1; m.scale.set(.3 + f * 1.1, .3 + f * 1.1, .4); m.material.opacity = .6 * (1 - f); }); };
};
Naval.models.chaff = (o, B, {M, G, mk, body, PI}) => {
  const g = o.g; mk(g, G.box, body(B, M.steel), [0, -.4, 0], [.9, .2, .8]); o.t = [];
  for (const s of [-1, 1]) { const h = new THREE.Group(); h.position.set(0, -.1, s * .2); h.rotation.x = s * .55; g.add(h); mk(h, G.box, body(B, M.slate), [0, 0, 0], [.84, .36, .26]); for (let i = 0; i < 3; i++) { mk(h, G.cyl, M.dark, [(i - 1) * .27, .2, 0], [.1, .28, .1]); o.t.push([i, mk(h, G.cyl, M.chrome, [(i - 1) * .27, .31, 0], [.085, .07, .085])]); } }
  o.anim = (o, B) => { for (const [i, m] of o.t) m.visible = i < (B.dcy || 0); };
};
Naval.models.noisemaker = (o, B, {M, G, mk, cylX, body, PI}) => {
  const g = o.g; mk(g, G.box, body(B, M.gun), [0, -.42, 0], [.94, .14, .9]); for (const x of [-.4, .4]) mk(g, G.box, M.steel, [x, -.05, 0], [.06, .64, .84]); o.c = [];
  for (let i = 0; i < 3; i++) { const z = (i - 1) * .27, c = new THREE.Group(); g.add(c); cylX(c, M.amber, -.34, .34, .115, -.12, z); cylX(c, M.dark, -.12, .12, .12, -.12, z); cylX(c, M.gRed, .335, .35, .05, -.12, z); o.c.push(c); } mk(g, G.box, M.steel, [0, .2, 0], [.86, .05, .1]);
  o.anim = (o, B) => { o.c.forEach((m, i) => { m.visible = i < (B.dcy || 0); }); };
};
Naval.models.buoyrack = (o, B, {M, G, mk, body}) => {
  const g = o.g; mk(g, G.box, body(B, M.steel), [0, -.42, 0], [.96, .14, .96]); mk(g, G.box, M.dark, [0, .12, 0], [.96, .05, .96]); for (const [x, z] of [[-.45, -.45], [.45, -.45], [-.45, .45], [.45, .45]]) mk(g, G.box, M.steel, [x, -.1, z], [.05, .6, .05]); o.c = [];
  for (let i = 0; i < 4; i++) { const x = (i & 1 ? 1 : -1) * .22, z = (i & 2 ? 1 : -1) * .22, c = new THREE.Group(); g.add(c); mk(c, G.cyl, M.orange, [x, -.02, z], [.17, .66, .17]); mk(c, G.cyl, M.white, [x, .2, z], [.175, .08, .175]); mk(c, G.cone, M.white, [x, .4, z], [.15, .16, .15]); o.c.push(c); }
  o.anim = (o, B) => { o.c.forEach((m, i) => { m.visible = i < (B.dcy || 0); }); };
};
Object.assign(BT.rampanel, {d: 'Radar-absorbing hull. The more of your ship it covers, the closer radar has to be to see you or lock on. Sloped shapes help a bit too.'});
Object.assign(BT.towsonar, {d: 'A listening cable streamed astern: hears twice as far, best when you\'re slow. Put it at the stern, near the waterline.'});
Object.assign(BT.buoyrack, {d: 'Drops floating sonars (End) that keep listening where you leave them for 4 minutes. Works from aircraft too.'});

// ======================= presets =======================
PRESETS.spyship = {n: 'Spy ship', make() {
  const f = P();
  f.box('keel', -4, 2, -1, -1, 0, 0).box('hull', -6, 5, 0, 0, -1, 1);
  for (const k of [-2, 2]) f.box('hull', -7, 3, 1, 1, k, k);
  f.box('bulkhead', -7, -7, 1, 1, -1, 1).box('bulkhead', 0, 0, 1, 1, -1, 1).box('hull', 5, 5, 1, 1, -1, 1); f('slope', 6, 1, 0, 12)('slope', 6, 0, 0, 12);
  f.box('deck', -7, 5, 2, 2, -1, 1); for (const k of [-2, 2]) f.box('deck', -7, 3, 2, 2, k, k);
  f.box('hull', 0, 2, 3, 3, -1, 1)('helm', 2, 4, 0)('alu', 1, 4, 0)('radar', 1, 5, 0)('jammer', 0, 4, 0);
  f('sonar', 4, -1, 0)('towsonar', -7, 3, 0)('buoyrack', -5, 3, -1)('buoyrack', -5, 3, 1)('chaff', -2, 3, 1)('noisemaker', -2, 3, -1);
  f('screw', -7, 0, -1)('screw', -7, 0, 1)('hull', -7, 0, 0)('rudder', -8, 0, 0, 2);
  return f.cells();
}};
PRESETS.ghostship = {n: 'Ghost ship', make() {
  const f = P();
  f.box('keel', -4, 3, -1, -1, 0, 0).box('rampanel', -6, 5, 0, 0, -1, 1);
  // sides that lean in above the water, so radar bounces away over the sea
  for (const k of [-2, 2]) f.box('rampanel', -6, 4, 1, 1, k, k); f.box('rampanel', -6, -6, 1, 1, -1, 1).box('rampanel', 5, 5, 1, 1, -1, 1);
  f.box('rampanel', -6, 5, 2, 2, -1, 1); f.box('slope', -6, 4, 2, 2, 2, 2, 4).box('slope', -6, 4, 2, 2, -2, -2, 5); f('wedge', 6, 2, 0)('rampanel', 6, 1, 0)('slope', 7, 1, 0, 12);
  f.box('rampanel', -3, 1, 3, 3, 0, 0).box('slope', -3, 1, 3, 3, 1, 1, 4).box('slope', -3, 1, 3, 3, -1, -1, 5); f('slope', 2, 3, 0, 0)('conn', 0, 4, 0)('slope', 1, 4, 0, 0)('slope', -1, 4, 0, 2);
  f('cloak', -4, 3, 0)('chaff', -5, 3, 0)('radar', -2, 4, 0)('sonar', 4, -1, 0);
  f('pumpjet', -7, 0, -1)('pumpjet', -7, 0, 1)('rampanel', -7, 0, 0)('rudder', -8, 0, 0, 2);
  return f.cells();
}};
