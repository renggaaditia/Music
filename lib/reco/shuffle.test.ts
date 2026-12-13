import test from 'node:test';
import assert from 'node:assert/strict';
import { fisherYates, smartShuffle, standardShuffle, type Rng } from './shuffle';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { createQueueState, playShuffledInQueue, playTrackInQueue, toggleShuffleQueue } from '@/lib/metrolist/queue';
import type { Track } from '@/lib/metrolist/types';

/** Small seeded generator so every run gives the same numbers. */
function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let n = 0;
function track(title: string, artist = `Artist ${n + 1}`): Track {
  n += 1;
  return {
    videoId: `s${n}`,
    title,
    artist,
    artists: [{ artistId: null, name: artist }],
    duration: 200,
    thumbnail: '',
    type: 'SONG',
  };
}

/** `count` tracks, each by its own artist so spacing never interferes. */
function many(count: number, prefix = 'T'): Track[] {
  return Array.from({ length: count }, (_, i) => track(`${prefix}${i}`, `${prefix} Artist ${i}`));
}

const ids = (tracks: readonly Track[]) => tracks.map((t) => t.videoId);
const sorted = (tracks: readonly Track[]) => ids(tracks).sort();

/* ---- Fisher-Yates and the standard shuffle -------------------------------- */

/** The algorithm exactly as lib/metrolist/queue.ts had it before it moved. */
function previousFisherYates<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

test('fisherYates gives the same order as the queue always did for the same numbers', () => {
  const list = Array.from({ length: 30 }, (_, i) => i);
  for (const seed of [1, 2, 3, 99]) {
    assert.deepEqual(fisherYates(list, seeded(seed)), previousFisherYates(list, seeded(seed)));
  }
});

test('fisherYates keeps every entry once and leaves the input alone', () => {
  const list = Array.from({ length: 50 }, (_, i) => i);
  const copy = [...list];
  const out = fisherYates(list, seeded(7));
  assert.deepEqual(list, copy);
  assert.deepEqual([...out].sort((a, b) => a - b), list);
  assert.notDeepEqual(out, list);
});

test('standardShuffle puts the playing track first and keeps every other track once', () => {
  const list = many(20);
  const current = list[7];
  const out = standardShuffle(list, current, seeded(5));
  assert.equal(out[0], current);
  assert.equal(out.length, 20);
  assert.deepEqual(sorted(out), sorted(list));
});

test('standardShuffle works without a playing track, with one track, and with none', () => {
  const list = many(10);
  assert.deepEqual(sorted(standardShuffle(list, null, seeded(1))), sorted(list));
  assert.deepEqual(standardShuffle([list[0]], list[0]), [list[0]]);
  assert.deepEqual(standardShuffle([]), []);
});

test('standardShuffle gives another order for another seed, the same order for the same seed', () => {
  const list = many(20);
  assert.deepEqual(ids(standardShuffle(list, null, seeded(1))), ids(standardShuffle(list, null, seeded(1))));
  assert.notDeepEqual(ids(standardShuffle(list, null, seeded(1))), ids(standardShuffle(list, null, seeded(2))));
});

test('the queue shuffles through standardShuffle and gives the same result', () => {
  const list = many(12);
  let state = playTrackInQueue(createQueueState(), list[3], list);
  const active = state.queue[state.currentIndex];
  const expected = standardShuffle(state.originalQueue, active, seeded(11));
  state = toggleShuffleQueue(state, seeded(11));
  assert.deepEqual(ids(state.queue), ids(expected));
  assert.equal(state.currentIndex, 0);
});

/* ---- smart shuffle: basics ------------------------------------------------ */

const flat = () => 0;
const none = () => false;

test('smartShuffle keeps the playing track first and every other track once', () => {
  const list = many(25);
  const current = list[10];
  const out = smartShuffle({ tracks: list, current, fit: flat, known: none, rng: seeded(3) });
  assert.equal(out[0], current);
  assert.equal(out.length, 25);
  assert.deepEqual(sorted(out), sorted(list));
});

