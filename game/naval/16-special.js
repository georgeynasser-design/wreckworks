// ======================= Naval: special weapons and machinery =======================
// Harpoon gun, water cannon, Greek fire, coil lance, kraken, catapult, docking clamp and grapple arm: what they do, how they
// look and what other players see of them. Everything is tuned for fun, not for accuracy.
//
// Who does what online: each player's own game pushes, burns and breaks only its own vehicle. Things that keep going (jets of
// water and fire, a closed claw) are read off the part's network level and replayed from the ghost; the harpoon's cable uses
// the winch's own rope messages; a lance shot and a kraken are sent once and every game plays them.
const HARP = {spd: 105, L: 125, dmg: 2.6, hold: 1.5e5, holdT: .25, cool: 2.5, tap: .4};
const JET = {
  water: {spd: 32, F: 6500, local: 3500, recoil: 1900, range: 75, life: 4.5},   // F: push on what it hits; recoil: on the cannon (N)
  fire:  {spd: 21, F: 0, local: 0, recoil: 350, range: 38, life: 3.2},
};
const PATCH = {T: 12, max: 36, r0: .8, r1: 2.3};
const LANCE = {v0: 950, T: 1.6, dmg: [8, 6.5, 5, 4, 3, 2.2], drag: 5.6, range: 1500, cool: 1.2, foeCool: 5, kick: 3200, push: 2600};
const CAT = {v: 60, E: 5e6, L: 10, cool: 3, maxR: 1.2e5};
const CLAMP = {bf: 2.6e4, reach: 1.25, gF: 1.6e5};
const CLAW = {R: 5.4, F: 13000, crush: .9, hold: 2.1};
const KR = {cd: 90, range: 400, depth: 7.9, rise: 2, grab: 1.1, hold: 10, leave: 2.6, hp: 9, dps: 5, sink: 1.9};
const PI2 = Math.PI * 2, r1 = x => Math.round(x * 10) / 10, r3 = x => Math.round(x * 1000) / 1000;
const num = (x, lim) => typeof x === 'number' && isFinite(x) && Math.abs(x) <= lim;
const vec = (a, lim) => Array.isArray(a) && a.length === 3 && a.every(x => num(x, lim));
const sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

const ST = sim => { const s = Naval.st(sim); return s.special || (s.special = {F: [], jets: new Map(), fires: [], slugs: [], cats: [], clamps: new Map(), claws: new Map(), krakens: [], kby: {}, held: {}, look: 0}); };
const mine = (sim, B) => !B.dead && !B.ghost && B.sid === sim.player;
const live = (sim, t) => { const L = Naval.st(sim).parts[t]; return L || []; };
const srcOf = (sim, sid, k) => { const S = sim.structs[sid]; return {by: !S || S.player ? sim.me : S.ghost ? S.peer || '' : S.foe ? S.foe.name || '' : '', k, sid}; };

// ---------- pushing things without tearing them ----------
// the live points of a structure and their mass, looked up again every tenth of a second
function nodesOf(sim, sid) {
  const S = sim.structs[sid]; if (!S) return {L: [], M: 0};
  const c = S._sn; if (c && sim.time - c.t < .1 && sim.time >= c.t) return c;
  const L = []; let M = 0; const add = i => { if ((sim.nf[i] & NF_ALIVE) && !(sim.nf[i] & (NF_STATIC | NF_GHOST))) { L.push(i); M += sim.nm[i]; } };
  for (const b of S.blocks) { const B = sim.blocks[b]; if (!B.dead) for (const i of B.n) add(i); }
  for (const w of sim.wheels) if (w.sid === sid) for (const i of [w.hubA, w.hubB].concat(w.rim)) add(i);
  return S._sn = {t: sim.time, L, M};
}
// the same change of speed for a whole structure: no strain anywhere in it
function moveAll(sim, sid, x, y, z) { sim.wake(sid); for (const i of nodesOf(sim, sid).L) { sim.vx[i] += x; sim.vy[i] += y; sim.vz[i] += z; } }
// a force (N) at a block for this frame: up to `local` through the block itself, so it turns things, the rest on the whole structure
function shove(sim, b, x, y, z, local, dt) {
  const B = sim.blocks[b]; if (!B || B.dead || B.ghost) return;
  const f = Math.hypot(x, y, z); if (!(f > 0)) return;
  sim.wake(B.sid);
  const k = Math.min(1, local / f); ST(sim).F.push({n: B.n, x: x * k / 8, y: y * k / 8, z: z * k / 8});
  if (k < 1) { const M = nodesOf(sim, B.sid).M, q = (1 - k) * dt / Math.max(M, 1); moveAll(sim, B.sid, x * q, y * q, z * q); }
}

// ---------- who to aim at ----------
const FRIEND = {ally: 1, friend: 1, friendly: 1, own: 1, us: 1, blue: 1, player: 1, 0: 1};
function hostile(A, B) {
  if (!A || !B || A === B) return false;
  if (A.foe && B.foe) return A.foe.side !== B.foe.side;
  if (A.foe || B.foe) return !FRIEND[(A.foe || B.foe).side];
  return true;
}
function nearestFoe(sim, sid, p, range, d) {
  const me = sim.structs[sid]; let best = -1, bd = range;
  for (const S of Naval.vessels(sim)) {
    if (!hostile(me, S)) continue;
    const o = Naval.body(sim, S.id); if (!o) continue;
    const x = o.c[0] - p[0], y = o.c[1] - p[1], z = o.c[2] - p[2], l = Math.hypot(x, y, z);
    if (l > bd || (d && x * d[0] + y * d[1] + z * d[2] < 0)) continue;
    bd = l; best = S.id;
  }
  return best;
}
// what a player's turret points at: the lock if it's in front, or the nearest hostile vessel within reach
function targetFor(sim, b, range, arrow) {
  const B = sim.blocks[b], c = Naval.pos(sim, b), L = sim.lock;
  if (L && L.sid >= 0 && L.c) { const x = L.c[0] - c[0], y = L.c[1] - c[1], z = L.c[2] - c[2]; if (x * arrow[0] + y * arrow[1] + z * arrow[2] > 0 && Math.hypot(x, y, z) < range * 1.3) return L.sid; }
  if (!(B.autoT > sim.time)) { B.autoT = sim.time + .3; B.autoS = nearestFoe(sim, B.sid, c, range, arrow); }
  return B.autoS === undefined ? -1 : B.autoS;
}
function arrowOf(sim, b) { sim.basis(b); return v3n(sim.localDir(b, ...DIRS[(sim.blocks[b].rot | 0) % 6], [0, 0, 0])); }
function swing(B, want, dt, rate) { if (!B.aim) B.aim = want.slice(); const k = Math.min(1, dt * rate); for (let a = 0; a < 3; a++) B.aim[a] += (want[a] - B.aim[a]) * k; B.aim = v3n(B.aim); }
// the lower of the two angles that lands a lobbed stream on a point; 45 degrees if it's out of reach
function lob(o, t, spd, g) {
  const dx = t[0] - o[0], dy = t[1] - o[1], dz = t[2] - o[2], h = Math.hypot(dx, dz) || 1e-3;
  if (!(g > .01)) return v3n([dx, dy, dz]);
  const v2 = spd * spd, q = v2 * v2 - g * (g * h * h + 2 * dy * v2), tan = q > 0 ? (v2 - Math.sqrt(q)) / (g * h) : 1, c = 1 / Math.sqrt(1 + tan * tan);
  return [dx / h * c, tan * c, dz / h * c];
}
function lobAt(sim, b, sid, spd) {   // allow for how both are moving
  const o = Naval.pos(sim, b), T = Naval.body(sim, sid); if (!T) return null;
  const v = sim.blockVel(b, [0, 0, 0]), p = [T.c[0], Math.max(T.c[1], T.hi - 1), T.c[2]], tof = Math.hypot(p[0] - o[0], p[2] - o[2]) / (spd * .9);
  for (let a = 0; a < 3; a += 2) p[a] += (T.v[a] - v[a]) * tof;
  return lob(o, p, spd, sim.g);
}

// ---------- little particles of our own (two draw calls for the whole module) ----------
const FX = (() => {
  const cap = 2600, K = 16, D = new Float32Array(cap * K), kind = new Uint8Array(cap); let n = 0, next = 0, sim0 = null, tl = 0, V = null, N = null, A = null;
  return {
    // o: s0, s1 size at birth and death; c colour; a opacity; g gravity share; k drag; add: 1 glows; w: 1 lives under water only, 2 above it only
    add(sim, x, y, z, vx, vy, vz, life, s0, s1, c, a, g, k, add, w) {
      if (sim !== sim0) { sim0 = sim; n = next = 0; }
      if (sim.lite && Math.random() < .6) return;
      const i = n < cap ? n++ : (next = (next + 1) % cap), o = i * K;
      D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = vx; D[o + 4] = vy; D[o + 5] = vz; D[o + 6] = life; D[o + 7] = life; D[o + 8] = s0; D[o + 9] = s1;
      D[o + 10] = c[0]; D[o + 11] = c[1]; D[o + 12] = c[2]; D[o + 13] = a; D[o + 14] = g || 0; D[o + 15] = k || 0; kind[i] = (add ? 1 : 0) | (w || 0) << 1;
    },
    get n() { return n; },
    draw(view, sim) {
      if (V !== view) { V = view; N = new Particles(view, false, 4200); A = new Particles(view, true, 2400); N.pts.renderOrder = 4; A.pts.renderOrder = 5; }
      const scale = view.h / (2 * Math.tan(55 * Math.PI / 360)) * view.dotK(); N.u.scale.value = A.u.scale.value = scale;
      if (sim !== sim0) { sim0 = sim; n = next = 0; tl = sim.time; }
      const dt = clamp(sim.time - tl, 0, .05); tl = sim.time;
      let nn = 0, na = 0;
      const put = (P, i, x, y, z, s, r, g, b, a) => { P.p[i * 3] = x; P.p[i * 3 + 1] = y; P.p[i * 3 + 2] = z; P.c[i * 4] = r; P.c[i * 4 + 1] = g; P.c[i * 4 + 2] = b; P.c[i * 4 + 3] = a; P.s[i] = s; };
      for (let i = n - 1; i >= 0; i--) {
        let o = i * K; D[o + 6] -= dt; const w = kind[i] >> 1;
        let gone = D[o + 6] <= 0;
        if (!gone && dt > 0) {
          const k = Math.exp(-D[o + 15] * dt); D[o + 3] *= k; D[o + 4] = D[o + 4] * k - sim.g * D[o + 14] * dt; D[o + 5] *= k;
          D[o] += D[o + 3] * dt; D[o + 1] += D[o + 4] * dt; D[o + 2] += D[o + 5] * dt;
          if (w) { const h = sim.seaAt(D[o], D[o + 2]); if (w === 1 ? D[o + 1] > h : D[o + 1] < h) gone = true; }
        }
        if (gone) { n--; if (i !== n) { D.copyWithin(o, n * K, n * K + K); kind[i] = kind[n]; } continue; }
        const t = 1 - D[o + 6] / D[o + 7], s = D[o + 8] + (D[o + 9] - D[o + 8]) * t, a = D[o + 13] * Math.min(1, (1 - t) * 1.6) * Math.min(1, t * 12 + .3);
        if (kind[i] & 1) { if (na < A.cap) put(A, na++, D[o], D[o + 1], D[o + 2], s, D[o + 10], D[o + 11], D[o + 12], a); }
        else if (nn < N.cap) put(N, nn++, D[o], D[o + 1], D[o + 2], s, D[o + 10], D[o + 11], D[o + 12], a);
      }
      // jets: three soft blobs per packet, joined up along the stream so it reads as one curving rope of water
      for (const J of ST(sim).jets.values()) {
        const fire = J.kind === 'fire', L = J.pk;
        for (let i = 0; i < L.length; i++) {
          const p = L[i], q = L[i + 1], t = p.t, near = q && Math.abs(q.t - p.t) < .06;
          for (let k = 0; k < (near ? 3 : 1); k++) {
            const f = k / 3, j = (((p.s * 7919 + k * 31) % 97) / 97 - .5) * t * (fire ? .7 : .5), x = near ? p.x + (q.x - p.x) * f : p.x, y = near ? p.y + (q.y - p.y) * f : p.y, z = near ? p.z + (q.z - p.z) * f : p.z;
            if (fire) { if (na < A.cap) { const h = clamp(1 - t / 2.2, 0, 1); put(A, na++, x + j, y + j * .6, z - j, .38 + t * .85, 1, .3 + h * .5, .06 + h * h * .4, .62 * clamp(1.6 - t * .5, .2, 1)); } }
            else if (nn < N.cap) put(N, nn++, x + j, y + j * .7, z - j, .22 + t * .5, .78 + .2 * f, .91, .97, .74 * clamp(1.25 - t * .32, .16, 1));
          }
        }
      }
      for (const [P, c] of [[N, nn], [A, na]]) { P.pts.visible = c > 0; P.geo.setDrawRange(0, c); if (c) for (const k of ['position', 'pcol', 'size']) P.geo.attributes[k].needsUpdate = true; }
    },
  };
})();
const FOAM = [.9, .95, .97], STEAM = [.93, .95, .97], BUB = [.55, .85, 1], INK = [.05, .03, .09], ICHOR = [.35, .12, .55];
const rnd = s => (Math.random() - .5) * 2 * s;
function splash(sim, x, z, n, s, up) { const y = sim.seaAt(x, z); for (let k = 0; k < n; k++) FX.add(sim, x + rnd(s * .5), y + .1, z + rnd(s * .5), rnd(s), up * (.4 + Math.random() * .8), rnd(s), .7 + Math.random() * .7, .25 * s, .8 * s, FOAM, .7, 1, .4, 0, 2); }

