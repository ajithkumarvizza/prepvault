// Builds the static site that is published to GitHub Pages:  node tools/build-site.mjs [outDir]
// There is no bundling or transpiling: the app runs as-is. This step only
//   1. copies the files the app needs into outDir (default _site), leaving out tools, tests and docs;
//   2. writes js/auth-config.js from the PREPVAULT_AUTH_CONFIG environment variable (a repository
//      secret in the workflow) if it is set, otherwise keeps the committed "not configured" file;
//   3. regenerates sw-precache.js for exactly these files, so every deploy gets a new cache version.
import { cpSync, rmSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatePrecache } from './gen-precache.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(process.argv[2] || join(root, '_site'));
const PUBLISH = ['index.html', '404.html', '.nojekyll', 'manifest.json', 'service-worker.js', 'css', 'js', 'modules', 'assets', 'data'];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const item of PUBLISH) {
  const src = join(root, item);
  if (!existsSync(src)) throw new Error(`Missing ${item}: the site cannot be built.`);
  cpSync(src, join(out, item), { recursive: true, filter: p => !/(\.DS_Store|__pycache__|\.swp)$/.test(p) });
}

const raw = process.env.PREPVAULT_AUTH_CONFIG;
if (raw && raw.trim()) {
  let cfg;
  try { cfg = JSON.parse(raw); } catch { throw new Error('PREPVAULT_AUTH_CONFIG is not valid JSON. Set it again with: node tools/set-credentials.mjs --github'); }
  const ok = cfg && cfg.version === 1 && typeof cfg.salt === 'string' && typeof cfg.verifier === 'string'
    && Number.isInteger(cfg.iterations) && cfg.iterations >= 100000 && Number(cfg.sessionHours) > 0
    && Object.keys(cfg).every(k => ['version', 'algorithm', 'iterations', 'salt', 'verifier', 'sessionHours', 'configuredAt'].includes(k));
  if (!ok) throw new Error('PREPVAULT_AUTH_CONFIG does not look like a PrepVault login configuration. Set it again with: node tools/set-credentials.mjs --github');
  writeFileSync(join(out, 'js', 'auth-config.js'),
    `// Login configuration injected at deploy time from the PREPVAULT_AUTH_CONFIG repository secret.\nexport const AUTH_CONFIG = ${JSON.stringify(cfg, null, 2)};\n`);
  console.log('Login: configured from PREPVAULT_AUTH_CONFIG.');
} else {
  console.log('Login: PREPVAULT_AUTH_CONFIG is not set. The site will show "Login has not been set up" and stay locked.');
}

const { count, version } = generatePrecache(out);
console.log(`Built ${out}: ${count} precached files, cache version ${version}.`);
