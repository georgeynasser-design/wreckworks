// ======================= Naval: the ocean scene, computer-run ships and the battle game =======================
// Three parts: (1) 'Naval waters', a 6 km sea with islands, a harbour, a reef, a trench and a canyon; (2) ships run by the
// computer: real vehicles from the same blocks, each with a captain; (3) the battle game (panel, waves, score).
// Nothing here runs in other scenes: every hook leaves at once unless the world is this one.

// ---------- 1. the ground ----------
// Heights are worked out once (the first time the scene is used) on an 8 m grid, 6.4 km across, and read back from it, so
// the physics, the drawing and the captains' charts all use the same numbers. Deep parts are drawn on a coarser grid: there
// the fine points are put exactly on the coarse triangles, so what you see is still what you hit.
const HALF = 3200, GS = 8, GN = HALF * 2 / GS, GW = GN + 1, CH = 16, NC = GN / CH;   // CH: grid cells in a chunk
const sm = smooth, hyp = Math.hypot;
// islands: x, z, half sizes, height of the hill
const ISLES = [
  [-520, 40, 620, 560, 70], [470, -262, 50, 45, 9],
  [930, -1000, 118, 92, 30], [1225, -1215, 135, 104, 42], [1530, -1000, 95, 125, 32], [1640, -1400, 150, 115, 58], [1230, -1570, 115, 135, 38], [880, -1400, 84, 74, 22],
  [1950, -1170, 104, 84, 26], [1450, -1830, 126, 84, 30], [1900, -1640, 84, 115, 36], [1070, -1860, 74, 64, 16],
  [2350, 250, 400, 360, 78],
].map((a, i) => ({x: a[0], z: a[1], rx: a[2], rz: a[3], top: a[4], s: i * 1.7 + .4, R: Math.max(a[2], a[3])}));
const STACKS = [[250, -1130, 20, 38], [322, -1216, 24, 47], [176, -1262, 17, 27], [410, -1118, 15, 20], [262, -1330, 18, 33], [-2050, 420, 22, 30], [-1980, 505, 16, 19]];
const TRENCH = [[-2700, 1450], [-1400, 1750], [-300, 2150], [900, 1950], [2100, 2250], [3190, 1850]];
const CANYON = [[-3190, -620], [-2300, -1000], [-1900, -1600], [-1300, -1900], [-900, -2500], [-1000, -3190]];
// flat ground: x0, x1, z0, z1, height, how softly it blends in
const PADS = [[-700, -110, -380, -280, 2, 50], [-330, 140, -60, 215, 2, 40], [2236, 2420, 140, 380, 2, 40], [1994, 2026, 28, 60, 9, 24], [1994, 2026, 462, 494, 9, 24], [2290, 2330, -70, -36, 16, 30]];
// basins dug out of the islands: x0, x1, z0, z1, depth, softness of the sides
const DIGS = [[-100, 420, -90, 150, 11, 26], [1880, 2222, 100, 410, 12, 26]];
// things with steep sides, as boxes [x0, x1, z0, z1] or drums [x, z, r]; top is their height, c how they're drawn
const SOLIDS = [
  {b: [-128, 132, -60, -9], top: 2, c: 'quay'}, {b: [-212, -127, -60, 38], top: 2, c: 'quay'}, {b: [-212, -127, 64, 160], top: 2, c: 'quay'}, {b: [-226, -211, 36, 66], top: 2, c: 'quay'},
  {b: [90, 362, -124, -113], top: 2.6, c: 'mole'}, {b: [351, 362, -124, -42], top: 2.6, c: 'mole'}, {b: [90, 362, 172, 183], top: 2.6, c: 'mole'}, {b: [351, 362, 92, 183], top: 2.6, c: 'mole'},
  {b: [-118, -78, -56, -38], top: 10, c: 'shed'}, {b: [-60 - 108, -138, -52, -22], top: 9, c: 'shed'}, {b: [-190, -160, 90, 130], top: 11, c: 'shed2'}, {b: [-205, -180, -20, 14], top: 7, c: 'shed2'},
  {b: [96, 108, -56, -50], top: 4.5, c: 'crate'}, {b: [78, 90, -56, -50], top: 4.5, c: 'crate2'}, {b: [96, 108, -48, -42], top: 7, c: 'crate2'},
  {b: [2228, 2245, 150, 370], top: 2, c: 'quay'}, {b: [1930, 1941, 60, 188], top: 2.6, c: 'mole'}, {b: [1930, 1941, 326, 450], top: 2.6, c: 'mole'}, {b: [1930, 2050, 60, 71], top: 2.6, c: 'mole'}, {b: [1930, 2050, 439, 450], top: 2.6, c: 'mole'},
  // the fortress
  {b: [2262, 2272, 170, 350], top: 13, c: 'wall'}, {b: [2262, 2400, 160, 170], top: 13, c: 'wall'}, {b: [2262, 2400, 350, 360], top: 13, c: 'wall'}, {d: [2267, 165, 9], top: 19, c: 'wall'}, {d: [2267, 355, 9], top: 19, c: 'wall'},
  {b: [2310, 2350, 230, 290], top: 24, c: 'wall2'}, {b: [2322, 2338, 250, 270], top: 36, c: 'wall2'},
  // the rig's legs, and the lighthouse
  {d: [-216, 1334, 3.6], top: 12, c: 'leg'}, {d: [-184, 1334, 3.6], top: 12, c: 'leg'}, {d: [-216, 1366, 3.6], top: 12, c: 'leg'}, {d: [-184, 1366, 3.6], top: 12, c: 'leg'},
  {d: [470, -262, 3.4], top: 34, c: ''},
];
const DOCK = {b: [-212, -120, 38, 64], y: -6};   // the dry dock: a slot cut in the west quay (its gate stands open)
const BUOYS = [[430, -24, 0], [430, 76, 1], [620, -30, 0], [620, 84, 1], [830, -20, 0], [830, 96, 1], [1060, 10, 0], [1060, 126, 1]];   // x, z, 0 green / 1 red (red to port coming in)

function polyD(L, x, z) {
  let m = 1e18; for (let i = 0; i < L.length - 1; i++) { const a = L[i], b = L[i + 1], dx = b[0] - a[0], dz = b[1] - a[1]; let t = ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz); t = t < 0 ? 0 : t > 1 ? 1 : t; const ex = x - a[0] - dx * t, ez = z - a[1] - dz * t, d = ex * ex + ez * ez; if (d < m) m = d; }
  return Math.sqrt(m);
}
const boxD = (b, x, z) => { const dx = Math.max(b[0] - x, x - b[1], 0), dz = Math.max(b[2] - z, z - b[3], 0); return dx && dz ? Math.sqrt(dx * dx + dz * dz) : dx + dz; };
function rawH(x, z) {
  let h = -86 + 13 * Math.sin(x * .0021 + 1.3) * Math.cos(z * .0019) + 7 * Math.sin(x * .0061 - z * .0047) + 3 * Math.sin(x * .017 + z * .013);
  const dt = polyD(TRENCH, x, z) + 24 * Math.sin(x * .011 + z * .007); if (dt < 270) h += (-200 - h) * (1 - sm(Math.max(0, dt - 40) / 230));
  // the canyon cuts through a raised bank
  const dc = polyD(CANYON, x, z) + 14 * Math.sin(x * .019 - z * .015);
  if (dc < 620) { h += (-42 + 5 * Math.sin(x * .02) * Math.sin(z * .017) - h) * (1 - sm((dc - 260) / 360)); if (dc < 125) h += (-165 - h) * (1 - sm(Math.max(0, dc - 30) / 95)); }
  { const d = hyp(x + 1500, z - 760); if (d < 520) h = Math.max(h, -15 - (d / 200) ** 2 * 14 + 2 * Math.sin(x * .05) * Math.sin(z * .06)); }   // a seamount
  { const d = hyp(x - 1050, z - 950) + 45 * Math.sin(Math.atan2(z - 950, x - 1050) * 4 + 1); if (d < 760) h = Math.max(h, d < 400 ? -2.5 + 1.8 * Math.sin(x * .045 + 1) * Math.cos(z * .05) + 1.1 * Math.sin(x * .1 + z * .083) : -2.5 - (d - 400) * .14 - ((d - 400) / 70) ** 2); }   // the reef
  for (const I of ISLES) {
    const dx = x - I.x, dz = z - I.z; if (dx * dx + dz * dz > (I.R + 520) ** 2) continue;
    const th = Math.atan2(dz, dx), r = hyp(dx / I.rx, dz / I.rz) * (1 + .13 * Math.sin(3 * th + I.s) + .08 * Math.sin(5 * th + I.s * 2.3)), R = Math.min(I.rx, I.rz), d = (r - 1) * R;
    let k; if (d > 0) k = -.13 * d - (d / 85) ** 2;
    else { const u = Math.min(1, -d / (.95 * R)); k = -.13 * Math.max(d, -14) + (I.top - 2) * sm(u) * (.86 + .14 * Math.sin(x * .03 + I.s) * Math.cos(z * .035)) + Math.min(1, u * 5) * Math.min(4, I.top * .1) * Math.sin(x * .071 + z * .045) * Math.sin(z * .083 - x * .02); }
    if (k > h) h = k;
  }
  for (const s of STACKS) { const d = hyp(x - s[0], z - s[1]); if (d < s[2] + 60) h = Math.max(h, d < s[2] ? s[3] * (1 - (d / s[2]) ** 4) - 2 : -2 - (d - s[2]) * 1.3); }
  for (const p of PADS) { const d = boxD(p, x, z); if (d < p[5]) { const w = 1 - sm(d / p[5]); h = Math.max(h, -8) * (1 - w) + p[4] * w; } }
  for (const p of DIGS) { const d = boxD(p, x, z); if (d < p[5]) h = Math.min(h, -p[4] + (Math.max(h, -p[4]) + p[4]) * sm(d / p[5])); }
  return h;
}
let H = null, LV = null, SOL = null, TOP = null, CHART = null;   // heights; chunk steps; solids and highest ground by 64 m cell; the captains' chart
const CC = 64, CN = HALF * 2 / CC, MC = 32, MN = HALF * 2 / MC;
function bake() {
  H = new Float32Array(GW * GW).fill(NaN); LV = new Uint8Array(NC * NC);
  const at = (i, j) => { const o = j * GW + i; let h = H[o]; if (h !== h) h = H[o] = rawH(i * GS - HALF, j * GS - HALF); return h; };
  for (let cj = 0; cj < NC; cj++) for (let ci = 0; ci < NC; ci++) {
    let hi = -1e9, lo = 1e9, st = 0;
    for (let j = 0; j <= CH; j += 4) for (let i = 0; i <= CH; i += 4) { const h = at(ci * CH + i, cj * CH + j); if (h > hi) hi = h; if (h < lo) lo = h; if (i) st = Math.max(st, Math.abs(h - at(ci * CH + i - 4, cj * CH + j))); }
    LV[cj * NC + ci] = hi > -22 ? 1 : hi - lo > 26 || st > 12 ? 2 : 4;
  }
  // coarse chunks first: their points settle, then finer neighbours fit to them along the shared edge
  const set = new Uint8Array(GW * GW);
  for (const s of [4, 2, 1]) for (let cj = 0; cj < NC; cj++) for (let ci = 0; ci < NC; ci++) {
    if (LV[cj * NC + ci] !== s) continue; const I = ci * CH, J = cj * CH;
    for (let j = 0; j <= CH; j += s) for (let i = 0; i <= CH; i += s) { at(I + i, J + j); set[(J + j) * GW + I + i] = 1; }
    if (s > 1) for (let j = 0; j <= CH; j++) for (let i = 0; i <= CH; i++) {
      const o = (J + j) * GW + I + i; if (set[o]) continue; set[o] = 1;
      const a = Math.min(CH - s, i - i % s), b = Math.min(CH - s, j - j % s), u = (i - a) / s, v = (j - b) / s;
      const h00 = H[(J + b) * GW + I + a], h10 = H[(J + b) * GW + I + a + s], h01 = H[(J + b + s) * GW + I + a], h11 = H[(J + b + s) * GW + I + a + s];
      H[o] = u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
    }
  }
  SOL = new Array(CN * CN).fill(null); TOP = new Float32Array(CN * CN).fill(-1e9); CHART = new Float32Array(MN * MN).fill(-1e9);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const h = Math.max(H[j * GW + i], H[j * GW + i + 1], H[(j + 1) * GW + i], H[(j + 1) * GW + i + 1]), c = (j * GS / CC | 0) * CN + (i * GS / CC | 0), m = (j * GS / MC | 0) * MN + (i * GS / MC | 0);
    if (h > TOP[c]) TOP[c] = h; if (h > CHART[m]) CHART[m] = h;
  }
  const each = (b, pad, sz, n, f) => { for (let j = Math.max(0, Math.floor((b[2] - pad + HALF) / sz)); j <= Math.min(n - 1, Math.floor((b[3] + pad + HALF) / sz)); j++) for (let i = Math.max(0, Math.floor((b[0] - pad + HALF) / sz)); i <= Math.min(n - 1, Math.floor((b[1] + pad + HALF) / sz)); i++) f(j * n + i); };
  const add = (S, b, top) => { each(b, 1, CC, CN, c => { (SOL[c] || (SOL[c] = [])).push(S); if (top > TOP[c]) TOP[c] = top; }); each(b, 1, MC, MN, m => { if (top > CHART[m]) CHART[m] = top; }); };
  add(Object.assign({cut: 1}, DOCK), DOCK.b, -99);
  for (const S of SOLIDS) { if (S.d) S.b = [S.d[0] - S.d[2], S.d[0] + S.d[2], S.d[1] - S.d[2], S.d[1] + S.d[2]]; add(S, S.b, S.top); }
}
const EDGE = .8;   // steep sides fall over this far
function oceanH(x, z) {
  if (!H) bake();
  let u = (x + HALF) / GS, v = (z + HALF) / GS; if (!(u > 0)) u = 0; else if (u > GN - .001) u = GN - .001; if (!(v > 0)) v = 0; else if (v > GN - .001) v = GN - .001;
  const i = u | 0, j = v | 0, o = j * GW + i; u -= i; v -= j;
  const a = H[o + 1], b = H[o + GW]; let h;
  if (u + v <= 1) { const c = H[o]; h = c + (a - c) * u + (b - c) * v; } else { const c = H[o + GW + 1]; h = c + (b - c) * (1 - u) + (a - c) * (1 - v); }
  const S = SOL[(j >> 3) * CN + (i >> 3)];
  if (S) { const g = h; for (const s of S) {
    if (s.cut) { const b2 = s.b; if (x > b2[0] && x < b2[1] && z > b2[2] && z < b2[3] && h > s.y) h = s.y; continue; }
    const t = s.d ? Math.sqrt((x - s.d[0]) * (x - s.d[0]) + (z - s.d[1]) * (z - s.d[1])) - s.d[2] : boxD(s.b, x, z);
    if (t < EDGE) { const k = t <= 0 ? s.top : s.top + (Math.min(g, s.top) - s.top) * t / EDGE; if (k > h) h = k; }
  } }
  return h;
}
TERRAINS.ocean = {max: 90, ramps: [], h: oceanH, base: oceanH,
  // nothing in this 64 m square is higher than this: lets most ship points skip the ground altogether
  topAt(x, z) { if (!H) bake(); const i = (x + HALF) / CC | 0, j = (z + HALF) / CC | 0; return i < 0 || j < 0 || i >= CN || j >= CN || x < -HALF || z < -HALF ? -20 : TOP[j * CN + i] + 4; }};

// ---------- the scene ----------
const rust = (L, seed) => { let s = seed; return L.filter(() => ((s = s * 16807 % 2147483647) / 2147483647) > .16).map(c => Object.assign(c, {c: (s & 7) < 3 ? 2 : 9})); };
function hulk(L, W) {   // a wreck: an open hull lying on the bottom
  const o = []; for (let i = 0; i < L; i++) for (let k = 0; k < W; k++) for (let j = 0; j < 3; j++) { const e = k === 0 || k === W - 1 || i === 0 || i === L - 1; if (j === 0 || e) o.push({i, j, k, t: 'steel', r: 0}); }
  for (let j = 1; j < 4; j++) o.push({i: L >> 1, j, k: W >> 1, t: 'steel', r: 0});
  return rust(o, L * 77 + 13);
}
function rigDeck() {
  const m = new Map(), put = (t, i, j, k, c) => m.set(i + ',' + j + ',' + k, {i, j, k, t, r: 0, c});
  for (let i = 0; i <= 34; i++) for (const k of [0, 1, 17, 33, 34]) put('steel', i, 0, k);
  for (let k = 0; k <= 34; k++) for (const i of [0, 1, 17, 33, 34]) put('steel', i, 0, k);
  for (const [a, b] of [[15, 15], [19, 15], [15, 19], [19, 19]]) { for (let j = 1; j < 9; j++) put('steel', a, j, b, 3); for (let q = 15; q <= 19; q++) { put('steel', q, 0, b); put('steel', a, 0, q); if ((a === 15) === (b === 15)) { put('steel', q, 8, b, 1); put('steel', a, 8, q, 1); } } }
  for (let i = 1; i <= 4; i++) for (let k = 1; k <= 3; k++) for (let j = 0; j < 4; j++) if (j === 0 || j === 3 || i === 1 || i === 4 || k === 1 || k === 3) put(j === 2 && k === 3 ? 'glass' : 'alu', i, j, k, 8);
  return [...m.values()];
}
SCENES.ocean = {n: 'Naval waters', g: 9.81, rho: 1.225, terrain: 'ocean', water: 0, naval: true,
  // boats on the water beside the quay, everything else on it
  spawn: [-60, 2, -34], sea: [0, 0, 0], land: [-60, 2, -34], runway: [-620, 2, -330],
  props: [
    {cells: hulk(13, 5), at: [760, 0, 640]}, {cells: hulk(10, 4), at: [1392, 0, -1204]}, {cells: hulk(15, 5), at: [-420, 0, 1930]}, {cells: hulk(9, 4), at: [-1420, 0, 800]},
    {cells: rigDeck(), at: [-217, 0, 1333]},
    {cells: cellsBox('wood', 0, 1, 0, 1, 0, 1), at: [30, 0, -20]}, {cells: cellsBox('wood', 0, 1, 0, 0, 0, 1), at: [46, 0, -24]},
  ]};
