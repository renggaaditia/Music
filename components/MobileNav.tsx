'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';
import { ArtworkImage } from './ArtworkImage';
import { useMusic } from './MusicProvider';
import {
  RmChevronLeft,
  RmExplore,
  RmGear,
  RmHeart,
  RmHeartOutline,
  RmHome,
  RmHomeOutline,
  RmLibrary,
  RmPause,
  RmPlay,
  RmSearch,
} from './RmIcons';
import type { NavTab } from '@/lib/metrolist/types';
import { cn } from '@/lib/utils';

const MOBILE_TABS: Array<{ id: NavTab; label: string }> = [
  { id: 'home', label: 'Beranda' },
  { id: 'search', label: 'Cari' },
  { id: 'charts', label: 'Jelajah' },
  { id: 'library', label: 'Koleksi' },
];

const PAGE_TITLES: Partial<Record<NavTab, string>> = {
  search: 'Cari',
  charts: 'Jelajah',
  library: 'Koleksi',
  settings: 'Pengaturan',
};

export function MobileTopBar() {
  const { setActiveTab, activeTab, openDetail, detailTarget } = useMusic();

  // Home draws its own header (app icon, mood chips, settings)
  if (activeTab === 'home' && !detailTarget) {
    return <div className="lg:hidden h-3" aria-hidden="true" />;
  }

  const title = detailTarget ? null : PAGE_TITLES[activeTab] ?? 'RMusic';

  return (
    <header className="lg:hidden sticky top-0 z-30 h-[60px] px-4 flex items-center gap-3 bg-[var(--m3-bg)]/95">
      {detailTarget ? (
        <button
          type="button"
          onClick={() => openDetail(null)}
          aria-label="Kembali"
          className="w-11 h-11 -ml-2 flex items-center justify-center rounded-full text-white hover:bg-white/10 active:bg-white/15 transition-colors"
        >
          <RmChevronLeft className="w-6 h-6" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setActiveTab('home');
            openDetail(null);
          }}
          aria-label="Ke Beranda"
          className="shrink-0 rounded-[9px]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.png" alt="" width={34} height={34} className="w-[34px] h-[34px] rounded-[9px]" />
        </button>
      )}

      {title && (
        <h1 className="flex-1 min-w-0 text-[26px] font-extrabold tracking-[-0.03em] text-white truncate">
          {title}
        </h1>
      )}
      {!title && <div className="flex-1" />}

      {activeTab !== 'settings' && (
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          aria-label="Pengaturan"
          className="w-11 h-11 -mr-2 flex items-center justify-center rounded-full text-white hover:bg-white/10 active:bg-white/15 transition-colors"
        >
          <RmGear className="w-6 h-6" />
        </button>
      )}
    </header>
  );
}

export function MobileBottomTabs() {
  const {
    activeTab,
    setActiveTab,
    detailTarget,
    openDetail,
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    togglePlayPause,
    setIsNowPlayingOpen,
    history,
    likedTracks,
    playTrack,
    toggleLike,
    isLiked,
  } = useMusic();

  const progress =
    currentTrack && duration > 0
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : 0;

  const handlePlayIdleOrToggle = () => {
    if (currentTrack) {
      togglePlayPause();
      return;
    }
    const fallbackQueue = [...history.map((h) => h.track), ...likedTracks];
    if (fallbackQueue.length > 0) {
      playTrack(fallbackQueue[0], fallbackQueue);
    } else {
      setActiveTab('home');
    }
  };

  const handleMiniBarTap = () => {
    if (currentTrack) {
      setIsNowPlayingOpen(true);
    } else {
      handlePlayIdleOrToggle();
    }
  };

  const handleSelectTab = (tabId: NavTab) => {
    openDetail(null);
    setActiveTab(tabId);
  };

  return (
    <div
      data-testid="mobile-default-dock"
      data-dock-style="default"
      className="lg:hidden fixed inset-x-0 bottom-0 z-40"
    >
      {/* Solid backing so list content never shows between the floating bars */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[var(--m3-bg)]" />

      <div className="relative px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex flex-col gap-2 max-w-md mx-auto">
        {/* RMusic glass mini player */}
        {currentTrack && (
          <div className="rm-float relative h-[60px] rounded-[22px] pl-[9px] pr-1.5 flex items-center gap-2.5 overflow-hidden">
            <div className="pointer-events-none absolute left-[18px] right-[18px] bottom-0 h-[2px] bg-white/20 rounded-full overflow-hidden">
              <div
                className="h-full bg-white transition-[width] duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>

            <button
              type="button"
              onClick={handleMiniBarTap}
              aria-label={`Buka pemutar: ${currentTrack.title}`}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left h-full"
            >
              <ArtworkImage
                src={currentTrack.thumbnail}
                alt=""
                className="w-[42px] h-[42px] shrink-0"
                rounded="rounded-[9px]"
                sizeHint="sm"
              />
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-bold text-white truncate leading-tight">
                  {currentTrack.title}
                </p>
                <p className="text-[12.5px] font-medium text-white/80 truncate leading-tight mt-0.5">
                  {currentTrack.artist}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleLike(currentTrack)}
              aria-pressed={isLiked(currentTrack.videoId)}
              aria-label={
                isLiked(currentTrack.videoId)
                  ? 'Hapus dari Lagu Disukai'
                  : 'Simpan ke Lagu Disukai'
              }
              className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full hover:bg-white/10 active:scale-90 transition"
            >
              {isLiked(currentTrack.videoId) ? (
                <RmHeart className="w-6 h-6 text-[var(--m3-primary)]" />
              ) : (
                <RmHeartOutline className="w-6 h-6 text-white" />
              )}
            </button>
            <button
              type="button"
              onClick={handlePlayIdleOrToggle}
              aria-label={isPlaying ? 'Jeda' : 'Putar'}
              className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-white hover:bg-white/10 active:scale-90 transition"
            >
              {isBuffering ? (
                <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
              ) : isPlaying ? (
                <RmPause className="w-6 h-6" />
              ) : (
                <RmPlay className="w-6 h-6" />
              )}
            </button>
          </div>
        )}

        {/* RMusic glass tab bar */}
        <nav
          aria-label="Navigasi utama"
          className="rm-float h-[66px] rounded-[33px] p-[5px] grid grid-cols-4"
        >
          {MOBILE_TABS.map((tab) => {
            const isActive = activeTab === tab.id && !detailTarget;
            const Icon =
              tab.id === 'home'
                ? isActive
                  ? RmHome
                  : RmHomeOutline
                : tab.id === 'search'
                  ? RmSearch
                  : tab.id === 'charts'
                    ? RmExplore
                    : RmLibrary;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex flex-col items-center justify-center gap-[3px] rounded-[28px] transition-colors active:scale-95',
                  isActive
                    ? 'bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] text-white'
                    : 'text-white/80 hover:text-white'
                )}
              >
                <Icon
                  className={cn('w-6 h-6', isActive && 'text-[var(--m3-primary)]')}
                />
                <span className="text-[11px] font-semibold leading-none">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
