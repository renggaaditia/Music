'use client';

import { useEffect, useRef } from 'react';
import { useMusic } from './MusicProvider';

/**
 * Bridge between the web player and the Android app (Capacitor shell in /mobile).
 *
 * When Sonara runs inside the Android APK, the native "SonaraMedia" plugin is
 * available on window.Capacitor.Plugins. This component:
 *  - sends the current track and play state to Android, which shows the media
 *    notification, lock-screen controls, and keeps a foreground service alive
 *    so playback continues with the screen off;
 *  - listens for button presses from the notification, lock screen, headset or
 *    Bluetooth and forwards them to the web player.
 *
 * In a normal browser the plugin is missing and this component does nothing.
 */

type NativeAction = {
  action: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'seek' | 'stop';
  position?: number;
};

interface SonaraMediaPlugin {
  update(options: {
    title: string;
    artist: string;
    album: string;
    artwork: string;
    playing: boolean;
    position: number;
    duration: number;
  }): Promise<void>;
  stop(): Promise<void>;
  addListener(
    event: 'action',
    handler: (data: NativeAction) => void
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => Promise<void> };
}

function getNativePlugin(): SonaraMediaPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: Record<string, unknown>;
    };
  }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  const plugin = cap.Plugins?.SonaraMedia as SonaraMediaPlugin | undefined;
  return plugin ?? null;
}

export function NativeMediaBridge() {
  const {
    isNowPlayingOpen,
    setIsNowPlayingOpen,
    detailTarget,
    openDetail,
    activeTab,
    setActiveTab,
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    play,
    pause,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
  } = useMusic();

  // Keep the latest handlers in a ref so the native listener is registered once.
  const handlersRef = useRef({ play, pause, togglePlayPause, nextTrack, prevTrack, seekTo });
  const timeRef = useRef(0);
  useEffect(() => {
    handlersRef.current = { play, pause, togglePlayPause, nextTrack, prevTrack, seekTo };
    timeRef.current = currentTime;
  });

  // Android back button: close what is open, one step at a time. Returns false
  // when nothing is left to close, so the app goes to the background (music keeps playing).
  const backRef = useRef({ isNowPlayingOpen, detailTarget, activeTab });
  useEffect(() => {
    backRef.current = { isNowPlayingOpen, detailTarget, activeTab };
  });
  useEffect(() => {
    if (!getNativePlugin()) return;
    const w = window as unknown as { __rmusicBack?: () => boolean };
    w.__rmusicBack = () => {
      const state = backRef.current;
      if (state.isNowPlayingOpen) {
        setIsNowPlayingOpen(false);
        return true;
      }
      if (state.detailTarget) {
        openDetail(null);
        return true;
      }
      if (state.activeTab !== 'home') {
        setActiveTab('home');
        return true;
      }
      return false;
    };
    return () => {
      delete w.__rmusicBack;
    };
  }, [setIsNowPlayingOpen, openDetail, setActiveTab]);

  // Listen for native media buttons.
  useEffect(() => {
    const plugin = getNativePlugin();
    if (!plugin) return;
    let handle: { remove: () => Promise<void> } | null = null;
    let cancelled = false;

    Promise.resolve(
      plugin.addListener('action', (data) => {
        const h = handlersRef.current;
        switch (data.action) {
          case 'play':
            h.play();
            break;
          case 'pause':
            h.pause();
            break;
          case 'toggle':
            h.togglePlayPause();
            break;
          case 'next':
            h.nextTrack(true);
            break;
          case 'previous':
            h.prevTrack();
            break;
          case 'seek':
            if (typeof data.position === 'number') h.seekTo(data.position);
            break;
          case 'stop':
            h.pause();
            break;
        }
      })
    ).then((result) => {
      if (cancelled) void result.remove();
      else handle = result;
    });

    return () => {
      cancelled = true;
      if (handle) void handle.remove();
    };
  }, []);

  // Push track and state changes to the native notification.
  // Position is sent on every change of track or play state, and every 15 s
  // while playing; Android extrapolates the position in between.
  const lastSentRef = useRef({ key: '', at: 0 });
  useEffect(() => {
    const plugin = getNativePlugin();
    if (!plugin) return;

    if (!currentTrack) {
      lastSentRef.current = { key: '', at: 0 };
      void plugin.stop().catch(() => {});
      return;
    }

    const key = `${currentTrack.videoId}:${isPlaying}:${Math.round(duration)}`;
    const now = Date.now();
    const keyChanged = key !== lastSentRef.current.key;
    if (!keyChanged && now - lastSentRef.current.at < 15000) return;
    lastSentRef.current = { key, at: now };

    void plugin
      .update({
        title: currentTrack.title || 'RMusic',
        artist: currentTrack.artist || '',
        album: currentTrack.album?.name || '',
        artwork: currentTrack.thumbnail || '',
        playing: isPlaying,
        position: Math.max(0, timeRef.current || 0),
        duration: Math.max(0, duration || 0),
      })
      .catch(() => {});
  }, [currentTrack, isPlaying, duration, currentTime]);

  return null;
}
