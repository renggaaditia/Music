'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Play,
  Radio,
} from 'lucide-react';
import { useMusic } from './MusicProvider';
import { RmCheckCircle, RmGear, RmHeart, RmPlay, RmPlusCircle } from './RmIcons';
import { useArtworkColor } from '@/lib/useArtworkColor';
import { ArtworkImage } from './ArtworkImage';
import { TrackContextMenu } from './TrackContextMenu';
import {
  HomeShelvesSkeleton,
  QuickPicksSkeleton,
} from './Skeletons';
import {
  buildKeepListening,
  buildQuickPicks,
  buildSpeedDial,
} from '@/lib/metrolist/recommendations';
import type { HomeShelf, HomeShelfItem, Track } from '@/lib/metrolist/types';
import { recommendedForHome } from '@/lib/reco/homeShelves';
import { labelTag } from '@/lib/reco/labels';
import { getTrackCache } from '@/lib/reco/trackCache';

const HOME_MOOD_CHIPS = [
  { id: 'all', label: 'Semua', query: '' },
  { id: 'relax', label: 'Santai', query: 'Chill Relax Acoustic Music' },
  { id: 'energize', label: 'Semangat', query: 'Upbeat Energy Dance Pop' },
  { id: 'focus', label: 'Fokus', query: 'Lofi Study Focus Beats' },
  { id: 'workout', label: 'Olahraga', query: 'Workout Gym Phonk Hits' },
  { id: 'commute', label: 'Perjalanan', query: 'Feel Good Road Trip Hits' },
  { id: 'sad', label: 'Galau', query: 'Sad Ballad Acoustic Songs' },
];

interface HomePayload {
  shelves: HomeShelf[];
  trendingTracks: Track[];
  region: string;
  source: string;
}

/** Remembers the songs of the home page for the recommendation engine. */
function rememberHome(data: HomePayload) {
  const tracks: Track[] = [...(data.trendingTracks || [])];
  for (const shelf of data.shelves || []) {
    for (const item of shelf.items) if (item.kind === 'TRACK') tracks.push(item);
  }
  getTrackCache().remember(tracks);
}

