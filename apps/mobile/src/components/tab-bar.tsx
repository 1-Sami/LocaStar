import type { BottomTabBarProps } from 'expo-router/tabs';
import { Image } from 'expo-image';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useNotificationsBadge } from '@/lib/notifications-context';
import { useSharedProfile } from '@/lib/profile-context';

/*
 * The redesign's tab bar, drawn by the app instead of the system.
 *
 * The 1.3.x bar was iOS's and Android's own (NativeTabs). It could not show
 * what the mockup shows — the person's own picture as the Profile tab, the
 * rounded highlight behind the selected icon, the mockup's icons — so it is
 * replaced rather than restyled. Losing the native bar also loses its iOS 26
 * layout bug (react-navigation#12908) and the one-second mount delay that
 * worked around it.
 *
 * Icons are the mockup's SVG paths, unchanged, so they match it exactly.
 */

type TabName = 'index' | 'search' | 'add' | 'community' | 'profile';

const LABEL_KEYS: Record<TabName, string> = {
  index: 'tabs.home',
  search: 'tabs.search',
  add: 'tabs.add',
  community: 'tabs.community',
  profile: 'tabs.profile',
};

function TabIcon({ name, color }: { name: Exclude<TabName, 'profile'>; color: string }) {
  switch (name) {
    case 'index':
      return (
        <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round">
          <Path d="M4 10l8-6.5 8 6.5v10h-5.5v-6h-5v6H4z" />
        </Svg>
      );
    case 'search':
      return (
        <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
          <Circle cx={10.5} cy={10.5} r={6.5} />
          <Path d="M15.5 15.5L21 21" />
        </Svg>
      );
    case 'add':
      return (
        <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
          <Circle cx={12} cy={12} r={9} />
          <Path d="M12 8v8M8 12h8" />
        </Svg>
      );
    case 'community':
      return (
        <Svg
          width={28}
          height={23}
          viewBox="0 0 29 24"
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round">
          <Circle cx={14.5} cy={8} r={3.2} />
          <Path d="M8 19c0-3.5 2.8-5.5 6.5-5.5S21 15.5 21 19z" />
          <Circle cx={5} cy={10} r={2} />
          <Circle cx={24} cy={10} r={2} />
          <Path d="M4.5 19H1.5c0-2.2 1-3.7 3-4M24.5 19h3c0-2.2-1-3.7-3-4" />
        </Svg>
      );
  }
}

export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const { localAvatarUri, avatarUrl } = useSharedProfile();
  // Every red number behind the tab, not only the bell (owner, 2026-12-19).
  const { attentionCount } = useNotificationsBadge();

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.bar,
        {
          backgroundColor: palette.background,
          borderTopColor: palette.hairline,
          paddingBottom: Math.max(insets.bottom, 18),
        },
      ]}>
      {state.routes.map((route, index) => {
        const name = route.name as TabName;
        if (!(name in LABEL_KEYS)) return null;
        const focused = state.index === index;
        const label = t(LABEL_KEYS[name]);
        const iconColor = focused ? palette.tealBright : palette.textFaint;

        const onPress = () => {
          // As the stock bar does it: tell the screen first, so a tap on the
          // tab you are on can scroll it to the top.
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={
              name === 'profile' && attentionCount > 0
                ? `${label}, ${t('a11y.waitingInAdmin', { count: attentionCount })}`
                : label
            }
            style={styles.tab}>
            <View style={[styles.iconSlot, focused && { backgroundColor: palette.surfaceRaised }]}>
              {name === 'profile' ? (
                <View>
                  <View style={[styles.picture, { backgroundColor: palette.teal }]}>
                    {(localAvatarUri ?? avatarUrl) && (
                      <Image source={{ uri: localAvatarUri ?? avatarUrl ?? undefined }} style={styles.picture} contentFit="cover" />
                    )}
                  </View>
                  {attentionCount > 0 && (
                    <View style={[styles.count, { backgroundColor: palette.danger }]}>
                      <Text style={styles.countText}>{attentionCount > 99 ? '99+' : attentionCount}</Text>
                    </View>
                  )}
                </View>
              ) : (
                <TabIcon name={name} color={iconColor} />
              )}
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                { color: focused ? palette.text : palette.textFaint, fontFamily: focused ? Fonts.semibold : Fonts.medium },
              ]}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    paddingTop: 8,
    paddingHorizontal: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  iconSlot: {
    width: 60,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  picture: {
    width: 28,
    height: 28,
    borderRadius: 8,
    overflow: 'hidden',
  },
  count: {
    position: 'absolute',
    top: -5,
    right: -9,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: {
    color: '#FFFFFF',
    fontSize: 11,
    lineHeight: 14,
    fontFamily: Fonts.bold,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
  },
});
