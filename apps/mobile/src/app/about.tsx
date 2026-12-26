import { placeholderImageUrl } from '@locastar/shared';
import { Image } from 'expo-image';
import * as Updates from 'expo-updates';
import { Stack, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { fitTitle } from '@/components/redesign/fit-title';
import { LocaStarLogo } from '@/components/locastar-logo';
import { BookmarkIcon, ChevronRightIcon, LockIcon, SearchIcon } from '@/components/redesign/icons';
import { Fonts } from '@/constants/design';
import { APP_RELEASE } from '@/constants/release';
import { SUPPORT_EMAIL } from '@/constants/support';
import { usePalette } from '@/hooks/use-palette';
import { useThemeMode } from '@/lib/theme-mode-context';

/*
 * About (mockup: About, AboutFull). The words come from packages/shared, which
 * the website's /about also renders, so only the layout is the app's own: open
 * sections rather than cards, one card of four things you can do, and the two
 * legal documents as rows.
 */

/** A pin with a plus: "Leave something behind" (mockup). */
function PinPlusIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21z" />
      <Path d="M12 7v5M9.5 9.5h5" />
    </Svg>
  );
}

/** "Find places worth going to." arrives with a full stop; the mockup's headings have none. */
const lead = (text: string) => text.replace(/\.$/, '');