test('smartShuffle handles an empty list, one track, and no playing track', () => {
  assert.deepEqual(smartShuffle({ tracks: [], fit: flat, known: none }), []);
  const one = track('Only');
  assert.deepEqual(smartShuffle({ tracks: [one], current: one, fit: flat, known: none }), [one]);
  const list = many(8);
  assert.deepEqual(sorted(smartShuffle({ tracks: list, fit: flat, known: none, rng: seeded(2) })), sorted(list));
});

test('smartShuffle gives the same order for the same seed and another order for another seed', () => {
  const list = many(30);
  const run = (seed: number) => ids(smartShuffle({ tracks: list, fit: (t) => (+t.videoId.slice(1) % 3) / 2, known: none, rng: seeded(seed) }));
  assert.deepEqual(run(1), run(1));
  assert.notDeepEqual(run(1), run(2));
});

test('smartShuffle does not change its inputs', () => {
  const list = many(15);
  const copy = [...list];
  const recent = new Set([list[0].videoId]);
  smartShuffle({ tracks: list, current: list[1], fit: flat, known: none, recent, rng: seeded(4) });
  assert.deepEqual(list, copy);
  assert.equal(recent.size, 1);
});

test('with no taste data it is a plain random order: every track can come first and last', () => {
  const list = many(8);
  const first = new Set<string>();
  const last = new Set<string>();
  for (let seed = 1; seed <= 400; seed++) {
    const out = smartShuffle({ tracks: list, fit: flat, known: none, rng: seeded(seed) });
    first.add(out[0].videoId);
    last.add(out[out.length - 1].videoId);
  }
  assert.equal(first.size, 8);
  assert.equal(last.size, 8);
});

/* ---- smart shuffle: leaning toward taste ---------------------------------- */

function meanPosition(group: Track[], runs: (seed: number) => Track[], seeds: number): number {
  const ids = new Set(group.map((t) => t.videoId));
  let total = 0;
  let count = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    runs(seed).forEach((t, i) => {
      if (ids.has(t.videoId)) {
        total += i;
        count++;
      }
    });
  }
  return total / count;
}

test('tracks that fit the taste come earlier on average, but not always first', () => {
  const loved = many(10, 'L');
  const meh = many(10, 'M');
  const all = [...loved, ...meh];
  const lovedIds = new Set(loved.map((t) => t.videoId));
  const run = (seed: number) =>
    smartShuffle({ tracks: all, fit: (t) => (lovedIds.has(t.videoId) ? 1 : 0), known: none, rng: seeded(seed) });

  const lovedAt = meanPosition(loved, run, 300);
  const mehAt = meanPosition(meh, run, 300);
  assert.ok(lovedAt < mehAt - 4, `loved ${lovedAt.toFixed(1)} vs meh ${mehAt.toFixed(1)}`);

  // still unpredictable: a low-fit track sometimes comes in the first five
  let mehEarly = 0;
  for (let seed = 1; seed <= 300; seed++) {
    if (run(seed).slice(0, 5).some((t) => !lovedIds.has(t.videoId))) mehEarly++;
  }
  assert.ok(mehEarly > 30, `only ${mehEarly} of 300 runs had a low-fit track early`);
});

test('a lower temperature follows the taste more strictly, a higher one is closer to random', () => {
  const loved = many(10, 'L');
  const meh = many(10, 'M');
  const all = [...loved, ...meh];
  const lovedIds = new Set(loved.map((t) => t.videoId));
  const gap = (temperature: number) => {
    const config: RecoConfig = { ...DEFAULT_RECO_CONFIG, smartShuffle: { ...DEFAULT_RECO_CONFIG.smartShuffle, temperature } };
    const run = (seed: number) =>
      smartShuffle({ tracks: all, fit: (t) => (lovedIds.has(t.videoId) ? 1 : 0), known: none, rng: seeded(seed), config });
    return meanPosition(meh, run, 200) - meanPosition(loved, run, 200);
  };
  const strict = gap(0.1);
  const normal = gap(0.35);
  const loose = gap(5);
  assert.ok(strict > normal, `${strict} vs ${normal}`);
  assert.ok(normal > loose, `${normal} vs ${loose}`);
  assert.ok(loose < 1.5, `loose gap ${loose}`);
});

