'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  advanceQueue,
  appendRadioContinuation,
  appendToQueue,
  appendToQueueEnd,
  createQueueState,
  cycleRepeatMode,
  getCurrentTrack,
  insertPlayNext,
  playTrackInQueue,
  playShuffledInQueue,
  removeFromQueue,
  reorderQueue,
  toggleShuffleQueue,
  type QueueState,
  type ShuffleStrategy,
} from '@/lib/metrolist/queue';
import { DEFAULT_SETTINGS, lockSettings } from '@/lib/metrolist/seed';
import {
  clearActivityLog,
  endSession,
  getActivityLog,
  recordActivity,
  replaceActivityLog,
  sanitizeLog,
  searchEvent,
  simpleEvent,
  startSession,
  updateProgress,
  type EndReason,
  type ListeningSession,
} from '@/lib/reco/activity';
import { recentFromHistory, screenRadio, skipsFromProfile } from '@/lib/reco/antiRepeat';
import { DEFAULT_RECO_CONFIG } from '@/lib/reco/config';
import { getProfile, resetProfile } from '@/lib/reco/profile';
import { pruneRecommended, releaseRecommended } from '@/lib/reco/queueLabels';
import { clearSavedQueue, loadSavedQueue, restoreQueue, saveQueue } from '@/lib/reco/queueStore';
import { fetchRadio } from '@/lib/reco/radio';
import {
  clearRecHistory,
  getRecHistory,
  recordRecommendationOutcomes,
  recordRecommended,
  replaceRecHistory,
} from '@/lib/reco/recHistory';
import { shuffleForQueue, shuffleSource } from '@/lib/reco/shuffleTaste';
import { pickRecommendations } from '@/lib/reco/smartQueue';
import { buildMeta, clearTrackCache, getTrackCache, topTag } from '@/lib/reco/trackCache';
import type { ActivityEvent, PlaySource } from '@/lib/reco/types';
import { resolveMetrolistTheme } from '@/lib/metrolist/theme';
import {
  loadLibraryState,
  recordTrackPlay,
  saveCollection,
  saveHistory,
  saveLikedTracks,
  savePlaylists,
  saveSearchHistory,
  saveSettings,
  type SavedCollectionItem,
} from '@/lib/metrolist/storage';
import {
  BACKGROUND_RECOVERY_DELAYS_MS,
  buildMediaSessionPosition,
  computeElapsedWithDrift,
  shouldAutoRecoverBackgroundPlayback,
} from '@/lib/metrolist/background';
import type {
  DetailTarget,
  LyricsPayload,
  NavTab,
  PlayEvent,
  PlayerSettings,
  Track,
  UserPlaylist,
} from '@/lib/metrolist/types';

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: string | HTMLElement,
        opts: {
          height?: string | number;
          width?: string | number;
          videoId?: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (ev: { target: YTPlayerInstance }) => void;
            onStateChange?: (ev: { data: number; target: YTPlayerInstance }) => void;
            onError?: () => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        UNSTARTED?: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED?: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
    webkitAudioContext?: typeof AudioContext;
  }
}

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  cueVideoById?: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState?: () => number;
  getIframe?: () => HTMLIFrameElement | null;
  destroy: () => void;
}

export type NowPlayingTab = 'player' | 'lyrics' | 'queue';

interface MusicContextValue {
  // Navigation
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  detailTarget: DetailTarget | null;
  openDetail: (target: DetailTarget | null) => void;

  // Player state
  queueState: QueueState;
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  isNowPlayingOpen: boolean;
  setIsNowPlayingOpen: (open: boolean) => void;
  nowPlayingTab: NowPlayingTab;
  setNowPlayingTab: (tab: NowPlayingTab) => void;
  showVideoStage: boolean;
  setShowVideoStage: (show: boolean) => void;
  sleepTimerMinutes: number | null;
  setSleepTimer: (minutes: number | null) => void;
  sleepTimerEndOfTrack: boolean;
  setSleepTimerEndOfTrack: (enabled: boolean) => void;

  resumePlaybackKeepAlive: () => void;

