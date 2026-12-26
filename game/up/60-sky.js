// Upgrades: a day that passes, clouds that drift over every map, a glow round the sun, a proper night sky, and planets that
// look like worlds. All of it is shader-drawn: no images.
const W = window.__ww, app = W.app, view = W.view, $ = id => document.getElementById(id);
const NOISE = `float h31(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y), mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < OCT; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= .5; } return s; }`;
const oct = () => view.quality === 'high' ? 6 : view.quality === 'medium' ? 5 : 4;
// ---------- planets ----------
const KINDS = {
  world: `float c = fbm(n * 2.1 + 3.7) + .32 * (fbm(n * 5.3 + 11.) - .5), lat = abs(n.y); float land = smoothstep(.505, .53, c);
    vec3 sea = mix(vec3(.012,.055,.15), vec3(.02,.17,.27), smoothstep(.42, .51, c)); float dry = smoothstep(.42, .6, fbm(n * 3.4 + 21.) + .12 - abs(lat - .33) * .55);
    vec3 g = mix(vec3(.05,.13,.035), vec3(.36,.27,.13), dry); g = mix(g, vec3(.22,.19,.16), smoothstep(.6, .72, c)); col = mix(sea, g, land); wet = 1. - land;
    float ice = smoothstep(.8, .87, lat + (fbm(n * 7.) - .5) * .16); col = mix(col, vec3(.8,.86,.9), ice); wet *= 1. - ice;
    vec3 q = n * vec3(1., 1.7, 1.); float s = uT * .004; q.xz = mat2(cos(s), -sin(s), sin(s), cos(s)) * q.xz; float w = fbm(q * 3.2 + fbm(q * 2.2 + 5.) * 1.6); float cl = smoothstep(.5, .72, w); col = mix(col, vec3(.86), cl * .92); wet *= 1. - cl;
    lights = land * (1. - ice) * (1. - cl) * smoothstep(.62, .78, vn(n * 58.)) * smoothstep(.5, .7, vn(n * 11.));`,
  moon: `float m = fbm(n * 1.8 + 2.); col = mix(vec3(.11,.11,.115), vec3(.36,.355,.345), smoothstep(.4, .6, m)); col *= .8 + .4 * fbm(n * 14.); bump = crater(n * 3.5) * 1. + crater(n * 8.) * .6 + crater(n * 19.) * .35; col *= 1. + bump * .5;`,
  mars: `float m = fbm(n * 2.2 + 8.); col = mix(vec3(.17,.055,.028), vec3(.52,.2,.085), smoothstep(.38, .62, m)); col *= .78 + .45 * fbm(n * 9.); bump = crater(n * 6.) * .5; col *= 1. + bump * .4; col = mix(col, vec3(.8,.76,.72), smoothstep(.9, .93, abs(n.y) + (fbm(n * 8.) - .5) * .09));`,
  titan: `float b = fbm(vec3(n.x * 1.2, n.y * 7., n.z * 1.2) + fbm(n * 2.) * .8); col = mix(vec3(.42,.22,.055), vec3(.74,.46,.15), b); col = mix(col, vec3(.3,.2,.13), smoothstep(.75, .98, n.y));`,
};
const AIR = {world: [.32, .58, 1, 1], mars: [.85, .5, .32, .35], titan: [1, .62, .22, .9], moon: null};
const live = new Set();
function planetMat(kind) {
  const A = AIR[kind], m = new THREE.ShaderMaterial({defines: {OCT: oct()}, uniforms: {uT: {value: 0}, uSun: {value: new THREE.Vector3(.4, .6, .5)}, uAir: {value: A ? new THREE.Vector4(...A) : new THREE.Vector4(0, 0, 0, 0)}},
    vertexShader: 'varying vec3 vN, vW, vP; void main() { vN = normalize(position); vW = normalize(mat3(modelMatrix) * normal); vec4 p = modelMatrix * vec4(position, 1.); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: NOISE + `uniform float uT; uniform vec3 uSun; uniform vec4 uAir; varying vec3 vN, vW, vP;
float crater(vec3 p) { vec3 i = floor(p), f = fract(p); float r = 0.; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) { vec3 g = vec3(x, y, z); float k = h31(i + g), s = .16 + .3 * h31(i + g + 9.); if (k < .55) continue; float d = length(g + vec3(h31(i + g + 1.), h31(i + g + 2.), h31(i + g + 3.)) - f) / s; r += smoothstep(1.25, 1., d) * (smoothstep(.55, 1., d) * 1.5 - .75); } return r; }
void main() { vec3 n = normalize(vN), N = normalize(vW), V = normalize(cameraPosition - vP), col = vec3(.5); float wet = 0., lights = 0., bump = 0.;
{ ${KINDS[kind]} }
  float d = dot(N, uSun), day = smoothstep(-.08, .3, d) * (.25 + .95 * max(d, 0.)); vec3 c = col * day * 1.9;
  c += wet * pow(max(dot(reflect(-uSun, N), V), 0.), 42.) * vec3(1., .85, .6) * .8 * step(0., d);
  c += lights * smoothstep(.06, -.12, d) * vec3(1., .62, .25) * .9;
  float rim = pow(1. - max(dot(N, V), 0.), 2.6); c = mix(c, uAir.rgb * (smoothstep(-.25, .5, d) * 1.15), rim * .85 * uAir.a); c += vec3(1., .35, .1) * uAir.a * .22 * rim * smoothstep(.22, 0., abs(d));
  gl_FragColor = vec4(c, 1.);
  #include <tonemapping_fragment>
  #include <encodings_fragment>
}`});
  live.add(m); return m;
}
const airMat = kind => { const A = AIR[kind] || AIR.world, m = new THREE.ShaderMaterial({transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, uniforms: {uSun: {value: new THREE.Vector3(.4, .6, .5)}, uAir: {value: new THREE.Vector4(...A)}},
  vertexShader: 'varying vec3 vW, vP; void main() { vW = normalize(mat3(modelMatrix) * normal); vec4 p = modelMatrix * vec4(position, 1.); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
  fragmentShader: 'uniform vec3 uSun; uniform vec4 uAir; varying vec3 vW, vP; void main() { vec3 V = normalize(cameraPosition - vP); float e = max(-dot(vW, V), 0.); float a = smoothstep(0., .42, e) * smoothstep(-.35, .45, dot(vW, uSun)); gl_FragColor = vec4(uAir.rgb * a * uAir.a * .75, 1.); }'}); live.add(m); return m; };
const dressed = new WeakSet();
function dress(root, k0) { root.traverse(o => { if (dressed.has(o) || !o.isMesh) return; const k = o.userData.planet; if (k && KINDS[k]) { dressed.add(o); o.material = planetMat(k); } else if (o.userData.air) { dressed.add(o); o.material = airMat(k0 || 'world'); } }); }
for (const k in W.pBall) dress(W.pBall[k], k);
// ---------- stars: many sizes and tints, thicker along a band ----------
function starField(n) {
  const p = new Float32Array(n * 3), c = new Float32Array(n * 3), z = new Float32Array(n), ax = new THREE.Vector3(.35, .8, -.48).normalize(), v = new THREE.Vector3(); let sd = 5; const r = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) { do v.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); while (v.lengthSq() > 1 || v.lengthSq() < .01); v.normalize(); if (i > n * .42) { v.addScaledVector(ax, -v.dot(ax) * (.8 + r() * .2)).normalize(); }
    p.set([v.x, v.y, v.z], i * 3); const b = Math.pow(r(), 5), t = r(); z[i] = 1.1 + b * 3.6; const k = .32 + b * .9; c.set(t < .16 ? [k, k * .74, k * .52] : t < .5 ? [k * .72, k * .84, k] : [k, k, k * .95], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('sc', new THREE.BufferAttribute(c, 3)); g.setAttribute('sz', new THREE.BufferAttribute(z, 1));
  const m = new THREE.ShaderMaterial({transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: {uA: {value: 1}, uD: {value: Math.min(2, devicePixelRatio || 1)}},
    vertexShader: 'attribute vec3 sc; attribute float sz; varying vec3 vC; uniform float uD; void main() { vC = sc; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; gl_Position.z = p.w * .99999; gl_PointSize = sz * uD; }',
    fragmentShader: 'varying vec3 vC; uniform float uA; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * uA * smoothstep(1., .1, d), 1.); }'});
  const o = new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = -1; return o;
}
const stars = starField(5200); view.scene.add(stars);
// ---------- clouds and sun glow over the flat maps (the open world has its own) ----------
// cloud noise comes from one small tiling picture made here, not worked out for every pixel: that's what keeps it cheap
const nT = (() => { const N = 256, d = new Uint8Array(N * N * 4), G = {}; let sd = 11; const r = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  for (const P of [32, 64]) G[P] = Float32Array.from({length: P * P}, r);
  const at = (x, y, P) => { const g = G[P], u = x * P / N, v = y * P / N, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b), k = (m, n) => g[(n % P) * P + m % P]; return (k(i, j) * (1 - p) + k(i + 1, j) * p) * (1 - q) + (k(i, j + 1) * (1 - p) + k(i + 1, j + 1) * p) * q; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4; d[o] = 255 * (at(x, y, 32) * .667 + at(x, y, 64) * .333); d[o + 1] = 255 * at((x + 97) % N, (y + 41) % N, 32); d[o + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; })();
const cu = {uN: {value: nT}, uT: {value: 0}, uSun: {value: view.sunDir}, uCov: {value: .4}, uLit: {value: new THREE.Color(1, 1, 1)}, uDark: {value: new THREE.Color(.5, .55, .62)}, uGlow: {value: new THREE.Color(1, .8, .5)}, uW: {value: new THREE.Vector2()}, uK: {value: 1}, uG: {value: 1}};
const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({transparent: true, depthWrite: false, side: THREE.BackSide, uniforms: cu,
  vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; gl_Position.z = p.w * .9999; }',
  fragmentShader: `uniform sampler2D uN; float cf(vec2 p) { p /= 32.; float w = texture2D(uN, p * .6).g; vec2 q = p + w * .034; return texture2D(uN, q).r * .53 + texture2D(uN, q * 4.1 + .3).r * .3 + texture2D(uN, q * 16.7 + .7).r * .17; }
uniform float uT, uCov, uK, uG; uniform vec3 uSun, uLit, uDark, uGlow; uniform vec2 uW; varying vec3 vD;
void main() { vec3 d = normalize(vD); float s = max(dot(d, uSun), 0.); vec3 c = uGlow * (pow(s, 9.) * .16 + pow(s, 90.) * .4 + pow(s, 900.) * .5) * uG; float a = 0.;
  if (d.y > .015) { vec2 p = d.xz / (d.y + .13) * 1.35 + uW; float e = 1. - uCov, w = cf(p), k = smoothstep(e, e + .2, w), w2 = cf(p + uSun.xz * .16);
    float sh = clamp(.62 + (w - w2) * 3.2 - k * .22, 0., 1.); vec3 cc = mix(uDark, uLit, sh) + uGlow * pow(s, 14.) * .35 * (1. - k * .6) * uG; a = k * smoothstep(.015, .16, d.y) * uK; c = mix(c, cc, a); }
  gl_FragColor = vec4(c, max(a, min(1., max(c.r, max(c.g, c.b))) * .7));
  #include <tonemapping_fragment>
  #include <encodings_fragment>
}`})); dome.frustumCulled = false; dome.renderOrder = -.5; view.scene.add(dome);
// ---------- the passing day ----------
let cyc = UP.ld('wreckworks3d.daycycle', false) === true, ph = +UP.ld('wreckworks3d.dayphase', .1) || .1, tick = 0, sT = 0; const LEN = 720;   // a day in seconds
const KEY = [[0, 'sunset'], [.07, 'day'], [.47, 'day'], [.55, 'sunset'], [.62, 'night'], [.94, 'night'], [1, 'sunset']];
function setPhase(p) {
  let i = 0; while (i < KEY.length - 2 && KEY[i + 1][0] <= p) i++; const [a, A] = KEY[i], [b, B] = KEY[i + 1], k = (p - a) / (b - a), night = p > .585 && p < .975, x = night ? (p - .585) / .39 : p >= .975 ? 0 : p / .585, el = night ? .3 + Math.sin(x * Math.PI) * .6 : .09 + Math.sin(x * Math.PI) * .85, az = -1.1 + x * 2.6;
  WorldSky.mix = {a: A, b: B, k: k * k * (3 - 2 * k), dir: [Math.cos(az) * .75, el, Math.sin(az) * .75]};
  const t = k < .5 ? A : B; view.setTime(t); view.tod = t;
}
const btn = document.createElement('button'); btn.className = 'btn'; btn.id = 'upCycle'; btn.textContent = 'Passing day'; btn.title = 'Day turns to sunset, night and dawn: a full day is 12 minutes';
$('sTod').appendChild(btn); const css = document.createElement('style'); css.textContent = '#sTod.cyc .btn.on { background: var(--panel2); color: inherit; border-color: var(--line); } #sTod.cyc #upCycle { background: var(--amber); color: var(--amber-ink); border-color: var(--amber); }'; document.head.appendChild(css);
const sync = () => $('sTod').classList.toggle('cyc', cyc); sync();
btn.onclick = e => { e.stopPropagation(); cyc = true; UP.sv('wreckworks3d.daycycle', true); sync(); tick = 0; UP.toast('A full day now takes 12 minutes'); };
$('sTod').addEventListener('click', e => { if (e.target === btn || !e.target.dataset.tod) return; if (cyc) { cyc = false; WorldSky.mix = null; UP.sv('wreckworks3d.daycycle', false); sync(); view.setTime(app.tod); } }, true);
UP.sky = {peek: () => ({cyc, ph, tod: app.tod}), back(o) { cyc = o.cyc; ph = o.ph; if (cyc) setPhase(ph); else { WorldSky.mix = null; view.setTime(app.tod); } }, phase(p) { cyc = p !== null; if (p === null) { WorldSky.mix = null; view.setTime(app.tod); } else { ph = p; setPhase(p); tick = .5; } }};
let key = '', T = 0;
Naval.on('view', (v, s, dt) => {
  const sc = W.SCENES[v.sceneKey] || {}, run = app.mode === 'run', pl = sc.planet; T += dt || 0;
  if (key !== v.sceneKey) { key = v.sceneKey; if (v.space) dress(v.env, 'world'); }
  if (v.space || sc.leo) v.scene.children.forEach(o => { if (o.isGroup && !dressed.has(o)) { dressed.add(o); if (o.children.some(c => c.userData.planet)) dress(o, 'world'); else dressed.delete(o); } });
  const sun = v.space ? v.sun.position.clone().sub(v.sun.target ? v.sun.target.position : new THREE.Vector3()).normalize() : v.sunDir;
  for (const m of live) { if (m.uniforms.uT) m.uniforms.uT.value = T; m.uniforms.uSun.value.copy(sun); }
  if (cyc && run && !v.space && !pl && !app.paused) { ph = (ph + dt / LEN) % 1; if ((tick -= dt) <= 0) { tick = .5; setPhase(ph); if ((sT += .5) > 10) { sT = 0; UP.sv('wreckworks3d.dayphase', +ph.toFixed(3)); } } }
  else if (WorldSky.mix && (v.space || pl || !run)) { WorldSky.mix = null; if (!v.space) v.setTime(app.tod); }
  const wx = v.weather || 'clear', night = v.tod === 'night', mx = WorldSky.mix, nk = mx ? (mx.a === 'night' ? 1 - mx.k : 0) + (mx.b === 'night' ? mx.k : 0) : night ? 1 : 0;
  // the old dots give way to the new sky wherever there's a dark one
  const dark = v.space || pl === 'moon' ? 1 : pl ? 0 : sc.world ? 0 : wx === 'clear' ? nk : 0; stars.visible = dark > .02 && run; stars.material.uniforms.uA.value = dark; if (v.space && v.skyMesh && v.skyMesh.isPoints) v.skyMesh.visible = !stars.visible; else if (v.stars && stars.visible) v.stars.visible = false;
  dome.visible = run && !v.space && !pl && !sc.world && !v._under && v.quality !== 'superlow';
  if (!dome.visible) return;
  cu.uT.value = T; const w = s && s.wind || [0, 0, 0]; cu.uW.value.x += dt * (.004 + w[0] * .0009); cu.uW.value.y += dt * w[2] * .0009;
  const cov = {clear: .49, rain: .72, storm: .8, snow: .68}[wx] || .49; cu.uCov.value += (cov - cu.uCov.value) * Math.min(1, dt * .7 || 1); cu.uG.value = wx === 'clear' ? 1 - nk * .8 : .12; cu.uK.value = .94;
  const f = v.scene.fog ? v.scene.fog.color : new THREE.Color(1, 1, 1), sn = v.sun.color, br = Math.min(1.25, v.sun.intensity * .72);
  cu.uLit.value.copy(sn).multiplyScalar(wx === 'clear' ? .25 + br * .8 : .42 * (1 - nk * .8)).lerp(f, .15); cu.uDark.value.copy(f).multiplyScalar(wx === 'clear' ? .62 : .4); cu.uGlow.value.copy(sn);
});
