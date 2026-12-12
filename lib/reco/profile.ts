/**
 * Taste profile (Phase 4).
 *
 * Folds the activity log into decaying scores for tracks, artists and context
 * tags, plus fast-fading skip penalties. Updates are incremental: only events
 * newer than `lastT` are folded, so reading the profile stays cheap.
 *
 * Decay is lazy: each score stores its value and the time it was last
 * touched; the current value is v * 0.5^(age / halfLife).
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import { DEFAULT_RECO_CONFIG, type RecoConfig } from './config';
import { getActivityLog } from './activity';
import type { ActivityEvent, ArtistKey, DecayingScore, TasteProfile } from './types';

export const PROFILE_KEY = 'rmusic_profile_v1';

/** Entries per map kept when saving; the weakest are dropped first. */
const MAX_ENTRIES = 2000;
/** Scores this close to zero are dropped when saving. */
const EPSILON = 0.01;

export function emptyProfile(): TasteProfile {
  return {
    version: 1,
    events: 0,
    lastT: 0,
    lastN: 0,
    tracks: {},
    artists: {},
    tags: {},
    trackSkips: {},
    artistSkips: {},
    recent: [],
  };
}

export function decayed(score: DecayingScore | undefined, now: number, halfLifeMs: number): number {
  if (!score) return 0;
  const age = Math.max(0, now - score.t);
  return score.v * Math.pow(0.5, age / halfLifeMs);
}

function bump(
  map: Record<string, DecayingScore>,
  key: string,
  delta: number,
  now: number,
  halfLifeMs: number
) {
  map[key] = { v: decayed(map[key], now, halfLifeMs) + delta, t: now };
}

/**
 * Folds events into the profile (mutates and returns it). Events already
 * folded (older than `lastT`, or the first `lastN` at exactly `lastT`) are
 * ignored, so folding the same log twice is safe. Events must be in time order.
 */
export function foldEvents(
  profile: TasteProfile,
  events: ActivityEvent[],
  config: RecoConfig = DEFAULT_RECO_CONFIG
): TasteProfile {
  const taste = config.decay.tasteHalfLifeMs;
  const skipHL = config.decay.skipHalfLifeMs;
  const sig = config.signals;
  const recentMax = config.antiRepeat.recentTrackCount;

  let alreadyAtLastT = profile.lastN;
  for (const e of events) {
    if (e.t < profile.lastT) continue;
    if (e.t === profile.lastT) {
      if (alreadyAtLastT > 0) {
        alreadyAtLastT--;
        continue;
      }
      profile.lastN += 1;
    } else {
      profile.lastT = e.t;
      profile.lastN = 1;
      alreadyAtLastT = 0;
    }
    profile.events += 1;
    if (e.type === 'search' || !e.v) continue;

    const artists = e.a || [];
    const positive = (s: { track: number; artist: number }) => {
      bump(profile.tracks, e.v!, s.track, e.t, taste);
      for (const a of artists) bump(profile.artists, a, s.artist, e.t, taste);
      if (e.ctx && s.track > 0) bump(profile.tags, e.ctx, s.track, e.t, taste);
    };

    switch (e.type) {
      case 'play':
        profile.recent.unshift({ v: e.v, a: artists, t: e.t });
        if (profile.recent.length > recentMax) profile.recent.length = recentMax;
        break;
      case 'complete':
        positive(sig.complete);
        break;
      case 'repeat':
        positive(sig.repeat);
        break;
      case 'like':
        positive(sig.like);
        break;
      case 'unlike':
        positive(sig.unlike);
        break;
      case 'playlist_add':
        positive(sig.playlistAdd);
        break;
      case 'skip':
        bump(profile.trackSkips, e.v, sig.skip.track, e.t, skipHL);
        for (const a of artists) bump(profile.artistSkips, a, sig.skip.artist, e.t, skipHL);
        break;
    }
  }
  return profile;
}

export function buildProfile(
  log: ActivityEvent[],
  config: RecoConfig = DEFAULT_RECO_CONFIG
): TasteProfile {
  return foldEvents(emptyProfile(), log, config);
}

/* ------------------------------------------------------------------------- */
/* Reading                                                                   */
/* ------------------------------------------------------------------------- */

/** Too little history to trust taste scores: callers treat them as unknown. */
export function isColdStart(profile: TasteProfile, config: RecoConfig = DEFAULT_RECO_CONFIG): boolean {
  return profile.events < config.coldStartEvents;
}

/** Taste for one track right now: positive signals minus its skip penalty. */
export function trackAffinity(
  profile: TasteProfile,
  videoId: string,
  now: number,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): number {
  return (
    decayed(profile.tracks[videoId], now, config.decay.tasteHalfLifeMs) -
    decayed(profile.trackSkips[videoId], now, config.decay.skipHalfLifeMs)
  );
}