test('a fit outside 0..1 or not a number cannot break the order', () => {
  const list = many(10);
  const fits = [5, -3, NaN, Infinity, 0.5, 0, 1, 2, -1, 0.2];
  const out = smartShuffle({ tracks: list, fit: (t) => fits[+t.videoId.slice(1) % fits.length], known: none, rng: seeded(9) });
  assert.deepEqual(sorted(out), sorted(list));
});

/* ---- smart shuffle: songs heard a moment ago ------------------------------ */

test('songs heard a moment ago go to the back', () => {
  const list = many(20);
  const heard = new Set([list[0], list[5], list[9], list[13]].map((t) => t.videoId));
  for (let seed = 1; seed <= 25; seed++) {
    const out = smartShuffle({ tracks: list, fit: flat, known: none, recent: heard, rng: seeded(seed) });
    const tail = out.slice(-4).map((t) => t.videoId);
    assert.deepEqual([...tail].sort(), [...heard].sort(), `seed ${seed}`);
  }
});

test('when every track was heard a moment ago the order is still complete', () => {
  const list = many(6);
  const all = new Set(list.map((t) => t.videoId));
  const out = smartShuffle({ tracks: list, fit: flat, known: none, recent: all, rng: seeded(1) });
  assert.deepEqual(sorted(out), sorted(list));
});

/* ---- smart shuffle: known and new songs ----------------------------------- */

function newCountInFirst(out: Track[], count: number, isNew: Set<string>): number {
  return out.slice(0, count).filter((t) => isNew.has(t.videoId)).length;
}

test('known and new songs are blended to about 70 / 30', () => {
  const familiar = many(30, 'K');
  const fresh = many(30, 'N');
  const freshIds = new Set(fresh.map((t) => t.videoId));
  for (let seed = 1; seed <= 30; seed++) {
    const out = smartShuffle({
      tracks: [...familiar, ...fresh],
      fit: flat,
      known: (t) => !freshIds.has(t.videoId),
      rng: seeded(seed),
    });
    assert.equal(newCountInFirst(out, 10, freshIds), 3, `seed ${seed}, first 10`);
    assert.equal(newCountInFirst(out, 20, freshIds), 6, `seed ${seed}, first 20`);
    assert.equal(newCountInFirst(out, 30, freshIds), 9, `seed ${seed}, first 30`);
  }
});

test('the new songs are not in the same places every time', () => {
  const familiar = many(30, 'K');
  const fresh = many(30, 'N');
  const freshIds = new Set(fresh.map((t) => t.videoId));
  const patterns = new Set<string>();
  for (let seed = 1; seed <= 40; seed++) {
    const out = smartShuffle({
      tracks: [...familiar, ...fresh],
      fit: flat,
      known: (t) => !freshIds.has(t.videoId),
      rng: seeded(seed),
    });
    patterns.add(out.slice(0, 10).map((t) => (freshIds.has(t.videoId) ? 'n' : 'k')).join(''));
  }
  assert.ok(patterns.size > 10, `only ${patterns.size} different patterns`);
});

test('a few new songs among many known ones are spread out, not bunched at the front', () => {
  const familiar = many(48, 'K');
  const fresh = many(2, 'N');
  const freshIds = new Set(fresh.map((t) => t.videoId));
  for (let seed = 1; seed <= 20; seed++) {
    const out = smartShuffle({
      tracks: [...familiar, ...fresh],
      fit: flat,
      known: (t) => !freshIds.has(t.videoId),
      rng: seeded(seed),
    });
    const at = out.flatMap((t, i) => (freshIds.has(t.videoId) ? [i] : []));
    assert.equal(at.length, 2);
    assert.ok(at[0] >= 10, `first new song at ${at[0]}`);
    assert.ok(at[1] - at[0] >= 10, `new songs at ${at.join(', ')}`);
  }
});

test('mostly new songs: the known ones lead, then the rest', () => {
  const familiar = many(5, 'K');
  const fresh = many(35, 'N');
  const freshIds = new Set(fresh.map((t) => t.videoId));
  for (let seed = 1; seed <= 20; seed++) {
    const out = smartShuffle({
      tracks: [...familiar, ...fresh],
      fit: flat,
      known: (t) => !freshIds.has(t.videoId),
      rng: seeded(seed),
    });
    assert.deepEqual(sorted(out), sorted([...familiar, ...fresh]));
    // all five known songs come early, in the first 20
    const lastKnown = Math.max(...out.flatMap((t, i) => (freshIds.has(t.videoId) ? [] : [i])));
    assert.ok(lastKnown < 20, `last known song at ${lastKnown}`);
  }
});

