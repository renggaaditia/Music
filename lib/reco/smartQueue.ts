/**
 * Smart Queue (Phase 7): which songs to add when the queue runs low.
 *
 * Pure: everything it needs is passed in. The player asks YouTube's radio
 * (radio.ts, cached for 24 hours) and hands the lists over, so this file never
 * fetches, stores or invents anything.
 *
 *  1. Candidates: the radio of the playing track and of the tracks before it
 *     (only lists that are already cached), then the songs of the favourite
 *     artists and the songs that showed up next to them in radio lists. At most
 *     `maxCandidates`.
 *  2. Screen: nothing already in the queue, nothing played or skipped lately,
 *     no other version of those, no videos when they are hidden (antiRepeat.ts).
 *  3. Score every candidate with the five factors (score.ts).
 *  4. Pick `addCount` by weighted random sampling, exp(score / temperature),
 *     with at most `artistMaxPer10` songs per artist, then spread the artists
 *     after the end of the queue.
 *
 * With no history and no cached data the candidates are just the radio lists,
 * every score is 0 and the pick is a random draw from them. The result never
 * holds a track that was not passed in.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { PlayEvent, Track } from '@/lib/metrolist/types';
import { artistKeysOf } from './activity';
import { recentFromHistory, screenCandidates, skipsFromProfile, spaceArtists } from './antiRepeat';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { topArtists } from './profile';
import { rankCandidates, type ScoreContext } from './score';
import { weightOf, weightedOrder, type Rng } from './shuffle';
import type { ScoredCandidate, TasteProfile, TrackMeta } from './types';

/** A radio list and the track it was requested for. */
export interface RadioSource {
  seed: Track;
  tracks: readonly Track[];
}

export interface SmartQueueInput {
  now: number;
  /** The playing track, or null. */
  current: Track | null;
  /** The whole queue in play order: played, playing and waiting. */
  queue: readonly Track[];
  /** Radio lists to draw from. The playing track's own list comes first. */
  radios: readonly RadioSource[];
  /** Every cached track with what is known about it, for songs found next to favourite artists. */
  pool: readonly TrackMeta[];
  /** What is cached about a track, or a bare entry built from the track itself. */
  metaOf: (track: Track) => TrackMeta;
  profile: TasteProfile;
  history: readonly PlayEvent[];
  /** Tracks heard before the playing one, newest first. */
  lately: readonly Track[];
  /** The "hide videos" setting. */
  hideVideos: boolean;
  rng?: Rng;
  config?: RecoConfig;
}

export interface SmartQueueResult {
  /** The songs to add, in the order to add them. */
  picks: ScoredCandidate[];
  counts: {
    /** Gathered before screening. */
    candidates: number;
    /** Left after screening. */
    screened: number;
    picked: number;
  };
}

type Origin = ScoredCandidate['origin'];

/** A candidate and where it came from. */
export interface CandidateEntry {
  track: Track;
  origin: Origin;
}

/** What gathering candidates needs. SmartQueueInput holds all of it. */
export type CandidateSources = Pick<SmartQueueInput, 'now' | 'profile' | 'radios' | 'pool' | 'hideVideos'>;

/**
 * Songs of the favourite artists, then songs that appeared next to those in
 * radio lists, strongest first. Only what the cache already holds.
 */
function favouriteEntries(input: CandidateSources, config: RecoConfig): CandidateEntry[] {
  const { now, profile, pool } = input;
  const favourites = new Set(
    topArtists(profile, now, config.smartQueue.favoriteArtists, config).map((a) => a.artist)
  );
  if (favourites.size === 0 || pool.length === 0) return [];

  const byId = new Map(pool.map((m) => [m.track.videoId, m] as const));
  const found = new Map<string, { track: Track; strength: number; origin: Origin }>();
  const add = (meta: TrackMeta, strength: number, origin: Origin) => {
    const have = found.get(meta.track.videoId);
    if (have) {
      have.strength += strength;
      if (origin === 'profile') have.origin = 'profile';
      return;
    }
    found.set(meta.track.videoId, { track: meta.track, strength, origin });
  };

  for (const meta of pool) {
    if (!meta.artistKeys.some((k) => favourites.has(k))) continue;
    add(meta, 1, 'profile');
    for (const [id, times] of Object.entries(meta.co)) {
      const neighbour = byId.get(id);
      if (neighbour) add(neighbour, times, 'co_occurrence');
    }
  }
  return [...found.values()]
    .sort((a, b) => b.strength - a.strength)
    .map((f) => ({ track: f.track, origin: f.origin }));
}

