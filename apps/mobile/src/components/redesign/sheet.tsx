import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';

import { CloseIcon } from './icons';

/*
 * The redesign's bottom sheet and centred dialog (mockup: every menu on the
 * place page, the remove and report sheets, "Remove your name?").
 *
 * One component so every sheet in the app has the same scrim, corners,
 * grabber, title row and close button.
 *
 * iOS lands a second Modal *behind* one that is still on screen, so opening
 * one sheet from another must wait for the first to be gone (see the
 * ios-two-modals note). useSheetHandoff does that: close, then open the next
 * from onDismiss on iOS, at once on Android, which has no such bug and no
 * onDismiss.
 */

export function useSheetHandoff() {
  const next = useRef<(() => void) | null>(null);
  return {
    /** Close the current sheet with `close`, then run `then` once it is gone. */
    handOff(close: () => void, then: () => void) {
      if (Platform.OS === 'ios') {
        next.current = then;
        close();
      } else {
        close();
        then();
      }
    },
    /** Pass to the closing sheet's onDismissed. */
    onDismissed() {
      const run = next.current;
      next.current = null;
      run?.();
    },
  };
}

type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** iOS only: fires once the sheet has finished leaving. */
  onDismissed?: () => void;
  /** For sheets with text fields: lifts above the keyboard and scrolls. */
  form?: boolean;
  /**
   * Drawn inside the current window instead of as a Modal of its own: for a
   * sheet opened over something that is already a Modal (the photo viewer),
   * where a second Modal would land behind the first on iOS.
   */
  inline?: boolean;
  /** Drawn in place of the title text, beside the close button (the badge sheet's picture and name). */
  header?: ReactNode;
};

export function Sheet({ visible, onClose, title, children, onDismissed, form, inline, header }: SheetProps) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();

  const body = (
    <View
      accessibilityViewIsModal
      accessibilityLabel={title}
      style={[styles.sheet, { backgroundColor: palette.surface, paddingBottom: 24 + insets.bottom }]}>
      <View style={[styles.grabber, { backgroundColor: palette.borderStrong }]} />
      <View style={[styles.titleRow, header ? styles.titleRowCustom : null]}>
        {header ?? (
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]} numberOfLines={2}>
            {title}
          </Text>
        )}
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('redesign.close')}
          style={[styles.close, { backgroundColor: palette.surfaceMuted }]}>
          <CloseIcon color={palette.text} />
        </Pressable>
      </View>
      {form ? (
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
          {children}
        </ScrollView>
      ) : (
        children
      )}
    </View>
  );

  if (inline) {
    if (!visible) return null;
    return (
      <View style={[StyleSheet.absoluteFill, styles.backdrop, { backgroundColor: palette.sheetScrim }]}>
        <Pressable style={styles.tapOut} onPress={onClose} accessibilityLabel={t('redesign.close')} />
        {body}
      </View>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onDismiss={onDismissed}>
      {/*
        Padding on Android too. It used to rely on the window shrinking for the
        keyboard, which stopped happening when SDK 58 made the app draw
        edge-to-edge — and a Modal is its own window anyway — so on the first
        test build the keyboard covered every sheet's text field (New list,
        Add friend).
      */}
      <KeyboardAvoidingView style={[styles.backdrop, { backgroundColor: palette.sheetScrim }]} behavior="padding">
        <Pressable style={styles.tapOut} onPress={onClose} accessibilityLabel={t('redesign.close')} />
        {body}
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** One action in a sheet: icon, label, and an optional lock for what a restricted account cannot do. */
export function SheetRow({
  icon,
  label,
  onPress,
  first,
  danger,
  locked,
  trailing,
  detail,
}: {
  icon?: ReactNode;
  label: string;
  onPress: () => void;
  first?: boolean;
  danger?: boolean;
  locked?: boolean;
  trailing?: ReactNode;
  /** A quieter second line under the label. */
  detail?: string;
}) {
  const palette = usePalette();
  const color = locked ? palette.textMuted : danger ? palette.dangerText : palette.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.row, detail ? styles.rowTwoLines : null, { borderTopColor: first ? 'transparent' : palette.hairline }]}>
      {icon}
      {detail ? (
        // The label must not take flex: 1 here — in a column it stretched to the
        // row's full height and pushed the second line to the bottom (owner, 12-26).
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.rowText, { flex: 0, lineHeight: 21, color }]}>{label}</Text>
          <Text style={[styles.rowDetail, { color: palette.textMuted }]}>{detail}</Text>
        </View>
      ) : (
        <Text style={[styles.rowText, { color }]}>{label}</Text>
      )}
      {trailing}
    </Pressable>
  );
}

