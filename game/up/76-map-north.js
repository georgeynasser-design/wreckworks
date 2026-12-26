// Upgrades: the north half of the open world: the mountains and the desert. Drawn with 75-scenery.js (see MAP.md).
// How it is put together: PLACES are things at one spot, each a function that runs three ways from the same numbers: drawn (when its
// 256 m square loads, or once for the big ones you see from far off), solid (so what you hit is exactly what you see), and extras
// (night lamps, written signs, moving things). ROADSIDE follows the roads; SCATTER fills the country in between.
const S = UP.scenery, G = WorldGen, TAU = Math.PI * 2, PI = Math.PI, hR = G.hRender, sin = Math.sin, cos = Math.cos, hyp = Math.hypot, abs = Math.abs, min = Math.min, max = Math.max;
const sm = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
// colours are picked as they look on screen and turned into the light values the game mixes
const lin = v => v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4), CC = new Map();
const C = h => { if (typeof h !== 'number') return h; let c = CC.get(h); if (!c) CC.set(h, c = [lin((h >> 16 & 255) / 255), lin((h >> 8 & 255) / 255), lin((h & 255) / 255)]); return c; };
const shade = (h, f) => { const c = C(h); return [c[0] * f, c[1] * f, c[2] * f]; }, blend = (a, b, t) => { a = C(a); b = C(b); return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]; };
const WARM = C(0xffc878), COOL = C(0xe8f2ff), RED = C(0xff4a30);
const desert = (x, z) => x > 2850 && z > -3500;

// ---------- the ground's colour ----------
// rock layers by height, the same table for the ground and for the modelled cliffs, so they line up right across the desert
const LAYER = 11, STRATA = [0xa9532f, 0xc4703f, 0xe0b080, 0xb5603a, 0x8f4128, 0xcf8450, 0xe8c79a, 0xa34c2c, 0xbd6a3e, 0x7f3a26, 0xd69a66, 0xb0583a].map(h => blend(h, 0xb56e48, .38)), NS = STRATA.length;
const strata = (h, o) => { const f = h / (LAYER * 2) + 100, i = Math.floor(f), u = sm((f - i - .3) / .4), a = STRATA[i * 2 % NS], b = STRATA[(i * 2 + 2) % NS]; o[0] = mix(a[0], b[0], u); o[1] = mix(a[1], b[1], u); o[2] = mix(a[2], b[2], u); };
const T3 = [0, 0, 0], to = (c, r, g, b, t) => { c[0] += (r - c[0]) * t; c[1] += (g - c[1]) * t; c[2] += (b - c[2]) * t; };
function ground(x, z, h, slope, s, c) {
  if (s === 0 || s === 9 || s === 10 || s === 14) return;
  const n = G.noise2(x * .0031, z * .0031);
  if (desert(x, z)) {
    if (s === 12) {   // the salt: pinkish pans, darker towards the shore
      const e = (x - 5300) * (x - 5300) / 2250000 + (z - 1300) * (z - 1300) / 360000, k = .5 + .5 * sin(x * .021 + 2.4 * n) * sin(z * .027 - 1.7 * n); c[0] *= .97; c[1] *= .93 - .03 * k; c[2] *= .9 - .05 * k; to(c, .55, .42, .28, sm((e - .8) / .2) * .7); return;
    }
    const k = z > 2450 ? 1 - sm((z - 2450) / 350) : 1;                               // how much desert (the speedway plain stays dry grass)
    if (s === 6 || s === 7 || s === 1 || s === 13 || s === 2) {
      if (k > 0) {
        const m = n * .5 + .5, D = x > 5350 && z > 1650 ? 1 : 0; let r = mix(.60, .70, m), g = mix(.30, .41, m), b = mix(.155, .235, m);
        if (D) { const w = sin((x * .8 + z * .6) * .1 + n * 5); r = .74 + .05 * w; g = .5 + .045 * w; b = .27 + .03 * w; }
        to(c, r, g, b, (s === 6 || s === 7 ? .85 : .62) * k);
        const q = G.noise2(x * .019, z * .019); if (q > .25 && slope < .4 && !D) to(c, .34, .33, .19, (q - .25) * .6 * k);   // thin scrubby patches
        const t = sm((slope - .38) / .4); if (t > 0) { strata(h + 3 * n, T3); to(c, T3[0], T3[1], T3[2], t * .92 * k); }
        else if (s === 7 && h < 135) to(c, .45, .2, .11, .5);                         // the canyon floor
      }
      if (k < 1) { to(c, .33, .33, .15, .6 * (1 - k)); }
    }
    return;
  }
  if (z > -2900) return;
  // the mountains: meadows, scree, snow
  const e = sm((-2900 - z) / 260), q = G.noise2(x * .014, z * .014), steep = sm((slope - .62) / .4);
  if (s === 13 || s === 1 || s === 2) { const y = n * .5 + .5; to(c, mix(.17, .27, y) + q * .03, mix(.27, .33, y), mix(.085, .11, y), e * (s === 2 ? .3 : .9)); }
  if (s !== 8 && steep > 0) { const w = .5 + .5 * sin(h * .11 + q * 3 + x * .004), v = .8 + .2 * q; to(c, (.24 + .09 * w) * v, (.235 + .085 * w) * v, (.24 + .07 * w) * v, steep * .9 * e); if (q > .3) to(c, .4, .38, .35, (q - .3) * .9 * e); }
  const sn = sm((h - 830 - 150 * n - 90 * q) / 300) * (1 - sm((slope - .55) / .5)); if (sn > 0) to(c, .84, .88, .94, sn * .92);
  if (h > 1250) { const t = sm((slope - .82 - .22 * q) / .3) * sm((h - 1250) / 150); if (t > 0) { const w = .5 + .5 * sin(h * .07 + q * 4); to(c, .19 + .08 * w, .195 + .08 * w, .215 + .08 * w, t * .82); } else { c[0] *= .95 + .05 * q; c[1] *= .97 + .03 * q; } }
}

// ---------- models: things there are many of ----------
const M = (n, f, o) => S.model('n_' + n, f, o), rk = (k, seed, r, h, a, b, n = 7) => {   // a lump of rock: two rings and a top, top lighter than the sides
  const R = S.rng(seed), P = [0, 1].map(j => [...Array(n)].map((_, i) => { const t = (i + R() * .6 + j * .5) / n * TAU, q = r * (j ? .5 + .25 * R() : .85 + .3 * R()); return [cos(t) * q, j ? h * (.62 + .25 * R()) : -h * .35, sin(t) * q]; })), T = [r * .1, h, -r * .1];
  for (let i = 0; i < n; i++) { const i1 = (i + 1) % n, u = shade(a, .85 + .3 * R()), v = shade(b, .9 + .2 * R()); k.tri(P[0][i], P[1][i], P[0][i1], u); k.tri(P[0][i1], P[1][i], P[1][i1], u); k.tri(P[1][i], T, P[1][i1], v); }
};
const cone = (k, y, r, h, col, n = 7) => { for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + 1) / n * TAU; k.tri([cos(a) * r, y, sin(a) * r], [0, y + h, 0], [cos(b) * r, y, sin(b) * r], shade(col, .88 + .24 * (i % 2))); } };
M('fir', k => { k.cyl(0, -1, 0, .34, .26, 3, C(0x54402f), 5); cone(k, 1.4, 2.9, 4.2, 0x33513a); cone(k, 3.1, 2.75, 1.9, 0xf1f6fa); cone(k, 4, 2.2, 3.6, 0x33513a); cone(k, 5.4, 2.05, 1.7, 0xf4f8fb); cone(k, 6.4, 1.5, 3.8, 0xe9f0f5); }, {cap: 2200, shadow: true});
M('pine', k => { k.cyl(0, -1, 0, .32, .24, 3, C(0x5b4631), 5); cone(k, 1.6, 2.7, 4, 0x2f5a34); cone(k, 4, 2.1, 3.5, 0x37663a); cone(k, 6.4, 1.45, 3.4, 0x41723f); }, {cap: 1600, shadow: true});
M('stone', k => rk(k, 5, 1, .95, 0x74757a, 0xa3a5a8), {cap: 1400});
M('snowrock', k => rk(k, 9, 1, 1.1, 0x64676e, 0xf2f6fa), {cap: 900});
M('flower', k => { const r = S.rng(3); for (let i = 0; i < 9; i++) { const a = r() * TAU, d = r() * 1.5, x = cos(a) * d, z = sin(a) * d, h = .28 + r() * .4, w = .09; k.tri([x - w, -.05, z], [x + w, -.05, z], [x, h, z + .1], C(0x6d8f3e)); k.tri([x + w, -.05, z], [x - w, -.05, z], [x, h, z + .1], C(0x5a7c36)); if (i % 3) { const c = C([0xf6e05a, 0xffffff, 0xb889e0][i % 3 === 1 ? 0 : i % 2 ? 1 : 2]); k.tri([x - .13, h, z - .1], [x, h + .05, z + .16], [x + .13, h, z - .1], c); } } }, {cap: 1500});
M('juniper', k => { rk(k, 21, 1.1, .8, 0x3d5a35, 0x5b7a45, 6); }, {cap: 1400});
M('ice', k => { const r = S.rng(8); for (let i = 0; i < 5; i++) { const a = i * 1.3, d = i ? .75 : 0, h = i ? 1.4 + r() * 1.6 : 4, x = cos(a) * d, z = sin(a) * d, w = i ? .42 : .75; for (let q = 0; q < 5; q++) { const u = q / 5 * TAU, v = (q + 1) / 5 * TAU; k.tri([x + cos(u) * w, -.6, z + sin(u) * w], [x * 1.25, h, z * 1.25], [x + cos(v) * w, -.6, z + sin(v) * w], C(q & 1 ? 0xbfe2f2 : 0x8fc4df)); } } }, {cap: 350});
M('pole', k => { for (let i = 0; i < 4; i++) k.box(0, -.4 + i * .8, 0, .14, .8, .14, C(i & 1 ? 0xf5f5f5 : 0xe2452f)); k.box(0, 2.45, .0, .2, .22, .2, C(0xff9d3a), 0, true); }, {cap: 700});
// the desert's
M('saguaro', k => { const a = C(0x55804a), b = C(0x3f6a3b), lim = (x0, y0, z0, x1, y1, z1, r) => { for (let i = 0; i < 6; i++) { const u = i / 6 * TAU, v = (i + 1) / 6 * TAU, f = (t, y, x, z) => [x + cos(t) * r, y, z + sin(t) * r]; k.quad(f(u, y0, x0, z0), f(u, y1, x1, z1), f(v, y1, x1, z1), f(v, y0, x0, z0), i & 1 ? a : b); k.tri(f(u, y1, x1, z1), [x1, y1 + r * .8, z1], f(v, y1, x1, z1), a); } };
  lim(0, -.5, 0, 0, 6.2, 0, .42); k.box(.75, 2.5, 0, 1.3, .5, .5, b); lim(1.35, 2.5, 0, 1.4, 4.9, 0, .3); k.box(-.7, 3.3, .1, 1.1, .45, .45, b); lim(-1.2, 3.3, .1, -1.25, 5.2, .1, .27); }, {cap: 420, shadow: true});
M('scrub', k => { const r = S.rng(13); for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + r() * .4, d = .7 + r() * .5, h = .55 + r() * .6, w = .32, c = C(i % 3 ? 0x8c8c5c : 0xa39a66), s = sin(a), q = cos(a); k.tri([q * .1 - s * w, -.1, s * .1 + q * w], [q * d, h, s * d], [q * .1 + s * w, -.1, s * .1 - q * w], c); k.tri([q * .1 + s * w, -.1, s * .1 - q * w], [q * d, h, s * d], [q * .1 - s * w, -.1, s * .1 + q * w], c); } }, {cap: 1900});
M('spinifex', k => { const r = S.rng(17); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + r() * .5, d = .35 + r() * .5, h = .5 + r() * .5, w = .1, c = C(i & 1 ? 0xd9bd72 : 0xc2a45c), s = sin(a), q = cos(a); k.tri([-s * w, -.05, q * w], [q * d, h, s * d], [s * w, -.05, -q * w], c); k.tri([s * w, -.05, -q * w], [q * d, h, s * d], [-s * w, -.05, q * w], c); } }, {cap: 2200});
M('redrock', k => rk(k, 31, 1, .9, 0x9c5232, 0xc98455), {cap: 900});
M('slab', k => { rk(k, 33, 1.5, .42, 0x8f4a2e, 0xc07a4d, 6); rk(k, 34, .95, .8, 0xa85c38, 0xd8a070, 6); }, {cap: 450});
M('post', k => { k.box(0, -.3, 0, .14, 1.35, .1, C(0xf2f2ee)); k.box(0, .8, 0, .16, .16, .12, C(0xd8402c), 0, true); }, {cap: 500});
M('tele', k => { k.cyl(0, -1, 0, .2, .13, 10, C(0x6e5743), 5); k.box(0, 8, 0, 2.6, .16, .16, C(0x5d4937)); k.box(0, 7.2, 0, 1.8, .14, .14, C(0x5d4937)); for (const x of [-1.15, -.5, .5, 1.15]) k.box(x, 8.16, 0, .1, .22, .1, C(0x9fd0c4)); }, {cap: 140, shadow: true});
M('crack', k => { const r = S.rng(41), P = {}, p = (i, j) => P[i + ',' + j] || (P[i + ',' + j] = [(i + (j & 1) * .5 - 3) * 6.4 + (r() - .5) * 3, 0, (j - 3) * 5.6 + (r() - .5) * 2.6]), c = C(0xb5aa9b);
  const ln = (a, b) => { const dx = b[0] - a[0], dz = b[2] - a[2], l = hyp(dx, dz) || 1, w = .09 + r() * .07, x = -dz / l * w, z = dx / l * w; k.quad([a[0] - x, 0, a[2] - z], [a[0] + x, 0, a[2] + z], [b[0] + x, 0, b[2] + z], [b[0] - x, 0, b[2] - z], c); };
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { if (r() < .85) ln(p(i, j), p(i + 1, j)); if (r() < .7) ln(p(i, j), p(j & 1 ? i + 1 : i, j + 1)); } }, {cap: 260});