  // Playback actions
  playTrack: (track: Track, contextQueue?: Track[]) => void;
  /** The Shuffle button of a list: taste-aware shuffled order, shuffle on, first track plays. */
  playShuffled: (tracks: Track[]) => void;
  play: () => void;
  pause: () => void;
  togglePlayPause: () => void;
  nextTrack: (manual?: boolean) => void;
  prevTrack: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  playNextInQueue: (track: Track) => void;
  addTrackToQueue: (track: Track) => void;
  removeQueueIndex: (idx: number) => void;
  moveQueueItem: (from: number, to: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  startRadio: (track: Track) => Promise<void>;
  jumpToQueueIndex: (idx: number) => void;
  /** Video ids the smart queue added to the queue. */
  recommendedIds: ReadonlySet<string>;

  // Lyrics
  lyrics: LyricsPayload | null;
  lyricsLoading: boolean;

  // Library & Metrolist history
  history: PlayEvent[];
  likedTracks: Track[];
  isLiked: (videoId: string) => boolean;
  toggleLike: (track: Track) => void;
  playlists: UserPlaylist[];
  createPlaylist: (name: string, description?: string, initialTracks?: Track[]) => UserPlaylist;
  renamePlaylist: (id: string, name: string) => void;
  updatePlaylistTags: (playlistId: string, tags: string[]) => void;
  deletePlaylist: (id: string) => void;
  addTrackToPlaylist: (playlistId: string, track: Track) => void;
  removeTrackFromPlaylist: (playlistId: string, videoId: string) => void;
  playlistPickerTrack: Track | null;
  openPlaylistPicker: (track: Track | null) => void;
  savedCollection: SavedCollectionItem[];
  isSavedInCollection: (kind: SavedCollectionItem['kind'], id: string) => boolean;
  toggleSaveCollection: (item: Omit<SavedCollectionItem, 'savedAt'>) => void;
  searchHistory: string[];
  addSearchHistory: (query: string) => void;
  clearSearchHistory: () => void;
  clearPlayHistory: () => void;

  // Settings, Backup & Toast
  settings: PlayerSettings;
  updateSettings: (patch: Partial<PlayerSettings>) => void;
  resetSettings: () => void;
  exportLibraryBackup: () => string;
  importLibraryBackup: (rawJson: string) => { ok: boolean; message: string };
  toastMessage: string | null;
  showToast: (msg: string) => void;

  // YT Player host ref
  ytContainerRef: React.RefObject<HTMLDivElement | null>;
}

const MusicContext = createContext<MusicContextValue | null>(null);

export function useMusic(): MusicContextValue {
  const ctx = useContext(MusicContext);
  if (!ctx) {
    throw new Error('useMusic must be used inside MusicProvider');
  }
  return ctx;
}

/** Records play, complete and skip events, and what they mean for songs the smart queue added. */
function recordListening(events: ActivityEvent[]): void {
  recordActivity(events);
  recordRecommendationOutcomes(events);
}

export function MusicProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTabState] = useState<NavTab>('home');
  const [detailTarget, setDetailTarget] = useState<DetailTarget | null>(null);

  const [queueState, setQueueState] = useState<QueueState>(createQueueState);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(85);
  const [isMuted, setIsMuted] = useState(false);

  const [isNowPlayingOpen, setIsNowPlayingOpen] = useState(false);
  const [nowPlayingTab, setNowPlayingTab] = useState<NowPlayingTab>('player');
  const [showVideoStage, setShowVideoStage] = useState(false);

  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null);
  const [sleepTimerEndOfTrack, setSleepTimerEndOfTrackState] = useState(false);
  const sleepDeadlineRef = useRef<number | null>(null);
  const sleepEndOfTrackRef = useRef(false);

  const [history, setHistory] = useState<PlayEvent[]>([]);
  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<UserPlaylist[]>([]);
  const [savedCollection, setSavedCollection] = useState<SavedCollectionItem[]>([]);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [settings, setSettings] = useState<PlayerSettings>(DEFAULT_SETTINGS);
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<Track | null>(null);

  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const lastLoadedVideoIdRef = useRef<string | null>(null);
  const nextTrackRef = useRef<(manual?: boolean) => void>(() => {});
  const markNaturalEndRef = useRef<() => void>(() => {});

  // Background playback refs
  const userPausedRef = useRef(false);
  const intendedPlayingRef = useRef(false);
  const bgRecoveryCountRef = useRef(0);
  const bgRecoveryWindowStartRef = useRef(0);
  const lastAutoSkipAtRef = useRef(0);
  const settingsRef = useRef<PlayerSettings>(DEFAULT_SETTINGS);
  const volumeRef = useRef(85);
  const isMutedRef = useRef(false);
  const recoveryTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastTickMsRef = useRef<number>(0);

  const currentTrack = useMemo(() => getCurrentTrack(queueState), [queueState]);

  // Listening tracker (lib/reco/activity.ts): one session per playing track
  const listenSessionRef = useRef<ListeningSession | null>(null);
  /** Set by playTrack so the next session is marked as the user's own pick. */
  const pendingSourceRef = useRef<PlaySource | null>(null);
  /** Tracks that came from YouTube radio continuation. */
  const radioIdsRef = useRef<Set<string>>(new Set());
  /** Tracks the smart queue added (lib/reco/smartQueue.ts), so their plays are labelled and the queue can show it. */
  const recommendedIdsRef = useRef<ReadonlySet<string>>(new Set());
  const [recommendedIds, setRecommendedIds] = useState<ReadonlySet<string>>(() => new Set());
  /**
   * The song of the queue restored at launch (lib/reco/queueStore.ts). It is
   * cued and paused, and until the user plays it (or picks another song)
   * nothing is logged for it and the smart queue does not ask for a radio.
   * The ref is for code that runs outside React's render, the state is for effects.
   */
  const [restoredCueId, setRestoredCueId] = useState<string | null>(null);
  const restoredCueRef = useRef<string | null>(null);
  const setRecommended = useCallback((next: ReadonlySet<string>) => {
    recommendedIdsRef.current = next;
    setRecommendedIds(next);
  }, []);
  /** The user started a queue of their own: nothing in it counts as a recommendation until the smart queue adds more. */
  const clearRecommended = useCallback(() => {
    if (recommendedIdsRef.current.size > 0) setRecommended(new Set());
  }, [setRecommended]);
  /** The user chose this song themselves, so it no longer counts as a recommendation. */
  const takeOver = useCallback(
    (videoId: string) => {
      const next = releaseRecommended(recommendedIdsRef.current, videoId);
      if (next !== recommendedIdsRef.current) setRecommended(next);
    },
    [setRecommended]
  );
  /** Why the current track is about to stop; 'user' unless the player says otherwise. */
  const endReasonRef = useRef<EndReason>('user');
  const queueStateRef = useRef(queueState);
  useEffect(() => {
    queueStateRef.current = queueState;
  }, [queueState]);
  const historyRef = useRef<PlayEvent[]>([]);
  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  const beginListening = useCallback((track: Track) => {
    const now = Date.now();
    const prev = listenSessionRef.current;
    const events = prev ? endSession(prev, endReasonRef.current, now) : [];
    endReasonRef.current = 'user';
    const src: PlaySource =
      pendingSourceRef.current ??
      (recommendedIdsRef.current.has(track.videoId)
        ? 'recommendation'
        : radioIdsRef.current.has(track.videoId)
          ? 'radio'
          : queueStateRef.current.shuffle
            ? shuffleSource()
            : 'queue');
    pendingSourceRef.current = null;
    // The label a track was found under (a Vibes card, a mood chip) goes on its plays
    const label = topTag(getTrackCache().get(track.videoId));
    const started = startSession(track, src, getActivityLog().concat(events), now, undefined, label);
    listenSessionRef.current = started.session;
    recordListening(events.concat(started.events));
  }, []);

  /** A song starts: the listening log and the play history count it. */
  const countPlay = useCallback(
    (track: Track) => {
      beginListening(track);
      setHistory((prev) => {
        const updated = recordTrackPlay(prev, track);
        saveHistory(updated);
        return updated;
      });
    },
    [beginListening]
  );

  /** The track reached its end by itself. Repeat-one replays the same track,
   *  which does not change currentTrack, so its new session starts here. */
  const markNaturalEnd = useCallback(() => {
    endReasonRef.current = 'ended';
    const q = queueStateRef.current;
    const track = getCurrentTrack(q);
    if (q.repeat === 'one' && track) beginListening(track);
  }, [beginListening]);

  const markRadioTracks = useCallback((tracks: Track[]) => {
    for (const t of tracks) radioIdsRef.current.add(t.videoId);
  }, []);

  /**
   * Radio tracks that may join the queue: not already queued, not played in the
   * last 50 tracks or 6 hours, not skipped in the last 24 hours, and no other
   * version of any of those (lib/reco/antiRepeat.ts).
   */
  const screenRadioTracks = useCallback((tracks: Track[], state: QueueState): Track[] => {
    const now = Date.now();
    const played = historyRef.current;
    return screenRadio(tracks, {
      now,
      queue: state.queue,
      recent: recentFromHistory(played),
      skipped: skipsFromProfile(getProfile(), played, now),
    });
  }, []);

  /**
   * How the queue is put in shuffled order: by the user's taste, with the
   * playing track first and every track kept once (lib/reco/shuffleTaste.ts).
   */
  const shuffleTracks = useCallback<ShuffleStrategy>((tracks, current) => {
    const now = Date.now();
    const cache = getTrackCache();
    return shuffleForQueue(tracks, current, {
      now,
      profile: getProfile(),
      history: historyRef.current,
      metaOf: (track) => cache.get(track.videoId) ?? buildMeta(track, now),
    });
  }, []);

  /**
   * Smart queue (lib/reco/smartQueue.ts). Called when the queue is nearly out:
   * asks for the radio of the playing track (cached for 24 hours, one request
   * at most), adds the lists already cached for the last tracks and what the
   * cache knows about the favourite artists, and appends the songs it picks to
   * the end of the queue. Nothing in the queue moves.
   */
  const runSmartQueue = useCallback(async (seed: Track, cancelled: () => boolean) => {
    const config = DEFAULT_RECO_CONFIG;
    const cache = getTrackCache();
    let own: Track[] = [];
    try {
      own = (await fetchRadio(seed, settingsRef.current.region)).tracks;
    } catch {
      // no radio this time: cached lists and the profile still give candidates
    }
    if (cancelled()) return;

    // Filled meanwhile (the user added songs, or a radio was started by hand)
    const state = queueStateRef.current;
    if (state.queue.length - 1 - state.currentIndex > config.smartQueue.triggerRemaining) return;

    const now = Date.now();
    const history = historyRef.current;
    const lately = [...history]
      .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt)
      .map((h) => h.track)
      .filter((t) => t.videoId !== seed.videoId)
      .slice(0, Math.max(0, config.smartQueue.seedTracks - 1));
    const { picks } = pickRecommendations({
      now,
      current: seed,
      queue: state.queue,
      radios: [
        { seed, tracks: own },
        ...lately.map((t) => ({ seed: t, tracks: cache.getRadio(t.videoId, { now }) ?? [] })),
      ],
      pool: cache.all(),
      metaOf: (track) => cache.get(track.videoId) ?? buildMeta(track, now),
      profile: getProfile(),
      history,
      lately,
      hideVideos: settingsRef.current.hideVideoSongs,
    });
    if (picks.length === 0) return;

    setRecommended(new Set([...recommendedIdsRef.current, ...picks.map((p) => p.track.videoId)]));
    recordRecommended(picks, now);
    setQueueState((prev) => appendToQueueEnd(prev, picks.map((p) => p.track)));
  }, [setRecommended]);

  // When a song starts and the queue is nearly out, let the smart queue fill it
  const playingId = currentTrack?.videoId;
  useEffect(() => {
    if (!playingId || !settings.autoContinueRadio) return;
    // A song restored at launch has not been started by the user: no radio request yet
    if (restoredCueId === playingId) return;
    const state = queueStateRef.current;
    const seed = getCurrentTrack(state);
    if (!seed || seed.videoId !== playingId) return;
    const { triggerRemaining, delayAfterStartMs } = DEFAULT_RECO_CONFIG.smartQueue;
    const remaining = state.queue.length - 1 - state.currentIndex;
    if (remaining > triggerRemaining) return;

    let cancelled = false;
    // Nothing is waiting: go at once, so "next" is never a dead end.
    // Otherwise wait, so skipping through songs quickly does not cost requests.
    const timer = setTimeout(() => {
      void runSmartQueue(seed, () => cancelled);
    }, remaining <= 0 ? 0 : delayAfterStartMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [playingId, settings.autoContinueRadio, restoredCueId, runSmartQueue]);

  // Songs that left the queue (removed, or the queue replaced by a list the user started) are no longer recommendations
  useEffect(() => {
    const next = pruneRecommended(recommendedIdsRef.current, queueState.queue);
    if (next !== recommendedIdsRef.current) setRecommended(next);
  }, [queueState.queue, setRecommended]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const clearRecoveryTimers = useCallback(() => {
    for (const id of recoveryTimersRef.current) {
      clearTimeout(id);
    }
    recoveryTimersRef.current = [];
  }, []);

  // Lightweight non-focus-stealing Web Audio keep-alive (keeps renderer audio thread alive without stealing Android HTMLMediaElement focus from YouTube IFrame)
  const ensureSilentAudioThread = useCallback(() => {
    if (typeof window === 'undefined' || !settingsRef.current.backgroundPlay) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) {
        const ctx = new Ctx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = 0.00001; // inaudible, keeps audio thread active
        osc.frequency.value = 20;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        audioCtxRef.current = ctx;
      } else if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
    } catch {
      // ignore autoplay-restricted contexts before gesture
    }
  }, []);

  // Staggered watchdog that keeps YouTube IFrame audio unmuted & playing across PiP and tab transitions
  const resumePlaybackKeepAlive = useCallback(() => {
    if (!intendedPlayingRef.current || userPausedRef.current) return;
    clearRecoveryTimers();
    ensureSilentAudioThread();

    const pulse = () => {
      if (!intendedPlayingRef.current || userPausedRef.current) return;
      if (!ytReadyRef.current || !ytPlayerRef.current) return;
      try {
        const state = ytPlayerRef.current.getPlayerState?.();
        if (!isMutedRef.current) {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(volumeRef.current);
        }
        // Only force playVideo if not already actively playing (1) or buffering (3)
        if (state !== 1 && state !== 3) {
          ytPlayerRef.current.playVideo();
        }
      } catch {
        // ignore player errors
      }
    };

    for (const delay of BACKGROUND_RECOVERY_DELAYS_MS) {
      if (delay === 0) {
        pulse();
      } else {
        const id = setTimeout(pulse, delay);
        recoveryTimersRef.current.push(id);
      }
    }
  }, [clearRecoveryTimers, ensureSilentAudioThread]);


  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 2600);
  }, []);

  // Hydrate persisted library & settings on mount
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const loaded = loadLibraryState();
      setHistory(loaded.history);
      setLikedTracks(loaded.likedTracks);
      setPlaylists(loaded.playlists);
      setSettings(lockSettings(loaded.settings));
      setSearchHistory(loaded.searchHistory);
      setSavedCollection(loaded.savedCollection);
      setHydrated(true);

      // Reopen on the last queue (lib/reco/queueStore.ts): the song is cued and paused.
      // It is not logged and no radio is asked for until the user plays it.
      const saved = loadSavedQueue();
      if (saved && queueStateRef.current.queue.length === 0) {
        const { state, recommended } = restoreQueue(saved);
        const first = state.queue[state.currentIndex];
        restoredCueRef.current = first.videoId;
        setRestoredCueId(first.videoId);
        recommendedIdsRef.current = recommended;
        setRecommendedIds(recommended);
        setQueueState(state);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Sync Metrolist dark/light, Pure Black AMOLED class & Material 3 dynamic CSS variables on <html>
  useEffect(() => {
    if (!hydrated) return;
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    if (settings.theme === 'dark' && settings.pureBlack) {
      root.classList.add('pure-black');
    } else {
      root.classList.remove('pure-black');
    }

    const { tokens } = resolveMetrolistTheme(
      {
        theme: settings.theme,
        pureBlack: settings.pureBlack,
        dynamicColor: settings.dynamicColor,
        accentPreset: settings.accentPreset,
      },
      currentTrack
    );
    root.style.setProperty('--m3-bg', tokens.bg);
    root.style.setProperty('--m3-surface', tokens.surface);
    root.style.setProperty('--m3-surface-high', tokens.surfaceHigh);
    root.style.setProperty('--m3-border', tokens.border);
    root.style.setProperty('--m3-primary', tokens.primary);
    root.style.setProperty('--m3-on-primary', tokens.onPrimary);
    root.style.setProperty('--m3-primary-container', tokens.primaryContainer);
    root.style.setProperty('--m3-on-primary-container', tokens.onPrimaryContainer);
    root.style.setProperty('--m3-primary-soft', tokens.primarySoft);
    root.style.setProperty('--m3-ring', tokens.ring);
  }, [
    settings.theme,
    settings.pureBlack,
    settings.dynamicColor,
    settings.accentPreset,
    currentTrack,
    hydrated,
  ]);

  // Initialize YouTube IFrame Player API lazily
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const initPlayer = () => {
      if (!ytContainerRef.current || ytPlayerRef.current || !window.YT?.Player) return;
      try {
        ytPlayerRef.current = new window.YT.Player(ytContainerRef.current, {
          height: '100%',
          width: '100%',
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              ytReadyRef.current = true;
              try {
                const iframe = ev.target.getIframe?.();
                if (iframe) {
                  iframe.setAttribute(
                    'allow',
                    'autoplay; encrypted-media; picture-in-picture; fullscreen'
                  );
                }
              } catch {
                // ignore
              }
              ev.target.setVolume(volumeRef.current);
              if (!isMutedRef.current) ev.target.unMute();
              const waiting = lastLoadedVideoIdRef.current;
              if (waiting) {
                // A song restored at launch waits for the user: cue it, do not play it
                if (restoredCueRef.current === waiting && !intendedPlayingRef.current && ev.target.cueVideoById) {
                  ev.target.cueVideoById(waiting);
                } else {
                  ev.target.loadVideoById(waiting);
                }
              }
            },
            onStateChange: (ev) => {
              const PS = window.YT?.PlayerState;
              if (!PS) return;
              if (ev.data === PS.PLAYING) {
                intendedPlayingRef.current = true;
                userPausedRef.current = false;
                bgRecoveryCountRef.current = 0;
                setIsPlaying(true);
                setIsBuffering(false);
                if (!isMutedRef.current) {
                  try {
                    ev.target.unMute();
                    ev.target.setVolume(volumeRef.current);
                  } catch {
                    // ignore
                  }
                }
                const d = ev.target.getDuration();
                if (d && d > 0) setDuration(d);
              } else if (ev.data === PS.PAUSED) {
                const now = Date.now();
                if (now - bgRecoveryWindowStartRef.current > 6000) {
                  bgRecoveryWindowStartRef.current = now;
                  bgRecoveryCountRef.current = 0;
                }
                const shouldRecover = shouldAutoRecoverBackgroundPlayback({
                  backgroundPlayEnabled: settingsRef.current.backgroundPlay,
                  intendedPlaying: intendedPlayingRef.current,
                  userPaused: userPausedRef.current,
                  visibilityHidden:
                    typeof document !== 'undefined' &&
                    document.visibilityState === 'hidden',
                  popupActive: false,
                  ytState: 'paused',
                });
                if (shouldRecover && bgRecoveryCountRef.current < 6) {
                  bgRecoveryCountRef.current += 1;
                  try {
                    if (!isMutedRef.current) {
                      ev.target.unMute();
                      ev.target.setVolume(volumeRef.current);
                    }
                    ev.target.playVideo();
                  } catch {
                    // ignore
                  }
                  resumePlaybackKeepAlive();
                  return;
                }
                setIsPlaying(false);
                setIsBuffering(false);
              } else if (ev.data === PS.BUFFERING) {
                setIsBuffering(true);
              } else if (ev.data === PS.ENDED) {
                setIsBuffering(false);
                if (sleepEndOfTrackRef.current) {
                  sleepEndOfTrackRef.current = false;
                  setSleepTimerEndOfTrackState(false);
                  userPausedRef.current = true;
                  intendedPlayingRef.current = false;
                  setIsPlaying(false);
                  showToast('Sleep timer paused at end of track');
                  return;
                }
                markNaturalEndRef.current();
                nextTrackRef.current(false);
              }
            },
            onError: () => {
              setIsBuffering(false);
              if (settingsRef.current.autoSkipOnError) {
                const now = Date.now();
                if (now - lastAutoSkipAtRef.current > 2500) {
                  lastAutoSkipAtRef.current = now;
                  endReasonRef.current = 'error';
                  showToast('Track unavailable — skipping to next');
                  nextTrackRef.current(false);
                }
              }
            },
          },
        });
      } catch {
        // Headless/offline environments may block iframe script
      }
    };

    if (window.YT?.Player) {
      initPlayer();
      return;
    }

    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    window.onYouTubeIframeAPIReady = () => initPlayer();
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
  }, [resumePlaybackKeepAlive, showToast]);

  // Load new track into YT Player + fetch synced lyrics + auto-radio prefetch
  useEffect(() => {
    if (!currentTrack) return;

    let cancelled = false;
    lastLoadedVideoIdRef.current = currentTrack.videoId;
    // The song restored at launch is only cued; it counts as played when the user starts it
    const restored = restoredCueRef.current === currentTrack.videoId;

    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        const shouldCuePaused =
          !intendedPlayingRef.current &&
          (restored || settingsRef.current.keepPausedOnSongChange);
        if (shouldCuePaused && ytPlayerRef.current.cueVideoById) {
          ytPlayerRef.current.cueVideoById(currentTrack.videoId);
        } else {
          ytPlayerRef.current.loadVideoById(currentTrack.videoId);
          if (shouldCuePaused) {
            ytPlayerRef.current.pauseVideo();
          } else if (isPlaying) {
            ytPlayerRef.current.playVideo();
          }
        }
        ytPlayerRef.current.setPlaybackRate(settings.playbackRate);
      } catch {
        // ignore if player not attached
      }
    }

    const syncTrackData = async () => {
      setCurrentTime(0);
      setDuration(currentTrack.duration ?? 210);

      if (!restored) countPlay(currentTrack);

      // Fetch Lyrics
      setLyricsLoading(true);
      const params = new URLSearchParams({
        videoId: currentTrack.videoId,
        title: currentTrack.title,
        artist: currentTrack.artist,
        duration: String(currentTrack.duration ?? 0),
      });

      try {
        const res = await fetch(`/api/music/lyrics?${params.toString()}`);
        const data = (await res.json()) as LyricsPayload;
        if (!cancelled) setLyrics(data);
      } catch {
        if (!cancelled) {
          setLyrics({ synced: false, lines: [], plainText: null, source: 'none' });
        }
      } finally {
        if (!cancelled) setLyricsLoading(false);
      }

    };

    void syncTrackData();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.videoId]);

  // The song restored at launch waits, cued. When the user presses play it starts like any other song and is
  // counted then. When another song takes over, or the queue empties, it is an ordinary song again.
  useEffect(() => {
    if (!restoredCueId || restoredCueRef.current !== restoredCueId) return;
    const sameSong = !!currentTrack && currentTrack.videoId === restoredCueId;
    if (sameSong && !isPlaying) return;
    restoredCueRef.current = null;
    queueMicrotask(() => {
      if (sameSong && currentTrack) countPlay(currentTrack);
      setRestoredCueId(null);
    });
  }, [restoredCueId, currentTrack, isPlaying, countPlay]);

  // Keep the saved queue current, so a closed or killed app reopens on it
  useEffect(() => {
    if (!hydrated) return;
    saveQueue(queueState, recommendedIds);
  }, [hydrated, queueState, recommendedIds]);

  // Non-focus-stealing Web Audio Thread Keep-Alive + Browser Tab Title Sync
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (currentTrack && isPlaying) {
      document.title = `▶ ${currentTrack.title} · ${currentTrack.artist} · RMusic`;
    } else if (currentTrack) {
      document.title = `${currentTrack.title} · RMusic`;
    } else {
      document.title = 'RMusic';
    }

    if (isPlaying && settings.backgroundPlay && currentTrack) {
      ensureSilentAudioThread();
    } else if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
      void audioCtxRef.current.suspend().catch(() => {});
    }
  }, [isPlaying, settings.backgroundPlay, currentTrack, ensureSilentAudioThread]);

  // Cleanup keep-alive AudioContext & recovery timers on unmount
  useEffect(() => {
    return () => {
      clearRecoveryTimers();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, [clearRecoveryTimers]);

  // Page Visibility & Window Blur Guard: keep playback alive across tab/app transitions + optional auto pop-out
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (
          settingsRef.current.backgroundPlay &&
          intendedPlayingRef.current &&
          !userPausedRef.current
        ) {
          resumePlaybackKeepAlive();
        }
      } else {
        bgRecoveryCountRef.current = 0;
        lastTickMsRef.current = Date.now();
        if (intendedPlayingRef.current && !userPausedRef.current) {
          resumePlaybackKeepAlive();
        }
        if (ytReadyRef.current && ytPlayerRef.current) {
          try {
            const ytTime = ytPlayerRef.current.getCurrentTime();
            if (typeof ytTime === 'number' && !Number.isNaN(ytTime) && ytTime > 0) {
              setCurrentTime(ytTime);
            }
          } catch {
            // ignore
          }
        }
      }
    };

    const handleWindowBlur = () => {
      if (
        settingsRef.current.backgroundPlay &&
        intendedPlayingRef.current &&
        !userPausedRef.current
      ) {
        resumePlaybackKeepAlive();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('pageshow', handleWindowBlur);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('pageshow', handleWindowBlur);
    };
  }, [resumePlaybackKeepAlive]);

  // Playback progress ticker (Wall-clock drift-corrected + involuntary-pause watchdog) + Sleep timer monitor
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    lastTickMsRef.current = Date.now();

    const timer = setInterval(() => {
      const now = Date.now();
      const lastTick = lastTickMsRef.current;
      lastTickMsRef.current = now;

      // Check sleep timer
      if (sleepDeadlineRef.current && now >= sleepDeadlineRef.current) {
        sleepDeadlineRef.current = null;
        setSleepTimerMinutes(null);
        userPausedRef.current = true;
        intendedPlayingRef.current = false;
        clearRecoveryTimers();
        setIsPlaying(false);
        ytPlayerRef.current?.pauseVideo();
        showToast('Sleep timer paused playback');
        return;
      }

      if (ytReadyRef.current && ytPlayerRef.current) {
        try {
          const ytState = ytPlayerRef.current.getPlayerState?.();
          // Watchdog: if YouTube paused involuntarily while in the background, pulse resume
          if (
            intendedPlayingRef.current &&
            !userPausedRef.current &&
            settingsRef.current.backgroundPlay &&
            document.visibilityState === 'hidden' &&
            (ytState === 2 || ytState === 5)
          ) {
            if (!isMutedRef.current) {
              ytPlayerRef.current.unMute();
              ytPlayerRef.current.setVolume(volumeRef.current);
            }
            ytPlayerRef.current.playVideo();
          }

          const ytTime = ytPlayerRef.current.getCurrentTime();
          const ytDur = ytPlayerRef.current.getDuration();
          if (ytDur && ytDur > 0) setDuration(ytDur);
          if (typeof ytTime === 'number' && !Number.isNaN(ytTime) && ytTime > 0) {
            setCurrentTime(ytTime);
            return;
          }
        } catch {
          // fallback timer increment
        }
      }

      setCurrentTime((prev) => {
        const maxDur = duration || currentTrack.duration || 210;
        const { nextTime, reachedEnd } = computeElapsedWithDrift(
          prev,
          lastTick,
          now,
          settings.playbackRate,
          maxDur
        );
        if (reachedEnd) {
          markNaturalEndRef.current();
          nextTrackRef.current(false);
          return 0;
        }
        return nextTime;
      });
    }, 250);

    return () => clearInterval(timer);
  }, [isPlaying, currentTrack, duration, settings.playbackRate, showToast, clearRecoveryTimers]);

  const setActiveTab = useCallback((tab: NavTab) => {
    setActiveTabState(tab);
    setDetailTarget(null);
  }, []);

  const openDetail = useCallback((target: DetailTarget | null) => {
    setDetailTarget(target);
  }, []);

  const playTrack = useCallback((track: Track, contextQueue?: Track[]) => {
    pendingSourceRef.current = 'user';
    clearRecommended();
    userPausedRef.current = false;
    intendedPlayingRef.current = true;
    bgRecoveryCountRef.current = 0;
    setQueueState((prev) => playTrackInQueue(prev, track, contextQueue, undefined, shuffleTracks));
    setIsPlaying(true);
    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.loadVideoById(track.videoId);
        ytPlayerRef.current.playVideo();
      } catch {
        // ignore
      }
    }
  }, [shuffleTracks, clearRecommended]);

  const playShuffled = useCallback((tracks: Track[]) => {
    const seen = new Set<string>();
    const list = tracks.filter((t) => (seen.has(t.videoId) ? false : (seen.add(t.videoId), true)));
    if (list.length === 0) return;
    const order = shuffleTracks(list, null);
    const first = order[0];
    pendingSourceRef.current = 'user';
    clearRecommended();
    userPausedRef.current = false;
    intendedPlayingRef.current = true;
    bgRecoveryCountRef.current = 0;
    setQueueState((prev) => playShuffledInQueue(prev, list, () => order));
    setIsPlaying(true);
    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.loadVideoById(first.videoId);
        ytPlayerRef.current.playVideo();
      } catch {
        // ignore
      }
    }
  }, [shuffleTracks, clearRecommended]);

  const play = useCallback(() => {
    if (!currentTrack) return;
    userPausedRef.current = false;
    intendedPlayingRef.current = true;
    bgRecoveryCountRef.current = 0;
    setIsPlaying(true);
    ensureSilentAudioThread();
    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        if (!isMutedRef.current) {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.setVolume(volumeRef.current);
        }
        ytPlayerRef.current.playVideo();
      } catch {
        // ignore
      }
    }
  }, [currentTrack, ensureSilentAudioThread]);

  const pause = useCallback(() => {
    if (!currentTrack) return;
    userPausedRef.current = true;
    intendedPlayingRef.current = false;
    clearRecoveryTimers();
    setIsPlaying(false);
    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch {
        // ignore
      }
    }
  }, [currentTrack, clearRecoveryTimers]);

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) return;
    if (isPlaying) {
      pause();
    } else {
      play();
    }
  }, [currentTrack, isPlaying, pause, play]);

  const nextTrack = useCallback((manual = true) => {
    const stayPaused =
      manual &&
      settingsRef.current.keepPausedOnSongChange &&
      !intendedPlayingRef.current;
    setQueueState((prev) => {
      const res = advanceQueue(prev, 'next', { manual });
      if (res.ended || stayPaused) {
        userPausedRef.current = true;
        intendedPlayingRef.current = false;
        setIsPlaying(false);
      } else {
        userPausedRef.current = false;
        intendedPlayingRef.current = true;
        setIsPlaying(true);
      }
      return res.state;
    });
  }, []);

  useEffect(() => {
    nextTrackRef.current = nextTrack;
  }, [nextTrack]);

  useEffect(() => {
    markNaturalEndRef.current = markNaturalEnd;
  }, [markNaturalEnd]);

  // Listening tracker: follow the furthest position so a finished song counts
  // as complete even if the app closes before the next one starts.
  useEffect(() => {
    const session = listenSessionRef.current;
    if (!session || !currentTrack || session.v !== currentTrack.videoId) return;
    const res = updateProgress(session, currentTime, duration || null, Date.now());
    listenSessionRef.current = res.session;
    recordListening(res.events);
  }, [currentTime, duration, currentTrack]);

  const prevTrack = useCallback(() => {
    if (currentTime > 4) {
      setCurrentTime(0);
      ytPlayerRef.current?.seekTo(0, true);
      return;
    }
    const stayPaused =
      settingsRef.current.keepPausedOnSongChange &&
      !intendedPlayingRef.current;
    userPausedRef.current = stayPaused;
    intendedPlayingRef.current = !stayPaused;
    setQueueState((prev) => {
      const res = advanceQueue(prev, 'prev');
      setIsPlaying(!stayPaused);
      return res.state;
    });
  }, [currentTime]);

  const seekTo = useCallback((seconds: number) => {
    const clamped = Math.max(0, seconds);
    setCurrentTime(clamped);
    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.seekTo(clamped, true);
      } catch {
        // ignore
      }
    }
  }, []);

  // Full Media Session API for native iOS / Android / macOS / Windows background & lockscreen controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!currentTrack) {
      try {
        navigator.mediaSession.playbackState = 'none';
      } catch {
        // ignore
      }
      return;
    }

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album?.name || 'RMusic',
        artwork: currentTrack.thumbnail
          ? [
              { src: currentTrack.thumbnail, sizes: '256x256', type: 'image/jpeg' },
              { src: currentTrack.thumbnail, sizes: '544x544', type: 'image/jpeg' },
            ]
          : [],
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () => {
        play();
        resumePlaybackKeepAlive();
      });
      navigator.mediaSession.setActionHandler('pause', () => pause());
      navigator.mediaSession.setActionHandler('stop', () => pause());
      navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack(true));
      navigator.mediaSession.setActionHandler('previoustrack', () => prevTrack());
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        const offset = details.seekOffset ?? 10;
        seekTo(Math.max(0, currentTime - offset));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset ?? 10;
        seekTo(Math.min(duration || 210, currentTime + offset));
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          seekTo(details.seekTime);
        }
      });
    } catch {
      // ignore unsupported MediaSession environments
    }
  }, [currentTrack, isPlaying, play, pause, resumePlaybackKeepAlive, nextTrack, prevTrack, seekTo, currentTime, duration]);

  // Sync Media Session position state smoothly
  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function' ||
      !currentTrack
    ) {
      return;
    }
    const pos = buildMediaSessionPosition(currentTime, duration, settings.playbackRate);
    if (!pos) return;
    try {
      navigator.mediaSession.setPositionState(pos);
    } catch {
      // ignore
    }
  }, [currentTrack, currentTime, duration, settings.playbackRate]);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(100, vol));
    setVolumeState(clamped);
    setIsMuted(clamped === 0);
    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(clamped);
        if (clamped > 0) ytPlayerRef.current.unMute();
      } catch {
        // ignore
      }
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (ytReadyRef.current && ytPlayerRef.current) {
        try {
          if (next) ytPlayerRef.current.mute();
          else ytPlayerRef.current.unMute();
        } catch {
          // ignore
        }
      }
      return next;
    });
  }, []);

  const playNextInQueue = useCallback(
    (track: Track) => {
      const wasEmpty = queueState.queue.length === 0;
      takeOver(track.videoId);
      setQueueState((prev) => insertPlayNext(prev, track));
      if (wasEmpty) setIsPlaying(true);
      showToast(`Playing "${track.title}" next`);
    },
    [queueState.queue.length, showToast, takeOver]
  );

  const addTrackToQueue = useCallback(
    (track: Track) => {
      const wasEmpty = queueState.queue.length === 0;
      setQueueState((prev) => appendToQueue(prev, track));
      if (wasEmpty) setIsPlaying(true);
      showToast(`Added "${track.title}" to queue`);
    },
    [queueState.queue.length, showToast]
  );

  const removeQueueIndex = useCallback((idx: number) => {
    setQueueState((prev) => removeFromQueue(prev, idx));
  }, []);

  const moveQueueItem = useCallback((from: number, to: number) => {
    setQueueState((prev) => reorderQueue(prev, from, to));
  }, []);

  const toggleShuffle = useCallback(() => {
    setQueueState((prev) => toggleShuffleQueue(prev, undefined, shuffleTracks));
  }, [shuffleTracks]);

  const cycleRepeat = useCallback(() => {
    setQueueState((prev) => ({ ...prev, repeat: cycleRepeatMode(prev.repeat) }));
  }, []);

  const jumpToQueueIndex = useCallback((idx: number) => {
    setQueueState((prev) => {
      if (idx < 0 || idx >= prev.queue.length) return prev;
      return { ...prev, currentIndex: idx };
    });
    setIsPlaying(true);
  }, []);

  const startRadio = useCallback(
    async (track: Track) => {
      playTrack(track, [track]);
      showToast(`Starting radio from "${track.title}"`);
      try {
        const { tracks } = await fetchRadio(track, settings.region);
        if (tracks.length > 0) {
          markRadioTracks(tracks);
          setQueueState((prev) =>
            appendRadioContinuation(prev, tracks, settings, 20, screenRadioTracks)
          );
        }
      } catch {
        // ignore
      }
    },
    [playTrack, settings, showToast, markRadioTracks, screenRadioTracks]
  );

  const setSleepTimer = useCallback(
    (minutes: number | null) => {
      setSleepTimerMinutes(minutes);
      if (minutes === null) {
        sleepDeadlineRef.current = null;
        if (!sleepEndOfTrackRef.current) {
          showToast('Sleep timer cancelled');
        }
      } else {
        sleepEndOfTrackRef.current = false;
        setSleepTimerEndOfTrackState(false);
        sleepDeadlineRef.current = Date.now() + minutes * 60_000;
        showToast(`Sleep timer set for ${minutes} min`);
      }
    },
    [showToast]
  );

  const setSleepTimerEndOfTrack = useCallback(
    (enabled: boolean) => {
      sleepEndOfTrackRef.current = enabled;
      setSleepTimerEndOfTrackState(enabled);
      if (enabled) {
        setSleepTimerMinutes(null);
        sleepDeadlineRef.current = null;
        showToast('Will pause at end of current track');
      } else {
        showToast('End-of-track sleep timer cancelled');
      }
    },
    [showToast]
  );

  const isLiked = useCallback(
    (videoId: string) => likedTracks.some((t) => t.videoId === videoId),
    [likedTracks]
  );

  const toggleLike = useCallback(
    (track: Track) => {
      const wasLiked = likedTracks.some((t) => t.videoId === track.videoId);
      recordActivity([simpleEvent(wasLiked ? 'unlike' : 'like', track, Date.now())]);
      setLikedTracks((prev) => {
        const exists = prev.some((t) => t.videoId === track.videoId);
        const next = exists
          ? prev.filter((t) => t.videoId !== track.videoId)
          : [track, ...prev];
        saveLikedTracks(next);
        showToast(exists ? 'Removed from Liked Songs' : 'Added to Liked Songs');
        return next;
      });
    },
    [likedTracks, showToast]
  );

  const createPlaylist = useCallback(
    (name: string, description?: string, initialTracks: Track[] = []) => {
      const now = Date.now();
      const created: UserPlaylist = {
        id: `pl-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim() || 'Untitled Playlist',
        description: description?.trim() || '',
        createdAt: now,
        updatedAt: now,
        tracks: initialTracks,
      };
      setPlaylists((prev) => {
        const next = [created, ...prev];
        savePlaylists(next);
        return next;
      });
      showToast(`Created playlist "${created.name}"`);
      return created;
    },
    [showToast]
  );

  const renamePlaylist = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setPlaylists((prev) => {
      const next = prev.map((pl) =>
        pl.id === id ? { ...pl, name: trimmed, updatedAt: Date.now() } : pl
      );
      savePlaylists(next);
      return next;
    });
  }, []);

  const updatePlaylistTags = useCallback(
    (playlistId: string, tags: string[]) => {
      const normalized = Array.from(
        new Set(
          tags
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 8)
        )
      );
      setPlaylists((prev) => {
        const next = prev.map((pl) =>
          pl.id === playlistId
            ? { ...pl, tags: normalized, updatedAt: Date.now() }
            : pl
        );
        savePlaylists(next);
        return next;
      });
      showToast('Playlist tags updated');
    },
    [showToast]
  );

  const deletePlaylist = useCallback(
    (id: string) => {
      setPlaylists((prev) => {
        const next = prev.filter((pl) => pl.id !== id);
        savePlaylists(next);
        return next;
      });
      if (detailTarget?.kind === 'user-playlist' && detailTarget.id === id) {
        setDetailTarget(null);
      }
      showToast('Playlist deleted');
    },
    [detailTarget, showToast]
  );

  const addTrackToPlaylist = useCallback(
    (playlistId: string, track: Track) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (target && !target.tracks.some((t) => t.videoId === track.videoId)) {
        recordActivity([simpleEvent('playlist_add', track, Date.now())]);
      }
      setPlaylists((prev) => {
        const next = prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (pl.tracks.some((t) => t.videoId === track.videoId)) return pl;
          return {
            ...pl,
            updatedAt: Date.now(),
            tracks: [...pl.tracks, track],
          };
        });
        savePlaylists(next);
        return next;
      });
      const targetPl = playlists.find((p) => p.id === playlistId);
      showToast(
        targetPl ? `Saved to "${targetPl.name}"` : 'Added track to playlist'
      );
    },
    [playlists, showToast]
  );

  const removeTrackFromPlaylist = useCallback(
    (playlistId: string, videoId: string) => {
      setPlaylists((prev) => {
        const next = prev.map((pl) =>
          pl.id === playlistId
            ? {
                ...pl,
                updatedAt: Date.now(),
                tracks: pl.tracks.filter((t) => t.videoId !== videoId),
              }
            : pl
        );
        savePlaylists(next);
        return next;
      });
    },
    []
  );

  const isSavedInCollection = useCallback(
    (kind: SavedCollectionItem['kind'], id: string) =>
      savedCollection.some((item) => item.kind === kind && item.id === id),
    [savedCollection]
  );

  const toggleSaveCollection = useCallback(
    (item: Omit<SavedCollectionItem, 'savedAt'>) => {
      setSavedCollection((prev) => {
        const exists = prev.some(
          (i) => i.kind === item.kind && i.id === item.id
        );
        const next = exists
          ? prev.filter((i) => !(i.kind === item.kind && i.id === item.id))
          : [{ ...item, savedAt: Date.now() }, ...prev];
        saveCollection(next);
        showToast(exists ? 'Removed from Library' : 'Saved to Library');
        return next;
      });
    },
    [showToast]
  );

  const addSearchHistory = useCallback((query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const ev = searchEvent(trimmed, Date.now());
    if (ev) recordActivity([ev]);
    setSearchHistory((prev) => {
      const next = [trimmed, ...prev.filter((q) => q.toLowerCase() !== trimmed.toLowerCase())].slice(0, 12);
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const clearSearchHistory = useCallback(() => {
    setSearchHistory([]);
    saveSearchHistory([]);
  }, []);

  const clearPlayHistory = useCallback(() => {
    setHistory([]);
    saveHistory([]);
    clearActivityLog();
    clearRecHistory();
    clearSavedQueue();
    resetProfile();
    clearTrackCache();
    showToast('Listening history cleared');
  }, [showToast]);

  const updateSettings = useCallback((patch: Partial<PlayerSettings>) => {
    setSettings((prev) => {
      const next = lockSettings({ ...prev, ...patch });
      saveSettings(next);
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    saveSettings(DEFAULT_SETTINGS);
    if (ytReadyRef.current && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setPlaybackRate(DEFAULT_SETTINGS.playbackRate);
      } catch {
        // ignore
      }
    }
    showToast('Preferences reset to RMusic defaults');
  }, [showToast]);

  const exportLibraryBackup = useCallback(() => {
    const payload = {
      app: 'Sonara',
      version: 1,
      exportedAt: new Date().toISOString(),
      history,
      likedTracks,
      playlists,
      savedCollection,
      searchHistory,
      settings,
      activity: getActivityLog(),
      recommendations: getRecHistory(),
    };
    return JSON.stringify(payload, null, 2);
  }, [history, likedTracks, playlists, savedCollection, searchHistory, settings]);

  const importLibraryBackup = useCallback(
    (rawJson: string): { ok: boolean; message: string } => {
      try {
        const parsed = JSON.parse(rawJson) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object') {
          return { ok: false, message: 'Invalid backup JSON file' };
        }
        let importedCount = 0;

        if (Array.isArray(parsed.history)) {
          const validHistory = parsed.history as PlayEvent[];
          setHistory(validHistory);
          saveHistory(validHistory);
          importedCount += validHistory.length;
        }
        if (Array.isArray(parsed.activity)) {
          replaceActivityLog(sanitizeLog(parsed.activity));
          resetProfile();
        }
        if (Array.isArray(parsed.recommendations)) {
          replaceRecHistory(parsed.recommendations);
        }
        if (Array.isArray(parsed.likedTracks)) {
          const validLiked = parsed.likedTracks as Track[];
          setLikedTracks(validLiked);
          saveLikedTracks(validLiked);
          importedCount += validLiked.length;
        }
        if (Array.isArray(parsed.playlists)) {
          const validPlaylists = parsed.playlists as UserPlaylist[];
          setPlaylists(validPlaylists);
          savePlaylists(validPlaylists);
          importedCount += validPlaylists.length;
        }
        if (Array.isArray(parsed.savedCollection)) {
          const validSaved = parsed.savedCollection as SavedCollectionItem[];
          setSavedCollection(validSaved);
          saveCollection(validSaved);
        }
        if (Array.isArray(parsed.searchHistory)) {
          const validSearch = parsed.searchHistory.filter(
            (q): q is string => typeof q === 'string'
          );
          setSearchHistory(validSearch);
          saveSearchHistory(validSearch);
        }
        if (parsed.settings && typeof parsed.settings === 'object') {
          const merged: PlayerSettings = lockSettings({
            ...DEFAULT_SETTINGS,
            ...(parsed.settings as Partial<PlayerSettings>),
          });
          setSettings(merged);
          saveSettings(merged);
        }

        const msg =
          importedCount > 0
            ? `Backup restored (${importedCount} items)`
            : 'Backup settings restored';
        showToast(msg);
        return { ok: true, message: msg };
      } catch {
        return { ok: false, message: 'Could not parse backup file' };
      }
    },
    [showToast]
  );

  const value: MusicContextValue = {
    activeTab,
    setActiveTab,
    detailTarget,
    openDetail,
    queueState,
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    isMuted,
    isNowPlayingOpen,
    setIsNowPlayingOpen,
    nowPlayingTab,
    setNowPlayingTab,
    showVideoStage,
    setShowVideoStage,
    sleepTimerMinutes,
    setSleepTimer,
    sleepTimerEndOfTrack,
    setSleepTimerEndOfTrack,
    resumePlaybackKeepAlive,
    playTrack,
    playShuffled,
    play,
    pause,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    toggleMute,
    playNextInQueue,
    addTrackToQueue,
    removeQueueIndex,
    moveQueueItem,
    toggleShuffle,
    cycleRepeat,
    startRadio,
    jumpToQueueIndex,
    recommendedIds,
    lyrics,
    lyricsLoading,
    history,
    likedTracks,
    isLiked,
    toggleLike,
    playlists,
    createPlaylist,
    renamePlaylist,
    updatePlaylistTags,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    playlistPickerTrack,
    openPlaylistPicker: setPlaylistPickerTrack,
    savedCollection,
    isSavedInCollection,
    toggleSaveCollection,
    searchHistory,
    addSearchHistory,
    clearSearchHistory,
    clearPlayHistory,
    settings,
    updateSettings,
    resetSettings,
    exportLibraryBackup,
    importLibraryBackup,
    toastMessage,
    showToast,
    ytContainerRef,
  };

  return <MusicContext.Provider value={value}>{children}</MusicContext.Provider>;
}
