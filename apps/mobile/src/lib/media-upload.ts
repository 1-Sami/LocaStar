import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import {
  MEDIA_BUCKET,
  PRIVATE_MEDIA_BUCKET,
  PRIVATE_PATH_PREFIX,
  THUMB_MAX_EDGE,
  hasThumbnail,
  mediaUrl,
  thumbnailPath,
} from '@locastar/shared';

import { supabase } from '@/lib/supabase';

/**
 * Recovers the storage path from a public URL so the file itself can be
 * deleted. Removing only the database reference would leave the image sitting
 * at a public URL, which isn't what removing a picture should mean.
 */
export function storagePathFromPublicUrl(url: string): string | null {
  const marker = '/object/public/media/';
  const index = url.indexOf(marker);
  if (index === -1) return null;
  return decodeURIComponent(url.slice(index + marker.length));
}

/**
 * Deletes the signed-in user's avatar file.
 *
 * Has to happen from the client: Supabase refuses direct deletes against
 * storage.objects ("Direct deletion from storage tables is not allowed"), so
 * delete_own_account() cannot do it in SQL — see migration 0073.
 *
 * Never throws. Account deletion is a right, and failing to tidy one image is
 * not a reason to block someone from leaving.
 */
export async function removeAvatarFile(avatarUrl: string | null): Promise<void> {
  if (!avatarUrl) return;
  const path = storagePathFromPublicUrl(avatarUrl);
  if (!path) return;
  try {
    const { error } = await supabase.storage.from('media').remove([path]);
    if (error) console.error('Could not delete the avatar file', error);
  } catch (err) {
    console.error('Could not delete the avatar file', err);
  }
}

/*
 * iOS hands back photos in their original format by default, and that is
 * HEIC for anything shot on the device's own camera since iOS 11 — the
 * picker's `quality` option only controls re-encoding when it re-encodes at
 * all, so a HEIC asset can pass straight through untouched even at 0.7.
 * uploadImageToMedia() below always tags the upload `image/jpeg` regardless
 * of what it actually received, which turned a handful of iPhone review
 * photos into files that report themselves as JPEG but are undecodable HEIC
 * everywhere except iOS's own native image stack — invisible on the website,
 * on Android, in any browser. This forces iOS to hand back a real JPEG
 * instead of its most-compatible-storage choice. No effect on Android, which
 * already returns JPEG.
 */
const FORCE_COMPATIBLE_FORMAT = {
  preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

export async function pickImage(): Promise<string | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return null;

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.7,
    allowsEditing: true,
    aspect: [1, 1],
    ...FORCE_COMPATIBLE_FORMAT,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return result.assets[0].uri;
}

/** `square` crops to 1:1 in the system editor, as a profile picture needs. */
export async function takePhoto(options: { square?: boolean } = {}): Promise<string | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return null;

  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: 0.7,
    ...(options.square ? { allowsEditing: true, aspect: [1, 1] as [number, number] } : {}),
    ...FORCE_COMPATIBLE_FORMAT,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return result.assets[0].uri;
}

export async function pickImages(): Promise<string[]> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return [];

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.7,
    allowsMultipleSelection: true,
    selectionLimit: 0,
    ...FORCE_COMPATIBLE_FORMAT,
  });
  if (result.canceled || result.assets.length === 0) return [];
  return result.assets.map((asset) => asset.uri);
}

/**
 * Reads the bytes of a locally-picked image.
 *
 * On native, `fetch()` cannot read `file://` / `content://` URIs — it resolves
 * them to a "File not found" response whose *body* would then be uploaded as
 * the image (a 14-byte text file that renders as a black square). Read the
 * bytes off disk directly instead. Web still needs fetch, since the picker
 * hands back `blob:` URIs there.
 */
async function readLocalImageBytes(uri: string): Promise<Uint8Array> {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    if (!response.ok) throw new Error(`Could not read the selected image (${response.status}).`);
    return new Uint8Array(await response.arrayBuffer());
  }
  return new File(uri).bytes();
}

