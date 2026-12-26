# Upgrades (branch `upgrades`, not live)

Built on the maritime update. `game/up/*.js` holds the upgrade modules; `node scripts/up.mjs` copies them into `game/index.html` (run `node scripts/naval.mjs` first if a naval module changed). Changes to the engine itself are made in `game/index.html`. Nothing goes to `main` until George says the testing is done.

| Part | State after the second pass |
|---|---|
| Menu, help, phones | `10-interface.js`: places, vehicles with pictures, saved builds, things to do; grouped help; phone top bar folds into "More" |
| Builder | redo, part search, recent parts, Shift+click box fill, build pictures, ship-material shapes |
| Driving | `05-state.js`, `30-driving.js`, `35-stunts.js`: true tyre slip, smoke and dust, dial, steering help, stunt combos |
| Flying | `40-flight.js`, `70-landing.js`: display, easy flying (Backslash), landing scores |
| Fighting | `50-combat.js`, `55-derby.js`: hit direction, shake by distance, derby drivers |
| Worlds and space | `60-sky.js`: passing day, clouds, stars, shader planets; `60-photo.js`: photo mode |
| Controllers | `20-gamepad.js`: PlayStation and Xbox pads for driving, flying, walking, menus and the builder (on-screen cursor), with vibration. Tested with a simulated pad only |
| On foot | jointed limbs, hard hat, run, jump and jetpack poses, footsteps |
| Online | `90-online.js`: invite links, quick chat. Tested between two browsers with naval parts |
| Sound | `95-sound.js`: each place's acoustics |

Test with `node scripts/play.mjs steps.mjs [page]`.
