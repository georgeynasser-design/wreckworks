// Upgrades: scenery for the open world. The map is split into regions, one file each (76-map-north.js, 77-map-south.js), and this
// is what they are drawn with: small things in 256 m cells that load round you a little every frame, big landmarks you can see
// from far away, solid shapes you can hit, and a say in the colour of the ground. How to use it: game/up/MAP.md
const G = WorldGen, CELL = 256, V3 = THREE.Vector3, TAU = Math.PI * 2;
const RANGE = {superlow: 0, low: 320, medium: 560, high: 900}, BUDGET = {superlow: .5, low: .8, medium: 1.2, high: 2};
const regions = [], models = new Map();
const now = () => performance.now(), hsh = (i, j, s) => { let h = Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(s | 0, 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const rng = a => () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const rgb = c => typeof c === 'number' ? [(c >> 16 & 255) / 255, (c >> 8 & 255) / 255, (c & 255) / 255] : c;

// ---------- which half of the map is whose ----------
const half = (x, z) => z < -2900 || (x > 2700 && z < 3500) ? 'north' : 'south';

// ---------- a bag of triangles, and the shapes that go in it ----------
const bag = () => ({p: [], n: [], c: []});
function tri(b, a, q, r, c) {
  const ux = q[0] - a[0], uy = q[1] - a[1], uz = q[2] - a[2], vx = r[0] - a[0], vy = r[1] - a[1], vz = r[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  b.p.push(a[0], a[1], a[2], q[0], q[1], q[2], r[0], r[1], r[2]); for (let i = 0; i < 3; i++) { b.n.push(nx, ny, nz); b.c.push(c[0], c[1], c[2]); }
}
const quad = (b, a, q, r, s, c) => { tri(b, a, q, r, c); tri(b, a, r, s, c); };
class Kit {
  constructor(ox, oy, oz, seed) { this.o = [ox, oy, oz]; this.main = bag(); this.lit = bag(); this.inst = []; this.rnd = rng(seed | 0); }
  // helpers for placing things
  y(x, z) { return G.hRender(x, z); }                                   // the ground as drawn (what wheels stand on)
  surf(x, z) { return G.SURF[G.surfaceAt(x, z)].name; }                 // 'grass' 'forest' 'desert' 'rock' 'snow' 'beach' 'farm' 'asphalt' ...
  water(x, z) { return G.waterAt(x, z); }
  slope(x, z, e = 2) { return Math.hypot(G.hRender(x + e, z) - G.hRender(x - e, z), G.hRender(x, z + e) - G.hRender(x, z - e)) / (2 * e); }
  clear(x, z, r) { return clear(x, z, r); }                             // no road, runway, building, stunt or start point within r
  range(a, b) { return a + (b - a) * this.rnd(); }
  pick(a) { return a[Math.floor(this.rnd() * a.length)]; }
  // shapes: x, z on the map, y = the bottom; rot turns about the upright axis; col 0xrrggbb or [r, g, b]; lit = true shines at night
  _pt(x, y, z, ox, oz, c, s) { return [x + ox * c - oz * s - this.o[0], y - this.o[1], z + ox * s + oz * c - this.o[2]]; }
  box(x, y, z, w, h, d, col, rot = 0, lit) {
    const b = lit ? this.lit : this.main, k = rgb(col), c = Math.cos(rot), s = Math.sin(rot), w2 = w / 2, d2 = d / 2, P = (a, t, e) => this._pt(x, y + t, z, a * w2, e * d2, c, s);
    const A = P(-1, 0, -1), B = P(1, 0, -1), C = P(1, 0, 1), D = P(-1, 0, 1), E = P(-1, h, -1), F = P(1, h, -1), H = P(1, h, 1), I = P(-1, h, 1);
    quad(b, A, E, F, B, k); quad(b, B, F, H, C, k); quad(b, C, H, I, D, k); quad(b, D, I, E, A, k); quad(b, E, I, H, F, k); return this;
  }
  // a pitched roof over a w x d plan, ridge along w
  roof(x, y, z, w, h, d, col, rot = 0) {
    const b = this.main, k = rgb(col), c = Math.cos(rot), s = Math.sin(rot), w2 = w / 2, d2 = d / 2, P = (a, t, e) => this._pt(x, y + t, z, a, e, c, s);
    const A = P(-w2, 0, -d2), B = P(w2, 0, -d2), C = P(w2, 0, d2), D = P(-w2, 0, d2), E = P(-w2, h, 0), F = P(w2, h, 0); quad(b, A, E, F, B, k); quad(b, C, F, E, D, k); tri(b, D, E, A, k); tri(b, B, F, C, k); quad(b, A, B, C, D, k); return this;
  }
  // r0 at the bottom, r1 at the top (0 = a cone)
  cyl(x, y, z, r0, r1, h, col, n = 8, lit) {
    const b = lit ? this.lit : this.main, k = rgb(col), X = x - this.o[0], Y = y - this.o[1], Z = z - this.o[2];
    for (let i = 0; i < n; i++) { const a = i / n * TAU, e = (i + 1) / n * TAU, ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(e), se = Math.sin(e), A = [X + ca * r0, Y, Z + sa * r0], B = [X + ce * r0, Y, Z + se * r0], C = [X + ce * r1, Y + h, Z + se * r1], D = [X + ca * r1, Y + h, Z + sa * r1]; if (r1 > 0) { quad(b, A, D, C, B, k); tri(b, [X, Y + h, Z], C, D, k); } else tri(b, A, D, B, k); } return this;
  }
  beam(x0, y0, z0, x1, y1, z1, t, col, lit) {
    const b = lit ? this.lit : this.main, k = rgb(col), a = new V3(x0 - this.o[0], y0 - this.o[1], z0 - this.o[2]), e = new V3(x1 - this.o[0], y1 - this.o[1], z1 - this.o[2]), d = e.clone().sub(a).normalize(), u = (Math.abs(d.y) > .9 ? new V3(1, 0, 0) : new V3(0, 1, 0)).cross(d).normalize().multiplyScalar(t / 2), v = d.clone().cross(u);
    const P = (o, i, j) => [o.x + u.x * i + v.x * j, o.y + u.y * i + v.y * j, o.z + u.z * i + v.z * j], Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; for (let i = 0; i < 4; i++) { const m = Q[i], n = Q[(i + 1) % 4]; quad(b, P(a, m[0], m[1]), P(a, n[0], n[1]), P(e, n[0], n[1]), P(e, m[0], m[1]), k); } return this;
  }
  tri(a, b, c, col, lit) { const o = this.o, f = p => [p[0] - o[0], p[1] - o[1], p[2] - o[2]]; tri(lit ? this.lit : this.main, f(a), f(b), f(c), rgb(col)); return this; }
  quad(a, b, c, d, col, lit) { this.tri(a, b, c, col, lit); return this.tri(a, c, d, col, lit); }
  // any three.js geometry, coloured, through a matrix in map coordinates
  geo(g, m, col, lit) { const q = g.index ? g.toNonIndexed() : g, p = q.attributes.position, k = rgb(col), b = lit ? this.lit : this.main, T = i => { const v = new V3().fromBufferAttribute(p, i).applyMatrix4(m); return [v.x - this.o[0], v.y - this.o[1], v.z - this.o[2]]; }; for (let i = 0; i < p.count; i += 3) tri(b, T(i), T(i + 1), T(i + 2), k); if (q !== g) q.dispose(); return this; }
  // one more of a model made with UP.scenery.model(): by far the cheapest way to have many of something
  put(name, x, y, z, scale = 1, rot = 0, sy) { this.inst.push(name, x, y, z, scale, rot, sy || scale); return this; }
}
const toGeo = b => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3)); g.computeBoundingSphere(); return g; };