// ---------- scatter: what grows and lies about ----------
const PARTS = [], BY = new Map(), ck = (x, z) => Math.floor(x / 256) + ',' + Math.floor(z / 256);
function busy(x, z) { const i = Math.floor(x / 256), j = Math.floor(z / 256); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const L = BY.get(a + ',' + b); if (L) for (const p of L) if (abs(p.x - x) < p.r + 2 && abs(p.z - z) < p.r + 2) return true; } return false; }
const surfAt = (x, z) => G.surfaceAt(x, z), hc = G.hCoarse, slopeC = (x, z) => hyp(hc(x + 24, z) - hc(x - 24, z), hc(x, z + 24) - hc(x, z - 24)) / 48;
const free = (x, z) => !(x > 870 && x < 1530 && z > -3345 && z < -3172) && !busy(x, z) && !G.buildingsIn(x - 2, z - 2, x + 2, z + 2).length;
function* scatter(k, x0, z0) {
  const R = k.rnd, sinkFor = (x, z, r) => { const y = hR(x, z); return min(y, hR(x + r, z), hR(x - r, z), hR(x, z + r), hR(x, z - r)); };
  const mx = x0 + 128, mz = z0 + 128, dry = desert(mx, mz), N = 120; let n = 0;
  for (let i = 0; i < N; i++) {
    const x = x0 + R() * 256, z = z0 + R() * 256, a = R() * TAU, t = R(), q = R(); if (++n % 24 === 0) yield;
    if (S.half(x, z) !== 'north') continue; const s = surfAt(x, z); if (s === 0 || s === 9 || s === 10 || s === 14 || s === 11 || s === 5 || s === 4 || s === 3) continue;
    if (!free(x, z)) continue; const sl = slopeC(x, z), y = hR(x, z);
    if (dry) {
      if (s === 12) { if (i % 9 === 0 && (x - 5300) ** 2 / 1.9e6 + (z - 1300) ** 2 / 2.9e5 < 1) k.put('n_crack', x, 185.05, z, 1 + q * .35, a); continue; }
      const D = x > 5500 && z > 1850 && z < 2700; if (y < 6 || sl > .75 && t > .15) continue;
      const g = G.noise2(x * .011, z * .011);
      if (sl > .5) { if (t < .4) k.put(q < .5 ? 'n_redrock' : 'n_slab', x, sinkFor(x, z, 1), z, .8 + q * 1.8, a); continue; }
      if (D) { if (t < .3) k.put('n_spinifex', x, y, z, .8 + q * .7, a); continue; }
      if (t < .42) k.put('n_spinifex', x, y, z, .7 + q * .9, a); else if (t < .72) { if (g > -.35) k.put('n_scrub', x, y, z, .7 + q * 1.1, a, .8 + q * .8); }
      else if (t < .86) k.put(q < .7 ? 'n_redrock' : 'n_slab', x, sinkFor(x, z, .5) - .05, z, .25 + q * q * 1.1, a, .25 + q * .7); else if (g > .05 && z < 2500 && t < .93) k.put('n_saguaro', x, y, z, .65 + q * .7, a, .7 + q * .75);
      // small company round a bush: things grow in clumps
      if (t > .5 && t < .6) for (let j = 0; j < 3; j++) { const b = x + (R() - .5) * 9, d = z + (R() - .5) * 9; k.put('n_spinifex', b, hR(b, d), d, .6 + R() * .6, R() * TAU); }
    } else {
      const w = G.noise2(x * .009, z * .009);
      if (s === 2) continue;
      if (sl > 1.25) { if (y > 1300 && t < .25) k.put('n_ice', x, sinkFor(x, z, 1), z, 1 + q * 1.8, a); continue; }
      if (y > 1750) { if (t < .22) k.put('n_snowrock', x, sinkFor(x, z, 2), z, 1.2 + q * 3, a, 1 + q * 3); else if (t < .3) k.put('n_ice', x, sinkFor(x, z, 1), z, 1 + q * 1.6, a); continue; }
      if (y > 880) {   // snow country
        if (w > -.15 && sl < 1 && t < .55) { k.put('n_fir', x, sinkFor(x, z, 1) - .1, z, .7 + q * .75, a, .75 + q * .8); if (t < .3) { const b = x + 5 + R() * 5, d = z + R() * 6; if (free(b, d) && surfAt(b, d) !== 9) k.put('n_fir', b, sinkFor(b, d, 1) - .1, d, .5 + R() * .5, a); } }
        else if (t < .75) k.put(sl > .7 || y > 1150 ? 'n_snowrock' : 'n_stone', x, sinkFor(x, z, 1), z, .5 + q * q * 2.6, a, .5 + q * 1.8); continue;
      }
      if (sl > .72) { if (t < .55) k.put('n_stone', x, sinkFor(x, z, 1.2), z, .5 + q * q * 2.8, a, .5 + q * 2); else if (t < .66) k.put('n_juniper', x, y, z, .7 + q, a); continue; }
      if (w > .12 && t < .6) { k.put('n_pine', x, sinkFor(x, z, 1) - .1, z, .75 + q * .7, a, .8 + q * .8); if (t < .35) { const b = x + 4 + R() * 6, d = z - R() * 6; if (free(b, d) && surfAt(b, d) !== 9) k.put('n_pine', b, sinkFor(b, d, 1) - .1, d, .5 + R() * .6, a); } }
      else if (t < .62) k.put('n_flower', x, y, z, .8 + q * .8, a); else if (t < .75) k.put('n_juniper', x, y - .1, z, .6 + q * .9, a); else if (t < .92) k.put('n_stone', x, sinkFor(x, z, .6), z, .25 + q * q * 1.8, a, .25 + q * 1.1);
      if (t < .5 && t > .3) for (let j = 0; j < 3; j++) { const b = x + (R() - .5) * 8, d = z + (R() - .5) * 8; k.put('n_flower', b, hR(b, d), d, .7 + R() * .8, R() * TAU); }
    }
  }
}

// ---------- a thing at a place: one function, run to draw it, to make it solid, and for its lamps, signs and moving bits ----------
const LAMPS = [], SIGNS = [], FLAGS = [], CARS = [], BULBS = [], DRAW = 0, SOLID = 1, EXTRA = 2;
class Place {
  constructor(t, mode, k, add) { this.t = t; this.m = mode; this.k = k; this.add = add; this.x = t.x; this.z = t.z; this.rot = t.rot; this.c = cos(t.rot); this.s = sin(t.rot); this.rnd = S.rng(t.seed); this.y = t.y === undefined ? hR(t.x, t.z) : t.y; }
  X(a, b) { return this.x + a * this.c - b * this.s; } Z(a, b) { return this.z + a * this.s + b * this.c; }
  g(a, b) { return hR(this.X(a, b), this.Z(a, b)); }                                   // the ground there
  R(a, b) { return a + (b - a) * this.rnd(); } pick(a) { return a[Math.floor(this.rnd() * a.length)]; }
  // stand on a level floor over sloping ground: the floor is at the highest corner, a plinth goes down past the lowest
  floor(w, d, col = 0x8b8984, up = .12) { let lo = 1e9, hi = -1e9; for (const a of [-.5, 0, .5]) for (const b of [-.5, 0, .5]) { const y = this.g(a * w, b * d); lo = min(lo, y); hi = max(hi, y); } this.y = hi + up; this.B(0, lo - .6 - this.y, 0, w, this.y - lo + .6, d, col); return this; }
  low(w, d) { this.y = min(this.g(0, 0), this.g(w / 2, d / 2), this.g(-w / 2, d / 2), this.g(w / 2, -d / 2), this.g(-w / 2, -d / 2)) - .1; return this; }
  b(a, y, b, w, h, d, col, r = 0, lit) { if (this.m === DRAW) this.k.box(this.X(a, b), this.y + y, this.Z(a, b), w, h, d, C(col), this.rot + r, lit); return this; }
  so(a, y, b, w, h, d, r = 0) { if (this.m === SOLID) this.add({x: this.X(a, b), z: this.Z(a, b), y: this.y + y, w, h, d, rot: this.rot + r}); return this; }
  B(a, y, b, w, h, d, col, r = 0) { this.b(a, y, b, w, h, d, col, r); return this.so(a, y, b, w, h, d, r); }
  c_(a, y, b, r0, r1, h, col, n = 8, lit) { if (this.m === DRAW) this.k.cyl(this.X(a, b), this.y + y, this.Z(a, b), r0, r1, h, C(col), n, lit); return this; }
  sc(a, y, b, r, h) { if (this.m === SOLID) this.add({x: this.X(a, b), z: this.Z(a, b), y: this.y + y, r, h}); return this; }
  C(a, y, b, r0, r1, h, col, n = 8) { this.c_(a, y, b, r0, r1, h, col, n); return this.sc(a, y, b, (r0 + r1) / 2, h); }
  roof(a, y, b, w, h, d, col, r = 0) { if (this.m === DRAW) this.k.roof(this.X(a, b), this.y + y, this.Z(a, b), w, h, d, C(col), this.rot + r); return this; }
  beam(a, y, b, a1, y1, b1, t, col, lit) { if (this.m === DRAW) this.k.beam(this.X(a, b), this.y + y, this.Z(a, b), this.X(a1, b1), this.y + y1, this.Z(a1, b1), t, C(col), lit); return this; }
  tri(p, q, r, col, lit) { if (this.m === DRAW) { const f = v => [this.X(v[0], v[2]), this.y + v[1], this.Z(v[0], v[2])]; this.k.tri(f(p), f(q), f(r), C(col), lit); } return this; }
  quad(p, q, r, s, col, lit) { this.tri(p, q, r, col, lit); return this.tri(p, r, s, col, lit); }
  // a flat panel on a wall: f = which way it faces (0 front, 1 right, 2 back, 3 left)
  pane(a, y, b, w, h, col, f = 0, lit) { const nx = [0, 1, 0, -1][f], nz = [1, 0, -1, 0][f], u = nz * w / 2, v = -nx * w / 2; return this.quad([a - u, y, b - v], [a + u, y, b + v], [a + u, y + h, b + v], [a - u, y + h, b - v], col, lit); }
  win(a, y, b, w, h, f = 0, on = this.rnd() < .7) { return this.pane(a, y, b, w, h, on ? 0xffc56e : 0x33424d, f, on); }
  // laid over the ground (paths, yards)
  lay(a, b, w, d, col, up = .07, step = 6) { if (this.m !== DRAW) return this; const n = max(1, Math.ceil(w / step)), m = max(1, Math.ceil(d / step)), H = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const x = a - w / 2 + w * i / n, z = b - d / 2 + d * j / m; H.push([x, this.g(x, z) + up - this.y, z]); } for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const q = i * (m + 1) + j; this.quad(H[q], H[q + 1], H[q + m + 2], H[q + m + 1], col); } return this; }
  lamp(a, y, b, size = 3, pool = 9, col = WARM) { if (this.m === EXTRA) LAMPS.push([this.X(a, b), this.y + y, this.Z(a, b), col, size, pool]); return this; }
  post(a, b, h = 5, col = WARM, arm = 0) { const y = this.g(a, b) - this.y; this.b(a, y - .4, b, .16, h + .4, .16, 0x3b4046); if (arm) this.b(a + arm / 2, y + h, b, abs(arm), .1, .1, 0x3b4046); this.b(a + arm, y + h - .22, b, .5, .22, .34, col, 0, true); return this.lamp(a + arm, y + h - .1, b, 3.2, h * 1.9, col); }
  mast(a, b, h, f = 0) { const y = this.g(a, b) - this.y; this.c_(a, y - .6, b, .34, .2, h + .6, 0x8d9499, 6).sc(a, y - .6, b, .4, h + .6); this.b(a, y + h, b, 3.6, 1.5, .35, 0x4a5056, f); for (const q of [-1.2, 0, 1.2]) for (const w of [.1, .8]) this.b(a + q * cos(f) - .22 * sin(f), y + h + w, b + q * sin(f) + .22 * cos(f), .8, .5, .1, COOL, f, true); return this.lamp(a, y + h + .8, b, 11, 0, COOL).lamp(a - sin(f) * h * .9, 1, b + cos(f) * h * .9, 0, h * 1.25, COOL); }
  flag(a, b, h, col, s = 1) { const y = this.g(a, b) - this.y; this.b(a, y - .3, b, .11 * s, h + .3, .11 * s, 0xdfe3e6); if (this.m === EXTRA) FLAGS.push([this.X(a, b), this.y + y + h, this.Z(a, b), C(col), s]); return this; }
  sign(a, y, b, w, h, text, o = {}) { const r = o.r || 0; if (!o.bare) this.b(a, y, b, w + .2, h + .2, .16, o.edge || 0x3a3f45, r); if (this.m === EXTRA) { SIGNS.push([this.X(a, b), this.y + y + .1, this.Z(a, b), w, h, text, this.rot + r, o.bg || '#1f4f3a', o.fg || '#ffffff', .1]); if (o.two) SIGNS.push([this.X(a, b), this.y + y + .1, this.Z(a, b), w, h, text, this.rot + r + PI, o.bg || '#1f4f3a', o.fg || '#ffffff', .1]); } return this; }
  board(a, b, w, h, up, text, o = {}) { const y = this.g(a, b) - this.y, r = o.r || 0; for (const s of [-1, 1]) this.b(a + s * w * .38 * cos(r), y - .5, b + s * w * .38 * sin(r), .16, up + h + .4, .14, o.leg || 0x6d5a48); return this.sign(a - .12 * sin(r), y + up, b + .12 * cos(r), w, h, text, o); }
  car(a, b, r, col, s = 1) { if (this.m === SOLID) this.add({x: this.X(a, b), z: this.Z(a, b), y: this.g(a, b) - .2, w: 4.3 * s, d: 1.85 * s, h: 1.35 * s, rot: this.rot + r}); else if (this.m === EXTRA) CARS.push([this.X(a, b), this.g(a, b), this.Z(a, b), this.rot + r, C(col), s]); return this; }
  bulbs(a, y, b, a1, y1, b1, n = 9, sag = 1, cols = [0xffc56e]) { let P = [a, y, b]; for (let i = 1; i <= n; i++) { const t = i / n, Q = [mix(a, a1, t), mix(y, y1, t) - 4 * sag * t * (1 - t), mix(b, b1, t)]; this.beam(P[0], P[1], P[2], Q[0], Q[1], Q[2], .035, 0x33363a); if (i < n) { this.b(Q[0], Q[1] - .2, Q[2], .2, .2, .2, cols[i % cols.length], 0, true); if (this.m === EXTRA) LAMPS.push([this.X(Q[0], Q[2]), this.y + Q[1] - .1, this.Z(Q[0], Q[2]), C(cols[i % cols.length]), 1.1, 0]); } P = Q; } return this; }
  drum(a, b, col = 0x3f6fa0) { const y = this.g(a, b) - this.y; return this.C(a, y - .1, b, .32, .32, 1, col, 7); }
  crate(a, b, s, col = 0x9a7a50, r = 0) { const y = this.g(a, b) - this.y; return this.B(a, y - .15, b, s, s + .15, s, col, r); }
  fire(a, b) { const y = this.g(a, b) - this.y; for (let i = 0; i < 6; i++) this.b(a + cos(i * 1.047) * .8, y - .1, b + sin(i * 1.047) * .8, .4, .35, .4, 0x55524e, i); this.beam(a - .6, y + .1, b, a + .6, y + .3, b, .16, 0x4a3423).beam(a, y + .1, b - .6, a, y + .3, b + .6, .16, 0x4a3423).c_(a, y + .1, b, .38, 0, 1.1, 0xff8a2a, 5, true).c_(a, y + .1, b, .2, 0, .8, 0xffe08a, 5, true); return this.lamp(a, y + .7, b, 4, 9, C(0xff9440)); }
  tent(a, b, col, r = 0, s = 1) { const y = this.g(a, b) - this.y; return this.roof(a, y - .05, b, 2.6 * s, 1.5 * s, 2.3 * s, col, r).pane(a, y, b, .1, .1, col); }
  // a tall rock: rings of layers, narrowing by prof(t); solid with the same outline
  spire(a, b, r, h, o = {}) {
    const y = min(this.g(a, b), this.g(a + r, b), this.g(a - r, b), this.g(a, b + r), this.g(a, b - r)) - 1.5 - this.y, n = o.n || 9, m = o.m || max(3, Math.round(h / 6)), prof = o.prof || (t => 1 - .72 * t * t), J = [], ph = this.rnd() * TAU, lx = (this.rnd() - .5) * h * .1, lz = (this.rnd() - .5) * h * .1;
    for (let j = 0; j <= m; j++) { const q = .92 + .16 * this.rnd(); J.push([...Array(n)].map((_, i) => { const t = ph + (i + .3 * this.rnd()) / n * TAU, R = r * prof(j / m) * q * (.88 + .24 * this.rnd()); return [a + lx * j / m + cos(t) * R, y + h * j / m, b + lz * j / m + sin(t) * R]; })); }
    if (this.m === DRAW) { const cols = o.cols, Y = this.y; for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const e = (i + 1) % n, cc = cols ? cols[(j + (o.off || 0)) % cols.length] : STRATA[Math.floor((Y + y + h * j / m) / LAYER + 100) % NS], c = shade(cc, .9 + .2 * ((i * 7 + j * 3) % 5) / 5); this.quad(J[j][i], J[j + 1][i], J[j + 1][e], J[j][e], c); }
      const T = [a + lx, y + h * 1.02, b + lz]; for (let i = 0; i < n; i++) this.tri(J[m][i], T, J[m][(i + 1) % n], o.cap ? C(o.cap) : shade(cols ? cols[0] : STRATA[2], 1.05)); }
    if (this.m === SOLID && !o.ghost) { const X = this.X(a + lx * .5, b + lz * .5), Z = this.Z(a + lx * .5, b + lz * .5), Y = this.y + y; this.add({x0: X - r, z0: Z - r, x1: X + r, z1: Z + r, top: Y + h, fn: (x, z) => { const d = hyp(x - X, z - Z) / r; if (d > .97 * prof(0)) return -1e9; let lo = 0, hi = 1; if (d <= prof(1)) return Y + h; for (let i = 0; i < 7; i++) { const t = (lo + hi) / 2; if (prof(t) >= d) lo = t; else hi = t; } return Y + h * lo; }}); }
    return this;
  }
  wire(P, Q, sag, n = 5, t = .07, col = 0x2c2f33) { if (this.m !== DRAW) return this; let A = P; for (let i = 1; i <= n; i++) { const u = i / n, B = [mix(P[0], Q[0], u), mix(P[1], Q[1], u) - 4 * sag * u * (1 - u), mix(P[2], Q[2], u)]; this.k.beam(A[0], A[1], A[2], B[0], B[1], B[2], t, C(col)); A = B; } return this; }   // map coordinates
}
// at(x, z, r, fn, {rot, y, far}): r = how far it reaches (scatter keeps out); far = drawn at any distance
function at(x, z, r, fn, o = {}) { const t = Object.assign({x, z, r, fn, rot: 0, seed: PARTS.length * 7919 + 11}, o); PARTS.push(t); if (!t.far) { const k = ck(x, z); (BY.get(k) || BY.set(k, []).get(k)).push(t); } else { const k = ck(x, z); (BY.get(k) || BY.set(k, []).get(k)).push(t); } return t; }
const run = (t, mode, k, add) => { const p = new Place(t, mode, k, add); try { t.fn(p); } catch (e) { if (!t.bad) { t.bad = 1; console.error('north place at ' + t.x + ',' + t.z, e); } } };

