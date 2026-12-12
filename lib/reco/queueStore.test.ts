import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createQueueState, type QueueState } from '@/lib/metrolist/queue';
import type { Track } from '@/lib/metrolist/types';
import {
  QUEUE_KEY,
  clearSavedQueue,
  flushQueue,
  loadSavedQueue,
  restoreQueue,
  sanitizeQueue,
  saveQueue,
  snapshotQueue,
} from './queueStore';

const NOW = Date.parse('2026-12-13T00:00:00Z');

function track(id: string): Track {
  return {
    videoId: id,
    title: `Song ${id}`,
    artist: `Artist ${id}`,
    artists: [{ artistId: `UC${id}`, name: `Artist ${id}` }],
    album: { albumId: `MP${id}`, name: `Album ${id}` },
    duration: 200,
    thumbnail: `https://example.test/${id}.jpg`,
    type: 'SONG',
  };
}

const tracksOf = (n: number, prefix = 't') => Array.from({ length: n }, (_, i) => track(`${prefix}${i}`));

function stateOf(queue: Track[], currentIndex: number, over: Partial<QueueState> = {}): QueueState {
  return { queue, originalQueue: queue.slice(), currentIndex, shuffle: false, repeat: 'off', ...over };
}

const ids = (list: readonly Track[]) => list.map((t) => t.videoId);

/* ----- snapshot ----------------------------------------------------------- */

test('an empty queue, or one without a playing song, has nothing to save', () => {
  assert.equal(snapshotQueue(createQueueState(), new Set(), NOW), null);
  assert.equal(snapshotQueue(stateOf(tracksOf(3), -1), new Set(), NOW), null);
  assert.equal(snapshotQueue(stateOf(tracksOf(3), 3), new Set(), NOW), null);
});

test('the snapshot keeps the order, the position, shuffle, repeat and the recommended ids that are queued', () => {
  const queue = tracksOf(5);
  const state = stateOf(queue, 2, { shuffle: true, repeat: 'all', originalQueue: [...queue].reverse() });
  const snap = snapshotQueue(state, new Set(['t3', 't4', 'gone']), NOW);
  assert.ok(snap);
  assert.equal(snap.version, 1);
  assert.deepEqual(ids(snap.tracks), ['t0', 't1', 't2', 't3', 't4']);
  assert.deepEqual(snap.original, ['t4', 't3', 't2', 't1', 't0']);
  assert.equal(snap.currentIndex, 2);
  assert.equal(snap.shuffle, true);
  assert.equal(snap.repeat, 'all');
  assert.deepEqual(snap.recommended, ['t3', 't4']);
  assert.equal(snap.savedAt, NOW);
});

test('a long queue keeps a window around the playing song, never more than the limit', () => {
  const queue = tracksOf(250);

  const early = snapshotQueue(stateOf(queue, 5), new Set(), NOW, 200);
  assert.ok(early);
  assert.equal(early.tracks.length, 200);
  assert.equal(early.tracks[early.currentIndex].videoId, 't5');
  assert.equal(early.tracks[0].videoId, 't0');

  // 20 songs stay before the playing one
  const middle = snapshotQueue(stateOf(queue, 40), new Set(), NOW, 200);
  assert.ok(middle);
  assert.equal(middle.tracks.length, 200);
  assert.equal(middle.tracks[middle.currentIndex].videoId, 't40');
  assert.equal(middle.currentIndex, 20);
  assert.equal(middle.tracks[0].videoId, 't20');

  const late = snapshotQueue(stateOf(queue, 249), new Set(), NOW, 200);
  assert.ok(late);
  assert.equal(late.tracks.length, 200);
  assert.equal(late.tracks[late.currentIndex].videoId, 't249');
  assert.equal(late.tracks[late.tracks.length - 1].videoId, 't249');
});

test('a cut queue lists only the songs it still holds in the original order and the recommended ids', () => {
  const queue = tracksOf(250);
  const snap = snapshotQueue(stateOf(queue, 249), new Set(['t0', 't249']), NOW, 200);
  assert.ok(snap);
  assert.equal(snap.original.length, 200);
  assert.ok(!snap.original.includes('t0'));
  assert.deepEqual(snap.recommended, ['t249']);
});

/* ----- sanitize ----------------------------------------------------------- */

test('a snapshot survives JSON and comes back the same', () => {
  const queue = tracksOf(6);
  const snap = snapshotQueue(stateOf(queue, 3, { shuffle: true, repeat: 'one' }), new Set(['t4']), NOW);
  assert.deepEqual(sanitizeQueue(JSON.parse(JSON.stringify(snap))), snap);
});