// ---------- where things may go ----------
function clear(x, z, r) {
  if (G.buildingsIn(x - r, z - r, x + r, z + r).length) return false;
  for (const f of G.features) { if (/mesa|dunes|saltflat|canyon/.test(f.kind)) continue; if (x > f.x0 - r && x < f.x1 + r && z > f.z0 - r && z < f.z1 + r) return false; }
  for (const s of G.spawns) if (Math.hypot(s.x - x, s.z - z) < r + 45) return false;
  const bad = (a, b) => { const n = G.SURF[G.surfaceAt(a, b)].name; return n === 'asphalt' || n === 'concrete' || n === 'grassrw'; };
  if (bad(x, z)) return false; const rings = Math.max(1, Math.ceil(r / 7)); for (let q = 1; q <= rings; q++) for (let i = 0; i < 8; i++) if (bad(x + Math.cos(i * TAU / 8) * r * q / rings, z + Math.sin(i * TAU / 8) * r * q / rings)) return false; return true;
}

// ---------- solid things: worked out once, the same for everyone, so physics never waits for the picture ----------
const SN = 500, SC = 32; let sSt = null, sAr = null, solids = [], sBusy = false;
function solidTop(s, x, z) {
  if (s.fn) return x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1 ? s.fn(x, z) : -1e9;
  const dx = x - s.x, dz = z - s.z; let d; if (s.r) d = Math.hypot(dx, dz) - s.r; else { const a = Math.abs(dx * s.c + dz * s.s) - s.w / 2, b = Math.abs(dz * s.c - dx * s.s) - s.d / 2; d = a > 0 && b > 0 ? Math.hypot(a, b) : Math.max(a, b); }
  return d >= .6 ? -1e9 : s.y + s.h * (d <= 0 ? 1 : 1 - d / .6);
}
function buildSolids() {
  if (sSt || sBusy) return; sBusy = true; const t0 = now(), cells = [];
  for (const R of regions) if (R.solids) { try { R.solids(s => {
    if (!s.fn) { s.rot = s.rot || 0; s.c = Math.cos(s.rot); s.s = Math.sin(s.rot); if (s.y === undefined) s.y = G.hRender(s.x, s.z); const e = (s.r || Math.hypot(s.w, s.d) / 2) + .6; s.x0 = s.x - e; s.x1 = s.x + e; s.z0 = s.z - e; s.z1 = s.z + e; s.top = s.y + s.h; }
    const i = solids.push(s) - 1; for (let a = Math.floor((s.x0 + 8000) / SC); a <= Math.floor((s.x1 + 8000) / SC); a++) for (let b = Math.floor((s.z0 + 8000) / SC); b <= Math.floor((s.z1 + 8000) / SC); b++) if (a >= 0 && b >= 0 && a < SN && b < SN) (cells[a * SN + b] || (cells[a * SN + b] = [])).push(i);
    // the quick "nothing is this high here" table has to know too
    const C = G.coarse.top, tp = (s.top || 0) + 1; for (let a = Math.max(0, Math.floor((s.x0 + 8000) / 64)); a <= Math.min(249, Math.floor((s.x1 + 8000) / 64)); a++) for (let b = Math.max(0, Math.floor((s.z0 + 8000) / 64)); b <= Math.min(249, Math.floor((s.z1 + 8000) / 64)); b++) if (C[b * 250 + a] < tp) C[b * 250 + a] = tp;
  }, clear); } catch (e) { console.error('scenery solids ' + R.id, e); } }
  const st = new Int32Array(SN * SN + 1); let n = 0; for (let c = 0; c < SN * SN; c++) { st[c] = n; if (cells[c]) n += cells[c].length; } st[SN * SN] = n; const ar = new Int32Array(n); for (const c in cells) ar.set(cells[c], st[c]); sAr = ar; sSt = st; sBusy = false; stat.solidMs = now() - t0; stat.solids = solids.length;
}
function top(x, z) {
  if (!sSt || !(x > -8000 && x < 8000 && z > -8000 && z < 8000)) return -1e9; const c = ((x + 8000) / SC | 0) * SN + ((z + 8000) / SC | 0); let t = -1e9; for (let i = sSt[c], e = sSt[c + 1]; i < e; i++) { const y = solidTop(solids[sAr[i]], x, z); if (y > t) t = y; } return t;
}
{ const h0 = G.terrain.h, ens = G.ensure, h = (x, z) => { const a = h0(x, z); if (!sSt) { if (sBusy) return a; buildSolids(); } const b = top(x, z); return b > a ? b : a; }; G.terrain.h = h; G.h = h; G.ensure = () => { const r = ens(); if (!sSt) buildSolids(); return r; }; }

