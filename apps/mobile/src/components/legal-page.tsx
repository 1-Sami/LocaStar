import type { LegalDocument } from '@locastar/shared';
import { useRef, type ComponentRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Stack } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fonts } from '@/constants/design';
import { SUPPORT_EMAIL } from '@/constants/support';
import { usePalette } from '@/hooks/use-palette';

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
  const { t } = useTranslation();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // Where each section starts, filled in as they lay out.
  const offsets = useRef<number[]>([]);
  const fill = (text: string) => text.replace(/\{\{support\}\}/g, SUPPORT_EMAIL);
  const para = (children: ReactNode, key?: string | number) => (
    <Text key={key} style={[styles.paragraph, { color: palette.textMuted }]}>
      {children}
    </Text>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ title: document.title }} />
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <ScrollView ref={scroll} contentContainerStyle={styles.content}>
          <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.lastUpdated', { date: document.lastUpdated })}</Text>

          {/* Only worth it on the long documents; the account-deletion page is short. */}
          {document.sections.length >= 4 && (
          <View style={[styles.contents, { backgroundColor: palette.surface }]}>
            {document.sections.map((section, i) => (
              <Pressable
                key={section.title}
                onPress={() => scroll.current?.scrollTo({ y: Math.max(0, (offsets.current[i] ?? 0) - 12), animated: true })}
                accessibilityRole="link"
                style={[styles.contentsRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                <Text style={[styles.number, { color: palette.tealBright }]}>{i + 1}</Text>
                <Text style={[styles.contentsText, { color: palette.text }]}>{section.title}</Text>
              </Pressable>
            ))}
          </View>
          )}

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
                        <Text style={[styles.paragraph, { color: palette.textMuted }]}>•</Text>
                        <Text style={[styles.paragraph, styles.bulletText, { color: palette.textMuted }]}>{fill(item)}</Text>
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
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 20, paddingBottom: 48, gap: 24 },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  contents: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 4 },
  contentsRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, borderTopWidth: 1 },
  number: { width: 18, fontSize: 15, fontFamily: Fonts.bold },
  contentsText: { flex: 1, fontSize: 15, fontFamily: Fonts.semibold },
  section: { gap: 10 },
  sectionTitle: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold },
  paragraph: { fontSize: 15, lineHeight: 23, fontFamily: Fonts.regular },
  bulletRow: { flexDirection: 'row', gap: 8 },
  bulletText: { flex: 1 },
});
