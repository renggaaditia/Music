/**
 * Data shapes for the RMusic recommendation engine.
 * Design and data flow: docs/rekomendasi-arsitektur.md
 *
 * Everything here lives on the phone (localStorage). Field names are short
 * because thousands of events are stored.
 */

import type { RepeatMode, Track } from '@/lib/metrolist/types';

/** What the user did. */
export type ActivityType =
  | 'play'
  | 'complete'
  | 'skip'
  | 'repeat'
  | 'like'
  | 'unlike'
  | 'playlist_add'
  | 'search';

/** Why a track was playing when the event happened. */
export type PlaySource =
  | 'user' // tapped a song directly
  | 'queue' // next item of a queue the user built (album, playlist, search list)
  | 'radio' // YouTube Music radio continuation
  | 'shuffle'
  | 'smart_shuffle'
  | 'recommendation'; // picked by the smart queue

/**
 * Stable artist key: the YouTube artist id when known,
 * otherwise `name:` + the lower-cased artist name.
 */
export type ArtistKey = string;

export interface ActivityEvent {
  /** epoch ms */
  t: number;
  type: ActivityType;
  /** Missing only for `search`. */
  v?: string;
  /** Artist keys of the track. */
  a?: ArtistKey[];
  src?: PlaySource;
  /** ms actually listened, for play outcomes (complete / skip). */
  ms?: number;
  /** Search text (search events only; stays on the phone). */
  q?: string;
  /** Context label the track came from, e.g. a Vibes card or mood chip id. */
  ctx?: string;
}

/** Cached metadata and similarity signals for one track. */
export interface TrackMeta {
  track: Track;
  /** Normalized title used to spot other versions of the same song. */
  core: string;
  artistKeys: ArtistKey[];
  /** Context labels this track was found under, with counts. */
  tags: Record<string, number>;
  /** videoId -> times both appeared in the same YouTube radio list (top 30 kept). */
  co: Record<string, number>;
  /** epoch ms, for LRU trimming */
  seenAt: number;
}

/** Cached YouTube radio list for one seed track. */
export interface RadioCacheEntry {
  seed: string;
  ids: string[];
  fetchedAt: number;
}

/** A decaying score: value as of `t`, decayed lazily when read. */
export interface DecayingScore {
  v: number;
  t: number;
}

export interface TasteProfile {
  version: 1;
  /** Total events folded into this profile. Under the cold-start threshold the
   *  artist and behavior factors are treated as unknown (null). */
  events: number;
  /** Timestamp of the last folded event, to resume incremental updates. */
  lastT: number;
  /** How many folded events share the timestamp `lastT` (several events can
   *  happen in the same millisecond, e.g. play + repeat). */
  lastN: number;
  tracks: Record<string, DecayingScore>;
  artists: Record<ArtistKey, DecayingScore>;
  tags: Record<string, DecayingScore>;
  /** Skip penalties decay much faster, so one skip never bans a track. */
  trackSkips: Record<string, DecayingScore>;
  artistSkips: Record<ArtistKey, DecayingScore>;
  /** Most recent plays, newest first, for anti-repeat windows. */
  recent: Array<{ v: string; a: ArtistKey[]; t: number }>;
}

/** Scoring factors. `null` means "no real data", never a made-up value. */
export interface FactorScores {
  genre: number | null;
  artist: number | null;
  behavior: number | null;
  context: number | null;
  discovery: number | null;
}

export interface ScoredCandidate {
  track: Track;
  score: number;
  factors: FactorScores;
  /** Where the candidate came from, kept for the queue label and testing. */
  origin: 'radio' | 'co_occurrence' | 'profile' | 'home';
}

export interface RecommendationRecord {
  t: number;
  v: string;
  origin: ScoredCandidate['origin'];
  outcome?: 'played' | 'completed' | 'skipped';
}

export type ShuffleMode = 'off' | 'standard' | 'smart';

/**
 * The queue as saved on the phone, so the app can open on the last song.
 * Only what is needed to put the queue back; the playing position is not kept.
 */
export interface StoredQueue {
  version: 1;
  /** The queue in play order (the shuffled order when shuffle is on). */
  tracks: Track[];
  /** The same songs in their original order, as ids; used when shuffle is switched off. */
  original: string[];
  currentIndex: number;
  shuffle: boolean;
  repeat: RepeatMode;
  /** videoIds added by the smart queue, so the queue can label them. */
  recommended: string[];
  savedAt: number;
}
