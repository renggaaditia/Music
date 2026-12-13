/**
 * The app should feel like a phone app: a long press does not select text or open the copy
 * toolbar, but form fields keep working. These checks keep the rule in the global CSS and in
 * the offline page from being dropped by accident.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');

test('global CSS turns text selection off for everything in the base layer', () => {
  const css = read('app', 'globals.css');
  assert.match(css, /@layer base\s*\{\s*\*\s*\{[^}]*-webkit-user-select:\s*none/);
  assert.match(css, /@layer base\s*\{\s*\*\s*\{[^}]*(?<!-webkit-)user-select:\s*none/);
});

test('form fields stay selectable so typing, selecting and pasting keep working', () => {
  const css = read('app', 'globals.css');
  assert.match(css, /input,\s*textarea,[^{]*\{[^}]*(?<!-webkit-)user-select:\s*text/);
});

test('the offline page turns text selection off too', () => {
  const html = read('mobile', 'www', 'offline.html');
  assert.match(html, /\*\s*\{[^}]*user-select:\s*none/);
});
