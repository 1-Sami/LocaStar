import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  fetchNearbyLocations,
  fetchPublicLists,
  fetchLocationsByIds,
  fetchSavedLocations,
  fetchTopPlacesInTown,
  fetchWeeklyPick,
  type NearbyLocation,
  type PublicList,
  type SavedLocation,
  type TopPlace,
  type WeeklyPick,
} from '@locastar/shared';
import * as Location from 'expo-location';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LocaStarLogo } from '@/components/locastar-logo';
import { FilterChip, HeroCard, HERO_WIDTH, ListShelfCard, SectionHeader } from '@/components/redesign/home-parts';
import { BellIcon } from '@/components/redesign/icons';
import { PlaceTile, rankTint } from '@/components/redesign/place-tile';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useSaves } from '@/hooks/use-saves';
import { useUserLocation } from '@/hooks/use-user-location';
import { useAuth } from '@/lib/auth-context';
import { useBlockedUsers } from '@/lib/blocked-users-context';
import { categoryLabel } from '@/lib/categories';
import { metresBetween } from '@/lib/distance';
import { nearbyLocationToCard, savedLocationToCard } from '@/lib/location-adapters';
import { useNotificationsBadge } from '@/lib/notifications-context';
import { supabase } from '@/lib/supabase';
import type { CardLocation } from '@/types/location';

/*
 * Home, as the redesign has it (mockup: Main). From the top: shortcuts into
 * Search, the big cards, then rows — events, your bookmarks, Top 10 in your
 * town, popular near you, community lists, and what is good this season.
 *
 * Kept from 1.3.x, on purpose: every row asks its own filtered question of the
 * database rather than being sliced out of one big nearby query (a festival
 * 88 km away was once cut before the kind filter ran), and nothing is cached,
 * because every row is ordered by where you are standing now.
 */

/** No distance limit for events: people drive an hour and a half to a festival. */
const HOME_RADIUS_M = 20_000_000;
/** The near-you rows reach 30 km. */
const HOME_NEARBY_RADIUS_M = 30_000;
const ROW_LIMIT = 15;
/** The big cards: this week's pick, then the best-rated places near you with a photo. */
const HERO_COUNT = 4;
const TOWN_KEY = 'home.top10Town';

type Loadable<T> = { rows: T; failed: boolean };
const EMPTY = <T,>(rows: T): Loadable<T> => ({ rows, failed: false });

/** Summer is April to September, as the season filter counts it. */
function currentSeason(): 'summer' | 'winter' {
  const month = new Date().getMonth() + 1;
  return month >= 4 && month <= 9 ? 'summer' : 'winter';
}