// ---------- jets of water and burning oil ----------
// A jet is a string of packets thrown from the nozzle, each flying its own arc, so it bends as the cannon swings.
function jetOn(sim, b, k, T) { const S = ST(sim); let J = S.jets.get(b); if (!J) S.jets.set(b, J = {b, kind: k, pk: [], acc: 0, until: 0, snd: 0, n: 0}); J.until = Math.max(J.until, sim.time + T); return J; }
// is the vessel in the water? (the water cannon pumps from the sea)
function afloat(sim, sid) { const S = sim.structs[sid]; if (!S || !(sim.water > -1e8)) return false; if (!(S._afT > sim.time)) { S._afT = sim.time + .25; const o = Naval.body(sim, sid); S._af = !!o && o.lo < sim.seaAt(o.c[0], o.c[2]) + .05; } return S._af; }
function jetFrame(sim, dt) {
  const S = ST(sim);
  for (const [t, k] of [['watercannon', 'water'], ['greekfire', 'fire']]) for (const b of live(sim, t)) {
    const B = sim.blocks[b]; if (B.dead || B.ghost || !sim.awakeS[B.sid]) continue;
    const C = JET[k];
    if (B.sid === sim.player) {
      const ar = arrowOf(sim, b), T = targetFor(sim, b, C.range, ar); let w = T >= 0 ? lobAt(sim, b, T, C.spd) : null;
      if (!w || w[0] * ar[0] + w[2] * ar[2] + w[1] * ar[1] < -.1) { const h = Math.hypot(ar[0], ar[2]); w = h > .3 ? v3n([ar[0] / h, Math.max(ar[1] / h, k === 'water' ? .32 : .3), ar[2] / h]) : ar; }
      swing(B, w, dt, 6);
      const can = sim.armed && sim.empT <= 0, on = sim.bOn(B, can && sim.aux.fire, can);
      if (on) { if (k === 'water' && !afloat(sim, B.sid)) { if (!(S.dryT > sim.time)) { S.dryT = sim.time + 4; Naval.toast('The water cannon pumps from the sea: it only works afloat.'); } } else jetOn(sim, b, k, 1e-4); }
    }
  }
  for (const [b, J] of S.jets) {
    const B = sim.blocks[b], C = JET[J.kind], on = !B.dead && J.until > sim.time - 1e-6 && (J.kind === 'fire' || B.ghost || afloat(sim, B.sid)) && !(sim.structs[B.sid] && sim.structs[B.sid].empT > 0);
    J.on = on;
    if (on) {
      sim.basis(b); const d = B.aim || arrowOf(sim, b), v = sim.blockVel(b, [0, 0, 0]), c = sim.bc, o = b * 3, m = [c[o] + d[0] * .95, c[o + 1] + d[1] * .95, c[o + 2] + d[2] * .95];
      if (J.kind === 'fire' && m[1] < sim.seaAt(m[0], m[2])) { J.on = false; continue; }   // it won't light under water
      J.acc += dt * 60;
      while (J.acc >= 1) { J.acc -= 1; const e = J.kind === 'fire' ? .035 : .012, f = J.acc / 60, vv = [v[0] + (d[0] + rnd(e)) * C.spd, v[1] + (d[1] + rnd(e)) * C.spd, v[2] + (d[2] + rnd(e)) * C.spd]; J.pk.unshift({x: m[0] + vv[0] * f, y: m[1] + vv[1] * f, z: m[2] + vv[2] * f, vx: vv[0], vy: vv[1], vz: vv[2], t: f, s: J.n++}); }
      if (!B.ghost) shove(sim, b, -d[0] * C.recoil, -d[1] * C.recoil, -d[2] * C.recoil, C.recoil, dt);
      if ((J.snd -= dt) <= 0) { J.snd = .4; Naval.emit(sim, J.kind === 'fire' ? 'greek' : 'wcannon', m, {b}); }
      if (J.kind === 'water') douse(sim, m, 6, dt * 1.5);   // the spray wets your own deck round the cannon too
    }
    if (J.pk.length) jetStep(sim, J, C, dt); else if (!on) S.jets.delete(b);
  }
}
function near(sim, p, r, skip) {   // structures whose bounding ball is within r of a point
  const out = [];
  for (const T of sim.structs) { if (!T || T.id === skip || T.id === sim.projS || !T.blocks.length) continue; const i = sim.blocks[T.blocks[0]].n[0]; if (Math.abs(sim.px[i] - p[0]) > r + 80 || Math.abs(sim.pz[i] - p[2]) > r + 80) continue; const o = Naval.body(sim, T.id); if (o && Math.hypot(o.c[0] - p[0], o.c[1] - p[1], o.c[2] - p[2]) < r + o.r) out.push({T, o}); }
  return out;
}
function blockAt(sim, L, x, y, z, r) {   // the block nearest a point, within r of it
  let best = -1, bd = r * r; const px = sim.px, py = sim.py, pz = sim.pz;
  for (const {T, o} of L) {
    const a = x - o.c[0], b = y - o.c[1], c = z - o.c[2], R = o.r + 1; if (a * a + b * b + c * c > R * R) continue;
    for (const k of T.blocks) { const B = sim.blocks[k]; if (B.dead || B.invisible) continue; const i = B.n[0], j = B.n[7], dx = (px[i] + px[j]) / 2 - x, dy = (py[i] + py[j]) / 2 - y, dz = (pz[i] + pz[j]) / 2 - z, q = dx * dx + dy * dy + dz * dz; if (q < bd) { bd = q; best = k; } }
  }
  return best;
}
function jetStep(sim, J, C, dt) {
  const S = ST(sim), L = J.pk, B0 = sim.blocks[J.b], sid = B0.sid, water = J.kind === 'water', src = srcOf(sim, sid, water ? 'water cannon' : 'Greek fire');
  const near0 = near(sim, [L[0].x, L[0].y, L[0].z], 80, sid), hit = new Map(), T = sim.terrain, sea = sim.water > -1e8;
  for (let i = L.length - 1; i >= 0; i--) {
    const p = L[i]; p.t += dt; p.vy -= sim.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    let end = p.t > C.life;
    const b = near0.length ? blockAt(sim, near0, p.x, p.y, p.z, .82) : -1;
    if (b >= 0) {
      end = true; const B = sim.blocks[b];
      if (water) {
        const h = hit.get(b) || [0, 0, 0], l = C.F / Math.max(Math.hypot(p.vx, p.vy, p.vz), 1); h[0] += p.vx * l; h[1] += p.vy * l; h[2] += p.vz * l; hit.set(b, h);
        douse(sim, [p.x, p.y, p.z], 2.4, 1.1);
        for (let k = 0; k < 2; k++) FX.add(sim, p.x, p.y, p.z, -p.vx * .12 + rnd(4), 1.5 + Math.random() * 4, -p.vz * .12 + rnd(4), .5 + Math.random() * .4, .3, 1.1, FOAM, .6, 1, .6);
      } else if (!B.ghost && !(B.sid === sim.player && sim.shieldT > 0)) { sim.ignite(b, 4, src); sim.hurt(b, .05, src); if (Math.random() < .3) sim.puff(p.x, p.y, p.z, 'flame', rnd(2), 2, rnd(2), .7, .6); }
      if (B.ghost && src.by === sim.me && Math.random() < .03) sim.events.push({t: 'hitmark'});
    } else if (sea && p.y < sim.seaAt(p.x, p.z)) {
      end = true;
      if (water) { douse(sim, [p.x, p.y, p.z], 2.6, .9); if (Math.random() < .6) splash(sim, p.x, p.z, 2, 1.3, 3.2); }
      else patch(sim, p.x, p.z, src, false);
    } else if (sim.ground && p.y < T.max && p.y < T.h(p.x, p.z)) { end = true; if (water) sim.puff(p.x, p.y + .2, p.z, 'gas', rnd(2), 2, rnd(2), .6, .5); else patch(sim, p.x, p.z, src, true); }
    if (!end && !water) for (const K of S.krakens) scald(sim, K, p.x, p.y, p.z, 1.4, .12);
    if (end) L.splice(i, 1);
  }
  for (const [b, h] of hit) {
    shove(sim, b, h[0], h[1], h[2], C.local, dt);
    // fill it up, slowly: about a minute and a half for one compartment
    const B = sim.blocks[b]; J.fl = (J.fl || 0) + dt; if (J.fl > .2 && Naval.floodAt && !B.ghost) { Naval.floodAt(sim, b, .012); J.fl = 0; }
  }
}
// water on a fire: burning blocks and floating patches within r lose that many seconds
function douse(sim, p, r, amt) {
  if (sim.burning.size) for (const b of [...sim.burning]) { const B = sim.blocks[b], i = B.n[0]; if (Math.hypot(sim.px[i] + .5 - p[0], sim.py[i] + .5 - p[1], sim.pz[i] + .5 - p[2]) > r) continue; B.burn -= amt; if (Math.random() < .25) FX.add(sim, sim.px[i] + .5, sim.py[i] + 1, sim.pz[i] + .5, rnd(1), 2, rnd(1), 1.2, .5, 2, STEAM, .4, -.05, 1); if (B.burn <= 0) { B.burn = 0; sim.burning.delete(b); } }
  for (const f of ST(sim).fires) if (Math.hypot(f.x - p[0], f.z - p[2]) < r + f.r * .5) { f.t -= amt; if (Math.random() < .3) FX.add(sim, f.x + rnd(f.r), sim.seaAt(f.x, f.z) + .4, f.z + rnd(f.r), rnd(1), 2.4, rnd(1), 1.4, .6, 2.6, STEAM, .45, -.05, 1); }
}
// ---------- fire on the water ----------
function patch(sim, x, z, src, land) {
  const L = ST(sim).fires;
  for (const f of L) if (Math.hypot(f.x - x, f.z - z) < f.r * .8) { f.t = Math.max(f.t, land ? 5 : PATCH.T); f.r = Math.min(PATCH.r1, f.r + .05); f.src = src; return f; }
  if (L.length >= PATCH.max) { let m = 0; L.forEach((f, i) => { if (f.t < L[m].t) m = i; }); L.splice(m, 1); }
  const f = {x, z, r: PATCH.r0, t: land ? 5 : PATCH.T, src, land, chk: Math.random() * .25, seed: Math.random() * 99}; L.push(f); return f;
}
function firesFrame(sim, dt) {
  const L = ST(sim).fires; if (!L.length) return;
  const wet = sim.weather === 'storm' ? 1.8 : sim.weather === 'rain' ? 1.35 : 1, W = sim.wind, A = Sea.amp(sim);
  for (let i = L.length - 1; i >= 0; i--) {
    const f = L[i]; f.t -= dt * wet; if (f.t <= 0) { L.splice(i, 1); continue; }
    if (!f.land) {   // the wind pushes it and each passing crest carries it forward a little
      f.x += W[0] * .035 * dt; f.z += W[2] * .035 * dt;
      if (A > .05) { const h = (sim.seaAt(f.x, f.z) - sim.water) / 2, w = Sea.W[0], k = Math.hypot(w.kx, w.kz); f.x += w.kx / k * h * dt; f.z += w.kz / k * h * dt; }
    }
    const y = f.land ? sim.terrain.h(f.x, f.z) : sim.seaAt(f.x, f.z);
    if (Math.random() < dt * 5) sim.puff(f.x + rnd(f.r * .6), y + 1.4, f.z + rnd(f.r * .6), 'soot', 0, 2 + Math.random(), 0, 1.1, 2.2);
    if ((f.chk -= dt) > 0) continue; f.chk = .25;
    for (const {T, o} of near(sim, [f.x, y, f.z], f.r + 1, -1)) {
      if (T.ghost) continue; void o;
      for (const b of T.blocks) { const B = sim.blocks[b]; if (B.dead || (BURN[B.mat] || 0) < .1) continue; const n = B.n[0], m = B.n[7], cy = (sim.py[n] + sim.py[m]) / 2 - y; if (cy < -.4 || cy > 2.1 || Math.hypot((sim.px[n] + sim.px[m]) / 2 - f.x, (sim.pz[n] + sim.pz[m]) / 2 - f.z) > f.r + .75) continue; if (T.player && sim.shieldT > 0) continue; sim.ignite(b, 2.6, f.src); }
    }
  }
}
for (const [t, k] of [['wcannon', 'water'], ['greek', 'fire']]) Naval.weapon(t, {spd: JET[k].spd, range: JET[k].range * (k === 'water' ? .8 : .92), kind: 'gun', key: 'fire', hold: true, fire(sim, b, o) {
  const B = sim.blocks[b]; if (!B || B.dead || (k === 'water' && !afloat(sim, B.sid))) return false;
  const w = o && o.tgt >= 0 ? lobAt(sim, b, o.tgt, JET[k].spd) : o && o.at ? lob(Naval.pos(sim, b), o.at, JET[k].spd, sim.g) : o && o.dir; if (w) swing(B, w, 1 / 60, 9);
  jetOn(sim, b, k, .5); return true;
}});

// ---------- harpoon ----------
// The spear and its cable are the winch's hook and rope with a longer line, so towing, reeling (N, M) and what other players
// see all work the same way.
const ropeOf = (sim, b) => sim.ropes.find(R => R.w === b && !R.remote);
function dropRope(sim, R, why) { const i = sim.ropes.indexOf(R); if (i < 0) return; sim.ropes.splice(i, 1); if (R.n >= 0) sim.killNode(R.n); const B = sim.blocks[R.w]; B.cool = HARP.cool; if (B.sid === sim.player) sim.events.push(why ? {t: 'ropeoff', why} : {t: 'unhook'}); }
function fireHarpoon(sim, b, dir) {
  const B = sim.blocks[b]; if (B.dead || B.ghost || B.cool > 0 || ropeOf(sim, b)) return false;
  if (dir) B.aim = v3n(dir);
  const m = sim.muzzle(b, 1.35), d = m.d, v = sim.blockVel(b, [0, 0, 0]);
  if (sim.projS < 0) sim.projS = sim.newStruct(); sim.wake(sim.projS);
  const n = sim.addNode(m.o[0], m.o[1], m.o[2], 8, {r: .14, mu: .8, s: sim.projS, noSelf: true}); sim.nf[n] |= NF_HOOK;
  sim.vx[n] = v[0] + d[0] * HARP.spd; sim.vy[n] = v[1] + d[1] * HARP.spd; sim.vz[n] = v[2] + d[2] * HARP.spd;
  sim.ropes.push({w: b, n, L: HARP.L, mode: 'fly', tgt: -1, gp: null, gsid: -1, peer: '', T: 0, t: 0, harp: true, d: d.slice()});
  B.cool = HARP.cool; const k = 8 * HARP.spd / 8 * .7; for (const i of B.n) { const q = k * sim.nim[i]; sim.vx[i] -= d[0] * q; sim.vy[i] -= d[1] * q; sim.vz[i] -= d[2] * q; }
  for (let q = 0; q < 8; q++) FX.add(sim, m.o[0], m.o[1], m.o[2], v[0] + d[0] * 9 + rnd(2), v[1] + d[1] * 9 + rnd(2), v[2] + d[2] * 9 + rnd(2), .7, .3, 1.5, STEAM, .5, 0, 2);
  Naval.emit(sim, 'harpoon', m.o, {}); return true;
}
function harpoonFrame(sim, dt) {
  const S = ST(sim), can = sim.armed && sim.empT <= 0;
  for (const b of live(sim, 'harpoon')) {
    const B = sim.blocks[b]; if (B.dead || B.ghost) continue; B.cool = Math.max(0, (B.cool || 0) - dt);
    if (B.sid !== sim.player) continue;
    const ar = arrowOf(sim, b), R = ropeOf(sim, b); let w = ar;
    if (R) { const e = sim.ropeEnd(R), c = Naval.pos(sim, b); if (e) w = v3n([e[0] - c[0], e[1] - c[1], e[2] - c[2]]); if (w[0] * ar[0] + w[1] * ar[1] + w[2] * ar[2] < -.2) w = ar; }
    else { const T = targetFor(sim, b, HARP.L, ar); if (T >= 0) w = lobAt(sim, b, T, HARP.spd) || ar; }
    swing(B, w, dt, R && R.mode === 'fly' ? 20 : 7);
    // a press fires; a quick tap with the spear home in something lets go (holding G for a water cannon doesn't)
    const on = !!sim.bOn(B, can && sim.aux.fire, can), H = S.held[b] || (S.held[b] = {on: false, t: 0, tied: false});
    if (on && !H.on) { H.t = 0; H.tied = !!R; if (!R) fireHarpoon(sim, b); }
    if (on) H.t += dt; else if (H.on && H.t < HARP.tap && H.tied && R && R.mode === 'tied') dropRope(sim, R);
    H.on = on;
  }
  const my = sim.myRope();
  for (const R of sim.ropes.slice()) {
    const W = sim.blocks[R.w]; if (!W || W.t !== 'harpoon') continue;
    if (R.mode === 'fly' && R.n >= 0) { const s = Math.hypot(sim.vx[R.n], sim.vy[R.n], sim.vz[R.n]); if (s > 5) R.d = [sim.vx[R.n] / s, sim.vy[R.n] / s, sim.vz[R.n] / s]; }
    if (R.mode === 'drag' && !R.remote) { R.dr = (R.dr || 0) + dt; if (R.dr > 1.4) { sim.killNode(R.n); sim.ropes.splice(sim.ropes.indexOf(R), 1); } continue; }
    if (R.mode !== 'tied' || !(R.tgt >= 0)) continue;
    const tb = sim.nb[R.tgt];
    if (!R.stuck && tb >= 0) {   // it has just gone in: hurt the block (in the game of whoever owns it) and leave a hole
      R.stuck = true; const e = sim.ropeEnd(R) || Naval.pos(sim, tb);
      sim.hurt(tb, HARP.dmg, srcOf(sim, W.sid, 'harpoon')); sim.spark(e[0], e[1], e[2], 10); if (Naval.floodAt && !sim.blocks[tb].ghost) Naval.floodAt(sim, tb, .15);
      sim.basis(tb); const I = sim.binv, o = tb * 9, d = R.d || W.aim || [1, 0, 0]; R.ld = [0, 3, 6].map(k => I[o + k] * d[0] + I[o + k + 1] * d[1] + I[o + k + 2] * d[2]); R.lb = tb;
    }
    if (R.remote) continue;
    const foe = sim.structs[W.sid] && sim.structs[W.sid].foe;
    if (foe) { if (R.T < ROPE.reelF * .9) R.L = Math.max(7, Math.min(R.L, sim.ropeLen(R)) - 2.5 * dt); R.reel = -1; }
    else if (R !== my && W.sid === sim.player) {   // the winch code reels one line; any other harpoons follow the same keys
      if (sim.aux.reelIn && R.T < ROPE.reelF) { R.L = Math.max(ROPE.min, Math.min(R.L, sim.ropeLen(R)) - ROPE.reelIn * dt); R.reel = -1; } else if (sim.aux.reelOut) { R.L = Math.min(HARP.L, R.L + ROPE.reelOut * dt); R.reel = 1; } else R.reel = 0;
    }
    R.over = R.T > HARP.hold ? (R.over || 0) + dt : 0;
    if (R.over > HARP.holdT) { if (tb >= 0) sim.hurt(tb, 3, srcOf(sim, W.sid, 'harpoon')); dropRope(sim, R, 'too much load, the harpoon tore out'); }
  }
}
Naval.weapon('harp', {range: 105, spd: HARP.spd, kind: 'other', key: 'fire', fire(sim, b, o) {
  const B = sim.blocks[b]; if (!B || B.dead || B.ghost) return false;
  const d = o && o.tgt >= 0 ? lobAt(sim, b, o.tgt, HARP.spd) : o && o.at ? lob(Naval.pos(sim, b), o.at, HARP.spd, sim.g) : o && o.dir;
  return fireHarpoon(sim, b, d);
}});

