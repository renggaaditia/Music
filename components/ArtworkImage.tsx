'use client';

import React, { useState } from 'react';
import { Music2 } from 'lucide-react';
import { NowPlayingBars } from './NowPlayingBars';
import { cn } from '@/lib/utils';

interface ArtworkImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  rounded?: string;
  sizeHint?: 'sm' | 'md' | 'lg';
  /** True for the song that is playing now: covers the cover with moving bars. */
  nowPlaying?: boolean;
}

export function ArtworkImage({
  src,
  alt,
  className,
  rounded = 'rounded-xl',
  sizeHint = 'md',
  nowPlaying = false,
}: ArtworkImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);


  const isFailed = !src || failedSrc === src;
  const isLoaded = !!src && loadedSrc === src;
  const isLetterboxedYtThumb = !!src && src.includes('i.ytimg.com') && src.includes('hqdefault.jpg');

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-[#232328] shrink-0 select-none',
        rounded,
        className
      )}
    >
      {/* Neutral placeholder with a note icon while loading or on error */}
      <div
        className={cn(
          'absolute inset-0 flex items-center justify-center bg-[#232328]'
        )}
        aria-hidden={!isFailed}
      >
        <Music2
          className={cn(
            'text-slate-600/60 dark:text-white/40',
            sizeHint === 'sm' ? 'w-4 h-4' : sizeHint === 'lg' ? 'w-12 h-12' : 'w-6 h-6'
          )}
        />
      </div>

      {!isFailed && (
        <img
          key={src}
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          decoding="async"
          onLoad={() => setLoadedSrc(src)}
          onError={() => setFailedSrc(src)}
          className={cn(
            'relative z-10 w-full h-full object-cover transition-opacity duration-200',
            isLoaded ? 'opacity-100' : 'opacity-0',
            isLetterboxedYtThumb && 'scale-[1.35]'
          )}
        />
      )}

      {nowPlaying && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55">
          <NowPlayingBars />
        </div>
      )}
    </div>
  );
}
