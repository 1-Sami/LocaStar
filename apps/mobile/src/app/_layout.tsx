import {
  DarkTheme,
  DefaultTheme,
  enableLegacyHeaderAppearance,
  Stack,
  ThemeProvider,
  usePathname,
} from 'expo-router';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { NudgeCard } from '@/components/nudge-card';
import { ScreenTitle } from '@/components/screen-title';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { UpdateBanner } from '@/components/update-banner';
import { AuthProvider } from '@/lib/auth-context';
import { BlockedUsersProvider } from '@/lib/blocked-users-context';
import { installCrashReporter, setCrashRoute } from '@/lib/crash-reporting';
// Imported for the side effect of initialising i18next before any screen calls
// useTranslation. loadStoredLanguage applies the saved override afterwards.
import { loadStoredLanguage } from '@/lib/i18n';
import { NotificationsProvider } from '@/lib/notifications-context';
import { ProfileProvider } from '@/lib/profile-context';
import { useNotificationTaps } from '@/lib/use-notification-taps';
import { ThemeModeProvider, useThemeMode } from '@/lib/theme-mode-context';

SplashScreen.preventAutoHideAsync();

// At module scope on purpose: a handler installed inside an effect is
// registered after the first render, and the errors most worth catching are
// the ones that happen before anything has rendered at all.
installCrashReporter();

// Keeps the header we had before SDK 58. On iOS 26+ with Liquid Glass,
// expo-router 58 makes a header with no background of its own transparent,
// and the screen is then laid out from the very top. Nothing here sets a
// header background, so on the first SDK 58 TestFlight build every pushed
// screen (Settings, My lists, Notifications, Add) started under the status
// bar, with its top row hidden behind the clock and the header drawn over it.
// Android was unaffected. This must run before the first render. Expo marks
// it deprecated; when it goes, the replacement is headerTransparent: false in
// screenOptions plus a backgroundColor, which is the same opaque header.
enableLegacyHeaderAppearance();

