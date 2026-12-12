/**
 * Tunable numbers for the RMusic recommendation engine.
 * These are starting points, not Spotify's formula. Tests can pass their own
 * config to every engine function.
 */

import type { ShuffleMode } from './types';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export interface RecoConfig {
  weights: {
    genre: number;
    artist: number;
    behavior: number;
    context: number;
    discovery: number;
  };
  signals: {
    complete: { track: number; artist: number };
    repeat: { track: number; artist: number };
    like: { track: number; artist: number };
    unlike: { track: number; artist: number };
    playlistAdd: { track: number; artist: number };
    skip: { track: number; artist: number };
  };
  decay: {
    /** Half-life of positive taste signals. */
    tasteHalfLifeMs: number;
    /** Half-life of skip penalties. */
    skipHalfLifeMs: number;
  };
  playOutcome: {
    /** Listened share that counts as finished. */
    completeRatio: number;
    /** Moving on before this many ms counts as a skip... */
    skipMaxMs: number;
    /** ...or before this share of the track. */
    skipMaxRatio: number;
    /** Same track again within this window counts as a repeat. */
    repeatWindowMs: number;
  };
  coldStartEvents: number;
  antiRepeat: {
    recentTrackCount: number;
    recentTrackWindowMs: number;
    artistMinGap: number;
    artistMaxPer10: number;
    skipCooldownMs: number;
  };
  /** What the Acak button does when it turns shuffle on. There is no mode picker. */
  defaultShuffleMode: Exclude<ShuffleMode, 'off'>;
  smartShuffle: {
    /** Lower = follows taste more strictly, higher = more random. */
    temperature: number;
    /** Target share of tracks the user already knows. */
    knownShare: number;
  };
  smartQueue: {
    /** Run when this many songs or fewer are left after the playing one. */
    triggerRemaining: number;
    /** Wait this long after a song starts, so quick skipping does not cause requests. Nothing waits when the queue is already empty. */
    delayAfterStartMs: number;
    maxCandidates: number;
    addCount: number;
    /** Radio lists to draw from: the playing track and the ones before it. */
    seedTracks: number;
    /** Lower = picks follow the scores more strictly, higher = more random. */
    temperature: number;
    /** Favourite artists whose songs and neighbours join the candidates. */
    favoriteArtists: number;
  };
  /** The "Rekomendasi untukmu" shelf on Beranda. */
  homeShelf: {
    /** Cards on the shelf. */
    limit: number;
    /** Fewer songs than this and the shelf stays hidden, so it never looks half empty. */
    minTracks: number;
    /** Songs played lately whose cached radio lists feed the shelf. */
    recentSeeds: number;
    /** Best-loved songs whose cached radio lists feed the shelf. */
    favouriteSeeds: number;
  };
  scoring: {
    /** A taste score at or above this counts as fully loved (about one like). */
    fullAffinity: number;
    /** How much each recent track counts when measuring similarity, newest first. */
    recentWeights: number[];
    /** A track not played for this long counts as half fresh again. */
    freshHalfLifeMs: number;
    /** How much sharing an artist with the track now playing counts as context. */
    sameArtistContext: number;
  };
  limits: {
    activityEvents: number;
    legacyHistoryTracks: number;
    trackCache: number;
    radioCacheTtlMs: number;
    recHistory: number;
    storedQueue: number;
  };
}

export const DEFAULT_RECO_CONFIG: RecoConfig = {
  weights: { genre: 0.25, artist: 0.2, behavior: 0.25, context: 0.15, discovery: 0.15 },
  signals: {
    complete: { track: 1, artist: 0.5 },
    repeat: { track: 1.5, artist: 0.5 },
    like: { track: 3, artist: 1 },
    unlike: { track: -3, artist: -1 },
    playlistAdd: { track: 2, artist: 0.7 },
    skip: { track: 0.6, artist: 0.15 },
  },
  decay: { tasteHalfLifeMs: 30 * DAY, skipHalfLifeMs: 3 * DAY },
  playOutcome: {
    completeRatio: 0.8,
    skipMaxMs: 30_000,
    skipMaxRatio: 0.5,
    repeatWindowMs: 10 * 60 * 1000,
  },
  coldStartEvents: 20,
  antiRepeat: {
    recentTrackCount: 50,
    recentTrackWindowMs: 6 * HOUR,
    artistMinGap: 3,
    artistMaxPer10: 2,
    skipCooldownMs: 24 * HOUR,
  },
  defaultShuffleMode: 'smart',
  smartShuffle: { temperature: 0.35, knownShare: 0.7 },
  smartQueue: {
    triggerRemaining: 2,
    delayAfterStartMs: 8000,
    maxCandidates: 150,
    addCount: 10,
    seedTracks: 3,
    temperature: 0.3,
    favoriteArtists: 5,
  },
  homeShelf: { limit: 12, minTracks: 4, recentSeeds: 3, favouriteSeeds: 3 },
  scoring: {
    fullAffinity: 3,
    recentWeights: [1, 0.7, 0.5],
    freshHalfLifeMs: 7 * DAY,
    sameArtistContext: 0.7,
  },
  limits: {
    activityEvents: 3000,
    legacyHistoryTracks: 500,
    trackCache: 1500,
    radioCacheTtlMs: DAY,
    recHistory: 1000,
    storedQueue: 200,
  },
};

/** Words that mark another version of the same song (used for the core title). */
export const VERSION_WORDS = [
  'live',
  'remix',
  'cover',
  'acoustic',
  'sped up',
  'speed up',
  'slowed',
  'reverb',
  'lyrics',
  'lyric video',
  'official video',
  'official music video',
  'official audio',
  'audio',
  'visualizer',
  'remaster',
  'remastered',
  'version',
  'edit',
  'instrumental',
  'karaoke',
  'nightcore',
  '8d',
  'mix',
  // Indonesian upload titles
  'akustik',
  'lirik',
  'video lirik',
  'video klip',
  'versi',
] as const;

/**
 * Version marks that make an upload by a different artist or channel still
 * count as the same song (covers, remixes, speed edits, lyric re-uploads).
 * Marks such as "live" or "official video" are left out on purpose: another
 * artist can have a different song with the same title and one of those.
 */
export const DERIVATIVE_WORDS = [
  'cover',
  'remix',
  'karaoke',
  'nightcore',
  'sped up',
  'speed up',
  'slowed',
  'reverb',
  '8d',
  'lyrics',
  'lyric video',
  'lirik',
  'video lirik',
] as const satisfies readonly (typeof VERSION_WORDS)[number][];
