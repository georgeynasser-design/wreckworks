// ======================= Naval: floating, flooding and sinking =======================
// How a hull works here:
// - Closed-off empty cells inside a vessel are found once, when it is first in the water ("compartments"; open boats count
//   too, up to their gunwale). Their air is shared out among the hull blocks round them as extra displaced volume, so the
//   ordinary buoyancy step floats it, at the right depth and with the right leverage, for no extra work per substep.
// - Water in a compartment is real mass on those same blocks, the lowest first, so it sloshes to the low side by itself.
// - Holes, broken plates, submerged gunwales and missing bulkheads let water move, once a frame, from the head on each side.
// Everything lives in S.fl on a structure. S.sinking and S.sunk are set for others to read.
const AIR = .8,            // share of an empty cell that is air (the rest is frames and fittings)
  HOLE = .04,              // how freely water comes through a hole (1 = a real sharp-edged hole, which sinks ships in seconds)
  PUMP = .06,              // m³/s one bilge pump clears
  DOOM = .55;              // share of the inside flooded past which hatches and pipes give way and the rest follows
// lighter displacement than the table's: the closed-in air does the floating, so holing the hull matters
for (const k of ['hull', 'hhull', 'porthole', 'bulkhead']) BT[k].vol = .3;
BT.deck.vol = .4;
Object.assign(BT.hull, {tile: 56, d: 'Sealed steel hull. Close off a space with these and the air inside floats you, until something punches a hole in it.'});
Object.assign(BT.hhull, {tile: 57}); Object.assign(BT.phull, {tile: 58}); Object.assign(BT.bulkhead, {tile: 59});
Object.assign(BT.deck, {tile: 60}); Object.assign(BT.rampanel, {tile: 61}); Object.assign(BT.anechoic, {tile: 62}); BT.porthole.tile = 56;
BT.pump.d = 'Pumps out flooded compartments by itself. One keeps up with a small leak; a torpedo hole needs several.';
BT.keel.d = 'Heavy fin along the bottom: stops you rolling over and sliding sideways. Sailing boats need one. It sinks, so don\'t hang too many on a small boat.';

// ---------- what counts as a wall ----------
// 2: keeps water out. 1: machinery: fills its own cell but doesn't divide a compartment. 0: water goes straight past it
const PLATE = {hull: 1, hhull: 1, phull: 1, stealth: 1};   // shapes made of ship plate behave like the plates themselves
function wallOf(B) {
  const bt = B.bt;
  if (bt.wt || bt.hull || bt.keel || bt.ram || bt.unsink && !bt.life || B.t === 'helm' || B.t === 'cockpit' || bt.neon) return 2;
  if (bt.form) return FORMS.D[bt.form].vol >= .4 ? 2 : 0;
  if (bt.truss || bt.aero || bt.small || bt.orient || bt.sail || bt.thin || bt.seat || bt.wheel || bt.chute || bt.balloon) return 0;
  if (!bt.naval && bt.cat === 0) return 2;
  return bt.mount && !bt.turret ? 0 : 1;
}
const NB6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];   // same order as the bits of B.exp
const K = (i, j, k) => ((i + 2048) * 4096 + j + 2048) * 4096 + k + 2048;
const isSub = (sim, S) => S.blocks.some(b => sim.blocks[b].bt.bal);
const heavy = B => !B.tank && !B.eng;   // tanks and engines reset their own weight as they burn fuel, so water can't be hung on them
const V = [0, 0, 0];

// a point given in cells from a block's centre, in the world
function at(sim, b, d, out) {
  sim.basis(b); const c = sim.bc, o = b * 3; sim.localDir(b, d[0], d[1], d[2], out);
  out[0] += c[o]; out[1] += c[o + 1]; out[2] += c[o + 2]; return out;
}

// ---------- finding the compartments ----------
function analyse(sim, S, old) {
  const blocks = sim.blocks, fl = S.fl = {comps: [], holes: [], leaks: [], own: false, n0: 0, alive: 0, F: 0, reserve: 1, t: 0, tick: 0, wetT: 0, underT: 0, rollT: 0, sub: isSub(sim, S), cells: new Map(), at: new Map(), bulk0: 0};
  const list = S.blocks.filter(b => !blocks[b].dead);
  fl.n0 = fl.alive = list.length; fl.hull = list.some(b => blocks[b].bt.hull || blocks[b].bt.wt || PLATE[blocks[b].mat]);
  if (!list.length) return fl;
  // a remote player's blocks come without build positions: work them out from where they are
  if (S.ghost) {
    const r = list[0]; sim.basis(r); const X = sim.bax, c = sim.bc, o = r * 9;
    for (const b of list) { sim.basis(b); const x = c[b * 3] - c[r * 3], y = c[b * 3 + 1] - c[r * 3 + 1], z = c[b * 3 + 2] - c[r * 3 + 2], B = blocks[b]; B.gi = Math.round(x * X[o] + y * X[o + 1] + z * X[o + 2]); B.gj = Math.round(x * X[o + 3] + y * X[o + 4] + z * X[o + 5]); B.gk = Math.round(x * X[o + 6] + y * X[o + 7] + z * X[o + 8]); }
  }
  let i0 = 1e9, i1 = -1e9, j0 = 1e9, j1 = -1e9, k0 = 1e9, k1 = -1e9;
  for (const b of list) { const B = blocks[b]; i0 = Math.min(i0, B.gi); i1 = Math.max(i1, B.gi); j0 = Math.min(j0, B.gj); j1 = Math.max(j1, B.gj); k0 = Math.min(k0, B.gk); k1 = Math.max(k1, B.gk); fl.at.set(K(B.gi, B.gj, B.gk), b); }
  fl.box = [i0, i1, j0, j1, k0, k1];
  i0--; j0--; k0--; i1++; j1++; k1++;
  const nx = i1 - i0 + 1, ny = j1 - j0 + 1, nz = k1 - k0 + 1; if (nx * ny * nz > 4e5) return fl;
  // the sea rises one layer at a time from outside: a cell it can't get into until it stands higher than the cell's own
  // floor holds air. (A closed space is never reached; an open boat is reached once the water is over the side.)
  const N = nx * ny * nz, sx = ny * nz, sy = nz, wall = new Uint8Array(N), spill = new Int16Array(N).fill(-1), id = (i, j, k) => (i - i0) * sx + (j - j0) * sy + k - k0;
  for (const b of list) { const B = blocks[b]; wall[id(B.gi, B.gj, B.gk)] = wallOf(B); }
  const wait = Array.from({length: ny}, () => []);
  for (let j = 0; j < ny; j++) {
    const st = wait[j]; st.push(j * sy);
    while (st.length) {
      const c = st.pop(); if (spill[c] >= 0 || wall[c]) continue; spill[c] = j;
      const z = c % nz, y = (c / nz | 0) % ny, x = c / sx | 0;
      if (x > 0) st.push(c - sx); if (x < nx - 1) st.push(c + sx); if (z > 0) st.push(c - 1); if (z < nz - 1) st.push(c + 1); if (y > 0) st.push(c - sy);
      if (y < ny - 1) (y + 1 > j ? wait[y + 1] : st).push(c + sy);
    }
  }
  const held = c => !wall[c] && (spill[c] < 0 || spill[c] > (c / nz | 0) % ny), tag = new Int16Array(N).fill(-1), step = [sx, -sx, sy, -sy, 1, -1];
  for (let c0 = 0; c0 < N && fl.comps.length < 60; c0++) {
    if (tag[c0] >= 0 || !held(c0)) continue;
    const n = fl.comps.length, C = {id: n, cells: [], w: 0, cap: 0, level: -1e9, fill: 0, open: false, tops: [], walls: new Set(), ev: 0}, st = [c0]; tag[c0] = n;
    while (st.length) {   // through empty cells and past machinery, not through walls
      const c = st.pop(), i = (c / sx | 0) + i0, j = (c / nz | 0) % ny + j0, k = c % nz + k0;
      if (!wall[c]) { C.cells.push([i, j, k]); fl.cells.set(K(i, j, k), n); }
      for (const s of step) { const q = c + s; if (q < 0 || q >= N || tag[q] >= 0) continue; if (wall[q] === 1 || held(q)) { tag[q] = n; st.push(q); } }
    }
    fl.comps.push(C);
  }
  // each cell hangs on the first block met in each of the four level directions, nearer ones taking more: the middle of its
  // buoyancy (and of the water in it) stays over the cell itself
  for (const C of fl.comps) {
    C.cap = C.cells.length * AIR; C.rays = [];
    let x0 = 1e9, x1 = -1e9; for (const [i] of C.cells) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); } C.x = (x0 + x1) / 2;
    for (const [i, j, k] of C.cells) {
      const hit = [0, 1, 4, 5].map(f => { const d = NB6[f]; for (let s = 1; s < 64; s++) { const b = fl.at.get(K(i + d[0] * s, j, k + d[2] * s)); if (b !== undefined && (wallOf(blocks[b]) || heavy(blocks[b])) && heavy(blocks[b])) return {b, s, d: [-d[0] * s, 0, -d[2] * s]}; if (i + d[0] * s < i0 || i + d[0] * s > i1 || k + d[2] * s < k0 || k + d[2] * s > k1) break; } return null; });
      const R = [], sp = [0, 1].map(p => hit[p * 2] && hit[p * 2 + 1] ? 1 / (hit[p * 2].s + hit[p * 2 + 1].s) : 0), T = sp[0] + sp[1];
      for (let p = 0; p < 2; p++) if (sp[p]) for (let q = 0; q < 2; q++) { const h = hit[p * 2 + q], o = hit[p * 2 + 1 - q]; R.push({b: h.b, d: h.d, w: sp[p] / T * o.s / (h.s + o.s)}); }
      if (!T) for (const h of hit) if (h) R.push({b: h.b, d: h.d, w: 1});
      C.rays.push(R);
      for (const f of NB6) { const b = fl.at.get(K(i + f[0], j + f[1], k + f[2])); if (b !== undefined && wallOf(blocks[b])) C.walls.add(b); }
      // the way in from above: the blocks round the opening are its gunwale
      const up = K(i, j + 1, k);
      if (!fl.at.has(up) || !wallOf(blocks[fl.at.get(up)])) if (fl.cells.get(up) === undefined) {
        C.open = true; (C.lid || (C.lid = [])).push(C.rays.length - 1);
        for (const f of [0, 1, 4, 5]) {
          const d = NB6[f], b = fl.at.get(K(i + d[0], j, k + d[2])); if (b === undefined) continue;
          const over = fl.at.get(K(i + d[0], j + 1, k + d[2])); if (over !== undefined && wallOf(blocks[over])) continue;
          const o = fl.cells.get(K(i + 2 * d[0], j, k + 2 * d[2])); if (o === C.id) continue;
          if (!C.tops.some(t => t.b === b)) C.tops.push({b, to: o === undefined ? -1 : o});
        }
      }
    }
  }
  // which compartment each block's own hollow floods with: the ones it touches, or for corner plates the nearest within two cells
  for (const b of list) {
    const B = blocks[b]; B._cs = null; B.dry = 0; if (B.bt.unsink) continue;
    const cs = []; NB6.forEach((d, f) => { const c = fl.cells.get(K(B.gi + d[0], B.gj + d[1], B.gk + d[2])); if (c !== undefined) { B.dry |= 1 << f; if (!cs.includes(c)) cs.push(c); } });
    if (!cs.length && wallOf(B) === 2) { let bd = 9; for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) { const q = x * x + y * y + z * z; if (q < bd && q <= 6) { const c = fl.cells.get(K(B.gi + x, B.gj + y, B.gk + z)); if (c !== undefined) { bd = q; cs[0] = c; } } } }
    if (cs.length) B._cs = cs;
  }
  // a piece that broke off keeps the water that was in it
  design(sim, S, fl, old);
  if (old) for (const C of fl.comps) { let w = 0; for (const [i, j, k] of C.cells) { const c = old.cells.get(K(i, j, k)); w += c === undefined ? 0 : old.comps[c].fill; } C.w = w / C.cells.length * C.cap; }
  refresh(sim, S, fl);
  return fl;
}

