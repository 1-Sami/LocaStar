import {
  DELETED_ACCOUNT_NAME,
  deleteList,
  deleteListShare,
  fetchListItems,
  fetchListLikes,
  fetchListMeta,
  fetchListSavedState,
  fetchListShareRecipients,
  removeList,
  removeLocationFromList,
  renameList,
  reorderListItems,
  reportList,
  setListLiked,
  setListSaved,
  setListVisibility,
  shareList,
  type ListItemLocation,
  type ListMeta,
  type ListShareRecipient,
} from '@locastar/shared';
import { Image } from '@/components/media-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, Switch, Text, TextInput, View, ScrollView as RNScrollView } from 'react-native';
// The gesture handler's ScrollView, so dragging a place in Edit cancels the
// page's scroll rather than fighting it (see list-order-editor.tsx).
import { GestureHandlerRootView, ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import {
  BackIcon,
  BlockIcon,
  BookmarkIcon,
  DirectionsIcon,
  FlagIcon,
  HeartIcon,
  MoreIcon,
  PencilIcon,
  PinIcon,
  ShareIcon,
  StarIcon,
  TrashIcon,
} from '@/components/redesign/icons';
import { ListOrderEditor } from '@/components/redesign/list-order-editor';
import { LetterTile } from '@/components/redesign/private-event';
import { tileColor } from '@/components/redesign/place-tile';
import { ReportSheet } from '@/components/redesign/report-sheet';
import { ConfirmDialog, Sheet, SheetButton, SheetRow, SheetSection, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { ShareModal } from '@/components/share-modal';
import { Fonts } from '@/constants/design';
import { useConfirm } from '@/hooks/use-confirm';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { useBlockAndReport } from '@/lib/block-and-report';
import { formatDistance, metresBetween } from '@/lib/distance';
import { openDirections } from '@/lib/directions';
import { useUserLocation } from '@/hooks/use-user-location';
import { useSharedProfile } from '@/lib/profile-context';
import { supabase } from '@/lib/supabase';
import { SmallPhoto } from '@/components/small-photo';

type Ask = 'delete' | 'private' | 'modDelete' | null;

const LIST_COLOURS = ['#1E2947', '#3A2A4F', '#1F3D3B', '#4A2A23'];
const colourFor = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return LIST_COLOURS[Math.abs(h) % LIST_COLOURS.length];
};

/*
 * A list (mockup: ListMine, ListOther and their sheets). Yours: Edit (name,
 * Public switch, remove places, delete), Share, and who it is shared with.
 * Someone else's: Like, Save, Share, and a menu to report or block; staff
 * may remove it (restorable for 30 days, 0192).
 */
export default function ListScreen() {
  const { t, i18n } = useTranslation();
  const { id, name: nameParam } = useLocalSearchParams<{ id: string; name?: string }>();
  const router = useRouter();
  const palette = usePalette();
  const { session } = useAuth();
  const { isModerator } = useSharedProfile();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const blockAndReport = useBlockAndReport(confirm);
  const handoff = useSheetHandoff();
  const insets = useSafeAreaInsets();
  const { coords, usingFallback } = useUserLocation();

  const [items, setItems] = useState<ListItemLocation[]>([]);
  const [meta, setMeta] = useState<ListMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [recipients, setRecipients] = useState<ListShareRecipient[]>([]);
  const [likes, setLikes] = useState<{ count: number; likedByMe: boolean }>({ count: 0, likedByMe: false });
  const [saved, setSaved] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [removing, setRemoving] = useState<Set<string>>(new Set());
  // The order while editing (location ids, removed ones included) and a
  // number being typed into one row's box.
  const [order, setOrder] = useState<string[]>([]);
  const [numDraft, setNumDraft] = useState<{ id: string; text: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof RNScrollView>>(null);
  const scrollY = useRef(0);
  const contentHeight = useRef(0);
  const viewportHeight = useRef(0);
  const [ask, setAsk] = useState<Ask>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [unsharing, setUnsharing] = useState<Set<string>>(new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  const me = session?.user.id ?? null;
  const isOwner = meta ? meta.ownerId === me : false;

  const reload = useCallback(() => {
    if (!id) return;
    setLoadFailed(false);
    Promise.all([fetchListItems(supabase, id), fetchListMeta(supabase, id)])
      .then(([rows, m]) => {
        setItems(rows);
        setMeta(m);
      })
      .catch((err) => {
        // Not an empty list: that would say its places were gone.
        console.error('Failed to load the list', err);
        setLoadFailed(true);
      })
      .finally(() => setLoading(false));
    fetchListLikes(supabase, id, me)
      .then(setLikes)
      .catch(() => {});
    if (me) {
      fetchListSavedState(supabase, id, me).then(setSaved).catch(() => {});
      fetchListShareRecipients(supabase, id).then(setRecipients).catch(() => setRecipients([]));
    }
  }, [id, me]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload])
  );

  const requireSignIn = () => {
    if (!session) {
      router.push('/sign-in');
      return true;
    }
    return false;
  };

  const toggleLike = () => {
    if (requireSignIn() || !me) return;
    const next = !likes.likedByMe;
    setLikes((l) => ({ count: l.count + (next ? 1 : -1), likedByMe: next }));
    setListLiked(supabase, id, me, next).catch(() => reload());
  };

  const toggleSaved = () => {
    if (requireSignIn() || !me) return;
    const next = !saved;
    setSaved(next);
    setListSaved(supabase, id, me, next).catch(() => setSaved(!next));
  };

  const startEdit = () => {
    setDraftName(meta?.name ?? '');
    setRemoving(new Set());
    setOrder(items.map((i) => i.locationId));
    setNumDraft(null);
    setEditing(true);
  };

  /**
   * Puts a place at a position among the places that stay (0 = first), as the
   * mockup's moveTo does: places marked for removal keep their rows, faded,
   * but do not count, so the numbers close up around them.
   */
  const placeAt = (current: string[], locationId: string, to: number) => {
    const rest = current.filter((x) => x !== locationId);
    const kept = rest.filter((x) => !removing.has(x));
    const at = to >= kept.length ? rest.length : rest.indexOf(kept[Math.max(0, to)]);
    rest.splice(at, 0, locationId);
    return rest;
  };
  const moveTo = (locationId: string, to: number) => setOrder((cur) => placeAt(cur, locationId, to));

  /** The order with a typed number applied; Done uses it too, since tapping Done does not always blur the box first. */
  const withDraft = (current: string[]) => {
    const n = numDraft ? parseInt(numDraft.text, 10) : NaN;
    return numDraft && n > 0 ? placeAt(current, numDraft.id, n - 1) : current;
  };
  const commitDraft = () => {
    if (!numDraft) return;
    setOrder((cur) => withDraft(cur));
    setNumDraft(null);
  };

  const scrollBy = (dy: number) => {
    const max = Math.max(0, contentHeight.current - viewportHeight.current);
    const next = Math.min(max, Math.max(0, scrollY.current + dy));
    const moved = next - scrollY.current;
    if (moved !== 0) {
      scrollRef.current?.scrollTo({ y: next, animated: false });
      scrollY.current = next;
    }
    return moved;
  };

  // Removals and the new order wait for Done, so Undo in the row costs nothing.
  const finishEdit = async () => {
    const trimmed = draftName.trim();
    const finalOrder = withDraft(order).filter((x) => !removing.has(x));
    const before = items.map((i) => i.locationId).filter((x) => !removing.has(x));
    setNumDraft(null);
    try {
      if (meta && trimmed && trimmed !== meta.name) await renameList(supabase, id, trimmed);
      for (const locationId of removing) await removeLocationFromList(supabase, id, locationId);
      if (finalOrder.join() !== before.join()) await reorderListItems(supabase, id, finalOrder);
    } catch {
      setToast(t('common.somethingWentWrong'));
    }
    setEditing(false);
    reload();
  };

  const setPublic = async (value: boolean) => {
    if (!meta) return;
    if (!value) {
      setAsk('private');
      return;
    }
    setMeta({ ...meta, isPublic: true });
    await setListVisibility(supabase, id, true).catch(() => setMeta({ ...meta, isPublic: false }));
  };

  const confirmAsk = async () => {
    const a = ask;
    setAsk(null);
    try {
      if (a === 'private' && meta) {
        setMeta({ ...meta, isPublic: false });
        await setListVisibility(supabase, id, false);
      } else if (a === 'delete') {
        await deleteList(supabase, id);
        router.back();
      } else if (a === 'modDelete') {
        // A moderator's removal is restorable for 30 days (0192), not a hard delete.
        await removeList(supabase, id, null);
        router.back();
      }
    } catch {
      setToast(t('common.somethingWentWrong'));
      reload();
    }
  };

  const closePeople = () => {
    const gone = recipients.filter((r) => unsharing.has(r.shareId));
    setPeopleOpen(false);
    setUnsharing(new Set());
    if (gone.length === 0) return;
    Promise.all(gone.map((r) => deleteListShare(supabase, r.shareId)))
      .catch(() => setToast(t('common.somethingWentWrong')))
      .finally(reload);
  };

  const ownerName = meta ? (meta.ownerUsername ?? meta.ownerDisplayName ?? DELETED_ACCOUNT_NAME) : '';
  const dateFmt = (iso: string) =>
    new Date(iso).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  // The header takes the colour of the first place's category, as the mockup's
  // do (a playground list is plum, a ski list navy).
  const colour = items[0]?.categorySlug ? tileColor(items[0].categorySlug) : colourFor(id ?? '');
  const shown = editing ? items : items.filter((i) => !removing.has(i.locationId));
  const [main, ...side] = items.slice(0, 3);
  const recipientName = (r: ListShareRecipient) => r.recipientUsername ?? r.recipientDisplayName ?? t('guests.someone');
  const stillShared = recipients.filter((r) => !unsharing.has(r.shareId)).length;

  // Only from a real fix: the fallback position would give every place a confident, wrong distance.
  const distanceTo = (item: ListItemLocation) =>
    coords && !usingFallback && item.lat !== null && item.lng !== null ? formatDistance(metresBetween(coords, { lat: item.lat, lng: item.lng })) : null;
  const overlayButton = { backgroundColor: 'rgba(10,12,16,0.62)' };

  return (
    <GestureHandlerRootView style={[styles.screen, { backgroundColor: palette.background }]}>
      {/* The photos run to the top of the screen with the buttons over them (mockup: ListOther, ListMine). */}
      <Stack.Screen options={{ headerShown: false, title: meta?.name ?? nameParam ?? '' }} />
      {loading ? (
        <ActivityIndicator color={palette.textMuted} style={{ marginTop: insets.top + 60 }} />
      ) : loadFailed || !meta ? (
        <View style={{ paddingTop: insets.top + 12, paddingHorizontal: 12 }}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('redesign.back')} style={[styles.round, { backgroundColor: palette.surfaceMuted }]}>
            <BackIcon color={palette.text} size={22} />
          </Pressable>
          <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          scrollEnabled={!dragging}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
          onContentSizeChange={(_w, h) => {
            contentHeight.current = h;
          }}
          onLayout={(e) => {
            viewportHeight.current = e.nativeEvent.layout.height;
          }}
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: insets.bottom + 26 }}
          keyboardShouldPersistTaps="handled">
          {editing ? (
            /* Editing (mockup: ListMine, edit): back, Done, and the name. */
            <View style={[styles.editHead, { backgroundColor: colour, paddingTop: insets.top + 12 }]}>
              <View style={styles.overlayRow}>
                <Pressable onPress={() => setEditing(false)} accessibilityRole="button" accessibilityLabel={t('redesign.back')} style={[styles.round, overlayButton]}>
                  <BackIcon color="#FFFFFF" size={22} />
                </Pressable>
                <Pressable onPress={() => void finishEdit()} accessibilityRole="button" style={styles.donePill}>
                  <Text style={styles.donePillText}>{t('redesign.done')}</Text>
                </Pressable>
              </View>
              <Text style={styles.editLabel}>{t('redesign.listName')}</Text>
              <TextInput
                value={draftName}
                onChangeText={setDraftName}
                accessibilityLabel={t('redesign.listName')}
                style={styles.nameInput}
                maxLength={80}
              />
            </View>
          ) : (
            <View style={[styles.hero, { backgroundColor: colour }]}>
              <View style={[styles.mosaic, { height: 142 + insets.top }]}>
                {main ? <SmallPhoto uri={main.imageUrl} style={{ flex: 1.7 }} contentFit="cover" /> : <View style={{ flex: 1.7 }} />}
                {side.length > 0 && (
                  <View style={{ flex: 1, gap: 3 }}>
                    {side.map((p) => (
                      <SmallPhoto key={p.locationId} uri={p.imageUrl} style={{ flex: 1 }} contentFit="cover" />
                    ))}
                  </View>
                )}
              </View>
              <LinearGradient colors={[`${colour}00`, `${colour}E6`, colour]} locations={[0, 0.78, 1]} style={[styles.heroFade, { top: 42 + insets.top }]} />
              <View style={[styles.overlayRow, styles.overlayAbs, { top: insets.top + 12 }]}>
                <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('redesign.back')} style={[styles.round, overlayButton]}>
                  <BackIcon color="#FFFFFF" size={22} />
                </Pressable>
                {isOwner ? (
                  <Pressable onPress={startEdit} accessibilityRole="button" style={[styles.editPill, overlayButton]}>
                    <PencilIcon color="#FFFFFF" size={18} />
                    <Text style={styles.editPillText}>{t('common.edit')}</Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel={t('redesign.more')} style={[styles.round, overlayButton]}>
                    <MoreIcon color="#FFFFFF" size={21} />
                  </Pressable>
                )}
              </View>
              <View style={styles.heroText}>
                <View style={styles.titleRow}>
                  <Text style={styles.heroName} numberOfLines={2}>
                    {meta.name}
                  </Text>
                  {isOwner && (
                    <View style={styles.visibilityPill}>
                      <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                        {meta.isPublic ? <Path d="M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /> : <Path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />}
                      </Svg>
                      <Text style={styles.visibilityText}>{meta.isPublic ? t('redesign.public') : t('redesign.private')}</Text>
                    </View>
                  )}
                </View>
                <View style={styles.bylineRow}>
                  <View style={styles.ownerRow}>
                    {meta.ownerAvatarUrl ? (
                      <Image source={{ uri: meta.ownerAvatarUrl }} style={styles.ownerPic} contentFit="cover" />
                    ) : (
                      <LetterTile name={ownerName} id={meta.ownerId} size={22} />
                    )}
                    <Text style={styles.ownerName} numberOfLines={1}>
                      {ownerName}
                    </Text>
                  </View>
                  <Text style={styles.dates} numberOfLines={2}>
                    {t('redesign.createdUpdated', { created: dateFmt(meta.createdAt), updated: dateFmt(meta.updatedAt) })}
                  </Text>
                </View>
                <View style={styles.statsRow}>
                  <View style={styles.stat}>
                    <PinIcon color="#FFFFFF" size={16} />
                    <Text style={styles.statText}>{t('redesign.placesCount', { count: items.length })}</Text>
                  </View>
                  {isOwner && recipients.length > 0 && (
                    <Pressable onPress={() => setPeopleOpen(true)} accessibilityRole="button" style={[styles.stat, { flexShrink: 1 }]}>
                      <Svg width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                        <Circle cx={9} cy={8} r={3.5} />
                        <Path d="M2.5 20c0-3.8 2.7-6 6.5-6s6.5 2.2 6.5 6M16 5a3.2 3.2 0 0 1 0 6.2M18 14.5c2.2.7 3.5 2.6 3.5 5.5" />
                      </Svg>
                      {/* In Swedish the three stats are wider than the screen; this one gives way so the likes pill stays inside. */}
                      <Text style={[styles.statText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                        {t('redesign.sharedWithN', { count: recipients.length })}
                      </Text>
                    </Pressable>
                  )}
                  <Pressable
                    onPress={isOwner ? undefined : toggleLike}
                    disabled={isOwner}
                    accessibilityRole={isOwner ? undefined : 'button'}
                    accessibilityState={{ selected: likes.likedByMe }}
                    accessibilityLabel={t('redesign.likesCount', { count: likes.count })}
                    style={[styles.likePill, { backgroundColor: likes.likedByMe ? '#FFFFFF' : 'rgba(255,255,255,0.18)' }]}>
                    <HeartIcon color={likes.likedByMe ? '#C2335C' : '#FFFFFF'} filled={likes.likedByMe} size={18} />
                    <Text style={[styles.statText, { color: likes.likedByMe ? colour : '#FFFFFF' }]}>
                      {/* "12 gilla-markeringar" does not fit beside the other stats on a
                         narrow phone, so Swedish shows the heart and the number
                         (owner, 2026-12-28); the label still says it in full. */}
                      {i18n.language === 'sv' ? String(likes.count) : t('redesign.likesCount', { count: likes.count })}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
          )}

          <View style={styles.body16}>
            {/* Actions --------------------------------------------------------------- */}
            {!editing && (
              <View style={styles.actions}>
                {isOwner ? (
                  <Pressable onPress={() => router.push('/(tabs)/search')} accessibilityRole="button" style={[styles.action, { backgroundColor: palette.teal }]}>
                    <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2.2} strokeLinecap="round">
                      <Path d="M12 5v14M5 12h14" />
                    </Svg>
                    <Text style={[styles.actionText, { color: '#FFFFFF' }]}>{t('redesign.addAPlace')}</Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={toggleSaved} accessibilityRole="button" accessibilityState={{ selected: saved }} style={[styles.action, { backgroundColor: palette.teal }]}>
                    <BookmarkIcon color="#FFFFFF" filled={saved} fillColor="#FFFFFF" size={19} />
                    <Text style={[styles.actionText, { color: '#FFFFFF' }]}>{saved ? t('redesign.savedList') : t('redesign.saveList')}</Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => !requireSignIn() && setShareOpen(true)}
                  accessibilityRole="button"
                  style={[styles.action, { backgroundColor: palette.surfaceMuted }]}>
                  <ShareIcon color={palette.text} size={19} />
                  <Text style={[styles.actionText, { color: palette.text }]}>{t('location.share')}</Text>
                </Pressable>
              </View>
            )}

            {editing && (
              <View style={[styles.editCard, { backgroundColor: palette.surface }]}>
                <View style={styles.editRow}>
                  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={palette.textMuted} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                    <Path d="M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
                  </Svg>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.editRowTitle, { color: palette.text }]}>{t('redesign.publicList')}</Text>
                    <Text style={[styles.small, { color: palette.textMuted }]}>{meta.isPublic ? t('redesign.everyoneInCommunity') : t('redesign.onlyYouAndShared')}</Text>
                  </View>
                  <Switch
                    value={meta.isPublic}
                    onValueChange={(v) => void setPublic(v)}
                    accessibilityLabel={t('redesign.publicList')}
                    trackColor={{ true: palette.teal, false: palette.borderStrong }}
                    thumbColor="#FFFFFF"
                  />
                </View>
                <Pressable onPress={() => setAsk('delete')} accessibilityRole="button" style={[styles.editRow, { borderTopColor: palette.hairline, borderTopWidth: 1 }]}>
                  <TrashIcon color={palette.dangerText} size={22} />
                  <Text style={[styles.editRowTitle, { color: palette.dangerText }]}>{t('redesign.deleteList')}</Text>
                </Pressable>
              </View>
            )}

            {/* The places -------------------------------------------------------------- */}
            {editing ? (
              <ListOrderEditor
                rows={order.map((x) => items.find((i) => i.locationId === x)).filter((i): i is ListItemLocation => i !== undefined)}
                removing={removing}
                onMove={moveTo}
                onToggleRemove={(locationId) => {
                  if (numDraft?.id === locationId) setNumDraft(null);
                  setRemoving((cur) => {
                    const next = new Set(cur);
                    if (next.has(locationId)) next.delete(locationId);
                    else next.add(locationId);
                    return next;
                  });
                }}
                draft={numDraft}
                onDraft={setNumDraft}
                onCommitDraft={commitDraft}
                scrollBy={scrollBy}
                onDragChange={setDragging}
              />
            ) : (
            <View style={{ gap: 12 }}>
              {shown.map((item, index) => {
                const off = removing.has(item.locationId);
                const distance = distanceTo(item);
                return (
                  <Pressable
                    key={item.locationId}
                    disabled={editing}
                    onPress={() => router.push({ pathname: '/location/[id]', params: { id: item.locationId } })}
                    accessibilityRole="button"
                    accessibilityLabel={item.name}
                    style={[styles.row, { backgroundColor: tileColor(item.categorySlug ?? 'default'), opacity: off ? 0.45 : 1 }]}>
                    <View style={styles.rowImage}>
                      <SmallPhoto uri={item.imageUrl} style={StyleSheet.absoluteFill} contentFit="cover" />
                      {/* Its place in the list, for everyone who opens it (mockup: ListMine, ListOther). */}
                      <View style={styles.numberBadge} accessible accessibilityLabel={t('redesign.placeNumber', { n: index + 1 })}>
                        <Text style={styles.numberBadgeText}>{index + 1}</Text>
                      </View>
                    </View>
                    <View style={styles.rowText}>
                      <Text style={styles.rowName} numberOfLines={2}>
                        {item.name}
                      </Text>
                      <View style={styles.rowMeta}>
                        {item.reviewCount > 0 ? (
                          <>
                            <StarIcon color="#E8A93B" size={15} />
                            <Text style={styles.rowRating}>{item.avgRating.toFixed(1)}</Text>
                            <Text style={styles.rowSmall}>· {t('redesign.reviewCount', { count: item.reviewCount })}</Text>
                          </>
                        ) : (
                          <Text style={styles.rowSmall}>{t('redesign.noReviewsYet')}</Text>
                        )}
                      </View>
                      {item.city ? (
                        <Text style={styles.rowSmall} numberOfLines={1}>
                          {item.city}
                        </Text>
                      ) : null}
                      <View style={styles.rowBottom}>
                        <Text style={styles.rowDistance}>{distance ?? ''}</Text>
                        <Pressable
                            onPress={() =>
                              openDirections(item.lat !== null && item.lng !== null ? { lat: item.lat, lng: item.lng } : null, [item.name, item.city].filter(Boolean).join(', '))
                            }
                            accessibilityRole="button"
                            accessibilityLabel={`${t('components.directions')}: ${item.name}`}
                            hitSlop={6}
                            style={styles.dirButton}>
                            <DirectionsIcon color="#FFFFFF" size={15} />
                            <Text style={styles.dirText}>{t('components.directions')}</Text>
                          </Pressable>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
              {items.length === 0 && <Text style={[styles.body, styles.center, { color: palette.textMuted, paddingVertical: 24 }]}>{t('listDetail.empty')}</Text>}
            </View>
            )}
          </View>
        </ScrollView>
      )}

      {/* Someone else's list: the menu ----------------------------------------------- */}
      <Sheet visible={menuOpen} onClose={() => setMenuOpen(false)} title={meta?.name ?? ''} onDismissed={handoff.onDismissed}>
        <SheetRow
          first
          icon={<FlagIcon color={palette.text} />}
          label={t('redesign.reportList')}
          detail={t('redesign.tellIfWrong')}
          onPress={() => handoff.handOff(() => setMenuOpen(false), () => !requireSignIn() && setReportOpen(true))}
        />
        <SheetRow
          icon={<BlockIcon color={palette.text} />}
          label={t('redesign.blockName', { name: ownerName })}
          detail={t('redesign.noMoreListsFrom', { name: ownerName })}
          onPress={() =>
            handoff.handOff(
              () => setMenuOpen(false),
              async () => {
                if (requireSignIn() || !meta) return;
                const blocked = await blockAndReport(meta.ownerId, ownerName, { kind: 'list', listId: meta.id });
                if (blocked) router.back();
              }
            )
          }
        />
        {isModerator && (
          <>
            <SheetSection label={t('redesign.onlyForAdmins')} />
            <SheetRow
              first
              danger
              icon={<TrashIcon color={palette.dangerText} />}
              label={t('redesign.deleteList')}
              detail={t('redesign.removesForEveryone')}
              onPress={() => handoff.handOff(() => setMenuOpen(false), () => setAsk('modDelete'))}
            />
          </>
        )}
      </Sheet>

      {/* Who it is shared with ---------------------------------------------------------- */}
      <Sheet visible={peopleOpen} onClose={closePeople} title={t('redesign.sharedWith')}>
        <Text style={[styles.body, { color: palette.textMuted, marginBottom: 6 }]}>
          {stillShared > 0 ? t('redesign.sharedWithN', { count: stillShared }) : t('redesign.notSharedAnymore')}
        </Text>
        {recipients.map((r) => {
          const off = unsharing.has(r.shareId);
          return (
            <View key={r.shareId} style={[styles.personRow, { opacity: off ? 0.4 : 1 }]}>
              <LetterTile name={recipientName(r)} id={r.shareId} size={40} />
              <Text style={[styles.personName, { color: palette.text }]}>{recipientName(r)}</Text>
              <Pressable
                onPress={() =>
                  setUnsharing((cur) => {
                    const next = new Set(cur);
                    if (next.has(r.shareId)) next.delete(r.shareId);
                    else next.add(r.shareId);
                    return next;
                  })
                }
                accessibilityRole="button"
                style={styles.personAction}>
                <Text style={[styles.link, { color: off ? palette.tealBright : palette.dangerText }]}>{off ? t('redesign.undo') : t('common.remove')}</Text>
              </Pressable>
            </View>
          );
        })}
        <View style={{ marginTop: 12 }}>
          <SheetButton
            label={t('redesign.shareWithMore')}
            onPress={() => {
              closePeople();
              setShareOpen(true);
            }}
          />
        </View>
      </Sheet>

      <ShareModal
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        title={t('redesign.shareThisList')}
        successNoun={t('listDetail.shareSuccessNoun')}
        showNote={false}
        onShare={async (recipientId) => {
          if (!me) return;
          await shareList(supabase, id, me, recipientId);
          reload();
        }}
      />

      <ReportSheet
        visible={reportOpen}
        title={t('redesign.reportList')}
        onClose={() => setReportOpen(false)}
        onSubmit={async (reason, details) => {
          if (!me || !meta) return;
          await reportList(supabase, { listId: meta.id, reporterId: me, reason, details });
        }}
      />

      {confirmDialog}
      <ConfirmDialog
        visible={ask !== null}
        tone={ask === 'private' ? 'primary' : 'danger'}
        title={ask === 'private' ? t('redesign.makePrivateQ') : t('redesign.deleteListQ')}
        body={ask === 'private' ? t('redesign.makePrivateBody') : t('redesign.deleteListBody', { list: meta?.name ?? '' })}
        confirmLabel={ask === 'private' ? t('redesign.makePrivate') : t('redesign.deleteList')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setAsk(null)}
        onConfirm={() => void confirmAsk()}
      />

      <Toast message={toast} onHide={hideToast} />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  overlayRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  overlayAbs: { position: 'absolute', left: 12, right: 12 },
  editPill: { height: 44, paddingHorizontal: 16, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 7 },
  editPillText: { color: '#FFFFFF', fontSize: 15, fontFamily: Fonts.semibold },
  hero: { borderBottomLeftRadius: 24, borderBottomRightRadius: 24, overflow: 'hidden' },
  mosaic: { flexDirection: 'row', gap: 3 },
  heroFade: { position: 'absolute', left: 0, right: 0, height: 101 },
  heroText: { marginTop: -62, paddingHorizontal: 16, paddingBottom: 12, gap: 9 },
  titleRow: { minHeight: 54, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  heroName: { flex: 1, color: '#FFFFFF', fontSize: 22, lineHeight: 27, fontFamily: Fonts.bold, letterSpacing: -0.3 },
  visibilityPill: { height: 30, paddingHorizontal: 11, borderRadius: 15, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.18)' },
  visibilityText: { color: '#FFFFFF', fontSize: 13, fontFamily: Fonts.semibold },
  bylineRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  // The name wins the space; the dates wrap to a second line rather than squeeze it to "sade…".
  ownerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0, maxWidth: '55%' },
  ownerPic: { width: 22, height: 22, borderRadius: 7 },
  ownerName: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold, flexShrink: 1 },
  dates: { color: 'rgba(255,255,255,0.84)', fontSize: 12, lineHeight: 16, fontFamily: Fonts.regular, flexShrink: 1, textAlign: 'right' },
  statsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, flexShrink: 0 },
  statText: { color: '#FFFFFF', fontSize: 14, lineHeight: 20, fontFamily: Fonts.semibold },
  likePill: { flexShrink: 0, height: 36, paddingLeft: 12, paddingRight: 15, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 7 },
  editHead: { paddingHorizontal: 16, paddingBottom: 18, borderBottomLeftRadius: 24, borderBottomRightRadius: 24, gap: 6 },
  donePill: { height: 40, paddingHorizontal: 18, borderRadius: 20, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  donePillText: { color: '#14161A', fontSize: 15, fontFamily: Fonts.bold },
  editLabel: { color: '#FFFFFF', fontSize: 13, fontFamily: Fonts.semibold, marginTop: 10 },
  nameInput: { height: 50, borderRadius: 12, backgroundColor: '#FFFFFF', color: '#14161A', paddingHorizontal: 14, fontSize: 17, fontFamily: Fonts.semibold },
  body16: { paddingTop: 14, paddingHorizontal: 16, gap: 16 },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, height: 48, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  actionText: { fontSize: 15, fontFamily: Fonts.semibold },
  editCard: { borderRadius: 16, paddingHorizontal: 14 },
  editRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 14 },
  editRowTitle: { fontSize: 16, fontFamily: Fonts.semibold },
  row: { minHeight: 122, borderRadius: 18, overflow: 'hidden', flexDirection: 'row' },
  rowImage: { width: 118, overflow: 'hidden' },
  numberBadge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    minWidth: 32,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(10,12,16,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberBadgeText: { color: '#FFFFFF', fontSize: 16, lineHeight: 20, fontFamily: Fonts.bold },
  rowText: { flex: 1, paddingTop: 12, paddingRight: 13, paddingBottom: 3, paddingLeft: 14 },
  rowName: { color: '#FFFFFF', fontSize: 16, lineHeight: 21, fontFamily: Fonts.bold, letterSpacing: -0.2 },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  rowRating: { color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontFamily: Fonts.bold },
  rowSmall: { color: 'rgba(255,255,255,0.86)', fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular, marginTop: 2 },
  rowBottom: { marginTop: 'auto', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40 },
  rowDistance: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.semibold },
  dirButton: { height: 40, flexDirection: 'row', alignItems: 'center', gap: 6 },
  dirText: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.semibold },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  personName: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  personAction: { minHeight: 44, paddingHorizontal: 6, justifyContent: 'center' },
  link: { fontSize: 15, fontFamily: Fonts.semibold },
});
