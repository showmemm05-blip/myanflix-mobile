/**
 * A watch link whose pieces are locked travels with its key as one string, so
 * quality choice and link recovery handle the pair without knowing about it.
 * They are split apart only where the player's source is built, and what
 * follows "#" is never part of a request anyway.
 */
const MARK = "#key=";

export const withKey = (url: string, key?: string) => (key ? `${url}${MARK}${key}` : url);

export function videoSource(link: string) {
  const [uri, key] = link.split(MARK);
  // ExoPlayer asks the cache server for the key and is only answered when the
  // request already carries it (see the server's watch-lock.js).
  return { uri, contentType: "hls" as const, ...(key ? { headers: { "X-Playback-Key": key } } : null) };
}
