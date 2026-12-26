// Copies the naval modules (game/naval/*.js) into game/index.html between their markers, so the game stays one file.
//   node scripts/naval.mjs                       all modules, into game/index.html
//   node scripts/naval.mjs --out page.html --only 12,18     just those module numbers (the core is always in), into another
//                                                file: for testing one module without the others
import {readFile, writeFile, readdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), dir = path.join(root, 'game/naval');
const arg = k => { const i = process.argv.indexOf(k); return i < 0 ? null : process.argv[i + 1]; };
const only = arg('--only') ? arg('--only').split(',') : null, out = arg('--out') || path.join(root, 'game/index.html');
let html = await readFile(path.join(root, 'game/index.html'), 'utf8');
const files = (await readdir(dir)).filter(f => /^\d\d-.*\.js$/.test(f)).sort(), read = f => readFile(path.join(dir, f), 'utf8');
const put = (name, text) => {
  const a = `/*NAVAL:${name}*/`, b = `/*END NAVAL:${name}*/`, i = html.indexOf(a), j = html.indexOf(b);
  if (i < 0 || j < i || html.indexOf(a, i + 1) >= 0) throw new Error('markers for ' + name + ' not found exactly once');
  html = html.slice(0, i + a.length) + '\n' + text.trim() + '\n' + html.slice(j);
};
let bad = 0; const mods = [];
for (const f of files) {
  if (f.startsWith('00-') || (only && !only.includes(f.slice(0, 2)))) continue;
  const src = await read(f);
  try { new vm.Script('(function(){' + src + '\n})', {filename: f}); } catch (e) { bad++; console.error(f + ': ' + e.message + '\n' + String(e.stack).split('\n').slice(0, 4).join('\n')); continue; }
  if (src.includes('</script')) { bad++; console.error(f + ': contains </script'); continue; }
  mods.push('// ---- game/naval/' + f + ' ----\n;(function () {\n' + src.trim() + '\n})();');
}
if (bad && !only) { console.error('not written: fix the files above'); process.exit(1); }
put('core', await read('00-core.js')); put('modules', mods.join('\n'));
await writeFile(out, html); console.log(`${path.relative(root, out)}: core + ${mods.length} module(s)`);
process.exit(bad ? 1 : 0);
