/*
 * Refuses a website deploy if a file that browsers keep for a year changed
 * without changing its name (public/_headers: /fonts, /vendor, /email).
 *
 * Run from apps/web (npm run deploy does):  node ../../tools/check-immutable.mjs
 *
 * - /fonts: every name carries the first 8 hex of the file's sha256, and it
 *   must match. A mismatch means someone edited a font or fonts.css by hand;
 *   run node tools/fingerprint-fonts.mjs from the repo root.
 * - /vendor: every library sits in a folder named with its version.
 * - /email: every file carries -v<number>, because sent mail cannot be purged.
 *
 * Added 2026-12-30, after fonts.css gained Inter under its old name and every
 * earlier visitor kept the cached sheet.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PUBLIC = 'public';
const problems = [];
const files = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]))
    : [];

for (const file of files(path.join(PUBLIC, 'fonts'))) {
  const m = /\.([0-9a-f]{8})\.(woff2|css)$/.exec(file);
  const actual = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
  if (!m) problems.push(`${file}: no fingerprint in the name`);
  else if (m[1] !== actual) problems.push(`${file}: changed without a new name (content is ${actual})`);
}
for (const entry of fs.existsSync(path.join(PUBLIC, 'vendor')) ? fs.readdirSync(path.join(PUBLIC, 'vendor')) : []) {
  if (!/-\d+\.\d+(\.\d+)?$/.test(entry)) problems.push(`public/vendor/${entry}: no version in the folder name`);
}
for (const file of files(path.join(PUBLIC, 'email'))) {
  if (!/-v\d+\.[a-z0-9]+$/.test(file)) problems.push(`${file}: no -v<number> in the name`);
}

if (problems.length) {
  console.error('These files are cached for a year and would reach nobody who has them already:\n' + problems.map((p) => '  ' + p).join('\n'));
  console.error('\nFonts: node tools/fingerprint-fonts.mjs (from the repo root). Others: give them a new version in the name.');
  process.exit(1);
}
console.log('immutable files: names match their contents');
