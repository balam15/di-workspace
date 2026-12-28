import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
assert.equal(lock.lockfileVersion, 3);
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path) continue;
  assert.ok(!entry.link, `Local/git link is prohibited: ${path}`);
  assert.ok(entry.resolved, `Missing resolved URL: ${path}`);
  const url = new URL(entry.resolved);
  assert.equal(url.origin, 'https://registry.npmjs.org', `Unapproved registry: ${path}`);
  assert.ok(!url.username && !url.password, `Credentials in URL: ${path}`);
  assert.ok(entry.integrity, `Missing npm integrity: ${path}`);
}
if (process.argv.includes('--registry-only')) {
  console.log('[PASS] npm lockfile sources: registry.npmjs.org only');
  process.exit(0);
}
assert.equal(lock.packages[''].version, pkg.version);
for (const key of ['dependencies', 'devDependencies']) assert.deepEqual(lock.packages[''][key], pkg[key]);
for (const name of ['prisma','@prisma/client','@prisma/adapter-pg','@prisma/client-runtime-utils']) {
  assert.equal(lock.packages[`node_modules/${name}`]?.version, '7.6.0');
}
console.log('[PASS] npm lockfile: registry.npmjs.org only, integrity and pinned Prisma versions');
