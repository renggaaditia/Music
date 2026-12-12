import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTitle,
  artistOverlap,
  coSimilarity,
  coreTitle,
  dedupeSongs,
  isSameSong,
  noisyOr,
  tagSimilarity,
} from './similarity';
import type { Track } from '@/lib/metrolist/types';
import type { TrackMeta } from './types';

let n = 0;
function track(title: string, artist: string, extra: Partial<Track> = {}): Track {
  n += 1;
  return {
    videoId: `vid${n}`,
    title,
    artist,
    artists: [{ artistId: null, name: artist }],
    duration: 200,
    thumbnail: '',
    type: 'SONG',
    ...extra,
  };
}

function meta(t: Track, co: Record<string, number> = {}, tags: Record<string, number> = {}): TrackMeta {
  return { track: t, core: coreTitle(t.title), artistKeys: [], tags, co, seenAt: 0 };
}

/* ---- core title ---------------------------------------------------------- */

test('every version of a song reduces to the same core title', () => {
  const versions = [
    'Yellow',
    'YELLOW',
    'Yellow (Live)',
    'Yellow (Live at Wembley 2012)',
    'Yellow [Official Video]',
    'Yellow (Remastered 2011)',
    'Yellow - Remastered 2011',
    'Yellow - Live from Paris',
    'Yellow feat. Someone',
    'Yellow (feat. Someone)',
    'Yellow (Sped Up)',
    'Yellow - Slowed + Reverb',
    'Yellow (Acoustic Version)',
    'Yellow (Lyrics)',
    'Yellow Lyrics',
    'Yellow Official Video',
    'Yellow (Instrumental)',
    'Yellow (Karaoke Version)',
    'Yellow (Nightcore)',
    'Yellow (8D Audio)',
    'Yellow (Don Diablo Remix)',
  ];
  for (const v of versions) assert.equal(coreTitle(v), 'yellow', v);
});

test('Indonesian upload titles reduce to the core as well', () => {
  assert.equal(coreTitle('Lagu Cinta (Versi Akustik)'), 'lagu cinta');
  assert.equal(coreTitle('Lagu Cinta - Official Lirik Video'), 'lagu cinta');
  assert.equal(coreTitle('Lagu Cinta (Official Video Klip)'), 'lagu cinta');
  assert.equal(coreTitle('Lagu Cinta Lirik'), 'lagu cinta');
});

test('a leading "Artist - " is cut only when the artist is known', () => {
  assert.equal(coreTitle('Coldplay - Yellow (Official Video)', ['Coldplay']), 'yellow');
  assert.equal(coreTitle('Coldplay - Yellow', ['Coldplay VEVO']), 'yellow');
  assert.equal(coreTitle('Coldplay & Rihanna - Princess of China', ['Coldplay', 'Rihanna']), 'princess of china');
  assert.equal(coreTitle('Coldplay - Yellow', []), 'coldplay yellow');
  assert.equal(coreTitle('Coldplay - Yellow - Live', ['Coldplay']), 'yellow');
});

test('"Song - Artist" and "Song | Artist" titles reduce to the song', () => {
  assert.equal(coreTitle('Shape of You - Ed Sheeran (Lyrics)', ['Ed Sheeran']), 'shape of you');
  assert.equal(coreTitle('Blinding Lights | The Weeknd', ['The Weeknd']), 'blinding lights');
  assert.equal(coreTitle('The Weeknd | Blinding Lights | Official Video', ['The Weeknd']), 'blinding lights');
  assert.equal(coreTitle('Song - Original Mix'), 'song');
});

test('re-recordings and soundtrack versions reduce to the original title', () => {
  assert.equal(coreTitle("Blank Space (Taylor's Version)"), coreTitle('Blank Space'));
  assert.equal(coreTitle('Let It Go (From "Frozen")'), 'let it go');
});

test('punctuation, case and accents of apostrophes do not matter', () => {
  assert.equal(coreTitle("Don't Stop Believin'"), coreTitle('Dont Stop Believin'));
  assert.equal(coreTitle('Don’t Stop Believin’'), coreTitle("Don't Stop Believin'"));
  assert.equal(coreTitle('Rock & Roll'), coreTitle('Rock and Roll'));
});

test('different songs keep different cores', () => {
  const pairs: Array<[string, string]> = [
    ['Hello', 'Hello Goodbye'],
    ['Stay', 'Stay With Me'],
    ['Alive', 'Live'],
    ['Song (Part 1)', 'Song (Part 2)'],
    ['Song Pt. 1', 'Song Pt. 2'],
    ['Yellow', 'Yellow Submarine'],
    ['Learn to Fly', 'Learn to Live'],
  ];
  for (const [a, b] of pairs) assert.notEqual(coreTitle(a), coreTitle(b), `${a} vs ${b}`);
});

