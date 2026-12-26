// Upgrades: tyres and the driver's dial. Skid marks, smoke or dust, and a screech wherever a tyre slides; steering that eases
// off as you speed up; and a dial with speed, gear and revs.
const W = window.__ww, app = W.app, X = UP.now, $ = id => document.getElementById(id);
// ---------- the ground in each place: [marks r,g,b, darkness, puff type, how much dust] ----------
const HARD = {city: 1, proving: 1, stunt: 1, flat: 1, world: 1, harbour: 1};
const SOIL = {arena: [.23, .19, .14], mars: [.3, .13, .07], moon: [.26, .26, .26], titan: [.24, .16, .07], ocean: [.3, .26, .18]};
// ---------- marks: a ring of quads, the oldest written over; each fades out over its last stretch ----------
const MAX = 1800, pos = new Float32Array(MAX * 12), colr = new Float32Array(MAX * 16), idx = new Uint32Array(MAX * 6);
for (let i = 0; i < MAX; i++) { const v = i * 4; idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6); }
const geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
geo.setAttribute('c', new THREE.BufferAttribute(colr, 4).setUsage(THREE.DynamicDrawUsage));
geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.setDrawRange(0, 0);
const mat = new THREE.ShaderMaterial({transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  uniforms: {fogN: {value: 200}, fogF: {value: 900}},
  vertexShader: 'attribute vec4 c; varying vec4 vC; varying float vD; void main() { vC = c; vec4 p = modelViewMatrix * vec4(position, 1.0); vD = -p.z; gl_Position = projectionMatrix * p; }',
  fragmentShader: 'uniform float fogN, fogF; varying vec4 vC; varying float vD; void main() { gl_FragColor = vec4(vC.rgb, vC.a * (1.0 - smoothstep(fogN, fogF, vD))); }'});