// where a boat goes in the other scenes with water (a build with a hull or a propeller, and no wheels or wings)
Object.assign(SCENES.harbour, {sea: [0, 0, 0]}); Object.assign(SCENES.titan, {sea: [420, -2, -300]});
const isBoat = cells => cells.some(c => { const t = BT[c.t]; return t.eng === 'marine' || (t.naval && (t.hull || t.eng || t.sail || t.bal || t.keel || t.helm)); });
const floats = cells => { let m = 0, v = 0; for (const c of cells) { m += cellMass(c); const t = BT[c.t]; v += (t.form ? .5 : t.vol || 0) * 1000; } return v > m * 1.05; };
let redo = null;   // where to put the player back between waves: {c, hd}
{ const old = spawnPoint;
  spawnPoint = function (cells, sk, slot) {
    const sc = hasScene(sk) ? SCENES[sk] : null;
    // decide that this build belongs in the water before asking where the water is: that can mean searching the open world
    const wet = !!sc && (!!sc.sea || sk === 'world') && !cells.some(c => BT[c.t].wheel) && cells.filter(c => BT[c.t].aero && !BT[c.t].spoiler).length < 6 && (isBoat(cells) || (sk === 'ocean' && floats(cells)));
    const sea = wet ? sc.sea || worldSea() : null;
    if (sea) {
      const n = slot | 0; if (sk === 'ocean') return [sea[0] - 55 * Math.floor(n / 9), sea[1], sea[2] + 16 * (n % 9)];
      const k = Math.ceil(n / 2) * (n % 2 ? 1 : -1); return [sea[0], sea[1], sea[2] + 14 * k];
    }
    return old(cells, sk, slot);
  }; }
// the open world: the nearest good water to the place you've chosen to start, looked for once. The search reads the coarse
// height map: the full one builds a 64 m tile for every new place it is asked about, and a search of the whole map froze the
// game for over a minute. Only a spot that already looks right is checked against the full ground.
let wSea = null;
function worldSea() {
  const s = SCENES.world.spawn, key = s.join(); if (wSea && wSea.key === key) return wSea.p;
  const T = TERRAINS.world; let p = null, checks = 0; WorldGen.ensure();
  const deep = (x, z) => WorldGen.hCoarse(x, z) < -6, sure = (x, z) => { for (let q = 0; q < 8; q++) if (T.h(x + Math.cos(q * .785) * 40, z + Math.sin(q * .785) * 40) > -4) return false; return T.h(x, z) < -4 && T.h(x + 120, z) < -4; };
  for (let r = 0; r < 7500 && !p; r += 60) for (let a = 0, n = Math.max(1, Math.round(r * 6.28 / 90)); a < n; a++) {
    const x = Math.round(s[0] + Math.cos(a / n * 6.283) * r), z = Math.round(s[2] + Math.sin(a / n * 6.283) * r);
    if (Math.abs(x) > 7600 || Math.abs(z) > 7600 || !deep(x, z)) continue;
    let ok = true; for (let q = 0; q < 16 && ok; q++) for (const R of [25, 60]) if (!deep(x + Math.cos(q * .3927) * R, z + Math.sin(q * .3927) * R)) { ok = false; break; }
    if (ok) for (let d = 60; d <= 240 && ok; d += 30) ok = deep(x + d, z);
    if (ok && checks++ < 12 && sure(x, z)) { p = [x, 0, z]; break; }
    if (checks >= 12) { r = 1e9; break; }
  }
  wSea = {key, p}; return p;
}

// ---------- drawing it ----------
let sea3 = null;   // this scene's own drawn things: {tiles, buoys, lamp, plane}
const colH = (c, x, z, h, sl) => {
  const n = (Math.sin(x * .11) * Math.cos(z * .13) + Math.sin(x * .031 + z * .047)) * .035, fort = x > 1800 && z > -300 && z < 800;
  if (h < -1) {
    if (hyp(x - 1050, z - 950) < 520 && h > -14) c.setHSL(.09 + .05 * Math.sin(x * .05) * Math.sin(z * .07), .3, .46 + n * 2);   // coral
    else c.setHex(0xb9a77e).lerp(SBED, Math.min(1, (-1 - h) / 16)).lerp(SDEEP, Math.min(1, Math.max(0, (-14 - h) / 90)));
    if (sl > .55) c.lerp(SROCK, .6);
  } else if (h < 1.7) c.setHex(0xc6b48a);
  else if (sl > .62 || h > 46) c.setHex(fort ? 0x5c5852 : 0x746c5e);
  else c.setHex(fort ? 0x5d5f45 : 0x56683a).lerp(SROCK, Math.max(0, Math.min(.8, (sl - .3) * 2 + (h - 30) / 40)));
  return c.offsetHSL(0, 0, n);
};
const SBED = new THREE.Color(0x4d6a63), SDEEP = new THREE.Color(0x24363c), SROCK = new THREE.Color(0x6e675a);
function buildSea(view) {
  if (!H) bake();
  const env = view.env, old = view.ground, map = old && old.material.map; sea3 = {buoys: null, lamp: null, plane: null};
  // the standard 1,800 m ground and the painted grid give way to the whole sea bed
  for (const o of env.children.slice()) if (o === old || o.type === 'GridHelper') { env.remove(o); o.geometry.dispose(); }
  if (map) { map.repeat.set(1, 1); map.needsUpdate = true; }
  const mat = old ? old.material : new THREE.MeshStandardMaterial({vertexColors: true, roughness: .96}); view.ground = null;
  const TC = 5, c = new THREE.Color(), grp = new THREE.Group();
  for (let tj = 0; tj < NC; tj += TC) for (let ti = 0; ti < NC; ti += TC) {
    const id = new Map(), pos = [], nor = [], col = [], uv = [], idx = [];
    const vert = (i, j, s) => {
      const o = j * GW + i; let k = id.get(o); if (k !== undefined) return k;
      const x = i * GS - HALF, z = j * GS - HALF, h = H[o], i0 = Math.max(0, i - s), i1 = Math.min(GN, i + s), j0 = Math.max(0, j - s), j1 = Math.min(GN, j + s);
      const gx = (H[j * GW + i1] - H[j * GW + i0]) / ((i1 - i0) * GS), gz = (H[j1 * GW + i] - H[j0 * GW + i]) / ((j1 - j0) * GS), l = Math.sqrt(gx * gx + gz * gz + 1);
      k = pos.length / 3; id.set(o, k); pos.push(x, h, z); nor.push(-gx / l, 1 / l, -gz / l); uv.push(x / GS, z / GS); colH(c, x, z, h, hyp(gx, gz)); col.push(c.r, c.g, c.b); return k;
    };
    for (let cj = tj; cj < Math.min(NC, tj + TC); cj++) for (let ci = ti; ci < Math.min(NC, ti + TC); ci++) {
      const s = LV[cj * NC + ci], I = ci * CH, J = cj * CH;
      for (let j = 0; j < CH; j += s) for (let i = 0; i < CH; i += s) { const a = vert(I + i, J + j, s), b = vert(I + i + s, J + j, s), d = vert(I + i, J + j + s, s), e = vert(I + i + s, J + j + s, s); idx.push(a, d, b, b, d, e); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; grp.add(m); if (!view.ground) view.ground = m;
  }
  env.add(grp); sea3.tiles = grp;
  // quays, walls and sheds, drawn from the same list the physics uses
  const M = (col, r, x) => new THREE.MeshStandardMaterial(Object.assign({color: col, roughness: r === undefined ? .9 : r}, x || {}));
  const MT = {quay: M(0x8d8a82), mole: M(0x77746c), shed: M(0xa5513f), shed2: M(0x4f6b78), crate: M(0x36a3ff, .7), crate2: M(0xe08a2e, .7), wall: M(0x67655f), wall2: M(0x55534e), leg: M(0xd0a52c, .6)}, white = M(0xf0efe8, .7), red = M(0xc8382c, .7), dark = M(0x2b3036, .7), glassM = M(0xfff3c4, .3, {emissive: 0xffe9a0, emissiveIntensity: .8});
  const add = (geo, m, x, y, z, ry) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); if (ry) o.rotation.y = ry; o.castShadow = true; o.receiveShadow = true; env.add(o); return o; };
  const box = (w, h, d, m, x, y, z, ry) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, ry), cyl = (r0, r1, h, m, x, y, z, n) => add(new THREE.CylinderGeometry(r0, r1, h, n || 16), m, x, y, z);
  const low = (x, z) => { const S = SOL[((z + HALF) / CC | 0) * CN + ((x + HALF) / CC | 0)], c0 = (z + HALF) / GS | 0, d0 = (x + HALF) / GS | 0; void S; return H[c0 * GW + d0]; };
  for (const S of SOLIDS) {
    if (!S.c) continue; let y0 = 1e9; for (const x of [S.b[0], (S.b[0] + S.b[1]) / 2, S.b[1]]) for (const z of [S.b[2], (S.b[2] + S.b[3]) / 2, S.b[3]]) y0 = Math.min(y0, low(x, z)); y0 = Math.min(y0, S.top - 1) - 1.5;
    if (S.d) cyl(S.d[2], S.d[2], S.top - y0, MT[S.c], S.d[0], (S.top + y0) / 2, S.d[1], 20); else box(S.b[1] - S.b[0], S.top - y0, S.b[3] - S.b[2], MT[S.c], (S.b[0] + S.b[1]) / 2, (S.top + y0) / 2, (S.b[2] + S.b[3]) / 2);
    if (S.c === 'shed' || S.c === 'shed2') { const w = S.b[1] - S.b[0], d = S.b[3] - S.b[2]; box(w + 1, .5, d + 1, dark, (S.b[0] + S.b[1]) / 2, S.top + .1, (S.b[2] + S.b[3]) / 2); }
    if (S.c === 'wall' && S.b) { const w = S.b[1] - S.b[0], d = S.b[3] - S.b[2], n = Math.floor(Math.max(w, d) / 7); for (let k = 0; k <= n; k++) box(2.4, 1.8, 2.4, MT.wall, w > d ? S.b[0] + 1.2 + (w - 2.4) * k / n : (S.b[0] + S.b[1]) / 2, S.top + .8, w > d ? (S.b[2] + S.b[3]) / 2 : S.b[2] + 1.2 + (d - 2.4) * k / n); }
  }
  // bollards and tyres along the spawn quay, the dock's floor and gate
  for (let x = -120; x <= 125; x += 12) { cyl(.28, .36, .8, dark, x, 2.4, -10.2, 10); const t = add(new THREE.TorusGeometry(.6, .24, 6, 14), dark, x + 6, .9, -8.8); t.castShadow = false; }
  box(92, .4, 26, MT.quay, -166, -6.1, 51); box(1.2, 8, 12, red, -122, -1, 34); box(1.2, 8, 12, red, -122, -1, 68);
  for (let x = -200; x < -135; x += 9) box(1.4, 1.2, 8, dark, x, -5.3, 51);
  // a harbour crane over the dock
  const cm = M(0xe0a82e, .6); for (const x of [-178, -164]) for (const z of [35, 67]) box(1.2, 24, 1.2, cm, x, 14, z);
  box(16, 1.6, 1.6, cm, -171, 26, 35); box(16, 1.6, 1.6, cm, -171, 26, 67); box(2, 2.2, 62, cm, -171, 27.6, 58); box(4, 3, 4, white, -171, 25, 60); cyl(.08, .08, 14, dark, -171, 18, 52, 6);
  // lighthouse
  { const x = 470, z = -262, y0 = oceanH(x + 6, z) - 2; for (let k = 0; k < 6; k++) cyl(3.3 - k * .2, 3.5 - k * .2, 5, k & 1 ? red : white, x, y0 + 2.5 + k * 5, z, 24);
    cyl(3.4, 3.4, .5, dark, x, y0 + 30.2, z, 24); cyl(1.9, 1.9, 3, glassM, x, y0 + 32, z, 16); cyl(.2, 2.5, 1.8, red, x, y0 + 34.4, z, 16);
    const bg = new THREE.ConeGeometry(16, 260, 20, 1, true); bg.translate(0, -130, 0); bg.rotateZ(Math.PI / 2);
    const bm = new THREE.MeshBasicMaterial({color: 0xfff1c0, transparent: true, opacity: .1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false}), L = new THREE.Group();
    for (const a of [0, Math.PI]) { const b = new THREE.Mesh(bg, bm); b.rotation.y = a; L.add(b); } L.position.set(x, y0 + 32, z); env.add(L); sea3.lamp = L; sea3.glow = glassM; }
  // buoys: they ride the waves (see the view hook)
  { const bg = new THREE.Group(); sea3.buoys = BUOYS.map(([x, z, r]) => { const g = new THREE.Group(), m = r ? red : M(0x2f9e4f, .7), put = (geo, mm, y) => { const o = new THREE.Mesh(geo, mm); o.position.y = y; o.castShadow = true; g.add(o); };
      put(new THREE.CylinderGeometry(1.3, 1.1, 1.4, 14), m, .2); put(new THREE.CylinderGeometry(.18, .7, 3, 8), m, 2.3); put(new THREE.SphereGeometry(.28, 8, 6), new THREE.MeshBasicMaterial({color: r ? 0xff5040 : 0x50ff80}), 4.1); g.position.set(x, 0, z); bg.add(g); return g; }); env.add(bg); }
  // trees on the slopes, one draw call
  { const tg = new THREE.ConeGeometry(1, 1, 6), spots = []; let s = 11; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (const I of ISLES) { const n = Math.round(I.rx * I.rz / 480); for (let k = 0; k < Math.min(420, n); k++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * .95, x = I.x + Math.cos(a) * I.rx * r, z = I.z + Math.sin(a) * I.rz * r, h = oceanH(x, z), st = rnd(); if (h < 4 || h > 48 || Math.abs(oceanH(x + 4, z) - h) > 3.4 || SOLIDS.some(q => boxD(q.b, x, z) < 6) || PADS.some(q => boxD(q, x, z) < 8)) continue; spots.push([x, h, z, 4 + st * 5]); } }
    const im = new THREE.InstancedMesh(tg, M(0x33512f, 1), spots.length), m4 = new THREE.Matrix4(); spots.forEach(([x, h, z, q], i) => { m4.makeScale(q * .34, q, q * .34); m4.setPosition(x, h + q * .45, z); im.setMatrixAt(i, m4); }); im.castShadow = true; env.add(im); }
  // the flat sea of the base game is 4 km across: it follows the camera here (the ocean module draws its own)
  sea3.plane = env.children.find(o => o.material === view.matWater) || null;
}
const fogFar = view => { const f = view._fogSave; if (!f || f.sea) return; f[1] *= 1.7; f[2] *= 1.7; f.sea = true; if (view.scene.fog && !view._under) { view.scene.fog.near = f[1]; view.scene.fog.far = f[2]; } };
Naval.on('boot', (app, view) => { const old = view.applyTod; view.applyTod = function () { old.call(this); if (this.sceneKey === 'ocean') fogFar(this); }; });
Naval.on('env', (view, key) => { sea3 = null; if (key === 'ocean') { buildSea(view); fogFar(view); } });
Naval.on('view', (view, sim) => {
  if (!sea3 || view.sceneKey !== 'ocean' || !sim) return;
  const t = performance.now() / 1000, night = view.tod === 'night', dim = view.weather && view.weather !== 'clear';
  if (sea3.lamp) { sea3.lamp.rotation.y = t * .5; const on = night || view.tod === 'sunset' || dim; sea3.lamp.visible = on; sea3.glow.emissiveIntensity = on ? 1.6 : .15; }
  if (sea3.buoys) for (const g of sea3.buoys) { const x = g.position.x, z = g.position.z, y = Sea.h(sim, x, z); g.position.y = y - .2; g.rotation.x = (Sea.h(sim, x, z + 2) - y) * .4 + .04 * Math.sin(t * 1.3 + x); g.rotation.z = -(Sea.h(sim, x + 2, z) - y) * .4 + .04 * Math.sin(t * 1.1 + z); }
});
Naval.on('render', view => { const p = sea3 && sea3.plane; if (p && p.visible && view.sceneKey === 'ocean') { const c = view.camera.position, s = 4000 / 220; p.position.x = Math.round(c.x / s) * s; p.position.z = Math.round(c.z / s) * s; } });

