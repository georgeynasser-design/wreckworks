# Naval modules

Boats, submarines and sea warfare for Wreckworks. The engine is `game/index.html` (one 18,000-line file). The naval code lives here as modules and `scripts/naval.mjs` copies it into the game between markers.

## Rules

- **Each module is one file with one owner.** Never edit another module, `00-core.js` or `game/index.html`. If you need something that isn't there, work round it (you can wrap a `Sim.prototype` method from your own module) and say so in your report.
- Each file is wrapped in its own function when it is copied in, so your names stay private. Everything at the top level of the game's main script is in reach: `Sim`, `BT`, `BT_KEYS`, `SCENES`, `TERRAINS`, `PRESETS`, `P()`, `cellsBox`, `tower`, `buildStruct`, `Net`, `Sound`, `Fight`, `THREE`, `DIRS`, `clamp`, `smooth`, `v3n`, `Naval`, `Sea`, and so on. Read `00-core.js` first, all of it.
- Modules run after every engine class exists and before the app starts. `Naval.app`, `Naval.view`, `Naval.cam` and `Naval.toast` are set by the `boot` hook.
- **Don't add parts** or change their order in the table. You may adjust the numbers and description of your own parts, from your module: `Object.assign(BT.x, {...})`. Keep `d` true to what the part really does.
- Match the code around you: compact, commented where the reason isn't obvious, plain Australian English in anything the player reads. No new files, libraries, images or network requests. Everything is drawn and synthesised in code.
- Original work only: no names, designs or art from existing games.

## Units and axes

Metres, kilograms, seconds, newtons. A block is a 1 m cube. y is up; a vehicle's nose points along +x (`DIRS`: 0 forward, 1 up, 2 back, 3 down, 4 right (+z), 5 left). `sim.frame` is the player's axes [fwd xyz, up xyz, right xyz]. Physics runs at 960 steps a second, a frame at up to 60. **Anything in the `forces` hook must be very cheap** (no allocation, no loops over all blocks): work out forces once a frame and apply them there. Every player's vehicle is a soft body: put forces on a block's 8 nodes (`B.n`) through `sim.fx/fy/fz`, and spread big ones over many blocks or they tear the block off (see `e.sn`/`JET_LOCAL` in `engineForces`).

## Modules

| File | Owns | Parts (behaviour **and** 3D model) |
|---|---|---|
| `10-float.js` | Buoyancy, watertight compartments, flooding, sinking, capsizing, pumps | hull hhull phull bulkhead deck keel cork porthole rambow pump rampanel anechoic (models only for the last two) |
| `11-drive.js` | Propellers, steering, foils | screw bigscrew pumpjet waterjet outboard azipod bowthrust paddle oar rudder hydrofoil helm |
| `12-sail.js` | Wind, sails, mooring, fittings | sqsail lateen spinnaker mast seaanchor navlight searchlight horn lifeboat |
| `13-sub.js` | Diving, depth, crush, periscope | ballast bballast airflask trimctl diveplane periscope snorkel conn |
| `14-torpedo.js` | Torpedoes, depth charges, mines, underwater blasts | torptube htorptube deckt supercav dcrack dcgun hedgehog asroc seamine |
| `15-guns.js` | Naval guns and missiles | deckgun bigturret ciws broadside asm vls sam |
| `16-special.js` | Special weapons and machinery | harpoon watercannon greekfire seagun kraken davit dockclamp claw |
| `17-sensors.js` | Radar, sonar, cloaking, jamming, decoys, the scope | radar bigradar sonar towsonar cloak jammer chaff noisemaker buoyrack; rampanel and anechoic behaviour |
| `18-ocean.js` | How the sea looks and sounds | none: waves, foam, wakes, underwater light, bubbles, spray, all naval sound |
| `19-battle.js` | The naval scene, computer-run ships, the battle game | none |
| `20-hatch.js` | Hatches: opening, the lid, ladders, doors two high | hatch |

Every module also adds one or two `PRESETS` that show off its parts (`PRESETS.key = {n: 'Name', make() { const f = P(); ...; return f.cells(); }}`), under 160 blocks each, tested to float upright, drive and not fall apart. Battle's go in its own fleet list as well.

## Hooks: `Naval.on(name, fn)`