function TrackShelf({
  title,
  tracks,
  currentId,
  onPlay,
}: {
  title: string;
  tracks: Track[];
  currentId?: string;
  onPlay: (track: Track) => void;
}) {
  if (tracks.length === 0) return null;
  return (
    <section className="space-y-3 cv-auto" aria-label={title}>
      <h2 className="text-[20px] font-bold tracking-[-0.01em]">{title}</h2>
      <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
        {tracks.slice(0, 12).map((track) => {
          const active = track.videoId === currentId;
          return (
            <button
              key={track.videoId}
              type="button"
              onClick={() => onPlay(track)}
              aria-label={`Putar ${track.title}`}
              className="w-[140px] shrink-0 text-left active:opacity-80"
            >
              <ArtworkImage
                src={track.thumbnail}
                alt=""
                className="w-[140px] h-[140px]"
                rounded="rounded-[10px]"
                sizeHint="md"
              />
              <p
                className={`mt-2 text-[14px] font-semibold truncate ${
                  active ? 'text-[var(--m3-primary)]' : 'text-white'
                }`}
              >
                {track.title}
              </p>
              <p className="text-[13px] text-[#A1A1AA] truncate">{track.artist}</p>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ContinueListeningCard({
  track,
  isCurrent,
  isPlaying,
  liked,
  onPlay,
  onToggleLike,
  onRadio,
}: {
  track: Track;
  isCurrent: boolean;
  isPlaying: boolean;
  liked: boolean;
  onPlay: () => void;
  onToggleLike: () => void;
  onRadio: () => void;
}) {
  const { c1 } = useArtworkColor(track.thumbnail);
  return (
    <section aria-labelledby="continue-heading" className="space-y-3">
      <h2 id="continue-heading" className="text-[22px] font-extrabold tracking-[-0.02em]">
        Lanjut dengar
      </h2>
      <div
        className="rounded-[18px] p-3 flex gap-3.5 transition-colors duration-500"
        style={{ background: c1 }}
      >
        <button
          type="button"
          onClick={onPlay}
          aria-label={`Putar ${track.title}`}
          className="w-[128px] h-[128px] shrink-0 rounded-[10px] overflow-hidden"
        >
          <ArtworkImage src={track.thumbnail} alt="" className="w-full h-full" rounded="" sizeHint="md" />
        </button>
        <div className="min-w-0 flex-1 flex flex-col">
          <p className="text-[12.5px] font-semibold text-white/90 truncate">
            {isCurrent ? 'Sedang diputar' : 'Lagu'} · {track.artist}
          </p>
          <p className="mt-1.5 text-[24px] font-extrabold leading-[1.05] tracking-[-0.02em] text-white line-clamp-3">
            {track.title}
          </p>
          <div className="mt-auto pt-2 flex items-center justify-between">
            <div className="flex items-center -ml-2">
              <button
                type="button"
                onClick={onToggleLike}
                aria-pressed={liked}
                aria-label={liked ? 'Hapus dari Lagu Disukai' : 'Simpan ke Lagu Disukai'}
                className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors"
              >
                {liked ? <RmCheckCircle className="w-6 h-6" /> : <RmPlusCircle className="w-6 h-6" />}
              </button>
              <button
                type="button"
                onClick={onRadio}
                aria-label={`Putar radio dari ${track.title}`}
                className="w-11 h-11 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors"
              >
                <Radio className="w-[22px] h-[22px]" aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              onClick={onPlay}
              aria-label={isCurrent && isPlaying ? 'Sedang diputar' : `Putar ${track.title}`}
              className="w-11 h-11 rounded-full bg-white text-[#111] flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
            >
              <RmPlay className="w-6 h-6" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function HomeView() {
  const {
    history,
    likedTracks,
    playTrack,
    currentTrack,
    isPlaying,
    openDetail,
    settings,
    setActiveTab,
    startRadio,
    isLiked,
    toggleLike,
  } = useMusic();

  // Shown when the home feed cannot load; offers a retry instead of failing silently
  const [homeError, setHomeError] = useState(false);

  const [homeData, setHomeData] = useState<HomePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedMood, setSelectedMood] = useState<string>('all');
  const [moodTracks, setMoodTracks] = useState<Track[] | null>(null);
  const [moodLoading, setMoodLoading] = useState(false);

  const refreshHome = useCallback(async () => {
    setLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (settings.ytCookie.trim()) {
        headers['x-yt-cookie'] = settings.ytCookie.trim();
      }
      const res = await fetch(`/api/music/home?gl=${settings.region}`, {
        headers,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as HomePayload;
      rememberHome(data);
      setHomeData(data);
      setHomeError(false);
    } catch {
      // keep existing or seeded fallback, and tell the user
      setHomeError(true);
    } finally {
      setLoading(false);
    }
  }, [settings.region, settings.ytCookie]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const headers: Record<string, string> = {};
        if (settings.ytCookie.trim()) {
          headers['x-yt-cookie'] = settings.ytCookie.trim();
        }
        const res = await fetch(`/api/music/home?gl=${settings.region}`, {
          headers,
        });
        if (!res.ok) {
          if (!cancelled) setHomeError(true);
          return;
        }
        const data = (await res.json()) as HomePayload;
        rememberHome(data);
        if (!cancelled) {
          setHomeData(data);
        }
      } catch {
        if (!cancelled) setHomeError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [settings.region, settings.ytCookie]);

  // Fetch live tracks for selected Trending Genre chip
  const handleSelectMood = async (chipId: string, query: string) => {
    setSelectedMood(chipId);
    if (chipId === 'all' || !query) {
      setMoodTracks(null);
      return;
    }
    setMoodLoading(true);
    try {
      const res = await fetch(
        `/api/music/search?q=${encodeURIComponent(query)}&type=songs&gl=${settings.region}`
      );
      if (!res.ok) throw new Error('Mood fetch failed');
      const data = (await res.json()) as { results?: HomeShelfItem[] };
      const tracks = (data.results || [])
        .filter((i): i is Track & { kind: 'TRACK' } => i.kind === 'TRACK')
        .filter((t) => !settings.hideVideoSongs || t.type !== 'VIDEO');
      getTrackCache().remember(tracks, { tag: labelTag(chipId) });
      setMoodTracks(tracks);
    } catch {
      setMoodTracks([]);
    } finally {
      setMoodLoading(false);
    }
  };

  const remoteTracks = useMemo(() => {
    const base = homeData?.trendingTracks || [];
    return settings.hideVideoSongs
      ? base.filter((t) => t.type !== 'VIDEO')
      : base;
  }, [homeData, settings.hideVideoSongs]);

  const speedDial = useMemo(
    () =>
      buildSpeedDial({
        history,
        likedTracks,
        remoteCandidates: remoteTracks,
        settings,
        limit: 8,
      }),
    [history, likedTracks, remoteTracks, settings]
  );

  const quickPicks = useMemo(
    () =>
      buildQuickPicks({
        history,
        likedTracks,
        remoteCandidates: remoteTracks,
        settings,
        limit: 12,
      }),
    [history, likedTracks, remoteTracks, settings]
  );

  const keepListening = useMemo(
    () =>
      buildKeepListening({
        history,
        settings,
        limit: 10,
      }),
    [history, settings]
  );

  // "Rekomendasi untukmu": the same candidates and scoring as the smart queue, best first, no random draw.
  // It leaves out whatever the page shows elsewhere, so no song appears twice.
  const recommended = useMemo(
    () =>
      recommendedForHome({
        history,
        hideVideos: settings.hideVideoSongs,
        shown: [...speedDial.slice(0, 7), ...keepListening, ...remoteTracks.slice(0, 12)],
      }),
    [history, settings.hideVideoSongs, speedDial, keepListening, remoteTracks]
  );

  const spotlightTrack = useMemo(() => {
    return currentTrack || quickPicks[0] || speedDial[0] || remoteTracks[0] || null;
  }, [currentTrack, quickPicks, speedDial, remoteTracks]);

  return (
    <div className="space-y-7 pb-8">
      {/* RMusic header: app icon, mood chips, settings */}
      <div className="flex items-center gap-2.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.png" alt="RMusic" width={34} height={34} className="w-[34px] h-[34px] rounded-[9px] shrink-0" />
        <div
          role="group"
          aria-label="Filter suasana"
          className="flex-1 min-w-0 flex items-center gap-2 overflow-x-auto no-scrollbar"
        >
          {HOME_MOOD_CHIPS.map((chip) => {
            const active = selectedMood === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => void handleSelectMood(chip.id, chip.query)}
                className={`px-[15px] h-[34px] rounded-[17px] text-[13.5px] font-semibold shrink-0 transition-colors ${
                  active
                    ? 'bg-[var(--m3-primary-container)] text-white'
                    : 'bg-[var(--m3-surface-high)] text-white hover:bg-white/[0.14]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          aria-label="Pengaturan"
          className="w-11 h-11 -mr-1.5 rounded-full flex items-center justify-center text-white hover:bg-white/10 transition-colors shrink-0"
        >
          <RmGear className="w-6 h-6" />
        </button>
      </div>

      {/* Error state: feed could not load (offline, or YouTube Music refused) */}
      {homeError && !loading && (
        <div role="status" className="rounded-[14px] bg-[var(--m3-surface)] px-4 py-3 flex items-center gap-3">
          <p className="flex-1 text-[13.5px] text-[#D4D4D8]">
            Beranda gagal dimuat. Cek koneksi internet, lalu coba lagi.
          </p>
          <button
            type="button"
            onClick={() => void refreshHome()}
            className="h-9 px-3.5 rounded-full bg-white text-black text-[13px] font-bold shrink-0 hover:bg-white/90 active:scale-95 transition"
          >
            Muat ulang
          </button>
        </div>
      )}

      {/* Mood Filtered Results (when a mood chip is selected) */}
      {selectedMood !== 'all' && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[20px] font-bold tracking-tight">
              Mix {HOME_MOOD_CHIPS.find((c) => c.id === selectedMood)?.label}
            </h2>
            {moodTracks && moodTracks.length > 0 && (
              <button
                type="button"
                onClick={() => playTrack(moodTracks[0], moodTracks)}
                className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-full bg-[var(--m3-primary)] text-[var(--m3-on-primary)] text-[12px] font-semibold"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Putar mix
              </button>
            )}
          </div>

          {moodLoading ? (
            <QuickPicksSkeleton />
          ) : moodTracks && moodTracks.length > 0 ? (
            <div className="rounded-3xl metro-surface divide-y divide-black/5 dark:divide-white/[0.06]">
              {moodTracks.slice(0, 10).map((track, idx) => {
                const active = currentTrack?.videoId === track.videoId;
                return (
                  <div
                    key={`${track.videoId}-${idx}`}
                    className={`group flex items-center gap-3 px-3 sm:px-4 py-2.5 transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05] ${
                      active ? 'bg-[var(--m3-primary)]/[0.10]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => playTrack(track, moodTracks)}
                      className="flex items-center gap-3 flex-1 min-w-0 text-left"
                    >
                      <ArtworkImage
                        src={track.thumbnail}
                        alt={track.title}
                        className="w-12 h-12 rounded-xl shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-[14px] font-semibold truncate ${
                            active ? 'text-[var(--m3-primary)]' : ''
                          }`}
                        >
                          {track.title}
                        </p>
                        <p className="text-[12.5px] opacity-60 truncate">
                          {track.artist}
                        </p>
                      </div>
                    </button>
                    <TrackContextMenu track={track} />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-3xl metro-surface p-6 text-[13.5px] opacity-65">
              Belum ada lagu untuk suasana ini. Coba suasana lain.
            </div>
          )}
        </section>
      )}

      {/* Main Personalized Home Sections */}
      {selectedMood === 'all' && (
        <>
          {/* 1. Quick-access grid: Liked Songs first, then recent tracks */}
          <section aria-label="Akses cepat" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => {
                openDetail(null);
                setActiveTab('library');
              }}
              className="flex items-center gap-2.5 h-14 rounded-[10px] overflow-hidden bg-[var(--m3-surface)] hover:bg-[var(--m3-surface-high)] text-left transition-colors active:opacity-80"
            >
              <span className="w-14 h-14 shrink-0 flex items-center justify-center bg-[var(--m3-primary-container)] text-white">
                <RmHeart className="w-6 h-6" />
              </span>
              <span className="flex-1 min-w-0 pr-2 text-[13px] font-bold leading-tight text-white line-clamp-2">
                Lagu Disukai
              </span>
            </button>
            {speedDial.slice(0, 7).map((track) => {
              const active = currentTrack?.videoId === track.videoId;
              return (
                <button
                  key={`sd-${track.videoId}`}
                  type="button"
                  onClick={() => playTrack(track, speedDial)}
                  aria-label={`Putar ${track.title}`}
                  className="flex items-center gap-2.5 h-14 rounded-[10px] overflow-hidden bg-[var(--m3-surface)] hover:bg-[var(--m3-surface-high)] text-left transition-colors active:opacity-80"
                >
                  <ArtworkImage
                    src={track.thumbnail}
                    alt=""
                    className="w-14 h-14 shrink-0"
                    rounded="rounded-none"
                    sizeHint="sm"
                  />
                  <span
                    className={`flex-1 min-w-0 text-[13px] font-bold leading-tight line-clamp-2 ${
                      active ? 'text-[var(--m3-primary)]' : 'text-white'
                    }`}
                  >
                    {track.title}
                  </span>
                  {active && isPlaying && (
                    <span aria-label="Sedang diputar" className="mr-2.5 flex items-end gap-[2px] h-3.5 shrink-0">
                      <i className="w-[3px] h-2 rounded-[1px] bg-[var(--m3-primary)]" />
                      <i className="w-[3px] h-3.5 rounded-[1px] bg-[var(--m3-primary)]" />
                      <i className="w-[3px] h-2.5 rounded-[1px] bg-[var(--m3-primary)]" />
                    </span>
                  )}
                </button>
              );
            })}
          </section>

          {/* 2. Continue listening: the song's own color fills the card (focal point) */}
          {spotlightTrack && (
            <ContinueListeningCard
              track={spotlightTrack}
              isCurrent={currentTrack?.videoId === spotlightTrack.videoId}
              isPlaying={isPlaying}
              liked={isLiked(spotlightTrack.videoId)}
              onPlay={() =>
                playTrack(spotlightTrack, quickPicks.length > 0 ? quickPicks : remoteTracks)
              }
              onToggleLike={() => toggleLike(spotlightTrack)}
              onRadio={() => void startRadio(spotlightTrack)}
            />
          )}

          {/* Fresh install: nothing played yet, so point to where songs are found */}
          {keepListening.length === 0 && quickPicks.length === 0 && (
            <section
              aria-labelledby="home-empty-heading"
              className="rounded-[16px] bg-[var(--m3-surface)] px-4 py-5 space-y-3"
            >
              <h2 id="home-empty-heading" className="text-[17px] font-bold">
                Belum ada lagu yang kamu putar
              </h2>
              <p className="text-[14px] text-[#A1A1AA] leading-relaxed">
                Lagu yang sering kamu putar akan muncul di sini. Mulai dari Cari atau Jelajah.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('search')}
                className="h-11 px-5 rounded-full bg-white text-[#09090B] text-[14px] font-bold hover:bg-white/90 transition-colors"
              >
                Cari lagu
              </button>
            </section>
          )}

          {/* 3. Simple shelves: cover + title, one look for all */}
          <TrackShelf
            title="Sering kamu putar"
            tracks={keepListening}
            currentId={currentTrack?.videoId}
            onPlay={(t) => playTrack(t, keepListening)}
          />
          <TrackShelf
            title="Rekomendasi untukmu"
            tracks={recommended}
            currentId={currentTrack?.videoId}
            onPlay={(t) => playTrack(t, recommended)}
          />
          {loading && !homeData ? (
            <HomeShelvesSkeleton />
          ) : (
            <TrackShelf
              title="Sedang tren"
              tracks={remoteTracks}
              currentId={currentTrack?.videoId}
              onPlay={(t) => playTrack(t, remoteTracks)}
            />
          )}
        </>
      )}
    </div>
  );
}
