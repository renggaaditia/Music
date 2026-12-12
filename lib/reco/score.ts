/**
 * Candidate scoring (Phase 5).
 *
 * Five factors, each 0..1 or null when there is no real data:
 *
 *  - genre      25%  close to what was played lately: appeared together in
 *                    YouTube radio lists, shared context labels, and labels the
 *                    user likes. (YouTube Music gives no genre field, so these
 *                    real signals stand in for it.)
 *  - artist     20%  how much the user likes the artist
 *  - behavior   25%  how the user treated this very track (finished, repeated,
 *                    liked, skipped)
 *  - context    15%  closeness to the track playing now
 *  - discovery  15%  not played yet, or not for a long time
 *
 * score = sum(weight * value) / sum(weight of the factors that are not null).
 * A factor without data is left out and its weight is shared by the others, so
 * "unknown" never counts as "bad". Discovery only says how new a track is, not
 * whether it fits, so a candidate with no data in genre, artist, behavior and
 * context scores 0 and sorts last.
 *
 * Weights and every other number come from RecoConfig, so tests and later
 * tuning can change them without touching this code.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { artistAffinity, decayed, isColdStart, trackAffinity } from './profile';
import { artistOverlap, clamp01, coSimilarity, noisyOr, tagSimilarity } from './similarity';
import type { FactorScores, ScoredCandidate, TasteProfile, TrackMeta } from './types';

export interface ScoreContext {
  now: number;
  profile: TasteProfile;
  /** The track playing now. */
  current?: TrackMeta | null;
  /** Recently played tracks, newest first (the current track first). */
  recent?: readonly TrackMeta[];
  /**
   * When a track was last played according to other records (the older play
   * history), so tracks played before the activity log existed still count as known.
   */
  playedAt?: (videoId: string) => number | null | undefined;
  config?: RecoConfig;
}

export interface Candidate {
  meta: TrackMeta;
  origin: ScoredCandidate['origin'];
}

export interface Scored {
  score: number;
  factors: FactorScores;
  /** Share of the total weight that had real data, 0..1. */
  coverage: number;
}

const FACTOR_KEYS = ['genre', 'artist', 'behavior', 'context', 'discovery'] as const;
/** Factors that say whether a track fits. Discovery is left out on purpose. */
const FIT_KEYS = ['genre', 'artist', 'behavior', 'context'] as const;

const isKnown = (v: number | null): v is number => v !== null && !Number.isNaN(v);

/**
 * Weighted mean of the known factors. Unknown (null) factors are left out and
 * their weight is shared by the rest. Score 0 when no factor says the track
 * fits (only discovery known, or nothing known).
 */
export function combineFactors(
  factors: FactorScores,
  weights: RecoConfig['weights'] = DEFAULT_RECO_CONFIG.weights
): { score: number; coverage: number } {
  let total = 0;
  let known = 0;
  let sum = 0;
  for (const k of FACTOR_KEYS) {
    const w = Math.max(0, weights[k]);
    total += w;
    const v = factors[k];
    if (!isKnown(v)) continue;
    known += w;
    sum += w * clamp01(v);
  }
  const fits = FIT_KEYS.some((k) => isKnown(factors[k]));
  return {
    score: fits && known > 0 ? sum / known : 0,
    coverage: total > 0 ? known / total : 0,
  };
}

/* ------------------------------------------------------------------------- */
/* Factors                                                                   */
/* ------------------------------------------------------------------------- */

/** How close two different tracks are, from radio lists and labels. */
function relation(a: TrackMeta, b: TrackMeta): number | null {
  if (a.track.videoId === b.track.videoId) return null;
  return noisyOr([coSimilarity(a, b), tagSimilarity(a.tags, b.tags)]);
}

/** How much the user likes the labels this track was found under. */
function labelTaste(c: TrackMeta, ctx: ScoreContext, cfg: RecoConfig): number | null {
  let total = 0;
  let sum = 0;
  for (const [tag, count] of Object.entries(c.tags)) {
    total += count;
    const taste = decayed(ctx.profile.tags[tag], ctx.now, cfg.decay.tasteHalfLifeMs);
    sum += count * clamp01(taste / cfg.scoring.fullAffinity);
  }
  if (total === 0 || Object.keys(ctx.profile.tags).length === 0) return null;
  return sum / total;
}

