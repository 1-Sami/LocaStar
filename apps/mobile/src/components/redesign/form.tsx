import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useThemeMode } from '@/lib/theme-mode-context';

import { CalendarIcon, CheckIcon, ChevronDownIcon, ChevronUpIcon } from './icons';

/*
 * The pieces every redesigned form is built from (mockup: AddPlace, AddEvent,
 * AddPrivate and their Edit twins): a label over its field, 50-high fields,
 * pill toggles, Yes/No pairs, a radio card, a fold, a switch row.
 */

/** A field's label, with an optional "?" that unfolds a sentence of help under it. */
export function Field({
  label,
  help,
  optional,
  children,
}: {
  label: string;
  help?: string;
  /** "(optional)" after the label, in grey (mockup: PlaceReview). */
  optional?: boolean;
  children: ReactNode;
}) {
  const palette = usePalette();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: palette.text }]}>
          {label}
          {optional ? <Text style={{ fontFamily: Fonts.regular, color: palette.textMuted }}> {t('redesign.optionalParen')}</Text> : null}
        </Text>
        {help ? (
          <Pressable
            onPress={() => setOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={t('redesign.aboutField', { field: label })}
            hitSlop={8}
            style={styles.helpButton}>
            <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={palette.textMuted} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
              <Circle cx={12} cy={12} r={9} />
              <Path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.2-2.4 3.7M12 17.2h.01" />
            </Svg>
          </Pressable>
        ) : null}
      </View>
      {open && help ? <Text style={[styles.help, { color: palette.textMuted }]}>{help}</Text> : null}
      {children}
    </View>
  );
}

/** The 50-high text field; `multiline` makes it the 96-high box. */
export function Input({ multiline, style, ...props }: TextInputProps) {
  const palette = usePalette();
  return (
    <TextInput
      {...props}
      multiline={multiline}
      placeholderTextColor={palette.textMuted}
      style={[
        styles.input,
        multiline && styles.inputMulti,
        { borderColor: palette.border, backgroundColor: palette.surfaceRaised, color: palette.text },
        style,
      ]}
    />
  );
}

/** A password box with a show/hide eye; autofill-friendly content types. */
export function PasswordField({
  value,
  onChangeText,
  placeholder,
  isNew,
  accessibilityLabel,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  /** A new password rather than the current one: tells the password manager which. */
  isNew?: boolean;
  accessibilityLabel: string;
}) {
  const palette = usePalette();
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  return (
    <View style={[styles.input, styles.pick, { borderColor: palette.border, backgroundColor: palette.surfaceRaised }]}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={palette.textMuted}
        secureTextEntry={!shown}
        autoCapitalize="none"
        autoCorrect={false}
        textContentType={isNew ? 'newPassword' : 'password'}
        autoComplete={isNew ? 'new-password' : 'current-password'}
        accessibilityLabel={accessibilityLabel}
        style={[styles.pickText, { color: palette.text, minHeight: 48 }]}
      />
      <Pressable
        onPress={() => setShown((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={shown ? t('redesign.hidePassword') : t('redesign.showPassword')}
        hitSlop={8}>
        <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={palette.textMuted} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
          <Circle cx={12} cy={12} r={3} />
          {shown ? null : <Path d="M4 20L20 4" />}
        </Svg>
      </Pressable>
    </View>
  );
}

/** A field-shaped button that opens a picker (category, date). */
export function PickButton({
  value,
  placeholder,
  onPress,
  leading,
  trailing,
  accessibilityLabel,
}: {
  value: string | null;
  placeholder: string;
  onPress: () => void;
  leading?: ReactNode;
  trailing?: ReactNode;
  accessibilityLabel?: string;
}) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[styles.input, styles.pick, { borderColor: palette.border, backgroundColor: palette.surfaceRaised }]}>
      {leading}
      <Text style={[styles.pickText, { color: value ? palette.text : palette.textMuted }]} numberOfLines={1}>
        {value ?? placeholder}
      </Text>
      {trailing}
    </Pressable>
  );
}

/** Summer / Winter / Free / Paid: a 44-high pill that is on or off. */
export function Pill({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[styles.pill, { borderColor: on ? palette.teal : palette.border, backgroundColor: on ? palette.teal : 'transparent' }]}>
      <Text style={[styles.pillText, { color: on ? '#FFFFFF' : palette.text }]}>{label}</Text>
    </Pressable>
  );
}