// A box of 1 m plates full of air would skim about on top of the sea drawing a hand's breadth, with every hold above the
// waterline. Real ships are laden, so a ship here displaces only a share (fl.s) of its volume: picked once so that a closed hull
// sits with its waterline just under halfway up the hold and an open boat a bit lower, or higher in the water if that's what it takes to stay
// upright and level. That makes a hole matter: about half the inside flooded is all the reserve there is.
// Submarines are left alone (their tanks trim them), and so are builds with no ship's parts in them.
function design(sim, S, fl, old) {
  const blocks = sim.blocks; fl.s = old ? old.s : 1; if (old || fl.sub || !fl.hull || S.ghost) return;
  let M = 0, xg = 0, yg = 0, zg = 0, jb = 1e9, top = -1e9, open = false; const E = [];
  for (const b of S.blocks) { const B = blocks[b]; if (B.dead) continue; let m = 0; for (let q = 0; q < 8; q++) m += sim.nm[B.n[q]]; M += m; xg += m * B.gi; yg += m * (B.gj + .5); zg += m * B.gk; const v = B.vol0 || 0; if (v > 0) E.push([B.gi, B.gj, B.gk, v, B.bt.unsink ? 1 : 0]); if ((B.bt.hull || B.bt.wt) && v > .1) jb = Math.min(jb, B.gj); }
  if (jb > 1e8) return; xg /= M; yg /= M; zg /= M;
  for (const C of fl.comps) { if (C.open) open = true; for (const [i, j, k] of C.cells) { E.push([i, j, k, AIR, 0]); if (j > top) top = j; } }
  for (let T = top > jb ? Math.min(2.6, 1 + (open ? .3 : .45) * (top - jb)) : .5, s = 1; T > .2; T -= .1) {
    const yw = jb + T; let a = 0, u = 0; for (const e of E) { const f = clamp(yw - e[1], 0, 1) * e[3]; if (e[4]) u += f; else a += f; }
    s = (M / sim.rhoW - u) / Math.max(.01, a); if (s >= 1) return; if (s <= .08) { s = .08; }
    let W = 0, x = 0, y = 0, z = 0, Ix = 0, Iz = 0, w = 0, wx = 0, wz = 0;
    for (const e of E) { const h = clamp(yw - e[1], 0, 1), v = e[3] * (e[4] ? 1 : s), f = h * v; W += f; x += f * e[0]; y += f * (e[1] + h / 2); z += f * e[2]; if (h > 0 && h < 1) { w += v; wx += v * e[0]; wz += v * e[2]; Ix += v * (e[0] * e[0] + .083); Iz += v * (e[2] * e[2] + .083); } }
    if (!(W > 0)) continue; x /= W; y /= W; z /= W; if (w > 0) { Ix -= wx * wx / w; Iz -= wz * wz / w; }
    const gm = y + Iz / W - yg, gl = y + Ix / W - yg; fl.s = s; fl.gm = gm; fl.T = T;
    if (gm > .8 && Math.abs(z - zg) < gm * .06 && gl > 1 && Math.abs(x - xg) < gl * .06) break;
  }
  for (const b of S.blocks) { const B = blocks[b]; if (!B.bt.unsink && B.vol0) { B.vol0 *= fl.s; B._ff = NaN; } }
}

// after damage: which blocks still carry each cell, and where the holes are now
function refresh(sim, S, fl) {
  const blocks = sim.blocks, ok = b => { const B = blocks[b]; return !B.dead && B.sid === S.id; };
  for (const b of S.blocks) blocks[b]._air = 0;
  fl.holes = [];
  for (const C of fl.comps) {
    let live = 0; for (const b of C.walls) if (ok(b)) live++;
    C.gone = live < C.walls.size * .3; if (C.gone) { C.w = 0; C.fill = 1; continue; }
    const n = C.cells.length; C.ab = new Int32Array(n).fill(-1); C.rs = new Int32Array(n + 1); C.rb = []; C.rw = []; C.cy = new Float64Array(n); C.ad = new Float64Array(n * 3);
    let any = -1; for (const b of C.walls) if (ok(b) && heavy(blocks[b])) { any = b; break; } if (any < 0) { C.gone = true; C.w = 0; C.fill = 1; continue; }
    for (let q = 0; q < n; q++) {
      let R = C.rays[q].filter(r => ok(r.b)), T = 0; for (const r of R) T += r.w;
      if (!R.length) { const A = blocks[any], c = C.cells[q]; R = [{b: any, d: [c[0] - A.gi, c[1] - A.gj, c[2] - A.gk], w: 1}]; T = 1; }
      C.ab[q] = R[0].b; C.ad.set(R[0].d, q * 3); C.rs[q] = C.rb.length;
      for (const r of R) { C.rb.push(r.b); C.rw.push(r.w / T); if (!fl.sub) blocks[r.b]._air += AIR * fl.s * r.w / T; }
      C.rs[q + 1] = C.rb.length;
    }
  }
  const at0 = c => { let best = -1, bd = 1e9; for (const b of S.blocks) { if (!ok(b)) continue; const B = blocks[b], q = (B.gi - c[0]) ** 2 + (B.gj - c[1]) ** 2 + (B.gk - c[2]) ** 2; if (q < bd) { bd = q; best = b; } } const B = blocks[best]; return best < 0 ? null : {b: best, d: [c[0] - B.gi, c[1] - B.gj, c[2] - B.gk]}; };
  for (const C of fl.comps) {
    if (C.gone) continue;
    for (const w of C.walls) {
      if (ok(w) && !blocks[w].hopen) continue;   // an open hatch is a hole
      // follow the gap through any other missing blocks to whatever is on the far side
      const W = blocks[w], seen = new Set([w]), st = [w], to = new Set();
      while (st.length) {
        const B = blocks[st.pop()];
        for (const d of NB6) {
          const k = K(B.gi + d[0], B.gj + d[1], B.gk + d[2]), c = fl.cells.get(k), b = fl.at.get(k);
          if (c !== undefined) { if (c !== C.id) to.add(fl.comps[c].gone ? -1 : c); } else if (b === undefined || !wallOf(blocks[b])) to.add(-1);
          else if ((!ok(b) || blocks[b].hopen) && !seen.has(b)) { seen.add(b); st.push(b); }
        }
      }
      if (!to.size) continue;
      const p = at0([W.gi, W.gj, W.gk]); if (!p) continue;
      for (const t of to) if (t < 0 || t > C.id || !fl.comps[t].walls.has(w)) fl.holes.push({c: C.id, to: t, b: p.b, d: p.d, A: 1, src: w});
    }
  }
}

