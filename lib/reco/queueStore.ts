/**
 * Saved queue (Phase 7): the app opens on the song it was playing.
 *
 * The queue is kept on the phone (localStorage, key `rmusic_queue_v1`) so a
 * closed or killed app comes back with the same list and the same song ready
 * in the mini player. Nothing starts by itself: the song is cued, paused, and
 * plays from its start when the user presses play. The playing position is not
 * kept.
 *
 * What is saved: the queue in play order, the original order (for switching
 * shuffle off), the playing position in the list, shuffle, repeat and the ids
 * the smart queue added (so the "Rekomendasi" titles come back). At most
 * `limits.storedQueue` songs; a longer queue keeps a window around the playing
 * song. Saved in batches, one second after the last change, and at once when
 * the page is hidden.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { QueueState } from '@/lib/metrolist/queue';
import type { RepeatMode, Track } from '@/lib/metrolist/types';
import { DEFAULT_RECO_CONFIG } from './config';
import type { StoredQueue } from './types';

export const QUEUE_KEY = 'rmusic_queue_v1';

/** Songs that stay before the playing one when a long queue is cut. */
const KEEP_BEHIND = 20;
const SAVE_DELAY_MS = 1000;
/** After a full storage error: the playing song and the ones around it only. */
const FALLBACK_LIMIT = 50;

const REPEAT_MODES: ReadonlySet<string> = new Set<RepeatMode>(['off', 'all', 'one']);

/** The slice of a list to keep when it is longer than `limit`: a window that holds the playing position. */
function windowStart(length: number, currentIndex: number, limit: number): number {
  if (length <= limit) return 0;
  return Math.min(Math.max(0, currentIndex - KEEP_BEHIND), length - limit);
}

/**
 * The state to save, or null when there is nothing to come back to (empty
 * queue, or no playing song).
 */
export function snapshotQueue(
  state: QueueState,
  recommended: ReadonlySet<string>,
  now: number,
  limit: number = DEFAULT_RECO_CONFIG.limits.storedQueue
): StoredQueue | null {
  const { queue, currentIndex } = state;
  if (queue.length === 0 || currentIndex < 0 || currentIndex >= queue.length) return null;

  const start = windowStart(queue.length, currentIndex, limit);
  const tracks = queue.slice(start, start + limit);
  const kept = new Set(tracks.map((t) => t.videoId));
  return {
    version: 1,
    tracks,
    original: state.originalQueue.map((t) => t.videoId).filter((id) => kept.has(id)),
    currentIndex: currentIndex - start,
    shuffle: state.shuffle,
    repeat: state.repeat,
    recommended: [...recommended].filter((id) => kept.has(id)),
    savedAt: now,
  };
}

function cleanTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Partial<Track>;
  if (typeof t.videoId !== 'string' || t.videoId.length === 0) return null;
  if (typeof t.title !== 'string' || typeof t.artist !== 'string') return null;
  const artists = Array.isArray(t.artists)
    ? t.artists
        .filter((a) => !!a && typeof a === 'object' && typeof a.name === 'string')
        .map((a) => ({ artistId: typeof a.artistId === 'string' ? a.artistId : null, name: a.name }))
    : [];
  return {
    ...(t as Track),
    artists,
    thumbnail: typeof t.thumbnail === 'string' ? t.thumbnail : '',
    duration: typeof t.duration === 'number' && Number.isFinite(t.duration) ? t.duration : null,
    type: t.type === 'VIDEO' ? 'VIDEO' : 'SONG',
  };
}

/**
 * What was read from the phone, checked field by field. null when it is not a
 * usable queue: wrong version, no songs, or the playing song itself is broken.
 * Broken songs elsewhere in the list are dropped, repeated ones are kept once.
 */
