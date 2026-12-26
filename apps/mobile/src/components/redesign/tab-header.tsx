import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LocaStarLogo } from '@/components/locastar-logo';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { useNotificationsBadge } from '@/lib/notifications-context';

import { BellIcon } from './icons';

/**
 * The header Home and Community share (mockup: Main, Community): the logo
 * (Home only — the Community mockup has none), the tab's name, and the bell with its unread count. Signed out, the bell
 * leads to sign-in, since there is nothing to read yet.
 */
export function TabHeader({ title, logo = true }: { title: string; logo?: boolean }) {
  const palette = usePalette();
  const router = useRouter();
  const { t } = useTranslation();
  const { session } = useAuth();
  const { unreadCount } = useNotificationsBadge();
  return (
    <View style={styles.header}>
      {logo && <LocaStarLogo size={40} />}
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {title}
      </Text>
      <Pressable
        onPress={() => router.push(session ? '/notifications' : '/sign-in')}
        accessibilityRole="button"
        accessibilityLabel={unreadCount > 0 ? t('a11y.notificationsNew', { count: unreadCount }) : t('menu.notifications')}
        style={styles.bell}>
        <BellIcon color={palette.text} />
        {unreadCount > 0 && (
          <View style={[styles.bellCount, { backgroundColor: palette.danger }]}>
            <Text style={styles.bellCountText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 16, paddingRight: 8, paddingBottom: 8, paddingLeft: 16 },
  title: { flex: 1, fontSize: 24, lineHeight: 30, fontFamily: Fonts.bold, letterSpacing: -0.48 },
  bell: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  bellCount: { position: 'absolute', top: 5, right: 5, minWidth: 18, height: 18, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  bellCountText: { color: '#FFFFFF', fontSize: 11, lineHeight: 14, fontFamily: Fonts.bold },
});