/** Taste for a track's artists right now (best artist wins for collaborations). */
export function artistAffinity(
  profile: TasteProfile,
  artists: ArtistKey[],
  now: number,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): number {
  let best = 0;
  let any = false;
  for (const a of artists) {
    const v =
      decayed(profile.artists[a], now, config.decay.tasteHalfLifeMs) -
      decayed(profile.artistSkips[a], now, config.decay.skipHalfLifeMs);
    if (!any || v > best) best = v;
    any = true;
  }
  return any ? best : 0;
}

/** Remaining skip penalty for a track (0 once it has faded). */
export function skipPenalty(
  profile: TasteProfile,
  videoId: string,
  now: number,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): number {
  return decayed(profile.trackSkips[videoId], now, config.decay.skipHalfLifeMs);
}

/** Top artists by current affinity, strongest first. */
export function topArtists(
  profile: TasteProfile,
  now: number,
  limit = 10,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): Array<{ artist: ArtistKey; score: number }> {
  return Object.keys(profile.artists)
    .map((artist) => ({ artist, score: artistAffinity(profile, [artist], now, config) }))
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit);
}

/** Top tracks by current affinity, strongest first. */
export function topTracks(
  profile: TasteProfile,
  now: number,
  limit = 20,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): Array<{ videoId: string; score: number }> {
  return Object.keys(profile.tracks)
    .map((videoId) => ({ videoId, score: trackAffinity(profile, videoId, now, config) }))
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit);
}

/* ------------------------------------------------------------------------- */
/* Store                                                                     */
/* ------------------------------------------------------------------------- */

function prune(map: Record<string, DecayingScore>, now: number, halfLifeMs: number) {
  const live = Object.entries(map)
    .map(([k, s]) => [k, s, Math.abs(decayed(s, now, halfLifeMs))] as const)
    .filter(([, , abs]) => abs >= EPSILON)
    .sort((x, y) => y[2] - x[2])
    .slice(0, MAX_ENTRIES);
  const out: Record<string, DecayingScore> = {};
  for (const [k, s] of live) out[k] = s;
  return out;
}

export function pruneProfile(
  profile: TasteProfile,
  now: number,
  config: RecoConfig = DEFAULT_RECO_CONFIG
): TasteProfile {
  const taste = config.decay.tasteHalfLifeMs;
  const skip = config.decay.skipHalfLifeMs;
  return {
    ...profile,
    tracks: prune(profile.tracks, now, taste),
    artists: prune(profile.artists, now, taste),
    tags: prune(profile.tags, now, taste),
    trackSkips: prune(profile.trackSkips, now, skip),
    artistSkips: prune(profile.artistSkips, now, skip),
  };
}

function isProfile(x: unknown): x is TasteProfile {
  const p = x as TasteProfile;
  return (
    !!p &&
    p.version === 1 &&
    typeof p.events === 'number' &&
    typeof p.lastT === 'number' &&
    typeof p.lastN === 'number' &&
    !!p.tracks &&
    !!p.artists &&
    !!p.tags &&
    !!p.trackSkips &&
    !!p.artistSkips &&
    Array.isArray(p.recent)
  );
}

let memoryProfile: TasteProfile | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function saveSoon() {
  if (typeof window === 'undefined' || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const ls = storage();
    if (!ls || !memoryProfile) return;
    try {
      memoryProfile = pruneProfile(memoryProfile, Date.now());
      ls.setItem(PROFILE_KEY, JSON.stringify(memoryProfile));
    } catch {
      // storage full: the profile can always be rebuilt from the log
    }
  }, 2000);
}

/**
 * Current profile, caught up with the activity log. Loads the saved profile
 * once; if it is missing or broken, rebuilds it from the log.
 */
export function getProfile(): TasteProfile {
  const log = getActivityLog();
  if (!memoryProfile) {
    let saved: unknown = null;
    try {
      saved = JSON.parse(storage()?.getItem(PROFILE_KEY) || 'null');
    } catch {
      saved = null;
    }
    memoryProfile = isProfile(saved) ? saved : emptyProfile();
    // A profile ahead of the log (log cleared or replaced elsewhere) is rebuilt
    const newest = log.length ? log[log.length - 1].t : 0;
    if (memoryProfile.lastT > newest) memoryProfile = emptyProfile();
  }
  const before = memoryProfile.lastT;
  const beforeEvents = memoryProfile.events;
  if (log.length && log[log.length - 1].t >= before) {
    // Only the tail can be new; start at the first event not older than lastT
    let i = log.length - 1;
    while (i > 0 && log[i - 1].t >= before) i--;
    foldEvents(memoryProfile, log.slice(i));
    if (memoryProfile.events !== beforeEvents) saveSoon();
  }
  return memoryProfile;
}

/** Forget the profile (history cleared or a backup restored); rebuilt on next read. */
export function resetProfile(): void {
  memoryProfile = null;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    storage()?.removeItem(PROFILE_KEY);
  } catch {
    // ignore
  }
}
