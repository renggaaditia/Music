/**
 * Recommendation history (Phase 7): the songs the smart queue added, and what
 * happened to each one.
 *
 * One record per recommendation: when it was added, where the candidate came
 * from, and the outcome once there is one. The outcome only moves forward:
 * nothing, then played, then completed or skipped. It comes from the listening
 * log's own events, only for plays whose source is `recommendation`, so a song
 * the user picked by hand is never counted for the engine.
 *
 * Kept on the phone (localStorage), newest 1000 records, saved in batches.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import { DEFAULT_RECO_CONFIG } from './config';
import type { ActivityEvent, RecommendationRecord, ScoredCandidate } from './types';

export const REC_HISTORY_KEY = 'rmusic_rec_history_v1';

type Outcome = NonNullable<RecommendationRecord['outcome']>;

const ORIGINS: ReadonlySet<string> = new Set<ScoredCandidate['origin']>(['radio', 'co_occurrence', 'profile', 'home']);
const OUTCOMES: ReadonlySet<string> = new Set<Outcome>(['played', 'completed', 'skipped']);

const OUTCOME_OF_EVENT: Partial<Record<ActivityEvent['type'], Outcome>> = {
  play: 'played',
  complete: 'completed',
  skip: 'skipped',
};

/** Keeps only well-formed records, oldest first, at most `limit` (for loading and restoring backups). */
export function sanitizeRecHistory(raw: unknown, limit = DEFAULT_RECO_CONFIG.limits.recHistory): RecommendationRecord[] {
  if (!Array.isArray(raw)) return [];
  const clean = raw.filter(
    (r): r is RecommendationRecord =>
      !!r &&
      typeof r === 'object' &&
      typeof (r as RecommendationRecord).t === 'number' &&
      typeof (r as RecommendationRecord).v === 'string' &&
      (r as RecommendationRecord).v.length > 0 &&
      ORIGINS.has((r as RecommendationRecord).origin) &&
      ((r as RecommendationRecord).outcome === undefined || OUTCOMES.has((r as RecommendationRecord).outcome as string))
  );
  clean.sort((a, b) => a.t - b.t);
  return clean.length > limit ? clean.slice(clean.length - limit) : clean;
}

/** The list with one new record per pick, newest last, cut to the newest `limit`. */
export function addRecommended(
  list: readonly RecommendationRecord[],
  picks: ReadonlyArray<Pick<ScoredCandidate, 'origin'> & { track: { videoId: string } }>,
  now: number,
  limit = DEFAULT_RECO_CONFIG.limits.recHistory
): RecommendationRecord[] {
  const next = [...list, ...picks.map((p) => ({ t: now, v: p.track.videoId, origin: p.origin }))];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/**
 * Sets the outcome of the newest record of `videoId`. A record that already
 * ended (completed or skipped) stays as it is, so playing the song again later
 * does not rewrite it. Returns the same list when nothing changes.
 */
export function withOutcome(
  list: readonly RecommendationRecord[],
  videoId: string,
  outcome: Outcome
): readonly RecommendationRecord[] {
  for (let i = list.length - 1; i >= 0; i--) {
    const record = list[i];
    if (record.v !== videoId) continue;
    if (record.outcome === 'completed' || record.outcome === 'skipped' || record.outcome === outcome) return list;
    const next = list.slice();
    next[i] = { ...record, outcome };
    return next;
  }
  return list;
}

/** Applies the play, complete and skip events whose source is `recommendation`, oldest first. */
export function applyOutcomes(
  list: readonly RecommendationRecord[],
  events: readonly ActivityEvent[]
): readonly RecommendationRecord[] {
  let next = list;
  for (const e of events) {
    const outcome = OUTCOME_OF_EVENT[e.type];
    if (!outcome || !e.v || e.src !== 'recommendation') continue;
    next = withOutcome(next, e.v, outcome);
  }
  return next;
}

/* ------------------------------------------------------------------------- */
/* Store: one in-memory list per app session, saved in batches.               */
/* ------------------------------------------------------------------------- */

const SAVE_DELAY_MS = 1500;

let memory: RecommendationRecord[] | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let unloadHooked = false;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function getRecHistory(): readonly RecommendationRecord[] {
  if (memory) return memory;
  let parsed: unknown = [];
  try {
    parsed = JSON.parse(storage()?.getItem(REC_HISTORY_KEY) || '[]');
  } catch {
    parsed = [];
  }
  memory = sanitizeRecHistory(parsed);
  return memory;
}

export function flushRecHistory(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const ls = storage();
  if (!ls || !memory) return;
  try {
    ls.setItem(REC_HISTORY_KEY, JSON.stringify(memory));
  } catch {
    // Storage is full: keep the newer half and try once more
    memory = memory.slice(Math.floor(memory.length / 2));
    try {
      ls.setItem(REC_HISTORY_KEY, JSON.stringify(memory));
    } catch {
      // give up quietly; the in-memory list still works this session
    }
  }
}

function scheduleSave(): void {
  if (typeof window === 'undefined') return;
  if (!unloadHooked) {
    unloadHooked = true;
    window.addEventListener('pagehide', flushRecHistory);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushRecHistory();
    });
  }
  if (saveTimer) return;
  saveTimer = setTimeout(flushRecHistory, SAVE_DELAY_MS);
}

/** The smart queue just added these songs. */
export function recordRecommended(
  picks: ReadonlyArray<Pick<ScoredCandidate, 'origin'> & { track: { videoId: string } }>,
  now: number = Date.now()
): void {
  if (picks.length === 0) return;
  memory = addRecommended(getRecHistory(), picks, now);
  scheduleSave();
}

/** Listening events just recorded: updates the outcome of songs the smart queue added. */
export function recordRecommendationOutcomes(events: readonly ActivityEvent[]): void {
  const before = getRecHistory();
  const after = applyOutcomes(before, events);
  if (after === before) return;
  memory = after as RecommendationRecord[];
  scheduleSave();
}

export function replaceRecHistory(records: unknown): void {
  memory = sanitizeRecHistory(records);
  flushRecHistory();
}

export function clearRecHistory(): void {
  memory = [];
  flushRecHistory();
}