// ---------- cliffs: crisp layers on the walls of the canyon and the mesas, laid just proud of the ground ----------
// (x, z) -> the height of the wall's foot and top, joined by layers at the same heights everywhere
function cliff(k, A, B, u, jag) {   // A, B: [foot x, foot y, foot z, top x, top y, top z] of two neighbouring stations; out: ground falls towards the foot
  const y0 = min(A[1], B[1]), y1 = max(A[4], B[4]); if (A[4] - A[1] < 7 || B[4] - B[1] < 7) return;
  const inv = s => .5 - sin(Math.asin(1 - 2 * s) / 3), pt = (P, y, j, id) => { const s = max(0, min(1, (y - P[1]) / (P[4] - P[1]))), v = inv(s); let nx = P[0] - P[3], nz = P[2] - P[5]; const l = hyp(nx, nz) || 1, o = 1 + jag * S.hash(id, j, 77) + (j & 1 ? 1 : 0); return [mix(P[0], P[3], v) + nx / l * o, y, mix(P[2], P[5], v) + nz / l * o]; };
  const ys = [y0 - .5]; for (let j = Math.ceil((y0 + 3) / LAYER); j * LAYER < y1 - 3; j++) ys.push(j * LAYER); ys.push(y1 + .3);
  for (let j = 0; j + 1 < ys.length; j++) {
    const cy = (a, P) => max(P[1] - .5, min(P[4] + .3, a)), a0 = cy(ys[j], A), a1 = cy(ys[j + 1], A), b0 = cy(ys[j], B), b1 = cy(ys[j + 1], B), id = Math.floor((ys[j] + ys[j + 1]) / 2 / LAYER + 100), c = shade(STRATA[id % NS], .92 + .16 * S.hash(u, j, 5));
    const p = pt(A, a0, id, u), q = pt(A, a1, id + 1, u), r = pt(B, b1, id + 1, u + 1), s = pt(B, b0, id, u + 1); const nx = A[0] - A[3], nz = A[2] - A[5];
    // facing out of the wall
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2]; if ((uy * vz - uz * vy) * nx + (ux * vy - uy * vx) * nz > 0) k.quad(p, q, r, s, c); else k.quad(p, s, r, q, c);
  }
}
const CANYON = [[3300, -2300], [4200, -2100], [5000, -2600], [5900, -2300], [6600, -2500]], MESA = [[3600, -1700, 250], [4700, -1500, 300], [6200, -1600, 220], [5600, -200, 180]];
// the wobble in the mesas' outline, as the ground makes it (value noise, slot 26)
function wob(x, z) { const f = (i, j) => { let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(26 + 1337, 0x9e3779b1); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1; }, i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j; u = u * u * u * (u * (u * 6 - 15) + 10); v = v * v * v * (v * (v * 6 - 15) + 10); const a = f(i, j), b = f(i + 1, j), c = f(i, j + 1), d = f(i + 1, j + 1), p = a + (b - a) * u; return p + (c + (d - c) * u - p) * v; }
function cliffs(k) {
  // along each side of the canyon: a fan of directions round the outside of a bend, one mitre on the inside, a half circle at the ends
  const L = CANYON.slice(1).map(([bx, bz], i) => { const [ax, az] = CANYON[i], l = hyp(bx - ax, bz - az); return {ax, az, l, dx: (bx - ax) / l, dz: (bz - az) / l}; });
  for (const sd of [-1, 1]) {
    const st = [], N = q => [-q.dz * sd, q.dx * sd], fan = (x, z, a, b, n) => { const t0 = Math.atan2(a[1], a[0]); let d = Math.atan2(b[1], b[0]) - t0; d = Math.atan2(sin(d), cos(d)); for (let i = 0; i <= n; i++) st.push([x, z, cos(t0 + d * i / n), sin(t0 + d * i / n)]); };
    fan(CANYON[0][0], CANYON[0][1], [-L[0].dx, -L[0].dz], N(L[0]), 5);
    L.forEach((q, i) => {
      const nx = L[i + 1], pv = L[i - 1], tn = w => { const c = q.dx * w.dx + q.dz * w.dz; return Math.sqrt((1 - c) / (1 + c)); }, inner = (u, w) => (u.dx * w.dz - u.dz * w.dx) * sd > 0, s0 = pv && inner(pv, q) ? 104 * tn(pv) : 0, s1 = q.l - (nx && inner(q, nx) ? 104 * tn(nx) : 0), n = Math.round((s1 - s0) / 23), [a, b] = N(q);
      for (let j = 1; j < n; j++) { const s = mix(s0, s1, j / n); st.push([q.ax + q.dx * s, q.az + q.dz * s, a, b]); }
      if (nx) { const x = nx.ax, z = nx.az, m = N(nx); if (inner(q, nx)) { const ux = a + m[0], uz = b + m[1], w = (ux * ux + uz * uz) / 2; st.push([x, z, ux / w, uz / w]); } else fan(x, z, [a, b], m, 4); }
    });
    fan(CANYON[4][0], CANYON[4][1], N(L[3]), [L[3].dx, L[3].dz], 5);
    for (let r = 0; r < 3; r++) { let P = null; const f = 30 + 80 * (r + .2) / 3, t = 30 + 80 * (r + .7) / 3; st.forEach(([x, z, nx, nz], i) => { const a = x + nx * f, b = z + nz * f, c = x + nx * t, d = z + nz * t, Q = [a, hR(a, b), b, c, hR(c, d), d]; if (P) cliff(k, P, Q, i + r * 300 + (sd > 0 ? 5000 : 0), .8); P = Q; }); }
  }
  MESA.forEach(([mx, mz, R], m) => { for (let r = 0; r < 4; r++) { let P = null; const N = 66; for (let i = 0; i <= N; i++) { const a = i / N * TAU, ca = cos(a), sa = sin(a), at = t => { let d = R + 140 * t; for (let q = 0; q < 4; q++) d = R + 140 * t - 25 * wob((mx + ca * d) / 90, (mz + sa * d) / 90); return [mx + ca * d, mz + sa * d]; }, F = at((r + .75) / 4), T = at((r + .35) / 4), Q = [F[0], hR(F[0], F[1]), F[1], T[0], hR(T[0], T[1]), T[1]]; if (P) cliff(k, P, Q, m * 900 + r * 100 + (i % N), 1.2); P = Q; } } });
}
// ---------- the mountains ----------
const TIMBER = [0x7a4f30, 0x6a4229, 0x8a6240, 0x5e4434, 0x94704c], SNOWY = 0xf0f5f9, STONE = 0x85837d, SPIN = {};
const spin = (p, type, a, y, b, r = 0, s = 1, o = 0) => { if (p.m === EXTRA) (SPIN[type] || (SPIN[type] = [])).push([p.X(a, b), p.y + y, p.Z(a, b), p.rot + r, s, o]); };
function chalet(p, w = 10, d = 9, h = 5.4, o = {}) {
  const col = o.col || p.pick(TIMBER), trim = p.pick([0xb23a2c, 0x2f6a56, 0xd9a441, 0x35608f, 0xe9e2d2]);
  p.floor(w + 1.4, d + 3.4, 0x7d7b76).B(0, 0, -.6, w, h, d, col).b(0, 0, -.6, w + .25, 2.1, d + .25, STONE);
  p.roof(0, h - .1, -.4, d + 3.2, 3.3, w + 3, 0x4a3426, PI / 2).roof(0, h + .22, -.4, d + 2.7, 3.35, w + 2.7, SNOWY, PI / 2).so(0, h, -.4, w * .55, 1.9, d + 2);
  p.b(0, 2.75, d / 2 - .1, w + .4, .18, 1.5, 0x5b4030).b(0, 2.95, d / 2 + .58, w + .4, .75, .1, trim); for (const s of [-1, 1]) p.b(s * w * .46, 0, d / 2 + .5, .22, 2.8, .22, 0x4a3426);
  p.b(w * .28, h + 1, -d * .25, .9, 3, .9, 0x77736c).b(w * .28, h + 4, -d * .25, 1.1, .25, 1.1, SNOWY);
  const f = d / 2 - .55; p.pane(-w * .28, 0, f + .14, 1.2, 2.15, 0x3a2a20).win(w * .12, .8, f + .14, 1.4, 1).win(w * .34, .8, f + .14, 1.2, 1); for (const a of [-.32, 0, .32]) p.win(a * w, 3.3, f, 1.4, 1.3, 0); p.win(0, h + .6, f + .02, 1, .9, 0);
  for (const s of [1, 3]) { const x = (s === 1 ? 1 : -1) * (w / 2 + .02); p.win(x, 3.3, -d * .25, 1.3, 1.2, s).win(x, 3.3, d * .15, 1.3, 1.2, s); }
  p.lamp(-w * .28, 2.5, f + .7, 2.6, 8); if (p.rnd() < .6) for (let i = 0; i < 3; i++) p.b(-w / 2 - .8, .1 + i * .42, -2, .8 - i * .15, .4, 3, i & 1 ? 0x9b7a55 : 0x87653f);   // the woodpile
}
const VX = [[-2662, -4774, 0], [-2624, -4777, .06], [-2586, -4772, -.05], [-2546, -4776, .04], [-2644, -4712, PI], [-2604, -4710, PI + .05], [-2566, -4713, PI - .04], [-2526, -4712, PI], [-2486, -4713, PI + .06], [-2448, -4716, PI - .05], [-2352, -4770, 1.2], [-2346, -4732, 1.75], [-2612, -4846, .05], [-2558, -4852, -.06], [-2508, -4862, .1], [-2688, -4742, -1.6]];
VX.forEach(([x, z, r], i) => at(x, z, 9, p => chalet(p, [10, 11, 9, 12][i % 4], [9, 8.5, 10][i % 3], i % 5 === 2 ? 7.6 : 5.4), {rot: r}));
at(-2520, -4743, 6, p => { p.lay(-8, 0, 316, 9, 0xd6dde3, .09, 9); });
for (let i = 0; i < 9; i++) at(-2664 + i * 36, -4743 + (i & 1 ? 5.6 : -5.6), 1, p => { p.post(0, 0, 4.4); p.b(0, 4.4, 0, .5, .16, .5, SNOWY); });
at(-2490, -4803, 17, p => {   // the lodge
  p.floor(31, 17, 0x7d7b76).B(-4, 0, 0, 20, 7.4, 12, 0x6f472c).b(-4, 0, 0, 20.3, 2.6, 12.3, STONE).roof(-4, 7.3, 0, 23, 5.2, 16, 0x46301f).roof(-4, 7.65, 0, 22.4, 5.2, 15.4, SNOWY).so(-4, 7.4, 0, 20, 2.6, 7);
  p.B(10.5, 0, 1.2, 9, 5, 9.5, 0x7d5535).roof(10.5, 4.95, 1.2, 11.5, 3.4, 11.5, 0x46301f, PI / 2).roof(10.5, 5.3, 1.2, 11, 3.4, 11, SNOWY, PI / 2); p.B(-15.4, 0, 1, 2.6, 13, 3, STONE).b(-15.4, 13, 1, 3, .4, 3.4, SNOWY);
  for (let i = 0; i < 6; i++) { p.win(-12.2 + i * 3.25, 3.7, 6.05, 1.9, 2.3, 0, i !== 2); if (i !== 3) p.win(-12.2 + i * 3.25, .7, 6.2, 1.7, 1.5, 0, true); p.win(-12 + i * 3.2, 3.6, -6.05, 1.6, 1.8, 2); } p.pane(-2.45, 0, 6.2, 2, 2.4, 0x2c1f16); for (const a of [8, 12.6]) p.win(a, 1.2, 5.98, 2, 2.2, 0, true);
  p.b(-4, .1, 7.6, 20, .2, 3, 0x8a6a48); for (let i = 0; i < 5; i++) p.b(-13.6 + i * 4.8, .2, 9, .24, 3, .24, 0x4a3426); p.b(-4, 3.1, 7.7, 21, .22, 3.4, SNOWY).sign(-4, 5.9, 6.3, 9, 1.2, 'SNOWGUM LODGE', {bg: '#3a2416', fg: '#ffe2a6'}); p.lamp(-9, 2.6, 8, 4, 12).lamp(1, 2.6, 8, 4, 12).lamp(10.5, 2.6, 6.8, 3, 8);
});
at(-2454, -4745, 7, p => {   // the square: a tall fir with lights, benches, a sledge
  p.y -= .2; p.C(0, 0, 0, .5, .4, 3, 0x54402f, 7); for (const [y, r, h] of [[1.8, 4, 5], [4.6, 3.2, 4.6], [7.4, 2.4, 4.2], [10.2, 1.5, 3.6]]) p.c_(0, y, 0, r, 0, h, 0x2c5434, 9); const L = [0xff5a45, 0xffd75a, 0x5ac8ff, 0x8aff7a, 0xffffff]; for (let i = 0; i < 30; i++) { const y = 2 + i * .37, t = i * 2.4, r = 4 - (y - 1.8) * .29; p.b(cos(t) * r, y, sin(t) * r, .26, .26, .26, L[i % 5], 0, true); } p.b(0, 13.6, 0, .7, .7, .7, 0xffe27a, .78, true).lamp(0, 6, 0, 9, 13).lamp(0, 14, 0, 4, 0);
  for (const [a, b, r] of [[6.4, 0, 1.57], [-6.4, 0, 1.57]]) p.b(a, .5, b, 2.4, .12, .6, 0x8a6a48, r).b(a, .2, b, 1.8, .4, .3, 0x55595e, r);
});
for (const x of [-2640, -2574, -2508]) at(x, -4743, 1, p => p.bulbs(-10, 6.4, 6, 10, 6.4, -6, 9, .9, [0xffc56e, 0xffd99a]).b(-10, -.5, 6, .14, 7, .14, 0x4a3426).b(10, -.5, -6, .14, 7, .14, 0x4a3426));
at(-2700, -4722, 6, p => { p.board(0, 0, 9, 2.1, 2.2, 'SNOWGUM VILLAGE\nLodge  -  Gondola', {bg: '#234a63', leg: 0x5b4030}).b(0, 4.5, .1, 9.6, .3, .5, SNOWY); }, {rot: .9});
at(-2410, -4770, 11, p => {   // the ice rink
  p.floor(22, 13, 0x6e7a80, .05).b(0, 0, 0, 20.6, .06, 11.6, 0xb9e4f2); for (const s of [-1, 1]) { p.B(0, 0, s * 6.2, 21, .8, .25, 0xe8eef2).b(0, .8, s * 6.2, 21, .08, .3, 0xc23a30); if (s > 0) p.B(s * 10.6, 0, 0, .25, .8, 12.4, 0xe8eef2); } p.post(-10, 6.8, 5).post(10, 6.8, 5).post(-10, -6.8, 5).post(10, -6.8, 5).bulbs(-10, 4.9, 6.8, 10, 4.9, -6.8, 11, .7).bulbs(-10, 4.9, -6.8, 10, 4.9, 6.8, 11, .7);
}, {rot: .1});
at(-2584, -4738, 3, p => { for (const [a, s] of [[0, 1], [2.4, .6]]) p.c_(a, -.2, 0, .8 * s, .9 * s, 1.1 * s, SNOWY, 8).c_(a, .8 * s, 0, .62 * s, .6 * s, .8 * s, SNOWY, 8).c_(a, 1.55 * s, 0, .42 * s, .3 * s, .65 * s, SNOWY, 7).b(a, 1.75 * s, .5 * s, .1, .1, .5 * s, 0xf08030).b(a, 2.15 * s, 0, .7 * s, .4 * s, .7 * s, 0x2c2f36).b(a, 1.45 * s, 0, 1 * s, .18 * s, 1 * s, 0xc23a30); });
at(-2690, -4796, 6, p => { p.low(6, 4).B(0, .3, 0, 5.4, 1, 3.6, 0x2b2e33).B(-.6, 1.3, 0, 3, 1.9, 2.6, 0xd8452f).pane(.92, 1.7, 0, 2.2, 1.2, 0x2f4756, 1).b(3.6, .3, 0, .3, 1.5, 4.6, 0xd8a02f).b(-3.4, .4, 0, 1.6, .5, 4.2, 0x55595e).b(-.6, 3.2, 0, .5, .3, .5, 0xffa030, 0, true); }, {rot: .5});   // the piste machine
// the gondola: from the village up to the saddle
const GP = [[-4836, 7.5], [-4990, 17], [-5130, 17], [-5250, 15], [-5370, 16], [-5404, 13], [-5440, 9]].map(([z, h]) => [z, h]), GX = -2400; let GY = null;
const gy = () => GY || (GY = GP.map(([z, h]) => hR(GX, z) + h));
function gstation(p, top) {
  p.floor(13, 18, 0x74736f).B(-7.2, 0, 0, 1.2, 8.5, 17, 0x8a5b39).B(7.2, 0, 0, 1.2, 8.5, 17, 0x8a5b39).so(0, 7.6, 0, 14, 2, 17).b(0, 7.6, 0, 15.6, .6, 18.4, 0x4a3426).roof(0, 8.2, 0, 19, 3, 16.6, 0x46301f, PI / 2).roof(0, 8.5, 0, 18.6, 3.05, 16.2, SNOWY, PI / 2);
  p.b(0, 0, -8.2, 13, .9, .4, 0x3b4046).c_(0, 6.2, -1, 3.1, 3.1, .4, 0xd8a02f, 14); for (const s of [1, 3]) for (const b of [-5, 0, 5]) p.win(s === 1 ? 7.82 : -7.82, 3, b, 2.6, 2.4, s, true); p.lamp(0, 5, 6, 6, 14).lamp(0, 5, 11, 0, 12).sign(0, 8.6, 9.4, 9, 1.3, top ? 'SADDLE STATION\n1540 m' : 'CALDER GONDOLA', {bg: '#a3271d'});
}
at(GX, -4836, 13, p => gstation(p), {far: 1}); at(GX, -5446, 13, p => gstation(p, true), {rot: PI, far: 1});
GP.slice(1, -1).forEach(([z, h], i) => at(GX, z, 4, p => { p.y = hR(GX, z); p.C(0, -4, 0, 1.1, .6, h + 4, 0x9aa3a9, 8).b(0, h, 0, 8.4, .5, .6, 0xc8402e).so(0, h - .5, 0, 8, 1, .8); for (const s of [-1, 1]) p.b(s * 3.4, h - .5, 0, .5, .5, 3, 0x3b4046); p.lamp(0, h + .8, 0, 2.6, 0, RED).b(0, h + .5, 0, .35, .4, .35, RED, 0, true); }, {far: 1}));
at(GX, -5000, 1, p => { const Y = gy(); for (const s of [-3.4, 3.4]) for (let i = 0; i + 1 < GP.length; i++) p.wire([GX + s, Y[i], GP[i][0]], [GX + s, Y[i + 1], GP[i + 1][0]], i < 4 ? 2.5 : .2, i < 4 ? 5 : 1, .16); }, {far: 1});
// up on the saddle, and the trail to what lies behind it
at(-2436, -5468, 9, p => { chalet(p, 13, 10, 6, {col: 0x8a2f26}); p.sign(0, 5.2, 4.6, 7, 1, 'SADDLE HUT', {bg: '#5b1a14', fg: '#ffe2a6'}); p.flag(9, 4, 9, 0xd8402c, 1.3); }, {rot: PI});
const TR = [[-2404, -5478], [-2396, -5510], [-2384, -5545], [-2370, -5580], [-2356, -5615], [-2346, -5650], [-2338, -5685], [-2332, -5722]];
TR.forEach(([x, z], i) => at(x, z, 2, p => { p.c_(0, -.3, 0, .9, .65, .7, 0x7d7f84, 6).c_(.1, .4, 0, .62, .4, .5, 0x8f9195, 6).c_(0, .85, 0, .38, .2, .4, 0xa3a5a8, 6).b(.9, -.4, 0, .1, 2.6, .1, 0xe2452f).b(.9, 2.1, 0, .16, .16, .16, 0xffb060, 0, true).lamp(.9, 2.2, 0, 1.6, 3); if (i === 0) p.board(-3, 0, 4.4, 1.2, 1.3, 'HOLLOW TRAIL\nnobody comes back bored', {bg: '#5b4030', r: .3}); }));
at(-2326, -5772, 15, p => {   // the hollow: a family of giants round a ring of lanterns
  const man = (a, b, s, hat, r) => { const y = p.g(a, b) - p.y - .8 * s, f = sin(-r), g = cos(r); p.c_(a, y, b, 2.4 * s, 3.1 * s, 2.4 * s, SNOWY, 11).c_(a, y + 2.4 * s, b, 3.1 * s, 2 * s, 2.2 * s, SNOWY, 11).c_(a, y + 4.4 * s, b, 2 * s, 2.3 * s, 1.5 * s, 0xf6fafc, 10).c_(a, y + 5.9 * s, b, 2.3 * s, 1.3 * s, 1.5 * s, 0xf6fafc, 10).c_(a, y + 7.2 * s, b, 1.4 * s, 1.6 * s, 1.2 * s, 0xf9fcfe, 9).c_(a, y + 8.4 * s, b, 1.6 * s, .9 * s, 1.1 * s, 0xf9fcfe, 9).sc(a, y, b, 2.7 * s, 9 * s);
    p.c_(a, y + 7 * s, b, 1.75 * s, 1.75 * s, .5 * s, hat, 9).c_(a, y + 9.3 * s, b, 1.5 * s, 1.5 * s, .2 * s, 0x25282e, 9).c_(a, y + 9.4 * s, b, 1 * s, .95 * s, 1.6 * s, 0x25282e, 9).beam(a + f * 1.4 * s, y + 8.2 * s, b + g * 1.4 * s, a + f * 3 * s, y + 8 * s, b + g * 3 * s, .34 * s, 0xf08030); for (const q of [-.55, .55]) p.b(a + f * 1.45 * s + g * q * s, y + 8.7 * s, b + g * 1.45 * s - f * q * s, .3 * s, .3 * s, .3 * s, 0xffd060, r, true); for (const q of [3.2, 4, 5.2]) p.b(a + f * 2.3 * s, y + q * s, b + g * 2.3 * s, .4 * s, .4 * s, .4 * s, 0x25282e, r); p.beam(a + g * 2 * s, y + 5.4 * s, b - f * 2 * s, a + g * 5 * s, y + 7.4 * s, b - f * 5 * s, .22 * s, 0x5b4030).beam(a - g * 2 * s, y + 5.4 * s, b + f * 2 * s, a - g * 5 * s, y + 4.6 * s, b + f * 5 * s, .22 * s, 0x5b4030); };
  man(0, -6, 1.35, 0xc23a30, 0); man(11, 1, .8, 0x2f6fa5, 1.2); man(-10, 2, .6, 0x3a8a5a, -1.1); man(-6, 8, .35, 0xd9a441, -2.4); p.fire(1, 5); for (let i = 0; i < 10; i++) { const t = i * .628, a = cos(t) * 14, b = 1 + sin(t) * 12, y = p.g(a, b) - p.y; p.b(a, y - .2, b, .5, .9, .5, 0x3b4046).b(a, y + .7, b, .34, .4, .34, 0xffc56e, 0, true).lamp(a, y + .9, b, 2.4, 5); }
}, {rot: 0});
// ski jump
at(-3126, -5326, 6, p => { p.low(6, 6).B(0, -2, 0, 5, 16, 5, 0x8a5b39).b(0, 14, 0, 6.6, .5, 6.6, 0x4a3426).so(0, 14, 0, 6.4, 4, 6.4).b(0, 14.5, 0, 6, 3, 6, 0xdfe4e8).b(0, 17.5, 0, 7.2, .4, 7.2, SNOWY); for (const f of [0, 1, 2, 3]) p.win([0, 3.02, 0, -3.02][f], 15.3, [3.02, 0, -3.02, 0][f], 5, 1.6, f, true); p.sign(0, 11, 2.7, 4.4, 1.5, 'JUDGES', {bg: '#1f3f73'}).lamp(0, 18.4, 0, 4, 0, RED); }, {far: 1, rot: -PI / 2});
for (let i = 0; i < 9; i++) for (const s of [-1, 1]) at(-3100 + s * 9, -5462 + i * 21, 1, p => { if (i % 2) p.post(0, 0, 4, COOL); else p.flag(0, 0, 5.5, [0xd8402c, 0x2f6fa5, 0xf0c040][(i + (s > 0)) % 3], 1.2); });
at(-3072, -5296, 3, p => p.mast(0, 0, 17, 1.9)); at(-3130, -5250, 3, p => p.mast(0, 0, 17, -2.2));
at(-3084, -5268, 4, p => p.board(0, 0, 6, 1.5, 2, 'JUMP RECORD\nis yours to set', {bg: '#1f3f73'}), {rot: PI / 2});
// Mt Calder: the camp behind the observatory
at(-1012, -5668, 13, p => {
  for (const [a, b, c, r] of [[-8, 3, 0xe8762c, .4], [-1, 6, 0xe8b02c, -.3], [7, 4, 0xd8402c, 2.6]]) { const y = p.g(a, b) - p.y; p.c_(a, y - .3, b, 2.3, 2, 1.1, c, 9).c_(a, y + .8, b, 2, .5, 1, shade(c, .9), 9).pane(a + sin(-r) * 2.12, y, b + cos(r) * 2.12, 1, 1.3, 0x3a2a20).lamp(a, y + 1, b, 4, 6, C(0xffa850)); }
  const y = p.g(12, -6) - p.y; p.B(12, y - 1, -6, 6, 3.8, 4, 0xc8402e).b(12, y + 2.8, -6, 6.6, .3, 4.6, SNOWY).win(12, y + .9, -3.98, 1.6, 1, 0, true).b(9, y + 2.8, -7, .12, 6, .12, 0xb8bfc4).c_(14, y + 3, -6, .1, 1, .5, 0xe8ecef, 9).lamp(12, y + 2.4, -3.5, 3, 7);
  for (let i = 0; i < 3; i++) { const q = -10 + i * 3.4, g = p.g(q, -7) - p.y; p.quad([q - 1.4, g + .5, -6], [q + 1.4, g + .5, -6], [q + 1.4, g + 1.9, -7.6], [q - 1.4, g + 1.9, -7.6], 0x1f3560).b(q, g - .3, -7.4, .12, 2, .12, 0x8d9499); }
  for (const [a, b, r] of [[2, -7, .3], [5, -9, .6]]) { const g = p.g(a, b) - p.y; p.b(a, g + .25, b, 2.8, .5, .7, 0x2f6fa5, r).b(a, g + .75, b, 1.4, .3, .5, 0x25282e, r).b(a, g, b, 3.2, .14, 1.1, 0x25282e, r); }
  p.fire(0, 0); const f = [0xd8402c, 0x2f6fa5, 0xf0c040, 0x3a8a5a, 0xf5f5f5]; for (const [q, w] of [[-14, -9], [15, 8]]) { const g = p.g(q, w) - p.y; p.b(q, g - .5, w, .14, 6.5, .14, 0x8d9499); for (let i = 1; i < 12; i++) { const t = i / 12, a = mix(q, 12, t), b = mix(w, -6, t), h = mix(g + 6, y + 8.6, t) - 5 * t * (1 - t); p.tri([a - .35, h, b], [a + .35, h, b], [a, h - .7, b], f[i % 5]).tri([a + .35, h, b], [a - .35, h, b], [a, h - .7, b], f[i % 5]); } }
  p.flag(-14, 9, 8, 0xd8402c, 1.6);
});
at(-1046, -5640, 5, p => { for (const [r, y, h] of [[2.2, -.4, 1.2], [1.6, .8, 1], [1, 1.8, .9], [.5, 2.7, .7]]) p.c_(0, y, 0, r, r * .8, h, 0x6d6f76, 7); p.sc(0, 0, 0, 1.6, 2.6).b(0, 3.2, 0, .1, 2.4, .1, 0xdfe3e6).board(4, 1, 5, 1.6, 1.2, 'MT CALDER 2400 m\nTop of the map', {bg: '#234a63', r: -.4}); });
at(-956, -5566, 3, p => p.board(0, 0, 4.4, 1.5, 1, 'SHEER DROP\nmind the edge', {bg: '#d8a02f', fg: '#1b1b1b', r: PI}));
// crags: broken teeth on the ridges
const GREY = [0x595c66, 0x6b6e77, 0x50535c, 0x7a7d86].map(C);
for (const [x, z, r, h, n] of [[-3440, -5952, 16, 46, 0], [-3352, -5966, 11, 30, 1], [-3480, -6050, 20, 38, 2], [-3300, -6060, 13, 34, 3], [1762, -5872, 17, 52, 4], [1846, -5880, 12, 34, 5], [1790, -5968, 20, 40, 6], [1880, -5950, 10, 28, 7], [3150, -4775, 15, 48, 8], [3240, -4762, 11, 30, 9], [3170, -4860, 19, 40, 1], [3262, -4850, 9, 26, 2], [-1180, -5700, 12, 30, 3], [-840, -5690, 14, 34, 4], [-2180, -5620, 14, 40, 5], [-2560, -5640, 16, 44, 6], [-2600, -5540, 11, 30, 7], [620, -5450, 15, 38, 8], [2500, -5350, 16, 42, 9], [-4300, -5300, 15, 40, 0], [-420, -5350, 13, 34, 1]])
  at(x, z, r + 3, p => { p.spire(0, 0, r, h, {n: 7, m: 4, cols: GREY, off: n, prof: t => 1 - .86 * Math.pow(t, .8), cap: SNOWY}); p.spire(r * .9, r * .5, r * .55, h * .5, {n: 6, m: 3, cols: GREY, off: n + 1, prof: t => 1 - .85 * t, cap: SNOWY}); }, {far: 1, rot: n});
