/**
 * Track cache (Phase 5).
 *
 * Remembers, on this phone only:
 *  - metadata for tracks seen in radio lists, search and the player, with the
 *    core title and artist keys used to spot other versions of a song;
 *  - which tracks appeared together in YouTube radio lists (`co`);
 *  - the radio list of each seed track, so the same list is not requested
 *    again within 24 hours, and can still be used when a request fails.
 *
 * Nothing here is invented: every entry comes from a real response.
 * Storage key `rmusic_track_cache_v1`, saved in batches, trimmed by age.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { Track } from '@/lib/metrolist/types';
import { artistKeysOf } from './activity';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { songKey } from './similarity';
import type { RadioCacheEntry, TrackMeta } from './types';

export const TRACK_CACHE_KEY = 'rmusic_track_cache_v1';

/** Radio partners kept per track (strongest first). */
export const CO_MAX = 30;
const RADIO_MAX_ENTRIES = 300;
const RADIO_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** After trimming, the cache keeps this share of its limit so it does not trim on every insert. */
const TRIM_TO = 0.9;
const DEFAULT_SAVE_DELAY_MS = 2000;

/** The label a track was found under most often (the first one on a tie), or undefined. */
export function topTag(meta: Pick<TrackMeta, 'tags'> | undefined): string | undefined {
  if (!meta) return undefined;
  let best: string | undefined;
  let most = 0;
  for (const [tag, count] of Object.entries(meta.tags)) {
    if (count > most) {
      best = tag;
      most = count;
    }
  }
  return best;
}

/** Track with the data the engine derives from it. */
export function buildMeta(track: Track, now: number): TrackMeta {
  return {
    track,
    core: songKey(track).core,
    artistKeys: artistKeysOf(track),
    tags: {},
    co: {},
    seenAt: now,
  };
}

interface PersistedMeta {
  track: Track;
  tags?: Record<string, number>;
  co?: Record<string, number>;
  seenAt: number;
}

interface PersistedCache {
  version: 1;
  metas: Record<string, PersistedMeta>;
  radio: Record<string, RadioCacheEntry>;
}

export interface TrackCacheOptions {
  /** Where to save. Return null to keep the cache in memory only. */
  storage?: () => Storage | null;
  config?: RecoConfig;
  /** Wait before saving after a change; 0 or less saves at once. */
  saveDelayMs?: number;
  /** Save when the page is hidden or closed (browser singleton). */
  flushOnHide?: boolean;
}

function isTrackLike(x: unknown): x is Track {
  const t = x as Track;
  return !!t && typeof t.videoId === 'string' && t.videoId.length > 0 && typeof t.title === 'string';
}

function bumpCo(co: Record<string, number>, id: string) {
  co[id] = (co[id] || 0) + 1;
}

/** Keeps the strongest CO_MAX partners; on equal counts the newer one stays. */
function trimCo(co: Record<string, number>): Record<string, number> {
  const entries = Object.entries(co);
  if (entries.length <= CO_MAX) return co;
  const kept = entries
    .reverse()
    .sort((a, b) => b[1] - a[1])
    .slice(0, CO_MAX);
  const out: Record<string, number> = {};
  for (const [k, v] of kept.reverse()) out[k] = v;
  return out;
}

export class TrackCache {
  private metas = new Map<string, TrackMeta>();
  private radio = new Map<string, RadioCacheEntry>();
  private loaded = false;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly getStorage: () => Storage | null;
  private readonly config: RecoConfig;
  private readonly saveDelayMs: number;

