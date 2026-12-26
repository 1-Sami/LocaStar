import type { LegalDocument } from '@locastar/shared';
import { useRef, type ComponentRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Stack } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fonts } from '@/constants/design';
import { SUPPORT_EMAIL } from '@/constants/support';
import { usePalette } from '@/hooks/use-palette';
import { useThemeMode } from '@/lib/theme-mode-context';

/**
 * Renders one of the shared legal documents (mockup: AboutPrivacy,
 * AboutTerms): when it was last updated, a numbered list of contents that
 * jumps to each section, then the sections.
 *
 * The text lives in packages/shared so the app and locastar.se say the same
 * words — Apple and Google hold the website's URLs on file, and two copies of
 * legal text drift. {{support}} is substituted here because the app shows a
 * plain address while the website makes it a mailto link.
 */
export function LegalDocumentScreen({ document }: { document: LegalDocument }) {
  const palette = usePalette();
  const { resolvedScheme } = useThemeMode();
  // The mockup's body text, a shade lighter than the usual muted grey (as on About).
  const bodyColor = resolvedScheme === 'dark' ? '#D0D1D7' : palette.textMuted;
  const { t } = useTranslation();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // Where each section starts, filled in as they lay out.
  const offsets = useRef<number[]>([]);
  const fill = (text: string) => text.replace(/\{\{support\}\}/g, SUPPORT_EMAIL);
  const para = (children: ReactNode, key?: string | number) => (
    <Text key={key} style={[styles.paragraph, { color: bodyColor }]}>
      {children}
    </Text>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ title: document.title }} />
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content}>
          <View style={styles.top}>
            <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.lastUpdated', { date: document.lastUpdated })}</Text>

            {/* Only worth it on the long documents; the account-deletion page is short. */}
            {document.sections.length >= 4 && (
              <View style={[styles.contents, { backgroundColor: palette.surface }]}>
                {document.sections.map((section, i) => (
                  <View key={section.title}>
                    {i > 0 && <View style={[styles.divider, { backgroundColor: palette.hairline }]} />}
                    <Pressable
                      onPress={() => scroll.current?.scrollTo({ y: Math.max(0, (offsets.current[i] ?? 0) - 12), animated: true })}
                      accessibilityRole="link"
                      style={styles.contentsRow}>
                      <Text style={[styles.number, { color: palette.textMuted }]}>{i + 1}</Text>
                      <Text style={[styles.contentsText, { color: palette.text }]}>{section.title}</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>

          {document.sections.map((section, i) => (
            <View
              key={section.title}
              onLayout={(e) => {
                offsets.current[i] = e.nativeEvent.layout.y;
              }}
              style={styles.section}>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>
                {section.title}
              </Text>
              {section.blocks.map((block, index) =>
                block.kind === 'text'
                  ? para(fill(block.text), index)
                  : block.items.map((item, itemIndex) => (
                      <View key={`${index}-${itemIndex}`} style={styles.bulletRow}>
                        <Text style={[styles.paragraph, { color: bodyColor }]}>•</Text>
                        <Text style={[styles.paragraph, styles.bulletText, { color: bodyColor }]}>{fill(item)}</Text>
                      </View>
                    ))
              )}
            </View>
          ))}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingTop: 12, paddingHorizontal: 16, paddingBottom: 48, gap: 30 },
  top: { gap: 12 },
  small: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
  contents: { borderRadius: 18 },
  divider: { height: 1, marginHorizontal: 16 },
  contentsRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingVertical: 6, paddingLeft: 16, paddingRight: 14 },
  number: { width: 16, fontSize: 15, lineHeight: 20, fontFamily: Fonts.medium },
  contentsText: { flex: 1, fontSize: 15, lineHeight: 20, fontFamily: Fonts.medium },
  section: { gap: 12 },
  sectionTitle: { fontSize: 19, lineHeight: 26, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  paragraph: { fontSize: 16, lineHeight: 25, fontFamily: Fonts.regular },
  bulletRow: { flexDirection: 'row', gap: 8 },
  bulletText: { flex: 1 },
});
