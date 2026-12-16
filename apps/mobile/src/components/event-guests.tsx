import {
  deleteShare,
  fetchEventGuests,
  leavePrivateEvent,
  setGuestListVisible,
  setGuestsCanInvite,
  type EventGuests as EventGuestsData,
} from '@locastar/shared';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Colors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { confirmAsync } from '@/lib/confirm';
import { supabase } from '@/lib/supabase';

/**
 * Where a private event's reviews would be: who is invited, and the means to
 * change it (owner's design, 2026-12-16).
 *
 * Everything shown comes from event_guests() (0171), which already decides
 * what this viewer may see — the host gets everyone, a guest gets the names
 * only when the host has allowed it, never anyone either of them has
 * blocked. So this component draws what it is given and makes no privacy
 * decision of its own.
 *
 * Inviting itself is the existing share sheet, opened by the parent through
 * onInvite: an invitation to a private event *is* a share. refreshKey is bumped
 * by the parent after one is sent, so the new guest appears.
 */
export function EventGuests({
  locationId,
  userId,
  refreshKey,
  onInvite,
  onLeft,
}: {
  locationId: string;
  userId: string;
  refreshKey: number;
  onInvite: () => void;
  onLeft: () => void;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const [data, setData] = useState<EventGuestsData | null>(null);
  // When the list was read: "is the publish date still ahead?" is asked of
  // this, because a render may not read the clock.
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    fetchEventGuests(supabase, locationId)
      .then((result) => {
        setData(result);
        setLoadedAt(Date.now());
        setLoadFailed(false);
      })
      .catch((err) => {
        // Not an empty list: "nobody is invited" is a claim the host would act on.
        console.error('Failed to load the guest list', err);
        setLoadFailed(true);
      });
  }, [locationId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (loadFailed) {
    return (
      <View style={styles.section}>
        <ThemedText type="subtitle" style={styles.title}>
          {t('guests.title')}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {t('common.somethingWentWrong')}
        </ThemedText>
      </View>
    );
  }
  if (!data) {
    return <ActivityIndicator style={styles.loading} />;
  }

  const dateText = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'long' }) : '';

  // The host's two switches. Optimistic, and reloaded on failure so the
  // switch never shows a setting the database refused.
  const handleToggle = async (setting: 'guestsSeeList' | 'guestsCanInvite', value: boolean) => {
    setBusy(true);
    setData({ ...data, [setting]: value });
    try {
      if (setting === 'guestsSeeList') await setGuestListVisible(supabase, locationId, value);
      else await setGuestsCanInvite(supabase, locationId, value);
    } catch (err) {
      console.error('Failed to change a guest setting', err);
      load();
    } finally {
      setBusy(false);
    }
  };

  const inviteButton = (
    <Pressable style={styles.inviteButton} onPress={onInvite} disabled={busy}>
      <Ionicons name="person-add-outline" size={16} color="#FFFFFF" />
      <ThemedText type="smallBold" style={styles.inviteButtonText}>
        {t('guests.invite')}
      </ThemedText>
    </Pressable>
  );

  const handleRemove = async (shareId: string, username: string | null) => {
    const confirmed = await confirmAsync(
      t('guests.removeTitle'),
      t('guests.removeBody', { name: username ?? t('guests.someone') }),
      t('common.remove')
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      await deleteShare(supabase, shareId);
    } catch (err) {
      console.error('Failed to remove a guest', err);
    } finally {
      setBusy(false);
      load();
    }
  };

  const handleLeave = async () => {
    const confirmed = await confirmAsync(t('guests.leaveTitle'), t('guests.leaveBody'), t('guests.leave'));
    if (!confirmed) return;
    setBusy(true);
    try {
      await leavePrivateEvent(supabase, locationId, userId);
      onLeft();
    } catch (err) {
      console.error('Failed to leave the event', err);
      setBusy(false);
    }
  };

  /* ----------------------------------------------------------------- host -- */
  if (data.isHost) {
    const guests = data.guests ?? [];
    const waiting = data.publishAt && new Date(data.publishAt).getTime() > loadedAt;
    return (
      <View style={styles.section}>
        <View style={styles.headerRow}>
          <ThemedText type="subtitle" style={styles.title}>
            {t('guests.invitedCount', { count: guests.length })}
          </ThemedText>
          {inviteButton}
        </View>

        {/* Said once for the whole list rather than on every row. */}
        {waiting && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('guests.heldNote', { date: dateText(data.publishAt) })}
          </ThemedText>
        )}

        {guests.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('guests.noneYet')}
          </ThemedText>
        ) : (
          <View style={styles.list}>
            {guests.map((guest) => (
              <View key={guest.userId} style={[styles.row, { borderColor: theme.fieldBorder }]}>
                <View style={styles.rowText}>
                  <ThemedText type="default">{guest.username ?? t('guests.someone')}</ThemedText>
                  {guest.invitedBy && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('guests.invitedBy', { name: guest.invitedBy })}
                    </ThemedText>
                  )}
                  {guest.held && (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('guests.goesOut', { date: dateText(data.publishAt) })}
                    </ThemedText>
                  )}
                </View>
                {guest.shareId && (
                  <Pressable onPress={() => handleRemove(guest.shareId!, guest.username)} hitSlop={8} disabled={busy}>
                    <ThemedText type="smallBold" style={styles.danger}>
                      {t('common.remove')}
                    </ThemedText>
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        )}

        <View style={[styles.switchRow, { borderColor: theme.fieldBorder }]}>
          <View style={styles.rowText}>
            <ThemedText type="default">{t('guests.showListLabel')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {data.guestsSeeList ? t('guests.showListOn') : t('guests.showListOff')}
            </ThemedText>
          </View>
          <Switch
            value={data.guestsSeeList}
            onValueChange={(value) => handleToggle('guestsSeeList', value)}
            disabled={busy}
            trackColor={{ true: Colors.light.primary }}
          />
        </View>
        <View style={styles.switchRowPlain}>
          <View style={styles.rowText}>
            <ThemedText type="default">{t('guests.canInviteLabel')}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {data.guestsCanInvite ? t('guests.canInviteOn') : t('guests.canInviteOff')}
            </ThemedText>
          </View>
          <Switch
            value={data.guestsCanInvite}
            onValueChange={(value) => handleToggle('guestsCanInvite', value)}
            disabled={busy}
            trackColor={{ true: Colors.light.primary }}
          />
        </View>
      </View>
    );
  }

  /* ---------------------------------------------------------------- guest -- */
  const others = Math.max(0, data.count - 1);
  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <ThemedText type="subtitle" style={styles.title}>
          {t('guests.title')}
        </ThemedText>
        {/* Only offered when the host allows it; the database refuses otherwise anyway. */}
        {data.guestsCanInvite && inviteButton}
      </View>
      <ThemedText type="default">
        {t('guests.invitedBy', { name: data.invitedBy ?? data.host?.username ?? t('guests.someone') })}
      </ThemedText>
      {data.guestsCanInvite && (
        <ThemedText type="small" themeColor="textSecondary">
          {t('guests.youCanInvite')}
        </ThemedText>
      )}

      {data.guests ? (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            {t('guests.hostSharesList')}
          </ThemedText>
          <View style={styles.list}>
            {data.guests.map((guest) => (
              <View key={guest.userId} style={[styles.row, { borderColor: theme.fieldBorder }]}>
                <ThemedText type="default">
                  {guest.userId === userId ? t('guests.you') : (guest.username ?? t('guests.someone'))}
                </ThemedText>
              </View>
            ))}
          </View>
        </>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          {others === 0 ? t('guests.onlyYou') : t('guests.youAndOthers', { count: others })}
        </ThemedText>
      )}

      <Pressable style={styles.leaveButton} onPress={handleLeave} disabled={busy}>
        <ThemedText type="smallBold" style={styles.danger}>
          {t('guests.leave')}
        </ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    marginVertical: Spacing.four,
  },
  section: {
    gap: Spacing.two,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  title: {
    fontSize: 20,
    lineHeight: 26,
  },
  inviteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    backgroundColor: '#14747A',
    borderRadius: Spacing.five,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  inviteButtonText: {
    color: '#FFFFFF',
  },
  list: {
    gap: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderTopWidth: 1,
    paddingTop: Spacing.three,
    marginTop: Spacing.two,
  },
  switchRowPlain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  leaveButton: {
    alignSelf: 'flex-start',
    marginTop: Spacing.two,
  },
  danger: {
    color: '#E05252',
  },
});
