import type { SupabaseClient } from "@supabase/supabase-js";

import { withThumbnails } from "./thumbnails";

/*
 * Where a photo's file lives, and how to show it (owner, 2026-12-29; see
 * migration 0216).
 *
 * Photos on private events, hidden photos and photos in the trash sit in a
 * private bucket. Their row says so with "private:" in front of storage_path;
 * the file keeps its own name. A private file has no address of its own: it
 * opens only through a link the server signs for someone allowed to see it,
 * and the link stops working after an hour.
 *
 * mediaUrl() is the one way to turn a storage_path into something to show.
 * For a public photo that is its public address, as always. For a private one
 * it is a placeholder, "locastar-private://<name>", which no browser or image
 * loader can fetch on its own: the app swaps it for a signed link just before
 * drawing (components/media-image.tsx), the website just before sending the
 * page (middleware.ts). Done that way so every query and card that already
 * passes a photo address along keeps working unchanged, and a private photo
 * that reaches a place nobody taught to sign shows as a blank box, never as
 * a public link.
 */

export const MEDIA_BUCKET = "media";
export const PRIVATE_MEDIA_BUCKET = "media-private";
export const PRIVATE_PATH_PREFIX = "private:";
export const PRIVATE_URL_PREFIX = "locastar-private://";
/** How long a signed link works. Matches the plan the owner approved. */
export const SIGNED_URL_SECONDS = 3600;

export function isPrivateMediaPath(path: string): boolean {
  return path.startsWith(PRIVATE_PATH_PREFIX);
}

/** The file's name inside its bucket: storage_path without the mark. */
export function mediaObjectName(path: string): string {
  return isPrivateMediaPath(path) ? path.slice(PRIVATE_PATH_PREFIX.length) : path;
}

export function mediaBucket(path: string): string {
  return isPrivateMediaPath(path) ? PRIVATE_MEDIA_BUCKET : MEDIA_BUCKET;
}

/** What to show for a storage_path: a public address, or a placeholder to sign. */
export function mediaUrl(client: SupabaseClient, path: string): string {
  if (isPrivateMediaPath(path)) return PRIVATE_URL_PREFIX + mediaObjectName(path);
  return client.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}

export function isPrivateMediaUrl(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith(PRIVATE_URL_PREFIX);
}

/**
 * Signed links for placeholders, as the signed-in client sees them. A photo
 * the caller may not see is simply missing from the answer — the storage
 * policy decides, not this code — so the caller shows nothing for it.
 */
export async function signPrivateMediaUrls(client: SupabaseClient, urls: string[]): Promise<Map<string, string>> {
  const names = [...new Set(urls.filter(isPrivateMediaUrl).map((u) => u.slice(PRIVATE_URL_PREFIX.length)))];
  const signed = new Map<string, string>();
  if (names.length === 0) return signed;
  const { data, error } = await client.storage.from(PRIVATE_MEDIA_BUCKET).createSignedUrls(names, SIGNED_URL_SECONDS);
  if (error || !data) return signed;
  for (const row of data) {
    if (row.path && row.signedUrl && !row.error) signed.set(PRIVATE_URL_PREFIX + row.path, row.signedUrl);
  }
  return signed;
}

/**
 * Deletes photo files with their small copies, each from the bucket its
 * storage_path names. Storage lets people delete only files they uploaded;
 * anything left behind is collected by the nightly job (leftover_media, 0214).
 */
export async function removeMediaFiles(client: SupabaseClient, paths: string[]): Promise<void> {
  const all = withThumbnails(paths);
  const pub = all.filter((p) => !isPrivateMediaPath(p));
  const priv = all.filter(isPrivateMediaPath).map(mediaObjectName);
  if (pub.length > 0) await client.storage.from(MEDIA_BUCKET).remove(pub);
  if (priv.length > 0) await client.storage.from(PRIVATE_MEDIA_BUCKET).remove(priv);
}

/**
 * Whether new private-event photos go straight to the private bucket. Off
 * until the owner switches the move on, so until then nothing changes for
 * anyone. Any failure reads as off: the photo then lands in public, and the
 * mover takes it across within five minutes once the switch is on.
 */
export async function privateMediaLive(client: SupabaseClient): Promise<boolean> {
  const { data, error } = await client.rpc("private_media_live");
  return !error && data === true;
}
