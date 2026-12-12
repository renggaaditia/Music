/**
 * Shuffle (Phase 6).
 *
 *  - standardShuffle  plain Fisher-Yates. Every entry once, no taste involved.
 *  - smartShuffle     random, but leaning toward what the user likes:
 *                       1. every track gets a random key weighted by exp(fit / temperature)
 *                          (Efraimidis-Spirakis), so a better fit tends to come earlier
 *                          but the order cannot be predicted,
 *                       2. songs heard a moment ago go to the back,
 *                       3. the rest is mixed in windows of 10 to about 70% songs the user
 *                          already knows and 30% new ones (when the list has both),
 *                       4. the same artist is spread apart (antiRepeat.spaceArtists).
 *
 * Both keep the playing track first and only reorder; nothing is added or lost.
 * The taste itself (fit, known) is passed in, so this file has no storage and
 * no scoring of its own; see score.ts for how a fit is worked out.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { Track } from '@/lib/metrolist/types';
import { spaceArtists } from './antiRepeat';
import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';

export type Rng = () => number;

/** Positions mixed at a time when blending known and new songs. */
const MIX_WINDOW = 10;

/** Fisher-Yates. The same steps the queue has always used, so one rng always gives one order. */
export function fisherYates<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * `current` (when given) comes first, the rest follow in random order.
 * Every other entry appears exactly once, so nothing plays twice before the
 * whole list has played.
 */
export function standardShuffle(
  tracks: readonly Track[],
  current: Track | null = null,
  rng: Rng = Math.random
): Track[] {
  const rest = tracks.filter((t) => !current || t.videoId !== current.videoId);
  const shuffled = fisherYates(rest, rng);
  return current ? [current, ...shuffled] : shuffled;
}

/* ------------------------------------------------------------------------- */
/* Smart shuffle                                                             */
/* ------------------------------------------------------------------------- */

export interface SmartShuffleInput {
  tracks: readonly Track[];
  /** The track playing now. It stays first. */
  current?: Track | null;
  /** How well a track fits the user's taste, 0..1 (see score.ts). */
  fit: (track: Track) => number;
  /** The user has played this track before. */
  known: (track: Track) => boolean;
  /** Video ids heard a moment ago; they go to the back (see recentIds in antiRepeat.ts). */
  recent?: ReadonlySet<string>;
  rng?: Rng;
  config?: RecoConfig;
}

/** exp(fit / temperature): the best fit is about 17x as likely to come early as the worst at 0.35. */
export function weightOf(fit: number, temperature: number): number {
  const f = Number.isFinite(fit) ? Math.min(1, Math.max(0, fit)) : 0;
  return Math.exp(f / Math.max(temperature, 0.01));
}

/**
 * Weighted random order without replacement (Efraimidis-Spirakis): sort by
 * u^(1/weight). The logarithm gives the same order and stays accurate for big weights.
 */
export function weightedOrder<T>(items: readonly T[], weight: (item: T) => number, rng: Rng): T[] {
  return items
    .map((item) => ({ item, key: Math.log(Math.max(rng(), Number.EPSILON)) / weight(item) }))
    .sort((a, b) => b.key - a.key)
    .map((x) => x.item);
}

/**
 * Blends known and new songs in windows of 10. Each window holds about
 * `newShare` new songs (the carry keeps the average exact) at random
 * positions; inside each group the weighted order is kept.
 *
 * The share is capped by what the list really holds, so a few new songs are
 * spread out instead of bunched at the front. With only known or only new
 * songs there is nothing to blend and the order is returned as it is.
 */
function mixKnownFresh(
  ordered: readonly Track[],
  known: (t: Track) => boolean,
  knownShare: number,
  rng: Rng
): Track[] {
  const familiar: Track[] = [];
  const fresh: Track[] = [];
  for (const t of ordered) (known(t) ? familiar : fresh).push(t);
  if (familiar.length === 0 || fresh.length === 0) return [...ordered];

  const share = Math.min(Math.max(0, 1 - knownShare), fresh.length / ordered.length);
  const out: Track[] = [];
  let carry = 0;
  let f = 0;
  let k = 0;

  while (f < fresh.length || k < familiar.length) {
    const freshLeft = fresh.length - f;
    const familiarLeft = familiar.length - k;
    const size = Math.min(MIX_WINDOW, freshLeft + familiarLeft);

    const want = carry + share * size;
    const planned = Math.floor(want + 1e-9);
    // never ask for more of a group than it has left
    const take = Math.min(Math.min(size, freshLeft), Math.max(Math.max(0, size - familiarLeft), planned));
    carry = take === planned ? Math.max(0, want - planned) : 0;

    const freshSlots = new Set(
      fisherYates(
        Array.from({ length: size }, (_, i) => i),
        rng
      ).slice(0, take)
    );
    for (let i = 0; i < size; i++) out.push(freshSlots.has(i) ? fresh[f++] : familiar[k++]);
  }
  return out;
}

export function smartShuffle(input: SmartShuffleInput): Track[] {
  const config = input.config ?? DEFAULT_RECO_CONFIG;
  const rng = input.rng ?? Math.random;
  const current = input.current ?? null;
  const { temperature, knownShare } = config.smartShuffle;

  const rest = input.tracks.filter((t) => !current || t.videoId !== current.videoId);
  const ordered = weightedOrder(rest, (t) => weightOf(input.fit(t), temperature), rng);

  const heardNow = input.recent ? ordered.filter((t) => input.recent!.has(t.videoId)) : [];
  const others = input.recent ? ordered.filter((t) => !input.recent!.has(t.videoId)) : ordered;

  const mixed = mixKnownFresh(others, input.known, knownShare, rng);
  const spaced = spaceArtists([...mixed, ...heardNow], current ? [current] : [], config);
  return current ? [current, ...spaced] : spaced;
}