/** A question answered Yes or No; null until it is answered. */
export function YesNo({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean | null;
  onChange: (value: boolean) => void;
}) {
  const palette = usePalette();
  const { t } = useTranslation();
  const choice = (v: boolean, text: string) => {
    const on = value === v;
    return (
      <Pressable
        onPress={() => onChange(v)}
        accessibilityRole="radio"
        accessibilityState={{ checked: on }}
        style={[styles.yesNo, { borderColor: on ? palette.teal : palette.border, backgroundColor: on ? palette.teal : 'transparent' }]}>
        <Text style={[styles.pillText, { fontSize: 15, color: on ? '#FFFFFF' : palette.text }]}>{text}</Text>
      </Pressable>
    );
  };
  return (
    <Field label={label}>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.pair}>
        {choice(true, t('redesign.yes'))}
        {choice(false, t('redesign.no'))}
      </View>
    </Field>
  );
}

/** One choice in "Add it as": a tile, a name and what it is. */
export function RadioCard({
  title,
  subtitle,
  tile,
  on,
  onPress,
}: {
  title: string;
  subtitle: string;
  tile: ReactNode;
  on: boolean;
  onPress: () => void;
}) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      style={[styles.radioCard, { borderColor: on ? palette.teal : palette.border, backgroundColor: palette.surfaceRaised }]}>
      {tile}
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[styles.radioTitle, { color: palette.text }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.radioSub, { color: palette.textMuted }]}>{subtitle}</Text>
      </View>
      <View
        style={[
          styles.ring,
          on ? { borderWidth: 7, borderColor: palette.teal } : { borderWidth: 2, borderColor: palette.textMuted },
        ]}
      />
    </Pressable>
  );
}

/** "Add more details": a card that opens to show the optional fields. */
export function Fold({
  title,
  subtitle,
  open,
  onToggle,
  children,
}: {
  title: string;
  subtitle: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const palette = usePalette();
  return (
    <View style={[styles.fold, { backgroundColor: palette.surface }]}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.foldHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.radioTitle, { color: palette.text }]}>{title}</Text>
          <Text style={[styles.foldSub, { color: palette.textMuted }]}>{subtitle}</Text>
        </View>
        {open ? <ChevronUpIcon color={palette.tealBright} size={22} /> : <ChevronDownIcon color={palette.tealBright} size={22} />}
      </Pressable>
      {open ? <View style={styles.foldBody}>{children}</View> : null}
    </View>
  );
}

/** A setting that is on or off, with a line saying what that means. */
export function SwitchRow({
  label,
  detail,
  value,
  onChange,
  medium,
  card,
}: {
  label: string;
  detail?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  /** A 72-high row inside a grouped card (mockup: AddPrivate's Guests). */
  card?: boolean;
  /** The lighter label settings lists use (mockup: SettingsNotifications). */
  medium?: boolean;
}) {
  const palette = usePalette();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      style={[styles.switchRow, card && styles.switchRowCard]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.radioTitle, medium && { fontFamily: Fonts.medium }, { color: palette.text }]}>{label}</Text>
        {detail ? <Text style={[styles.foldSub, { color: palette.textMuted }, !card && { fontSize: 14 }]}>{detail}</Text> : null}
      </View>
      <View style={[styles.track, { backgroundColor: value ? palette.teal : palette.borderStrong }]}>
        <View style={[styles.knob, { left: value ? 23 : 3 }]} />
      </View>
    </Pressable>
  );
}