// ---------- coil lance ----------
// The slug really travels: straight through air, slowing fast under water, and its bite falls with its speed.
function spawnSlug(sim, o, d, ch, sid, src) {
  const L = ST(sim).slugs; if (L.length > 12) L.shift();
  const s = {p: o.slice(), d: d.slice(), v: LANCE.v0, ch, sid, src, n: 0, t: 0, seen: new Set(), beam: {a: o.slice(), b: o.slice(), life: .4, max: .5, kind: 'rail', w: .5 + ch * .6}, tr: 0};
  if (!(o[1] < sim.seaAt(o[0], o[2]))) sim.beams.push(s.beam); else s.wet = true;
  L.push(s); Naval.emit(sim, 'lance', o, {ch}); return s;
}
function fireLance(sim, b, ch, dir) {
  const B = sim.blocks[b]; if (dir) B.aim = v3n(dir);
  const m = sim.muzzle(b, 1.5); spawnSlug(sim, m.o, m.d, ch, B.sid, srcOf(sim, B.sid, 'coil lance'));
  const f = 1 / 60; shove(sim, b, -m.d[0] * LANCE.kick * ch / f, -m.d[1] * LANCE.kick * ch / f, -m.d[2] * LANCE.kick * ch / f, 12000, f);
  if (B.sid === sim.player) Naval.send(sim, 'lance', m.o, {v: m.d.map(r3), c: Math.round(ch * 100) / 100});
}
function lanceFrame(sim, dt) {
  const can = sim.armed && sim.empT <= 0;
  for (const b of live(sim, 'seagun')) {
    const B = sim.blocks[b]; if (B.dead || B.ghost) continue; B.cool = Math.max(0, (B.cool || 0) - dt);
    if (B.sid !== sim.player) continue;
    const ar = arrowOf(sim, b), T = targetFor(sim, b, LANCE.range, ar), o = T >= 0 ? Naval.body(sim, T) : null; let w = ar;
    if (o) { const c = Naval.pos(sim, b), f = Math.hypot(o.c[0] - c[0], o.c[1] - c[1], o.c[2] - c[2]) / LANCE.v0; w = v3n([o.c[0] + o.v[0] * f - c[0], o.c[1] + o.v[1] * f - c[1], o.c[2] + o.v[2] * f - c[2]]); }
    swing(B, w, dt, 7); B.charge = B.charge || 0;
    if (sim.bOn(B, can && sim.aux.fire, can) && B.cool <= 0) { B.charge = Math.min(1, B.charge + dt / LANCE.T); if (Math.random() < B.charge) { const m = sim.muzzle(b, 1.4); FX.add(sim, m.o[0] + rnd(.4), m.o[1] + rnd(.4), m.o[2] + rnd(.4), 0, 0, 0, .15, .5 * B.charge, .05, [.45, .6, 1], .8, 0, 0, 1); } }
    else if (B.charge >= .3 && can) { fireLance(sim, b, B.charge); B.charge = 0; B.cool = LANCE.cool; }
    else B.charge = Math.max(0, B.charge - dt);
  }
  const L = ST(sim).slugs; for (let i = L.length - 1; i >= 0; i--) if (!slugStep(sim, L[i], dt)) L.splice(i, 1);
}
// blocks a short ray passes through, nearest first. Unlike raycast it ignores the sea surface
function rayBlocks(sim, o, d, len, skip) {
  const hits = [], px = sim.px, py = sim.py, pz = sim.pz;
  for (let b = 0; b < sim.blocks.length; b++) {
    const B = sim.blocks[b]; if (B.dead || B.sid === skip || B.invisible) continue;
    const a = B.n[0], c = B.n[7], x = (px[a] + px[c]) / 2 - o[0], y = (py[a] + py[c]) / 2 - o[1], z = (pz[a] + pz[c]) / 2 - o[2], t = x * d[0] + y * d[1] + z * d[2];
    if (t < -1 || t > len + 1 || x * x + y * y + z * z - t * t > 1.1) continue;
    const q = sim.rayBlock(b, o, d); if (q >= 0 && q <= len) hits.push({b, t: q});
  }
  return hits.sort((p, q) => p.t - q.t);
}
function slugStep(sim, s, dt) {
  s.t += dt; let left = dt, go = true; const d = s.d, sea = sim.water > -1e8;
  const at = t => [s.p[0] + d[0] * t, s.p[1] + d[1] * t, s.p[2] + d[2] * t];
  for (let g = 0; g < 3 && left > 1e-6 && go; g++) {
    let len = s.v * left, cross = false, e = at(len);
    // does it cross the surface on the way? then stop there and carry on in the other medium
    if (sea) for (let k = 1; k <= 6; k++) { const q = at(len * k / 6); if ((q[1] < sim.seaAt(q[0], q[2])) !== !!s.wet) { let a = len * (k - 1) / 6, b = len * k / 6; for (let j = 0; j < 10; j++) { const m = (a + b) / 2, r = at(m); if ((r[1] < sim.seaAt(r[0], r[2])) === !!s.wet) a = m; else b = m; } len = b + .01; cross = true; e = at(len); break; } }
    if (sim.ground) for (let t = 0; t <= len; t += 1.5) { const q = at(t); if (q[1] < sim.terrain.max && q[1] < sim.terrain.h(q[0], q[2])) { len = t; e = q; go = false; if (s.wet) for (let k = 0; k < 10; k++) FX.add(sim, q[0], q[1] + .3, q[2], rnd(3), 2, rnd(3), 1.6, .8, 3, [.45, .4, .32], .5, 0, 2, 0, 1); else sim.dust(q[0], q[1], q[2], 5); break; } }
    for (const S of sim.shieldList || []) if (S.sid !== s.sid) { const t = raySphere(s.p, d, S.c, S.r); if (t > 0 && t < len) { len = t; e = at(t); go = false; sim.spark(...e, 14); } }
    for (const h of rayBlocks(sim, s.p, d, len, s.sid)) {
      if (s.seen.has(h.b)) continue; s.seen.add(h.b); const B = sim.blocks[h.b], q = at(h.t), pw = Math.pow(s.v / LANCE.v0, 1.2) * s.ch;
      if (s.wet) for (let k = 0; k < 5; k++) FX.add(sim, q[0], q[1], q[2], rnd(4), rnd(4), rnd(4), .5, .4, .1, BUB, .9, 0, 2, 1); else sim.spark(q[0], q[1], q[2], 8);
      if (B.ghost) { if (!s.n && s.src.by === sim.me) sim.events.push({t: 'hitmark'}); }
      else {
        sim.hurt(h.b, LANCE.dmg[s.n] * pw, s.src); if (Naval.floodAt) Naval.floodAt(sim, h.b, .25 * pw);
        if (!B.dead) { const f = 1 / 60, k = LANCE.push * pw * .4 / f; shove(sim, h.b, d[0] * k, d[1] * k, d[2] * k, 12000, f); }
      }
      s.v *= .9; if (++s.n >= LANCE.dmg.length) { len = h.t; e = q; go = false; break; }
    }
    for (const K of ST(sim).krakens) krakenRay(sim, K, s.p, e, 9 * s.ch * s.v / LANCE.v0, 1.2);
    if (s.wet) { for (s.tr += len; s.tr > 0; s.tr -= .4) { const q = at(len - s.tr); FX.add(sim, q[0] + rnd(.1), q[1] + rnd(.1), q[2] + rnd(.1), rnd(.3), .5 + Math.random() * .8, rnd(.3), 1 + Math.random() * 1.4, .32, .7, BUB, .5, 0, .8, 1, 1); } }
    else { s.beam.b = e.slice(); s.beam.life = s.beam.max = .5; }
    const tau = len / Math.max(s.v, 1); left -= tau; s.p = e; if (s.wet) s.v *= Math.exp(-LANCE.drag * tau);
    if (cross && go) {   // a flash of steam where it goes through the surface
      s.wet = !s.wet; for (let k = 0; k < 26; k++) FX.add(sim, e[0] + rnd(.6), e[1] + .2, e[2] + rnd(.6), rnd(5), 2 + Math.random() * 9, rnd(5), .9 + Math.random() * .8, .8, 3.4, STEAM, .6, .15, 1.8, 0, 2);
      FX.add(sim, e[0], e[1] + .4, e[2], 0, 0, 0, .16, 5, 1, [.6, .75, 1], 1, 0, 0, 1); splash(sim, e[0], e[2], 10, 2.2, 9);
      if (!s.wet) { s.beam = {a: e.slice(), b: e.slice(), life: .4, max: .5, kind: 'rail', w: .3 + s.ch * .4}; sim.beams.push(s.beam); }
    }
    if (!cross) break;
  }
  return go && s.v > 70 && s.t < LANCE.range / LANCE.v0 && s.t < 3;
}
Naval.weapon('lance', {range: 700, spd: LANCE.v0, kind: 'gun', key: 'fire', fire(sim, b, o) {
  const B = sim.blocks[b]; if (!B || B.dead || B.ghost || B.cool > 0) return false; o = o || {};
  let d = o.dir; const T = o.tgt >= 0 ? Naval.body(sim, o.tgt) : null, at = T ? T.c : o.at; if (at) { const c = Naval.pos(sim, b); d = v3n([at[0] - c[0], at[1] - c[1], at[2] - c[2]]); }
  fireLance(sim, b, .85, d); B.cool = LANCE.foeCool; return true;
}});