  constructor(opts: TrackCacheOptions = {}) {
    this.getStorage = opts.storage ?? (() => null);
    this.config = opts.config ?? DEFAULT_RECO_CONFIG;
    this.saveDelayMs = opts.saveDelayMs ?? DEFAULT_SAVE_DELAY_MS;
    if (opts.flushOnHide && typeof window !== 'undefined' && typeof document !== 'undefined') {
      window.addEventListener('pagehide', () => this.flush());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flush();
      });
    }
  }

  /* ----- reading ---------------------------------------------------------- */

  get(videoId: string): TrackMeta | undefined {
    this.ensureLoaded();
    return this.metas.get(videoId);
  }

  get size(): number {
    this.ensureLoaded();
    return this.metas.size;
  }

  /** Every cached track with what is known about it. */
  all(): TrackMeta[] {
    this.ensureLoaded();
    return [...this.metas.values()];
  }

  /**
   * Tracks of the radio list requested for `seedId`. Only a list younger than
   * the TTL (24 h) is returned, unless `allowStale` accepts an older one.
   */
  getRadio(seedId: string, opts: { now?: number; allowStale?: boolean } = {}): Track[] | null {
    this.ensureLoaded();
    const entry = this.radio.get(seedId);
    if (!entry) return null;
    const now = opts.now ?? Date.now();
    const fresh = now - entry.fetchedAt <= this.config.limits.radioCacheTtlMs;
    if (!fresh && !opts.allowStale) return null;
    const tracks: Track[] = [];
    for (const id of entry.ids) {
      const m = this.metas.get(id);
      if (m) tracks.push(m.track);
    }
    return tracks.length > 0 ? tracks : null;
  }

  /* ----- writing ---------------------------------------------------------- */

  /**
   * Remembers tracks. With `tag` (a Vibes or mood id) each track's label count
   * for that tag goes up by one.
   */
  remember(tracks: readonly Track[], opts: { tag?: string; now?: number } = {}): void {
    this.ensureLoaded();
    const now = opts.now ?? Date.now();
    const seen = new Set<string>();
    for (const t of tracks) {
      if (!isTrackLike(t) || seen.has(t.videoId)) continue;
      seen.add(t.videoId);
      const m = this.touch(t, now);
      if (opts.tag) m.tags[opts.tag] = (m.tags[opts.tag] || 0) + 1;
    }
    this.afterChange(now);
  }

  /**
   * Stores a radio list for `seed`: the list itself, and one co-appearance
   * for every pair (seed, track in the list), in both directions.
   */
  recordRadio(seed: Track, tracks: readonly Track[], now: number = Date.now()): void {
    this.ensureLoaded();
    if (!isTrackLike(seed)) return;
    const seedMeta = this.touch(seed, now);
    const ids: string[] = [];
    const seen = new Set<string>([seed.videoId]);
    for (const t of tracks) {
      if (!isTrackLike(t) || seen.has(t.videoId)) continue;
      seen.add(t.videoId);
      const m = this.touch(t, now);
      ids.push(t.videoId);
      bumpCo(seedMeta.co, t.videoId);
      bumpCo(m.co, seed.videoId);
      m.co = trimCo(m.co);
    }
    seedMeta.co = trimCo(seedMeta.co);
    if (ids.length > 0) this.radio.set(seed.videoId, { seed: seed.videoId, ids, fetchedAt: now });
    this.afterChange(now);
  }

  /** Forgets everything, in memory and on the phone. */
  clear(): void {
    this.metas.clear();
    this.radio.clear();
    this.loaded = true;
    this.dirty = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    try {
      this.getStorage()?.removeItem(TRACK_CACHE_KEY);
    } catch {
      // ignore
    }
  }

  /** Saves now if anything changed since the last save. */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.dirty) return;
    const ls = this.getStorage();
    if (!ls) return;
    try {
      ls.setItem(TRACK_CACHE_KEY, JSON.stringify(this.serialize()));
      this.dirty = false;
    } catch {
      // Storage is full: drop the older half and try once more.
      this.shrink(0.5);
      try {
        ls.setItem(TRACK_CACHE_KEY, JSON.stringify(this.serialize()));
        this.dirty = false;
      } catch {
        // give up; the cache can always be fetched again
      }
    }
  }

  /* ----- internals -------------------------------------------------------- */

  private touch(track: Track, now: number): TrackMeta {
    const existing = this.metas.get(track.videoId);
    if (existing) {
      existing.seenAt = now;
      return existing;
    }
    const meta = buildMeta(track, now);
    this.metas.set(track.videoId, meta);
    return meta;
  }

  private afterChange(now: number) {
    this.trim(now);
    this.dirty = true;
    if (this.saveDelayMs <= 0) {
      this.flush();
    } else if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.saveDelayMs);
    }
  }

  private trim(now: number) {
    const limit = this.config.limits.trackCache;
    if (this.metas.size > limit) this.dropOldest(Math.floor(limit * TRIM_TO));

    for (const [id, e] of this.radio) {
      if (now - e.fetchedAt > RADIO_MAX_AGE_MS) this.radio.delete(id);
    }
    if (this.radio.size > RADIO_MAX_ENTRIES) {
      const oldest = [...this.radio.values()].sort((a, b) => a.fetchedAt - b.fetchedAt);
      for (let i = 0; i < oldest.length - RADIO_MAX_ENTRIES; i++) this.radio.delete(oldest[i].seed);
    }
  }

  private dropOldest(keep: number) {
    const oldest = [...this.metas.values()].sort((a, b) => a.seenAt - b.seenAt);
    for (let i = 0; i < oldest.length - keep; i++) this.metas.delete(oldest[i].track.videoId);
  }

  /** Cuts the cache down to `share` of its size, oldest entries first. */
  private shrink(share: number) {
    this.dropOldest(Math.floor(this.metas.size * share));
    const oldest = [...this.radio.values()].sort((a, b) => a.fetchedAt - b.fetchedAt);
    for (let i = 0; i < Math.floor(oldest.length * (1 - share)); i++) this.radio.delete(oldest[i].seed);
  }

  private serialize(): PersistedCache {
    const metas: Record<string, PersistedMeta> = {};
    for (const [id, m] of this.metas) {
      const p: PersistedMeta = { track: m.track, seenAt: m.seenAt };
      if (Object.keys(m.tags).length > 0) p.tags = m.tags;
      if (Object.keys(m.co).length > 0) p.co = m.co;
      metas[id] = p;
    }
    const radio: Record<string, RadioCacheEntry> = {};
    for (const [id, e] of this.radio) radio[id] = e;
    return { version: 1, metas, radio };
  }

  private ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    let data: Partial<PersistedCache> | null = null;
    try {
      data = JSON.parse(this.getStorage()?.getItem(TRACK_CACHE_KEY) || 'null');
    } catch {
      data = null;
    }
    if (!data || data.version !== 1 || !data.metas || typeof data.metas !== 'object') return;

    for (const [id, p] of Object.entries(data.metas)) {
      if (!p || !isTrackLike(p.track) || p.track.videoId !== id) continue;
      const meta = buildMeta(p.track, typeof p.seenAt === 'number' ? p.seenAt : 0);
      if (p.tags && typeof p.tags === 'object') meta.tags = p.tags;
      if (p.co && typeof p.co === 'object') meta.co = p.co;
      this.metas.set(id, meta);
    }
    if (data.radio && typeof data.radio === 'object') {
      for (const [id, e] of Object.entries(data.radio)) {
        if (e && e.seed === id && Array.isArray(e.ids) && typeof e.fetchedAt === 'number') this.radio.set(id, e);
      }
    }
  }
}

/* ------------------------------------------------------------------------- */
/* The cache of this phone                                                   */
/* ------------------------------------------------------------------------- */

function browserStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

let shared: TrackCache | null = null;

export function getTrackCache(): TrackCache {
  if (!shared) shared = new TrackCache({ storage: browserStorage, flushOnHide: true });
  return shared;
}

/** Forget the cache (history cleared). */
export function clearTrackCache(): void {
  getTrackCache().clear();
}
