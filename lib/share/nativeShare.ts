/**
 * Saving, sharing and copying from the share dialog, in the three places the app runs:
 *
 * - Android app (Capacitor shell): the native "RMusicShare" plugin saves the PNG into
 *   Pictures/RMusic and opens the Android share sheet. Android's WebView ignores
 *   `<a download>`, so a plain browser download would do nothing there.
 * - Browser with file sharing (Chrome on a phone): the Web Share API.
 * - Other browsers: a normal download.
 */

export interface RMusicSharePlugin {
  /** Saves a PNG into Pictures/RMusic. Needs Android 10 or newer. */
  saveImage(options: { base64: string; fileName: string }): Promise<{ uri: string; location: string }>;
  /** Opens the Android share sheet with the PNG attached. */
  shareImage(options: { base64: string; fileName: string; title?: string; text?: string }): Promise<void>;
}

type CapacitorLike = {
  isNativePlatform?: () => boolean;
  Plugins?: Record<string, unknown>;
};

function capacitor(): CapacitorLike | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Capacitor?: CapacitorLike }).Capacitor;
}

/** True inside the Android app, whether or not it has the share plugin yet. */
export function isNativeShell(): boolean {
  return !!capacitor()?.isNativePlatform?.();
}

/** The native share plugin, or null in a browser or in an older build of the app. */
export function getNativeShare(): RMusicSharePlugin | null {
  const cap = capacitor();
  if (!cap?.isNativePlatform?.()) return null;
  const plugin = cap.Plugins?.RMusicShare as RMusicSharePlugin | undefined;
  return plugin ?? null;
}

/** Error code from a native plugin call, such as "UNSUPPORTED". Empty when there is none. */
export function nativeErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

/** True when this browser can hand a PNG file to the system share sheet. */
export function canShareFiles(file: File): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  return typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] });
}

/** Copies text. Falls back to the old copy command when the clipboard API is refused. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused (page not focused, or no permission). Try the fallback below.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '0';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