function ThemedNavigation() {
  const { resolvedScheme } = useThemeMode();
  const palette = usePalette();
  // Titles come from the catalogue, so a language change has to re-render this
  // component — that is what useTranslation subscribes it to.
  const { t } = useTranslation();
  // Here rather than in RootLayout: it needs a router to push onto, and the
  // navigation tree only exists from this component down.
  const { nudge, dismissNudge } = useNotificationTaps();
  /*
   * Tell the crash reporter where we are.
   *
   * Without this the route column was always null: the setter existed and
   * nothing ever called it, so every report said only *what* broke and never
   * *where*, which is the first thing anyone asks. Here rather than in a
   * screen, because usePathname needs the router and this is the highest
   * component that has one.
   */
  const pathname = usePathname();
  useEffect(() => {
    setCrashRoute(pathname);
  }, [pathname]);
  return (
    <ThemeProvider value={resolvedScheme === 'dark' ? DarkTheme : DefaultTheme}>
      {/*
       * Without this, the system status bar (clock, battery, carrier icons)
       * followed the phone's own OS-level appearance instead of LocaStar's own
       * theme setting — nothing here ever called expo-status-bar, so it just
       * fell back to whatever the OS chose. Someone whose phone is in dark
       * mode but who set the app itself to light got white system icons on a
       * white app background: invisible. Tying it to resolvedScheme (the
       * app's own resolved choice, already accounting for a "system" override)
       * is what makes it agree with what the screen is actually showing.
       */}
      <StatusBar style={resolvedScheme === 'dark' ? 'light' : 'dark'} />
      <AnimatedSplashOverlay />
      {/* The banner is a sibling in normal flow, so it takes its own strip at
          the bottom rather than covering the tab bar or a screen header. */}
      <View style={{ flex: 1 }}>
        <Stack
          screenOptions={{
            // Otherwise the back button falls back to the previous screen's
            // route name when nothing else is set — which for anything pushed
            // from within the tab bar is '(tabs)', the Expo Router group
            // folder, showing up as literal text on every back button in the
            // app. A chevron with no label is standard iOS 13+ style anyway.
            headerBackButtonDisplayMode: 'minimal',
            /*
             * The redesign's header on every pushed screen (mockup: Badges,
             * Notifications, Settings…): a back arrow and a large bold title
             * on the left, on the page's own background, with no divider.
             */
            headerTitleAlign: 'left',
            headerTitleStyle: { fontFamily: Fonts.bold, fontSize: 24 },
            headerStyle: { backgroundColor: palette.background },
            headerShadowVisible: false,
            headerTintColor: palette.text,
          }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="sign-in" options={{ presentation: 'modal', title: t('nav.logIn') }} />
          <Stack.Screen name="sign-up" options={{ presentation: 'modal', title: t('nav.signUp') }} />
          <Stack.Screen name="forgot-password" options={{ presentation: 'modal', title: t('nav.resetPassword') }} />
          <Stack.Screen name="reset-password" options={{ presentation: 'modal', title: t('nav.resetPassword') }} />
          <Stack.Screen name="auth/confirmed" options={{ headerShown: false }} />
          <Stack.Screen name="location/[id]" options={{ headerShown: false }} />
          <Stack.Screen name="write-review" options={{ presentation: 'modal', title: t('nav.writeReview') }} />
          <Stack.Screen name="favorites" options={{ headerTitle: () => <ScreenTitle titleKey="saved" /> }} />
          <Stack.Screen name="my-reviews" options={{ headerTitle: () => <ScreenTitle titleKey="myReviews" /> }} />
          <Stack.Screen name="my-locations" options={{ headerTitle: () => <ScreenTitle titleKey="myContributions" /> }} />
          <Stack.Screen name="add-location" options={{ presentation: 'modal' }} />
          <Stack.Screen name="edit-location" options={{ presentation: 'modal', title: t('nav.editLocation') }} />
          <Stack.Screen name="settings/index" options={{ headerTitle: () => <ScreenTitle titleKey="settings" /> }} />
          <Stack.Screen name="settings/profile-picture" options={{ title: t('nav.profilePicture') }} />
          <Stack.Screen name="settings/password" options={{ title: t('nav.changePassword') }} />
          <Stack.Screen name="settings/account" options={{ title: t('nav.accountInfo') }} />
          <Stack.Screen name="settings/language" options={{ title: t('nav.language') }} />
          <Stack.Screen name="settings/theme" options={{ title: t('nav.theme') }} />
          <Stack.Screen name="settings/notifications" options={{ title: t('nav.notifications') }} />
          <Stack.Screen name="settings/blocked" options={{ title: t('nav.blockedUsers') }} />
          <Stack.Screen name="settings/delete-account" options={{ title: t('nav.deleteAccount') }} />
          <Stack.Screen name="about" options={{ headerTitle: () => <ScreenTitle titleKey="about" /> }} />
          <Stack.Screen name="legal/privacy" options={{ title: t('nav.privacyPolicy') }} />
          <Stack.Screen name="legal/terms" options={{ title: t('nav.termsOfService') }} />
          {/* Reachable in the app, but its real job is being a public URL: Google
              Play requires one on the Data safety form and shows it on the listing. */}
          <Stack.Screen name="legal/delete-account" options={{ title: t('nav.deleteAccount') }} />
          <Stack.Screen name="admin" options={{ headerTitle: () => <ScreenTitle titleKey="admin" /> }} />
          <Stack.Screen name="admin-reports" options={{ headerTitle: () => <ScreenTitle titleKey="reports" /> }} />
          <Stack.Screen name="admin-users" options={{ headerTitle: () => <ScreenTitle titleKey="peopleAndBans" /> }} />
          <Stack.Screen name="admin-audit" options={{ headerTitle: () => <ScreenTitle titleKey="moderationLog" /> }} />
          <Stack.Screen name="crash-reports" options={{ headerTitle: () => <ScreenTitle titleKey="crashes" /> }} />
          <Stack.Screen name="send-feedback" options={{ headerTitle: () => <ScreenTitle titleKey="sendFeedback" /> }} />
          <Stack.Screen name="feedback-inbox" options={{ headerTitle: () => <ScreenTitle titleKey="feedbackInbox" /> }} />
          <Stack.Screen name="lists/index" options={{ headerTitle: () => <ScreenTitle titleKey="myLists" /> }} />
          <Stack.Screen name="lists/[id]" options={{ title: t('nav.list') }} />
          <Stack.Screen name="friends" options={{ headerTitle: () => <ScreenTitle titleKey="friends" /> }} />
          {/* A sheet over Profile (mockup: ProfileMenu); profile-menu.tsx draws the scrim and sheet. */}
          <Stack.Screen name="profile-menu" options={{ presentation: 'transparentModal', animation: 'slide_from_bottom', headerShown: false }} />
          <Stack.Screen name="achievements" options={{ headerTitle: () => <ScreenTitle titleKey="achievements" /> }} />
          <Stack.Screen name="notifications" options={{ headerTitle: () => <ScreenTitle titleKey="notifications" /> }} />
        </Stack>
        <UpdateBanner />
        {/* Last inside the same View, so it covers the navigator and the
            banner both. A tapped nudge has nowhere to navigate to — it is a
            sentence, and this is where it gets read. */}
        <NudgeCard nudge={nudge} onClose={dismissNudge} />
      </View>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  // Fire and forget: i18next is already initialised with the device language,
  // so this only swaps in a stored override. Nothing renders differently until
  // it resolves, and if it never does the device language stands.
  useEffect(() => {
    loadStoredLanguage();
  }, []);

  /*
   * The redesign's typeface (constants/design.ts), waited for behind the
   * splash screen. It used not to be: text drew in the system font first, and
   * Android kept the widths it measured then — so once the wider Inter
   * arrived, labels were clipped ("He…", "Grati") on the first test build.
   * The fonts ship inside the bundle, so this is a few hundred milliseconds;
   * the timer is only there so a font that never loads cannot keep the splash
   * up for ever (and then the clipping is the lesser evil).
   */
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const [fontWaitOver, setFontWaitOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setFontWaitOver(true), 4000);
    return () => clearTimeout(timer);
  }, []);
  if (!fontsLoaded && !fontError && !fontWaitOver) return null;

  return (
    <AuthProvider>
      <ProfileProvider>
        {/* Inside AuthProvider because it keys off the session, and outside
            the navigator because every screen that renders someone else's
            content has to be able to ask it what to hide. */}
        <BlockedUsersProvider>
          <NotificationsProvider>
            <ThemeModeProvider>
              <ThemedNavigation />
            </ThemeModeProvider>
          </NotificationsProvider>
        </BlockedUsersProvider>
      </ProfileProvider>
    </AuthProvider>
  );
}