// nothing in this box is higher than this (Infinity where there are buildings or solid scenery: ask h there). The physics asks for
// a vehicle's surroundings now and then, and leaves out the points that are above it
G.terrain.capOver = (x0, z0, x1, z1) => {
  if (!sSt || !(x0 > -7900 && z0 > -7900 && x1 < 7900 && z1 < 7900) || (x1 - x0) * (z1 - z0) > 9000 || G.buildingsIn(x0 - 2, z0 - 2, x1 + 2, z1 + 2).length) return Infinity;
  for (let a = Math.floor((x0 + 8000) / SC); a <= Math.floor((x1 + 8000) / SC); a++) for (let b = Math.floor((z0 + 8000) / SC); b <= Math.floor((z1 + 8000) / SC); b++) if (sSt[a * SN + b] !== sSt[a * SN + b + 1]) return Infinity;
  let m = -1e9; for (let i = Math.floor(x0), e = Math.floor(x1) + 1; i <= e; i++) for (let j = Math.floor(z0), f = Math.floor(z1) + 1; j <= f; j++) { const y = G.hGround(i, j); if (y > m) m = y; }
  return m + .001;
};

// ---------- the ground's colour ----------
WorldTerrain.tint = (x, z, h, slope, surf, c) => { const w = half(x, z); for (const R of regions) if (R.ground && R.id === w) R.ground(x, z, h, slope, surf, c); };

