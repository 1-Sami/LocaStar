/*
 * Puts the CSS and JS files of recent deploys back into this one.
 *
 * Run from apps/web between `astro build` and `wrangler deploy` (npm run
 * deploy does):  node ../../tools/keep-old-assets.mjs
 *
 * Why: since 2026-12-31 the Worker keeps rendered pages across deploys (see
 * PAGE_VERSIONS in src/middleware.ts), and a kept page names the files of the
 * build that drew it — /_astro/<name>.<hash>.css. A deploy uploads only the
 * new build's files, so without this a kept page would lose its styles the
 * moment anything in its CSS changed.
 *
 * Every file a deploy carries is copied to apps/web/.old-assets/ (not in git)
 * with the time it was last current. Files from the last fourteen days that
 * the new build no longer has are copied back into dist/client/_astro; older
 * ones are deleted. The names carry a content hash, so an old file can never
 * shadow a new one. A few hundred KB a deploy.
 *
 * Only this machine has the history. Deploying from a fresh clone works, it
 * just starts the fortnight over.
 */
import fs from 'node:fs';
import path from 'node:path';

const BUILT = path.join('dist', 'client', '_astro');
const STORE = path.join('.old-assets', '_astro');
const SEEN = path.join('.old-assets', 'seen.json');
const KEEP_MS = 14 * 24 * 3600 * 1000;

if (!fs.existsSync(BUILT)) {
  console.error(`${BUILT} not found: run astro build first.`);
  process.exit(1);
}
fs.mkdirSync(STORE, { recursive: true });
const seen = fs.existsSync(SEEN) ? JSON.parse(fs.readFileSync(SEEN, 'utf8')) : {};
const now = Date.now();
const current = new Set(fs.readdirSync(BUILT));

for (const name of current) {
  fs.copyFileSync(path.join(BUILT, name), path.join(STORE, name));
  seen[name] = now;
}

let restored = 0;
let dropped = 0;
for (const name of fs.readdirSync(STORE)) {
  if (current.has(name)) continue;
  if (now - (seen[name] ?? 0) < KEEP_MS) {
    fs.copyFileSync(path.join(STORE, name), path.join(BUILT, name));
    restored++;
  } else {
    fs.rmSync(path.join(STORE, name));
    delete seen[name];
    dropped++;
  }
}
fs.writeFileSync(SEEN, JSON.stringify(seen, null, 1));
console.log(`old assets: ${current.size} new, ${restored} kept from earlier deploys, ${dropped} older than 14 days dropped`);
