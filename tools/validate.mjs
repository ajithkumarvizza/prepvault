// Pre-deployment checks (run by the deploy workflow; any failure stops the deployment):
//   node tools/validate.mjs [siteDir]
// - every relative import, dynamic import, route module, worker URL, <link>/<script>, CSS url(),
//   manifest icon and content-manifest file resolves to a file that exists;
// - no root-absolute ("/x") or localhost asset paths, which break under https://USER.github.io/REPO/;
// - every JSON file parses;
// - the committed js/auth-config.js is the unconfigured template (credentials come from a secret);
// - every User Guide link, help key and feature route points to something that exists.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..'));
const problems = [];
const fail = (file, msg) => problems.push(`${relative(root, file) || file}: ${msg}`);
const walk = (dir, filter, acc = []) => {
  for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p, filter, acc); else if (filter(p)) acc.push(p); }
  return acc;
};
const exists = (from, ref) => existsSync(resolve(dirname(from), ref.split(/[?#]/)[0]));

// 1. JavaScript references
const jsFiles = ['js', 'modules'].flatMap(d => walk(join(root, d), p => /\.m?js$/.test(p))).concat([join(root, 'service-worker.js')]);
for (const f of jsFiles) {
  const src = readFileSync(f, 'utf8');
  const refs = [
    ...[...src.matchAll(/(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map(m => m[1]),
    ...[...src.matchAll(/import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)].map(m => m[1]),
    ...[...src.matchAll(/new URL\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*,\s*import\.meta\.url\)/g)].map(m => m[1]),
  ];
  for (const r of refs) if (!exists(f, r)) fail(f, `missing import ${r}`);
  if (f.endsWith('router.js')) for (const m of src.matchAll(/M\('([^']+)'\)/g)) if (!existsSync(join(root, 'modules', m[1]))) fail(f, `route module modules/${m[1]} does not exist`);
  for (const m of src.matchAll(/(?:fetch|import|importScripts|register)\(\s*['"`](\/[^/'"`][^'"`]*)['"`]/g)) fail(f, `root-absolute path ${m[1]} breaks under a GitHub Pages subpath`);
  if (/https?:\/\/(localhost|127\.0\.0\.1)/.test(src)) fail(f, 'contains a localhost URL');
}
const sw = readFileSync(join(root, 'service-worker.js'), 'utf8');
for (const m of sw.matchAll(/importScripts\('([^']+)'\)/g)) if (!existsSync(join(root, m[1]))) fail(join(root, 'service-worker.js'), `missing ${m[1]}`);

// 2. HTML and CSS references
for (const page of ['index.html', '404.html']) {
  const f = join(root, page);
  if (!existsSync(f)) { fail(f, 'missing'); continue; }
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/(?:src|href)="([^"#][^"]*)"/g)) {
    const r = m[1];
    if (page === '404.html' && (r === '/' || r === 'data:,')) continue; // 404.html is served at any depth; it finds the app itself
    if (/^(https?:|mailto:|data:)/.test(r)) { fail(f, `external reference ${r} (the CSP allows only this site)`); continue; }
    if (r.startsWith('/')) { fail(f, `root-absolute path ${r}`); continue; }
    if (r !== './' && !exists(f, r)) fail(f, `missing ${r}`);
  }
}
for (const f of walk(join(root, 'css'), p => p.endsWith('.css'))) {
  for (const m of readFileSync(f, 'utf8').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    const r = m[1]; if (r.startsWith('data:')) continue;
    if (r.startsWith('/')) fail(f, `root-absolute url(${r})`); else if (!exists(f, r)) fail(f, `missing url(${r})`);
  }
}

// 3. PWA manifest
const manifestFile = join(root, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
for (const k of ['start_url', 'scope']) if (!String(manifest[k] || '').startsWith('./')) fail(manifestFile, `${k} must be relative ("./…") to work under a repository subpath`);
for (const i of manifest.icons || []) if (!existsSync(join(root, i.src))) fail(manifestFile, `missing icon ${i.src}`);
for (const s of manifest.shortcuts || []) if (!String(s.url).startsWith('./')) fail(manifestFile, `shortcut ${s.name} must use a relative URL`);

// 4. JSON data and the content manifest
for (const f of walk(join(root, 'data'), p => p.endsWith('.json'))) { try { JSON.parse(readFileSync(f, 'utf8')); } catch (e) { fail(f, 'invalid JSON: ' + e.message); } }
const cm = JSON.parse(readFileSync(join(root, 'data', 'content-manifest.json'), 'utf8'));
const cmFiles = JSON.stringify(cm).match(/"(?:[\w-]+\/)+[\w.-]+\.json"/g) || [];
for (const q of cmFiles) { const p = q.slice(1, -1); if (!existsSync(join(root, p)) && !existsSync(join(root, 'data', p))) fail(join(root, 'data/content-manifest.json'), `missing ${p}`); }

// 5. Credentials must not be committed
const authCfg = readFileSync(join(root, 'js', 'auth-config.js'), 'utf8');
if (process.env.CHECK_COMMITTED_AUTH !== '0' && !/export const AUTH_CONFIG = null;/.test(authCfg)) {
  fail(join(root, 'js/auth-config.js'), 'contains a login configuration. Do not commit it: restore it with `node tools/set-credentials.mjs --disable` and set the site login with `node tools/set-credentials.mjs --github`.');
}

// 6. User Guide links, help keys and feature routes
globalThis.location ??= { hash: '' }; globalThis.window ??= {}; globalThis.history ??= {};
const imp = p => import(pathToFileURL(join(root, p)).href);
const { routes, parseHash } = await imp('js/router.js');
const { CHAPTERS, chapterById } = await imp('js/guide/content.js');
const { FEATURES } = await imp('js/guide/features.js');
const guideOk = key => { const [c, p] = key.split('/'); const ch = chapterById(c); return !!ch && (!p || ch.parts.some(x => x.id === p)); };
const checkHref = (href, where) => {
  const m = parseHash(href.startsWith('#') ? href : '#' + href);
  if (!m.route) return problems.push(`guide ${where}: link ${href} has no page`);
  if (m.path.startsWith('/guide/') && !['features', 'all', 'search'].includes(m.params.sectionId)
    && !guideOk(m.params.sectionId + (m.query.part ? '/' + m.query.part : ''))) problems.push(`guide ${where}: link ${href} has no section`);
};
const scan = (o, where) => {
  if (typeof o === 'string') { for (const m of o.matchAll(/\]\((#\/[^)\s]*)\)/g)) checkHref(m[1], where); return; }
  if (Array.isArray(o)) return o.forEach(x => scan(x, where));
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) (k === 'href' && typeof v === 'string') ? checkHref(v, where) : scan(v, where);
};
CHAPTERS.forEach(c => scan(c, c.id));
for (const r of routes) if (r.help && !guideOk(r.help)) problems.push(`route ${r.path}: help key ${r.help} has no guide section`);
for (const f of FEATURES) {
  if (f.guide && !guideOk(f.guide)) problems.push(`feature ${f.id}: guide ${f.guide} does not exist`);
  if (f.status === 'available' && !routes.some(r => r.path === f.route)) problems.push(`feature ${f.id}: marked available but route ${f.route} does not exist`);
}

if (problems.length) { console.error(`Validation failed (${problems.length}):\n- ` + problems.join('\n- ')); process.exit(1); }
console.log(`Validation passed: ${jsFiles.length} scripts, ${CHAPTERS.length} guide sections, ${routes.length} routes, ${FEATURES.length} features checked.`);
