// Copies the upgrade modules (game/up/*.js) into game/index.html between their markers, after the main script, so the game stays one file.
//   node scripts/up.mjs                 all modules, into game/index.html
//   node scripts/up.mjs --out page.html  into another file (for testing)
import {readFile, writeFile, readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), dir = path.join(root, 'game/up');
const arg = k => { const i = process.argv.indexOf(k); return i < 0 ? null : process.argv[i + 1]; };
const src = arg('--in') || path.join(root, 'game/index.html'), out = arg('--out') || path.join(root, 'game/index.html');
let html = await readFile(src, 'utf8');
const A = '/*UP:modules*/', B = '/*END UP:modules*/';
if (!html.includes(A)) html = html.replace('</body>', `<script>/* upgrades (game/up) */\nconst UP = {};\n${A}\n${B}\n</script>\n</body>`);
const i = html.indexOf(A), j = html.indexOf(B);
const files = (await readdir(dir)).filter(f => /^\d\d-.*\.js$/.test(f)).sort(), mods = [];
let bad = 0;
for (const f of files) {
  const s = await readFile(path.join(dir, f), 'utf8');
  try { new vm.Script('(function(){' + s + '\n})', {filename: f}); } catch (e) { bad++; console.error(f + ': ' + e.message); continue; }
  if (s.includes('</script')) { bad++; console.error(f + ': contains </script'); continue; }
  // each module runs on its own: one failing never stops the game or the others
  mods.push(`// ---- game/up/${f} ----\ntry { (function () {\n${s.trim()}\n})(); } catch (e) { console.error('upgrade ${f}:', e); }`);
}
if (bad) { console.error('not written'); process.exit(1); }
html = html.slice(0, i + A.length) + '\n' + mods.join('\n') + '\n' + html.slice(j);
await writeFile(out, html); console.log(`${path.relative(root, out)}: ${mods.length} upgrade module(s)`);
