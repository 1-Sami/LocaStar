import { fetchCategories, fetchNearbyLocations, type Category, type NearbyLocation } from '@locastar/shared';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { CalendarIcon, CheckIcon, CloseIcon, FilterIcon, PinIcon, SearchIcon, SortIcon } from '@/components/redesign/icons';
import { categoryTint, tileColor } from '@/components/redesign/place-tile';
import { SearchResultCard } from '@/components/redesign/search-result-card';
import { Fonts, type PaletteColors } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { categoryLabel, sortCategoriesByLabel } from '@/lib/categories';
import { useThemeMode } from '@/lib/theme-mode-context';
import { useSaves } from '@/hooks/use-saves';
import { useUserLocation } from '@/hooks/use-user-location';
import { nearbyLocationToCard } from '@/lib/location-adapters';
import { supabase } from '@/lib/supabase';
import type { CardLocation } from '@/types/location';

// Effectively "no radius limit" — search isn't restricted to nearby-only like Home is.
const SEARCH_RADIUS_M = 20_000_000;

/*
 * Locations per page, fetched as you reach the bottom.
 *
 * The count above the list is the real total from the database, not this — the
 * two used to be the same number, which is why Search insisted there were 100
 * results when there were 801. See migration 0087.
 */
const PAGE_SIZE = 50;

/*
 * Ceiling on the refresh-in-place query.
 *
 * Returning to the tab re-asks for as many rows as are already shown so the
 * scroll position survives. Somebody who has scrolled a very long way should
 * not turn that into a thousand-row request every time they glance at a
 * location and come back; past this they get the top of the list again.
 */
const MAX_REFRESH_ROWS = 300;

/*
 * How far down the list the "back to top" arrow waits before appearing.
 *
 * About two screens of cards. Showing it any earlier puts it on top of the
 * first few results, which is the one moment nobody wants to leave.
 */
const SCROLL_TOP_AFTER_PX = 1200;

// Key and label kept apart: the key is compared and stored, the label is only
// ever displayed. Sharing one string between the two is what broke the Profile
// menu the moment it was translated.
const SORT_OPTIONS = [
  { key: 'distance', labelKey: 'search.sortDistance' },
  { key: 'rating', labelKey: 'search.sortRating' },
] as const;

