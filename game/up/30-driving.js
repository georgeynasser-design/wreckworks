// Upgrades: skid marks and tyre screech. A tyre's lowest rim node is its contact patch; if that patch is on the ground and
// moving over it, the tyre is sliding (a planted, rolling tyre's contact point is still). That works for every wheel, any build.
const W = window.__ww, THREE = window.THREE;
const MAX = 1400;                                  // segments kept; the oldest are written over
const pos = new Float32Array(MAX * 4 * 3), alp = new Float32Array(MAX * 4), idx = new Uint32Array(MAX * 6);
for (let i = 0; i < MAX; i++) { const v = i * 4; idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6); }
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
geo.setAttribute('a', new THREE.BufferAttribute(alp, 1).setUsage(THREE.DynamicDrawUsage));
geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.setDrawRange(0, 0);
const mat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  vertexShader: 'attribute float a; varying float vA; void main() { vA = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(0.05, 0.05, 0.055, vA); }',
});
const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 1;
let head = 0, count = 0, simRef = null, scene = null;
const last = new Map();                            // wheel -> {x, y, z, lx, lz}: the previous patch, while it keeps sliding
function clear() { head = 0; count = 0; geo.setDrawRange(0, 0); last.clear(); }
function seg(a, b, wd, s) {
  // a strip from a to b, wd wide, flat on the ground (a hair above it)
  let dx = b.x - a.x, dz = b.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  const nx = -dz * wd / 2, nz = dx * wd / 2, o = head * 12;
  pos.set([a.x + nx, a.y + .03, a.z + nz, a.x - nx, a.y + .03, a.z - nz, b.x + nx, b.y + .03, b.z + nz, b.x - nx, b.y + .03, b.z - nz], o);
  const al = Math.min(.62, .22 + s * .05); alp.set([al * .9, al * .9, al, al], head * 4);
  head = (head + 1) % MAX; count = Math.min(MAX, count + 1);
}
// tyre screech: band-passed noise whose loudness follows how hard the tyres slide
let sq = null;
function screech(level, dt) {
  const S = W.Sound; if (!S || !S.ctx || !S.master || !W.app.sound) return;
  if (!sq) {
    const c = S.ctx, n = c.sampleRate, buf = c.createBuffer(1, n, n), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = 7;
    const bp2 = c.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 3100; bp2.Q.value = 9;
    const g = c.createGain(); g.gain.value = 0; src.connect(bp); src.connect(bp2); bp.connect(g); bp2.connect(g); g.connect(S.master); src.start();
    sq = {g, bp, bp2, lv: 0};
  }
  sq.lv += (level - sq.lv) * Math.min(1, dt * 9);
  const t = S.ctx.currentTime;
  sq.g.gain.setTargetAtTime(Math.min(.32, sq.lv * .34), t, .03);
  sq.bp.frequency.setTargetAtTime(1700 + sq.lv * 500, t, .05);
}
Naval.on('view', (view, sim, dt) => {
  if (!scene || scene !== view.scene) { scene = view.scene; scene.add(mesh); }
  if (sim !== simRef) { simRef = sim; clear(); }
  if (!sim || !sim.ground || !sim.terrain || !sim.wheels.length || W.app.mode !== 'run' || !(dt > 0)) { screech(0, .05); return; }
  const {px, py, pz, vx, vy, vz} = sim; let loud = 0, added = false;
  for (const w of sim.wheels) {
    const A = w.hubA, rim = w.rim;
    if (!rim || !rim.length || !(sim.nf[A] & NF_ALIVE) || (sim.awakeS && !sim.awakeS[sim.ns[A]])) { last.delete(w); continue; }
    let lo = -1, ly = 1e9; for (let k = 0; k < rim.length; k++) { const i = rim[k]; if (py[i] < ly) { ly = py[i]; lo = i; } }
    const x = px[lo], z = pz[lo], gy = sim.terrain.h(x, z);
    const wet = sim.water !== undefined && sim.water !== null && gy < sim.water;
    const sp = Math.hypot(vx[lo], vz[lo]);
    if (wet || ly - gy > .16 || sp < 2.6) { last.delete(w); continue; }
    const cx = (px[A] + px[w.hubB]) / 2, cy = (py[A] + py[w.hubB]) / 2, cz = (pz[A] + pz[w.hubB]) / 2;
    const R = Math.hypot(px[lo] - cx, py[lo] - cy, pz[lo] - cz) || .4;
    const p = {x, y: gy, z}, q = last.get(w);
    if (q) { const d = Math.hypot(x - q.x, z - q.z); if (d > .25 && d < 4) { seg(q, p, Math.max(.18, Math.min(.6, R * .55)), sp); last.set(w, p); added = true; } else if (d >= 4) last.set(w, p); }
    else last.set(w, p);
    loud = Math.max(loud, Math.min(1, (sp - 2.6) / 9));
  }
  if (added) {
    geo.attributes.position.needsUpdate = true; geo.attributes.a.needsUpdate = true; geo.setDrawRange(0, count * 6);
  }
  screech(loud, dt);
});
UP.skids = () => count;
