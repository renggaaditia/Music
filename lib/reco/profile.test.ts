import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RECO_CONFIG } from './config';
import {
  artistAffinity,
  buildProfile,
  decayed,
  emptyProfile,
  foldEvents,
  isColdStart,
  pruneProfile,
  skipPenalty,
  topArtists,
  topTracks,
  trackAffinity,
} from './profile';
import type { ActivityEvent } from './types';

const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_700_000_000_000;

const ev = (t: number, type: ActivityEvent['type'], v: string, a: string[] = ['A']): ActivityEvent => ({
  t,
  type,
  v,
  a,
});

test('a score halves after one half-life', () => {
  const s = { v: 4, t: T0 };
  assert.equal(decayed(s, T0, 30 * DAY), 4);
  assert.ok(Math.abs(decayed(s, T0 + 30 * DAY, 30 * DAY) - 2) < 1e-9);
  assert.equal(decayed(undefined, T0, 30 * DAY), 0);
});

test('complete, repeat, like and playlist raise track and artist taste', () => {
  const p = buildProfile([
    ev(T0, 'complete', 'x'),
    ev(T0 + 1, 'repeat', 'x'),
    ev(T0 + 2, 'like', 'x'),
    ev(T0 + 3, 'playlist_add', 'x'),
  ]);
  const now = T0 + 3;
  assert.ok(Math.abs(trackAffinity(p, 'x', now) - (1 + 1.5 + 3 + 2)) < 1e-6);
  assert.ok(Math.abs(artistAffinity(p, ['A'], now) - (0.5 + 0.5 + 1 + 0.7)) < 1e-6);
});

test('unlike cancels a like', () => {
  const p = buildProfile([ev(T0, 'like', 'x'), ev(T0 + 1, 'unlike', 'x')]);
  assert.ok(Math.abs(trackAffinity(p, 'x', T0 + 1)) < 1e-6);
});

test('a skip is a fading penalty, never a permanent ban', () => {
  const p = buildProfile([ev(T0, 'complete', 'x'), ev(T0 + 1, 'skip', 'x')]);
  assert.ok(trackAffinity(p, 'x', T0 + 1) > 0, 'one skip does not erase a finished listen');
  assert.ok(Math.abs(skipPenalty(p, 'x', T0 + 1) - 0.6) < 1e-6);
  assert.ok(skipPenalty(p, 'x', T0 + 3 * DAY) < 0.31, 'halved after 3 days');
  assert.ok(skipPenalty(p, 'x', T0 + 30 * DAY) < 0.001, 'gone after a month');
});

test('a skipped artist recovers too', () => {
  const p = buildProfile([ev(T0, 'skip', 'x', ['B'])]);
  assert.ok(artistAffinity(p, ['B'], T0) < 0);
  assert.ok(Math.abs(artistAffinity(p, ['B'], T0 + 60 * DAY)) < 0.001);
});

test('collaborations use the best artist', () => {
  const p = buildProfile([ev(T0, 'like', 'x', ['A'])]);
  assert.ok(artistAffinity(p, ['Z', 'A'], T0) > 0.9);
  assert.equal(artistAffinity(p, [], T0), 0);
});

test('folding the same log twice changes nothing', () => {
  const log = [ev(T0, 'play', 'x'), ev(T0, 'repeat', 'x'), ev(T0 + 5, 'complete', 'x')];
  const p = buildProfile(log);
  const again = foldEvents(JSON.parse(JSON.stringify(p)), log);
  assert.deepEqual(again, p);
  assert.equal(p.events, 3);
});

test('incremental folding equals a full rebuild, including same-millisecond events', () => {
  const log = [
    ev(T0, 'play', 'x'),
    ev(T0 + 10, 'complete', 'x'),
    ev(T0 + 10, 'play', 'y'),
    ev(T0 + 10, 'repeat', 'y'),
    ev(T0 + 20, 'skip', 'y'),
  ];
  const full = buildProfile(log);
  // getProfile resumes at the first event not older than lastT (index 1 here)
  const inc = foldEvents(buildProfile(log.slice(0, 3)), log.slice(1));
  assert.deepEqual(inc, full);
});

test('cold start until 20 events', () => {
  const few = buildProfile(Array.from({ length: 19 }, (_, i) => ev(T0 + i, 'play', `v${i}`)));
  assert.equal(isColdStart(few), true);
  const enough = foldEvents(few, [ev(T0 + 100, 'play', 'z')]);
  assert.equal(isColdStart(enough), false);
});

test('recent plays keep the newest 50, newest first', () => {
  const p = buildProfile(Array.from({ length: 60 }, (_, i) => ev(T0 + i, 'play', `v${i}`)));
  assert.equal(p.recent.length, DEFAULT_RECO_CONFIG.antiRepeat.recentTrackCount);
  assert.equal(p.recent[0].v, 'v59');
});

test('context labels gain taste from positive signals only', () => {
  const p = buildProfile([
    { ...ev(T0, 'complete', 'x'), ctx: 'chill' },
    { ...ev(T0 + 1, 'skip', 'y'), ctx: 'party' },
  ]);
  assert.ok(p.tags.chill.v > 0);
  assert.equal(p.tags.party, undefined);
});

test('search events count but do not touch taste', () => {
  const p = buildProfile([{ t: T0, type: 'search', q: 'lofi' }]);
  assert.equal(p.events, 1);
  assert.deepEqual(p.tracks, {});
});

test('top lists and pruning of faded scores', () => {
  const p = buildProfile([ev(T0, 'like', 'x', ['A']), ev(T0 + 1, 'complete', 'y', ['B'])]);
  assert.deepEqual(topTracks(p, T0 + 1).map((t) => t.videoId), ['x', 'y']);
  assert.deepEqual(topArtists(p, T0 + 1).map((a) => a.artist), ['A', 'B']);
  const pruned = pruneProfile(p, T0 + 3650 * DAY);
  assert.deepEqual(pruned.tracks, {});
  assert.deepEqual(emptyProfile().recent, []);
});