export default function SearchScreen() {
  const {
    season: initialSeason,
    sort: initialSort,
    kind: initialKind,
    price: initialPrice,
    category: initialCategory,
  } = useLocalSearchParams<{ season?: string; sort?: string; kind?: string; price?: string; category?: string }>();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NearbyLocation[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  /*
   * True from the first frame, because a search is always going to happen.
   *
   * It used to start false, and the effect below cannot run until the device
   * has a location — so between opening the tab and the fix landing, the screen
   * had no results, was not loading and had not failed. It rendered that as
   * "0 RESULTS" and "No matches.", which is a definite answer to a question
   * nobody had asked yet, and it was wrong: the search that eventually ran
   * found plenty. Empty is not a failure state, and it is not a waiting state
   * either.
   */
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  // Separate from `loading` so the pull-down spinner is shown only for a pull.
  // Sharing the flag would have put it on screen for every filter change too.
  const [refreshing, setRefreshing] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const listRef = useRef<FlatList<CardLocation>>(null);
  // Mirrors showScrollTop for onScroll to compare against without re-rendering,
  // and is reset alongside it wherever the arrow is put away by hand.
  const scrollTopShown = useRef(false);
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { coords } = useUserLocation();
  const { favoriteIds, bucketListIds, toggleFavorite, toggleBucketList } = useSaves();
  const insets = useSafeAreaInsets();
  /* Rebuilt only when the theme changes, not on every render. */
  const palette = usePalette();
  const { resolvedScheme } = useThemeMode();
  const styles = useMemo(() => createStyles(palette), [palette]);

  const [categories, setCategories] = useState<Category[]>([]);
  const [activeSlugs, setActiveSlugs] = useState<string[]>(initialCategory ? [initialCategory] : []);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [categoryQuery, setCategoryQuery] = useState('');
  const [sortBy, setSortBy] = useState<'distance' | 'rating'>(initialSort === 'rating' ? 'rating' : 'distance');
  const [activeSeason, setActiveSeason] = useState<'summer' | 'winter' | null>(
    initialSeason === 'summer' || initialSeason === 'winter' ? initialSeason : null
  );
  const [activeKind, setActiveKind] = useState<'place' | 'activity' | null>(
    initialKind === 'activity' || initialKind === 'place' ? initialKind : null
  );
  // Free or paid, or no preference. Home's "Free" chip arrives with price=free.
  const [activePrice, setActivePrice] = useState<'free' | 'paid' | null>(
    initialPrice === 'free' || initialPrice === 'paid' ? initialPrice : null
  );
  // Results used to load once and never again, so a location added since the
  // app started never showed up. Bumping this on focus re-runs the query.
  const [refreshKey, setRefreshKey] = useState(0);

  /*
   * Home's "Show more" buttons arrive carrying filters, and this tab stays
   * mounted once it has been opened — NativeTabs does not tear its screens
   * down. Reading the params only into useState's initial value therefore
   * worked exactly once per app launch: press "Most liked" having already
   * visited Search, and the sort stayed where it was and nothing happened.
   * That was true of season and sort before this change too.
   *
   * Syncing during render rather than from an effect is deliberate — it is
   * React's sanctioned way to adjust state when an input changes, it lands
   * before the paint instead of causing a second one, and it does not trip the
   * cascading-render rule that setting state inside an effect does.
   *
   * Only *incoming* filters are applied. Arriving with no params at all — which
   * is what tapping the tab itself does — must leave the filters alone, or
   * every trip to another tab and back would silently wipe what the person had
   * chosen by hand.
   */
  const paramSignature = `${initialSort ?? ''}|${initialSeason ?? ''}|${initialKind ?? ''}|${initialPrice ?? ''}|${initialCategory ?? ''}`;
  const [appliedParams, setAppliedParams] = useState(paramSignature);
  if (paramSignature !== '||||' && paramSignature !== appliedParams) {
    setAppliedParams(paramSignature);
    setSortBy(initialSort === 'rating' ? 'rating' : 'distance');
    setActiveSeason(initialSeason === 'summer' || initialSeason === 'winter' ? initialSeason : null);
    setActiveKind(initialKind === 'activity' || initialKind === 'place' ? initialKind : null);
    setActivePrice(initialPrice === 'free' || initialPrice === 'paid' ? initialPrice : null);
    setActiveSlugs(initialCategory ? [initialCategory] : []);
  }

  /*
   * Which search the results on screen belong to.
   *
   * Bumped whenever the filters change, and captured by loadMore so a page that
   * arrives after the user has changed the filters can be dropped rather than
   * appended. Comparing list lengths instead is not enough — a new search that
   * also returns a full page looks identical, and page two of the old search
   * would be spliced onto page one of the new one.
   */
  const searchGeneration = useRef(0);

  /*
   * What the badge on the filter button counts.
   *
   * Everything the sheet can set, not just the categories: the sheet is now the
   * only way to reach kind, season and price, so a badge that ignored them
   * would say "none" while three filters were quietly on.
   */
  const activeFilterCount =
    activeSlugs.length + (activeKind ? 1 : 0) + (activeSeason ? 1 : 0) + (activePrice ? 1 : 0);

  /*
   * How many rows are on screen, and which search produced them.
   *
   * Coming back from a location used to dump you at the top of page one. The
   * focus refresh below re-ran the query, the query always asked for one page,
   * and fifty rows replaced the four hundred someone had scrolled through — so
   * the list jumped to the start and the scrolling was wasted.
   *
   * Refreshing is still right (a location added since the app opened has to
   * appear), so instead of shrinking the list the refresh asks for as many rows
   * as are already shown. Same content, same length, same scroll position, just
   * up to date. Refs rather than state because the effect reads them: putting
   * results.length in its dependencies would make every appended page trigger
   * another fetch.
   */
  const loadedCount = useRef(0);
  const [searchFailed, setSearchFailed] = useState(false);
  const lastFilterKey = useRef<string | null>(null);
  const loadingMoreRef = useRef(false);
  // What was in the search box last time the query ran, so the effect can tell
  // typing (which is worth waiting out) from every other reason it re-runs.
  // Seeded with the empty box the screen actually opens with, so the first
  // search — which nobody typed — is not made to wait for a keystroke.
  const lastQueryText = useRef('');

  useFocusEffect(
    useCallback(() => {
      setRefreshKey((key) => key + 1);
    }, [])
  );

  useEffect(() => {
    fetchCategories(supabase)
      .then(setCategories)
      .catch((err) => {
        // Losing the chips degrades filtering rather than the results, so this
        // does not take over the screen — but it must not vanish either.
        console.error('Failed to load categories', err);
        setCategories([]);
      });
  }, []);

  useEffect(() => {
    if (!coords) return;
    let cancelled = false;
    searchGeneration.current += 1;
    const trimmed = query.trim();

    // A changed filter starts over at one page; anything else — coming back to
    // the tab, a location added elsewhere — keeps what is already on screen.
    const filterKey = JSON.stringify([trimmed, [...activeSlugs].sort(), sortBy, activeSeason, activeKind, activePrice]);
    const isRefresh = lastFilterKey.current === filterKey;
    lastFilterKey.current = filterKey;
    const wanted = isRefresh
      ? Math.min(Math.max(PAGE_SIZE, loadedCount.current), MAX_REFRESH_ROWS)
      : PAGE_SIZE;

    /*
     * The wait is for typing, and only for typing.
     *
     * It exists so that a word does not become one request per letter. Tapping
     * a category, changing the sort, or coming back to the tab each happen once
     * and are already the user's final answer, so making them wait 300ms was
     * latency bought for nothing. Still a timeout at zero rather than a direct
     * call, so the cleanup below can cancel it either way.
     */
    const debounced = lastQueryText.current !== trimmed;
    lastQueryText.current = trimmed;

    const timeout = setTimeout(() => {
      setLoading(true);
      fetchNearbyLocations(supabase, {
        lat: coords.latitude,
        lng: coords.longitude,
        radiusM: SEARCH_RADIUS_M,
        categorySlugs: activeSlugs,
        searchQuery: trimmed.length > 0 ? trimmed : null,
        sort: sortBy,
        season: activeSeason,
        price: activePrice,
        kind: activeKind,
        maxResults: wanted,
      })
        .then((result) => {
          if (cancelled) return;
          setResults(result);
          setSearchFailed(false);
          loadedCount.current = result.length;
          // total_count is on every row and identical across them; with no rows
          // there is nothing to read it from, and the answer is zero anyway.
          setTotalCount(result[0]?.total_count ?? 0);

          /*
           * A different search is a different list, so it starts at its own top
           * rather than wherever the last one had been scrolled to. A refresh is
           * the opposite case and is left alone deliberately — the whole point
           * of it is that the position survives.
           *
           * The arrow has to be put away by hand here. It is driven by onScroll,
           * and a list that jumps to the top because its data was replaced does
           * not necessarily emit one — which left it hovering over the first
           * card, offering to take you where you already were.
           */
          if (!isRefresh) {
            scrollTopShown.current = false;
            setShowScrollTop(false);
            listRef.current?.scrollToOffset({ offset: 0, animated: false });
          }
        })
        .catch((err) => {
          // "Nothing matched your search" is a statement about the search, and
          // a failed request has not made one.
          console.error('Search failed', err);
          if (cancelled) return;
          setResults([]);
          loadedCount.current = 0;
          setTotalCount(0);
          setSearchFailed(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
          // Not guarded on `cancelled`: if this request was superseded, the one
          // that replaced it is not the pull, and leaving the flag set would
          // strand the spinner at the top of the list with nothing behind it.
          setRefreshing(false);
        });
    }, debounced ? 300 : 0);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [coords, query, activeSlugs, sortBy, activeSeason, activeKind, activePrice, refreshKey]);

  const cards = results.map(nearbyLocationToCard);
  const sortLabelKey = SORT_OPTIONS.find((o) => o.key === sortBy)?.labelKey ?? 'search.sortDistance';
  const hasMore = results.length < totalCount;

  /*
   * The next fifty, appended.
   *
   * Guarded on loading as well as loadingMore: FlatList fires onEndReached
   * while the first page is still in flight (an empty list is scrolled to its
   * end by definition), which would fetch page two and prepend it to nothing.
   *
   * Paging by offset is only sound because migration 0088 gave the RPC a total
   * order. Before it the rating sort left every unrated row tied, and measured
   * against live data consecutive pages shared four rows while four others
   * became unreachable.
   *
   * The in-flight guard is a ref, not the loadingMore state. onEndReached fires
   * several times in the same frame as the list settles, and a state update is
   * not visible to the calls that follow it — so three of them all saw
   * loadingMore === false, all fetched offset 50, and the same fifty rows were
   * appended three times. A ref changes on the spot.
   */
  const loadMore = useCallback(() => {
    if (!coords || loading || loadingMoreRef.current || !hasMore) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const generation = searchGeneration.current;
    const trimmed = query.trim();
    fetchNearbyLocations(supabase, {
      lat: coords.latitude,
      lng: coords.longitude,
      radiusM: SEARCH_RADIUS_M,
      categorySlugs: activeSlugs,
      searchQuery: trimmed.length > 0 ? trimmed : null,
      sort: sortBy,
      season: activeSeason,
      price: activePrice,
      kind: activeKind,
      maxResults: PAGE_SIZE,
      offset: results.length,
    })
      .then((next) => {
        // Belongs to a search the user has since moved on from.
        if (generation !== searchGeneration.current) return;
        setResults((current) => {
          const grown = [...current, ...next];
          loadedCount.current = grown.length;
          return grown;
        });
      })
      .catch(() => {
        // Leave what is already shown; the next scroll retries.
      })
      .finally(() => {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      });
    // loadingMore is deliberately absent: the guard is loadingMoreRef, and
    // depending on the state as well would rebuild this callback on every page
    // for no benefit.
  }, [coords, loading, hasMore, query, activeSlugs, sortBy, activeSeason, activeKind, activePrice, results.length]);

  /*
   * Drag down from the top to ask the database again.
   *
   * The same path the tab already takes when you come back to it — bump
   * refreshKey and the effect re-runs, asking for as many rows as are on screen
   * rather than the first page, so the list keeps its length and its position.
   * The spinner is cleared where the request settles.
   */
  const onPullToRefresh = useCallback(() => {
    setRefreshing(true);
    setRefreshKey((key) => key + 1);
  }, []);

  /*
   * onScroll runs on every frame of a drag, so this compares against a ref and
   * only touches state when the answer actually changes. Setting it each time
   * would re-render the whole list sixty times a second to keep telling it the
   * same thing.
   */
  const onListScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const past = event.nativeEvent.contentOffset.y > SCROLL_TOP_AFTER_PX;
    if (past === scrollTopShown.current) return;
    scrollTopShown.current = past;
    setShowScrollTop(past);
  }, []);

  const trimmedCategoryQuery = categoryQuery.trim().toLowerCase();
  const sortedCategories = sortCategoriesByLabel(categories, t, i18n.language);
  const visibleCategories = trimmedCategoryQuery
    ? sortedCategories.filter((c) =>
        categoryLabel(t, c.slug, c.name).toLowerCase().includes(trimmedCategoryQuery)
      )
    : sortedCategories;

  // Reset the search each time the picker closes so it reopens showing everything.
  const closePicker = () => {
    setPickerVisible(false);
    setCategoryQuery('');
  };

  /*
   * Every filter that is on, as a chip you can take off. Show, season and
   * price are outlined in teal; categories in their own colour, as in the
   * mockup, so the row says what kind of thing is being filtered.
   */
  const chips: { key: string; label: string; line: string; remove: () => void }[] = [
    ...(activeKind
      ? [{ key: 'kind', label: activeKind === 'activity' ? t('search.onlyActivities') : t('search.onlyPlaces'), line: palette.tealBright, remove: () => setActiveKind(null) }]
      : []),
    ...(activeSeason
      ? [{ key: 'season', label: activeSeason === 'summer' ? t('search.summer') : t('search.winter'), line: palette.tealBright, remove: () => setActiveSeason(null) }]
      : []),
    ...(activePrice
      ? [{ key: 'price', label: activePrice === 'free' ? t('search.free') : t('search.paid'), line: palette.tealBright, remove: () => setActivePrice(null) }]
      : []),
    ...activeSlugs.map((slug) => {
      const found = categories.find((c) => c.slug === slug);
      return {
        key: `cat-${slug}`,
        label: categoryLabel(t, slug, found?.name ?? slug),
        line: resolvedScheme === 'dark' ? categoryTint(slug) : tileColor(slug),
        remove: () => setActiveSlugs((current) => current.filter((s) => s !== slug)),
      };
    }),
  ];

  // Chosen categories first in the sheet, so what is on is found without scrolling.
  const orderedCategories = [
    ...visibleCategories.filter((c) => activeSlugs.includes(c.slug)),
    ...visibleCategories.filter((c) => !activeSlugs.includes(c.slug)),
  ];

  const toggleRow = (on: boolean, label: string, onPress: () => void, icon?: 'calendar' | 'pin') => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[
        styles.pill,
        { borderColor: on ? palette.teal : palette.border, backgroundColor: on ? palette.teal : 'transparent' },
      ]}>
      {icon === 'calendar' && <CalendarIcon color={on ? '#FFFFFF' : palette.text} size={17} />}
      {icon === 'pin' && <PinIcon color={on ? '#FFFFFF' : palette.text} size={17} />}
      {/* "Evenemang" beside its icon only just fits a third of a 390-wide screen; shrink rather than clip on narrower phones. */}
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.pillText, { flexShrink: 1, color: on ? '#FFFFFF' : palette.text }]}>
        {label}
      </Text>
    </Pressable>
  );

  const emptyHint = activeFilterCount > 0 ? t('redesign.tryRemovingFilter') : t('redesign.tryAnotherWord');

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <View style={styles.searchBar}>
            <SearchIcon color={palette.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('redesign.searchPlaces')}
              accessibilityLabel={t('redesign.searchPlaces')}
              placeholderTextColor={palette.textMuted}
              style={styles.searchInput}
              returnKeyType="search"
            />
            {query.length > 0 && (
              <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel={t('search.clear')} style={styles.searchClear}>
                <CloseIcon color={palette.textMuted} size={16} />
              </Pressable>
            )}
            <Pressable
              onPress={() => setPickerVisible(true)}
              accessibilityRole="button"
              accessibilityLabel={t('redesign.filter')}
              style={styles.filterButton}>
              <FilterIcon color={palette.text} />
              {activeFilterCount > 0 && (
                <View style={[styles.filterBadge, { backgroundColor: palette.teal }]}>
                  <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
                </View>
              )}
            </Pressable>
          </View>
        </View>

        {chips.length > 0 && (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chipRowContent}>
              {chips.map((chip) => (
                <Pressable
                  key={chip.key}
                  onPress={chip.remove}
                  accessibilityRole="button"
                  accessibilityLabel={t('redesign.removeFilter', { name: chip.label })}
                  style={styles.chipHit}>
                  <View style={[styles.chip, { borderColor: chip.line }]}>
                    <Text style={[styles.chipText, { color: palette.text }]}>{chip.label}</Text>
                    <CloseIcon color={palette.textMuted} size={14} strokeWidth={2.4} />
                  </View>
                </Pressable>
              ))}
            </ScrollView>
            <View style={styles.clearRow}>
              <Pressable
                onPress={() => {
                  setActiveSlugs([]);
                  setActiveSeason(null);
                  setActiveKind(null);
                  setActivePrice(null);
                }}
                hitSlop={6}>
                <Text style={[styles.clearText, { color: palette.dangerText }]}>{t('redesign.clearAllFilters')}</Text>
              </Pressable>
            </View>
          </>
        )}

        {cards.length > 0 && (
          <View style={styles.metaRow}>
            {/* totalCount, not cards.length: the list holds one page, and printing
                its length printed the page size. */}
            <Text style={[styles.count, { color: palette.textMuted }]}>
              {t('redesign.results', { count: totalCount, formatted: totalCount.toLocaleString('sv-SE') })}
            </Text>
            <Pressable
              onPress={() => setSortBy((current) => (current === 'distance' ? 'rating' : 'distance'))}
              accessibilityRole="button"
              accessibilityLabel={t('redesign.sortedBy', { choice: t(sortLabelKey) })}
              style={styles.sortButton}>
              <Text style={[styles.sortText, { color: palette.text }]}>{t(sortLabelKey)}</Text>
              <SortIcon color={palette.text} />
            </Pressable>
          </View>
        )}

        {/* The list is replaced by a spinner only for the very first load;
            swapping it out on a refresh threw away the scroll position. */}
        {loading && cards.length === 0 ? (
          <ActivityIndicator style={styles.loadingIndicator} color={palette.accent} />
        ) : (
          <FlatList
            ref={listRef}
            data={cards}
            keyExtractor={(item) => item.id}
            contentContainerStyle={[styles.listContent, cards.length === 0 && { flexGrow: 1 }]}
            onScroll={onListScroll}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onPullToRefresh}
                tintColor={palette.accent}
                colors={[palette.accent]}
                progressBackgroundColor={palette.surface}
              />
            }
            ListEmptyComponent={
              // A failed search has not made a statement about what exists.
              searchFailed ? (
                <Text style={[styles.failedText, { color: palette.textMuted }]}>{t('common.somethingWentWrong')}</Text>
              ) : (
                <View style={styles.empty}>
                  <View style={[styles.emptyIcon, { backgroundColor: palette.surfaceRaised }]}>
                    <SearchIcon color={palette.tealBright} size={38} strokeWidth={1.8} />
                  </View>
                  <Text style={[styles.emptyTitle, { color: palette.text }]}>{t('redesign.noPlacesFound')}</Text>
                  <Text style={[styles.emptyText, { color: palette.textMuted }]}>{emptyHint}</Text>
                </View>
              )
            }
            onEndReached={loadMore}
            onEndReachedThreshold={1.5}
            ListFooterComponent={
              loadingMore ? <ActivityIndicator style={styles.footerLoader} color={palette.accent} /> : undefined
            }
            renderItem={({ item }) => (
              <SearchResultCard
                location={item}
                liked={favoriteIds.has(item.id)}
                bookmarked={bucketListIds.has(item.id)}
                onToggleLike={() => toggleFavorite(item.id)}
                onToggleBookmark={() => toggleBucketList(item.id)}
                onPress={() => router.push({ pathname: '/location/[id]', params: { id: item.id } })}
              />
            )}
          />
        )}

        {showScrollTop && (
          <Pressable
            style={[styles.scrollTopButton, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}
            accessibilityLabel={t('search.backToTop')}
            accessibilityRole="button"
            onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}>
            <SortIcon color={palette.text} />
          </Pressable>
        )}
      </SafeAreaView>

      <Modal visible={pickerVisible} animationType="slide" transparent onRequestClose={closePicker}>
        {/* A Modal is its own window on Android and does not inherit the
            activity's adjustResize, so the keyboard is handled here. */}
        <KeyboardAvoidingView
          style={[styles.backdrop, { paddingBottom: insets.bottom }]}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.backdropTap} onPress={closePicker} accessibilityLabel={t('redesign.closeFilter')} />
          <View style={[styles.sheet, { backgroundColor: palette.surface }]} accessibilityViewIsModal>
            <View style={[styles.grabber, { backgroundColor: palette.borderStrong }]} />
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={[styles.sheetTitle, { color: palette.text }]}>
                {t('redesign.filter')}
              </Text>
              <Pressable
                onPress={closePicker}
                accessibilityRole="button"
                accessibilityLabel={t('redesign.close')}
                style={[styles.sheetClose, { backgroundColor: palette.surfaceMuted }]}>
                <CloseIcon color={palette.text} />
              </Pressable>
            </View>

            <View style={styles.groups}>
              <View style={styles.group}>
                <Text style={[styles.groupLabel, { color: palette.textMuted }]}>{t('redesign.show')}</Text>
                {toggleRow(activeKind === 'activity', t('search.onlyActivities'), () => setActiveKind((c) => (c === 'activity' ? null : 'activity')), 'calendar')}
                {toggleRow(activeKind === 'place', t('search.onlyPlaces'), () => setActiveKind((c) => (c === 'place' ? null : 'place')), 'pin')}
              </View>
              <View style={styles.group}>
                <Text style={[styles.groupLabel, { color: palette.textMuted }]}>{t('redesign.season')}</Text>
                {toggleRow(activeSeason === 'summer', t('search.summer'), () => setActiveSeason((c) => (c === 'summer' ? null : 'summer')))}
                {toggleRow(activeSeason === 'winter', t('search.winter'), () => setActiveSeason((c) => (c === 'winter' ? null : 'winter')))}
              </View>
              <View style={styles.group}>
                <Text style={[styles.groupLabel, { color: palette.textMuted }]}>{t('redesign.price')}</Text>
                {toggleRow(activePrice === 'free', t('search.free'), () => setActivePrice((c) => (c === 'free' ? null : 'free')))}
                {toggleRow(activePrice === 'paid', t('search.paid'), () => setActivePrice((c) => (c === 'paid' ? null : 'paid')))}
              </View>
            </View>

            <View style={styles.catHeader}>
              <Text style={[styles.groupLabel, { color: palette.textMuted }]}>{t('redesign.categories')}</Text>
              <View style={[styles.catSearch, { borderColor: palette.border }]}>
                <SearchIcon color={palette.textMuted} size={19} />
                <TextInput
                  value={categoryQuery}
                  onChangeText={setCategoryQuery}
                  placeholder={t('search.searchCategories')}
                  accessibilityLabel={t('search.searchCategories')}
                  placeholderTextColor={palette.textMuted}
                  style={[styles.catSearchInput, { color: palette.text }]}
                  autoCorrect={false}
                  autoCapitalize="none"
                />
              </View>
            </View>
            <ScrollView style={styles.catList} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
              {orderedCategories.length === 0 ? (
                <Text style={[styles.failedText, { color: palette.textMuted }]}>{t('search.noCategoriesMatch')}</Text>
              ) : (
                orderedCategories.map((category) => {
                  const on = activeSlugs.includes(category.slug);
                  return (
                    <Pressable
                      key={category.slug}
                      onPress={() =>
                        setActiveSlugs((current) =>
                          on ? current.filter((s) => s !== category.slug) : [...current, category.slug]
                        )
                      }
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      style={[
                        styles.catRow,
                        on
                          ? { backgroundColor: resolvedScheme === 'dark' ? '#1D3033' : palette.tealMist, borderRadius: 12, marginBottom: 4, borderBottomColor: 'transparent' }
                          : { borderBottomColor: palette.hairline },
                      ]}>
                      <View
                        style={[
                          styles.catDot,
                          { backgroundColor: resolvedScheme === 'dark' ? categoryTint(category.slug) : tileColor(category.slug) },
                        ]}
                      />
                      <Text style={[styles.catName, { color: palette.text, fontFamily: on ? Fonts.semibold : Fonts.regular }]}>
                        {categoryLabel(t, category.slug, category.name)}
                      </Text>
                      {on && <CheckIcon color={palette.tealBright} />}
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
            {/* Reset and Show (mockup: SearchFilter). The search reruns as each
                filter changes, so the count is already the answer. */}
            <View style={[styles.filterFooter, { borderTopColor: palette.hairline }]}>
              <Pressable
                onPress={() => {
                  setActiveSlugs([]);
                  setActiveSeason(null);
                  setActiveKind(null);
                  setActivePrice(null);
                }}
                accessibilityRole="button"
                style={[styles.resetButton, { backgroundColor: palette.surfaceMuted }]}>
                <Text style={[styles.footerText, { color: activeFilterCount > 0 ? palette.text : palette.textMuted }]}>{t('redesign.resetFilters')}</Text>
              </Pressable>
              <Pressable
                onPress={closePicker}
                accessibilityRole="button"
                accessibilityLiveRegion="polite"
                style={[styles.showButton, { backgroundColor: loading || totalCount > 0 ? palette.teal : palette.surfaceMuted }]}>
                <Text style={[styles.footerText, { color: loading || totalCount > 0 ? '#FFFFFF' : palette.textMuted }]}>
                  {loading
                    ? t('redesign.filter')
                    : totalCount > 0
                      ? t('redesign.showResults', { count: totalCount, formatted: totalCount.toLocaleString('sv-SE') })
                      : t('redesign.noPlacesFound')}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const createStyles = (c: PaletteColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    safeArea: { flex: 1 },
    header: { paddingTop: 16, paddingHorizontal: 16 },
    searchBar: {
      height: 52,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surfaceRaised,
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: 15,
      gap: 11,
    },
    searchInput: { flex: 1, minWidth: 0, height: 48, padding: 0, color: c.text, fontSize: 16, fontFamily: Fonts.regular },
    searchClear: { paddingHorizontal: 4 },
    filterButton: {
      width: 56,
      height: 50,
      borderLeftWidth: 1,
      borderLeftColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filterBadge: {
      position: 'absolute',
      right: 7,
      top: 5,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    filterBadgeText: { color: '#FFFFFF', fontSize: 11, lineHeight: 14, fontFamily: Fonts.bold },
    // Must not shrink: the results list below takes the rest of the column, and
    // a horizontal ScrollView allowed to shrink was squeezed to a sliver.
    chipRow: { flexGrow: 0, flexShrink: 0 },
    chipRowContent: { gap: 8, paddingTop: 8, paddingHorizontal: 16 },
    chipHit: { height: 44, justifyContent: 'center' },
    chip: {
      height: 36,
      paddingLeft: 13,
      paddingRight: 11,
      borderRadius: 18,
      borderWidth: 1.5,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    chipText: { fontSize: 14, fontFamily: Fonts.semibold },
    clearRow: { paddingHorizontal: 16, height: 40, justifyContent: 'center', alignItems: 'flex-start' },
    clearText: { fontSize: 14, fontFamily: Fonts.semibold },
    metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
    count: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
    sortButton: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
    sortText: { fontSize: 14, fontFamily: Fonts.semibold },
    loadingIndicator: { marginTop: 40 },
    listContent: { gap: 10, paddingHorizontal: 16, paddingBottom: 20 },
    failedText: { paddingVertical: 24, textAlign: 'center', fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 30 },
    emptyIcon: { width: 84, height: 84, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
    emptyTitle: { marginTop: 20, fontSize: 21, lineHeight: 28, fontFamily: Fonts.bold, letterSpacing: -0.21 },
    emptyText: { marginTop: 6, fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular, textAlign: 'center' },
    footerLoader: { marginVertical: 16 },
    scrollTopButton: {
      position: 'absolute',
      right: 16,
      bottom: 16,
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    backdrop: { flex: 1, backgroundColor: 'rgba(4,4,6,0.62)' },
    backdropTap: { height: 56 },
    sheet: { flex: 1, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingTop: 10 },
    grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: 6,
      paddingHorizontal: 16,
    },
    sheetTitle: { fontSize: 20, lineHeight: 26, fontFamily: Fonts.bold, letterSpacing: -0.2 },
    sheetClose: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    groups: { flexDirection: 'row', gap: 9, paddingTop: 8, paddingHorizontal: 16 },
    group: { flex: 1, gap: 8 },
    groupLabel: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.medium },
    pill: {
      height: 44,
      borderRadius: 22,
      borderWidth: 1.5,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    pillText: { fontSize: 15, fontFamily: Fonts.semibold },
    catHeader: { paddingTop: 16, paddingHorizontal: 16, paddingBottom: 6, gap: 8 },
    catSearch: {
      height: 46,
      borderRadius: 13,
      borderWidth: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 13,
    },
    catSearchInput: { flex: 1, minWidth: 0, height: 44, padding: 0, fontSize: 16, fontFamily: Fonts.regular },
    catList: { flex: 1 },
    filterFooter: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 12, paddingHorizontal: 16, paddingBottom: 12, borderTopWidth: 1 },
    resetButton: { height: 50, paddingHorizontal: 18, borderRadius: 13, justifyContent: 'center' },
    showButton: { flex: 1, height: 50, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    footerText: { fontSize: 16, fontFamily: Fonts.semibold },
    catRow: {
      height: 48,
      paddingHorizontal: 12,
      borderBottomWidth: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    catDot: { width: 14, height: 14, borderRadius: 7 },
    catName: { flex: 1, fontSize: 16 },
  });
