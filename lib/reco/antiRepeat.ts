/**
 * Anti-repeat (Phase 6).
 *
 * Keeps the queue from coming back to songs the user has just heard, which is
 * what made YouTube radio play another version of the same song:
 *
 *  - filterRepeats  drops candidates that are already in the queue, are another
 *                   version of a song in the queue, were played lately (50 last
 *                   tracks or 6 hours), were skipped in the last 24 hours, or
 *                   repeat an earlier candidate.
 *  - spaceArtists   reorders new tracks so the same artist is not bunched up.
 *  - screenRadio    both of the above for a radio continuation, with a safety
 *                   net so playback never runs dry.
 *
 * Nothing here invents tracks, and nothing already in the queue is moved: the
 * songs the user picked or inserted keep their place.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { PlayEvent, Track } from '@/lib/metrolist/types';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { isSameSong, songKey } from './similarity';
import type { TasteProfile } from './types';

/** A track and the moment it was played. */
export interface PlayRef {
  track: Track;
  /** epoch ms */
  at: number;
}

/** A track the user skipped. The track itself is known only while it is still in the play history. */
export interface SkipRef {
  videoId: string;
  track?: Track;
  /** epoch ms */
  at: number;
}

export interface RepeatContext {
  now: number;
  /** Everything already in the queue: played, playing and waiting. */
  queue: readonly Track[];
  /** Recent plays, newest first. */
  recent?: readonly PlayRef[];
  /** Skips, in any order. */
  skipped?: readonly SkipRef[];
  config?: RecoConfig;
}

export type DropReason =
  | 'in_queue' // the very same video is in the queue
  | 'same_song_in_queue' // another version of a song in the queue
  | 'recent_skip' // skipped lately (this video or another version of it)
  | 'recent_play' // played lately
  | 'same_song_recent' // another version of a song played lately
  | 'duplicate'; // repeats an earlier candidate

/** Reasons that may be set aside when nothing else is left (see screenRadio). */
const SOFT_REASONS: ReadonlySet<DropReason> = new Set<DropReason>(['recent_play', 'same_song_recent']);

export interface Dropped {
  track: Track;
  reason: DropReason;
}

export interface RepeatResult {
  kept: Track[];
  dropped: Dropped[];
}

/* ------------------------------------------------------------------------- */
/* Lookup of songs                                                           */
/* ------------------------------------------------------------------------- */

/** Finds a track by video id, or finds another version of the same song. */
class SongIndex {
  private ids = new Set<string>();
  private byCore = new Map<string, Track[]>();

  constructor(tracks: Iterable<Track> = []) {
    for (const t of tracks) this.add(t);
  }

  add(track: Track): void {
    this.ids.add(track.videoId);
    const core = songKey(track).core;
    if (!core) return;
    const list = this.byCore.get(core);
    if (list) list.push(track);
    else this.byCore.set(core, [track]);
  }

  hasId(videoId: string): boolean {
    return this.ids.has(videoId);
  }

  /** Another upload of the same song (never true just because the video is the same). */
  hasVersionOf(track: Track): boolean {
    const core = songKey(track).core;
    if (!core) return false;
    return !!this.byCore.get(core)?.some((k) => isSameSong(k, track));
  }

  has(track: Track): boolean {
    return this.hasId(track.videoId) || this.hasVersionOf(track);
  }
}

/** The plays that count as "lately": the newest N, plus everything inside the time window. */
function recentWindow(recent: readonly PlayRef[], now: number, config: RecoConfig): PlayRef[] {
  const { recentTrackCount, recentTrackWindowMs } = config.antiRepeat;
  return recent.filter((r, i) => i < recentTrackCount || now - r.at < recentTrackWindowMs);
}

/** Video ids that count as played lately. */
export function recentIds(
  recent: readonly PlayRef[],
  now: number,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): Set<string> {
  return new Set(recentWindow(recent, now, config).map((r) => r.track.videoId));
}

/* ------------------------------------------------------------------------- */
/* Building the inputs from what the app stores                              */
/* ------------------------------------------------------------------------- */

/** Play history (newest first as stored) as recent plays, newest first. */
export function recentFromHistory(history: readonly PlayEvent[]): PlayRef[] {
  return history.map((h) => ({ track: h.track, at: h.lastPlayedAt })).sort((a, b) => b.at - a.at);
}