test('anything that is not a usable queue becomes null', () => {
  const good = snapshotQueue(stateOf(tracksOf(3), 1), new Set(), NOW);
  assert.ok(good);
  assert.equal(sanitizeQueue(null), null);
  assert.equal(sanitizeQueue('x'), null);
  assert.equal(sanitizeQueue({}), null);
  assert.equal(sanitizeQueue({ ...good, version: 2 }), null);
  assert.equal(sanitizeQueue({ ...good, tracks: 'no' }), null);
  assert.equal(sanitizeQueue({ ...good, tracks: [] }), null);
  assert.equal(sanitizeQueue({ ...good, currentIndex: 7 }), null);
  assert.equal(sanitizeQueue({ ...good, currentIndex: -1 }), null);
  assert.equal(sanitizeQueue({ ...good, currentIndex: 1.5 }), null);
  assert.equal(sanitizeQueue({ ...good, currentIndex: '1' }), null);
});

test('the playing song itself must be usable', () => {
  const good = snapshotQueue(stateOf(tracksOf(3), 1), new Set(), NOW);
  assert.ok(good);
  const broken = { ...good, tracks: [good.tracks[0], { videoId: '', title: 'x', artist: 'y' }, good.tracks[2]] };
  assert.equal(sanitizeQueue(broken), null);
});

test('broken or repeated songs elsewhere are dropped and the position follows the playing song', () => {
  const [a, b, c, d] = tracksOf(4);
  const raw = {
    version: 1,
    tracks: [a, { nonsense: true }, b, a, c, null, d],
    original: ['t3', 't2', 'zzz', 't1', 't0'],
    currentIndex: 4, // c
    shuffle: false,
    repeat: 'off',
    recommended: ['t3', 'zzz'],
    savedAt: NOW,
  };
  const clean = sanitizeQueue(raw);
  assert.ok(clean);
  assert.deepEqual(ids(clean.tracks), ['t0', 't1', 't2', 't3']);
  assert.equal(clean.tracks[clean.currentIndex].videoId, 't2');
  assert.deepEqual(clean.original, ['t3', 't2', 't1', 't0']);
  assert.deepEqual(clean.recommended, ['t3']);
});

test('unknown repeat falls back to off, a non-boolean shuffle to false, and missing fields get safe values', () => {
  const clean = sanitizeQueue({
    version: 1,
    tracks: [{ videoId: 'x', title: 'X', artist: 'A' }],
    currentIndex: 0,
    shuffle: 'yes',
    repeat: 'forever',
  });
  assert.ok(clean);
  assert.equal(clean.shuffle, false);
  assert.equal(clean.repeat, 'off');
  assert.deepEqual(clean.original, []);
  assert.deepEqual(clean.recommended, []);
  assert.equal(clean.tracks[0].thumbnail, '');
  assert.deepEqual(clean.tracks[0].artists, []);
  assert.equal(clean.tracks[0].duration, null);
  assert.equal(clean.tracks[0].type, 'SONG');
});

test('a saved list longer than the limit is cut around the playing song when loaded', () => {
  const raw = {
    version: 1,
    tracks: tracksOf(260),
    original: [],
    currentIndex: 255,
    shuffle: false,
    repeat: 'off',
    recommended: [],
    savedAt: NOW,
  };
  const clean = sanitizeQueue(raw, 200);
  assert.ok(clean);
  assert.equal(clean.tracks.length, 200);
  assert.equal(clean.tracks[clean.currentIndex].videoId, 't255');
});

/* ----- restore ------------------------------------------------------------ */

test('restoring puts back the same queue, original order, position, shuffle and repeat', () => {
  const queue = tracksOf(5);
  const original = [queue[4], queue[0], queue[3], queue[1], queue[2]];
  const state = stateOf(queue, 3, { originalQueue: original, shuffle: true, repeat: 'all' });
  const snap = snapshotQueue(state, new Set(['t1', 't4']), NOW);
  assert.ok(snap);
  const back = restoreQueue(sanitizeQueue(JSON.parse(JSON.stringify(snap))) as NonNullable<typeof snap>);
  assert.deepEqual(ids(back.state.queue), ids(queue));
  assert.deepEqual(ids(back.state.originalQueue), ids(original));
  assert.equal(back.state.currentIndex, 3);
  assert.equal(back.state.shuffle, true);
  assert.equal(back.state.repeat, 'all');
  assert.deepEqual([...back.recommended].sort(), ['t1', 't4']);
});

