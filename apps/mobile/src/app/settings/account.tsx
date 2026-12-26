import { fetchProfile, isUsernameTaken, markForRole, updateProfile } from '@locastar/shared';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { SquareAvatar } from '@/components/redesign/profile-parts';
import { Field, Input, PasswordField } from '@/components/redesign/form';
import { ChevronRightIcon, PhotoIcon, TrashIcon } from '@/components/redesign/icons';
import { Sheet, SheetButton, SheetRow, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { authErrorKey } from '@/lib/auth-errors';
import { authRedirectTo } from '@/lib/auth-redirect';
import { useAuth } from '@/lib/auth-context';
import { pickImage, storagePathFromPublicUrl, takePhoto, uploadImageToMedia } from '@/lib/media-upload';
import { useSharedProfile } from '@/lib/profile-context';
import { verifyCurrentPassword } from '@/lib/reauth';
import { writeFailureMessage } from '@/lib/restriction';
import { supabase } from '@/lib/supabase';
import { usernameProblem } from '@/lib/username';

/*
 * Account details (mockup: SettingsAccount and the Account* sheets): your
 * picture, username, email and password on one page, each changed in a
 * sheet. Replaces the old form, which saved username and email together,
 * and the separate profile-picture screen.
 */
export default function AccountScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const palette = usePalette();
  const { session } = useAuth();
  const { refreshProfile, role } = useSharedProfile();
  const handoff = useSheetHandoff();

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const [error, setError] = useState<string | null>(null);

  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const [nameOpen, setNameOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [nameState, setNameState] = useState<{ name: string; taken: boolean } | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const [emailOpen, setEmailOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      let cancelled = false;
      setLoadFailed(false);
      fetchProfile(supabase, session.user.id)
        .then((profile) => {
          if (cancelled) return;
          setUsername(profile.username ?? '');
          setAvatarUrl(profile.avatar_url);
        })
        .catch((err) => {
          // Not an empty form: saving an empty username once blanked people's
          // handles. Nothing can be changed until we know what we are changing.
          console.error('Failed to load your profile', err);
          if (!cancelled) setLoadFailed(true);
        })
        .finally(() => !cancelled && setLoading(false));
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  // "This name is free": asked a moment after typing stops, with the answer
  // remembering which name it was for so a slow reply cannot land on newer text.
  const trimmedName = newName.trim();
  const nameIssue = trimmedName ? usernameProblem(trimmedName) : null;
  useEffect(() => {
    if (!session || !nameOpen || !trimmedName || nameIssue || trimmedName === username) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      isUsernameTaken(supabase, trimmedName, session.user.id)
        .then((taken) => !cancelled && setNameState({ name: trimmedName, taken }))
        .catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedName, nameIssue, nameOpen, session, username]);

  const nameKnown = nameState?.name === trimmedName ? nameState : null;
  const nameMessage = !trimmedName
    ? t('redesign.usernameWho')
    : nameIssue
      ? t('redesign.usernameMin')
      : trimmedName === username
        ? t('redesign.usernameWho')
        : nameKnown
          ? nameKnown.taken
            ? t('redesign.usernameTaken')
            : t('redesign.usernameFree')
          : t('redesign.usernameWho');
  const canSaveName = Boolean(trimmedName && !nameIssue && trimmedName !== username && nameKnown && !nameKnown.taken);

  const saveName = async () => {
    if (!session || !canSaveName || loadFailed) return;
    setNameError(null);
    try {
      await updateProfile(supabase, session.user.id, { username: trimmedName });
      setUsername(trimmedName);
      refreshProfile();
      setNameOpen(false);
    } catch {
      setNameError(await writeFailureMessage(session.user.id, t('validation.accountSaveFailed'), t));
    }
  };

  const sendEmailLink = async () => {
    if (!session) return;
    const next = newEmail.trim();
    if (!next || next === session.user.email) return;
    setEmailBusy(true);
    setEmailError(null);
    // Changing the sign-in email is a takeover route, so whoever holds the
    // phone proves they know the password first.
    const confirmed = await verifyCurrentPassword(session.user.email ?? '', password);
    if (!confirmed) {
      setEmailError(t('settings.wrongPassword'));
      setEmailBusy(false);
      return;
    }
    // The project asks both addresses to confirm (Secure email change), which
    // is what the text in the sheet promises.
    const { error: updateError } = await supabase.auth.updateUser(
      { email: next },
      { emailRedirectTo: authRedirectTo('/auth/confirmed') }
    );
    setEmailBusy(false);
    if (updateError) {
      setEmailError(t(authErrorKey(updateError)));
      return;
    }
    setPassword('');
    setSentTo(next);
  };

  const changePhoto = async (source: 'camera' | 'library') => {
    if (!session) return;
    setError(null);
    const uri = source === 'camera' ? await takePhoto({ square: true }) : await pickImage();
    if (!uri) return;
    setPhotoBusy(true);
    const previousUrl = avatarUrl;
    try {
      const path = `avatars/${session.user.id}-${Date.now()}.jpg`;
      const publicUrl = await uploadImageToMedia(path, uri);
      await updateProfile(supabase, session.user.id, { avatar_url: publicUrl });
      setAvatarUrl(publicUrl);
      refreshProfile();
      // A fresh path each time, so the old file would stay readable at its URL.
      const previousPath = previousUrl ? storagePathFromPublicUrl(previousUrl) : null;
      if (previousPath && previousPath !== path) {
        const { error: removeError } = await supabase.storage.from('media').remove([previousPath]);
        if (removeError) console.error('Could not delete the previous avatar', removeError);
      }
    } catch {
      setError(await writeFailureMessage(session.user.id, t('settings.photoUploadError'), t));
    } finally {
      setPhotoBusy(false);
    }
  };

  const removePhoto = async () => {
    if (!session || !avatarUrl) return;
    setError(null);
    setPhotoBusy(true);
    try {
      await updateProfile(supabase, session.user.id, { avatar_url: null });
      // storage.remove() reports failure in its result rather than throwing.
      const path = storagePathFromPublicUrl(avatarUrl);
      if (path) {
        const { error: removeError } = await supabase.storage.from('media').remove([path]);
        if (removeError) {
          console.error('Avatar file delete failed', removeError);
          setError(t('settings.avatarFileDeleteFailed'));
        }
      }
      setAvatarUrl(null);
      refreshProfile();
      setToast(t('redesign.photoRemoved'));
    } catch {
      setError(await writeFailureMessage(session.user.id, t('settings.photoRemoveError'), t));
    } finally {
      setPhotoBusy(false);
    }
  };

  // iOS will not open the camera or library while a sheet is still leaving,
  // so the hand-off waits for it to be gone (onDismissed) before acting.
  const fromSheet = (action: () => void) => handoff.handOff(() => setPhotoOpen(false), action);

  const pendingEmail = (session?.user as { new_email?: string } | undefined)?.new_email ?? null;

  const row = (label: string, value: string, onPress: () => void, sub?: string | null, first = false) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={[styles.row, { borderTopColor: first ? 'transparent' : palette.hairline }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.label, { color: palette.textMuted }]}>{label}</Text>
        <Text style={[styles.value, { color: palette.text }]} numberOfLines={1}>
          {value}
        </Text>
        {sub ? <Text style={[styles.small, { color: palette.accentText }]}>{sub}</Text> : null}
      </View>
      <ChevronRightIcon color={palette.textMuted} size={17} />
    </Pressable>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ title: t('redesign.accountDetails') }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        {loading ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.body, { color: palette.textMuted, textAlign: 'center', marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.photoBox}>
              <Pressable onPress={() => setPhotoOpen(true)} accessibilityRole="button" accessibilityLabel={t('redesign.changePhoto')}>
                <SquareAvatar url={avatarUrl} size={128} mark={markForRole(role)} letter={username?.[0]} />
                {photoBusy && (
                  <View style={styles.photoBusy}>
                    <ActivityIndicator color="#FFFFFF" />
                  </View>
                )}
              </Pressable>
              <Pressable onPress={() => setPhotoOpen(true)} accessibilityRole="button" style={styles.photoLink}>
                <Text style={[styles.link, { color: palette.tealBright }]}>{avatarUrl ? t('redesign.changePhoto') : t('redesign.addAPhoto')}</Text>
              </Pressable>
            </View>
            {error && <Text style={[styles.body, { color: palette.dangerText }]}>{error}</Text>}

            <View style={[styles.card, { backgroundColor: palette.surface }]}>
              {row(t('redesign.username'), username || '—', () => {
                setNewName(username);
                setNameState(null);
                setNameError(null);
                setNameOpen(true);
              }, null, true)}
              {row(t('redesign.email'), session?.user.email ?? '', () => {
                setNewEmail('');
                setPassword('');
                setEmailError(null);
                setSentTo(null);
                setEmailOpen(true);
              }, pendingEmail ? t('redesign.notConfirmedYet', { email: pendingEmail }) : null)}
              {row(t('redesign.password'), '••••••••', () => router.push('/settings/password' as never))}
            </View>
          </ScrollView>
        )}
      </SafeAreaView>

      {/* Photo ------------------------------------------------------------------ */}
      <Sheet visible={photoOpen} onClose={() => setPhotoOpen(false)} title={t('redesign.changePhoto')} onDismissed={handoff.onDismissed}>
        <SheetRow
          first
          icon={
            <Svg width={23} height={23} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M4 8h3l2-3h6l2 3h3v11H4z" />
              <Path d="M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" />
            </Svg>
          }
          label={t('redesign.takeAPhoto')}
          onPress={() => fromSheet(() => void changePhoto('camera'))}
        />
        <SheetRow icon={<PhotoIcon color={palette.text} />} label={t('redesign.chooseFromPhone')} onPress={() => fromSheet(() => void changePhoto('library'))} />
        {avatarUrl && (
          <SheetRow
            danger
            icon={<TrashIcon color={palette.dangerText} />}
            label={t('redesign.removePhoto')}
            onPress={() => {
              setPhotoOpen(false);
              void removePhoto();
            }}
          />
        )}
      </Sheet>

      {/* Username --------------------------------------------------------------- */}
      <Sheet visible={nameOpen} onClose={() => setNameOpen(false)} title={t('redesign.username')} form>
        <View style={{ gap: 12 }}>
          <Field label={t('redesign.newUsername')}>
            <Input
              value={newName}
              onChangeText={setNewName}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={20}
              accessibilityLabel={t('redesign.newUsername')}
            />
          </Field>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.small, { color: nameKnown?.taken || nameIssue ? palette.dangerText : nameKnown ? palette.tealBright : palette.textMuted }]}>
            {nameMessage}
          </Text>
          {nameError && <Text style={[styles.small, { color: palette.dangerText }]}>{nameError}</Text>}
          <SheetButton label={t('redesign.save')} enabled={canSaveName} onPress={saveName} />
        </View>
      </Sheet>

      {/* Email ------------------------------------------------------------------ */}
      <Sheet visible={emailOpen} onClose={() => setEmailOpen(false)} title={sentTo ? t('redesign.checkYourEmail') : t('redesign.email')} form>
        {sentTo ? (
          <View style={{ gap: 14 }}>
            <Text style={[styles.body, { color: palette.text }]}>{t('redesign.emailSentBoth', { email: sentTo })}</Text>
            <SheetButton label={t('redesign.ok')} onPress={() => setEmailOpen(false)} />
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <Field label={t('redesign.newEmail')}>
              <Input
                value={newEmail}
                onChangeText={setNewEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                accessibilityLabel={t('redesign.newEmail')}
              />
            </Field>
            {/* Not in the mockup: kept because a new sign-in address is how an account is taken over. */}
            <Field label={t('redesign.currentPassword')}>
              <PasswordField value={password} onChangeText={setPassword} accessibilityLabel={t('redesign.currentPassword')} />
            </Field>
            <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.emailBothLinks')}</Text>
            {emailError && <Text style={[styles.small, { color: palette.dangerText }]}>{emailError}</Text>}
            <SheetButton
              label={t('redesign.sendLink')}
              enabled={Boolean(newEmail.trim() && password && newEmail.trim() !== session?.user.email && !emailBusy)}
              onPress={sendEmailLink}
            />
          </View>
        )}
      </Sheet>

      <Toast message={toast} onHide={hideToast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 12, paddingHorizontal: 16, paddingBottom: 24, gap: 24 },
  photoBox: { alignItems: 'center', gap: 12 },
  photoBusy: { ...StyleSheet.absoluteFill, borderRadius: 31, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  photoLink: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: 16, fontFamily: Fonts.semibold },
  card: { borderRadius: 18, paddingLeft: 16, paddingRight: 14 },
  row: { minHeight: 72, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 },
  label: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
  value: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.semibold },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 19, fontFamily: Fonts.regular },
});
