'use client';

import React, { useEffect, useState } from 'react';
import {
  Disc3,
  Play,
  Shuffle,
  TrendingUp,
  X,
} from 'lucide-react';
import { ArtworkImage } from './ArtworkImage';
import { useMusic } from './MusicProvider';
import { TrackListSkeleton } from './Skeletons';
import { TrackContextMenu } from './TrackContextMenu';
import { formatDuration } from '@/lib/metrolist/lyrics';
import { labelTag } from '@/lib/reco/labels';
import { getTrackCache } from '@/lib/reco/trackCache';
import type { AlbumSummary, HomeShelfItem, Track } from '@/lib/metrolist/types';
import { cn } from '@/lib/utils';

const CHART_QUERIES = [
  { id: 'top-songs', label: 'Top Songs', query: 'top music charts hits 2026', type: 'songs' },
  { id: 'top-id', label: 'Indonesia Hits', query: 'lagu pop indonesia hits terbaru', type: 'songs' },
  { id: 'trending-videos', label: 'Music Videos', query: 'official music video trending', type: 'videos' },
  { id: 'featured-playlists', label: 'Top Playlists', query: 'top hits playlist', type: 'playlists' },
];

interface MoodTile {
  id: string;
  label: string;
  query: string;
}

const MOOD_GENRE_TILES: MoodTile[] = [
  { id: 'pop', label: 'Pop Anthems', query: 'global pop hits 2026' },
  { id: 'chill', label: 'Chill & Lo-Fi', query: 'chill lofi relaxing beats' },
  { id: 'indo', label: 'Indo Viral', query: 'lagu indonesia viral terbaru' },
  { id: 'workout', label: 'Workout Energy', query: 'workout hype gym edm hip hop' },
  { id: 'focus', label: 'Deep Focus', query: 'ambient instrumental study focus' },
  { id: 'rnb', label: 'R&B Soul', query: 'smooth r&b soul hits' },
  { id: 'electronic', label: 'Electronic', query: 'electronic synthwave house hits' },
  { id: 'acoustic', label: 'Acoustic', query: 'indie acoustic folk unplugged' },
  { id: 'jpop', label: 'J-Pop & Anime', query: 'jpop anime trending hits' },
];

function pickChartStartIndex(length: number): number {
  if (length <= 1) return 0;
  return Math.floor(Math.random() * length);
}

