/**
 * Guard for the rule "no fake recommendation data": sample tracks (SEED_TRACKS)
 * must never be shown to the user again, not as a fallback when YouTube Music
 * fails and not as filler on a page. Only seed.ts itself may mention them.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..');
const SKIP = new Set(['node_modules', '.next', '.git', 'android', 'mobile', 'docs']);

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(path);
  }
  return out;
}

test('SEED_TRACKS is only used inside lib/metrolist/seed.ts', () => {
  const offenders = sourceFiles(ROOT)
    .filter((f) => !f.endsWith(join('lib', 'metrolist', 'seed.ts')))
    .filter((f) => readFileSync(f, 'utf8').includes('SEED_TRACKS'))
    .map((f) => f.slice(ROOT.length + 1));
  assert.deepEqual(offenders, []);
});

test('the home and up-next routes answer an error status when YouTube Music fails', () => {
  for (const route of ['home', 'up-next']) {
    const src = readFileSync(join(ROOT, 'app', 'api', 'music', route, 'route.ts'), 'utf8');
    assert.match(src, /status:\s*502/, `${route} must return 502 on failure`);
  }
});
