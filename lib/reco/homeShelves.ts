/**
 * Beranda shelf "Rekomendasi untukmu" (Phase 7).
 *
 * The same candidates and the same five-factor score as the smart queue, for a
 * page the user looks at instead of a queue that fills itself:
 *
 *  - No random draw. The shelf is the best-scored songs in order, so it looks
 *    the same on every visit until the listening history, the favourites or the
 *    cached data change.
 *  - Never what the page shows elsewhere (the other shelves and the quick
 *    access grid), nor another version of those songs.
 *  - Never what was played or skipped lately (antiRepeat.ts), and no song that
 *    is let back in because the list ran dry: a short shelf stays short.
 *  - Hidden when it would hold fewer than `homeShelf.minTracks` songs. A new
 *    user, or one whose cache is still empty, sees no shelf rather than a
 *    made-up one.
 *
 * Every song comes from data already on the phone: radio lists YouTube Music
 * gave for songs the user played (older lists are fine here), and songs cached
 * from searches, charts and the home feed that match the favourite artists.
 * Nothing is requested, nothing is invented.
 *
 * `buildRecommendedShelf` is pure. `recommendedForHome` gathers its inputs from
 * the stores on the phone.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { PlayEvent, Track } from '@/lib/metrolist/types';
import { recentFromHistory, screenCandidates, skipsFromProfile, spaceArtists } from './antiRepeat';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { getProfile, topTracks } from './profile';
import { rankCandidates, type ScoreContext } from './score';
import { gatherCandidates, takeDiverse, type RadioSource } from './smartQueue';
import { buildMeta, getTrackCache } from './trackCache';
import type { ScoredCandidate, TasteProfile, TrackMeta } from './types';

export interface HomeShelfInput {
  now: number;
  profile: TasteProfile;
  history: readonly PlayEvent[];
  /** Radio lists of songs the user played or loves, cached ones only; stale lists are fine. */
  radios: readonly RadioSource[];
  /** Every cached track with what is known about it, for songs found next to favourite artists. */
  pool: readonly TrackMeta[];
  /** What is cached about a track, or a bare entry built from the track itself. */
  metaOf: (track: Track) => TrackMeta;
  /** The "hide videos" setting. */
  hideVideos: boolean;
  /** Songs the page already shows elsewhere. The shelf leaves them out, and other versions of them. */
  shown: readonly Track[];
  limit?: number;
  config?: RecoConfig;
}

/**
 * The songs of the shelf, best first, or an empty list when there are fewer
 * than `homeShelf.minTracks`.
 */
export function buildRecommendedShelf(input: HomeShelfInput): ScoredCandidate[] {
  const config = input.config ?? DEFAULT_RECO_CONFIG;
  const { now, profile, history } = input;
  const limit = input.limit ?? config.homeShelf.limit;

  const entries = gatherCandidates(input, config);
  const origin = new Map(entries.map((e) => [e.track.videoId, e.origin] as const));

  // minKeep 0: songs played a while ago are never let back in to fill the shelf
  const screened = screenCandidates(
    entries.map((e) => e.track),
    {
      now,
      queue: input.shown,
      recent: recentFromHistory(history),
      skipped: skipsFromProfile(profile, history, now, config),
      config,
    },
    { minKeep: 0 }
  );
  if (screened.length === 0) return [];

  // What the genre and context factors compare with: the songs played last, newest first
  const lately: Track[] = [];
  for (const item of recentFromHistory(history)) {
    if (lately.some((t) => t.videoId === item.track.videoId)) continue;
    lately.push(item.track);
    if (lately.length >= config.scoring.recentWeights.length) break;
  }
  const lastPlayed = new Map(history.map((h) => [h.track.videoId, h.lastPlayedAt] as const));
  const context: ScoreContext = {
    now,
    profile,
    config,
    current: lately.length > 0 ? input.metaOf(lately[0]) : null,
    recent: lately.map(input.metaOf),
    playedAt: (id) => lastPlayed.get(id),
  };
  const ranked = rankCandidates(
    screened.map((track) => ({ meta: input.metaOf(track), origin: origin.get(track.videoId) ?? 'radio' })),
    context
  );

  const chosen = takeDiverse(ranked, limit, config.antiRepeat.artistMaxPer10);
  if (chosen.length < config.homeShelf.minTracks) return [];

  const byId = new Map(chosen.map((c) => [c.track.videoId, c] as const));
  return spaceArtists(
    chosen.map((c) => c.track),
    [],
    config
  ).map((t) => byId.get(t.videoId) as ScoredCandidate);
}

/**
 * The shelf for the page as it is now, from the stores on the phone (taste
 * profile, track cache). `shown` are the songs the page shows elsewhere.
 */
export function recommendedForHome(args: {
  history: readonly PlayEvent[];
  shown: readonly Track[];
  hideVideos: boolean;
  now?: number;
}): Track[] {
  // No listening history, no shelf. This also keeps the first render, before the history is
  // loaded, the same on the server and in the browser.
  if (args.history.length === 0) return [];
  const now = args.now ?? Date.now();
  const config = DEFAULT_RECO_CONFIG;
  const { recentSeeds, favouriteSeeds } = config.homeShelf;
  const cache = getTrackCache();
  const profile = getProfile();
  const { history } = args;

  // Songs whose cached radio lists feed the shelf: played last, then best loved
  const known = new Map(history.map((h) => [h.track.videoId, h.track] as const));
  const seeds = new Map<string, Track>();
  for (const event of [...history].sort((a, b) => b.lastPlayedAt - a.lastPlayedAt).slice(0, recentSeeds)) {
    seeds.set(event.track.videoId, event.track);
  }
  for (const { videoId } of topTracks(profile, now, favouriteSeeds, config)) {
    const track = known.get(videoId) ?? cache.get(videoId)?.track;
    if (track && !seeds.has(videoId)) seeds.set(videoId, track);
  }
  const radios: RadioSource[] = [...seeds.values()].map((seed) => ({
    seed,
    tracks: cache.getRadio(seed.videoId, { now, allowStale: true }) ?? [],
  }));

  return buildRecommendedShelf({
    now,
    profile,
    history,
    radios,
    pool: cache.all(),
    metaOf: (track) => cache.get(track.videoId) ?? buildMeta(track, now),
    hideVideos: args.hideVideos,
    shown: args.shown,
    config,
  }).map((c) => c.track);
}
