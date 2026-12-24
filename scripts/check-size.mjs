// Fails the build when what a visitor downloads outgrows its budget.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const KB = 1024;
const MAX_JS = 300 * KB;
const MAX_TOTAL = 500 * KB;
// Not fetched by the page itself: link previews, the error page and debugging maps.
const NOT_LOADED = /\.map$|^og\.jpg$|^404\.html$/;

let total = 0;
let failed = false;
for (const file of fs.readdirSync('dist', { recursive: true })) {
  const full = path.join('dist', file);
  if (!fs.statSync(full).isFile() || NOT_LOADED.test(file)) continue;
  const size = zlib.gzipSync(fs.readFileSync(full)).length;
  total += size;
  console.log(`${(size / KB).toFixed(1).padStart(7)} KB  ${file}`);
  if (file.endsWith('.js') && size > MAX_JS) failed = true;
}
console.log(`${(total / KB).toFixed(1).padStart(7)} KB  total (budget ${MAX_TOTAL / KB} KB)`);
if (failed || total > MAX_TOTAL) {
  console.error('Over budget.');
  process.exit(1);
}
