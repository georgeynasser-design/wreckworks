// Builds the standalone game into dist/: the same game/index.html that runs as a Claude artifact, with
// three.js served locally, the peer-to-peer network shim injected ahead of the game, and a version.json the
// desktop app checks for updates.
import {build} from 'esbuild';
import {readFile, writeFile, mkdir, copyFile, rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

await rm(dist, {recursive: true, force: true});
await mkdir(path.join(dist, 'vendor'), {recursive: true});

// 1. the network shim, as a plain script that runs before the game does
await build({
  entryPoints: [path.join(root, 'net/host-shim.js')], bundle: true, format: 'iife', target: 'es2022',
  minify: true, legalComments: 'eof', outfile: path.join(dist, 'ww-net.js'),
});
await copyFile(path.join(root, 'node_modules/three/build/three.min.js'), path.join(dist, 'vendor/three.min.js'));

// 2. the page: each replacement must match exactly once, so a change to the game that moves one fails loudly
let html = await readFile(path.join(root, 'game/index.html'), 'utf8');
const replace = (from, to, label) => {
  const n = html.split(from).length - 1;
  if (n !== 1) throw new Error(`build: expected 1 match for ${label}, found ${n}`);
  html = html.replace(from, () => to);
};
replace('<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>',
  '<script src="ww-net.js"></script>\n<script src="vendor/three.min.js"></script>', 'three.js script tag');
replace('Friends must be signed in to Claude and invited to this page by email from the Share menu; a public “anyone with the link” share can’t join online play.',
  'Players connect straight to each other, with no game server: type the same room code as your friends to play together. Everyone needs the same version of the game; it updates itself when you start it.',
  'online-play note');

const version = pkg.version;
const gameHash = createHash('sha256').update(html).digest('hex').slice(0, 12);
replace('<title>Wreckworks</title>', `<title>Wreckworks</title>\n<meta name="wreckworks-version" content="${version}+${gameHash}">`, 'title');
await writeFile(path.join(dist, 'index.html'), html);

// 3. what the desktop app compares against to decide whether to download an update
const files = ['index.html', 'ww-net.js', 'vendor/three.min.js'];
const manifest = {version, build: gameHash, page: version + '+' + gameHash, builtAt: new Date().toISOString(), files: {}};
for (const f of files) manifest.files[f] = createHash('sha256').update(await readFile(path.join(dist, f))).digest('hex');
// the build id covers every file, so a change to the network code alone still counts as an update
manifest.build = createHash('sha256').update(files.map(f => manifest.files[f]).join('')).digest('hex').slice(0, 12);
await writeFile(path.join(dist, 'version.json'), JSON.stringify(manifest, null, 2) + '\n');
await writeFile(path.join(dist, '.nojekyll'), '');
console.log(`built dist/ — version ${version}+${gameHash}`);
