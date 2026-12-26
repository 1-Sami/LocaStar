import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  fetchMyPrivateProfile,
  prefOf,
  updateProfile,
  type NotificationPreferences,
} from '@locastar/shared';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { SwitchRow } from '@/components/redesign/form';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { NOTIFICATION_GROUPS, valueOf, type NotificationKey as Key } from '@/lib/notification-prefs';
import { supabase } from '@/lib/supabase';

/**
 * The preferences with one switch changed.
 *
 * All four split switches are written out explicitly, every time. Each one
 * that is missing inherits "shares" (prefOf here, notify_pref in the
 * database), and "shares" is recomputed below as the OR of the three share
 * kinds — so leaving one implicit would let turning off the other three
 * quietly turn it off as well. "shares" is still kept for the website's
 * single switch and for old app versions.
 */
function withChange(prefs: NotificationPreferences, key: Key, value: boolean): NotificationPreferences {
  const next: NotificationPreferences = {
    ...prefs,
    places_shared: prefOf(prefs, 'places_shared'),
    lists_shared: prefOf(prefs, 'lists_shared'),
    event_invitations: prefOf(prefs, 'event_invitations'),
    friend_requests: prefOf(prefs, 'friend_requests'),
    [key]: value,
  };
  next.shares = Boolean(next.places_shared || next.lists_shared || next.event_invitations);
  return next;
}

export default function NotificationSettingsScreen() {
  const { t } = useTranslation();
  const palette = usePalette();
  const { session } = useAuth();
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      let cancelled = false;
      // Not readable off `profiles`, which is world-readable: a self-scoped RPC.
      fetchMyPrivateProfile(supabase)
        .then((profile) => {
          if (cancelled) return;
          setPreferences(profile.notification_preferences ?? DEFAULT_NOTIFICATION_PREFERENCES);
          setLoadFailed(false);
        })
        .catch((err) => {
          // No switches rather than defaults: a default drawn as "on" and then
          // saved would quietly undo what the person had turned off.
          console.error('Failed to load notification preferences', err);
          if (!cancelled) setLoadFailed(true);
        });
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  const toggle = (key: Key, value: boolean) => {
    if (!session || !preferences) return;
    const previous = preferences;
    const next = withChange(preferences, key, value);
    setPreferences(next);
    setSaveFailed(false);
    updateProfile(supabase, session.user.id, { notification_preferences: next }).catch((err) => {
      console.error('Failed to save notification preferences', err);
      setPreferences(previous);
      setSaveFailed(true);
    });
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('menu.notifications')) }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        {loadFailed ? (
          <Text style={[styles.body, { color: palette.textMuted, textAlign: 'center', marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : !preferences ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {saveFailed && <Text style={[styles.body, { color: palette.dangerText }]}>{t('common.somethingWentWrong')}</Text>}
            {NOTIFICATION_GROUPS.map((group) => (
              <View key={group.title} style={{ gap: 9 }}>
                <Text style={[styles.groupTitle, { color: palette.textMuted }]}>{t(group.title)}</Text>
                <View style={[styles.card, { backgroundColor: palette.surface }]}>
                  {group.rows.map((row, i) => (
                    <View key={row.key} style={[styles.row, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                      <SwitchRow
                        label={t(row.label)}
                        detail={row.detail ? t(row.detail) : undefined}
                        value={valueOf(preferences, row.key)}
                        onChange={(value) => toggle(row.key, value)}
                        medium
                      />
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </ScrollView>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, gap: 24 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  groupTitle: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.semibold },
  card: { borderRadius: 18, paddingLeft: 16, paddingRight: 14 },
  row: { borderTopWidth: 1, minHeight: 56, paddingVertical: 8, justifyContent: 'center' },
});
