import { isPrivateMediaUrl, signPrivateMediaUrls, SIGNED_URL_SECONDS } from '@locastar/shared';
import { Image as ExpoImage, type ImageProps } from 'expo-image';
import { forwardRef, useEffect, useState, type ComponentRef } from 'react';

import { supabase } from '@/lib/supabase';

/*
 * expo-image's Image, able to show a private photo (owner, 2026-12-29; see
 * packages/shared/src/media.ts).
 *
 * A private photo arrives as a placeholder, "locastar-private://<name>",
 * which nothing can download. Here it is swapped for a link the server signs
 * for the signed-in person, or for nothing at all when they may not see it —
 * a blank box, never a public link. Every other address passes straight
 * through, so this is a drop-in for every Image in the app.
 *
 * Signing is batched: a screen of private photos costs one request, not one
 * per photo. A link is kept until five minutes before it runs out, and the
 * downloaded picture is cached under the photo's own name rather than the
 * link, so a new link next hour does not download the same photo again.
 */

const REFRESH_EARLY_MS = 5 * 60 * 1000;
const cache = new Map<string, { url: string; until: number }>();
const waiting = new Map<string, ((url: string | null) => void)[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

function fresh(uri: string): string | null {
  const hit = cache.get(uri);
  return hit && hit.until > Date.now() ? hit.url : null;
}

function flush() {
  timer = null;
  const batch = new Map(waiting);
  waiting.clear();
  const until = Date.now() + SIGNED_URL_SECONDS * 1000 - REFRESH_EARLY_MS;
  signPrivateMediaUrls(supabase, [...batch.keys()])
    .then((signed) => {
      for (const [uri, callbacks] of batch) {
        const url = signed.get(uri) ?? null;
        if (url) cache.set(uri, { url, until });
        for (const done of callbacks) done(url);
      }
    })
    .catch(() => {
      for (const callbacks of batch.values()) for (const done of callbacks) done(null);
    });
}

function sign(uri: string): Promise<string | null> {
  return new Promise((resolve) => {
    const list = waiting.get(uri);
    if (list) list.push(resolve);
    else waiting.set(uri, [resolve]);
    timer ??= setTimeout(flush, 30);
  });
}

/** The address to load: as given, a signed link, or null while there is none. */
export function useMediaUri(uri: string | null | undefined): string | null | undefined {
  const priv = isPrivateMediaUrl(uri);
  const cached = priv ? fresh(uri) : null;
  const [signed, setSigned] = useState<{ for: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!priv || cached) return;
    let live = true;
    sign(uri).then((url) => {
      if (live) setSigned({ for: uri, url });
    });
    return () => {
      live = false;
    };
  }, [priv, cached, uri]);

  if (!priv) return uri;
  if (cached) return cached;
  return signed?.for === uri ? signed.url : null;
}

type Source = ImageProps['source'];

function placeholderOf(source: Source): string | null {
  if (typeof source === 'string') return isPrivateMediaUrl(source) ? source : null;
  if (source && typeof source === 'object' && !Array.isArray(source) && 'uri' in source) {
    const uri = (source as { uri?: unknown }).uri;
    return typeof uri === 'string' && isPrivateMediaUrl(uri) ? uri : null;
  }
  return null;
}

export const Image = forwardRef<ComponentRef<typeof ExpoImage>, ImageProps>(function MediaImage(props, ref) {
  const placeholder = placeholderOf(props.source);
  const signed = useMediaUri(placeholder);

  if (!placeholder) return <ExpoImage ref={ref} {...props} />;
  const base = typeof props.source === 'object' && props.source !== null ? (props.source as object) : {};
  return (
    <ExpoImage
      ref={ref}
      {...props}
      source={signed ? { ...base, uri: signed, cacheKey: placeholder } : undefined}
    />
  );
});
