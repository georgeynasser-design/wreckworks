// ======================= Naval: shared core =======================
// Boats, submarines and sea warfare. This file holds what every naval module shares: the hooks the engine calls, the parts
// list, the moving sea surface and a few helpers. The modules themselves (game/naval/1x-*.js) each add one system.
// See game/naval/README.md. The files are copied into game/index.html by scripts/naval.mjs.
const Naval = {
  hooks: {}, engines: {}, weapons: {}, models: {}, actions: [], app: null, view: null, toast: () => {},
  on(name, fn) { (this.hooks[name] || (this.hooks[name] = [])).push(fn); },
  // one module's mistake must never stop the game (or the other modules): report it a few times and carry on
  oops(name, e) { const k = name + e.message, n = (this._e || (this._e = {}))[k] = (this._e[k] || 0) + 1; if (n < 3) console.error('naval ' + name, e); },
  run(name, ...a) { const L = this.hooks[name]; if (L) for (const f of L) { try { f(...a); } catch (e) { this.oops(name, e); } } },
  // the first hook that gives an answer
  ask(name, ...a) { const L = this.hooks[name]; if (L) for (const f of L) { try { const r = f(...a); if (r !== undefined && r !== null) return r; } catch (e) { this.oops(name, e); } } return undefined; },
  // how a weapon type is fired by anything (the player's keys, computer-run ships): fire(sim, b, {dir, tgt, at}) -> truthy if it shot.
  // o: {fire, range, kind: 'gun'|'missile'|'torpedo'|'depth'|'mine'|'other', key: 'fire'|'missile'|'torpedo'|'depth'|null}
  weapon(kind, o) { this.weapons[kind] = o; },
  // an action button (and key) shown while when(sim) is true: {id, label, key: 'Slash', cap: '/', when(sim), press(sim, app), hold, on(sim), badge(sim)}
  // hold: true means it acts while held; read it with Naval.held(id). label can be a function of sim.
  action(o) { this.actions.push(o); },
  heldA: {}, held(id) { return !!this.heldA[id]; },
};

