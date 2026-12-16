import {
  deleteShare,
  fetchEventGuests,
  inviteCohost,
  leavePrivateEvent,
  removeCohost,
  respondToCohostInvite,
  setGuestListVisible,
  setGuestsCanInvite,
  type EventGuest,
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

export type EventRole = 'host' | 'cohost' | 'guest';

/**
 * Where a private event's reviews would be: who is invited, and the means to
 * change it (owner's design, 2026-12-16).
 *
 * Everything shown comes from event_guests() (0171, 0173, 0176), which
 * already decides what this viewer may see — the host and co-hosts get
 * everyone, a guest gets the names only when the host has allowed it, never
 * anyone either of them has blocked. So this component draws what it is given
 * and makes no privacy decision of its own; a button it shows that the
 * database would refuse is a bug here, not a hole.
 *
 * Three views:
 *   host    — everyone, Remove, Make co-host, and both switches;
 *   co-host — everyone, Remove on ordinary guests, Leave;
 *   guest   — who invited them, the list or a count, Leave, and the co-host
 *             question if the host has asked it.
 *
 * Inviting itself is the existing share sheet, opened by the parent through
 * onInvite: an invitation to a private event *is* a share. refreshKey is bumped
 * by the parent after one is sent, so the new guest appears. onRole tells the
 * parent who this viewer is, so it can offer Edit to a co-host.
 */
export function EventGuests({
  locationId,
  userId,
  refreshKey,
  onInvite,
  onLeft,
  onRole,
}: {
  locationId: string;
  userId: string;
  refreshKey: number;
  onInvite: () => void;
  onLeft: () => void;
  onRole?: (role: EventRole | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const [data, setData] = useState<EventGuestsData | null>(null);
  // When the list was read: "is the publish date still ahead?" is asked of
  // this, because a render may not read the clock.
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);

  const load = useCallback(() => {
    fetchEventGuests(supabase, locationId)
      .then((result) => {
        setData(result);
        setLoadedAt(Date.now());
        setLoadFailed(false);
        onRole?.(result ? (result.isHost ? 'host' : result.isCohost ? 'cohost' : 'guest') : null);
      })
      .catch((err) => {
        // Not an empty list: "nobody is invited" is a claim the host would act on.
        console.error('Failed to load the guest list', err);
        setLoadFailed(true);
      });
  }, [locationId, onRole]);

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
  const nameOf = (guest: EventGuest) => guest.username ?? t('guests.someone');
  const hostName = data.host?.username ?? t('guests.someone');

  /** Runs one write, then reloads, so the screen shows what the database now holds. */
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setActionFailed(false);
    try {
      await action();
    } catch (err) {
      console.error('Guest list action failed', err);
      setActionFailed(true);
    } finally {
      setBusy(false);
      load();
    }
  };

  // The host's two switches. Optimistic, and reloaded either way so the
  // switch never shows a setting the database refused.
  const handleToggle = (setting: 'guestsSeeList' | 'guestsCanInvite', value: boolean) => {
    setData({ ...data, [setting]: value });
    return run(() =>
      setting === 'guestsSeeList'
        ? setGuestListVisible(supabase, locationId, value)
        : setGuestsCanInvite(supabase, locationId, value)
    );
  };

  const handleRemove = async (guest: EventGuest) => {
    const confirmed = await confirmAsync(
      t('guests.removeTitle'),
      t('guests.removeBody', { name: nameOf(guest) }),
      t('common.remove')
    );
    if (confirmed) await run(() => deleteShare(supabase, guest.shareId!));
  };

  const handleMakeCohost = async (guest: EventGuest) => {
    const confirmed = await confirmAsync(
      t('guests.makeCohostTitle', { name: nameOf(guest) }),
      t('guests.makeCohostBody', { name: nameOf(guest) }),
      t('guests.ask')
    );
    if (confirmed) await run(() => inviteCohost(supabase, guest.cohostShareId!));
  };

  const handleRemoveCohost = async (guest: EventGuest) => {
    const confirmed = await confirmAsync(
      t('guests.removeCohostTitle', { name: nameOf(guest) }),
      t('guests.removeCohostBody', { name: nameOf(guest) }),
      t('guests.removeCohost')
    );
    if (confirmed) await run(() => removeCohost(supabase, guest.cohostShareId!));
  };

  const handleAnswer = (accept: boolean) => run(() => respondToCohostInvite(supabase, locationId, accept));

  const handleLeave = async () => {
    const confirmed = await confirmAsync(t('guests.leaveTitle'), t('guests.leaveBody'), t('guests.leave'));
    if (!confirmed) return;
    setBusy(true);
    try {
      await leavePrivateEvent(supabase, locationId, userId);
      onLeft();
    } catch (err) {
      console.error('Failed to leave the event', err);
      setActionFailed(true);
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

  const failedNote = actionFailed && (
    <ThemedText type="small" style={styles.danger}>
      {t('common.somethingWentWrong')}
    </ThemedText>
  );

  const leaveButton = (
    <Pressable style={styles.leaveButton} onPress={handleLeave} disabled={busy}>
      <ThemedText type="smallBold" style={styles.danger}>
        {t('guests.leave')}
      </ThemedText>
    </Pressable>
  );

  const cohostLabel = (guest: EventGuest) =>
    guest.cohost === 'accepted' ? (
      <ThemedText type="smallBold" style={styles.accent}>
        {t('guests.cohost')}
      </ThemedText>
    ) : guest.cohost === 'invited' ? (
      <ThemedText type="small" themeColor="textSecondary">
        {t('guests.cohostAsked')}
      </ThemedText>
    ) : null;

  /* ------------------------------------------------------ host and co-host -- */
  if (data.isHost || data.isCohost) {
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

        {data.isCohost && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('guests.cohostingNote', { host: hostName })}
          </ThemedText>
        )}

        {/* Said once for the whole list rather than on every row. */}
        {waiting && (
          <ThemedText type="small" themeColor="textSecondary">
            {t('guests.heldNote', { date: dateText(data.publishAt) })}
          </ThemedText>
        )}
        {failedNote}

        {guests.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('guests.noneYet')}
          </ThemedText>
        ) : (
          <View style={styles.list}>
            {guests.map((guest) => (
              <View key={guest.userId} style={[styles.row, { borderColor: theme.fieldBorder }]}>
                <View style={styles.rowText}>
                  <ThemedText type="default">
                    {guest.userId === userId ? t('guests.you') : nameOf(guest)}
                  </ThemedText>
                  {cohostLabel(guest)}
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
                <View style={styles.rowActions}>
                  {/* cohostShareId only comes to the host: choosing co-hosts is theirs alone. */}
                  {guest.cohostShareId &&
                    (guest.cohost ? (
                      <Pressable onPress={() => handleRemoveCohost(guest)} hitSlop={8} disabled={busy}>
                        <ThemedText type="smallBold" themeColor="textSecondary">
                          {t('guests.removeCohost')}
                        </ThemedText>
                      </Pressable>
                    ) : (
                      <Pressable onPress={() => handleMakeCohost(guest)} hitSlop={8} disabled={busy}>
                        <ThemedText type="smallBold" style={styles.accent}>
                          {t('guests.makeCohost')}
                        </ThemedText>
                      </Pressable>
                    ))}
                  {guest.shareId && (
                    <Pressable onPress={() => handleRemove(guest)} hitSlop={8} disabled={busy}>
                      <ThemedText type="smallBold" style={styles.danger}>
                        {t('common.remove')}
                      </ThemedText>
                    </Pressable>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}

        {data.isHost ? (
          <>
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
          </>
        ) : (
          leaveButton
        )}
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

      {data.myCohost === 'invited' && (
        <View style={[styles.askCard, { borderColor: theme.fieldBorder }]}>
          <ThemedText type="default" style={styles.askTitle}>
            {t('guests.cohostAskTitle', { name: hostName })}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {t('guests.cohostAskBody')}
          </ThemedText>
          <View style={styles.askActions}>
            <Pressable style={styles.acceptButton} onPress={() => handleAnswer(true)} disabled={busy}>
              <ThemedText type="smallBold" style={styles.inviteButtonText}>
                {t('guests.accept')}
              </ThemedText>
            </Pressable>
            <Pressable
              style={[styles.declineButton, { borderColor: theme.fieldBorder }]}
              onPress={() => handleAnswer(false)}
              disabled={busy}>
              <ThemedText type="smallBold">{t('guests.decline')}</ThemedText>
            </Pressable>
            {busy && <ActivityIndicator />}
          </View>
        </View>
      )}
      {failedNote}

      <ThemedText type="default">
        {t('guests.invitedBy', { name: data.invitedBy ?? hostName })}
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
                <View style={styles.rowText}>
                  <ThemedText type="default">
                    {guest.userId === userId ? t('guests.you') : nameOf(guest)}
                  </ThemedText>
                  {cohostLabel(guest)}
                </View>
              </View>
            ))}
          </View>
        </>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          {others === 0 ? t('guests.onlyYou') : t('guests.youAndOthers', { count: others })}
        </ThemedText>
      )}

      {leaveButton}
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
  rowActions: {
    alignItems: 'flex-end',
    gap: Spacing.two,
  },
  accent: {
    color: '#14747A',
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
  askCard: {
    gap: Spacing.one,
    borderWidth: 1,
    borderRadius: Spacing.two,
    padding: Spacing.three,
  },
  askTitle: {
    fontWeight: '600',
  },
  askActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  acceptButton: {
    backgroundColor: '#14747A',
    borderRadius: Spacing.five,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  declineButton: {
    borderWidth: 1,
    borderRadius: Spacing.five,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  leaveButton: {
    alignSelf: 'flex-start',
    marginTop: Spacing.two,
  },
  danger: {
    color: '#E05252',
  },
});
