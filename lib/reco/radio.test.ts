import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchRadio } from './radio';
import { TrackCache } from './trackCache';
import type { Track } from '@/lib/metrolist/types';

const HOUR = 60 * 60 * 1000;
const T0 = 1_700_000_000_000;

function track(id: string): Track {
  return {
    videoId: id,
    title: `Song ${id}`,
    artist: `Artist ${id}`,
    artists: [{ artistId: null, name: `Artist ${id}` }],
    duration: 200,
    thumbnail: '',
    type: 'SONG',
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Fake fetch that plays back a list of answers and counts calls. */
function fakeFetch(answers: Array<Response | Error>) {
  const calls: string[] = [];
  const impl = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    const next = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (next instanceof Error) throw next;
    return next.clone();
  }) as typeof fetch;
  return { impl, calls };
}

const setup = () => ({ cache: new TrackCache({ saveDelayMs: 0 }), seed: track('seed') });

test('a fresh request returns the radio and stores it', async () => {
  const { cache, seed } = setup();
  const f = fakeFetch([json(200, { tracks: [track('a'), track('b')] })]);
  const r = await fetchRadio(seed, 'ID', { fetchImpl: f.impl, cache, now: () => T0, retryDelayMs: 0 });
  assert.equal(r.from, 'network');
  assert.deepEqual(r.tracks.map((t) => t.videoId), ['a', 'b']);
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0], /videoId=seed&gl=ID/);
  assert.deepEqual(cache.get('seed')?.co, { a: 1, b: 1 });
});

test('the same radio within 24 hours comes from the cache with no request', async () => {
  const { cache, seed } = setup();
  const f = fakeFetch([json(200, { tracks: [track('a')] })]);
  const opts = { fetchImpl: f.impl, cache, retryDelayMs: 0 };
  await fetchRadio(seed, 'ID', { ...opts, now: () => T0 });
  const again = await fetchRadio(seed, 'ID', { ...opts, now: () => T0 + 23 * HOUR });
  assert.equal(again.from, 'cache');
  assert.equal(f.calls.length, 1);

  const later = await fetchRadio(seed, 'ID', { ...opts, now: () => T0 + 25 * HOUR });
  assert.equal(later.from, 'network');
  assert.equal(f.calls.length, 2);
});

test('a failed request is retried once', async () => {
  const { cache, seed } = setup();
  const f = fakeFetch([json(502, { tracks: [], error: 'upstream' }), json(200, { tracks: [track('a')] })]);
  const r = await fetchRadio(seed, 'ID', { fetchImpl: f.impl, cache, now: () => T0, retryDelayMs: 0 });
  assert.equal(r.from, 'network');
  assert.equal(f.calls.length, 2);
});

test('a network error and a malformed answer count as failures', async () => {
  for (const bad of [new Error('offline'), json(200, { tracks: 'no' }), json(200, {}), new Response('<html>', { status: 200 })]) {
    const { cache, seed } = setup();
    const f = fakeFetch([bad, bad]);
    const r = await fetchRadio(seed, 'ID', { fetchImpl: f.impl, cache, now: () => T0, retryDelayMs: 0 });
    assert.deepEqual(r, { tracks: [], from: 'none' });
    assert.equal(f.calls.length, 2, 'one retry, not more');
  }
});

test('when both requests fail, an older cached list is used, marked stale', async () => {
  const { cache, seed } = setup();
  cache.recordRadio(seed, [track('a'), track('b')], T0);
  const f = fakeFetch([json(502, { tracks: [] })]);
  const r = await fetchRadio(seed, 'ID', { fetchImpl: f.impl, cache, now: () => T0 + 48 * HOUR, retryDelayMs: 0 });
  assert.equal(r.from, 'stale');
  assert.deepEqual(r.tracks.map((t) => t.videoId), ['a', 'b']);
});

test('when nothing real is available the list is empty, never sample tracks', async () => {
  const { cache, seed } = setup();
  const f = fakeFetch([json(502, { tracks: [] })]);
  const r = await fetchRadio(seed, 'ID', { fetchImpl: f.impl, cache, now: () => T0, retryDelayMs: 0 });
  assert.equal(r.from, 'none');
  assert.equal(r.tracks.length, 0);
  assert.equal(cache.size, 0, 'nothing was invented into the cache');
});

test('an answer with no tracks is not retried and not stored', async () => {
  const { cache, seed } = setup();
  const f = fakeFetch([json(200, { tracks: [] })]);
  const r = await fetchRadio(seed, 'ID', { fetchImpl: f.impl, cache, now: () => T0, retryDelayMs: 0 });
  assert.equal(r.from, 'none');
  assert.equal(f.calls.length, 1);
  assert.equal(cache.getRadio('seed', { now: T0, allowStale: true }), null);
});

test('tracks without an id are dropped from the answer', async () => {
  const { cache, seed } = setup();
  const f = fakeFetch([json(200, { tracks: [track('a'), { title: 'no id' }, null, 7] })]);
  const r = await fetchRadio(seed, 'ID', { fetchImpl: f.impl, cache, now: () => T0, retryDelayMs: 0 });
  assert.deepEqual(r.tracks.map((t) => t.videoId), ['a']);
});

test('two callers asking together share one request', async () => {
  const { cache, seed } = setup();
  const f = fakeFetch([json(200, { tracks: [track('a')] })]);
  const opts = { fetchImpl: f.impl, cache, now: () => T0, retryDelayMs: 0 };
  const [x, y] = await Promise.all([fetchRadio(seed, 'ID', opts), fetchRadio(seed, 'ID', opts)]);
  assert.equal(f.calls.length, 1);
  assert.equal(x, y, 'the same result object');
  // and a later call starts fresh work again (served by the cache here)
  const z = await fetchRadio(seed, 'ID', opts);
  assert.equal(z.from, 'cache');
});

test('the region goes into the request and is encoded', async () => {
  const { cache, seed } = setup();
  const f = fakeFetch([json(200, { tracks: [track('a')] })]);
  await fetchRadio({ ...seed, videoId: 'a b&c' }, 'GB', { fetchImpl: f.impl, cache, now: () => T0, retryDelayMs: 0 });
  assert.match(f.calls[0], /videoId=a%20b%26c&gl=GB/);
});