export function sanitizeQueue(raw: unknown, limit: number = DEFAULT_RECO_CONFIG.limits.storedQueue): StoredQueue | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<StoredQueue>;
  if (r.version !== 1 || !Array.isArray(r.tracks)) return null;
  if (typeof r.currentIndex !== 'number' || !Number.isInteger(r.currentIndex)) return null;

  const playing = cleanTrack(r.tracks[r.currentIndex]);
  if (!playing) return null;

  const seen = new Set<string>();
  let tracks: Track[] = [];
  for (const item of r.tracks) {
    const t = cleanTrack(item);
    if (!t || seen.has(t.videoId)) continue;
    seen.add(t.videoId);
    tracks.push(t);
  }
  let currentIndex = tracks.findIndex((t) => t.videoId === playing.videoId);
  if (currentIndex < 0) return null;

  const start = windowStart(tracks.length, currentIndex, limit);
  if (tracks.length > limit) {
    tracks = tracks.slice(start, start + limit);
    currentIndex -= start;
  }
  const kept = new Set(tracks.map((t) => t.videoId));
  const ids = (value: unknown) =>
    Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && kept.has(id)) : [];

  return {
    version: 1,
    tracks,
    original: ids(r.original),
    currentIndex,
    shuffle: r.shuffle === true,
    repeat: REPEAT_MODES.has(r.repeat as string) ? (r.repeat as RepeatMode) : 'off',
    recommended: ids(r.recommended),
    savedAt: typeof r.savedAt === 'number' ? r.savedAt : 0,
  };
}

/**
 * The queue state and the recommended ids to put back. The original order
 * holds the same songs as the queue: listed ones first, in their order, then
 * any that were not listed.
 */
export function restoreQueue(saved: StoredQueue): { state: QueueState; recommended: Set<string> } {
  const byId = new Map(saved.tracks.map((t) => [t.videoId, t] as const));
  const original: Track[] = [];
  const used = new Set<string>();
  for (const id of saved.original) {
    const track = byId.get(id);
    if (!track || used.has(id)) continue;
    used.add(id);
    original.push(track);
  }
  for (const track of saved.tracks) {
    if (used.has(track.videoId)) continue;
    used.add(track.videoId);
    original.push(track);
  }
  return {
    state: {
      queue: saved.tracks.slice(),
      originalQueue: original,
      currentIndex: saved.currentIndex,
      shuffle: saved.shuffle,
      repeat: saved.repeat,
    },
    recommended: new Set(saved.recommended.filter((id) => byId.has(id))),
  };
}

/* ------------------------------------------------------------------------- */
/* Store: one write waiting at most, saved in batches.                        */
/* ------------------------------------------------------------------------- */

interface Waiting {
  state: QueueState;
  recommended: ReadonlySet<string>;
  now: number;
}

/** undefined: nothing waits. Otherwise the newest state to write (an empty queue removes the saved one). */
let waiting: Waiting | undefined;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let unloadHooked = false;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** The saved queue, or null when there is none or it cannot be used. */
export function loadSavedQueue(): StoredQueue | null {
  const ls = storage();
  if (!ls) return null;
  try {
    const text = ls.getItem(QUEUE_KEY);
    if (!text) return null;
    return sanitizeQueue(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Writes what waits, now. */
export function flushQueue(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const job = waiting;
  waiting = undefined;
  const ls = storage();
  if (!job || !ls) return;
  try {
    const snapshot = snapshotQueue(job.state, job.recommended, job.now);
    if (!snapshot) {
      ls.removeItem(QUEUE_KEY);
      return;
    }
    try {
      ls.setItem(QUEUE_KEY, JSON.stringify(snapshot));
    } catch {
      // Storage is full: keep the playing song and the ones around it
      const small = snapshotQueue(job.state, job.recommended, job.now, FALLBACK_LIMIT);
      if (small) ls.setItem(QUEUE_KEY, JSON.stringify(small));
    }
  } catch {
    // give up quietly; the queue still works this session
  }
}

function scheduleSave(): void {
  if (typeof window === 'undefined') return;
  if (!unloadHooked) {
    unloadHooked = true;
    window.addEventListener('pagehide', flushQueue);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushQueue();
    });
  }
  if (saveTimer) return;
  saveTimer = setTimeout(flushQueue, SAVE_DELAY_MS);
}

/** The queue changed: save it (in a moment). An empty queue removes the saved one. */
export function saveQueue(state: QueueState, recommended: ReadonlySet<string>, now: number = Date.now()): void {
  waiting = { state, recommended, now };
  scheduleSave();
}

/** Forgets the saved queue, on the phone, at once. The queue in use is not touched. */
export function clearSavedQueue(): void {
  waiting = undefined;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    storage()?.removeItem(QUEUE_KEY);
  } catch {
    // nothing to do
  }
}