// ---------- water moving, once a frame ----------
// surface height of the water in a compartment: fill the cells from the lowest up (whatever way up the hull is now)
function findLevel(sim, C) {
  const n = C.cells.length, y = C.cy, X = sim.bax, c = sim.bc; let lo = 1e9, hi = -1e9;
  for (let q = 0; q < n; q++) { const b = C.ab[q], o = b * 9, d = q * 3; sim.basis(b); const v = c[b * 3 + 1] + C.ad[d] * X[o + 1] + C.ad[d + 1] * X[o + 4] + C.ad[d + 2] * X[o + 7]; y[q] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
  lo -= .5; hi += .5; C.lo = lo; C.hi = hi;
  if (C.w <= .001) { C.level = lo; return; }
  if (C.w >= C.cap * .995) { C.level = hi; return; }
  let a = lo, z = hi; const want = C.w / AIR;
  for (let it = 0; it < 14; it++) { const m = (a + z) / 2; let v = 0; for (let q = 0; q < n; q++) { const f = m - y[q] + .5; v += f <= 0 ? 0 : f >= 1 ? 1 : f; } if (v < want) a = m; else z = m; }
  C.level = (a + z) / 2;
}
// extra mass on a block's points (its share of the water it is holding up)
function setLoad(sim, B, kg) {
  const d = kg - (B._lw || 0); if (d < .5 && d > -.5 && (kg || !B._lw)) return; B._lw = kg;
  const nm = sim.nm, nim = sim.nim; for (let q = 0; q < 8; q++) { const i = B.n[q]; nm[i] += d / 8; nim[i] = 1 / nm[i]; }
}
function bubbles(sim, x, y, z, n) {
  const top = sim.seaAt(x, z), deep = top - y > 1.2;
  for (let q = 0; q < n; q++) if (deep) sim.puff(x + (Math.random() - .5) * 1.6, top + .05, z + (Math.random() - .5) * 1.6, 'splash', (Math.random() - .5) * .8, .6 + Math.random() * 1.1, (Math.random() - .5) * .8, .3 + Math.random() * .35, .7);
  else sim.puff(x, y + .2, z, 'splash', (Math.random() - .5) * 1.5, .8 + Math.random(), (Math.random() - .5) * 1.5, .3, .5);
}
const flow = (hi, ho) => { const d = ho - hi; return (d < 0 ? -1 : 1) * HOLE * .6 * Math.sqrt(19.62 * Math.abs(d)); };

function flood(sim, S, fl, dt) {
  const blocks = sim.blocks, sea = (x, z) => Sea.h(sim, x, z), CS = fl.comps, p = V; let W = 0, cap = 0;
  const wetNow = CS.some(C => !C.gone && (C.w > 0 || C.open)) || fl.holes.length || fl.leaks.length || fl.doomed;
  if (wetNow) {
    for (const C of CS) if (!C.gone) { findLevel(sim, C); C.dw = 0; }
    const head = (C, y) => C.w <= .001 ? 0 : Math.max(0, C.level - y);
    // water in through an opening of area A at p, from the sea or from another compartment
    const pass = (C, to, A) => {
      const D = to >= 0 ? CS[to] : null, h = D ? D.level - p[1] : sea(p[0], p[2]) - p[1];
      const part = Math.min(1, Math.max(h, head(C, p[1])) + .5); if (part <= 0) return;
      const hi = head(C, p[1]), ho = Math.max(0, D ? head(D, p[1]) : h);
      let q = flow(hi, ho + (h > -.5 && h <= 0 && !hi ? .1 : 0)) * A * part * dt;
      if (q > 0) q = Math.min(q, C.cap - C.w - C.dw, D ? D.w * .3 : 1e9, C.w >= C.cap * .995 ? 0 : 1e9); else q = Math.max(q, -C.w * .3, D ? -(D.cap - D.w) * .3 : -1e9);
      C.dw += q; if (D) D.dw -= q;
      else if (q > .0004) { if (Math.random() < 8 * dt + q * 20) bubbles(sim, p[0], p[1], p[2], 1); if (sim.time > C.ev) { C.ev = sim.time + 2.5; Naval.emit(sim, 'floodin', p, {sid: S.id, q: Math.min(1, q / dt)}); } }
    };
    for (const H of fl.holes) { if (blocks[H.b].dead || CS[H.c].gone) continue; at(sim, H.b, H.d, p); pass(CS[H.c], H.to, H.A); }
    for (const L of fl.leaks) { if (blocks[L.b].dead || CS[L.c].gone) continue; at(sim, L.b, L.d, p); pass(CS[L.c], -1, L.A); }
    // over the side of an open boat (or out of it, when she heels far enough)
    for (const C of CS) if (C.open && !C.gone) for (const T of C.tops) {
      const B = blocks[T.b]; if (B.dead || B.sid !== S.id) continue;
      let x = 0, y = 0, z = 0; for (const q of [2, 3, 6, 7]) { const i = B.n[q]; x += sim.px[i] / 4; y += sim.py[i] / 4; z += sim.pz[i] / 4; }
      const D = T.to >= 0 ? CS[T.to] : null, ho = Math.min(1.5, (D ? D.w > .001 ? D.level : -1e9 : sea(x, z)) - y), hi = C.w > .001 ? Math.min(1.5, C.level - y) : -1;
      let q = 0; if (ho > 0 && ho > hi) q = .9 * Math.pow(ho - Math.max(0, hi), 1.5) * dt; else if (hi > 0 && hi > ho) q = -.9 * Math.pow(hi - Math.max(0, ho), 1.5) * dt;
      if (!q) continue; q = q > 0 ? Math.min(q, (C.cap - C.w - C.dw) * .3) : Math.max(q, -C.w * .3); if (D && q > 0) q = Math.min(q, D.w * .3);
      C.dw += q; if (D) D.dw -= q; else if (q > .002) { if (Math.random() < .3) bubbles(sim, x, y, z, 1); if (sim.time > C.ev) { C.ev = sim.time + 2.5; Naval.emit(sim, 'floodin', [x, y, z], {sid: S.id, q: Math.min(1, q / dt)}); } }
    }
    if (fl.doomed) for (const C of CS) if (!C.gone && C.lo < sea(p[0], p[2])) C.dw += Math.min(C.cap - C.w, C.cap * .045 * dt);
    for (const C of CS) if (!C.gone) C.w = clamp(C.w + C.dw, 0, C.cap);
    // pumps: the fullest first
    const pumps = Naval.parts(sim, 'pump', S.id); let cl = pumps.length * PUMP * dt;
    if (cl && !S.sunk) for (const C of CS.filter(C => !C.gone && C.w > 0).sort((a, b) => b.w / b.cap - a.w / a.cap)) { const q = Math.min(C.w, cl); C.w -= q; cl -= q; fl.pumpT = sim.time; if (cl <= 0) break; }
    if (cl > 0 && fl.own && pumps.length) for (const b of S.blocks) { const B = blocks[b]; if (cl <= 0) break; if (B.dead || !(B.fl0 > 0) || !B.vol0) continue; const v = B.vol0 / fl.s, q = Math.min(cl, B.fl0 * v); B.fl0 -= q / v; cl -= q; fl.pumpT = sim.time; }
    fl.pumping = sim.time - (fl.pumpT === undefined ? -9 : fl.pumpT) < .3;
    if (fl.pumping && Math.random() < .5) { const b = pumps[Math.random() * pumps.length | 0]; if (b !== undefined) { const o = Naval.pos(sim, b), z = sim.localDir(b, 0, 0, 1, [0, 0, 0]), s = b % 2 ? 1 : -1, r = (fl.box ? (fl.box[5] - fl.box[4]) / 2 : 1) + .8; if (o[1] > sea(o[0], o[2]) - 2) sim.puff(o[0] + z[0] * s * r, Math.max(o[1] + .6, sea(o[0], o[2]) + .5), o[2] + z[2] * s * r, 'splash', z[0] * s * 3 + sim.vel[0] * .5, 1.2, z[2] * s * 3 + sim.vel[2] * .5, .35, .8); } }
  }
  // put the water where it lies
  for (const b of S.blocks) blocks[b]._nl = 0;
  for (const C of CS) {
    if (C.gone) continue; C.fill = C.cap ? C.w / C.cap : 0; W += C.w; cap += C.cap;
    if (C.w <= .001) continue;
    const n = C.cells.length, k0 = C.w >= C.cap * .995; for (let q = 0; q < n; q++) { let f = k0 ? 1 : C.level - C.cy[q] + .5; if (f <= 0) continue; if (f > 1) f = 1; f *= AIR * fl.s * sim.rhoW; for (let r = C.rs[q]; r < C.rs[q + 1]; r++) blocks[C.rb[r]]._nl += f * C.rw[r]; }
  }
  fl.F = cap ? W / cap : 0; fl.W = W; fl.cap = cap;
  for (const b of S.blocks) {
    const B = blocks[b]; if (B.dead) continue; if (B._lw || B._nl) setLoad(sim, B, B._nl);
    // the hull's own hollow plates fill along with the space they enclose
    let c = 0; if (B._cs) { for (const q of B._cs) { const C = CS[q], g = C.gone ? 1 : C.fill; if (g > 0) { sim.basis(b); c += (C.gone ? 1 : Math.max(clamp(C.level - sim.bc[b * 3 + 1] + .5, 0, 1), (g - .9) * 10)) / B._cs.length; } } }
    if (c || B.fl0 || B.flood) { const f = 1 - (1 - (B.fl0 || 0)) * (1 - Math.min(1, c)); B.flood = f < .001 ? 0 : f; }
  }
}

// four times a second: damage that lets water in, and whether she can still float
function tick(sim, S, fl, dt) {
  const blocks = sim.blocks; fl.leaks = []; fl.own = false; let M = 0, buoy = 0, nU = 0, n = 0, own = 0, vol = 0, load = 0;
  for (const b of S.blocks) {
    const B = blocks[b]; if (B.dead) continue; n++;
    sim.basis(b); const o = b * 3, d = sim.depthAt(sim.bc[o], sim.bc[o + 1], sim.bc[o + 2]), wet = clamp(d + .5, 0, 1); if (d > 0) nU++;
    for (let q = 0; q < 8; q++) M += sim.nm[B.n[q]]; load += B._lw || 0;
    const v0 = B.vol0 || 0; vol += v0; buoy += v0 * (1 - (B._ff || 0)); own += v0 * (B.fl0 || 0);
    if (B.bt.unsink) continue;
    const hole = B.holed || 0, dm = Math.max(0, B.broken - 2) / (B.limit || 9);
    if (wet > 0 && v0 > .1 * fl.s && (dm > 0 || hole > 0 || fl.doomed && fl.comps.length)) B.fl0 = Math.min(1, (B.fl0 || 0) + dt * wet * (dm * .09 + hole * .12 + (fl.doomed ? .05 : 0)));
    if (B.fl0 > 0) fl.own = true;
    if ((dm > 0 || hole > 0) && B._cs && wallOf(B) === 2) for (const f in NB6) { const c = NB6[f], k = K(B.gi + c[0], B.gj + c[1], B.gk + c[2]); if (fl.at.has(k) || fl.cells.has(k)) continue; fl.leaks.push({b, c: B._cs[0], d: [0, 0, 0], A: Math.min(1, dm * .3 + hole)}); break; }
  }
  const rho = sim.rhoW, air = fl.sub ? 0 : fl.comps.reduce((a, C) => a + (C.gone ? 0 : C.cap), 0); M -= load;
  fl.M = M; fl.reserve = ((buoy + (air - (fl.W || 0)) * fl.s) * rho - M) / Math.max(1, M); fl.under = n ? nU / n : 0; fl.alive = n;
  const F = Math.max(fl.F, fl.comps.length ? 0 : vol ? own / vol : 0); fl.Fall = F;
  sim.basis(S.blocks.find(b => !blocks[b].dead)); const up = sim.bax[S.blocks.find(b => !blocks[b].dead) * 9 + 4];
  if (fl.under > 0 && fl.reserve > 0 && fl.under < .9) fl.wetT += dt;
  if (fl.wetT > 1.5) fl.floated = true;
  fl.rollT = up < -.2 && fl.under > .1 && !fl.sub && fl.comps.length ? fl.rollT + dt : 0;
  const bad = fl.reserve < 0 && (F > .08 || fl.alive < fl.n0 * .8) || fl.comps.length && fl.F > DOOM && !fl.sub || fl.sub && fl.F > .35 && fl.reserve < 0 || fl.rollT > 8;
  fl.badT = bad && fl.under > 0 && fl.floated ? (fl.badT || 0) + dt : 0;
  if (fl.badT > 1.5 && !fl.doomed) {
    fl.doomed = true; S.sinking = true; fl.doomT = sim.time;
    if (!S.frag) Naval.emit(sim, 'sinking', Naval.body(sim, S.id).c, {sid: S.id, mine: S.id === sim.player});
    plan(sim, S, fl);
  }
  fl.underT = fl.under > .85 && (fl.doomed || fl.reserve < 0 && fl.floated && !fl.sub) ? fl.underT + dt : 0;
  if (fl.underT > 2 && !S.sunk) {
    S.sunk = S.sinking = true; const c = Naval.body(sim, S.id);
    if (!S.frag) Naval.emit(sim, 'sunk', c ? c.c : [0, 0, 0], {sid: S.id, mine: S.id === sim.player});
    if (S.id === sim.player && sim === (Naval.app && Naval.app.sim)) Fight.wrecked('sunk');
  }
}

// ---------- breaking up ----------
// a long ship with one end full and the other still floating bends until she parts at a bulkhead between the two
function plan(sim, S, fl) {
  const CS = fl.comps.filter(C => !C.gone).sort((a, b) => a.x - b.x), len = fl.box ? fl.box[1] - fl.box[0] + 1 : 0; let best = .45;
  if (len < 9 || fl.alive < 40 || Math.random() < .35 || S.blocks.some(b => sim.blocks[b].wg)) return;
  for (let q = 1; q < CS.length; q++) { const d = Math.abs(CS[q].fill - CS[q - 1].fill); if (d > best && CS[q].x > CS[q - 1].x) { best = d; fl.crack = Math.round((CS[q].x + CS[q - 1].x) / 2); } }
}
function crack(sim, S, fl, dt) {
  if (fl.crack === undefined || sim.time - fl.doomT < 3) return;
  const b0 = S.blocks.find(b => !sim.blocks[b].dead); if (b0 === undefined) return; sim.basis(b0);
  if (Math.abs(sim.bax[b0 * 9 + 1]) < .2) return;   // not bent far enough yet (about 12 degrees by the head or stern)
  let n = 0;
  for (const b of S.blocks) {
    const B = sim.blocks[b]; if (B.dead || B.gi !== fl.crack) continue;
    for (const l of B.welds) { if (sim.lf[l] & LF_BROKEN) continue; const o = sim.nb[sim.la[l]] === b ? sim.nb[sim.lb[l]] : sim.nb[sim.la[l]]; if (sim.blocks[o].gi !== fl.crack + 1) continue; n++; if (Math.random() < dt * 1.6) sim.breakLink(l, true); }
  }
  if (!n) { fl.crack = undefined; const c = Naval.body(sim, S.id); if (c) bubbles(sim, c.c[0], c.c[1], c.c[2], 12); sim.shake = Math.max(sim.shake, .3); }
}

// ---------- every frame ----------
function vessel(sim, S) { return S && !S.ghost && S.blocks.length && (S.player || S.foe || S.frag); }
Naval.on('frame', (sim, dt) => {
  if (!(sim.water > -1e8) || !(sim.g > 0) || !(dt > 0)) return;
  const st = Naval.st(sim); st.fl = [];
  for (const S of sim.structs) {
    if (S && S.splitT !== undefined && S.frag === undefined && !S.player && !S.ghost) { const P = sim.structs[S.fam]; S.frag = !!(P && P.fl) && S.blocks.length >= 5; if (S.frag) S.par = P.fl; }
    if (!vessel(sim, S) || !sim.awakeS[S.id]) continue;
    let fl = S.fl;
    if (!fl) { const o = Naval.body(sim, S.id); if (!o || o.lo > sim.seaAt(o.c[0], o.c[2]) + 2) continue; fl = analyse(sim, S, S.par); S.par = null; if (S.frag) fl.floated = true; }
    let n = 0; for (const b of S.blocks) if (!sim.blocks[b].dead) n++;
    if (!n) continue;
    if (n !== fl.alive && sim.time >= (fl.rt || 0)) { fl.alive = n; fl.rt = sim.time + .1; refresh(sim, S, fl); }
    flood(sim, S, fl, dt); st.fl.push(S);
    if ((fl.tick += dt) > .25) { tick(sim, S, fl, fl.tick); fl.tick = 0; }
    if (fl.doomed) crack(sim, S, fl, dt);
    if (S.sinking && !fl.quiet && Math.random() < dt * 14) {   // air boiling out of her
      const b = S.blocks[Math.random() * S.blocks.length | 0], o = b * 3; if (!sim.blocks[b].dead) { sim.basis(b); if (sim.depthAt(sim.bc[o], sim.bc[o + 1], sim.bc[o + 2]) > .5) bubbles(sim, sim.bc[o], sim.bc[o + 1], sim.bc[o + 2], 2); }
      if (S.sunk && sim.time - fl.doomT > 60) fl.quiet = true;
    }
  }
});
// after the core has set each block's own buoyancy, add the air its compartment holds
const coreFrame = Naval.frame;
Naval.frame = function (sim, dt) {
  coreFrame.call(this, sim, dt);
  const L = this.st(sim).fl; if (!L) return;
  for (const S of L) for (const b of S.blocks) {
    const B = sim.blocks[b]; if (B.dead || !(B._air > 0 || B._aw)) continue;
    const v = ((B.vol0 || 0) * (1 - (B._ff || 0)) + B._air) / 8; if (sim.nvol[B.n[0]] !== v) for (let q = 0; q < 8; q++) sim.nvol[B.n[q]] = v; B._aw = B._air > 0;
  }
};

// Opens a hole or pours in water at a block; amount 0..1. Small amounts (under 0.1: a jet of water, a wave) only pour into a
// compartment that is open on top. Anything bigger also tears the block open: 1 is a hole you could walk through.
Naval.floodAt = function (sim, b, amount) {
  const B = sim.blocks[b]; if (!B || B.dead || B.ghost || !(amount > 0) || !(sim.water > -1e8) || sim.inv && sim.invN(B.n[0])) return false;
  amount = Math.min(1, amount); const S = sim.structs[B.sid], fl = S && S.fl; let C = null;
  if (fl && fl.comps.length) {
    if (B._cs) C = fl.comps[B._cs[0]];
    else { let bd = 26; for (const [k, n] of fl.cells) { const c = [Math.floor(k / 16777216) - 2048, Math.floor(k / 4096) % 4096 - 2048, k % 4096 - 2048], d = (c[0] - B.gi) ** 2 + (c[1] - B.gj) ** 2 + (c[2] - B.gk) ** 2; if (d < bd && !fl.comps[n].gone) { bd = d; C = fl.comps[n]; } } }
    if (C && C.gone) C = null;
  }
  if (amount < .1) { if (C && C.open) { C.w = Math.min(C.cap, C.w + amount); return true; } return false; }
  if (C && (C.open || B._cs)) C.w = Math.min(C.cap, C.w + amount * .4);
  if (!B.bt.unsink) { B.holed = Math.min(1, (B.holed || 0) + amount); if (B.bt.vol > .1) B.fl0 = Math.min(1, (B.fl0 || 0) + amount * .5); }
  return true;
};
// what other modules may want to know: {F: share flooded 0..1, comps, reserve: spare buoyancy as a share of weight, sinking, sunk}
Naval.hullState = (sim, sid) => { const S = sim.structs[sid], f = S && S.fl; return f ? {F: f.Fall || 0, comps: f.comps.map(C => C.fill), reserve: f.reserve, sinking: !!S.sinking, sunk: !!S.sunk} : null; };

// a hull block's flooding, for friends' screens
Naval.on('level', (s, B) => B.bt.naval && (B.bt.hull || B.t === 'bulkhead' || B.t === 'deck') && !B.bt.eng && !B.bt.bal && !B.bt.wpn ? Math.round((B.flood || 0) * 31) : undefined);
Naval.on('ghostLevel', (sim, B, b, lv) => { if (B.bt.hull || B.t === 'bulkhead' || B.t === 'deck') B.flood = clamp((lv | 0) / 31, 0, 1); });

// ---------- ramming ----------
// Each game works out damage to the vehicles it simulates, so a friend's ram (posed from the network) counts here too.
Naval.on('after', (sim, dt) => {
  const L = Naval.st(sim).parts.ram; if (!L) return;
  for (const b of L) {
    const B = sim.blocks[b]; if (B.dead) continue;
    const p = Naval.pos(sim, b), v0 = B.ramV, last = B.ramP; B.ramP = p;
    if (last && dt > 0) { const v = [(p[0] - last[0]) / dt, (p[1] - last[1]) / dt, (p[2] - last[2]) / dt]; B.ramV = v0 ? v0.map((x, q) => x * .6 + v[q] * .4) : v; }
    if (!v0 || sim.time < (B.ramT || 0)) continue;
    const d = Naval.dir(sim, b), tx = p[0] + d[0] * .9, ty = p[1] + d[1] * .9, tz = p[2] + d[2] * .9;
    if (Math.abs(v0[0] * d[0] + v0[1] * d[1] + v0[2] * d[2]) < .5 && !sim.structs.some(S => S && S.foe)) continue;
    for (const S of Naval.vessels(sim)) {
      if (S.id === B.sid || S.ghost) continue;
      const o = Naval.body(sim, S.id); if (!o || Math.hypot(o.c[0] - tx, o.c[1] - ty, o.c[2] - tz) > o.r + 1.6) continue;
      const sp = (v0[0] - o.v[0]) * d[0] + (v0[1] - o.v[1]) * d[1] + (v0[2] - o.v[2]) * d[2]; if (sp < 2.5) continue;
      let hit = -1, bd = 1.1; const near = [];
      for (const t of S.blocks) { if (sim.blocks[t].dead) continue; const q = Naval.pos(sim, t), r = Math.hypot(q[0] - tx, q[1] - ty, q[2] - tz); if (r < 1.7) near.push(t); if (r < bd) { bd = r; hit = t; } }
      if (hit < 0) continue;
      B.ramT = sim.time + .35; const by = B.sid === sim.player ? sim.me : S.id === sim.player ? sim.structs[B.sid].peer || '' : '', k = clamp((sp - 2) / 9, 0, 1.6);
      Naval.floodAt(sim, hit, Math.min(1, .15 + k)); sim.hurt(hit, 2 + k * 14, {by, k: 'ram bow'});
      for (const t of near) if (t !== hit) { sim.hurt(t, k * 5, {by, k: 'ram bow'}); if (k > .5) Naval.floodAt(sim, t, k * .3); }
      sim.spark(tx, ty, tz, 8 + k * 14 | 0); sim.shake = Math.max(sim.shake, Math.min(.6, k * .5)); Naval.emit(sim, 'ramhit', [tx, ty, tz], {sid: S.id, k}); break;
    }
  }
});

// ---------- the water step ----------
// Replaces the engine's: the same forces, but (1) each corner stands for its own eighth of the block, so a block (and a flat
// deck of them) sinks in evenly instead of in half-metre steps with no stiffness between, which is what made rafts loll and
// twitch in waves; (2) long hulls slip along their length; (3) keels grip sideways; (4) drag is worked out every fourth step.
Naval.on('block', (sim, B) => {
  const bt = B.bt; if (B.cdF || B.ghost) return;
  if (bt.ram || bt.keel) { B.cdF = [.12, .12, 1, 1, 1, 1]; B.cdR = B.cdF; } else if (bt.hull || bt.wt && bt.cat === 7 || PLATE[B.mat]) { B.cdF = [.3, .3, 1, 1, 1, 1]; B.cdR = [.4, .4, 1, 1, 1, 1]; }
});
const NHO = new WeakMap();
Sim.prototype.hydro = function (h) {
  let X = NHO.get(this); if (!X || X.o.length < this.capN || X.f.length < this.capB * 3) NHO.set(this, X = {o: new Float32Array(this.capN).fill(.05), f: new Float64Array(this.capB * 3), t: -1});
  const ho = X.o, D = X.f, sea = this.nsea, sub = this.subN % 8, fresh = sub === 1 || this._seaN !== this.nN; this._seaN = this.nN;
  const Wl = this.water, rg = this.rhoW * this.g, rw = this.rhoW, actN = this.actN, nAct = this.nAct, blocks = this.blocks, ax = this.bax;
  const nf = this.nf, nb = this.nb, px = this.px, py = this.py, pz = this.pz, vx = this.vx, vy = this.vy, vz = this.vz;
  const fx = this.fx, fy = this.fy, fz = this.fz, nvol = this.nvol, nr = this.nr, nm = this.nm;
  if (fresh) for (const b of this.actB) {
    const B = blocks[b]; if (B.dead || B.ghost) continue; this.basis(b); const o = b * 9, a = ax[o + 1] * .25, u = ax[o + 4] * .25, e = ax[o + 7] * .25, N = B.n;
    for (let q = 0; q < 8; q++) ho[N[q]] = .25 + (q & 1 ? a : -a) + (q & 2 ? u : -u) + (q & 4 ? e : -e);
  }
  for (let a = 0; a < nAct; a++) {
    const i = actN[a], y = py[i];
    if (fresh) sea[i] = y > Wl + 6 || y < Wl - 12 ? Wl : Sea.h(this, px[i], pz[i]);
    const d = sea[i] - y; if (d < -1 || !(nf[i] & NF_ALIVE)) continue;
    const loose = nb[i] < 0 || (nf[i] & NF_SHARD), f0 = 2 * (d + (loose ? .05 : ho[i])); if (f0 <= 0) continue;
    const f = f0 > 1 ? 1 : f0;
    fy[i] += rg * nvol[i] * f - 4 * nm[i] * (f > .25 ? 1 : f * 4) * vy[i];   // buoyancy plus heave damping (wave radiation)
    if (loose) {
      const sp = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]);
      if (sp > 1e-3) { let k = .5 * rw * 2.4 * nr[i] * nr[i] * f * sp; const km = .5 * nm[i] / h; if (k > km) k = km; fx[i] -= k * vx[i]; fy[i] -= k * vy[i]; fz[i] -= k * vz[i]; }
    }
    if (d > -.15 && d < .3 && Math.random() < .03) {
      const hs = vx[i] * vx[i] + vz[i] * vz[i];
      if (vy[i] < -3 || hs > 40) this.puff(px[i], sea[i] + .05, pz[i], 'splash', (Math.random() - .5) * 2 + vx[i] * .2, 1.5 + Math.random() * 2.5 + Math.min(4, -vy[i] * .3), (Math.random() - .5) * 2 + vz[i] * .2, .45, .9);
    }
  }
  const calc = sub % 4 === 1 || X.t !== blocks.length, v = _hv, F = this._v3; X.t = blocks.length;
  for (const b of this.actB) {
    const B = blocks[b], o = b * 3; if (B.dead || !B.aero || B.ghost) continue;
    const N = B.n;
    if (calc) {
      let f = 0, M = 0; D[o] = D[o + 1] = D[o + 2] = 0;
      for (let q = 0; q < 8; q++) { const i = N[q], g = 2 * (sea[i] - py[i] + ho[i]); f += g >= 1 ? 1 : g <= 0 ? 0 : g; M += nm[i]; }
      if (f <= 0) continue; f /= 8;
      this.basis(b); this.blockVel(b, v);
      if (B.cw) this.cwingForce(b, B, -v[0], -v[1], -v[2], rw * .2 * f, F, true);
      else if (B.aero >= 2) this.wingForce(b, B, -v[0], -v[1], -v[2], rw * .2 * f, F);
      else {
        const e = B.exp; if (B.dry) B.exp = e & ~B.dry;   // no drag on the faces inside the hull
        this.bluffForce(b, B, v[0], v[1], v[2], .5 * rw * .45 / 1.05 * f, F); B.exp = e;
      }
      const sp = Math.hypot(v[0], v[1], v[2]);
      if (B.bt.keel) {   // a fin: sideways slip makes lift that grows with speed through the water
        const q = b * 9 + 6, s = v[0] * ax[q] + v[1] * ax[q + 1] + v[2] * ax[q + 2], k = -f * rw * (1.6 * sp + .6) * s; F[0] += k * ax[q]; F[1] += k * ax[q + 1]; F[2] += k * ax[q + 2];
      }
      // never let the water take more than a tenth of the block's momentum in one step (the force is held for four)
      const Fm = Math.hypot(F[0], F[1], F[2]), lim = .1 * M * sp / h, k = Fm > lim && Fm > 0 ? lim / Fm / 8 : 1 / 8;
      D[o] = F[0] * k; D[o + 1] = F[1] * k; D[o + 2] = F[2] * k;
    }
    const x = D[o], y = D[o + 1], z = D[o + 2]; if (x === 0 && y === 0 && z === 0) continue;
    for (let q = 0; q < 8; q++) { const i = N[q]; fx[i] += x; fy[i] += y; fz[i] += z; }
  }
};
const _hv = [0, 0, 0];