// the round map: land, shallows and deeps, buoys, and who is where
let chartImg = null;
function chartCanvas() {
  if (chartImg) return chartImg; if (!H) bake();
  const n = 400, cv = document.createElement('canvas'); cv.width = cv.height = n; const g = cv.getContext('2d'), I = g.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const h = oceanH((i + .5) * 16 - HALF, (j + .5) * 16 - HALF), o = (j * n + i) * 4;
    const c = h > 1.8 ? [96, 112, 74] : h > 0 ? [186, 170, 128] : h > -4 ? [70, 128, 132] : h > -20 ? [38, 84, 98] : h > -110 ? [24, 52, 68] : [13, 28, 42];
    I.data[o] = c[0]; I.data[o + 1] = c[1]; I.data[o + 2] = c[2]; I.data[o + 3] = 235;
  }
  g.putImageData(I, 0, 0); return chartImg = cv;
}
Naval.on('boot', () => {
  const draw = Mini.draw;
  Mini.draw = function (sim, players, gates, o) {
    if (!o || o.scene !== 'ocean' || !sim) return draw.call(this, sim, players, gates, o);
    // borrow the open world's map drawing (and its longer ranges) while this one is being drawn
    const a = World.active, d = World.drawMini;
    World.active = () => true; World.drawMini = (g, map) => miniSea(g, map, sim);
    try { return draw.call(this, sim, players, gates.concat(marks(sim)), o); } finally { World.active = a; World.drawMini = d; }
  };
});
function miniSea(g, map, sim) {
  const a = map(-HALF, -HALF), b = map(HALF, -HALF), c = map(-HALF, HALF), W = 400;
  g.save(); g.transform((b[0] - a[0]) / W, (b[1] - a[1]) / W, (c[0] - a[0]) / W, (c[1] - a[1]) / W, a[0], a[1]); g.imageSmoothingEnabled = true; g.drawImage(chartCanvas(), 0, 0); g.restore();
  for (const q of BUOYS) { const p = map(q[0], q[1]); g.fillStyle = q[2] ? '#ff6a55' : '#4cc66a'; g.fillRect(p[0] - 1, p[1] - 1, 2, 2); }
  const F = fleetOf(sim); if (!F) return;
  for (const V of F.ships) if (V.side === 0 && !V.sunk) { const p = map(V.p[0], V.p[2]); g.beginPath(); g.arc(p[0], p[1], 3.5, 0, 7); g.fillStyle = '#4cc66a'; g.fill(); g.strokeStyle = '#0b0f13'; g.lineWidth = 1; g.stroke(); }
  for (const c of seenByMe(sim)) { const p = map(c.p[0], c.p[2]); g.globalAlpha = .35 + .65 * Math.min(1, c.q === undefined ? 1 : c.q); g.beginPath(); g.moveTo(p[0], p[1] - 4.5); g.lineTo(p[0] + 4.5, p[1]); g.lineTo(p[0], p[1] + 4.5); g.lineTo(p[0] - 4.5, p[1]); g.closePath(); g.fillStyle = '#ff5a43'; g.fill(); g.globalAlpha = 1; }
}

// ---------- 2. ships run by the computer ----------
// The fleet list. Every ship is built from ordinary blocks, 30 to 110 of them. role: how its captain fights; ring: the distance
// it likes to fight at; v: top speed (m/s), used for planning and while it's far away; pts: score; w: the least wave it joins.
const E1 = 9, E2 = 1;   // enemy paint: dark hull, red upperworks (allies: green and white, swapped in when built)
// a hollow hull of 4 plates to the metre (bottom, deck, two sides) round one closed space, so holes flood it; x: more bulkheads
const tube = (f, t, a, b, x) => { for (let i = a; i <= b; i++) f(t, i, -1, 0)(t, i, 1, 0)(t, i, 0, 1)(t, i, 0, -1); f(t, a, 0, 0)(t, b, 0, 0)(t, b + 1, 0, 0); for (const i of x || []) f('bulkhead', i, 0, 0); return f; };
const FLEET = {
  gunboat: {n: 'gunboat', role: 'gun', ring: 300, v: 11, pts: 100, w: 1, make() {
    const f = P(); tube(f, 'hull', -4, 3); f.box('keel', -1, 1, -2, -2, 0, 0);
    f('helm', 0, 2, 0)('alu', -1, 2, 0)('radar', -1, 3, 0)('deckgun', 2, 2, 0, 0)('autocannon', -3, 2, 0, 2)('pump', 0, 0, 0)('screw', -4, -1, 1, 0)('screw', -4, -1, -1, 0)('rudder', -5, -1, 0, 2); return f.cells(); }},
  torpboat: {n: 'torpedo boat', role: 'torp', ring: 420, v: 15, pts: 150, w: 2, make() {
    const f = P(); tube(f, 'hull', -4, 3); f.box('keel', -1, 0, -2, -2, 0, 0);
    f('helm', 0, 2, 0)('torptube', 3, -1, -1, 0)('torptube', 3, -1, 1, 0)('autocannon', -2, 2, 0, 0)('noisemaker', -4, 2, 0)('screw', -4, -1, 1, 0)('screw', -4, -1, -1, 0)('screw', -3, -1, 1, 0)('screw', -3, -1, -1, 0)('rudder', -5, -1, 0, 2); return f.cells(); }},
  hunter: {n: 'submarine hunter', role: 'hunt', ring: 260, v: 11, pts: 200, w: 2, make() {
    const f = P(); tube(f, 'hull', -5, 5, [0]); f.box('keel', -2, 1, -2, -2, 0, 0);
    f('sonar', 3, -2, 0)('helm', 1, 2, 0)('alu', 0, 2, 0)('radar', 0, 3, 0)('hedgehog', 4, 2, 0, 0)('autocannon', 2, 2, 0, 0)('dcgun', -3, 1, 1, 4)('dcgun', -3, 1, -1, 5)('dcrack', -5, 2, 0, 2)('noisemaker', -4, 2, 0)('pump', -2, 0, 0);
    f('screw', -5, -1, 1, 0)('screw', -5, -1, -1, 0)('rudder', -6, -1, 0, 2); return f.cells(); }},
  minelayer: {n: 'minelayer', role: 'mine', ring: 340, v: 11, pts: 150, w: 3, make() {
    const f = P(); tube(f, 'hull', -4, 4); f.box('keel', -1, 1, -2, -2, 0, 0);
    f('helm', 1, 2, 0)('alu', 0, 2, 0)('radar', 0, 3, 0)('autocannon', 3, 2, 0, 0)('seamine', -4, 1, 1, 2)('seamine', -4, 1, -1, 2)('autocannon', -2, 2, 0, 2)('pump', 0, 0, 0)('screw', -4, -1, 1, 0)('screw', -4, -1, -1, 0)('rudder', -5, -1, 0, 2); return f.cells(); }},
  galley: {n: 'fire galley', role: 'ram', ring: 14, v: 8, pts: 150, w: 3, make() {
    const f = P(); tube(f, 'deck', -4, 4); f('rambow', 5, 0, 0, 0); f.box('keel', -1, 1, -2, -2, 0, 0);
    for (const i of [-2, 0, 2]) for (const k of [2, -2]) f('oar', i, 0, k, 0);
    f('greekfire', 4, 2, 0, 0)('greekfire', 2, 2, 0, 0)('helm', -3, 2, 0)('mast', 0, 2, 0)('mast', 0, 3, 0)('sqsail', 0, 4, 0)('screw', -4, -1, 1, 0)('screw', -4, -1, -1, 0)('rudder', -5, -1, 0, 2); return f.cells(); }},
  destroyer: {n: 'destroyer', role: 'gun', ring: 420, v: 13, pts: 350, w: 4, make() {
    const f = P(); tube(f, 'hull', -7, 6, [-3, 2]); f.box('keel', -2, 2, -2, -2, 0, 0);
    f('sonar', 5, -2, 0)('deckgun', 5, 2, 0, 0)('deckgun', -5, 2, 0, 2).box('alu', 1, 2, 2, 2, 0, 0)('helm', 2, 3, 0)('radar', 1, 3, 0)('asm', 0, 1, 1, 0)('asm', 0, 1, -1, 0)('deckt', -3, 2, 0, 0)('alu', -1, 2, 0)('ciws', -1, 3, 0, 0)('dcrack', -7, 2, 0, 2)('chaff', 0, 2, 0)('noisemaker', -6, 2, 0)('pump', 0, 0, 0)('pump', -5, 0, 0);
    f('screw', -7, -1, 1, 0)('screw', -7, -1, -1, 0)('screw', -6, -1, 1, 0)('screw', -6, -1, -1, 0)('rudder', -8, -1, 0, 2); return f.cells(); }},
  submarine: {n: 'submarine', role: 'sub', ring: 520, v: 9, pts: 300, w: 3, sub: 1, make() {
    const f = P(); f('torptube', 4, 0, 0, 0)('phull', 3, 0, 0)('bballast', 2, 0, 0)('trimctl', 1, 0, 0)('phull', 0, 0, 0)('airflask', -1, 0, 0)('bballast', -2, 0, 0)('phull', -3, 0, 0)('taper', -4, 0, 0, 2)('pumpjet', -5, 0, 0, 0);
    f.box('anechoic', -2, 2, 0, 0, 1, 1).box('anechoic', -2, 2, 0, 0, -1, -1).box('phull', -2, 2, -1, -1, 0, 0).box('phull', -2, 2, 1, 1, 0, 0);
    f('torptube', 3, -1, 0, 0)('sonar', 3, 1, 0)('conn', 0, 2, 0)('periscope', -1, 2, 0)('noisemaker', -3, 1, 0);
    for (const k of [-1, 1]) f('diveplane', 3, 0, k)('diveplane', -3, 0, k)('rudder', -4, k, 0, 2); return f.cells(); }},
  cargo: {n: 'cargo ship', role: 'cargo', ring: 0, v: 7, pts: 150, w: 99, make() {
    const f = P(); tube(f, 'hull', -6, 5, [-2, 2]); f.box('keel', -2, 2, -2, -2, 0, 0);
    for (const i of [-2, -1, 1, 2]) f('alu', i, 2, 0)('alu', i, 1, 1)('alu', i, 1, -1); for (const c of f.cells()) if (c.t === 'alu') c.c = c.i < 0 ? 5 : 2;
    f('helm', -5, 2, 0)('horn', -5, 3, 0)('radar', -4, 2, 0)('pump', 0, 0, 0)('screw', -6, -1, 1, 0)('screw', -6, -1, -1, 0)('rudder', -7, -1, 0, 2); return f.cells(); }},
  battleship: {n: 'battleship', role: 'gun', ring: 560, v: 9, pts: 1500, w: 5, boss: 1, make() {
    const f = P(); for (let i = -4; i <= 4; i++) { f.box('hhull', i, i, -1, -1, -1, 1)('hhull', i, 0, 2)('hhull', i, 0, -2).box('hhull', i, i, 1, 1, -1, 1); }
    f.box('hhull', 5, 5, 0, 0, -1, 1).box('hhull', -5, -5, 0, 0, -1, 1).box('bulkhead', 0, 0, 0, 0, -1, 1);
    for (const i of [6, 7, -6, -7]) f('hhull', i, -1, 0)('hhull', i, 1, 0)('hhull', i, 0, 1)('hhull', i, 0, -1); f('hhull', 8, 0, 0)('hhull', -8, 0, 0)('hhull', 5, 1, 0)('hhull', 5, -1, 0)('hhull', -5, 1, 0)('hhull', -5, -1, 0);
    f.box('keel', -2, 1, -2, -2, 0, 0)('bigturret', 4, 2, 0, 0)('bigturret', -4, 2, 0, 2)('alu', 0, 2, 0)('alu', 1, 2, 0)('helm', 1, 3, 0)('bigradar', 0, 3, 0)('deckgun', 1, 2, 1, 0)('deckgun', 1, 2, -1, 0)('ciws', -1, 2, 0, 0)('pump', 2, 0, 0)('pump', -2, 0, 0)('noisemaker', -7, 2, 0);
    f('bigscrew', -7, -2, 0, 0)('screw', -6, -1, 1, 0)('screw', -6, -1, -1, 0)('rudder', -8, -1, 0, 2); return f.cells(); }},
  battery: {n: 'coastal gun', role: 'fort', ring: 900, v: 0, pts: 200, w: 99, fixed: 1, make() {
    const f = P(); f.box('concrete', -1, 1, 0, 1, -1, 1)('deckgun', 0, 2, 0, 2).box('armor', -2, -2, 0, 1, -1, 1); return f.cells(); }},
};
const NAMES = {
  sub: ['Moray', 'Conger', 'Lamprey', 'Sable', 'Undertow', 'Blackfin', 'Gloam', 'Eelgrass'],
  cargo: ['Marigold', 'Port Ellery', 'Kettle Bay', 'Wandering Alba', 'Copper Lass', 'Tamar Trader'],
  boss: ['Iron Gale', 'Black Meridian', 'Old Thunder', 'Grim Tide', 'Ninth Hammer'],
  any: ['Tern', 'Skua', 'Petrel', 'Gannet', 'Curlew', 'Fulmar', 'Bittern', 'Dunlin', 'Shrike', 'Merganser', 'Whimbrel', 'Kestrel', 'Sandpiper', 'Turnstone', 'Cormorant', 'Plover', 'Jackdaw', 'Nightjar', 'Harrier', 'Avocet'],
};
const cellCache = {};
function fleetCells(kind, side) {
  const k = kind + side, drive = !!Naval.engines.screw; if (cellCache[k] && cellCache[k].drive === drive) return cellCache[k];
  const L = FLEET[kind].make().map(c => {
    c = Object.assign({}, c); if (!BT[c.t]) c.t = 'alu';
    if (!drive && BT[c.t].naval && BT[c.t].eng) c.t = 'marine';   // without the drive module: ordinary boat propellers
    if (!c.c) { const t = BT[c.t]; if (t.hull || c.t === 'deck') c.c = side ? (c.t === 'deck' ? 0 : E1) : 0; else if (c.t === 'alu' || c.t === 'helm') c.c = side ? E2 : 4; }
    return c;
  });
  L.drive = drive; return cellCache[k] = L;
}

