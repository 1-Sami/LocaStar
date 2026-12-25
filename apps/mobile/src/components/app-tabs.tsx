import { Tabs } from 'expo-router';

import { TabBar } from '@/components/tab-bar';

/*
 * The five tabs, drawn by TabBar (components/tab-bar.tsx) — see there for why
 * the system tab bar was replaced in the redesign.
 *
 * Saved is deliberately not a tab: it is a pushed screen at app/favorites.tsx,
 * reached from Profile. Add sits in the middle because adding a place is the
 * action the whole app depends on.
 */
export default function AppTabs() {
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="add" />
      <Tabs.Screen name="community" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
