'use client';

import { useEffect, useState } from 'react';

/**
 * Picks the dominant color of a cover image, darkened so white text on it stays
 * readable (WCAG AA). Used for the "song color fills the screen" look on
 * Now Playing and the Home feature card.
 *
 * The cover is loaded through Next's own image endpoint (/_next/image), which is
 * same-origin, so the canvas can read its pixels. YouTube image hosts do not send
 * CORS headers, so reading them directly would fail.
 */

export interface ArtworkColors {
  /** Main background color (top of the screen) */
  c1: string;
  /** Darker shade of the same hue (bottom of the screen, behind controls) */
  c2: string;
}

/** Shown while the color loads, and when it cannot be read: dark RMusic green */
export const FALLBACK_ARTWORK_COLORS: ArtworkColors = { c1: '#12301F', c2: '#08130D' };

const cache = new Map<string, ArtworkColors>();

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

const hsl = (h: number, s: number, l: number) =>
  `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;

/** Saturated pixels count more, so a small red logo on grey still reads as red. */
function dominantColor(data: Uint8ClampedArray): ArtworkColors {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let wSum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    const bright = max / 255;
    // ignore near-black and near-white pixels, favor colorful ones
    const w = (0.08 + sat * sat * 2) * (bright > 0.12 && bright < 0.97 ? 1 : 0.05);
    rSum += r * w;
    gSum += g * w;
    bSum += b * w;
    wSum += w;
  }
  if (wSum === 0) return FALLBACK_ARTWORK_COLORS;
  const [h, sRaw, lRaw] = rgbToHsl(rSum / wSum, gSum / wSum, bSum / wSum);

  // Grey covers stay grey; colored covers get a little more saturation.
  const s = sRaw < 0.08 ? sRaw : Math.min(0.85, Math.max(0.38, sRaw * 1.15));
  // Yellow, green and cyan look much brighter at the same lightness,
  // so they get a lower ceiling to keep white text above 4.5:1.
  const brightHue = h >= 40 && h <= 190;
  const maxL = brightHue ? 0.28 : 0.36;
  const l = Math.min(maxL, Math.max(0.2, lRaw));
  return { c1: hsl(h, s, l), c2: hsl(h, s * 0.9, l * 0.42) };
}

export function useArtworkColor(src: string | null | undefined): ArtworkColors {
  // Result of the last finished read, keyed by the image it came from
  const [loaded, setLoaded] = useState<{ src: string; colors: ArtworkColors } | null>(null);

  useEffect(() => {
    if (!src || cache.has(src)) return;

    let cancelled = false;
    const img = new Image();
    img.decoding = 'async';
    img.src = `/_next/image?url=${encodeURIComponent(src)}&w=32&q=60`;
    img.onload = () => {
      if (cancelled) return;
      let colors = FALLBACK_ARTWORK_COLORS;
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(img, 0, 0, size, size);
          colors = dominantColor(ctx.getImageData(0, 0, size, size).data);
          cache.set(src, colors);
        }
      } catch {
        // canvas blocked: keep the fallback color
      }
      setLoaded({ src, colors });
    };
    img.onerror = () => {
      if (!cancelled) setLoaded({ src, colors: FALLBACK_ARTWORK_COLORS });
    };
    return () => {
      cancelled = true;
    };
  }, [src]);

  if (!src) return FALLBACK_ARTWORK_COLORS;
  const cached = cache.get(src);
  if (cached) return cached;
  return loaded?.src === src ? loaded.colors : FALLBACK_ARTWORK_COLORS;
}

/** Parses `#rrggbb` or `hsl(h s% l%)` into 0-255 RGB. */
function parseColor(color: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const m = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/i.exec(color.trim());
  if (!m) return null;
  const h = Number(m[1]) / 360;
  const s = Number(m[2]) / 100;
  const l = Number(m[3]) / 100;
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255];
}

function luminance([r, g, b]: [number, number, number]): number {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

/**
 * Black or white, whichever has more contrast on the given background.
 * Lyrics use this so they stay readable on any cover color.
 */
export function inkFor(background: string): '#FFFFFF' | '#09090B' {
  const rgb = parseColor(background);
  if (!rgb) return '#FFFFFF';
  const L = luminance(rgb);
  const vsWhite = 1.05 / (L + 0.05);
  const vsBlack = (L + 0.05) / (luminance([9, 9, 11]) + 0.05);
  return vsWhite >= vsBlack ? '#FFFFFF' : '#09090B';
}
