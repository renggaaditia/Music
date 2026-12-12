import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { buildRecommendedShelf, type HomeShelfInput } from './homeShelves';
import { buildProfile } from './profile';
import { buildMeta } from './trackCache';
import type { ActivityEvent, TrackMeta } from './types';
import type { PlayEvent, Track } from '@/lib/metrolist/types';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse('2026-12-13T00:00:00Z');

function track(id: string, artist: string, title = `Song ${id}`, type: Track['type'] = 'SONG'): Track {
  return { videoId: id, title, artist, artists: [{ artistId: null, name: artist }], duration: 200, thumbnail: '', type };
}

const artistKey = (artist: string) => `name:${artist.toLowerCase()}`;
const ids = (list: readonly { track: Track }[]) => list.map((p) => p.track.videoId);

function played(t: Track, minutesAgo: number): PlayEvent {
  const at = NOW - minutesAgo * MINUTE;
  return { track: t, playCount: 1, lastPlayedAt: at, firstPlayedAt: at };
}

function input(over: Partial<HomeShelfInput> = {}): HomeShelfInput {
  return {
    now: NOW,
    profile: buildProfile([]),
    history: [],
    radios: [],
    pool: [],
    metaOf: (t) => buildMeta(t, NOW),
    hideVideos: false,
    shown: [],
    ...over,
  };
}

/** `n` songs, each by its own artist unless `artists` says how many artists share them. */
const listOf = (n: number, prefix = 'r', artists = n): Track[] =>
  Array.from({ length: n }, (_, i) => track(`${prefix}${i}`, `${prefix} artist ${i % artists}`));

/** 8 finished plays each of an old song by each of these artists, three days ago. */
function lovedProfile(artists: string[]) {
  const events: ActivityEvent[] = [];
  artists.forEach((artist, i) => {
    for (let k = 0; k < 8; k++) {
      events.push({ t: NOW - 3 * 24 * HOUR + (i * 8 + k) * 1000, type: 'complete', v: `old_${i}`, a: [artistKey(artist)] });
    }
  });
  return buildProfile(events);
}

/** The cache entry of a track, with other tracks it showed up next to. */
function metaWith(t: Track, neighbours: string[] = []): TrackMeta {
  const meta = buildMeta(t, NOW);
  for (const id of neighbours) meta.co[id] = 2;
  return meta;
}

/* ---- when there is nothing to show ------------------------------------------- */

test('with nothing cached and no history there is no shelf', () => {
  assert.deepEqual(buildRecommendedShelf(input()), []);
});

test('fewer songs than the minimum leave the shelf hidden', () => {
  const seed = track('seed', 'Seed Artist');
  const radios = [{ seed, tracks: listOf(DEFAULT_RECO_CONFIG.homeShelf.minTracks - 1) }];
  assert.deepEqual(buildRecommendedShelf(input({ radios, history: [played(seed, 30)] })), []);
});

test('the minimum is a setting', () => {
  const seed = track('seed', 'Seed Artist');
  const radios = [{ seed, tracks: listOf(3) }];
  const config: RecoConfig = { ...DEFAULT_RECO_CONFIG, homeShelf: { ...DEFAULT_RECO_CONFIG.homeShelf, minTracks: 2 } };
  assert.equal(buildRecommendedShelf(input({ radios, history: [played(seed, 30)], config })).length, 3);
});

/* ---- what may be on the shelf ------------------------------------------------- */

test('takes songs from the radio lists of what was played, each once, up to the limit', () => {
  const a = track('a', 'Band A');
  const b = track('b', 'Band B');
  const list = [...listOf(10, 'x'), ...listOf(10, 'y')];
  const shelf = buildRecommendedShelf(
    input({
      radios: [
        { seed: a, tracks: list.slice(0, 12) },
        { seed: b, tracks: list.slice(8) },
      ],
      history: [played(a, 40), played(b, 90)],
    })
  );
  assert.equal(shelf.length, 12);
  assert.equal(new Set(ids(shelf)).size, 12);
  const known = new Set(list.map((t) => t.videoId));
  for (const id of ids(shelf)) assert.ok(known.has(id), id);
});

test('never holds a song that was not passed in', () => {
  const seed = track('seed', 'Seed Artist');
  const list = listOf(15);
  const pool = list.map((t) => metaWith(t));
  const shelf = buildRecommendedShelf(input({ radios: [{ seed, tracks: list }], pool, history: [played(seed, 30)] }));
  const known = new Set(list.map((t) => t.videoId));
  assert.ok(shelf.length > 0);
  assert.ok(ids(shelf).every((id) => known.has(id)));
});

test('leaves out what the page shows elsewhere and other versions of it', () => {
  const seed = track('seed', 'Seed Artist');
  const trending = track('t1', 'Band A', 'Moonlight');
  const sameSong = track('x1', 'Band A', 'Moonlight - Live');
  const fine = listOf(8);
  const shelf = buildRecommendedShelf(
    input({
      radios: [{ seed, tracks: [trending, sameSong, ...fine] }],
      history: [played(seed, 30)],
      shown: [trending],
    })
  );
  const picked = new Set(ids(shelf));
  assert.ok(!picked.has('t1'));
  assert.ok(!picked.has('x1'));
  assert.equal(shelf.length, 8);
});

