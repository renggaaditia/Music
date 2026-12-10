'use client';

import { useEffect, useState } from 'react';

/**
 * Cover of the song currently trending for each Vibes genre on the Search page.
 * One search per genre, cached on the phone for a day so the page stays fast.
 */

export interface VibeCover {
  thumbnail: string;
  title: string;
  artist: string;
}

const CACHE_KEY = 'rmusic_vibe_covers_v1';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface CacheShape {
  savedAt: number;
  region: string;
  covers: Record<string, VibeCover>;
}

function readCache(region: string): Record<string, VibeCover> | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheShape;
    if (parsed.region !== region || Date.now() - parsed.savedAt > MAX_AGE_MS) return null;
    return parsed.covers;
  } catch {
    return null;
  }
}

function writeCache(region: string, covers: Record<string, VibeCover>) {
  try {
    const value: CacheShape = { savedAt: Date.now(), region, covers };
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(value));
  } catch {
    // storage full or blocked: covers just load again next time
  }
}

export function useVibeCovers(
  vibes: Array<{ id: string; query: string }>,
  region: string
): Record<string, VibeCover> {
  const [covers, setCovers] = useState<Record<string, VibeCover>>({});
  const key = vibes.map((v) => v.id).join(',');

  useEffect(() => {
    let cancelled = false;
    const cached = readCache(region);
    if (cached && vibes.every((v) => cached[v.id])) {
      queueMicrotask(() => {
        if (!cancelled) setCovers(cached);
      });
      return () => {
        cancelled = true;
      };
    }

    const found: Record<string, VibeCover> = { ...(cached || {}) };
    void Promise.all(
      vibes
        .filter((v) => !found[v.id])
        .map(async (v) => {
          try {
            const res = await fetch(
              `/api/music/search?q=${encodeURIComponent(v.query)}&type=songs&gl=${region}`
            );
            if (!res.ok) return;
            const data = (await res.json()) as {
              results?: Array<{ kind?: string; thumbnail?: string; title?: string; artist?: string }>;
            };
            const top = (data.results || []).find((r) => r.kind === 'TRACK' && r.thumbnail);
            if (top?.thumbnail) {
              found[v.id] = {
                thumbnail: top.thumbnail,
                title: top.title || '',
                artist: top.artist || '',
              };
              if (!cancelled) setCovers({ ...found });
            }
          } catch {
            // offline: card stays a plain tile with the genre name
          }
        })
    ).then(() => {
      if (!cancelled && Object.keys(found).length > 0) writeCache(region, found);
    });

    return () => {
      cancelled = true;
    };
    // vibes is a module-level constant; key tracks its contents
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, region]);

  return covers;
}
