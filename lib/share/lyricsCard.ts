/**
 * Lyrics share card: one layout, used twice.
 *
 * The preview in the share dialog and the exported PNG are both built from the same
 * numbers in this file (frame sizes, themes, line wrapping, text fitting), so the card
 * people see is the card they get. The dialog draws the layout with HTML, and
 * `renderLyricsCard` draws it on a canvas at full size (1080 px wide).
 *
 * Everything that needs a browser (canvas, images, fonts) is inside `renderLyricsCard`.
 * The rest is plain functions that run anywhere, so they can be unit tested.
 */

import {
  LOGO_GREEN,
  WORDMARK_DISC_PATH,
  WORDMARK_DOT_PATH,
  WORDMARK_HEIGHT,
  WORDMARK_LETTERS_PATH,
  WORDMARK_R_PATH,
  WORDMARK_WIDTH,
} from '@/lib/brand/rmusicLogo';

export type CardAspect = '1:1' | '4:5' | '9:16';
export type CardTheme = 'artwork' | 'green' | 'dark' | 'paper' | 'graphite';
export type LogoTone = 'color' | 'black' | 'white';

export const CARD_ASPECT_IDS: CardAspect[] = ['1:1', '4:5', '9:16'];

export const CARD_ASPECTS: Record<CardAspect, { label: string; width: number; height: number }> = {
  '1:1': { label: 'Square 1:1', width: 1080, height: 1080 },
  '4:5': { label: 'Portrait 4:5', width: 1080, height: 1350 },
  '9:16': { label: 'Story 9:16', width: 1080, height: 1920 },
};

export interface CardThemeSpec {
  id: CardTheme;
  label: string;
  /** Solid fill under everything else. */
  background: string;
  text: string;
  /** Artist name and other secondary text. */
  muted: string;
  /** Hairline above the logo. */
  divider: string;
  /** Which logo reads on this surface: green where it stands out, black or white where it would not. */
  logoTone: LogoTone;
  /** Paints the cover art, blurred, over the background and dims it with `scrim`. */
  blurredCover: boolean;
  scrim: string | null;
}

export const CARD_THEME_IDS: CardTheme[] = ['artwork', 'green', 'dark', 'paper', 'graphite'];

export const CARD_THEMES: Record<CardTheme, CardThemeSpec> = {
  artwork: {
    id: 'artwork',
    label: 'Artwork Blur',
    background: '#0B0B0E',
    text: '#FFFFFF',
    muted: 'rgba(255,255,255,0.78)',
    divider: 'rgba(255,255,255,0.18)',
    logoTone: 'white',
    blurredCover: true,
    scrim: 'rgba(0,0,0,0.55)',
  },
  green: {
    id: 'green',
    label: 'RMusic Green',
    background: LOGO_GREEN,
    text: '#09090B',
    muted: 'rgba(9,9,11,0.74)',
    divider: 'rgba(9,9,11,0.22)',
    logoTone: 'black',
    blurredCover: false,
    scrim: null,
  },
  dark: {
    id: 'dark',
    label: 'AMOLED Dark',
    background: '#000000',
    text: '#FFFFFF',
    muted: 'rgba(255,255,255,0.66)',
    divider: 'rgba(255,255,255,0.16)',
    logoTone: 'color',
    blurredCover: false,
    scrim: null,
  },
  paper: {
    id: 'paper',
    label: 'Editorial Paper',
    background: '#F6F4EE',
    text: '#141416',
    muted: 'rgba(20,20,22,0.66)',
    divider: 'rgba(20,20,22,0.14)',
    logoTone: 'black',
    blurredCover: false,
    scrim: null,
  },
  graphite: {
    id: 'graphite',
    label: 'Graphite',
    background: '#1A1A1E',
    text: '#FFFFFF',
    muted: 'rgba(255,255,255,0.7)',
    divider: 'rgba(255,255,255,0.14)',
    logoTone: 'color',
    blurredCover: false,
    scrim: null,
  },
};

/** How strongly the blurred cover shows through before the scrim dims it. */
export const COVER_OPACITY = 0.6;

