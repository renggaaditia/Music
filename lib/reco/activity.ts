/**
 * Listening activity tracker (Phase 3).
 *
 * Pure functions turn what the player does into ActivityEvents:
 * play, complete, skip, repeat, like, unlike, playlist_add, search.
 * A small store keeps the log on the phone (localStorage), capped and
 * saved in batches so playback never waits on storage.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { Track } from '@/lib/metrolist/types';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import type { ActivityEvent, ArtistKey, PlaySource } from './types';

export const ACTIVITY_KEY = 'rmusic_activity_v1';

/** YouTube artist id when known, otherwise the lower-cased name. */
export function artistKeysOf(track: Pick<Track, 'artists' | 'artist'>): ArtistKey[] {
  const keys = (track.artists || [])
    .map((a) => (a.artistId ? a.artistId : a.name ? `name:${a.name.trim().toLowerCase()}` : ''))
    .filter(Boolean);
  if (keys.length > 0) return Array.from(new Set(keys));
  const fallback = (track.artist || '').trim().toLowerCase();
  return fallback ? [`name:${fallback}`] : [];
}

/** Why the previous track stopped playing. */
export type EndReason =
  | 'ended' // reached the end by itself
  | 'user' // the user picked another track, pressed next/previous
  | 'error' // track unavailable, skipped automatically (not the user's taste)
  | 'none'; // nothing known (app closed, first track)

/** One listening session: the time between a track starting and the next one starting. */
export interface ListeningSession {
  v: string;
  a: ArtistKey[];
  src: PlaySource;
  startedAt: number;
  /** Furthest playback position reached, seconds. */
  maxPosSec: number;
  /** Track length in seconds, null when unknown. */
  durationSec: number | null;
  /** True once a `complete` event was emitted for this session. */
  completed: boolean;
  /** The label the track was found under (a Vibes card, a mood chip), when it has one. */
  ctx?: string;
}

/** Last time each track started, used to spot repeats. */
function lastPlayAt(log: ActivityEvent[], videoId: string): number | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    if (e.type === 'play' && e.v === videoId) return e.t;
  }
  return null;
}

/**
 * A new track starts. Returns the new session and the events to record:
 * `play`, plus `repeat` when the same track started again shortly after.
 */
export function startSession(
  track: Track,
  src: PlaySource,
  log: ActivityEvent[],
  now: number,
  config: RecoConfig = DEFAULT_RECO_CONFIG,
  ctx?: string
): { session: ListeningSession; events: ActivityEvent[] } {
  const a = artistKeysOf(track);
  const label = ctx ? { ctx } : {};
  const events: ActivityEvent[] = [{ t: now, type: 'play', v: track.videoId, a, src, ...label }];
  const prev = lastPlayAt(log, track.videoId);
  if (prev !== null && now - prev <= config.playOutcome.repeatWindowMs) {
    events.push({ t: now, type: 'repeat', v: track.videoId, a, src, ...label });
  }
  return {
    session: {
      v: track.videoId,
      a,
      src,
      startedAt: now,
      maxPosSec: 0,
      durationSec: track.duration && track.duration > 0 ? track.duration : null,
      completed: false,
      ...label,
    },
    events,
  };
}

/**
 * Playback position moved. Emits `complete` once, when the listened share
 * crosses the complete ratio, so a finished song counts even if the app is
 * closed before the next track starts.
 */
export function updateProgress(
  session: ListeningSession,
  posSec: number,
  durationSec: number | null,
  now: number,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): { session: ListeningSession; events: ActivityEvent[] } {
  if (!Number.isFinite(posSec) || posSec < 0) return { session, events: [] };
  const dur = durationSec && durationSec > 0 ? durationSec : session.durationSec;
  const next: ListeningSession = {
    ...session,
    maxPosSec: Math.max(session.maxPosSec, posSec),
    durationSec: dur,
  };
  if (!next.completed && dur && next.maxPosSec / dur >= config.playOutcome.completeRatio) {
    next.completed = true;
    return { session: next, events: [completeEvent(next, now)] };
  }
  return { session: next, events: [] };
}

function completeEvent(s: ListeningSession, now: number): ActivityEvent {
  return {
    t: now,
    type: 'complete',
    v: s.v,
    a: s.a,
    src: s.src,
    ms: Math.round(s.maxPosSec * 1000),
    ...(s.ctx ? { ctx: s.ctx } : {}),
  };
}

/**
 * The session ends. Returns the outcome event, if any:
 * - `complete` when it ended by itself and was not counted yet,
 * - `skip` when the user moved on early (under 30 s or under half the track),
 * - nothing for automatic error skips, unknown endings, or a partial listen
 *   past the skip limits (neutral: neither liked nor disliked).
 */