// ---------- the parts ----------
// Added after every other part, in a fixed order: share codes and the network know a part by its place in the list, so
// new naval parts go at the END of this table. naval: 1 marks them all.
{
  const N = 7, W = 8, add = (k, o) => { BT[k] = Object.assign({naval: 1, tile: o.cat === W ? 26 : 1, mat: 'steel'}, o); };
  // hull and deck
  add('hull',      {n: 'Hull plate', cat: N, m: 42, vol: .92, tile: 0, hull: 1, wt: 1, col: '#5d6f7f', d: 'Sealed steel hull: floats high. Close off a space with these and the air inside floats you too, until something punches a hole in it.'});
  add('hhull',     {n: 'Armoured hull', cat: N, mat: 'armor', m: 130, vol: .9, tile: 29, hull: 1, wt: 1, col: '#47525d', d: 'Battleship belt armour that still floats: shrugs off shells, slower to flood.'});
  add('phull',     {n: 'Pressure hull', cat: N, mat: 'titan', m: 95, vol: .9, tile: 2, hull: 1, wt: 1, crush: 260, col: '#39434d', d: 'For submarines: holds to 260 m down. Ordinary hull starts to buckle at about 60 m.'});
  add('bulkhead',  {n: 'Bulkhead', cat: N, m: 40, vol: .85, tile: 0, wt: 1, bulk: 1, col: '#7b8894', d: 'A watertight wall inside the hull. A hit floods only the compartment it opened, not the whole ship.'});
  add('deck',      {n: 'Deck planking', cat: N, mat: 'wood', m: 16, vol: .9, tile: 4, wt: 1, col: '#b98d5a', d: 'Teak deck. Light, floats, keeps the sea out from above.'});
  add('keel',      {n: 'Keel', cat: N, mat: 'lead', m: 260, vol: .05, tile: 10, keel: 1, col: '#4b5158', d: 'Heavy fin along the bottom: stops you rolling over and sliding sideways. Sailing boats need one.'});
  add('cork',      {n: 'Float', cat: N, mat: 'plastic', m: 6, vol: 1, tile: 7, unsink: 1, col: '#ff7b39', d: 'Solid buoyancy foam. It can\'t flood, so it keeps you up when the hull is full of holes.'});
  add('porthole',  {n: 'Porthole', cat: N, m: 45, vol: .9, tile: 5, wt: 1, hull: 1, col: '#8fd8e8', d: 'A hull plate with a thick round window.'});
  add('rambow',    {n: 'Ram bow', cat: N, mat: 'armor', m: 110, vol: .5, tile: 29, dir: 1, ram: 1, col: '#8a939c', d: 'Armoured beak, arrow forward. Hit a ship with it and it holes the hull below the waterline.'});
  add('helm',      {n: 'Ship\'s bridge', cat: N, mat: 'alu', m: 70, vol: .9, tile: 19, seat: 1, helm: 1, col: '#dfe5ea', d: 'A ship\'s wheelhouse. Works as the cockpit: sets which way is forward.'});
  add('conn',      {n: 'Conning tower', cat: N, mat: 'titan', m: 110, vol: .9, tile: 19, seat: 1, helm: 1, wt: 1, crush: 260, col: '#39434d', d: 'A submarine\'s control room. Works as the cockpit and keeps the sea out.'});
  // diving
  add('ballast',   {n: 'Ballast tank', cat: N, m: 60, vol: 1, tile: 47, bal: 1, wt: 1, crush: 260, col: '#4d7f99', d: 'Hold ] to flood it and dive, [ to blow it and rise. About a tonne of water each way.'});
  add('bballast',  {n: 'Big ballast tank', cat: N, m: 90, vol: 2.4, tile: 47, bal: 1, wt: 1, crush: 260, col: '#33657e', d: 'Main ballast: moves as much water as two and a half tanks.'});
  add('airflask',  {n: 'Air flask', cat: N, m: 80, vol: .3, tile: 48, air: 1, col: '#dfeef7', d: 'Compressed air for blowing ballast. Tanks blow faster, and Backspace does one emergency blow that throws you to the surface.'});
  add('pump',      {n: 'Bilge pump', cat: N, m: 45, vol: .2, tile: 23, pump: 1, col: '#e0a82e', d: 'Pumps out flooded compartments by itself. One keeps up with a small leak; a torpedo hole needs several.'});
  add('trimctl',   {n: 'Depth keeper', cat: N, m: 50, vol: .3, tile: 28, trimctl: 1, col: '#b06cff', d: 'Holds a submarine level and at the depth you leave it at, working the ballast and dive planes for you.'});
  add('diveplane', {n: 'Dive plane', cat: N, mat: 'titan', m: 24, vol: .1, tile: 18, orient: 1, plane: 1, col: '#ffb02e', d: 'Underwater wing that tilts with W/S to steer up and down. Put them on both sides, lying flat.'});
  add('rudder',    {n: 'Rudder', cat: N, m: 30, vol: .1, tile: 18, orient: 1, rud: 1, defRot: 2, col: '#ff9f1c', d: 'Turns you with A/D. Needs to be underwater and moving; best right behind a propeller.'});
  add('periscope', {n: 'Periscope', cat: N, m: 40, vol: .1, tile: 31, peri: 1, col: '#7d8894', d: 'Look out from just below the surface: raises a mast and moves the view up it.'});
  add('snorkel',   {n: 'Snorkel', cat: N, m: 35, vol: .1, tile: 31, snork: 1, col: '#7d8894', d: 'Lets engines breathe with only the mast above water. It leaves a small wake that sharp eyes and radar can spot.'});
  // moving
  add('screw',     {n: 'Ship\'s propeller', cat: N, m: 120, vol: .1, tile: 22, eng: 'screw', T: 16000, dir: 1, col: '#b87333', d: '16 kN bronze screw, underwater only. Loud: sonar hears it from far off. S runs it astern.'});
  add('bigscrew',  {n: 'Great propeller', cat: N, m: 340, vol: .1, tile: 22, eng: 'screw', T: 52000, dir: 1, big: 1, col: '#b87333', d: '52 kN, 3 m across, for heavy ships. Slow to spin up. Very loud.'});
  add('pumpjet',   {n: 'Pump-jet', cat: N, mat: 'titan', m: 150, vol: .1, tile: 22, eng: 'pumpjet', T: 13000, dir: 1, quiet: 1, col: '#2f3b45', d: '13 kN shrouded propulsor. Nearly silent, so submarines can creep past sonar.'});
  add('waterjet',  {n: 'Water jet', cat: N, mat: 'alu', m: 90, vol: .2, tile: 22, eng: 'waterjet', T: 14000, dir: 1, col: '#3c8fb0', d: '14 kN and still pushing at 150 km/h. Steers by swinging its nozzle.'});
  add('outboard',  {n: 'Outboard motor', cat: N, mat: 'alu', m: 55, vol: .3, tile: 22, eng: 'outboard', T: 6500, dir: 1, col: '#30353c', d: '6.5 kN. Bolt it to the stern: its leg reaches down a block, and the whole motor swings to steer.'});
  add('azipod',    {n: 'Azimuth thruster', cat: N, m: 130, vol: .1, tile: 22, eng: 'azipod', T: 11000, col: '#8b90a8', d: '11 kN pod that hangs under the hull and turns to push any way: tight turns, straight stops.'});
  add('bowthrust', {n: 'Bow thruster', cat: N, m: 60, vol: .5, tile: 22, eng: 'bowthrust', T: 5000, wt: 1, col: '#6c7480', d: 'A sideways tunnel propeller: Q/E swings the bow even when you\'re stopped.'});
  add('paddle',    {n: 'Paddle wheel', cat: N, mat: 'wood', m: 140, vol: .4, tile: 4, eng: 'paddle', T: 9000, dir: 1, col: '#cf4a30', d: '9 kN of steamboat. Half in, half out of the water works best. One each side turns on the spot.'});
  add('oar',       {n: 'Oars', cat: N, mat: 'wood', m: 14, vol: .6, tile: 4, eng: 'oar', T: 900, dir: 1, col: '#a9794a', d: 'A bank of oars, 0.9 kN. Row with W/S. Put them down both sides for a galley.'});
  add('hydrofoil', {n: 'Hydrofoil', cat: N, mat: 'titan', m: 30, vol: .05, tile: 17, foil: 1, col: '#9097b2', d: 'An underwater wing on a strut. Past about 45 km/h it lifts the hull clear of the water.'});
  // sailing
  add('sqsail',    {spar: 6, n: 'Square sail', cat: N, mat: 'wood', m: 45, vol: .5, tile: 4, sail: 'square', sA: 28, col: '#efe6d0', d: '28 m² of canvas on a yard. Strong with the wind behind you, useless into it. Needs wind: set it in Settings.'});
  add('lateen',    {spar: 6, n: 'Fore-and-aft sail', cat: N, mat: 'wood', m: 32, vol: .5, tile: 4, sail: 'lateen', sA: 20, col: '#f2f4f7', d: '20 m² on a boom. Trims itself and can sail up to about 45° into the wind.'});
  add('spinnaker', {n: 'Spinnaker', cat: N, mat: 'wood', m: 22, vol: .5, tile: 4, sail: 'spin', sA: 45, col: '#e8463a', d: 'A 45 m² balloon of a sail for running downwind. Tears in a gale.'});
  add('mast',      {spar: 6, n: 'Mast', cat: N, mat: 'wood', m: 14, vol: .5, tile: 4, thin: 1, col: '#a9794a', d: 'Slim, strong and barely catches the wind. Stack them and hang sails on.'});
  add('seaanchor', {n: 'Ship\'s anchor', cat: N, m: 120, vol: .05, tile: 21, moor: 1, col: '#3a4149', d: 'Drops on a chain and digs into the sea bed to hold you in wind and waves. Drops and weighs with \\.'});
  // fittings
  add('navlight',  {n: 'Navigation light', cat: N, mat: 'alu', m: 6, vol: .5, tile: 31, nlight: 1, mount: 1, col: '#4cc66a', d: 'Red to port, green to starboard, white amidships: it picks its colour by which side it\'s on.'});
  add('searchlight', {n: 'Searchlight', cat: N, mat: 'alu', m: 30, vol: .4, tile: 31, slight: 1, dir: 1, mount: 1, col: '#f4f1d0', d: 'A strong beam that swings to follow what you\'ve locked on to.'});
  add('horn',      {n: 'Ship\'s horn', cat: N, mat: 'alu', m: 18, vol: .3, tile: 31, horn: 1, mount: 1, col: '#c9b27a', d: 'You know what it does.'});
  add('lifeboat',  {n: 'Lifeboat', cat: N, mat: 'wood', m: 60, vol: 1, tile: 4, life: 1, unsink: 1, col: '#ff7b39', d: 'A seat that never sinks. It breaks free by itself when the ship goes down, with you in it.'});
  add('davit',     {n: 'Catapult', cat: N, m: 160, vol: .2, tile: 25, catap: 1, dir: 1, col: '#9aa3ad', d: 'Aircraft-carrier catapult: throws whatever sits on it along its arrow.'});
  add('dockclamp', {n: 'Docking clamp', cat: N, m: 50, vol: .2, tile: 35, clamp: 1, dir: 1, col: '#c0392b', d: 'Grabs another hull, a quay or a wreck that touches its arrow face, and lets go when you say.'});
  add('claw',      {n: 'Grapple arm', cat: N, m: 130, vol: .1, tile: 24, claw: 1, dir: 1, col: '#cf6a30', d: 'A powered claw on a jointed arm. Reaches 5 m, grabs a piece of a ship, crushes it and pulls.'});
  // finding and hiding
  add('radar',     {n: 'Radar', cat: N, mat: 'alu', m: 45, vol: .3, tile: 31, radar: 2200, mount: 1, col: '#7d8894', d: 'Finds ships and aircraft out to 2.2 km and shows them on the scope. It can\'t see underwater, and switching it on gives you away.'});
  add('bigradar',  {n: 'Phased-array radar', cat: N, m: 220, vol: .5, tile: 31, radar: 4500, sharp: 1, col: '#4a5866', d: '4.5 km, tracks everything at once, and picks up sea-skimming missiles and periscopes.'});
  add('sonar',     {n: 'Sonar', cat: N, m: 80, vol: .4, tile: 28, sonar: 1200, col: '#4fd1c5', d: 'Listens for propellers underwater. \' sends a ping that finds even a silent submarine, and tells it exactly where you are.'});
  add('towsonar',  {n: 'Towed sonar', cat: N, m: 90, vol: .4, tile: 28, sonar: 2600, tow: 1, col: '#2c8f88', d: 'A listening cable streamed astern: hears twice as far, best when you\'re slow.'});
  add('cloak',     {n: 'Radar cloak', cat: N, mat: 'alu', m: 110, vol: .3, tile: 28, cloak: 1, col: '#4fa8ff', d: 'Hides your whole vessel from radar and lock-on while it\'s charged. Firing drops it for a few seconds.'});
  add('rampanel',  {n: 'Stealth panel', cat: N, mat: 'kevlar', m: 38, vol: .85, tile: 3, hull: 1, wt: 1, ram_: 1, col: '#20262b', d: 'Radar-absorbing hull. The more of your ship it covers, the closer radar has to be to see you.'});
  add('anechoic',  {n: 'Anechoic tile', cat: N, mat: 'rubber', m: 40, vol: .85, tile: 6, hull: 1, wt: 1, crush: 260, anech: 1, col: '#1b1e22', d: 'Rubber hull tile that soaks up sonar and muffles your engines.'});
  add('jammer',    {n: 'Jammer', cat: N, mat: 'alu', m: 60, vol: .3, tile: 28, jam: 1, mount: 1, col: '#b06cff', d: 'Fills enemy radar with false ships and spoils their locks. Anyone can see which direction it comes from.'});
  add('chaff',     {n: 'Chaff launcher', cat: N, m: 35, vol: .3, tile: 36, chaff: 1, mount: 1, col: '#c3ccd5', d: 'Clouds of foil that pull radar missiles off you. Fires with 7, like flares.'});
  add('noisemaker', {n: 'Noisemaker', cat: N, m: 35, vol: .3, tile: 36, noise: 1, col: '#ffb02e', d: 'Drops a fizzing canister that homing torpedoes chase instead of you. Fires with 7.'});
  add('buoyrack',  {n: 'Sonobuoy rack', cat: N, m: 45, vol: .3, tile: 36, sbuoy: 1, col: '#ff7b39', d: 'Drops floating sonars that keep listening where you leave them.'});
  // sea weapons: underwater
  add('torptube',  {n: 'Torpedo tube', cat: W, m: 120, vol: .5, wpn: 'torp', dir: 1, wt: 1, col: '#3a4149', d: 'Fires homing torpedoes along its arrow with /. They run underwater, home on noise and break a ship\'s back from below. Reloads in 9 s.'});
  add('htorptube', {n: 'Heavy torpedo tube', cat: W, m: 220, vol: .5, wpn: 'htorp', dir: 1, wt: 1, col: '#252b31', d: 'One big wake-homing torpedo: slow to reload, sinks nearly anything.'});
  add('deckt',     {n: 'Deck torpedo launcher', cat: W, m: 150, vol: .2, wpn: 'dtorp', dir: 1, turret: 1, mount: 1, col: '#59616b', d: 'A swivelling triple mount that lobs three light torpedoes over the side, in a spread.'});
  add('supercav',  {n: 'Rocket torpedo', cat: W, mat: 'titan', m: 160, vol: .4, wpn: 'scav', dir: 1, wt: 1, col: '#e8463a', d: 'Rides a bubble of steam at over 300 km/h. Hardly turns, and everyone hears it coming.'});
  add('dcrack',    {n: 'Depth charge rack', cat: W, m: 110, vol: .2, wpn: 'dcrack', dir: 1, col: '#4a5a34', d: 'Rolls depth charges off the stern with -. They sink to the depth of the submarine you\'ve found, or the depth you set, and go off.'});
  add('dcgun',     {n: 'Depth charge thrower', cat: W, m: 95, vol: .2, wpn: 'dcgun', dir: 1, mount: 1, col: '#5e6b4a', d: 'Throws a depth charge 60 m along its arrow. One each side lays a pattern.'});
  add('hedgehog',  {n: 'Hedgehog', cat: W, m: 140, vol: .2, wpn: 'hedge', dir: 1, mount: 1, col: '#4a5a34', d: 'Throws a ring of 12 small bombs ahead that only go off if they hit a hull.'});
  add('asroc',     {n: 'Rocket depth charge', cat: W, m: 130, vol: .2, wpn: 'asroc', dir: 1, turret: 1, mount: 1, col: '#59616b', d: 'A rocket that flies out to a submarine up to 900 m away and drops a homing torpedo on it.'});
  add('seamine',   {n: 'Mine rails', cat: W, m: 100, vol: .3, wpn: 'smine', dir: 1, col: '#2b3036', d: 'Lays moored contact mines behind you that float just under the surface. 6, one back every 25 s.'});
  // sea weapons: guns and missiles
  add('deckgun',   {n: 'Deck gun', cat: W, m: 160, vol: .15, wpn: 'deckgun', dir: 1, turret: 1, mount: 1, col: '#59616b', d: '100 mm quick-firing gun that aims itself at what you lock. High-explosive shells.'});
  add('bigturret', {n: 'Battleship turret', cat: W, mat: 'armor', m: 620, vol: .1, wpn: 'bigturret', dir: 1, turret: 1, mount: 1, big: 1, col: '#47525d', d: 'Three heavy guns in one armoured turret. The broadside shoves the whole ship sideways, so put it on something big.'});
  add('ciws',      {n: 'Close-in gun', cat: W, m: 130, vol: .2, wpn: 'ciws', dir: 1, turret: 1, mount: 1, col: '#f2f4f7', d: 'Works by itself: shreds missiles, rockets and torpedo bombers that get within 350 m.'});
  add('broadside', {n: 'Broadside cannon', cat: W, mat: 'steel', m: 150, vol: .1, wpn: 'broad', dir: 1, col: '#2b3036', d: 'Muzzle-loading 24-pounder: a cloud of smoke and a round shot that goes through both sides. 5 s to reload.'});
  add('harpoon',   {n: 'Harpoon gun', cat: W, m: 90, vol: .15, wpn: 'harp', dir: 1, turret: 1, mount: 1, col: '#8a939c', d: 'Spears a ship and ties you to it with a cable. Reel in to board or drag it.'});
  add('asm',       {n: 'Anti-ship missile', cat: W, m: 140, vol: .2, wpn: 'asm', dir: 1, col: '#d8dde2', d: 'Skims 3 m over the waves for up to 3 km and pops up at the end. Hold Y. Needs a radar contact or a lock.'});
  add('vls',       {n: 'Vertical launch cells', cat: W, m: 260, vol: .4, wpn: 'vls', wt: 1, col: '#6a7480', d: 'Four missiles straight up out of the deck (or the back of a submarine): Y. Hits ships, aircraft and land.'});
  add('sam',       {n: 'Anti-air missiles', cat: W, m: 110, vol: .2, wpn: 'sam', dir: 1, turret: 1, mount: 1, col: '#59616b', d: 'Fast missiles that only go for things in the air.'});
  add('watercannon', {n: 'Water cannon', cat: W, m: 70, vol: .2, wpn: 'wcannon', dir: 1, turret: 1, mount: 1, col: '#e8463a', d: 'A jet of sea water: shoves boats about, puts out fires, and fills open boats until they sink. Hold G.'});
  add('greekfire', {n: 'Greek fire', cat: W, mat: 'steel', m: 80, vol: .2, wpn: 'greek', dir: 1, turret: 1, mount: 1, col: '#e0672e', d: 'Burning oil that floats and keeps burning on the water. Hold G.'});
  add('seagun',    {n: 'Coil lance', cat: W, mat: 'titan', m: 180, vol: .15, wpn: 'lance', dir: 1, turret: 1, mount: 1, col: '#6f86ff', d: 'A naval railgun that works underwater too. Charge with G, let go to fire; the slug leaves a trail of steam.'});
  add('kraken',    {n: 'Kraken call', cat: W, mat: 'rubber', m: 200, vol: .4, wpn: 'kraken', col: '#7a46c8', d: 'Something large answers. Tentacles rise round whatever you\'ve locked and drag it under. Once every 90 s.'});
  add('hatch',     {n: 'Hatch', cat: N, mat: 'titan', m: 70, vol: .5, tile: 58, wt: 1, hatch: 1, crush: 260, dir: 1, defRot: 1, col: '#c0392b', d: 'A watertight door for a deck, a hull side or a bulkhead: arrow points out. Walking about inside, look at it and press E to open or shut it, and hold Space to climb. Two stacked in a wall make a door. Leave it open under water and she floods.'});
}

