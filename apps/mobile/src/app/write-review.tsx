import {
  addReviewPhoto,
  countUserReviews,
  deleteReviewPhoto,
  fetchReviewPhotos,
  submitReview,
  type ReviewPhoto,
} from '@locastar/shared';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FieldHelp } from '@/components/field-help';
import { PhotoPicker } from '@/components/photo-picker';
import { STAR_COLOR } from '@/components/star-rating';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/hooks/use-theme';
import { reviewPhotoPath } from '@/lib/media-path';
import { uploadImageToMedia } from '@/lib/media-upload';
import { writeFailureMessage } from '@/lib/restriction';
import { maybeAskForStoreRating } from '@/lib/store-review';
import { supabase } from '@/lib/supabase';

function StarPicker({ value, onChange }: { value: number; onChange: (rating: number) => void }) {
  return (
    <View style={styles.starPickerRow}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable key={n} onPress={() => onChange(n)} hitSlop={6}>
          <Ionicons name={n <= value ? 'star' : 'star-outline'} size={36} color={STAR_COLOR} />
        </Pressable>
      ))}
    </View>
  );
}

export default function WriteReviewScreen() {
  const { t } = useTranslation();
  const { locationId, locationName, locationKind, reviewId, rating, title, body } = useLocalSearchParams<{
    locationId: string;
    locationName?: string;
    locationKind?: string;
    reviewId?: string;
    rating?: string;
    title?: string;
    body?: string;
  }>();
  const router = useRouter();
  const { session } = useAuth();
  const theme = useTheme();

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

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['bottom']}>
        <ScrollView contentContainerStyle={styles.content}>
          {locationName && (
            <ThemedText type="small" themeColor="textSecondary">
              {t('review.reviewing', { name: locationName })}
            </ThemedText>
          )}

          {/* An activity takes its reviews with it when it ends. That is the
              point of them — they help somebody decide whether to go this
              week — but it should be said before the writing, not found out
              afterwards. */}
          {locationKind === 'activity' && (
            <ThemedText type="small" themeColor="textSecondary">
              {t('review.activityReviewIsTemporary')}
            </ThemedText>
          )}

          <StarPicker value={ratingValue} onChange={setRatingValue} />

          <TextInput
            value={titleValue}
            onChangeText={setTitleValue}
            placeholder={t('review.titlePlaceholder')}
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.text, borderColor: theme.fieldBorder }]}
          />
          <TextInput
            value={bodyValue}
            onChangeText={setBodyValue}
            placeholder={t('review.bodyPlaceholder')}
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, styles.bodyInput, { color: theme.text, borderColor: theme.fieldBorder }]}
            multiline
          />

          <FieldHelp text={t('common.photoRights')} label={t('review.addPhotos')} type="smallBold" style={styles.photoLabel} />
          <PhotoPicker uris={displayUris} onChange={handlePhotosChange} />

          {error && (
            <ThemedText type="small" style={styles.errorText}>
              {error}
            </ThemedText>
          )}

          <Pressable
            style={[styles.submitButton, (ratingValue === 0 || submitting) && styles.submitButtonDisabled]}
            disabled={ratingValue === 0 || submitting}
            onPress={handleSubmit}>
            <ThemedText type="smallBold" style={styles.submitButtonText}>
              {submitting ? t('review.submitting') : t('review.submit')}
            </ThemedText>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  content: {
    padding: Spacing.four,
    gap: Spacing.three,
  },
  photoLabel: {
    marginTop: -Spacing.one,
  },
  starPickerRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginVertical: Spacing.two,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  bodyInput: {
    height: 120,
    textAlignVertical: 'top',
  },
  errorText: {
    color: '#E05252',
  },
  submitButton: {
    height: 48,
    borderRadius: Spacing.five,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#14747A',
    marginTop: Spacing.two,
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitButtonText: {
    color: '#ffffff',
  },
});
