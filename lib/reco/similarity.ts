/**
 * Song similarity (Phase 5).
 *
 * Two questions, answered with no server and no paid API:
 *
 * 1. Are two tracks the same song? Live, remix, cover, lyric and re-uploaded
 *    versions must not play back to back, so every title is reduced to a core
 *    title and compared together with the artists.
 * 2. How close are two different songs? Only real signals count: artists they
 *    share, appearing together in YouTube radio lists, and shared context
 *    labels. With no signal the answer is null ("unknown"), never an invented
 *    number.
 *
 * Design: docs/rekomendasi-arsitektur.md
 */

import type { Track } from '@/lib/metrolist/types';
import { DERIVATIVE_WORDS, VERSION_WORDS } from './config';
import type { TrackMeta } from './types';

export function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

const hasOwn = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);

/* ------------------------------------------------------------------------- */
/* Titles                                                                    */
/* ------------------------------------------------------------------------- */

const NOT_ALNUM = /[^\p{L}\p{N}]+/gu;
const BRACKETS = /[(\[{（【「『]([^)\]}）】」』]*)[)\]}）】」』]/gu;
/** "(Part 2)" belongs to the title: Part 1 and Part 2 are different songs. */
const KEEP_INSIDE = /(^|[^\p{L}\p{N}])(?:part|pt|vol|volume|chapter|act)\.?\s*(?:\d+|[ivx]+)(?![\p{L}\p{N}])/iu;
/** Upload noise that is safe to cut even without brackets or a dash. */
const TRAILING_NOISE =
  /\s+(?:official\s+(?:music\s+)?video|official\s+audio|official\s+lyrics?\s+video|official\s+lirik(?:\s+video)?|lyric\s+video|lyrics?|visuali[sz]er|video\s+klip|video\s+lirik|lirik)$/u;
const FEAT_TAIL = /\s(?:feat|ft|featuring)\b\.?(?:\s.*)?$/u;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whole-word matcher for a word list (longest words first). Group 1 is the
 * character before the word, group 2 the word. Lookbehind is avoided on
 * purpose: older WebViews cannot compile it.
 */
function wholeWords(words: readonly string[], flags: string): RegExp {
  const alt = [...words]
    .sort((a, b) => b.length - a.length)
    .map((w) => escapeRe(w).replace(/\s+/g, '\\s+'))
    .join('|');
  return new RegExp(`(^|[^\\p{L}\\p{N}])(${alt})(?![\\p{L}\\p{N}])`, flags);
}

const VERSION_SCAN = wholeWords(VERSION_WORDS, 'giu');
const VERSION_HAS = wholeWords(VERSION_WORDS, 'iu');
const DERIVATIVE_SET = new Set<string>(DERIVATIVE_WORDS);