/** "Admin", "Ambassador", "Admins and ambassadors": who the rows below are for. */
export function SheetSection({ label }: { label: string }) {
  const palette = usePalette();
  return <Text style={[styles.section, { color: palette.textMuted }]}>{label}</Text>;
}

/** A choice in a radio group ("Why?" when removing, a report reason). */
export function RadioRow({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      style={[
        styles.radio,
        { borderColor: selected ? palette.teal : palette.border, backgroundColor: palette.surfaceRaised },
      ]}>
      <View
        style={[
          styles.ring,
          selected ? { borderWidth: 7, borderColor: palette.teal } : { borderWidth: 2, borderColor: palette.textMuted },
        ]}
      />
      <Text style={[styles.radioText, { color: palette.text }]}>{label}</Text>
    </Pressable>
  );
}

/** The full-width button at the foot of a sheet. Grey and inert until it can be pressed. */
export function SheetButton({
  label,
  onPress,
  enabled = true,
  tone = 'primary',
  compact,
}: {
  label: string;
  onPress: () => void;
  enabled?: boolean;
  /** quiet: the grey second button, e.g. "Keep event" under a danger one. */
  tone?: 'primary' | 'danger' | 'quiet';
  /** The 46 px pair of buttons inside a card (mockup: AdminFeedback, AdminBans). */
  compact?: boolean;
}) {
  const palette = usePalette();
  const bg = !enabled || tone === 'quiet' ? palette.surfaceMuted : tone === 'danger' ? palette.danger : palette.teal;
  const fg = !enabled ? palette.textMuted : tone === 'quiet' ? palette.text : '#FFFFFF';
  return (
    <Pressable
      onPress={enabled ? onPress : undefined}
      accessibilityRole="button"
      accessibilityState={{ disabled: !enabled }}
      style={[styles.button, compact && styles.buttonCompact, { backgroundColor: bg }]}>
      <Text style={[styles.buttonText, compact && { fontSize: 15 }, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

/** A centred question with a confirm and a cancel ("Remove your name?"). */
export function ConfirmDialog({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  tone = 'danger',
  icon,
}: {
  visible: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  tone?: 'danger' | 'primary';
  icon?: ReactNode;
}) {
  const palette = usePalette();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={[styles.dialogBackdrop, { backgroundColor: palette.dialogScrim }]}>
        <View accessibilityRole="alert" style={[styles.dialog, { backgroundColor: palette.dialog }]}>
          {icon ? <View style={styles.dialogIcon}>{icon}</View> : null}
          <Text style={[styles.dialogTitle, { color: palette.text }]}>{title}</Text>
          <Text style={[styles.dialogBody, { color: palette.textFaint }]}>{body}</Text>
          <Pressable
            onPress={onConfirm}
            accessibilityRole="button"
            style={[styles.dialogButton, { backgroundColor: tone === 'danger' ? palette.danger : palette.teal }]}>
            <Text style={[styles.buttonText, { color: '#FFFFFF' }]}>{confirmLabel}</Text>
          </Pressable>
          {cancelLabel ? (
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              style={[styles.dialogButton, { marginTop: 9, backgroundColor: palette.border }]}>
              <Text style={[styles.buttonText, { color: palette.text }]}>{cancelLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end' },
  tapOut: { flex: 1 },
  sheet: {
    maxHeight: '92%',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingTop: 10,
    paddingHorizontal: 16,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 10,
    paddingBottom: 8,
  },
  titleRowCustom: { alignItems: 'flex-start', paddingTop: 12, paddingBottom: 18 },
  title: { flex: 1, fontSize: 20, lineHeight: 26, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  row: {
    height: 56,
    paddingHorizontal: 4,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 15,
  },
  // Two lines get the mockup's 66 (ListMore) instead of a one-line row's 56.
  rowTwoLines: { height: undefined, minHeight: 66, paddingVertical: 8 },
  rowText: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  section: { marginTop: 14, marginBottom: 2, fontSize: 13, lineHeight: 18, fontFamily: Fonts.semibold },
  radio: {
    height: 52,
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  ring: { width: 22, height: 22, borderRadius: 11 },
  radioText: { fontSize: 16, fontFamily: Fonts.medium },
  button: { height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttonCompact: { height: 46, borderRadius: 13 },
  rowDetail: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  buttonText: { fontSize: 16, fontFamily: Fonts.semibold },
  dialogBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  dialog: { width: '100%', borderRadius: 22, paddingTop: 24, paddingHorizontal: 20, paddingBottom: 20 },
  dialogIcon: { alignItems: 'center', marginBottom: 12 },
  dialogTitle: { textAlign: 'center', fontSize: 20, lineHeight: 27, fontFamily: Fonts.bold },
  dialogBody: { textAlign: 'center', marginTop: 8, marginBottom: 20, fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  dialogButton: { height: 50, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
