// Runs the game's physics in Node, without a browser, with the physics-mode modules loaded.
//   node scripts/simtest.mjs test.mjs [args]      test.mjs exports default async (T) => {...}
// T.world(cells or preset key, {mode: ''|'arcade'|'real', scene: 'flat', noProps: true, origin: [x,y,z]})  a world in that mode
// T.run(s, seconds, f)   steps it at 60 a second; f(i, s) runs before each step (set s.input.drive, .steer, .brake, .throttle...),
//                        and the 'input' hooks run after it, as in the game
// T.speed(s) m/s, T.alive(s) blocks left, T.ms(s, seconds) physics ms per frame, T.G has Sim PHYS Naval BT PRESETS SCENES WHEELX UP...
import {readFileSync, readdirSync} from 'node:fs'; import vm from 'node:vm'; import path from 'node:path'; import {fileURLToPath, pathToFileURL} from 'node:url'; import {createRequire} from 'node:module';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), html = readFileSync(root + '/game/index.html', 'utf8');
const stub = () => { const f = function () {}; const p = new Proxy(f, {get(t, k) { if (k === Symbol.toPrimitive) return () => 0; if (k === 'length') return 0; if (k === Symbol.iterator) return function* () {}; if (k === 'width' || k === 'height') return 64; if (k === 'data') return new Uint8ClampedArray(64 * 64 * 4); if (k === 'then') return undefined; return p; }, set: () => true, has: () => true, apply: () => p, construct: () => p}); return p; };
const doc = stub(), set = (k, v) => Object.defineProperty(globalThis, k, {value: v, writable: true, configurable: true});
for (const [k, v] of Object.entries({document: doc, navigator: {userAgent: 'node'}, localStorage: {getItem: () => null, setItem() {}, removeItem() {}}, addEventListener() {}, removeEventListener() {}, requestAnimationFrame() {}, cancelAnimationFrame() {}, innerWidth: 1280, innerHeight: 760, devicePixelRatio: 1, matchMedia: () => ({matches: false, addEventListener() {}, addListener() {}}), location: {search: '', href: 'http://x/', hash: ''}, getComputedStyle: () => doc, ResizeObserver: class { observe() {} }, Image: class {}, Path2D: class {}, HTMLElement: class {}, AudioContext: class {}})) set(k, v);
globalThis.window = globalThis.self = globalThis;
{ const m = {exports: {}}; new Function('module', 'exports', readFileSync(root + '/node_modules/three/build/three.min.js', 'utf8'))(m, m.exports); globalThis.THREE = m.exports.Scene ? m.exports : globalThis.THREE; }
const parts = [...html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]), mark = '/*END NAVAL:modules*/', at = parts.findIndex(p => p.includes(mark));
if (at < 0) throw Error('main script not found');
for (const q of parts.slice(0, at)) vm.runInThisContext(q);
const main = parts[at], i = main.indexOf(mark) + mark.length;
const want = 'Sim PHYS Naval Sea BT PRESETS SCENES TERRAINS makeWorld buildStruct NF_ALIVE LF_BROKEN WHEELX WINGX ICE JET DIRS SUB Net'.split(' ');
globalThis.G = {};
// the main script is cut off before the app starts, so its top-level names are reached from inside it
globalThis.__up = {};
const mods = readdirSync(root + '/game/up').filter(f => /^(12|7[1-9])-.*\.js$/.test(f) && !f.startsWith('70')).sort();
const tail = `;for (const k of ${JSON.stringify(want)}) { try { G[k] = eval(k); } catch (e) {} }
const UP = G.UP = {now: {sim: null, gap: 0, low: 0, air: false, airT: 0, gndT: 9, flyer: false, wheels: 0, wet: false}, ld: (k, d) => d, sv() {}, toast(t) { G.toasts.push(t); }, esc: x => x, help() {}, toggle() {}, foot: () => false, replay: () => false}; G.toasts = [];
G.keys = {}; window.__ww = {app: {mode: 'run', sim: null, scene: 'flat', throttle: 0, trim: 0}, keys: G.keys, PHYS, Naval, Sound: {}, view: {camera: {position: {x: 0, y: 0, z: 0}}}, Net: {peers: () => []}, Chars: {on: false}, SCENES, BT, PRESETS};
Naval.app = window.__ww.app; Naval.toast = UP.toast; Naval.restart = () => {}; Naval.view = window.__ww.view;
${mods.map(f => `try { (function () {\n${readFileSync(root + '/game/up/' + f, 'utf8')}\n})(); } catch (e) { console.error('module ${f}:', e); process.exitCode = 1; }`).join('\n')}
throw new Error('__STOP__');`;
try { vm.runInThisContext(main.slice(0, i) + tail, {filename: 'game.js'}); } catch (e) { if (e.message !== '__STOP__') throw e; }
const X = G.UP.now;
function watch(s, dt) {   // what 05-state.js works out in the game
  const L = s.structs[s.player].blocks; if (X.sim !== s) Object.assign(X, {sim: s, airT: 0, gndT: 9});
  let lo = 1e9, k = 0, wing = 0, U = 0, m = 0; for (const b of L) { const B = s.blocks[b]; if (B.dead) continue; if (B.bt.aero || B.bt.cwing) wing++; for (const n of B.n) { lo = Math.min(lo, s.py[n]); m += s.nm[n]; } }
  X.wheels = 0; for (const w of s.wheels) if (w.sid === s.player && s.nf[w.hubA] & 1) { X.wheels++; for (const n of w.rim) if (s.py[n] < lo) lo = s.py[n]; }
  let T = 0; for (const e of s.engines) if (s.blocks[e.b].sid === s.player && !s.blocks[e.b].bt.naval && e.type !== 'marine') { const t = Math.abs(e.T || 0), d = G.DIRS && G.DIRS[e.rot]; T += t; if (d && Math.abs(d[1]) > .5) U += t; }
  X.wing = wing; X.flyer = T > 0 && (wing >= 4 || U > m * 8); const h = s.ground ? s.terrain.h(s.com[0], s.com[2]) : -1e9, sea = s.water > -1e8 ? s.water : -1e9;
  X.low = lo; X.wet = sea > h; X.gap = lo - Math.max(h, sea); X.air = X.gap > .55; if (X.air) { X.airT += dt; X.gndT = 0; } else { X.gndT += dt; if (X.gndT > .25) X.airT = 0; }
}
const T = {G,
  world(c, o) { o = o || {}; G.PHYS.mode = o.mode || ''; const cells = typeof c === 'string' ? G.PRESETS[c].make() : c, s = G.makeWorld(cells, o.scene || 'flat', Object.assign({noProps: true}, o)); window.__ww.app.sim = s; window.__ww.app.scene = o.scene || 'flat'; s.events.length = 0; s.measure(0); return s; },
  run(s, sec, f) { for (let k = 0, n = Math.round(sec * 60); k < n; k++) { watch(s, 1 / 60); if (f) f(k, s); if (s.ph) G.PHYS.run(s, 'input', 1 / 60, s.input); s.update(1 / 60); T.events.push(...s.events); s.events.length = 0; if (s.netEv) s.netEv.length = 0; } return s; },
  events: [], speed: s => Math.hypot(s.vel[0], s.vel[1], s.vel[2]), alive: s => s.structs[s.player].blocks.filter(b => !s.blocks[b].dead).length,
  ms(s, sec, f) { const t = performance.now(); T.run(s, sec, f); return (performance.now() - t) / (sec * 60); }};
await (await import(pathToFileURL(path.resolve(process.argv[2])).href)).default(T, process.argv.slice(3));
process.exit(process.exitCode || 0);