// ---------- the sea ----------
// The surface is a sum of a few travelling waves on top of sim.water. Height follows the wind and the weather (sim.seaState,
// 0 glass .. 1 storm; set it to force one). The renderer draws the same function, so what you see is what you float on.
const Sea = {
  // [direction (rad), wavelength (m), share of the height, phase]
  W: [[.3, 62, .5, 0], [.9, 37, .27, 1.7], [-.45, 23, .15, 4.1], [1.7, 13, .08, 2.3]].map(([a, L, h, p]) => { const k = 2 * Math.PI / L; return {kx: Math.cos(a) * k, kz: Math.sin(a) * k, om: Math.sqrt(9.81 * k), a: h, p}; }),
  AMP: 2.2,         // metres, crest above still water at sea state 1
  // still water inland and on other worlds; the full swell on open sea
  amp(sim) { return sim._seaA || 0; },
  frame(sim, dt) {
    if (sim.seaT === undefined) sim.seaT = (Date.now() / 1000) % 3600;   // everyone's clock is close enough that friends' boats ride the same waves
    sim.seaT += dt;
    if (!(sim.water > -1e8)) { sim._seaA = 0; return; }
    const wind = Math.hypot(sim.wind[0], sim.wind[2]), wx = sim.weather === 'storm' ? 1 : sim.weather === 'rain' ? .45 : .12;
    const st = sim.seaState !== undefined ? sim.seaState : Math.max(wx, Math.min(1, wind / 20));
    const inland = sim.water !== 0 ? .06 : 1, want = this.AMP * st * inland * (sim.g > 0 ? 1 : 0);
    sim._seaA = sim._seaA === undefined ? want : sim._seaA + (want - sim._seaA) * Math.min(1, dt * .4);
  },
  // height of the surface at (x, z); -1e9 where there is no water at all
  h(sim, x, z) {
    const A = sim._seaA; if (!A) return sim.water;
    const t = sim.seaT; let y = 0;
    for (let i = 0; i < 4; i++) { const w = this.W[i]; y += w.a * Math.sin(w.kx * x + w.kz * z - w.om * t + w.p); }
    return sim.water + A * y;
  },
};
Sim.prototype.seaAt = function (x, z) { return this.water > -1e8 ? Sea.h(this, x, z) : -1e9; };
// how far under the surface a point is (metres; negative = above it)
Sim.prototype.depthAt = function (x, y, z) { return this.water > -1e8 ? Sea.h(this, x, z) - y : -1e9; };
// share of a block under water, 0..1
Sim.prototype.wetOf = function (b) { const N = this.blocks[b].n; let f = 0; for (let q = 0; q < 8; q++) { const i = N[q], d = this.depthAt(this.px[i], this.py[i], this.pz[i]); f += d >= .45 ? 1 : d <= -.05 ? 0 : (d + .05) / .5; } return f / 8; };