function prepare(title: string): string {
  return (title || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’`´]/g, "'")
    .replace(/&/g, ' and ')
    .replace(/\s*\|\s*/g, ' - ');
}

function letters(s: string): string {
  return s.replace(/'/g, '').replace(NOT_ALNUM, ' ').trim();
}

/** Lower-cased name without spaces or punctuation, for comparing artist names. */
function squash(s: string): string {
  return (s || '').normalize('NFKC').toLowerCase().replace(NOT_ALNUM, '');
}

/** Same name, or one contains the other ("coldplay" in "coldplayvevo"). */
function relatedNames(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  return Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a));
}

/** "Coldplay - Song": is the part before the dash only artist names? */
function isArtistHead(head: string, artistNames: readonly string[]): boolean {
  const known = artistNames.map(squash).filter(Boolean);
  if (known.length === 0) return false;
  if (known.some((k) => relatedNames(squash(head), k))) return true;
  const pieces = head
    .split(/\s*(?:,|\+|\band\b|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/u)
    .map(squash)
    .filter(Boolean);
  return pieces.length > 0 && pieces.every((p) => known.some((k) => relatedNames(p, k)));
}

export interface TitleInfo {
  /** Same for every version of a song. */
  core: string;
  /** Version words found in the parts that were cut away, e.g. ["live"]. */
  marks: string[];
}

/**
 * Reduces a title to its core and reports which version words were cut.
 *
 * Cut: text in (...) [...] {...}, a trailing " - ..." part that holds a
 * version word, a leading "Artist - " or trailing " - Artist" when the artist
 * is known ("|" counts as a dash), "feat. ...", and trailing upload noise
 * ("official video", "lyrics"). Kept: part numbers such as "(Part 2)".
 * Punctuation and case are ignored.
 */
export function analyzeTitle(title: string, artistNames: readonly string[] = []): TitleInfo {
  const marks = new Set<string>();
  const collect = (s: string) => {
    for (const m of s.matchAll(VERSION_SCAN)) marks.add(m[2].toLowerCase().replace(/\s+/g, ' '));
  };

  const raw = prepare(title);
  let t = raw;

  for (let i = 0; i < 3; i++) {
    const next = t.replace(BRACKETS, (_all, inner: string) => {
      if (KEEP_INSIDE.test(inner)) return ` ${inner} `;
      collect(inner);
      return ' ';
    });
    if (next === t) break;
    t = next;
  }

  const parts = t
    .replace(/\s+/g, ' ')
    .trim()
    .split(/\s+-\s+/)
    .filter(Boolean);
  while (parts.length > 1 && VERSION_HAS.test(parts[parts.length - 1])) collect(parts.pop() as string);
  if (parts.length > 1 && isArtistHead(parts[0], artistNames)) parts.shift();
  if (parts.length > 1 && isArtistHead(parts[parts.length - 1], artistNames)) parts.pop();
  t = parts.join(' ');

  t = t.replace(FEAT_TAIL, '');
  for (let i = 0; i < 2; i++) {
    const m = TRAILING_NOISE.exec(t);
    if (!m) break;
    collect(m[0]);
    t = t.slice(0, m.index);
  }

  const core = letters(t) || letters(raw);
  return { core, marks: [...marks] };
}

/** Core title only. Pass the track's artist names to also cut a leading "Artist - ". */
export function coreTitle(title: string, artistNames: readonly string[] = []): string {
  return analyzeTitle(title, artistNames).core;
}

/* ------------------------------------------------------------------------- */
/* Same song                                                                 */
/* ------------------------------------------------------------------------- */

interface ArtistId {
  id: string | null;
  /** Squashed lower-case name. */
  name: string;
}

/** Everything the same-song check needs, computed once per track. */
export interface SongKey {
  videoId: string;
  core: string;
  artists: ArtistId[];
  type: Track['type'];
  /** The title says cover, remix, speed edit, lyric re-upload and so on. */
  derivative: boolean;
}

const keyCache = new WeakMap<object, SongKey>();

/** Tracks are treated as immutable: the result is remembered per object. */
export function songKey(track: Track): SongKey {
  const hit = keyCache.get(track);
  if (hit) return hit;

  const named = (track.artists || []).filter((a) => a && a.name);
  const artists: ArtistId[] = named.map((a) => ({ id: a.artistId || null, name: squash(a.name) }));
  if (artists.length === 0 && track.artist) artists.push({ id: null, name: squash(track.artist) });
  const usable = artists.filter((a) => a.name && a.name !== 'unknownartist');

  const info = analyzeTitle(
    track.title,
    named.length > 0 ? named.map((a) => a.name) : track.artist ? [track.artist] : []
  );
  const key: SongKey = {
    videoId: track.videoId,
    core: info.core,
    artists: usable,
    type: track.type,
    derivative: info.marks.some((m) => DERIVATIVE_SET.has(m)),
  };
  keyCache.set(track, key);
  return key;
}

function sameArtist(x: ArtistId, y: ArtistId): boolean {
  return (!!x.id && x.id === y.id) || relatedNames(x.name, y.name);
}

/**
 * Share of the smaller artist list that also appears in the other track
 * (0 = no artist in common, 1 = one list is fully contained in the other).
 */
export function artistOverlap(a: Track, b: Track): number {
  const ka = songKey(a).artists;
  const kb = songKey(b).artists;
  if (ka.length === 0 || kb.length === 0) return 0;
  const shared = ka.filter((x) => kb.some((y) => sameArtist(x, y))).length;
  return shared / Math.min(ka.length, kb.length);
}

/**
 * True when both tracks are the same song, whatever the upload: the same
 * video, or the same core title together with
 *  - an artist in common, or
 *  - one of them being a VIDEO, or
 *  - a title that says cover, remix, speed edit or lyric re-upload.
 * A plain "Stay" by one artist and "Stay" by another stay different songs.
 */
export function isSameSong(a: Track, b: Track): boolean {
  if (a.videoId === b.videoId) return true;
  const ka = songKey(a);
  const kb = songKey(b);
  if (!ka.core || ka.core !== kb.core) return false;
  if (ka.artists.some((x) => kb.artists.some((y) => sameArtist(x, y)))) return true;
  if (ka.type === 'VIDEO' || kb.type === 'VIDEO') return true;
  return ka.derivative || kb.derivative;
}

/**
 * Candidates minus every song already in `known` and minus repeats among the
 * candidates themselves. Order is kept; the first version of a song wins.
 */
export function dedupeSongs<T extends Track>(candidates: readonly T[], known: readonly Track[] = []): T[] {
  const ids = new Set<string>();
  const byCore = new Map<string, Track[]>();
  const remember = (t: Track) => {
    ids.add(t.videoId);
    const core = songKey(t).core;
    if (!core) return;
    const list = byCore.get(core);
    if (list) list.push(t);
    else byCore.set(core, [t]);
  };
  known.forEach(remember);

  const out: T[] = [];
  for (const c of candidates) {
    if (ids.has(c.videoId)) continue;
    const core = songKey(c).core;
    if (core && byCore.get(core)?.some((k) => isSameSong(k, c))) continue;
    remember(c);
    out.push(c);
  }
  return out;
}

/* ------------------------------------------------------------------------- */
/* Closeness between different songs                                         */
/* ------------------------------------------------------------------------- */

/** Smoothing for shared-neighbour overlap, so tiny lists never score 1. */
const NEIGHBOUR_SHRINK = 2;

/**
 * Evidence from YouTube radio lists that two songs belong together, 0..1.
 *
 *  - direct: they appeared in the same list; 1 time = 0.5, 2 = 0.75, 3 = 0.875
 *  - shared neighbours: both appeared with the same other tracks
 *
 * null when there is no evidence at all (unknown, not "unrelated").
 */
export function coSimilarity(
  a: TrackMeta | null | undefined,
  b: TrackMeta | null | undefined
): number | null {
  if (!a || !b || a.track.videoId === b.track.videoId) return null;

  const idA = a.track.videoId;
  const idB = b.track.videoId;
  const times = Math.max(hasOwn(a.co, idB) ? a.co[idB] : 0, hasOwn(b.co, idA) ? b.co[idA] : 0);
  const direct = times > 0 ? 1 - Math.pow(0.5, times) : 0;

  const keysA = Object.keys(a.co);
  const sizeB = Object.keys(b.co).length;
  let shared = 0;
  for (const k of keysA) if (hasOwn(b.co, k)) shared++;
  const neighbours = shared / (keysA.length + sizeB - shared + NEIGHBOUR_SHRINK);

  const sim = 1 - (1 - direct) * (1 - neighbours);
  return sim > 0 ? sim : null;
}

/**
 * Cosine similarity of two label count maps, 0..1. null when either track has
 * no labels yet. Two tracks found under different labels score 0.
 */
export function tagSimilarity(a: Record<string, number>, b: Record<string, number>): number | null {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length === 0 || keysB.length === 0) return null;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const k of keysA) {
    na += a[k] * a[k];
    if (hasOwn(b, k)) dot += a[k] * b[k];
  }
  for (const k of keysB) nb += b[k] * b[k];
  if (na === 0 || nb === 0) return null;
  return clamp01(dot / Math.sqrt(na * nb));
}

/**
 * Combines independent pieces of evidence: each one closes part of the
 * remaining gap to 1. Unknown pieces (null) are ignored; all unknown gives null.
 */
export function noisyOr(values: ReadonlyArray<number | null | undefined>): number | null {
  let miss = 1;
  let any = false;
  for (const v of values) {
    if (v === null || v === undefined || Number.isNaN(v)) continue;
    any = true;
    miss *= 1 - clamp01(v);
  }
  return any ? 1 - miss : null;
}
