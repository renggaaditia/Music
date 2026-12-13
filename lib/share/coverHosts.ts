/**
 * Hosts the cover route may fetch from. Only these, so the route cannot be used
 * to reach any other address.
 */
export const COVER_HOSTS: readonly string[] = [
  'lh3.googleusercontent.com',
  'i.ytimg.com',
  'yt3.ggpht.com',
  'yt3.googleusercontent.com',
  'music.youtube.com',
];

/** The cover URL as a URL object when it is https and on an allowed host, otherwise null. */
export function allowedCoverUrl(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password || url.port) return null;
  return COVER_HOSTS.includes(url.hostname) ? url : null;
}