function localDate(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export default function HomeScreen() {
  const palette = usePalette();
  const router = useRouter();
  const { t } = useTranslation();
  const { session } = useAuth();
  const { coords } = useUserLocation();
  const { bucketListIds, toggleBucketList } = useSaves();
  const { isBlocked } = useBlockedUsers();
  const { unreadCount } = useNotificationsBadge();

  const [pick, setPick] = useState<{ pick: WeeklyPick; location: CardLocation } | null>(null);
  const [bestNear, setBestNear] = useState<Loadable<NearbyLocation[]>>(EMPTY([]));
  const [events, setEvents] = useState<Loadable<NearbyLocation[]>>(EMPTY([]));
  const [popular, setPopular] = useState<Loadable<NearbyLocation[]>>(EMPTY([]));
  const [seasonal, setSeasonal] = useState<Loadable<NearbyLocation[]>>(EMPTY([]));
  const [bookmarks, setBookmarks] = useState<Loadable<CardLocation[]>>(EMPTY([]));
  const [lists, setLists] = useState<Loadable<PublicList[]>>(EMPTY([]));
  const [town, setTown] = useState<string | null>(null);
  const [townChosen, setTownChosen] = useState<string | null>(null);
  const [top10, setTop10] = useState<TopPlace[]>([]);
  const [top10Cards, setTop10Cards] = useState<CardLocation[]>([]);
  const [townPickerOpen, setTownPickerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const season = currentSeason();

  // A town chosen with "Change town" sticks until changed again.
  useEffect(() => {
    void AsyncStorage.getItem(TOWN_KEY).then((stored) => {
      if (stored) setTownChosen(stored);
    });
  }, []);

  // The town you are in, for Top 10, from the phone's own reverse lookup.
  useEffect(() => {
    if (!coords) return;
    let cancelled = false;
    Location.reverseGeocodeAsync({ latitude: coords.latitude, longitude: coords.longitude })
      .then((places) => {
        const found = places[0]?.city ?? places[0]?.subregion ?? null;
        if (!cancelled && found) setTown(found);
      })
      .catch(() => {
        // No town, no Top 10: the section simply does not show.
      });
    return () => {
      cancelled = true;
    };
  }, [coords]);

  const topTown = townChosen ?? town;

  // Saved and looked-up rows come without a distance; it is worked out here.
  const toCard = useCallback(
    (row: SavedLocation): CardLocation => {
      const card = savedLocationToCard(row);
      return coords && card.coords ? { ...card, distanceM: metresBetween(coords, card.coords) } : card;
    },
    [coords]
  );

  const reload = useCallback(() => {
    let cancelled = false;
    const pending: Promise<unknown>[] = [];
    const guard = <T,>(set: (value: Loadable<T>) => void, fallback: T) => ({
      ok: (rows: T) => {
        if (!cancelled) set({ rows, failed: false });
      },
      fail: (err: unknown) => {
        console.error('Home: a row failed to load', err);
        // Failed is not empty: the row says so instead of vanishing.
        if (!cancelled) set({ rows: fallback, failed: true });
      },
    });

    {
      const g = guard(setLists, [] as PublicList[]);
      pending.push(fetchPublicLists(supabase, session?.user.id ?? null, 'most_liked').then(g.ok, g.fail));
    }

    if (session) {
      const g = guard(setBookmarks, [] as CardLocation[]);
      pending.push(
        fetchSavedLocations(supabase, session.user.id, 'bucket_list')
          .then((rows) => rows.map(toCard))
          .then(g.ok, g.fail)
      );
    } else {
      setBookmarks(EMPTY([]));
    }

    pending.push(
      fetchWeeklyPick(supabase, localDate())
        .then(async (found) => {
          if (!found) return null;
          const [match] = await fetchLocationsByIds(supabase, [found.locationId]);
          return match ? { pick: found, location: toCard(match) } : null;
        })
        .then((value) => {
          if (!cancelled) setPick(value);
        })
        .catch((err) => {
          console.error('Home: the weekly pick failed to load', err);
          if (!cancelled) setPick(null);
        })
    );

    if (coords) {
      const base = { lat: coords.latitude, lng: coords.longitude };
      {
        const g = guard(setEvents, [] as NearbyLocation[]);
        pending.push(
          fetchNearbyLocations(supabase, { ...base, radiusM: HOME_RADIUS_M, sort: 'distance', kind: 'activity', maxResults: ROW_LIMIT }).then(g.ok, g.fail)
        );
      }
      {
        const g = guard(setBestNear, [] as NearbyLocation[]);
        pending.push(
          fetchNearbyLocations(supabase, { ...base, radiusM: HOME_NEARBY_RADIUS_M, sort: 'rating', kind: 'place', maxResults: ROW_LIMIT }).then(g.ok, g.fail)
        );
      }
      {
        // "Popular near you shows the nearest places, with the distance" (notes doc).
        const g = guard(setPopular, [] as NearbyLocation[]);
        pending.push(
          fetchNearbyLocations(supabase, { ...base, radiusM: HOME_NEARBY_RADIUS_M, sort: 'distance', kind: 'place', maxResults: ROW_LIMIT }).then(g.ok, g.fail)
        );
      }
      {
        const g = guard(setSeasonal, [] as NearbyLocation[]);
        pending.push(
          fetchNearbyLocations(supabase, { ...base, radiusM: HOME_NEARBY_RADIUS_M, sort: 'distance', season, maxResults: ROW_LIMIT }).then(g.ok, g.fail)
        );
      }
    }

    void Promise.allSettled(pending).then(() => {
      if (!cancelled) setRefreshing(false);
    });
    return () => {
      cancelled = true;
    };
  }, [coords, session, season, toCard]);

  useFocusEffect(useCallback(() => reload(), [reload]));

  // Top 10 follows the town, not the focus: the town changes rarely.
  useEffect(() => {
    if (!topTown) {
      setTop10([]);
      return;
    }
    let cancelled = false;
    fetchTopPlacesInTown(supabase, topTown)
      .then((rows) => {
        if (!cancelled) setTop10(rows);
      })
      .catch((err) => {
        console.error('Home: Top 10 failed to load', err);
        // Top 10 is a bonus row: hidden, not an error, when it cannot load.
        if (!cancelled) setTop10([]);
      });
    return () => {
      cancelled = true;
    };
  }, [topTown]);

  // Top 10 returns ids and scores; the cards need names, photos and categories.
  useEffect(() => {
    if (top10.length === 0) {
      setTop10Cards([]);
      return;
    }
    let cancelled = false;
    fetchLocationsByIds(supabase, top10.map((p) => p.id))
      .then((rows) => {
        if (!cancelled) setTop10Cards(rows.map(toCard));
      })
      .catch(() => {
        if (!cancelled) setTop10Cards([]);
      });
    return () => {
      cancelled = true;
    };
  }, [top10, toCard]);

  const heroes = useMemo(() => {
    const out: { location: CardLocation; label: 'pick' | 'ad' | null }[] = [];
    if (pick) out.push({ location: pick.location, label: pick.pick.isAd ? 'ad' : 'pick' });
    for (const row of bestNear.rows) {
      if (out.length >= HERO_COUNT) break;
      if (!row.cover_photo_path || out.some((h) => h.location.id === row.id)) continue;
      out.push({ location: nearbyLocationToCard(row), label: null });
    }
    return out;
  }, [pick, bestNear.rows]);

  const nearbyTowns = useMemo(() => {
    const seen = new Set<string>();
    for (const row of [...popular.rows, ...bestNear.rows, ...events.rows]) {
      const name = row.city?.trim();
      if (name) seen.add(name);
    }
    if (town) seen.add(town);
    return [...seen].sort((a, b) => a.localeCompare(b, 'sv'));
  }, [popular.rows, bestNear.rows, events.rows, town]);

  const open = (id: string) => router.push({ pathname: '/location/[id]', params: { id } });
  const bookmark = (id: string) => (session ? toggleBucketList(id) : router.push('/sign-in'));
  const search = (params: Record<string, string>) => router.push({ pathname: '/search', params });

  const tileRow = (cards: CardLocation[]) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {cards.map((card) => (
        <PlaceTile
          key={card.id}
          location={card}
          bookmarked={bucketListIds.has(card.id)}
          onPress={() => open(card.id)}
          onToggleBookmark={() => bookmark(card.id)}
        />
      ))}
    </ScrollView>
  );

  const section = (
    title: string,
    loadable: Loadable<unknown[]>,
    body: ReactNode,
    onShowMore?: () => void
  ) => {
    if (!loadable.failed && loadable.rows.length === 0) return null;
    return (
      <View style={styles.section}>
        <SectionHeader title={title} actionLabel={onShowMore ? t('redesign.showMore') : undefined} onAction={onShowMore} />
        {loadable.failed ? (
          <Text style={[styles.failed, { color: palette.textMuted }]}>{t('redesign.rowFailed')}</Text>
        ) : (
          body
        )}
      </View>
    );
  };

  const visibleLists = lists.rows.filter((list) => !isBlocked(list.ownerId));

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: palette.background }]}>
      <View style={styles.header}>
        <LocaStarLogo size={40} />
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
          {t('tabs.home')}
        </Text>
        <Pressable
          onPress={() => router.push(session ? '/notifications' : '/sign-in')}
          accessibilityRole="button"
          accessibilityLabel={unreadCount > 0 ? t('a11y.notificationsNew', { count: unreadCount }) : t('menu.notifications')}
          style={styles.bell}>
          <BellIcon color={palette.text} />
          {unreadCount > 0 && (
            <View style={[styles.bellCount, { backgroundColor: palette.danger }]}>
              <Text style={styles.bellCountText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
            </View>
          )}
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              reload();
            }}
            tintColor={palette.textMuted}
          />
        }>
        <View style={{ gap: 12 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <FilterChip label={t('redesign.nearMe')} onPress={() => search({ sort: 'distance' })} />
            <FilterChip label={t('redesign.events')} onPress={() => search({ kind: 'activity' })} />
            <FilterChip label={t('search.free')} onPress={() => search({ price: 'free' })} />
            <FilterChip
              label={season === 'winter' ? t('redesign.winter') : t('redesign.summer')}
              onPress={() => search({ season })}
            />
            <FilterChip label={categoryLabel(t, 'playgrounds', 'Playgrounds')} onPress={() => search({ category: 'playgrounds' })} />
            <FilterChip label={categoryLabel(t, 'gyms-outside', 'Outdoor gyms')} onPress={() => search({ category: 'gyms-outside' })} />
          </ScrollView>

          {heroes.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={HERO_WIDTH + 10}
              decelerationRate="fast"
              contentContainerStyle={[styles.row, { gap: 10 }]}>
              {heroes.map(({ location, label }) => (
                <HeroCard
                  key={location.id}
                  location={location}
                  label={label}
                  bookmarked={bucketListIds.has(location.id)}
                  onOpen={() => open(location.id)}
                  onToggleBookmark={() => bookmark(location.id)}
                />
              ))}
            </ScrollView>
          )}
        </View>

        {section(t('redesign.events'), events, tileRow(events.rows.map(nearbyLocationToCard)), () => search({ kind: 'activity' }))}

        {section(t('redesign.myBookmarks'), bookmarks, tileRow(bookmarks.rows), () => router.push('/favorites'))}

        {top10Cards.length > 0 && topTown && (
          <View style={styles.section}>
            <SectionHeader
              title={t('redesign.top10In', { town: topTown })}
              actionLabel={t('redesign.changeTown')}
              onAction={() => setTownPickerOpen(true)}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.row, { gap: 14 }]}>
              {top10Cards.map((card, index) => (
                <View key={card.id} style={styles.ranked}>
                  <Text style={[styles.rank, { color: rankTint(card.categorySlug, palette.textMuted) }]}>{index + 1}</Text>
                  <PlaceTile
                    location={card}
                    bookmarked={bucketListIds.has(card.id)}
                    onPress={() => open(card.id)}
                    onToggleBookmark={() => bookmark(card.id)}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {section(t('redesign.popularNearYou'), popular, tileRow(popular.rows.map(nearbyLocationToCard)), () => search({ sort: 'distance' }))}

        {section(
          t('redesign.communityLists'),
          { rows: visibleLists, failed: lists.failed },
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.row, { gap: 12 }]}>
            {visibleLists.map((list) => (
              <ListShelfCard key={list.id} list={list} onPress={() => router.push({ pathname: '/lists/[id]', params: { id: list.id } })} />
            ))}
          </ScrollView>,
          () => router.push('/community')
        )}

        {section(
          season === 'winter' ? t('redesign.winterPicks') : t('redesign.summerPicks'),
          seasonal,
          tileRow(seasonal.rows.map(nearbyLocationToCard)),
          () => search({ season })
        )}
      </ScrollView>

      <Modal visible={townPickerOpen} transparent animationType="fade" onRequestClose={() => setTownPickerOpen(false)}>
        <Pressable style={styles.scrim} onPress={() => setTownPickerOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Text style={[styles.sheetTitle, { color: palette.text }]}>{t('redesign.changeTown')}</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {nearbyTowns.map((name) => (
                <Pressable
                  key={name}
                  onPress={() => {
                    setTownChosen(name);
                    void AsyncStorage.setItem(TOWN_KEY, name);
                    setTownPickerOpen(false);
                  }}
                  style={[styles.sheetRow, { borderColor: palette.hairline }]}>
                  <Text style={[styles.sheetRowText, { color: palette.text }]}>{name}</Text>
                  {name === topTown && <Text style={{ color: palette.tealBright }}>✓</Text>}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 16,
    paddingRight: 8,
    paddingBottom: 8,
    paddingLeft: 16,
  },
  title: { flex: 1, fontSize: 24, lineHeight: 30, fontFamily: Fonts.bold, letterSpacing: -0.48 },
  bell: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  bellCount: {
    position: 'absolute',
    top: 5,
    right: 5,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellCountText: { color: '#FFFFFF', fontSize: 11, lineHeight: 14, fontFamily: Fonts.bold },
  content: { gap: 30, paddingBottom: 28 },
  chips: { gap: 8, paddingVertical: 4, paddingHorizontal: 16 },
  row: { gap: 10, paddingHorizontal: 16 },
  section: { gap: 6 },
  failed: { paddingHorizontal: 16, fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  ranked: { flexDirection: 'row', alignItems: 'flex-end', gap: 7 },
  rank: { fontSize: 48, lineHeight: 48, fontFamily: Fonts.bold, letterSpacing: -2.4 },
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 24 },
  sheet: { borderRadius: 16, borderWidth: 1, padding: 16, gap: 8 },
  sheetTitle: { fontSize: 18, lineHeight: 24, fontFamily: Fonts.bold },
  sheetRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sheetRowText: { fontSize: 16, fontFamily: Fonts.medium },
});

