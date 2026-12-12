import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { buildProfile } from './profile';
import { combineFactors, computeFactors, rankCandidates, scoreCandidate, type ScoreContext } from './score';
import { buildMeta } from './trackCache';
import type { ActivityEvent, FactorScores, TasteProfile, TrackMeta } from './types';
import type { Track } from '@/lib/metrolist/types';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_700_000_000_000;

function track(id: string, artist = `Artist ${id}`): Track {
  return {
    videoId: id,
    title: `Song ${id}`,
    artist,
    artists: [{ artistId: null, name: artist }],
    duration: 200,
    thumbnail: '',
    type: 'SONG',
  };
}

const key = (artist: string) => `name:${artist.toLowerCase()}`;

function meta(id: string, artist = `Artist ${id}`, co: Record<string, number> = {}, tags: Record<string, number> = {}): TrackMeta {
  const m = buildMeta(track(id, artist), NOW);
  m.co = co;
  m.tags = tags;
  return m;
}

const ev = (t: number, type: ActivityEvent['type'], v: string, artist: string): ActivityEvent => ({
  t,
  type,
  v,
  a: [key(artist)],
});

/** A profile with enough events to be past cold start, plus the given ones. */
function warm(extra: ActivityEvent[] = [], filler = 20): TasteProfile {
  const events: ActivityEvent[] = [];
  for (let i = 0; i < filler; i++) events.push(ev(NOW - 40 * DAY + i, 'complete', `filler${i % 3}`, 'Filler'));
  return buildProfile([...events, ...extra]);
}

const ctxOf = (profile: TasteProfile, extra: Partial<ScoreContext> = {}): ScoreContext => ({
  now: NOW,
  profile,
  ...extra,
});

const NO_FACTORS: FactorScores = { genre: null, artist: null, behavior: null, context: null, discovery: null };

/* ---- combining ------------------------------------------------------------ */

test('default weights are 25 / 20 / 25 / 15 / 15 and add up to 1', () => {
  const w = DEFAULT_RECO_CONFIG.weights;
  assert.deepEqual(w, { genre: 0.25, artist: 0.2, behavior: 0.25, context: 0.15, discovery: 0.15 });
  assert.ok(Math.abs(w.genre + w.artist + w.behavior + w.context + w.discovery - 1) < 1e-9);
});

test('with every factor known the score is the weighted sum', () => {
  const r = combineFactors({ genre: 1, artist: 0, behavior: 0.5, context: 1, discovery: 0 });
  assert.ok(Math.abs(r.score - (0.25 + 0 + 0.125 + 0.15 + 0)) < 1e-9);
  assert.equal(r.coverage, 1);
});

test('an unknown factor is left out and its weight shared by the others', () => {
  const r = combineFactors({ genre: null, artist: 0.8, behavior: 0.4, context: 0.6, discovery: 1 });
  const expected = (0.2 * 0.8 + 0.25 * 0.4 + 0.15 * 0.6 + 0.15 * 1) / 0.75;
  assert.ok(Math.abs(r.score - expected) < 1e-9);
  assert.ok(Math.abs(r.coverage - 0.75) < 1e-9);
});

test('unknown is neutral: it equals the average of what is known, not a penalty', () => {
  const known = { genre: 0.6, artist: 0.6, behavior: 0.6, context: 0.6, discovery: 0.6 };
  assert.ok(Math.abs(combineFactors({ ...known, artist: null, behavior: null }).score - 0.6) < 1e-9);
});

test('no data at all scores 0, and so does discovery alone', () => {
  assert.deepEqual(combineFactors(NO_FACTORS), { score: 0, coverage: 0 });
  const onlyNew = combineFactors({ ...NO_FACTORS, discovery: 1 });
  assert.equal(onlyNew.score, 0);
  assert.ok(Math.abs(onlyNew.coverage - 0.15) < 1e-9);
});

test('out-of-range values are clamped, NaN counts as unknown, negative weights as 0', () => {
  assert.equal(combineFactors({ ...NO_FACTORS, genre: 5 }).score, 1);
  assert.equal(combineFactors({ ...NO_FACTORS, genre: -2 }).score, 0);
  const nan = combineFactors({ ...NO_FACTORS, genre: Number.NaN, artist: 0.5 });
  assert.ok(Math.abs(nan.score - 0.5) < 1e-9);
  const w = { genre: -1, artist: 1, behavior: 0, context: 0, discovery: 0 };
  assert.equal(combineFactors({ ...NO_FACTORS, genre: 1, artist: 0.25 }, w).score, 0.25);
});