/** Skips inside the cooldown, with the track attached when the history still has it. */
export function skipsFromProfile(
  profile: TasteProfile,
  history: readonly PlayEvent[],
  now: number,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): SkipRef[] {
  const cooldown = config.antiRepeat.skipCooldownMs;
  const byId = new Map(history.map((h) => [h.track.videoId, h.track] as const));
  const out: SkipRef[] = [];
  for (const [videoId, score] of Object.entries(profile.trackSkips)) {
    if (now - score.t >= cooldown) continue;
    out.push({ videoId, track: byId.get(videoId), at: score.t });
  }
  return out;
}

/* ------------------------------------------------------------------------- */
/* Filtering                                                                 */
/* ------------------------------------------------------------------------- */

/**
 * Splits candidates into the ones that may be queued and the ones that may not,
 * with the reason for each. Order is kept; the first version of a song wins.
 */
export function filterRepeats(candidates: readonly Track[], ctx: RepeatContext): RepeatResult {
  const config = ctx.config ?? DEFAULT_RECO_CONFIG;
  const queue = new SongIndex(ctx.queue);
  const recent = new SongIndex(recentWindow(ctx.recent ?? [], ctx.now, config).map((r) => r.track));

  const skippedIds = new Set<string>();
  const skipped = new SongIndex();
  for (const s of ctx.skipped ?? []) {
    if (ctx.now - s.at >= config.antiRepeat.skipCooldownMs) continue;
    skippedIds.add(s.videoId);
    if (s.track) skipped.add(s.track);
  }

  const taken = new SongIndex();
  const kept: Track[] = [];
  const dropped: Dropped[] = [];

  for (const track of candidates) {
    const reason: DropReason | null = queue.hasId(track.videoId)
      ? 'in_queue'
      : queue.hasVersionOf(track)
        ? 'same_song_in_queue'
        : skippedIds.has(track.videoId) || skipped.hasVersionOf(track)
          ? 'recent_skip'
          : recent.hasId(track.videoId)
            ? 'recent_play'
            : recent.hasVersionOf(track)
              ? 'same_song_recent'
              : taken.has(track)
                ? 'duplicate'
                : null;

    if (reason) {
      dropped.push({ track, reason });
    } else {
      taken.add(track);
      kept.push(track);
    }
  }
  return { kept, dropped };
}

/* ------------------------------------------------------------------------- */
/* Artist spacing                                                            */
/* ------------------------------------------------------------------------- */

/** Names and ids that identify the artists of a track. Two tracks share an artist when any token matches. */
function artistTokens(track: Track): string[] {
  const tokens: string[] = [];
  for (const a of songKey(track).artists) {
    if (a.name) tokens.push(`n:${a.name}`);
    if (a.id) tokens.push(`i:${a.id}`);
  }
  return tokens;
}

function shares(a: readonly string[], b: readonly string[]): boolean {
  return a.some((x) => b.includes(x));
}

/** How many of the last placed tracks already have one of these artists. */
function windowCount(tokens: readonly string[], placed: ReadonlyArray<readonly string[]>): number {
  let n = 0;
  for (const p of placed) if (shares(tokens, p)) n++;
  return n;
}

/** Positions since the nearest track of the same artist (Infinity when none is in the window). */
function distanceToArtist(tokens: readonly string[], placed: ReadonlyArray<readonly string[]>): number {
  for (let i = placed.length - 1; i >= 0; i--) {
    if (shares(tokens, placed[i])) return placed.length - i;
  }
  return Infinity;
}

/** The "10 in a row" of `artistMaxPer10`. */
const SPREAD_WINDOW = 10;

interface SpacingRule {
  /** Least positions between two songs of one artist. */
  gap: number;
  /** Most songs of one artist in any SPREAD_WINDOW in a row. */
  cap: number;
}

interface Item {
  track: Track;
  tokens: string[];
}

interface Placement {
  tracks: Track[];
  /** Positions where no track fit the rule and the least bad one was taken. */
  misses: number;
}

/**
 * Fewest positions that `count` songs of one artist need under a rule: `gap`
 * positions apart, and at most `cap` of them in any SPREAD_WINDOW in a row.
 */
