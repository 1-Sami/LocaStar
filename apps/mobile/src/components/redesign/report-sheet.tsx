import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';

import { RadioRow, Sheet, SheetButton } from './sheet';

/*
 * Reporting a place, an event, a review, a photo or a list (mockup: the report
 * sheet on Place; owner's notes, 2026-12-25). Three reasons: "Spam" and
 * "added twice" are gone, and "Other" stays but must be explained.
 *
 * The stored reason is the English phrase, as reports have always been
 * stored, so the admin screens read old and new reports alike.
 */

export const REPORT_REASONS = ['Wrong information', 'Inappropriate content', 'Other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

const REASON_KEYS: Record<ReportReason, string> = {
  'Wrong information': 'redesign.reasonWrongInformation',
  'Inappropriate content': 'redesign.reasonInappropriate',
  Other: 'redesign.reason_other',
};

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  onSubmit: (reason: ReportReason, details: string | null) => Promise<void>;
  /** The photo or photos being reported, so nobody has to describe them from memory. */
  children?: ReactNode;
  onDismissed?: () => void;
};

export function ReportSheet({ visible, title, onClose, onSubmit, children, onDismissed }: Props) {
  const palette = usePalette();
  const { t } = useTranslation();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);

  const close = () => {
    onClose();
    // Reset after closing, so the next report starts clean.
    setReason(null);
    setDetails('');
    setSent(false);
    setFailed(false);
  };

  const placeholder =
    reason === 'Wrong information'
      ? t('redesign.whatIsWrong')
      : reason === 'Other'
        ? t('redesign.writeWhy')
        : t('redesign.anythingElse');
  const ready = Boolean(reason) && (reason !== 'Other' || details.trim().length > 0) && !sending;

  const submit = async () => {
    if (!reason) return;
    setSending(true);
    setFailed(false);
    try {
      await onSubmit(reason, details.trim() || null);
      setSent(true);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={close} title={sent ? t('redesign.reportSent') : title} onDismissed={onDismissed} form>
      {sent ? (
        <View style={{ gap: 16 }}>
          <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.reportThanks')}</Text>
          <SheetButton label={t('redesign.done')} onPress={close} />
        </View>
      ) : (
        <View style={{ gap: 9 }}>
          {children}
          <View accessibilityRole="radiogroup" accessibilityLabel={t('redesign.chooseReason')} style={{ gap: 9 }}>
            {REPORT_REASONS.map((value) => (
              <RadioRow key={value} label={t(REASON_KEYS[value])} selected={reason === value} onPress={() => setReason(value)} />
            ))}
          </View>
          <TextInput
            value={details}
            onChangeText={setDetails}
            placeholder={placeholder}
            accessibilityLabel={placeholder}
            placeholderTextColor={palette.textMuted}
            multiline
            style={[styles.note, { borderColor: palette.border, backgroundColor: palette.surfaceRaised, color: palette.text }]}
          />
          {failed && <Text style={[styles.body, { color: palette.dangerText }]}>{t('redesign.reportFailed')}</Text>}
          <View style={{ marginTop: 7 }}>
            <SheetButton label={t('redesign.submitReport')} enabled={ready} onPress={submit} />
          </View>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  note: {
    height: 96,
    marginTop: 5,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 13,
    fontSize: 16,
    lineHeight: 23,
    fontFamily: Fonts.regular,
    textAlignVertical: 'top',
  },
});
