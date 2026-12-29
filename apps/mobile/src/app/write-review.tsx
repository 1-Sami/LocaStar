import {
  addReviewPhoto,
  countUserReviews,
  deleteReviewPhoto,
  fetchReviewPhotos,
  submitReview,
  type ReviewPhoto,
} from '@locastar/shared';
import { Image } from '@/components/media-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { PhotoPicker } from '@/components/photo-picker';
import { Field, Input } from '@/components/redesign/form';
import { StarIcon, StarOutlineIcon } from '@/components/redesign/icons';
import { SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { categoryLabel } from '@/lib/categories';
import { reviewPhotoPath } from '@/lib/media-path';
import { uploadImageToMedia } from '@/lib/media-upload';
import { writeFailureMessage } from '@/lib/restriction';
import { maybeAskForStoreRating } from '@/lib/store-review';
import { supabase } from '@/lib/supabase';

/*
 * Writing or editing a review (mockup: PlaceReview, EventReview): the place at
 * the top, five big stars with a word for each, then title, your visit and
 * photos, all optional but the stars.
 */
export default function WriteReviewScreen() {
  const { t } = useTranslation();
  const { locationId, locationName, locationKind, reviewId, rating, title, body, image, category } = useLocalSearchParams<{
    locationId: string;
    locationName?: string;
    locationKind?: string;
    image?: string;
    category?: string;
    reviewId?: string;
    rating?: string;
    title?: string;
    body?: string;
  }>();
  const router = useRouter();
  const { session } = useAuth();
  const palette = usePalette();

  const [ratingValue, setRatingValue] = useState(rating ? Number(rating) : 0);
  const [titleValue, setTitleValue] = useState(title ?? '');
  const [bodyValue, setBodyValue] = useState(body ?? '');
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const [existingPhotos, setExistingPhotos] = useState<ReviewPhoto[]>([]);
  const [removedPhotos, setRemovedPhotos] = useState<ReviewPhoto[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // When editing, show the photos already attached to the review so they can be
  // kept or removed rather than being invisible and silently retained.
  useEffect(() => {
    if (!reviewId) return;
    let cancelled = false;
    fetchReviewPhotos(supabase, reviewId)
      .then((photos) => {
        if (!cancelled) setExistingPhotos(photos);
      })
      .catch((err) => {
        // Only affects showing photos already on the review; deletions come
        // from an explicit pick, so a failure here cannot remove any.
        console.error('Failed to load existing review photos', err);
      });
    return () => {
      cancelled = true;
    };
  }, [reviewId]);

  // PhotoPicker works on a flat list of URIs, so combine saved photos (remote
  // URLs) with newly picked ones (local URIs) and split them back apart on edit.
  const displayUris = [...existingPhotos.map((photo) => photo.url), ...photoUris];

  const handlePhotosChange = (next: string[]) => {
    const kept = existingPhotos.filter((photo) => next.includes(photo.url));
    const dropped = existingPhotos.filter((photo) => !next.includes(photo.url));
    setExistingPhotos(kept);
    if (dropped.length > 0) setRemovedPhotos((current) => [...current, ...dropped]);
    setPhotoUris(next.filter((uri) => !kept.some((photo) => photo.url === uri)));
  };

  const handleSubmit = async () => {
    if (!session || ratingValue === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const savedReviewId = await submitReview(supabase, {
        locationId,
        userId: session.user.id,
        rating: ratingValue,
        title: titleValue.trim() || null,
        body: bodyValue.trim() || null,
      });

      for (const photo of removedPhotos) {
        await deleteReviewPhoto(supabase, photo);
      }

      for (const uri of photoUris) {
        const path = reviewPhotoPath(savedReviewId);
        await uploadImageToMedia(path, uri);
        await addReviewPhoto(supabase, savedReviewId, path);
      }

      router.back();

      // A second review is the "this app is working for me" moment we agreed
      // to ask for a store rating at (see store-review.ts). New reviews only:
      // editing one is not a fresh good moment. Fire and forget.
      if (!reviewId) {
        const userId = session.user.id;
        const createdAt = session.user.created_at;
        countUserReviews(supabase, userId)
          .then((count) => (count >= 2 ? maybeAskForStoreRating(createdAt) : undefined))
          .catch(() => {});
      }
    } catch (err) {
      console.error('Failed to submit review', err);
      setError(
        await writeFailureMessage(
          session.user.id,
          t('review.submitError'),
          t
        )
      );
      setSubmitting(false);
    }
  };

  const words = ['redesign.pressAStar', 'redesign.ratingBad', 'redesign.ratingNotSoGood', 'redesign.ratingOkay', 'redesign.ratingGood', 'redesign.ratingReallyGood'];

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(reviewId ? t('redesign.editYourReview') : t('redesign.writeReview')) }} />
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {locationName ? (
            <View style={styles.place}>
              {image ? <Image source={{ uri: image }} style={styles.placeImage} contentFit="cover" /> : null}
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={[styles.placeName, { color: palette.text }]} numberOfLines={2}>
                  {locationName}
                </Text>
                {category ? (
                  <Text style={[styles.small, { color: palette.textMuted }]}>{categoryLabel(t, category, t('form.otherCategory'))}</Text>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* An activity takes its reviews with it when it ends. That is the
              point of them — they help somebody decide whether to go this
              week — but it should be said before the writing, not found out
              afterwards. */}
          {locationKind === 'activity' && (
            <Text style={[styles.small, { color: palette.textMuted }]}>{t('review.activityReviewIsTemporary')}</Text>
          )}

          <View accessibilityRole="radiogroup" accessibilityLabel={t('redesign.yourRating')} style={styles.stars}>
            <View style={styles.starRow}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Pressable
                  key={n}
                  onPress={() => setRatingValue(n)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: ratingValue === n }}
                  accessibilityLabel={t('redesign.nOf5', { count: n })}
                  style={styles.starHit}>
                  {n <= ratingValue ? <StarIcon color={palette.accent} size={40} /> : <StarOutlineIcon color={palette.accent} size={40} />}
                </Pressable>
              ))}
            </View>
            <Text style={[styles.word, { color: ratingValue ? palette.text : palette.textMuted }]}>{t(words[ratingValue])}</Text>
          </View>

          <Field label={t('redesign.reviewTitle')} optional>
            <Input value={titleValue} onChangeText={setTitleValue} placeholder={t('redesign.inAFewWords')} accessibilityLabel={t('redesign.reviewTitle')} />
          </Field>
          <Field label={t('redesign.yourVisit')} optional>
            <Input
              value={bodyValue}
              onChangeText={setBodyValue}
              multiline
              placeholder={t('redesign.whatWasGood')}
              accessibilityLabel={t('redesign.yourVisit')}
              style={{ height: 118 }}
            />
          </Field>
          <Field label={t('redesign.photos')} optional help={t('common.photoRights')}>
            <PhotoPicker uris={displayUris} onChange={handlePhotosChange} />
          </Field>

          {error && <Text style={[styles.body, { color: palette.dangerText }]}>{error}</Text>}

          <SheetButton
            label={submitting ? t('review.submitting') : t('redesign.submitReview')}
            enabled={ratingValue > 0 && !submitting}
            onPress={handleSubmit}
          />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, gap: 20 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  placeImage: { width: 56, height: 56, borderRadius: 13 },
  placeName: { fontSize: 17, lineHeight: 23, fontFamily: Fonts.bold },
  stars: { alignItems: 'center', gap: 8, paddingTop: 4, paddingBottom: 2 },
  starRow: { flexDirection: 'row', gap: 4 },
  starHit: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
  word: { minHeight: 22, fontSize: 15, lineHeight: 22, fontFamily: Fonts.semibold },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
});
