// ======================= Naval: how the sea looks and sounds =======================
// The surface is one mesh centred on the camera whose vertex shader moves it exactly as Sea.h does. Everything already in the
// scene gets its under-water tint from a patch to three's fog shader code (so hulls, sea bed and wrecks fade into the water by
// how much water you look through). Foam and wakes are stamps drawn into a small top-down map that the surface reads.
// Spray and bubbles are one points cloud moved by its vertex shader. All sound is synthesised, like the engine's own.
const TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a), mix = (a, b, k) => a + (b - a) * k, sat = v => v < 0 ? 0 : v > 1 ? 1 : v;
const hyp = Math.hypot, sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// what each quality level gets
const QT = {
  high:     {q: 3, seg: 200, ring: 158, foam: 512, stamps: 420, parts: 3600, bed: 256, bedStep: 1.5, caus: 1, shafts: 14, snow: 600, fish: 120, kelp: 420, rock: 260, coral: 200, lids: 400, aniso: 8},
  medium:   {q: 2, seg: 136, ring: 104, foam: 256, stamps: 260, parts: 1900, bed: 192, bedStep: 2, caus: 1, shafts: 9, snow: 350, fish: 80, kelp: 240, rock: 150, coral: 110, lids: 300, aniso: 4},
  low:      {q: 1, seg: 84, ring: 68, foam: 256, stamps: 140, parts: 800, bed: 128, bedStep: 3, caus: 0, shafts: 0, snow: 160, fish: 40, kelp: 90, rock: 60, coral: 40, lids: 200, aniso: 2},
  superlow: {q: 0, seg: 52, ring: 44, foam: 128, stamps: 60, parts: 260, bed: 0, bedStep: 0, caus: 0, shafts: 0, snow: 60, fish: 0, kelp: 0, rock: 24, coral: 0, lids: 120, aniso: 1},
};
let Q = QT.high, qName = '';

// ---------- shader code shared by the surface, the scenery and the particles ----------
const f1 = v => { const s = (+v).toPrecision(8); return /[.e]/.test(s) ? s : s + '.'; }, v4 = a => 'vec4(' + a.map(f1).join(',') + ')';
const GL_SEA = `
const vec4 SKX = ${v4(Sea.W.map(w => w.kx))}, SKZ = ${v4(Sea.W.map(w => w.kz))}, SAM = ${v4(Sea.W.map(w => w.a))}, SLN = ${v4(Sea.W.map(w => TAU / hyp(w.kx, w.kz)))};
uniform vec4 uSeaA, uSeaPh, uSeaS, uSeaL;   // A: on, still level, wave height, depth of the camera (- above). S: colour of deep water, fade per metre. L: sun slope x z, light lost per metre, caustics
float seaH(vec2 q, vec4 am){ return dot(am * SAM, sin(SKX * q.x + SKZ * q.y + uSeaPh)); }   // q: metres from the camera
vec3 seaDeep(float dy){ return uSeaS.rgb * exp(-max(uSeaA.w, 0.) * uSeaL.z) * (dy > 0. ? 1. + .9 * dy : 1. + .55 * dy); }
`;
// plain objects, not THREE vectors: three copies vectors when it makes a material, and these must stay shared
const V4 = () => ({x: 0, y: 0, z: 0, w: 0}), G = {};
for (const k of ['uSeaA', 'uSeaPh', 'uSeaS', 'uSeaL', 'uSeaR', 'uSeaU', 'uSeaB', 'uSeaC']) G[k] = {value: V4()};
const set4 = (u, x, y, z, w) => { const v = u.value; v.x = x; v.y = y; v.z = z; v.w = w; };
{
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex += '\n#ifdef USE_FOG\n#define SEA_FOG\nvarying vec4 vSea; uniform vec4 uSeaR, uSeaU, uSeaB;\n' + GL_SEA + '#endif\n';
  C.fog_vertex += `
#ifdef SEA_FOG
{ vec3 sr = mvPosition.x * uSeaR.xyz + mvPosition.y * uSeaU.xyz + mvPosition.z * uSeaB.xyz;   // from the camera, world axes
  vSea = vec4(sr, uSeaA.x > .5 ? uSeaA.y + seaH(sr.xz, vec4(uSeaA.z)) - uSeaR.w - sr.y : -1.); }
#endif
`;
  C.fog_pars_fragment += '\n#ifdef USE_FOG\n#define SEA_FOG\nvarying vec4 vSea; uniform vec4 uSeaC;\n' + GL_SEA + `
// moving bright lines where the waves focus the sun
float seaCaus(vec2 p, float t){
  vec2 q = p * 1.25 + vec2(sin(p.y * .61 + t * .9), sin(p.x * .53 - t * .8)) * 1.1;
  float a = sin(q.x + sin(q.y * 1.3 + t)) + sin(q.y * 1.1 + sin(q.x * 1.7 - t * 1.2)), b = sin(q.x * 1.9 - q.y * 1.2 + t * 1.3) + sin(q.y * 2.1 + q.x * .9 - t);
  a = 1. - abs(a) * .5; b = 1. - abs(b) * .5; a *= a; b *= b; return a * a * a * 1.7 + b * b * b * .9;
}
#endif
`;
  // three adds fog last, after tone mapping, so all of this is in screen colours
  C.fog_fragment = `
#ifdef SEA_FOG
bool seaIn = false;
if (uSeaA.x > .5) {
  float dP = vSea.w, dC = uSeaA.w, sL = length(vSea.xyz), wet = 0.;   // wet: metres of water between here and the camera
  if (dC > 0.) { seaIn = true; wet = dP > 0. ? sL : sL * dC / max(dC - dP, .001); }
  else if (dP > 0.) wet = min(sL * dP / max(dP - dC, .001), dP * 2.2);
  if (wet > 0.) {
    if (uSeaL.w > .01 && dP > .05 && sL < 90.) gl_FragColor.rgb *= 1. + uSeaL.w * (seaCaus(vSea.xz + uSeaC.xy + uSeaL.xy * dP, uSeaC.z) - .42) * exp(-dP * .11) * smoothstep(0., .8, dP) * (1. - sL / 90.);
    gl_FragColor.rgb *= exp(-max(dP - max(dC, 0.), 0.) * uSeaL.z) * exp(-wet * vec3(.055, .008, .006));
    gl_FragColor.rgb = mix(seaDeep(vSea.y / max(sL, .01)), gl_FragColor.rgb, exp(-wet * uSeaS.w));
  }
}
if (!seaIn) {
#endif
` + C.fog_fragment + `
#ifdef SEA_FOG
}
#endif
`;
  for (const k in THREE.ShaderLib) { const L = THREE.ShaderLib[k]; if (L.uniforms && L.uniforms.fogColor) for (const u in G) L.uniforms[u] = {value: G[u].value}; }
}

// ---------- small textures made in code ----------
// R G: slope of small ripples, B: lace of bubbles, A: slow blotches. Tiles.
let detTex = null;
function detail() {
  if (detTex) return detTex;
  const N = 256, D = new Uint8Array(N * N * 4), sx = new Float32Array(N * N), sz = new Float32Array(N * N), lo = new Float32Array(N * N);
  let sd = 7; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const wave = (kx, kz, a, out, ox, oz) => {
    const p = R() * TAU, cx = new Float32Array(N), qx = new Float32Array(N); for (let i = 0; i < N; i++) { const t = kx * i / N * TAU + p; cx[i] = Math.cos(t); qx[i] = Math.sin(t); }
    for (let j = 0; j < N; j++) { const t = kz * j / N * TAU, c = Math.cos(t), s = Math.sin(t); for (let i = 0; i < N; i++) { const v = (cx[i] * c - qx[i] * s) * a, o = j * N + i; out[o] += v * ox; if (oz !== undefined) sz[o] += v * oz; } }
  };
  for (let n = 0; n < 46; n++) { const m = 2 + Math.pow(R(), 1.4) * 26, a = (R() - .5) * 2.5 + .5, kx = Math.round(Math.cos(a) * m), kz = Math.round(Math.sin(a) * m), l = hyp(kx, kz) || 1; wave(kx, kz, 1 / Math.pow(l, .35), sx, kx / l, kz / l); }
  for (let n = 0; n < 12; n++) wave(Math.round((R() - .5) * 7), Math.round((R() - .5) * 7), 1, lo, 1);
  // bubbles: distance to the nearest two of a wrapped set of points, at two sizes
  const lace = (n, seed) => {
    const P = new Float32Array(n * n * 2), out = new Float32Array(N * N); sd = seed; for (let i = 0; i < P.length; i++) P[i] = R();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = i / N * n, v = j / N * n, a = Math.floor(u), b = Math.floor(v); let d1 = 9, d2 = 9;
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const k = (((b + y) % n + n) % n * n + ((a + x) % n + n) % n) * 2, dx = a + x + P[k] - u, dy = b + y + P[k + 1] - v, d = dx * dx + dy * dy; if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
      out[j * N + i] = 1 - sat((Math.sqrt(d2) - Math.sqrt(d1)) * 1.7);
    }
    return out;
  };
  const l1 = lace(9, 11), l2 = lace(23, 5); let ms = 0; for (let i = 0; i < sx.length; i++) ms = Math.max(ms, Math.abs(sx[i]), Math.abs(sz[i]));
  for (let i = 0; i < N * N; i++) { const s = 1.5 / ms; D[i * 4] = 127.5 + 127.5 * Math.max(-1, Math.min(1, sx[i] * s)); D[i * 4 + 1] = 127.5 + 127.5 * Math.max(-1, Math.min(1, sz[i] * s)); D[i * 4 + 2] = 255 * sat(l1[i] * .62 + l2[i] * .38); D[i * 4 + 3] = 127.5 + 127.5 * Math.max(-1, Math.min(1, lo[i] / 5)); }
  const t = detTex = new THREE.DataTexture(D, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat); white.needsUpdate = true;
const black = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat); black.needsUpdate = true;

// ---------- how deep the water is ----------
// two maps of (still water level - sea bed), stored as a square root so the shallows get the detail: one of the whole place,
// one fine one that follows the camera a few rows at a time
const bed = {key: '', far: null, near: null, N: 0, step: 1, cx: 1e9, cz: 1e9, q: [], h: null, lvl: 0, farW: 1, ready: 0};
const encD = d => Math.round(255 * Math.sqrt(sat((d + 2) / 62)));
const lumTex = (N, wrap) => { const t = new THREE.DataTexture(new Uint8Array(N * N), N, N, THREE.LuminanceFormat); t.unpackAlignment = 1; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = wrap; t.needsUpdate = true; return t; };
function bedScene(key, sc) {
  if (bed.key === key) return; bed.key = key; if (bed.far) { bed.far.dispose(); bed.far = null; }
  bed.lvl = sc.water || 0; bed.cx = 1e9; bed.q = [];
  if (sc.world) { WorldGen.ensure(); bed.h = (x, z) => WorldGen.hRender(x, z); const C = WorldGen.coarse; bed.half = 1e9; bed.far = lumTex(C.n, THREE.ClampToEdgeWrapping); const D = bed.far.image.data; for (let i = 0; i < D.length; i++) D[i] = encD(bed.lvl - C.h[i]); bed.farW = C.step * (C.n - 1); bed.farN = C.n; }
  else { const T = TERRAINS[sc.terrain]; bed.h = (x, z) => T.h(x, z); const half = bed.half = key === 'ocean' ? 3200 : 900, W = half * 2, N = W / (half > 1000 ? 20 : 8) + 1 | 0; bed.far = lumTex(N, THREE.ClampToEdgeWrapping); const D = bed.far.image.data; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) D[j * N + i] = encD(bed.lvl - T.h(-W / 2 + i * W / (N - 1), -W / 2 + j * W / (N - 1))); bed.farW = W; bed.farN = N; }
}
function bedFollow(x, z, lvl, ms) {
  if (lvl !== bed.lvl2) { bed.lvl2 = lvl; bed.cx = 1e9; }
  if (bed.N !== Q.bed) { bed.N = Q.bed; bed.step = Q.bedStep; if (bed.near) bed.near.dispose(); bed.near = bed.N ? lumTex(bed.N, THREE.RepeatWrapping) : null; bed.cx = 1e9; }
  const N = bed.N; if (!N) return; const cx = Math.round(x / bed.step), cz = Math.round(z / bed.step), H = N / 2;
  if (cx !== bed.cx || cz !== bed.cz) {
    const dx = cx - bed.cx, dz = cz - bed.cz;
    if (Math.abs(dx) >= N || Math.abs(dz) >= N) { bed.q = []; for (let i = 0; i < N; i++) { const k = i & 1 ? (i + 1) >> 1 : -(i >> 1); bed.q.push([1, cz + k]); } bed.ready = 0; bed.all = N; }
    else {
      for (let k = 0; k < Math.abs(dx); k++) bed.q.push([0, dx > 0 ? cx + H - 1 - k : cx - H + k]);
      for (let k = 0; k < Math.abs(dz); k++) bed.q.push([1, dz > 0 ? cz + H - 1 - k : cz - H + k]);
    }
    bed.cx = cx; bed.cz = cz;
  }
  if (!bed.q.length) { bed.ready = 1; return; }
  const D = bed.near.image.data, t0 = performance.now(), s = bed.step, h = bed.h, md = v => ((v % N) + N) % N;
  while (bed.q.length && performance.now() - t0 < ms) {
    const [row, w] = bed.q.shift();
    if (row) { if (w < cz - H || w >= cz + H) continue; const o = md(w) * N; for (let i = cx - H; i < cx + H; i++) D[o + md(i)] = encD(lvl - h((i + .5) * s, (w + .5) * s)); }
    else { if (w < cx - H || w >= cx + H) continue; const o = md(w); for (let j = cz - H; j < cz + H; j++) D[md(j) * N + o] = encD(lvl - h((w + .5) * s, (j + .5) * s)); }
  }
  bed.near.needsUpdate = true;
}

