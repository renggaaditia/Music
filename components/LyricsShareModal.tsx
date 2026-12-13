'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Download, Loader2, Share2, X } from 'lucide-react';
import { ArtworkImage } from './ArtworkImage';
import { useMusic } from './MusicProvider';
import { RmLogoWordmark } from './RmLogo';
import {
  COVER_OPACITY,
  CARD_ASPECT_IDS,
  CARD_ASPECTS,
  CARD_THEME_IDS,
  CARD_THEMES,
  DEFAULT_CARD_FONT,
  blobToBase64,
  canvasToPngBlob,
  cardFileName,
  cardFrame,
  downloadBlob,
  fitSingleLine,
  layoutLyrics,
  lyricsMinSize,
  lyricsStartSize,
  makeMeasure,
  renderLyricsCard,
  type CardAspect,
  type CardTheme,
} from '@/lib/share/lyricsCard';
import {
  canShareFiles,
  copyText,
  getNativeShare,
  isNativeShell,
  nativeErrorCode,
} from '@/lib/share/nativeShare';
import { cn } from '@/lib/utils';

/** Widest the live preview gets, per card shape (the exported PNG is always 1080 px wide). */
const PREVIEW_MAX_WIDTH: Record<CardAspect, number> = {
  '1:1': 280,
  '4:5': 252,
  '9:16': 200,
};

/** Indexes of the lines that go on the card: valid picks, or the first line if none are valid. */
function activeLineIndices(selected: number[], total: number): number[] {
  const valid = selected.filter((i) => i >= 0 && i < total);
  if (valid.length > 0) return valid;
  return total > 0 ? [0] : [];
}

function pickLines(lines: string[], selected: number[]): string[] {
  return activeLineIndices(selected, lines.length)
    .sort((a, b) => a - b)
    .map((i) => lines[i]);
}

interface LyricsShareModalProps {
  open: boolean;
  onClose: () => void;
}

