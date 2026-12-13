import React from 'react';
import {
  ICON_DISC_PATH,
  ICON_R_PATH,
  ICON_SIZE,
  LOGO_GREEN,
  WORDMARK_DISC_PATH,
  WORDMARK_DOT_PATH,
  WORDMARK_HEIGHT,
  WORDMARK_LETTERS_PATH,
  WORDMARK_R_PATH,
  WORDMARK_WIDTH,
} from '@/lib/brand/rmusicLogo';

/**
 * RMusic logo as inline SVG (see lib/brand/rmusicLogo.ts for the geometry).
 *
 * Tones:
 * - 'color': the logo as designed, a green disc with a white R.
 * - 'black' / 'white': one color with the R cut out, for surfaces where green does
 *   not stand out (a pale card, a photo, a green fill).
 *
 * Both scale to any size without blurring. The wrapper decides the size through
 * className, for example "w-9 h-9" for the mark or "h-7 w-auto" for the wordmark.
 */

export type LogoTone = 'color' | 'black' | 'white';

const MONO_FILL: Record<Exclude<LogoTone, 'color'>, string> = {
  black: '#000000',
  white: '#FFFFFF',
};

type LogoProps = {
  tone?: LogoTone;
  className?: string;
  /** Accessible name. Pass an empty string when the logo is decoration next to a text label. */
  label?: string;
};

export function RmLogoMark({ tone = 'color', className, label = 'RMusic' }: LogoProps) {
  return (
    <svg
      viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`}
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      focusable="false"
      className={className ?? 'w-8 h-8'}
    >
      {tone === 'color' ? (
        <>
          <path d={ICON_DISC_PATH} fill={LOGO_GREEN} />
          <path d={ICON_R_PATH} fill="#FFFFFF" />
        </>
      ) : (
        <path d={ICON_DISC_PATH + ICON_R_PATH} fill={MONO_FILL[tone]} fillRule="evenodd" />
      )}
    </svg>
  );
}

export function RmLogoWordmark({ tone = 'color', className, label = 'RMusic' }: LogoProps) {
  const letters = WORDMARK_LETTERS_PATH + WORDMARK_DOT_PATH;
  return (
    <svg
      viewBox={`0 0 ${WORDMARK_WIDTH} ${WORDMARK_HEIGHT}`}
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      focusable="false"
      className={className ?? 'h-8 w-auto'}
    >
      {tone === 'color' ? (
        <>
          <path d={WORDMARK_DISC_PATH} fill={LOGO_GREEN} />
          <path d={WORDMARK_R_PATH} fill="#FFFFFF" />
          <path d={letters} fill={LOGO_GREEN} fillRule="evenodd" />
        </>
      ) : (
        <path
          d={WORDMARK_DISC_PATH + WORDMARK_R_PATH + letters}
          fill={MONO_FILL[tone]}
          fillRule="evenodd"
        />
      )}
    </svg>
  );
}