// ---------- the kraken ----------
// An animal of our own: six arms that come up out of the deep round a ship, coil round the hull, squeeze it and haul it down.
// Each arm is a chain of points that chases a moving pose (reaching up, then wrapped round the hull's own cross-section) with
// more lag toward the tip, so it whips and settles like muscle. The skin is a tube rebuilt round those points every frame.
const KP = 36, KS = 10;   // points along an arm, sides round it
function krakenBar(sim, S) {   // why it can't come for this one ('' = it can)
  if (!S || !S.blocks.some(b => !sim.blocks[b].dead)) return 'Nothing to grab';
  if (!(sim.water > -1e8)) return 'There is no sea here';
  const o = Naval.body(sim, S.id); if (!o) return 'Nothing to grab';
  const sea = sim.seaAt(o.c[0], o.c[2]);
  if (o.lo > sea + .6) return 'The kraken can only reach things in the water';
  if (sim.water - sim.terrain.h(o.c[0], o.c[2]) < KR.depth) return 'Too shallow for the kraken: it needs 8 m of water';
  if (o.n < 2) return 'Too small to bother it';
  return '';
}
function krakenTarget(sim, sid) {   // the lock first, then the nearest hostile vessel it can reach
  const me = Naval.body(sim, sid); if (!me) return {why: 'Nothing to grab'};
  const L = sim.lock, ok = S => { const o = Naval.body(sim, S.id); return o && Math.hypot(o.c[0] - me.c[0], o.c[2] - me.c[2]) < KR.range; };
  let why = 'No enemy vessel within 400 m: lock on to something first';
  if (sid === sim.player && L.locked && L.sid >= 0 && sim.structs[L.sid]) { const S = sim.structs[L.sid]; why = ok(S) ? krakenBar(sim, S) : 'Too far: the kraken comes for things within 400 m'; if (!why) return {S}; }
  let best = null, bd = 1e9;
  for (const S of Naval.vessels(sim)) { if (!hostile(sim.structs[sid], S) || !ok(S)) continue; const w = krakenBar(sim, S); if (w) { why = w; continue; } const o = Naval.body(sim, S.id), d = Math.hypot(o.c[0] - me.c[0], o.c[2] - me.c[2]); if (d < bd) { bd = d; best = S; } }
  return best ? {S: best} : {why};
}
// a steady set of axes for the ship: along (its longer side), up and across, following it as it rolls
function shipAxes(sim, K) {
  const S = sim.structs[K.sid]; if (!S) return null;
  if (!(K.ref >= 0) || sim.blocks[K.ref].dead || sim.blocks[K.ref].sid !== K.sid) {
    const o = Naval.body(sim, K.sid); if (!o) return null; let bd = 1e9; K.ref = -1;
    for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; const i = B.n[0], d = Math.hypot(sim.px[i] - o.c[0], sim.py[i] - o.c[1], sim.pz[i] - o.c[2]); if (d < bd) { bd = d; K.ref = b; } }
    if (K.ref < 0) return null; K.dimT = 0;
  }
  sim.basis(K.ref); const X = sim.bax, o = K.ref * 9; let up = 1;
  if (K.up === undefined) { up = 0; for (let a = 1; a < 3; a++) if (Math.abs(X[o + a * 3 + 1]) > Math.abs(X[o + up * 3 + 1])) up = a; K.up = up; } up = K.up;
  const A = a => [X[o + a * 3], X[o + a * 3 + 1], X[o + a * 3 + 2]], n = A(up); if (K.sg === undefined) K.sg = n[1] < 0 ? -1 : 1; for (let a = 0; a < 3; a++) n[a] *= K.sg;
  const c = Naval.body(sim, K.sid); if (!c) return null; const q = clamp(sim.time - c.t, 0, .12), ctr = [c.c[0] + c.v[0] * q, c.c[1] + c.v[1] * q, c.c[2] + c.v[2] * q];
  const o1 = (up + 1) % 3, o2 = (up + 2) % 3;
  if (K.ax === undefined) { let e1 = 0, e2 = 0; const p1 = A(o1), p2 = A(o2); for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; const i = B.n[0], x = sim.px[i] - ctr[0], y = sim.py[i] - ctr[1], z = sim.pz[i] - ctr[2]; e1 = Math.max(e1, Math.abs(x * p1[0] + y * p1[1] + z * p1[2])); e2 = Math.max(e2, Math.abs(x * p2[0] + y * p2[1] + z * p2[2])); } K.ax = e1 >= e2 ? o1 : o2; }
  const u = A(K.ax), w = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]];
  return {c: ctr, u, n, w, v: c.v};
}
// how wide and tall the hull is where each arm goes round it, and which blocks it holds there
function measureShip(sim, K, F) {
  const S = sim.structs[K.sid], P = []; let u0 = 1e9, u1 = -1e9;
  for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; const i = B.n[0], j = B.n[7], x = (sim.px[i] + sim.px[j]) / 2 - F.c[0], y = (sim.py[i] + sim.py[j]) / 2 - F.c[1], z = (sim.pz[i] + sim.pz[j]) / 2 - F.c[2]; const u = x * F.u[0] + y * F.u[1] + z * F.u[2]; P.push([b, u, x * F.w[0] + y * F.w[1] + z * F.w[2], x * F.n[0] + y * F.n[1] + z * F.n[2]]); u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
  if (!P.length) return false;
  K.half = Math.max(1, (u1 - u0) / 2); K.mid = (u0 + u1) / 2;
  for (const A of K.arms) {
    const s = K.mid + A.f * K.half * .82; let a0 = 1e9, a1 = -1e9, n0 = 1e9, n1 = -1e9; let L = P.filter(p => Math.abs(p[1] - s) < 1.6); if (L.length < 2) L = P;
    for (const p of L) n0 = Math.min(n0, p[3]);
    L = L.filter(p => p[3] < n0 + 6.1);   // masts and tall towers stick out between the coils
    for (const p of L) { a0 = Math.min(a0, p[2]); a1 = Math.max(a1, p[2]); n1 = Math.max(n1, p[3]); }
    A.s = s; A.cw = (a0 + a1) / 2; A.cn = (n0 + n1) / 2; A.aw = (a1 - a0) / 2 + .62; A.an = (n1 - n0) / 2 + .62;
    A.grip = L.filter(p => p[2] < a0 + .8 || p[2] > a1 - .8 || p[3] > n1 - .8).map(p => p[0]);
  }
  return true;
}
function spawnKraken(sim, sid, by, bySid) {
  const S = sim.structs[sid], Ks = ST(sim).krakens; if (!S || Ks.some(K => K.sid === sid) || Ks.length >= 3) return null;
  const o = Naval.body(sim, sid); if (!o) return null;
  const N = o.r < 4.5 ? 5 : 6, K = {sid, by, bySid, t: 0, phase: 'up', arms: [], seed: Math.random() * 100, tick: 0, dimT: 0, size: clamp(.5 + o.r * .055, .62, 1.15), eye: 0};
  const f = N === 6 ? [-.95, -.55, -.12, .25, .62, .95] : [-.9, -.4, .05, .5, .95];
  for (let i = 0; i < N; i++) K.arms.push({f: f[i], side: i % 2 ? 1 : -1, hp: KR.hp, on: true, hold: 0, seed: K.seed + i * 13.7, late: (i * 7 % N) * .07, turn: i % 2 ? 1 : -1, X: null, hitT: -9});
  const F = shipAxes(sim, K); if (!F || !measureShip(sim, K, F)) return null;
  for (const A of K.arms) A.Len = clamp(9.5 + PI2 * Math.sqrt((A.aw * A.aw + A.an * A.an) / 2) * 1.3, 17, 40);
  K.p = F.c.slice(); Ks.push(K); Naval.emit(sim, 'kraken', [F.c[0], sim.seaAt(F.c[0], F.c[2]), F.c[2]], {sid}); sim.wake(sid);
  return K;
}
// where an arm wants its points: B is where it comes up from
function armPose(sim, K, A, F, out) {
  const side = A.side, t = K.t, L = A.Len, seg = L / KP, sea = sim.seaAt(F.c[0], F.c[2]), top = Math.min(sea, F.c[1] + A.an);
  let hx = F.w[0] * side, hz = F.w[2] * side; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
  let ux = F.u[0], uz = F.u[2]; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
  const off = A.aw + 2.6 + K.size * 1.6, bx = F.c[0] + F.u[0] * A.s + hx * off, bz = F.c[2] + F.u[2] * A.s + hz * off;
  const by = Math.max(sim.terrain.h(bx, bz) - .5, top - 10);
  // reaching up out of the water, swaying, the tip curled over the deck
  const up = sm((t - A.late * 2) / KR.rise), down = K.phase === 'go' ? sm(K.pt / KR.leave) : A.on ? 0 : sm((t - A.offT) / 2.2), rise = up * (1 - down);
  let x = bx, y = by - (1 - rise) * (L + 1), z = bz; const R = out.R, thr = A.on ? 1 : 2.6;
  for (let i = 0; i <= KP; i++) {
    const q = i / KP; R[i * 3] = x; R[i * 3 + 1] = y; R[i * 3 + 2] = z;
    const a = -.22 + .16 * Math.sin(t * 1.35 * thr + A.seed - q * 3.2) * (.4 + q) * thr + 2.5 * q * q * q * (1 - .35 * down) - .35 * Math.sin(q * 3.1), b = .42 * Math.sin(t * 1.1 * thr + A.seed * 1.7 - q * 4) * q;
    const s = Math.sin(a), c = Math.cos(a); x += (-hx * s + ux * b) * seg; y += c * seg; z += (-hz * s + uz * b) * seg;
  }
  // wrapped: up the near side, over the deck, down the far side and round underneath
  const g = A.on && K.phase !== 'go' ? sm((t - KR.rise - A.late * 3) / KR.grab) : A.gOff > 0 ? A.gOff * (1 - sm((K.phase === 'go' && A.on ? K.pt : t - A.offT) / .9)) : 0; if (A.on && K.phase !== 'go') A.gOff = g;
  A.g = g; if (g <= 0) { out.P.set(R); return; }
  const sq = .1 * Math.sin(t * 3.1 + A.seed) * g + .12, W = out.W, M = 60, D = out.D; let n = 0, px = bx, py = by, pz = bz, cum = 0;
  const cs = [F.c[0] + F.w[0] * A.cw + F.n[0] * A.cn, F.c[1] + F.w[1] * A.cw + F.n[1] * A.cn, F.c[2] + F.w[2] * A.cw + F.n[2] * A.cn];
  const put = (a, b, c) => { cum += n ? Math.hypot(a - px, b - py, c - pz) : 0; D[n * 4] = a; D[n * 4 + 1] = b; D[n * 4 + 2] = c; D[n * 4 + 3] = cum; px = a; py = b; pz = c; n++; };
  put(bx, by, bz);
  const rad = K.size * .72, th0 = -.85, th1 = th0 + PI2 * 1.45;
  for (let k = 0; k < M; k++) {
    const th = th0 + (th1 - th0) * k / (M - 1), f = k / (M - 1), taper = rad * (1 - f * .72), C = Math.cos(th), Sn = Math.sin(th), pw = .62;
    const ex = (A.aw + taper - sq + f * .15) * Math.sign(C) * Math.pow(Math.abs(C), pw), ey = (A.an + taper - sq + f * .15) * Math.sign(Sn) * Math.pow(Math.abs(Sn), pw), al = A.s + A.turn * (th - th0) / PI2 * (1.1 + K.size) * .9;
    if (k === 0) { const m = [cs[0] + F.u[0] * al + F.w[0] * side * (ex + 1.1) + F.n[0] * (ey - .6), cs[1] + F.u[1] * al + F.w[1] * side * (ex + 1.1) + F.n[1] * (ey - .6), cs[2] + F.u[2] * al + F.w[2] * side * (ex + 1.1) + F.n[2] * (ey - .6)]; for (let j = 1; j < 5; j++) { const q = j / 5, e = q * q; put(bx + (m[0] - bx) * e, by + (m[1] - by) * q, bz + (m[2] - bz) * e); } }
    put(cs[0] + F.u[0] * al + F.w[0] * side * ex + F.n[0] * ey, cs[1] + F.u[1] * al + F.w[1] * side * ex + F.n[1] * ey, cs[2] + F.u[2] * al + F.w[2] * side * ex + F.n[2] * ey);
  }
  const step = Math.min(L, cum) / KP; let j = 0;
  for (let i = 0; i <= KP; i++) { const s = i * step; while (j < n - 2 && D[j * 4 + 7] < s) j++; const f = clamp((s - D[j * 4 + 3]) / Math.max(1e-6, D[j * 4 + 7] - D[j * 4 + 3]), 0, 1); for (let a = 0; a < 3; a++) W[i * 3 + a] = D[j * 4 + a] + (D[j * 4 + 4 + a] - D[j * 4 + a]) * f; }
  for (let i = 0; i <= KP; i++) { const q = i / KP, k = sm(g * 1.7 - q * .7); for (let a = 0; a < 3; a++) out.P[i * 3 + a] = R[i * 3 + a] + (W[i * 3 + a] - R[i * 3 + a]) * k; }
}
const _pose = {R: new Float64Array((KP + 1) * 3), W: new Float64Array((KP + 1) * 3), P: new Float64Array((KP + 1) * 3), D: new Float64Array(80 * 4)};
function krakenFrame(sim, dt) {
  const Ks = ST(sim).krakens;
  for (let n = Ks.length - 1; n >= 0; n--) {
    const K = Ks[n], S = sim.structs[K.sid]; K.t += dt; K.pt = (K.pt || 0) + dt;
    const F = shipAxes(sim, K) || K.F; if (!F) { Ks.splice(n, 1); continue; } K.F = F; K.p = F.c;
    const alive = S && Naval.body(sim, K.sid);
    if (alive && (K.dimT -= dt) <= 0 && K.phase !== 'go') { K.dimT = .6; measureShip(sim, K, F); }
    const on = K.arms.filter(A => A.on).length;
    if (K.phase === 'up' && K.t > KR.rise + KR.grab) K.phase = 'hold';
    const quit = why => { if (K.phase === 'go') return; K.phase = 'go'; K.pt = 0; K.why = why; if (K.sid === sim.player && why) Naval.toast(why); };
    if (K.phase !== 'go') {
      if (!alive || alive.n < 2) quit('');
      else if (on <= K.arms.length / 3) { quit('You beat the kraken off'); if (K.by === sim.me && K.sid !== sim.player) Naval.toast('Your kraken was beaten off'); }
      else if (K.t > KR.rise + KR.grab + KR.hold) quit(K.sid === sim.player ? 'The kraken lets go and slides away' : '');
      else if (alive.lo > sim.seaAt(F.c[0], F.c[2]) + 5) quit('');   // lifted clear out of its reach
    } else if (K.pt > KR.leave) { Ks.splice(n, 1); continue; }
    for (const A of K.arms) {
      armPose(sim, K, A, F, _pose); const P = _pose.P, seg = A.Len / KP;
      if (!A.X) A.X = Float64Array.from(P);
      const X = A.X, v = F.v;
      for (let i = 0; i <= KP; i++) { const k = 1 - Math.exp(-dt * (15 - 9 * i / KP) * (A.on ? 1 : 1.3)); for (let a = 0; a < 3; a++) { const o = i * 3 + a; X[o] += v[a] * dt * A.g; X[o] += (P[o] - X[o]) * k; } }
      for (let i = 1; i <= KP; i++) { const o = i * 3, x = X[o] - X[o - 3], y = X[o + 1] - X[o - 2], z = X[o + 2] - X[o - 1], l = Math.hypot(x, y, z) || 1e-6, w = clamp(l, seg * .55, seg * 1.12) / l; X[o] = X[o - 3] + x * w; X[o + 1] = X[o - 2] + y * w; X[o + 2] = X[o - 1] + z * w; }
      // the water boils where it breaks the surface
      for (let i = 1; i <= KP; i++) { const o = i * 3, h = sim.seaAt(X[o], X[o + 2]); if ((X[o + 1] > h) !== (X[o - 2] > h)) { if (Math.random() < dt * (K.phase === 'up' ? 26 : 9)) splash(sim, X[o], X[o + 2], 2, 1.6, K.phase === 'up' ? 7 : 3); } if (K.phase === 'up' && X[o + 1] > h && Math.random() < dt * .8) FX.add(sim, X[o], X[o + 1] - .4, X[o + 2], rnd(.4), 0, rnd(.4), .9, .14, .1, FOAM, .7, 1, 0, 0, 2); }
    }
    if (Math.random() < dt * 12) { const h = sim.seaAt(F.c[0], F.c[2]), a = Math.random() * PI2, r = 2 + Math.random() * (K.half + 3); FX.add(sim, F.c[0] + Math.cos(a) * r, h - 1.5 - Math.random() * 4, F.c[2] + Math.sin(a) * r, rnd(.6), .3, rnd(.6), 3.5, 1.5, 6, INK, .5, 0, .6, 0, 1); }
    if (alive && !S.ghost && K.phase === 'hold') krakenPull(sim, K, F, alive, on, dt);
    if (K.phase !== 'go') krakenShots(sim, K, dt);
  }
}
// holding on: haul it down at a walking pace, squeeze, and shake it. Fewer arms, less pull; under about two thirds of them it floats free
function krakenPull(sim, K, F, o, on, dt) {
  const share = on / K.arms.length, ramp = sm((K.t - KR.rise - KR.grab) / 1.5), N = nodesOf(sim, K.sid), M = N.M; if (!(M > 0)) return;
  if ((K.bT = (K.bT || 0) - dt) <= 0) { K.bT = .5; let v = 0; for (const i of N.L) v += sim.nvol[i]; K.lift = Math.max(0, v * sim.rhoW * sim.g - M * sim.g); }
  sim.wake(K.sid);
  const aMax = (K.lift / M * 1.5 + 2.5) * share * ramp, ay = clamp((-KR.sink - o.v[1]) * 4, -aMax, 0), dl = Math.exp(-dt * 1.4 * share) - 1; K.pullN = -ay * M;
  const wob = Math.sin(K.t * 2.3 + K.seed) * .5 * share * ramp, X = -o.v[0] * -dl + F.w[0] * wob * dt, Z = -o.v[2] * -dl + F.w[2] * wob * dt;
  for (const i of N.L) { sim.vx[i] += X; sim.vy[i] += ay * dt; sim.vz[i] += Z; }
  const src = {by: K.by, k: 'kraken'}, sh = K.sid === sim.player && sim.shieldT > 0;
  for (const A of K.arms) {
    if (!A.on || !A.grip || !A.grip.length) continue;
    const k = 4200 * (1 + .6 * Math.sin(K.t * 3.1 + A.seed)) * ramp;
    for (let q = 0; q < 2; q++) { const b = A.grip[(Math.floor(K.t * 2) * 5 + q * 3) % A.grip.length], B = sim.blocks[b]; if (B.dead || B.ghost) continue; const c = Naval.pos(sim, b), s = (c[0] - F.c[0]) * F.w[0] + (c[1] - F.c[1]) * F.w[1] + (c[2] - F.c[2]) * F.w[2] > 0 ? -1 : 1; ST(sim).F.push({n: B.n, x: F.w[0] * s * k * .5 / 8, y: -k / 8, z: F.w[2] * s * k * .5 / 8}); }
    if ((A.sq = (A.sq === undefined ? Math.random() * .7 : A.sq) - dt) <= 0) {   // a squeeze: something gives
      A.sq = .7; const b = A.grip[Math.floor(Math.random() * A.grip.length)]; if (sh || sim.blocks[b].dead) continue;
      sim.hurt(b, KR.dps * .7 / K.arms.length * (1 + Math.random()), src); if (Naval.floodAt && Math.random() < .4) Naval.floodAt(sim, b, .1);
      const c = Naval.pos(sim, b); if (Math.random() < .35) Naval.emit(sim, 'crush', c, {small: 1});
    }
  }
  sim.shake = Math.max(sim.shake, K.sid === sim.player ? .16 : 0);
}
// hurting it: anything that goes off, or goes past, close to an arm
function scaldArm(sim, K, A, amt, p) {
  if (!A.on || K.phase === 'go') return; A.hp -= amt; A.hitT = K.t;
  if (Math.random() < Math.min(1, amt * 2)) for (let k = 0; k < 4; k++) FX.add(sim, p[0], p[1], p[2], rnd(3), 1 + rnd(3), rnd(3), 1.1, .3, 1.1, ICHOR, .75, .4, 1.4);
  if (A.hp <= 0) { A.on = false; A.offT = K.t; for (let k = 0; k < 16; k++) FX.add(sim, p[0] + rnd(.6), p[1] + rnd(.6), p[2] + rnd(.6), rnd(4), 1 + rnd(4), rnd(4), 1.8, .5, 2.4, k % 2 ? ICHOR : INK, .7, .2, 1.2); sim.events.push({t: 'hitmark'}); }
}
function scald(sim, K, x, y, z, r, amt) { for (const A of K.arms) { if (!A.on || !A.X) continue; for (let i = 2; i <= KP; i += 2) { const o = i * 3; if (Math.hypot(A.X[o] - x, A.X[o + 1] - y, A.X[o + 2] - z) < r) { scaldArm(sim, K, A, amt, [x, y, z]); return true; } } } return false; }
function krakenRay(sim, K, a, b, amt, r) {   // a shot that went from a to b
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L2 = dx * dx + dy * dy + dz * dz || 1e-9;
  for (const A of K.arms) {
    if (!A.on || !A.X) continue;
    for (let i = 2; i <= KP; i += 2) { const o = i * 3, x = A.X[o] - a[0], y = A.X[o + 1] - a[1], z = A.X[o + 2] - a[2], t = clamp((x * dx + y * dy + z * dz) / L2, 0, 1); if (Math.hypot(x - dx * t, y - dy * t, z - dz * t) < r) { scaldArm(sim, K, A, amt, [A.X[o], A.X[o + 1], A.X[o + 2]]); return true; } }
  }
  return false;
}
function krakenShots(sim, K, dt) {
  const c = K.p, R = K.half + 24;
  for (const n of sim.bullets) {
    if (!(sim.nf[n] & NF_ALIVE)) continue; const x = sim.px[n], y = sim.py[n], z = sim.pz[n]; if (Math.hypot(x - c[0], y - c[1], z - c[2]) > R) continue;
    const vx = sim.vx[n], vy = sim.vy[n], vz = sim.vz[n]; if (vx * vx + vy * vy + vz * vz < 900) continue; const T = sim.projTag.get(n);
    if (krakenRay(sim, K, [x, y, z], [x + vx * dt, y + vy * dt, z + vz * dt], T ? T.dmg : 1.5, 1.3)) { sim.projTag.delete(n); sim.killNode(n); }
  }
  for (const Q of sim.rounds) if (Math.hypot(Q.x - c[0], Q.y - c[1], Q.z - c[2]) < R && krakenRay(sim, K, [Q.x, Q.y, Q.z], [Q.x + Q.vx * dt, Q.y + Q.vy * dt, Q.z + Q.vz * dt], .5 + Q.cal / 18, 1.3)) Q.t = 9;
  for (const Bm of sim.beams) if (Bm.kind === 'laser') krakenRay(sim, K, Bm.a, Bm.b, 5.5 * dt, 1);
  for (const Q of sim.remoteFlames.concat(sim.flameOut ? [{o: sim.flameOut.slice(0, 3), d: sim.flameOut.slice(3)}] : [])) krakenRay(sim, K, Q.o, [0, 1, 2].map(a => Q.o[a] + Q.d[a] * 8), 4 * dt, 1.6);
}
Naval.on('explode', (sim, x, y, z, R, S) => {
  const st = sim.nav && sim.nav.special; if (!st) return;
  for (const K of st.krakens) for (const A of K.arms) { if (!A.on || !A.X || K.phase === 'go') continue; let d = 1e9, at = 0; for (let i = 2; i <= KP; i += 2) { const o = i * 3, q = Math.hypot(A.X[o] - x, A.X[o + 1] - y, A.X[o + 2] - z); if (q < d) { d = q; at = o; } } const f = 1 - d / (R * 1.3); if (f > 0) scaldArm(sim, K, A, S * .42 * f, [A.X[at], A.X[at + 1], A.X[at + 2]]); }
  // a blast throws burning oil about and snuffs small patches right under it
  for (const f of st.fires) if (Math.hypot(f.x - x, f.z - z) < R * .5) f.t -= 4;
});
function callKraken(sim, b, tgt) {   // -> '' or why not
  const B = sim.blocks[b], pl = B.sid === sim.player; if (B.kcd > 0) return 'The kraken is resting: ' + Math.ceil(B.kcd) + ' s';
  let S = tgt >= 0 ? sim.structs[tgt] : null; if (S) { const w = krakenBar(sim, S); if (w) return w; } else { const r = krakenTarget(sim, B.sid); if (!r.S) return r.why; S = r.S; }
  const K = spawnKraken(sim, S.id, pl ? sim.me : srcOf(sim, B.sid, '').by, B.sid); if (!K) return 'Something already has hold of it';
  for (const o of live(sim, 'kraken')) if (sim.blocks[o].sid === B.sid) sim.blocks[o].kcd = KR.cd;   // one creature, however many horns call it
  if (pl) Naval.send(sim, 'kraken', K.p, {tg: S.ghost ? S.peer || '' : ''});
  if (S.player) Naval.toast('Something has hold of your ship! Shoot the tentacles');
  return '';
}
Naval.weapon('kraken', {range: KR.range, kind: 'other', key: null, fire(sim, b, o) { const B = sim.blocks[b]; return !!B && !B.dead && !B.ghost && callKraken(sim, b, o && o.tgt >= 0 ? o.tgt : -1) === ''; }});
const readyKraken = sim => live(sim, 'kraken').find(b => mine(sim, sim.blocks[b]));