export function ChartsView() {
  const { settings, playTrack, currentTrack, openDetail } = useMusic();
  const [activeChart, setActiveChart] = useState(CHART_QUERIES[0].id);
  const [activeMood, setActiveMood] = useState<MoodTile | null>(null);
  const [items, setItems] = useState<HomeShelfItem[]>([]);
  const [newReleases, setNewReleases] = useState<AlbumSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const selected = CHART_QUERIES.find((c) => c.id === activeChart) || CHART_QUERIES[0];
    const searchQuery = activeMood ? activeMood.query : selected.query;
    const searchType = activeMood ? 'songs' : selected.type;
    let cancelled = false;

    const loadCharts = async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/music/search?q=${encodeURIComponent(searchQuery)}&type=${searchType}&gl=${settings.region}`
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { results?: HomeShelfItem[] };
        const found = data.results ?? [];
        // Remembered for the recommendation engine, with the mood label when one is chosen
        getTrackCache().remember(
          found.filter((i): i is Track & { kind: 'TRACK' } => i.kind === 'TRACK'),
          { tag: activeMood ? labelTag(activeMood.id) : undefined }
        );
        if (!cancelled) setItems(found);
      } catch {
        // No sample songs: an empty list shows the error state with a retry button
        if (!cancelled) setItems([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadCharts();

    return () => {
      cancelled = true;
    };
  }, [activeChart, activeMood, settings.region, reloadKey]);

  // Fetch New Releases showcase albums for Explore
  useEffect(() => {
    let cancelled = false;
    const loadReleases = async () => {
      try {
        const res = await fetch(
          `/api/music/search?q=${encodeURIComponent('new album release 2026')}&type=albums&gl=${settings.region}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as { results?: HomeShelfItem[] };
        const albums = (data.results || []).filter(
          (i): i is AlbumSummary & { kind: 'ALBUM' } => i.kind === 'ALBUM'
        );
        if (!cancelled && albums.length > 0) {
          setNewReleases(albums.slice(0, 10));
        }
      } catch {
        // ignore optional carousel failure
      }
    };
    void loadReleases();
    return () => {
      cancelled = true;
    };
  }, [settings.region]);

  const tracks = items.filter(
    (i): i is Track & { kind: 'TRACK' } => i.kind === 'TRACK'
  );
  const podiumTracks = tracks.slice(0, 3);
  const restTracks = tracks.slice(3);

  const handleShuffleChart = () => {
    if (tracks.length === 0) return;
    const idx = pickChartStartIndex(tracks.length);
    playTrack(tracks[idx], tracks);
  };

  return (
    <div
      data-testid="explore-charts-view"
      className="space-y-7 pb-36 bg-[var(--m3-bg)] relative isolate"
    >
      {/* Expressive Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          {/* On mobile the top bar already shows the page title */}
          <h1 className="hidden lg:block text-3xl sm:text-4xl font-bold tracking-tight text-white">
            Jelajah
          </h1>
        </div>

        {tracks.length > 0 && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => playTrack(tracks[0], tracks)}
              className="h-11 px-5 rounded-full bg-white text-[#09090B] text-sm font-bold flex items-center gap-2 hover:bg-white/90 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>Putar chart</span>
            </button>
            <button
              type="button"
              onClick={handleShuffleChart}
              aria-label="Acak chart"
              className="h-11 px-4 rounded-full bg-[var(--m3-surface-high)] text-sm font-bold text-white hover:bg-white/[0.14] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Shuffle className="w-4 h-4" aria-hidden="true" />
              <span>Acak</span>
            </button>
          </div>
        )}
      </div>

      {/* Moods & Genres Expressive Tile Strip */}
      <section className="space-y-2.5 bg-[var(--m3-bg)]">
        <div className="flex items-center justify-between">
          <h2 className="text-[19px] font-bold tracking-tight text-white">Suasana & genre</h2>
          {activeMood && (
            <button
              type="button"
              onClick={() => setActiveMood(null)}
              className="inline-flex items-center gap-1 min-h-[44px] text-[13px] font-semibold text-[#A1A1AA] hover:text-white"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Hapus pilihan</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
          {MOOD_GENRE_TILES.map((tile) => {
            const selected = activeMood?.id === tile.id;
            return (
              <button
                key={tile.id}
                type="button"
                data-testid={`explore-mood-${tile.id}`}
                onClick={() => setActiveMood(selected ? null : tile)}
                aria-pressed={selected}
                className={cn(
                  'h-10 px-4 rounded-full text-[13.5px] font-semibold flex items-center transition-colors whitespace-nowrap shrink-0',
                  selected
                    ? 'bg-white text-[#09090B]'
                    : 'bg-[var(--m3-surface-high)] text-white hover:bg-white/[0.14]'
                )}
              >
                <span>{tile.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Chart Category Switcher */}
      <div
        role="tablist"
        aria-label="Chart sections"
        className="flex items-center gap-2 overflow-x-auto no-scrollbar bg-[var(--m3-bg)]"
      >
        {CHART_QUERIES.map((chart) => {
          const active = !activeMood && activeChart === chart.id;
          return (
            <button
              key={chart.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveMood(null);
                setActiveChart(chart.id);
              }}
              className={cn(
                'h-10 px-4 rounded-full text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0',
                active
                  ? 'bg-[var(--m3-primary-container)] text-[var(--m3-on-primary-container)] shadow-sm'
                  : 'metro-surface text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              )}
            >
              {chart.label}
            </button>
          );
        })}
      </div>

      {/* Main Chart Body: Top 3 Expressive Podium + #4+ Ranked List */}
      {loading ? (
        <TrackListSkeleton rows={10} />
      ) : tracks.length > 0 ? (
        <div className="space-y-6">
          {/* Top 3 Featured Podium Spotlight */}
          {podiumTracks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[19px] font-bold tracking-tight text-white">
                  {activeMood ? `Teratas: ${activeMood.label}` : 'Top 3'}
                </h2>
              </div>

              <div
                data-testid="charts-podium-grid"
                className="grid grid-cols-1 md:grid-cols-3 gap-3.5"
              >
                {podiumTracks.map((track, idx) => {
                  const active = currentTrack?.videoId === track.videoId;
                  return (
                    <div
                      key={`${track.videoId}-podium-${idx}`}
                      className={cn(
                        'relative overflow-hidden p-4 rounded-[16px] bg-[var(--m3-surface)] hover:bg-[var(--m3-surface-high)] transition-colors group flex flex-col justify-between gap-3',
                        active && 'ring-2 ring-white/60'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={cn(
                            'text-[13px] font-bold tabular-nums text-[#A1A1AA]'
                          )}
                        >
                          <span>#{idx + 1} Trending</span>
                        </span>
                        <TrackContextMenu track={track} />
                      </div>

                      <button
                        type="button"
                        onClick={() => playTrack(track, tracks)}
                        className="flex items-center gap-3.5 text-left min-w-0 w-full"
                      >
                        <div className="relative w-18 h-18 sm:w-20 sm:h-20 shrink-0 rounded-2xl overflow-hidden shadow-md">
                          <ArtworkImage
                            src={track.thumbnail}
                            alt={track.title}
                            className="w-full h-full"
                            rounded=""
                            sizeHint="sm"
                            nowPlaying={active}
                          />
                          {!active && (
                            <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Play className="w-6 h-6 text-white fill-current" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-base font-bold leading-snug line-clamp-2">
                            {track.title}
                          </p>
                          <p className="text-xs opacity-75 truncate mt-1">
                            {track.artist}
                            {track.duration !== null && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-mono-nums">
                                  {formatDuration(track.duration)}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* #4+ Ranked List */}
          {restTracks.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">
                Full Rankings
              </h2>
              <div className="rounded-[28px] metro-surface divide-y divide-black/5 dark:divide-white/[0.06]">
                {restTracks.map((track, idx) => {
                  const rank = idx + 4;
                  const active = currentTrack?.videoId === track.videoId;
                  return (
                    <div
                      key={`${track.videoId}-${rank}`}
                      className={cn(
                        'flex items-center gap-3 px-3 sm:px-4 py-2.5 first:rounded-t-[28px] last:rounded-b-[28px] transition-colors',
                        active
                          ? 'bg-[var(--m3-primary-soft)]'
                          : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                      )}
                    >
                      <span className="w-7 text-center text-xs font-mono-nums font-bold text-slate-400 shrink-0">
                        {rank}
                      </span>

                      <button
                        type="button"
                        onClick={() => playTrack(track, tracks)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <ArtworkImage
                          src={track.thumbnail}
                          alt={track.title}
                          className="w-12 h-12"
                          rounded="rounded-xl"
                          sizeHint="sm"
                          nowPlaying={active}
                        />
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              'text-sm font-semibold truncate',
                              active
                                ? 'text-[var(--m3-primary)]'
                                : 'text-slate-900 dark:text-white'
                            )}
                          >
                            {track.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {track.artist}
                            {track.duration !== null && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-mono-nums">
                                  {formatDuration(track.duration)}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>

                      <TrackContextMenu track={track} />
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      ) : items.length === 0 ? (
        <div role="status" className="rounded-[14px] bg-[var(--m3-surface)] px-4 py-3 flex items-center gap-3">
          <p className="flex-1 text-[13.5px] text-[#D4D4D8]">
            Tangga lagu gagal dimuat. Cek koneksi internet, lalu coba lagi.
          </p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="h-9 px-3.5 rounded-full bg-white text-black text-[13px] font-bold shrink-0 hover:bg-white/90 active:scale-95 transition"
          >
            Muat ulang
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {items.map((item, idx) => {
            if (item.kind !== 'PLAYLIST') return null;
            return (
              <button
                key={`${item.playlistId}-${idx}`}
                type="button"
                onClick={() =>
                  openDetail({
                    kind: 'playlist',
                    id: item.playlistId,
                    title: item.title,
                    thumbnail: item.thumbnail,
                  })
                }
                className="text-left group space-y-2.5 p-3 rounded-[24px] metro-surface hover:bg-[var(--m3-surface-high)] transition-colors"
              >
                <ArtworkImage
                  src={item.thumbnail}
                  alt={item.title}
                  className="w-full aspect-square"
                  rounded="rounded-2xl"
                />
                <div className="flex items-start gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-[var(--m3-primary)] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {item.artist}
                    </p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* New Releases Horizontal Showcase */}
      {newReleases.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white flex items-center gap-2">
              <Disc3 className="w-4 h-4 text-[var(--m3-primary)]" />
              <span>New Releases</span>
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Albums & Singles
            </span>
          </div>

          <div className="flex gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {newReleases.map((alb) => (
              <button
                key={alb.albumId}
                type="button"
                onClick={() =>
                  openDetail({
                    kind: 'album',
                    id: alb.albumId,
                    title: alb.title,
                    thumbnail: alb.thumbnail,
                  })
                }
                className="w-40 sm:w-44 shrink-0 text-left p-2.5 rounded-[22px] metro-surface hover:bg-[var(--m3-surface-high)] transition-colors group space-y-2"
              >
                <ArtworkImage
                  src={alb.thumbnail}
                  alt={alb.title}
                  className="w-full aspect-square shadow-sm"
                  rounded="rounded-2xl"
                />
                <div className="px-0.5">
                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate group-hover:text-[var(--m3-primary)] transition-colors">
                    {alb.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {alb.artist}
                    {alb.year ? ` · ${alb.year}` : ''}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