// ---------- the lake ----------
const LK = 640;
at(576, -3640, 14, p => {   // the boathouse, on piles over the water, and its jetty
  p.y = LK; p.B(0, .5, 0, 14, .6, 12, 0x7a6248).so(0, -6, 0, 14, 6.6, 12).B(-1, 1.1, -1, 10, 4.2, 8, 0x9a3226).roof(-1, 5.2, -1, 12, 2.9, 10.4, 0x3f4a50).so(-1, 5.2, -1, 9, 1.4, 5).b(-1, 5, -1, 10.4, .3, 8.4, 0xe9e2d2); for (const a of [-6, 0, 6]) for (const b of [-5, 5]) p.b(a, -6, b, .5, 6.6, .5, 0x5b4a38);
  p.pane(4.03, 1.2, -1, 5, 3, 0x2f2a26, 1).win(-1, 2.2, 3.03, 1.6, 1.4, 0, true).win(-4, 2.2, 3.03, 1.6, 1.4, 0, true).sign(-1, 4.1, 3.2, 7, .9, 'GLACIER LAKE BOATS', {bg: '#16384a'}).lamp(-1, 4, 3.8, 3.4, 9).lamp(4.8, 4, -1, 3, 8);
  p.b(29, .55, 0, 44, .35, 3, 0x86705a).so(29, -8, 0, 44, 8.9, 3); for (let i = 0; i < 8; i++) for (const s of [-1.5, 1.5]) p.b(9 + i * 5.8, -8, s, .34, 9.9, .34, 0x5b4a38); p.b(47, .55, -7, 3, .35, 14, 0x86705a).so(47, -8, -7, 3, 8.9, 14); for (const i of [14, 26, 38, 50]) p.b(i, .9, 1.35, .12, 2.6, .12, 0x3b4046).b(i, 3.4, 1.35, .3, .3, .3, 0xffc56e, 0, true).lamp(i, 3.5, 1.35, 2.6, 0);
  p.b(3, 1.1, 4.8, 2.4, .5, .9, 0xe0a030).b(5, 1.1, 4.6, 2.6, .4, .9, 0x3a8a5a, .3); spin(p, 'row', 33, 0, 4.4, .1); spin(p, 'row', 20, 0, -4.2, 3); spin(p, 'sail', 47, 0, -19, 1.7); spin(p, 'sail', 39, 0, -9, 1.5, .8);
});
at(545, -3640, 7, p => { p.k; let P = null; for (let i = 0; i <= 11; i++) { const a = -13 + i * 3, y = max(p.g(a, 0) - p.y, LK + 1.1 - p.y) + .12; if (P) p.quad([P[0], P[1], 1.6], [a, y, 1.6], [a, y, -1.6], [P[0], P[1], -1.6], i & 1 ? 0x8a7255 : 0x7a6248); P = [a, y]; if (i % 2 === 0) p.b(a, y - .3, -1.7, .12, 1.3, .12, 0x5b4a38); } });
at(438, -3800, 17, p => {   // lookout, kiosk and lay-by where Lake Road meets the water
  p.lay(24, 0, 26, 34, 0x8f8b83, .06, 9); p.floor(9, 7).B(0, 0, 0, 8, 3.6, 6, 0xe4d8bf).roof(0, 3.55, 0, 10, 2, 8, 0x9a3226).win(-2, 1, 3.03, 2.6, 1.4, 0, true).pane(2, 0, 3.03, 1.2, 2.2, 0x4a3426).sign(0, 3.7, 3.7, 5, .8, 'LAKEVIEW KIOSK', {bg: '#9a3226'}).lamp(0, 3, 4, 3.4, 9);
  for (const [a, b] of [[-4, 9], [3, 10], [9, 8]]) p.b(a, p.g(a, b) - p.y + .7, b, 1.9, .1, 1, 0x8a6a48).b(a, p.g(a, b) - p.y - .1, b, .3, .8, .3, 0x55595e).c_(a, p.g(a, b) - p.y + 2.3, b, 1.7, 0, .7, [0xd8402c, 0xf0c040, 0x2f6fa5][abs(a) % 3], 8).b(a, p.g(a, b) - p.y + .7, b, .08, 1.8, .08, 0xdfe3e6); p.post(14, -14, 6).post(14, 14, 6);
});
at(462, -3800, 12, p => { p.car(-3, -8, .1, 0x2f6fa5).car(-3, -4, -.04, 0xd8d8d4).car(-3, 9, .05, 0x3a8a5a); });
at(420, -3655, 22, p => {   // the campground
  const V = [[-12, -8, .3, 0xe8e4da], [4, -14, -.5, 0xc8d8dc], [-10, 10, 1.2, 0xe8d8b0]]; for (const [a, b, r, c] of V) { const y = p.g(a, b) - p.y; p.B(a, y + .5, b, 5.6, 2.1, 2.3, c, r).b(a, y + 1.2, b, 5.64, .3, 2.34, 0xb23a2c, r).b(a, y, b, 1.2, .6, 2.4, 0x25282e, r).b(a, y + 2.6, b, 5.8, .1, 2.4, 0xf5f5f5, r); p.lamp(a, y + 2, b + 1.6, 2.4, 5); }
  p.tent(8, 4, 0x3a8a5a, .4, 1.3).tent(13, -3, 0xe8762c, -.8, 1.2).tent(-1, 14, 0x2f6fa5, 1.2, 1.3).tent(6, 13, 0xd8b030, .2, 1.1); p.fire(2, 2); for (let i = 0; i < 5; i++) p.beam(2 + cos(i * 1.2 + .4) * 3.2 - .8 * sin(i * 1.2 + .4), p.g(2, 2) - p.y + .25, 2 + sin(i * 1.2 + .4) * 3.2 + .8 * cos(i * 1.2 + .4), 2 + cos(i * 1.2 + .4) * 3.2 + .8 * sin(i * 1.2 + .4), p.g(2, 2) - p.y + .25, 2 + sin(i * 1.2 + .4) * 3.2 - .8 * cos(i * 1.2 + .4), .4, 0x6e5239);
  p.board(19, -14, 5, 1.4, 1.6, 'GLACIER LAKE\nCAMPGROUND', {bg: '#1f4f3a', r: 1.4}); p.car(-12, 0, .3, 0x9a5a30, 1.05);
});
at(1286, -4009, 5, p => { p.y -= .4; p.C(0, 0, 0, 1.9, 1.3, 8.5, 0xf0efe8, 10).b(0, 3, 0, 3.24, 1.4, .01, 0xc23a30).c_(0, 2.8, 0, 1.68, 1.55, 1.7, 0xc23a30, 10).c_(0, 6, 0, 1.52, 1.4, 1.3, 0xc23a30, 10).c_(0, 8.5, 0, 1.9, 1.9, .25, 0x3b4046, 10).c_(0, 8.75, 0, .9, .9, 1.5, 0xffe08a, 8, true).c_(0, 10.2, 0, 1.3, 0, 1, 0xc23a30, 9).lamp(0, 9.5, 0, 12, 14); });
at(1945, -3960, 10, p => { chalet(p, 10, 9, 5, {col: 0x5e4434}); p.sign(0, 2, 4.1, 3.4, .7, 'EAST SHORE CABIN', {bg: '#3a2416'}); }, {rot: PI / 2});
at(1896, -3930, 8, p => { p.y = LK; p.b(-6, .55, 0, 24, .35, 2.6, 0x86705a).so(-6, -6, 0, 24, 6.9, 2.6); for (let i = 0; i < 5; i++) for (const s of [-1.3, 1.3]) p.b(-16 + i * 5, -6, s, .3, 7.6, .3, 0x5b4a38); p.b(-17, .9, 1.1, .12, 2.4, .12, 0x3b4046).b(-17, 3.2, 1.1, .3, .3, .3, 0xffc56e, 0, true).lamp(-17, 3.4, 1.1, 2.8, 0); spin(p, 'row', -14, 0, -3.4, 0); });
at(1500, -4150, 1, p => { p.y = LK; spin(p, 'sail', 0, 0, 0, .6, 1.2); spin(p, 'sail', -420, 0, 190, 2.2, 1); spin(p, 'row', -120, 0, 300, 1); spin(p, 'row', -560, 0, -30, 4); });
// ---------- Glacier Dam ----------
at(838, -3342, 10, p => { p.floor(16, 11).B(0, 0, 0, 14, 5, 9, 0xc9c4b8).b(0, 5, 0, 15, .5, 10, 0x55595e).B(3.6, 5.5, 0, 6, 3.4, 6, 0xdad6ca).b(3.6, 8.9, 0, 6.8, .4, 6.8, 0x55595e); for (const f of [0, 1, 2, 3]) p.win([3.6, 6.63, 3.6, .57][f], 6.4, [3.03, 0, -3.03, 0][f], 5, 1.7, f, true); for (let i = 0; i < 4; i++) p.win(-5 + i * 3.2, 1.5, 4.53, 2, 1.7, 0); p.sign(-2.4, 4, 4.7, 8, .9, 'GLACIER DAM CONTROL', {bg: '#234a63'}).lamp(-2, 3.6, 5.2, 4, 11).lamp(3.6, 10.2, 0, 3, 0, RED).b(3.6, 9.3, 0, .1, 4, .1, 0x8d9499); p.car(-3, 10, .1, 0xe0a030).car(3, 10.4, -.06, 0xd8d8d4); });
for (const x of [1284, 1336]) at(x, -3300, 4, p => { p.y = 650; p.B(0, -14, 0, 5, 20, 5, 0xbdb8ad).b(0, 6, 0, 6, .6, 6, 0x55595e).B(0, 6.6, 0, 3.6, 2.6, 3.6, 0xdad6ca).b(0, 9.2, 0, 4.2, .3, 4.2, 0x9a3226).win(0, 7.4, 1.83, 2, 1, 0, true).win(0, 2, 2.53, 1.4, 1.8, 0, true).lamp(0, 10, 0, 3.4, 0, RED); }, {far: 1});
at(1310, -3228, 5, p => {   // the spillway down the face
  p.y = 0; const H = z => hR(1310, z); for (const s of [-1, 1]) for (let i = 0; i < 9; i++) { const a = -34 + i * 8, b = a + 8; const y0 = H(-3228 + a), y1 = H(-3228 + b); p.quad([s * 23, y0 + 3, a], [s * 23, y1 + 3, b], [s * 21, y1 + 3, b], [s * 21, y0 + 3, a], 0xb0aba0); for (const e of [21, 23]) { const q = s * e, A = [q, y0 - 1, a], B = [q, y1 - 1, b], D = [q, y1 + 3, b], E = [q, y0 + 3, a]; if ((e === 23) === (s > 0)) p.quad(A, E, D, B, 0xa39e94); else p.quad(A, B, D, E, 0xa39e94); } }
});
for (let i = 0; i < 9; i++) at(908 + i * 72 + (i === 0 ? 20 : 0), i & 1 ? -3296.2 : -3263.8, 1, p => { p.y = 650; p.b(0, -6, 0, .2, 13, .2, 0x3b4046).b(0, 7, i & 1 ? .9 : -.9, .16, .14, 2, 0x3b4046).b(0, 6.8, i & 1 ? 1.7 : -1.7, .5, .2, .8, 0xffc56e, 0, true).lamp(0, 6.8, i & 1 ? 1.7 : -1.7, 4, 13); });
// power lines from the dam over the hills to the airbase
const PY = [[1610, -3350], [1840, -3410], [2070, -3440], [2300, -3420], [2520, -3370], [2740, -3280], [2930, -3130], [3080, -2930], [3170, -2700], [3110, -2470], [3060, -2230], [3060, -1990], [3090, -1750], [3120, -1500], [3190, -1260], [3240, -1070]];
const PYH = 36, PD = PY.map((q, i) => { const a = PY[max(0, i - 1)], b = PY[min(PY.length - 1, i + 1)], l = hyp(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
PY.forEach(([x, z], i) => { at(x, z, 5, p => {
  p.low(7, 7); const H = PYH, col = 0x8d959b, w = y => 3.4 * (1 - y / H) + .45, L = [[-1, -1], [1, -1], [1, 1], [-1, 1]], ys = [0, 11, 20, 28, H];
  for (const [a, b] of L) p.beam(a * w(-1.5), -1.5, b * w(-1.5), a * w(H), H, b * w(H), .3, col); for (let j = 0; j < 4; j++) for (let q = 0; q < 4; q++) { const A = L[q], B = L[(q + 1) % 4], s = (j + q) & 1, y0 = ys[j], y1 = ys[j + 1]; p.beam(A[0] * w(s ? y0 : y1), s ? y0 : y1, A[1] * w(s ? y0 : y1), B[0] * w(s ? y1 : y0), s ? y1 : y0, B[1] * w(s ? y1 : y0), .15, col); }
  for (const [y, q] of [[22, 6], [28, 7.4], [34, 5]]) for (const s of [-1, 1]) p.beam(s * w(y), y, 0, s * q, y + .4, 0, .26, col).beam(s * w(y + 2), y + 2.4, 0, s * q, y + .4, 0, .16, col).b(s * q, y - 1.2, 0, .3, 1.5, .3, 0x9fd0c4);
  if (p.m === SOLID) { const X = p.x, Z = p.z, Y = p.y; p.add({x0: X - 3.6, z0: Z - 3.6, x1: X + 3.6, z1: Z + 3.6, top: Y + H, fn: (x, z) => { const d = max(abs((x - X) * p.c + (z - Z) * p.s), abs((z - Z) * p.c - (x - X) * p.s)); return d > 3.5 ? -1e9 : Y + H * min(1, max(0, 1 - (d - .5) / 3.4)); }}); }
  if (i % 2 === 0) p.b(0, H, 0, .4, .5, .4, RED, 0, true).lamp(0, H + .4, 0, 3, 0, RED);
}, {far: 1, rot: Math.atan2(PD[i][1], PD[i][0]) + PI / 2}); });
PY.slice(1).forEach(([x, z], i) => at((x + PY[i][0]) / 2, (z + PY[i][1]) / 2, 0, p => { const e = (n, q, y) => { const [a, b] = PY[n], r = Math.atan2(PD[n][1], PD[n][0]) + PI / 2, Y = min(hR(a, b), hR(a + 3.5, b + 3.5), hR(a - 3.5, b + 3.5), hR(a + 3.5, b - 3.5), hR(a - 3.5, b - 3.5)) - .1; return [a + q * cos(r), Y + y - 1.2, b + q * sin(r)]; }; for (const [y, q] of [[22, 6], [28, 7.4], [34, 5]]) for (const s of [-1, 1]) p.wire(e(i, s * q, y), e(i + 1, s * q, y), 6, 5, .09); }));
at(1600, -3316, 15, p => {   // the switchyard
  p.floor(24, 16, 0x9a968c, .05); for (const a of [-7, 0, 7]) { p.B(a, 0, 2, 3, 2.8, 2.4, 0x7f8f86).b(a, .3, 3.5, 2.6, 2, .5, 0x6f7f76); for (const q of [-.9, 0, .9]) p.c_(a + q, 2.8, 2, .16, .1, 1.3, 0x9a5a40, 6); p.beam(a, 0, -4, a, 7, -4, .3, 0x8d959b); } p.beam(-8, 7, -4, 8, 7, -4, .35, 0x8d959b).beam(-8, 5, -4, 8, 5, -4, .2, 0x8d959b); for (const s of [-1, 1]) for (let i = 0; i <= 6; i++) p.b(-12 + i * 4, 0, s * 7.8, .1, 2.2, .1, 0x8d9499); p.b(0, 2.1, 7.8, 24, .08, .06, 0x8d9499).b(0, 1.1, 7.8, 24, .06, .05, 0x8d9499).sign(6, .8, 7.95, 2.6, 1, 'DANGER\nHIGH VOLTAGE', {bg: '#e0b020', fg: '#1b1b1b'}); p.post(-11, 7, 6, COOL).post(11, 7, 6, COOL);
});
// ---------- the desert ----------
const RUST = 0x8a4a30, TIN = 0xa9aeb0, CREAM = 0xe8dcc0, DARK = 0x2b2e33;
// a round body lying along local x, turned by r
Place.prototype.tube = function (a, y, b, len, r0, r1, col, r = 0, n = 8) { if (this.m !== DRAW) return this; const c = cos(r), s = sin(r), f = (u, t, R) => { const v = cos(t) * R; return [a + u * c - v * s, y + sin(t) * R, b + u * s + v * c]; }, cc = [shade(col, .82), C(col), shade(col, 1.08)]; for (let i = 0; i < n; i++) { const t = (i + .5) / n * TAU, e = (i + 1.5) / n * TAU, h = sin((t + e) / 2), q = cc[h > .4 ? 2 : h < -.4 ? 0 : 1]; this.quad(f(-len / 2, t, r0), f(-len / 2, e, r0), f(len / 2, e, r1), f(len / 2, t, r1), q); this.tri(f(-len / 2, e, r0), f(-len / 2, t, r0), f(-len / 2, 0, 0), cc[0]); this.tri(f(len / 2, t, r1), f(len / 2, e, r1), f(len / 2, 0, 0), cc[0]); } return this; };
function truck(p, col, trailers, cargo) {   // a road train, nose along local x
  const y = p.g(0, 0) - p.y; p.b(0, y + .9, 0, 2.2, 2.3, 2.4, col).b(1.9, y + .9, 0, 1.7, 1.4, 2.2, col).pane(1.12, y + 2, 0, 2.1, 1, 0x24313a, 1).b(.4, y + .4, 0, 5.4, .5, 1.6, DARK).b(2.85, y + .5, 0, .2, 1.1, 2.4, TIN).b(-1, y + 1, 1.3, .24, 3.4, .24, TIN).so(.4, y - .2, 0, 5.6, 3.3, 2.4); for (const q of [2, -1.2]) p.b(q, y, 0, 1, 1, 2.5, 0x1b1d20);
  for (let i = 0; i < trailers; i++) { const u = -6.6 - i * 11.4; p.b(u, y + 1.1, 0, 10, 2.7, 2.5, i & 1 ? shade(cargo, .8) : cargo).b(u, y + .75, 0, 10.2, .35, 2.3, DARK).so(u, y - .2, 0, 10, 4, 2.5); for (const q of [-3.8, -2.6, 3.6]) p.b(u + q, y, 0, 1, 1, 2.5, 0x1b1d20); }
}
function windpump(p, a, b, h) { const y = p.g(a, b) - p.y, w = t => 1.7 * (1 - t) + .22; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) p.beam(a + u * w(0), y - .5, b + v * w(0), a + u * w(1), y + h, b + v * w(1), .14, TIN); for (let i = 0; i < 4; i++) { const t = i / 4, e = (i + 1) / 4; p.beam(a - w(t), y + h * t, b - w(t), a + w(e), y + h * e, b - w(e), .08, TIN).beam(a + w(t), y + h * t, b + w(t), a - w(e), y + h * e, b + w(e), .08, TIN); } p.beam(a, y + h, b + .3, a, y + h, b - 2.6, .12, TIN).b(a, y + h - .6, b - 3, .08, 1.3, 1.3, 0xc23a30).so(a, y, b, 2, h * .8, 2); spin(p, 'fan', a, y + h, b + .35); p.C(a + 4, y - .3, b, 2, 2, 1.5, 0x8f9a98, 10); }
const wreck = (p, a, b, r, col) => { const y = p.g(a, b) - p.y; p.b(a, y - .1, b, 4.1, .7, 1.8, col, r).b(a - .3 * cos(r), y + .6, b - .3 * sin(r), 2, .6, 1.6, shade(col, .8), r).so(a, y - .1, b, 4.1, 1.2, 1.8, r); };
function shop(p, w, d, h, col, name) {   // false front, verandah on posts
  p.floor(w + 1, d + 4, 0x7a6248, .2).B(0, 0, -1, w, h, d, col).b(0, h, d / 2 - .85, w + .3, 1.5, .3, shade(col, .92)).b(0, h + 1.5, d / 2 - .85, w + .7, .2, .5, 0x5b4030).b(0, h, -1, w + .3, .2, d + .3, 0x8f8b83).b(0, 2.7, d / 2 + .5, w + .6, .16, 2.9, 0x9a5a3a);
  for (let i = 0, n = max(2, Math.round(w / 4)); i <= n; i++) p.b(-w / 2 + w * i / n, 0, d / 2 + 1.8, .16, 2.7, .16, CREAM);
  const f = d / 2 - .98; p.pane(0, 0, f, 1.3, 2.2, 0x4a2c1c).win(-w * .3, .8, f, w * .2, 1.3, 0, true).win(w * .3, .8, f, w * .2, 1.3, 0); if (h > 5) for (const a of [-.3, 0, .3]) p.win(a * w, 3.9, f, 1.1, 1.4, 0); for (const s of [1, 3]) p.win((s === 1 ? 1 : -1) * (w / 2 + .02), 1, -1, 1.4, 1.2, s); p.sign(0, h + .25, d / 2 - .6, min(w - .6, 9), 1.05, name, {bg: '#6b2f1c', fg: '#ffe9c4'}).lamp(-w * .22, 2.4, d / 2 + .6, 2.8, 7).lamp(w * .22, 2.4, d / 2 + .6, 2.8, 7);
}
// Last Drop Roadhouse, where Desert Road meets the salt
at(3928, 1486, 30, p => {
  p.y += .06; p.B(-14, -.3, 0, 12, 4.7, 22, CREAM).b(-14, 4.4, 0, 13, .5, 23, 0xb23a2c).b(-14, 2.9, 0, 12.1, .5, 22.1, 0xb23a2c); for (let i = 0; i < 4; i++) p.win(-7.92, 1, -8 + i * 5.2, 3.4, 1.7, 1, true); p.pane(-7.92, 0, 10, 1.6, 2.4, 0x3a2a20, 1).b(-6.4, 3, 0, 3.4, .16, 22, 0x9a5a3a); for (let i = 0; i < 6; i++) p.b(-4.9, 0, -10.6 + i * 4.2, .14, 3, .14, CREAM); p.sign(-7.3, 4.6, 0, 11, 1.6, 'LAST DROP ROADHOUSE', {r: -PI / 2, bg: '#b23a2c', fg: '#ffe9c4'});
  p.b(8, 5.2, 0, 11, .7, 17, 0xf0efe8).b(8, 5.35, 0, 11.2, .4, 17.2, 0xb23a2c); for (const b of [-7, 7]) p.B(8, -.2, b, .5, 5.4, .5, 0xdfe3e6); for (const b of [-4, 0, 4]) p.B(8, -.2, b, .7, 1.9, 1, 0xe0a030).b(8, 5.12, b, 7, .08, .5, COOL, 0, true).lamp(8, 5, b, 5, 11, COOL);
  p.B(16, -.3, -20, .7, 9.9, .7, 0x8d9499).sign(16, 9.6, -20, 7, 3, 'LAST DROP\nFUEL  FOOD  BEDS', {r: -PI / 2 + .5, bg: '#e0a030', fg: '#2b1a10', two: true}).lamp(16, 11, -20, 7, 0); for (const b of [15, 20]) p.tube(-15, 1.9, b, 8, 1.3, 1.3, 0xdfe3e6, 0, 10).b(-18, 0, b, .5, 1, 2, 0x55595e).b(-12, 0, b, .5, 1, 2, 0x55595e).so(-15, 0, b, 8, 3.2, 2.6);
  windpump(p, -14, -19, 12); p.car(1, -13, 1.5, 0x3a8a5a).car(1, 13, 1.65, 0xe0d8c0); wreck(p, -24, 8, .8, RUST); wreck(p, -25, 2, 2.2, 0x6f7f76); for (let i = 0; i < 7; i++) p.drum(-22 + (i % 4) * .8, -6 - (i >> 2) * .8, [0x3f6fa0, 0xb23a2c, 0x8a6a30][i % 3]); p.flag(-5, 13, 8, 0xb23a2c, 1.4).flag(-5, 17, 8, 0xe0a030, 1.4);
});
at(3905, 1575, 22, p => truck(p, 0xb23a2c, 3, 0xd8d8d4), {rot: 1.75});
// signs along the roads
[[3060, 392, 1.6, 'DESERT ROAD\nDustwater 2 km', '#1f4f3a'], [3655, 1012, 2.2, 'LAST DROP\nFUEL AHEAD', '#b23a2c'], [3888, 1700, .3, 'DUSTWATER\nPOP. 212', '#5b4030'], [4350, 2975, 1.7, 'SPEEDWAY\nAHEAD', '#1f3f73'], [3470, -400, 3.6, 'MESA RIDGE AIRBASE', '#234a63'], [1935, -2952, .4, 'GLACIER DAM\nLAKE ROAD', '#1f4f3a']].forEach(([x, z, r, t, bg]) => at(x, z, 2, p => p.board(0, 0, 4.6, 1.5, 1.5, t, {bg, two: true, leg: 0x7d8286}), {rot: r}));
// Dustwater: the old town's edges
[[3758, 2150, PI / 2 + .2, 13, 9, 7.2, 0xb9714a, 'DUSTWATER HOTEL'], [3752, 2118, PI / 2 + .2, 10, 8, 4.4, 0xd8c39a, 'GENERAL STORE'], [3890, 2345, PI / 2 - .3, 11, 8, 4.6, 0xc98f5a, 'BAKERY'], [3884, 2306, PI / 2, 12, 8, 4.4, 0x9ab0b8, 'MECHANIC'], [3880, 2268, PI / 2 + .12, 10, 8, 6.6, 0xc7a27a, 'ROOMS']].forEach(([x, z, r, w, d, h, c, n]) => at(x, z, w * .75 + 2, p => shop(p, w, d, h, c, n), {rot: x < 3800 ? -r + .2 : r}));
at(3520, 2330, 13, p => { p.floor(12, 17).B(0, 0, -1, 8, 5, 13, 0xefe8d8).roof(0, 4.95, -1, 14.4, 4, 9.6, 0x8a3a28, PI / 2).so(0, 5, -1, 4, 2.4, 13).B(0, 0, 6.6, 3.4, 9.5, 3.4, 0xf3ede0).c_(0, 9.5, 6.6, 2.7, 0, 4.4, 0x8a3a28, 4).pane(0, 0, 8.33, 1.5, 2.6, 0x4a2c1c).win(0, 6.6, 8.33, 1, 1.6, 0, true); for (const s of [1, 3]) for (let i = 0; i < 4; i++) p.win(s === 1 ? 4.02 : -4.02, 1.6, -6 + i * 3.2, .9, 2, s, true); p.lamp(0, 3, 9, 3, 8); }, {rot: -PI / 2});
at(3700, 2438, 20, p => { windpump(p, -14, 3, 13); for (const [s, q] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const n = q ? 7 : 5; for (let i = 0; i <= n; i++) { const u = q ? -9 + 22 * i / n : 2 + s * 11, v = q ? q * 7 : -7 + 14 * i / n; p.b(u, p.g(u, v) - p.y - .3, v, .16, 1.6, .16, 0x7a6248); } for (const h of [.5, 1.05]) p.b(q ? 2 : 2 + s * 11, h, q * 7, q ? 22 : .09, .14, q ? .09 : 14, 0x8a7255); } p.B(8, -.3, -4, 6, 3.1, 4, 0x8a5b39).b(8, 2.8, -4, 7, .2, 5, TIN); });
[[4395, 2215, .3], [4470, 2275, 1.2], [4545, 2205, -.4], [4520, 2325, 2.2]].forEach(([x, z, r], i) => at(x, z, 8, p => { p.low(8, 4).B(0, -.3, 0, 9, .8, 3, 0x9a968c); for (const s of [-1, 1]) p.beam(-1.4, .5, s, 0, 5.4, 0, .28, 0xd8a02f).beam(1.4, .5, s, 0, 5.4, 0, .28, 0xd8a02f); p.so(0, .5, 0, 2, 4.4, 1.6).B(-3.4, .5, 0, 1.8, 1.6, 1.6, 0x55595e); spin(p, 'jack', 0, 5.4, 0, 0, 1, i * 1.3); p.lamp(0, 6.4, 0, 2.4, 0, RED); }, {rot: r}));
// the mine by the canyon's bend
at(4090, -1870, 14, p => {
  p.low(9, 9); const H = 25, L = [[-1, -1], [1, -1], [1, 1], [-1, 1]], w = y => 4.4 - 2.6 * y / H; for (const [a, b] of L) p.beam(a * 4.4, -.6, b * 4.4, a * 1.8, H, b * 1.8, .55, 0x6e4a34).b(a * 2.3, H + .3, b * 2.3, .22, 4.4, .22, 0x6e4a34); for (let j = 0; j < 4; j++) { const y0 = j * 6, y1 = y0 + 6; for (let q = 0; q < 4; q++) { const A = L[q], B = L[(q + 1) % 4]; p.beam(A[0] * w(y0), y0, A[1] * w(y0), B[0] * w(y1), y1, B[1] * w(y1), .24, 0x7d5640).beam(A[0] * w(y1), y1, A[1] * w(y1), B[0] * w(y1), y1, B[1] * w(y1), .28, 0x7d5640); } }
  p.beam(-14, -.8, -1.5, -1.6, H - 2, -1.2, .5, 0x6e4a34).beam(-14, -.8, 1.5, -1.6, H - 2, 1.2, .5, 0x6e4a34).b(0, H, 0, 5.4, .4, 5, 0x55402f).roof(0, H + 4.6, 0, 6, 1.6, 6, RUST); spin(p, 'wheel', 0, H + 2.4, 0); p.so(0, 0, 0, 6, H, 6).lamp(0, H + 5, 0, 3, 0, RED);
}, {far: 1, rot: .5});
at(4048, -1884, 13, p => { p.floor(18, 12, 0x7a6248).B(0, 0, 0, 16, 6, 10, RUST).roof(0, 5.9, 0, 18, 2.6, 12, 0x9a6a50).so(0, 6, 0, 16, 1.2, 5).pane(-3, 0, 5.03, 4, 3.8, 0x1f1a17).sign(3, 4.4, 5.2, 6, 1, 'CALAMITY MINE CO.', {bg: '#3a2a20', fg: '#d8b483'}); }, {rot: .5});
for (const [x, z, r, h] of [[4000, -1840, 17, 9], [4030, -1800, 13, 7], [3975, -1800, 11, 6]]) at(x, z, r, p => p.spire(0, 0, r, h + 1.5, {n: 11, m: 2, prof: t => 1 - .8 * t, cols: [C(0xb89a78), C(0xa88a68)]}));
// the lookout above the canyon's bend
at(5010, -2742, 17, p => { for (const [a, b, r, c] of [[-9, -3, .3, 0xe8e4da], [8, -7, -.7, 0xb8d0c8]]) { const y = p.g(a, b) - p.y; p.B(a, y + .4, b, 5.6, 2.1, 2.3, c, r).b(a, y + 1.1, b, 5.64, .3, 2.34, 0xd8762c, r).b(a, y - .2, b, 1.2, .7, 2.2, DARK, r).lamp(a, 2, b + 1.8, 2.4, 5); } p.tent(3, 3, 0xe8762c, .6, 1.3).tent(-3, 6, 0x3a8a5a, -.4, 1.2).fire(0, -1).car(-2, -9, .2, 0xb23a2c).board(9, 8, 5, 1.5, 1.2, 'RED CANYON\nLOOKOUT', {bg: '#8a3a28', r: .3, two: true}); });
// great rocks: arches, needles and balanced rocks
function arch(p, span, h, r) {
  for (const s of [-1, 1]) p.spire(s * span / 2, 0, r * (s > 0 ? 1 : .86), h * .8, {prof: t => 1 - .42 * t, m: 6}); const N = 9, y = min(p.g(span / 2, 0), p.g(-span / 2, 0)) - p.y, R = []; for (let i = 0; i <= N; i++) { const t = i / N, a = mix(-span / 2 - r * .1, span / 2 + r * .1, t), q = 4 * t * (1 - t), lo = y + h * (.64 + .16 * q), hi = y + h * (.8 + .2 * Math.pow(q, .6)) + (i % 3) * h * .012, w = r * (.62 - .16 * q); R.push([[a, lo, -w], [a, (lo + hi) / 2, -w * 1.15], [a, hi, -w * .6], [a, hi, w * .6], [a, (lo + hi) / 2, w * 1.15], [a, lo, w]]); }
  for (let i = 0; i < N; i++) for (let j = 0; j < 6; j++) { const e = (j + 1) % 6; p.quad(R[i][j], R[i][e], R[i + 1][e], R[i + 1][j], shade(STRATA[[1, 5, 2, 5, 1, 4][j]], .92 + .06 * (i % 3))); }
}
at(3650, 610, 34, p => arch(p, 46, 40, 9), {far: 1, rot: .5}); at(5250, 330, 26, p => arch(p, 32, 27, 6.5), {far: 1, rot: -.7});
[[3700, 690, 7, 30], [3590, 520, 5, 19], [3745, 560, 9, 24], [4010, -170, 8, 36], [4075, -120, 6, 22], [4280, 180, 9, 28], [4335, 235, 5, 40], [5205, -2050, 7, 34], [5262, -2010, 9, 44], [5310, -2065, 6, 26], [5345, -1990, 8, 38], [5180, -1985, 4, 15], [4150, -1310, 9, 40], [4205, -1265, 6, 24], [3340, -2790, 8, 30], [4420, -2650, 9, 37], [4480, -2700, 6, 22], [6010, 560, 8, 30], [4120, 2050, 8, 27], [4185, 2010, 5, 17], [5080, 2060, 9, 35], [5150, 2110, 6, 20]].forEach(([x, z, r, h], i) => at(x, z, r * 1.6 + 2, p => {
  if (i % 4 === 2) { p.spire(0, 0, r, h * .72, {prof: t => 1 - .74 * Math.sqrt(t), m: 5}); const y = p.g(0, 0) - p.y + h * .72 - 3, q = r * .75; for (let j = 0; j < 3; j++) p.c_(0, y + j * q * .5, 0, q * [.5, 1.05, .95][j], q * [1.05, .95, .4][j], q * .5, STRATA[[1, 2, 5][j]], 9); p.sc(0, y, 0, q * .8, q * 1.45); }
  else p.spire(0, 0, r, h, {prof: i % 4 === 1 ? t => 1 - .74 * t : t => 1 - .72 * t * t - .1 * t, m: 7});
}, {far: 1, rot: i}));
// Mesa Ridge Airbase: radar, igloos, floodlights, wire
at(5560, -940, 14, p => { p.C(0, -.4, 0, 6, 5.4, 9, 0xb8b4a4, 10).c_(0, 8.6, 0, 6, 6, .5, 0x55595e, 10).c_(26, -.4, 0, 6, 6, 3, 0xc8c4b4, 10).c_(26, 2.6, 0, 6.6, 7.6, 3.6, 0xf0f2f2, 10).c_(26, 6.2, 0, 7.6, 6.2, 4, 0xf4f6f6, 10).c_(26, 10.2, 0, 6.2, 2.4, 3, 0xfafbfb, 10).c_(26, 13.2, 0, 2.4, 0, .8, 0xffffff, 10).sc(26, 0, 0, 6.6, 11); spin(p, 'dish', 0, 11.2, 0, 0, 1.5); p.lamp(0, 16, 0, 4, 0, RED); }, {far: 1});
for (let i = 0; i < 5; i++) at(5690 + i * 42, -950, 13, p => { p.B(0, -.3, 0, 15, 4, 18, 0x9a8a68).roof(0, 3.6, 0, 18.6, 2.6, 15.6, 0xb09a70, PI / 2).b(0, 0, 9.05, 8, 3.2, .3, 0x55595e).sign(5.6, 1.4, 9.2, 2, 1, 'STORE ' + (i + 1), {bg: '#3a3f34'}).lamp(0, 3.4, 9.8, 3, 8); });
for (const x of [3560, 3860, 4160, 4560, 4860, 5140]) at(x, -975, 2, p => p.mast(0, 0, 19, 0));
for (let i = 0; i < 26; i++) at(3330 + i * 106 + 53, -992, 0, p => { for (let j = 0; j <= 13; j++) p.b(-53 + j * 8, -.3, 0, .1, 2.8, .1, 0x8d9499); p.b(0, 2.4, 0, 106, .07, .06, 0x8d9499).b(0, 1.2, 0, 106, .05, .05, 0x8d9499); });
// a retired airliner
function plane(p, a, b, r, stripe, o = {}) { const y = p.g(a, b) - p.y + (o.gear ? 3.4 : 1.6), c = cos(r), s = sin(r), L = (u, v) => [a + u * c - v * s, b + u * s + v * c], Q = (u0, v0, u1, v1, h0, h1, w0, w1) => { const [i, j] = L(u0, v0), [m, n] = L(u1, v1), [i2, j2] = L(u0 - w0, v0), [m2, n2] = L(u1 - w1, v1), A = [i, y + h0, j], B = [m, y + h1, n], D = [m2, y + h1, n2], E = [i2, y + h0, j2]; p.quad(A, B, D, E, 0xb0b6bb).quad(A, E, D, B, 0x8f969c); };
  p.tube(a, y, b, 28, 1.9, 1.9, 0xe4e7e8, r, 9); { const [m, n] = L(16, 0), [q, w] = L(-17.5, 0); p.tube(m, y, n, 4, 1.9, .5, 0xe4e7e8, r, 9).tube(q, y + .3, w, 7, .5, 1.9, 0xe4e7e8, r, 9); } Q(3, 1.5, -5, 16, -.6, .4, 6, 2.4); if (!o.one) Q(3, -1.5, -5, -16, -.6, .4, 6, 2.4); Q(-17, .5, -19.5, 6, .6, .8, 3, 1.5); Q(-17, -.5, -19.5, -6, .6, .8, 3, 1.5); { const [m, n] = L(-18.6, 0); p.b(m, y + 1, n, 3.6, 5.6, .35, stripe, r); } p.b(a, y - .15, b, 28.1, .35, 3.86, stripe, r).so(a, y - 1.9 - (o.gear ? 1.8 : .2), b, 34, 3.8 + (o.gear ? 1.8 : .2), 3.6, r); if (o.gear) for (const [u, v] of [[11, 0], [-3, 2.4], [-3, -2.4]]) { const [m, n] = L(u, v); p.b(m, y - 3.5, n, .9, 2.6, .5, DARK, r); } }
[[4640, 470, .2, 0x2f5d9e], [4640, 512, .2, 0xb33a2e], [4640, 554, .2, 0xd8a02f], [4710, 520, .2, 0x3a8a5a], [4930, 300, 1.9, 0x6a4a8a], [4975, 330, 1.9, 0x2f8a9a], [4660, 300, 2.6, 0xc86a2f]].forEach(([x, z, r, c], i) => at(x, z, 22, p => plane(p, 0, 0, 0, c, {gear: i % 3 !== 2, one: i % 3 === 1}), {rot: r}));
at(4860, 520, 16, p => { p.floor(9, 5).B(0, 0, 0, 8, 3, 3.4, CREAM).win(-2, 1, 1.73, 2, 1.2, 0, true).pane(2, 0, 1.73, 1.1, 2.1, 0x3a2a20).lamp(2, 2.6, 2.3, 3, 8).board(-9, 3, 7, 2, 1.8, 'THE BONEYARD\nparts sold by the tonne', {bg: '#3a3f45'}); for (let i = 0; i < 4; i++) p.tube(9 + (i & 1) * 4, p.g(9, 0) - p.y + 1, -3 + (i >> 1) * 4, 3, 1.1, .9, 0x9aa1a6, .2 * i, 9).so(9 + (i & 1) * 4, 0, -3 + (i >> 1) * 4, 3, 1.9, 2, .2 * i); });
// Dry Lake Ossa: the speed-record course
for (const x of [4400, 6009]) for (const s of [-1, 1]) at(x, 1300 + s * 42, 6, p => { p.B(0, -.3, 0, 1, 6.3, 1, 0x8d9499).sign(0, 6, 0, 9, 4, x < 5000 ? 'START\nSALT MILE' : 'FINISH\nSALT MILE', {r: x < 5000 ? PI / 2 : -PI / 2, bg: '#1b1d20', fg: '#ffb52e', two: true}).lamp(0, 8, 0, 6, 0, C(0xffa030)).flag(0, s * 3, 7, x < 5000 ? 0x3aa05a : 0xd8402c, 1.5); });
for (let i = 1; i < 4; i++) at(4400 + i * 402, 1345, 3, p => p.board(0, 0, 4, 1.8, 1, i + '/4 MILE', {bg: '#f5f5f5', fg: '#1b1b1b', two: true, r: PI / 2}));
for (let i = 0; i < 8; i++) at(4380 + i * 220, 1300, 0, p => { p.y = 185; for (const s of [-1, 1]) p.b(100, -.02, s * 26, 200, .07, .5, 0x3a3630); });
at(4390, 1420, 34, p => { const T = [0xd8402c, 0x2f6fa5, 0xf0c040, 0x3a8a5a]; for (let i = 0; i < 4; i++) { const a = -24 + i * 15; for (const u of [-5, 5]) for (const v of [-4, 4]) p.b(a + u, 0, v, .14, 3.2, .14, 0xdfe3e6); p.roof(a, 3.1, 0, 11, 1.7, 9, T[i]).b(a, 0, -3.6, 9, 1, .8, 0x55595e).car(a, .6, PI / 2, T[(i + 1) % 4]).flag(a + 6, 5, 6.5, T[i], 1.2).lamp(a, 3, 0, 3.4, 9); p.drum(a + 3.6, -2, T[i]); } p.B(38, 0, 0, 6, 9, 5, 0xe4e7e8).b(38, 9, 0, 7, .4, 6, 0xb23a2c).win(38, 6, -2.53, 5, 1.8, 2, true).sign(38, 3.2, -2.7, 5.6, 1.8, 'OSSA SPEED WEEK\nTIMING', {r: PI, bg: '#1f3f73'}).lamp(38, 9.8, 0, 4, 0, RED); });
// Bayport Speedway and the Derby Bowl
for (const [x, z] of [[4300, 3018], [4480, 3018], [4700, 3018], [4900, 3018], [4300, 3392], [4420, 3400], [4780, 3400], [4900, 3392]]) at(x, z, 2, p => p.mast(0, 0, 26, z < 3200 ? 0 : PI), {far: 0});
at(4430, 3307, 40, p => { for (let i = 0; i < 6; i++) { const a = -30 + i * 9, c = [0xd8402c, 0x2f6fa5, 0xf0c040][i % 3]; p.B(a, -.3, 0, 8.8, 4.3, 9, 0xd8dbdc).b(a, 4, 0, 9, .4, 10.4, 0x55595e).pane(a, 0, 4.53, 6.4, 3, 0x26292e).b(a, 3.2, 4.6, 8.8, .7, .16, c).lamp(a, 3, 5.4, 3, 8, COOL); } p.sign(-7, 4.5, 4.7, 16, 2, 'PIT GARAGES', {bg: '#1f3f73'}); });
at(4810, 3308, 5, p => { p.B(0, -.3, 0, 3, 18, 3, DARK); for (let i = 0; i < 7; i++) for (const f of [0, 1, 2, 3]) p.pane([0, 1.54, 0, -1.54][f], 3 + i * 2, [1.54, 0, -1.54, 0][f], 2.4, 1.4, [0xffb52e, 0xff5a3a, 0x7affa0][i % 3], f, true); p.lamp(0, 10, 0, 9, 14, C(0xffa040)); }, {far: 1});
at(4830, 3010, 34, p => { for (let i = 0; i < 6; i++) p.B(0, -.3, -i * 2.2, 60, 1.2 + i * 1, 2.2, i & 1 ? 0x35608f : 0xd8b030); p.b(0, 12, -6, 62, .4, 15, 0xc9cdd0); for (let i = 0; i < 6; i++) p.b(-28 + i * 11.2, 0, -12.6, .4, 12, .4, 0x7d858a); p.sign(0, 10.6, 1.6, 22, 2.2, 'BAYPORT SPEEDWAY', {bg: '#a3271d'}).lamp(-15, 11, 0, 5, 12).lamp(15, 11, 0, 5, 12); });
for (const q of [.7, 2.5, 3.9, 5.5]) at(4600 + 81 * cos(q), 3200 + 81 * sin(q), 2, p => p.mast(0, 0, 15, q + PI / 2));
at(4300, 3448, 30, p => { for (let i = 0; i < 26; i++) if (p.rnd() < .8) p.car(-24 + (i % 13) * 4, i < 13 ? -5 : 5, PI / 2 + p.R(-.06, .06), p.pick([0xd8d8d4, 0xb23a2c, 0x35608f, 0x2b2e33, 0xd8a02f, 0x3a8a5a, 0x8f9a98])); p.post(-20, 0, 6).post(0, 0, 6).post(20, 0, 6); });
// the Dune Sea's relics: a giant's ribs, a ship a long way from water, and stones that wake at night
at(5907, 2277, 26, p => { const c = 0xe6dcc4; for (let i = 0; i < 8; i++) { const a = -21 + i * 5.6, h = 9.5 - abs(i - 3.4) * 1.1, w = h * .62; for (const s of [-1, 1]) { let P = [a, p.g(a, s * w) - p.y - 1.5, s * w]; for (const [u, v] of [[1.18, .4], [1.05, .78], [.55, 1]]) { const Q = [a + (1 - u) * 1.4, p.g(a, 0) - p.y + h * v, s * w * u]; p.beam(...P, ...Q, .75 - v * .3, c); P = Q; } } } const y = p.g(27, 0) - p.y; p.b(27, y - .8, 0, 7, 4.4, 5, c).b(32, y - .8, 0, 5, 2.4, 3.4, c).so(27, y - .8, 0, 7, 4.4, 5); for (const s of [-1, 1]) p.b(27.6, y + 1.6, s * 2.45, 1.8, 1.4, .3, 0x2b221a); }, {far: 1, rot: .4});
at(6010, 2085, 24, p => { p.low(8, 8); const H = [[-16, 3.6], [-8, 4.6], [2, 4.6], [10, 3.2], [16, .2]], t = a => 3 + a * .22; for (let i = 0; i < 4; i++) { const [a, w] = H[i], [b, v] = H[i + 1]; for (const s of [-1, 1]) { const A = [a, t(a) - 9, s * w * .6], B = [b, t(b) - 9, s * v * .5], D = [b, t(b) + 2.4, s * v], E = [a, t(a) + 2.4, s * w]; if (s > 0) p.quad(A, B, D, E, i & 1 ? RUST : 0x7a4430); else p.quad(A, E, D, B, i & 1 ? RUST : 0x7a4430); } p.quad([a, t(a) + 1.6, w], [b, t(b) + 1.6, v], [b, t(b) + 1.6, -v], [a, t(a) + 1.6, -w], 0x6b5a48); } p.b(-10, t(-10) + 1, 0, 6, 5, 6, 0xc9c0ae).b(-10, t(-10) + 6, 0, 1.8, 3, 1.8, 0x9a3226).beam(3, t(3) + 1, 0, 3, t(3) + 11, 1, .3, 0x7a6248).so(-3, -3, 0, 26, 5.2, 8); }, {far: 1, rot: -.6});
at(5500, 2150, 16, p => { for (let i = 0; i < 9; i++) { const t = i / 9 * TAU, a = cos(t) * 13, b = sin(t) * 13, y = min(p.g(a, b), p.g(a + 1, b), p.g(a - 1, b), p.g(a, b + 1), p.g(a, b - 1)) - p.y - 1, h = 5 + (i * 5 % 4); p.B(a, y, b, 1.8, h, 1.1, 0x6a5a55, t + PI / 2).b(a - cos(t) * .6, y + h * .45, b - sin(t) * .6, .5, h * .4, .1, 0x5affd8, t + PI / 2, true).lamp(a - cos(t), y + h * .7, b - sin(t), 4, 7, C(0x30d8b8)); } });
// ---------- along the roads ----------
const hairpins = []; let ROAD = null;
function roads() {
  if (ROAD) return ROAD; ROAD = new Map();
  for (const R of G.roads) if (/^R(2|3|3a|5|6)$/.test(R.id)) for (let i = 1, s = R.s, n = s.length / 3; i < n - 1; i++) { const x = s[i * 3], z = s[i * 3 + 2]; if (S.half(x, z) !== 'north') continue; const k = ck(x, z); (ROAD.get(k) || ROAD.set(k, []).get(k)).push([R, i]); }
  return ROAD;
}
const dirAt = (R, i) => { const s = R.s, n = s.length / 3, a = max(0, i - 1) * 3, b = min(n - 1, i + 1) * 3, dx = s[b] - s[a], dz = s[b + 2] - s[a + 2], l = hyp(dx, dz) || 1; return [dx / l, dz / l]; };
const paved = (x, z) => { const s = surfAt(x, z); return s === 9 || s === 10 || s === 14 || s === 0; };
function* roadside(k, L) {
  let c = 0;
  for (const [R, i] of L) {
    if (++c % 6 === 0) yield; const s = R.s, x = s[i * 3], y = s[i * 3 + 1], z = s[i * 3 + 2], [dx, dz] = dirAt(R, i), hw = R.hw, dry = desert(x, z), d1 = dirAt(R, i + 1);
    for (const e of [-1, 1]) {
      const o = (hw + 1.3) * e, ax = x - dz * o, az = z + dx * o; if (paved(ax, az) || G.buildingsIn(ax - 2, az - 2, ax + 2, az + 2).length) continue;
      const far = hR(x - dz * (hw + 11) * e, z + dx * (hw + 11) * e), ay = hR(ax, az), rot = Math.atan2(dz, dx);
      if (far < y - 2.2) {   // a drop: guard rail
        const j = i * 3 + 3, bx = s[j] - d1[1] * o, bz = s[j + 2] + d1[0] * o; if (paved(bx, bz)) continue; const by = hR(bx, bz); k.beam(ax, ay + .72, az, bx, by + .72, bz, .3, C(0xb9c0c4)); k.box(ax, ay - .4, az, .16, 1.2, .16, C(0x7d858a), rot); if (i % 3 === 0) k.box(ax, ay + .82, az, .14, .14, .14, C(0xff9d3a), rot, true);
      } else if (!dry && i % 3 === 0) k.put('n_pole', ax, ay, az, 1, rot); else if (dry && i % 5 === 0) k.put('n_post', ax, ay, az, 1, rot);
    }
    if (dry && R.id === 'R3' && i % 6 === 0 && z < 2500) {   // telegraph poles, wires to the next
      const f = j => { const [a, b] = dirAt(R, j), X = s[j * 3] + b * (hw + 9), Z = s[j * 3 + 2] - a * (hw + 9); return [X, hR(X, Z), Z, Math.atan2(b, a) + PI / 2]; }, A = f(i), ok = q => !paved(q[0], q[2]) && !G.buildingsIn(q[0] - 2, q[2] - 2, q[0] + 2, q[2] + 2).length && !busy(q[0], q[2]);
      if (ok(A)) { k.put('n_tele', A[0], A[1], A[2], 1, A[3]); if (i + 6 < s.length / 3 - 1) { const B = f(i + 6); if (ok(B)) for (const w of [-1.15, 1.15]) { let P = null; for (let q = 0; q <= 4; q++) { const t = q / 4, r = mix(A[3], B[3], abs(A[3] - B[3]) < 1 ? t : 0), Q = [mix(A[0], B[0], t) + w * cos(r), mix(A[1], B[1], t) + 8.3 - 3.2 * t * (1 - t), mix(A[2], B[2], t) + w * sin(r)]; if (P) k.beam(P[0], P[1], P[2], Q[0], Q[1], Q[2], .05, C(0x2c2f33)); P = Q; } } } }
    }
  }
}
// ---------- moving things ----------
const MV = {}; let sigMat = null, glow = null, pools = null, lastNight = -1;
function kitGeo(f) { const k = new S.Kit(0, 0, 0, 5); f(k); const b = k.main, g = new THREE.BufferGeometry(); for (const [n, a] of [['position', b.p], ['normal', b.n], ['color', b.c]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 3)); return g; }
const SHAPE = {
  flag: k => { for (let i = 0; i < 4; i++) { const a = .05 + i * .45, b = a + .45, u = sin(i * 1.5) * .12, v = sin(i * 1.5 + 1.5) * .12, w = [1, 1, 1]; k.quad([a, -1, u], [b, -1, v], [b, 0, v], [a, 0, u], w); k.quad([a, -1, u], [a, 0, u], [b, 0, v], [b, -1, v], w); } },
  car: k => { const w = [1, 1, 1], g = C(0x26343f), t = C(0x1b1d20); k.box(0, .35, 0, 4.3, .55, 1.8, w).box(-.25, .9, 0, 2.3, .5, 1.6, g).box(-.25, 1.38, 0, 2, .08, 1.5, w); for (const a of [-1.35, 1.35]) k.box(a, 0, 0, .68, .66, 1.86, t); },
  fan: k => { for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, b = a + .3, p = (t, r, z) => [cos(t) * r, sin(t) * r, z], c = C(0xc3c9cb); k.quad(p(a, .4, 0), p(b, .4, .12), p(b, 1.9, .2), p(a, 1.9, 0), c); k.quad(p(a, .4, 0), p(a, 1.9, 0), p(b, 1.9, .2), p(b, .4, .12), c); } },
  wheel: k => { const c = C(0x3b4046); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, b = (i + 1) / 12 * TAU; k.beam(cos(a) * 1.7, sin(a) * 1.7, 0, cos(b) * 1.7, sin(b) * 1.7, 0, .24, c); if (i % 2 === 0) k.beam(0, 0, 0, cos(a) * 1.7, sin(a) * 1.7, 0, .12, c); } },
  jack: k => { const c = C(0xd8a02f); k.box(.2, -.2, 0, 7.4, .55, .5, c).box(3.9, -1.1, 0, .8, 1.9, .55, c).box(-3.4, -.7, 0, 1.1, 1.3, .9, C(0x55595e)); },
  dish: k => { k.box(0, -.4, 0, 1, 2.4, 1, C(0x7d858a)); for (let i = 0; i < 8; i++) { const a = (i - 4) * 1.1, b = a + 1.1, z = q => .05 * q * q - .6, c = C(i & 1 ? 0xd8dde0 : 0xc4cacd); k.quad([a, .8, z(a)], [b, .8, z(b)], [b, 4, z(b)], [a, 4, z(a)], c); k.quad([a, .8, z(a)], [a, 4, z(a)], [b, 4, z(b)], [b, .8, z(b)], c); } },
  cabin: k => { const r = C(0xd8402c); k.box(0, -3.3, 0, 2, .9, 2.4, r).box(0, -2.4, 0, 1.9, 1, 2.3, C(0x2f4756)).box(0, -1.4, 0, 2.1, .25, 2.5, r).box(0, -1.2, 0, .14, 1.3, .14, C(0x3b4046)); },
  row: k => { const c = C(0xe9dfc8), d = C(0x35608f); k.quad([-1.8, 0, -.4], [-1.9, .55, -.7], [1.3, .55, -.7], [1.2, 0, -.4], c); k.quad([-1.8, 0, .4], [1.2, 0, .4], [1.3, .55, .7], [-1.9, .55, .7], c); k.quad([1.2, 0, -.4], [1.3, .55, -.7], [2.4, .65, 0], [1.9, 0, 0], d); k.quad([1.2, 0, .4], [1.9, 0, 0], [2.4, .65, 0], [1.3, .55, .7], d); k.quad([-1.8, 0, -.4], [-1.8, 0, .4], [-1.9, .55, .7], [-1.9, .55, -.7], d); k.box(-.1, .18, 0, 3, .08, 1.1, C(0x8a6a48)).box(-.9, .3, 0, .3, .1, 1.3, d).box(.5, .3, 0, .3, .1, 1.3, d); },
  sail: k => { const c = C(0xf5f5f2), d = C(0x2f5d8a), w = C(0xfdfbf4); k.quad([-3, 0, -.7], [-3.1, .9, -1.1], [1.6, .9, -1.1], [1.5, 0, -.7], c); k.quad([-3, 0, .7], [1.5, 0, .7], [1.6, .9, 1.1], [-3.1, .9, 1.1], c); k.quad([1.5, 0, -.7], [1.6, .9, -1.1], [4, 1.1, 0], [3.2, 0, 0], d); k.quad([1.5, 0, .7], [3.2, 0, 0], [4, 1.1, 0], [1.6, .9, 1.1], d); k.quad([-3, 0, -.7], [-3, 0, .7], [-3.1, .9, 1.1], [-3.1, .9, -1.1], d); k.box(-.7, .8, 0, 4.6, .1, 2, C(0xa8845c)).box(.2, .9, 0, 1.8, .5, 1.2, c).box(.6, .9, 0, .14, 8.4, .14, C(0xb8bfc4)); for (const f of [0, 1]) { const T = [[.5, 1.9, 0], [-2.8, 1.9, .25], [.5, 9, 0]], U = [[.8, 1.6, 0], [3.7, 1.4, .15], [.8, 7.4, 0]]; k.tri(T[0], T[1 + f], T[2 - f], w); k.tri(U[0], U[1 + f], U[2 - f], C(0xf0d8a0)); } },
  weed: k => { const r = S.rng(6); for (let i = 0; i < 12; i++) { const a = r() * TAU, b = r() * PI, q = [cos(a) * sin(b), cos(b), sin(a) * sin(b)], e = r() * TAU, u = [cos(e) * .75, sin(e) * .75, .2], c = C(i & 1 ? 0xa88a58 : 0x8a6e44); k.tri([q[0] * .75, q[1] * .75, q[2] * .75], u, [-q[2] * .7, q[0] * .7, q[1] * .7], c); k.tri([q[0] * .75, q[1] * .75, q[2] * .75], [-q[2] * .7, q[0] * .7, q[1] * .7], u, c); } },
};
const M4 = new THREE.Matrix4(), QT = new THREE.Quaternion(), EU = new THREE.Euler(), PV = new THREE.Vector3(), SV = new THREE.Vector3();
const setM = (m, i, x, y, z, rx, ry, rz, s) => { M4.compose(PV.set(x, y, z), QT.setFromEuler(EU.set(rx, ry, rz, 'YXZ')), SV.set(s, s, s)); m.setMatrixAt(i, M4); };
function live(grp, o) {
  for (const t of PARTS) run(t, EXTRA);
  const tinted = o.mat.clone(), im = (n, cnt) => { const m = new THREE.InstancedMesh(kitGeo(SHAPE[n]), n === 'flag' || n === 'car' ? tinted : o.mat,   // (this three.js cannot share a material between coloured and plain instances)
      max(1, cnt)); m.count = cnt; m.frustumCulled = false; m.castShadow = false; m.visible = false; grp.add(m); return MV[n] = m; };
  im('flag', FLAGS.length); const cl = new THREE.Color(); FLAGS.forEach((f, i) => { setM(MV.flag, i, f[0], f[1], f[2], 0, .6, 0, f[4]); MV.flag.setColorAt(i, cl.setRGB(...f[3])); });
  im('car', CARS.length); CARS.forEach((f, i) => { setM(MV.car, i, f[0], f[1], f[2], 0, -f[3], 0, f[5]); MV.car.setColorAt(i, cl.setRGB(...f[4])); });
  for (const n of ['fan', 'wheel', 'jack', 'dish', 'row', 'sail']) { const L = SPIN[n] || []; im(n, L.length); MV[n].L = L; L.forEach((q, i) => setM(MV[n], i, q[0], q[1], q[2], 0, -q[3], 0, q[4])); const c = L.length ? L.reduce((a, q) => [a[0] + q[0] / L.length, a[1] + q[2] / L.length], [0, 0]) : [0, 0]; MV[n].at = c; }
  im('cabin', 12); im('weed', 7); MV.weed.S = [...Array(7)].map(() => ({x: 1e9, z: 0, a: 0}));
  // written signs: one sheet of lettering for all of them
  if (SIGNS.length && typeof document !== 'undefined') {
    const names = new Map(); for (const s of SIGNS) { const k = s[5] + '|' + s[7] + s[8]; if (!names.has(k)) names.set(k, [names.size, s]); }
    const rows = Math.ceil(names.size / 4), cv = document.createElement('canvas'), W = 2048, Hh = rows <= 8 ? 1024 : 2048; cv.width = W; cv.height = Hh; const q = cv.getContext('2d'); q.textAlign = 'center'; q.textBaseline = 'middle';
    for (const [i, s] of names.values()) { const x = (i & 3) * 512, y = (i >> 2) * 128; q.fillStyle = s[7]; q.fillRect(x, y, 512, 128); q.strokeStyle = s[8]; q.globalAlpha = .8; q.lineWidth = 4; q.strokeRect(x + 7, y + 7, 498, 114); q.globalAlpha = 1; q.fillStyle = s[8]; const L = s[5].split('\n'); L.forEach((t, j) => { q.font = `bold ${L.length > 1 ? (j ? 36 : 48) : 62}px "Arial Narrow", Arial, sans-serif`; q.fillText(t, x + 256, y + (L.length > 1 ? (j ? 90 : 42) : 66), 470); }); }
    const tx = new THREE.CanvasTexture(cv); tx.encoding = THREE.sRGBEncoding; tx.anisotropy = 8; const P = [], U = [], N = [];
    for (const s of SIGNS) { const i = names.get(s[5] + '|' + s[7] + s[8])[0], u = (i & 3) / 4, v = 1 - (i >> 2) * 128 / Hh, c = cos(s[6]), n = sin(s[6]), f = (a, h) => { P.push(s[0] + a * c - s[9] * n, s[1] + h, s[2] + a * n + s[9] * c); N.push(-n, 0, c); }; const w = s[3] / 2, h = s[4], a = u + .002, b = u + .248, t = v - .001, d = v - 127 / Hh; f(-w, 0); f(w, 0); f(w, h); f(-w, 0); f(w, h); f(-w, h); U.push(a, d, b, d, b, t, a, d, b, t, a, t); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); sigMat = new THREE.MeshLambertMaterial({map: tx, emissive: 0xffffff, emissiveMap: tx, emissiveIntensity: .1}); const m = new THREE.Mesh(g, sigMat); m.frustumCulled = false; grp.add(m);
  }
  // night: a halo at every lamp and a pool of light under it
  { const P = [], Cc = [], Z = [], PP = [], PC = [], UV = []; for (const [x, y, z, c, s, r] of LAMPS) { if (s) { P.push(x, y, z); Cc.push(...c); Z.push(s); } if (r) { const n = 4, H = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const a = x + (i / n * 2 - 1) * r, b = z + (j / n * 2 - 1) * r, h = hR(a, b); H.push([a, (y - h > 30 || h > y + 1 ? y - 3 : h) + .22, b, i / n, j / n]); } for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const q = i * (n + 1) + j; for (const e of [q, q + 1, q + n + 2, q, q + n + 2, q + n + 1]) { PP.push(H[e][0], H[e][1], H[e][2]); UV.push(H[e][3], H[e][4]); PC.push(c[0] * .34, c[1] * .34, c[2] * .34); } } } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); g.setAttribute('sz', new THREE.Float32BufferAttribute(Z, 1));
    glow = new THREE.Points(g, new THREE.ShaderMaterial({transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'attribute vec3 color;attribute float sz;varying vec3 vC;varying float vF;void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(sz*900./max(1.,-p.z),2.,220.);vC=color;vF=1.-smoothstep(900.,2400.,-p.z);}', fragmentShader: 'varying vec3 vC;varying float vF;void main(){float d=length(gl_PointCoord-.5)*2.;float a=max(0.,1.-d);gl_FragColor=vec4(vC*(a*a*a*.9+.25*a)*vF,1.);}'})); glow.frustumCulled = false; glow.visible = false; grp.add(glow);
    if (PP.length && typeof document !== 'undefined') { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const q = cv.getContext('2d'), gr = q.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(.5, '#666'); gr.addColorStop(1, '#000'); q.fillStyle = gr; q.fillRect(0, 0, 64, 64); const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(PP, 3)); b.setAttribute('color', new THREE.Float32BufferAttribute(PC, 3)); b.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); pools = new THREE.Mesh(b, new THREE.MeshBasicMaterial({map: new THREE.CanvasTexture(cv), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -24})); pools.frustumCulled = false; pools.visible = false; grp.add(pools); } }
}
const flush = m => { m.instanceMatrix.needsUpdate = true; };
let fi = 0;
function tick(t, dt, cam, night) {
  const north = cam.z < -1400 || cam.x > 1300 && cam.z < 5000;
  if (night !== lastNight) { lastNight = night; if (sigMat) sigMat.emissiveIntensity = night ? .55 : .1; } if (glow) glow.visible = !!night && north; if (pools) pools.visible = !!night && north;
  for (const n in MV) if (n !== 'weed') { const m = MV[n]; m.visible = north && m.count > 0 && (!m.at || hyp(cam.x - m.at[0], cam.z - m.at[1]) < (n === 'sail' || n === 'row' || n === 'fan' ? 2200 : 1500)); } if (!north) { MV.weed.visible = false; return; }
  for (let i = 0, n = min(8, FLAGS.length); i < n; i++) { fi = (fi + 1) % FLAGS.length; const f = FLAGS[fi]; if (abs(f[0] - cam.x) + abs(f[2] - cam.z) < 700) { setM(MV.flag, fi, f[0], f[1], f[2], 0, .6 + .28 * sin(t * 1.7 + fi), .07 * sin(t * 2.9 + fi), f[4]); flush(MV.flag); } }
  for (const n of ['fan', 'wheel', 'jack', 'dish', 'row', 'sail']) { const m = MV[n]; if (!m.visible) continue; let any = false; m.L.forEach((q, i) => { if (hyp(cam.x - q[0], cam.z - q[2]) > 1100) return; any = true; const a = t + q[5] * 3; if (n === 'dish') setM(m, i, q[0], q[1], q[2], 0, t * .8, 0, q[4]); else if (n === 'jack') setM(m, i, q[0], q[1], q[2], 0, -q[3], .3 * sin(a * 1.1), q[4]); else if (n === 'row' || n === 'sail') setM(m, i, q[0], q[1] - .08 + .07 * sin(a * 1.3 + i), q[2], .05 * sin(a + i), -q[3], .03 * sin(a * .8 + i), q[4]); else setM(m, i, q[0], q[1], q[2], 0, -q[3], t * (n === 'fan' ? 1.6 : .5) + i, q[4]); }); if (any) flush(m); }
  const c = MV.cabin; c.visible = hyp(cam.x - GX, cam.z + 5140) < 2000; if (c.visible) { const Y = gy(), z0 = GP[0][0], z1 = GP[GP.length - 1][0], L = z0 - z1; for (let i = 0; i < 12; i++) { let u = (t * 5 / (2 * L) + i / 12) % 1 * 2; const up = u < 1, v = up ? u : 2 - u, z = z0 - v * L; let j = 0; while (j < GP.length - 2 && z < GP[j + 1][0]) j++; const f = (GP[j][0] - z) / (GP[j][0] - GP[j + 1][0]), y = mix(Y[j], Y[j + 1], f) - 4 * (j < 4 ? 2.5 : .2) * f * (1 - f); setM(c, i, GX + (up ? 3.4 : -3.4), y, z, .04 * sin(t * 1.3 + i), 0, .05 * sin(t + i * 2), 1); } flush(c); }
  const w = MV.weed, dry = cam.x > 3300 && cam.z > -2900 && cam.z < 2700; w.visible = dry && cam.y - G.hCoarse(cam.x, cam.z) < 150; if (w.visible) { w.S.forEach((q, i) => { if (hyp(q.x - cam.x, q.z - cam.z) > 190) { const a = S.hash(Math.floor(t * 10), i, 3) * TAU; q.x = cam.x + cos(a) * 150; q.z = cam.z + sin(a) * 150; } const v = 3.5 + (i % 3) + 1.5 * sin(t * .7 + i); q.x += v * dt; q.z += v * .35 * dt; q.a -= v * dt / .75; setM(w, i, q.x, hR(q.x, q.z) + .7 + .35 * abs(sin(t * 2.3 + i)), q.z, 0, -.34, q.a, .9 + (i % 3) * .2); }); flush(w); }
}
S.add({id: 'north', ground, live, tick,
  *cell(k, x0, z0) {
    const L = BY.get(ck(x0 + 128, z0 + 128)); if (L) for (const t of L) if (!t.far) { run(t, DRAW, k); yield; }
    const r = roads().get(ck(x0 + 128, z0 + 128)); if (r) yield* roadside(k, r); yield;
    yield* scatter(k, x0, z0);
  },
  landmarks(k) { cliffs(k); for (const t of PARTS) if (t.far) run(t, DRAW, k); },
  solids(add) { for (const t of PARTS) run(t, SOLID, null, add); },
});