// ---------- catapult ----------
// Whatever rests on it (a plane, a stage a separator let go, you) is run up to speed as one solid piece, so nothing is torn.
function catUp(sim, b, d) { sim.basis(b); const X = sim.bax, o = b * 9; let u = [0, 1, 0], bd = -2; for (let a = 0; a < 3; a++) for (const s of [1, -1]) { const v = [X[o + a * 3] * s, X[o + a * 3 + 1] * s, X[o + a * 3 + 2] * s]; if (Math.abs(v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) < .3 && v[1] > bd) { bd = v[1]; u = v; } } return u; }
function onCat(sim, b) {   // the structure standing on catapult b, or -1
  const B = sim.blocks[b]; if (!B || B.dead) return -1;
  if (B.catT > sim.time && B.catT < sim.time + .3) return B.catS; B.catT = sim.time + .2; B.catS = -1;
  const d = arrowOf(sim, b), u = catUp(sim, b, d), c = Naval.pos(sim, b), w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], cnt = new Map();
  for (let i = 0; i < sim.nN; i++) {
    const f = sim.nf[i]; if (!(f & NF_ALIVE) || (f & (NF_STATIC | NF_GHOST | NF_SHARD | NF_PROJ | NF_MISSILE | NF_HOOK)) || sim.ns[i] === B.sid || sim.ns[i] === sim.projS) continue;
    const x = sim.px[i] - c[0]; if (x > 4 || x < -4) continue; const y = sim.py[i] - c[1], z = sim.pz[i] - c[2], h = x * u[0] + y * u[1] + z * u[2]; if (h < .3 || h > 1.5) continue;
    if (Math.abs(x * w[0] + y * w[1] + z * w[2]) > 1.7) continue; const a = x * d[0] + y * d[1] + z * d[2]; if (a < -2 || a > 2) continue;
    cnt.set(sim.ns[i], (cnt.get(sim.ns[i]) || 0) + 1);
  }
  let m = 0; for (const [s, n] of cnt) if (n > m) { m = n; B.catS = s; } return B.catS;
}
function myCat(sim) {   // a loaded catapult I can use: on my ship, or the one I'm standing on (even another player's)
  let any = -1; for (const b of live(sim, 'davit')) { const B = sim.blocks[b]; if (B.dead) continue; if (B.sid === sim.player) { if (any < 0) any = b; if (onCat(sim, b) >= 0) return {b, sid: B.catS}; } else if (onCat(sim, b) === sim.player) return {b, sid: sim.player}; }
  return any < 0 ? null : {b: any, sid: -1};
}
function launchCat(sim, b, sid) {
  const B = sim.blocks[b], S = ST(sim); if (!B || B.dead || B.catCool > sim.time || S.cats.some(C => C.b === b)) return false;
  if (sid === undefined) sid = onCat(sim, b); if (!(sid >= 0)) return false;
  const N = nodesOf(sim, sid); if (!(N.M > 0)) return false;
  const d = arrowOf(sim, b), top = Math.min(CAT.v, Math.sqrt(2 * CAT.E / N.M));
  S.cats.push({b, sid, d, top, t: 0, s: 0, M: N.M, v: 0}); B.catCool = sim.time + CAT.cool; B.catGo = sim.time;
  Naval.emit(sim, 'crane', Naval.pos(sim, b), {cat: 1}); return true;
}
function catFrame(sim, dt) {
  const L = ST(sim).cats;
  for (let i = L.length - 1; i >= 0; i--) {
    const C = L[i], B = sim.blocks[C.b], N = nodesOf(sim, C.sid); if (B.dead || !(N.M > 0) || C.s > CAT.L || C.t > 1.5) { L.splice(i, 1); continue; }
    C.t += dt; const sv = sim.structVel(B.sid), d = arrowOf(sim, C.b); C.d = d;
    let x = 0, y = 0, z = 0; for (const q of N.L) { const m = sim.nm[q]; x += sim.vx[q] * m; y += sim.vy[q] * m; z += sim.vz[q] * m; } x = x / N.M - sv[0]; y = y / N.M - sv[1]; z = z / N.M - sv[2];
    // an even push all the way along: v² = 2as. It runs straight, a touch nose up, and isn't dragged sideways
    const now = x * d[0] + y * d[1] + z * d[2], a = C.top * C.top / (2 * CAT.L), want = Math.min(C.top, Math.max(now, 0) + a * dt), dv = want - now; C.v = want; C.s += (now + want) / 2 * dt;
    const lift = Math.max(0, .06 * want - y + sim.g * dt); sim.wake(C.sid);
    for (const q of N.L) { sim.vx[q] += d[0] * dv - (x - d[0] * now) * .2; sim.vy[q] += d[1] * dv + lift; sim.vz[q] += d[2] * dv - (z - d[2] * now) * .2; }
    if (!B.ghost) { const f = Math.min(CAT.maxR, C.M * dv / dt); shove(sim, C.b, -d[0] * f, -d[1] * f, -d[2] * f, 9000, dt); }
    const p = Naval.pos(sim, C.b); for (let k = 0; k < 5; k++) { const s = Math.random() * Math.min(C.s + 1, 5); FX.add(sim, p[0] + d[0] * s + rnd(.3), p[1] + .55, p[2] + d[2] * s + rnd(.3), sv[0] + rnd(1.2), 1 + Math.random() * 2, sv[2] + rnd(1.2), 1.3 + Math.random(), .5, 2.4, STEAM, .5, -.03, 1.2); }
  }
}
Naval.catapult = launchCat;   // for the battle game: throw what's on catapult b

// ---------- docking clamp ----------
function clampOn(sim, b) {
  const B = sim.blocks[b], S = ST(sim); if (B.dead || B.ghost || S.clamps.has(b)) return false;
  const d = arrowOf(sim, b), c = Naval.pos(sim, b), f = [c[0] + d[0] * CLAMP.reach, c[1] + d[1] * CLAMP.reach, c[2] + d[2] * CLAMP.reach], D = DIRS[(B.rot | 0) % 6], a = D[0] ? 0 : D[1] ? 1 : 2, sd = D[a] > 0 ? 1 : 0;
  const face = []; for (let q = 0; q < 8; q++) if (((q >> a) & 1) === sd) face.push(B.n[q]);
  const t = blockAt(sim, near(sim, f, 4, B.sid), f[0], f[1], f[2], 1.15);
  if (t >= 0) {
    const T = sim.blocks[t], L = []; sim.wake(T.sid);
    for (const i of face) for (const j of T.n) L.push(sim.addLink(i, j, 1.6e6, CLAMP.bf, {rigid: true, z: .3}));
    S.clamps.set(b, {b, t, L, n: L.length}); return true;
  }
  if (sim.ground && sim.terrain.h(f[0], f[2]) > f[1] - .35) { S.clamps.set(b, {b, t: -1, L: [], g: face.map(i => [i, sim.px[i], sim.py[i], sim.pz[i]]), F: 0}); return true; }
  return false;
}
function clampOff(sim, b) { const S = ST(sim), C = S.clamps.get(b); if (!C) return; for (const l of C.L) sim.lf[l] |= LF_BROKEN; sim.dirtyAct = true; S.clamps.delete(b); }
function clampFrame(sim) {
  for (const [b, C] of ST(sim).clamps) {
    const B = sim.blocks[b]; let left = 0; for (const l of C.L) if (!(sim.lf[l] & LF_BROKEN)) left++;
    if (B.dead || (C.t >= 0 && (sim.blocks[C.t].dead || left < C.n * .4)) || (C.g && C.F > CLAMP.gF)) { const w = !B.dead && B.sid === sim.player; clampOff(sim, b); if (w) { Naval.toast('The docking clamp was pulled off'); Naval.emit(sim, 'crane', Naval.pos(sim, b), {snap: 1}); } }
  }
}

