import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { buildProfile } from './profile';
import { buildShuffleTaste, shuffleForQueue, shuffleSource, type ShuffleTasteInput } from './shuffleTaste';
import { standardShuffle, type Rng } from './shuffle';
import { buildMeta } from './trackCache';
import type { ActivityEvent, TasteProfile, TrackMeta } from './types';
import type { PlayEvent, Track } from '@/lib/metrolist/types';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse('2026-12-13T00:00:00Z');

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

function track(id: string, artist: string): Track {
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

const artistKey = (artist: string) => `name:${artist.toLowerCase()}`;
const bare = (t: Track): TrackMeta => buildMeta(t, NOW);
const ids = (tracks: readonly Track[]) => tracks.map((t) => t.videoId);

function played(t: Track, minutesAgo: number): PlayEvent {
  const at = NOW - minutesAgo * MINUTE;
  return { track: t, playCount: 1, lastPlayedAt: at, firstPlayedAt: at };
}

/** `count` finished plays of one old track by each of these artists, in time order. */
function lovedProfile(artists: string[], count = 3): TasteProfile {
  const events: ActivityEvent[] = [];
  artists.forEach((artist, i) => {
    for (let k = 0; k < count; k++) {
      events.push({ t: NOW - 3 * 24 * HOUR + (i * count + k) * 1000, type: 'complete', v: `old_${i}`, a: [artistKey(artist)] });
    }
  });
  return buildProfile(events.sort((a, b) => a.t - b.t));
}

function input(over: Partial<ShuffleTasteInput> = {}): ShuffleTasteInput {
  return { now: NOW, profile: buildProfile([]), history: [], metaOf: bare, ...over };
}

/* ---- fit ------------------------------------------------------------------ */

test('a new track by a loved artist fits, one by a stranger scores 0 because nothing is known about it', () => {
  const profile = lovedProfile(['Loved Artist'], 25);
  const { fit } = buildShuffleTaste(input({ profile }));
  assert.ok(fit(track('a', 'Loved Artist')) > 0.9);
  assert.equal(fit(track('b', 'Stranger')), 0);
});

test('an artist the user keeps skipping does not fit either', () => {
  const events: ActivityEvent[] = [];
  for (let i = 0; i < 25; i++) events.push({ t: NOW - 2 * HOUR + i * 1000, type: 'complete', v: `x${i}`, a: [artistKey('Other')] });
  for (let i = 0; i < 4; i++) events.push({ t: NOW - HOUR + i * 1000, type: 'skip', v: `s${i}`, a: [artistKey('Skipped Artist')] });
  const { fit } = buildShuffleTaste(input({ profile: buildProfile(events) }));
  assert.equal(fit(track('n', 'Skipped Artist')), 0);
  assert.ok(fit(track('m', 'Other')) > 0.9);
});

test('"not played yet" adds nothing to the fit', () => {
  const profile = lovedProfile(['Loved Artist'], 25);
  const { fit } = buildShuffleTaste(input({ profile }));
  // never played and unknown artist: discovery would be 1, the fit stays 0
  assert.equal(fit(track('fresh', 'Nobody Knows')), 0);
});

test('with too little history the artist is not trusted yet, so every fit is 0', () => {
  const profile = lovedProfile(['Loved Artist'], 2); // 2 events, under the cold start limit
  assert.ok(profile.events < DEFAULT_RECO_CONFIG.coldStartEvents);
  const { fit } = buildShuffleTaste(input({ profile }));
  assert.equal(fit(track('a', 'Loved Artist')), 0);
  assert.equal(fit(track('b', 'Stranger')), 0);
});

test('a track seen with the one playing now in YouTube radio fits better than an unrelated one', () => {
  const playing = track('now', 'Playing Artist');
  const related = track('rel', 'Friend');
  const unrelated = track('unrel', 'Far Away');
  const metas = new Map<string, TrackMeta>([
    ['now', { ...bare(playing), co: { rel: 3 } }],
    ['rel', { ...bare(related), co: { now: 3 } }],
  ]);
  const metaOf = (t: Track) => metas.get(t.videoId) ?? bare(t);
  const { fit } = buildShuffleTaste(input({ metaOf, current: playing }));
  assert.ok(fit(related) > 0.5, String(fit(related)));
  assert.equal(fit(unrelated), 0);
  assert.equal(fit(playing), 0);
});

test('a track near what was played a moment ago fits better', () => {
  const heard = track('heard', 'Heard Artist');
  const near = track('near', 'Near Artist');
  const far = track('far', 'Far Artist');
  const metas = new Map<string, TrackMeta>([
    ['heard', { ...bare(heard), co: { near: 2 } }],
    ['near', { ...bare(near), co: { heard: 2 } }],
  ]);
  const metaOf = (t: Track) => metas.get(t.videoId) ?? bare(t);
  const { fit } = buildShuffleTaste(input({ metaOf, history: [played(heard, 3)] }));
  assert.ok(fit(near) > 0.4, String(fit(near)));
  assert.equal(fit(far), 0);
});

/* ---- known and recent ----------------------------------------------------- */

test('known means played or skipped before, by the old history or by the activity log', () => {
  const inHistory = track('h', 'A');
  const finished = track('f', 'B');
  const skippedOnly = track('s', 'C');
  const justPlayed = track('p', 'D');
  const never = track('n', 'E');
  const profile = buildProfile([
    { t: NOW - 5000, type: 'complete', v: 'f', a: [artistKey('B')] },
    { t: NOW - 4000, type: 'skip', v: 's', a: [artistKey('C')] },
    { t: NOW - 3000, type: 'play', v: 'p', a: [artistKey('D')] },
  ]);
  const { known } = buildShuffleTaste(input({ profile, history: [played(inHistory, 600)] }));
  assert.deepEqual([inHistory, finished, skippedOnly, justPlayed, never].map(known), [true, true, true, true, false]);
});

test('recent follows the anti-repeat window: the newest 50 or the last 6 hours', () => {
  const old = Array.from({ length: 55 }, (_, i) => played(track(`o${i}`, `Old ${i}`), (i + 1) * 600)); // 10 h apart
  const a = buildShuffleTaste(input({ history: old })).recent;
  assert.equal(a.size, 50);
  assert.ok(a.has('o0') && a.has('o49'));
  assert.ok(!a.has('o50'));

  const busy = Array.from({ length: 60 }, (_, i) => played(track(`b${i}`, `Busy ${i}`), i + 1)); // 1 min apart
  assert.equal(buildShuffleTaste(input({ history: busy })).recent.size, 60);
});

/* ---- shuffleForQueue -------------------------------------------------------- */

function meanPosition(group: Track[], run: (seed: number) => Track[], seeds: number): number {
  const wanted = new Set(group.map((t) => t.videoId));
  let total = 0;
  let count = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    run(seed).forEach((t, i) => {
      if (wanted.has(t.videoId)) {
        total += i;
        count++;
      }
    });
  }
  return total / count;
}