/** All sizes are in pixels of the exported image (1080 px wide). */
export interface CardFrame {
  width: number;
  height: number;
  padX: number;
  /** Space kept free at the top and bottom. Stories get more, the app UI covers those edges. */
  safeTop: number;
  safeBottom: number;
  art: number;
  artRadius: number;
  artGap: number;
  titleSize: number;
  titleLine: number;
  artistSize: number;
  artistLine: number;
  /** Space between the title line and the artist line. */
  textGap: number;
  logoHeight: number;
  logoWidth: number;
  /** Space between the hairline and the logo. */
  dividerGap: number;
  /** Space between header and lyrics, and between lyrics and hairline. */
  sectionGap: number;
  /** Room the lyrics have, from below the header to above the hairline. */
  lyricsHeight: number;
  lyricsWidth: number;
}

export function cardFrame(aspect: CardAspect): CardFrame {
  const { width, height } = CARD_ASPECTS[aspect];
  const padX = Math.round(width * 0.085);
  const story = aspect === '9:16';
  const safeTop = story ? Math.round(width * 0.176) : padX;
  const safeBottom = story ? Math.round(width * 0.232) : padX;
  const art = Math.round(width * 0.122);
  const logoHeight = Math.round(width * 0.055);
  const logoWidth = Math.round((logoHeight * WORDMARK_WIDTH) / WORDMARK_HEIGHT);
  const dividerGap = Math.round(width * 0.03);
  const sectionGap = Math.round(width * 0.055);

  const lyricsTop = safeTop + art + sectionGap;
  const dividerY = height - safeBottom - logoHeight - dividerGap;
  const lyricsBottom = dividerY - sectionGap;

  return {
    width,
    height,
    padX,
    safeTop,
    safeBottom,
    art,
    artRadius: Math.round(art * 0.22),
    artGap: Math.round(width * 0.03),
    titleSize: Math.round(width * 0.04),
    titleLine: Math.round(width * 0.04 * 1.15),
    artistSize: Math.round(width * 0.03),
    artistLine: Math.round(width * 0.03 * 1.2),
    textGap: Math.round(width * 0.04 * 0.15),
    logoHeight,
    logoWidth,
    dividerGap,
    sectionGap,
    lyricsHeight: lyricsBottom - lyricsTop,
    lyricsWidth: width - padX * 2,
  };
}

export type Measure = (text: string, size: number) => number;