// ---------- the inside of open boats ----------
// The sea is drawn as one sheet, so without help it would show inside every open hull. An invisible lid across each opening,
// drawn just before the sea, hides it there; water that has really come in is drawn at its own level.
Naval.on('view', (view, sim) => {
  let L = view._lid;
  if (!L) {
    const geo = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(900 * 18), 3).setUsage(THREE.DynamicDrawUsage)); return g; };
    const lid = new THREE.Mesh(geo(), new THREE.MeshBasicMaterial({colorWrite: false, transparent: true, side: THREE.DoubleSide}));
    const wat = new THREE.Mesh(geo(), new THREE.MeshBasicMaterial({color: 0x1c4f66, transparent: true, opacity: .72, side: THREE.DoubleSide, depthWrite: false}));
    lid.renderOrder = 1; wat.renderOrder = .5; lid.frustumCulled = wat.frustumCulled = false; view.scene.add(wat); view.scene.add(lid); L = view._lid = {lid, wat};
  }
  const a = L.lid.geometry.attributes.position, w = L.wat.geometry.attributes.position; let n = 0, m = 0;
  const quad = (A, o, b, d, y, lev) => {
    sim.basis(b); const X = sim.bax, c = sim.bc, q = b * 9, P = A.array;
    [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, -.5], [.5, .5], [-.5, .5]].forEach(([s, t], e) => {
      const i = d[0] + s, k = d[2] + t; let j = d[1] + y, py = c[b * 3 + 1] + i * X[q + 1] + j * X[q + 4] + k * X[q + 7];
      if (lev !== undefined && X[q + 4] > .3) { j += clamp((lev - py) / X[q + 4], -.5, .5); py = c[b * 3 + 1] + i * X[q + 1] + j * X[q + 4] + k * X[q + 7]; }
      P[o + e * 3] = c[b * 3] + i * X[q] + j * X[q + 3] + k * X[q + 6]; P[o + e * 3 + 1] = py; P[o + e * 3 + 2] = c[b * 3 + 2] + i * X[q + 2] + j * X[q + 5] + k * X[q + 8];
    });
  };
  if (sim.water > -1e8) for (const S of sim.structs) {
    if (!S || !S.blocks.length) continue;
    if (S.ghost && !S.fl && S.blocks.every(b => sim.blocks[b].n)) analyse(sim, S);
    const fl = S.fl; if (!fl || S.sunk) continue;
    for (const C of fl.comps) {
      if (!C.open || C.gone || !C.ab || C.fill > .97) continue;
      for (const q of C.lid) { if (n >= 900) break; quad(a, n++ * 18, C.ab[q], C.ad.subarray(q * 3, q * 3 + 3), .5); }
      if (C.w > .02) for (let q = 0; q < C.cells.length && m < 900; q++) { const f = C.level - C.cy[q]; if (f > -.5 && f <= .5) quad(w, m++ * 18, C.ab[q], C.ad.subarray(q * 3, q * 3 + 3), 0, C.level); }
    }
  }
  L.lid.visible = n > 0; L.wat.visible = m > 0; L.lid.geometry.setDrawRange(0, n * 6); L.wat.geometry.setDrawRange(0, m * 6); if (n) a.needsUpdate = true; if (m) w.needsUpdate = true;
});

