import test from 'node:test';
import assert from 'node:assert/strict';
import { pruneRecommended, recommendationRunStarts, releaseRecommended } from './queueLabels';
import type { Track } from '@/lib/metrolist/types';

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

const queueOf = (...ids: string[]) => ids.map(track);

test('one title above a run of recommended songs', () => {
  const queue = queueOf('a', 'b', 'c', 'd', 'e');
  assert.deepEqual([...recommendationRunStarts(queue, new Set(['c', 'd', 'e']))], [2]);
});

test('a song of the user between recommended songs starts a second run', () => {
  const queue = queueOf('a', 'b', 'c', 'd', 'e', 'f');
  assert.deepEqual([...recommendationRunStarts(queue, new Set(['b', 'c', 'e', 'f']))], [1, 4]);
});

test('a run at the very top of the queue gets its title too', () => {
  const queue = queueOf('a', 'b', 'c');
  assert.deepEqual([...recommendationRunStarts(queue, new Set(['a', 'b']))], [0]);
});

test('no recommended songs, no titles', () => {
  assert.equal(recommendationRunStarts(queueOf('a', 'b'), new Set()).size, 0);
  assert.equal(recommendationRunStarts([], new Set(['a'])).size, 0);
});

test('ids that are not in the queue never make a title', () => {
  assert.equal(recommendationRunStarts(queueOf('a', 'b'), new Set(['x', 'y'])).size, 0);
});

test('pruneRecommended drops ids that left the queue and keeps the set when nothing left', () => {
  const recommended = new Set(['a', 'b', 'c']);
  const same = pruneRecommended(recommended, queueOf('a', 'b', 'c', 'd'));
  assert.equal(same, recommended);
  const pruned = pruneRecommended(recommended, queueOf('b', 'x'));
  assert.deepEqual([...pruned], ['b']);
  assert.equal(pruneRecommended(recommended, []).size, 0);
});

test('pruneRecommended leaves an empty set alone', () => {
  const empty: ReadonlySet<string> = new Set();
  assert.equal(pruneRecommended(empty, queueOf('a')), empty);
});

test('releaseRecommended removes one id without touching the input', () => {
  const recommended: ReadonlySet<string> = new Set(['a', 'b']);
  const next = releaseRecommended(recommended, 'a');
  assert.deepEqual([...next], ['b']);
  assert.deepEqual([...recommended], ['a', 'b']);
  assert.equal(releaseRecommended(recommended, 'z'), recommended);
});