// ---------- grapple arm ----------
function clawFind(sim, b, onlySid) {   // the nearest block in reach, in front of the arm
  const B = sim.blocks[b], d = arrowOf(sim, b), c = Naval.pos(sim, b); let best = -1, bd = CLAW.R;
  for (const {T} of near(sim, c, CLAW.R + 1, B.sid)) { if (onlySid !== undefined && T.id !== onlySid) continue; for (const k of T.blocks) { const Q = sim.blocks[k]; if (Q.dead || Q.invisible) continue; const i = Q.n[0], j = Q.n[7], x = (sim.px[i] + sim.px[j]) / 2 - c[0], y = (sim.py[i] + sim.py[j]) / 2 - c[1], z = (sim.pz[i] + sim.pz[j]) / 2 - c[2], l = Math.hypot(x, y, z); if (l < bd && x * d[0] + y * d[1] + z * d[2] > l * .15) { bd = l; best = k; } } }
  return best;
}
function clawToggle(sim, b) {
  const S = ST(sim), C = S.claws.get(b); if (C && C.ph !== 'back') { C.ph = 'back'; Naval.emit(sim, 'crane', Naval.pos(sim, b), {}); return 'off'; }
  const t = clawFind(sim, b); S.claws.set(b, {b, t, ph: 'out', e: C ? C.e : 0}); Naval.emit(sim, 'crane', Naval.pos(sim, b), {}); return t >= 0 ? 'on' : 'miss';
}
function clawFrame(sim, dt) {
  const S = ST(sim);
  for (const [b, C] of S.claws) {
    const B = sim.blocks[b]; if (B.dead || (B.ghost && !(C.seen > sim.time - .5))) { S.claws.delete(b); continue; }
    const T = C.t >= 0 ? sim.blocks[C.t] : null, lost = !T || T.dead || T.sid === B.sid;
    if (C.ph === 'back') { C.e -= dt * 2.2; C.pull = false; if (C.e <= 0) S.claws.delete(b); continue; }
    if (lost && C.t >= 0) { C.ph = 'back'; continue; }
    if (C.ph === 'out') { C.e = Math.min(1, C.e + dt * 2.4); if (C.e >= 1) { if (lost) C.ph = 'back'; else { C.ph = 'hold'; const c = Naval.pos(sim, C.t); sim.spark(c[0], c[1], c[2], 6); } } continue; }
    const c = Naval.pos(sim, b), q = Naval.pos(sim, C.t), l = Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]);
    if (l > CLAW.R + 1.6) { C.ph = 'back'; if (B.sid === sim.player) Naval.toast('The grapple arm lost its grip'); continue; }
    C.pull = true; sim.wake(T.sid); if (!B.ghost) sim.wake(B.sid);
    // it crushes vessels; wreckage and cargo it only holds
    const V = sim.structs[T.sid]; if (!T.ghost && (V.player || V.foe) && !(V.player && sim.shieldT > 0) && (C.cr = (C.cr || 0) + dt) > .25) { sim.hurt(C.t, CLAW.crush * C.cr, srcOf(sim, B.sid, 'grapple')); if (Math.random() < .4) sim.spark(q[0], q[1], q[2], 2); C.cr = 0; }
  }
}
// every substep: this frame's pushes, clamps on the ground and closed claws. Only short lists here
Naval.on('forces', (sim, h) => {
  const S = sim.nav && sim.nav.special; if (!S) return; const fx = sim.fx, fy = sim.fy, fz = sim.fz, px = sim.px, py = sim.py, pz = sim.pz, vx = sim.vx, vy = sim.vy, vz = sim.vz;
  for (let k = 0; k < S.F.length; k++) { const f = S.F[k], n = f.n; for (let q = 0; q < 8; q++) { const i = n[q]; fx[i] += f.x; fy[i] += f.y; fz[i] += f.z; } }
  if (S.clamps.size) for (const C of S.clamps.values()) if (C.g) {
    let T = 0; for (let q = 0; q < 4; q++) { const g = C.g[q], i = g[0], k = Math.min(4e5, .1 * sim.nm[i] / (h * h)), c = .3 * sim.nm[i] / h, x = k * (g[1] - px[i]) - c * vx[i], y = k * (g[2] - py[i]) - c * vy[i], z = k * (g[3] - pz[i]) - c * vz[i]; fx[i] += x; fy[i] += y; fz[i] += z; const dx = g[1] - px[i], dy = g[2] - py[i], dz = g[3] - pz[i]; T += k * Math.sqrt(dx * dx + dy * dy + dz * dz); } C.F += (T - C.F) * .02;
  }
  if (S.claws.size) for (const C of S.claws.values()) if (C.pull) {
    const A = sim.blocks[C.b].n, B = sim.blocks[C.t].n; let x = 0, y = 0, z = 0, u = 0, v = 0, w = 0; for (let q = 0; q < 8; q++) { const i = A[q], j = B[q]; x += px[j] - px[i]; y += py[j] - py[i]; z += pz[j] - pz[i]; u += vx[j] - vx[i]; v += vy[j] - vy[i]; w += vz[j] - vz[i]; }
    x /= 8; y /= 8; z /= 8; const l = Math.sqrt(x * x + y * y + z * z) || 1, s = (u * x + v * y + w * z) / (8 * l), F = clamp(9000 * (l - CLAW.hold) + 2500 * s, -CLAW.F, CLAW.F) / 8 / l; C.T = F * 8 * l;
    for (let q = 0; q < 8; q++) { const i = A[q], j = B[q]; fx[i] += x * F; fy[i] += y * F; fz[i] += z * F; fx[j] -= x * F; fy[j] -= y * F; fz[j] -= z * F; }
  }
});

// ---------- each frame ----------
Naval.on('frame', (sim, dt) => {
  const S = ST(sim); S.F.length = 0; if (dt <= 0) return;
  jetFrame(sim, dt); firesFrame(sim, dt);
  if (live(sim, 'harpoon').length) harpoonFrame(sim, dt);
  if (live(sim, 'seagun').length || S.slugs.length) lanceFrame(sim, dt);
  for (const b of live(sim, 'kraken')) { const B = sim.blocks[b]; if (B.kcd > 0) B.kcd -= dt; }
  if (S.krakens.length) krakenFrame(sim, dt);
  if (S.cats.length) catFrame(sim, dt); if (S.clamps.size) clampFrame(sim); if (S.claws.size) clawFrame(sim, dt);
});

// ---------- buttons ----------
const has = (sim, t) => live(sim, t).some(b => mine(sim, sim.blocks[b])), each = (sim, t, f) => { for (const b of live(sim, t)) if (mine(sim, sim.blocks[b])) f(b); };
Naval.action({id: 'kraken', label: 'Kraken', key: 'Delete', cap: 'Del', when: sim => has(sim, 'kraken'), on: sim => { const b = readyKraken(sim); return b !== undefined && !(sim.blocks[b].kcd > 0); },
  badge: sim => { const b = readyKraken(sim), t = b === undefined ? 0 : sim.blocks[b].kcd || 0; return t > 0 ? Math.ceil(t) + ' s' : 'ready'; },
  press(sim) { const b = readyKraken(sim); if (b === undefined || !sim.armed || sim.empT > 0) return; const why = callKraken(sim, b, -1); Naval.toast(why || 'Something large answers'); }});
Naval.action({id: 'cat', label: sim => { const c = sim._myCat; return c && c.sid >= 0 ? 'Launch' : 'Catapult'; }, key: 'F10', cap: 'F10', on: sim => !!(sim._myCat && sim._myCat.sid >= 0),
  when: sim => { if (!live(sim, 'davit').length) return false; sim._myCat = myCat(sim); return !!sim._myCat; },
  press(sim) { const c = myCat(sim); if (!c || sim.empT > 0) return; if (c.sid < 0) { Naval.toast('Nothing is standing on the catapult'); return; } if (!launchCat(sim, c.b, c.sid)) Naval.toast('The catapult is resetting'); }});
Naval.action({id: 'clamp', label: sim => { const S = ST(sim); for (const b of S.clamps.keys()) if (mine(sim, sim.blocks[b])) return 'Undock'; return 'Clamp'; }, key: 'F9', cap: 'F9', when: sim => has(sim, 'dockclamp'), on: sim => ST(sim).clamps.size > 0,
  press(sim) {
    const S = ST(sim); if (S.clamps.size) { for (const b of [...S.clamps.keys()]) clampOff(sim, b); Naval.toast('Clamps open'); Naval.emit(sim, 'crane', sim.com, {}); return; }
    let n = 0; each(sim, 'dockclamp', b => { if (clampOn(sim, b)) n++; }); if (n) Naval.emit(sim, 'crane', sim.com, {}); Naval.toast(n ? 'Clamped on' : 'Nothing is touching the clamp\'s arrow face');
  }});
const clawPress = sim => { let r = ''; each(sim, 'claw', b => { const q = clawToggle(sim, b); if (q === 'on' || !r) r = q; }); if (r === 'miss') Naval.toast('Nothing within the arm\'s 5 m reach'); };
const clawOut = sim => { for (const [b, C] of ST(sim).claws) if (C.ph !== 'back' && mine(sim, sim.blocks[b])) return true; return false; };
// the arm shares F9 with the clamp; with both fitted it gets its own button (and F3)
Naval.action({id: 'claw', label: sim => clawOut(sim) ? 'Arm: let go' : 'Grapple arm', key: 'F9', cap: 'F9', when: sim => has(sim, 'claw') && !has(sim, 'dockclamp'), on: clawOut, press: clawPress});
Naval.action({id: 'claw2', label: sim => clawOut(sim) ? 'Arm: let go' : 'Grapple arm', key: 'F3', cap: 'F3', when: sim => has(sim, 'claw') && has(sim, 'dockclamp'), on: clawOut, press: clawPress});
const GUNS = ['harpoon', 'watercannon', 'greekfire', 'seagun'];
Naval.on('lockWeapon', sim => GUNS.some(t => has(sim, t)) || has(sim, 'kraken') || undefined);
// the engine only shows its Fire button for its own guns: show it for ours too, with the lance's charge on its meter
Naval.on('hud', sim => {
  if (!GUNS.some(t => has(sim, t)) || !sim.structs[sim.player]) return; const A = document.getElementById('acts'), f = A && A.querySelector('[data-a="fire"]'); if (!f) return;
  if (Naval.app.mode !== 'run') return; f.hidden = false; A.hidden = false; let m = 0; each(sim, 'seagun', b => { m = Math.max(m, sim.blocks[b].charge || 0); }); if (m > 0) f.querySelector('u').style.setProperty('--m', m.toFixed(3));
});

// ---------- other players ----------
Naval.on('level', (sim, B, b) => {
  const S = ST(sim);
  switch (B.t) {
    case 'harpoon': return ropeOf(sim, b) ? 31 : 0;
    case 'watercannon': case 'greekfire': { const J = S.jets.get(b); return J && J.on ? 31 : 0; }
    case 'seagun': return Math.round((B.charge || 0) * 31);
    case 'davit': return S.cats.some(C => C.b === b) ? 31 : 0;
    case 'dockclamp': return S.clamps.has(b) ? 31 : 0;
    case 'claw': { const C = S.claws.get(b); return !C ? 0 : C.ph === 'hold' ? 31 : Math.round(clamp(C.e, 0, 1) * 30); }
  }
});
Naval.on('ghostLevel', (sim, B, b, lv) => {
  if (B.t === 'watercannon' || B.t === 'greekfire') { if (lv > 0) jetOn(sim, b, B.t === 'greekfire' ? 'fire' : 'water', .12); }
  else if (B.t === 'seagun') B.charge = lv / 31;
  else if (B.t === 'davit') { if (lv > 0) B.catGo = sim.time - .1; }
  else if (B.t === 'claw') {   // their claw has closed on something: if it's me, my game does the pulling and crushing
    const S = ST(sim); let C = S.claws.get(b); if (!lv) { if (C && C.ph !== 'back') C.ph = 'back'; if (C) C.seen = sim.time; return; }
    if (!C) S.claws.set(b, C = {b, t: -1, ph: 'out', e: 0}); C.seen = sim.time;
    if (lv === 31) { if (C.ph !== 'hold') { C.t = clawFind(sim, b, sim.player); if (C.t < 0) C.t = clawFind(sim, b); C.ph = 'hold'; C.e = 1; } } else if (C.ph === 'hold') { C.ph = 'back'; C.pull = false; }
  }
});
Naval.on('net', (sim, kind, p, d, from) => {
  if (!vec(p, 20000)) return;
  if (kind === 'lance') { if (vec(d.v, 1.1) && Math.hypot(...d.v) > .5) { const S = ST(sim), k = 'l' + from.by; if (S.kby[k] > sim.time - .15) return; S.kby[k] = sim.time; spawnSlug(sim, p, v3n(d.v), num(d.c, 1) ? clamp(d.c, .3, 1) : .5, from.sid, {by: from.by, k: 'coil lance', sid: from.sid}); } }
  else if (kind === 'kraken') {
    const S = ST(sim), tg = typeof d.tg === 'string' ? d.tg.slice(0, 80) : ''; if (!tg || S.kby[from.by] > sim.time - KR.cd * .6) return;
    const me = Net.myPeer(), T = tg === me ? sim.structs[sim.player] : sim.structs.find(q => q && q.ghost && q.peer === tg && q.blocks.some(b => !sim.blocks[b].dead));
    if (!T || krakenBar(sim, T)) return; const o = Naval.body(sim, T.id); if (Math.hypot(o.c[0] - p[0], o.c[2] - p[2]) > 60) return;   // it has to be where they say
    if (spawnKraken(sim, T.id, from.by, from.sid)) { S.kby[from.by] = sim.time; if (T.player) Naval.toast('Something has hold of your ship! Shoot the tentacles'); }
  }
});

