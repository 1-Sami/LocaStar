import type { Category } from '@locastar/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, TextInput, Pressable, View, useWindowDimensions } from 'react-native';

import { CheckIcon, SearchIcon } from '@/components/redesign/icons';
import { categoryTint } from '@/components/redesign/place-tile';
import { Sheet } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { categoryLabel, sortCategoriesByLabel } from '@/lib/categories';

/**
 * The category sheet on Add and Edit (mockup: AddPlace, PlaceEdit). One tap
 * picks and closes — the mockup has no Done — and the search stays put while
 * the list scrolls under it. One category, not several: 5 of 8,422 places had
 * more than one, and a second pick was never what the form was asking.
 */
export function CategoryPicker({
  visible,
  onClose,
  categories,
  selectedId,
  onPick,
  failed,
}: {
  visible: boolean;
  onClose: () => void;
  categories: Category[];
  selectedId: string | null;
  onPick: (id: string) => void;
  failed?: boolean;
}) {
  const palette = usePalette();
  const { t, i18n } = useTranslation();
  const { height } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const sorted = sortCategoriesByLabel(categories, t, i18n.language);
  const shown = q ? sorted.filter((c) => categoryLabel(t, c.slug, c.name).toLowerCase().includes(q)) : sorted;

  return (
    <Sheet visible={visible} onClose={onClose} title={t('redesign.category')} onDismissed={() => setQuery('')}>
      <View style={[styles.search, { borderColor: palette.border }]}>
        <SearchIcon color={palette.textMuted} size={20} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('form.searchCategories')}
          accessibilityLabel={t('form.searchCategories')}
          placeholderTextColor={palette.textMuted}
          style={[styles.input, { color: palette.text }]}
          autoCorrect={false}
          autoCapitalize="none"
        />
      </View>
      <ScrollView style={[styles.list, { height: Math.min(520, height * 0.6) }]} keyboardShouldPersistTaps="handled">
        {failed && categories.length === 0 ? (
          <Text style={[styles.note, { color: palette.textMuted }]}>{t('common.somethingWentWrong')}</Text>
        ) : shown.length === 0 ? (
          <Text style={[styles.note, { color: palette.textMuted }]}>{t('form.noCategoriesMatch')}</Text>
        ) : (
          shown.map((category) => {
            const picked = category.id === selectedId;
            return (
              <Pressable
                key={category.id}
                onPress={() => {
                  onPick(category.id);
                  onClose();
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: picked }}
                style={[styles.row, { borderBottomColor: palette.hairline }]}>
                <View style={[styles.dot, { backgroundColor: categoryTint(category.slug) }]} />
                <Text style={[styles.name, { color: palette.text, fontFamily: picked ? Fonts.semibold : Fonts.regular }]}>
                  {categoryLabel(t, category.slug, category.name)}
                </Text>
                {picked ? <CheckIcon color={palette.tealBright} size={20} /> : null}
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  search: { marginTop: 4, height: 50, borderRadius: 13, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  input: { flex: 1, minWidth: 0, height: 46, padding: 0, fontSize: 16, fontFamily: Fonts.regular },
  list: { marginTop: 6 },
  row: { height: 50, paddingHorizontal: 6, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  name: { flex: 1, fontSize: 16 },
  note: { paddingVertical: 20, fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
});
