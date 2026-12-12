import test from 'node:test';
import assert from 'node:assert/strict';
import type { Track } from '../metrolist/types';
import {
  appendEvents,
  artistKeysOf,
  endSession,
  sanitizeLog,
  searchEvent,
  simpleEvent,
  startSession,
  updateProgress,
} from './activity';
import type { ActivityEvent } from './types';

const T0 = 1_700_000_000_000;

function track(id: string, duration: number | null = 200, artistId: string | null = 'UC1'): Track {
  return {
    videoId: id,
    title: `Song ${id}`,
    artist: 'Artist One',
    artists: [{ artistId, name: 'Artist One' }],
    duration,
    thumbnail: '',
    type: 'SONG',
  };
}

test('artistKeysOf uses the artist id, falls back to the lower-cased name', () => {
  assert.deepEqual(artistKeysOf(track('a')), ['UC1']);
  assert.deepEqual(artistKeysOf(track('a', 200, null)), ['name:artist one']);
  assert.deepEqual(artistKeysOf({ artists: [], artist: 'Solo ' }), ['name:solo']);
});

test('a new track records play with its source', () => {
  const { session, events } = startSession(track('a'), 'user', [], T0);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'play');
  assert.equal(events[0].src, 'user');
  assert.equal(session.durationSec, 200);
});

test('the same track again within 10 minutes also records repeat', () => {
  const log: ActivityEvent[] = [{ t: T0, type: 'play', v: 'a' }];
  const soon = startSession(track('a'), 'queue', log, T0 + 5 * 60_000).events.map((e) => e.type);
  assert.deepEqual(soon, ['play', 'repeat']);
  const later = startSession(track('a'), 'queue', log, T0 + 11 * 60_000).events.map((e) => e.type);
  assert.deepEqual(later, ['play']);
});

test('complete is emitted once when 80% is reached', () => {
  let s = startSession(track('a', 100), 'queue', [], T0).session;
  let r = updateProgress(s, 50, 100, T0 + 50_000);
  assert.equal(r.events.length, 0);
  s = r.session;
  r = updateProgress(s, 81, 100, T0 + 81_000);
  assert.equal(r.events[0].type, 'complete');
  s = r.session;
  r = updateProgress(s, 95, 100, T0 + 95_000);
  assert.equal(r.events.length, 0, 'no second complete');
  assert.deepEqual(endSession(s, 'ended', T0 + 100_000), [], 'already counted');
});

test('moving on early by the user is a skip', () => {
  let s = startSession(track('a', 200), 'radio', [], T0).session;
  s = updateProgress(s, 12, 200, T0 + 12_000).session;
  const out = endSession(s, 'user', T0 + 12_000);
  assert.equal(out[0].type, 'skip');
  assert.equal(out[0].ms, 12_000);
  assert.equal(out[0].src, 'radio');
});

test('past 30 s and past half the song is neutral, not a skip', () => {
  let s = startSession(track('a', 200), 'queue', [], T0).session;
  s = updateProgress(s, 120, 200, T0 + 120_000).session;
  assert.deepEqual(endSession(s, 'user', T0 + 120_000), []);
});

test('past 30 s but under half of a long track is still a skip', () => {
  let s = startSession(track('a', 600), 'queue', [], T0).session;
  s = updateProgress(s, 60, 600, T0 + 60_000).session;
  assert.equal(endSession(s, 'user', T0 + 60_000)[0].type, 'skip');
});

test('unknown duration: only the 30 s rule decides a skip', () => {
  let s = startSession(track('a', null), 'queue', [], T0).session;
  s = updateProgress(s, 40, null, T0 + 40_000).session;
  assert.deepEqual(endSession(s, 'user', T0 + 40_000), []);
});

test('automatic error skips and unknown endings are never counted as skips', () => {
  const s = startSession(track('a'), 'queue', [], T0).session;
  assert.deepEqual(endSession(s, 'error', T0 + 2000), []);
  assert.deepEqual(endSession(s, 'none', T0 + 2000), []);
});

test('ending by itself counts as complete even without progress ticks', () => {
  const s = startSession(track('a'), 'queue', [], T0).session;
  assert.equal(endSession(s, 'ended', T0 + 200_000)[0].type, 'complete');
});

test('like, unlike, playlist and search events', () => {
  assert.equal(simpleEvent('like', track('a'), T0).type, 'like');
  assert.deepEqual(simpleEvent('playlist_add', track('a'), T0).a, ['UC1']);
  assert.equal(searchEvent('  lofi  ', T0)?.q, 'lofi');
  assert.equal(searchEvent('   ', T0), null);
});

test('the log keeps only the newest events', () => {
  const log: ActivityEvent[] = Array.from({ length: 5 }, (_, i) => ({ t: i, type: 'play', v: `v${i}` }));
  const out = appendEvents(log, [{ t: 9, type: 'play', v: 'new' }], 5);
  assert.equal(out.length, 5);
  assert.equal(out[0].v, 'v1');
  assert.equal(out[4].v, 'new');
});

test('sanitizeLog drops broken entries and sorts by time', () => {
  const out = sanitizeLog([
    { t: 5, type: 'play', v: 'b' },
    { t: 1, type: 'play', v: 'a' },
    { t: 2, type: 'nonsense', v: 'x' },
    { type: 'play', v: 'no-time' },
    { t: 3, type: 'skip' },
    { t: 4, type: 'search', q: 'ok' },
    null,
  ]);
  assert.deepEqual(
    out.map((e) => e.t),
    [1, 4, 5]
  );
  assert.deepEqual(sanitizeLog('not an array'), []);
});

test('a label given at the start goes on the play, complete and skip events, and is left off when there is none', () => {
  const plain = startSession(track('a'), 'user', [], T0);
  assert.ok(!('ctx' in plain.events[0]));
  assert.ok(!('ctx' in plain.session));

  const labelled = startSession(track('a'), 'user', [], T0, undefined, 'vibe:pop');
  assert.equal(labelled.events[0].ctx, 'vibe:pop');
  assert.equal(labelled.session.ctx, 'vibe:pop');

  const done = endSession(labelled.session, 'ended', T0 + 200000);
  assert.equal(done[0].type, 'complete');
  assert.equal(done[0].ctx, 'vibe:pop');

  const early = endSession(labelled.session, 'user', T0 + 3000);
  assert.equal(early[0].type, 'skip');
  assert.equal(early[0].ctx, 'vibe:pop');

  const again = startSession(track('a'), 'user', [labelled.events[0]], T0 + 60000, undefined, 'vibe:pop');
  assert.deepEqual(again.events.map((e) => [e.type, e.ctx]), [['play', 'vibe:pop'], ['repeat', 'vibe:pop']]);
});
