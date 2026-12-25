import { fetchPublicLists, setListLiked, type PublicList, type PublicListSort } from '@locastar/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { HeartIcon, PinIcon } from '@/components/redesign/icons';
import { Chips } from '@/components/redesign/profile-parts';
import { Fonts } from '@/constants/design';
import { BottomTabInset } from '@/constants/theme';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { useBlockedUsers } from '@/lib/blocked-users-context';
import { supabase } from '@/lib/supabase';

// The mockup's list colours, picked by id so a list keeps its colour.
const LIST_COLOURS: [string, string, string][] = [
  ['#1E2947', '#723E5A', '#3A5B50'],
  ['#3A2A4F', '#7A5518', '#34507F'],
  ['#1F3D3B', '#69316B', '#415A88'],
  ['#4A2A23', '#3F6B3A', '#723E1C'],
];
const colourFor = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return LIST_COLOURS[Math.abs(h) % LIST_COLOURS.length];
};

/*
 * Community (mockup: Community): public lists in two columns, sorted by most
 * liked or newest, with a tile for sharing your own.
 */
export default function CommunityScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const palette = usePalette();
  const { session } = useAuth();
  const { isBlocked } = useBlockedUsers();
  const [lists, setLists] = useState<PublicList[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sort, setSort] = useState<PublicListSort>('most_liked');

  // Filtered at render, so blocking someone empties them out on the tap.
  const visible = lists.filter((l) => !isBlocked(l.ownerId));

  const reload = useCallback(() => {
    let cancelled = false;
    fetchPublicLists(supabase, session?.user.id ?? null, sort)
      .then((rows) => {
        if (cancelled) return;
        setLists(rows);
        setLoadFailed(false);
      })
      .catch((err) => {
        // Not "no public lists yet", which would be a different and untrue thing.
        console.error('Failed to load public lists', err);
        if (!cancelled) setLoadFailed(true);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [session?.user.id, sort]);

  useFocusEffect(useCallback(() => reload(), [reload]));

  const toggleLike = (list: PublicList) => {
    if (!session) {
      router.push('/sign-in');
      return;
    }
    const next = !list.likedByMe;
    setLists((cur) => cur.map((l) => (l.id === list.id ? { ...l, likedByMe: next, likeCount: l.likeCount + (next ? 1 : -1) } : l)));
    setListLiked(supabase, list.id, session.user.id, next).catch(() => reload());
  };

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: palette.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {t('tabs.community')}
      </Text>
      <ScrollView contentContainerStyle={{ paddingBottom: BottomTabInset + 24 }}>
        <Chips
          options={[
            { key: 'most_liked', label: t('redesign.mostLiked') },
            { key: 'newest', label: t('redesign.newest') },
          ]}
          value={sort === 'least_liked' ? 'most_liked' : sort}
          onChange={(k) => setSort(k)}
        />
        {loading ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.body, { color: palette.textMuted, textAlign: 'center', marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : (
          <View style={styles.grid}>
            {visible.map((list) => {
              const [front, mid, back] = colourFor(list.id);
              const [main, ...side] = list.previewLocations.slice(0, 3);
              const owner = list.ownerUsername ?? list.ownerDisplayName ?? '';
              return (
                <View key={list.id} style={styles.cell}>
                  <View style={styles.card}>
                    <View style={[styles.layerBack, { backgroundColor: back }]} />
                    <View style={[styles.layerMid, { backgroundColor: mid, borderColor: palette.background }]} />
                    <View style={[styles.front, { backgroundColor: front, borderColor: palette.background }]}>
                      <Pressable
                        onPress={() => router.push({ pathname: '/lists/[id]', params: { id: list.id } })}
                        accessibilityRole="button"
                        accessibilityLabel={list.name}
                        style={StyleSheet.absoluteFill}>
                        <View style={styles.mosaic}>
                          {main?.imageUrl ? (
                            <Image source={{ uri: main.imageUrl }} style={{ flex: 1.6 }} contentFit="cover" />
                          ) : (
                            <View style={{ flex: 1.6, backgroundColor: 'rgba(0,0,0,0.2)' }} />
                          )}
                          {side.length > 0 && (
                            <View style={{ flex: 1, gap: 2 }}>
                              {side.map((p) =>
                                p.imageUrl ? (
                                  <Image key={p.locationId} source={{ uri: p.imageUrl }} style={{ flex: 1 }} contentFit="cover" />
                                ) : (
                                  <View key={p.locationId} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.2)' }} />
                                )
                              )}
                            </View>
                          )}
                        </View>
                        <LinearGradient colors={['transparent', front]} style={styles.fade} />
                        <View style={styles.cardText}>
                          <Text style={styles.cardName} numberOfLines={2}>
                            {list.name}
                          </Text>
                          <View style={styles.ownerRow}>
                            <View style={styles.ownerTile}>
                              <Text style={styles.ownerLetter}>{(owner[0] ?? '?').toUpperCase()}</Text>
                            </View>
                            <Text style={styles.ownerName} numberOfLines={1}>
                              {owner}
                            </Text>
                          </View>
                          <View style={styles.placesRow}>
                            <PinIcon color="#FFFFFF" size={15} />
                            <Text style={styles.places}>{t('redesign.placesCount', { count: list.itemCount })}</Text>
                          </View>
                        </View>
                      </Pressable>
                      <Pressable
                        onPress={() => toggleLike(list)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: list.likedByMe }}
                        accessibilityLabel={t('redesign.like')}
                        style={styles.likeHit}>
                        <View style={[styles.likePill, { backgroundColor: list.likedByMe ? '#FFFFFF' : 'rgba(255,255,255,0.17)' }]}>
                          <HeartIcon color={list.likedByMe ? '#C2335C' : '#FFFFFF'} filled={list.likedByMe} size={15} />
                          <Text style={[styles.likeText, { color: list.likedByMe ? front : '#FFFFFF' }]}>{list.likeCount}</Text>
                        </View>
                      </Pressable>
                    </View>
                  </View>
                </View>
              );
            })}
            <View style={[styles.cell, { paddingTop: 13 }]}>
              <Pressable
                onPress={() => router.push(session ? { pathname: '/lists', params: { create: '1' } } : '/sign-in')}
                accessibilityRole="button"
                style={[styles.shareTile, { borderColor: palette.textMuted }]}>
                <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={palette.text} strokeWidth={2} strokeLinecap="round">
                  <Path d="M12 5v14M5 12h14" />
                </Svg>
                <Text style={[styles.shareText, { color: palette.text }]}>{t('redesign.shareOwnList')}</Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  title: { paddingTop: 24, paddingHorizontal: 16, paddingBottom: 12, fontSize: 26, lineHeight: 32, fontFamily: Fonts.bold, letterSpacing: -0.5 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16, columnGap: 14, rowGap: 16 },
  cell: { width: '47%', flexGrow: 1, maxWidth: '50%' },
  card: { height: 238 },
  layerBack: { position: 'absolute', left: 20, right: 20, top: 0, height: 40, borderRadius: 13 },
  layerMid: { position: 'absolute', left: 10, right: 10, top: 6, height: 40, borderRadius: 14, borderWidth: 1 },
  front: { position: 'absolute', left: 0, right: 0, top: 13, bottom: 0, borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  mosaic: { height: 142, flexDirection: 'row', gap: 2 },
  fade: { position: 'absolute', left: 0, right: 0, top: 74, height: 69 },
  cardText: { position: 'absolute', left: 12, right: 10, bottom: 50, gap: 4 },
  cardName: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontFamily: Fonts.bold },
  ownerRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  ownerTile: { width: 20, height: 20, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.25)', alignItems: 'center', justifyContent: 'center' },
  ownerLetter: { color: '#FFFFFF', fontSize: 11, fontFamily: Fonts.bold },
  ownerName: { flex: 1, color: '#FFFFFF', fontSize: 13, fontFamily: Fonts.regular },
  placesRow: { position: 'absolute', left: 0, bottom: -38, flexDirection: 'row', alignItems: 'center', gap: 5 },
  places: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.semibold },
  likeHit: { position: 'absolute', right: 6, bottom: 3, height: 44, justifyContent: 'center' },
  likePill: { height: 32, paddingLeft: 9, paddingRight: 11, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  likeText: { fontSize: 14, fontFamily: Fonts.semibold },
  shareTile: { flex: 1, minHeight: 225, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', gap: 9 },
  shareText: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.semibold, textAlign: 'center' },
});