test('a title made only of brackets or version words keeps its text', () => {
  assert.equal(coreTitle('(Intro)'), 'intro');
  assert.equal(coreTitle('Live'), 'live');
  assert.equal(coreTitle('Lyrics'), 'lyrics');
  assert.equal(coreTitle(''), '');
  assert.equal(coreTitle('夜に駆ける'), '夜に駆ける');
});

test('analyzeTitle reports the version words it cut', () => {
  assert.deepEqual(analyzeTitle('Yellow (Live)').marks, ['live']);
  assert.deepEqual(analyzeTitle('Yellow - Sped Up').marks, ['sped up']);
  assert.deepEqual(analyzeTitle('Yellow Official Video').marks, ['official video']);
  assert.deepEqual(analyzeTitle('Yellow').marks, []);
});

/* ---- same song ----------------------------------------------------------- */

test('the same video is the same song', () => {
  const a = track('Anything', 'Someone');
  assert.ok(isSameSong(a, { ...a }));
});

test('versions by the same artist are the same song', () => {
  const studio = track('Yellow', 'Coldplay');
  assert.ok(isSameSong(studio, track('Yellow (Live)', 'Coldplay')));
  assert.ok(isSameSong(studio, track('Yellow - Remastered 2011', 'Coldplay')));
  assert.ok(isSameSong(studio, track('Coldplay - Yellow (Official Video)', 'Coldplay')));
  assert.ok(isSameSong(studio, track('Yellow (Acoustic)', 'Coldplay')));
});

test('artist ids and name variants count as the same artist', () => {
  const a = track('Yellow', 'Coldplay', { artists: [{ artistId: 'UC1', name: 'Coldplay' }] });
  const b = track('Yellow (Live)', 'Coldplay VEVO', { artists: [{ artistId: 'UC2', name: 'Coldplay VEVO' }] });
  const c = track('Yellow (Live)', 'Coldplay - Topic', { artists: [{ artistId: 'UC3', name: 'Coldplay - Topic' }] });
  const d = track('Yellow (Live)', 'Other name', { artists: [{ artistId: 'UC1', name: 'Other name' }] });
  assert.ok(isSameSong(a, b));
  assert.ok(isSameSong(a, c));
  assert.ok(isSameSong(a, d), 'same artist id wins over a different display name');
});

test('two different songs that share only a title stay different', () => {
  const rihanna = track('Stay', 'Rihanna');
  const bieber = track('Stay', 'Justin Bieber');
  assert.ok(!isSameSong(rihanna, bieber));
  assert.ok(!isSameSong(rihanna, track('Stay (Live)', 'Justin Bieber')), 'live by another artist is not a copy');
  assert.ok(!isSameSong(rihanna, track('Stay (Official Video)', 'Justin Bieber')));
});

test('a VIDEO re-upload of the same title counts as the same song', () => {
  const song = track('Yellow', 'Coldplay');
  assert.ok(isSameSong(song, track('Yellow', 'Some Channel', { type: 'VIDEO' })));
});

test('covers, remixes, speed edits and lyric re-uploads by others count as the same song', () => {
  const song = track('Blinding Lights', 'The Weeknd');
  assert.ok(isSameSong(song, track('Blinding Lights (Cover)', 'Someone Else')));
  assert.ok(isSameSong(song, track('Blinding Lights (Remix)', 'DJ X')));
  assert.ok(isSameSong(song, track('Blinding Lights - Sped Up', 'Sped Up Songs')));
  assert.ok(isSameSong(song, track('Blinding Lights (Slowed + Reverb)', 'Chill Channel')));
  assert.ok(isSameSong(song, track('Blinding Lights (Lyrics)', 'Lyric Channel')));
  assert.ok(isSameSong(song, track('Blinding Lights (Lirik)', 'Kanal Lirik')));
});

test('a part number keeps two songs apart even with the same artist', () => {
  const one = track('Saga (Part 1)', 'Band');
  const two = track('Saga (Part 2)', 'Band');
  assert.ok(!isSameSong(one, two));
});

test('a track with no usable title never matches by title', () => {
  const a = track('!!!', 'X');
  const b = track('???', 'X');
  assert.ok(!isSameSong(a, b));
});

test('"Unknown Artist" is not treated as a real shared artist', () => {
  const a = track('Intro', 'Unknown Artist', { artists: [] });
  const b = track('Intro (Live)', 'Unknown Artist', { artists: [] });
  assert.ok(!isSameSong(a, b));
});

test('artistOverlap is the shared share of the smaller artist list', () => {
  const duo = track('A', 'X', {
    artists: [
      { artistId: 'u1', name: 'One' },
      { artistId: 'u2', name: 'Two' },
    ],
  });
  const solo = track('B', 'One', { artists: [{ artistId: 'u1', name: 'One' }] });
  const other = track('C', 'Zed', { artists: [{ artistId: 'u9', name: 'Zed' }] });
  assert.equal(artistOverlap(duo, solo), 1);
  assert.equal(artistOverlap(duo, other), 0);
  assert.equal(artistOverlap(solo, solo), 1);
});