// ---------- drawing ----------
const stat = {cells: 0, worst: 0, solidMs: 0, solids: 0, late: 0}, cells = new Map(); let ctx = null, mat, matLit, grp, queue = [], cx = 1e9, cz = 1e9, cq = '', job = null, instDirty = false, night = -1, farMat;
function begin(c) {
  ctx = c; grp = new THREE.Group(); c.near.add(grp); mat = new THREE.MeshLambertMaterial({vertexColors: true}); matLit = new THREE.MeshBasicMaterial({vertexColors: true}); farMat = c.patchFar(new THREE.MeshLambertMaterial({vertexColors: true}));
  for (const [name, M] of models) { const k = new Kit(0, 0, 0, 1); try { M.make(k); } catch (e) { console.error('scenery model ' + name, e); } M.im = [k.main, k.lit].map((b, i) => { if (!b.p.length) return null; const m = new THREE.InstancedMesh(toGeo(b), i ? matLit : mat, M.cap); m.count = 0; m.visible = false; m.frustumCulled = false; m.castShadow = !!M.shadow && !i; m.receiveShadow = !i; grp.add(m); return m; }); }
  for (const R of regions) {
    if (R.landmarks) { const k = new Kit(0, 0, 0, 7); try { R.landmarks(k); if (k.main.p.length) { const g = toGeo(k.main), a = new THREE.Mesh(g, mat); a.castShadow = a.receiveShadow = true; a.frustumCulled = false; grp.add(a); const f = new THREE.Mesh(g, farMat); f.frustumCulled = false; c.far.add(f); } if (k.lit.p.length) { const m = new THREE.Mesh(toGeo(k.lit), matLit); m.frustumCulled = false; grp.add(m); } } catch (e) { console.error('scenery landmarks ' + R.id, e); } }
    if (R.live) try { R.live(grp, {mat, matLit, y: (x, z) => G.hRender(x, z), THREE}); } catch (e) { console.error('scenery live ' + R.id, e); }
  }
}
function* build(i, j) {
  const x0 = i * CELL, z0 = j * CELL, mx = x0 + CELL / 2, mz = z0 + CELL / 2, k = new Kit(mx, Math.round(G.hCoarse(mx, mz)), mz, Math.imul(i, 7919) ^ Math.imul(j, 104729)), C = {i, j, m: [], inst: k.inst};
  for (const R of regions) { if (!R.cell || x0 > R.box[2] || z0 > R.box[3] || x0 + CELL < R.box[0] || z0 + CELL < R.box[1]) continue; try { const it = R.cell(k, x0, z0, x0 + CELL, z0 + CELL); if (it && it.next) yield* it; } catch (e) { console.error('scenery cell ' + R.id, e); } yield; }
  for (const [b, m] of [[k.main, mat], [k.lit, matLit]]) if (b.p.length) { const q = new THREE.Mesh(toGeo(b), m); q.position.set(k.o[0], k.o[1], k.o[2]); q.matrixAutoUpdate = false; q.updateMatrix(); q.receiveShadow = m === mat; grp.add(q); C.m.push(q); yield; }
  return C;
}
function drop(key, C) { for (const m of C.m) { grp.remove(m); m.geometry.dispose(); } if (C.inst.length) instDirty = true; cells.delete(key); }
function instances(p) {
  const n = {}, M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new V3(0, 1, 0), a = new V3(), s = new V3();
  for (const [name] of models) n[name] = 0;
  for (const C of [...cells.values()].sort((u, v) => Math.hypot((u.i + .5) * CELL - p.x, (u.j + .5) * CELL - p.z) - Math.hypot((v.i + .5) * CELL - p.x, (v.j + .5) * CELL - p.z))) for (let k = 0; k < C.inst.length; k += 7) {
    const M = models.get(C.inst[k]); if (!M || !M.im || n[C.inst[k]] >= M.cap) continue; const o = n[C.inst[k]]++; M4.compose(a.set(C.inst[k + 1], C.inst[k + 2], C.inst[k + 3]), q.setFromAxisAngle(up, C.inst[k + 5]), s.set(C.inst[k + 4], C.inst[k + 6], C.inst[k + 4])); for (const m of M.im) if (m) M4.toArray(m.instanceMatrix.array, o * 16);
  }
  for (const [name, M] of models) for (const m of M.im || []) if (m) { m.count = n[name]; m.visible = m.count > 0; m.instanceMatrix.updateRange.count = m.count * 16; m.instanceMatrix.needsUpdate = true; }
}
function update(view) {
  const c = World.debug.ctx; if (!c) return; if (ctx !== c) begin(c); const p = view.camera.position, q = view.quality, R = RANGE[q] === undefined ? 560 : RANGE[q], t0 = now();
  const nt = view.tod === 'night' ? 1 : 0; if (nt !== night) { night = nt; matLit.color.setScalar(nt ? 1 : .55); }
  if (Math.abs(p.x - cx) > 64 || Math.abs(p.z - cz) > 64 || q !== cq) {
    cx = p.x; cz = p.z; cq = q; queue = []; const n = Math.ceil(R / CELL) + 1, a = Math.floor(cx / CELL), b = Math.floor(cz / CELL), high = p.y - G.hCoarse(cx, cz) > R * 1.3, D = (i, j) => Math.hypot(Math.max(i * CELL - cx, 0, cx - (i + 1) * CELL), Math.max(j * CELL - cz, 0, cz - (j + 1) * CELL));
    if (R && !high) for (let i = a - n; i <= a + n; i++) for (let j = b - n; j <= b + n; j++) { const d = D(i, j); if (d < R && !cells.has(i + ',' + j) && Math.abs(i * CELL + 128) < 8000 && Math.abs(j * CELL + 128) < 8000) queue.push([d, i, j]); }
    queue.sort((u, v) => u[0] - v[0]); for (const [k, C] of cells) if (D(C.i, C.j) > R + 220) drop(k, C);
  }
  const end = t0 + (BUDGET[q] || 1);
  while (now() < end) {
    if (!job) { const n = queue.shift(); if (!n) break; if (cells.has(n[1] + ',' + n[2])) continue; job = {it: build(n[1], n[2]), k: n[1] + ',' + n[2]}; }
    const t = now(), r = job.it.next(); const ms = now() - t; if (ms > stat.worst) stat.worst = ms; if (ms > 6) stat.late++; if (r.done) { cells.set(job.k, r.value); if (r.value.inst.length) instDirty = true; job = null; }
  }
  if (instDirty && (!queue.length || (stat.f = (stat.f || 0) + 1) % 20 === 0)) { instDirty = false; instances(p); }
  const s = view.lastSim || null, t = t0 / 1000; for (const g of regions) if (g.tick) try { g.tick(t, Math.min(.1, t - (stat.t || t)), p, nt, s); } catch (e) { if (!g.bad) { g.bad = 1; console.error('scenery tick ' + g.id, e); } } stat.t = t; stat.cells = cells.size; stat.queue = queue.length + (job ? 1 : 0);
}
{ const r0 = World.render; World.render = view => { try { update(view); } catch (e) { if (!stat.err) { stat.err = 1; console.error('scenery', e); } } r0(view); }; }

UP.scenery = {
  half, clear, hash: hsh, rng, top, Kit, regions,
  stats: () => Object.assign({tris: [...cells.values()].reduce((a, C) => a + C.m.reduce((b, m) => b + m.geometry.attributes.position.count / 3, 0), 0)}, stat, {inst: [...models].map(([n, M]) => n + ':' + (M.im && M.im[0] ? M.im[0].count : 0)).join(' ')}),
  model(name, make, o) { models.set(name, Object.assign({make, cap: 1500}, o)); },
  add(R) { R.box = R.box || (R.id === 'north' ? [-8000, -8000, 8000, 3500] : [-8000, -2900, 8000, 8000]); regions.push(R); return R; },
};