// ---------- the ships in a world ----------
const fleetOf = sim => sim && sim.nav && sim.nav.battle || null;
const FAR = 820, NEAR = 700, BUDGET = 350;   // asleep past FAR, awake inside NEAR, at most this many awake blocks
const DIFF = {easy: {n: 'Easy', aim: .085, cd: 3.6, see: .7, torps: 1, num: .75, pts: .7}, normal: {n: 'Normal', aim: .046, cd: 2.3, see: 1, torps: 2, num: 1, pts: 1}, hard: {n: 'Hard', aim: .012, cd: 1, see: 1.25, torps: 3, num: 1.3, pts: 1.5}};
const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); return a < 0 ? a + Math.PI : a - Math.PI; };
const newFleet = (sim, diff) => (Naval.st(sim).battle = {ships: [], by: new Map(), track: [new Map(), new Map()], diff: DIFF[diff] || DIFF.normal, routeT: 0, hold: false, names: new Set(), fell: []});
function pickName(F, kind) { const L = NAMES[FLEET[kind].sub ? 'sub' : kind === 'cargo' ? 'cargo' : FLEET[kind].boss ? 'boss' : 'any'], free = L.filter(n => !F.names.has(n)), n = (free.length ? free : L)[Math.floor(Math.random() * (free.length || L.length))]; F.names.add(n); return n; }
// put a ship in the world at (x, z), heading hd. o: {side, name, orders}
function addShip(sim, kind, x, z, hd, o) {
  const F = fleetOf(sim), K = FLEET[kind], side = o && o.side !== undefined ? o.side : 1, sid = sim.newStruct({asleep: true}), S = sim.structs[sid];
  const cells = fleetCells(kind, side), g = K.fixed ? oceanH(x, z) : 0;
  buildStruct(sim, cells, sid, [Math.round(x) - .5, K.fixed ? g + .02 : 0, Math.round(z) - .5]);
  sim.virgin[sid] = 0; sim.settle[sid] = 0; sim.gfac[sid] = 1;
  const V = {sid, kind, K, side, name: K.fixed ? '' : (o && o.name) || pickName(F, kind), blocks: S.blocks.slice(), n0: S.blocks.length, helms: S.blocks.filter(b => sim.blocks[b].bt.seat), wpn: S.blocks.filter(b => sim.blocks[b].bt.wpn),
    p: [x, 0, z], v: [0, 0, 0], hd, sp: 0, yr: 0, up: 1, dep: 0, far: true, state: 'patrol', stT: 0, th: Math.random() * .2, seen: new Map(), tgt: -1, thr: 0, helm: 0, deep: 0, orders: (o && o.orders) || {}, cd: new Map(), side2: Math.random() < .5 ? 1 : -1, flood: 0, live: 1, wakeT: -99, err: [0, 0, 0], errT: 0, shots: 0, born: sim.time};
  S.foe = {side, kind, name: V.name, thr: 0, helm: 0, dive: 0, depth: 0};
  V.foe = S.foe; F.ships.push(V); F.by.set(sid, V);
  let m = 0; for (const b of S.blocks) for (const i of sim.blocks[b].n) m += sim.nm[i]; V.m = m;
  settleKin(sim, V, true); if (K.sub && !(o && o.up)) V.dep = V.deep = 20;
  placeKin(sim, V, 0); sim.dirtyS = true; sim.dirtyAct = true;
  return V;
}
// asleep: the ship is moved as one stiff piece, with no soft-body physics at all. Its points are kept relative to its centre.
function settleKin(sim, V, fresh) {
  const L = [], c = [0, 0, 0]; let M = 0;
  for (const b of V.blocks) { const B = sim.blocks[b]; if (B.dead || B.sid !== V.sid) continue; for (let q = 0; q < 8; q++) { const i = B.n[q], m = sim.nm[i]; L.push(i); M += m; c[0] += sim.px[i] * m; c[1] += sim.py[i] * m; c[2] += sim.pz[i] * m; } }
  if (!M) return; c[0] /= M; c[1] /= M; c[2] /= M;
  const hd = fresh ? 0 : V.hd, ch = Math.cos(hd), sh = Math.sin(hd), loc = new Float32Array(L.length * 3);
  L.forEach((i, k) => { const x = sim.px[i] - c[0], z = sim.pz[i] - c[2]; loc[k * 3] = x * ch + z * sh; loc[k * 3 + 1] = sim.py[i] - c[1]; loc[k * 3 + 2] = -x * sh + z * ch; });
  let y0 = V.K.fixed ? c[1] : c[1] - (fresh ? 0 : Sea.h(sim, c[0], c[2]) - V.dep);
  if (fresh && !V.K.fixed) {   // the height it floats at: where the water it pushes aside weighs as much as it does (closed-in air counts)
    const at = new Map(), W = []; for (const b of V.blocks) { const B = sim.blocks[b]; at.set(B.gi + ',' + B.gj + ',' + B.gk, 1); W.push([B.gj, (B.vol0 || 0) * 1000]); }
    const wall = (i, j, k, x, y, z) => { for (let n = 1; n < 24; n++) if (at.has((i + x * n) + ',' + (j + y * n) + ',' + (k + z * n))) return true; return false; };
    for (let i = -14; i <= 14; i++) for (let k = -2; k <= 2; k++) if (!at.has(i + ',0,' + k) && DIRS.every(d => wall(i, 0, k, d[0], d[1], d[2]))) W.push([0, 800]);
    const jc = c[1]; let a = -4, b = 4; for (let it = 0; it < 24; it++) { const y = (a + b) / 2; let w = 0; for (const [j, v] of W) w += v * clamp(.5 - (y + j + .5 - jc), 0, 1); if (w > M) a = y; else b = y; }
    y0 = Math.max(-1.6, a);
  }
  V.kin = {idx: Int32Array.from(L), loc, y0, y0f: fresh ? y0 : V.kin ? V.kin.y0f : y0};
  if (!fresh) { V.p[0] = c[0]; V.p[1] = c[1]; V.p[2] = c[2]; }
}
function placeKin(sim, V, dt) {
  const K = V.kin, ch = Math.cos(V.hd), sh = Math.sin(V.hd), fx = V.K.fixed; let y, pi = 0, ro = 0;
  if (fx) y = K.y0;
  else {
    const e = Sea.h(sim, V.p[0], V.p[2]), k = Math.max(0, 1 - V.dep / 12); y = e + K.y0 - V.dep; K.y0 += (K.y0f - K.y0) * Math.min(1, dt * .3);
    if (k > 0 && sim._seaA > .02) { pi = Math.atan((Sea.h(sim, V.p[0] + ch * 6, V.p[2] + sh * 6) - Sea.h(sim, V.p[0] - ch * 6, V.p[2] - sh * 6)) / 12) * .7 * k; ro = Math.atan((Sea.h(sim, V.p[0] - sh * 3, V.p[2] + ch * 3) - Sea.h(sim, V.p[0] + sh * 3, V.p[2] - ch * 3)) / 6) * .6 * k; }
  }
  const vy = dt > 0 ? clamp((y - V.p[1]) / dt, -4, 4) : 0; V.p[1] = y; V.v[0] = ch * V.sp; V.v[1] = vy; V.v[2] = sh * V.sp;
  // axes: forward tipped by the pitch, right by the roll, up square to both
  const cp = Math.cos(pi), sp = Math.sin(pi), cr = Math.cos(ro), sr = Math.sin(ro), fX = ch * cp, fY = sp, fZ = sh * cp, rX = -sh * cr, rY = sr, rZ = ch * cr, uX = rY * fZ - rZ * fY, uY = rZ * fX - rX * fZ, uZ = rX * fY - rY * fX;
  const {idx, loc} = K, px = sim.px, py = sim.py, pz = sim.pz, vx = sim.vx, vyy = sim.vy, vz = sim.vz, p = V.p, w = V.yr;
  for (let k = 0, o = 0; k < idx.length; k++, o += 3) {
    const i = idx[k], a = loc[o], b = loc[o + 1], c = loc[o + 2], x = fX * a + uX * b + rX * c, z = fZ * a + uZ * b + rZ * c;
    px[i] = p[0] + x; py[i] = p[1] + fY * a + uY * b + rY * c; pz[i] = p[2] + z; vx[i] = V.v[0] - w * z; vyy[i] = vy; vz[i] = V.v[2] + w * x;
  }
}
function stepFar(sim, V, dt) {
  const K = V.K; if (K.fixed) return;
  V.lag = (V.lag || 0) + dt;
  const want = V.thr * K.v * (V.thr < 0 ? .4 : 1) * (1 - .6 * V.flood); V.sp += clamp(want - V.sp, -1.4 * dt, 1 * dt);
  V.yr += (clamp(V.helm, -1, 1) * .22 * clamp(V.sp / (K.v * .4), -.6, 1) - V.yr) * Math.min(1, dt * 1.5); V.hd = wrap(V.hd + V.yr * dt);
  const nx = V.p[0] + Math.cos(V.hd) * V.sp * dt, nz = V.p[2] + Math.sin(V.hd) * V.sp * dt, h = oceanH(nx + Math.cos(V.hd) * 7, nz + Math.sin(V.hd) * 7);
  if (h > -1.6 - V.dep) { V.sp *= Math.exp(-3 * dt); V.aground = (V.aground || 0) + dt; } else { V.p[0] = nx; V.p[2] = nz; }
  if (K.sub) { const d = Math.min(V.deep, V.room === undefined ? 1e9 : V.room); V.dep += clamp(d - V.dep, -1.6 * dt, 1.6 * dt); }
  // a ship far off is moved a few times a second: nobody can see the difference
  if (V.dPl > 1500 && V.lag < .12) return;
  placeKin(sim, V, V.lag); V.lag = 0;
}
// what the captain wants, passed on to the drive and diving modules. Those would wake a sleeping ship, so it gets none
function orders(V) { const f = V.foe, on = !V.far && !V.sunk; f.thr = on ? V.thr : 0; f.helm = on ? V.helm : 0; f.depth = V.K.sub ? Math.min(V.deep, V.room === undefined ? 1e9 : V.room) : 0; f.tgt = V.tgt >= 0 ? V.tgt : undefined; }
function wakeShip(sim, V) {
  V.far = false; V.wakeT = sim.time; orders(V); sim.wake(V.sid); sim.settle[V.sid] = 0; sim.gfac[V.sid] = 1;
  for (const e of sim.engines) if (!e.ghost && sim.blocks[e.b].sid === V.sid) e.level = clamp(V.thr, e.type === 'marine' ? 0 : -1, 1);
}
function sleepShip(sim, V) { V.far = true; settleKin(sim, V); orders(V); sim.sleep(V.sid); V.lag = 0; V.sp = hyp(V.v[0], V.v[2]) * (V.v[0] * Math.cos(V.hd) + V.v[2] * Math.sin(V.hd) < 0 ? -1 : 1); }
function removeShip(sim, V) {
  for (const b of V.blocks) { const B = sim.blocks[b]; if (B.dead && B.invisible) continue; B.dead = true; B.invisible = true; for (let q = 0; q < 8; q++) sim.killNode(B.n[q]); }
  sim.awakeS[V.sid] = 0; sim.dirtyAct = true; sim.dirtyS = true; V.gone = true; const F = fleetOf(sim); F.by.delete(V.sid); F.ships = F.ships.filter(o => o !== V);
}
// where it is, which way it points, how it is doing
function pose(sim, V) {
  if (V.far) return;
  const o = Naval.body(sim, V.sid); if (!o) { V.live = 0; return; }
  const age = sim.time - o.t; for (let a = 0; a < 3; a++) { V.p[a] = o.c[a] + o.v[a] * age; V.v[a] = o.v[a]; } V.r = o.r; V.hi = o.hi; V.lo = o.lo;
  let b = V.ref; if (b === undefined || sim.blocks[b].dead) { b = V.helms.find(q => !sim.blocks[q].dead); if (b === undefined) b = V.blocks.find(q => !sim.blocks[q].dead && sim.blocks[q].sid === V.sid); V.ref = b; }
  if (b === undefined) return;
  sim.basis(b); const X = sim.bax, k = b * 9, h = Math.atan2(X[k + 2], X[k]);
  if (V.hdT !== undefined && sim.time > V.hdT) V.yr += (wrap(h - V.hd) / (sim.time - V.hdT) - V.yr) * .25; V.hdT = sim.time;
  V.hd = h; V.up = X[k + 4]; V.sp = V.v[0] * Math.cos(h) + V.v[2] * Math.sin(h); V.dep = Math.max(0, Sea.h(sim, V.p[0], V.p[2]) - V.p[1] + V.kin.y0f);
}
function health(sim, V) {
  let n = 0, f = 0, fn = 0; for (const b of V.blocks) { const B = sim.blocks[b]; if (B.dead) continue; n++; if (B.bt.wt || B.bt.vol > .5) { fn++; f += B.flood || 0; } }
  V.live = n / V.n0; V.flood = fn ? f / fn : 0;
}

// ---------- finding the way ----------
const cellAt = (x, z) => clamp((z + HALF) / MC | 0, 0, MN - 1) * MN + clamp((x + HALF) / MC | 0, 0, MN - 1);
// is a straight course deep enough? lim: the highest ground allowed under the keel
function clearLine(x0, z0, x1, z1, lim) {
  const L = hyp(x1 - x0, z1 - z0), n = Math.ceil(L / 18), a = cellAt(x0, z0);
  for (let k = 1; k <= n; k++) { const m = cellAt(x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n); if (CHART[m] > lim && m !== a) return false; }
  return true;
}
function openCell(m, lim) {   // the nearest square with enough water
  if (CHART[m] <= lim) return m; const i0 = m % MN, j0 = m / MN | 0;
  for (let r = 1; r < 14; r++) { let b = -1, bd = 1e9; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; const x = i0 + i, y = j0 + j; if (x < 0 || y < 0 || x >= MN || y >= MN) continue; const q = y * MN + x; if (CHART[q] <= lim && i * i + j * j < bd) { bd = i * i + j * j; b = q; } } if (b >= 0) return b; }
  return -1;
}
let gC = null, gF = null, gS = null, gen = 0;
// A* over the chart (32 m squares), keeping off the shallows where it can. Returns turning points, or null
function findPath(x0, z0, x1, z1, lim) {
  if (!H) bake(); const s = openCell(cellAt(x0, z0), lim), g = openCell(cellAt(x1, z1), lim); if (s < 0 || g < 0) return null;
  if (!gC) { gC = new Float32Array(MN * MN); gF = new Int32Array(MN * MN); gS = new Int32Array(MN * MN); } gen += 2;
  const gx = g % MN, gz = g / MN | 0, hp = [], hk = [];
  const push = (m, k) => { let i = hp.length; hp.push(m); hk.push(k); while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hp[i] = hp[p]; hk[i] = hk[p]; i = p; } hp[i] = m; hk[i] = k; };
  const pop = () => { const r = hp[0], m = hp.pop(), k = hk.pop(), n = hp.length; if (n) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hp[i] = hp[c]; hk[i] = hk[c]; i = c; } hp[i] = m; hk[i] = k; } return r; };
  gC[s] = 0; gS[s] = gen; gF[s] = -1; push(s, 0); let found = false;
  while (hp.length) {
    const m = pop(); if (gS[m] === gen + 1) continue; gS[m] = gen + 1; if (m === g) { found = true; break; }
    const i = m % MN, j = m / MN | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue; const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= MN || b >= MN) continue; const q = b * MN + a; if (CHART[q] > lim || gS[q] === gen + 1) continue;
      if (di && dj && (CHART[j * MN + a] > lim || CHART[b * MN + i] > lim)) continue;
      let c = gC[m] + (di && dj ? 1.414 : 1); if (a && b && a < MN - 1 && b < MN - 1 && (CHART[q - 1] > lim || CHART[q + 1] > lim || CHART[q - MN] > lim || CHART[q + MN] > lim)) c += 1.6;
      if (gS[q] === gen && gC[q] <= c) continue; gC[q] = c; gS[q] = gen; gF[q] = m; const dx = Math.abs(a - gx), dz = Math.abs(b - gz); push(q, c + Math.max(dx, dz) + .414 * Math.min(dx, dz));
    }
  }
  if (!found) return null;
  const P = []; for (let m = g; m >= 0; m = gF[m]) P.push([(m % MN + .5) * MC - HALF, ((m / MN | 0) + .5) * MC - HALF]); P.reverse();
  const out = []; let a = 0; while (a < P.length - 1) { let b = P.length - 1; while (b > a + 1 && !clearLine(P[a][0], P[a][1], P[b][0], P[b][1], lim)) b = b - a > 24 ? a + ((b - a) * .7 | 0) : b - 1; out.push(P[b]); a = b; }
  if (g === cellAt(x1, z1) && out.length) out[out.length - 1] = [x1, z1];
  return out;
}
const keelLim = V => V.K.sub && V.dep + V.deep > 6 ? -Math.max(10, Math.min(24, V.deep * .5 + 9)) : -4;
// the heading that takes it to (x, z), round any land
function course(F, V, x, z) {
  const lim = keelLim(V), px = V.p[0], pz = V.p[2];
  if (clearLine(px, pz, x, z, lim)) { V.path = null; return Math.atan2(z - pz, x - px); }
  const now = V.now; let R = V.path;
  if ((!R || hyp(R.x - x, R.z - z) > 160 || now - R.t > 14) && now >= F.routeT && !(V.noWay > now)) {
    F.routeT = now + .05; const L = findPath(px, pz, x, z, lim); R = V.path = L && L.length ? {L, i: 0, x, z, t: now} : null; if (!R) V.noWay = now + 5;
  }
  if (!R) return Math.atan2(z - pz, x - px);
  while (R.i < R.L.length - 1 && (hyp(R.L[R.i][0] - px, R.L[R.i][1] - pz) < 26 || clearLine(px, pz, R.L[R.i + 1][0], R.L[R.i + 1][1], lim))) R.i++;
  const q = R.L[R.i]; return Math.atan2(q[1] - pz, q[0] - px);
}
// the helm, every frame: hold the heading asked for, but never run onto the ground or into another ship
function steer(sim, F, V, dt) {
  let hd = V.want === undefined ? V.hd : V.want, thr = V.wthr || 0; const v = Math.max(2, Math.abs(V.sp)), x = V.p[0], z = V.p[2], lim = V.K.sub ? -V.dep - (V.dep > 5 ? 7 : 3.5) : -2.6;
  if ((V.lookT = (V.lookT || 0) - dt) <= 0) {
    V.lookT = .3; V.shy = 0; V.slow = 1;
    if (V.K.sub) { let g = -1e9; for (const d of [0, 25, 55, 90]) g = Math.max(g, oceanH(x + Math.cos(V.hd) * d, z + Math.sin(V.hd) * d)); V.room = Math.max(0, -g - 8); }   // no deeper than the bottom ahead allows
    const free = (a, L) => { for (let d = 14; d <= L; d += 9) if (oceanH(x + Math.cos(a) * d, z + Math.sin(a) * d) > lim) return d; return 1e9; };
    const L = 30 + v * 6, a = free(V.hd, L), b = a < 1e9 || free(hd, L * .6) < 1e9;
    if (b && !V.moor) {   // pick the clear way nearest the heading wanted
      let best = 0, bs = -1e9; for (let k = 0; k <= 8; k++) for (const s of k ? [1, -1] : [1]) { const q = hd + s * k * .35, f = Math.min(L, free(q, L)), w = f - Math.abs(wrap(q - hd)) * 9 - Math.abs(wrap(q - V.hd)) * 7; if (w > bs) { bs = w; best = s * k * .35; } }
      V.shy = best || 1e-3; if (a < v * 3 + 16) V.slow = .45; if (a < 18) V.slow = -.5;
    }
  }
  if (V.shy) hd += V.shy;
  // keep clear of other ships (unless ramming one)
  let bias = 0; for (const U of F.ships) { if (U === V || U.sunk && U.dep > 8 || U.sid === V.ramT) continue; bias += dodge(V, U.p, U.v, (V.r || 7) + (U.r || 7) + 12); }
  if (V.ramT !== sim.player) bias += dodge(V, sim.com, sim.vel, (V.r || 7) + (sim.vrad || 6) + 12);
  if (bias) hd += clamp(bias, -1.1, 1.1);
  const e = wrap(hd - V.hd);
  if (V.stuckT > sim.time) { V.thr = -.8; V.helm = V.stuckS || 1; return; }
  // no way on for a while with the engines ahead: aground, so back off
  if (!V.far && thr > .3 && Math.abs(V.sp) < .6 && sim.time - V.wakeT > 6) { V.still = (V.still || 0) + dt; if (V.still > 7) { V.still = 0; V.stuckT = sim.time + 6; V.stuckS = Math.random() < .5 ? 1 : -1; } } else V.still = 0;
  if (V.far && V.aground > 4) { V.aground = 0; V.stuckT = sim.time + 5; V.stuckS = e > 0 ? -1 : 1; }
  V.helm = clamp(e * 1.7 - V.yr * 1.5, -1, 1); V.thr = V.slow < 1 ? Math.min(thr, V.slow) : thr;
}
function dodge(V, p, v, r) {
  const dx = p[0] - V.p[0], dz = p[2] - V.p[2], d = hyp(dx, dz); if (d > 160 + r) return 0;
  if (V.K.sub && Math.abs(p[1] - V.p[1]) > 9) return 0;
  const ux = v[0] - V.v[0], uz = v[2] - V.v[2], u2 = ux * ux + uz * uz, t = u2 > .2 ? clamp(-(dx * ux + dz * uz) / u2, 0, 14) : 0, mx = dx + ux * t, mz = dz + uz * t, m = hyp(mx, mz); if (m > r) return 0;
  const s = Math.cos(V.hd) * dz - Math.sin(V.hd) * dx;   // + it's off to the right
  return (s > 0 ? -1 : 1) * (1 - m / r + .25) * 1.5;
}

