import {
  acknowledgeWarning,
  deleteShare,
  featuredV2,
  fetchLists,
  fetchMyAchievementCountsV2,
  fetchMyActiveBan,
  fetchMyAddedLocations,
  fetchMyBanAppeals,
  fetchMyListShares,
  fetchMyOrganisations,
  fetchMyReviews,
  fetchMyShares,
  fetchProfile,
  fetchSavedLists,
  fetchSavedLocations,
  fetchWarningsForUser,
  hasAchievements,
  markForRole,
  shareLocation,
  submitBanAppeal,
  summariseV2,
  type BadgeStateV2,
  type LevelV2,
  type LocationList,
  type LocationShare,
  type MyAddedLocation,
  type MyReview,
  type PublicList,
  type SavedLocation,
  type SharedList,
  type UserBan,
  type UserRole,
  type UserWarning,
} from '@locastar/shared';
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path, SvgXml } from 'react-native-svg';

import { BadgeArt, LevelShield } from '@/components/redesign/badge-parts';
import { Input } from '@/components/redesign/form';
import { LetterTile } from '@/components/redesign/private-event';
import {
  BellIcon,
  BookmarkIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DirectionsIcon,
  HeartIcon,
  LockIcon,
  PencilIcon,
  PinIcon,
  ShareIcon,
  StarIcon,
  StarRow,
} from '@/components/redesign/icons';
import { LocaStarLogo } from '@/components/locastar-logo';
import { Chips, EmptyTab, GridCard, NewListTile, RowCard, SquareAvatar, StackListCard } from '@/components/redesign/profile-parts';
import { tileColor } from '@/components/redesign/place-tile';
import { NORTH_STAR_MARK } from '@/components/redesign/title-art';
import { timeAgo } from '@/lib/time-ago';
import { ConfirmDialog, Sheet, SheetButton } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { ShareModal } from '@/components/share-modal';
import { Fonts } from '@/constants/design';
import { BottomTabInset } from '@/constants/theme';
import { usePalette } from '@/hooks/use-palette';
import { useSaves } from '@/hooks/use-saves';
import { useAuth } from '@/lib/auth-context';
import { categoryLabel } from '@/lib/categories';
import { openDirections } from '@/lib/directions';
import { photoUrl } from '@/lib/location-adapters';
import { useNotificationsBadge } from '@/lib/notifications-context';
import { supabase } from '@/lib/supabase';

/*
 * Profile (mockup: Profile and its tabs). The old screen was a menu of links
 * to separate Saved, Lists, Reviews and Added screens; the redesign puts all
 * six on the profile itself, under a strip of tabs, and moves the menu
 * (badges, Friends, Settings, About, Feedback, Admin, Log out) behind the
 * header.
 */

const TAB_KEYS = ['liked', 'bookmark', 'shared', 'lists', 'reviews', 'added'] as const;
type Tab = (typeof TAB_KEYS)[number];

// The mockup's colour for each tab's icon and underline.
const TAB_COLOUR: Record<Tab, string> = {
  liked: '#F28AA0',
  bookmark: '#86B0F5',
  shared: '#B4B6BD',
  lists: '#4FC0C4',
  reviews: '#E8A93B',
  added: '#C980CB',
};

const LIST_STACK: [string, string, string][] = [
  ['#1E2947', '#723E5A', '#3A5B50'],
  ['#1E2947', '#3A5B50', '#69316B'],
  ['#2B2440', '#7A5518', '#34507F'],
];

type Data = {
  liked: SavedLocation[];
  bookmarks: SavedLocation[];
  shares: LocationShare[];
  listShares: SharedList[];
  likedLists: PublicList[];
  lists: LocationList[];
  reviews: MyReview[];
  added: MyAddedLocation[];
};

const EMPTY: Data = { liked: [], bookmarks: [], shares: [], listShares: [], likedLists: [], lists: [], reviews: [], added: [] };

