import {
  addLocationToList,
  createList,
  fetchListMembershipForLocation,
  fetchLists,
  removeLocationFromList,
  type LocationList,
} from '@locastar/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { CheckIcon } from '@/components/redesign/icons';
import { Sheet, SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { supabase } from '@/lib/supabase';

export function AddToListModal({
  visible,
  userId,
  locationId,
  onClose,
}: {
  visible: boolean;
  userId: string;
  locationId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const palette = usePalette();
  const [lists, setLists] = useState<LocationList[]>([]);
  const [memberListIds, setMemberListIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [newListName, setNewListName] = useState('');
  const [creating, setCreating] = useState(false);
  const [busyListId, setBusyListId] = useState<string | null>(null);

  /* Counted against the lists actually on screen, not the raw set: a
     membership row can outlive a list somebody deleted elsewhere. */
  const chosenCount = lists.filter((list) => memberListIds.has(list.id)).length;

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    Promise.all([fetchLists(supabase, userId), fetchListMembershipForLocation(supabase, userId, locationId)])
      .then(([listsResult, membership]) => {
        setLists(listsResult);
        setMemberListIds(membership);
      })
      .catch(() => {
        setLists([]);
        setMemberListIds(new Set());
      })
      .finally(() => setLoading(false));
  }, [visible, userId, locationId]);

  const handleToggle = async (listId: string) => {
    const isMember = memberListIds.has(listId);
    setBusyListId(listId);
    const next = new Set(memberListIds);
    if (isMember) {
      next.delete(listId);
    } else {
      next.add(listId);
    }
    setMemberListIds(next);
    try {
      if (isMember) {
        await removeLocationFromList(supabase, listId, locationId);
      } else {
        await addLocationToList(supabase, listId, locationId);
      }
    } catch {
      setMemberListIds(memberListIds);
    } finally {
      setBusyListId(null);
    }
  };

  const handleCreateAndAdd = async () => {
    if (!newListName.trim()) return;
    setCreating(true);
    try {
      const listId = await createList(supabase, userId, newListName.trim(), null);
      await addLocationToList(supabase, listId, locationId);
      setLists((current) => [
        {
          id: listId,
          name: newListName.trim(),
          description: null,
          itemCount: 1,
          createdAt: new Date().toISOString(),
          isPublic: false,
          likeCount: 0,
          likedByMe: false,
          // The photo arrives on the next fetch; this is just the optimistic row.
          previewLocations: [{ locationId, imageUrl: null }],
        },
        ...current,
      ]);
      setMemberListIds((current) => new Set(current).add(listId));
      setNewListName('');
    } finally {
      setCreating(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('components.addToList')} form>
      <View style={styles.stack}>
        {loading && <ActivityIndicator color={palette.textMuted} style={{ marginVertical: 12 }} />}

        {!loading && lists.length === 0 && (
          <Text style={[styles.body, { color: palette.textMuted }]}>{t('components.noListsYet')}</Text>
        )}

        {lists.map((list) => {
          const chosen = memberListIds.has(list.id);
          return (
            <Pressable
              key={list.id}
              style={[
                styles.listRow,
                { borderColor: chosen ? palette.teal : palette.border, backgroundColor: palette.surfaceRaised },
              ]}
              disabled={busyListId === list.id}
              /* checkbox, not button: a place belongs to as many lists as you
                 like, and the row says so to a screen reader too. */
              accessibilityRole="checkbox"
              accessibilityState={{ checked: chosen }}
              onPress={() => handleToggle(list.id)}>
              <Text style={[styles.listName, { color: palette.text }]} numberOfLines={2}>
                {list.name}
              </Text>
              {busyListId === list.id ? (
                <ActivityIndicator size="small" color={palette.textMuted} />
              ) : (
                /* An empty circle rather than nothing: a blank space on the
                   right said "this row does not do anything", which is the
                   opposite of true. */
                <View
                  style={[
                    styles.tick,
                    chosen ? { backgroundColor: palette.teal, borderColor: palette.teal } : { borderColor: palette.borderStrong },
                  ]}>
                  {chosen && <CheckIcon color="#FFFFFF" size={15} strokeWidth={3} />}
                </View>
              )}
            </Pressable>
          );
        })}

        <View style={styles.newListRow}>
          <TextInput
            value={newListName}
            onChangeText={setNewListName}
            placeholder={t('components.newListName')}
            accessibilityLabel={t('components.newListName')}
            placeholderTextColor={palette.textMuted}
            style={[styles.input, { borderColor: palette.border, backgroundColor: palette.surfaceRaised, color: palette.text }]}
          />
          <Pressable
            style={[styles.createButton, { backgroundColor: newListName.trim() && !creating ? palette.teal : palette.surfaceMuted }]}
            disabled={!newListName.trim() || creating}
            accessibilityRole="button"
            accessibilityState={{ disabled: !newListName.trim() || creating }}
            onPress={handleCreateAndAdd}>
            <Text style={[styles.createText, { color: newListName.trim() && !creating ? '#FFFFFF' : palette.textMuted }]}>
              {creating ? '…' : t('components.addAction')}
            </Text>
          </Pressable>
        </View>

        {/*
          Done always closes the sheet — the add already happened on the tap.
          It only looks pressable once a list is ticked, which is the
          confirmation the sheet never gave; enabled either way.
        */}
        <View style={{ marginTop: 5 }}>
          {chosenCount > 0 ? (
            <SheetButton label={t('form.done')} onPress={onClose} />
          ) : (
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              style={[styles.quietDone, { backgroundColor: palette.surfaceMuted }]}>
              <Text style={[styles.createText, { color: palette.text }]}>{t('form.done')}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 9 },
  body: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderRadius: 13,
  },
  listName: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  newListRow: { flexDirection: 'row', gap: 9, marginTop: 5 },
  input: {
    flex: 1,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 13,
    fontSize: 16,
    fontFamily: Fonts.regular,
  },
  createButton: { paddingHorizontal: 18, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  createText: { fontSize: 16, fontFamily: Fonts.semibold },
  quietDone: { height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