// ---------- what they know ----------
const sideOf = (sim, sid) => sid === sim.player ? 0 : sim.structs[sid] && sim.structs[sid].foe ? sim.structs[sid].foe.side : -1;
// who doesn't shoot whom (the torpedo module asks)
Naval.friendly = (sim, a, b) => { const x = sideOf(sim, a), y = sideOf(sim, b); return a === b || (x >= 0 && x === y); };
const under = (sim, sid) => { const F = fleetOf(sim), V = F && F.by.get(sid); return V && V.far ? V.dep > 3 : Naval.submerged(sim, sid); };
function landBetween(a, b, y) { const L = hyp(b[0] - a[0], b[2] - a[2]), n = Math.min(60, Math.ceil(L / 28)); for (let k = 1; k < n; k++) { const f = k / n; if (oceanH(a[0] + (b[0] - a[0]) * f, a[2] + (b[2] - a[2]) * f) > y + (a[1] + (b[1] - a[1]) * f) * .5) return true; } return false; }
const posOf = (sim, sid) => { const F = fleetOf(sim), V = F && F.by.get(sid); if (V) return V; const o = sid === sim.player ? {p: sim.com, v: sim.vel} : null; if (o) return o; const q = Naval.body(sim, sid); return q && {p: q.c, v: q.v}; };
// 0..1: how well one ship can make out another. The sensors module decides (cloaks, silence, islands, jamming); without it,
// plain distance and a clear line of sight
function sees(sim, a, b) {
  if (Naval.canDetect) { try { return clamp(+Naval.canDetect(sim, a, b) || 0, 0, 1); } catch (e) { Naval.oops('canDetect', e); } }
  const A = posOf(sim, a), B = posOf(sim, b); if (!A || !B) return 0; const d = hyp(A.p[0] - B.p[0], A.p[2] - B.p[2]), R = under(sim, b) ? 240 : 1300;
  return d > R || landBetween(A.p, B.p, 4) ? 0 : 1 - d / R * .8;
}
function report(sim, F, side, sid, p, v, q, by) { const T = F.track[side], o = T.get(sid) || {sid, first: sim.time}; o.p = p.slice(); o.v = v.slice(); o.t = sim.time; o.q = q; o.by = by; o.sub = under(sim, sid); T.set(sid, o); return o; }
function sense(sim, F, V, gap) {
  if (V.side === 1) lookFor(sim, F, V, sim.player, gap);
  for (const U of F.ships) if (U.side !== V.side && !U.sunk && !U.K.fixed) lookFor(sim, F, V, U.sid, gap);
}
function lookFor(sim, F, V, sid, gap) {
  const P = posOf(sim, sid); if (!P || (sid === sim.player && F.lost)) return; const d = hyp(P.p[0] - V.p[0], P.p[2] - V.p[2]); let k = V.seen.get(sid); if (!k) V.seen.set(sid, k = {a: 0, t: -99});
  const q = d > 5200 ? 0 : sees(sim, V.sid, sid) * F.diff.see, held = sim.time - k.t < 4;
  k.a = q > .03 ? Math.min(1.2, k.a + q * gap * 1.7) : Math.max(0, k.a - gap * .4);
  // a contact firms up over a moment, sooner the clearer it is; once held it's kept by a weaker one
  if (q > .03 && (k.a >= 1 || (held && q > .06))) { k.t = sim.time; const e = (1 - Math.min(1, q)) * Math.min(60, d * .06), a = Math.random() * 6.283; report(sim, F, V.side, sid, [P.p[0] + Math.cos(a) * e, P.p[1], P.p[2] + Math.sin(a) * e], P.v, q, V.sid); }
}
// a ship that is hit without knowing by whom has a rough idea of where it came from
function alarm(sim, F, V, sid) {
  const T = F.track[V.side].get(sid); if (T && sim.time - T.t < 6) return; const P = posOf(sim, sid); if (!P) return;
  const e = 60 + 90 * Math.random(), a = Math.random() * 6.283, o = report(sim, F, V.side, sid, [P.p[0] + Math.cos(a) * e, P.p[1], P.p[2] + Math.sin(a) * e], [0, 0, 0], .2, V.sid); o.t = sim.time - 5; o.rough = true;
}

// ---------- captains ----------
const pointAt = (p, a, d) => [p[0] + Math.cos(a) * d, p[2] + Math.sin(a) * d];
function chooseTarget(sim, F, V) {
  let best = null, bs = -1e9;
  for (const T of F.track[V.side].values()) {
    const age = sim.time - T.t, d = hyp(T.p[0] - V.p[0], T.p[2] - V.p[2]); if (age > 75 || d > 2600) continue;
    const U = F.by.get(T.sid); if ((U && U.sunk) || (T.sid === sim.player && F.lost)) { F.track[V.side].delete(T.sid); continue; }
    let s = -d / 600 - age / 12 + (T.sid === V.tgt ? .6 : 0); if (V.K.role === 'hunt' && T.sub) s += 2; if (U && U.kind === 'cargo') s += V.orders.raider ? 1.6 : .2; if (T.sub && !canSub(V)) s -= 2.5;
    if (s > bs) { bs = s; best = T; }
  }
  return best;
}
const canSub = V => V.K.role === 'hunt' || V.kind === 'destroyer' || V.K.sub;
function setState(V, s, t) { if (V.state !== s) { V.state = s; V.stT = t; V.shots = 0; } }
function think(sim, F, V) {
  const t = sim.time, K = V.K; V.ramT = -1; V.moor = false;
  const T = chooseTarget(sim, F, V); V.trk = T; V.tgt = T && t - T.t < 6 ? T.sid : -1;
  const age = T ? t - T.t : 1e9, bad = V.flood > .28 || V.live < .6;
  if (K.fixed) { setState(V, age < 4 ? 'attack' : 'watch', t); return; }
  if (dodgeTorps(sim, F, V)) return;
  if (bad && !K.boss && K.role !== 'cargo' && !V.orders.stand) { setState(V, 'retreat', t); return retreat(sim, F, V, T); }
  if (K.role === 'cargo' || V.orders.lane) return lane(sim, F, V);
  if (V.orders.moor && !F.alarm) { V.moor = true; V.wthr = 0; V.want = V.orders.moor[2]; setState(V, 'moored', t); return; }
  if (T && age < 4) { setState(V, 'attack', t); return attack(sim, F, V, T); }
  if (T) { setState(V, 'search', t); return search(sim, F, V, T, age); }
  setState(V, 'patrol', t); patrol(sim, F, V);
}
function go(F, V, x, z, thr) { V.want = course(F, V, clamp(x, -HALF + 90, HALF - 90), clamp(z, -HALF + 90, HALF - 90)); V.wthr = thr; }
function patrol(sim, F, V) {
  const O = V.orders; V.deep = V.K.sub ? 26 : 0;
  if (O.guard !== undefined) { const U = F.by.get(O.guard); if (U && !U.sunk) { const a = U.hd + (O.at || .8), q = pointAt(U.p, a, 70), d = hyp(q[0] - V.p[0], q[1] - V.p[2]); if (d < 24) { V.want = U.hd; V.wthr = clamp(U.sp / V.K.v, .1, 1); } else go(F, V, q[0] + U.v[0] * 5, q[1] + U.v[2] * 5, clamp(U.sp / V.K.v + d / 90, .3, 1)); return; } }
  if (O.beat) { const q = O.beat[V.leg = (V.leg || 0) % O.beat.length]; if (hyp(q[0] - V.p[0], q[1] - V.p[2]) < 45) V.leg++; go(F, V, q[0], q[1], .55); return; }
  // no contact: work towards where the enemy is thought to be, which is only ever roughly right
  if (!V.idea || sim.time > V.idea.t || hyp(V.idea.x - V.p[0], V.idea.z - V.p[2]) < 60) {
    const c = V.side === 1 ? sim.com : V.p, r = 240 + 420 * Math.random(), a = Math.random() * 6.283; V.idea = {x: c[0] + Math.cos(a) * r, z: c[2] + Math.sin(a) * r, t: sim.time + 40 + Math.random() * 20};
  }
  go(F, V, V.idea.x, V.idea.z, V.K.sub ? .55 : .75);
}
function search(sim, F, V, T, age) {
  // where it could have got to by now; then round and round, wider each time
  const cx = T.p[0] + T.v[0] * Math.min(age, 14), cz = T.p[2] + T.v[2] * Math.min(age, 14), d = hyp(cx - V.p[0], cz - V.p[2]), hunt = V.K.role === 'hunt', R = (hunt ? 34 : 90) + age * (hunt ? 2.2 : 5);
  V.deep = V.K.sub ? 34 : 0;
  if (d > R + 70) go(F, V, cx, cz, V.K.sub ? .6 : 1);
  else { const a = Math.atan2(V.p[2] - cz, V.p[0] - cx) + V.side2 * .7; go(F, V, cx + Math.cos(a) * R, cz + Math.sin(a) * R, V.K.sub ? .4 : .7); }
  // a hunter with a lost submarine under it drops charges where it last was, on a guess
  if (hunt && T.sub && age < 45 && d < R + 25 && sim.time > (V.guessT || 0)) { V.guessT = sim.time + 3.5 + Math.random() * 3; shootDepth(sim, F, V, T, true); }
}
function retreat(sim, F, V, T) {
  const h = F.home && F.home[V.side]; V.deep = V.K.sub ? 45 : 0; if (V.K.sub && V.flood > .3) V.deep = 0;
  if (h && (!T || hyp(h[0] - T.p[0], h[1] - T.p[2]) > 500)) { if (hyp(h[0] - V.p[0], h[1] - V.p[2]) < 80) { V.wthr = 0; return; } go(F, V, h[0], h[1], 1); return; }
  const a = T ? Math.atan2(V.p[2] - T.p[2], V.p[0] - T.p[0]) : V.hd, q = pointAt(V.p, a, 500); go(F, V, q[0], q[1], 1);
}
function lane(sim, F, V) {
  const L = V.orders.lane; setState(V, 'convoy', sim.time); if (!L) { V.wthr = 0; return; }
  const i = V.leg || 0; if (i >= L.length) { V.arrived = true; V.wthr = 0; V.moor = true; return; }
  const q = L[i], d = hyp(q[0] - V.p[0], q[1] - V.p[2]); if (d < 60) { V.leg = i + 1; return; }
  // the ones behind close up, the leader waits a little
  const U = V.orders.follow !== undefined && F.by.get(V.orders.follow); let thr = .85;
  if (U && !U.sunk) { const g = hyp(U.p[0] - V.p[0], U.p[2] - V.p[2]); thr = clamp(.85 + (g - 75) / 90, .25, 1); }
  go(F, V, q[0], q[1], thr);
}
// coming at it: turn to run along the torpedo's own track, whichever way is less of a turn
// (the sensors module drops the decoys)
function dodgeTorps(sim, F, V) {
  if (V.evade && sim.time < V.evade.t) { V.want = V.evade.hd; V.wthr = 1; return true; } V.evade = null;
  if (V.moor || V.orders.moor && !F.alarm) return false;
  const L = Naval.torps ? Naval.torps(sim) : []; let b = null, bd = 330;
  for (const T of L) {
    if (!T || !T.p || !T.v || sideOf(sim, T.sid) === V.side) continue; const dx = V.p[0] - T.p[0], dz = V.p[2] - T.p[2], d = hyp(dx, dz), s = hyp(T.v[0], T.v[2]); if (d > bd || s < 2) continue;
    if ((dx * T.v[0] + dz * T.v[2]) / (d * s) < .86 && T.tgt !== V.sid) continue; bd = d; b = T;
  }
  if (!b) return false;
  if (V.torpId !== b.id) { V.torpId = b.id; V.heard = Math.random() < (F.diff === DIFF.easy ? .45 : F.diff === DIFF.hard ? .95 : .75) ? sim.time + .4 + Math.random() * 1.4 : 1e9; }   // not everyone is listening
  if (sim.time < V.heard) return false;
  const a = Math.atan2(b.v[2], b.v[0]), k = bd < 130 || Math.abs(wrap(a - V.hd)) < Math.PI / 2 ? a : a + Math.PI;
  V.evade = {hd: wrap(k + (Math.random() - .5) * .3), t: sim.time + 5}; if (V.K.sub) V.deep = Math.min(140, V.dep + 25);
  setState(V, 'evade', sim.time); V.want = V.evade.hd; V.wthr = 1; return true;
}
// where a target will be when something of speed s gets there
function lead(V, T, s) { let x = T.p[0], z = T.p[2]; for (let k = 0; k < 3; k++) { const t = hyp(x - V.p[0], z - V.p[2]) / s; x = T.p[0] + T.v[0] * t; z = T.p[2] + T.v[2] * t; } return [x, T.p[1], z]; }
function ring(F, V, T, R, thr) {   // broadside on, holding a distance
  const b = Math.atan2(T.p[2] - V.p[2], T.p[0] - V.p[0]), d = hyp(T.p[0] - V.p[0], T.p[2] - V.p[2]);
  if (V.now > (V.flipT || 0)) { V.flipT = V.now + 16 + Math.random() * 18; if (Math.abs(wrap(V.hd - b)) > .5) V.side2 = wrap(V.hd - b) > 0 ? 1 : -1; }
  const a = b + V.side2 * (Math.PI / 2 - clamp((d - R) / R * 1.6, -.6, 1.15)), q = pointAt(V.p, a, 130);
  if (CHART[cellAt(q[0], q[1])] > -4) V.side2 = -V.side2, V.flipT = V.now + 12;
  go(F, V, q[0], q[1], thr);
}
function attack(sim, F, V, T) {
  const K = V.K, t = sim.time, d = hyp(T.p[0] - V.p[0], T.p[2] - V.p[2]), role = K.role;
  if (role === 'sub') return stalk(sim, F, V, T, d);
  if (T.sub && !canSub(V)) { const q = pointAt(V.p, Math.atan2(V.p[2] - T.p[2], V.p[0] - T.p[0]) + V.side2 * .7, 300); return go(F, V, q[0], q[1], 1); }   // nothing to hit it with: keep away
  if (T.sub) {   // run over it, turn, run over it again
    const L = lead(V, T, Math.max(5, V.sp)); if (d < 26) V.over = t; if (t - (V.over || -99) < 7) { V.want = V.hd; V.wthr = 1; } else go(F, V, L[0], L[2], d > 160 ? 1 : .8); return;
  }
  if (role === 'torp') {   // run in, let go at the right moment, run out
    if (V.outT > t) { const q = pointAt(V.p, Math.atan2(V.p[2] - T.p[2], V.p[0] - T.p[0]) + V.side2 * .8, 300); return go(F, V, q[0], q[1], 1); }
    const L = lead(V, T, 25); if (d < 130) { V.outT = t + 13; V.side2 = -V.side2; } return go(F, V, L[0], L[2], d > 500 ? 1 : .8);
  }
  if (role === 'ram') { V.ramT = T.sid; const L = lead(V, T, Math.max(5, V.sp)); return go(F, V, L[0], L[2], 1); }
  if (role === 'mine') {   // cut across its bows and leave mines there
    const s = hyp(T.v[0], T.v[2]), a = s > 1.5 ? Math.atan2(T.v[2], T.v[0]) : Math.atan2(V.p[2] - T.p[2], V.p[0] - T.p[0]), q = [T.p[0] + Math.cos(a) * 190, T.p[2] + Math.sin(a) * 190], e = hyp(q[0] - V.p[0], q[1] - V.p[2]);
    if (d < 420 && e < 230) { V.laying = true; const w = pointAt(V.p, a + V.side2 * 1.57, 200); if (e < 50) V.side2 = -V.side2; return go(F, V, w[0], w[1], 1); } V.laying = false; return ring(F, V, T, 260, 1);
  }
  if (role === 'hunt') return ring(F, V, T, 220, .9);
  ring(F, V, T, d < K.ring * 2.2 ? K.ring : K.ring * .9, K.boss ? .8 : .9);
}
// submarines: come up on the bow quarter slowly and deep, turn the tubes on, fire, then go quiet and deeper and slip away
function stalk(sim, F, V, T, d) {
  const t = sim.time; if (V.quietT > t) { V.deep = 62; const q = pointAt(V.p, V.quietH, 260); return go(F, V, q[0], q[1], .22); }
  const L = lead(V, T, 25), b = Math.atan2(L[2] - V.p[2], L[0] - V.p[0]);
  if (d > 560) { V.deep = 30; const s = hyp(T.v[0], T.v[2]), h = s > 2 ? Math.atan2(T.v[2], T.v[0]) : b + Math.PI, q = [T.p[0] + Math.cos(h) * 320, T.p[2] + Math.sin(h) * 320]; return go(F, V, q[0], q[1], d > 1100 ? .8 : .5); }
  V.deep = 14; V.want = b; V.wthr = d < 140 ? .15 : .35;
}