// ---------- the foam map ----------
// R foam, G crests and B troughs of wakes (they bend the light), A oil. Redrawn each frame from stamps that carry their own
// birth time, so a wake costs nothing after it is laid.
const FM = {rt: null, n: 0, max: 0, cx: 0, cz: 0, R: 90};
const LIVE = 24;   // the first stamps are rewritten every frame (foam round hulls)
function foamInit() {
  if (FM.rt) { FM.rt.dispose(); FM.geo.dispose(); FM.mesh.material.dispose(); }
  FM.rt = new THREE.WebGLRenderTarget(Q.foam, Q.foam, {minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, generateMipmaps: false});
  FM.max = Q.stamps + LIVE; FM.n = 0; FM.live = 0;
  const g = FM.geo = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  FM.a = []; for (let k = 0; k < 3; k++) { const a = new THREE.InstancedBufferAttribute(new Float32Array(FM.max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('a' + k, a); FM.a.push(a); }
  for (let i = 0; i < FM.max; i++) { FM.a[1].array[i * 4] = -1e6; FM.a[1].array[i * 4 + 1] = 1; }
  g.instanceCount = FM.max;
  FM.u = {uC: {value: new THREE.Vector4()}, uT: {value: 0}, uDet: {value: detail()}};
  const m = new THREE.ShaderMaterial({uniforms: FM.u, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 a0, a1, a2; uniform vec4 uC; uniform float uT; varying vec4 vS, vD; varying vec2 vW;
void main(){
  float age = uT - a1.x, k = 1. - age / a1.y, ty = a1.z; vec2 d = a0.zw, n = vec2(-d.y, d.x), c = a0.xy; float w = a2.x, l = a2.y, g = a2.z;
  if (k <= 0. || age < 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
  if (ty < .5) w += g * (1. - exp(-age * .35)) * 2.8;                    // churned water behind a ship: spreads, slower and slower
  else if (ty < 1.5) { c += n * g * age; w *= 1. + age * .22; }          // the arm of a bow wave, moving out sideways
  else if (ty < 2.5) { }                                                 // foam against a hull
  else if (ty < 3.5) { w += g * sqrt(age) * 2.; l = w; }                 // a ring from a splash
  else { w += g * (1. - exp(-age * .8)); l = w; }                        // a patch (foam, or oil)
  vec2 p = c + d * position.x * l * .5 + n * position.y * w * .5; vW = p; vS = vec4(age, k, ty, a1.w); vD = vec4(position.xy, w, l);
  gl_Position = vec4((p - uC.xy) * uC.z, 0., 1.);
}`,
    fragmentShader: `uniform sampler2D uDet; varying vec4 vS, vD; varying vec2 vW;
void main(){
  float age = vS.x, k = vS.y, ty = vS.z, s = vS.w, f = 0., h = 0., oil = 0.; vec2 p = vD.xy; vec4 t = texture2D(uDet, vW * .021), t2 = texture2D(uDet, vW * .083 + .37);
  float n = t.a * .6 + t2.a * .4;
  if (ty < .5) { float e = abs(p.y) + (n - .5) * .5, al = 1. - p.x * p.x; f = (1. - smoothstep(.35, 1., e)) * al * k * k * (.62 + .5 * exp(-age * .8)) + smoothstep(.3, .72, e) * (1. - smoothstep(.72, 1., e)) * al * k * .32; h = (n - .5) * exp(-age * .4) * al * (1. - smoothstep(.5, 1., abs(p.y))) * 1.4; }
  else if (ty < 1.5) { float al = 1. - p.x * p.x, y = p.y + (n - .5) * .35; f = exp(-y * y * 14.) * al * k * k * (.35 + .65 * exp(-age * .55)); h = (exp(-y * y * 9.) - .75 * exp(-(y - .62) * (y - .62) * 9.) - .4 * exp(-(y + .62) * (y + .62) * 9.)) * al * k; }
  else if (ty < 2.5) { vec2 q = abs(p) * vec2(vD.w, vD.z) * .5 - vec2(vD.w, vD.z) * .5 + 1.5; float r = length(max(q, 0.)) + min(max(q.x, q.y), 0.); f = (1. - smoothstep(.1, 1.4, r + (n - .5) * 1.3)) * smoothstep(-1.5, -.3, r); h = f * .35; }
  else if (ty < 3.5) { float r = length(p), y = (r - .82) * vD.z * .5; f = exp(-y * y * 1.6) * k * k * step(r, 1.) * (.4 + n); h = (exp(-y * y * 1.2) - .8 * exp(-(y + 1.5) * (y + 1.5) * 1.2) + .5 * exp(-(y + 3.) * (y + 3.) * 1.2)) * k * step(r, 1.); }
  else if (ty < 4.5) { float r = length(p) + (n - .5) * .7; f = (1. - smoothstep(.45, 1., r)) * (k * k) * (.75 + .25 * exp(-age)); h = (t2.a - .5) * f; }
  else { float r = length(p) + (n - .5) * .8; oil = (1. - smoothstep(.55, 1., r)) * smoothstep(0., .25, k) * min(1., age * .5); }
  gl_FragColor = vec4(f * s, max(h, 0.) * s, max(-h, 0.) * s, oil * s);
}`});
  FM.mesh = new THREE.Mesh(g, m); FM.mesh.frustumCulled = false; FM.scene = new THREE.Scene(); FM.scene.add(FM.mesh); FM.cam = new THREE.Camera();
}
let clk = 0;   // seconds, stops when the game is paused: everything here ages by it
const wrA = (o, i, a, b, c, d) => { const A = o.array; i *= 4; A[i] = a; A[i + 1] = b; A[i + 2] = c; A[i + 3] = d; };
// type, place, direction it lies along, size across and along, how fast it spreads, seconds, strength
const ST = {churn: 0, arm: 1, hull: 2, ring: 3, patch: 4, oil: 5};
function putStamp(i, ty, x, z, dx, dz, w, l, g, life, str) { wrA(FM.a[0], i, x, z, dx, dz); wrA(FM.a[1], i, clk, life, ty, str); wrA(FM.a[2], i, w, l, g, 0); FM.dirty = true; }
function stamp(ty, x, z, dx, dz, w, l, g, life, str) { if (!FM.rt) return; putStamp(LIVE + FM.n, ty, x, z, dx, dz, w, l, g, life, str); FM.n = (FM.n + 1) % Q.stamps; }
const patch = (x, z, R, life, str) => stamp(ST.patch, x, z, 1, 0, R * .7, R * .7, R * 1.5, life, str), ring = (x, z, w, g, life, str) => stamp(ST.ring, x, z, 1, 0, w, w, g, life, str), oil = (x, z, R, life) => stamp(ST.oil, x, z, 1, 0, R * .3, R * .3, R * 1.8, life, 1);
function foamDraw(R, cx, cz, half) {
  const T = FM.rt.width, px = 2 * half / T; FM.R = half; FM.cx = Math.round(cx / px) * px; FM.cz = Math.round(cz / px) * px;
  FM.u.uC.value.set(FM.cx, FM.cz, 1 / half, 0); FM.u.uT.value = clk;
  if (FM.dirty) { for (const a of FM.a) a.needsUpdate = true; FM.dirty = false; }
  const old = R.getRenderTarget(), ac = R.autoClear, ca = R.getClearAlpha(), cc = R.getClearColor(_c1), ar = R.info.autoReset; R.info.autoReset = false;
  R.setRenderTarget(FM.rt); R.setClearColor(0, 0); R.autoClear = true; R.render(FM.scene, FM.cam); R.setRenderTarget(old); R.setClearColor(cc, ca); R.autoClear = ac; R.info.autoReset = ar;
}
const _c1 = new THREE.Color(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m1 = new THREE.Matrix4(), _q1 = new THREE.Quaternion(), _s1 = new THREE.Vector3();

// ---------- the surface ----------
const C3 = () => ({value: new THREE.Color()}), S = {
  uDet: {value: null}, uFoam: {value: black}, uBedN: {value: black}, uBedF: {value: black}, uSh: {value: white}, uShM: {value: new THREE.Matrix4()},
  uGrid: {value: new THREE.Vector4()}, uD1: {value: new THREE.Vector4()}, uD2: {value: new THREE.Vector4()}, uD3: {value: new THREE.Vector4()}, uFm: {value: new THREE.Vector4()}, uBn: {value: new THREE.Vector4()}, uBf: {value: new THREE.Vector4()},
  uK: {value: new THREE.Vector4()}, uK2: {value: new THREE.Vector4()}, uTop: C3(), uMid: C3(), uHor: C3(), uSun: {value: new THREE.Vector3()}, uSunC: C3(), uAmb: C3(), uFTint: C3(), uTeal: C3(),
  uCam: {value: new THREE.Vector3()}, uT: {value: 0}, uSpP: {value: [new THREE.Vector4(), new THREE.Vector4()]}, uSpD: {value: [new THREE.Vector4(), new THREE.Vector4()]}, uLake: {value: new THREE.Vector4(0, 0, 0, 0)}, uZm: {value: 1e9},
  uCurve: {value: 0}, fogColor: C3(), fogNear: {value: 1}, fogFar: {value: 1000},
};
for (const k of ['uSeaA', 'uSeaPh', 'uSeaS', 'uSeaL']) S[k] = G[k];
const SURF_V = `
#ifdef FARW
uniform float uCurve; varying vec3 vP; varying float vZ;
void main(){ vec3 w = (modelMatrix * vec4(position, 1.)).xyz; vP = w - cameraPosition; w.y -= uCurve * dot(vP.xz, vP.xz); vP.y = w.y - cameraPosition.y; vec4 mv = viewMatrix * vec4(w, 1.); vZ = -mv.z; gl_Position = projectionMatrix * mv; }
#else
uniform vec4 uGrid, uLv; uniform vec3 uCam; varying vec3 vP; varying float vZ;
${GL_SEA}
void main(){
  // rings round the camera, closer together near it, with most of the spokes in front
  float s = abs(position.x), F = 1.12, a = s < .66 ? s / .66 * F : F + (s - .66) / .34 * (3.14159265 - F), da = (s < .66 ? F / .66 : (3.14159265 - F) / .34) * position.z;
  float th = uGrid.z + sign(position.x) * a, r = uGrid.x * (exp(uGrid.y * min(position.y, RM)) - 1.), far = max(0., position.y - RM) / 8.; r += far * far * uGrid.w;   // the last few rings only reach for the horizon
  vec2 q = vec2(cos(th), sin(th)) * r;
  // a wave the mesh is too coarse for here is left to the shading
  vec4 am = uLv.y * (1. - smoothstep(SLN * .2, SLN * .45, vec4(far > 0. ? 1e3 : max(uGrid.y * (r + uGrid.x), r * da))));
  vP = vec3(q.x, uLv.x + seaH(q, am) - uCam.y, q.y);
  vec4 mv = viewMatrix * vec4(vP + cameraPosition, 1.); vZ = -mv.z; gl_Position = projectionMatrix * mv;
}
#endif`;
const SURF_F = `
uniform sampler2D uDet, uFoam, uBedN, uBedF, uSh; uniform mat4 uShM;
uniform vec4 uD1, uD2, uD3, uFm, uBn, uBf, uK, uK2, uLake, uLv; uniform vec3 uTop, uMid, uHor, uSun, uSunC, uAmb, uFTint, uTeal, uCam, fogColor; uniform float uT, fogNear, fogFar, uZm;
uniform vec4 uSpP[2], uSpD[2];
varying vec3 vP; varying float vZ;
${GL_SEA}
#include <packing>
vec3 sky(float y){ return y > .08 ? mix(uMid, uTop, min(1., (y - .08) / .6)) : mix(uHor, uMid, clamp((y + .05) / .13, 0., 1.)); }
vec3 disp(vec3 c){
#ifdef TONE_MAPPING
  c = toneMapping(c);
#endif
  return linearToOutputTexel(vec4(c, 1.)).rgb; }
float bedD(vec2 p){   // depth of still water here
  float a = texture2D(uBedF, p * uBf.z + uBf.xy).r;
#if QL > 0
  float k = smoothstep(.8, .95, max(abs(p.x), abs(p.y)) * uBn.w); if (k < 1.) a = mix(texture2D(uBedN, p * uBn.z + uBn.xy).r, a, k);
#endif
  return a * a * 62. - 2.; }
#if QL > 1
float shade(vec3 w){ vec4 c = uShM * vec4(w, 1.); c.xyz /= c.w; if (uK2.w < .5 || c.x < .01 || c.x > .99 || c.y < .01 || c.y > .99 || c.z > 1.) return 1.;
  float s = 0., z = c.z - .0015, o = 1.2 / 2048.; s += step(z, unpackRGBAToDepth(texture2D(uSh, c.xy + vec2(-o, -o)))); s += step(z, unpackRGBAToDepth(texture2D(uSh, c.xy + vec2(o, -o)))); s += step(z, unpackRGBAToDepth(texture2D(uSh, c.xy + vec2(-o, o)))); s += step(z, unpackRGBAToDepth(texture2D(uSh, c.xy + vec2(o, o)))); return s * .25; }
vec2 rings(vec2 p, float t){ vec2 o = vec2(0.); for (int i = 0; i < 2; i++) { vec2 g = p * (i == 0 ? 1.7 : 2.6) + float(i) * 7.3, c = floor(g); float h = fract(sin(dot(c, vec2(12.99, 78.23))) * 4375.5), a = fract(t * 1.3 + h); c = g - c - .5 + (vec2(fract(h * 17.), fract(h * 31.)) - .5) * .4; float r = length(c), d = (r - a * .45) * 22.; o += c / max(r, .02) * exp(-d * d * .5) * sin(d * 2.) * (1. - a); } return o; }
#endif
void main(){
  vec2 p = vP.xz, W = p + uCam.xz;
  if (uLake.z > 0.) { vec2 e = (W - uLake.xy) / uLake.zw; if (dot(e, e) > 1. || W.y > uZm) discard; }
  float dist = length(vP), oil = 0.; vec3 I = vP / dist, V = -I;
  float foot = dist * uK2.x / max(abs(V.y), .05);   // metres of sea in a pixel: smaller waves blur into roughness
  vec4 ph = SKX * p.x + SKZ * p.y + uSeaPh, ws = cos(ph) * SAM * uLv.y * (1. - smoothstep(SLN * .12, SLN * .5, vec4(foot)));
  vec2 sl = vec2(dot(ws, SKX), dot(ws, SKZ)); float hn = dot(sin(ph), SAM), hh = hn * uLv.y, st = uK.x;
  // ripples, with calmer and rougher patches
  float gust = .55 + texture2D(uDet, p * .0043 + uD3.zw).a * .9;
  vec2 d = texture2D(uDet, p * .043 + uD1.zw).rg - .5;
#if QL > 0
  d = d * 1.1 + (texture2D(uDet, p * .17 + uD1.xy).rg - .5) * (1. - smoothstep(60., 260., dist));
#endif
#if QL > 1
  d += (texture2D(uDet, p * .0131 + uD2.xy).rg - .5) * 1.1;
#endif
  vec4 fm = vec4(0.); vec2 fu = p * uFm.z + uFm.xy;
  { vec2 e = abs(fu - .5); float k = 1. - smoothstep(.44, .5, max(e.x, e.y)); if (k > 0.) { fm = texture2D(uFoam, fu) * k;
#if QL > 1
    float o = 1. / uK2.y; vec2 a = texture2D(uFoam, fu + vec2(o, 0.)).gb, b = texture2D(uFoam, fu + vec2(0., o)).gb; float h0 = fm.g - fm.b; d -= clamp(vec2(a.x - a.y - h0, b.x - b.y - h0) * uK2.z, -1., 1.) * k;
#endif
    oil = min(1., fm.a); } }
  d *= uK.y * gust * 2. * (1. - .75 * oil);
#if QL > 1
  if (uK.w > 0. && dist < 32.) d += rings(W, uT) * uK.w * (1. - dist / 32.);
#endif
  float rough = uK.y * .5 + smoothstep(20., 900., dist) * .12 + st * .05;
  vec3 N = normalize(vec3(-sl.x - d.x, 1., -sl.y - d.y));
  // foam: breaking crests, the shore, and what vessels leave
  float dep = bedD(p), wat = dep + hh, lace = texture2D(uDet, W * .11 + uD2.zw).b, lac2 = texture2D(uDet, W * .031 - uD2.zw).b;
  float crest = smoothstep(.34, .8, st) * smoothstep(.3, .95, hn + (gust - 1.) * .9 + (lac2 - .5) * .3);
  float shore = (1. - smoothstep(.05, .9 + .5 * st, wat)) * .85 + (1. - smoothstep(.6, 3., wat)) * smoothstep(.45, 1., sin(wat * 3.4 + uT * 1.1 + gust * 5.)) * .55;
  float m = min(1.15, crest + shore * smoothstep(-.6, .0, wat) + fm.r), foam = sat01(smoothstep(.02, .42, m + (lace * .62 + lac2 * .38) * .95 - .98) * .92 + max(m - .75, 0.) * .5) * (1. - smoothstep(500., 1500., dist) * .6);
  float fogK = smoothstep(fogNear, fogFar, vZ); vec3 L = uSun;
  float sh = 1.;
#if QL > 1
  if (dist < 90.) sh = shade(vP + cameraPosition);
#endif
  vec3 fcol = uFTint * (uAmb + uSunC * .32 * max(dot(N, L), 0.) * sh);
  if (uSeaA.w > 0. && uLv.w > .5) {
    // from below: the whole sky squeezed into a bright round window, and a mirror of the deep outside it
    vec3 n = normalize(vec3(-sl.x - d.x * .7, 1., -sl.y - d.y * .7)); float ci = max(dot(I, n), .001), k = 1. - 1.777 * (1. - ci * ci);
    vec3 T = 1.333 * I + (sqrt(max(k, 0.)) - 1.333 * ci) * n; float win = smoothstep(0., .09, k), F = win > 0. ? .02 + .98 * pow(1. - sqrt(max(k, 0.)), 5.) : 1.; win *= 1. - F;
    vec3 rf = reflect(I, n), mir = seaDeep(min(rf.y, 0.)) * 1.12, up = sky(max(T.y, .02)) * 1.9 + uSunC * .12; float sd = max(dot(T, L), 0.); up += uSunC * (pow(sd, 350.) * 6. + pow(sd, 24.) * .35) * sh;
    vec3 c = mix(mir, disp(up), win); c = mix(c, disp(fcol * .55) , foam * .75); c *= 1. - .35 * foam;
    c = mix(c, c * vec3(.75, 1., 1.), .5); float a = mix(1., .86, win * (1. - foam));
    gl_FragColor = vec4(mix(seaDeep(I.y), c, exp(-dist * uSeaS.w)), mix(1., a, exp(-dist * uSeaS.w)));
    return;
  }
  float NV = max(dot(N, V), .02), F = .02 + .98 * pow(1. - NV, 5.) / (1. + 9. * rough * smoothstep(.5, .0, NV));
  vec3 R = reflect(I, N); R.y = abs(R.y) + rough * .35; vec3 rc = sky(R.y);
  if (oil > .01) rc *= mix(vec3(1.), .7 + .75 * cos(vec3(0., 2.1, 4.2) + oil * 7. + NV * 9. + gust * 6.), oil * .8);
  // sun glitter
  vec3 H = normalize(V + L); float NH = max(dot(N, H), 0.), a2 = rough * rough * .5 + .0012, dn = NH * NH * (a2 - 1.) + 1., sp = min(a2 / (3.1416 * dn * dn), 60.) * (.02 + .98 * pow(1. - max(dot(V, H), 0.), 5.)) / max(4. * NV, .35) * smoothstep(-.02, .1, L.y);
  vec3 spc = uSunC * sp * sh;
#if QL > 1
  for (int i = 0; i < 2; i++) if (uSpP[i].w > 0.) { vec3 l = uSpP[i].xyz - vP; float dl = length(l); l /= dl; float cs = dot(-l, uSpD[i].xyz), k = smoothstep(uSpD[i].w, uSpD[i].w + .06, cs) * uSpP[i].w * pow(max(1. - dl / 90., 0.), 1.4); if (k > 0.) { vec3 hv = normalize(V + l); float nh = max(dot(N, hv), 0.); spc += vec3(1., .94, .8) * k * pow(nh, 90.) * 1.2; fcol += vec3(1., .94, .8) * k * .45 * max(l.y + .2, 0.); rc += vec3(.10, .2, .2) * k; } }
#endif
  // light coming through the thin top of a wave
  float thin = smoothstep(.15, 1., hn) * smoothstep(.12, .5, uLv.y) + fm.g * .35, thru = thin * (.22 + .9 * pow(max(dot(I, normalize(vec3(L.x, .12, L.z))), 0.), 3.)) * (1. - st * .45);
  vec3 body = seaDeep(I.y) * (.86 + .5 * dot(N.xz, L.xz) + .1 * hn) + uTeal * thru;
  // the water's own colour: what is under it already carries it, so only where nothing is drawn underneath, or for murk
  float ab = max(.1 + .5 * st + thru * .8, mix(smoothstep(110., 340., dist), 1., smoothstep(885., 900., max(abs(W.x), abs(W.y)) * uK.z)) * (1. - exp(-max(wat, 0.) * uSeaS.w * 2.2))); ab = sat01(ab * smoothstep(-.02, .5, wat)); ab = max(ab, .45 * oil);
#ifdef FARW
  ab = 1.;
#endif
  float sl2 = sat01(dot(spc, vec3(.4))), aL = 1. - (1. - F) * (1. - foam) * (1. - sl2);
  vec3 lin = (mix(rc * F, fcol, foam) + spc * (1. - .8 * foam)) / max(mix(F, 1., foam) + sl2 * (1. - foam) * .5, .02), c = disp(lin); float a = aL + ab * (1. - aL);
  c = (c * aL + body * ab * (1. - aL)) / max(a, .001);
  gl_FragColor = vec4(mix(c, fogColor, fogK), max(a, fogK));
#ifdef FARW
  gl_FragColor.a = 1.;
#endif
}`.replace('void main(){', 'float sat01(float v){ return clamp(v, 0., 1.); }\nvoid main(){');
const O = {on: false, mats: {}, geo: null};
function surfGeo(seg, ring) {
  const P = new Float32Array((seg + 1) * (ring + 1) * 3), I = new Uint32Array(seg * ring * 6); let o = 0;
  for (let j = 0; j <= ring; j++) for (let i = 0; i <= seg; i++) { P[o++] = i / seg * 2 - 1; P[o++] = j; P[o++] = 2 / seg; }
  o = 0; for (let j = 0; j < ring; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; I[o++] = a; I[o++] = a + 1; I[o++] = b; I[o++] = b; I[o++] = a + 1; I[o++] = b + 1; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
}
function surfMat(far, extra) {
  const u = Object.assign({}, S, {uLv: {value: new THREE.Vector4()}}, extra || {}), d = {QL: Q.q, RM: f1(Q.ring - 8)}; if (far) d.FARW = 1;
  return new THREE.ShaderMaterial({uniforms: u, defines: d, vertexShader: SURF_V, fragmentShader: SURF_F, transparent: !far, side: THREE.DoubleSide, fog: true});
}

// ---------- spray and bubbles ----------
// each point knows where and when it started; the vertex shader works out where it is now
const K = {spray: 0, mist: 1, bubble: 2}, PT = {n: 0};
function partsInit() {
  if (PT.geo) { PT.geo.dispose(); for (const m of PT.pts) { m.material.dispose(); O.grp.remove(m); } }
  const n = PT.cap = Q.parts, g = PT.geo = new THREE.BufferGeometry(); PT.n = 0; PT.lo = 1e9; PT.hi = -1;
  PT.a = ['position', 'vel', 'inf'].map((k, i) => { const w = i === 2 ? 4 : 3, a = new THREE.BufferAttribute(new Float32Array(n * w), w); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; });
  for (let i = 0; i < n; i++) { PT.a[2].array[i * 4] = -1e6; PT.a[2].array[i * 4 + 1] = 1; }
  PT.u = {uT: {value: 0}, uSc: {value: 600}, uG: {value: 9.81}, uW: {value: new THREE.Vector3()}, uLit: S.uLit, uDet: S.uDet, uCam: S.uCam, fogColor: C3(), fogNear: {value: 1}, fogFar: {value: 1e3}}; for (const k of ['uSeaA', 'uSeaPh', 'uSeaS', 'uSeaL']) PT.u[k] = G[k];
  PT.pts = [0, 1].map(bub => {
    const m = new THREE.ShaderMaterial({uniforms: PT.u, defines: {BUB: bub}, transparent: true, depthWrite: false, fog: true, vertexShader: `attribute vec3 vel; attribute vec4 inf; uniform float uT, uSc, uG; uniform vec3 uW, uCam; varying vec4 vC; varying vec2 vR; varying vec3 vI; ${GL_SEA}
void main(){
  float t = uT - inf.x, k = 1. - t / inf.y, kd = inf.w; gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 1.;
  if (t < 0. || k <= 0.) return; bool isB = kd > 1.5; if (isB != (BUB == 1)) return;
  float dr = isB ? 2.2 : kd > .5 ? 1.3 : .35, e = (1. - exp(-dr * t)) / dr, sz = inf.z, a; vec3 p = position + vel * e;
  if (isB) { p.y += (1.1 + sz * 3.) * (t - (1. - exp(-3. * t)) / 3.); p.xz += vec2(sin(t * 5. + position.x * 9.), cos(t * 4.3 + position.z * 9.)) * .06 * min(t, 2.); a = .55 * min(1., k * 4.); sz *= 1. + t * .08; }
  else if (kd > .5) { p += uW * (t - e) * .7; p.y -= uG * .05 * t * t; a = .34 * k * min(1., t * 9.); sz *= 1.5 + 2.2 * (1. - k); }
  else { p.y -= .5 * uG * t * t * (1. - .1 * min(t, 3.)); a = .9 * min(1., k * 2.5); sz *= 1. + t * .9; }
  vec3 q = p - uCam; float s = uSeaA.y + seaH(q.xz, vec4(uSeaA.z)) - p.y;   // metres under the surface
  a *= isB ? smoothstep(.0, .25, s) : smoothstep(.35, -.05, s);
  if (a < .01) return;
  vec4 mv = viewMatrix * vec4(q + cameraPosition, 1.); float px = sz * uSc / max(-mv.z, .05); a *= min(1., px); a *= smoothstep(.2, 1.4, -mv.z);
  gl_PointSize = clamp(px, 1., 220.); gl_Position = projectionMatrix * mv; vC = vec4(kd, k, -mv.z, a); vR = vec2(fract(inf.x * 7.13), fract(position.x * 3.7 + position.z)); vI = q;
}`, fragmentShader: `uniform vec3 uLit, fogColor; uniform float fogNear, fogFar; uniform sampler2D uDet; varying vec4 vC; varying vec2 vR; varying vec3 vI; ${GL_SEA}
void main(){
  vec2 u = gl_PointCoord - .5; float r = length(u) * 2., a; vec3 c;
#if BUB == 1
  a = smoothstep(1., .8, r) * (.35 + .65 * smoothstep(.3, .95, r)) + smoothstep(.3, .0, length(u - vec2(-.16, -.18)) * 2.) * .7; c = min(uSeaS.rgb * exp(-uSeaA.w * uSeaL.z * step(0., uSeaA.w)) * 1.9 + uLit * .3 * exp(-max(uSeaA.w, 0.) * .05), vec3(1.));
#else
  float n = texture2D(uDet, gl_PointCoord * (vC.x > .5 ? .22 : .13) + vR).b, m = texture2D(uDet, gl_PointCoord * .06 + vR.yx).a; a = smoothstep(1., .1, r + (m - .5) * .5) * (vC.x > .5 ? .5 + .5 * m : smoothstep(.25, .7, n + (1. - r) * .5)); c = uLit * (.86 + .18 * (.5 - u.y));
#endif
  a *= vC.w; if (a < .004) discard;
  if (uSeaA.w > 0.) { float L = length(vI); c = mix(seaDeep(vI.y / max(L, .01)), c, exp(-L * uSeaS.w)); a *= exp(-L * uSeaS.w * .6); } else { float f = smoothstep(fogNear, fogFar, vC.z); c = mix(c, fogColor, f); a *= 1. - f; }
  gl_FragColor = vec4(c, a);
}`});
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = bub ? 1 : 3; O.grp.add(p); return p;
  });
}
S.uLit = {value: new THREE.Color(1, 1, 1)};
function bit(kind, x, y, z, vx, vy, vz, size, life) {
  if (!PT.geo) return; const i = PT.n; PT.n = (i + 1) % PT.cap; const [p, v, f] = PT.a; p.array[i * 3] = x; p.array[i * 3 + 1] = y; p.array[i * 3 + 2] = z; v.array[i * 3] = vx; v.array[i * 3 + 1] = vy; v.array[i * 3 + 2] = vz;
  f.array[i * 4] = clk; f.array[i * 4 + 1] = life; f.array[i * 4 + 2] = size; f.array[i * 4 + 3] = kind; if (i < PT.lo) PT.lo = i; if (i > PT.hi) PT.hi = i; PT.last = Math.max(PT.last || 0, clk + life);
}
function partsPush() {
  if (PT.hi < 0) return; const n = PT.hi - PT.lo + 1;
  for (const a of PT.a) { a.updateRange.offset = PT.lo * a.itemSize; a.updateRange.count = n * a.itemSize; a.needsUpdate = true; } PT.lo = 1e9; PT.hi = -1;
}
// how many to make: fewer on slow machines, far away, or when the pool is small
let camP = new THREE.Vector3();
const share = (n, x, z) => { const d = hyp(x - camP.x, z - camP.z); return Math.round(n * (Q.parts / 3600 * .7 + .3 * Math.min(1, Q.parts / 1500)) / (1 + Math.max(0, d - 60) / 140) + Math.random() * .99); };
// something hits the water. s: about how big a hole it makes (metres), v: how hard (m/s)
function splash(sim, x, z, s, v, vx, vz) {
  const y = sim.seaAt(x, z); if (!(y > -1e8)) return; s = Math.min(s, 9); v = Math.min(v, 30); const h = Math.sqrt(2 * sim.g * Math.min(16, .5 + s * 1.1 + v * .16)); vx = (vx || 0) * .15; vz = (vz || 0) * .15;
  for (let k = share(5 + s * 15, x, z); k > 0; k--) { const a = Math.random() * TAU, c = Math.random(), r = s * .5 * c; bit(K.spray, x + Math.cos(a) * r, y + .05, z + Math.sin(a) * r, Math.cos(a) * (1 + c) * h * .22 + vx, h * (.35 + .75 * Math.random() * (1.1 - c * .5)), Math.sin(a) * (1 + c) * h * .22 + vz, .12 + s * .13 * Math.random() + .05, 2.4); }
  if (s > .7) for (let k = share(s * 5, x, z); k > 0; k--) { const a = Math.random() * TAU; bit(K.mist, x + Math.cos(a) * s * .4, y + .2, z + Math.sin(a) * s * .4, Math.cos(a) * s * .6, h * .45 * Math.random(), Math.sin(a) * s * .6, s * .45, 1.2 + Math.random()); }
  if (s > .5) for (let k = share(s * 8, x, z); k > 0; k--) bit(K.bubble, x + rnd(-s, s) * .4, y - rnd(.4, 1 + s * .8), z + rnd(-s, s) * .4, rnd(-1, 1), -rnd(0, 3), rnd(-1, 1), rnd(.05, .2), rnd(1.5, 4));
  ring(x, z, s * .8, 1.2 + s * .4, 2 + s * .5, Math.min(1, .35 + s * .15)); if (s > .5) patch(x, z, s * 1.1, 3 + s, Math.min(.95, .4 + s * .14));
}
// a blast at or under the surface (the torpedo module draws the water of its own)
function column(sim, x, z, R, depth) {
  const y = sim.seaAt(x, z), k0 = 1 / (1 + depth / 14), H = clamp(R * 2.4, 5, 30) * k0, h = Math.sqrt(2 * sim.g * H);
  for (let k = share(R * 26, x, z); k > 0; k--) { const a = Math.random() * TAU, c = Math.sqrt(Math.random()), u = Math.pow(Math.random(), .6); bit(K.spray, x + Math.cos(a) * R * .2 * c, y, z + Math.sin(a) * R * .2 * c, Math.cos(a) * c * (1 + (1 - u) * R * .6), h * (.25 + .8 * u), Math.sin(a) * c * (1 + (1 - u) * R * .6), .4 + Math.random() * R * .14, 5); }
  for (let k = share(R * 9, x, z); k > 0; k--) { const a = Math.random() * TAU; bit(K.mist, x + Math.cos(a) * R * .2, y + Math.random() * H * .3, z + Math.sin(a) * R * .2, Math.cos(a) * R * .3, h * .6 * Math.random(), Math.sin(a) * R * .3, R * .3, 2 + Math.random() * 2); }
  blastFoam(x, z, R, depth);
}
function blastFoam(x, z, R, depth) { const k = 1 / (1 + depth / 25); patch(x, z, R * 1.5, 14, .95 * k); patch(x + rnd(-R, R) * .4, z + rnd(-R, R) * .4, R * .9, 22, .7 * k); ring(x, z, R * .7, R * .55, 4.5, k); }

// ---------- under water: the blue all round, shafts of light, drifting specks ----------
const UW = {};
function underInit() {
  if (!UW.dome) {
    const m = new THREE.ShaderMaterial({uniforms: Object.assign({}, G), side: THREE.BackSide, depthWrite: true, vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 vD; ${GL_SEA} void main(){ vec3 d = normalize(vD); gl_FragColor = vec4(seaDeep(d.y) + (fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 4375.5) - .5) / 255., 1.); }`});
    UW.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), m); UW.dome.frustumCulled = false; UW.dome.renderOrder = -1; UW.dome.visible = false; O.grp.add(UW.dome);
  }
  for (const k of ['shafts', 'snow']) if (UW[k]) { UW[k].geometry.dispose(); UW[k].material.dispose(); O.grp.remove(UW[k]); UW[k] = null; }
  if (Q.shafts) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const s = new Float32Array(Q.shafts * 4); for (let i = 0; i < s.length; i++) s[i] = Math.random(); g.setAttribute('sd', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = Q.shafts;
    UW.shafts = new THREE.Mesh(g, new THREE.ShaderMaterial({uniforms: Object.assign({uT: S.uT, uSun: S.uSun, uCam: S.uCam, uSunC: S.uSunC, uStr: {value: 1}}, {uSeaA: G.uSeaA, uSeaPh: G.uSeaPh, uSeaS: G.uSeaS, uSeaL: G.uSeaL}), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 sd; uniform float uT; uniform vec3 uSun, uCam; varying vec2 vU; varying float vA; ${GL_SEA}
void main(){ vec2 b = (fract(sd.xy + -uCam.xz / 56.) - .5) * 56.; vec3 d = normalize(vec3(uSun.x * .7, max(uSun.y, .35), uSun.z * .7)), top = vec3(b.x, uSeaA.w + uSeaA.z, b.y), p = top - d * position.y * (22. + 20. * sd.z);
  vec3 s = normalize(cross(d, normalize(p + vec3(.001)))); p += s * position.x * (.25 + .8 * sd.w) * (.6 + position.y); vU = position.xy; float r = length(b);
  vA = (.5 + .5 * sin(uT * (.35 + sd.z * .5) + sd.w * 40.)) * smoothstep(28., 17., r) * smoothstep(4., 11., r); gl_Position = projectionMatrix * viewMatrix * vec4(p + cameraPosition, 1.); }`,
      fragmentShader: `uniform vec3 uSunC; uniform float uStr; varying vec2 vU; varying float vA; ${GL_SEA} void main(){ float x = 1. - vU.x * vU.x; float a = x * x * smoothstep(0., .06, vU.y) * pow(1. - vU.y, 1.5) * vA * uStr * exp(-max(uSeaA.w, 0.) * .05); gl_FragColor = vec4((uSeaS.rgb * .7 + vec3(.05, .09, .08)) * a, 1.); }`}));
    UW.shafts.frustumCulled = false; UW.shafts.renderOrder = 5; O.grp.add(UW.shafts);
  }
  const n = Q.snow, p = new Float32Array(n * 3); for (let i = 0; i < p.length; i++) p[i] = Math.random(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  UW.snow = new THREE.Points(g, new THREE.ShaderMaterial({uniforms: Object.assign({uT: S.uT, uSc: PT.u.uSc, uCam: S.uCam}, {uSeaA: G.uSeaA, uSeaPh: G.uSeaPh, uSeaS: G.uSeaS, uSeaL: G.uSeaL}), transparent: true, depthWrite: false,
    vertexShader: `uniform float uT, uSc; uniform vec3 uCam; varying float vA; ${GL_SEA} void main(){ vec3 q = fract(position + (vec3(sin(uT * .13 + position.z * 20.) * .7 + uT * .08, -uT * .12, cos(uT * .11 + position.x * 20.) * .7) - uCam) / 26.) * 26. - 13.; vec4 mv = viewMatrix * vec4(q + cameraPosition, 1.); float s = (.018 + .03 * fract(position.x * 91.)) * uSc / max(-mv.z, .1); vA = min(1., s) * smoothstep(13., 6., length(q)) * smoothstep(.3, 1.2, -mv.z) * step(q.y, uSeaA.w); gl_PointSize = clamp(s, 1., 9.); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vA; ${GL_SEA} void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(uSeaS.rgb * exp(-max(uSeaA.w, 0.) * uSeaL.z) * 1.7 + .06, vA * .6 * smoothstep(1., .3, r)); }`}));
  UW.snow.frustumCulled = false; UW.snow.renderOrder = 5; O.grp.add(UW.snow);
}

// ---------- dry inside ----------
// An open boat has air in it below the waterline, so the sea must not be drawn there: squares just above the water inside the
// hull are written to the depth buffer only, before the sea is drawn.
const DRY = {map: new WeakMap()};
function dryInit() {
  if (DRY.mesh) { DRY.mesh.geometry.dispose(); DRY.mesh.material.dispose(); O.grp.remove(DRY.mesh); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, -.5, .5, 0, -.5, .5, 0, .5, -.5, 0, .5], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  DRY.a = new THREE.InstancedBufferAttribute(new Float32Array(Q.lids * 4), 4); DRY.a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('a', DRY.a); g.instanceCount = 0;
  DRY.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({uniforms: {uSeaA: G.uSeaA, uSeaPh: G.uSeaPh, uSeaS: G.uSeaS, uSeaL: G.uSeaL, uCam: S.uCam}, transparent: true, colorWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute vec4 a; uniform vec3 uCam; ${GL_SEA} void main(){ vec2 w = a.xy + vec2(a.z * position.x - a.w * position.z, a.w * position.x + a.z * position.z), q = w - uCam.xz; gl_Position = projectionMatrix * viewMatrix * vec4(w.x, uSeaA.y + seaH(q, vec4(uSeaA.z)) + .05, w.y, 1.); }`,
    fragmentShader: 'void main(){ gl_FragColor = vec4(0.); }'}));
  DRY.mesh.frustumCulled = false; DRY.mesh.renderOrder = 1.5; O.grp.add(DRY.mesh);
}
// the empty cells of a build that have floor under them and wall all round: [neighbour block below, how far above it]
function dryCells(sim, Sx) {
  const live = Sx.blocks.filter(b => !sim.blocks[b].dead), c = DRY.map.get(Sx); if (c && c.n === live.length) return c.L;
  const at = new Map(), key = (i, j, k) => (i + 512) * 1048576 + (j + 512) * 1024 + k + 512; let i0 = 1e9, i1 = -1e9, j0 = 1e9, j1 = -1e9, k0 = 1e9, k1 = -1e9;
  for (const b of live) { const B = sim.blocks[b]; if (B.gi === undefined || !B.aero || B.bt.thin) continue; at.set(key(B.gi, B.gj, B.gk), b); if (B.gi < i0) i0 = B.gi; if (B.gi > i1) i1 = B.gi; if (B.gj < j0) j0 = B.gj; if (B.gj > j1) j1 = B.gj; if (B.gk < k0) k0 = B.gk; if (B.gk > k1) k1 = B.gk; }
  const L = [], w = i1 - i0 + 3, d = k1 - k0 + 3;
  if (at.size > 8 && w * d < 20000) for (let j = j0 + 1; j <= j1; j++) {
    const out = new Uint8Array(w * d), q = [0]; out[0] = 1;
    while (q.length) { const o = q.pop(), i = o % w, k = (o / w) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, z = k + b; if (x < 0 || z < 0 || x >= w || z >= d) continue; const n = z * w + x; if (!out[n] && !at.has(key(x + i0 - 1, j, z + k0 - 1))) { out[n] = 1; q.push(n); } } }
    for (let k = 1; k < d - 1; k++) for (let i = 1; i < w - 1; i++) { if (out[k * w + i] || at.has(key(i + i0 - 1, j, k + k0 - 1))) continue; for (let y = 1; j - y >= j0; y++) { const f = at.get(key(i + i0 - 1, j - y, k + k0 - 1)); if (f !== undefined) { L.push([f, y]); break; } } }
  }
  DRY.map.set(Sx, {n: live.length, L}); return L;
}
function dryDraw(sim, vs) {
  const A = DRY.a.array; let n = 0;
  if (!O.under) for (const Sx of vs) {
    if (sim.structs[Sx.id] !== Sx) continue;   // left over from the world before a reset
    const o = Naval.body(sim, Sx.id); if (!o || hyp(o.c[0] - camP.x, o.c[2] - camP.z) > 260 || o.lo > sim.water + 4 || o.hi < sim.water - 3) continue;
    for (const [f, up] of dryCells(sim, Sx)) {
      if (n >= Q.lids) break; const B = sim.blocks[f]; if (B.dead || (B.flood || 0) > .55) continue; sim.basis(f); const X = sim.bax, k = f * 9, c = f * 3, uy = X[k + 4]; if (uy < .5) continue;
      const x = sim.bc[c] + X[k + 3] * up, y = sim.bc[c + 1] + uy * up, z = sim.bc[c + 2] + X[k + 5] * up, s = sim.seaAt(x, z); if (Math.abs(s - y) > .62) continue;
      const l = hyp(X[k], X[k + 2]) || 1; A[n * 4] = x; A[n * 4 + 1] = z; A[n * 4 + 2] = X[k] / l * 1.04; A[n * 4 + 3] = X[k + 2] / l * 1.04; n++;
    }
  }
  DRY.mesh.geometry.instanceCount = n; DRY.mesh.visible = n > 0; if (n) DRY.a.needsUpdate = true;
}

// ---------- the sea bed close by: rocks, kelp, coral, and fish ----------
const BD = {x: 1e9, z: 1e9}, hsh = (i, j, s) => { let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function geoOf(tris, cols) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3)); if (cols) g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.computeVertexNormals(); return g; }
function kelpGeo() {
  // a few long blades from one root, 1 m tall (stretched to size), browner at the foot
  const P = [], C = [], blade = (a, lean, w, h) => { const n = 7, pt = t => [Math.cos(a) * (lean * t * t + .02), h * t, Math.sin(a) * (lean * t * t + .02)], sx = -Math.sin(a), sz = Math.cos(a);
    for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n, p = pt(t0), q = pt(t1), w0 = w * (.35 + Math.sin(Math.PI * Math.min(1, t0 * 1.05 + .1))) * (1 - t0 * .5), w1 = i === n - 1 ? 0 : w * (.35 + Math.sin(Math.PI * Math.min(1, t1 * 1.05 + .1))) * (1 - t1 * .5), j = i & 1 ? .02 : -.02;
      const A = [p[0] - sx * w0, p[1], p[2] - sz * w0], B = [p[0] + sx * w0, p[1], p[2] + sz * w0], D = [q[0] - sx * w1 + j, q[1], q[2] - sz * w1], E = [q[0] + sx * w1 + j, q[1], q[2] + sz * w1]; P.push(...A, ...B, ...E, ...A, ...E, ...D);
      const c = t => [.62 + .3 * t, .55 + .5 * t, .14 + .12 * t]; C.push(...c(t0), ...c(t0), ...c(t1), ...c(t0), ...c(t1), ...c(t1)); } };
  for (let k = 0; k < 5; k++) blade(k * 1.257 + .3, .10 + .05 * (k % 3), .035 + .008 * (k % 2), .72 + .07 * k); return geoOf(P, C);
}
function coralGeo() {
  const P = [], cone = (x, y, z, dx, dy, dz, r, l, d) => { const n = 5, ax = Math.abs(dy) > .9 ? [1, 0, 0] : [0, 1, 0], u = v3n([dy * ax[2] - dz * ax[1], dz * ax[0] - dx * ax[2], dx * ax[1] - dy * ax[0]]), v = [dy * u[2] - dz * u[1], dz * u[0] - dx * u[2], dx * u[1] - dy * u[0]], e = [x + dx * l, y + dy * l, z + dz * l], R = (k, q, o) => { const a = k / n * TAU; return [o[0] + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * q, o[1] + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * q, o[2] + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * q]; };
    for (let k = 0; k < n; k++) { const a = R(k, r, [x, y, z]), b = R(k + 1, r, [x, y, z]), c = R(k, r * .6, e), f = R(k + 1, r * .6, e); P.push(...a, ...c, ...b, ...b, ...c, ...f, ...c, e[0] + dx * r * .5, e[1] + dy * r * .5, e[2] + dz * r * .5, ...f); }
    if (d) for (let k = 0; k < 3; k++) { const a = k * 2.1 + d + x * 3, q = v3n([dx + Math.cos(a) * .75, dy + .15, dz + Math.sin(a) * .75]); cone(e[0], e[1], e[2], q[0], q[1], q[2], r * .62, l * .72, d - 1); } };
  cone(0, -.1, 0, 0, 1, 0, .13, .4, 2); return geoOf(P);
}
function rockGeo() { const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + .22 * Math.sin(x * 3.1 + z * 2.3) * Math.cos(y * 2.7 + x) + .1 * Math.sin(z * 6 + y * 4); p.setXYZ(i, x * k, y * k * .7, z * k); } g.computeVertexNormals(); return g; }
function fishGeo() {   // nose along +x, .5 m long
  const P = [], R = [[.25, 0, 0], [.14, .055, .03], [0, .085, .042], [-.12, .045, .02], [-.19, .015, .006]], ring = ([x, h, w]) => [[x, h, 0], [x, 0, w], [x, -h * .9, 0], [x, 0, -w]];
  for (let i = 0; i + 1 < R.length; i++) { const a = ring(R[i]), b = ring(R[i + 1]); for (let k = 0; k < 4; k++) { const l = (k + 1) & 3; P.push(...a[k], ...b[k], ...a[l], ...a[l], ...b[k], ...b[l]); } }
  for (const s of [1, -1]) P.push(-.18, 0, 0, -.29, .08 * s, 0, -.25, 0, 0, -.18, 0, 0, -.25, 0, 0, -.29, .08 * s, 0); P.push(.04, .08, 0, -.08, .13, 0, -.09, .06, 0, .04, .08, 0, -.09, .06, 0, -.08, .13, 0); return geoOf(P);
}
const DRYBOX = {m: {value: new THREE.Matrix4()}, h: {value: new THREE.Vector3(0, 0, 0)}};
function sway(m, amt) {
  // nothing growing on the bottom shows inside the hull you're walking round in (DRYBOX is set by game/up/85-aboard.js)
  m.onBeforeCompile = s => { s.uniforms.uTk = S.uT; s.uniforms.uDry = DRYBOX.m; s.uniforms.uDryH = DRYBOX.h;
    s.fragmentShader = 'uniform mat4 uDry; uniform vec3 uDryH; varying vec3 vDryP;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (all(lessThan(abs((uDry * vec4(vDryP, 1.)).xyz), uDryH))) discard;');
    s.vertexShader = 'uniform float uTk; varying vec3 vDryP;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
{ float ph = instanceMatrix[3].x * .21 + instanceMatrix[3].z * .17, k = position.y * position.y * ${f1(amt)}; transformed.x += (sin(uTk * .7 + ph + position.y * 2.5) + .5) * k; transformed.z += cos(uTk * .55 + ph * 1.3 + position.y * 2.) * k * .8; }
vDryP = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;
#else
vDryP = (modelMatrix * vec4(transformed, 1.)).xyz;
#endif`); }; m.customProgramCacheKey = () => 'seasway' + amt; return m;
}
function bedInit() {
  if (BD.im) for (const k in BD.im) { const m = BD.im[k]; O.grp.remove(m); m.geometry.dispose(); m.material.dispose(); m.dispose(); }
  const mk = (g, m, n) => { if (!n) return null; const x = new THREE.InstancedMesh(g, m, n); x.frustumCulled = false; x.count = 0; x.visible = false; x.receiveShadow = false; x.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); O.grp.add(x); return x; };
  const im = {kelp: mk(kelpGeo(), sway(new THREE.MeshStandardMaterial({vertexColors: true, side: THREE.DoubleSide, roughness: .7}), .13), Q.kelp), rock: mk(rockGeo(), new THREE.MeshStandardMaterial({color: 0xffffff, roughness: .95, flatShading: true}), Q.rock), coral: mk(coralGeo(), new THREE.MeshStandardMaterial({color: 0xffffff, roughness: .8}), Q.coral), fish: mk(fishGeo(), new THREE.MeshStandardMaterial({color: 0xffffff, roughness: .35, metalness: .35, side: THREE.DoubleSide}), Q.fish)};
  BD.im = {}; for (const k in im) if (im[k]) BD.im[k] = im[k]; BD.x = 1e9; BD.F = null;
}
const CORAL = [[1.5, .5, .45], [1.6, .9, .35], [1.4, .6, 1], [.9, .6, 1.4], [1.5, 1.35, .8], [.5, 1.1, 1]];
function bedPlace(lvl) {
  // where things grow is fixed by the place, so they are still there when you come back
  const x0 = camP.x, z0 = camP.z, cell = 4.5, R = Q.q > 1 ? 62 : 42, n = Math.ceil(R / cell), ci = Math.round(x0 / cell), cj = Math.round(z0 / cell), cnt = {kelp: 0, rock: 0, coral: 0}, c = _c1, alien = O.planet, L = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const d = i * i + j * j; if (d <= n * n) L.push([d, ci + i, cj + j]); } L.sort((a, b) => a[0] - b[0]);
  for (const [, i, j] of L) {
    const a = hsh(i, j, 1), x = (i + hsh(i, j, 2) - .5) * cell, z = (j + hsh(i, j, 3) - .5) * cell, wood = Math.sin(x * .021 + 1.3) * Math.cos(z * .026) + .4 * Math.sin(x * .07 + z * .05), h = bed.h(x, z), dep = lvl - h; if (dep < 1.6 || dep > 130) continue;
    const s = hsh(i, j, 4), yaw = hsh(i, j, 5) * TAU, put = (k, sx, sy, sz, sink) => { const M = BD.im[k]; if (!M || cnt[k] >= M.instanceMatrix.count) return false; _m1.compose(_v1.set(x, h - sink, z), _q1.setFromAxisAngle(_v2.set(0, 1, 0), yaw), _s1.set(sx, sy, sz)); M.setMatrixAt(cnt[k], _m1); return M; };
    if (!alien && dep > 3.2 && dep < 32 && wood > .42 && a < .34) { const H = Math.min(dep - .9, 3 + s * 9); const M = put('kelp', 1.6 + H * .28, H, 1.6 + H * .28, .1); if (M) { M.setColorAt(cnt.kelp++, c.setRGB(.8 + s * .5, .85 + s * .35, .8)); } }
    else if (!alien && dep < 40 && wood < -.35 && a < .3) { const q = .5 + s * 1.1, M = put('coral', q, q * (.8 + a), q, .02); if (M) { const k = CORAL[(hsh(i, j, 6) * 6) | 0]; M.setColorAt(cnt.coral++, c.setRGB(...k)); } }
    else if (a > .9) { const q = .25 + s * s * 1.7, M = put('rock', q, q * (.6 + a * .4), q * (.8 + hsh(i, j, 7) * .5), q * .25); if (M) { const g = .55 + .3 * hsh(i, j, 8); M.setColorAt(cnt.rock++, alien ? c.setRGB(g * 1.1, g * .8, g * .5) : c.setRGB(g, g * 1.02, g * .92)); } }
  }
  for (const k in cnt) { const M = BD.im[k]; if (!M) continue; M.count = cnt[k]; M.instanceMatrix.needsUpdate = true; if (M.instanceColor) M.instanceColor.needsUpdate = true; }
}
function bedFrame(sim, dt, lvl) {
  const y = camP.y - lvl, here = lvl - bed.h(camP.x, camP.z), on = here > 1 && here < 160 && (O.under ? true : y < 45 && here < 26);
  if (on && (hyp(camP.x - BD.x, camP.z - BD.z) > 9 || BD.k !== bed.key)) { BD.x = camP.x; BD.z = camP.z; BD.k = bed.key; bedPlace(lvl); }
  for (const k of ['kelp', 'rock', 'coral']) if (BD.im[k]) BD.im[k].visible = on && BD.im[k].count > 0;
  // fish: shoals that wander, keep off the bed and the surface, and bolt from anything big that comes near
  const M = BD.im.fish; if (!M) return; const fishy = on && !O.planet && here > 3.5; M.visible = fishy; if (!fishy) { BD.F = null; return; }
  const NS = Math.max(2, Math.round(Q.fish / 22)), per = Math.floor(Q.fish / NS);
  if (!BD.F) { BD.F = []; for (let s = 0; s < NS; s++) { const F = {f: [], c: 1e9, a: rnd(0, TAU), col: s % 4}; for (let k = 0; k < per; k++) F.f.push({x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ox: rnd(-1, 1), oy: rnd(-.5, .5), oz: rnd(-1, 1), p: rnd(0, TAU), s: rnd(.7, 1.3)}); BD.F.push(F); } }
  let n = 0; const vs = O.vs || [];
  for (const F of BD.F) {
    if (F.c > 1e8 || hyp(F.x - camP.x, F.z - camP.z) > 55) { const first = F.c > 1e8, a = rnd(0, TAU), r = first ? rnd(8, 36) : rnd(38, 48); F.x = camP.x + Math.cos(a) * r; F.z = camP.z + Math.sin(a) * r; F.c = 0; F.y = lvl - rnd(.3, .8) * Math.max(3, lvl - bed.h(F.x, F.z)); F.big = Math.random() < .25 ? 2 : 1; for (const q of F.f) { q.x = F.x + q.ox * 3; q.y = F.y + q.oy * 2; q.z = F.z + q.oz * 3; q.vx = q.vy = q.vz = 0; } }
    F.a += Math.sin(clk * .23 + F.col * 2) * dt * .6; const fl = bed.h(F.x, F.z); F.x += Math.cos(F.a) * dt * 1.4; F.z += Math.sin(F.a) * dt * 1.4; if (lvl - bed.h(F.x + Math.cos(F.a) * 6, F.z + Math.sin(F.a) * 6) < 2.5) F.a += dt * 2.5; F.y += (clamp(F.y, fl + 1.2, lvl - 1.6) - F.y) * Math.min(1, dt * 2);
    let sc = null; for (const Sx of vs) { const o = Naval.body(sim, Sx.id); if (o && hyp(o.c[0] - F.x, o.c[1] - F.y, o.c[2] - F.z) < o.r + 9 && hyp(...o.v) > .8) { sc = o; break; } }
    for (const q of F.f) {
      let tx = F.x + q.ox * 2.6 * F.big, ty = F.y + q.oy * 2.2, tz = F.z + q.oz * 2.6 * F.big, k = 1.6, mx = 2.2; if (sc) { const dx = q.x - sc.c[0], dy = q.y - sc.c[1], dz = q.z - sc.c[2], d = hyp(dx, dy, dz) || 1; if (d < sc.r + 7) { tx = q.x + dx / d * 9; ty = q.y + dy / d * 3; tz = q.z + dz / d * 9; k = 7; mx = 8; } }
      const ax = (tx - q.x) * k - q.vx * 1.4 + Math.sin(clk * 1.7 + q.p) * 1.2, ay = (ty - q.y) * k - q.vy * 2, az = (tz - q.z) * k - q.vz * 1.4 + Math.cos(clk * 1.3 + q.p) * 1.2; q.vx += ax * dt; q.vy += ay * dt; q.vz += az * dt; const v = hyp(q.vx, q.vy, q.vz); if (v > mx) { const m = mx / v; q.vx *= m; q.vy *= m; q.vz *= m; }
      q.x += q.vx * dt; q.y = Math.min(lvl - .5, q.y + q.vy * dt); q.z += q.vz * dt; const h = hyp(q.vx, q.vz) || .01, yaw = Math.atan2(-q.vz, q.vx) + Math.sin(clk * (6 + v * 4) + q.p) * .25; _q1.setFromEuler(_eu.set(0, yaw, Math.atan2(q.vy, h) * .7, 'YXZ')); const s = q.s * F.big; _m1.compose(_v1.set(q.x, q.y, q.z), _q1, _s1.set(s, s, s)); if (n < M.instanceMatrix.count) { M.setMatrixAt(n, _m1); if (!BD.colr) { const cc = [[.75, .85, .95], [1, .72, .25], [.5, .7, 1], [.9, .45, .35]][F.col]; M.setColorAt(n, _c1.setRGB(...cc)); } n++; }
    }
  }
  M.count = n; M.instanceMatrix.needsUpdate = true; if (M.instanceColor) M.instanceColor.needsUpdate = true;
}
const _eu = new THREE.Euler();

// ---------- what vessels do to the water ----------
const VS = new Map();   // structure -> how it sits and what it has laid
function footprint(sim, Sx, o, V) {   // where the hull meets the water, along and across the way it is going
  const v = o.v, sp = hyp(v[0], v[2]); if (sp > 1.6) { V.hx = v[0] / sp; V.hz = v[2] / sp; } else if (Sx.player && sim.frame) { const l = hyp(sim.frame[0], sim.frame[2]); if (l > .3) { V.hx = sim.frame[0] / l; V.hz = sim.frame[2] / l; } } else if (V.hx === undefined) { V.hx = 1; V.hz = 0; }
  let a0 = 1e9, a1 = -1e9, w0 = 1e9, w1 = -1e9, n = 0, lb = 0, low = 1e9; const B = Sx.blocks, st = B.length > 500 ? 3 : 1;
  for (let q = 0; q < B.length; q += st) { const b = B[q], X = sim.blocks[b]; if (X.dead || X.bt.sail) continue; const i = X.n[0], j = X.n[7], x = (sim.px[i] + sim.px[j]) / 2 - o.c[0], y = (sim.py[i] + sim.py[j]) / 2, z = (sim.pz[i] + sim.pz[j]) / 2 - o.c[2], s = sim.seaAt(x + o.c[0], z + o.c[2]) - y; if (y < low) low = y; if (s < -.75 || s > 1.4) continue; n++; const a = x * V.hx + z * V.hz, w = -x * V.hz + z * V.hx; if (a < a0) a0 = a; if (a > a1) { a1 = a; lb = y; } if (w < w0) w0 = w; if (w > w1) w1 = w; }
  V.n = n; V.low = low; if (n) { V.a0 = a0 - .5; V.a1 = a1 + .5; V.w = w1 - w0 + 1; V.wc = (w0 + w1) / 2; V.by = lb; }
}
function vessels(sim, dt) {
  const vs = O.vs = Naval.vessels(sim), D = camP; let li = 0;
  for (const id of VS.keys()) if (!sim.structs[id] || VS.get(id).S !== sim.structs[id]) VS.delete(id);
  // propellers near the surface churn it up
  const wash = new Map(); for (const e of sim.engines) { const B = sim.blocks[e.b]; if (B.dead || !(Naval.engines[e.type] || e.type === 'marine') || Math.abs(e.level) < .05) continue; const p = Naval.pos(sim, e.b), d = sim.depthAt(p[0], p[1], p[2]); if (d < -.6 || d > 9) continue; const w = wash.get(B.sid) || {l: 0, x: 0, z: 0, y: 0, m: 0}, k = Math.abs(e.level) * Math.min(3, (B.bt.T || e.T || 6000) / 8000 + .3) / (1 + d * .4); w.l += k; w.x += p[0] * k; w.y += p[1] * k; w.z += p[2] * k; w.m++; wash.set(B.sid, w); }
  for (const Sx of vs) {
    const o = Naval.body(sim, Sx.id); if (!o) continue; let V = VS.get(Sx.id); if (!V) VS.set(Sx.id, V = {S: Sx, t: 0, lx: 1e9, lz: 1e9, ax: 1e9, az: 1e9, wt: 0, sp: 0});
    const far = hyp(o.c[0] - D.x, o.c[2] - D.z); if (far > 900 || o.lo > sim.water + 5) { V.n = 0; V.lx = 1e9; continue; }
    if ((V.t -= dt) <= 0) { V.t = .16 + Math.random() * .08; footprint(sim, Sx, o, V); }
    const t = sim.time - o.t, cx = o.c[0] + o.v[0] * t, cz = o.c[2] + o.v[2] * t, sp = hyp(o.v[0], o.v[2]), w = wash.get(Sx.id), px = -V.hz, pz = V.hx, wl = w ? Math.min(2, w.l) : 0;
    if (w && w.l > .1) for (let k = share(dt * 26 * Math.min(2, w.l), cx, cz); k > 0; k--) { const l = w.l; bit(K.bubble, w.x / l + rnd(-.6, .6), Math.min(w.y / l + rnd(-.4, .4), sim.seaAt(w.x / l, w.z / l) - .15), w.z / l + rnd(-.6, .6), -V.hx * 3 + rnd(-1, 1), rnd(-.4, .4), -V.hz * 3 + rnd(-1, 1), rnd(.04, .14), rnd(.8, 2.2)); }
    if (!V.n) { V.lx = 1e9; continue; }
    const W = V.w, bx = cx + V.hx * V.a1 + px * V.wc, bz = cz + V.hz * V.a1 + pz * V.wc, sx = cx + V.hx * V.a0 + px * V.wc, sz = cz + V.hz * V.a0 + pz * V.wc;
    // foam where the hull sits
    if (li < LIVE && far < 320) { const am = .22 + .55 * O.st + Math.min(.6, sp * .06) + wl * .1; putStamp(li, ST.hull, (bx + sx) / 2, (bz + sz) / 2, V.hx, V.hz, W + 1.1, V.a1 - V.a0 + 1.4, 0, 1e6, Math.min(1, am)); FM.a[1].array[li * 4] = clk; li++; }
    // the wake: laid by distance, so it never has gaps
    const step = Math.max(1, W * .55, sp * .11) * (1 + far / 220), str = Math.min(1, sat((sp - .8) / 6) * .75 + wl * .3);
    if (str > .06 && sim.time > .3) {
      const d = hyp(sx - V.lx, sz - V.lz); if (d > 60) { V.lx = sx; V.lz = sz; V.ax = bx; V.az = bz; }
      else if (d > step) { const dx = (sx - V.lx) / d, dz = (sz - V.lz) / d; stamp(ST.churn, (sx + V.lx) / 2, (sz + V.lz) / 2, dx, dz, W * .95 + wl * .5, d * 2.1, W * .32 + sp * .035, 7 + Math.min(20, W * 1.2 + sp * .45), str); V.lx = sx; V.lz = sz; }
      const e = hyp(bx - V.ax, bz - V.az), s2 = step * 1.35; if (sp > 2.2 && e > s2) { const c = .33 * sp, a = Math.atan(.33), k = Math.min(1, (sp - 1.6) / 5) * Math.min(1, .6 + W * .12), L = e * 2.3;
        for (const s of [1, -1]) { const ca = Math.cos(a), sa = Math.sin(a) * s, ux = -V.hx * ca + px * sa, uz = -V.hz * ca + pz * sa, out = (ux * pz - uz * px) * s > 0 ? 1 : -1; stamp(ST.arm, (bx + V.ax) / 2 + px * s * W * .4, (bz + V.az) / 2 + pz * s * W * .4, ux, uz, .8 + W * .22 + sp * .05, L, out * c * Math.cos(a), 4 + Math.min(12, W * .7 + sp * .25), k); } V.ax = bx; V.az = bz; }
    } else { V.lx = sx; V.lz = sz; V.ax = bx; V.az = bz; }
    if (far > 260) continue;
    // spray off the bow: a steady sheet with speed, bursts when it drops into a wave
    const sy = sim.seaAt(bx, bz), dip = sy - V.by, vy = V.dip === undefined ? 0 : (dip - V.dip) / Math.max(dt, .004); V.dip = dip; V.vy = (V.vy || 0) * .7 + clamp(vy, -20, 20) * .3;
    if (sp > 3.5) for (let k = share(dt * Math.min(150, (sp - 3) * 3.4 * Math.sqrt(W)), cx, cz); k > 0; k--) { const s = Math.random() < .5 ? 1 : -1, u = Math.random(), a = V.a1 - u * u * (V.a1 - V.a0) * .6, x = cx + V.hx * a + px * (V.wc + s * W * .5), z = cz + V.hz * a + pz * (V.wc + s * W * .5), q = sp * rnd(.1, .3) + .6; bit(Math.random() < .2 ? K.mist : K.spray, x, sim.seaAt(x, z) + .05, z, V.hx * sp * .55 + px * s * q, q * rnd(.5, 1.15), V.hz * sp * .55 + pz * s * q, rnd(.07, .16) + Math.min(.3, sp * .008), 1.8); }
    if ((V.wt -= dt) <= 0 && V.vy > 2.2 && dip > -.4 && dip < 2 && (sp > 1.5 || O.st > .4)) { V.wt = .5; const q = Math.min(9, V.vy + sp * .25), n = share(26 * Math.min(2.2, q / 4) * Math.sqrt(W / 3), cx, cz); for (let k = 0; k < n; k++) { const s = rnd(-1, 1), g = q * rnd(.35, .95); bit(k % 4 ? K.spray : K.mist, bx + px * s * W * .55, sy + .1, bz + pz * s * W * .55, V.hx * sp * .5 + px * s * q * .7, g, V.hz * sp * .5 + pz * s * q * .7, k % 4 ? rnd(.1, .3) : rnd(.7, 1.4), 2); } patch(bx, bz, 1 + W * .5, 4, .8); if (Sx.player || far < 60) O.slap = Math.max(O.slap || 0, sat(q / 9)); }
  }
  for (let k = li; k < (FM.live | 0); k++) { FM.a[1].array[k * 4] = -1e6; FM.a[1].array[k * 4 + 1] = 1; FM.dirty = true; } FM.live = li;
  // things that drop in: bits, shells, bombs and whole wrecks
  const lv = O.lv || (O.lv = new Map()), chk = i => { if (!(sim.nf[i] & NF_ALIVE)) return; const x = sim.px[i], z = sim.pz[i]; if (hyp(x - D.x, z - D.z) > 260) return; const s = sim.py[i] > sim.seaAt(x, z), was = lv.get(i); lv.set(i, s); if (was === true && !s && sim.vy[i] < -2.5) { const r = sim.nr[i] || .2, v = hyp(sim.vx[i], sim.vy[i], sim.vz[i]); splash(sim, x, z, Math.min(3.5, r * 1.6 + Math.min(2, v * .012)), v, sim.vx[i], sim.vz[i]); } };
  if (lv.size > 3000 || O.lvS !== sim) { lv.clear(); O.lvS = sim; } let left = 260; for (const L of [sim.balls, sim.bombs, sim.shells, sim.bullets, sim.shards]) if (L) for (const i of L) { if (--left < 0) break; chk(i); }
  const N = sim.structs.length; for (let k = 0; k < Math.min(5, N); k++) { const i = O.si = ((O.si | 0) + 1) % N, Sx = sim.structs[i]; if (!Sx || !Sx.blocks.length || !sim.awakeS[i] || i === sim.projS) continue; const o = Naval.body(sim, i); if (!o || hyp(o.c[0] - D.x, o.c[2] - D.z) > 260) continue; const s = o.lo > sim.seaAt(o.c[0], o.c[2]); if (Sx._up === true && !s && o.v[1] < -2.2) splash(sim, o.c[0], o.c[2], Math.min(8, .8 + Math.sqrt(o.n) * .55), -o.v[1] + Math.cbrt(o.M) * .3, o.v[0], o.v[2]); Sx._up = s; }
}
// where a ship is going down: oil spreads, wreckage foams, air keeps coming up
const SINK = [];
function sinking(sim, dt) {
  for (let i = SINK.length - 1; i >= 0; i--) {
    const s = SINK[i]; s.t += dt; if (s.t > 45 || s.sim !== sim) { SINK.splice(i, 1); continue; }
    if (s.sid !== undefined && sim.structs[s.sid]) { const o = Naval.body(sim, s.sid); if (o) { s.x = o.c[0]; s.z = o.c[2]; s.y = o.c[1]; } }
    if ((s.f -= dt) <= 0) { s.f = rnd(.5, 1.1) * (1 + s.t * .05); const a = rnd(0, TAU), r = rnd(0, s.R); patch(s.x + Math.cos(a) * r, s.z + Math.sin(a) * r, rnd(1, 3), 5, .75 * (1 - s.t / 60)); }
    if ((s.o -= dt) <= 0) { s.o = 5; if (s.t < 30) oil(s.x + rnd(-2, 2), s.z + rnd(-2, 2), 7 + s.R + s.t * .3, 70); }
    for (let k = share(dt * 40 * (1 - s.t / 50), s.x, s.z); k > 0; k--) { const y = Math.min(s.y, sim.seaAt(s.x, s.z) - .4); bit(K.bubble, s.x + rnd(-s.R, s.R) * .6, y + rnd(-1, 1), s.z + rnd(-s.R, s.R) * .6, rnd(-1, 1), rnd(.5, 2), rnd(-1, 1), rnd(.08, .4), Math.min(9, 1.5 + (sim.water - y) * .35)); }
  }
}

// ---------- events that show on the water ----------
const booms = [];
const muzzle = (sim, e, n, sz) => { const y = sim.seaAt(e.x, e.z); if (e.y - y < 6) { ring(e.x, e.z, 2, 2, 2, .5); for (let k = share(n, e.x, e.z); k > 0; k--) { const a = Math.random() * TAU, r = rnd(1, 4); bit(K.mist, e.x + Math.cos(a) * r, y + .2, e.z + Math.sin(a) * r, Math.cos(a) * 4, rnd(.5, 1.5), Math.sin(a) * 4, sz, 1.2); } } };
const VISUAL = {
  torpblast: (s, e, d) => blastFoam(e.x, e.z, e.R || 8, Math.max(0, d)), dcblast: (s, e, d) => blastFoam(e.x, e.z, e.R || 8, Math.max(0, d)),
  bigturret: (s, e) => muzzle(s, e, 24, 1.8), broadside: (s, e) => muzzle(s, e, 10, 1),
  dcdrop: (s, e, d) => { if (!e.dud && d > -3) splash(s, e.x, e.z, 1.1, 5); }, minelay: (s, e) => splash(s, e.x, e.z, 1.5, 4),
  anchor: (s, e) => { if (e.k === 'drop') splash(s, e.x, e.z, 1.4, 6); }, noisemaker: (s, e) => splash(s, e.x, e.z, .6, 5),
  blow: (s, e, d) => { for (let k = share(e.em ? 90 : 30, e.x, e.z); k > 0; k--) bit(K.bubble, e.x + rnd(-2, 2), Math.min(e.y + rnd(-1, 1), s.seaAt(e.x, e.z) - .3), e.z + rnd(-2, 2), rnd(-3, 3), rnd(-1, 2), rnd(-3, 3), rnd(.1, .45), rnd(1.5, 6)); if (d < 25) patch(e.x, e.z, e.em ? 7 : 4, 9, .9 / (1 + Math.max(0, d) / 12)); },
  sinking: (s, e) => { if (e.life) return; const o = e.sid !== undefined && Naval.body(s, e.sid); SINK.push({sim: s, sid: e.sid, x: e.x, y: e.y, z: e.z, R: o ? clamp(o.r * .6, 2, 12) : 4, t: 0, f: 0, o: 2}); if (SINK.length > 8) SINK.shift(); },
  kraken: (s, e) => { for (let k = 0; k < 5; k++) { const a = k * 1.257; patch(e.x + Math.cos(a) * 7, e.z + Math.sin(a) * 7, 4, 9, .9); splash(s, e.x + Math.cos(a) * 7, e.z + Math.sin(a) * 7, 3, 9); } ring(e.x, e.z, 6, 6, 5, 1); },
  ping: (s, e, d) => { if (d > -1 && d < 8) ring(e.x, e.z, 1, 5, 2, .3); },
};
Naval.on('event', (e, sim) => {
  if (!O.on || e.x === undefined) return;
  const d = sim.depthAt(e.x, e.y, e.z); if (d < -400) return;
  if (e.t === 'boom') { if (d > -3) booms.push({sim, x: e.x, z: e.z, R: e.R || 6, d}); return; }
  if (e.t === 'torpblast' || e.t === 'dcblast') for (let i = booms.length - 1; i >= 0; i--) if (hyp(booms[i].x - e.x, booms[i].z - e.z) < 2) booms.splice(i, 1);
  const f = VISUAL[e.t]; if (f) f(sim, e, d);
});

// ---------- putting it together ----------
O.grp = new THREE.Group(); O.grp.visible = false;
const isWorld = view => view.sceneKey === 'world';
function build(view) {   // everything that depends on the quality level
  Q = QT[view.quality] || QT.high; qName = view.quality; const t = detail(); t.anisotropy = Math.min(Q.aniso, view.renderer.capabilities.getMaxAnisotropy()); t.needsUpdate = true; S.uDet.value = t;
  if (!O.grp.parent) view.scene.add(O.grp);
  for (const k of ['sea', 'lake']) if (O[k]) { O[k].material.dispose(); O.grp.remove(O[k]); } if (O.geo) O.geo.dispose();
  O.geo = surfGeo(Q.seg, Q.ring);
  O.sea = new THREE.Mesh(O.geo, surfMat(false)); O.lake = new THREE.Mesh(O.geo, surfMat(false, {uLake: {value: new THREE.Vector4()}, uZm: {value: 1e9}, uBedF: {value: O.deep || (O.deep = (() => { const x = new THREE.DataTexture(new Uint8Array([160, 160, 160, 255]), 1, 1, THREE.RGBAFormat); x.needsUpdate = true; return x; })())}, uBn: {value: new THREE.Vector4()}}));
  for (const m of [O.sea, O.lake]) { m.frustumCulled = false; m.renderOrder = 2; O.grp.add(m); } O.lake.visible = false;
  if (O.far) { O.far.dispose(); O.far = null; } O.farM = null;
  foamInit(); S.uFoam.value = FM.rt.texture; partsInit(); underInit(); dryInit(); bedInit();
}
// sand ripples, drawn by the ground's own material where it is under the sea
function sand(m) {
  if (!m || m._sea) return; m._sea = true; const old = m.onBeforeCompile, has = Object.prototype.hasOwnProperty.call(m, 'onBeforeCompile');
  m.onBeforeCompile = function (s, r) { if (has) old.call(this, s, r); s.uniforms.uRip = O.rip; s.fragmentShader = 'uniform float uRip;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
#ifdef SEA_FOG
  if (uRip > 0. && uSeaA.x > .5 && vSea.w > .4) { float sl = length(vSea.xyz); if (sl < 60.) { vec2 p = vSea.xz + uSeaC.xy; float w = sin(p.x * .37 + sin(p.y * .23)) * .9 + sin(p.y * .51) * .6, r = sin((p.x * .8 + p.y * .45) * 6.5 + w * 2.6), g = sin(p.x * 1.9 + p.y * 3.1) * sin(p.x * 3.7 - p.y * 1.3);
    diffuseColor.rgb *= 1. + (r * .13 + g * .05) * smoothstep(.4, 2., vSea.w) * smoothstep(60., 12., sl) * uRip; } }
#endif`); }; const key = 'seabed' + (has ? old.toString().length : 0); m.customProgramCacheKey = () => key; m.needsUpdate = true;
}
O.rip = {value: 1};
Naval.on('boot', (app, view) => { O.view = view; O.app = app; });
Naval.on('env', (view, key, sc) => {
  O.has = !sc.space && sc.water !== undefined; O.key = key; O.lvl = sc.water || 0; O.planet = sc.planet || ''; O.flat = []; if (!O.has) return;
  if (!O.grp.parent || qName !== view.quality) build(view);
  bedScene(key, sc); FM.n = 0; for (let i = 0; i < FM.max; i++) FM.a[1].array[i * 4] = -1e6; FM.dirty = true; SINK.length = 0; booms.length = 0; VS.clear(); BD.x = 1e9; BD.F = null;
  if (view.ground) sand(view.ground.material); if (view.detailMesh) sand(view.detailMesh.material);
  // the engine's flat water
  if (sc.world) { const W = WorldTerrain._dbg.W; if (W.sea) O.flat.push(W.sea); O.lakes = W.lakes || []; O.ocean = W.ocean; O.oldOcean = O.ocean && O.ocean.material; O.farM = null; }
  else { O.lakes = []; O.ocean = null; view.env.traverse(o => { if (o.isMesh && o.material === view.matWater) O.flat.push(o); }); }
});
const LOOK = {   // colour of deep water seen from above and from inside, how fast it hides things, whether kelp green shows in crests
  day: [[.012, .205, .285], [.02, .37, .48]], sunset: [[.06, .165, .23], [.08, .27, .36]], night: [[.010, .032, .050], [.010, .045, .070]],
};
function light(view) {   // read the sky and lights the engine has set
  const u = S, wx = O.planet ? 'clear' : view.weather || 'clear', sk = view.skyMesh;
  if (isWorld(view) && sk && sk.material.uniforms && sk.material.uniforms.uTop) { const D = sk.material.uniforms; u.uTop.value.copy(D.uTop.value); u.uMid.value.copy(D.uMid.value); u.uHor.value.copy(D.uHor.value); }
  else if (sk && sk.geometry.attributes.color) { const a = sk.geometry.attributes.color, g = (i, c) => c.setRGB(a.getX(i), a.getY(i), a.getZ(i)); g(0, u.uTop.value); g(33 * 16, u.uHor.value); g(33 * 8, u.uMid.value); const h = u.uHor.value, m = u.uMid.value, k = .05 / .13; m.setRGB(...['r', 'g', 'b'].map(c => Math.max(0, (m[c] - h[c] * (1 - k)) / k))); }
  // brightness without what this module took off for depth
  const sun = view.sun, hemi = view.hemi; if (sun.intensity !== O.sunSet) O.sunI = sun.intensity; if (hemi.intensity !== O.hemiSet) O.hemiI = hemi.intensity;
  const clear = wx === 'clear' ? 1 : wx === 'snow' ? .35 : wx === 'rain' ? .22 : .1; u.uSun.value.copy(view.sunDir); u.uSunC.value.copy(sun.color).multiplyScalar(O.sunI * clear); u.uAmb.value.copy(hemi.color).multiplyScalar(O.hemiI * (view.tod === 'night' ? 1.1 : 1.35)); u.uAmb.value.r += sun.color.r * O.sunI * .1 ; u.uAmb.value.g += sun.color.g * O.sunI * .1; u.uAmb.value.b += sun.color.b * O.sunI * .1;
  O.clear = clear; const n = view.tod === 'night' ? .3 : view.tod === 'sunset' ? .8 : 1, g = wx === 'storm' ? .78 : wx === 'clear' ? 1 : .88; u.uLit.value.setRGB(.95 * n * g * (view.tod === 'sunset' ? 1.1 : 1), .97 * n * g, 1 * n * g);
  if (O.planet) u.uLit.value.multiply(_c1.setRGB(.86, .68, .42)); u.uFTint.value.setRGB(1, 1, 1); if (O.planet) u.uFTint.value.setRGB(.85, .66, .4);
}
function frame(view, target) {
  const app = O.app, sim = app && app.sim, on = !!(O.has && view.env.visible && app.mode === 'run' && sim && sim.water > -1e8);
  if (on !== O.on) { O.on = on; O.grp.visible = on; for (const m of O.flat || []) m.visible = !on; if (O.ocean && O.oldOcean && !on) O.ocean.material = O.oldOcean; if (!on) { set4(G.uSeaA, 0, 0, 0, 0); leave(view); } }
  view.pNorm.pts.renderOrder = view.pAdd.pts.renderOrder = on ? 4 : 0;   // spray and smoke in front of the sea are drawn after it
  if (!on) return;
  if (qName !== view.quality) { build(view); if (O.ocean) O.ocean.material = O.oldOcean; }
  const cam = view.camera, c = cam.position; cam.updateMatrixWorld(); camP.copy(c); S.uCam.value.copy(c); const world = isWorld(view);
  // the level and the swell of the water over (or under) the camera
  const RES = world && O.lakes.length ? {cx: 1200, cz: -3900, rx: 700, rz: 600, zm: -3300, y: 640} : null, inLake = RES && WorldGen.waterAt(c.x, c.z) === RES.y, lvl = inLake ? RES.y : O.lvl, A0 = sim._seaA || 0;
  const Am = l => sim.water === l || !world ? A0 : l === 0 ? Math.min(Sea.AMP, A0 / .06) : A0 * .06, A = Am(lvl);
  let tm = sim.seaT || 0; if (view.replayT !== undefined) tm -= sim.time - view.replayT;   // a replay shows the waves of its own moment
  const ph = Sea.W.map(w => (w.kx * c.x + w.kz * c.z - w.om * tm + w.p) % TAU); let h = 0; Sea.W.forEach((w, i) => { h += w.a * Math.sin(ph[i]); }); const top = lvl + A * h, dep = top - c.y, under = dep > 0;
  O.under = under; O.lvlNow = lvl; O.dep = dep; view.waterY = top; O.st = Am(O.lvl) / Sea.AMP; if (O.planet) O.st = A0 / Sea.AMP;
  light(view); const tod = view.tod === 'night' || view.tod === 'sunset' ? view.tod : 'day', wx = O.planet ? 'clear' : view.weather || 'clear', L = LOOK[tod][under ? 1 : 0].slice(); let vis = .040 + .012 * O.st + (inLake ? .02 : 0);
  if (O.planet) { const w = view.matWater.color, k = tod === 'night' ? .3 : 1; L[0] = w.r * .8 * k; L[1] = w.g * .8 * k; L[2] = w.b * .8 * k; vis = .09; } else if (wx !== 'clear') { const g = (L[0] + L[1] + L[2]) / 3, k = wx === 'storm' ? .45 : .3, d = wx === 'storm' ? .72 : wx === 'snow' ? 1 : .86; for (let i = 0; i < 3; i++) L[i] = mix(L[i], g, k) * d; }
  set4(G.uSeaA, 1, lvl, A, dep); set4(G.uSeaPh, ...ph); set4(G.uSeaS, L[0], L[1], L[2], vis); const sy = Math.max(.3, view.sunDir.y); set4(G.uSeaL, view.sunDir.x / sy * .7, view.sunDir.z / sy * .7, O.planet ? .1 : .026, Q.caus && O.clear > .3 && tod !== 'night' ? (tod === 'day' ? .85 : .4) * O.clear : 0);
  const E = cam.matrixWorld.elements; set4(G.uSeaR, E[0], E[1], E[2], c.y); set4(G.uSeaU, E[4], E[5], E[6], 0); set4(G.uSeaB, E[8], E[9], E[10], 0); set4(G.uSeaC, ((c.x % 1000) + 1000) % 1000, ((c.z % 1000) + 1000) % 1000, clk * .9, 0); O.rip.value = O.planet ? .3 : 1;
  // surface settings
  const st = O.st, rain = wx === 'rain' ? .2 : wx === 'storm' ? .28 : 0, f1 = v => v - Math.floor(v), U = O.sea.material.uniforms, px = 2 * Math.tan(cam.fov * Math.PI / 360) / Math.max(200, view.renderer.domElement.height);
  const D = (k, vx, vz) => [f1(c.x * k + clk * vx), f1(c.z * k + clk * vz)]; S.uD1.value.set(...D(.17, -.052, -.031), ...D(.043, -.021, .013)); S.uD2.value.set(...D(.0131, .0051, -.0072), clk * .004 % 1, clk * .003 % 1); S.uD3.value.set(0, 0, ...D(.0043, -.0012, -.0009));
  S.uK.value.set(st, O.planet ? .05 : .085 + .15 * Math.pow(st, .7) + (inLake ? -.02 : 0), world ? 0 : 900 / bed.half, rain); S.uT.value = clk; S.uTeal.value.setRGB(...(O.planet ? [.12, .08, .02] : tod === 'night' ? [.01, .035, .035] : tod === 'sunset' ? [.16, .22, .16] : [.05, .34, .30])).multiplyScalar(wx === 'storm' ? .5 : 1);
  const sh = view.sun.shadow, shOn = Q.q > 1 && view.renderer.shadowMap.enabled && sh.map && O.sunI > .3 && O.clear > .3; S.uSh.value = shOn ? sh.map.texture : white; if (shOn) S.uShM.value.copy(sh.matrix); S.uK2.value.set(px, Q.foam, .55, shOn ? 1 : 0);
  const e2 = E, yaw = Math.atan2(-e2[10], -e2[8]), hgt = Math.abs(c.y - lvl), R = Math.max(cam.far * 1.02, 60) > 2600 ? 2600 : cam.far * 1.02, Rn = Math.min(R * .8, 850 + hgt), a = 20 * Math.max(1, hgt / 60), b = Math.log(Rn / a + 1) / (Q.ring - 8); S.uGrid.value.set(a, b, yaw, R - Rn);
  U.uLv.value.set(O.lvl, Am(O.lvl), 0, inLake ? 0 : 1);
  // depth maps: the fine one belongs to whichever water the camera is over
  bedFollow(c.x, c.z, lvl, view.quality === 'high' ? 1.6 : 1); const W0 = bed.farW, tx = (bed.farN - 1) / bed.farN / W0; S.uBedF.value = bed.far; S.uBf.value.set((c.x + W0 / 2) * tx + .5 / bed.farN, (c.z + W0 / 2) * tx + .5 / bed.farN, tx, 0);
  const near = bed.near && bed.ready, sz = bed.N * bed.step || 1, bn = m => near && m ? [f1(c.x / sz), f1(c.z / sz), 1 / sz, 2 / sz] : [0, 0, 0, 1e6]; S.uBedN.value = near ? bed.near : black; S.uBn.value.set(...bn(!inLake));
  // the reservoir has its own sheet, cut to its shore
  if (RES) { const lk = inLake || hyp((c.x - RES.cx) / RES.rx, (c.z - RES.cz) / RES.rz) < 3.2; O.lake.visible = lk; O.sea.visible = !inLake || c.y < RES.y - 5 || c.y > RES.y + 60; for (const m of O.lakes) if (m.material === view.matWater) m.visible = !lk; if (lk) { const u = O.lake.material.uniforms; u.uLv.value.set(RES.y, Am(RES.y), 0, inLake ? 1 : 0); u.uLake.value.set(RES.cx, RES.cz, RES.rx, RES.rz); u.uZm.value = RES.zm - 5; u.uBn.value.set(...bn(inLake)); } } else { O.lake.visible = false; O.sea.visible = true; }
  if (O.ocean) { if (!O.farM) { O.farM = O.far = surfMat(true); O.farM.uniforms.uCurve = World.debug.ctx.curve; } O.ocean.material = O.farM; O.farM.uniforms.uLv.value.set(0, Am(0), 0, 0); }
  // lamps
  for (let i = 0; i < 2; i++) { const l = view.spots[i], P = S.uSpP.value[i], T = S.uSpD.value[i]; if (l && l.visible && l.intensity > 0) { P.set(l.position.x - c.x, l.position.y - c.y, l.position.z - c.z, l.intensity * (tod === 'day' ? .25 : .8)); _v1.copy(l.target.position).sub(l.position).normalize(); T.set(_v1.x, _v1.y, _v1.z, Math.cos(l.angle)); } else P.w = 0; }
  // the foam map covers what the camera looks at
  const dT = Math.min(220, c.distanceTo(target)), half = clamp(60 + dT * 1.1 + hgt * 1.1, 70, 420), fx = c.x - e2[8] * Math.min(half * .55, 120), fz = c.z - e2[10] * Math.min(half * .55, 120);
  foamDraw(view.renderer, fx, fz, half); S.uFm.value.set((c.x - FM.cx) / (2 * half) + .5, (c.z - FM.cz) / (2 * half) + .5, 1 / (2 * half), 0);
  partsPush(); PT.u.uT.value = clk; PT.u.uSc.value = view.renderer.domElement.height / (2 * Math.tan(cam.fov * Math.PI / 360)); PT.u.uG.value = sim.g; PT.u.uW.value.set(sim.wind[0], 0, sim.wind[2]); const alive = (PT.last || 0) > clk; for (const p of PT.pts) p.visible = alive;
  O.sea.renderOrder = O.lake.renderOrder = under ? .5 : 2;
  dryDraw(sim, O.vs || []);
  UW.dome.visible = under; UW.snow.visible = under; if (UW.shafts) { UW.shafts.visible = under && dep < 45 && O.clear > .3 && tod !== 'night'; UW.shafts.material.uniforms.uStr.value = (tod === 'day' ? .42 : .25) * O.clear; }
  if (under) {
    UW.dome.position.copy(c); UW.dome.scale.setScalar(Math.min(1000, cam.far * .9)); UW.dome.updateMatrixWorld();
    if (!view._under && view.scene.fog) { const F = view.scene.fog; view._fogSave = [F.color.getHex(), F.near, F.far]; } view._under = true;
    const k = Math.exp(-Math.max(0, dep) * G.uSeaL.value.z); if (view.scene.fog) { view.scene.fog.color.setRGB(L[0] * k, L[1] * k, L[2] * k); view.scene.fog.near = 1; view.scene.fog.far = 2.6 / vis; }
    // less daylight the deeper you are, so lamps count
    view.sun.intensity = O.sunSet = O.sunI * Math.exp(-dep * (O.planet ? .1 : .038)) * .85; view.hemi.intensity = O.hemiSet = O.hemiI * (Math.exp(-dep * (O.planet ? .08 : .026)) * 1.15 + .012); if (view.fx && view.fx.rain) view.fx.rain.visible = view.fx.snow.visible = false;
  } else leave(view);
}
function leave(view) {
  if (O.sunSet !== undefined) { if (view.sun.intensity === O.sunSet) view.sun.intensity = O.sunI; if (view.hemi.intensity === O.hemiSet) view.hemi.intensity = O.hemiI; O.sunSet = O.hemiSet = undefined; }
  if (view._under && view.scene.fog && view._fogSave) { const s = view._fogSave, F = view.scene.fog; F.color.setHex(s[0]); F.near = s[1]; F.far = s[2]; } if (O.has) view._under = false;
}
Naval.on('render', (view, target) => { if (O.app && O.app.mode !== undefined) frame(view, target); });
Naval.on('view', (view, sim, dt) => {
  if (!O.on || !O.app || sim !== O.app.sim || O.app.mode !== 'run') return; const go = O.app.paused ? 0 : Math.min(.1, dt) * (O.app.ts || 1); clk += go; if (!go) return;
  camP.copy(view.camera.position); while (booms.length) { const b = booms.pop(); if (b.sim === sim) { if (b.R < 60) column(sim, b.x, b.z, Math.min(b.R, 22), Math.max(0, b.d)); } }
  SP.p = Math.min(1, Q.parts / 90 / Math.max(1, SP.n)); SP.n = 0; vessels(sim, go); sinking(sim, go); bedFrame(sim, go, O.lvlNow || 0);
});
// the engine's own splashes (and the other modules') become spray here, thinned out when there are very many
const puff0 = Sim.prototype.puff, SP = {n: 0, p: 1};
Sim.prototype.puff = function (x, y, z, t, vx, vy, vz, s, life) {
  if (t !== 'splash' || !O.on || !O.app || this !== O.app.sim) return puff0.call(this, x, y, z, t, vx, vy, vz, s, life);
  SP.n++; if (Math.random() > SP.p) return; bit(s > .7 && Math.random() < .35 ? K.mist : K.spray, x, y, z, vx, vy, vz, Math.min(1.4, s * .55) * rnd(.4, 1.1), life * 1.4);
};
Naval.ocean = {drybox: DRYBOX, splash, column, patch, ring, oil, bit, kinds: K, get state() { return O; }, foam: FM, parts: PT, bed, G, S, UW, BD, DRY};

// ======================= sound =======================
// Everything goes through one low-pass on the engine's master volume, which closes when the camera is under water. Sounds
// that belong under water (sonar, bubbles, groaning steel) come in after it, so they stay clear.
const Snd = {ok: false, last: {}, t: 0, gull: 6, creak: 8, slapT: 0};
function sndInit(X) {
  const c = X.ctx; Snd.ok = true; Snd.c = c;
  Snd.lp = c.createBiquadFilter(); Snd.lp.type = 'lowpass'; Snd.lp.frequency.value = 20000; Snd.lp.Q.value = .5; Snd.air = c.createGain(); Snd.wet = c.createGain(); Snd.wet.gain.value = .55 * (Naval.wetVol === undefined ? 1 : Naval.wetVol); Naval.soundWet = Snd.wet;
  const cp = c.createDynamicsCompressor(); try { X.master.disconnect(); } catch (e) {} X.master.connect(Snd.lp); Snd.lp.connect(Snd.air); Naval.soundIn = Snd.lp; Snd.air.connect(cp); Snd.wet.connect(cp); cp.connect(c.destination);
  // a long dark tail for sounds under water: a few seconds of fading noise
  const n = c.sampleRate * 2.6 | 0, ir = c.createBuffer(2, n, c.sampleRate); for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); let y = 0; for (let i = 0; i < n; i++) { const t = i / n; y += (Math.random() * 2 - 1 - y) * (.5 - .4 * t); d[i] = y * Math.pow(1 - t, 3.2); } }
  Snd.rev = c.createConvolver(); Snd.rev.buffer = ir; Snd.revG = c.createGain(); Snd.revG.gain.value = .5; Snd.rev.connect(Snd.revG); Snd.revG.connect(Snd.wet);
  // loops live with the engine's own, so its hush() silences them too
  const loop = (o) => {
    const g = c.createGain(); g.gain.value = 0; const am = c.createGain(); am.gain.value = o.dep ? 1 - o.dep : 1; am.connect(g); g.connect(o.wet ? Snd.wet : X.master); const v = {g, am};
    if (o.nz) { const s = c.createBufferSource(); s.buffer = X.noise; s.loop = true; s.playbackRate.value = o.nz[3] || 1; s.loopStart = Math.random() * .4; const f = c.createBiquadFilter(); f.type = o.nz[0]; f.frequency.value = o.nz[1]; f.Q.value = o.nz[2] || .7; s.connect(f); f.connect(am); s.start(); v.f = f; }
    if (o.osc) { v.o = o.osc.map(([type, f, vol, lp]) => { const s = c.createOscillator(), q = c.createGain(), l = c.createBiquadFilter(); s.type = type; s.frequency.value = f; l.type = 'lowpass'; l.frequency.value = lp || 400; q.gain.value = vol; s.connect(l); l.connect(q); q.connect(am); s.start(); return s; }); v.of = o.osc.map(a => a[1]); }
    if (o.lfo) { const l = v.lfo = c.createOscillator(), q = c.createGain(); l.type = o.wave || 'sine'; l.frequency.value = o.lfo; q.gain.value = o.dep; l.connect(q); q.connect(am.gain); l.start(); }
    return v;
  };
  Object.assign(X.v, {
    nScrew: loop({nz: ['lowpass', 210, .8], osc: [['triangle', 34, .55, 160], ['sawtooth', 68, .12, 260]], lfo: 5, dep: .32}),          // a diesel thump and the beat of the blades
    nBig: loop({nz: ['lowpass', 110, 1.1], osc: [['sine', 21, .9, 90], ['triangle', 42, .4, 130]], lfo: 1.8, dep: .42}),
    nPump: loop({nz: ['bandpass', 320, .6], osc: [['sine', 118, .10, 300]]}),
    nJet: loop({nz: ['bandpass', 1150, .5], osc: [['sawtooth', 96, .16, 700]], lfo: 23, dep: .12}),
    nOut: loop({nz: ['bandpass', 700, .7], osc: [['sawtooth', 82, .5, 900], ['square', 41, .22, 500]], lfo: 14, dep: .2}),
    nPod: loop({nz: ['lowpass', 260, .6], osc: [['sine', 176, .16, 600], ['triangle', 88, .25, 300]], lfo: 7, dep: .12}),
    nPad: loop({nz: ['bandpass', 520, .5], osc: [['triangle', 28, .4, 90]], lfo: 1.6, dep: .5, wave: 'triangle'}),
    nOar: loop({nz: ['bandpass', 760, .8], lfo: .8, dep: .5}),
    nSea: loop({nz: ['lowpass', 420, .4, .7], lfo: .11, dep: .3}), nSurf: loop({nz: ['bandpass', 900, .35, .8], lfo: .16, dep: .45}), nGale: loop({nz: ['bandpass', 1900, .3], lfo: .23, dep: .35}),
    nUnder: loop({nz: ['lowpass', 130, .7, .5], osc: [['sine', 47, .25, 90]], lfo: .09, dep: .25, wet: 1}), nBub: loop({nz: ['bandpass', 620, 3.5, .4], lfo: 6.3, dep: .5, wet: 1}),
    nSail: loop({nz: ['bandpass', 380, .9, .6], lfo: 5.5, dep: .5}),
  });
}
// one sound: a filtered burst of noise, or a tone gliding from a to b. o: {at, len, vol, d, wet, rev, atk}
const outOf = o => { const c = Snd.c, g = c.createGain(), t = c.currentTime + (o.at || 0) + (o.d ? Math.min(3, o.d / (o.wet ? 1450 : 340)) : 0); let n = g; if (o.d > 60) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(160, 14000 / (1 + o.d / 90)); g.connect(f); n = f; } n.connect(o.wet ? Snd.wet : Sound.master); if (o.rev) { const r = c.createGain(); r.gain.value = o.rev; n.connect(r); r.connect(Snd.rev); } return [g, t]; };
const env = (g, t, o) => { const a = o.atk || .005, v = Math.min(1.6, o.vol); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + a); if (o.hold) g.gain.setValueAtTime(v, t + a + o.hold); g.gain.exponentialRampToValueAtTime(.0008, t + Math.max(a + (o.hold || 0) + .02, o.len)); };
function nz(type, f0, f1, q, o) { if (!(o.vol > .008)) return; const c = Snd.c, [g, t] = outOf(o), s = c.createBufferSource(), f = c.createBiquadFilter(); s.buffer = Sound.noise; s.loop = true; s.playbackRate.value = o.rate || 1; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + o.len); s.connect(f); f.connect(g); env(g, t, o); s.start(t, Math.random() * 1.5); s.stop(t + o.len + .1); }
function tone(type, f0, f1, o) { if (!(o.vol > .008)) return; const c = Snd.c, [g, t] = outOf(o), s = c.createOscillator(); s.type = type; s.frequency.setValueAtTime(f0, t); if (f1 !== f0) s.frequency.exponentialRampToValueAtTime(Math.max(8, f1), t + (o.glide || o.len)); let n = s; if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = o.q || .7; s.connect(f); n = f; } if (o.vib) { const l = c.createOscillator(), q = c.createGain(); l.frequency.value = o.vib[0]; q.gain.value = o.vib[1]; l.connect(q); q.connect(s.frequency); l.start(t); l.stop(t + o.len + .1); } n.connect(g); env(g, t, o); s.start(t); s.stop(t + o.len + .1); }
const thump = (f, v, len, o) => tone('sine', f, f * .36, Object.assign({len, vol: v, glide: len * .7}, o)), whoosh = (v, len, o) => { nz('bandpass', 500, 1700, .6, Object.assign({len, vol: v, atk: .06}, o)); nz('lowpass', 420, 160, .6, Object.assign({len: len * 1.2, vol: v * .8}, o)); };
const slosh = (v, len, o) => { nz('bandpass', 1500, 500, .5, Object.assign({len, vol: v, atk: .03}, o)); nz('lowpass', 500, 180, .6, Object.assign({len: len * 1.3, vol: v * .7, atk: .05}, o)); };
const gurgle = (v, n, o) => { for (let i = 0; i < n; i++) { const f = rnd(140, 460); tone('sine', f, f * rnd(1.5, 2.2), Object.assign({}, o, {at: (o.at || 0) + i * rnd(.05, .11), len: rnd(.05, .12), vol: v * rnd(.4, 1), atk: .012})); } };
const groan = (v, o) => { const f = rnd(46, 92); tone('sawtooth', f, f * rnd(.68, 1.35), Object.assign({len: rnd(.9, 2), vol: v, lp: rnd(260, 520), q: 6, atk: .18, vib: [rnd(3, 9), f * .05], wet: 1, rev: .8}, o)); if (Math.random() < .6) nz('bandpass', rnd(500, 1100), rnd(280, 600), 14, Object.assign({len: rnd(.3, .8), vol: v * 1.4, atk: .06, wet: 1, rev: .8}, o)); };
const pings = (f, v, o) => { tone('sine', f, f * .985, Object.assign({len: 1.5, vol: v, atk: .008, wet: 1, rev: 1.1}, o)); tone('sine', f * 2.01, f * 2, Object.assign({len: .5, vol: v * .12, wet: 1}, o)); };
// v: loudness here (1 beside you), o: {d} distance, u: is it under water
const SAY = {
  torpfire: (e, v, o) => { nz('lowpass', 900, 160, .7, {...o, len: .7, vol: v * .95}); thump(95, v * .9, .5, o); gurgle(v * .5, 9, {...o, at: .15}); nz('bandpass', 2600, 900, .8, {...o, len: .5, vol: v * .4}); },
  torprun: (e, v, o) => { const s = e.kind === 'scav'; tone('sawtooth', s ? 120 : 210, s ? 340 : 420, {...o, len: 1.6, vol: v * .3, lp: 900, atk: .3, vib: [19, 14], wet: 1, rev: .3}); if (s) nz('lowpass', 1400, 500, .5, {...o, len: 2, vol: v * .8, atk: .08}); },
  torpblast: (e, v, o) => { thump(62, v * 1.5, 1.9, {...o, wet: o.u, rev: o.u ? .8 : 0}); nz('lowpass', 340, 60, .6, {...o, len: 2.6, vol: v * 1.5, rate: .6, wet: o.u, rev: o.u ? .8 : 0}); nz('bandpass', 1100, 420, .4, {...o, at: .35, len: 3, vol: v * .55, atk: .5}); },
  dcblast: (e, v, o) => { nz('highpass', 2200, 1400, .5, {...o, len: .09, vol: v * .5, wet: 1}); thump(48, v * 1.5, 1.6, {...o, at: .05, wet: o.u, rev: o.u ? .9 : 0}); nz('lowpass', 260, 50, .7, {...o, at: .05, len: 2.2, vol: v * 1.3, rate: .5, wet: o.u, rev: o.u ? .9 : 0}); nz('bandpass', 900, 380, .4, {...o, at: .5, len: 2.4, vol: v * .4, atk: .4}); },
  dcdrop: (e, v, o) => { if (e.dud) return; nz('highpass', 1700, 1700, .6, {...o, len: .07, vol: v * .35}); slosh(v * .6, .7, {...o, at: .18}); },
  hedge: (e, v, o) => { for (let i = 0; i < 6; i++) { nz('lowpass', 800, 300, .7, {...o, at: i * .11, len: .22, vol: v * .7}); thump(130, v * .5, .18, {...o, at: i * .11}); } },
  minelay: (e, v, o) => { for (let i = 0; i < 4; i++) nz('bandpass', 1900, 1500, 5, {...o, at: i * .08, len: .06, vol: v * .5}); slosh(v * .7, .9, {...o, at: .4}); },
  deckgun: (e, v, o) => { nz('highpass', 900, 500, .5, {...o, len: .12, vol: v}); nz('lowpass', 700, 120, .6, {...o, len: .75, vol: v * 1.1}); thump(110, v * 1.1, .5, o); },
  bigturret: (e, v, o) => { nz('highpass', 700, 300, .5, {...o, len: .16, vol: v}); thump(58, v * 1.6, 1.7, o); nz('lowpass', 420, 50, .6, {...o, len: 2.8, vol: v * 1.5, rate: .5}); nz('lowpass', 200, 70, .5, {...o, at: .6, len: 4, vol: v * .4, atk: .5, rate: .4}); },
  ciws: (e, v, o) => { for (let i = 0; i < 7; i++) nz('bandpass', 1300, 800, 1.2, {...o, at: i * .017, len: .03, vol: v * .7}); tone('sawtooth', 72, 68, {...o, len: .16, vol: v * .5, lp: 700}); },
  broadside: (e, v, o) => { nz('bandpass', 700, 260, .5, {...o, len: .3, vol: v * 1.1}); thump(85, v * 1.4, .9, o); nz('lowpass', 380, 80, .6, {...o, len: 1.6, vol: v}); nz('bandpass', 2400, 900, .6, {...o, at: .12, len: 1.1, vol: v * .16}); },
  asmfire: (e, v, o) => { thump(80, v * .8, .4, o); whoosh(v * .8, 2.2, o); }, vlsfire: (e, v, o) => { nz('lowpass', 500, 900, .6, {...o, len: .4, vol: v}); whoosh(v, 2.6, {...o, at: .15}); }, samfire: (e, v, o) => { nz('highpass', 1200, 800, .5, {...o, len: .15, vol: v * .7}); whoosh(v * .7, 1.2, o); },
  harpoon: (e, v, o) => { thump(150, v * .9, .22, o); nz('lowpass', 1200, 400, .7, {...o, len: .25, vol: v * .8}); tone('triangle', 310, 180, {...o, at: .05, len: .9, vol: v * .25, vib: [31, 16]}); nz('bandpass', 2600, 3400, 7, {...o, at: .1, len: .8, vol: v * .22}); },
  wcannon: (e, v, o) => { nz('bandpass', 1500, 1300, .5, {...o, len: .6, vol: v * .42, atk: .12, hold: .15}); nz('highpass', 3200, 3200, .4, {...o, len: .55, vol: v * .16, atk: .12, hold: .15}); }, greek: (e, v, o) => { nz('lowpass', 620, 480, .8, {...o, len: .65, vol: v * .7, atk: .1, hold: .2}); nz('bandpass', 150, 110, 1.4, {...o, len: .65, vol: v * .7, atk: .1, hold: .2}); },
  lance: (e, v, o) => { tone('sawtooth', 2600, 110, {...o, len: .5, vol: v * .4, lp: 3800, rev: o.u ? .5 : 0}); nz('highpass', 2600, 700, .7, {...o, len: .4, vol: v * .8}); thump(75, v, .6, o); nz('bandpass', 3600, 1400, .8, {...o, at: .2, len: 1.6, vol: v * .2}); },
  kraken: (e, v, o) => { for (const [f, a] of [[38, 0], [57, .12], [41, 1.5]]) tone('sawtooth', f, f * (a > 1 ? .6 : 1.5), {...o, at: a, len: 2.6, vol: v * .8, lp: 330, q: 5, atk: .5, vib: [6.5, f * .16], wet: 1, rev: 1}); nz('lowpass', 240, 90, 1.5, {...o, len: 3.6, vol: v, atk: .7, wet: 1, rev: .8}); for (let i = 0; i < 4; i++) slosh(v * .5, .8, {...o, at: .8 + i * .55}); },
  ping: (e, v, o) => { const w = Math.max(v, .12); pings(1480, w * .42, {...o, d: 0}); for (const [a, k] of [[.62, .3], [1.3, .13], [2.1, .06]]) tone('sine', 1455, 1440, {at: a, len: .9, vol: w * k * .42, atk: .05, lp: 1700, wet: 1, rev: 1.4}); },
  pinged: (e, v, o) => { pings(1230, .34, {d: 0}); nz('bandpass', 1230, 1200, 9, {len: 1, vol: .16, wet: 1, rev: 1}); },
  cloakon: (e, v, o) => { for (const [f, a] of [[220, 0], [330, .08], [495, .16]]) tone('sine', f, f * 2.6, {...o, at: a, len: 1.1, vol: v * .16, atk: .12, vib: [11, f * .02]}); nz('bandpass', 700, 5200, 3, {...o, len: 1.1, vol: v * .16, atk: .3}); }, cloakoff: (e, v, o) => { for (const [f, a] of [[1290, 0], [860, .06], [570, .12]]) tone('sine', f, f * .34, {...o, at: a, len: .9, vol: v * .16, vib: [9, f * .02]}); nz('bandpass', 4600, 500, 3, {...o, len: .8, vol: v * .16}); },
  chaff: (e, v, o) => { nz('lowpass', 1100, 400, .7, {...o, len: .16, vol: v * .7}); for (let i = 0; i < 9; i++) nz('highpass', 4200, 5200, .6, {...o, at: .08 + i * .09 + Math.random() * .04, len: .07, vol: v * .13}); }, noisemaker: (e, v, o) => { slosh(v * .4, .4, o); nz('bandpass', 2300, 1900, 1.3, {...o, at: .3, len: 3, vol: v * .3, atk: .2, wet: 1}); gurgle(v * .35, 18, {...o, at: .3, wet: 1}); },
  floodin: (e, v, o) => { slosh(v * .7, 1.4, o); gurgle(v * .45, 12, {...o, at: .2}); thump(70, v * .4, .5, o); },
  crush: (e, v, o) => { const k = e.v || .5; if (e.k === 'buckle') { nz('bandpass', 420, 160, 2.2, {...o, len: .5, vol: v * k * 1.2, wet: 1, rev: 1}); thump(90, v * k * 1.1, .6, {...o, wet: 1, rev: .8}); nz('highpass', 1800, 900, .7, {...o, len: .12, vol: v * k * .7, wet: 1, rev: .6}); } groan(v * k * .5, o); if (k > .5) groan(v * k * .35, {...o, at: .4}); },
  blow: (e, v, o) => { const l = e.em ? 3.6 : 1.8; nz('highpass', 1500, 700, .5, {...o, len: l, vol: v * (e.em ? .7 : .38), atk: .05, hold: l * .3}); nz('lowpass', 300, 150, .8, {...o, len: l * 1.2, vol: v * (e.em ? 1 : .5), atk: .1}); gurgle(v * .4, e.em ? 30 : 14, {...o, at: .3, wet: 1}); },
  dive: (e, v, o) => { for (let i = 0; i < 2; i++) { tone('sawtooth', 235, 430, {...o, at: i * .85, len: .42, vol: v * .3, lp: 1300, q: 3, atk: .05, hold: .15}); tone('sawtooth', 430, 270, {...o, at: i * .85 + .3, len: .42, vol: v * .3, lp: 1100, q: 3, atk: .04}); } slosh(v * .3, 2.4, {...o, at: 1.5}); gurgle(v * .3, 16, {...o, at: 1.6, wet: 1}); },
  sinking: (e, v, o) => { if (e.life) { slosh(v * .7, 1, o); return; } for (let i = 0; i < 4; i++) groan(v * .75, {...o, at: i * 1.1}); gurgle(v * .5, 40, {...o, at: .5, wet: 1}); slosh(v * .6, 3.4, {...o, at: .4}); thump(44, v, 2, {...o, at: 1.4}); },
  anchor: (e, v, o) => { const k = e.k || 'drop'; if (k === 'bite' || k === 'home') { thump(120, v * .7, .3, o); nz('bandpass', 1500, 900, 4, {...o, len: .3, vol: v * .5}); return; } const n = k === 'drop' ? 22 : 13, s = k === 'drop' ? .055 : .12; for (let i = 0; i < n; i++) nz('bandpass', rnd(1500, 2700), 1300, 6, {...o, at: i * s * rnd(.9, 1.1), len: .06, vol: v * rnd(.3, .6)}); if (k === 'drop') slosh(v * .7, .9, {...o, at: .35}); },
  horn: (e, v, o) => { const b = e.big === undefined ? 1 : sat(e.big > 1 ? e.big / 3 : +e.big), f = mix(196, 82, b), l = mix(1.1, 2.3, b); for (const [m, k] of [[1, 1], [1.498, .62], [2.005, .4]]) for (const q of [-.6, .7]) tone('sawtooth', f * m * .97 + q, f * m + q, {...o, len: l, glide: .12, vol: v * .28 * k, lp: mix(1500, 720, b), q: 1.6, atk: .09, hold: l * .72}); },
  sailluff: (e, v, o) => { if (e.torn) { nz('highpass', 1500, 3200, .6, {...o, len: .5, vol: v * .8}); nz('bandpass', 800, 300, .8, {...o, len: .4, vol: v * .7}); } for (let i = 0; i < 7; i++) nz('bandpass', rnd(260, 520), 180, 1.1, {...o, at: i * rnd(.09, .15), len: .13, vol: v * rnd(.3, .7), atk: .015}); },
  crane: (e, v, o) => { tone('sawtooth', 62, 88, {...o, len: .9, vol: v * .28, lp: 520, atk: .12, hold: .4}); nz('bandpass', 1700, 1500, 4, {...o, len: .12, vol: v * .4}); },
};
// the shortest time between two of the same (for ones sent many times a second)
const GAP = {ciws: .09, wcannon: .3, greek: .32, crush: .35, floodin: .5, blow: .6, sailluff: .5, torprun: .2, crane: .35, hedge: .3, deckgun: .04, dcblast: .04, dcdrop: .05};
Naval.on('sound', (X, e, k, d, sim) => {
  const f = SAY[e.t]; if (!f || !Snd.ok || !X.on) return; const now = Snd.c.currentTime, g = GAP[e.t] || .02, key = e.t + (e.t === 'anchor' || e.t === 'crush' ? e.k : ''); if (now - (Snd.last[key] || -9) < g) return; Snd.last[key] = now;
  const wet = e.y !== undefined && sim.depthAt(e.x, e.y, e.z) > .5, big = {bigturret: 5, torpblast: 3.5, dcblast: 3, horn: 5, kraken: 4, deckgun: 2, broadside: 2.5, sinking: 2.5, asmfire: 2, vlsfire: 2}[e.t] || 1;
  // big sounds carry; water carries sound to a camera that is under it, and keeps it from one that isn't
  const v = 1 / (1 + d / (35 * big)) * (wet && !O.under ? .75 : 1); f(e, v, {d, u: wet ? 1 : 0});
});
const NOISE = {screw: ['nScrew', .3, 34, 5, 210], bigscrew: ['nBig', .5, 21, 1.8, 110], marine: ['nOut', .14, 70, 12, 600], pumpjet: ['nPump', .07, 118, 0, 320], waterjet: ['nJet', .26, 96, 23, 1150], outboard: ['nOut', .24, 82, 14, 700], azipod: ['nPod', .16, 176, 7, 260], bowthrust: ['nPod', .12, 176, 7, 260], paddle: ['nPad', .34, 28, 1.6, 520], oar: ['nOar', .14, 0, .8, 760]};
Naval.on('soundLoop', (X, sim, cam, dt) => {
  if (!X.ctx || !X.ready) return; if (!Snd.ok) sndInit(X); const V = X.v, T = X.ctx.currentTime, on = O.on, u = on && O.under;
  if (u !== Snd.u) { Snd.u = u; Snd.lp.frequency.cancelScheduledValues(T); Snd.lp.frequency.setTargetAtTime(u ? 420 : 20000, T, u ? .05 : .09); Snd.air.gain.setTargetAtTime(u ? .75 : 1, T, .06); if (on) slosh(u ? .35 : .25, .7, {wet: 1, d: 0}); }
  // engines: the loudest near you of each kind sets the note, and all of them add up to the volume
  const best = Snd.best || (Snd.best = {}); for (const k in best) best[k][0] = best[k][1] = 0;
  if (sim.water > -1e8) for (const e of sim.engines) { const N = NOISE[e.type]; if (!N) continue; const B = sim.blocks[e.b], l = Math.abs(e.level || 0); if (B.dead || l < .01) continue; const o = e.b * 3, k = N[1] * (.35 + .65 * l) * Math.min(1, l * 6) / (1 + hyp(sim.bc[o] - cam.x, sim.bc[o + 1] - cam.y, sim.bc[o + 2] - cam.z) / (B.t === 'bigscrew' ? 60 : 32)), q = best[N[0]] || (best[N[0]] = [0, 0, N]); if (k > q[0]) { q[1] = l; q[2] = N; } q[0] = Math.max(q[0], k) + Math.min(q[0], k) * .25; }
  for (const k in best) { const [g, l, N] = best[k], v = V[k]; X.set(v, Math.min(.6, g), .15); if (g > .003) { const p = .55 + .65 * l; if (v.o) v.o.forEach((s, i) => s.frequency.setTargetAtTime(v.of[i] * p, T, .2)); if (v.lfo) v.lfo.frequency.setTargetAtTime(N[3] * (.35 + .9 * l), T, .2); v.f.frequency.setTargetAtTime(N[4] * (.7 + .6 * l), T, .2); } }
  if (!on) { for (const k of ['nSea', 'nSurf', 'nGale', 'nUnder', 'nBub', 'nSail']) X.set(V[k], 0, .2); return; }
  // the sea itself: swell, the shore, wind off the tops, and the quiet roar underneath
  const st = O.st, up = Math.max(0, cam.y - O.lvlNow), near = 1 / (1 + up / 30), bd = bed.h ? O.lvlNow - bed.h(cam.x, cam.z) : 50; if ((Snd.st = (Snd.st || 0) - dt) <= 0) { Snd.st = .4; let s = 0; for (let k = 0; k < 8; k++) { const a = k * .785, d1 = O.lvlNow - bed.h(cam.x + Math.cos(a) * 26, cam.z + Math.sin(a) * 26), d2 = O.lvlNow - bed.h(cam.x + Math.cos(a) * 70, cam.z + Math.sin(a) * 70); if (d1 * bd < 0) s += .5; if (d1 * d2 < 0) s += .3; } Snd.shore = Math.min(1, s); }
  X.set(V.nSea, u ? 0 : (.035 + .22 * st) * near, .4); V.nSea.f.frequency.setTargetAtTime(300 + 420 * st, T, .5); X.set(V.nSurf, u ? 0 : Snd.shore * (.05 + .16 * st) * near, .5); X.set(V.nGale, u ? 0 : Math.max(0, st - .45) * .2 * near, .6);
  X.set(V.nUnder, u ? .16 + Math.min(.14, O.dep * .002) : 0, .1); const sp = hyp(...sim.vel); X.set(V.nBub, u ? Math.min(.12, .012 + sp * .008) : 0, .2);
  let fl = 0; for (const b of Naval.parts(sim, 'sail')) { const s = sim.blocks[b].sl; if (s && s.luff > .3) fl = Math.max(fl, sat(s.luff) / (1 + hyp(sim.bc[b * 3] - cam.x, sim.bc[b * 3 + 1] - cam.y, sim.bc[b * 3 + 2] - cam.z) / 40)); } X.set(V.nSail, u ? 0 : fl * .2, .2);
  if (O.slap && (Snd.slapT -= dt) <= 0) { const q = O.slap; thump(75, q * .5, .3, {d: 0}); slosh(q * .45, .8, {d: 0}); O.slap = 0; Snd.slapT = .35; } else if (O.slap) O.slap *= Math.exp(-dt * 3);
  // gulls, on calm days near land
  if ((Snd.gull -= dt) <= 0) { Snd.gull = rnd(5, 17); if (!u && !O.planet && O.view.tod !== 'night' && O.clear > .3 && st < .5 && up < 120 && (Snd.shore > 0 || bd < 14)) { const n = 2 + (Math.random() * 4 | 0), v = rnd(.03, .09), f = rnd(1050, 1450); for (let i = 0; i < n; i++) { const o = {at: i * rnd(.26, .36), len: .26, vol: v * (1 - i / n * .5), lp: 3600, atk: .03, vib: [27, 40]}; tone('sawtooth', f * 1.05, f * .72, o); tone('triangle', f * 2.1, f * 1.45, {...o, vol: o.vol * .7}); } } }
  // steel complaining, deep down
  if ((Snd.creak -= dt) <= 0) { const o = Naval.body(sim, sim.player), dp = o ? sim.depthAt(o.c[0], o.c[1], o.c[2]) : -1; Snd.creak = dp > 25 ? rnd(4, 14) / (1 + dp / 150) : 3; if (dp > 25) groan(Math.min(.32, .05 + dp / 700), {}); }
});