// ---------- drawing ----------
let GV = null;
function gfx(view) {
  if (GV && GV.view === view) return GV;
  const G = GV = {view}, sc = view.scene, V3 = THREE.Vector3;
  // spears: a shaft, a head and two barbs in one mesh
  { const pos = [], nor = [], add = g => { const q = g.index ? g.toNonIndexed() : g; pos.push(...q.attributes.position.array); nor.push(...q.attributes.normal.array); };
    const c = new THREE.CylinderGeometry(.035, .035, 1.5, 7); c.translate(0, -.5, 0); add(c); const h = new THREE.ConeGeometry(.1, .4, 8); h.translate(0, .4, 0); add(h);
    for (const s of [-1, 1]) { const b = new THREE.BoxGeometry(.03, .3, .05); b.rotateZ(s * .6); b.translate(s * .11, .12, 0); add(b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    G.spear = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({color: 0xaab4bf, roughness: .35, metalness: .75}), 12); G.spear.count = 0; G.spear.frustumCulled = false; G.spear.castShadow = true; sc.add(G.spear); }
  // fire on the water: one instanced draw. t < 0 marks the flat glowing slick under the flames
  { const N = PATCH.max * 8, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    G.fp = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage); G.fq = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage); g.setAttribute('ip', G.fp); g.setAttribute('iq', G.fq);
    G.fu = {T: {value: 0}};
    const m = new THREE.ShaderMaterial({uniforms: G.fu, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 ip; attribute vec3 iq; varying vec2 vU; varying vec3 vQ;
void main(){ vU = position.xy + vec2(.5, 0.); vQ = iq; vec3 p = ip.xyz; if (iq.z < 0.) p += vec3(position.x, 0., position.y - .5) * ip.w;
else { vec3 r = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0])); p += r * position.x * ip.w + vec3(0., position.y * ip.w * 1.7, 0.); } gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `uniform float T; varying vec2 vU; varying vec3 vQ;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1., 0.)), f.x), mix(h(i + vec2(0., 1.)), h(i + vec2(1., 1.)), f.x), f.y); }
void main(){ if (vQ.z < 0.) { float d = length(vU - vec2(.5)) * 2.; float w = n(vU * 5. + vQ.x + T * .6); float a = smoothstep(1., .35, d + w * .35) * vQ.y; gl_FragColor = vec4(vec3(1., .36, .06) * a * (.35 + .5 * w), a * .55); return; }
float y = vU.y, s = vQ.x; float k = n(vec2(vU.x * 3. + s, y * 2.6 - T * 2.6 + s)) * .65 + n(vec2(vU.x * 7. - s, y * 6. - T * 4.4)) * .35;
float x = abs(vU.x - .5 + (k - .5) * .45 * y) * 2.; float e = smoothstep(1., 0., x + y * .72 + (k - .42) * .95); e *= smoothstep(0., .07, y); float a = clamp(e * 2.4, 0., 1.) * vQ.y;
vec3 c = mix(vec3(.85, .13, .02), vec3(1., .55, .1), smoothstep(.12, .45, e)); c = mix(c, vec3(1., .93, .6), smoothstep(.42, .8, e)); gl_FragColor = vec4(c * a, a * .72); }`});
    G.fire = new THREE.Mesh(g, m); G.fire.frustumCulled = false; G.fire.visible = false; G.fire.renderOrder = 3; g.instanceCount = 0; sc.add(G.fire); }
  G.v = [new V3(), new V3(), new V3()]; G.q = new THREE.Quaternion(); G.m = new THREE.Matrix4(); G.one = new V3(1, 1, 1); G.up = new V3(0, 1, 0);
  return G;
}
// ----- the kraken's skin: every arm in one mesh, suckers in another -----
function skinTex() {
  const cv = (f, s) => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); let q = s; const R = () => (q = (q * 16807) % 2147483647) / 2147483647; f(g, R); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
  const dots = (g, R, n, r0, r1, col) => { for (let i = 0; i < n; i++) { const x = R() * 256, y = R() * 256, r = r0 + R() * (r1 - r0); g.fillStyle = col(R); for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { g.beginPath(); g.ellipse(x + ox, y + oy, r, r * (.6 + R() * .1), 0, 0, PI2); g.fill(); } } };
  return {
    map: cv((g, R) => { g.fillStyle = '#c3b7cc'; g.fillRect(0, 0, 256, 256); dots(g, R, 150, 4, 24, R => `rgba(${R() < .5 ? '60,30,85' : '235,215,235'},.17)`); dots(g, R, 420, 1, 4, R => `rgba(${R() < .7 ? '35,18,58' : '255,235,225'},.35)`); }, 77),
    bump: cv((g, R) => { g.fillStyle = '#777'; g.fillRect(0, 0, 256, 256); dots(g, R, 260, 3, 12, () => 'rgba(190,190,190,.22)'); dots(g, R, 700, 1, 3, () => 'rgba(20,20,20,.35)'); g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 3; for (let y = 8; y < 256; y += 20) { g.beginPath(); for (let x = 0; x <= 256; x += 8) g.lineTo(x, y + Math.sin(x / 256 * PI2 * 2 + y) * 3); g.stroke(); } }, 91),
    // two rows of small lights down the back, brighter in the dark
    glow: cv((g, R) => { g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); for (const x of [100, 156]) for (let y = 16; y < 256; y += 32) { const e = g.createRadialGradient(x, y, 0, x, y, 9 + R() * 3); e.addColorStop(0, '#7dffe9'); e.addColorStop(.35, '#1fae9e'); e.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = e; g.fillRect(x - 14, y - 14, 28, 28); } }, 13),
  };
}
const KN = 18;   // most arms drawn at once (three krakens)
function krakenGfx(G) {
  if (G.k) return G.k; const k = G.k = {}, R1 = KS + 1, nv = KN * (KP + 1) * R1, T = skinTex(), g = new THREE.BufferGeometry(), idx = [], uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3);
  k.p = new Float32Array(nv * 3); k.n = new Float32Array(nv * 3);
  const back = new THREE.Color(0x4a2470), side = new THREE.Color(0x7c3f7f), belly = new THREE.Color(0xe2b9b0), c = new THREE.Color();
  for (let a = 0; a < KN; a++) for (let i = 0; i <= KP; i++) for (let j = 0; j <= KS; j++) {
    const v = (a * (KP + 1) + i) * R1 + j, th = j / KS * PI2, f = Math.cos(th);   // f = 1 on the sucker side
    uv[v * 2] = j / KS; uv[v * 2 + 1] = i / KP * 9; c.copy(back).lerp(side, clamp(f + 1, 0, 1)).lerp(belly, sm((f - .35) / .4)); const d = .82 + .3 * Math.sin(i * 1.7 + a) * Math.sin(j * 2.1 + i * .6); col[v * 3] = c.r * d; col[v * 3 + 1] = c.g * d; col[v * 3 + 2] = c.b * d;
    if (i < KP && j < KS) idx.push(v, v + R1, v + 1, v + 1, v + R1, v + R1 + 1);
  }
  const at = (n, a, s) => { const A = new THREE.BufferAttribute(a, s); if (n !== 'uv' && n !== 'color') A.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, A); };
  at('position', k.p, 3); at('normal', k.n, 3); at('uv', uv, 2); at('color', col, 3); g.setIndex(idx);
  k.mat = new THREE.MeshStandardMaterial({map: T.map, bumpMap: T.bump, bumpScale: .05, vertexColors: true, roughness: .3, metalness: .08, emissive: 0xffffff, emissiveMap: T.glow, emissiveIntensity: .9, envMapIntensity: .6});
  k.mesh = new THREE.Mesh(g, k.mat); k.mesh.frustumCulled = false; k.mesh.castShadow = k.mesh.receiveShadow = true; G.view.scene.add(k.mesh); k.idx = KP * KS * 6;
  const cup = new THREE.LatheGeometry([[0, .02], [.42, .04], [.62, .3], [.86, .42], [1.05, .3], [1.02, 0], [.8, -.25]].map(p => new THREE.Vector2(p[0], p[1])), 9);
  k.cups = new THREE.InstancedMesh(cup, new THREE.MeshStandardMaterial({color: 0xf0cfc0, roughness: .35, metalness: 0, side: THREE.DoubleSide}), KN * 56); k.cups.frustumCulled = false; k.cups.receiveShadow = true; G.view.scene.add(k.cups);
  // the body, waiting below: a long ridged mantle, a skirt of webbing and four amber eyes
  const m = new THREE.SphereGeometry(1, 30, 22), P = m.attributes.position, mc = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = Math.atan2(z, x), h = Math.hypot(x, z), rd = 1 + .07 * Math.cos(a * 6) * h + (y > 0 ? .32 * Math.pow(y, 1.5) * h : .1 * Math.sin(y * 9)); P.setXYZ(i, x * 2.5 * rd, y < 0 ? y * 5.4 : y * 1.5, z * 2.5 * rd); c.copy(back).lerp(side, clamp(.5 + .5 * Math.sin(a * 6 + y * 5), 0, 1) * .7).lerp(belly, y > .75 ? .5 : 0); mc[i * 3] = c.r; mc[i * 3 + 1] = c.g; mc[i * 3 + 2] = c.b; }
  m.computeVertexNormals(); m.setAttribute('color', new THREE.BufferAttribute(mc, 3)); k.bodies = [];
  const eyeM = new THREE.MeshBasicMaterial({color: 0xffb52e, toneMapped: false}), pupM = new THREE.MeshBasicMaterial({color: 0x0a0508}), lidM = new THREE.MeshStandardMaterial({color: 0x3a1a58, roughness: .4}), sp = new THREE.SphereGeometry(1, 16, 12);
  for (let q = 0; q < 3; q++) { const b = new THREE.Group(), body = new THREE.Mesh(m, k.mat2 || (k.mat2 = new THREE.MeshStandardMaterial({vertexColors: true, bumpMap: T.bump, bumpScale: .08, roughness: .35, metalness: .05}))); body.castShadow = false; b.add(body);
    for (let e = 0; e < 4; e++) { const a = e * Math.PI / 2 + .5, s = e % 2 ? .42 : .62, H = new THREE.Group(); H.position.set(Math.cos(a) * 2.35, .55, Math.sin(a) * 2.35); H.rotation.y = -a; H.scale.setScalar(s); const E = new THREE.Mesh(sp, eyeM), Q = new THREE.Mesh(sp, pupM), Ld = new THREE.Mesh(sp, lidM); Q.position.set(.62, .16, 0); Q.scale.set(.46, .26, .78); Ld.scale.set(1.12, 1.05, 1.12); Ld.position.set(-.3, -.12, 0); H.add(E, Q, Ld); b.add(H); }
    b.visible = false; G.view.scene.add(b); k.bodies.push(b); }
  return k;
}
const _c = [0, 0, 0];
function drawKrakens(G, sim) {
  const Ks = ST(sim).krakens; if (!Ks.length) { if (G.k) { G.k.mesh.visible = G.k.cups.visible = false; for (const b of G.k.bodies) b.visible = false; } return; }
  const k = krakenGfx(G), P = k.p, N = k.n, R1 = KS + 1, m = G.m; let a = 0, nc = 0; k.mesh.visible = k.cups.visible = true;
  const night = G.view.tod === 'night'; k.mat.emissiveIntensity = night ? 1.6 : .75;
  Ks.forEach((K, kn) => {
    const F = K.F; if (!F) return;
    const fade = K.phase === 'go' ? 1 - sm(K.pt / KR.leave) : sm(K.t / 1.6), sea = sim.seaAt(F.c[0], F.c[2]), gy = sim.terrain.h(F.c[0], F.c[2]), b = k.bodies[kn];
    b.visible = sea - gy > 13; if (b.visible) { const y = Math.max(gy + 3, Math.min(sea, F.c[1]) - 12) - (1 - fade) * 14, pu = 1 + .04 * Math.sin(K.t * 2.2); b.position.set(F.c[0], y, F.c[2]); b.rotation.set(.06 * Math.sin(K.t * .9), K.seed + K.t * .16, .06 * Math.cos(K.t * .7)); b.scale.set(K.size * pu * 1.25, K.size * 1.25 / pu, K.size * pu * 1.25); }
    for (const A of K.arms) {
      if (!A.X || a >= KN) continue; const X = A.X, hurt = clamp(1 - (K.t - A.hitT) * 3, 0, 1);
      let nx = 0, ny = 0, nz = 0; const cx = F.c[0] + F.u[0] * A.s, cy = F.c[1] + F.u[1] * A.s, cz = F.c[2] + F.u[2] * A.s;
      for (let i = 0; i <= KP; i++) {
        const o = i * 3, i0 = Math.max(0, i - 1) * 3, i1 = Math.min(KP, i + 1) * 3, q = i / KP;
        let tx = X[i1] - X[i0], ty = X[i1 + 1] - X[i0 + 1], tz = X[i1 + 2] - X[i0 + 2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        // the sucker side faces the ship's middle, turning smoothly along the arm so the skin never twists
        let ix = cx - X[o], iy = cy - X[o + 1], iz = cz - X[o + 2]; const d = ix * tx + iy * ty + iz * tz; ix -= d * tx; iy -= d * ty; iz -= d * tz; const il = Math.hypot(ix, iy, iz) || 1, w = i ? Math.min(.4, il * .22) : 1;
        nx += (ix / il - nx) * w; ny += (iy / il - ny) * w; nz += (iz / il - nz) * w; const e = nx * tx + ny * ty + nz * tz; nx -= e * tx; ny -= e * ty; nz -= e * tz; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
        // thick at the root, a long taper, with a swelling that travels up it as it squeezes
        const r = K.size * (.95 * Math.pow(1 - q, .8) + .05) * (1 + .07 * Math.sin(q * 26 - K.t * 5 + A.seed) * (.4 + A.g) + .16 * hurt * Math.sin(q * 40 + K.t * 30)) * (i === KP ? .15 : 1);
        for (let j = 0; j <= KS; j++) {
          const th = j / KS * PI2, c = Math.cos(th), s = Math.sin(th), f = c > .5 ? 1 - .22 * (c - .5) * 2 : 1, v = ((a * (KP + 1) + i) * R1 + j) * 3, vx = nx * c + bx * s, vy = ny * c + by * s, vz = nz * c + bz * s;
          P[v] = X[o] + vx * r * f; P[v + 1] = X[o + 1] + vy * r * f; P[v + 2] = X[o + 2] + vz * r * f; N[v] = vx; N[v + 1] = vy; N[v + 2] = vz;
        }
        if (i > 5 && i < KP - 1) for (const s of i % 2 ? [-1, 1] : [-1, 1]) {   // two rows of suckers
          if (nc >= k.cups.instanceMatrix.count) break; const an = s * .4, c = Math.cos(an), sn = Math.sin(an), vx = nx * c + bx * sn, vy = ny * c + by * sn, vz = nz * c + bz * sn, z = r * .3 * (1 + .12 * Math.sin(K.t * 4 + i)), rr = r * .84;
          const e2 = k.cups.instanceMatrix.array, O = nc * 16, qx = ty * vz - tz * vy, qy = tz * vx - tx * vz, qz = tx * vy - ty * vx;
          e2[O] = tx * z; e2[O + 1] = ty * z; e2[O + 2] = tz * z; e2[O + 3] = 0; e2[O + 4] = vx * z; e2[O + 5] = vy * z; e2[O + 6] = vz * z; e2[O + 7] = 0; e2[O + 8] = -qx * z; e2[O + 9] = -qy * z; e2[O + 10] = -qz * z; e2[O + 11] = 0;
          e2[O + 12] = X[o] + vx * rr + tx * r * .2 * s; e2[O + 13] = X[o + 1] + vy * rr + ty * r * .2 * s; e2[O + 14] = X[o + 2] + vz * rr + tz * r * .2 * s; e2[O + 15] = 1; nc++;
        }
      }
      a++;
    }
  });
  void m; void _c; k.mesh.geometry.setDrawRange(0, a * k.idx); k.mesh.geometry.attributes.position.needsUpdate = k.mesh.geometry.attributes.normal.needsUpdate = true; k.cups.count = nc; k.cups.instanceMatrix.needsUpdate = true;
}
Naval.on('view', (view, sim) => {
  const S = sim.nav && sim.nav.special, G = gfx(view); if (!S) { G.spear.count = 0; G.fire.visible = false; if (G.k) drawKrakens(G, {nav: {}, get structs() { return []; }}); FX.draw(view, sim); return; }
  FX.draw(view, sim); drawKrakens(G, sim);
  // spears: in flight and stuck in things
  let n = 0; const [A, D] = G.v; for (const R of sim.ropes) {
    const W = sim.blocks[R.w]; if (!W || W.t !== 'harpoon' || n >= 12) continue; const e = sim.ropeEnd(R); if (!e) continue; A.set(e[0], e[1], e[2]);
    if (R.stuck && R.ld && R.lb >= 0 && !sim.blocks[R.lb].dead) { const d = sim.localDir(R.lb, R.ld[0], R.ld[1], R.ld[2], [0, 0, 0]); D.set(d[0], d[1], d[2]); } else if (R.d) D.set(R.d[0], R.d[1], R.d[2]); else { const c = Naval.pos(sim, R.w); D.set(e[0] - c[0], e[1] - c[1], e[2] - c[2]); }
    if (D.lengthSq() < 1e-6) D.set(1, 0, 0); G.q.setFromUnitVectors(G.up, D.normalize()); G.m.compose(A, G.q, G.one); G.spear.setMatrixAt(n++, G.m);
  }
  G.spear.count = n; if (n) G.spear.instanceMatrix.needsUpdate = true;
  // flames
  let f = 0; const P = G.fp.array, Q = G.fq.array; let lx = 0, ly = 0, lz = 0, lw = 0; const cam = view.camera.position;
  for (const F of S.fires) {
    const k = Math.min(1, F.t / 2.5), h = (x, z) => F.land ? sim.terrain.h(x, z) : sim.seaAt(x, z), y = h(F.x, F.z);
    P.set([F.x, y + .1, F.z, F.r * 2.6], f * 4); Q.set([F.seed, k, -1], f * 3); f++;
    for (let i = 0; i < 7; i++) { const a = F.seed + i * 2.4, r = F.r * .85 * Math.sqrt((i + .3) / 7), x = F.x + Math.cos(a) * r, z = F.z + Math.sin(a) * r, s = (.8 + .45 * ((i * 37 % 10) / 10)) * (.45 + .55 * k) * (.75 + F.r * .3); P.set([x, h(x, z) - .08, z, s], f * 4); Q.set([F.seed * 3 + i * 5.1, .35 + .65 * k, 1], f * 3); f++; }
    const w = k * F.r / (30 + (F.x - cam.x) ** 2 + (F.z - cam.z) ** 2); lx += F.x * w; ly += y * w; lz += F.z * w; lw += w;
  }
  for (const J of S.jets.values()) if (J.on && J.kind === 'fire' && J.pk.length > 8) { const p = J.pk[8], w = .06; lx += p.x * w; ly += p.y * w; lz += p.z * w; lw += w; }
  G.fire.visible = f > 0; G.fire.geometry.instanceCount = f; G.fu.T.value = sim.time % 1000; if (f) G.fp.needsUpdate = G.fq.needsUpdate = true;
  // one light for all of it. It joins the scene with the first Greek fire part (a new light rebuilds every shader) and then only dims
  if (!G.light && live(sim, 'greekfire').length) { G.light = new THREE.PointLight(0xff8a3a, 0, 34, 1.6); view.scene.add(G.light); }
  if (G.light) { const on = lw > 0 ? Math.min(1, S.fires.length / 5 + .35) * (1 + .18 * Math.sin(sim.time * 17) + .1 * Math.sin(sim.time * 31)) * (view.tod === 'night' ? 3.2 : 1.7) : 0; G.light.intensity += (on - G.light.intensity) * .2; if (lw > 0) G.light.position.set(lx / lw, ly / lw + 2.2, lz / lw); }
});

// ---------- the parts' models ----------
const MD = Naval.models;
MD.harpoon = (o, B, {M, G, mk, cylX, body, turret, PI}) => {
  turret(o, B, (yaw, pitch) => {
    mk(yaw, G.cyl, body(B, M.slate), [0, -.1, 0], [.3, .22, .3]); for (const z of [-.26, .26]) mk(yaw, G.box, body(B, M.slate), [0, .14, z], [.34, .44, .08]);
    cylX(pitch, M.gun, -.35, .75, .13, .16); cylX(pitch, M.steel, .68, .8, .17, .16); cylX(pitch, M.dark, -.5, -.35, .16, .16); mk(pitch, G.box, M.dark, [-.62, .16, 0], [.24, .06, .3]);
    // the cable drum under the barrel
    const dr = o.drum = mk(pitch, G.cyl, M.copper, [.05, -.16, 0], [.19, .3, .19], [PI / 2, 0, 0]); void dr; for (const z of [-.18, .18]) mk(pitch, G.cyl, M.dark, [.05, -.16, z], [.24, .03, .24], [PI / 2, 0, 0]);
    const s = o.spear = new THREE.Group(); pitch.add(s); cylX(s, M.steel, .2, 1.25, .035, .16); mk(s, G.cone, M.chrome, [1.42, .16, 0], [.09, .36, .09], [0, 0, -PI / 2]); for (const z of [-1, 1]) mk(s, G.box, M.chrome, [1.2, .16, z * .09], [.26, .03, .05], [0, z * .5, 0]);
  });
  o.anim = (o, B, sim, dt) => { const R = sim.ropes.find(R => R.w === o.b); o.spear.visible = B.ghost ? !(B.nlv > 0) : !R && !(B.cool > .6); o.drum.rotation.y += dt * (R ? R.mode === 'fly' ? 40 : (R.reel || 0) * 9 : 0); };
};
MD.watercannon = (o, B, {M, G, mk, cylX, body, turret, PI}) => {
  turret(o, B, (yaw, pitch) => {
    mk(yaw, G.cyl, body(B, M.red), [0, -.12, 0], [.24, .3, .24]); mk(yaw, G.sph, body(B, M.red), [0, .1, 0], [.24, .24, .24]); for (const z of [-.24, .24]) mk(yaw, G.cyl, M.steel, [0, .1, z], [.12, .06, .12], [PI / 2, 0, 0]);
    cylX(pitch, body(B, M.red), 0, .55, .13, .1); cylX(pitch, M.steel, .5, .85, .1, .1); cylX(pitch, M.chrome, .8, .95, .125, .1); cylX(pitch, M.dark, .94, .96, .085, .1);
    mk(pitch, G.tor, M.dark, [-.24, .1, 0], [.17, .17, .3], [0, PI / 2, 0]); mk(pitch, G.box, M.dark, [-.2, .1, 0], [.05, .04, .34]);
  });
};
MD.greekfire = (o, B, {M, G, mk, cylX, body, turret, PI}) => {
  turret(o, B, (yaw, pitch) => {
    // a bronze siphon: the oil jar behind, a brazier under the mouth and a flared beast's-mouth nozzle
    mk(yaw, G.sph, body(B, M.copper), [-.18, .06, 0], [.3, .34, .3]); mk(yaw, G.cyl, M.copper, [-.18, .42, 0], [.1, .12, .1]); for (const y of [-.06, .16]) mk(yaw, G.tor, M.dark, [-.18, y, 0], [.3, .3, .3], [PI / 2, 0, 0]);
    cylX(pitch, M.copper, 0, .78, .1, .12); cylX(pitch, M.amber, .3, .36, .13, .12); mk(pitch, G.cone, M.copper, [.84, .12, 0], [.2, .3, .2], [0, 0, PI / 2]); mk(pitch, G.tor, M.amber, [.97, .12, 0], [.18, .18, .25], [0, PI / 2, 0]);
    mk(pitch, G.cyl, M.dark, [.72, -.14, 0], [.12, .1, .12]); mk(pitch, G.box, M.dark, [-.52, .12, 0], [.3, .05, .05]); mk(pitch, G.box, M.dark, [-.66, .12, 0], [.05, .05, .36]);
    o.pil = mk(pitch, G.sph, M.aFlame, [.86, -.03, 0], [.08, .08, .08]);
  });
  o.anim = o => { o.pil.scale.set(.06 + Math.random() * .03, .09 + Math.random() * .06, .06 + Math.random() * .03); };
};
MD.seagun = (o, B, {M, G, mk, cylX, body, turret, PI}) => {
  turret(o, B, (yaw, pitch) => {
    mk(yaw, G.box, body(B, M.slate), [-.12, .05, 0], [.62, .36, .6]); mk(yaw, G.box, body(B, M.ti), [-.3, .3, 0], [.36, .16, .42]); for (const z of [-.33, .33]) mk(yaw, G.cyl, M.gun, [-.1, .06, z], [.14, .08, .14], [PI / 2, 0, 0]);
    // three rods round an open bore, held by coils that light up one after another
    for (let k = 0; k < 3; k++) { const a = k / 3 * PI * 2 + PI / 2; cylX(pitch, M.ti, .1, 1.45, .035, .12 + Math.sin(a) * .13, Math.cos(a) * .13); }
    o.rings = [.25, .5, .75, 1, 1.25].map((x, i) => mk(pitch, G.tor, M.gDim, [x, .12, 0], [.2 - i * .012, .2 - i * .012, .55], [0, PI / 2, 0])); o.on = M.gBlue; o.off = M.gDim;
    o.glow = mk(pitch, G.sph, M.aIon, [1.42, .12, 0], [.1, .1, .1]);
  });
  o.anim = (o, B) => { const c = B.charge || 0; o.rings.forEach((r, i) => { r.material = c > (i + .5) / 5 ? o.on : o.off; }); o.glow.visible = c > .1; o.glow.scale.setScalar(.05 + c * .16 * (.85 + Math.random() * .3)); };
};
MD.kraken = (o, B, {M, G, mk, plate, body, PI}) => {
  // a deep horn: a coiled shell on a plinth, with something glowing in its mouth
  const g = o.g; plate(g, M.dark, -.42, .16); mk(g, G.cyl, body(B, M.slate), [0, -.24, 0], [.36, .22, .36]);
  const skin = M.kskin || (M.kskin = new THREE.MeshStandardMaterial({color: 0x7a46c8, roughness: .35, metalness: .15})), s = o.sh = new THREE.Group(); s.position.y = .06; g.add(s);
  for (let i = 0; i < 15; i++) { const q = i / 14, a = q * PI * 3.1, r = .07 + q * .22, z = .05 + q * .15; mk(s, G.sph, body(B, skin), [Math.cos(a) * r, .1 + Math.sin(a) * r, (1 - q) * .22 - .08], [z, z, z * .95]); }
  for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4; mk(g, G.cone, M.copper, [Math.cos(a) * .36, .02, Math.sin(a) * .36], [.06, .5, .06], [Math.sin(a) * -.35, 0, Math.cos(a) * .35]); }
  o.eye = mk(s, G.sph, M.gTeal, [-.31, .1, -.04], [.12, .12, .12]); o.a = [M.gTeal, M.gDim];
  o.anim = (o, B, sim) => { const on = !(B.kcd > 0); o.eye.material = o.a[on ? 0 : 1]; o.eye.scale.setScalar(on ? .11 + .025 * Math.sin(sim.time * 2.4) : .09); o.sh.rotation.y = .12 * Math.sin(sim.time * .8); };
};
MD.davit = (o, B, {M, G, mk, body, merged}) => {
  // y runs along the arrow; the shuttle runs in a slot in the top face
  const g = o.g; mk(g, G.box, body(B, M.slate), [0, 0, 0], [.98, 1, .98]);
  const rail = G.catRail || (G.catRail = merged([[0, 0, 0, .05, 1, .05], [0, 0, .3, .05, 1, .05]])), up = o.top = new THREE.Group(); g.add(up);
  mk(up, G.box, M.dark, [.5, 0, 0], [.03, 1, .34]); mk(up, rail, M.steel, [.52, 0, -.15]); for (const y of [-.4, 0, .4]) for (const z of [-.36, .36]) mk(up, G.box, M.amber, [.5, y, z], [.02, .16, .07], [z > 0 ? .6 : -.6, 0, 0]);
  o.shut = mk(up, G.box, M.amber, [.56, -.3, 0], [.12, .26, .2]); mk(o.shut, G.box, M.gun, [.6, .2, 0], [.8, .5, .5]);
  o.anim = (o, B, sim) => {   // turn the slot to whichever side is up
    const e = o.g.matrix.elements, x = e[1], z = e[9]; if (!(o.set > 0)) { o.set = 1; o.top.rotation.y = -Math.round(Math.atan2(z, x) / (Math.PI / 2)) * Math.PI / 2; }
    const t = sim.time - (B.catGo === undefined ? -9 : B.catGo); o.shut.position.y = t < .12 ? -.3 + t / .12 * .7 : Math.max(-.3, .4 - (t - .5) * .35);
  };
};
MD.dockclamp = (o, B, {M, G, mk, plate, body, PI}) => {
  const g = o.g; plate(g, body(B, M.slate), -.22, .54); mk(g, G.cyl, M.gun, [0, .1, 0], [.3, .12, .3]); mk(g, G.cyl, M.rubber, [0, .4, 0], [.2, .1, .2]); mk(g, G.cyl, M.steel, [0, .26, 0], [.09, .24, .09]);
  o.jaw = []; for (let k = 0; k < 4; k++) { const a = k * PI / 2, h = new THREE.Group(); h.position.set(Math.cos(a) * .36, .06, Math.sin(a) * .36); h.rotation.y = -a; g.add(h); const j = new THREE.Group(); h.add(j); mk(j, G.box, body(B, M.red), [.03, .24, 0], [.1, .46, .24]); mk(j, G.box, M.dark, [-.06, .46, 0], [.22, .09, .2]); o.jaw.push(j); }
  o.lamp = mk(g, G.sph, M.gDim, [.42, .02, .42], [.05, .05, .05]); o.m = [M.gDim, M.gTeal]; o.e = 0;
  o.anim = (o, B, sim, dt) => { const on = B.ghost ? B.nlv > 0 : ST(sim).clamps.has(o.b); o.e += ((on ? 1 : 0) - o.e) * Math.min(1, dt * 9); for (const j of o.jaw) j.rotation.z = -.55 * (1 - o.e) + .1; o.lamp.material = o.m[on ? 1 : 0]; };
};
MD.claw = (o, B, {M, G, mk, plate, body, PI}) => {
  const g = o.g; plate(g, body(B, M.slate), -.3, .4); mk(g, G.cyl, M.gun, [0, -.05, 0], [.32, .16, .32]); mk(g, G.sph, M.steel, [0, .1, 0], [.2, .2, .2]);
  const seg = r => { const s = new THREE.Group(); g.add(s); mk(s, G.box, body(B, M.orange), [0, .5, 0], [r, 1, r * .8]); mk(s, G.cyl, M.chrome, [r * .8, .5, 0], [.035, .8, .035]); return s; };
  o.s1 = seg(.2); o.s2 = seg(.15); o.kn = mk(g, G.sph, M.dark, [0, 0, 0], [.15, .15, .15]);
  o.hand = new THREE.Group(); g.add(o.hand); mk(o.hand, G.cyl, M.gun, [0, 0, 0], [.17, .16, .17]); o.fg = [];
  for (let k = 0; k < 3; k++) { const h = new THREE.Group(); h.rotation.y = k * PI * 2 / 3; o.hand.add(h); const j = new THREE.Group(); j.position.set(.14, .06, 0); h.add(j); mk(j, G.box, M.steel, [.06, .2, 0], [.09, .42, .15], [0, 0, -.25]); mk(j, G.box, M.steel, [.05, .5, 0], [.07, .34, .11], [0, 0, .5]); o.fg.push(j); }
  const V = () => new THREE.Vector3(), H = V(), K = V(), S0 = new THREE.Vector3(0, .1, 0), T = V(), D = V(), Y = new THREE.Vector3(0, 1, 0), inv = new THREE.Matrix4(); o.open = 0;
  const lay = (s, a, b) => { D.subVectors(b, a); const l = D.length() || .01; s.position.copy(a); s.quaternion.setFromUnitVectors(Y, D.divideScalar(l)); s.scale.set(1, l, 1); };
  o.anim = (o, B, sim, dt) => {
    const C = ST(sim).claws.get(o.b), e = C ? sm(C.e) : 0; T.set(0, 4.4, 0);
    if (C && C.t >= 0 && !sim.blocks[C.t].dead) { const c = Naval.pos(sim, C.t); T.set(c[0], c[1], c[2]).applyMatrix4(inv.copy(o.g.matrix).invert()); const l = T.length(); T.multiplyScalar(Math.max(.2, l - .75) / l); }
    H.set(0, .62, .12).lerp(T, e); const L = H.distanceTo(S0); K.copy(S0).lerp(H, .5); K.x += .28 + Math.sqrt(Math.max(0, 5.3 * 5.3 - L * L)) * .2 * Math.min(1, e * 3); K.z += .1;
    lay(o.s1, S0, K); lay(o.s2, K, H); o.kn.position.copy(K); D.copy(T).sub(H); if (e > .95 || D.lengthSq() < .01) D.subVectors(H, K); o.hand.position.copy(H); o.hand.quaternion.setFromUnitVectors(Y, D.normalize());
    const want = C && (C.ph === 'out' || C.ph === 'back') ? .75 : .08; o.open += (want - o.open) * Math.min(1, dt * 10); for (const j of o.fg) j.rotation.z = -o.open;
  };
};

