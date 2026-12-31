/*
 * Empties chosen entries of the website's shared KV store (src/lib/kv.ts).
 *
 *   npm run clear-cache -- data/kommun-summaries   one entry
 *   npm run clear-cache -- data/                   every shared count
 *   npm run clear-cache -- sitemap/                every sitemap file (the
 *                                                  next request rebuilds them)
 *   npm run clear-cache                            list what is stored
 *
 * Why: a deploy no longer empties anything (owner, 2026-12-31), so after a
 * data change that must show at once — a town renamed by migration, say —
 * this is how to clear only what changed. Each data centre still keeps its
 * own copy up to fifteen minutes (an hour for sitemaps) after this.
 *
 * Kept pages are not here: they live in each data centre's Cache API, which
 * nothing can empty everywhere. A place's page is redrawn on its own when the
 * place changes; for a kind of page, bump its number in PAGE_VERSIONS
 * (src/middleware.ts) and deploy.
 */
import { execFileSync } from 'node:child_process';

const run = (args) =>
  execFileSync('npx', ['wrangler', 'kv', 'key', ...args, '--binding', 'SHARED', '--remote'], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });

const prefix = process.argv[2];
const keys = JSON.parse(run(['list', ...(prefix ? ['--prefix', prefix] : [])])).map((k) => k.name);

if (!prefix) {
  console.log(keys.length ? keys.join('\n') : '(empty)');
  process.exit(0);
}
if (keys.length === 0) {
  console.log(`Nothing stored under ${prefix}`);
  process.exit(0);
}
for (const key of keys) {
  run(['delete', key]);
  console.log(`cleared ${key}`);
}
