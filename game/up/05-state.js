// Upgrades: what the player's vehicle is doing, worked out once a frame and shared by the flight display, stunts, landings
// and tyres. Measured from its lowest part, so a tall ship at rest isn't "20 m up" and a car with a spoiler isn't a plane.
const W = window.__ww, app = W.app;
const X = UP.now = {sim: null, gap: 0, low: 0, air: false, airT: 0, gndT: 9, flyer: false, wheels: 0, wet: false, n0: 0, alive: 0, t: 0};
UP.foot = () => !!W.Chars.on || !!(app.sim && app.sim.structs && app.sim.structs[app.sim.player] && !app.sim.structs[app.sim.player].blocks.length);
UP.replay = () => typeof Replay !== 'undefined' && !!Replay.on;
let kindT = 0;
// flies: a rotor, a balloon, or real thrust with enough wing (or enough push to lift itself)
function flies(s, L) {
  let wing = 0, T = 0, m = 0, U = 0;
  for (const b of L) {
    const B = s.blocks[b]; if (B.dead) continue; const bt = B.bt; for (const i of B.n) m += s.nm[i];
    if (bt.crotor || bt.eng === 'rotor' || bt.balloon) { X.wing = 9; return true; }
    if (bt.aero || bt.cwing) wing++; if (bt.tjet) T += 2e4;
  }
  for (const e of s.engines) if (!s.blocks[e.b].dead && s.blocks[e.b].sid === s.player && !s.blocks[e.b].bt.naval && e.type !== 'marine') { const t = Math.abs(e.T || 0), d = DIRS[e.rot]; T += t; if (d && Math.abs(d[1]) > .5) U += t; }
  X.wing = wing; return T > 0 && (wing >= 4 || U > m * 8);   // without wings it has to be able to push itself up
}
Naval.on('after', (s, dt) => {
  if (s !== app.sim || !(dt > 0)) return;
  const S = s.structs[s.player], L = S ? S.blocks : [];
  if (X.sim !== s) { Object.assign(X, {sim: s, air: false, airT: 0, gndT: 9, t: 0, n0: L.length}); kindT = 0; }
  X.t += dt;
  if ((kindT -= dt) <= 0) { kindT = 1; X.flyer = flies(s, L); X.wheels = 0; for (const w of s.wheels) if (w.sid === s.player && s.nf[w.hubA] & NF_ALIVE) X.wheels++; X.alive = L.reduce((a, b) => a + (s.blocks[b].dead ? 0 : 1), 0); }
  if (!s.ground || !s.terrain || !s.com) { X.gap = 1e9; X.air = true; X.airT += dt; X.gndT = 0; return; }
  const py = s.py; let lo = 1e9, at = -1;
  for (const b of L) { const B = s.blocks[b]; if (B.dead) continue; const n = B.n; for (let q = 0; q < 8; q++) { const y = py[n[q]]; if (y < lo) { lo = y; at = n[q]; } } }
  for (const w of s.wheels) { if (w.sid !== s.player || !(s.nf[w.hubA] & NF_ALIVE)) continue; for (const i of w.rim) if (py[i] < lo) { lo = py[i]; at = i; } }
  if (at < 0) return;
  const sea = s.water > -1e8 ? s.water : -1e9, h1 = s.terrain.h(s.px[at], s.pz[at]), h2 = s.terrain.h(s.com[0], s.com[2]), g = Math.max(h1, h2);
  X.low = lo; X.wet = sea > g; X.gap = lo - Math.max(g, sea); X.air = X.gap > .55;
  if (X.air) { X.airT += dt; X.gndT = 0; } else { X.gndT += dt; if (X.gndT > .25) X.airT = 0; }
});
