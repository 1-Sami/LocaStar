import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth-context';

/**
 * The Add tab.
 *
 * A tab has to point at a screen, and add-location needs to know up front
 * whether it is collecting a place or an activity — the two forms genuinely
 * differ, one wants opening hours and a phone number, the other dates and a
 * contact. So the tab lands here and asks, rather than guessing and making
 * people back out.
 *
 * Three choices since 2026-12-16: a private event is its own option, chosen
 * here and never changed afterwards (owner's decision). It used to be a
 * Public/Private question halfway down the event form, which meant the form
 * could not shape itself around the answer until it was given.
 */
export default function AddScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { session } = useAuth();
  const { t } = useTranslation();

  const options = [
    {
      key: 'place',
      kind: 'place' as const,
      isPrivate: false,
      icon: 'location-outline' as const,
      color: '#C34CE8',
      title: t('add.placeTitle'),
      body: t('add.placeBody'),
    },
    {
      key: 'activity',
      kind: 'activity' as const,
      isPrivate: false,
      icon: 'calendar-outline' as const,
      color: '#E8A93B',
      title: t('add.activityTitle'),
      body: t('add.activityBody'),
    },
    {
      key: 'private',
      kind: 'activity' as const,
      isPrivate: true,
      icon: 'lock-closed-outline' as const,
      color: '#4C8FE8',
      title: t('add.privateTitle'),
      body: t('add.privateBody'),
    },
  ];

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText type="subtitle" style={styles.header}>
            {t('add.title')}
          </ThemedText>
          <ThemedText type="default" themeColor="textSecondary" style={styles.intro}>
            {t('add.intro')}
          </ThemedText>

          {!session ? (
            <View style={styles.signedOut}>
              <ThemedText type="default" themeColor="textSecondary" style={styles.centerText}>
                {t('add.signedOut')}
              </ThemedText>
              <Pressable
                style={[styles.primaryButton, { backgroundColor: theme.primary }]}
                onPress={() => router.push('/sign-in')}>
                <ThemedText type="smallBold" style={styles.primaryButtonText}>
                  {t('common.logIn')}
                </ThemedText>
              </Pressable>
              <Pressable onPress={() => router.push('/sign-up')}>
                <ThemedText type="linkPrimary">{t('common.createAccount')}</ThemedText>
              </Pressable>
            </View>
          ) : (
            options.map((option) => (
              <Pressable
                key={option.key}
                style={[styles.card, { borderColor: option.color }]}
                onPress={() =>
                  router.push({
                    pathname: '/add-location',
                    params: option.isPrivate ? { kind: option.kind, private: '1' } : { kind: option.kind },
                  })
                }>
                <View style={[styles.cardIcon, { backgroundColor: `${option.color}26` }]}>
                  <Ionicons name={option.icon} size={26} color={option.color} />
                </View>
                <View style={styles.cardText}>
                  <ThemedText type="smallBold" style={styles.cardTitle}>
                    {option.title}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">
                    {option.body}
                  </ThemedText>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.textSecondary} />
              </Pressable>
            ))
          )}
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
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.three,
  },
  header: {
    fontSize: 24,
    lineHeight: 30,
  },
  intro: {
    marginBottom: Spacing.two,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1.5,
    borderRadius: Spacing.three,
    padding: Spacing.three,
  },
  cardIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardText: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontSize: 17,
  },
  signedOut: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.five,
  },
  centerText: {
    textAlign: 'center',
  },
  primaryButton: {
    paddingHorizontal: Spacing.five,
    height: 44,
    borderRadius: Spacing.five,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    color: '#ffffff',
  },
});
