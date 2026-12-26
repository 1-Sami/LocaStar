import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_MAX_LENGTH,
  FeedbackDailyLimitReached,
  submitFeedback,
  type FeedbackCategory,
  type FeedbackInput,
} from '@locastar/shared';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { Field, Input } from '@/components/redesign/form';
import { CheckIcon, LockIcon } from '@/components/redesign/icons';
import { RadioRow, SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { APP_RELEASE } from '@/constants/release';
import { SUPPORT_EMAIL } from '@/constants/support';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { writeFailureMessage } from '@/lib/restriction';
import { supabase } from '@/lib/supabase';

/**
 * Ideas, feature requests, and requests to take something away (mockup:
 * Feedback, FeedbackSent).
 *
 * Deliberately not a support form. Support is a conversation with one person
 * and needs a reply address; this is a pile read through when deciding what to
 * build next, and it carries nothing that identifies the sender — see the
 * header of migration 0120. Because there is no sender there is no reply, and
 * the screen says so twice: once in the note at the top, which points anyone
 * with an actual problem at the support address, and once above the button.
 *
 * Signing in is required purely to keep out drive-by spam. That check happens
 * inside submit_feedback() and nothing about the account is stored.
 */

/** Words, not characters. "no" and "more stuff" are not something to act on. */
const MIN_WORDS = 3;

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** The three the table accepts; anything else violates its check constraint. */
function platformForFeedback(): FeedbackInput['platform'] {
  return Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';
}

export default function SendFeedbackScreen() {
  const { t } = useTranslation();
  const palette = usePalette();
  const router = useRouter();
  const { session } = useAuth();

  const [category, setCategory] = useState<FeedbackCategory | null>(null);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const words = countWords(message);
  const isValid = Boolean(category) && words >= MIN_WORDS;

  const handleSubmit = async () => {
    if (!isValid || !category) return;
    setSubmitting(true);
    setError(null);
    try {
      await submitFeedback(supabase, {
        category,
        message: message.trim(),
        appRelease: APP_RELEASE,
        platform: platformForFeedback(),
      });
      setSubmitted(true);
    } catch (err) {
      // The day's allowance is the one failure the sender can act on, so it
      // gets its own words rather than a flat "that didn't send".
      if (err instanceof FeedbackDailyLimitReached) {
        setError(t('feedback.tooMany'));
      } else {
        console.error('Failed to send feedback', err);
        setError(await writeFailureMessage(session?.user.id, t('feedback.failed'), t));
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <View style={[styles.screen, { backgroundColor: palette.background }]}>
        <Stack.Screen options={{ headerTitle: fitTitle(t('menu.sendFeedback')) }} />
        <SafeAreaView style={styles.screen} edges={['bottom']}>
          <View style={styles.done}>
            <View style={[styles.doneMark, { backgroundColor: palette.teal }]}>
              <CheckIcon color="#FFFFFF" size={30} />
            </View>
            <Text accessibilityRole="header" style={[styles.doneTitle, { color: palette.text }]}>
              {t('feedback.thanks')}
            </Text>
            <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{t('feedback.thanksBody')}</Text>
            <View style={styles.doneButton}>
              <SheetButton tone="quiet" label={t('form.done')} onPress={() => router.back()} />
            </View>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('menu.sendFeedback')) }} />
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {/* The thing that stops this becoming a second support queue nobody
              can answer. It has to come before the box rather than after it —
              afterwards is a wasted message and a wasted evening waiting for
              a reply that cannot arrive. */}
          <Text style={[styles.body, { color: palette.textMuted }]}>
            {t('feedback.scopeNotePrefix')}
            <Text
              accessibilityRole="link"
              onPress={() => {
                // Swallowed like every other outbound link in the app: a device
                // with no mail client is not something this screen can fix.
                Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {});
              }}
              style={[styles.link, { color: palette.tealBright }]}>
              {t('feedback.scopeNoteLink')}
            </Text>
            {t('feedback.scopeNoteSuffix')}
          </Text>

          {/* Three options in the open: at three, a collapsing picker is a tap
              spent hiding two lines of text. */}
          <Field label={t('feedback.kind')}>
            <View accessibilityRole="radiogroup" style={{ gap: 9 }}>
              {FEEDBACK_CATEGORIES.map((value) => (
                <RadioRow key={value} label={t(`feedback.category.${value}`)} selected={category === value} onPress={() => setCategory(value)} />
              ))}
            </View>
          </Field>

          <Field label={t('feedback.message')}>
            <Input
              value={message}
              onChangeText={setMessage}
              placeholder={t('feedback.placeholder')}
              maxLength={FEEDBACK_MAX_LENGTH}
              multiline
              accessibilityLabel={t('feedback.message')}
            />
            {words > 0 && words < MIN_WORDS && (
              <Text style={[styles.small, { color: palette.textMuted }]}>{t('feedback.needsWords', { count: MIN_WORDS })}</Text>
            )}
          </Field>

          <View style={styles.anonRow}>
            <LockIcon color={palette.tealBright} size={15} />
            <Text style={[styles.small, { flex: 1, color: palette.textMuted }]}>{t('feedback.anonymous')}</Text>
          </View>

          {error && <Text style={[styles.body, { color: palette.dangerText }]}>{error}</Text>}

          <SheetButton
            label={submitting ? t('feedback.sending') : t('feedback.send')}
            enabled={isValid && !submitting}
            onPress={handleSubmit}
          />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 20, gap: 20, paddingBottom: 40, width: '100%', maxWidth: 560, alignSelf: 'center' },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  link: { fontFamily: Fonts.semibold },
  center: { textAlign: 'center' },
  anonRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: -6 },
  done: { flex: 1, padding: 24, justifyContent: 'center', alignItems: 'center', gap: 10 },
  doneMark: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  doneTitle: { fontSize: 22, lineHeight: 28, fontFamily: Fonts.bold, textAlign: 'center' },
  doneButton: { alignSelf: 'stretch', maxWidth: 320, width: '100%', marginTop: 14 },
});
