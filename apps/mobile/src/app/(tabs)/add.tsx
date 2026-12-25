import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CalendarIcon, ChevronRightIcon, LockIcon, PinIcon } from '@/components/redesign/icons';
import { Fonts } from '@/constants/design';
import { BottomTabInset } from '@/constants/theme';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { useMyRestriction } from '@/lib/restriction';

/**
 * The Add tab (mockup: Add, AddBanned).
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
 *
 * A restricted account sees the same three, greyed and locked, under a box
 * that says until when — rather than a form that fails on submit.
 */
export default function AddScreen() {
  const router = useRouter();
  const palette = usePalette();
  const { session } = useAuth();
  const { t, i18n } = useTranslation();
  const restriction = useMyRestriction(session?.user.id);

  // The tile colours are the mockup's, the same in light and dark.
  const options: {
    key: string;
    params: { kind: 'place' | 'activity'; private?: '1' };
    border: string;
    tile: string;
    icon: ReactNode;
    title: string;
    body: string;
  }[] = [
    {
      key: 'place',
      params: { kind: 'place' },
      border: '#A65FA9',
      tile: '#69316B',
      icon: <PinIcon color="#FFFFFF" size={27} />,
      title: t('add.placeTitle'),
      body: t('add.placeBody'),
    },
    {
      key: 'activity',
      params: { kind: 'activity' },
      border: '#B98630',
      tile: '#7A5518',
      icon: <CalendarIcon color="#FFFFFF" size={27} />,
      title: t('add.activityTitle'),
      body: t('add.activityBody'),
    },
    {
      key: 'private',
      params: { kind: 'activity', private: '1' },
      border: '#6A86BB',
      tile: '#34507F',
      icon: <LockIcon color="#FFFFFF" size={27} />,
      title: t('add.privateTitle'),
      body: t('add.privateBody'),
    },
  ];

  const until = restriction.until
    ? new Date(restriction.until).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          {t('add.title')}
        </Text>

        {!session ? (
          <>
            <Text style={[styles.intro, { color: palette.textMuted }]}>{t('add.signedOut')}</Text>
            <Pressable
              onPress={() => router.push('/sign-in')}
              accessibilityRole="button"
              style={[styles.button, { backgroundColor: palette.teal }]}>
              <Text style={styles.buttonText}>{t('common.logIn')}</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/sign-up')} accessibilityRole="button" style={styles.link}>
              <Text style={[styles.linkText, { color: palette.tealBright }]}>{t('common.createAccount')}</Text>
            </Pressable>
          </>
        ) : (
          <>
            {restriction.restricted ? (
              <View accessibilityRole="alert" style={[styles.banned, { borderColor: palette.danger, backgroundColor: palette.dangerBg }]}>
                <View style={styles.bannedHead}>
                  <LockIcon color={palette.dangerText} size={19} />
                  <Text style={[styles.bannedTitle, { color: palette.dangerText }]}>{t('redesign.youCantAdd')}</Text>
                </View>
                <Text style={[styles.body, { color: palette.text }]}>
                  {until ? t('redesign.restrictedUntil', { date: until }) : t('redesign.restricted')}
                </Text>
                <Pressable onPress={() => router.push('/(tabs)/profile')} accessibilityRole="link" style={styles.seeWhy}>
                  <Text style={[styles.linkText, { color: palette.tealBright }]}>{t('redesign.seeWhy')}</Text>
                </Pressable>
              </View>
            ) : (
              <Text style={[styles.intro, { color: palette.textMuted }]}>{t('add.intro')}</Text>
            )}

            <View style={styles.cards}>
              {options.map((option) => {
                const locked = restriction.restricted;
                return (
                  <Pressable
                    key={option.key}
                    disabled={locked}
                    onPress={() => router.push({ pathname: '/add-location', params: option.params })}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: locked }}
                    accessibilityHint={option.body}
                    style={[
                      styles.card,
                      { backgroundColor: palette.surface, borderColor: locked ? palette.hairline : option.border },
                    ]}>
                    <View style={[styles.tile, { backgroundColor: locked ? palette.hairline : option.tile }]}>
                      {locked ? <View style={{ opacity: 0.6 }}>{option.icon}</View> : option.icon}
                    </View>
                    <View style={styles.cardText}>
                      <Text style={[styles.cardTitle, { color: locked ? palette.textMuted : palette.text }]}>{option.title}</Text>
                      <Text style={[styles.cardBody, { color: palette.textMuted }]}>{option.body}</Text>
                    </View>
                    {locked ? <LockIcon color={palette.textMuted} size={20} /> : <ChevronRightIcon color={palette.textMuted} />}
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 24, paddingHorizontal: 16, paddingBottom: BottomTabInset + 20 },
  title: { fontSize: 26, lineHeight: 32, fontFamily: Fonts.bold, letterSpacing: -0.5 },
  intro: { marginTop: 8, marginBottom: 22, fontSize: 16, lineHeight: 24, fontFamily: Fonts.regular },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  banned: { marginTop: 14, marginBottom: 20, borderWidth: 1.5, borderRadius: 17, paddingTop: 13, paddingHorizontal: 15, paddingBottom: 7, gap: 3 },
  bannedHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bannedTitle: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  seeWhy: { alignSelf: 'flex-start', paddingVertical: 10 },
  cards: { gap: 14 },
  card: {
    minHeight: 118,
    borderRadius: 20,
    borderWidth: 1.5,
    paddingVertical: 16,
    paddingLeft: 16,
    paddingRight: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
  },
  tile: { width: 56, height: 56, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  cardText: { flex: 1, gap: 3 },
  cardTitle: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  cardBody: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  button: { marginTop: 8, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontFamily: Fonts.semibold },
  link: { alignSelf: 'center', paddingVertical: 14 },
  linkText: { fontSize: 15, fontFamily: Fonts.semibold },
});