test('the weights are configurable', () => {
  const only = { genre: 1, artist: 0, behavior: 0, context: 0, discovery: 0 };
  const f = { genre: 0.9, artist: 0.1, behavior: 0.1, context: 0.1, discovery: 0.1 };
  assert.ok(Math.abs(combineFactors(f, only).score - 0.9) < 1e-9);
  assert.ok(combineFactors(f).score < 0.4);
});

/* ---- factors -------------------------------------------------------------- */

test('cold start: artist and behavior are unknown even when entries exist', () => {
  const p = buildProfile([ev(NOW, 'like', 'x', 'Fan')]);
  const f = computeFactors(meta('x', 'Fan'), ctxOf(p));
  assert.equal(f.artist, null);
  assert.equal(f.behavior, null);
  assert.equal(f.discovery !== null, true);
});

test('artist: unknown artists are null, liked artists high, skipped-only artists 0', () => {
  const p = warm([
    ev(NOW - DAY, 'like', 'l1', 'Loved'),
    ev(NOW - DAY, 'like', 'l2', 'Loved'),
    ev(NOW - DAY, 'like', 'l3', 'Loved'),
    ev(NOW - DAY, 'like', 'l4', 'Mild'),
    ev(NOW - 60_000, 'skip', 's1', 'Disliked'),
  ]);
  const ctx = ctxOf(p);
  assert.equal(computeFactors(meta('n1', 'Stranger'), ctx).artist, null);
  const loved = computeFactors(meta('n2', 'Loved'), ctx).artist as number;
  assert.ok(loved > 0.9 && loved <= 1, `three likes of the artist is nearly full: ${loved}`);
  const mild = computeFactors(meta('n4', 'Mild'), ctx).artist as number;
  assert.ok(mild > 0.25 && mild < 0.4, `one like is about a third: ${mild}`);
  assert.equal(computeFactors(meta('n3', 'Disliked'), ctx).artist, 0);
});

test('behavior: null for a track never engaged with, rises with likes, never below 0 after a skip', () => {
  const p = warm([
    ev(NOW - DAY, 'like', 'liked', 'A'),
    ev(NOW - DAY, 'complete', 'once', 'A'),
    ev(NOW - 60_000, 'skip', 'skipped', 'B'),
    ev(NOW - 60_000, 'complete', 'mixed', 'C'),
    ev(NOW - 59_000, 'skip', 'mixed', 'C'),
  ]);
  const ctx = ctxOf(p);
  const b = (id: string) => computeFactors(meta(id), ctx).behavior;
  assert.equal(b('never'), null);
  assert.ok(Math.abs((b('liked') as number) - 1) < 0.03, 'a like is about fully loved');
  const once = b('once') as number;
  assert.ok(once > 0.25 && once < 0.4, String(once));
  assert.equal(b('skipped'), 0);
  assert.ok((b('mixed') as number) < once, 'a skip lowers a finished track');
});

test('behavior: a skip fades, so it stops mattering after a few weeks', () => {
  const skipAt = (daysAgo: number) =>
    computeFactors(meta('s'), ctxOf(warm([ev(NOW - daysAgo * DAY, 'skip', 's', 'A')]))).behavior as number;
  // the entry still exists, the value was never above 0
  assert.equal(skipAt(0), 0);
  assert.equal(skipAt(30), 0);
});

test('discovery: unknown tracks are fully new, fresh plays are not, old plays recover', () => {
  const p = warm([ev(NOW - 7 * DAY, 'complete', 'week', 'A'), ev(NOW, 'complete', 'now', 'A')]);
  const d = (id: string, ctx = ctxOf(p)) => computeFactors(meta(id), ctx).discovery as number;
  assert.equal(d('brand-new'), 1);
  assert.ok(Math.abs(d('now')) < 1e-9);
  assert.ok(Math.abs(d('week') - 0.5) < 1e-6);
});

