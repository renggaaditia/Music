
export interface BackgroundRecoveryInput {
  backgroundPlayEnabled: boolean;
  intendedPlaying: boolean;
  userPaused: boolean;
  visibilityHidden: boolean;
  popupActive?: boolean;
  ytState: 'playing' | 'paused' | 'buffering' | 'ended' | 'unstarted';
}

export const BACKGROUND_RECOVERY_DELAYS_MS = [0, 180, 480, 950, 1600] as const;

/**
 * Determines whether the player should automatically resume YouTube playback
 * when a mobile/desktop browser involuntarily pauses an embedded player upon
 * tab switch, backgrounding, or entering Picture-in-Picture popup mode.
 */
export function shouldAutoRecoverBackgroundPlayback(
  input: BackgroundRecoveryInput
): boolean {
  if (!input.backgroundPlayEnabled) return false;
  if (!input.intendedPlaying) return false;
  if (input.userPaused) return false;
  if (!input.visibilityHidden && !input.popupActive) return false;
  return input.ytState === 'paused' || input.ytState === 'unstarted';
}

/**
 * Wall-clock drift-corrected elapsed time computation.
 * Prevents background tab timer throttling (browsers throttle setInterval to >=1000ms)
 * from stalling lyrics sync, progress bars, or auto-advance.
 */
export function computeElapsedWithDrift(
  prevTime: number,
  lastTickMs: number,
  nowMs: number,
  playbackRate: number,
  maxDuration: number
): { nextTime: number; reachedEnd: boolean } {
  const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const safeMax = Number.isFinite(maxDuration) && maxDuration > 0 ? maxDuration : 210;
  const deltaSec = Math.max(0, Math.min(30, (nowMs - lastTickMs) / 1000));
  const rawNext = Math.max(0, prevTime) + deltaSec * safeRate;

  if (rawNext >= safeMax) {
    return { nextTime: 0, reachedEnd: true };
  }
  return { nextTime: rawNext, reachedEnd: false };
}

/**
 * Safely clamps values for navigator.mediaSession.setPositionState()
 * so browsers never throw RangeError when position > duration or duration <= 0.
 */
export function buildMediaSessionPosition(
  currentTime: number,
  duration: number,
  playbackRate: number
): { duration: number; playbackRate: number; position: number } | null {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const clampedPos = Math.max(
    0,
    Math.min(duration, Number.isFinite(currentTime) ? currentTime : 0)
  );
  return {
    duration,
    playbackRate: safeRate,
    position: clampedPos,
  };
}

/**
 * Generates a tiny valid silent PCM WAV data URI (1 second, 8kHz mono 8-bit silence).
 * Used as an ultra-lightweight background audio session anchor so mobile & desktop
 * browsers preserve the Media Session lockscreen & OS audio focus across tab switches.
 */
export function createSilentWavDataUri(): string {
  const sampleRate = 8000;
  const numSamples = 4000; // 0.5s silent loop -> ~4KB total
  const dataSize = numSamples;
  const buffer = new Uint8Array(44 + dataSize);
  const view = new DataView(buffer.buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      buffer[offset + i] = str.charCodeAt(i);
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // byte rate
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // 8-bit unsigned PCM
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // 8-bit unsigned PCM silence is 128 (0x80)
  buffer.fill(128, 44);

  let binary = '';
  for (let i = 0; i < buffer.length; i++) {
    binary += String.fromCharCode(buffer[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(buffer).toString('base64');
  return `data:audio/wav;base64,${base64}`;
}