// ---------- readout ----------
let hud = null, hudKey = '';
Naval.on('ready', () => {
  const st = document.createElement('style');
  st.textContent = '#nHull{position:absolute;left:12px;top:106px;width:176px;padding:7px 9px 6px;box-sizing:border-box;background:rgba(13,17,21,.72);border-left:3px solid var(--ok,#4fd1c5);color:#eef2f5;font:600 10.5px/1.35 var(--f-mono,monospace);pointer-events:none;z-index:1}#nHull.bad{border-left-color:var(--amber,#ffb02e)}#nHull.sos{border-left-color:var(--danger,#ff5a43)}#nHull canvas{display:block;width:158px;height:46px;margin:3px 0}#nHull div{display:flex;justify-content:space-between}#nHull b{font-weight:700;letter-spacing:.08em}@media (max-width:520px){#nHull{width:140px}#nHull canvas{width:122px;height:36px}}@media (max-height:480px){#nHull{top:78px;width:140px}#nHull canvas{width:122px;height:36px}}';
  document.head.appendChild(st);
  hud = document.createElement('div'); hud.id = 'nHull'; hud.hidden = true; hud.innerHTML = '<div><b></b><span></span></div><canvas width="316" height="92"></canvas><div><span></span><span></span></div>';
  (document.getElementById('warn') || document.body).parentNode.appendChild(hud);
});
Naval.on('hud', (sim) => {
  if (!hud) return; const S = sim.structs[sim.player], fl = S && S.fl, on = !!(fl && fl.box && (fl.hull || fl.Fall > .01) && (fl.under > 0 || fl.W > .01));
  if (hud.hidden === on) hud.hidden = !on; if (!on) return;
  let br = 0, n = 0; for (const b of S.blocks) { const B = sim.blocks[b]; if (!B.dead) { n++; br += Math.min(1, B.broken / (B.limit || 9)); } }
  const hull = Math.round(100 * (n - br * .7) / Math.max(1, fl.n0)), F = Math.round(100 * (fl.Fall || 0)), fr = sim.frame || [1, 0, 0, 0, 1, 0, 0, 0, 1], list = Math.round(Math.atan2(fr[7], fr[4]) * 57.3), trim = Math.round(Math.asin(clamp(fr[1], -1, 1)) * 57.3);
  const [a, c] = hud.children, r = hud.children[2], put = (e, t) => { if (e.textContent !== t) e.textContent = t; }, cls = S.sinking ? 'sos' : F > 4 ? 'bad' : ''; if (hud.className !== cls) hud.className = cls;
  put(a.children[0], S.sunk ? 'SUNK' : S.sinking ? 'SINKING' : fl.pumping ? 'PUMPING' : F > 4 ? 'FLOODING' : 'AFLOAT'); put(a.children[1], 'hull ' + hull + '%');
  put(r.children[0], 'water ' + F + '%'); put(r.children[1], Math.abs(list) > 60 ? 'capsized' : Math.abs(list) >= 2 ? 'list ' + Math.abs(list) + '° ' + (list > 0 ? 'port' : 'stbd') : Math.abs(trim) >= 2 ? 'bow ' + (trim > 0 ? 'up ' : 'down ') + Math.abs(trim) + '°' : 'level');
  // side view: hull plates grey, missing ones red, each compartment filled to how full it is
  const key = fl.alive + '|' + fl.comps.map(C => Math.round(C.fill * 40)).join() + '|' + trim; if (key === hudKey) return; hudKey = key;
  const g = c.getContext('2d'), W = c.width, H = c.height, [i0, i1, j0, j1] = fl.box, u = Math.min((W - 8) / (i1 - i0 + 1), (H - 8) / (j1 - j0 + 1), 26), col = new Map();
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.translate(W / 2, H / 2); g.rotate(-clamp(trim, -30, 30) / 57.3 * .7); g.translate(-(i1 - i0 + 1) * u / 2, (j1 - j0 + 1) * u / 2);
  for (const [k, b] of fl.at) { const B = sim.blocks[b], q = B.gi + ',' + B.gj, o = col.get(q) || col.set(q, {i: B.gi, j: B.gj, a: 0, d: 0}).get(q); if (B.dead || B.sid !== S.id) o.d++; else o.a++; }
  for (const o of col.values()) { g.fillStyle = o.d ? o.a > o.d ? '#a8503f' : '#e8463a' : '#5b6874'; g.fillRect((o.i - i0) * u, -(o.j - j0 + 1) * u, u - 1, u - 1); }
  for (const C of fl.comps) { const s = new Set(); let y0 = 1e9, y1 = -1e9; for (const [, j] of C.cells) { y0 = Math.min(y0, j); y1 = Math.max(y1, j + 1); } const lv = y0 + (y1 - y0) * C.fill; for (const [i, j] of C.cells) { const q = i + ',' + j; if (s.has(q)) continue; s.add(q); g.fillStyle = '#11181f'; g.fillRect((i - i0) * u, -(j - j0 + 1) * u, u, u); const f = C.gone ? 1 : clamp(lv - j, 0, 1); if (f > 0) { g.fillStyle = '#3fa9e0'; g.fillRect((i - i0) * u, -(j - j0) * u - f * u, u, f * u); } } }
});
Naval.on('event', (e, sim) => { if (e.t === 'sinking' && e.mine) Naval.toast('She\'s going down. Nothing will save her now.'); });

