# Open world scenery

The map is 16 km x 16 km, +x east, +z south, sea at y = 0. `75-scenery.js` is the base; each half of the map is one file with one owner:

| File | `UP.scenery.half(x, z)` | What is there |
|---|---|---|
| `76-map-north.js` | `'north'`: z < -2900, or x > 2700 and z < 3500 | the mountains, Glacier Dam and its lake, Mountain Pass, Glacier Altiport, Mt Calder (mast, observatory), ski jump; the desert: Red Canyon, four mesas, Mesa Ridge Airbase, airliner boneyard, Dry Lake Ossa, Dune Sea, Dustwater, speedway, derby bowl |
| `77-map-south.js` | `'south'`: the rest | the forest, Timberline park and its trails, Pinecrest, Granite Pit, The Wall; the farm plains, Calder International, wind turbines, mega ramp; the coast, Bayport city and harbour, Bay Causeway, Lagoon Key |

    UP.scenery.model('hut', k => { k.box(0, 0, 0, 4, 3, 5, 0x886644).roof(0, 3, 0, 5, 2, 6, 0x553322); }, {cap: 200, shadow: true});
    UP.scenery.add({id: 'north',
      *cell(k, x0, z0, x1, z1) { ... yield; ... },   // small things in one 256 m square. A generator: yield after every ~1 ms of work
      landmarks(k) { ... },                            // built once, drawn at any distance: big shapes only
      solids(add, clear) { add({x, z, w, d, h, rot}); add({x, z, r, h}); add({x0, z0, x1, z1, top, fn: (x, z) => y}); },   // what you can hit
      ground(x, z, h, slope, surf, c) { c[0] *= 1.05; },   // tint the ground; c is [r, g, b] 0..1, surf an index into WorldGen.SURF
      live(group, {mat, matLit, y, THREE}) { ... },    // moving things: make a few meshes once
      tick(t, dt, cam, night) { ... },                 // move them; skip the work when cam is far away
    });

`k` (class `Kit`): `box cyl roof beam tri quad geo` build geometry (map coordinates, colours as 0xrrggbb, last argument `true` = shines at night); `put(model, x, y, z, scale, rot, scaleY)` adds an instance, by far the cheapest way to have many; `y surf water slope clear rnd range pick` help placing. `k.rnd()` is the same every time for the same square: never use Math.random for placing.

## Rules
- **Never change the shape of the ground**, the roads, the runways, the existing buildings, or a start point. Check `k.clear(x, z, r)` before placing anything; it knows about all of them.
- In `cell`, only place where `UP.scenery.half(x, z)` is yours: the squares on the border go to both files.
- `solids` runs once at the start for the whole half, before any picture. Same result for every player (no Math.random, no time, no quality setting). Whole half: under 40 ms and 1500 solids. Give anything a car would expect to hit a solid at exactly the place it is drawn; bushes, grass, fences and signs don't need one. The ground is a height field, so a solid is filled from its top to the ground: no arches or bridges you can go under; leave those not solid and tall enough to clear.
- Budgets, high quality, on George's laptop (Intel Iris Xe): each step of `cell` under 1.5 ms (`worst step` in the pictures script); a square under 4000 triangles of its own; under 350k scenery triangles and 25 extra draw calls in view; `ground` under 1 microsecond (it runs for every ground vertex, so no loops over places and at most one or two cheap noise calls); `tick` under 0.2 ms. The view must stay above 90 fps in the open country and 60 in Bayport.
- A freeze is worse than an empty field. Nothing may search the map with `WorldGen.h` or `hRender` in a loop at the start; `WorldGen.hCoarse` is the cheap one.
- Original designs only: no brands, real places, names or art from other games. Signs in plain Australian English.
