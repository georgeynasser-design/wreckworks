// Upgrades: places sound like where they are. Everything the game plays goes through a filter and a touch of echo set by
// the scene: towers echo in the city, the open world has a light outdoor tail, Mars' thin air dulls it, and with no air
// at all (space, the Moon) you only hear what comes through your suit: low and muffled.
const W = window.__ww, app = W.app;
const ROOM = {   // [low-pass Hz, echo amount, echo length s]
  city: [16000, .22, 2.4], arena: [15000, .2, 1.8], harbour: [16000, .1, 1.6], stunt: [16000, .1, 1.4], proving: [16000, .08, 1.3],
  world: [16000, .09, 1.6], flat: [16000, .05, 1], ocean: [16000, .08, 1.5], titan: [9000, .16, 2.2], mars: [2600, .05, 1],
  moon: [420, 0, 1], orbit: [380, 0, 1], leo: [380, 0, 1], deep: [380, 0, 1],
};
let rig = null, key = '';
function build(S) {
  const c = S.ctx, lp = c.createBiquadFilter(), dry = c.createGain(), wet = c.createGain(), conv = c.createConvolver(), comp = c.createDynamicsCompressor();
  lp.type = 'lowpass'; lp.frequency.value = 16000; lp.Q.value = .5; wet.gain.value = 0;
  // the master used to go to the game's own compressor: send it through ours instead, with the filter and echo first
  S.master.disconnect(); S.master.connect(lp); lp.connect(dry); lp.connect(conv); conv.connect(wet); dry.connect(comp); wet.connect(comp); comp.connect(c.destination);
  rig = {c, lp, wet, conv, len: 0};
}
function impulse(len) {
  const c = rig.c, n = Math.max(1, c.sampleRate * len | 0), b = c.createBuffer(2, n, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) { const t = i / n; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.6) * (i < 90 ? i / 90 : 1); } }
  return b;
}
Naval.on('view', (view, sim) => {
  const S = W.Sound; if (!S || !S.ctx || !S.master) return;
  if (!rig) { try { build(S); } catch (e) { rig = false; } }
  if (!rig) return;
  const k = app.mode === 'run' ? app.scene : 'flat';
  // under the sea the naval code muffles things itself; leave the filter open there
  const under = sim && sim.water > -1e9 && view.camera && view.camera.position.y < sim.water - .3;
  const kk = under ? k + ':under' : k;
  if (kk === key) return; key = kk;
  const r = ROOM[k] || ROOM.proving, t = rig.c.currentTime;
  rig.lp.frequency.setTargetAtTime(under ? 16000 : r[0], t, .25);
  rig.wet.gain.setTargetAtTime(under ? 0 : r[1], t, .4);
  if (r[1] > 0 && Math.abs(r[2] - rig.len) > .05) { rig.len = r[2]; rig.conv.buffer = impulse(r[2]); }
});
UP.room = () => [key, rig ? Math.round(rig.lp.frequency.value) : null];
