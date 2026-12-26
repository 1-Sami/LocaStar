import { createList, fetchLists, type LocationList } from '@locastar/shared';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { Field, Input, SwitchRow } from '@/components/redesign/form';
import { NewListTile, StackListCard } from '@/components/redesign/profile-parts';
import { Sheet, SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { writeFailureMessage } from '@/lib/restriction';
import { supabase } from '@/lib/supabase';

const LIST_STACK: [string, string, string][] = [
  ['#1E2947', '#723E5A', '#3A5B50'],
  ['#1E2947', '#3A5B50', '#69316B'],
  ['#2B2440', '#7A5518', '#34507F'],
];

/*
 * Your lists, and the place a new one is made: Profile's "New list" and
 * Community's "Share your own list" both land here with ?create=1.
 */
export default function MyListsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const palette = usePalette();
  const { session } = useAuth();
  const { create } = useLocalSearchParams<{ create?: string }>();
  const [lists, setLists] = useState<LocationList[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [createOpen, setCreateOpen] = useState(create === '1');
  const [name, setName] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    if (!session) return;
    fetchLists(supabase, session.user.id)
      .then((rows) => {
        setLists(rows);
        setLoadFailed(false);
      })
      .catch((err) => {
        // Not "no lists": that would be a claim about what you made.
        console.error('Failed to load your lists', err);
        setLoadFailed(true);
      })
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload])
  );

  const createNow = async () => {
    if (!session || !name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const id = await createList(supabase, session.user.id, name.trim(), null, isPublic);
      setCreateOpen(false);
      setName('');
      setIsPublic(false);
      // Straight into it: an empty list is only useful once something is in it.
      router.push({ pathname: '/lists/[id]', params: { id } });
    } catch {
      setError(await writeFailureMessage(session.user.id, t('validation.createListFailed'), t));
    } finally {
      setCreating(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.tabMyLists')) }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        {loading ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.body, { color: palette.textMuted, textAlign: 'center', marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : (
          <ScrollView
            contentContainerStyle={styles.content}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  reload();
                }}
                tintColor={palette.tealBright}
              />
            }>
            <View style={styles.grid}>
              {lists.map((l, i) => (
                <View key={l.id} style={styles.cell}>
                  <StackListCard
                    name={l.name}
                    sub={`${t('redesign.placesCount', { count: l.itemCount })} · ${t('redesign.likesCount', { count: l.likeCount })}`}
                    images={l.previewLocations.slice(0, 3).map((p) => p.imageUrl)}
                    colors={LIST_STACK[i % LIST_STACK.length]}
                    onPress={() => router.push({ pathname: '/lists/[id]', params: { id: l.id } })}
                  />
                </View>
              ))}
              <View style={styles.cell}>
                <NewListTile label={t('redesign.newList')} onPress={() => setCreateOpen(true)} />
              </View>
            </View>
          </ScrollView>
        )}
      </SafeAreaView>

      <Sheet visible={createOpen} onClose={() => setCreateOpen(false)} title={t('redesign.newList')} form>
        <View style={{ gap: 14 }}>
          <Field label={t('redesign.listName')}>
            <Input value={name} onChangeText={setName} autoFocus accessibilityLabel={t('redesign.listName')} />
          </Field>
          <SwitchRow
            label={t('redesign.publicList')}
            detail={isPublic ? t('redesign.everyoneInCommunity') : t('redesign.onlyYouAndShared')}
            value={isPublic}
            onChange={setIsPublic}
          />
          {error && <Text style={[styles.body, { color: palette.dangerText }]}>{error}</Text>}
          <SheetButton label={t('redesign.createList')} enabled={Boolean(name.trim()) && !creating} onPress={createNow} />
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 14 },
  cell: { width: '47.5%', flexGrow: 1, maxWidth: '50%' },
});