// ---------- how the plates look ----------
// Hull plates, bulkheads, decks and the two stealth skins are drawn with the ordinary blocks (one draw for all of them, and
// they bend with the hull), with tiles of their own in the unused end of the texture sheet (56 to 62).
const coreAtlas = makeAtlas;
makeAtlas = function () {
  const tex = coreAtlas(), cv = tex.image, g = cv.getContext('2d'); let seed = 77; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const line = (c, w, ...p) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
  const dots = (c, r, L) => { g.fillStyle = c; for (const [x, y] of L) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } };
  const row = (y, n) => Array.from({length: n}, (_, i) => [(i + .5) * 64 / n, y]);
  const tile = (n, c1, c2, fn) => {
    g.save(); g.translate(n % ATL_C * TILE, Math.floor(n / ATL_C) * TILE); g.scale(TILE / 64, TILE / 64); g.beginPath(); g.rect(0, 0, 64, 64); g.clip();
    const q = g.createLinearGradient(0, 0, 0, 64); q.addColorStop(0, c1); q.addColorStop(1, c2); g.fillStyle = q; g.fillRect(0, 0, 64, 64); fn(); g.restore();
    let s = 0, m = 0; const d = g.getImageData(n % ATL_C * TILE, Math.floor(n / ATL_C) * TILE, TILE, TILE).data, lin = c => { c /= 255; return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4); };
    for (let i = 0; i < d.length; i += 64) { s += .2126 * lin(d[i]) + .7152 * lin(d[i + 1]) + .0722 * lin(d[i + 2]); m++; } tex.lum[n] = s / m;
  };
  const streaks = (c, n) => { g.strokeStyle = c; for (let i = 0; i < n; i++) { const x = rnd() * 64, y = rnd() * 40; g.lineWidth = .6 + rnd() * 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() - .5, y + 8 + rnd() * 20); g.stroke(); } };
  // hull: lapped plates, a row of rivets along each lap, a little rust running down
  tile(56, '#768a9c', '#667a8c', () => { line('rgba(20,28,36,.55)', 1.6, 0, 32, 64, 32); line('rgba(255,255,255,.2)', 1, 0, 33.4, 64, 33.4); line('rgba(20,28,36,.45)', 1.4, 32, 0, 32, 32); line('rgba(20,28,36,.6)', 2, 0, 0, 64, 0, 64, 64, 0, 64, 0, 0); dots('#50626f', 1.3, row(28.5, 8).concat(row(60, 8), row(4, 8))); dots('rgba(255,255,255,.3)', .6, row(28, 8).concat(row(59.5, 8), row(3.5, 8))); streaks('rgba(140,80,45,.16)', 9); });
  // armoured belt: thick slabs, countersunk bolts
  tile(57, '#5c6975', '#48535e', () => { line('rgba(12,16,20,.8)', 3, 0, 0, 64, 0, 64, 64, 0, 64, 0, 0); line('rgba(255,255,255,.16)', 1.2, 2.5, 61, 2.5, 2.5, 61, 2.5); g.strokeStyle = 'rgba(15,20,25,.45)'; g.lineWidth = 1.5; g.strokeRect(12, 12, 40, 40); const c = [[7, 7], [57, 7], [7, 57], [57, 57], [32, 7], [32, 57]]; dots('#20272e', 3.4, c); dots('#7f8c98', 2, c); line('#20272e', .9, 30.4, 7, 33.6, 7); streaks('rgba(20,25,30,.2)', 6); });
  // pressure hull: smooth, with ring frames showing through
  tile(58, '#4a5662', '#38434d', () => { for (const x of [0, 21.3, 42.6]) { line('rgba(0,0,0,.35)', 1.6, x, 0, x, 64); line('rgba(255,255,255,.1)', 1, x + 1.6, 0, x + 1.6, 64); } line('rgba(0,0,0,.4)', 1.4, 0, 63.5, 64, 63.5); });
  // bulkhead: pale paint, stiffeners and a stencilled frame
  tile(59, '#a4b0ba', '#8d9aa5', () => { for (const x of [10, 32, 54]) { g.fillStyle = 'rgba(30,40,50,.25)'; g.fillRect(x + 1.5, 2, 3, 60); g.fillStyle = '#b9c4cd'; g.fillRect(x - 2, 2, 4, 60); } line('rgba(40,50,60,.7)', 2.4, 0, 0, 64, 0, 64, 64, 0, 64, 0, 0); g.fillStyle = '#d9a02e'; g.fillRect(0, 54, 64, 3); });
  // teak: narrow planks with black caulking and staggered ends
  tile(60, '#c79f6b', '#c0965f', () => { for (let y = 0; y < 64; y += 8) { g.fillStyle = `rgba(${rnd() < .5 ? '90,55,20' : '255,225,170'},${.05 + rnd() * .12})`; g.fillRect(0, y, 64, 8); line('rgba(45,30,18,.75)', 1, 0, y, 64, y); const x = (y * 37 / 8 % 5) * 13; line('rgba(45,30,18,.65)', .9, x, y, x, y + 8); dots('rgba(60,38,20,.6)', .7, [[x + 2.5, y + 2.5], [x + 2.5, y + 5.5]]); for (let i = 0; i < 4; i++) line('rgba(95,60,28,.18)', .5, rnd() * 30, y + 1 + rnd() * 6, 34 + rnd() * 30, y + 1 + rnd() * 6); } });
  // stealth skin: flat dark facets, saw-tooth seams
  tile(61, '#2f363c', '#23292e', () => { g.fillStyle = 'rgba(255,255,255,.05)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 0); g.lineTo(0, 64); g.fill(); g.fillStyle = 'rgba(0,0,0,.16)'; g.beginPath(); g.moveTo(64, 64); g.lineTo(32, 32); g.lineTo(64, 0); g.fill(); const z = [0, 61]; for (let x = 0; x < 64; x += 8) z.push(x + 4, 57, x + 8, 61); line('rgba(120,140,150,.4)', 1, ...z); line('rgba(0,0,0,.5)', 1.4, 0, 0, 64, 0, 64, 64, 0, 64, 0, 0); });
  // anechoic: rubber tiles with sound-soaking dimples
  tile(62, '#2a2d32', '#212428', () => { for (const x of [0, 32]) for (const y of [0, 32]) { g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 1.6; g.strokeRect(x + .8, y + .8, 30.4, 30.4); const c = []; for (let i = 0; i < 9; i++) c.push([x + 7 + i % 3 * 9, y + 7 + (i / 3 | 0) * 9]); dots('rgba(0,0,0,.45)', 2.2, c); dots('rgba(255,255,255,.07)', 1.1, c.map(q => [q[0] + .8, q[1] + 1])); } });
  tex.needsUpdate = true; return tex;
};

// ---------- models ----------
let plateGeo = null;
// a hull plate drawn on its own but matching the batched ones
function platedBox(o, kit, B) {
  if (!plateGeo) { plateGeo = new THREE.BoxGeometry(.992, .992, .992); const u = plateGeo.attributes.uv, [u0, v0, u1, , , v1] = tileUV(56); for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) ? u1 : u0, u.getY(i) ? v1 : v0); }
  const g = plateGeo.clone(), t = B.paint && PAINTS[B.paint] ? tintFor(PAINTS[B.paint], (Naval.view || {atlas: {lum: []}}).atlas.lum[56] || .5, .8) : [1, 1, 1], c = new Float32Array(72); for (let i = 0; i < 24; i++) c.set(t, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return kit.mk(o.g, g, Naval.view ? Naval.view.matMetal : kit.M.steel);
}
let mats = null; const MT = kit => mats || (mats = {foam: kit.std(0xff7b39, .8, 0), brass: kit.std(0xc9a24a, .3, .85), lead: kit.std(0x565d65, .55, .5), red: kit.std(0x9c3a2c, .6, .2), dark: kit.std(0x0f1d28, .1, .3), arm: kit.std(0x8a939c, .4, .6), rope: kit.std(0xe9e0c8, .9, 0)});
Object.assign(Naval.models, {
  cork(o, B, kit) {
    const {mk, G, body} = kit, T = MT(kit), m = body(B, T.foam);
    mk(o.g, G.box, m, [0, 0, 0], [.98, .82, .98]); mk(o.g, G.box, m, [0, 0, 0], [.86, .98, .86]);
    mk(o.g, G.box, kit.M.white, [0, 0, 0], [.995, .16, .995]);
    for (const s of [-1, 1]) { mk(o.g, G.tor, T.rope, [0, .16, s * .5], [.27, .2, .3]); mk(o.g, G.tor, T.rope, [s * .5, .16, 0], [.27, .2, .3], [0, kit.PI / 2, 0]); }
  },
  keel(o, B, kit) {
    const {mk, G, body, cylX} = kit, T = MT(kit), m = body(B, T.red);
    mk(o.g, G.box, m, [0, .44, 0], [1, .12, .5]); mk(o.g, G.box, m, [0, .06, 0], [1, .82, .2]);
    cylX(o.g, T.lead, -.5, .5, .2, -.32, 0); for (const x of [-.3, 0, .3]) for (const s of [-1, 1]) mk(o.g, G.cyl8, T.lead, [x, .2, s * .1], [.035, .03, .035], [kit.PI / 2, 0, 0]);
  },
  porthole(o, B, kit) {
    const {mk, G} = kit, T = MT(kit); platedBox(o, kit, B);
    for (const s of [-1, 1]) {
      mk(o.g, G.cyl, T.dark, [0, 0, s * .49], [.27, .03, .27], [kit.PI / 2, 0, 0]); mk(o.g, G.tor, T.brass, [0, 0, s * .5], [.29, .29, .36]);
      for (let k = 0; k < 6; k++) { const a = k * kit.PI / 3; mk(o.g, G.hex, T.brass, [Math.cos(a) * .37, Math.sin(a) * .37, s * .505], [.028, .03, .028], [kit.PI / 2, 0, 0]); }
      mk(o.g, G.box, kit.M.glass, [-.07, .07, s * .508], [.06, .24, .005], [0, 0, -.7]);
    }
  },
  rambow(o, B, kit) {   // y is along the arrow
    const {mk, G, body} = kit, T = MT(kit), m = body(B, T.arm);
    mk(o.g, G.box, m, [0, -.36, 0], [.98, .28, .98]);
    if (!o.w) o.w = new THREE.CylinderGeometry(.09, .69, .74, 4, 1).rotateY(kit.PI / 4);
    mk(o.g, o.w, m, [0, .14, 0]); mk(o.g, G.cone, T.brass, [0, .55, 0], [.16, .5, .16]);
    for (const s of [-1, 1]) { mk(o.g, G.box, kit.M.dark, [s * .3, .02, 0], [.05, .6, .1], [0, 0, s * .58]); for (const t of [-1, 1]) mk(o.g, G.cyl8, kit.M.dark, [s * .4, -.21, t * .4], [.05, .05, .05]); }
  },
  pump(o, B, kit) {
    const {mk, G, body, cylX} = kit, T = MT(kit), M = kit.M, m = body(B, M.amber);
    mk(o.g, G.box, M.dark, [0, -.44, 0], [.94, .1, .8]); cylX(o.g, m, -.42, .06, .22, -.14, 0); for (const x of [-.34, -.22, -.1]) cylX(o.g, M.dark, x - .015, x + .015, .235, -.14, 0);
    mk(o.g, G.cyl, M.steel, [.26, -.14, 0], [.27, .2, .27], [0, 0, kit.PI / 2]);
    mk(o.g, G.cyl, T.brass, [.26, .24, 0], [.09, .5, .09]); mk(o.g, G.cyl, T.brass, [.26, .47, .24], [.09, .5, .09], [kit.PI / 2, 0, 0]); mk(o.g, G.tor, M.dark, [.26, .47, .48], [.1, .1, .16]);
    mk(o.g, G.cyl, M.rubber, [.26, -.2, -.3], [.1, .4, .1], [kit.PI / 2, 0, 0]);
    o.fly = new THREE.Group(); o.fly.position.set(-.45, -.14, 0); o.g.add(o.fly); mk(o.fly, G.tor, M.steel, [0, 0, 0], [.17, .17, .2], [0, kit.PI / 2, 0]); mk(o.fly, G.box, M.steel, [0, 0, 0], [.03, .32, .04]);
    o.lamp = mk(o.g, G.sph, M.gDim, [-.12, .14, 0], [.05, .05, .05]);
    o.anim = (o, B, sim, dt) => { const S = sim.structs[B.sid], on = !!(S && S.fl && S.fl.pumping); o.sp = (o.sp || 0) + ((on ? 26 : 0) - (o.sp || 0)) * Math.min(1, dt * 3); o.fly.rotation.x += o.sp * dt; o.lamp.material = on ? M.gAmber : M.gDim; };
  },
});

