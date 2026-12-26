# Physics modes

Three modes, picked in Settings, Physics: Standard (`''`, unchanged), `'arcade'` and `'real'` (Ultra realistic). The core is `PHYS` in `game/index.html` (just before `class Sim`); the switch, readout and boost are `12-physics.js`; the effects are modules that hook in:

| File | Covers | Shared values it owns |
| --- | --- | --- |
| `71-ground.js` | wheels, tyres, tracks, surfaces, jumps | `Ty.gk` (grip multiplier on `w.ty`) |
| `72-air.js` | wings, props, jets, rotors, rockets, wind, pilot | `s.baf` changes |
| `73-sea.js` | hulls, screws, sails, subs, waves | |
| `74-crash.js` | strength, fatigue, heat, fire, impacts, blasts, crew | `s.strK` |

Each module may only change what it owns. Standard must stay exactly as it is: never patch `Sim.prototype` in a way that acts when `s.ph` is `''`.

## Hooks: `PHYS.on('arcade' | 'real' | 'both', name, fn)`

- `world(s, cells, opts)`: a world was just made. `input(s, dt, I)`: once a frame, after the keys were read; change `I.drive .steer .pitch .roll .yaw .throttle .brake` (-1..1; positive pitch is nose down).
- `frame(s, dt)`: once a frame before the physics; `after(s, dt)`: after it. Do slow work here.
- `forces(s, h)`: every substep (about 10 to 20 a frame): add to `s.fx/fy/fz[node]`, newtons. Must be very cheap: work out coefficients in `frame`, only apply them here.
- `aero(s)`: every 4th substep, after each block's air force is in `s.baf[b*3..]`; change it. `s.blocks[b].alpha` is a wing's angle of attack.
- `thrust(s, e, B, T, d, h)`: returns an engine's new thrust (N). `blast(s, q)`: change `q.R`, `q.S`.

Helpers: `PHYS.st(s).yourKey` for state; `PHYS.mine(s)` the player's block ids; `PHYS.feature(mode, id, name, note)` gives `{on}`, a switch in Settings (check it every time); `PHYS.hud(mode, id, s => null | {label, value, bar, warn})`; `PHYS.boost(s)` 0..1 and `PHYS.addBoost(s, x)`; `UP.now` (`X`): `wheels, flyer, wet, air, airT, gndT, gap, wing`; `Naval.*` helpers. `s.com .vel .omega .frame` (forward 0-2, up 3-5, right 6-8), `s.basis(b)` then `s.bc[b*3..]` centre and `s.bax[b*9..]` axes, `s.blockVel(b, out)`, `s.puff(...)`, `s.spark(...)`.

## Rules

- Player help (steering, levelling, boost) acts only on `s.player`. Real physics acts on every awake vehicle that isn't a ghost: skip `B.ghost`, `e.ghost`, dead blocks and asleep structures (`s.awakeS[sid]`). Other players' vehicles are ghosts, driven by their own computers.
- `s.structs[s.player].foe` means the computer is steering the watched ship: no player help then.
- Never put NaN in a force: guard every division and square root. Clamp damping so one substep can't reverse a velocity (`k <= .5 * m / h`).
- Cost: under 0.3 ms a frame for a 40-block build and 1 ms for 170 blocks. No arrays or closures made in `forces`, `aero` or `thrust`.
- Don't call `terrain.h` in long loops in the open world: it builds a 64 m tile for each new place (a search of the map once froze the game for a minute). `s.hFast(x, z)` is cheap.
- Zero-g, no air (`s.rho === 0`), no ground and no water must all work.

## Testing

`node scripts/simtest.mjs test.mjs` runs the physics in Node (read its header). It loads the modules straight from `game/up`, so nothing needs building first. To see it: `node scripts/up.mjs --out /tmp/x.html`, then `node scripts/play.mjs steps.mjs /tmp/x.html`.