test('smart shuffle is the default: loved artists come earlier on average, nothing is lost', () => {
  const lovedNames = Array.from({ length: 10 }, (_, i) => `Loved ${i}`);
  const profile = lovedProfile(lovedNames);
  const loved = lovedNames.map((name, i) => track(`l${i}`, name));
  const strangers = Array.from({ length: 10 }, (_, i) => track(`x${i}`, `Stranger ${i}`));
  const all = [...loved, ...strangers];
  const playing = strangers[0];

  const run = (seed: number) => shuffleForQueue(all, playing, input({ profile }), seeded(seed));
  const first = run(1);
  assert.equal(first[0], playing);
  assert.deepEqual(ids(first).sort(), ids(all).sort());

  const others = strangers.slice(1);
  const lovedAt = meanPosition(loved, run, 300);
  const strangerAt = meanPosition(others, run, 300);
  assert.ok(lovedAt < strangerAt - 2, `loved ${lovedAt.toFixed(1)} vs strangers ${strangerAt.toFixed(1)}`);
});

test('songs heard a moment ago, even loved ones, go to the back', () => {
  const lovedNames = Array.from({ length: 8 }, (_, i) => `Loved ${i}`);
  const profile = lovedProfile(lovedNames);
  const loved = lovedNames.map((name, i) => track(`l${i}`, name));
  const strangers = Array.from({ length: 8 }, (_, i) => track(`x${i}`, `Stranger ${i}`));
  const history = [loved[0], loved[1], loved[2]].map((t, i) => played(t, 5 + i));
  for (let seed = 1; seed <= 20; seed++) {
    const out = shuffleForQueue([...loved, ...strangers], null, input({ profile, history }), seeded(seed));
    assert.deepEqual(ids(out.slice(-3)).sort(), ['l0', 'l1', 'l2'], `seed ${seed}`);
  }
});

test('with no history and no profile it is a plain random order with artists spread apart', () => {
  const list = Array.from({ length: 24 }, (_, i) => track(`t${i}`, `Artist ${i % 6}`));
  const out = shuffleForQueue(list, list[0], input(), seeded(4));
  assert.equal(out[0], list[0]);
  assert.deepEqual(ids(out).sort(), ids(list).sort());
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].artist, out[i - 1].artist);
});

test('the plain shuffle is used when the config says standard', () => {
  const config: RecoConfig = { ...DEFAULT_RECO_CONFIG, defaultShuffleMode: 'standard' };
  const list = Array.from({ length: 12 }, (_, i) => track(`t${i}`, `Artist ${i}`));
  const out = shuffleForQueue(list, list[3], input({ config }), seeded(9));
  assert.deepEqual(ids(out), ids(standardShuffle(list, list[3], seeded(9))));
});

test('the shuffle leaves its inputs alone and works with nothing playing and with an empty list', () => {
  const list = Array.from({ length: 10 }, (_, i) => track(`t${i}`, `Artist ${i}`));
  const copy = [...list];
  const history = [played(list[0], 3)];
  const historyCopy = [...history];
  const out = shuffleForQueue(list, null, input({ history }), seeded(2));
  assert.deepEqual(list, copy);
  assert.deepEqual(history, historyCopy);
  assert.deepEqual(ids(out).sort(), ids(list).sort());
  assert.deepEqual(shuffleForQueue([], null, input()), []);
});

test('the listening log labels shuffled plays by the mode in use', () => {
  assert.equal(shuffleSource(), 'smart_shuffle');
  assert.equal(shuffleSource({ ...DEFAULT_RECO_CONFIG, defaultShuffleMode: 'standard' }), 'shuffle');
});

test('shuffling a few hundred tracks takes a few milliseconds', () => {
  const profile = lovedProfile(Array.from({ length: 30 }, (_, i) => `Loved ${i}`));
  const list = Array.from({ length: 500 }, (_, i) => track(`t${i}`, `Artist ${i % 90}`));
  const started = performance.now();
  const out = shuffleForQueue(list, list[0], input({ profile, history: list.slice(0, 80).map((t, i) => played(t, i + 1)) }), seeded(1));
  const took = performance.now() - started;
  assert.equal(out.length, 500);
  assert.ok(took < 500, `took ${took.toFixed(0)} ms`);
});