// ---------- gunnery ----------
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15;
function friendAhead(sim, F, V, p, d, L) {   // one of its own in the line of fire
  const chk = (q, r) => { const x = q[0] - p[0], z = q[2] - p[2], t = x * d[0] + z * d[2]; return t > 4 && t < L + 20 && Math.abs(x * d[2] - z * d[0]) < r + 5; };
  for (const U of F.ships) if (U !== V && U.side === V.side && !(U.sunk && U.dep > 6) && chk(U.p, U.r || 7)) return true;
  return V.side === 0 && chk(sim.com, sim.vrad || 6);
}
function gunnery(sim, F, V, dt) {
  const T = V.trk, t = sim.time; if (!T || F.hold || t - T.t > 2.5 || V.state === 'moored' || V.sunk || sim.structs[V.sid].empT > 0) return;
  const d = hyp(T.p[0] - V.p[0], T.p[2] - V.p[2]), age = t - T.t, D = F.diff, air = T.p[1] > 14 && !T.sub;
  if (t > V.losT || V.losT === undefined) { V.losT = t + .8; V.los = !landBetween([V.p[0], V.p[1] + 3, V.p[2]], [T.p[0], Math.max(2, T.p[1]), T.p[2]], 1.5); }
  if (t > V.errT) { V.errT = t + 1.4 + Math.random(); const e = d * D.aim * (.55 + .8 * Math.exp(-V.shots / 7)) * (1 + hyp(T.v[0], T.v[2]) / 16) + 1.2; V.err = [gauss() * e, gauss() * e * .35, gauss() * e]; }
  const tp = [T.p[0] + T.v[0] * age, T.p[1], T.p[2] + T.v[2] * age];
  for (const b of V.wpn) {
    const B = sim.blocks[b]; if (B.dead || B.sid !== V.sid) continue; const w = B.bt.wpn, W = Naval.weapons[w], cd = V.cd.get(b) || 0; if (cd > t && !(W && W.hold)) continue;
    if (w === 'auto') {   // the game's own autocannon: short bursts
      if (T.sub || d > 620 || !V.los) continue; if ((B.bst2 = (B.bst2 || 0)) <= 0) B.bst2 = 9 + Math.random() * 8 | 0;
      const dir = aimAt(sim, b, tp, T.v, WPN.auto.spd, V.err); sim.basis(b); const a = sim.localDir(b, ...DIRS[B.rot], [0, 0, 0]); if (a[0] * dir[0] + a[1] * dir[1] + a[2] * dir[2] < -.2 || friendAhead(sim, F, V, V.p, dir, d)) continue;
      B.aim = dir; sim.fireAuto(b); V.shots += .1; V.cd.set(b, t + (--B.bst2 > 0 ? .13 : (1.6 + Math.random()) * D.cd)); continue;
    }
    if (!W || !W.fire) continue; const R = W.range || 600;
    if (W.kind === 'depth') { if (T.sub) shootDepth(sim, F, V, T, false, b); continue; }
    if (W.kind === 'mine') { if (V.laying && t > (V.mineT || 0) && (V.mines = V.mines || 0) < 10 && !F.ships.some(U => U !== V && U.side === V.side && !U.sunk && hyp(U.p[0] - V.p[0], U.p[2] - V.p[2]) < 90)) if (W.fire(sim, b, {})) { V.mines++; V.mineT = t + 3.2; } continue; }
    if (W.kind === 'torpedo') { shootTorp(sim, F, V, T, b, W, d); continue; }
    if (W.kind === 'missile') {
      if (w === 'sam' ? !air : air || T.sub || d < 260) continue; if (d > R * .9 || t < (V.misT || 0) || t - T.first < 4) continue;
      if (W.fire(sim, b, {dir: v3n([tp[0] - V.p[0], 20, tp[2] - V.p[2]]), tgt: T.sid, at: tp})) { V.misT = t + 11 * D.cd; V.cd.set(b, t + 24 * D.cd); } continue;
    }
    // guns, jets of fire and water, harpoons
    if (d > R * .95 || !V.los || (T.sub && w !== 'lance') || w === 'ciws') continue;
    const at = [tp[0] + V.err[0], tp[1] + V.err[1], tp[2] + V.err[2]], s = W.spd || W.speed || (w === 'bigturret' ? 255 : w === 'broad' ? 240 : w === 'deckgun' ? 440 : 300), tof = d / s; at[0] += T.v[0] * tof; at[2] += T.v[2] * tof;
    const dir = v3n([at[0] - V.p[0], at[1] - V.p[1] + .5 * sim.g * tof * tof, at[2] - V.p[2]]);
    if (friendAhead(sim, F, V, V.p, dir, d)) continue;
    const ar = Naval.dir(sim, b), flat = (ar[0] * dir[0] + ar[2] * dir[2]) / (hyp(ar[0], ar[2]) || 1); if (!B.bt.turret && flat < .985) continue;
    if (W.fire(sim, b, {dir, at, tgt: W.hold ? T.sid : undefined, v: T.v})) { V.shots++; V.cd.set(b, t + (W.hold ? 0 : (D.cd - 1) * 2.5 * (.6 + Math.random() * .8) + .05)); }
  }
}
function aimAt(sim, b, p, v, s, e) {
  const c = Naval.pos(sim, b), u = sim.blockVel(b, [0, 0, 0]); let x = p[0] + e[0], y = p[1] + e[1], z = p[2] + e[2];
  for (let k = 0; k < 2; k++) { const t = hyp(x - c[0], y - c[1], z - c[2]) / s; x = p[0] + e[0] + (v[0] - u[0]) * t; y = p[1] + e[1] + .5 * sim.g * t * t; z = p[2] + e[2] + (v[2] - u[2]) * t; }
  return v3n([x - c[0], y - c[1], z - c[2]]);
}
function shootTorp(sim, F, V, T, b, W, d) {
  const t = sim.time, B = sim.blocks[b]; if (d > (W.range || 700) * .92 || d < 55 || t < (V.torpT || 0) || T.p[1] > 6) return;
  if (T.sub && !V.K.sub && B.bt.wpn !== 'dtorp') return;
  let n = 0; for (const o of Naval.torps ? Naval.torps(sim) : []) if (o.sid === V.sid) n++; if (n >= (B.bt.wpn === 'dtorp' ? 1 : F.diff.torps)) return;
  const at = lead(V, T, 25), dir = v3n([at[0] - V.p[0], 0, at[2] - V.p[2]]), ar = B.bt.turret ? dir : Naval.dir(sim, b); if (ar[0] * dir[0] + ar[2] * dir[2] < .93) return;
  if (friendAhead(sim, F, V, V.p, dir, d) || landBetween([V.p[0], 0, V.p[2]], [T.p[0], 0, T.p[2]], -3)) return;
  if (!W.fire(sim, b, {dir, tgt: T.sid, at})) { V.torpT = t + 1; return; }
  V.shots++; V.fired = (V.fired || 0) + 1; V.torpT = t + (V.fired % 2 ? 1.6 : 9 * F.diff.cd);
  if (V.K.role === 'torp' && !(V.fired % 2)) { V.outT = t + 14; V.side2 = -V.side2; }
  if (V.K.sub && !(V.fired % 2)) { V.quietT = t + 26 + Math.random() * 10; V.quietH = V.hd + (Math.random() < .5 ? 1 : -1) * (1.4 + Math.random()); }
}
function shootDepth(sim, F, V, T, guess, only) {
  const t = sim.time; if (F.hold) return; const x = T.p[0] - V.p[0], z = T.p[2] - V.p[2], d = hyp(x, z), a = Math.atan2(z, x);
  for (const b of V.wpn) {
    if (only !== undefined && b !== only) continue; const B = sim.blocks[b], w = B.bt.wpn, W = Naval.weapons[w]; if (B.dead || !W || W.kind !== 'depth' || (V.cd.get(b) || 0) > t) continue;
    const off = Math.abs(wrap(a - V.hd)); let ok = false;
    if (w === 'dcrack') ok = guess || d < 30; else if (w === 'dcgun') ok = guess ? Math.random() < .6 : d < 62 && Math.abs(off - 1.57) < .9; else if (w === 'hedge') ok = d > 24 && d < 78 && off < .4; else if (w === 'asroc') ok = !guess && d > 160 && d < 850;
    if (ok && W.fire(sim, b, {dir: v3n([x, 0, z]), tgt: guess ? undefined : T.sid, at: T.p})) { V.shots++; V.cd.set(b, t + (guess ? .3 : (F.diff.cd - .6) * (w === 'dcrack' ? 1.2 : 3))); if (guess) return; }
  }
}

// ---------- who hit whom, and going down ----------
const esc = t => String(t).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const LAB = 'foe:';
const called = V => V.K.fixed ? 'a coastal gun' : 'the ' + V.K.n + ' ' + V.name;
function feed(html, mine) { const box = document.getElementById('feed'); if (!box) return; const d = document.createElement('div'); if (mine) d.className = 'me'; d.innerHTML = html; d.dataset.t = performance.now(); box.appendChild(d); while (box.children.length > 5) box.removeChild(box.firstChild); }
function hitBy(sim, F, V, src) {
  if (V.sunk) return; const s = src && src.sid >= 0 ? src.sid : src && src.sid === undefined ? sim.player : -1; if (s === V.sid) return;
  V.hitT = sim.time; if (s >= 0) V.hit = {sid: s, k: (src && src.k) || '', t: sim.time, U: F.by.get(s)};
  if (s >= 0 && sideOf(sim, s) !== V.side && sideOf(sim, s) >= 0) { if (!(V.alT > sim.time)) { V.alT = sim.time + 3; alarm(sim, F, V, s); F.alarm = F.alarm || V.side === 1; } }
}
// a hit on you from one of them is put down to that ship, for the 'wrecked by' line
function blame(sim, F, src) { const L = sim.lastHit, V = src && F.by.get(src.sid); if (V && L && L.t === sim.time) { L.by = LAB + called(V); L.k = src.k || L.k; } }
{ const hurt0 = Sim.prototype.hurt, boom0 = Sim.prototype.explode;
  Sim.prototype.hurt = function (b, amt, src) {
    const F = this.nav && this.nav.battle; if (!F || !(amt > 0)) return hurt0.call(this, b, amt, src);
    const B = this.blocks[b], V = B && F.by.get(B.sid); if (V) hitBy(this, F, V, src); hurt0.call(this, b, amt, src); if (B && B.sid === this.player) blame(this, F, src);
  };
  Sim.prototype.explode = function (x, y, z, R, S, src) {
    const F = this.nav && this.nav.battle; if (F) for (const V of F.ships) if (hyp(V.p[0] - x, V.p[1] - y, V.p[2] - z) < R + (V.r || 7) + 1) hitBy(this, F, V, src);
    boom0.call(this, x, y, z, R, S, src); if (F) blame(this, F, src);
  }; }
Naval.on('boot', () => { const n = Net.nameOf; Net.nameOf = function (l) { return typeof l === 'string' && l.startsWith(LAB) ? l.slice(LAB.length) : n.call(this, l); }; });

function sinkCheck(sim, F, V, gap) {
  const S = sim.structs[V.sid]; health(sim, V); let why = '';
  if (V.live < .42) why = 'broken up';
  else if (V.helms.length && V.helms.every(b => sim.blocks[b].dead)) why = 'bridge destroyed';
  else if (V.K.fixed) { if (V.wpn.every(b => sim.blocks[b].dead)) why = 'gun destroyed'; }
  else if (S.sunk) why = 'flooded';
  else if (!V.far) {
    const awash = V.hi < Sea.h(sim, V.p[0], V.p[2]) - .5; V.awash = awash && (!V.K.sub || V.flood > .45 || (V.dep > V.deep + 30 && S.sinking)) ? (V.awash || 0) + gap : 0; V.roll = V.up < -.1 ? (V.roll || 0) + gap : 0;
    if (V.awash > 2.5) why = 'flooded'; else if (V.roll > 9) why = 'capsized';
  }
  if (why) sink(sim, F, V, why);
}
function sink(sim, F, V, why) {
  V.sunk = true; V.sunkT = sim.time; V.why = why; V.tgt = -1; F.fell.push(V); for (const T of F.track) T.delete(V.sid);
  if (V.far && !V.K.fixed) wakeShip(sim, V); orders(V); V.foe.auto = false;
  const h = V.hit && sim.time - V.hit.t < 150 ? V.hit : null, me = !!h && h.sid === sim.player; V.mine = me;
  if (!V.K.fixed) {   // open her up: she goes down whatever is left of her
    if (Naval.floodAt) { const L = V.blocks.filter(b => !sim.blocks[b].dead && (sim.blocks[b].bt.hull || sim.blocks[b].bt.wt)); for (let k = 0; k < L.length; k += 3) try { Naval.floodAt(sim, L[k], 1); } catch (e) { Naval.oops('floodAt', e); } }
    Naval.emit(sim, 'sinking', V.p, {sid: V.sid});
  }
  if (Naval.app && Naval.app.sim === sim) {
    const k = h && h.k ? h.k : why, who = me ? '<b>You</b>' : h && h.U ? esc(called(h.U)).replace(/^./, c => c.toUpperCase()) : '', nm = V.K.fixed ? 'a coastal gun' : 'the ' + esc(V.K.n) + ' <b>' + esc(V.name) + '</b>';
    feed(who ? who + (V.K.fixed ? ' knocked out ' : ' sank ') + nm + ' · ' + esc(k) : nm.replace(/^t/, 'T') + ' was lost · ' + esc(why), me); if (me) Sound.beep(1560, .2);
  }
  if (G && G.sim === sim) sunkInGame(sim, F, V, me);
}

