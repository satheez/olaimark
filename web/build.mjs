// Bundles the interface into one file, web/dist/index.html, which every app version uses. Needs esbuild.
//   node build.mjs          for the app
//   node build.mjs --dev    also writes dev/out/preview.js, a pretend Mac for the tests and browser preview
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
const find = () => { for (const base of [import.meta.url, '/opt/npm-tools/node_modules/x.js']) try { return createRequire(base)('esbuild'); } catch { /* next */ } throw new Error('Run npm install first'); };
const esbuild = find();
const here = new URL('.', import.meta.url).pathname;
const out = `${here}dist`;
const common = { bundle: true, loader: { '.svg': 'dataurl' }, target: ['safari17'], charset: 'ascii', legalComments: 'none' };

const r = await esbuild.build({ ...common, entryPoints: [`${here}src/app.js`], format: 'esm', outdir: out, minify: true, write: false });
const text = (ext) => r.outputFiles.find((f) => f.path.endsWith(ext)).text;
// An ordinary script rather than a module, wrapped so that it can await.
const js = `(async()=>{${text('.js').replace(/export\s*\{[^}]*\};?\s*$/, '')}})().catch(e=>{document.body.textContent="Olaimark could not start. "+e.message;console.error(e)});`;
if (/<\/script/i.test(js)) throw new Error('The script would end early');
// Only this exact script may run, so nothing inside a note ever can.
const hash = `'sha256-${crypto.createHash('sha256').update(js).digest('base64')}'`;
const fill = { hash, css: text('.css'), js };
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/index.html`, fs.readFileSync(`${here}index.html`, 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => fill[k]));
if (process.argv.includes('--dev')) await esbuild.build({ ...common, entryPoints: [`${here}dev/preview.js`], format: 'iife', outfile: `${here}dev/out/preview.js` });
console.log('Built web/dist/index.html');
