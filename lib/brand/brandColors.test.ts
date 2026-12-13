/**
 * Keeps the RMusic green readable everywhere it is used: fills with dark text, green text
 * only on dark surfaces, and logo tones that match their card surface.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { METROLIST_ACCENT_PALETTES } from '../metrolist/theme';
import { FALLBACK_ARTWORK_COLORS } from '../useArtworkColor';
import { CARD_THEMES, CARD_THEME_IDS, COVER_OPACITY } from '../share/lyricsCard';
import {
  ICON_DISC_PATH,
  ICON_R_PATH,
  LOGO_GREEN,
  ON_LOGO_GREEN,
  WORDMARK_DISC_PATH,
  WORDMARK_LETTERS_PATH,
  WORDMARK_R_PATH,
} from './rmusicLogo';
import { blendOver, contrastRatio } from './contrast';

const TEXT = 4.5;
const GRAPHIC = 3;

const DARK_SURFACES = ['#09090B', '#1A1A1E', '#232328', '#000000', '#121212', '#1F1F1F'];
const LIGHT_SURFACES = ['#F7F8FC', '#FFFFFF', '#EDF0F7'];

test('contrast helper matches known WCAG values', () => {
  assert.ok(Math.abs(contrastRatio('#000000', '#FFFFFF') - 21) < 0.01);
  assert.ok(Math.abs(contrastRatio('#FFFFFF', '#FFFFFF') - 1) < 0.01);
  // White on the logo green fails, which is why fills use dark text.
  assert.ok(contrastRatio('#FFFFFF', LOGO_GREEN) < 3);
});

test('dark text on the logo green passes', () => {
  assert.ok(contrastRatio(ON_LOGO_GREEN, LOGO_GREEN) >= TEXT);
});

test('RMusic palette, dark: green fills carry dark text, green text reads on every surface', () => {
  const d = METROLIST_ACCENT_PALETTES.rmusic.dark;
  assert.equal(d.primary.toUpperCase(), LOGO_GREEN);
  assert.equal(d.primaryContainer.toUpperCase(), LOGO_GREEN);
  assert.ok(contrastRatio(d.onPrimary, d.primary) >= TEXT, 'onPrimary on primary');
  assert.ok(contrastRatio(d.onPrimaryContainer, d.primaryContainer) >= TEXT, 'onPrimaryContainer on container');
  for (const surface of DARK_SURFACES) {
    assert.ok(contrastRatio(d.primary, surface) >= TEXT, `green text on ${surface}`);
    const soft = `#${blendOver(d.primarySoft, surface).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    assert.ok(contrastRatio(d.primary, soft) >= TEXT, `green text on soft highlight over ${surface}`);
    assert.ok(contrastRatio(d.ring, surface) >= GRAPHIC, `focus ring on ${surface}`);
  }
});

test('RMusic palette, light: deeper green for text, logo green for fills with dark text', () => {
  const l = METROLIST_ACCENT_PALETTES.rmusic.light;
  assert.ok(contrastRatio(l.onPrimary, l.primary) >= TEXT, 'white on deep green');
  assert.ok(contrastRatio(l.onPrimaryContainer, l.primaryContainer) >= TEXT, 'dark on logo green');
  for (const surface of LIGHT_SURFACES) {
    assert.ok(contrastRatio(l.primary, surface) >= TEXT, `deep green text on ${surface}`);
  }
});

test('the colors shown before a cover color is known keep white text readable', () => {
  assert.ok(contrastRatio('#FFFFFF', FALLBACK_ARTWORK_COLORS.c1) >= 7);
  assert.ok(contrastRatio('#FFFFFF', FALLBACK_ARTWORK_COLORS.c2) >= 7);
});

test('share card surfaces: text, secondary text and the logo all read', () => {
  for (const id of CARD_THEME_IDS) {
    const t = CARD_THEMES[id];
    // The blurred cover can be as bright as white, so test against that worst case.
    let bg = t.background;
    if (t.blurredCover) {
      const white = blendOver(`rgba(255,255,255,${COVER_OPACITY})`, t.background);
      bg = `#${white.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      if (t.scrim) bg = `#${blendOver(t.scrim, bg).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    }
    assert.ok(contrastRatio(t.text, bg) >= TEXT, `${id} text`);
    assert.ok(contrastRatio(t.muted, bg) >= TEXT, `${id} secondary text`);
    const logoColor = t.logoTone === 'black' ? '#000000' : t.logoTone === 'white' ? '#FFFFFF' : LOGO_GREEN;
    assert.ok(contrastRatio(logoColor, bg) >= GRAPHIC, `${id} logo (${t.logoTone})`);
  }
});

test('the logo turns black on green and paper, and stays green or white on dark surfaces', () => {
  assert.equal(CARD_THEMES.green.logoTone, 'black');
  assert.equal(CARD_THEMES.paper.logoTone, 'black');
  assert.notEqual(CARD_THEMES.dark.logoTone, 'black');
  assert.notEqual(CARD_THEMES.graphite.logoTone, 'black');
});

test('no leftover old brand blue or other brands green in app sources', () => {
  const ROOT = join(__dirname, '..', '..');
  const SKIP = new Set(['node_modules', '.next', '.git', 'android', 'docs', 'screenshots']);
  const banned = [/0056FE/i, /1ED760/i, /1DB954/i];
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (SKIP.has(name)) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx|css|html|xml)$/.test(name) && !/\.test\.ts$/.test(name)) {
        const text = readFileSync(path, 'utf8');
        if (banned.some((re) => re.test(text))) hits.push(path.slice(ROOT.length + 1));
      }
    }
  };
  walk(ROOT);
  assert.deepEqual(hits, []);
});

test('the SVG files in public/brand carry the same shapes as the logo used in the app', () => {
  const read = (name: string) => readFileSync(join(process.cwd(), 'public', 'brand', name), 'utf8');
  const icon = read('RMusic-icon.svg');
  assert.ok(icon.includes(ICON_R_PATH), 'icon R path');
  assert.ok(icon.includes(LOGO_GREEN), 'icon uses the logo green');

  const logo = read('RMusic-logo.svg');
  assert.ok(logo.includes(WORDMARK_R_PATH), 'wordmark R path');
  assert.ok(logo.includes(WORDMARK_LETTERS_PATH), 'wordmark letters path');
  assert.ok(logo.includes(LOGO_GREEN), 'wordmark uses the logo green');

  // The one-color files hold the shapes and no other color than their own.
  for (const [file, color] of [
    ['RMusic-icon-black.svg', '#000000'],
    ['RMusic-icon-white.svg', '#FFFFFF'],
    ['RMusic-logo-black.svg', '#000000'],
    ['RMusic-logo-white.svg', '#FFFFFF'],
  ] as const) {
    const text = read(file);
    assert.ok(text.toUpperCase().includes(color), `${file} uses ${color}`);
    assert.ok(!text.toUpperCase().includes(LOGO_GREEN.toUpperCase()), `${file} has no green`);
  }
  assert.ok(ICON_DISC_PATH.length > 0 && WORDMARK_DISC_PATH.length > 0);
});