// ---------- every frame ----------
function fleetFrame(sim, F, dt) {
  const t = sim.time, c = sim.com;
  for (const V of F.ships) { V.now = t; if (!V.far && !V.K.fixed) { if (!sim.awakeS[V.sid] && !V.sunk) sim.wake(V.sid); pose(sim, V); sim.sleepT[V.sid] = 0; } V.dPl = hyp(V.p[0] - c[0], V.p[2] - c[2]); }
  // which are real and which are moved simply: the nearest first, up to the block budget
  if ((F.budT = (F.budT || 0) - dt) <= 0) {
    F.budT = .4; let n = 0;
    for (const V of F.ships.slice().sort((a, b) => (b.sunk - a.sunk) || a.dPl - (a.far ? 0 : 60) - b.dPl + (b.far ? 0 : 60))) {
      if (V.K.fixed) { if (sim.awakeS[V.sid]) n += V.n0; continue; }
      if (V.sunk) { if (V.dep > 26 && V.dPl > 130 && t - V.sunkT > 12 || t - V.sunkT > 70 && V.dPl > 160) removeShip(sim, V); else if (t - V.sunkT < 60 || sim.awakeS[V.sid]) n += Math.round(V.n0 * V.live); continue; }
      const hot = t - (V.hitT || -99) < 9 || V.flood > .12, want = V.dPl < (V.far ? NEAR : FAR) || hot;
      if (want && (n + V.n0 <= BUDGET || (hot && n < BUDGET * 1.35))) { n += V.n0; if (V.far) wakeShip(sim, V); }
      else if (!V.far && t - V.wakeT > 2.5) sleepShip(sim, V); else if (!V.far) n += V.n0;
    }
    F.awake = n;
  }
  for (const V of F.ships.slice()) {
    if (V.gone) continue;
    if (V.far && sim.awakeS[V.sid]) { if (t - (V.hitT || -99) < 1) { V.far = false; V.wakeT = t; } else { sim.awakeS[V.sid] = 0; sim.dirtyAct = true; } }   // a hit wakes it; its own recoil doesn't
    if ((V.hpT = (V.hpT || Math.random() * .5) - dt) <= 0) { V.hpT = .5; if (!V.sunk) sinkCheck(sim, F, V, .5); }
    if (V.sunk) continue;
    if ((V.senT = (V.senT === undefined ? Math.random() * .4 : V.senT) - dt) <= 0) { V.senT = V.dPl > 2500 ? .9 : .4; sense(sim, F, V, V.senT); }
    if ((V.th -= dt) <= 0) { V.th = .22 + Math.random() * .08; think(sim, F, V); }
    if (V.wpn.length) gunnery(sim, F, V, dt);
    if (!V.K.fixed) { steer(sim, F, V, dt); orders(V); if (V.far) stepFar(sim, V, dt); }
  }
  // sleeping ships sit in a grid the engine only rebuilds when asked: do that when something could touch one
  if ((F.gridT = (F.gridT || 0) - dt) <= 0) { F.gridT = .1; for (const V of F.ships) if (V.far && !V.K.fixed && V.dPl < 60) { sim.dirtyS = true; break; } }
  if (sim.missiles.length || sim.bullets.length || (sim.shells && sim.shells.length)) for (const V of F.ships) if (V.far && !V.K.fixed && V.dPl < 1200) { sim.dirtyS = true; break; }
}
Naval.on('frame', (sim, dt) => { const F = sim.nav && sim.nav.battle; if (!F || !(dt > 0)) return; fleetFrame(sim, F, dt); if (G && G.sim === sim) gameStep(sim, F, dt); });
// a sleeping ship's engines are still heard: said before the sensors listen, after the drive module has spoken for the rest
{ const L = Naval.hooks.frame, i = L.findIndex(f => /losN/.test(f)), f = sim => { const F = sim.nav && sim.nav.battle, N = sim.nav && sim.nav.noise; if (F && N) for (const V of F.ships) if (V.far && !V.sunk && !V.K.fixed) N[V.sid] = clamp((V.K.sub ? .08 : .3) + (V.K.sub ? .12 : .5) * Math.abs(V.thr), 0, 1); }; L.splice(i < 0 ? L.length - 1 : i, 0, f); }
// without the drive module: boat propellers answer the captain here
Naval.on('engine', (sim, e, B) => { if (e.type !== 'marine' || B.sid === sim.player) return; const F = sim.nav && sim.nav.battle, V = F && F.by.get(B.sid); if (V) return clamp(V.far ? 0 : V.foe.thr - Math.sign(B.gk) * V.foe.helm * .6, 0, 1); });

// ---------- 3. the battle game ----------
const KS = 'wreckworks3d.battle';
const MODES = {
  fleet: {n: 'Fleet battle', d: 'Wave after wave of ships, each bigger than the last, with a battleship every fifth. You\'re repaired where you are between waves. Last as long as you can.'},
  hunt: {n: 'Submarine hunt', d: 'Six submarines in packs of one, two and three. Bring sonar and something to sink them with. They go quiet when you get close, and they shoot back.'},
  convoy: {n: 'Convoy escort', d: 'Three cargo ships are leaving for the open sea in the east. Raiders are waiting along the way. Get at least one through; each one that makes it counts.'},
  raid: {n: 'Silent raid', d: 'A supply ship lies in the harbour of the fortress in the east, behind patrols and coastal guns. Sink it. Do it without being seen and it\'s worth three times as much. A submarine or a stealth ship is best.'},
  patrol: {n: 'Free patrol', d: 'No waves and no clock: ships turn up now and then, and you can fight them or leave them alone.'},
};
let G = null, save = {best: {}, diff: 'normal', mode: 'fleet'};
try { const d = JSON.parse(localStorage.getItem(KS)); if (d && typeof d === 'object') { if (d.best && typeof d.best === 'object') for (const m in MODES) { const b = d.best[m]; if (b && b.s > 0) save.best[m] = {s: Math.round(+b.s) || 0, w: Math.round(+b.w) || 0}; } if (DIFF[d.diff]) save.diff = d.diff; if (MODES[d.mode]) save.mode = d.mode; } } catch (e) {}
const keep = () => { try { localStorage.setItem(KS, JSON.stringify(save)); } catch (e) {} };
const $ = id => document.getElementById(id), DIRN = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
const toward = (a, x, z) => { const dx = x - a[0], dz = z - a[2], d = hyp(dx, dz); return (d < 1000 ? Math.round(d / 50) * 50 + ' m ' : (d / 1000).toFixed(1) + ' km ') + DIRN[((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 8) + 8) % 8]; };
const others = () => { try { return Net.peers().filter(R => R.st === 'run' && R.sc === 'ocean' && R.ghost); } catch (e) { return []; } };

// a place in deep enough water, r0 to r1 from (x, z), clear of everyone
function seaSpot(sim, F, x, z, r0, r1, deep, a0) {
  for (let k = 0; k < 160; k++) {
    const a = a0 !== undefined && k < 80 ? a0 + (Math.random() - .5) * 1.4 : Math.random() * 6.283, r = r0 + (r1 - r0) * Math.random(), X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r;
    if (Math.abs(X) > HALF - 150 || Math.abs(Z) > HALF - 150 || CHART[cellAt(X, Z)] > -deep || boxD([-240, 380, -130, 190], X, Z) < 40) continue;
    if (F.ships.some(V => hyp(V.p[0] - X, V.p[2] - Z) < 60)) continue; return [X, Z];
  }
  return null;
}
function spawnRing(sim, F, kinds, x, z, r0, r1, o, together) {
  const a0 = together ? Math.random() * 6.283 : undefined, out = [];
  for (const k of kinds) { const q = seaSpot(sim, F, x, z, r0, r1, FLEET[k].sub ? 40 : 10, a0); if (q) out.push(addShip(sim, k, q[0], q[1], Math.atan2(z - q[1], x - q[0]) + (Math.random() - .5) * .6, Object.assign({side: 1}, o))); }
  return out;
}
function waveOf(n, D) {   // which ships make up a wave
  if (n % 5 === 0) return ['battleship'].concat(Array.from({length: Math.min(4, Math.round(n / 5 * D.num))}, (_, i) => ['gunboat', 'destroyer', 'torpboat', 'submarine'][i % 4]));
  const L = Object.keys(FLEET).filter(k => FLEET[k].w <= n && !FLEET[k].boss), out = [], m = Math.max(1, Math.min(7, Math.round((.8 + n * .55) * D.num)));
  if (n === 1) return Array(Math.max(1, Math.round(1.4 * D.num))).fill('gunboat');
  let subs = 0, last = ''; while (out.length < m) { const k = L[Math.floor(Math.random() * L.length)]; if ((k === last && Math.random() < .7) || (k === 'submarine' && ++subs > 2)) { last = ''; continue; } out.push(last = k); } return out;
}
const ROUTE = [[640, 30], [900, -120], [1180, -520], [1560, -560], [2060, -640], [2560, -900]];

function start(mode) {
  if (others().length) { Naval.toast('Battles against the computer are single-player for now'); panel(); return; }
  save.mode = mode; keep();
  G = {mode, diff: save.diff, wave: 1, score: 0, kills: 0, lost: 0, t: 0, ph: 'run', sim: null, next: true, seen: false, foundT: 0, note: '', saved: 0, group: 0};
  redo = mode === 'raid' ? {c: [1120, 0, 330], hd: 0} : mode === 'fleet' || mode === 'hunt' ? {c: [760, 0, 40], hd: 0} : null;   // out past the breakwaters, where the shooting is
  $('nbattle').hidden = true; Naval.goScene('ocean'); keepView(true);
}
function again() { const s = G.sim; redo = s && s.frame ? {c: s.com.slice(), hd: Math.atan2(s.frame[2], s.frame[0])} : null; G.next = true; const v = view3(); Naval.restart(); keepView(false, v); }
const view3 = () => { const c = Naval.cam; return c ? [c.yaw, c.pitch, c.dist] : null; };
function keepView(face, v) { const c = Naval.cam; if (!c) return; if (v) [c.yaw, c.pitch, c.dist] = v; void face; }
// put the player's vehicle where it was, facing the way it did
function putPlayer(sim, q) {
  if (!q || oceanH(q.c[0], q.c[2]) > -2.5) return; const P = sim.player, N = [];
  for (let i = 0; i < sim.nN; i++) if (sim.ns[i] === P) N.push(i); if (!N.length) return; let M = 0, x = 0, z = 0; for (const i of N) { const m = sim.nm[i]; M += m; x += sim.px[i] * m; z += sim.pz[i] * m; } x /= M; z /= M;
  if (oceanH(x, z) > -1) return;   // a car or a plane starts again on land
  const c = Math.cos(q.hd), s = Math.sin(q.hd); for (const i of N) { const a = sim.px[i] - x, b = sim.pz[i] - z; sim.px[i] = q.c[0] + a * c - b * s; sim.pz[i] = q.c[2] + a * s + b * c; }
  sim.prevAx = null; sim._lastV = null; sim.dirtyS = true; if (sim.welds.length && sim.weldResync) sim.weldResync(P); if (sim.subN !== undefined) sim.subN++; sim.measure(0);
}
Naval.on('world', (sim, cells, opts) => {
  if (sim.sceneKey !== 'ocean' || (opts && opts.noProps) || !G || !G.next) return;
  G.next = false; G.sim = sim; putPlayer(sim, redo); redo = null; sim.measure(0); const F = newFleet(sim, G.diff); setUp(sim, F);
  for (const V of F.ships) V.dPl = 0;
});
function setUp(sim, F) {
  if (!H) bake(); const c = sim.com, D = DIFF[G.diff], m = G.mode; F.home = [null, [1700, 260]]; G.ph = 'run'; G.phT = 0; G.waveT = 0; G.goal = null; G.hint = null; G.hintT = 0;
  if (m === 'fleet') spawnRing(sim, F, waveOf(G.wave, D), c[0], c[2], 620, 900, {}, true);
  else if (m === 'hunt') spawnRing(sim, F, Array(G.wave).fill('submarine'), Math.max(c[0], 500), c[2], 800, 1200, {}, false);
  else if (m === 'patrol') spawnRing(sim, F, ['gunboat'], c[0], c[2], 1300, 1700, {}, false);
  else if (m === 'convoy') {
    let f = null; for (let i = 0; i < 3; i++) { const V = addShip(sim, 'cargo', 600 - i * 75, 30, 0, {side: 0, orders: {lane: ROUTE, follow: f === null ? undefined : f}}); f = V.sid; }
    G.goal = ROUTE[ROUTE.length - 1]; G.nextT = 45; G.group = 0;
  } else if (m === 'raid') {
    const T = addShip(sim, 'cargo', 2170, 240, Math.PI, {side: 1, name: 'Hoarfrost', orders: {moor: [2170, 240, Math.PI]}}); G.target = T.sid; G.goal = [2170, 240];
    for (const [x, z] of [[2010, 44], [2010, 478], [2310, -53]]) addShip(sim, 'battery', x, z, Math.PI, {side: 1});
    addShip(sim, 'gunboat', 1800, -60, 1.5, {side: 1, orders: {beat: [[1800, -160], [1700, 260], [1800, 680], [1640, 260]]}});
    addShip(sim, 'hunter', 1640, 640, -1.5, {side: 1, orders: {beat: [[1560, 660], [1500, 80], [1660, -240], [1640, 300]]}});
    if (D !== DIFF.easy) addShip(sim, 'gunboat', 2060, 330, Math.PI, {side: 1, orders: {beat: [[2060, 330], [1860, 260], [2060, 180], [1860, 260]]}});
    if (D === DIFF.hard) addShip(sim, 'torpboat', 1500, 500, 0, {side: 1, orders: {beat: [[1400, 520], [1460, -100], [1780, 100], [1700, 560]]}});
  }
  sim.dirtyS = true;
}
const foesLeft = F => F.ships.filter(V => V.side === 1 && !V.sunk && !V.K.fixed);
const add = n => { G.score += Math.round(n * DIFF[G.diff].pts); };
function sunkInGame(sim, F, V, me) {
  if (G.ph !== 'run') return;
  if (V.side === 1) { if (me) { G.kills++; add(V.K.pts); } else add(V.K.pts * .3); if (G.mode === 'raid' && V.sid === G.target) { add(G.seen ? 1000 : 3000); finish(true, G.seen ? 'Target sunk' : 'Target sunk, and nobody saw a thing'); } }
  else { G.lost++; Naval.toast('The ' + V.name + ' has been lost'); if (G.mode === 'convoy' && !F.ships.some(U => U.side === 0 && !U.sunk)) finish(G.saved > 0, G.saved ? G.saved + ' of 3 ships got through' : 'The whole convoy was lost'); }
}
function finish(win, why) {
  if (!G || G.ph === 'over') return; const b = save.best[G.mode], nb = G.score > 0 && (!b || G.score > b.s); if (nb) { save.best[G.mode] = {s: G.score, w: G.wave}; keep(); }
  G.ph = 'over'; G.phT = 0; G.win = win; G.why = why; G.nb = nb; const F = fleetOf(G.sim); if (F) { F.hold = true; F.lost = true; F.track[1].delete(G.sim.player); }
  G.said = [win ? 'Victory' : 'Battle over', why + ' · ' + G.score.toLocaleString('en-AU') + ' points' + (nb ? ' · new best' : '')]; Sound.beep(win ? 1320 : 330, .25);
}
function stop() { if (!G) return; const s = G.sim, F = fleetOf(s); G = null; if (F) { for (const V of F.ships.slice()) removeShip(s, V); s.nav.battle = null; s.events.push({t: 'world'}); } sayBig(''); hud(null); panel(); }
function playerDown(sim) {
  const S = sim.structs[sim.player]; if (Naval.app && Naval.app.sim === sim && Fight.isWrecked()) return 'You were wrecked';
  if (S.sunk) { if (Naval.app && Naval.app.sim === sim) Fight.wrecked('sunk'); return 'You were sunk'; }
  return '';
}
function gameStep(sim, F, dt) {
  G.t += dt; G.phT += dt; if (G.ph === 'over') return;
  const c = sim.com, D = DIFF[G.diff], L = foesLeft(F), m = G.mode, down = G.t > 1.5 && playerDown(sim); if (down) { finish(false, down); return; }
  if (hyp(c[0], c[2]) > HALF * 1.32) { if (!(G.offT > sim.time)) { G.offT = sim.time + 8; Naval.toast('You\'re leaving the battle area: turn back'); } if (Math.max(Math.abs(c[0]), Math.abs(c[2])) > HALF * 1.6) { finish(false, 'You left the area'); return; } }
  // a rough report now and then of where the nearest enemy is
  if ((G.hintT -= dt) <= 0) { G.hintT = 25; let b = null, bd = 1e9; for (const V of L) { const d = hyp(V.p[0] - c[0], V.p[2] - c[2]); if (d < bd) { bd = d; b = V; } } const e = m === 'hunt' ? 260 : 140; G.hint = b && m !== 'raid' ? [b.p[0] + (Math.random() - .5) * 2 * e, b.p[2] + (Math.random() - .5) * 2 * e] : null; }
  if (G.ph === 'gap') { if (G.phT > 9 || G.skip) { G.skip = false; G.wave++; if (Naval.app && Naval.app.sim === sim) setTimeout(again, 0); G.ph = 'wait'; } return; }
  if (G.ph !== 'run') return;
  if (m === 'fleet' || m === 'hunt') {
    G.waveT += dt; if (!L.length) {
      let hp = 0; for (const b of sim.structs[sim.player].blocks) if (!sim.blocks[b].dead) hp++; hp /= Math.max(1, sim.playerTotal || hp); add((m === 'fleet' ? 100 * G.wave : 200) + 150 * hp + Math.max(0, 120 - G.waveT) * (m === 'hunt' ? 1 : .5));
      if (m === 'hunt' && G.wave >= 3) { finish(true, 'All six submarines sunk'); return; } G.ph = 'gap'; G.phT = 0; Sound.beep(990, .25);
    }
  } else if (m === 'patrol') {
    if ((G.nextT = (G.nextT === undefined ? 40 : G.nextT) - dt) <= 0) { G.nextT = 45 + Math.random() * 30; if (L.length < Math.round(3 * D.num)) { const K = ['gunboat', 'torpboat', 'hunter', 'submarine', 'minelayer', 'galley', 'destroyer', 'cargo']; spawnRing(sim, F, [K[Math.floor(Math.random() * K.length)]], c[0], c[2], 1200, 1700, {}); sim.events.push({t: 'world'}); } }
  } else if (m === 'convoy') {
    const A = F.ships.filter(V => V.side === 0 && !V.sunk);
    for (const V of A) if (V.arrived || hyp(V.p[0] - G.goal[0], V.p[2] - G.goal[1]) < 130) { G.saved++; add(600); Naval.toast('The ' + V.name + ' is through!'); Sound.beep(1320, .2); removeShip(sim, V); if (A.length === 1) { finish(true, G.saved + ' of 3 ships got through'); return; } }
    const lead1 = A[0]; if (lead1 && G.group < 6 && (G.nextT -= dt) <= 0) {
      G.nextT = 62; G.group++; const g = G.group, K = [['gunboat'], ['torpboat'], ['submarine'], ['gunboat', 'galley'], ['torpboat', 'submarine'], ['destroyer']][g - 1], X = D === DIFF.hard ? K.concat('gunboat') : K;
      const q = V => ROUTE[Math.min(ROUTE.length - 1, (V.leg || 0) + 1)], a = q(lead1); if (spawnRing(sim, F, X, (lead1.p[0] + a[0]) / 2, (lead1.p[2] + a[1]) / 2, 620, 950, {orders: {raider: true}}, true).length) { Naval.toast('Raiders sighted'); sim.events.push({t: 'world'}); }
    }
  } else if (m === 'raid') {
    const T = F.track[1].get(sim.player); if (T && !T.rough && sim.time - T.t < .7 && T.q > .1) G.foundT += dt; else G.foundT = Math.max(0, G.foundT - dt * .5);
    if (!G.seen && (G.foundT > 1.6 || (F.alarm && T && !T.rough))) { G.seen = true; F.alarm = true; Naval.toast('You\'ve been seen. The alarm is up'); Sound.beep(440, .3); }
  }
}