/**
 * The candidates, before screening: the songs of the radio lists first, then
 * the songs of the favourite artists and their neighbours. No duplicates, no
 * videos when they are hidden, at most `maxCandidates`.
 */
export function gatherCandidates(input: CandidateSources, config: RecoConfig): CandidateEntry[] {
  const seen = new Set<string>();
  const out: CandidateEntry[] = [];
  const add = (track: Track, origin: Origin) => {
    if (!track || !track.videoId || seen.has(track.videoId)) return;
    if (input.hideVideos && track.type === 'VIDEO') return;
    seen.add(track.videoId);
    out.push({ track, origin });
  };
  for (const radio of input.radios) for (const track of radio.tracks) add(track, 'radio');
  for (const entry of favouriteEntries(input, config)) add(entry.track, entry.origin);
  return out.slice(0, config.smartQueue.maxCandidates);
}

/**
 * The first `count` of `ordered`, skipping songs by an artist that already has
 * `maxPerArtist` songs among the picks. When too few other songs exist, the
 * skipped ones fill the rest in their order.
 */
export function takeDiverse(ordered: readonly ScoredCandidate[], count: number, maxPerArtist: number): ScoredCandidate[] {
  const taken: ScoredCandidate[] = [];
  const skipped: ScoredCandidate[] = [];
  const perArtist = new Map<string, number>();
  for (const candidate of ordered) {
    if (taken.length >= count) break;
    const keys = artistKeysOf(candidate.track);
    if (keys.some((k) => (perArtist.get(k) ?? 0) >= maxPerArtist)) {
      skipped.push(candidate);
      continue;
    }
    taken.push(candidate);
    for (const k of keys) perArtist.set(k, (perArtist.get(k) ?? 0) + 1);
  }
  for (const candidate of skipped) {
    if (taken.length >= count) break;
    taken.push(candidate);
  }
  return taken;
}

export function pickRecommendations(input: SmartQueueInput): SmartQueueResult {
  const config = input.config ?? DEFAULT_RECO_CONFIG;
  const rng = input.rng ?? Math.random;
  const { now, profile, history, queue, current } = input;
  const settings = config.smartQueue;

  const entries = gatherCandidates(input, config);
  const origin = new Map(entries.map((e) => [e.track.videoId, e.origin] as const));

  const screened = screenCandidates(
    entries.map((e) => e.track),
    {
      now,
      queue,
      recent: recentFromHistory(history),
      skipped: skipsFromProfile(profile, history, now, config),
      config,
    }
  );

  // What the genre factor compares with: the playing track and the ones before it, newest first
  const lately: Track[] = [];
  for (const track of [current, ...input.lately]) {
    if (!track || lately.some((t) => t.videoId === track.videoId)) continue;
    lately.push(track);
    if (lately.length >= config.scoring.recentWeights.length) break;
  }
  const lastPlayed = new Map(history.map((h) => [h.track.videoId, h.lastPlayedAt] as const));
  const context: ScoreContext = {
    now,
    profile,
    config,
    current: current ? input.metaOf(current) : null,
    recent: lately.map(input.metaOf),
    playedAt: (id) => lastPlayed.get(id),
  };
  const ranked = rankCandidates(
    screened.map((track) => ({ meta: input.metaOf(track), origin: origin.get(track.videoId) ?? 'radio' })),
    context
  );

  const sampled = weightedOrder(ranked, (c) => weightOf(c.score, settings.temperature), rng);
  const chosen = takeDiverse(sampled, settings.addCount, config.antiRepeat.artistMaxPer10);
  const byId = new Map(chosen.map((c) => [c.track.videoId, c] as const));
  const picks = spaceArtists(
    chosen.map((c) => c.track),
    queue.slice(-9),
    config
  ).map((t) => byId.get(t.videoId) as ScoredCandidate);

  return { picks, counts: { candidates: entries.length, screened: screened.length, picked: picks.length } };
}
