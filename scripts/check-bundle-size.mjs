// Bundle-size budget gate (P3 — docs/roadmap/p3-rrweb-2x-migration.md).
// Measures gzip size of the built artifacts and fails when a budget is exceeded.
// Budgets are the post-migration (rrweb 2.1.0, split imports) sizes + ~10% headroom;
// raise a budget only with a documented reason in the P3 doc.
//
// Usage: node scripts/check-bundle-size.mjs   (run after `pnpm -r build`)

import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGETS = [
  { file: 'packages/sdk/dist/index.js', maxGzip: 100_000 },
  { file: 'packages/sdk/dist/index.cjs', maxGzip: 100_000 },
  { file: 'packages/sdk/dist/export.js', maxGzip: 200_000 },
  { file: 'packages/viewer/dist-inline/bugzar-viewer-inline.js', maxGzip: 175_000 },
];

let failed = false;
for (const { file, maxGzip } of BUDGETS) {
  let raw;
  try {
    raw = readFileSync(file);
  } catch {
    console.error(`✗ ${file} — missing (run \`pnpm -r build\` first)`);
    failed = true;
    continue;
  }
  const gz = gzipSync(raw).length;
  const ok = gz <= maxGzip;
  if (!ok) failed = true;
  console.log(
    `${ok ? '✓' : '✗'} ${file} raw=${raw.length} gzip=${gz} budget=${maxGzip}${ok ? '' : ' EXCEEDED'}`,
  );
}
process.exit(failed ? 1 : 0);
