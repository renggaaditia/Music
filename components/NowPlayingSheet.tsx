'use client';

import React, { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Loader2,
  MessageSquareQuote,
  MoonStar,
  Radio,
  Search,
  Share2,
  Sliders,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { AodPlayerOverlay } from './AodPlayerOverlay';
import { ArtworkImage } from './ArtworkImage';
import { EqualizerSheet, SleepTimerSheet } from './AudioToolsModals';
import { LyricsShareModal } from './LyricsShareModal';
import { useMusic } from './MusicProvider';
import { PlayerSlider } from './PlayerSlider';
import { SyncedLyricsView } from './SyncedLyricsView';
import { formatDuration } from '@/lib/metrolist/lyrics';
import { recommendationRunStarts } from '@/lib/reco/queueLabels';
import { cn } from '@/lib/utils';
import { inkFor, useArtworkColor } from '@/lib/useArtworkColor';
import {
  RmChevronDown,
  RmChevronLeft,
  RmHeart,
  RmHeartOutline,
  RmLyrics,
  RmMore,
  RmNext,
  RmPause,
  RmPlay,
  RmPlus,
  RmPrev,
  RmQueue,
  RmRepeat,
  RmShuffle,
} from './RmIcons';


export function NowPlayingSheet() {
  const {
    isNowPlayingOpen,
    setIsNowPlayingOpen,
    nowPlayingTab,
    setNowPlayingTab,
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    queueState,
    recommendedIds,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    toggleShuffle,
    cycleRepeat,
    isLiked,
    toggleLike,
    openPlaylistPicker,
    startRadio,
    lyrics,
    lyricsLoading,
    jumpToQueueIndex,
    removeQueueIndex,
    moveQueueItem,
    sleepTimerMinutes,
    sleepTimerEndOfTrack,
    settings,
    updateSettings,
    showVideoStage,
    setShowVideoStage,
  } = useMusic();

  const [aodOpen, setAodOpen] = useState(false);
  const [shareLyricsOpen, setShareLyricsOpen] = useState(false);
  const [eqOpen, setEqOpen] = useState(false);
  const [sleepSheetOpen, setSleepSheetOpen] = useState(false);
  const [queueFilter, setQueueFilter] = useState('');
  const [toolsOpen, setToolsOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const toolsWrapRef = useRef<HTMLDivElement | null>(null);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);

  // Close the options menu on a tap outside it or on Escape, and move focus into it when it opens
  useEffect(() => {
    if (!toolsOpen) return;
    toolsMenuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        toolsWrapRef.current &&
        !toolsWrapRef.current.contains(target) &&
        !toolsMenuRef.current?.contains(target)
      ) {
        setToolsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [toolsOpen]);
  const artColors = useArtworkColor(currentTrack?.thumbnail);

  if (!currentTrack) return null;

  const liked = isLiked(currentTrack.videoId);
  const remainingSec = Math.max(0, duration - currentTime);
  // One "Rekomendasi" title above each run of songs the smart queue chose; hidden while filtering
  const runStarts =
    nowPlayingTab === 'queue' && queueFilter.trim() === ''
      ? recommendationRunStarts(queueState.queue, recommendedIds)
      : null;

  return (
    <AnimatePresence>
      {isNowPlayingOpen && (
        <motion.div
          key="now-playing-sheet"
          initial={{ y: '100%', opacity: 0.7 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: '100%', opacity: 0.7 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label="Sedang diputar"
          className="fixed inset-0 z-50 bg-[var(--m3-bg)] flex flex-col overflow-hidden"
        >
          {/* Song color fills the screen (taken from the cover) */}
          <div
            aria-hidden="true"
            className="absolute inset-0 transition-[background] duration-700"
            style={{
              background: artColors.c1,
            }}
          />

          {/* Top bar */}
          <div className="relative z-20 shrink-0 px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-1 flex items-center justify-between gap-2 text-white">
            <button
              type="button"
              onClick={() =>
                nowPlayingTab === 'player'
                  ? setIsNowPlayingOpen(false)
                  : setNowPlayingTab('player')
              }
              aria-label={nowPlayingTab === 'player' ? 'Tutup pemutar' : 'Kembali ke pemutar'}
              className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/15 transition-colors"
            >
              {nowPlayingTab === 'player' ? (
                <RmChevronDown className="w-6 h-6" />
              ) : (
                <RmChevronLeft className="w-6 h-6" />
              )}
            </button>

            <p className="min-w-0 text-center text-[13.5px] font-bold truncate">
              {nowPlayingTab === 'player'
                ? 'Sedang diputar'
                : nowPlayingTab === 'lyrics'
                  ? 'Lirik'
                  : 'Antrean'}
            </p>

            <div className="relative" ref={toolsWrapRef}>
              <button
                type="button"
                onClick={() => setToolsOpen((v) => !v)}
                aria-label="Opsi lain"
                aria-expanded={toolsOpen}
                aria-haspopup="menu"
                className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full hover:bg-white/10 active:bg-white/15 transition-colors"
              >
                <RmMore className="w-6 h-6" />
              </button>

            </div>
          </div>

          {/* Main Sheet Content */}
          <div className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden px-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] flex flex-col text-white">
            {nowPlayingTab === 'player' && (
              <motion.div
                key="player-pane"
                initial={reduceMotion ? false : { x: '-30%', opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ type: 'tween', ease: [0.2, 0.8, 0.2, 1], duration: 0.24 }}
                className={cn('w-full max-w-md mx-auto flex flex-col min-w-0', !showVideoStage && 'my-auto')}
              >
                {/* In video mode the YouTube player (positioned by the page shell) sits in this space */}
                {showVideoStage && <div aria-hidden="true" className="w-full aspect-video mt-4" />}

                {/* Cover: swipe right-to-left opens the lyrics (tracks change only with next/prev) */}
                {!showVideoStage && (
                <motion.div
                  drag="x"
                  dragConstraints={{ left: 0, right: 0 }}
                  dragElastic={{ left: 0.6, right: 0.1 }}
                  onDragEnd={(_, info) => {
                    if (info.offset.x < -60 || info.velocity.x < -400) {
                      setNowPlayingTab('lyrics');
                    }
                  }}
                  data-testid="now-playing-artwork"
                  aria-label="Geser ke kiri untuk membuka lirik"
                  className="w-full max-w-[min(340px,42vh)] mx-auto aspect-square overflow-hidden rounded-[22px] shadow-[0_16px_40px_rgba(0,0,0,0.3)] cursor-grab active:cursor-grabbing touch-pan-y"
                >
                  <ArtworkImage
                    src={currentTrack.thumbnail}
                    alt={`Sampul ${currentTrack.title}`}
                    className="w-full h-full pointer-events-none"
                    rounded=""
                    sizeHint="lg"
                  />
                </motion.div>
                )}

                {/* Big title: the focal point of the screen */}
                <h2 className="mt-5 text-[clamp(36px,12vw,52px)] font-extrabold leading-[0.95] tracking-[-0.035em] line-clamp-2 break-words">
                  {currentTrack.title}
                </h2>
                <p className="mt-2.5 text-[20px] font-semibold truncate">{currentTrack.artist}</p>
                {currentTrack.album?.name && (
                  <p className="text-[13px] font-medium text-white/85 truncate">
                    {currentTrack.album.name}
                  </p>
                )}

                {/* Seek bar (white on the song color) */}
                <div
                  className="mt-4"
                  style={
                    {
                      '--m3-primary': '#FFFFFF',
                      '--m3-bg': artColors.c1,
                    } as React.CSSProperties
                  }
                >
                  <PlayerSlider
                    style={settings.sliderStyle}
                    currentTime={currentTime}
                    duration={duration}
                    isPlaying={isPlaying}
                    onSeek={seekTo}
                  />
                  <div className="flex items-center justify-between text-[12px] font-semibold text-white/90 tabular-nums mt-1">
                    <span>{formatDuration(currentTime)}</span>
                    <span>-{formatDuration(remainingSec)}</span>
                  </div>
                </div>

                {/* Transport: one glass pill */}
                <div className="rm-float rm-float-on-color mt-3 h-20 rounded-[40px] px-3.5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={toggleShuffle}
                    aria-label="Acak"
                    aria-pressed={queueState.shuffle}
                    className={cn(
                      'w-12 h-12 rounded-full flex items-center justify-center transition-colors',
                      queueState.shuffle ? 'bg-white/25 text-white' : 'text-white/85 hover:text-white'
                    )}
                  >
                    <RmShuffle className="w-6 h-6" />
                  </button>
                  <button
                    type="button"
                    onClick={prevTrack}
                    aria-label="Sebelumnya"
                    className="w-12 h-12 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-90 transition"
                  >
                    <RmPrev className="w-7 h-7" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={isPlaying ? 'Jeda' : 'Putar'}
                    className="w-[66px] h-[66px] rounded-full bg-white flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
                    style={{ color: artColors.c1 }}
                  >
                    {isBuffering ? (
                      <Loader2 className="w-7 h-7 animate-spin" aria-hidden="true" />
                    ) : isPlaying ? (
                      <RmPause className="w-7 h-7" />
                    ) : (
                      <RmPlay className="w-7 h-7" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => nextTrack(true)}
                    aria-label="Berikutnya"
                    className="w-12 h-12 rounded-full flex items-center justify-center text-white hover:bg-white/10 active:scale-90 transition"
                  >
                    <RmNext className="w-7 h-7" />
                  </button>
                  <button
                    type="button"
                    onClick={cycleRepeat}
                    aria-label={
                      queueState.repeat === 'one'
                        ? 'Ulangi: satu lagu'
                        : queueState.repeat === 'all'
                          ? 'Ulangi: semua'
                          : 'Ulangi: mati'
                    }
                    className={cn(
                      'w-12 h-12 rounded-full flex items-center justify-center transition-colors',
                      queueState.repeat !== 'off' ? 'bg-white/25 text-white' : 'text-white/85 hover:text-white'
                    )}
                  >
                    <RmRepeat one={queueState.repeat === 'one'} className="w-6 h-6" />
                  </button>
                </div>

                {/* Secondary actions */}
                <div className="mt-3.5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => toggleLike(currentTrack)}
                    aria-pressed={liked}
                    aria-label={liked ? 'Hapus dari Lagu Disukai' : 'Simpan ke Lagu Disukai'}
                    className="rm-float rm-float-on-color w-12 h-12 rounded-full flex items-center justify-center text-white active:scale-90 transition-transform"
                  >
                    {liked ? <RmHeart className="w-6 h-6" /> : <RmHeartOutline className="w-6 h-6" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNowPlayingTab('lyrics')}
                    aria-label="Lirik"
                    className="rm-float rm-float-on-color w-12 h-12 rounded-full flex items-center justify-center text-white active:scale-90 transition-transform"
                  >
                    <RmLyrics className="w-6 h-6" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setNowPlayingTab('queue')}
                    aria-label="Antrean"
                    className="rm-float rm-float-on-color w-12 h-12 rounded-full flex items-center justify-center text-white active:scale-90 transition-transform"
                  >
                    <RmQueue className="w-6 h-6" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openPlaylistPicker(currentTrack)}
                    aria-label="Tambah ke playlist"
                    className="rm-float rm-float-on-color w-12 h-12 rounded-full flex items-center justify-center text-white active:scale-90 transition-transform"
                  >
                    <RmPlus className="w-6 h-6" />
                  </button>
                </div>
              </motion.div>
            )}

            {nowPlayingTab === 'lyrics' && (
              <motion.div
                key="lyrics-pane"
                initial={reduceMotion ? false : { x: '60%', opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ type: 'tween', ease: [0.2, 0.8, 0.2, 1], duration: 0.28 }}
                onPanEnd={(_, info) => {
                  // swipe back (left-to-right) returns to the player
                  if (info.offset.x > 80 && Math.abs(info.offset.y) < 60) setNowPlayingTab('player');
                }}
                className="w-full max-w-2xl mx-auto h-full flex flex-col py-2 min-h-0 touch-pan-y"
              >
                <div className="mb-2 flex items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-bold text-white truncate">
                      {currentTrack.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-white/80 truncate">
                      {currentTrack.artist}
                      {lyrics?.source && lyrics.source !== 'none' && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>Synced via {lyrics.source.toUpperCase()}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShareLyricsOpen(true)}
                    data-testid="open-lyrics-share-btn"
                    className="h-10 px-4 rounded-full bg-black/25 hover:bg-black/40 text-[13px] font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                    <span>Bagikan</span>
                  </button>
                </div>

                {lyricsLoading ? (
                  <div
                    aria-busy="true"
                    aria-label="Loading lyrics"
                    className="flex-1 flex flex-col items-center justify-center gap-4 px-6"
                  >
                    {['w-3/4', 'w-2/3', 'w-4/5', 'w-1/2', 'w-3/5', 'w-2/3'].map(
                      (widthClass, idx) => (
                        <div
                          key={`lyric-skel-${idx}`}
                          className={cn('h-5 rounded-lg skeleton-block', widthClass)}
                        />
                      )
                    )}
                  </div>
                ) : lyrics?.synced && lyrics.lines.length > 0 ? (
                  <SyncedLyricsView
                    lines={lyrics.lines}
                    currentTime={currentTime}
                    isPlaying={isPlaying}
                    playbackRate={settings.playbackRate}
                    animationStyle={settings.lyricsAnimationStyle}
                    textPosition={settings.lyricsTextPosition}
                    fontSize={settings.lyricsFontSize}
                    lineSpacing={settings.lyricsLineSpacing}
                    progressiveBlur={settings.lyricsProgressiveBlur}
                    neutralColor={settings.lyricsNeutralColor}
                    clickToSeek={settings.lyricsClickToSeek}
                    autoScroll={settings.lyricsAutoScroll}
                    globalOffsetMs={settings.lyricsGlobalOffsetMs}
                    onSeek={seekTo}
                    onOffsetChange={(nextMs) =>
                      updateSettings({ lyricsGlobalOffsetMs: nextMs })
                    }
                    showOffsetBar={false}
                    inkColor={inkFor(artColors.c1)}
                  />
                ) : lyrics?.plainText ? (
                  <div className="flex-1 overflow-y-auto py-4 px-4">
                    <pre
                      className="whitespace-pre-wrap font-sans font-semibold text-left"
                      style={{
                        color: inkFor(artColors.c1),
                        fontSize: `${Math.max(15, Math.round(settings.lyricsFontSize * 0.72))}px`,
                        lineHeight: settings.lyricsLineSpacing,
                      }}
                    >
                      {lyrics.plainText}
                    </pre>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 text-white/80">
                    <MessageSquareQuote className="w-8 h-8 opacity-50" />
                    <p className="text-sm">
                      No lyrics available for this track yet.
                    </p>
                  </div>
                )}
              </motion.div>
            )}

            {nowPlayingTab === 'queue' && (
              <div className="w-full max-w-2xl h-full flex flex-col py-2 min-h-0">
                <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
                  <div>
                    <h3 className="text-lg font-bold text-white">
                      Up Next
                    </h3>
                    <p className="text-xs text-white/80">
                      {queueState.queue.length} tracks in queue
                      <span aria-hidden="true"> · </span>
                      <span>
                        {settings.autoContinueRadio
                          ? 'Auto-radio active'
                          : 'Manual queue'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void startRadio(currentTrack)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl metro-surface text-xs font-medium text-slate-800 dark:text-white hover:text-[var(--m3-primary)] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Radio className="w-3.5 h-3.5 text-[var(--m3-primary)]" />
                    <span>Refresh Radio</span>
                  </button>
                </div>

                {/* Queue Live Search Input */}
                <div className="relative mb-3 shrink-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={queueFilter}
                    onChange={(e) => setQueueFilter(e.target.value)}
                    placeholder="Filter tracks in queue..."
                    aria-label="Filter queue"
                    data-testid="queue-search-input"
                    className="w-full h-10 pl-10 pr-9 rounded-2xl metro-surface text-xs sm:text-sm text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--m3-ring)]"
                  />
                  {queueFilter && (
                    <button
                      type="button"
                      onClick={() => setQueueFilter('')}
                      aria-label="Clear queue filter"
                      className="w-8 h-8 rounded-full flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                  {queueState.queue
                    .map((item, idx) => ({ item, idx }))
                    .filter(({ item }) => {
                      const q = queueFilter.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        item.title.toLowerCase().includes(q) ||
                        item.artist.toLowerCase().includes(q)
                      );
                    })
                    .map(({ item, idx }) => {
                      const isCurrent = idx === queueState.currentIndex;
                      return (
                        <Fragment key={`${item.videoId}-${idx}`}>
                          {runStarts?.has(idx) && (
                            <div
                              data-testid="queue-reco-title"
                              className={cn('px-1 pb-1.5', idx === 0 ? 'pt-1' : 'pt-4')}
                            >
                              <h4 className="text-[15px] font-bold text-white">Rekomendasi</h4>
                              <p className="text-xs text-white/70">
                                Dipilih dari lagu yang sedang diputar dan seleramu
                              </p>
                            </div>
                          )}
                          <div
                            className={cn(
                              'flex items-center gap-3 p-2.5 rounded-2xl transition-colors',
                              isCurrent
                                ? 'bg-[var(--m3-primary-soft)] border border-[var(--m3-ring)]'
                                : 'metro-surface'
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => jumpToQueueIndex(idx)}
                              className="flex items-center gap-3 min-w-0 flex-1 text-left"
                            >
                              <ArtworkImage
                                src={item.thumbnail}
                                alt={item.title}
                                className="w-11 h-11"
                                rounded="rounded-xl"
                                sizeHint="sm"
                                nowPlaying={isCurrent}
                              />
                              <div className="min-w-0 flex-1">
                                <p
                                  className={cn(
                                    'text-sm font-semibold truncate',
                                    isCurrent
                                      ? 'text-[var(--m3-primary)]'
                                      : 'text-white'
                                  )}
                                >
                                  {item.title}
                                </p>
                                <p className="text-xs text-white/80 truncate">
                                  {item.artist}
                                  {item.duration !== null && (
                                    <>
                                      <span aria-hidden="true"> · </span>
                                      <span className="font-mono-nums">
                                        {formatDuration(item.duration)}
                                      </span>
                                    </>
                                  )}
                                </p>
                              </div>
                            </button>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveQueueItem(idx, idx - 1)}
                                aria-label={`Move ${item.title} up`}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === queueState.queue.length - 1}
                                onClick={() => moveQueueItem(idx, idx + 1)}
                                aria-label={`Move ${item.title} down`}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeQueueIndex(idx)}
                                aria-label={`Remove ${item.title} from queue`}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full text-slate-500 hover:text-[var(--m3-primary)]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </Fragment>
                      );
                    })}
                </div>
              </div>
            )}
          </div>

          {/* Options menu drops down from the ••• button. It is portaled to <body>
              because the sheet's stacking context (z-50) sits below the video stage (z-55). */}
          {toolsOpen &&
            typeof document !== 'undefined' &&
            createPortal(
                <>
                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ duration: 0.14, ease: 'easeOut' }}
                    ref={toolsMenuRef}
                    role="menu"
                    aria-label="Opsi pemutar"
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setToolsOpen(false);
                    }}
                    className="fixed right-3 top-[calc(3.5rem+env(safe-area-inset-top))] z-[70] w-[min(17rem,calc(100vw-1.5rem))] origin-top-right rounded-[18px] p-1.5 text-white bg-[#232328] shadow-[0_12px_32px_rgba(0,0,0,0.45)]"
                  >
                    {[
                      {
                        label: 'Radio dari lagu ini',
                        detail: null as string | null,
                        icon: Radio,
                        onClick: () => void startRadio(currentTrack),
                      },
                      {
                        label: 'Equalizer',
                        detail:
                          (settings.equalizerPreset && settings.equalizerPreset !== 'FLAT') ||
                          settings.bassBoostEnabled
                            ? 'Aktif'
                            : null,
                        icon: Sliders,
                        onClick: () => setEqOpen(true),
                      },
                      {
                        label: 'Timer tidur',
                        detail: sleepTimerEndOfTrack
                          ? 'Akhir lagu'
                          : sleepTimerMinutes !== null
                            ? `${sleepTimerMinutes} mnt`
                            : null,
                        icon: Clock,
                        onClick: () => setSleepSheetOpen(true),
                      },
                      {
                        label: showVideoStage ? 'Tampilkan sampul' : 'Tampilkan video',
                        detail: null,
                        icon: Video,
                        onClick: () => setShowVideoStage(!showVideoStage),
                      },
                      {
                        label: 'Layar jam (AOD)',
                        detail: null,
                        icon: MoonStar,
                        onClick: () => setAodOpen(true),
                      },
                    ].map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            item.onClick();
                            if (!('keepOpen' in item)) setToolsOpen(false);
                          }}
                          className="w-full h-11 px-3 rounded-[14px] flex items-center gap-3 text-left text-[14px] font-semibold hover:bg-white/10 active:bg-white/15 transition-colors"
                        >
                          <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                          <span className="flex-1">{item.label}</span>
                          {item.detail && (
                            <span className="text-[12.5px] font-semibold text-white/80 tabular-nums">
                              {item.detail}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </motion.div>
                </>,
              document.body
            )}

          {nowPlayingTab !== 'player' && (
            <div className="relative z-10 shrink-0 px-6 pb-[calc(1rem+env(safe-area-inset-bottom))]">
              <div className="rm-float rm-float-on-color h-16 rounded-[32px] pl-2 pr-3 flex items-center gap-3 text-white">
                <ArtworkImage
                  src={currentTrack.thumbnail}
                  alt=""
                  className="w-12 h-12 shrink-0"
                  rounded="rounded-[24px]"
                  sizeHint="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-bold truncate">{currentTrack.title}</p>
                  <p className="text-[12.5px] font-medium text-white/85 truncate">{currentTrack.artist}</p>
                </div>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Jeda' : 'Putar'}
                  className="w-11 h-11 rounded-full bg-white flex items-center justify-center shrink-0 active:scale-95 transition-transform"
                  style={{ color: artColors.c1 }}
                >
                  {isPlaying ? <RmPause className="w-6 h-6" /> : <RmPlay className="w-6 h-6" />}
                </button>
                <button
                  type="button"
                  onClick={() => nextTrack(true)}
                  aria-label="Berikutnya"
                  className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 hover:bg-white/10 active:scale-90 transition"
                >
                  <RmNext className="w-6 h-6" />
                </button>
              </div>
            </div>
          )}

          <AodPlayerOverlay open={aodOpen} onClose={() => setAodOpen(false)} />
          <LyricsShareModal
            open={shareLyricsOpen}
            onClose={() => setShareLyricsOpen(false)}
          />
          <EqualizerSheet open={eqOpen} onClose={() => setEqOpen(false)} />
          <SleepTimerSheet
            open={sleepSheetOpen}
            onClose={() => setSleepSheetOpen(false)}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
