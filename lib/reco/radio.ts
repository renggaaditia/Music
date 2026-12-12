/**
 * Radio requests for the player (Phase 5).
 *
 * Asks `/api/music/up-next` for the YouTube Music radio of a seed track, with
 *  - the 24 hour cache from trackCache.ts, so the same list is not requested twice,
 *  - one retry when the request fails,
 *  - a stale cached list as a last resort,
 *  - one request at a time per seed, even when two places ask together.
 *
 * It never invents tracks: when nothing real is available it returns an empty list.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { Track } from '@/lib/metrolist/types';
import { getTrackCache, type TrackCache } from './trackCache';

const RETRY_DELAY_MS = 800;

export interface RadioResult {
  tracks: Track[];
  /**
   * cache: a list younger than 24 h, no request made.
   * network: freshly requested.
   * stale: the request failed, an older cached list was used.
   * none: nothing available.
   */
  from: 'cache' | 'network' | 'stale' | 'none';
}

export interface FetchRadioOptions {
  fetchImpl?: typeof fetch;
  cache?: TrackCache;
  retryDelayMs?: number;
  now?: () => number;
}

function isTrack(x: unknown): x is Track {
  const t = x as Track;
  return !!t && typeof t.videoId === 'string' && t.videoId.length > 0 && typeof t.title === 'string';
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** null: the request failed. []: the server answered with no tracks. */
async function request(seedId: string, region: string, doFetch: typeof fetch): Promise<Track[] | null> {
  try {
    const res = await doFetch(
      `/api/music/up-next?videoId=${encodeURIComponent(seedId)}&gl=${encodeURIComponent(region)}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { tracks?: unknown };
    if (!Array.isArray(data.tracks)) return null;
    return data.tracks.filter(isTrack);
  } catch {
    return null;
  }
}

async function load(seed: Track, region: string, opts: FetchRadioOptions): Promise<RadioResult> {
  const cache = opts.cache ?? getTrackCache();
  const now = opts.now ?? Date.now;

  const fresh = cache.getRadio(seed.videoId, { now: now() });
  if (fresh) return { tracks: fresh, from: 'cache' };

  const doFetch = opts.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  let tracks = await request(seed.videoId, region, doFetch);
  if (tracks === null) {
    await sleep(opts.retryDelayMs ?? RETRY_DELAY_MS);
    tracks = await request(seed.videoId, region, doFetch);
  }

  if (tracks && tracks.length > 0) {
    cache.recordRadio(seed, tracks, now());
    return { tracks, from: 'network' };
  }

  const stale = cache.getRadio(seed.videoId, { now: now(), allowStale: true });
  if (stale) return { tracks: stale, from: 'stale' };
  return { tracks: [], from: 'none' };
}

const running = new Map<string, Promise<RadioResult>>();

export function fetchRadio(seed: Track, region: string, opts: FetchRadioOptions = {}): Promise<RadioResult> {
  const key = `${region}:${seed.videoId}`;
  const existing = running.get(key);
  if (existing) return existing;
  const promise = load(seed, region, opts).finally(() => running.delete(key));
  running.set(key, promise);
  return promise;
}