test('only known songs, or only new songs, are not forced into a blend', () => {
  const list = many(20);
  const allKnown = smartShuffle({ tracks: list, fit: flat, known: () => true, rng: seeded(1) });
  const allNew = smartShuffle({ tracks: list, fit: flat, known: () => false, rng: seeded(1) });
  assert.deepEqual(ids(allKnown), ids(allNew));
});

test('the share of known songs can be changed in the config', () => {
  const familiar = many(30, 'K');
  const fresh = many(30, 'N');
  const freshIds = new Set(fresh.map((t) => t.videoId));
  const config: RecoConfig = { ...DEFAULT_RECO_CONFIG, smartShuffle: { ...DEFAULT_RECO_CONFIG.smartShuffle, knownShare: 0.5 } };
  const out = smartShuffle({
    tracks: [...familiar, ...fresh],
    fit: flat,
    known: (t) => !freshIds.has(t.videoId),
    rng: seeded(1),
    config,
  });
  assert.equal(newCountInFirst(out, 20, freshIds), 10);
});

/* ---- smart shuffle: artist spacing ---------------------------------------- */

test('the same artist is spread apart in the result', () => {
  const artists = ['A', 'B', 'C', 'D', 'E'];
  const list = artists.flatMap((a) => Array.from({ length: 4 }, (_, i) => track(`${a}${i}`, `Artist ${a}`)));
  for (let seed = 1; seed <= 20; seed++) {
    const out = smartShuffle({ tracks: list, fit: flat, known: none, rng: seeded(seed) });
    assert.equal(out.length, 20);
    out.forEach((t, i) => {
      if (i > 0) assert.notEqual(t.artist, out[i - 1].artist, `seed ${seed}, position ${i}`);
    });
  }
});

test('the first track after the playing one is not by the same artist when avoidable', () => {
  const current = track('Playing', 'Artist A');
  const list = [current, track('A2', 'Artist A'), track('A3', 'Artist A'), track('B1', 'Artist B'), track('C1', 'Artist C'), track('D1', 'Artist D')];
  for (let seed = 1; seed <= 20; seed++) {
    const out = smartShuffle({ tracks: list, current, fit: flat, known: none, rng: seeded(seed) });
    assert.equal(out[0], current);
    assert.notEqual(out[1].artist, 'Artist A', `seed ${seed}`);
  }
});

test('playShuffledInQueue: shuffle goes on, every track once, the first of the order plays', () => {
  const list = ['a', 'b', 'c', 'd', 'e'].map((t) => track(t));
  const withTwin = [...list, list[1]];
  const next = playShuffledInQueue(createQueueState(), withTwin, undefined, seeded(7));
  assert.equal(next.shuffle, true);
  assert.equal(next.currentIndex, 0);
  assert.equal(next.queue.length, 5);
  assert.deepEqual(new Set(next.queue.map((t) => t.videoId)), new Set(list.map((t) => t.videoId)));
  assert.deepEqual(next.originalQueue.map((t) => t.videoId), list.map((t) => t.videoId));
});

test('playShuffledInQueue: uses the given strategy with no current track', () => {
  const list = ['a', 'b', 'c'].map((t) => track(t));
  let seenCurrent: Track | null | undefined;
  const next = playShuffledInQueue(createQueueState(), list, (tracks, current) => {
    seenCurrent = current;
    return [...tracks].reverse();
  });
  assert.equal(seenCurrent, null);
  assert.deepEqual(next.queue.map((t) => t.title), ['c', 'b', 'a']);
});

test('playShuffledInQueue: an empty list changes nothing, and turning shuffle off restores the list', () => {
  const base = createQueueState();
  assert.equal(playShuffledInQueue(base, []), base);
  const list = ['a', 'b', 'c', 'd'].map((t) => track(t));
  const on = playShuffledInQueue(base, list, undefined, seeded(3));
  const off = toggleShuffleQueue(on);
  assert.equal(off.shuffle, false);
  assert.deepEqual(off.queue.map((t) => t.title), ['a', 'b', 'c', 'd']);
});
