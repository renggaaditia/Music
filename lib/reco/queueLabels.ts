/**
 * Which rows of the queue carry the "Rekomendasi" label (Phase 7).
 *
 * The smart queue adds songs at the end of the queue and remembers their ids.
 * The queue panel shows one title above each unbroken run of those songs, so
 * the label stays right when the user puts a song of their own between them.
 *
 * Pure: the panel and the player pass in what they hold.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { Track } from '@/lib/metrolist/types';

/**
 * Queue positions where a run of recommended songs begins. The title goes
 * above these rows. A song of the user's own between two recommended songs
 * ends the first run and starts a new one.
 */
export function recommendationRunStarts(queue: readonly Track[], recommended: ReadonlySet<string>): Set<number> {
  const starts = new Set<number>();
  if (recommended.size === 0) return starts;
  let inRun = false;
  queue.forEach((track, index) => {
    const marked = recommended.has(track.videoId);
    if (marked && !inRun) starts.add(index);
    inRun = marked;
  });
  return starts;
}

/**
 * `recommended` without the songs that left the queue (removed, or the whole
 * queue replaced by a list the user started). Returns the same set when
 * nothing changes, so callers can tell by identity.
 */
export function pruneRecommended(recommended: ReadonlySet<string>, queue: readonly Track[]): ReadonlySet<string> {
  if (recommended.size === 0) return recommended;
  const queued = new Set(queue.map((t) => t.videoId));
  const kept = new Set<string>();
  for (const id of recommended) if (queued.has(id)) kept.add(id);
  return kept.size === recommended.size ? recommended : kept;
}

/**
 * `recommended` without `videoId`. Used when the user takes a song over: they
 * play it from a list or put it next in the queue. Returns the same set when
 * the song was not in it.
 */
export function releaseRecommended(recommended: ReadonlySet<string>, videoId: string): ReadonlySet<string> {
  if (!recommended.has(videoId)) return recommended;
  const next = new Set(recommended);
  next.delete(videoId);
  return next;
}