// ---------- boats to start from ----------
PRESETS.trawler = {n: 'Trawler', make() {
  // four holds between three bulkheads: she lives with one of them open to the sea, not with three
  const f = P(), bow = (i, k) => i === 10 && Math.abs(k) === 2;
  for (let i = 0; i <= 10; i++) for (let k = -2; k <= 2; k++) {
    if (bow(i, k)) continue;
    f('hull', i, 0, k); f('deck', i, 2, k);
    if (i === 0 || i === 10 || Math.abs(k) === 2 || i === 9 && Math.abs(k) === 2) f((i === 3 || i === 7) && Math.abs(k) === 2 ? 'porthole' : 'hull', i, 1, k);
    else if (i === 3 || i === 5 || i === 7) f('bulkhead', i, 1, k);
  }
  f('pump', 2, 1, 0)('pump', 8, 1, 0).box('keel', 3, 7, -1, -1, 0, 0);
  f('screw', 1, -1, -1, 0)('screw', 1, -1, 1, 0)('rudder', 0, -1, 0, 2);
  f('helm', 3, 3, 0)('porthole', 3, 3, -1)('porthole', 3, 3, 1)('mast', 3, 4, 0)('mast', 3, 5, 0).box('hull', 10, 10, 3, 3, -1, 1);
  f('navlight', 9, 3, -1)('navlight', 9, 3, 1);
  return f.cells();
}};
PRESETS.liferaft = {n: 'Open launch', make() {
  // no deck: she floats on the air below her gunwale, so a big sea or a water cannon can fill her. The floats keep what's left up
  const f = P(); f.box('deck', -3, 3, 0, 0, -1, 1);
  for (let i = -3; i <= 3; i++) for (const k of [-2, 2]) f('deck', i, 1, k)('deck', i, 0, k);
  f.box('deck', -3, -3, 1, 1, -1, 1).box('deck', 3, 3, 1, 1, -1, 1)('cork', 4, 1, 0)('cork', 4, 1, -1)('cork', 4, 1, 1);
  f('seat', -1, 1, 0)('outboard', -4, 1, 0, 0)('pump', 1, 1, 0);
  return f.cells();
}};