| Hook | Arguments | When |
|---|---|---|
| `boot`, `ready` | app, view | once: before and after the interface is built |
| `block` | sim, B, b, cell | a block joined a sim (cell is null for a remote player's, `B.ghost`) |
| `world` | sim, cells, opts | a world was built (also for the builder's preview, where `opts.noProps` is true) |
| `input` | s, app, dt, {keys, touch, cam, view, chars} | each frame before physics; may change `s.input` and `s.aux` |
| `frame` | sim, dt | once a frame, before weapons and physics |
| `forces` | sim, h | **every substep**, before water forces |
| `after` | sim, dt | once a frame, after physics |
| `engine` | sim, e, B, dt | return a level (-1..1) for engine e, or nothing to leave it alone. Must cover all vessels, not only the player's |
| `blast` | sim, x, y, z, R, S, src | return `{R, S}` to change an explosion |
| `explode` | sim, x, y, z, R, S, src | an explosion is about to happen |
| `hidden` | sim, S, pos | return true to keep structure S off lock-on |
| `lockWeapon` | sim | return true if the player has a weapon that uses lock-on |
| `event` | e, sim, app | each `sim.events` entry |
| `level` / `ghostLevel` | s, B, b / sim, B, b, lv | 0..31 state of a naval block sent to and received from other players |
| `presence` | sim, nv | add your own key to `nv`: tiny (all of it shares 4 KB with the vehicle). Read others' at `sim.structs[sid].nv` and check every field: it is untrusted |
| `net` | sim, kind, p, data, {sid, by} | a `Naval.send(sim, kind, p, data)` from another player; check every field |
| `env`, `view`, `render`, `camera` | view,key,sc / view,sim,dt / view,target / camera,sim,app,dt | scene built / each frame / just before drawing / camera placed |
| `hud` | sim, app | ten times a second |
| `sound`, `soundLoop` | Sound, e, k, d, sim / Sound, sim, cam, dt | each event / each frame |

An engine type: `Naval.engines.screw = (sim, e, B, d, h) => newtons` (every substep: cheap). Weapons: `Naval.weapon(wpn, {fire(sim, b, {dir, tgt, at}), range, kind, key})`, which **both** the player's keys and computer-run ships use, so `fire` must work for any structure and handle its own reload and ammo. Turrets aim by setting `B.aim` (world unit vector). Buttons and keys: `Naval.action({...})`. Models: `Naval.models.part = (o, B, kit) => {...}` with `o.g` the group (y is up along the arrow for `dir` parts, `turret()` for turrets) and `o.anim = (o, B, sim, dt) => {}`; copy the style of the `S.*` models in `PartKit`.

**Damage to players:** each player's own game decides damage to their own vehicle. A shot is sent once with `Naval.send`, and every game replays it. Look at how `fireMissile`, `spawnBomb` and `applyEvent` do it. Use `sim.hurt(b, amt, {by, k})`, `sim.explode(...)`, `sim.tagProj`, `sim.boomTag`.

## Shared state (agreed names)

- `B.flood` 0..1 (owner: float), `B.balFill` 0..1 (owner: sub). The core turns both into lost buoyancy.
- `S.foe` on a structure: a computer-run ship (owner: battle). `{side, kind, name, thr: -1..1, helm: -1..1, dive: -1..1, depth}`; drive, sub and sail obey `thr`, `helm` and `dive` for structures with `S.foe`.
- `Naval.st(sim).noise[sid]`: how loud a vessel is, 0..1 (owner: drive writes engine noise each frame; torpedo and sensors read it).
- `Naval.contacts(sim)`: what the player can see, `[{sid, p, v, kind: 'ship'|'sub'|'air'|'torp'|'missile'|'false', src: 'radar'|'sonar'|'eye', q: 0..1, name}]` (owner: sensors). Treat it as possibly missing.
- `Naval.canDetect(sim, fromSid, toSid)` 0..1 (owner: sensors), so computer-run ships are fooled by the same cloaks and silence.
- `Naval.decoys`: `[{p, t, kind: 'chaff'|'noise', sid}]` (owner: sensors). Missiles and torpedoes read it.
- `Naval.torps(sim)`: live torpedoes `[{p, v, sid, tgt, kind}]` (owner: torpedo). `Naval.asms(sim)`: live naval missiles, same shape (owner: guns).
- `Naval.floodAt(sim, b, amount)`: opens a hole or pours in water at a block, amount 0..1 (owner: float). Weapons call it if it exists.
- Events for sound and effects: `Naval.emit(sim, 'torpfire', p, {...})`. Names in use: torpfire, torprun, torpblast, dcdrop, dcblast, hedge, minelay, deckgun, bigturret, ciws, broadside, asmfire, vlsfire, samfire, harpoon, wcannon, greek, lance, kraken, ping, pinged, cloakon, cloakoff, chaff, noisemaker, floodin, crush, blow, dive, sinking, anchor, horn, sailluff, crane. Ocean gives each one a sound.

## Keys

`[` blow and rise, `]` flood and dive, Backspace emergency blow, `/` torpedoes, `-` depth charges and mines, `'` sonar ping, `\` anchor, `7` decoys (`share: true`, with flares), G guns, Y missiles, F2 radar on/off, F4 cloak, F6 jammer, F7 periscope, F8 depth charge setting, F9 grapple/clamp, F10 catapult, PageUp / PageDown sails up and down, Insert horn, Delete kraken. Everything must have a button too: phones have no keyboard.

## Testing

```bash
node scripts/naval.mjs --only 14 --out /tmp/p14.html
```

```bash
node scripts/play.mjs /tmp/p14.mjs /tmp/p14.html
```

`play.mjs` runs your steps in headless Chrome (three at a time across all testers, so it may queue) and saves screenshots; read its header. `window.__ww` has `app` (`app.sim`), `Naval`, `loadPreset(key)`, `goScene(key)`, `setCells(cells)`, `makeWorld`, `keys` and more. For physics, step a sim yourself, which is much faster than waiting: `for (let i = 0; i < 600; i++) { s.update(1/60); s.events.length = 0; }`. **Always pass `--out`; never write `game/index.html`**, and put test files in the scratchpad under names starting with your module number. Use `--only` with other numbers to try your module next to others once they exist.
