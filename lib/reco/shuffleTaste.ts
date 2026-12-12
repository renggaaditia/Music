/**
 * What the smart shuffle needs to know about the user (Phase 6).
 *
 * shuffle.ts only orders tracks. It is told how well each track fits, whether
 * the user already knows it, and what was heard a moment ago. This file works
 * those three out from the taste profile, the play history and the track cache.
 *
 * The fit is the score from score.ts without its discovery factor: shuffle has
 * its own mix of known and new songs, and "not played yet" says nothing about
 * whether a track fits. With no data at all the fit is 0 for every track, so the
 * shuffle is a plain random order with the artists spread apart.
 *
 * Nothing is stored here and nothing leaves the phone.
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { PlayEvent, Track } from '@/lib/metrolist/types';
import { recentFromHistory, recentIds } from './antiRepeat';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { combineFactors, computeFactors, type ScoreContext } from './score';
import { smartShuffle, standardShuffle, type Rng } from './shuffle';
import type { PlaySource, TasteProfile, TrackMeta } from './types';

export interface ShuffleTasteInput {
  now: number;
  profile: TasteProfile;
  /** The play history, in any order. */
  history: readonly PlayEvent[];
  /** What is cached about a track, or a bare entry built from the track itself. */
  metaOf: (track: Track) => TrackMeta;
  /** The track playing now. It counts as the newest play. */
  current?: Track | null;
  config?: RecoConfig;
}

export interface ShuffleTaste {
  /** 0..1, how well the track fits the user's taste right now. */
  fit: (track: Track) => number;
  /** The user has played or skipped this track before. */
  known: (track: Track) => boolean;
  /** Video ids heard lately (the newest 50, or inside 6 hours). */
  recent: Set<string>;
}

export function buildShuffleTaste(input: ShuffleTasteInput): ShuffleTaste {
  const config = input.config ?? DEFAULT_RECO_CONFIG;
  const { now, profile, history, metaOf } = input;
  const plays = recentFromHistory(history);

  // Newest first with the playing track on top, each track once: what the genre factor compares with.
  const lately: Track[] = [];
  for (const track of [input.current, ...plays.map((p) => p.track)]) {
    if (!track || lately.some((t) => t.videoId === track.videoId)) continue;
    lately.push(track);
    if (lately.length >= config.scoring.recentWeights.length) break;
  }
  const context: ScoreContext = {
    now,
    profile,
    config,
    current: input.current ? metaOf(input.current) : null,
    recent: lately.map(metaOf),
  };

  const played = new Set<string>(history.map((h) => h.track.videoId));
  for (const r of profile.recent) played.add(r.v);

  return {
    fit: (track) =>
      combineFactors({ ...computeFactors(metaOf(track), context), discovery: null }, config.weights).score,
    known: (track) => played.has(track.videoId) || !!profile.tracks[track.videoId] || !!profile.trackSkips[track.videoId],
    recent: recentIds(plays, now, config),
  };
}

/**
 * Puts `tracks` in shuffled order with `current` first, the way
 * `config.defaultShuffleMode` says: smart by default, plain when set to standard.
 * Every track stays, once. This is what the Acak button uses.
 */
export function shuffleForQueue(
  tracks: readonly Track[],
  current: Track | null,
  input: ShuffleTasteInput,
  rng: Rng = Math.random
): Track[] {
  const config = input.config ?? DEFAULT_RECO_CONFIG;
  if (config.defaultShuffleMode !== 'smart') return standardShuffle(tracks, current, rng);
  const taste = buildShuffleTaste({ ...input, current });
  return smartShuffle({
    tracks,
    current,
    fit: taste.fit,
    known: taste.known,
    recent: taste.recent,
    rng,
    config,
  });
}

/** The label the listening log gives a track that comes up while shuffle is on. */
export function shuffleSource(config: RecoConfig = DEFAULT_RECO_CONFIG): PlaySource {
  return config.defaultShuffleMode === 'smart' ? 'smart_shuffle' : 'shuffle';
}
