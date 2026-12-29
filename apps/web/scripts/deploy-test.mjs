/*
 * Deploy the website to its closed test copy, never to locastar.se.
 *
 *   cd apps/web && npm run deploy:test
 *
 * The build writes dist/server/wrangler.json from wrangler.jsonc, with the
 * live Worker's name and its two custom domains. Deploying that as it is
 * would aim at the live site, so this writes a second copy with another name
 * and no domains at all — the copy can only ever answer on its own
 * workers.dev address, which the middleware keeps locked until Cloudflare
 * Access has signed the visitor in (website rebuild, owner, 2026-12-29).
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TEST_NAME = 'locastar-web-test';
const dir = path.join('dist', 'server');
const live = JSON.parse(fs.readFileSync(path.join(dir, 'wrangler.json'), 'utf8'));

const test = { ...live, name: TEST_NAME, topLevelName: TEST_NAME, routes: [], workers_dev: true };
delete test.previews;
if (test.routes.length !== 0 || test.name !== TEST_NAME) throw new Error('refusing: the test config still points somewhere else');

const out = path.join(dir, 'wrangler.test.json');
fs.writeFileSync(out, JSON.stringify(test));
console.log(`Deploying ${TEST_NAME} (no custom domains)…`);
execSync(`npx wrangler deploy --config ${out}`, { stdio: 'inherit' });
