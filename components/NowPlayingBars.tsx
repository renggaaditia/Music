'use client';

import React from 'react';
import { useMusic } from './MusicProvider';
import { cn } from '@/lib/utils';

/**
 * Three bars that rise and fall while a song plays and freeze where they are when it is
 * paused. Marks the song that is playing now, so it is never the only cue: the title also
 * changes color. The motion lives in CSS (.rm-eq in app/globals.css), animates transform
 * only, and stands still for people who turn on "reduce motion".
 */

type BarsViewProps = {
  playing: boolean;
  className?: string;
  /** Spoken name. Pass null when text next to the bars already says it. */
  label?: string | null;
};

export function NowPlayingBarsView({ playing, className, label }: BarsViewProps) {
  const name = label === undefined ? (playing ? 'Sedang diputar' : 'Dijeda') : label;
  return (
    <span
      role={name ? 'img' : undefined}
      aria-label={name || undefined}
      aria-hidden={name ? undefined : true}
      data-playing={playing ? 'true' : 'false'}
      className={cn('rm-eq', className)}
    >
      <i />
      <i />
      <i />
    </span>
  );
}

/** The same bars, tied to the player: they move only while the current song plays. */
export function NowPlayingBars({ className, label }: Omit<BarsViewProps, 'playing'>) {
  const { isPlaying } = useMusic();
  return <NowPlayingBarsView playing={isPlaying} className={className} label={label} />;
}
