// Hatches: a watertight door you place in a deck, a hull side or a bulkhead. Shut, it is a hull plate. Open, you can climb
// or walk through it (game/up/85-aboard.js), and so can the sea: 10-float.js treats an open one as a hole of its own size.
// B.hopen: open or not. B.hk: how far the lid has swung, 0..1. B.lad: metres of ladder to the deck below.
const PH = Math.PI / 2;
Naval.hatch = {
  all(s, sid) { const S = s.structs[sid === undefined ? s.player : sid], o = []; if (S) for (const b of S.blocks) { const B = s.blocks[b]; if (B.bt.hatch && !B.dead) o.push(b); } return o; },
  set(s, b, open) {
    const B = s.blocks[b]; if (!B || B.dead || !B.bt.hatch || !!B.hopen === !!open) return; B.hopen = !!open; s.basis(b); const c = b * 3;
    // hatches side by side in the same wall are one door: two high makes a doorway you can walk through upright
    const D = DIRS[B.rot | 0]; for (const q of this.all(s, B.sid)) { const H = s.blocks[q], x = [H.gi - B.gi, H.gj - B.gj, H.gk - B.gk]; if (H.rot === B.rot && Math.abs(x[0]) + Math.abs(x[1]) + Math.abs(x[2]) === 1 && !(x[0] * D[0] + x[1] * D[1] + x[2] * D[2])) this.set(s, q, open); }
    const S = s.structs[B.sid]; if (S && S.fl) { S.fl.alive = -1; S.fl.rt = 0; } if (S) S.hwarn = 0;   // look at the holes again
    Naval.emit(s, 'hatch', [s.bc[c], s.bc[c + 1], s.bc[c + 2]], {open: !!open});
  },
};
Naval.on('after', (s, dt) => {
  const L = Naval.st(s).parts.hatch; if (!L) return;
  for (const b of L) { const B = s.blocks[b]; if (!B || B.dead) continue; const w = B.hopen ? 1 : 0, k = B.hk || 0; if (k !== w) B.hk = k < w ? Math.min(w, k + dt * 1.7) : Math.max(w, k - dt * 1.7); }
  const S = s.structs[s.player]; if (S && S.fl && !S.hwarn && S.fl.comps.some(C => C.fill > .03 && C.w > 0) && Naval.hatch.all(s).some(b => s.blocks[b].hopen)) { S.hwarn = 1; Naval.toast('A hatch is open and she\'s taking on water!'); }
});
// one button at the helm for all of them; on board you work each one by hand
Naval.action({id: 'hatches', label: s => Naval.hatch.all(s).some(b => s.blocks[b].hopen) ? 'Close hatches' : 'Open hatches', on: s => Naval.hatch.all(s).some(b => s.blocks[b].hopen), when: s => Naval.has(s, 'hatch', s.player) && !(typeof UP !== 'undefined' && UP.aboard && UP.aboard()),
  press(s) { const L = Naval.hatch.all(s), open = !L.some(b => s.blocks[b].hopen); for (const b of L) Naval.hatch.set(s, b, open); }});
Naval.on('level', (s, B) => B.bt.hatch ? (B.hopen ? 31 : 0) : undefined);
Naval.on('ghostLevel', (s, B, b, lv) => { if (B.bt.hatch) B.hopen = lv > 15; });
Naval.on('sound', (Snd, e, k) => { if (e.t === 'hatch') Snd.burst('crunch', .22 * k, 0); });
Naval.models.hatch = (o, B, kit) => {
  const {mk, G, M, body} = kit, g = o.g, bm = body(B, M.slate);
  for (const s of [-1, 1]) { mk(g, G.box, bm, [s * .46, 0, 0], [.08, 1, 1]); mk(g, G.box, bm, [0, 0, s * .46], [.84, 1, .08]); }
  for (const s of [-1, 1]) { mk(g, G.box, M.gun, [s * .44, .52, 0], [.1, .06, .98]); mk(g, G.box, M.gun, [0, .52, s * .44], [.8, .06, .1]); }   // the rim
  // the lid, hinged on one side, with a locking wheel above and below
  const L = o.lid = new THREE.Group(); L.position.set(-.45, .55, 0); g.add(L);
  mk(L, G.box, bm, [.45, 0, 0], [.9, .07, .9]); mk(L, G.cyl, M.steel, [.45, .05, 0], [.3, .05, .3]);
  for (const s of [1, -1]) { mk(L, G.tor, M.red, [.45, s * .13, 0], [.2, .2, .4], [PH, 0, 0]); mk(L, G.box, M.red, [.45, s * .13, 0], [.38, .025, .035]); mk(L, G.box, M.red, [.45, s * .13, 0], [.035, .025, .38]); mk(L, G.cyl, M.steel, [.45, s * .08, 0], [.03, .1, .03]); }
  for (const z of [-.3, .3]) mk(L, G.cyl, M.dark, [0, 0, z], [.05, .14, .05], [PH, 0, 0]);
  // the ladder: rungs in the shaft always, and on down to the deck below
  const rung = (p, y) => mk(p, G.cyl, M.steel, [.34, y, 0], [.018, .42, .018], [PH, 0, 0]); for (const y of [.32, .02, -.28]) rung(g, y);
  o.lad = []; for (let n = 0; n < 4; n++) { const q = new THREE.Group(); q.position.y = -1 - n; for (const y of [.35, .02, -.31]) rung(q, y); for (const z of [-.21, .21]) mk(q, G.cyl, M.steel, [.34, 0, z], [.022, 1, .022]); q.visible = false; g.add(q); o.lad.push(q); }
  o.anim = (o, B) => { const k = B.hk || 0, e = k * k * (3 - 2 * k); o.lid.rotation.z = e * 1.92; for (let n = 0; n < 4; n++) o.lad[n].visible = n < (B.lad || 0); };
};