// ---------- builds ----------
// a long open hull: planked bottom and sides, a pointed bow, floats along the bilge so it stays up with a hole in it
function hullCells(f, L, W, side, floor, deckN) {
  for (let i = 0; i < L; i++) { const w = i > L - 3 ? W - 1 - (i - (L - 3)) + 1 : W, ww = Math.max(0, Math.min(W, w)); f.box(floor, i, i, 0, 0, -ww, ww); for (const k of [-ww, ww]) f(side, i, 1, k); if (i === L - 1) for (let k = -ww; k <= ww; k++) f(side, i, 1, k); if (i === 0) for (let k = -ww; k <= ww; k++) f(side, i, 1, k); if (deckN) f.box('deck', i, i, 1, 1, -Math.max(0, ww - 1), Math.max(0, ww - 1)); }
}
PRESETS.fireship = {n: 'Fire galley', make() {
  const f = P(); hullCells(f, 13, 2, 'wood', 'wood', true);
  f.box('keel', 3, 8, -1, -1, 0, 0);
  for (let i = 2; i <= 9; i++) for (const k of [-3, 3]) if (i % 2 === 0) f('oar', i, 1, k, 0);
  f('rudder', -1, 0, 0, 2)('helm', 2, 2, 0, 0)('wood', 0, 2, 1)('wood', 0, 2, -1);
  f.box('mast', 6, 6, 2, 6, 0, 0)('sqsail', 6, 7, 0, 0);
  f('greekfire', 11, 2, 0, 0)('greekfire', 8, 2, 1, 4)('greekfire', 8, 2, -1, 5);
  return f.cells();
}};
PRESETS.whaler = {n: 'Salvage tug', make() {
  const f = P(); hullCells(f, 12, 2, 'hull', 'hull', true);
  f.box('keel', 2, 7, -1, -1, 0, 0);
  f('screw', -1, 0, -1, 0)('screw', -1, 0, 1, 0)('rudder', -1, -1, 0, 2)('hull', 0, -1, 0);
  f.box('hull', 3, 5, 2, 2, -1, 1)('helm', 4, 3, 0, 0)('navlight', 4, 3, 1, 1)('navlight', 4, 3, -1, 1)('searchlight', 5, 3, 0, 0);
  f('harpoon', 10, 2, 0, 0)('claw', 11, 2, 0, 0)('watercannon', 3, 3, 0, 0)('dockclamp', 8, 1, 2, 4)('winch', 0, 2, 0, 2);
  const c = f.cells(); for (const q of c) if (q.t === 'watercannon') q.cfg = {m: 1, k: 'Equal'};   // its own key (=), so spraying never fires the harpoon
  return c;
}};
Naval.special = {spawnKraken, callKraken, krakenBar, catapult: launchCat, state: ST, FX, KR, HARP, CAT};