// ---------- helpers every module can use ----------
Object.assign(Naval, {
  // this sim's naval state: one object, each module keeps its own things under its own name (Naval.st(sim).torp = ...)
  st(sim) { return sim.nav || (sim.nav = {parts: {}}); },
  // live blocks of a part type (or of a flag, e.g. 'radar') on one structure
  parts(sim, flag, sid) { const L = this.st(sim).parts[flag], out = []; if (L) for (const b of L) { const B = sim.blocks[b]; if (!B.dead && (sid === undefined || B.sid === sid)) out.push(b); } return out; },
  has(sim, flag, sid) { const L = this.st(sim).parts[flag]; if (!L) return false; for (const b of L) { const B = sim.blocks[b]; if (!B.dead && B.sid === (sid === undefined ? sim.player : sid)) return true; } return false; },
  // a block's world centre and the way its arrow points now
  pos(sim, b) { sim.basis(b); return [sim.bc[b * 3], sim.bc[b * 3 + 1], sim.bc[b * 3 + 2]]; },
  dir(sim, b) { const B = sim.blocks[b]; if (B.aim) return B.aim.slice(); sim.basis(b); return v3n(sim.localDir(b, ...DIRS[(B.rot | 0) % 6], [0, 0, 0])); },
  // mass, centre and velocity of any structure (cached for a tenth of a second)
  body(sim, sid) {
    const S = sim.structs[sid]; if (!S) return null;
    const c = S._nb; if (c && sim.time - c.t < .1 && sim.time >= c.t) return c;
    let M = 0, x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0, n = 0, lo = 1e9, hi = -1e9;
    for (const b of S.blocks) { const B = sim.blocks[b]; if (B.dead) continue; n++; for (let q = 0; q < 8; q++) { const i = B.n[q], m = sim.nm[i]; if (m > 1e8) continue; M += m; x += sim.px[i] * m; y += sim.py[i] * m; z += sim.pz[i] * m; vx += sim.vx[i] * m; vy += sim.vy[i] * m; vz += sim.vz[i] * m; if (sim.py[i] < lo) lo = sim.py[i]; if (sim.py[i] > hi) hi = sim.py[i]; } }
    if (!M) return null;
    let r = 1; for (const b of S.blocks) { const B = sim.blocks[b]; if (!B.dead) { const i = B.n[0]; r = Math.max(r, Math.hypot(sim.px[i] - x / M, sim.py[i] - y / M, sim.pz[i] - z / M) + .8); } }
    return S._nb = {t: sim.time, M, c: [x / M, y / M, z / M], v: [vx / M, vy / M, vz / M], n, lo, hi, r};
  },
  // is all of a structure under the surface?
  submerged(sim, sid) { const o = this.body(sim, sid); return !!o && o.hi < sim.seaAt(o.c[0], o.c[2]) - .3; },
  // which structures count as vessels (not props, shots or debris): players, their ghosts and computer-run ships (S.foe)
  vessels(sim) { return sim.structs.filter(S => S && S.blocks.length && (S.player || S.ghost || S.foe) && S.blocks.some(b => !sim.blocks[b].dead)); },
  // an event the whole game hears: sound, effects, network
  emit(sim, t, p, o) { sim.events.push(Object.assign({t, x: p[0], y: p[1], z: p[2]}, o || {})); },
  // tell other players: arrives at every naval module's 'net' hook as (sim, kind, p, data, {sid, by})
  send(sim, kind, p, data) { sim.send('Z', p, Object.assign({zk: kind}, data || {})); },
});