/** Splits text into lines no wider than `maxWidth`. Words longer than a line are cut. */
export function wrapText(text: string, measureAt: (text: string) => number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  const pushLong = (word: string) => {
    // A word wider than the card (or text with no spaces at all): cut it by character.
    let chunk = '';
    for (const ch of Array.from(word)) {
      if (chunk && measureAt(chunk + ch) > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    current = chunk;
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureAt(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = '';
    if (measureAt(word) > maxWidth) pushLong(word);
    else current = word;
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/** Shortens text with an ellipsis until it fits `maxWidth`. */
export function fitSingleLine(text: string, measureAt: (text: string) => number, maxWidth: number): string {
  const clean = text.trim();
  if (measureAt(clean) <= maxWidth) return clean;
  const chars = Array.from(clean);
  let end = chars.length;
  while (end > 1 && measureAt(chars.slice(0, end).join('').trimEnd() + '…') > maxWidth) end -= 1;
  return chars.slice(0, end).join('').trimEnd() + '…';
}

export interface LyricsLayout {
  size: number;
  lineHeight: number;
  /** Space between two chosen lyric lines. */
  gap: number;
  /** One entry per chosen line, each already wrapped. */
  blocks: string[][];
  height: number;
}

function blocksHeight(blocks: string[][], lineHeight: number, gap: number): number {
  return blocks.reduce((sum, block, i) => sum + block.length * lineHeight + (i > 0 ? gap : 0), 0);
}

/**
 * Picks the biggest text size at which the chosen lines fit the room they have.
 * Starts at `startSize` and shrinks by 2 px down to `minSize`. If the text still does not
 * fit, the last lines are cut and end with an ellipsis, so nothing runs off the card.
 */
export function layoutLyrics(opts: {
  lines: string[];
  measure: Measure;
  maxWidth: number;
  maxHeight: number;
  startSize: number;
  minSize: number;
}): LyricsLayout {
  const { lines, measure, maxWidth, maxHeight } = opts;
  const startSize = Math.max(opts.startSize, opts.minSize);

  let size = startSize;
  for (;;) {
    const lineHeight = Math.round(size * 1.28);
    const gap = Math.round(size * 0.4);
    const blocks = lines.map((line) => wrapText(line, (t) => measure(t, size), maxWidth));
    const height = blocksHeight(blocks, lineHeight, gap);
    if (height <= maxHeight) return { size, lineHeight, gap, blocks, height };
    if (size <= opts.minSize) {
      // Cut from the end until it fits.
      const trimmed = blocks.map((b) => b.slice());
      while (trimmed.length > 0 && blocksHeight(trimmed, lineHeight, gap) > maxHeight) {
        const last = trimmed[trimmed.length - 1];
        if (last.length > 1) last.pop();
        else trimmed.pop();
      }
      if (trimmed.length === 0) trimmed.push([fitSingleLine(lines[0] ?? '', (t) => measure(t, size), maxWidth)]);
      const tail = trimmed[trimmed.length - 1];
      const lastLine = tail[tail.length - 1];
      tail[tail.length - 1] = fitSingleLine(`${lastLine} …`, (t) => measure(t, size), maxWidth);
      return {
        size,
        lineHeight,
        gap,
        blocks: trimmed,
        height: blocksHeight(trimmed, lineHeight, gap),
      };
    }
    size = Math.max(opts.minSize, size - 2);
  }
}

/** Starting text size for the chosen lines: a little smaller when four lines are picked. */
export function lyricsStartSize(frame: CardFrame, lineCount: number): number {
  return Math.round(frame.width * (lineCount >= 4 ? 0.048 : 0.0555));
}

export function lyricsMinSize(frame: CardFrame): number {
  return Math.round(frame.width * 0.03);
}

/** File name for the exported card: letters, digits and dashes only. */
export function cardFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  return `rmusic-lyrics-${slug || 'card'}.png`;
}

/** True for the 4:3 YouTube thumbnails that carry black bars above and below the picture. */
export function isLetterboxedThumbnail(url: string | null | undefined): boolean {
  return !!url && url.includes('i.ytimg.com') && url.includes('hqdefault.jpg');
}

/**
 * The canvas may only read pixels of an image from the same origin, or the export fails.
 * First choice: the app's own cover route. It does not depend on the hosting image
 * optimizer, which can refuse requests when its monthly quota runs out.
 */
export function artworkSourceForCanvas(url: string): string {
  if (/^https?:\/\//i.test(url)) {
    return `/api/music/cover?url=${encodeURIComponent(url)}`;
  }
  return url;
}

/**
 * Every address to try for the cover, best first: the app's cover route, the
 * Next.js image route, then the original host with CORS (Google image hosts allow it).
 */
export function artworkSourcesForCanvas(url: string): string[] {
  if (!/^https?:\/\//i.test(url)) return [url];
  return [
    artworkSourceForCanvas(url),
    `/_next/image?url=${encodeURIComponent(url)}&w=384&q=80`,
    url,
  ];
}

// ---------------------------------------------------------------------------
// Browser-only part: draw the card on a canvas.
// ---------------------------------------------------------------------------

export const DEFAULT_CARD_FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export interface RenderOptions {
  aspect: CardAspect;
  theme: CardTheme;
  title: string;
  artist: string;
  lines: string[];
  artworkUrl?: string | null;
  /** CSS font-family list. Pass the page's own so the PNG matches the preview. */
  fontFamily?: string;
}

export interface RenderResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  /** False when the cover could not be loaded, so the card was drawn without it. */
  artworkDrawn: boolean;
}

/** Measures text with a shared canvas, in the given font family. */
export function makeMeasure(fontFamily: string, weight: number): Measure {
  const ctx = document.createElement('canvas').getContext('2d');
  return (text, size) => {
    if (!ctx) return text.length * size * 0.55;
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    return ctx.measureText(text).width;
  };
}

async function loadFonts(fontFamily: string): Promise<void> {
  try {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts?.load) return;
    await Promise.race([
      Promise.all([fonts.load(`700 48px ${fontFamily}`), fonts.load(`500 32px ${fontFamily}`)]),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch {
    // The fallback font is used. The card still draws.
  }
}

function loadOne(src: string, timeoutMs: number, cors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const finish = (value: HTMLImageElement | null) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    img.decoding = 'async';
    if (cors) img.crossOrigin = 'anonymous';
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    setTimeout(() => finish(null), timeoutMs);
    img.src = src;
  });
}

/** Loads the cover from the first address that works, or null when none does. */
export async function loadArtwork(url: string | null | undefined, timeoutMs = 8000): Promise<HTMLImageElement | null> {
  if (!url) return null;
  for (const src of artworkSourcesForCanvas(url)) {
    const remote = /^https?:\/\//i.test(src);
    const img = await loadOne(src, timeoutMs, remote);
    if (img) return img;
  }
  return null;
}

/** The square part of the cover people see: centered, without the black bars of 4:3 thumbnails. */
function coverSquare(img: HTMLImageElement, letterboxed: boolean) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const side = letterboxed ? h * 0.74 : Math.min(w, h);
  return { sx: (w - side) / 2, sy: (h - side) / 2, side };
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/**
 * Distance from the top of a line box to its text baseline, the way CSS places text:
 * the font's own ascent and descent, with the extra line height split above and below.
 * Using the same rule as the HTML preview keeps the PNG and the preview in step.
 */
function baselineInLine(ctx: CanvasRenderingContext2D, font: string, size: number, lineHeight: number): number {
  ctx.font = font;
  const m = ctx.measureText('Hxg') as Partial<TextMetrics>;
  const ascent = m.fontBoundingBoxAscent ?? size * 0.95;
  const descent = m.fontBoundingBoxDescent ?? size * 0.25;
  return (lineHeight - (ascent + descent)) / 2 + ascent;
}

function paintBlurredCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  letterboxed: boolean,
  width: number,
  height: number
) {
  // Shrink first. A tiny picture needs only a small blur to turn into soft color.
  const small = document.createElement('canvas');
  small.width = 40;
  small.height = Math.max(8, Math.round((40 * height) / width));
  const sctx = small.getContext('2d');
  if (!sctx) return;
  const { sx, sy, side } = coverSquare(img, letterboxed);
  // Fit the square so it covers the whole small canvas.
  const scale = Math.max(small.width, small.height) / side;
  const dw = side * scale;
  const dh = side * scale;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(img, sx, sy, side, side, (small.width - dw) / 2, (small.height - dh) / 2, dw, dh);

  ctx.save();
  ctx.globalAlpha = COVER_OPACITY;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if ('filter' in ctx) ctx.filter = 'blur(40px)';
  // A bit larger than the card, so the blur does not fade out at the edges.
  ctx.drawImage(small, -width * 0.15, -height * 0.15, width * 1.3, height * 1.3);
  ctx.restore();
}

export function drawWordmark(
  ctx: CanvasRenderingContext2D,
  tone: LogoTone,
  x: number,
  y: number,
  height: number
) {
  const s = height / WORDMARK_HEIGHT;
  const letters = WORDMARK_LETTERS_PATH + WORDMARK_DOT_PATH;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  if (tone === 'color') {
    ctx.fillStyle = LOGO_GREEN;
    ctx.fill(new Path2D(WORDMARK_DISC_PATH));
    ctx.fillStyle = '#FFFFFF';
    ctx.fill(new Path2D(WORDMARK_R_PATH));
    ctx.fillStyle = LOGO_GREEN;
    ctx.fill(new Path2D(letters), 'evenodd');
  } else {
    ctx.fillStyle = tone === 'black' ? '#000000' : '#FFFFFF';
    ctx.fill(new Path2D(WORDMARK_DISC_PATH + WORDMARK_R_PATH + letters), 'evenodd');
  }
  ctx.restore();
}

export async function renderLyricsCard(opts: RenderOptions): Promise<RenderResult> {
  const frame = cardFrame(opts.aspect);
  const theme = CARD_THEMES[opts.theme];
  const family = opts.fontFamily || DEFAULT_CARD_FONT;

  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');

  const [, art] = await Promise.all([loadFonts(family), loadArtwork(opts.artworkUrl)]);
  const letterboxed = isLetterboxedThumbnail(opts.artworkUrl);

  // 1. Surface
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, frame.width, frame.height);
  if (theme.blurredCover && art) {
    paintBlurredCover(ctx, art, letterboxed, frame.width, frame.height);
  }
  if (theme.scrim) {
    ctx.fillStyle = theme.scrim;
    ctx.fillRect(0, 0, frame.width, frame.height);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // 2. Header: cover, title, artist
  const artTop = frame.safeTop;
  let textX = frame.padX;
  if (art) {
    const { sx, sy, side } = coverSquare(art, letterboxed);
    ctx.save();
    roundedRectPath(ctx, frame.padX, artTop, frame.art, frame.art, frame.artRadius);
    ctx.clip();
    ctx.drawImage(art, sx, sy, side, side, frame.padX, artTop, frame.art, frame.art);
    ctx.restore();
    textX = frame.padX + frame.art + frame.artGap;
  }
  const headerTextWidth = frame.width - frame.padX - textX;
  const titleMeasure = makeMeasure(family, 700);
  const artistMeasure = makeMeasure(family, 500);
  const title = fitSingleLine(opts.title, (t) => titleMeasure(t, frame.titleSize), headerTextWidth);
  const artist = fitSingleLine(opts.artist, (t) => artistMeasure(t, frame.artistSize), headerTextWidth);
  const blockHeight = frame.titleLine + frame.textGap + frame.artistLine;
  const blockTop = artTop + (frame.art - blockHeight) / 2;
  const titleFont = `700 ${frame.titleSize}px ${family}`;
  const artistFont = `500 ${frame.artistSize}px ${family}`;
  ctx.fillStyle = theme.text;
  ctx.font = titleFont;
  ctx.fillText(title, textX, blockTop + baselineInLine(ctx, titleFont, frame.titleSize, frame.titleLine));
  ctx.fillStyle = theme.muted;
  ctx.font = artistFont;
  ctx.fillText(
    artist,
    textX,
    blockTop + frame.titleLine + frame.textGap + baselineInLine(ctx, artistFont, frame.artistSize, frame.artistLine)
  );

  // 3. Lyrics, centered between the header and the footer
  const lyricsMeasure = makeMeasure(family, 700);
  const layout = layoutLyrics({
    lines: opts.lines,
    measure: lyricsMeasure,
    maxWidth: frame.lyricsWidth,
    maxHeight: frame.lyricsHeight,
    startSize: lyricsStartSize(frame, opts.lines.length),
    minSize: lyricsMinSize(frame),
  });
  const lyricsTop = frame.safeTop + frame.art + frame.sectionGap;
  let y = lyricsTop + (frame.lyricsHeight - layout.height) / 2;
  const lyricsFont = `700 ${layout.size}px ${family}`;
  ctx.fillStyle = theme.text;
  const lyricsBaseline = baselineInLine(ctx, lyricsFont, layout.size, layout.lineHeight);
  ctx.font = lyricsFont;
  layout.blocks.forEach((block, i) => {
    if (i > 0) y += layout.gap;
    for (const line of block) {
      ctx.fillText(line, frame.padX, y + lyricsBaseline);
      y += layout.lineHeight;
    }
  });

  // 4. Footer: hairline and the RMusic logo, in the tone that reads on this surface
  const logoTop = frame.height - frame.safeBottom - frame.logoHeight;
  const dividerY = logoTop - frame.dividerGap;
  ctx.fillStyle = theme.divider;
  ctx.fillRect(frame.padX, dividerY, frame.lyricsWidth, 2);
  drawWordmark(ctx, theme.logoTone, frame.padX, logoTop, frame.logoHeight);

  return { canvas, width: frame.width, height: frame.height, artworkDrawn: !!art };
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not encode the image'));
      }, 'image/png');
    } catch (error) {
      reject(error instanceof Error ? error : new Error('Could not encode the image'));
    }
  });
}

/** Base64 of a blob without the `data:` prefix, the form the native plugin expects. */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

/** Plain browser download. Android's WebView ignores this, so the app uses the native plugin there. */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