export function endSession(
  session: ListeningSession,
  reason: EndReason,
  now: number,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): ActivityEvent[] {
  if (session.completed) return [];
  if (reason === 'ended') return [completeEvent(session, now)];
  if (reason !== 'user') return [];

  const listenedMs = session.maxPosSec * 1000;
  const ratio = session.durationSec ? session.maxPosSec / session.durationSec : null;
  const early =
    listenedMs < config.playOutcome.skipMaxMs ||
    (ratio !== null && ratio < config.playOutcome.skipMaxRatio);
  if (!early) return [];
  return [
    {
      t: now,
      type: 'skip',
      v: session.v,
      a: session.a,
      src: session.src,
      ms: Math.round(listenedMs),
      ...(session.ctx ? { ctx: session.ctx } : {}),
    },
  ];
}

/** Event for a like toggle, a playlist add, or a search. */
export function simpleEvent(
  type: 'like' | 'unlike' | 'playlist_add',
  track: Track,
  now: number
): ActivityEvent {
  return { t: now, type, v: track.videoId, a: artistKeysOf(track) };
}

export function searchEvent(query: string, now: number): ActivityEvent | null {
  const q = query.trim().slice(0, 120);
  return q ? { t: now, type: 'search', q } : null;
}

/** Appends events, keeping only the newest `limit`. */
export function appendEvents(
  log: ActivityEvent[],
  events: ActivityEvent[],
  limit = DEFAULT_RECO_CONFIG.limits.activityEvents
): ActivityEvent[] {
  if (events.length === 0) return log;
  const merged = log.concat(events);
  return merged.length > limit ? merged.slice(merged.length - limit) : merged;
}

/** Keeps only well-formed events (for loading and restoring backups). */
export function sanitizeLog(raw: unknown, limit = DEFAULT_RECO_CONFIG.limits.activityEvents): ActivityEvent[] {
  if (!Array.isArray(raw)) return [];
  const types = new Set(['play', 'complete', 'skip', 'repeat', 'like', 'unlike', 'playlist_add', 'search']);
  const clean = raw.filter(
    (e): e is ActivityEvent =>
      !!e &&
      typeof e === 'object' &&
      typeof (e as ActivityEvent).t === 'number' &&
      types.has((e as ActivityEvent).type) &&
      ((e as ActivityEvent).type === 'search' || typeof (e as ActivityEvent).v === 'string')
  );
  clean.sort((x, y) => x.t - y.t);
  return clean.length > limit ? clean.slice(clean.length - limit) : clean;
}

/* ------------------------------------------------------------------------- */
/* Store: one in-memory log per app session, saved in batches.               */
/* ------------------------------------------------------------------------- */

const SAVE_DELAY_MS = 1500;

let memoryLog: ActivityEvent[] | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let unloadHooked = false;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function getActivityLog(): ActivityEvent[] {
  if (memoryLog) return memoryLog;
  const ls = storage();
  let parsed: unknown = [];
  try {
    parsed = ls ? JSON.parse(ls.getItem(ACTIVITY_KEY) || '[]') : [];
  } catch {
    parsed = [];
  }
  memoryLog = sanitizeLog(parsed);
  return memoryLog;
}

export function flushActivityLog(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const ls = storage();
  if (!ls || !memoryLog) return;
  try {
    ls.setItem(ACTIVITY_KEY, JSON.stringify(memoryLog));
  } catch {
    // Storage full: keep the newest half and try once more
    memoryLog = memoryLog.slice(Math.floor(memoryLog.length / 2));
    try {
      ls.setItem(ACTIVITY_KEY, JSON.stringify(memoryLog));
    } catch {
      // give up quietly; the in-memory log still works this session
    }
  }
}

function scheduleSave() {
  if (typeof window === 'undefined') return;
  if (!unloadHooked) {
    unloadHooked = true;
    window.addEventListener('pagehide', flushActivityLog);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushActivityLog();
    });
  }
  if (saveTimer) return;
  saveTimer = setTimeout(flushActivityLog, SAVE_DELAY_MS);
}

export function recordActivity(events: ActivityEvent[]): void {
  if (events.length === 0) return;
  memoryLog = appendEvents(getActivityLog(), events);
  scheduleSave();
}

export function replaceActivityLog(events: ActivityEvent[]): void {
  memoryLog = sanitizeLog(events);
  flushActivityLog();
}

export function clearActivityLog(): void {
  memoryLog = [];
  flushActivityLog();
}