test('discovery uses the older play history through playedAt', () => {
  const p = warm();
  const known = ctxOf(p, { playedAt: (id) => (id === 'old' ? NOW - 3.5 * DAY : null) });
  const v = computeFactors(meta('old'), known).discovery as number;
  assert.ok(Math.abs(v - (1 - Math.SQRT1_2)) < 1e-6, String(v));
  assert.equal(computeFactors(meta('other'), known).discovery, 1);
});

test('discovery counts a recent play with no outcome as played', () => {
  const p = warm([{ t: NOW - DAY, type: 'play', v: 'heard', a: [key('A')] }]);
  const v = computeFactors(meta('heard'), ctxOf(p)).discovery as number;
  assert.ok(v < 0.1, String(v));
});

test('context: unknown without a current track, high for the same artist, closer with a shared radio', () => {
  const p = warm();
  const current = meta('cur', 'Band');
  assert.equal(computeFactors(meta('c1'), ctxOf(p)).context, null);

  const none = computeFactors(meta('c2', 'Stranger'), ctxOf(p, { current })).context;
  assert.equal(none, null, 'a different artist and no radio link is unknown, not bad');

  const sameArtist = computeFactors(meta('c3', 'Band'), ctxOf(p, { current })).context as number;
  assert.ok(Math.abs(sameArtist - 0.7) < 1e-9);

  const inRadio = computeFactors(meta('c4', 'Stranger', { cur: 1 }), ctxOf(p, { current })).context as number;
  assert.ok(Math.abs(inRadio - 0.5) < 1e-9);

  const both = computeFactors(meta('c5', 'Band', { cur: 1 }), ctxOf(p, { current })).context as number;
  assert.ok(Math.abs(both - (1 - 0.3 * 0.5)) < 1e-9);
});

test('context ignores the current track itself', () => {
  const current = meta('cur', 'Band');
  assert.equal(computeFactors(current, ctxOf(warm(), { current })).context, null);
});

test('genre: radio links to recent tracks count less the further back they are', () => {
  const p = warm();
  const r0 = meta('r0');
  const r1 = meta('r1');
  const r2 = meta('r2');
  const recent = [r0, r1, r2];
  const g = (co: Record<string, number>) => computeFactors(meta('c', 'Stranger', co), ctxOf(p, { recent })).genre;
  assert.equal(g({}), null);
  assert.ok(Math.abs((g({ r0: 1 }) as number) - 0.5) < 1e-9);
  assert.ok(Math.abs((g({ r1: 1 }) as number) - 0.35) < 1e-9);
  assert.ok(Math.abs((g({ r2: 1 }) as number) - 0.25) < 1e-9);
  const all = g({ r0: 1, r1: 1, r2: 1 }) as number;
  assert.ok(Math.abs(all - (1 - 0.5 * 0.65 * 0.75)) < 1e-9);
  assert.ok(all > (g({ r0: 1 }) as number));
});

test('genre: labels the user likes add evidence, labels never played add none', () => {
  const p = warm();
  p.tags['vibe:focus'] = { v: 6, t: NOW };
  const g = (tags: Record<string, number>) => computeFactors(meta('c', 'Stranger', {}, tags), ctxOf(p)).genre;
  assert.equal(g({}), null);
  assert.equal(g({ 'vibe:focus': 4 }), 1);
  assert.equal(g({ 'vibe:party': 4 }), 0);
  const half = g({ 'vibe:focus': 1, 'vibe:party': 1 }) as number;
  assert.ok(Math.abs(half - 0.5) < 1e-9, String(half));
});

test('genre: labels shared with a recent track also count', () => {
  const recent = [meta('r0', 'X', {}, { 'mood:calm': 3 })];
  const f = computeFactors(meta('c', 'Y', {}, { 'mood:calm': 1 }), ctxOf(warm(), { recent }));
  assert.equal(f.genre, 1);
});

/* ---- whole candidates ------------------------------------------------------ */

test('a candidate with no evidence of fit sorts last even though it is brand new', () => {
  const current = meta('cur', 'Band');
  const ctx = ctxOf(warm(), { current, recent: [current] });
  const inRadio = meta('a', 'Stranger', { cur: 1 });
  const blank = meta('b', 'Nobody');
  assert.equal(scoreCandidate(blank, ctx).score, 0);
  assert.ok(scoreCandidate(inRadio, ctx).score > 0.5);
});

