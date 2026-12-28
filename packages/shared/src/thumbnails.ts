/*
 * The small copy kept next to every photo in the media bucket (owner,
 * 2026-12-29): 480 px on the longest edge, for lists, cards, tiles and the
 * photos under a review, where the 1600 px original was downloaded only to be
 * shown a few hundred pixels wide. The big cards and the photo viewer keep the
 * original.
 *
 * The small copy's name is the photo's own with ".thumb.jpg" in place of its
 * extension, so nothing in the database records it and nothing has to: it is
 * found, protected and deleted by the photo's path. Its address is exactly as
 * hard to guess as the photo's, which is the protection a private event's
 * photos have.
 *
 * Shared by the app, the website and the nightly job that makes and tidies
 * small copies (supabase/functions/purge-removed-content), so all three agree
 * on the name.
 */

export const THUMB_SUFFIX = ".thumb.jpg";
export const THUMB_MAX_EDGE = 480;

/** "locations/a/b.jpg" → "locations/a/b.thumb.jpg" */
export function thumbnailPath(path: string): string {
  return path.replace(/\.[a-z0-9]+$/i, "") + THUMB_SUFFIX;
}

export function isThumbnailPath(path: string): boolean {
  return path.endsWith(THUMB_SUFFIX);
}

/** Photos have small copies; avatars and the small copies themselves do not. */
export function hasThumbnail(path: string): boolean {
  return !path.startsWith("avatars/") && !isThumbnailPath(path);
}

/** A photo's path and its small copy's, for deleting both together. */
export function withThumbnails(paths: string[]): string[] {
  return paths.flatMap((p) => (hasThumbnail(p) ? [p, thumbnailPath(p)] : [p]));
}

const PUBLIC_MEDIA = "/object/public/media/";

/**
 * The small copy's public URL for a photo's public URL, or null when it has
 * none: not a media-bucket photo (a category drawing on locastar.se), an
 * avatar, or already a small copy.
 */
export function thumbnailUrl(url: string): string | null {
  const at = url.indexOf(PUBLIC_MEDIA);
  if (at === -1) return null;
  const path = url.slice(at + PUBLIC_MEDIA.length);
  if (!hasThumbnail(decodeURIComponent(path))) return null;
  return url.slice(0, at + PUBLIC_MEDIA.length) + thumbnailPath(path);
}