function spanNeeded(count: number, rule: SpacingRule): number {
  const at: number[] = [];
  for (let i = 0; i < count; i++) {
    let p = i === 0 ? 0 : at[i - 1] + rule.gap;
    if (i >= rule.cap) p = Math.max(p, at[i - rule.cap] + SPREAD_WINDOW);
    at.push(p);
  }
  return count === 0 ? 0 : at[count - 1] + 1;
}

function spanLookup(rule: SpacingRule): (count: number) => number {
  const spans = new Map<number, number>();
  return (count) => {
    let span = spans.get(count);
    if (span === undefined) {
      span = spanNeeded(count, rule);
      spans.set(count, span);
    }
    return span;
  };
}

/** Songs per artist (by the first artist of each track). */
function countByArtist(items: readonly Item[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = item.tokens[0];
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Latest position at which each artist with more than one song left can still
 * start, from the most pressed. An artist with c songs left, in a list with
 * `room` positions left, can start no later than room - (positions c songs need).
 */
function latestStarts(
  left: ReadonlyMap<string, number>,
  room: number,
  spanOf: (count: number) => number
): Array<[string, number]> {
  const latest: Array<[string, number]> = [];
  for (const [key, count] of left) if (count > 1) latest.push([key, room - spanOf(count)]);
  return latest.sort((a, b) => a[1] - b[1]);
}

/** How many of the most pressed artists all have to start inside as many positions (0 = none). */
function tightSetSize(latest: ReadonlyArray<[string, number]>): number {
  for (let k = 0; k < latest.length; k++) if (latest[k][1] <= k) return k + 1;
  return 0;
}

/** More artists have to start early than there are early positions: the rule cannot be met. */
function isImpossible(latest: ReadonlyArray<[string, number]>): boolean {
  return latest.some(([, start], k) => start < k);
}

/**
 * The rules to try, strictest first: the configured one, then more songs per 10
 * allowed, then a shorter gap, never below "not twice in a row".
 */
function spacingRules(config: RecoConfig): SpacingRule[] {
  const wantedGap = Math.max(1, config.antiRepeat.artistMinGap);
  const wantedCap = Math.max(1, config.antiRepeat.artistMaxPer10);
  const rules: SpacingRule[] = [];
  for (let gap = wantedGap; gap >= Math.min(2, wantedGap); gap--) {
    for (let cap = wantedCap; cap <= Math.max(wantedCap, SPREAD_WINDOW); cap++) rules.push({ gap, cap });
  }
  return rules;
}

/** One greedy pass under one rule. Stable: each position takes the first track that fits. */
function placeAll(items: readonly Item[], before: ReadonlyArray<readonly string[]>, rule: SpacingRule): Placement {
  const placed: Array<readonly string[]> = [...before];
  const remaining = [...items];
  const out: Track[] = [];
  const left = countByArtist(remaining);
  const spanOf = spanLookup(rule);
  let misses = 0;

  const fits = (tokens: readonly string[]): boolean => {
    if (tokens.length === 0) return true;
    const near = rule.gap > 1 ? placed.slice(-(rule.gap - 1)) : [];
    if (near.some((p) => shares(tokens, p))) return false;
    return windowCount(tokens, placed) < rule.cap;
  };

  while (remaining.length > 0) {
    // Artists that cannot wait any longer: nobody else may take the position.
    const latest = latestStarts(left, remaining.length, spanOf);
    const urgent = tightSetSize(latest);
    const first = urgent > 0 ? new Set(latest.slice(0, urgent).map(([key]) => key)) : null;

    let pick = -1;
    if (first) pick = remaining.findIndex((r) => first.has(r.tokens[0]) && fits(r.tokens));
    if (pick < 0) pick = remaining.findIndex((r) => fits(r.tokens));
    if (pick < 0) {
      misses++;
      let best = -Infinity;
      let bestCount = Infinity;
      pick = 0;
      remaining.forEach((r, i) => {
        const d = distanceToArtist(r.tokens, placed);
        const c = windowCount(r.tokens, placed);
        if (d > best || (d === best && c < bestCount)) {
          best = d;
          bestCount = c;
          pick = i;
        }
      });
    }

    const [chosen] = remaining.splice(pick, 1);
    const key = chosen.tokens[0];
    if (key) left.set(key, (left.get(key) ?? 1) - 1);
    out.push(chosen.track);
    placed.push(chosen.tokens);
    if (placed.length > SPREAD_WINDOW - 1) placed.shift();
  }
  return { tracks: out, misses };
}

/**
 * Reorders `tracks` so the same artist stays at least `artistMinGap` positions
 * apart and shows up at most `artistMaxPer10` times in any 10 in a row.
 * `before` are the tracks that come right before (they count, they never move).
 *
 * Greedy and stable: each position takes the first remaining track that fits,
 * so the incoming order changes only where it has to. On top of that:
 *  - an artist whose songs would no longer fit in the positions left if it
 *    waited goes first, so the list does not end with the same artist twice;
 *  - a list that cannot meet the configured rules (six songs by one artist
 *    among twelve) is held to the strictest rule it can meet: more songs per
 *    10 are allowed first, then a shorter gap, never below "not twice in a row";
 *  - when no track fits at all, the one farthest from its artist's last song
 *    goes next.
 * Nothing is dropped; a list from a single artist keeps its order.
 */
export function spaceArtists(
  tracks: readonly Track[],
  before: readonly Track[] = [],
  config: RecoConfig = DEFAULT_RECO_CONFIG
): Track[] {
  const items: Item[] = tracks.map((track) => ({ track, tokens: artistTokens(track) }));
  const beforeTokens = before.slice(-(SPREAD_WINDOW - 1)).map(artistTokens);
  const counts = countByArtist(items);
  const rules = spacingRules(config);

  let best: { run: Placement; gap: number } | null = null;
  for (const rule of rules) {
    // The gap only shortens when the counts alone prove it cannot be met.
    if (best && rule.gap < best.gap) break;
    // Cheap check on counts first; the pass itself settles the rest.
    if (isImpossible(latestStarts(counts, items.length, spanLookup(rule)))) continue;
    const run = placeAll(items, beforeTokens, rule);
    if (run.misses === 0) return run.tracks;
    if (!best || run.misses < best.run.misses) best = { run, gap: rule.gap };
  }
  return (best?.run ?? placeAll(items, beforeTokens, rules[rules.length - 1])).tracks;
}

/* ------------------------------------------------------------------------- */
/* Radio continuation                                                        */
/* ------------------------------------------------------------------------- */

export interface ScreenRadioOptions {
  /**
   * Fewer than this many tracks left after filtering: songs played a while ago
   * are let back in so the radio does not run dry. Songs in the queue, other
   * versions of them, and skipped songs never come back. Default 3.
   */
  minKeep?: number;
}

/**
 * The candidates that may join the queue, in the order they came: filtered by
 * filterRepeats, and when fewer than `minKeep` are left, songs played a while
 * ago are let back in (see ScreenRadioOptions).
 */
export function screenCandidates(
  candidates: readonly Track[],
  ctx: RepeatContext,
  opts: ScreenRadioOptions = {}
): Track[] {
  const minKeep = opts.minKeep ?? 3;
  const strict = filterRepeats(candidates, ctx);
  let kept = strict.kept;

  if (kept.length < minKeep && strict.dropped.some((d) => SOFT_REASONS.has(d.reason))) {
    const relaxed = filterRepeats(candidates, { ...ctx, recent: [] });
    const have = new Set(kept.map((t) => t.videoId));
    const extra: Track[] = [];
    for (const t of relaxed.kept) {
      if (kept.length + extra.length >= minKeep) break;
      if (!have.has(t.videoId)) extra.push(t);
    }
    if (extra.length > 0) {
      // the relaxed pass can pair a returning song with a kept version of it: keep one
      const merged = new SongIndex();
      kept = [...kept, ...extra].filter((t) => {
        if (merged.has(t)) return false;
        merged.add(t);
        return true;
      });
    }
  }
  return kept;
}

/**
 * The tracks of a radio list that may be appended to the queue, in the order
 * they should be appended: screened by screenCandidates, then spread by artist
 * after the end of the queue.
 */
export function screenRadio(
  candidates: readonly Track[],
  ctx: RepeatContext,
  opts: ScreenRadioOptions = {}
): Track[] {
  return spaceArtists(screenCandidates(candidates, ctx, opts), ctx.queue.slice(-9), ctx.config);
}