/* ---- dedupeSongs --------------------------------------------------------- */

test('dedupeSongs drops other versions of known songs and repeats among candidates', () => {
  const playing = track('Yellow', 'Coldplay');
  const radio = [
    track('Yellow (Live)', 'Coldplay'),
    track('Fix You', 'Coldplay'),
    track('Fix You - Remastered', 'Coldplay'),
    track('Yellow (Lyrics)', 'Lyric Channel'),
    track('Creep', 'Radiohead'),
    track('Creep (Acoustic)', 'Radiohead'),
    track('Yellow Submarine', 'The Beatles'),
  ];
  const out = dedupeSongs(radio, [playing]);
  assert.deepEqual(
    out.map((t) => t.title),
    ['Fix You', 'Creep', 'Yellow Submarine']
  );
});

test('dedupeSongs keeps order and drops the same video twice', () => {
  const a = track('One', 'A');
  const b = track('Two', 'B');
  assert.deepEqual(dedupeSongs([a, b, a, b], []), [a, b]);
  assert.deepEqual(dedupeSongs([a, b], [a]), [b]);
});

/* ---- closeness ----------------------------------------------------------- */

test('coSimilarity is null without evidence and grows with repeated co-appearance', () => {
  const x = track('X', 'A');
  const y = track('Y', 'B');
  assert.equal(coSimilarity(meta(x), meta(y)), null);
  assert.equal(coSimilarity(undefined, meta(y)), null);
  assert.equal(coSimilarity(meta(x), null), null);
  assert.equal(coSimilarity(meta(x), meta(x)), null);

  const once = coSimilarity(meta(x, { [y.videoId]: 1 }), meta(y, { [x.videoId]: 1 })) as number;
  const twice = coSimilarity(meta(x, { [y.videoId]: 2 }), meta(y, { [x.videoId]: 2 })) as number;
  assert.ok(Math.abs(once - 0.5) < 0.001);
  assert.ok(twice > once && twice < 1);
  assert.ok(Math.abs(twice - 0.75) < 0.001);
});

test('coSimilarity works when only one side recorded the pair', () => {
  const x = track('X', 'A');
  const y = track('Y', 'B');
  const oneSide = coSimilarity(meta(x, { [y.videoId]: 1 }), meta(y));
  assert.ok(oneSide !== null && Math.abs(oneSide - 0.5) < 0.001);
  assert.equal(coSimilarity(meta(x, { [y.videoId]: 1 }), meta(y)), coSimilarity(meta(y), meta(x, { [y.videoId]: 1 })));
});

test('tracks that share radio neighbours are somewhat close, less than a direct pair', () => {
  const x = track('X', 'A');
  const y = track('Y', 'B');
  const seed = track('Seed', 'C');
  const viaSeed = coSimilarity(meta(x, { [seed.videoId]: 1 }), meta(y, { [seed.videoId]: 1 })) as number;
  assert.ok(viaSeed > 0 && viaSeed < 0.5, String(viaSeed));
  const direct = coSimilarity(meta(x, { [y.videoId]: 1 }), meta(y, { [x.videoId]: 1 })) as number;
  assert.ok(direct > viaSeed);
});

test('a tiny neighbour list never scores as a perfect match', () => {
  const x = track('X', 'A');
  const y = track('Y', 'B');
  const s = coSimilarity(meta(x, { s1: 1 }), meta(y, { s1: 1 })) as number;
  assert.ok(s < 0.5);
});

test('tagSimilarity: cosine of label counts, null without labels, 0 when apart', () => {
  assert.equal(tagSimilarity({}, { a: 1 }), null);
  assert.equal(tagSimilarity({ a: 1 }, {}), null);
  assert.equal(tagSimilarity({ a: 2 }, { a: 5 }), 1);
  assert.equal(tagSimilarity({ a: 1 }, { b: 1 }), 0);
  const mixed = tagSimilarity({ a: 1, b: 1 }, { a: 1 }) as number;
  assert.ok(Math.abs(mixed - Math.SQRT1_2) < 1e-9);
});

test('noisyOr combines evidence, ignores unknowns and stays within 0..1', () => {
  assert.equal(noisyOr([]), null);
  assert.equal(noisyOr([null, undefined]), null);
  assert.equal(noisyOr([0.5]), 0.5);
  assert.equal(noisyOr([0.5, null, 0.5]), 0.75);
  assert.equal(noisyOr([0, 0]), 0);
  assert.equal(noisyOr([1, 0.3]), 1);
  assert.equal(noisyOr([2, -1]), 1, 'out-of-range values are clamped');
});
