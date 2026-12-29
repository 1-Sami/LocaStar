import { thumbnailUrl } from '@locastar/shared';
import { type ImageProps } from 'expo-image';
import { useState } from 'react';

import { Image } from '@/components/media-image';

/**
 * A photo shown small: in a list, a card, a tile, under a review.
 *
 * Loads the 480 px copy kept next to the photo (packages/shared/src/thumbnails.ts)
 * instead of the 1600 px original, about a tenth of the data. A photo without
 * a small copy yet — uploaded from the website, or before the copies existed —
 * falls back to the original the moment the copy fails to load, so nothing is
 * ever shown blank because of this. Category drawings and avatars have no
 * small copy and are loaded as they are.
 *
 * Not for the big cards on Home or the photo viewer: 480 px is blurry that
 * large on a sharp screen.
 */
export function SmallPhoto({ uri, ...props }: Omit<ImageProps, 'source'> & { uri: string | null | undefined }) {
  const small = uri ? thumbnailUrl(uri) : null;
  // Remembers which address failed, so a new photo in the same slot (a list
  // that re-renders with other places) starts from its own small copy again.
  const [failed, setFailed] = useState<string | null>(null);
  const useSmall = small !== null && failed !== small;

  return (
    <Image
      {...props}
      source={uri ? { uri: useSmall ? small : uri } : undefined}
      onError={(event) => {
        if (useSmall) setFailed(small);
        props.onError?.(event);
      }}
    />
  );
}