// No real photo is this small. The old fetch-based read produced a 14-byte
// "File not found" body, so anything tiny means the read failed rather than
// that the user picked a very small image.
const MIN_PLAUSIBLE_IMAGE_BYTES = 256;

/*
 * Photos are made smaller on the phone before they leave it.
 *
 * The picker's `quality` only re-encodes; it never resizes, so a photo arrived
 * at full camera resolution, 3000–4600 px and 1–3 MB, and every visitor then
 * downloaded all of it, even as a thumbnail. On 2026-12-05 those were nearly
 * all of the project's Supabase egress, and the 47 already stored were shrunk
 * by hand (originals in the owner's LocaStar-backups). 1600 px is still sharper
 * than any phone screen; the website's own uploads use the same size.
 *
 * Avatars are only ever shown small, so they get far less.
 *
 * Native code: expo-image-manipulator arrived with runtimeVersion 1.0.52, so
 * this file must never be published over the air to a 1.0.51 binary.
 */
const MAX_PHOTO_EDGE = 1600;
const MAX_AVATAR_EDGE = 512;
const SHRUNK_JPEG_QUALITY = 0.8;

/**
 * A smaller copy of the image, or the original if it is already small enough.
 *
 * Never throws: a photo that could not be shrunk is still uploaded as it is,
 * because losing someone's photo is worse than storing a large one.
 */
async function shrinkForUpload(uri: string, maxEdge: number): Promise<string> {
  if (Platform.OS === 'web') return uri;
  try {
    const original = await ImageManipulator.manipulate(uri).renderAsync();
    const { width, height } = original;
    if (Math.max(width, height) <= maxEdge) {
      original.release();
      return uri;
    }
    const resized = await ImageManipulator.manipulate(original)
      .resize(width >= height ? { width: maxEdge } : { height: maxEdge })
      .renderAsync();
    const saved = await resized.saveAsync({ compress: SHRUNK_JPEG_QUALITY, format: SaveFormat.JPEG });
    original.release();
    resized.release();
    return saved.uri;
  } catch (err) {
    console.error('Could not shrink the photo; uploading it as it is', err);
    return uri;
  }
}

/**
 * Uploads a photo and returns its address. With `private`, it goes to the
 * private bucket instead (packages/shared/src/media.ts): a private event's
 * photo, once the private_media switch is on. No small copy there — private
 * photos are always shown full size, and there are few of them.
 */
export async function uploadImageToMedia(path: string, uri: string, opts: { private?: boolean } = {}): Promise<string> {
  const bucket = opts.private ? PRIVATE_MEDIA_BUCKET : MEDIA_BUCKET;
  const upload = await shrinkForUpload(uri, path.startsWith('avatars/') ? MAX_AVATAR_EDGE : MAX_PHOTO_EDGE);
  const bytes = await readLocalImageBytes(upload);
  // Guard so a failed read can never silently become a corrupt upload again.
  if (bytes.byteLength < MIN_PLAUSIBLE_IMAGE_BYTES) {
    throw new Error(`The selected image could not be read (got ${bytes.byteLength} bytes).`);
  }

  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, bytes, { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;

  // The small copy for lists and cards (packages/shared/src/thumbnails.ts).
  // Best effort: until it exists the app shows the photo itself, and the
  // nightly job makes any copy this misses, so a failure here costs nothing.
  if (!opts.private && hasThumbnail(path) && Platform.OS !== 'web') {
    try {
      const small = await shrinkForUpload(upload, THUMB_MAX_EDGE);
      const smallBytes = await readLocalImageBytes(small);
      if (smallBytes.byteLength >= MIN_PLAUSIBLE_IMAGE_BYTES) {
        await supabase.storage
          .from('media')
          .upload(thumbnailPath(path), smallBytes, { contentType: 'image/jpeg', upsert: true });
      }
    } catch (err) {
      console.error('Could not save the small copy of the photo', err);
    }
  }

  return mediaUrl(supabase, opts.private ? PRIVATE_PATH_PREFIX + path : path);
}