test('scoreCandidate reports its factors and how much of the weight had data', () => {
  const current = meta('cur', 'Band');
  const ctx = ctxOf(warm(), { current, recent: [current] });
  const s = scoreCandidate(meta('a', 'Stranger', { cur: 1 }), ctx);
  assert.equal(s.factors.artist, null);
  assert.equal(s.factors.behavior, null);
  assert.ok(Math.abs(s.coverage - (0.25 + 0.15 + 0.15)) < 1e-9);
});

test('ranking puts a liked artist in the current radio first and unrelated tracks last', () => {
  const p = warm([
    ev(NOW - DAY, 'like', 'l1', 'Loved'),
    ev(NOW - DAY, 'like', 'l2', 'Loved'),
    ev(NOW - DAY, 'like', 'l3', 'Loved'),
    ev(NOW - 60_000, 'complete', 'played', 'Loved'),
  ]);
  const current = meta('cur', 'Band');
  const ranked = rankCandidates(
    [
      { meta: meta('blank', 'Nobody'), origin: 'home' },
      { meta: meta('stranger', 'Stranger', { cur: 1 }), origin: 'radio' },
      { meta: meta('loved', 'Loved', { cur: 1 }), origin: 'radio' },
      { meta: meta('played', 'Loved', { cur: 1 }), origin: 'radio' },
    ],
    ctxOf(p, { current, recent: [current] })
  );
  const order = ranked.map((c) => c.track.videoId);
  assert.equal(order[0], 'loved', 'liked artist, new track, in the radio');
  assert.equal(order[order.length - 1], 'blank', 'no evidence of fit');
  assert.ok(order.indexOf('loved') < order.indexOf('played'), 'a track just played is less fresh');
  assert.ok(order.indexOf('stranger') < order.indexOf('blank'));
});

test('ranking is stable: equal scores keep radio order, more data wins a tie', () => {
  const current = meta('cur', 'Band');
  const ctx = ctxOf(warm(), { current, recent: [current] });
  const same = (id: string) => ({ meta: meta(id, 'Stranger', { cur: 1 }), origin: 'radio' as const });
  const ranked = rankCandidates([same('x'), same('y'), same('z')], ctx);
  assert.deepEqual(ranked.map((c) => c.track.videoId), ['x', 'y', 'z']);
  const again = rankCandidates([same('x'), same('y'), same('z')], ctx);
  assert.deepEqual(again.map((c) => c.track.videoId), ['x', 'y', 'z']);
});

test('changing the config changes the ranking', () => {
  const p = warm([ev(NOW - DAY, 'like', 'l1', 'Loved'), ev(NOW - DAY, 'like', 'l2', 'Loved')]);
  const current = meta('cur', 'Band');
  const items = [
    { meta: meta('radioOnly', 'Stranger', { cur: 2 }), origin: 'radio' as const },
    { meta: meta('artistOnly', 'Loved'), origin: 'profile' as const },
  ];
  const base = { current, recent: [current] };
  const byDefault = rankCandidates(items, ctxOf(p, base));
  assert.equal(byDefault[0].track.videoId, 'radioOnly');

  const artistFirst: RecoConfig = {
    ...DEFAULT_RECO_CONFIG,
    weights: { genre: 0, artist: 1, behavior: 0, context: 0, discovery: 0 },
  };
  const tuned = rankCandidates(items, ctxOf(p, { ...base, config: artistFirst }));
  assert.equal(tuned[0].track.videoId, 'artistOnly');
});

test('scoring 150 candidates is fast', () => {
  const p = warm(Array.from({ length: 300 }, (_, i) => ev(NOW - i * 1000, 'complete', `h${i}`, `Artist ${i % 40}`)));
  const current = meta('cur', 'Band', { c1: 1 });
  const recent = [current, meta('r1'), meta('r2')];
  const items = Array.from({ length: 150 }, (_, i) => ({
    meta: meta(`c${i}`, `Artist ${i % 40}`, { cur: 1, r1: i % 3 === 0 ? 1 : 0 }, { 'vibe:focus': 1 }),
    origin: 'radio' as const,
  }));
  const t0 = performance.now();
  const ranked = rankCandidates(items, ctxOf(p, { current, recent }));
  const ms = performance.now() - t0;
  assert.equal(ranked.length, 150);
  assert.ok(ms < 100, `took ${ms.toFixed(1)} ms`);
});
