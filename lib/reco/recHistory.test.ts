import test from 'node:test';
import assert from 'node:assert/strict';
import { addRecommended, applyOutcomes, sanitizeRecHistory, withOutcome } from './recHistory';
import type { ActivityEvent, RecommendationRecord } from './types';

const pick = (id: string, origin: RecommendationRecord['origin'] = 'radio') => ({ track: { videoId: id }, origin });
const rec = (v: string, t: number, outcome?: RecommendationRecord['outcome']): RecommendationRecord =>
  outcome ? { t, v, origin: 'radio', outcome } : { t, v, origin: 'radio' };
const ev = (type: ActivityEvent['type'], v: string, src: ActivityEvent['src'] = 'recommendation'): ActivityEvent => ({
  t: 1,
  type,
  v,
  src,
});

test('every pick becomes one record with its origin and the time it was added', () => {
  const out = addRecommended([], [pick('a'), pick('b', 'profile')], 1000);
  assert.deepEqual(out, [
    { t: 1000, v: 'a', origin: 'radio' },
    { t: 1000, v: 'b', origin: 'profile' },
  ]);
});

test('the newest records are kept when the list is full', () => {
  const list = Array.from({ length: 5 }, (_, i) => rec(`old${i}`, i));
  const out = addRecommended(list, [pick('n1'), pick('n2')], 100, 6);
  assert.deepEqual(
    out.map((r) => r.v),
    ['old1', 'old2', 'old3', 'old4', 'n1', 'n2']
  );
  assert.equal(addRecommended(list, [], 100, 3).length, 3);
});

test('the outcome moves from played to completed or skipped, never back', () => {
  let list: readonly RecommendationRecord[] = [rec('a', 1)];
  list = withOutcome(list, 'a', 'played');
  assert.equal(list[0].outcome, 'played');
  list = withOutcome(list, 'a', 'completed');
  assert.equal(list[0].outcome, 'completed');
  const same = withOutcome(list, 'a', 'played');
  assert.equal(same, list);
  assert.equal(withOutcome(list, 'a', 'skipped'), list);
  const skipped = withOutcome([rec('b', 1, 'played')], 'b', 'skipped');
  assert.equal(skipped[0].outcome, 'skipped');
});

test('only the newest record of a song changes, and unknown songs change nothing', () => {
  const list = [rec('a', 1, 'skipped'), rec('b', 2), rec('a', 3)];
  const out = withOutcome(list, 'a', 'played');
  assert.deepEqual(
    out.map((r) => r.outcome),
    ['skipped', undefined, 'played']
  );
  assert.equal(withOutcome(list, 'zzz', 'played'), list);
  assert.equal(list[2].outcome, undefined, 'the input is not changed');
});

test('a replay after the song ended does not rewrite its record', () => {
  const list = [rec('a', 1, 'completed')];
  assert.equal(withOutcome(list, 'a', 'played'), list);
});

test('only plays that came from the smart queue are counted', () => {
  const list = [rec('a', 1), rec('b', 2), rec('c', 3)];
  const out = applyOutcomes(list, [
    ev('play', 'a'),
    ev('complete', 'a'),
    ev('play', 'b', 'user'),
    ev('skip', 'b', 'radio'),
    ev('skip', 'c'),
    ev('like', 'c'),
    { t: 5, type: 'search', q: 'x', src: 'recommendation' },
  ]);
  assert.deepEqual(
    out.map((r) => r.outcome),
    ['completed', undefined, 'skipped']
  );
  assert.equal(applyOutcomes(list, []), list);
});

test('sanitizeRecHistory keeps well-formed records in time order and drops the rest', () => {
  const raw = [
    rec('late', 30),
    { t: 'x', v: 'bad', origin: 'radio' },
    { t: 5, v: '', origin: 'radio' },
    { t: 6, v: 'odd', origin: 'made_up' },
    { t: 7, v: 'odd2', origin: 'radio', outcome: 'loved' },
    null,
    rec('early', 10, 'played'),
  ];
  assert.deepEqual(
    sanitizeRecHistory(raw).map((r) => r.v),
    ['early', 'late']
  );
  assert.deepEqual(sanitizeRecHistory('nope'), []);
  assert.deepEqual(
    sanitizeRecHistory([rec('a', 1), rec('b', 2), rec('c', 3)], 2).map((r) => r.v),
    ['b', 'c']
  );
});