// ---------- the panel, the readout and the banner ----------
function sayBig(big, small) { const b = $('nbBig'); if (!b) return; b.hidden = !big; if (!big) return; if (b.firstChild.textContent !== big) b.firstChild.textContent = big; if (b.lastChild.textContent !== (small || '')) b.lastChild.textContent = small || ''; }
const clock = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
function mood(sim, F) {   // what they know about you
  const T = F.track[1].get(sim.player), a = T ? sim.time - T.t : 1e9; return a < 3.5 ? ['Seen', '#ff5a43'] : a < 45 ? ['Searched for', '#ffb02e'] : ['Hidden', '#4cc66a'];
}
function hud(sim) {
  const el = $('nbHud'), fd = $('feed'); if (!el) return; const F = sim && G && G.sim === sim ? fleetOf(sim) : null; el.hidden = !F;
  if (fd) fd.style.marginTop = F ? el.offsetHeight + 8 + 'px' : ''; if (!F) return;
  const L = foesLeft(F), A = F.ships.filter(V => V.side === 0 && !V.sunk), m = G.mode, R = [], M = mood(sim, F), c = sim.com;
  if (m === 'fleet' || m === 'hunt') R.push(['Wave', m === 'hunt' ? G.wave + '/3' : G.wave]); else if (m === 'convoy') R.push(['Convoy', A.length + (G.saved ? '+' + G.saved : '') + '/3']); else R.push(['Sunk', G.kills]);
  R.push(['Score', G.score]); if (m !== 'raid') R.push(['Enemies', L.length]); R.push(['Time', clock(G.t)]); R.push(['You are', M[0], M[1]]);
  const goal = m === 'raid' ? 'Target ' + toward(c, G.goal[0], G.goal[1]) : m === 'convoy' && A.length ? 'Convoy ' + toward(c, A[0].p[0], A[0].p[2]) : G.hint && L.length ? 'Reported ' + toward(c, G.hint[0], G.hint[1]) : '';
  const h = R.map(([a, b, col]) => `<div><small>${a}</small><b${col ? ` style="color:${col}"` : ''}>${b}</b></div>`).join('') + (goal ? `<p>${goal}</p>` : ''); if (el._h !== h) { el._h = h; el.innerHTML = h; }
}
function marks(sim) {
  const F = fleetOf(sim); if (!F || !G || G.sim !== sim || G.ph === 'over') return []; const o = [];
  if (G.goal) o.push({x: G.goal[0], z: G.goal[1], next: true, n: '★'}); else if (G.hint && foesLeft(F).length) o.push({x: G.hint[0], z: G.hint[1], next: true, n: '?'}); return o;
}
function seenByMe(sim) {
  const mine = V => V && V.side === 1 && !V.sunk, F = fleetOf(sim); let L = null; if (Naval.contacts) { try { L = Naval.contacts(sim); } catch (e) { Naval.oops('contacts', e); } }
  if (Array.isArray(L)) return L.filter(c => c && c.p && (c.kind === 'ship' || c.kind === 'sub' || c.kind === 'false') && (!F || c.sid < 0 || mine(F.by.get(c.sid))));
  return F ? F.ships.filter(V => mine(V) && V.dPl < 900 && V.dep < 3).map(V => ({p: V.p, q: 1})) : [];
}
let wins = {};   // wrecks between players in this scene
function panel() {
  const p = $('nbattle'); if (!p || p.hidden) return; const app = Naval.app, here = app.scene === 'ocean', O = others(), on = G && G.ph !== 'over', F = G && fleetOf(G.sim);
  const t = O.length ? (O.length === 1 ? O[0].name + ' is' : O.length + ' other players are') + ' here. Battles against the computer are single-player for now, because each player\'s game would run its own enemies. Together, you fight each other: everything on your ships works, and wrecks are counted below.'
    : on ? MODES[G.mode].n + (G.mode === 'fleet' || G.mode === 'hunt' ? ', wave ' + G.wave : '') + ' · ' + G.score + ' points.' + (G.ph === 'gap' ? ' Next wave in ' + Math.max(0, Math.ceil(9 - G.phT)) + ' s.' : '') : G ? (G.win ? 'Victory. ' : 'Battle over. ') + G.why + '. ' + G.score + ' points, ' + G.kills + ' sunk' + (G.nb ? ': a new best.' : '.') : here ? 'Pick a battle. You use the vehicle you\'re in.' : 'Battles take place in Naval waters. Starting one takes you there.';
  if ($('nbStatus').textContent !== t) $('nbStatus').textContent = t; void F;
  for (const b of p.querySelectorAll('[data-m]')) { b.classList.toggle('on', b.dataset.m === save.mode); b.disabled = !!O.length || !!on; } for (const b of p.querySelectorAll('[data-d]')) { b.classList.toggle('on', b.dataset.d === save.diff); b.disabled = !!O.length || !!on; }
  if ($('nbWhat').textContent !== MODES[save.mode].d) $('nbWhat').textContent = MODES[save.mode].d;
  $('nbGo').hidden = !!on || !!O.length; $('nbGo').textContent = G && !on ? 'Play again' : 'Start'; $('nbStop').hidden = !on; $('nbSkip').hidden = !(on && G.ph === 'gap'); $('nbThere').hidden = here || !!on; $('nbPick').hidden = !!O.length;
  const rows = O.length ? Object.entries(wins).sort((a, b) => b[1] - a[1]) : Object.keys(MODES).filter(m => save.best[m]).map(m => [MODES[m].n + (m === 'fleet' ? ' · wave ' + save.best[m].w : ''), save.best[m].s]), sig = JSON.stringify([!!O.length, rows]); if ($('nbBest')._s === sig) return; $('nbBest')._s = sig;
  $('nbBestH').textContent = O.length ? 'Wrecks' : 'Best scores'; $('nbBest').innerHTML = rows.length ? '' : '<p class="note">' + (O.length ? 'Nobody has been wrecked yet.' : 'Nothing yet.') + '</p>';
  for (const [n, w] of rows) { const d = document.createElement('div'); d.className = 'score'; const b = document.createElement('b'), s = document.createElement('span'); b.textContent = n; s.textContent = w.toLocaleString('en-AU'); d.appendChild(b); d.appendChild(s); $('nbBest').appendChild(d); }
}
Naval.on('boot', () => {
  const st = document.createElement('style');
  st.textContent = `#nbattle { position: absolute; right: 12px; top: 56px; width: min(330px, calc(100% - 24px)); background: rgba(21,27,33,.97); border: 1px solid var(--line); border-top: 3px solid #4fa8ff; padding: 12px; display: flex; flex-direction: column; gap: 12px; max-height: calc(100% - 250px); overflow-y: auto; z-index: 3; touch-action: pan-y; }
#nbattle[hidden], #nbHud[hidden], #nbBig[hidden] { display: none; }
#nbattle h3 { margin: 0 0 6px; font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: var(--dim); font-weight: 600; }
#nbattle .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; } #nbattle .head h2 { margin: 0; font-size: 18px; letter-spacing: .1em; text-transform: uppercase; }
#nbattle .row { flex-wrap: wrap; } #nbattle .btn:disabled { opacity: .45; } #nbStatus { font: 500 12px/1.45 var(--f-mono); color: var(--text); }
#nbHud { position: absolute; right: 12px; top: 196px; width: 164px; box-sizing: border-box; background: rgba(13,17,21,.72); border-right: 3px solid #4fa8ff; padding: 6px 8px; pointer-events: none; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 8px; }
#nbHud div { display: flex; flex-direction: column; gap: 2px; min-width: 0; } #nbHud small { font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: var(--dim); }
#nbHud b { font: 600 14px/1 var(--f-mono); font-variant-numeric: tabular-nums; color: #9fd0ff; white-space: nowrap; } #nbHud p { grid-column: 1 / -1; margin: 0; font: 500 11px/1.3 var(--f-mono); color: var(--text); } #nbHud div:nth-child(5):nth-last-child(-n+2) { grid-column: 1 / -1; }
#nbBig { position: absolute; left: 50%; top: 27%; transform: translate(-50%, -50%); text-align: center; pointer-events: none; z-index: 1; width: 92%; }
#nbBig b { display: block; font: 700 54px/1 var(--f-disp); letter-spacing: .08em; text-transform: uppercase; color: #9fd0ff; text-shadow: 0 3px 0 rgba(0,0,0,.45), 0 0 24px rgba(0,0,0,.4); } #nbBig small { display: block; margin-top: 8px; font: 600 15px var(--f-mono); color: var(--text); text-shadow: 0 1px 3px rgba(0,0,0,.9); }
@media (max-width: 520px) { #nbHud { top: 166px; width: 138px; padding: 5px 6px; } #nbHud b { font-size: 12px; } #nbBig b { font-size: 36px; } #nbBig small { font-size: 12px; } }
@media (max-height: 520px) { #nbHud { top: 140px; right: 10px; width: 138px; } #nbHud b { font-size: 12px; } #nbattle { top: 46px; max-height: calc(100% - 56px); padding: 10px; gap: 10px; } #nbBig b { font-size: 34px; } }`;
  document.head.appendChild(st);
  const mk = (tag, id, html, at) => { const e = document.createElement(tag); e.id = id; e.hidden = true; e.innerHTML = html; at.parentNode.insertBefore(e, at); return e; };
  mk('div', 'nbHud', '', $('feed')); mk('div', 'nbBig', '<b></b><small></small>', $('banner'));
  mk('section', 'nbattle', `<div class="head"><h2>Naval battle</h2><button class="btn" id="nbClose">Close</button></div><div id="nbStatus"></div>
<div id="nbPick"><h3>Battle</h3><div class="row">${Object.keys(MODES).map(m => `<button class="btn" data-m="${m}">${MODES[m].n}</button>`).join('')}</div><p class="note" id="nbWhat" style="margin:8px 0 10px"></p>
<h3>Difficulty</h3><div class="row">${Object.keys(DIFF).map(d => `<button class="btn" data-d="${d}">${DIFF[d].n}</button>`).join('')}</div></div>
<div class="row"><button class="btn go" id="nbGo" style="margin-left:0">Start</button><button class="btn" id="nbSkip">Next wave now</button><button class="btn" id="nbThere">Go to Naval waters</button><button class="btn red" id="nbStop">Stop</button></div>
<div><h3 id="nbBestH">Best scores</h3><div id="nbBest"></div></div>
<p class="note">Enemy captains only know what they can see or hear. Radar and lookouts find ships, sonar hears propellers. Cloaks, stealth panels, islands, quiet engines and deep water all hide you, and a captain who loses you searches where you were last seen. Reset ends the battle.</p>`, $('derby'));
  const b = document.createElement('button'); b.className = 'tb tog'; b.id = 'rNaval'; b.title = 'Naval battle'; b.setAttribute('aria-label', 'Naval battle');
  b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 14.5h18l-2.6 4.6H6z"/><path d="M7 14.5v-3.6h7v3.6M9.5 10.900V7.400h2.500M14 12.200l6-1.900"/><path d="M3 21.700c1.500 0 1.500-.7 3-.7s1.500.7 3 .7 1.500-.7 3-.7 1.500.7 3 .7 1.500-.7 3-.7 1.500.7 3 .7"/></svg><span>Naval</span>'; const dby = $('rDerby'); dby.parentNode.insertBefore(b, dby.nextSibling);
  const p = $('nbattle'), show = v => { p.hidden = !v; if (v) for (const id of ['sheet', 'net', 'derby']) $(id).hidden = true; $('bSet').classList.toggle('on', !$('sheet').hidden); b.classList.toggle('on', v); $('rDerby').classList.toggle('on', !$('derby').hidden); panel(); };
  b.onclick = () => show(p.hidden); $('nbClose').onclick = () => show(false);
  for (const id of ['rDerby', 'bSet', 'bNet']) $(id).addEventListener('click', () => { if (!p.hidden) { p.hidden = true; b.classList.remove('on'); } });
  p.addEventListener('click', e => { const m = e.target.dataset.m, d = e.target.dataset.d; if (m) save.mode = m; else if (d) save.diff = d; else return; keep(); panel(); });
  $('nbGo').onclick = () => { start(save.mode); b.classList.remove('on'); }; $('nbStop').onclick = () => { stop(); Naval.toast('Battle stopped'); }; $('nbSkip').onclick = () => { if (G) G.skip = true; }; $('nbThere').onclick = () => { Naval.goScene('ocean'); panel(); };
  const rw = Fight.remoteWreck; Fight.remoteWreck = function (v, by, k) { if (Naval.app.scene === 'ocean' && by && by !== v) { const n = Net.nameOf(by); wins[n] = (wins[n] || 0) + 1; } return rw.call(this, v, by, k); };
});
Naval.on('hud', (sim, app) => {
  const p = $('nbattle'); if (p && !p.hidden) panel();
  // a new world that isn't ours (Reset, another scene, the builder in between) ends the battle
  if (G && !G.next && G.ph !== 'wait' && G.sim !== sim) { const s = G.score; G = null; hud(null); sayBig(''); if (app.scene === 'ocean') Naval.toast('Battle over · ' + s + ' points'); }
  if (!G || G.sim !== sim) { if ($('nbHud') && !$('nbHud').hidden) { hud(null); sayBig(''); } return; }
  if (G.ph !== 'over' && others().length) { finish(false, 'Another player arrived'); }
  hud(sim);
  if (G.ph === 'over') { sayBig(G.phT < 9 ? G.said[0] : '', G.said[1]); if (G.phT > 3 && !G.shown) { G.shown = true; p.hidden = false; $('rNaval').classList.add('on'); panel(); } }
  else if (G.ph === 'gap') sayBig(G.mode === 'hunt' ? 'Pack sunk' : 'Wave ' + G.wave + ' cleared', 'Repairs and wave ' + (G.wave + 1) + ' in ' + Math.max(1, Math.ceil(9 - G.phT)) + ' s');
  else if (G.ph === 'run' && G.phT < 3.5) sayBig(G.mode === 'fleet' ? 'Wave ' + G.wave : G.mode === 'hunt' ? 'Pack ' + G.wave + ' of 3' : MODES[G.mode].n, G.mode === 'fleet' && G.wave % 5 === 0 ? 'Battleship in the area' : G.mode === 'convoy' ? 'Stay with the cargo ships' : G.mode === 'raid' ? 'Get in, sink it, get out' : ''); else sayBig('');
});
// for tests and other modules: ships run by the computer in this world
Naval.fleet = {FLEET, DIFF, start, stop, state: () => G, of: fleetOf, make: (sim, diff) => newFleet(sim, diff || 'normal'), add: (sim, kind, x, z, hd, o) => addShip(sim, kind, x, z, hd || 0, o), cells: fleetCells, path: findPath, height: oceanH, wake: wakeShip, sleep: sleepShip};