test('leaves out songs played or skipped lately, and never lets them back in to fill the shelf', () => {
  const seed = track('seed', 'Seed Artist');
  const heard = listOf(5, 'heard');
  const fine = listOf(2, 'fine');
  const skipped = track('skipped', 'Skipped Band');
  const profile = buildProfile([{ t: NOW - HOUR, type: 'skip', v: 'skipped', a: [artistKey('Skipped Band')] }]);
  const shelf = buildRecommendedShelf(
    input({
      radios: [{ seed, tracks: [...heard, skipped, ...fine] }],
      history: [played(seed, 5), ...heard.map((t, i) => played(t, 20 + i))],
      profile,
    })
  );
  // only two songs are left, which is under the minimum, so the shelf stays hidden
  assert.deepEqual(shelf, []);

  const more = listOf(6, 'more');
  const second = buildRecommendedShelf(
    input({
      radios: [{ seed, tracks: [...heard, skipped, ...fine, ...more] }],
      history: [played(seed, 5), ...heard.map((t, i) => played(t, 20 + i))],
      profile,
    })
  );
  const picked = new Set(ids(second));
  for (const t of heard) assert.ok(!picked.has(t.videoId), t.videoId);
  assert.ok(!picked.has('skipped'));
  assert.equal(second.length, 8);
});

test('hides videos only when asked to', () => {
  const seed = track('seed', 'Seed Artist');
  const videos = Array.from({ length: 5 }, (_, i) => track(`v${i}`, `Video Artist ${i}`, `Clip ${i}`, 'VIDEO'));
  const songs = listOf(6, 's');
  const radios = [{ seed, tracks: [...videos, ...songs] }];
  const hidden = buildRecommendedShelf(input({ radios, history: [played(seed, 30)], hideVideos: true }));
  assert.ok(!ids(hidden).some((id) => id.startsWith('v')));
  assert.equal(hidden.length, 6);
  const shown = buildRecommendedShelf(input({ radios, history: [played(seed, 30)], hideVideos: false }));
  assert.ok(ids(shown).some((id) => id.startsWith('v')));
});

test('adds songs of the favourite artists found in the cache, and those that appeared next to them', () => {
  const seed = track('seed', 'Seed Artist');
  const own = Array.from({ length: 3 }, (_, i) => track(`fav${i}`, 'Loved Band', `Loved ${i}`));
  const neighbour = track('nb', 'Neighbour Band');
  const pool = [...own.map((t) => metaWith(t, ['nb'])), metaWith(neighbour)];
  const shelf = buildRecommendedShelf(
    input({ radios: [{ seed, tracks: listOf(3) }], pool, profile: lovedProfile(['Loved Band']), history: [played(seed, 30)] })
  );
  const picked = new Set(ids(shelf));
  for (const t of own) assert.ok(picked.has(t.videoId), t.videoId);
  assert.ok(picked.has('nb'));
  assert.ok(shelf.some((c) => c.origin === 'profile'));
  assert.ok(shelf.some((c) => c.origin === 'co_occurrence'));
});

/* ---- order ---------------------------------------------------------------------- */

test('the same input gives the same shelf: nothing is drawn at random', () => {
  const seed = track('seed', 'Seed Artist');
  const radios = [{ seed, tracks: listOf(30, 'r', 15) }];
  const make = () => buildRecommendedShelf(input({ radios, history: [played(seed, 30)] }));
  const first = make();
  for (let i = 0; i < 5; i++) assert.deepEqual(ids(make()), ids(first));
});

test('songs by an artist the user loves come before the rest', () => {
  const seed = track('seed', 'Seed Artist');
  const loved = track('loved', 'Loved Band', 'Loved song');
  const others = listOf(8);
  // 24 events: enough history for taste to count (under 20 it is not trusted yet)
  const profile = lovedProfile(['Loved Band', 'Band Two', 'Band Three']);
  const shelf = buildRecommendedShelf(
    input({ radios: [{ seed, tracks: [...others, loved] }], pool: [metaWith(loved)], profile, history: [played(seed, 30)] })
  );
  assert.equal(shelf[0].track.videoId, 'loved');
  assert.ok(shelf[0].score >= shelf[shelf.length - 1].score);
});

test('at most two songs of one artist, and not two in a row, when the list allows it', () => {
  const seed = track('seed', 'Seed Artist');
  // 6 artists with 3 songs each
  const list = listOf(18, 'm', 6);
  const shelf = buildRecommendedShelf(input({ radios: [{ seed, tracks: list }], history: [played(seed, 30)] }));
  assert.equal(shelf.length, 12);
  const perArtist = new Map<string, number>();
  for (const c of shelf) perArtist.set(c.track.artist, (perArtist.get(c.track.artist) ?? 0) + 1);
  for (const [artist, n] of perArtist) assert.ok(n <= 2, `${artist} ${n}`);
  for (let i = 1; i < shelf.length; i++) assert.notEqual(shelf[i].track.artist, shelf[i - 1].track.artist);
});

test('the limit is a parameter', () => {
  const seed = track('seed', 'Seed Artist');
  const radios = [{ seed, tracks: listOf(20) }];
  assert.equal(buildRecommendedShelf(input({ radios, history: [played(seed, 30)], limit: 6 })).length, 6);
});