// every frame: the surface, and how full of water each block is. A block's share of lost buoyancy is B.flood (leaks) and
// B.balFill (ballast), both 0..1; modules set those and this turns them into node buoyancy for the water step.
Naval.frame = function (sim, dt) {
  Sea.frame(sim, dt);
  this.run('frame', sim, dt);
  const L = this.st(sim).wet; if (L) for (const b of L) {
    const B = sim.blocks[b], f = 1 - (1 - (B.flood || 0)) * (1 - (B.balFill || 0)); if (f === B._ff) continue; B._ff = f;
    const v = (B.vol0 || 0) / 8 * (1 - f); for (let q = 0; q < 8; q++) sim.nvol[B.n[q]] = v;
  }
};
// a block joins the sim (built or a remote player's): keep per-flag lists
Naval.addBlock = function (sim, B, b, c) {
  const P = this.st(sim).parts, bt = B.bt, put = k => (P[k] || (P[k] = [])).push(b);
  if (bt.naval) { B.naval = true; put(B.t); for (const k of ['radar', 'sonar', 'cloak', 'jam', 'bal', 'air', 'pump', 'trimctl', 'plane', 'rud', 'peri', 'snork', 'foil', 'sail', 'moor', 'keel', 'helm', 'catap', 'clamp', 'claw', 'chaff', 'noise', 'sbuoy', 'nlight', 'slight', 'horn', 'life', 'ram', 'ram_', 'anech', 'hull', 'wt']) if (bt[k] && k !== B.t) put(k); if (bt.eng) put('eng'); if (bt.wpn) put('wpn'); }
  if (!B.ghost) { let v = 0; for (let q = 0; q < 8; q++) v += sim.nvol[B.n[q]]; B.vol0 = v; (this.st(sim).wet || (this.st(sim).wet = [])).push(b); }
  this.run('block', sim, B, b, c);
};
// buttons and keys
Naval.syncActs = function (sim, run) {
  const box = document.getElementById('acts'); let any = false;
  for (const a of this.actions) {
    if (!a.el) {
      const el = a.el = document.createElement('button'); el.className = 'act nav'; el.innerHTML = '<span></span><em></em>' + (a.cap ? '<kbd></kbd>' : ''); if (a.cap) el.lastChild.textContent = a.cap;
      el.addEventListener('pointerdown', e => { e.preventDefault(); if (a.hold) { this.heldA[a.id] = 1; el.classList.add('held'); try { el.setPointerCapture(e.pointerId); } catch (x) {} } if (a.press && this.app.sim) a.press(this.app.sim, this.app); this.label(a); });
      const off = () => { if (a.hold) this.heldA[a.id] = 0; el.classList.remove('held'); }; for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(k, off);
      box.appendChild(el);
    }
    let on = false; try { on = !!(sim && run && a.when(sim)); } catch (e) { this.oops('action ' + a.id, e); }
    a.live = on; a.el.hidden = !on; if (on) any = true; else this.heldA[a.id] = 0;
    if (on) this.label(a);
  }
  return any;
};
Naval.label = function (a) {
  const s = this.app && this.app.sim; if (!s || !a.el) return;
  try {
    const t = typeof a.label === 'function' ? a.label(s) : a.label, sp = a.el.firstChild; if (sp.textContent !== t) sp.textContent = t;
    if (a.on) a.el.classList.toggle('on', !!a.on(s));
    const b = a.badge ? String(a.badge(s)) : '', em = a.el.children[1]; if (em.textContent !== b) em.textContent = b;
  } catch (e) { this.oops('label ' + a.id, e); }
};
// a key: true if a naval action used it (and nothing else should)
Naval.keyDown = function (code, rep) {
  const s = this.app && this.app.sim; if (!s || this.app.mode !== 'run') return false;
  const a = this.actions.find(a => a.live && a.key === code); if (!a) return false;
  if (a.hold) this.heldA[a.id] = 1;
  if (!rep && a.press) { a.press(s, this.app); this.label(a); }
  return !a.share;   // share: true lets the key do its usual job as well
};
Naval.keyUp = function (code) { for (const a of this.actions) if (a.key === code && a.hold) this.heldA[a.id] = 0; };
// the panels down the left side share one column (and start another when it is full), so none covers another.
// A panel the player has dragged somewhere (data-free="1") is left where it is.
Naval.dock = function () {
  const app = document.getElementById('app'), h = document.getElementById('hud'); if (!app) return;
  const small = innerWidth <= 520, gap = small ? 6 : 8, x0 = small ? 10 : 12, y0 = (h && h.offsetHeight ? h.offsetTop + h.offsetHeight : 98) + gap, top = app.getBoundingClientRect().top;
  let end = app.clientHeight - 90; for (const id of small ? ['stick', 'acts'] : ['stick']) { const e = document.getElementById(id); if (e && e.offsetHeight) end = Math.min(end, e.getBoundingClientRect().top - top - 6); }   // clear of the thumb stick, and on a phone of the buttons too
  let x = x0, y = y0, w = 0;
  for (const id of ['phHud', 'nHull', 'subHud', 'windD', 'nsc']) {
    const e = document.getElementById(id); if (!e || e.hidden || !e.offsetHeight || e.dataset.free === '1') continue;
    if (y > y0 && y + e.offsetHeight > end) { x += w + gap; y = y0; w = 0; }
    const l = x + 'px', t = y + 'px'; if (e.style.left !== l) e.style.left = l; if (e.style.top !== t) e.style.top = t;
    y += e.offsetHeight + gap; w = Math.max(w, e.offsetWidth);
  }
};
Naval.on('hud', () => Naval.dock());