export default function ProfileScreen() {
  const { session } = useAuth();
  const router = useRouter();
  const palette = usePalette();
  const { t, i18n } = useTranslation();
  const { unreadCount, refreshAttention } = useNotificationsBadge();
  const { bucketListIds, toggleBucketList } = useSaves();

  /*
   * ?tab=bookmark opens a tab directly — Home's "My bookmarks · See all" lands
   * here, as the mockup links it. A new param switches the tab once, by
   * adjusting state during render rather than in an effect, and then the
   * person's own taps win.
   */
  const { tab: tabParam } = useLocalSearchParams<{ tab?: string }>();
  const asTab = (v?: string): Tab | null => (v && (TAB_KEYS as readonly string[]).includes(v) ? (v as Tab) : null);
  const [tab, setTab] = useState<Tab>(asTab(tabParam) ?? 'liked');
  const [seenParam, setSeenParam] = useState(tabParam);
  if (tabParam !== seenParam) {
    setSeenParam(tabParam);
    const next = asTab(tabParam);
    if (next) setTab(next);
  }
  const [likedKind, setLikedKind] = useState<'all' | 'places' | 'lists'>('all');
  const [addedKind, setAddedKind] = useState<'all' | 'places' | 'events'>('all');
  const [data, setData] = useState<Data>(EMPTY);
  // When the tabs were loaded, for "2 weeks ago" (read once, not during render).
  const [now, setNow] = useState(0);
  const [myNorthStar, setMyNorthStar] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [myRole, setMyRole] = useState<UserRole>('user');
  const [myLevel, setMyLevel] = useState<LevelV2 | null>(null);
  const [pictureBadges, setPictureBadges] = useState<BadgeStateV2[]>([]);
  const [myBan, setMyBan] = useState<UserBan | null>(null);
  const [appealPending, setAppealPending] = useState(false);
  const [myWarnings, setMyWarnings] = useState<UserWarning[]>([]);
  const [appealOpen, setAppealOpen] = useState(false);
  const [appealText, setAppealText] = useState('');
  const [appealFailed, setAppealFailed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const [shareTarget, setShareTarget] = useState<string | null>(null);
  const [endedEvent, setEndedEvent] = useState<MyAddedLocation | null>(null);
  // "Shared by me" on one place: who has it, and who is being taken off (applied on close, so Undo costs nothing).
  const [sharedSheet, setSharedSheet] = useState<{ locationId: string; name: string; rows: LocationShare[] } | null>(null);
  const [removing, setRemoving] = useState<Set<string>>(new Set());
  const [stopAllAsk, setStopAllAsk] = useState(false);
  // When the page was read: "has this event ended?" may not read the clock while rendering.
  const [loadedAt, setLoadedAt] = useState(0);

  const load = useCallback(() => {
    if (!session) return () => {};
    const me = session.user.id;
    let cancelled = false;
    refreshAttention();
    Promise.all([
      fetchSavedLocations(supabase, me, 'favorite'),
      fetchSavedLocations(supabase, me, 'bucket_list'),
      fetchMyShares(supabase, me),
      fetchMyListShares(supabase, me),
      fetchSavedLists(supabase, me),
      fetchLists(supabase, me),
      fetchMyReviews(supabase, me),
      fetchMyAddedLocations(supabase, me),
    ])
      .then(([liked, bookmarks, shares, listShares, likedLists, lists, reviews, added]) => {
        if (cancelled) return;
        setData({ liked, bookmarks, shares, listShares, likedLists, lists, reviews, added });
        setNow(Date.now());
        setLoadedAt(Date.now());
        setLoadFailed(false);
      })
      .catch((err) => {
        // Not empty tabs: "you have liked nothing" would be a claim about you.
        console.error('Failed to load the profile', err);
        if (!cancelled) setLoadFailed(true);
      });
    fetchMyActiveBan(supabase, me)
      .then(async (ban) => {
        if (cancelled) return;
        setMyBan(ban);
        if (!ban) return;
        const appeals = await fetchMyBanAppeals(supabase, me).catch(() => []);
        if (!cancelled) setAppealPending(appeals.some((a) => a.banId === ban.id && a.status === 'pending'));
      })
      .catch((err) => console.error('Failed to load your ban status', err));
    fetchWarningsForUser(supabase, me)
      .then((warnings) => {
        if (!cancelled) setMyWarnings(warnings.filter((w) => !w.acknowledgedAt));
      })
      .catch(() => {});
    fetchProfile(supabase, me)
      .then(async (profile) => {
        if (cancelled) return;
        setAvatarUrl(profile.avatar_url);
        setUsername(profile.username);
        setMyRole(profile.role);
        if (!hasAchievements(profile.role)) return;
        // Organisation accounts collect no points (2026-12-18).
        const orgs = await fetchMyOrganisations(supabase).catch(() => []);
        if (cancelled || orgs.some((o) => o.role === 'admin')) return;
        const counts = await fetchMyAchievementCountsV2(supabase);
        if (!counts) return;
        if (cancelled) return;
        const summary = summariseV2(counts, Date.now());
        setMyLevel(summary.level);
        setMyNorthStar(summary.northStar);
        // Nothing chosen yet — including choices made in the old app, whose
        // badge names no longer exist — shows three you have earned, so the
        // column the mockup draws is there from the first badge on.
        const chosen = featuredV2(summary, profile.featured_badges);
        setPictureBadges(chosen.length > 0 ? chosen : summary.badges.filter((b) => b.earned).slice(0, 3));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session, refreshAttention]);

  useFocusEffect(load);

  if (!session) {
    return (
      <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: palette.background }]}>
        <ScrollView contentContainerStyle={styles.outContent}>
          <Text accessibilityRole="header" style={[styles.pageTitle, { color: palette.text }]}>
            {t('tabs.profile')}
          </Text>
          {/* Centred on the page (mockup: ProfileOut): the logo, the invitation, Log in and Create account. */}
          <View style={styles.outHero}>
            <LocaStarLogo size={84} />
            <Text style={[styles.outTitle, { color: palette.text }]}>{t('redesign.makeItYours')}</Text>
            <Text style={[styles.outBody, { color: palette.textMuted }]}>{t('redesign.makeItYoursBody')}</Text>
            <View style={{ alignSelf: 'stretch', gap: 9 }}>
              <SheetButton label={t('common.logIn')} onPress={() => router.push('/sign-in')} />
              <SheetButton tone="quiet" label={t('common.createAccount')} onPress={() => router.push('/sign-up')} />
            </View>
          </View>
          {/* Both work signed out: Settings holds language and theme, About the Terms. */}
          <View style={[styles.menuCard, { backgroundColor: palette.surface }]}>
            {[
              { label: t('menu.settings'), go: () => router.push('/settings' as never), d: ['M4 7h9M17 7h3M4 17h3M11 17h9'], c: [[15, 7], [9, 17]] as [number, number][] },
              { label: t('redesign.aboutLocastar'), go: () => router.push('/about'), d: ['M12 11v5M12 7.7v.1'], c: [] as [number, number][], ring: true },
            ].map((row, i) => (
              <Pressable key={row.label} onPress={row.go} accessibilityRole="button" style={[styles.outRow, { borderTopColor: i ? palette.hairline : 'transparent' }]}>
                <View style={[styles.outIcon, { backgroundColor: palette.surfaceMuted }]}>
                  <Svg width={21} height={21} viewBox="0 0 24 24" fill="none" stroke={palette.textMuted} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                    {row.ring && <Circle cx={12} cy={12} r={9} />}
                    {row.c.map(([cx, cy]) => (
                      <Circle key={`${cx}${cy}`} cx={cx} cy={cy} r={2.3} />
                    ))}
                    {row.d.map((d) => (
                      <Path key={d} d={d} />
                    ))}
                  </Svg>
                </View>
                <Text style={[styles.outRowText, { color: palette.text }]}>{row.label}</Text>
                <ChevronRightIcon color={palette.textMuted} size={16} />
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const dateFmt = (iso: string, withYear = false) =>
    new Date(iso).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', {
      day: 'numeric',
      month: withYear ? 'long' : 'short',
      ...(withYear ? { year: 'numeric' } : {}),
    });
  const ratingLine = (rating: number, count: number) =>
    count > 0 ? `${rating.toFixed(1)} · ${t('redesign.reviewCount', { count })}` : t('redesign.noReviewsYet');
  const typeOf = (slug: string | null, startsAt: string | null) => {
    const label = categoryLabel(t, slug ?? 'other', t('form.otherCategory'));
    return startsAt ? `${label} · ${dateFmt(startsAt)}` : label;
  };
  const openLocation = (id: string) => router.push({ pathname: '/location/[id]', params: { id } });
  const openList = (id: string) => router.push({ pathname: '/lists/[id]', params: { id } });

  const received = data.shares.filter((s) => s.direction === 'received');
  const sent = data.shares.filter((s) => s.direction === 'sent');
  // One card per place, however many people it went to.
  const sentByPlace = Array.from(
    sent.reduce((map, share) => map.set(share.location_id, [...(map.get(share.location_id) ?? []), share]), new Map<string, LocationShare[]>()),
    ([locationId, rows]) => ({ locationId, rows })
  );
  const listsReceived = data.listShares.filter((l) => l.direction === 'received');
  const listsSent = data.listShares.filter((l) => l.direction === 'sent');
  const personName = (u: string | null, d: string | null) => u ?? d ?? t('guests.someone');
  const sharedCount = received.length + listsReceived.length + sentByPlace.length + listsSent.length;

  const counts: Record<Tab, number> = {
    liked: data.liked.length + data.likedLists.length,
    bookmark: data.bookmarks.length,
    shared: sharedCount,
    lists: data.lists.length,
    reviews: data.reviews.length,
    added: data.added.length,
  };
  const tabs: { key: Tab; label: string; icon: (c: string) => ReactNode }[] = [
    { key: 'liked', label: t('redesign.tabLiked'), icon: (c) => <HeartIcon color={c} filled size={18} /> },
    { key: 'bookmark', label: t('redesign.tabBookmarks'), icon: (c) => <BookmarkIcon color={c} filled fillColor={c} size={17} /> },
    { key: 'shared', label: t('redesign.tabShared'), icon: (c) => <ShareIcon color={c} size={18} /> },
    {
      key: 'lists',
      label: t('redesign.tabMyLists'),
      icon: (c) => (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth={2} strokeLinecap="round">
          <Path d="M9 6h11M9 12h11M9 18h11M4.5 6v.1M4.5 12v.1M4.5 18v.1" />
        </Svg>
      ),
    },
    { key: 'reviews', label: t('redesign.tabReviews'), icon: (c) => <StarIcon color={c} size={17} /> },
    { key: 'added', label: t('redesign.tabAdded'), icon: (c) => <PinIcon color={c} size={18} /> },
  ];

  const until = myBan?.expiresAt ? dateFmt(myBan.expiresAt, true) : null;
  const isEnded = (a: MyAddedLocation) => a.kind === 'activity' && Boolean(a.expires_at) && Date.parse(a.expires_at!) < loadedAt;

  const grid = (children: ReactNode[]) => <View style={styles.grid}>{children.map((c, i) => <View key={i} style={styles.cell}>{c}</View>)}</View>;

  const savedCard = (s: SavedLocation, corner: 'share' | 'directions' | 'bookmark', extra?: { type?: string; fresh?: boolean }) => (
    <GridCard
      name={s.name}
      type={extra?.type ?? typeOf(s.category_slug, s.starts_at)}
      line={ratingLine(s.avg_rating, s.review_count)}
      rated={s.review_count > 0}
      imageUrl={photoUrl(s.cover_photo_path, s.category_slug)}
      color={tileColor(s.category_slug ?? 'default')}
      fresh={extra?.fresh}
      freshLabel={t('redesign.new')}
      onPress={() => openLocation(s.location_id)}
      corner={
        corner === 'share'
          ? { icon: <ShareIcon color="#FFFFFF" size={17} />, label: t('location.share'), onPress: () => setShareTarget(s.location_id) }
          : corner === 'directions'
            ? {
                icon: <DirectionsIcon color="#FFFFFF" size={16} />,
                label: t('components.directions'),
                onPress: () => openDirections(s.lat !== null && s.lng !== null ? { lat: s.lat, lng: s.lng } : null, s.name),
              }
            : {
                icon: <BookmarkIcon color="#FFFFFF" filled={bucketListIds.has(s.location_id)} fillColor={palette.accent} size={17} />,
                label: t('redesign.bookmark'),
                onPress: () => toggleBucketList(s.location_id),
              }
      }
    />
  );

  const listCard = (l: { id: string; name: string; previewLocations?: { imageUrl: string | null }[] }, sub: string, i: number) => (
    <StackListCard
      name={l.name}
      sub={sub}
      images={(l.previewLocations ?? []).slice(0, 3).map((p) => p.imageUrl)}
      colors={LIST_STACK[i % LIST_STACK.length]}
      onPress={() => openList(l.id)}
    />
  );

  const content = (() => {
    if (loadFailed) return <EmptyTab title={t('common.somethingWentWrong')} body={t('redesign.pullToTryAgain')} />;
    switch (tab) {
      case 'liked': {
        const places = likedKind === 'lists' ? [] : data.liked;
        const lists = likedKind === 'places' ? [] : data.likedLists;
        if (data.liked.length + data.likedLists.length === 0) {
          return (
            <EmptyTab
              title={t('redesign.likeFirst')}
              body={t('redesign.likeFirstBody')}
              action={{ label: t('redesign.searchPlaces'), onPress: () => router.push('/(tabs)/search') }}
            />
          );
        }
        return (
          <>
            <Chips
              options={[
                { key: 'all', label: t('redesign.all') },
                { key: 'places', label: t('redesign.places') },
                { key: 'lists', label: t('redesign.lists') },
              ]}
              value={likedKind}
              onChange={setLikedKind}
            />
            {grid([
              ...places.map((s) => savedCard(s, 'share')),
              ...lists.map((l, i) => listCard(l, t('redesign.listBy', { name: l.ownerUsername ?? '' }), i)),
            ])}
          </>
        );
      }
      case 'bookmark':
        return data.bookmarks.length === 0 ? (
          <EmptyTab
            title={t('redesign.saveFirst')}
            body={t('redesign.saveFirstBody')}
            action={{ label: t('redesign.searchPlaces'), onPress: () => router.push('/(tabs)/search') }}
          />
        ) : (
          grid(data.bookmarks.map((s) => savedCard(s, 'directions')))
        );
      case 'shared':
        if (sharedCount === 0) return <EmptyTab title={t('redesign.nothingShared')} body={t('redesign.nothingSharedBody')} />;
        return (
          <View style={{ gap: 12 }}>
            {received.length + listsReceived.length > 0 && (
              <>
                <Text style={[styles.groupTitle, { color: palette.text }]}>{t('redesign.sharedWithMe')}</Text>
                {grid([
                  ...received.map((s) => savedCard(s, 'bookmark', { type: t('redesign.fromName', { name: personName(s.otherPartyUsername, s.otherPartyDisplayName) }) })),
                  ...listsReceived.map((l, i) =>
                    listCard(l, t('redesign.listFrom', { name: personName(l.otherPartyUsername, l.otherPartyDisplayName) }), i)
                  ),
                ])}
              </>
            )}
            {sentByPlace.length + listsSent.length > 0 && (
              <>
                <Text style={[styles.groupTitle, { color: palette.text, marginTop: 4 }]}>{t('redesign.sharedByMe')}</Text>
                {grid([
                  ...sentByPlace.map(({ locationId, rows }) => {
                    const names = rows.map((r) => personName(r.otherPartyUsername, r.otherPartyDisplayName));
                    const to = names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '');
                    const open = () => setSharedSheet({ locationId, name: rows[0].name, rows });
                    return (
                      <GridCard
                        key={locationId}
                        name={rows[0].name}
                        type={t('redesign.toName', { name: to })}
                        line={ratingLine(rows[0].avg_rating, rows[0].review_count)}
                        rated={rows[0].review_count > 0}
                        imageUrl={photoUrl(rows[0].cover_photo_path, rows[0].category_slug)}
                        color={tileColor(rows[0].category_slug ?? 'default')}
                        onPress={open}
                        corner={{ icon: <ShareIcon color="#FFFFFF" size={17} />, label: t('redesign.seeWhoShared'), onPress: open }}
                      />
                    );
                  }),
                  ...listsSent.map((l, i) => listCard(l, t('redesign.sharedWithN', { count: l.recipientCount }), i)),
                ])}
              </>
            )}
          </View>
        );
      case 'lists':
        return grid([
          ...data.lists.map((l, i) =>
            listCard(l, `${t('redesign.placesCount', { count: l.itemCount })} · ${t('redesign.likesCount', { count: l.likeCount })}`, i)
          ),
          <NewListTile key="new" label={t('redesign.newList')} onPress={() => router.push({ pathname: '/lists', params: { create: '1' } })} />,
        ]);
      case 'reviews':
        return data.reviews.length === 0 ? (
          <EmptyTab title={t('redesign.noReviewsMine')} body={t('redesign.noReviewsMineBody')} />
        ) : (
          <View style={styles.rows}>
            {/* Coloured cards with the place's picture (mockup: Profile, Reviews tab). */}
            {data.reviews.map((r) => (
              <Pressable
                key={r.id}
                onPress={() => openLocation(r.location_id)}
                accessibilityRole="button"
                accessibilityLabel={r.location_name}
                style={[styles.reviewCard, { backgroundColor: tileColor(r.location_category_slug ?? 'default') }]}>
                {r.location_image_url ? <Image source={{ uri: r.location_image_url }} style={styles.reviewImage} contentFit="cover" /> : <View style={styles.reviewImage} />}
                <View style={styles.reviewBody}>
                  <Text style={styles.reviewPlace} numberOfLines={1}>
                    {r.location_name}
                  </Text>
                  <StarRow rating={r.rating} size={16} color="#E8A93B" />
                  {r.body || r.title ? (
                    <Text style={styles.reviewText} numberOfLines={2}>
                      {r.body || r.title}
                    </Text>
                  ) : null}
                  <Text style={styles.reviewWhen}>{timeAgo(r.created_at, now, t)}</Text>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/write-review',
                        params: {
                          locationId: r.location_id,
                          locationName: r.location_name,
                          locationKind: r.location_kind,
                          image: r.location_image_url ?? '',
                          category: r.location_category_slug ?? '',
                          reviewId: r.id,
                          rating: String(r.rating),
                          title: r.title ?? '',
                          body: r.body ?? '',
                        },
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={t('redesign.editReview')}
                    style={styles.reviewEdit}>
                    <PencilIcon color="#FFFFFF" size={18} />
                  </Pressable>
                </View>
              </Pressable>
            ))}
          </View>
        );
      case 'added': {
        const shown = data.added.filter((a) => addedKind === 'all' || (addedKind === 'events') === (a.kind === 'activity'));
        if (data.added.length === 0) {
          return (
            <EmptyTab
              title={t('redesign.addFirst')}
              body={t('redesign.addFirstBody')}
              action={{ label: t('add.placeTitle'), onPress: () => router.push('/(tabs)/add') }}
            />
          );
        }
        return (
          <>
            <Chips
              options={[
                { key: 'all', label: t('redesign.all') },
                { key: 'places', label: t('redesign.places') },
                { key: 'events', label: t('redesign.events') },
              ]}
              value={addedKind}
              onChange={setAddedKind}
            />
            <View style={styles.rows}>
              {shown.map((a) => {
                const ended = isEnded(a);
                return (
                  <RowCard
                    key={a.id}
                    name={a.name}
                    info={typeOf(a.category_slug, a.starts_at)}
                    line={ratingLine(a.avg_rating, a.review_count)}
                    rated={a.review_count > 0}
                    imageUrl={photoUrl(a.cover_photo_path, a.category_slug)}
                    color={tileColor(a.category_slug ?? 'default')}
                    badge={ended ? t('redesign.ended') : undefined}
                    dim={ended}
                    onPress={() => (ended ? setEndedEvent(a) : openLocation(a.id))}
                  />
                );
              })}
            </View>
          </>
        );
      }
    }
  })();

  const sheetPeople = sharedSheet?.rows ?? [];
  const stillShared = sheetPeople.filter((r) => !removing.has(r.shareId)).length;
  const closeSharedSheet = () => {
    const gone = sheetPeople.filter((r) => removing.has(r.shareId));
    setSharedSheet(null);
    setRemoving(new Set());
    if (gone.length === 0) return;
    Promise.all(gone.map((r) => deleteShare(supabase, r.shareId)))
      .catch((err) => console.error('Failed to stop sharing', err))
      .finally(load);
  };

  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={{ paddingBottom: BottomTabInset + 26 }}>
        {/* The whole header opens the menu (mockup: ProfileMenu). */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.push('/profile-menu' as never)}
            accessibilityRole="button"
            accessibilityLabel={t('redesign.openProfileMenu')}
            style={styles.headerPress}>
            {/* The badges you chose, in a column beside the picture (mockup). */}
            {pictureBadges.length > 0 && (
              <View style={[styles.badgeColumn, { backgroundColor: palette.surfaceRaised }]}>
                {pictureBadges.map((b) => (
                  <BadgeArt key={b.id} id={b.id} size={24} />
                ))}
              </View>
            )}
            <SquareAvatar url={avatarUrl} size={94} mark={markForRole(myRole)} />
            <View style={styles.headerText}>
              {/* Name and the chevron that says the menu opens (mockup: Profile). */}
              <View style={styles.nameRow}>
                <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                  {username ?? ''}
                </Text>
                {myNorthStar && <SvgXml xml={NORTH_STAR_MARK} width={26} height={26} accessibilityLabel={t('redesign.northStar')} />}
                <ChevronDownIcon color={palette.text} size={18} />
              </View>
              {myLevel && (
                <>
                  <View style={styles.levelRow}>
                    <LevelShield number={myLevel.number} size={29} />
                    <Text style={[styles.levelName, { color: palette.accentText }]}>{t(`levels.l${myLevel.number}`)}</Text>
                  </View>
                  <View style={[styles.bar, { backgroundColor: palette.track }]}>
                    <View style={[styles.barFill, { width: `${Math.round(myLevel.fraction * 100)}%`, backgroundColor: palette.accent }]} />
                  </View>
                  <Text style={[styles.small, { color: palette.textMuted }]}>
                    {myLevel.next
                      ? t('redesign.toLevel', { count: myLevel.pointsToNext, level: t(`levels.l${myLevel.next.number}`) })
                      : t('redesign.highestLevel')}
                  </Text>
                </>
              )}
            </View>
          </Pressable>
          <Pressable
            onPress={() => router.push('/notifications')}
            accessibilityRole="button"
            accessibilityLabel={unreadCount > 0 ? t('a11y.notificationsNew', { count: unreadCount }) : t('menu.notifications')}
            style={styles.bell}>
            <BellIcon color={palette.text} size={24} />
            {unreadCount > 0 && (
              <View style={styles.bellCount}>
                <Text style={styles.bellCountText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
              </View>
            )}
          </Pressable>
        </View>

        {myBan && (
          <View style={styles.pad}>
            <View accessibilityRole="alert" style={[styles.banCard, { borderColor: palette.danger, backgroundColor: palette.dangerBg }]}>
              <View style={styles.banHead}>
                <LockIcon color={palette.dangerText} size={19} />
                <Text style={[styles.banTitle, { color: palette.dangerText }]}>{t('redesign.accountRestricted')}</Text>
              </View>
              <Text style={[styles.bodyStrong, { color: palette.text }]}>
                {until ? t('redesign.untilDate', { date: until }) : t('profile.banIndefinite')}
              </Text>
              {myBan.reason ? <Text style={[styles.body, { color: palette.text }]}>{t('redesign.quoted', { text: myBan.reason })}</Text> : null}
              <Pressable
                disabled={appealPending}
                onPress={() => setAppealOpen(true)}
                accessibilityRole="button"
                style={styles.appealLink}>
                <Text style={[styles.linkText, { color: appealPending ? palette.textMuted : palette.tealBright }]}>
                  {appealPending ? t('redesign.appealSent') : t('redesign.appealDecision')}
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {myWarnings.map((warning) => (
          <View key={warning.id} style={styles.pad}>
            <View style={[styles.banCard, { borderColor: palette.warnBorder, backgroundColor: palette.warnBg }]}>
              <Text style={[styles.banTitle, { color: palette.accentText }]}>{t('profile.warningTitle')}</Text>
              <Text style={[styles.body, { color: palette.text }]}>{warning.reason}</Text>
              <Pressable
                onPress={() => {
                  setMyWarnings((current) => current.filter((w) => w.id !== warning.id));
                  acknowledgeWarning(supabase, warning.id).catch((err) => {
                    // Put it back: what is on screen must match what was saved.
                    console.error('Could not acknowledge warning', err);
                    setMyWarnings((current) => (current.some((w) => w.id === warning.id) ? current : [...current, warning]));
                  });
                }}
                accessibilityRole="button"
                style={styles.appealLink}>
                <Text style={[styles.linkText, { color: palette.tealBright }]}>{t('profile.warningDismiss')}</Text>
              </Pressable>
            </View>
          </View>
        ))}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          style={{ flexGrow: 0, flexShrink: 0 }}
          contentContainerStyle={[styles.tabs, { borderBottomColor: palette.hairline }]}>
          {tabs.map(({ key, label, icon }) => {
            const on = key === tab;
            return (
              <Pressable
                key={key}
                onPress={() => setTab(key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${label}, ${counts[key]}`}
                style={[styles.tab, { borderBottomColor: on ? TAB_COLOUR[key] : 'transparent' }]}>
                <View style={styles.tabTop}>
                  {icon(TAB_COLOUR[key])}
                  <Text style={[styles.tabCount, { color: palette.text }]}>{counts[key]}</Text>
                </View>
                <Text
                  style={[styles.tabLabel, { color: on ? palette.text : palette.textMuted, fontFamily: on ? Fonts.bold : Fonts.medium }]}
                  numberOfLines={1}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={{ paddingTop: 18 }}>{content}</View>
      </ScrollView>

      {/* Appeal --------------------------------------------------------------- */}
      <Sheet visible={appealOpen} onClose={() => setAppealOpen(false)} title={t('redesign.appealDecision')} form>
        <View style={{ gap: 12 }}>
          <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.appealBody')}</Text>
          <Text style={[styles.label, { color: palette.text }]}>{t('redesign.whyWrong')}</Text>
          <Input
            value={appealText}
            onChangeText={setAppealText}
            multiline
            maxLength={1000}
            placeholder={t('redesign.tellWhatHappened')}
            accessibilityLabel={t('redesign.whyWrong')}
          />
          {appealFailed && <Text style={[styles.body, { color: palette.dangerText }]}>{t('common.somethingWentWrong')}</Text>}
          <SheetButton
            label={t('redesign.send')}
            enabled={appealText.trim().length > 0}
            onPress={async () => {
              setAppealFailed(false);
              try {
                await submitBanAppeal(supabase, appealText.trim());
                setAppealOpen(false);
                setAppealText('');
                setAppealPending(true);
                setToast(t('redesign.appealSent'));
              } catch {
                setAppealFailed(true);
              }
            }}
          />
        </View>
      </Sheet>

      {/* Shared by me, one place ---------------------------------------------- */}
      <Sheet visible={sharedSheet !== null} onClose={closeSharedSheet} title={sharedSheet?.name ?? ''}>
        <Text style={[styles.body, { color: palette.textMuted, marginBottom: 6 }]}>
          {stillShared > 0 ? t('redesign.sharedWithN', { count: stillShared }) : t('redesign.notSharedAnymore')}
        </Text>
        {sheetPeople.map((r) => {
          const off = removing.has(r.shareId);
          const who = personName(r.otherPartyUsername, r.otherPartyDisplayName);
          return (
            <View key={r.shareId} style={[styles.personRow, { opacity: off ? 0.4 : 1 }]}>
              <LetterTile name={who} id={r.shareId} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.personName, { color: palette.text }]}>{who}</Text>
                <Text style={[styles.small, { color: palette.textMuted }]}>
                  {off ? t('redesign.removed') : t('redesign.sharedOn', { date: dateFmt(r.createdAt) })}
                </Text>
              </View>
              <Pressable
                onPress={() =>
                  setRemoving((cur) => {
                    const next = new Set(cur);
                    if (next.has(r.shareId)) next.delete(r.shareId);
                    else next.add(r.shareId);
                    return next;
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={off ? t('redesign.undoRemoving', { name: who }) : t('redesign.stopSharingWith', { name: who })}
                style={styles.personAction}>
                <Text style={[styles.linkText, { color: off ? palette.tealBright : palette.dangerText }]}>
                  {off ? t('redesign.undo') : t('common.remove')}
                </Text>
              </Pressable>
            </View>
          );
        })}
        <View style={{ gap: 9, marginTop: 12 }}>
          <SheetButton
            label={t('redesign.shareWithMore')}
            onPress={() => {
              const id = sharedSheet?.locationId ?? null;
              closeSharedSheet();
              setShareTarget(id);
            }}
          />
          {stillShared > 0 && <SheetButton tone="quiet" label={t('redesign.stopSharingAll')} onPress={() => setStopAllAsk(true)} />}
        </View>
      </Sheet>

      <ConfirmDialog
        visible={stopAllAsk}
        title={t('redesign.stopSharingQ', { count: stillShared })}
        body={t('redesign.willDisappear', { place: sharedSheet?.name ?? '' })}
        confirmLabel={t('redesign.stopSharing')}
        cancelLabel={t('redesign.keepSharing')}
        onCancel={() => setStopAllAsk(false)}
        onConfirm={() => {
          setStopAllAsk(false);
          setRemoving(new Set(sheetPeople.map((r) => r.shareId)));
        }}
      />

      {/* An event you added that has ended ------------------------------------ */}
      <Sheet visible={endedEvent !== null} onClose={() => setEndedEvent(null)} title={t('redesign.eventHasEnded')}>
        <View style={{ gap: 10 }}>
          <Text style={[styles.bodyStrong, { color: palette.text }]}>
            {endedEvent ? `${endedEvent.name}${endedEvent.expires_at ? ` · ${dateFmt(endedEvent.expires_at, true)}` : ''}` : ''}
          </Text>
          <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.comingBack')}</Text>
          <SheetButton
            label={t('redesign.addNewEvent')}
            onPress={() => {
              setEndedEvent(null);
              router.push({ pathname: '/add-location', params: { kind: 'activity' } });
            }}
          />
          <SheetButton
            tone="quiet"
            label={t('redesign.openPage')}
            onPress={() => {
              const id = endedEvent?.id;
              setEndedEvent(null);
              if (id) openLocation(id);
            }}
          />
        </View>
      </Sheet>

      <ShareModal
        visible={shareTarget !== null}
        onClose={() => setShareTarget(null)}
        onShare={async (recipientId, note) => {
          if (!shareTarget) return;
          await shareLocation(supabase, { locationId: shareTarget, senderId: session.user.id, recipientId, note });
          load();
        }}
      />

      <Toast message={toast} onHide={hideToast} bottom={BottomTabInset + 16} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  outContent: { flexGrow: 1, paddingTop: 14, paddingHorizontal: 16, paddingBottom: BottomTabInset + 24, gap: 24 },
  pageTitle: { fontSize: 24, lineHeight: 30, fontFamily: Fonts.bold, letterSpacing: -0.5 },
  outHero: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  outTitle: { marginTop: 20, fontSize: 22, lineHeight: 29, fontFamily: Fonts.bold, textAlign: 'center', letterSpacing: -0.2 },
  outBody: { marginTop: 8, marginBottom: 26, fontSize: 16, lineHeight: 24, fontFamily: Fonts.regular, textAlign: 'center' },
  outRow: { minHeight: 60, paddingLeft: 12, paddingRight: 14, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 13 },
  outIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  outRowText: { flex: 1, fontSize: 16, fontFamily: Fonts.medium },
  menuCard: { borderRadius: 18, overflow: 'hidden' },
  menuRow: { minHeight: 56, paddingHorizontal: 16, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center' },
  menuText: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  header: { flexDirection: 'row', alignItems: 'flex-start', paddingTop: 14, paddingRight: 8, paddingBottom: 18, paddingLeft: 16 },
  headerPress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 18, minWidth: 0 },
  headerText: { flex: 1, minWidth: 0, gap: 6 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeColumn: { width: 36, height: 94, marginRight: -8, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 4 },
  name: { fontSize: 24, lineHeight: 28, fontFamily: Fonts.bold, letterSpacing: -0.5, flexShrink: 1 },
  levelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  levelName: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.bold },
  bar: { width: 168, height: 6, borderRadius: 3, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  bell: { width: 48, height: 48, marginTop: -10, alignItems: 'center', justifyContent: 'center' },
  bellCount: {
    position: 'absolute',
    top: 5,
    right: 5,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#C92A2F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellCountText: { color: '#FFFFFF', fontSize: 11, fontFamily: Fonts.bold },
  pad: { paddingHorizontal: 16, paddingBottom: 14 },
  banCard: { borderWidth: 1.5, borderRadius: 17, paddingTop: 13, paddingHorizontal: 15, paddingBottom: 3, gap: 4 },
  banHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  banTitle: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  appealLink: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 15, fontFamily: Fonts.semibold },
  tabs: { paddingHorizontal: 6, borderBottomWidth: 1 },
  tab: { width: 74, height: 68, borderBottomWidth: 3, alignItems: 'center', justifyContent: 'center', gap: 5 },
  tabTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tabCount: { fontSize: 17, lineHeight: 22, fontFamily: Fonts.bold },
  tabLabel: { fontSize: 13, lineHeight: 16, letterSpacing: -0.1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16, columnGap: 12, rowGap: 14 },
  cell: { width: '47.5%', flexGrow: 1, maxWidth: '50%' },
  groupTitle: { paddingHorizontal: 16, fontSize: 17, lineHeight: 24, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  rows: { paddingHorizontal: 16, gap: 10 },
  reviewCard: { borderRadius: 18, overflow: 'hidden', flexDirection: 'row', minHeight: 138 },
  reviewImage: { width: 112 },
  reviewBody: { flex: 1, minWidth: 0, paddingTop: 13, paddingRight: 14, paddingBottom: 13, paddingLeft: 15, gap: 6 },
  reviewPlace: { paddingRight: 30, color: '#FFFFFF', fontSize: 16, lineHeight: 20, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  reviewText: { color: '#FFFFFF', fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
  reviewWhen: { marginTop: 'auto', color: 'rgba(255,255,255,0.85)', fontSize: 13, lineHeight: 17, fontFamily: Fonts.regular },
  reviewEdit: { position: 'absolute', right: 0, top: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.semibold },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  label: { fontSize: 15, fontFamily: Fonts.semibold },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  personName: { fontSize: 16, fontFamily: Fonts.semibold },
  personAction: { minHeight: 44, paddingHorizontal: 6, justifyContent: 'center' },
});
