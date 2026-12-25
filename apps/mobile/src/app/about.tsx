import * as Updates from 'expo-updates';
import { Link, Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LocaStarLogo } from '@/components/locastar-logo';
import { Fonts } from '@/constants/design';
import { APP_RELEASE } from '@/constants/release';
import { SUPPORT_EMAIL } from '@/constants/support';
import { usePalette } from '@/hooks/use-palette';

/* About (mockup: About, AboutFull). The words come from packages/shared, which the website's /about also renders. */

/** One "Bold lead-in. Rest of the sentence." block in the features list. */
function Feature({ lead, children }: { lead: string; children: string }) {
  const palette = usePalette();
  return (
    <View style={{ gap: 2 }}>
      <Text style={[styles.featureLead, { color: palette.text }]}>{lead}</Text>
      <Text style={[styles.paragraph, { color: palette.textMuted }]}>{children}</Text>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={[styles.section, { backgroundColor: palette.surface }]}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

export default function AboutScreen() {
  const { t } = useTranslation();
  const palette = usePalette();
  const p = (text: string) => <Text style={[styles.paragraph, { color: palette.textMuted }]}>{text}</Text>;
  // APP_RELEASE moves with every published update, so "which version am I on?"
  // has a real answer. The line underneath is for us rather than for users:
  // when someone reports a bug, the update id says exactly which bundle they
  // were running, which beats guessing whether they already have the fix.
  const buildLabel = Updates.isEmbeddedLaunch
    ? t('about.originalInstall')
    : `Update ${Updates.updateId?.slice(0, 8) ?? 'unknown'}` +
      (Updates.createdAt ? ` · ${Updates.createdAt.toISOString().slice(0, 16).replace('T', ' ')}` : '');

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: t('menu.about') }} />
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.header}>
            <LocaStarLogo size={72} />
            <Text style={[styles.brand, { color: palette.text }]}>Locastar</Text>
            <Text style={[styles.tagline, { color: palette.textMuted }]}>{t('home.tagline')}</Text>
          </View>

          <Section title={t('about.ballTitle')}>
            {p(t('about.ball1'))}
            {p(t('about.ball2'))}
            {p(t('about.ball3'))}
          </Section>

          <Section title={t('about.gapTitle')}>
            {p(t('about.gap1'))}
            {p(t('about.gap2'))}
            {p(t('about.gap3'))}
            {p(t('about.gap4'))}
          </Section>

          <Section title={t('about.doTitle')}>
            <Feature lead={t('about.findLead')}>{t('about.findBody')}</Feature>
            <Feature lead={t('about.saveLead')}>{t('about.saveBody')}</Feature>
            <Feature lead={t('about.privateLead')}>{t('about.privateBody')}</Feature>
            <Feature lead={t('about.contributeLead')}>{t('about.contributeBody')}</Feature>
          </Section>

          <Section title={t('about.growTitle')}>
            {p(t('about.grow1'))}
            {p(t('about.grow2'))}
          </Section>

          {/* This screen is what locastar.se/about serves, and that URL is the
              App Store / Play support link. Both stores check that the page
              visibly offers a way to reach a human, so the address has to be
              here in the open — the legal pages carrying it is not enough. */}
          <Section title={t('about.supportTitle')}>
            <Pressable onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} accessibilityRole="link">
              <Text style={[styles.paragraph, { color: palette.textMuted }]}>
                {t('about.supportPrefix')}
                <Text style={[styles.link, { color: palette.tealBright }]}>{SUPPORT_EMAIL}</Text>
                {t('about.supportSuffix')}
              </Text>
            </Pressable>
          </Section>

          <View style={styles.legalRow}>
            <Link href={'/legal/privacy' as never}>
              <Text style={[styles.link, { color: palette.tealBright }]}>{t('nav.privacyPolicy')}</Text>
            </Link>
            <Text style={[styles.small, { color: palette.textMuted }]}>·</Text>
            <Link href={'/legal/terms' as never}>
              <Text style={[styles.link, { color: palette.tealBright }]}>{t('nav.termsOfService')}</Text>
            </Link>
          </View>

          {/* Attribution is a condition of the ODbL licence the imported
              locations arrive under, not a courtesy. It has to be somewhere a
              user can reach from the data itself, and the About screen is the
              place OpenStreetMap's own guidance names for an app. Removing this
              line puts the imported data out of licence. */}
          <Pressable onPress={() => Linking.openURL('https://www.openstreetmap.org/copyright')} accessibilityRole="link">
            <Text style={[styles.small, styles.center, { color: palette.textMuted }]}>
              {t('about.attributionPrefix')}
              <Text style={[styles.underline, { color: palette.textMuted }]}>{t('about.attributionLink')}</Text>
              {t('about.attributionSuffix')}
            </Text>
          </Pressable>

          <View style={{ gap: 2 }}>
            <Text style={[styles.small, styles.center, { color: palette.textMuted }]}>Locastar · Version v{APP_RELEASE}</Text>
            <Text style={[styles.small, styles.center, { color: palette.textMuted, opacity: 0.7 }]}>{buildLabel}</Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 16, paddingBottom: 48, gap: 14 },
  header: { alignItems: 'center', gap: 6, paddingVertical: 16 },
  brand: { fontSize: 26, lineHeight: 32, fontFamily: Fonts.bold, marginTop: 8 },
  tagline: { fontSize: 11, letterSpacing: 2, fontFamily: Fonts.semibold },
  section: { borderRadius: 18, padding: 16, gap: 10 },
  sectionTitle: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold },
  paragraph: { fontSize: 15, lineHeight: 23, fontFamily: Fonts.regular },
  featureLead: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.semibold },
  link: { fontFamily: Fonts.semibold, fontSize: 15 },
  underline: { textDecorationLine: 'underline' },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  legalRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginTop: 8 },
});
