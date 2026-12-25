import { ALWAYS_OPEN, isAlwaysOpen, type DayKey, type OpeningHours } from '@locastar/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { CheckBox } from '@/components/redesign/form';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';

const DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/**
 * Opening hours, in the redesign's box (mockup: AddPlaceMore): "Open 24
 * hours", then a row per day with its times. The label above it belongs to
 * the form, which calls it "Opening hours" for a place and "Hours for each
 * day" for an event.
 */
export function OpeningHoursEditor({
  hours,
  onChange,
}: {
  hours: OpeningHours;
  onChange: (next: OpeningHours) => void;
}) {
  const { t } = useTranslation();
  const palette = usePalette();
  const [expanded, setExpanded] = useState(false);
  const toggleDay = (day: DayKey) => {
    const next = { ...hours };
    if (next[day]) {
      delete next[day];
    } else {
      next[day] = { open: '09:00', close: '17:00' };
    }
    onChange(next);
  };

  const alwaysOpen = isAlwaysOpen(hours);

  /*
   * Seven days is seven rows before anyone has said anything, and each one
   * that gets ticked grows two more fields — so the common case, a place open
   * the same hours most days, scrolled past everything below it.
   *
   * Collapsed shows Monday *and anything already filled in*. Showing only
   * Monday would have been simpler and would have hidden Tuesday's hours from
   * somebody who set them, which reads as having lost them. That also makes
   * this safe on the edit form, where the hours arrive already populated.
   */
  const visibleDays = expanded ? DAYS : DAYS.filter((day) => day === 'mon' || hours[day]);
  const foldedAway = DAYS.length - visibleDays.length;

  const timeInput = (value: string | undefined, placeholder: string, onText: (text: string) => void, label: string) => (
    <TextInput
      value={value}
      onChangeText={onText}
      placeholder={placeholder}
      accessibilityLabel={label}
      placeholderTextColor={palette.textMuted}
      keyboardType="numbers-and-punctuation"
      maxLength={5}
      style={[styles.time, { color: palette.text, borderColor: palette.border, backgroundColor: palette.surface }]}
    />
  );

  return (
    <View style={[styles.box, { borderColor: palette.border, backgroundColor: palette.surfaceRaised }]}>
      {/* A public park or an outdoor gym is genuinely always open. Without
          this the only honest options were leaving the hours blank, which
          reads as "nobody knows", or typing 00:00-24:00 seven times. */}
      <Pressable
        style={styles.row}
        onPress={() => onChange(alwaysOpen ? {} : ALWAYS_OPEN)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: alwaysOpen }}>
        <CheckBox on={alwaysOpen} />
        <Text style={[styles.day, { color: palette.text }]}>{t('components.openAlways')}</Text>
      </Pressable>

      {!alwaysOpen &&
        visibleDays.map((day) => {
          const entry = hours[day];
          const isOpen = Boolean(entry);
          const dayName = t(`days.${day}`);
          return (
            <View key={day} style={[styles.row, { borderTopWidth: 1, borderTopColor: palette.hairline }]}>
              <Pressable
                style={styles.dayToggle}
                onPress={() => toggleDay(day)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isOpen }}
                accessibilityLabel={dayName}>
                <CheckBox on={isOpen} />
                <Text style={[styles.day, { color: palette.text }]}>{dayName}</Text>
              </Pressable>
              {isOpen ? (
                <View style={styles.times}>
                  {timeInput(entry?.open, '09:00', (text) => onChange({ ...hours, [day]: { open: text, close: entry?.close ?? '17:00' } }), `${dayName} ${t('redesign.opens')}`)}
                  <Text style={[styles.dash, { color: palette.textMuted }]}>–</Text>
                  {timeInput(entry?.close, '17:00', (text) => onChange({ ...hours, [day]: { open: entry?.open ?? '09:00', close: text } }), `${dayName} ${t('redesign.closes')}`)}
                </View>
              ) : (
                <Text style={[styles.closed, { color: palette.textMuted }]}>{t('redesign.closed')}</Text>
              )}
            </View>
          );
        })}

      {/* Only when there is something to unfold, and it doubles as the way
          back — otherwise opening the list would be a one-way door. */}
      {!alwaysOpen && (foldedAway > 0 || expanded) && (
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          style={[styles.more, { borderTopColor: palette.hairline }]}>
          <Text style={[styles.moreText, { color: palette.tealBright }]}>
            {expanded ? t('redesign.showFewerDays') : t('redesign.showAllDays')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: 13, overflow: 'hidden' },
  row: { minHeight: 50, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dayToggle: { flex: 1, minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12 },
  day: { fontSize: 16, fontFamily: Fonts.regular },
  times: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  time: { width: 64, height: 36, borderWidth: 1, borderRadius: 9, textAlign: 'center', fontSize: 15, fontFamily: Fonts.regular },
  dash: { fontSize: 15 },
  closed: { fontSize: 15, fontFamily: Fonts.regular },
  more: { height: 46, borderTopWidth: 1, alignItems: 'center', justifyContent: 'center' },
  moreText: { fontSize: 15, fontFamily: Fonts.semibold },
});