/** A square tick box in a list row (opening hours). */
export function CheckBox({ on }: { on: boolean }) {
  const palette = usePalette();
  return (
    <View style={[styles.check, on ? { backgroundColor: palette.teal, borderColor: palette.teal } : { borderColor: palette.textMuted }]}>
      {on ? <CheckIcon color="#FFFFFF" size={15} strokeWidth={3} /> : null}
    </View>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');
export const timeOf = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

/**
 * "Starts" and "Ends": a date and a time side by side, each opening the
 * system picker. The time is kept apart from the date ("HH:MM") so an
 * unanswered time can be told from midnight.
 */
export function DateTimeField({
  label,
  date,
  time,
  onDate,
  onTime,
  minimumDate,
}: {
  label: string;
  date: Date | null;
  time: string | null;
  onDate: (date: Date) => void;
  onTime: (time: string) => void;
  minimumDate?: Date;
}) {
  const palette = usePalette();
  const { t, i18n } = useTranslation();
  const { resolvedScheme } = useThemeMode();
  const [picking, setPicking] = useState<'date' | 'time' | null>(null);

  const onPicked = (event: DateTimePickerEvent, picked?: Date) => {
    const mode = picking;
    // Android closes on its own; iOS shows the inline picker until another tap.
    if (Platform.OS !== 'ios' || event.type !== 'set') setPicking(null);
    if (event.type !== 'set' || !picked) return;
    if (mode === 'date') onDate(picked);
    else onTime(timeOf(picked));
  };

  const pickerValue = (() => {
    if (picking === 'time') {
      const base = new Date();
      const [h, m] = (time ?? '12:00').split(':').map(Number);
      base.setHours(h, m, 0, 0);
      return base;
    }
    return date ?? minimumDate ?? new Date();
  })();

  const dateText = date
    ? date.toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  return (
    <Field label={label}>
      <View style={styles.dateRow}>
        <View style={{ flex: 1.7 }}>
          <PickButton
            value={dateText}
            placeholder={t('redesign.chooseDate')}
            onPress={() => setPicking(picking === 'date' ? null : 'date')}
            leading={<CalendarIcon color={palette.textMuted} size={19} />}
            accessibilityLabel={`${label}: ${dateText ?? t('redesign.chooseDate')}`}
          />
        </View>
        <View style={{ flex: 1 }}>
          <PickButton
            value={time}
            placeholder={t('redesign.time')}
            onPress={() => setPicking(picking === 'time' ? null : 'time')}
            leading={
              <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={palette.textMuted} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <Circle cx={12} cy={12} r={8.5} />
                <Path d="M12 7.5V12l3 2" />
              </Svg>
            }
            accessibilityLabel={`${label}: ${time ?? t('redesign.time')}`}
          />
        </View>
      </View>
      {picking ? (
        <DateTimePicker
          value={pickerValue}
          mode={picking}
          is24Hour
          display={Platform.OS === 'ios' ? (picking === 'date' ? 'inline' : 'spinner') : 'default'}
          minimumDate={picking === 'date' ? minimumDate : undefined}
          onChange={onPicked}
          // iOS follows the OS appearance unless told; see DateField.
          themeVariant={resolvedScheme}
        />
      ) : null}
    </Field>
  );
}

/** A date with no time ("Publish on"); placeholder stands for no date at all ("Straight away"). */
export function DateOnlyField({
  label,
  value,
  onChange,
  placeholder,
  minimumDate,
  help,
  optional,
}: {
  label: string;
  value: Date | null;
  onChange: (date: Date | null) => void;
  placeholder: string;
  minimumDate?: Date;
  help?: string;
  optional?: boolean;
}) {
  const palette = usePalette();
  const { t, i18n } = useTranslation();
  const { resolvedScheme } = useThemeMode();
  const [picking, setPicking] = useState(false);
  const text = value
    ? value.toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    : null;
  return (
    <Field label={label} help={help} optional={optional}>
      <View style={styles.dateRow}>
        <View style={{ flex: 1 }}>
          <PickButton
            value={text}
            placeholder={placeholder}
            onPress={() => setPicking((v) => !v)}
            leading={<CalendarIcon color={palette.textMuted} size={19} />}
            accessibilityLabel={`${label}: ${text ?? placeholder}`}
          />
        </View>
        {value ? (
          <Pressable onPress={() => onChange(null)} accessibilityRole="button" style={styles.clear}>
            <Text style={[styles.clearText, { color: palette.tealBright }]}>{t('components.clear')}</Text>
          </Pressable>
        ) : null}
      </View>
      {picking ? (
        <DateTimePicker
          value={value ?? minimumDate ?? new Date()}
          mode="date"
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          minimumDate={minimumDate}
          onChange={(event, picked) => {
            if (Platform.OS !== 'ios') setPicking(false);
            if (event.type === 'set' && picked) onChange(picked);
          }}
          themeVariant={resolvedScheme}
        />
      ) : null}
    </Field>
  );
}

const styles = StyleSheet.create({
  field: { gap: 9 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 20 },
  label: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold },
  helpButton: { marginVertical: -6, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  help: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 13,
    fontSize: 16,
    fontFamily: Fonts.regular,
  },
  inputMulti: { height: 96, paddingVertical: 13, lineHeight: 22, textAlignVertical: 'top' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pickText: { flex: 1, fontSize: 16, fontFamily: Fonts.regular },
  pill: { flex: 1, height: 44, borderRadius: 22, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontSize: 14, fontFamily: Fonts.semibold },
  pair: { flexDirection: 'row', gap: 10 },
  yesNo: { flex: 1, height: 48, borderRadius: 13, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  radioCard: {
    minHeight: 66,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  radioTitle: { fontSize: 16, lineHeight: 21, fontFamily: Fonts.semibold },
  radioSub: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
  ring: { width: 22, height: 22, borderRadius: 11 },
  fold: { borderRadius: 17 },
  foldHead: { minHeight: 70, paddingVertical: 11, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  foldSub: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  foldBody: { paddingTop: 8, paddingHorizontal: 16, paddingBottom: 20, gap: 20 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 6 },
  switchRowCard: { minHeight: 72, paddingVertical: 10, paddingLeft: 16, paddingRight: 14, gap: 13 },
  track: { width: 50, height: 30, borderRadius: 15 },
  knob: { position: 'absolute', top: 3, width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF' },
  check: { width: 24, height: 24, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  dateRow: { flexDirection: 'row', gap: 10 },
  clear: { justifyContent: 'center', paddingHorizontal: 6 },
  clearText: { fontSize: 15, fontFamily: Fonts.semibold },
});
