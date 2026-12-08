# Wreckworks desktop

The Wreckworks game as a desktop app for Windows, macOS and Linux. It has peer-to-peer multiplayer and updates itself.

## How it fits together

| Piece | What it is |
|---|---|
| `game/index.html` | The game. It's the same file as the Claude artifact, unchanged. |
| `net/host-shim.js` | Takes the place of Claude's multiplayer channel. Players connect directly to each other over WebRTC and find each other through public Nostr relays (the [Trystero](https://github.com/dmotz/trystero) library). There's no server of your own to run. |
| `scripts/build.mjs` | Builds `dist/`: the game with three.js bundled locally, the network shim loaded first, and a `version.json` listing a SHA-256 for every file. |
| `desktop/` | The Electron app. It runs the newest copy of the game it has on disk, checks the update host at launch and every 5 minutes, and verifies each downloaded file against `version.json` before using it. |
| `.github/workflows/` | **publish-game:** each push to `main` puts `dist/` on GitHub Pages. **release-apps:** a `v*` tag builds the installers. |

## Shipping a game update (the everyday case)

1. Change `game/index.html`. You can also copy it back from the artifact, since it's the same file.
2. Commit and push to `main`.

GitHub Pages has the new version about a minute later. After that:

- Desktop players get it the next time they start the game. If they're already playing, they get a "Restart now" banner within 5 minutes.
- Browser players at the Pages URL get it when they reload.

Nobody reinstalls anything.

If an update changes **what players send each other**, bump `PROTOCOL` in `net/host-shim.js`. Players on the old version then land in separate rooms instead of misreading each other's data.

## Shipping a new installer (rare)

You only need this when `desktop/` changes. Bump `version` in `package.json`, then:

```bash
git tag v1.0.1
```

```bash
git push --tags
```

The installers appear on the repo's Releases page.

## First-time setup

1. Create a GitHub repo named `wreckworks`.
2. In `package.json`, set `wreckworks.updateUrl` and `homepage` to `https://<your-github-name>.github.io/wreckworks/`.
3. Push this folder to the repo.
4. In the repo's Settings → Pages, set Source to "GitHub Actions".
5. Push a `v1.0.0` tag to build the first installers.

## Running locally

```bash
npm install
```

```bash
npm start
```

To try multiplayer on one computer, start a second copy with its own profile:

```bash
WRECKWORKS_PROFILE=p2 npx electron .
```

## Known limits

- **Some networks block direct connections** (strict corporate or mobile-carrier networks). Those players can't connect to some others. The fix is a TURN relay (`turnConfig` in `net/host-shim.js`), which is a small paid or self-hosted server.
- **Room size:** every player connects to every other player, so rooms work best at about 8 players or fewer.
- **Room codes aren't passwords.** Anyone using the same code joins the room.
- **Unsigned installers:** Windows SmartScreen and macOS Gatekeeper warn on first launch until you buy code-signing certificates.
- **Linux:** the AppImage needs `libfuse2` (`sudo apt install libfuse2`). The `.deb` has no such requirement.
- **Saves:** builds are saved on each computer. Garage → Back up all writes a file you can restore elsewhere. Claude-account cloud saves only work in the artifact.