function genreFactor(c: TrackMeta, ctx: ScoreContext, cfg: RecoConfig): number | null {
  const weights = cfg.scoring.recentWeights;
  const near = noisyOr(
    (ctx.recent ?? []).map((r, i) => {
      const w = weights[i] ?? weights[weights.length - 1] ?? 0;
      const rel = relation(c, r);
      return rel === null || w <= 0 ? null : rel * w;
    })
  );
  return noisyOr([near, labelTaste(c, ctx, cfg)]);
}

function artistFactor(c: TrackMeta, ctx: ScoreContext, cfg: RecoConfig): number | null {
  const p = ctx.profile;
  if (!c.artistKeys.some((k) => p.artists[k] || p.artistSkips[k])) return null;
  return clamp01(artistAffinity(p, c.artistKeys, ctx.now, cfg) / cfg.scoring.fullAffinity);
}

function behaviorFactor(c: TrackMeta, ctx: ScoreContext, cfg: RecoConfig): number | null {
  const id = c.track.videoId;
  if (!ctx.profile.tracks[id] && !ctx.profile.trackSkips[id]) return null;
  return clamp01(trackAffinity(ctx.profile, id, ctx.now, cfg) / cfg.scoring.fullAffinity);
}

function contextFactor(c: TrackMeta, ctx: ScoreContext, cfg: RecoConfig): number | null {
  const cur = ctx.current;
  if (!cur || cur.track.videoId === c.track.videoId) return null;
  const overlap = artistOverlap(c.track, cur.track);
  return noisyOr([overlap > 0 ? overlap * cfg.scoring.sameArtistContext : null, relation(c, cur)]);
}

function lastPlayedAt(id: string, ctx: ScoreContext): number | null {
  const p = ctx.profile;
  const times: number[] = [];
  if (p.tracks[id]) times.push(p.tracks[id].t);
  if (p.trackSkips[id]) times.push(p.trackSkips[id].t);
  const recent = p.recent.find((r) => r.v === id);
  if (recent) times.push(recent.t);
  const other = ctx.playedAt?.(id);
  if (typeof other === 'number') times.push(other);
  return times.length > 0 ? Math.max(...times) : null;
}

function discoveryFactor(c: TrackMeta, ctx: ScoreContext, cfg: RecoConfig): number {
  const last = lastPlayedAt(c.track.videoId, ctx);
  if (last === null) return 1;
  const age = Math.max(0, ctx.now - last);
  return 1 - Math.pow(0.5, age / cfg.scoring.freshHalfLifeMs);
}

/** The five factors for one candidate. */
export function computeFactors(c: TrackMeta, ctx: ScoreContext): FactorScores {
  const cfg = ctx.config ?? DEFAULT_RECO_CONFIG;
  const cold = isColdStart(ctx.profile, cfg);
  return {
    genre: genreFactor(c, ctx, cfg),
    // With very little history, taste of artists and tracks is not trusted yet
    artist: cold ? null : artistFactor(c, ctx, cfg),
    behavior: cold ? null : behaviorFactor(c, ctx, cfg),
    context: contextFactor(c, ctx, cfg),
    discovery: discoveryFactor(c, ctx, cfg),
  };
}

export function scoreCandidate(c: TrackMeta, ctx: ScoreContext): Scored {
  const cfg = ctx.config ?? DEFAULT_RECO_CONFIG;
  const factors = computeFactors(c, ctx);
  return { factors, ...combineFactors(factors, cfg.weights) };
}

/**
 * Scores every candidate and sorts best first. Equal scores keep the one with
 * more real data first, then the original order (YouTube's own radio order).
 */
export function rankCandidates(items: readonly Candidate[], ctx: ScoreContext): ScoredCandidate[] {
  return items
    .map((item, index) => {
      const s = scoreCandidate(item.meta, ctx);
      const out: ScoredCandidate = {
        track: item.meta.track,
        score: s.score,
        factors: s.factors,
        origin: item.origin,
      };
      return { out, coverage: s.coverage, index };
    })
    .sort((a, b) => b.out.score - a.out.score || b.coverage - a.coverage || a.index - b.index)
    .map((x) => x.out);
}
