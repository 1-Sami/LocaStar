import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MailIcon } from '@/components/redesign/icons';
import { SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';

/*
 * The frame the sign-in, sign-up and password screens share (mockup: Login,
 * Signup, Forgot, NewPassword and their "sent"/"done" states): the title in
 * the header, the form in a scroll view that keeps taps while the keyboard is
 * up, and one way to say "check your email".
 */

export function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: title }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

/** "Check your email", "Your password is changed": what happened, then what to do. */
export function AuthDone({
  title,
  body,
  action,
  again,
  icon = true,
}: {
  title: string;
  body: string;
  action: { label: string; onPress: () => void };
  /** "Send again" under the button, and what it says once it has. */
  again?: { label: string; onPress: () => void; enabled: boolean };
  icon?: boolean;
}) {
  const palette = usePalette();
  return (
    <View style={styles.done}>
      {icon && (
        <View style={[styles.iconCircle, { backgroundColor: palette.surfaceMuted }]}>
          <MailIcon color={palette.tealBright} size={30} />
        </View>
      )}
      <Text accessibilityRole="header" style={[styles.doneTitle, { color: palette.text }]}>
        {title}
      </Text>
      <Text style={[styles.body, styles.center, { color: palette.textMuted }]}>{body}</Text>
      <View style={{ alignSelf: 'stretch', marginTop: 8 }}>
        <SheetButton label={action.label} onPress={action.onPress} />
      </View>
      {again && (
        <Pressable onPress={again.onPress} disabled={!again.enabled} accessibilityRole="button" style={styles.again}>
          <Text style={[styles.link, { color: again.enabled ? palette.tealBright : palette.textMuted }]}>{again.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** "No account yet? Create account" under the button. */
export function AuthSwitch({ question, link, onPress }: { question: string; link: string; onPress: () => void }) {
  const palette = usePalette();
  return (
    <View style={styles.switchRow}>
      <Text style={[styles.body, { color: palette.textMuted }]}>{question}</Text>
      <Pressable onPress={onPress} accessibilityRole="link" hitSlop={8}>
        <Text style={[styles.link, { color: palette.tealBright }]}>{link}</Text>
      </Pressable>
    </View>
  );
}

export const authStyles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  link: { fontSize: 15, fontFamily: Fonts.semibold },
  inlineLink: { fontFamily: Fonts.semibold },
});

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 12, paddingHorizontal: 16, gap: 20, paddingBottom: 40, width: '100%', maxWidth: 520, alignSelf: 'center' },
  body: authStyles.body,
  link: authStyles.link,
  center: { textAlign: 'center' },
  done: { alignItems: 'center', gap: 10, paddingTop: 24 },
  iconCircle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  doneTitle: { fontSize: 22, lineHeight: 28, fontFamily: Fonts.bold, textAlign: 'center' },
  again: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  switchRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 },
});