const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 1;
let head = 0, count = 0, simRef = null, scene = null; const last = new Map();
function clear() { head = 0; count = 0; geo.setDrawRange(0, 0); last.clear(); }
function seg(a, b, col, al) {
  const o = head * 12, q = head * 16;
  pos.set([a.lx, a.ly, a.lz, a.rx, a.ry, a.rz, b.lx, b.ly, b.lz, b.rx, b.ry, b.rz], o);
  for (let v = 0; v < 4; v++) { colr[q + v * 4] = col[0]; colr[q + v * 4 + 1] = col[1]; colr[q + v * 4 + 2] = col[2]; colr[q + v * 4 + 3] = v < 2 ? a.al : al; }
  head = (head + 1) % MAX; count = Math.min(MAX, count + 1);
}
// ---------- screech ----------
let sq = null, loud = 0;
function screech(level, dt) {
  const S = W.Sound; if (!S || !S.ctx || !S.master || !S.on) return;
  if (!sq) {
    if (level < .02) return;
    const c = S.ctx, n = c.sampleRate * 2, buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true; const g = c.createGain(); g.gain.value = 0; g.connect(S.master);
    const f = [980, 1460, 2350].map((hz, k) => { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = hz; b.Q.value = [14, 18, 9][k]; const v = c.createGain(); v.gain.value = [1.1, .9, .4][k]; src.connect(b); b.connect(v); v.connect(g); return [b, hz]; });
    src.start(); sq = {g, f, lv: 0};
  }
  sq.lv += (level - sq.lv) * Math.min(1, dt * (level > sq.lv ? 14 : 7)); const t = S.ctx.currentTime;
  sq.g.gain.setTargetAtTime(Math.min(.5, sq.lv * .55), t, .03); for (const [b, hz] of sq.f) b.frequency.setTargetAtTime(hz * (.86 + sq.lv * .3), t, .06);
}
// ---------- each wheel, once a frame after the physics ----------
let made = 0;
Naval.on('after', (s, dt) => {
  if (s !== app.sim) return; if (s !== simRef) { simRef = s; clear(); }
  loud = 0; if (!s.ground || !s.terrain || app.mode !== 'run' || !(dt > 0)) return;
  const {px, py, pz, vx, vy, vz} = s, soil = SOIL[app.scene], snow = s.weather === 'snow', wetR = s.weather === 'rain' || s.weather === 'storm';
  const col = snow ? [.5, .54, .6] : soil || [.035, .035, .04];
  for (const w of s.wheels) {
    const A = w.hubA, B = w.hubB, rim = w.rim;
    if (!(s.nf[A] & NF_ALIVE) || !s.awakeS[s.ns[A]] || !rim.length) { last.delete(w); continue; }
    let ax = px[B] - px[A], ay = py[B] - py[A], az = pz[B] - pz[A]; const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
    const cx = (px[A] + px[B]) / 2, cy = (py[A] + py[B]) / 2, cz = (pz[A] + pz[B]) / 2, ux = (vx[A] + vx[B]) / 2, uy = (vy[A] + vy[B]) / 2, uz = (vz[A] + vz[B]) / 2;
    // how fast it spins and how big it is, from the tread
    let sp = 0, rr = 0, lo = 1e9; for (const i of rim) { const x = px[i] - cx, y = py[i] - cy, z = pz[i] - cz; sp += (y * (vz[i] - uz) - z * (vy[i] - uy)) * ax + (z * (vx[i] - ux) - x * (vz[i] - uz)) * ay + (x * (vy[i] - uy) - y * (vx[i] - ux)) * az; rr += x * x + y * y + z * z; if (py[i] < lo) lo = py[i]; }
    const om = rr > 0 ? sp / rr : 0, R = Math.sqrt(rr / rim.length), gy = s.terrain.h(cx, cz);
    if (lo - gy > .14 || Math.abs(ay) > .75 || s.water > gy) { last.delete(w); continue; }
    // the patch under the axle: how fast rubber moves over ground. A tyre that rolls cleanly has none
    const dl = Math.hypot(ax * ay, 1 - ay * ay, ay * az) || 1, rx = ax * ay / dl * R, ry = -(1 - ay * ay) / dl * R, rz = az * ay / dl * R;
    const sx = ux + om * (ay * rz - az * ry), sz = uz + om * (ax * ry - ay * rx), slip = Math.hypot(sx, sz);
    const X0 = cx + rx, Z0 = cz + rz, hw = Math.min(.45, Math.max(.14, al * .5)), hl = Math.hypot(ax, az) || 1, lx = X0 - ax / hl * hw, lz = Z0 - az / hl * hw, qx = X0 + ax / hl * hw, qz = Z0 + az / hl * hw;
    const need = soil || snow ? 1.6 : 2.4, on = slip > need, k = Math.min(1, (slip - need) / 8), q = last.get(w);
    if (!on) { last.delete(w); continue; }
    const p = {x: X0, z: Z0, lx, ly: s.terrain.h(lx, lz) + .025, lz, rx: qx, ry: s.terrain.h(qx, qz) + .025, rz: qz, al: Math.min(.75, .2 + k * .6) * (wetR ? .35 : 1)};
    if (!q) last.set(w, Object.assign(p, {al: 0}));
    else { const d = Math.hypot(p.x - q.x, p.z - q.z); if (d > .22) { if (d < 5) { seg(q, p, col, p.al); made++; } last.set(w, p); } }
    if (w.sid === s.player && !soil && !snow) loud = Math.max(loud, k * (wetR ? .4 : 1));
    // smoke from rubber on a hard road; dust, snow or spray thrown behind anywhere else
    if (Math.random() < dt * (soil || snow ? 14 : 20) * k) {
      const t = soil || snow || wetR ? 'dust' : 'cloud', v = soil ? .35 : .15;
      s.puff(X0, gy + .15, Z0, t, sx * -v + (Math.random() - .5), .5 + Math.random() * .9, sz * -v + (Math.random() - .5), .35 + k * .5, .7 + Math.random() * .7);
    }
  }
});
Naval.on('view', (view, s, dt) => {
  if (scene !== view.scene) { scene = view.scene; scene.add(mesh); }
  mesh.visible = app.mode === 'run'; const f = view.scene.fog; if (f) { mat.uniforms.fogN.value = f.near; mat.uniforms.fogF.value = f.far; }
  if (made) { made = 0; geo.attributes.position.needsUpdate = true; geo.attributes.c.needsUpdate = true; geo.setDrawRange(0, count * 6); }
  screech(app.paused || UP.replay() ? 0 : loud, dt || .016);
});
// ---------- steering help: full lock at a crawl, less and less as you speed up, the way you'd turn a real wheel ----------
let help = UP.ld('wreckworks3d.steer', true) !== false, st = 0;
Naval.on('input', (s, a, dt) => {
  if (!help || UP.foot() || !X.wheels || X.air || !s.vel || s.structs[s.player].foe) { st = s.input.steer; return; }
  const v = Math.hypot(s.vel[0], s.vel[2]), lim = 1 / (1 + Math.pow(Math.max(0, v - 9) / 16, 1.4)), want = Math.max(-1, Math.min(1, s.input.steer)) * Math.max(.16, lim);
  const r = dt * (Math.abs(want) < Math.abs(st) ? 6 : 3.2); st += Math.max(-r, Math.min(r, want - st)); s.input.steer = st;
});
UP.toggle('Steering help', 'upSteer', () => help, v => { help = v; UP.sv('wreckworks3d.steer', v); }, 'Turns the wheels less at speed, so cars don\'t spin or roll. Off gives full lock at any speed.');
// ---------- the dial (with a mouse: on touch screens the stick lives in that corner) ----------
const css = document.createElement('style');
css.textContent = '#upDial { position: absolute; left: 14px; bottom: 14px; width: 156px; height: 156px; pointer-events: none; z-index: 2; } @media (pointer: coarse), (max-width: 900px), (max-height: 520px) { #upDial { display: none; } }';
document.head.appendChild(css);
const cv = document.createElement('canvas'); cv.id = 'upDial'; cv.width = cv.height = 312; cv.hidden = true; $('app').appendChild(cv);
const g = cv.getContext('2d'); let top = 80, shown = 0, dT = 0, topT = 0;
let dial = UP.ld('wreckworks3d.dial', true) !== false; UP.toggle('Speed dial', 'upDialB', () => dial, v => { dial = v; UP.sv('wreckworks3d.dial', v); });
Naval.on('view', (view, s, dt) => {
  const show = dial && s && s.vel && app.mode === 'run' && !UP.foot() && !UP.replay() && !s.structs[s.player].foe && (X.wheels > 0 || X.wet) && !(X.flyer && X.airT > 1.2) && !($('stick') && $('stick').offsetWidth);
  if (cv.hidden === !!show) cv.hidden = !show; if (!show || (dT -= dt) > 0) return; dT = .04;
  const kmh = Math.hypot(s.vel[0], s.vel[1], s.vel[2]) * 3.6, H = s.iceHud; shown += (kmh - shown) * .35;
  const step = [60, 80, 120, 160, 240, 320, 480, 800, 1600].find(x => shown < x * .92) || 3200; if (step > top) { top = step; topT = 0; } else if (step < top && (topT += .04) > 4) { top = step; topT = 0; } else if (step === top) topT = 0;
  const a0 = Math.PI * .78, a1 = Math.PI * 2.22, an = f => a0 + (a1 - a0) * Math.max(0, Math.min(1, f));
  g.clearRect(0, 0, 312, 312); g.save(); g.translate(156, 156); g.lineCap = 'butt';
  g.fillStyle = 'rgba(10,14,18,.72)'; g.beginPath(); g.arc(0, 0, 150, 0, 7); g.fill(); g.strokeStyle = '#2c3742'; g.lineWidth = 3; g.stroke();
  g.strokeStyle = '#27313b'; g.lineWidth = 13; g.beginPath(); g.arc(0, 0, 130, a0, a1); g.stroke();
  g.strokeStyle = '#ffb02e'; g.beginPath(); g.arc(0, 0, 130, a0, an(shown / top)); g.stroke();
  g.fillStyle = '#93a0ac'; g.font = '500 17px "IBM Plex Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) { const t = an(i / 4), x = Math.cos(t), y = Math.sin(t); g.strokeStyle = '#c6d0d8'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x * 122, y * 122); g.lineTo(x * 137, y * 137); g.stroke(); g.fillText(Math.round(top * i / 4), x * 100, y * 100); }
  if (H && H.red > 0) {   // revs inside, red past the redline
    const mx = H.red * 1.12, f = H.rpm / mx; g.strokeStyle = '#1e262e'; g.lineWidth = 8; g.beginPath(); g.arc(0, 0, 76, a0, a1); g.stroke(); g.strokeStyle = 'rgba(255,90,67,.55)'; g.beginPath(); g.arc(0, 0, 76, an(H.red / mx), a1); g.stroke();
    g.strokeStyle = f > H.red / mx ? '#ff5a43' : '#4fd1c5'; g.beginPath(); g.arc(0, 0, 76, a0, an(f)); g.stroke();
  }
  g.fillStyle = '#fff'; g.font = '500 58px "IBM Plex Mono", monospace'; g.fillText(Math.round(shown), 0, -2); g.fillStyle = '#93a0ac'; g.font = '600 17px "Barlow Condensed", Arial'; g.fillText('KM/H', 0, 36);
  const gear = H && H.gear !== undefined ? (H.gear < 0 ? 'R' : H.gear === 0 && !H.on ? 'OFF' : 'GEAR ' + H.gear) : s.input.brake ? 'BRAKE' : X.air ? 'AIR' : '';
  if (gear) { g.fillStyle = gear === 'BRAKE' ? '#ff5a43' : '#ffb02e'; g.font = '700 24px "Barlow Condensed", Arial'; g.fillText(gear, 0, 108); }
  g.restore();
});
UP.skids = () => count;
