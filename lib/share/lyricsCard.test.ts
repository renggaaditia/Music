import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARD_ASPECT_IDS,
  artworkSourceForCanvas,
  artworkSourcesForCanvas,
  cardFileName,
  cardFrame,
  fitSingleLine,
  isLetterboxedThumbnail,
  layoutLyrics,
  lyricsMinSize,
  lyricsStartSize,
  wrapText,
} from './lyricsCard';

// A fake font: every character is half as wide as the text size.
const measure = (text: string, size: number) => text.length * size * 0.5;

test('wrapText breaks at spaces and keeps every word', () => {
  const lines = wrapText('one two three four five', (t) => measure(t, 10), 60);
  assert.deepEqual(lines, ['one two', 'three four', 'five']);
  assert.equal(lines.join(' '), 'one two three four five');
});

test('wrapText cuts a word that is wider than the line', () => {
  const lines = wrapText('abcdefghij', (t) => measure(t, 10), 20);
  assert.deepEqual(lines, ['abcd', 'efgh', 'ij']);
});

test('wrapText handles text without spaces, such as Japanese', () => {
  const text = 'これは日本語の歌詞です';
  const lines = wrapText(text, (t) => measure(t, 10), 25);
  assert.ok(lines.length > 1);
  assert.equal(lines.join(''), text);
  for (const line of lines) assert.ok(measure(line, 10) <= 25);
});

test('wrapText never returns an empty list', () => {
  assert.deepEqual(wrapText('   ', (t) => measure(t, 10), 100), ['']);
});

test('fitSingleLine keeps short text and shortens long text with an ellipsis', () => {
  assert.equal(fitSingleLine('Tarot', (t) => measure(t, 10), 100), 'Tarot');
  const cut = fitSingleLine('A very long song title here', (t) => measure(t, 10), 60);
  assert.ok(cut.endsWith('…'));
  assert.ok(measure(cut, 10) <= 60);
});

test('layoutLyrics keeps the start size when the lines fit', () => {
  const out = layoutLyrics({
    lines: ['hello there', 'general kenobi'],
    measure,
    maxWidth: 800,
    maxHeight: 600,
    startSize: 60,
    minSize: 30,
  });
  assert.equal(out.size, 60);
  assert.equal(out.blocks.length, 2);
  assert.ok(out.height <= 600);
});

test('layoutLyrics shrinks the text until it fits', () => {
  const lines = ['the quick brown fox jumps over the lazy dog again and again', 'and once more for good measure'];
  const out = layoutLyrics({ lines, measure, maxWidth: 500, maxHeight: 300, startSize: 60, minSize: 30 });
  assert.ok(out.size < 60);
  assert.ok(out.size >= 30);
  assert.ok(out.height <= 300);
});

test('layoutLyrics cuts the end with an ellipsis when even the smallest size does not fit', () => {
  const long = Array.from({ length: 4 }, () => 'word '.repeat(80).trim());
  const out = layoutLyrics({ lines: long, measure, maxWidth: 400, maxHeight: 200, startSize: 60, minSize: 30 });
  assert.equal(out.size, 30);
  assert.ok(out.height <= 200);
  const last = out.blocks[out.blocks.length - 1];
  assert.ok(last[last.length - 1].endsWith('…'));
});

test('every card shape leaves room for the lyrics inside the canvas', () => {
  for (const id of CARD_ASPECT_IDS) {
    const f = cardFrame(id);
    assert.ok(f.lyricsHeight > f.width * 0.25, `${id} lyrics room`);
    const headerBottom = f.safeTop + f.art;
    const logoTop = f.height - f.safeBottom - f.logoHeight;
    assert.ok(headerBottom < logoTop, `${id} header above footer`);
    assert.ok(logoTop + f.logoHeight <= f.height - f.safeBottom + 0.5);
    assert.ok(f.padX + f.logoWidth < f.width - f.padX, `${id} logo fits the width`);
    assert.ok(lyricsMinSize(f) < lyricsStartSize(f, 2));
    assert.ok(lyricsStartSize(f, 4) < lyricsStartSize(f, 2));
  }
});

test('story cards keep more free space at the top and bottom than the other shapes', () => {
  const story = cardFrame('9:16');
  const square = cardFrame('1:1');
  assert.ok(story.safeTop > square.safeTop);
  assert.ok(story.safeBottom > square.safeBottom);
  assert.equal(story.padX, square.padX);
});

test('the logo keeps the wordmark proportions', () => {
  const f = cardFrame('4:5');
  assert.ok(Math.abs(f.logoWidth / f.logoHeight - 3293.4 / 757.3) < 0.02);
});

test('cardFileName is safe for any title', () => {
  assert.equal(cardFileName('Tarot'), 'rmusic-lyrics-tarot.png');
  assert.equal(cardFileName('  ¿Qué? / Año *2*  '), 'rmusic-lyrics-qu-a-o-2.png');
  assert.equal(cardFileName('日本語'), 'rmusic-lyrics-card.png');
  assert.match(cardFileName('x'.repeat(200)), /^rmusic-lyrics-x{32}\.png$/);
});

test('artwork goes through the app cover route so the canvas stays readable', () => {
  const src = artworkSourceForCanvas('https://i.ytimg.com/vi/abc/hqdefault.jpg');
  assert.ok(src.startsWith('/api/music/cover?url='));
  assert.ok(src.includes(encodeURIComponent('https://i.ytimg.com/vi/abc/hqdefault.jpg')));
  assert.equal(artworkSourceForCanvas('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
});

test('only 4:3 YouTube thumbnails count as letterboxed', () => {
  assert.equal(isLetterboxedThumbnail('https://i.ytimg.com/vi/abc/hqdefault.jpg'), true);
  assert.equal(isLetterboxedThumbnail('https://i.ytimg.com/vi/abc/maxresdefault.jpg'), false);
  assert.equal(isLetterboxedThumbnail('https://lh3.googleusercontent.com/x=w544'), false);
  assert.equal(isLetterboxedThumbnail(null), false);
});

test('cover falls back to the image route, then the original host', () => {
  const url = 'https://lh3.googleusercontent.com/abc=w544-h544';
  const list = artworkSourcesForCanvas(url);
  assert.equal(list.length, 3);
  assert.ok(list[0].startsWith('/api/music/cover?url='));
  assert.ok(list[1].startsWith('/_next/image?url='));
  assert.equal(list[2], url);
  assert.deepEqual(artworkSourcesForCanvas('data:image/png;base64,AAAA'), ['data:image/png;base64,AAAA']);
});