export function LyricsShareModal({ open, onClose }: LyricsShareModalProps) {
  const { currentTrack, lyrics } = useMusic();

  const availableLines = useMemo(() => {
    if (lyrics?.lines && lyrics.lines.length > 0) {
      return lyrics.lines
        .map((l) => l.text.trim())
        .filter((t) => t.length > 0);
    }
    if (lyrics?.plainText) {
      return lyrics.plainText
        .split('\n')
        .map((l) => l.trim())
        .filter((t) => t.length > 0);
    }
    if (currentTrack) {
      return [
        `Listening to ${currentTrack.title}`,
        `Performed by ${currentTrack.artist}`,
      ];
    }
    return [];
  }, [lyrics, currentTrack]);

  const [selectedIndices, setSelectedIndices] = useState<number[]>([0, 1]);
  const [aspect, setAspect] = useState<CardAspect>('4:5');
  const [theme, setTheme] = useState<CardTheme>('artwork');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  // Result of the last action, shown under the buttons. The dialog covers the app's
  // own toast, so it reports here.
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    []
  );

  const report = (text: string, ok = true) => {
    setNotice({ text, ok });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 6000);
  };

  const activeIndices = activeLineIndices(selectedIndices, availableLines.length);
  const chosenLines = pickLines(availableLines, selectedIndices);

  const trackTitle = currentTrack?.title ?? '';
  const trackArtist = currentTrack?.artist ?? '';

  // The preview is drawn from the same layout the PNG export uses, so line breaks,
  // text size and spacing match what gets saved.
  const preview = useMemo(() => {
    if (!open || typeof document === 'undefined') return null;
    const family = getComputedStyle(document.body).fontFamily || DEFAULT_CARD_FONT;
    const frame = cardFrame(aspect);
    const lines = pickLines(availableLines, selectedIndices);
    const layout = layoutLyrics({
      lines,
      measure: makeMeasure(family, 700),
      maxWidth: frame.lyricsWidth,
      maxHeight: frame.lyricsHeight,
      startSize: lyricsStartSize(frame, lines.length),
      minSize: lyricsMinSize(frame),
    });
    const headerWidth = frame.lyricsWidth - frame.art - frame.artGap;
    const titleMeasure = makeMeasure(family, 700);
    const artistMeasure = makeMeasure(family, 500);
    return {
      frame,
      layout,
      title: fitSingleLine(trackTitle, (t) => titleMeasure(t, frame.titleSize), headerWidth),
      artist: fitSingleLine(trackArtist, (t) => artistMeasure(t, frame.artistSize), headerWidth),
    };
  }, [open, aspect, availableLines, selectedIndices, trackTitle, trackArtist]);

  if (!currentTrack) return null;

  const toggleLine = (idx: number) => {
    setSelectedIndices((prev) => {
      const cleaned = prev.filter((i) => i < availableLines.length);
      if (cleaned.includes(idx)) {
        if (cleaned.length <= 1) return cleaned;
        return cleaned.filter((i) => i !== idx);
      }
      if (cleaned.length >= 4) {
        return [...cleaned.slice(1), idx];
      }
      return [...cleaned, idx];
    });
  };

  const activeTheme = CARD_THEMES[theme];
  const activeAspect = CARD_ASPECTS[aspect];
  const cardTitle = `${currentTrack.title} · ${currentTrack.artist}`;
  const webShareSupported = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const canShare = !!getNativeShare() || (!isNativeShell() && webShareSupported);

  /** Draws the card at full size and returns the PNG. */
  const buildCard = async () => {
    const family = getComputedStyle(document.body).fontFamily || DEFAULT_CARD_FONT;
    const { canvas, artworkDrawn } = await renderLyricsCard({
      aspect,
      theme,
      title: currentTrack.title,
      artist: currentTrack.artist,
      lines: chosenLines,
      artworkUrl: currentTrack.thumbnail,
      fontFamily: family,
    });
    const blob = await canvasToPngBlob(canvas);
    return { blob, artworkDrawn, fileName: cardFileName(currentTrack.title) };
  };

  const handleCopyQuote = async () => {
    const quoteText = `${chosenLines.map((l) => `“${l}”`).join('\n')}\n${cardTitle}`;
    const ok = await copyText(quoteText);
    if (!ok) {
      report('Could not copy. Your browser blocked clipboard access.', false);
      return;
    }
    setCopied(true);
    report('Lyrics copied as text');
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadPng = async () => {
    if (busy) return;
    setBusy('save');
    let stage: 'draw' | 'save' = 'draw';
    try {
      const { blob, artworkDrawn, fileName } = await buildCard();
      const note = artworkDrawn ? '' : ' (cover could not load)';
      stage = 'save';

      const native = getNativeShare();
      if (native) {
        const base64 = await blobToBase64(blob);
        try {
          const saved = await native.saveImage({ base64, fileName });
          report(`Saved to ${saved.location}${note}`);
        } catch (error) {
          if (nativeErrorCode(error) !== 'UNSUPPORTED') throw error;
          // Older Android cannot save straight to the gallery: let the person pick where.
          await native.shareImage({ base64, fileName, title: cardTitle });
          report('Pick where to save the card');
        }
        return;
      }

      if (isNativeShell()) {
        // The app is installed but older than the share plugin: its WebView cannot download files.
        const file = new File([blob], fileName, { type: 'image/png' });
        if (canShareFiles(file)) {
          await navigator.share({ files: [file], title: cardTitle });
        } else {
          report('Saving needs the newest RMusic app. Install the latest APK.', false);
        }
        return;
      }

      downloadBlob(blob, fileName);
      report(`Card downloaded${note}`);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      report(stage === 'draw' ? 'Could not create the card image' : 'Could not save the card', false);
    } finally {
      setBusy(null);
    }
  };

  const handleSharePng = async () => {
    if (busy) return;
    setBusy('share');
    try {
      const { blob, fileName } = await buildCard();
      const native = getNativeShare();
      if (native) {
        await native.shareImage({ base64: await blobToBase64(blob), fileName, title: cardTitle });
        return;
      }
      const file = new File([blob], fileName, { type: 'image/png' });
      if (canShareFiles(file)) {
        await navigator.share({ files: [file], title: cardTitle });
        return;
      }
      report('Sharing is not available here. Use Download PNG.', false);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      report('Could not share the card', false);
    } finally {
      setBusy(null);
    }
  };

  // Sizes in the preview are percentages of the card width, the same proportions as the PNG.
  const cqw = (px: number) => `${((px / (preview?.frame.width ?? 1080)) * 100).toFixed(3)}cqw`;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="lyrics-share-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-label="Share Lyrics Card Studio"
          data-testid="lyrics-share-modal"
          className="fixed inset-0 z-[75] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-5"
        >
          <motion.div
            initial={{ y: 36, opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 36, opacity: 0.9 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-4xl max-h-[92vh] rounded-t-[28px] sm:rounded-[28px] bg-[var(--m3-surface)] border border-[var(--m3-border)] overflow-hidden flex flex-col shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-black/5 dark:border-white/[0.08] shrink-0">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">
                  Share Lyrics Card
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pick up to 4 lines · {activeAspect.label} · {activeTheme.label}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Share Lyrics Studio"
                className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Studio Body */}
            <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: live preview, drawn from the same layout as the PNG */}
              <div className="lg:col-span-6 flex flex-col items-center gap-4">
                <div
                  data-testid="lyrics-share-card"
                  data-aspect={aspect}
                  data-theme={theme}
                  className="relative w-full overflow-hidden rounded-[24px] border border-white/15 shadow-2xl"
                  style={{
                    maxWidth: PREVIEW_MAX_WIDTH[aspect],
                    aspectRatio: `${activeAspect.width} / ${activeAspect.height}`,
                    background: activeTheme.background,
                    color: activeTheme.text,
                    containerType: 'inline-size',
                  }}
                >
                  {activeTheme.blurredCover && currentTrack.thumbnail && (
                    <>
                      <img
                        src={currentTrack.thumbnail}
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover scale-[1.45] pointer-events-none"
                        style={{ filter: `blur(${cqw(40)})`, opacity: COVER_OPACITY }}
                      />
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{ background: activeTheme.scrim ?? undefined }}
                      />
                    </>
                  )}

                  {preview && (
                    <div
                      className="absolute inset-0 flex flex-col"
                      style={{
                        padding: `${cqw(preview.frame.safeTop)} ${cqw(preview.frame.padX)} ${cqw(preview.frame.safeBottom)}`,
                      }}
                    >
                      {/* Header: cover, title, artist */}
                      <div
                        className="flex items-center shrink-0"
                        style={{ height: cqw(preview.frame.art), gap: cqw(preview.frame.artGap) }}
                      >
                        <div
                          className="shrink-0 overflow-hidden"
                          style={{
                            width: cqw(preview.frame.art),
                            height: cqw(preview.frame.art),
                            borderRadius: cqw(preview.frame.artRadius),
                          }}
                        >
                          <ArtworkImage
                            src={currentTrack.thumbnail}
                            alt={currentTrack.title}
                            className="w-full h-full"
                            rounded=""
                            sizeHint="sm"
                          />
                        </div>
                        <div
                          className="min-w-0 flex flex-col justify-center"
                          style={{ gap: cqw(preview.frame.textGap) }}
                        >
                          <p
                            className="font-bold whitespace-nowrap"
                            style={{
                              fontSize: cqw(preview.frame.titleSize),
                              lineHeight: cqw(preview.frame.titleLine),
                            }}
                          >
                            {preview.title}
                          </p>
                          <p
                            className="font-medium whitespace-nowrap"
                            style={{
                              fontSize: cqw(preview.frame.artistSize),
                              lineHeight: cqw(preview.frame.artistLine),
                              color: activeTheme.muted,
                            }}
                          >
                            {preview.artist}
                          </p>
                        </div>
                      </div>

                      {/* Selected lyric lines, centered in the room between header and footer */}
                      <div
                        className="flex-1 min-h-0 flex flex-col justify-center overflow-hidden"
                        style={{
                          paddingTop: cqw(preview.frame.sectionGap),
                          paddingBottom: cqw(preview.frame.sectionGap),
                        }}
                      >
                        {preview.layout.blocks.map((block, i) => (
                          <p
                            key={`preview-line-${i}`}
                            className="font-bold"
                            style={{
                              fontSize: cqw(preview.layout.size),
                              lineHeight: cqw(preview.layout.lineHeight),
                              marginTop: i > 0 ? cqw(preview.layout.gap) : 0,
                            }}
                          >
                            {block.map((line, j) => (
                              <span key={j} className="block whitespace-nowrap">
                                {line}
                              </span>
                            ))}
                          </p>
                        ))}
                      </div>

                      {/* Footer: hairline and the logo in the tone that reads on this surface */}
                      <div className="shrink-0">
                        <div
                          style={{
                            height: cqw(2),
                            background: activeTheme.divider,
                            marginBottom: cqw(preview.frame.dividerGap - 2),
                          }}
                        />
                        <div
                          data-testid="lyrics-share-logo"
                          data-tone={activeTheme.logoTone}
                          style={{
                            width: cqw(preview.frame.logoWidth),
                            height: cqw(preview.frame.logoHeight),
                          }}
                        >
                          <RmLogoWordmark
                            tone={activeTheme.logoTone}
                            label=""
                            className="block w-full h-full"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Export controls */}
                <div className="flex items-center gap-2 w-full max-w-[340px]">
                  <button
                    type="button"
                    onClick={() => void handleDownloadPng()}
                    disabled={busy !== null}
                    className="flex-1 h-11 px-4 rounded-full bg-[var(--m3-primary)] text-[var(--m3-on-primary)] text-xs font-semibold flex items-center justify-center gap-2 shadow-md hover:brightness-110 transition-all whitespace-nowrap disabled:opacity-60"
                  >
                    {busy === 'save' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>Download PNG</span>
                  </button>
                  {canShare && (
                    <button
                      type="button"
                      onClick={() => void handleSharePng()}
                      disabled={busy !== null}
                      aria-label="Share card image"
                      className="h-11 px-3.5 rounded-full metro-surface text-xs font-semibold text-slate-800 dark:text-white flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      {busy === 'share' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Share2 className="w-4 h-4" />
                      )}
                      <span>Share</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyQuote()}
                    title="Copy the chosen lines as text"
                    className="h-11 px-3.5 rounded-full metro-surface text-xs font-semibold text-slate-800 dark:text-white flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="w-4 h-4 text-[var(--m3-primary)]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                <p
                  role="status"
                  aria-live="polite"
                  data-testid="lyrics-share-notice"
                  className={cn(
                    'min-h-[1.25rem] max-w-[340px] text-center text-xs leading-5',
                    notice && !notice.ok
                      ? 'text-rose-400'
                      : 'text-slate-500 dark:text-slate-300'
                  )}
                >
                  {notice?.text}
                </p>
              </div>

              {/* Right: Aspect Ratio, Theme & Line Picker */}
              <div className="lg:col-span-6 space-y-5">
                {/* Aspect Ratio Switcher */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Card Ratio
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-black/[0.05] dark:bg-white/[0.06]">
                    {CARD_ASPECT_IDS.map((id) => {
                      const active = aspect === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setAspect(id)}
                          className={cn(
                            'h-9 rounded-xl text-xs font-semibold transition-all whitespace-nowrap',
                            active
                              ? 'bg-[var(--m3-primary)] text-[var(--m3-on-primary)] shadow-sm'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                          )}
                        >
                          {CARD_ASPECTS[id].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Card Theme Picker */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Card Surface
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {CARD_THEME_IDS.map((id) => {
                      const active = theme === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setTheme(id)}
                          className={cn(
                            'h-9 px-3.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0',
                            active
                              ? 'bg-[var(--m3-primary)] text-[var(--m3-on-primary)]'
                              : 'metro-surface text-slate-700 dark:text-slate-200'
                          )}
                        >
                          {CARD_THEMES[id].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Line Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Select Lyrics ({activeIndices.length}/4)
                    </p>
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                    {availableLines.slice(0, 40).map((line, idx) => {
                      const selected = activeIndices.includes(idx);
                      return (
                        <button
                          key={`pick-line-${idx}`}
                          type="button"
                          onClick={() => toggleLine(idx)}
                          className={cn(
                            'w-full text-left px-3.5 py-2.5 rounded-2xl text-sm transition-all flex items-center justify-between gap-2',
                            selected
                              ? 'bg-[var(--m3-primary-container)] text-[var(--m3-on-primary-container)] font-semibold'
                              : 'bg-black/[0.03] dark:bg-white/[0.04] text-slate-700 dark:text-slate-300 hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
                          )}
                        >
                          <span className="line-clamp-2">{line}</span>
                          {selected && <Check className="w-4 h-4 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
