import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';

import { BellIcon, BlockIcon, ClockIcon } from './icons';
import { Sheet, SheetButton } from './sheet';

/*
 * "Cancel this event?" (mockup: EventCancel, PrivateCancel). The database does
 * the work in cancel_event (0193): it tells everyone who liked, bookmarked or
 * was invited, takes the event off their lists, and keeps the page a week.
 *
 * guestCount switches to the private wording, where the people told are the
 * guests and only they can read the reason.
 */
export function CancelEventSheet({
  visible,
  onClose,
  onConfirm,
  removedOn,
  guestCount = null,
}: {
  visible: boolean;
  onClose: () => void;
  onConfirm: (reason: string | null) => Promise<void>;
  /** Formatted date the page goes, a week from now. */
  removedOn: string;
  guestCount?: number | null;
}) {
  const { t } = useTranslation();
  const palette = usePalette();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const isPrivate = guestCount !== null;

  const close = () => {
    onClose();
    setReason('');
    setFailed(false);
  };

  const confirm = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await onConfirm(reason.trim() || null);
      setReason('');
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const bullet = (icon: ReactNode, text: string) => (
    <View style={styles.bullet}>
      {icon}
      <Text style={[styles.body, { color: palette.text, flex: 1 }]}>{text}</Text>
    </View>
  );

  return (
    <Sheet visible={visible} onClose={close} title={t('redesign.cancelEventQ')} form>
      <View style={styles.bullets}>
        {isPrivate ? (
          <>
            {bullet(<BellIcon color={palette.textMuted} size={21} />, t('redesign.cancelGuestsNotified', { count: guestCount }))}
            {bullet(<BlockIcon color={palette.textMuted} size={21} />, t('redesign.cancelGoneFromLists'))}
            {bullet(<ClockIcon color={palette.textMuted} size={21} />, t('redesign.cancelGuestsCanOpen', { date: removedOn }))}
          </>
        ) : (
          <>
            {bullet(<BlockIcon color={palette.textMuted} size={21} />, t('redesign.cancelShowsEveryone'))}
            {bullet(<BellIcon color={palette.textMuted} size={21} />, t('redesign.cancelNotifies'))}
            {bullet(<ClockIcon color={palette.textMuted} size={21} />, t('redesign.cancelPageStays', { date: removedOn }))}
          </>
        )}
      </View>

      <Text style={[styles.label, { color: palette.text }]}>
        {t('redesign.cancelWhy')} <Text style={{ fontFamily: Fonts.regular, color: palette.textMuted }}>{t('redesign.optionalParen')}</Text>
      </Text>
      <TextInput
        value={reason}
        onChangeText={setReason}
        maxLength={500}
        multiline
        placeholder={isPrivate ? t('redesign.cancelGuestsCanRead') : t('redesign.cancelEveryoneCanRead')}
        accessibilityLabel={t('redesign.cancelWhy')}
        placeholderTextColor={palette.textMuted}
        style={[styles.note, { borderColor: palette.border, backgroundColor: palette.surfaceRaised, color: palette.text }]}
      />
      <Text style={[styles.hint, { color: palette.textMuted }]}>{t('redesign.cancelNoUndo')}</Text>
      {failed && <Text style={[styles.body, { color: palette.dangerText, marginBottom: 10 }]}>{t('common.somethingWentWrong')}</Text>}
      <View style={{ gap: 9 }}>
        <SheetButton tone="danger" label={t('redesign.cancelEvent')} enabled={!busy} onPress={confirm} />
        <SheetButton tone="quiet" label={t('redesign.keepEvent')} onPress={close} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  bullets: { gap: 12, marginTop: 2, marginBottom: 18 },
  bullet: { flexDirection: 'row', gap: 13 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  label: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold, marginBottom: 9 },
  note: {
    height: 76,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 13,
    fontSize: 16,
    lineHeight: 23,
    fontFamily: Fonts.regular,
    textAlignVertical: 'top',
  },
  hint: { marginVertical: 14, fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
});