export default function AboutScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const palette = usePalette();
  const { resolvedScheme } = useThemeMode();
  // The mockup's body text is a shade lighter than the usual muted grey.
  const bodyColor = resolvedScheme === 'dark' ? '#D0D1D7' : palette.textMuted;
  const p = (text: ReactNode, key?: string) => (
    <Text key={key} style={[styles.paragraph, { color: bodyColor }]}>
      {text}
    </Text>
  );
  // APP_RELEASE moves with every published update, so "which version am I on?"
  // has a real answer. The line underneath is for us rather than for users:
  // when someone reports a bug, the update id says exactly which bundle they
  // were running, which beats guessing whether they already have the fix.
  const buildLabel = Updates.isEmbeddedLaunch
    ? t('about.originalInstall')
    : `Update ${Updates.updateId?.slice(0, 8) ?? 'unknown'}` +
      (Updates.createdAt ? ` · ${Updates.createdAt.toISOString().slice(0, 16).replace('T', ' ')}` : '');

  const features: [string, ReactNode, string, string][] = [
    ['#14747A', <SearchIcon key="s" color="#FFFFFF" size={22} />, t('about.findLead'), t('about.findBody')],
    ['#34507F', <BookmarkIcon key="b" color="#FFFFFF" size={22} filled={false} fillColor="#FFFFFF" />, t('about.saveLead'), t('about.saveBody')],
    ['#69316B', <LockIcon key="l" color="#FFFFFF" size={22} />, t('about.privateLead'), t('about.privateBody')],
    ['#7A5518', <PinPlusIcon key="p" color="#FFFFFF" />, t('about.contributeLead'), t('about.contributeBody')],
  ];

  const section = (title: string, children: ReactNode) => (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>
        {title}
      </Text>
      {children}
    </View>
  );

  const legalRow = (label: string, href: string, first: boolean) => (
    <>
      {!first && <View style={[styles.divider, { backgroundColor: palette.hairline }]} />}
      <Pressable onPress={() => router.push(href as never)} accessibilityRole="link" style={styles.legalRow}>
        <Text style={[styles.legalLabel, { color: palette.text }]}>{label}</Text>
        <ChevronRightIcon color={palette.textMuted} size={16} />
      </Pressable>
    </>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('menu.about')) }} />
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.header}>
            <LocaStarLogo size={84} />
            <Text style={[styles.brand, { color: palette.text }]}>Locastar</Text>
            {/* Stored in capitals for the website's small caps; the mockup writes it as a sentence. */}
            <Text style={[styles.tagline, { color: palette.textMuted }]}>
              {t('home.tagline')
                .toLowerCase()
                .split('. ')
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join('. ')}
            </Text>
          </View>

          <View style={styles.section}>
            {/* The mockup's sample photo; ours is the basketball court drawing the story begins with. */}
            <Image source={{ uri: placeholderImageUrl('basketball') ?? undefined }} style={styles.storyImage} contentFit="cover" />
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>
              {t('about.ballTitle')}
            </Text>
            {p(t('about.ball1'))}
            {p(t('about.ball2'))}
            <Text style={[styles.paragraph, { color: palette.text, fontFamily: Fonts.bold }]}>{t('about.ball3')}</Text>
          </View>

          {section(
            t('about.gapTitle'),
            <>
              {p(t('about.gap1'))}
              {p(t('about.gap2'))}
              {p(t('about.gap3'))}
              {p(t('about.gap4'))}
            </>
          )}

          <View style={[styles.card, { backgroundColor: palette.surface }]}>
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>
              {t('about.doTitle')}
            </Text>
            {features.map(([colour, icon, title, body]) => (
              <View key={title} style={styles.feature}>
                <View style={[styles.featureTile, { backgroundColor: colour }]}>{icon}</View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.featureLead, { color: palette.text }]}>{lead(title)}</Text>
                  <Text style={[styles.featureBody, { color: bodyColor }]}>{body}</Text>
                </View>
              </View>
            ))}
          </View>

          {section(
            t('about.growTitle'),
            <>
              {p(t('about.grow1'))}
              {p(t('about.grow2'))}
              <Pressable
                onPress={() => router.push({ pathname: '/add-location', params: { kind: 'place' } })}
                accessibilityRole="button"
                style={[styles.button, { backgroundColor: palette.teal }]}>
                <Text style={[styles.buttonText, { color: '#FFFFFF' }]}>{t('redesign.addAPlace')}</Text>
              </Pressable>
            </>
          )}

          {/* This screen is what locastar.se/about serves, and that URL is the
              App Store / Play support link. Both stores check that the page
              visibly offers a way to reach a human, so the address has to be
              here in the open — the legal pages carrying it is not enough. */}
          {section(
            t('about.supportTitle'),
            <>
              {p(
                <>
                  {t('about.supportPrefix')}
                  <Text
                    onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}
                    accessibilityRole="link"
                    style={{ color: palette.tealBright, fontFamily: Fonts.semibold }}>
                    {SUPPORT_EMAIL}
                  </Text>
                  {t('about.supportSuffix')}
                </>
              )}
              <Pressable
                onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}
                accessibilityRole="button"
                style={[styles.button, { backgroundColor: palette.surfaceMuted }]}>
                <Text style={[styles.buttonText, { color: palette.text }]}>{t('redesign.writeToUs')}</Text>
              </Pressable>
            </>
          )}

          <View style={[styles.legalCard, { backgroundColor: palette.surface }]}>
            {legalRow(t('nav.termsOfService'), '/legal/terms', true)}
            {legalRow(t('nav.privacyPolicy'), '/legal/privacy', false)}
          </View>

          {/* Attribution is a condition of the ODbL licence the imported
              locations arrive under, not a courtesy. It has to be somewhere a
              user can reach from the data itself, and the About screen is the
              place OpenStreetMap's own guidance names for an app. Removing this
              line puts the imported data out of licence. */}
          <View style={styles.footer}>
            <Text style={[styles.small, { color: palette.textMuted }]}>
              {t('about.attributionPrefix')}
              <Text
                onPress={() => Linking.openURL('https://www.openstreetmap.org/copyright')}
                accessibilityRole="link"
                style={{ color: palette.text }}>
                {t('about.attributionLink')}
              </Text>
              {t('about.attributionSuffix')}
            </Text>
            <Text style={[styles.small, { marginTop: 10, color: palette.textMuted }]}>Locastar · Version {APP_RELEASE}</Text>
            <Text style={[styles.small, { color: palette.textMuted, opacity: 0.7 }]}>{buildLabel}</Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, gap: 34 },
  header: { alignItems: 'center' },
  brand: { marginTop: 14, fontSize: 26, lineHeight: 32, fontFamily: Fonts.bold, letterSpacing: -0.5 },
  tagline: { marginTop: 3, fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  section: { gap: 12 },
  storyImage: { width: '100%', height: 190, borderRadius: 20 },
  sectionTitle: { fontSize: 19, lineHeight: 26, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  paragraph: { fontSize: 16, lineHeight: 25, fontFamily: Fonts.regular },
  card: { borderRadius: 20, paddingTop: 18, paddingHorizontal: 16, paddingBottom: 20, gap: 18 },
  feature: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  featureTile: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  featureLead: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  featureBody: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  button: { marginTop: 4, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontFamily: Fonts.semibold },
  legalCard: { borderRadius: 18 },
  legalRow: { minHeight: 56, paddingLeft: 16, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  legalLabel: { flex: 1, fontSize: 16, fontFamily: Fonts.medium },
  divider: { height: 1, marginHorizontal: 16 },
  small: { fontSize: 13, lineHeight: 20, fontFamily: Fonts.regular, textAlign: 'center' },
  footer: { paddingTop: 2, paddingHorizontal: 10, paddingBottom: 6 },
});
