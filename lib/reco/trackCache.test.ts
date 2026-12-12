import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { CO_MAX, TRACK_CACHE_KEY, TrackCache, topTag } from './trackCache';
import type { Track } from '@/lib/metrolist/types';

const HOUR = 60 * 60 * 1000;
const T0 = 1_700_000_000_000;

function track(id: string, title = `Song ${id}`, artist = `Artist ${id}`): Track {
  return {
    videoId: id,
    title,
    artist,
    artists: [{ artistId: null, name: artist }],
    duration: 200,
    thumbnail: `https://example.test/${id}.jpg`,
    type: 'SONG',
  };
}

class FakeStorage {
  data = new Map<string, string>();
  writes = 0;
  /** Reject writes larger than this many characters, like a full disk. */
  maxChars = Infinity;
  getItem(k: string) {
    return this.data.has(k) ? (this.data.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    if (v.length > this.maxChars) throw new Error('QuotaExceededError');
    this.writes += 1;
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

function makeCache(store = new FakeStorage(), config: RecoConfig = DEFAULT_RECO_CONFIG) {
  const cache = new TrackCache({ storage: () => store as unknown as Storage, config, saveDelayMs: 0 });
  return { cache, store };
}

test('a radio list is stored with its tracks and a co-appearance per pair', () => {
  const { cache } = makeCache();
  const seed = track('seed');
  cache.recordRadio(seed, [track('a'), track('b'), track('c')], T0);

  assert.equal(cache.size, 4);
  assert.deepEqual(cache.get('seed')?.co, { a: 1, b: 1, c: 1 });
  assert.deepEqual(cache.get('a')?.co, { seed: 1 });
  assert.equal(cache.get('a')?.core, 'song a');
  assert.deepEqual(cache.get('a')?.artistKeys, ['name:artist a']);
  assert.deepEqual(
    cache.getRadio('seed', { now: T0 })?.map((t) => t.videoId),
    ['a', 'b', 'c']
  );
});

test('the seed is never listed in its own radio and duplicates count once', () => {
  const { cache } = makeCache();
  const seed = track('seed');
  cache.recordRadio(seed, [seed, track('a'), track('a'), track('b')], T0);
  assert.deepEqual(cache.get('seed')?.co, { a: 1, b: 1 });
  assert.deepEqual(
    cache.getRadio('seed', { now: T0 })?.map((t) => t.videoId),
    ['a', 'b']
  );
});

test('requesting the same radio again raises the count', () => {
  const { cache } = makeCache();
  const seed = track('seed');
  cache.recordRadio(seed, [track('a')], T0);
  cache.recordRadio(seed, [track('a')], T0 + 25 * HOUR);
  assert.deepEqual(cache.get('seed')?.co, { a: 2 });
  assert.deepEqual(cache.get('a')?.co, { seed: 2 });
});

test('a radio list is fresh for 24 hours, then only usable as stale', () => {
  const { cache } = makeCache();
  cache.recordRadio(track('seed'), [track('a')], T0);
  assert.ok(cache.getRadio('seed', { now: T0 + 24 * HOUR }));
  assert.equal(cache.getRadio('seed', { now: T0 + 24 * HOUR + 1 }), null);
  assert.ok(cache.getRadio('seed', { now: T0 + 48 * HOUR, allowStale: true }));
  assert.equal(cache.getRadio('nobody', { now: T0 }), null);
});

test('an empty radio list is not stored', () => {
  const { cache } = makeCache();
  cache.recordRadio(track('seed'), [], T0);
  assert.equal(cache.getRadio('seed', { now: T0, allowStale: true }), null);
});

test('only the strongest co-appearances are kept, newer wins on a tie', () => {
  const { cache } = makeCache();
  const seed = track('seed');
  const first = Array.from({ length: CO_MAX }, (_, i) => track(`old${i}`));
  cache.recordRadio(seed, first, T0);
  // old0 appears again, so it is stronger than the others
  cache.recordRadio(seed, [track('old0')], T0 + HOUR);
  // five newer partners push out five of the weakest (equal) ones
  const fresh = Array.from({ length: 5 }, (_, i) => track(`new${i}`));
  cache.recordRadio(seed, fresh, T0 + 2 * HOUR);

  const co = cache.get('seed')?.co ?? {};
  assert.equal(Object.keys(co).length, CO_MAX);
  assert.equal(co.old0, 2, 'the stronger partner stays');
  for (const f of fresh) assert.equal(co[f.videoId], 1, `${f.videoId} stays (newer)`);
  assert.equal(co.old1, undefined, 'the oldest weak partner is dropped');
});

test('the oldest tracks go first when the cache is over its limit', () => {
  const config: RecoConfig = { ...DEFAULT_RECO_CONFIG, limits: { ...DEFAULT_RECO_CONFIG.limits, trackCache: 20 } };
  const { cache } = makeCache(new FakeStorage(), config);
  for (let i = 0; i < 30; i++) cache.remember([track(`t${i}`)], { now: T0 + i });
  assert.ok(cache.size <= 20, String(cache.size));
  assert.ok(cache.get('t29'), 'newest stays');
  assert.equal(cache.get('t0'), undefined, 'oldest is gone');
});

test('remember counts a label once per track per call', () => {
  const { cache } = makeCache();
  cache.remember([track('a'), track('a'), track('b')], { tag: 'vibe:focus', now: T0 });
  cache.remember([track('a')], { tag: 'vibe:focus', now: T0 + 1 });
  cache.remember([track('a')], { now: T0 + 2 });
  assert.deepEqual(cache.get('a')?.tags, { 'vibe:focus': 2 });
  assert.deepEqual(cache.get('b')?.tags, { 'vibe:focus': 1 });
});

test('broken tracks are ignored', () => {
  const { cache } = makeCache();
  cache.remember([{ nope: 1 } as unknown as Track, null as unknown as Track, track('ok')], { now: T0 });
  assert.equal(cache.size, 1);
  cache.recordRadio({ bad: true } as unknown as Track, [track('x')], T0);
  assert.equal(cache.size, 1);
});

test('the cache survives a restart and rebuilds derived fields', () => {
  const store = new FakeStorage();
  const a = makeCache(store).cache;
  a.recordRadio(track('seed', 'Yellow (Live)', 'Coldplay'), [track('x', 'Fix You', 'Coldplay')], T0);
  a.remember([track('x')], { tag: 'mood:calm', now: T0 + 1 });
  a.flush();
  assert.ok(store.data.has(TRACK_CACHE_KEY));

  const b = makeCache(store).cache;
  assert.equal(b.size, 2);
  assert.equal(b.get('seed')?.core, 'yellow');
  assert.deepEqual(b.get('seed')?.artistKeys, ['name:coldplay']);
  assert.deepEqual(b.get('seed')?.co, { x: 1 });
  assert.deepEqual(b.get('x')?.tags, { 'mood:calm': 1 });
  assert.deepEqual(
    b.getRadio('seed', { now: T0 })?.map((t) => t.videoId),
    ['x']
  );
});

test('saved data is compact: no derived fields, no empty maps', () => {
  const { cache, store } = makeCache();
  cache.remember([track('a')], { now: T0 });
  const saved = JSON.parse(store.data.get(TRACK_CACHE_KEY) as string);
  assert.deepEqual(Object.keys(saved.metas.a).sort(), ['seenAt', 'track']);
});

test('broken or foreign saved data starts an empty cache', () => {
  const bad = ['not json', '{"version":2}', '{"version":1}', '{"version":1,"metas":5}', 'null', '[]'];
  for (const raw of bad) {
    const store = new FakeStorage();
    store.data.set(TRACK_CACHE_KEY, raw);
    assert.equal(makeCache(store).cache.size, 0, raw);
  }
});

test('bad entries inside saved data are skipped, good ones kept', () => {
  const store = new FakeStorage();
  store.data.set(
    TRACK_CACHE_KEY,
    JSON.stringify({
      version: 1,
      metas: {
        good: { track: track('good'), seenAt: T0 },
        mismatch: { track: track('other'), seenAt: T0 },
        junk: { track: { videoId: 5 }, seenAt: T0 },
        empty: null,
      },
      radio: { good: { seed: 'good', ids: ['good'], fetchedAt: T0 }, bad: { seed: 'x', ids: 'no', fetchedAt: 'no' } },
    })
  );
  const cache = makeCache(store).cache;
  assert.equal(cache.size, 1);
  assert.ok(cache.get('good'));
});

test('a full disk drops the older half and still saves', () => {
  const store = new FakeStorage();
  const { cache } = makeCache(store);
  for (let i = 0; i < 40; i++) cache.remember([track(`t${i}`)], { now: T0 + i });
  const full = (store.data.get(TRACK_CACHE_KEY) as string).length;

  store.maxChars = Math.floor(full * 0.7);
  cache.remember([track('late')], { now: T0 + 100 });
  const saved = JSON.parse(store.data.get(TRACK_CACHE_KEY) as string);
  assert.ok(saved.metas.late, 'the newest track is saved');
  assert.equal(saved.metas.t0, undefined, 'older tracks were dropped to fit');
  assert.ok(Object.keys(saved.metas).length < 40);
});

test('a disk that rejects everything never throws', () => {
  const store = new FakeStorage();
  store.maxChars = 0;
  const { cache } = makeCache(store);
  assert.doesNotThrow(() => cache.remember([track('a')], { now: T0 }));
  assert.ok(cache.size >= 0);
});

test('clear forgets memory and storage', () => {
  const { cache, store } = makeCache();
  cache.recordRadio(track('seed'), [track('a')], T0);
  assert.ok(store.data.has(TRACK_CACHE_KEY));
  cache.clear();
  assert.equal(cache.size, 0);
  assert.equal(store.data.has(TRACK_CACHE_KEY), false);
  assert.equal(cache.getRadio('seed', { now: T0, allowStale: true }), null);
});

test('saving is batched when a delay is set, and flush saves at once', async () => {
  const store = new FakeStorage();
  const cache = new TrackCache({ storage: () => store as unknown as Storage, saveDelayMs: 30 });
  cache.remember([track('a')], { now: T0 });
  cache.remember([track('b')], { now: T0 + 1 });
  assert.equal(store.writes, 0, 'nothing written yet');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(store.writes, 1, 'one batched write');

  cache.remember([track('c')], { now: T0 + 2 });
  cache.flush();
  assert.equal(store.writes, 2);
  cache.flush();
  assert.equal(store.writes, 2, 'nothing changed, nothing written');
});

test('without storage the cache works in memory', () => {
  const cache = new TrackCache({ saveDelayMs: 0 });
  cache.recordRadio(track('seed'), [track('a')], T0);
  assert.equal(cache.size, 2);
});

test('topTag gives the label seen most often, the first one on a tie, and nothing without labels', () => {
  const { cache } = makeCache();
  cache.remember([track('a'), track('b')], { tag: 'vibe:pop', now: T0 });
  cache.remember([track('a')], { tag: 'mood:relax', now: T0 + 1 });
  cache.remember([track('a')], { tag: 'mood:relax', now: T0 + 2 });
  cache.remember([track('b')], { tag: 'mood:focus', now: T0 + 3 });
  cache.remember([track('c')], { now: T0 + 4 });

  assert.equal(topTag(cache.get('a')), 'mood:relax');
  assert.equal(topTag(cache.get('b')), 'vibe:pop');
  assert.equal(topTag(cache.get('c')), undefined);
  assert.equal(topTag(undefined), undefined);
});

test('all() lists every cached track with what is known about it', () => {
  const { cache, store } = makeCache();
  assert.deepEqual(cache.all(), []);
  cache.remember([track('a'), track('b')], { tag: 'vibe:pop', now: T0 });
  cache.recordRadio(track('seed'), [track('c')], T0 + 1);

  const ids = cache.all().map((m) => m.track.videoId).sort();
  assert.deepEqual(ids, ['a', 'b', 'c', 'seed']);
  assert.deepEqual(cache.all().find((m) => m.track.videoId === 'a')?.tags, { 'vibe:pop': 1 });

  // and after loading from storage again
  cache.flush();
  const again = new TrackCache({ storage: () => store as unknown as Storage, saveDelayMs: 0 });
  assert.deepEqual(again.all().map((m) => m.track.videoId).sort(), ids);
});