test('the original order always holds the same songs as the queue', () => {
  const queue = tracksOf(4);
  const snap = snapshotQueue(stateOf(queue, 0), new Set(), NOW);
  assert.ok(snap);
  // original lists an unknown id, repeats one and leaves two out
  const back = restoreQueue({ ...snap, original: ['t2', 'nope', 't2', 't0'] });
  assert.deepEqual(ids(back.state.originalQueue), ['t2', 't0', 't1', 't3']);
  assert.deepEqual([...ids(back.state.originalQueue)].sort(), [...ids(back.state.queue)].sort());
});

test('restored queue arrays are copies, so changing them never touches the saved snapshot', () => {
  const snap = snapshotQueue(stateOf(tracksOf(3), 1), new Set(), NOW);
  assert.ok(snap);
  const back = restoreQueue(snap);
  back.state.queue.push(track('extra'));
  assert.equal(snap.tracks.length, 3);
});

/* ----- store -------------------------------------------------------------- */

class FakeStorage {
  data = new Map<string, string>();
  writes = 0;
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

type Globals = { window?: unknown; document?: unknown };
let fake: FakeStorage;
let saved: Globals;

beforeEach(() => {
  const g = globalThis as unknown as Globals;
  saved = { window: g.window, document: g.document };
  fake = new FakeStorage();
  g.window = { localStorage: fake, addEventListener() {} };
  g.document = { addEventListener() {}, visibilityState: 'visible' };
});

afterEach(() => {
  flushQueue();
  const g = globalThis as unknown as Globals;
  g.window = saved.window;
  g.document = saved.document;
});

test('saving waits for the flush, then the queue can be loaded again', () => {
  const state = stateOf(tracksOf(4), 2, { shuffle: true });
  saveQueue(state, new Set(['t3']), NOW);
  assert.equal(fake.data.has(QUEUE_KEY), false);
  flushQueue();
  assert.equal(fake.data.has(QUEUE_KEY), true);
  const loaded = loadSavedQueue();
  assert.ok(loaded);
  assert.deepEqual(ids(loaded.tracks), ['t0', 't1', 't2', 't3']);
  assert.equal(loaded.currentIndex, 2);
  assert.equal(loaded.shuffle, true);
  assert.deepEqual(loaded.recommended, ['t3']);
});

test('several changes before the flush write once, with the newest', () => {
  saveQueue(stateOf(tracksOf(3), 0), new Set(), NOW);
  saveQueue(stateOf(tracksOf(3), 1), new Set(), NOW);
  saveQueue(stateOf(tracksOf(3), 2), new Set(), NOW);
  flushQueue();
  assert.equal(fake.writes, 1);
  assert.equal(loadSavedQueue()?.currentIndex, 2);
});

test('an empty queue removes the saved one', () => {
  saveQueue(stateOf(tracksOf(3), 1), new Set(), NOW);
  flushQueue();
  assert.ok(loadSavedQueue());
  saveQueue(createQueueState(), new Set(), NOW);
  flushQueue();
  assert.equal(fake.data.has(QUEUE_KEY), false);
  assert.equal(loadSavedQueue(), null);
});

test('clearSavedQueue removes it at once and drops a write that was waiting', () => {
  saveQueue(stateOf(tracksOf(3), 1), new Set(), NOW);
  flushQueue();
  saveQueue(stateOf(tracksOf(3), 2), new Set(), NOW);
  clearSavedQueue();
  flushQueue();
  assert.equal(fake.data.has(QUEUE_KEY), false);
});

test('nothing saved, damaged text or a wrong version loads as null', () => {
  assert.equal(loadSavedQueue(), null);
  fake.data.set(QUEUE_KEY, '{not json');
  assert.equal(loadSavedQueue(), null);
  fake.data.set(QUEUE_KEY, JSON.stringify({ version: 9, tracks: [] }));
  assert.equal(loadSavedQueue(), null);
});

test('when storage is full, the playing song and the ones around it are saved instead', () => {
  const queue = tracksOf(200);
  const state = stateOf(queue, 120);
  const full = JSON.stringify(snapshotQueue(state, new Set(), NOW));
  fake.maxChars = Math.floor(full.length / 2);
  saveQueue(state, new Set(), NOW);
  flushQueue();
  const loaded = loadSavedQueue();
  assert.ok(loaded);
  assert.ok(loaded.tracks.length <= 50);
  assert.equal(loaded.tracks[loaded.currentIndex].videoId, 't120');
});

test('without browser storage nothing throws', () => {
  const g = globalThis as unknown as Globals;
  g.window = undefined;
  assert.equal(loadSavedQueue(), null);
  assert.doesNotThrow(() => {
    saveQueue(stateOf(tracksOf(2), 0), new Set(), NOW);
    flushQueue();
    clearSavedQueue();
  });
});
