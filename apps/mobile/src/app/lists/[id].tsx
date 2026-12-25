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
  reportList,
  setListLiked,
  setListSaved,
  setListVisibility,
  shareList,
  type ListItemLocation,
  type ListMeta,
  type ListShareRecipient,
} from '@locastar/shared';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Input, SwitchRow } from '@/components/redesign/form';
import {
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
import { LetterTile } from '@/components/redesign/private-event';
import { tileColor } from '@/components/redesign/place-tile';
import { ReportSheet } from '@/components/redesign/report-sheet';
import { ConfirmDialog, Sheet, SheetButton, SheetRow, SheetSection, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { ShareModal } from '@/components/share-modal';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { useBlockAndReport } from '@/lib/block-and-report';
import { categoryLabel } from '@/lib/categories';
import { openDirections } from '@/lib/directions';
import { useSharedProfile } from '@/lib/profile-context';
import { supabase } from '@/lib/supabase';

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
  const blockAndReport = useBlockAndReport();
  const handoff = useSheetHandoff();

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
    setEditing(true);
  };

  // Removals wait for Done, so Undo in the row costs nothing.
  const finishEdit = async () => {
    const trimmed = draftName.trim();
    try {
      if (meta && trimmed && trimmed !== meta.name) await renameList(supabase, id, trimmed);
      for (const locationId of removing) await removeLocationFromList(supabase, id, locationId);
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
  const colour = colourFor(id ?? '');
  const shown = editing ? items : items.filter((i) => !removing.has(i.locationId));
  const [main, ...side] = items.slice(0, 3);
  const recipientName = (r: ListShareRecipient) => r.recipientUsername ?? r.recipientDisplayName ?? t('guests.someone');
  const stillShared = recipients.filter((r) => !unsharing.has(r.shareId)).length;

  const pill = (icon: React.ReactNode, text: string, onPress?: () => void, on?: boolean) => (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={[styles.pill, { backgroundColor: on ? '#FFFFFF' : 'rgba(255,255,255,0.17)' }]}>
      {icon}
      <Text style={[styles.pillText, { color: on ? colour : '#FFFFFF' }]}>{text}</Text>
    </Pressable>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen
        options={{
          title: meta?.name ?? nameParam ?? '',
          headerRight: () =>
            meta && !editing ? (
              isOwner ? (
                <Pressable onPress={startEdit} accessibilityRole="button" hitSlop={8} style={styles.headerButton}>
                  <PencilIcon color={palette.text} size={20} />
                  <Text style={[styles.headerButtonText, { color: palette.text }]}>{t('common.edit')}</Text>
                </Pressable>
              ) : (
                <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel={t('redesign.more')} hitSlop={8}>
                  <MoreIcon color={palette.text} />
                </Pressable>
              )
            ) : editing ? (
              <Pressable onPress={() => void finishEdit()} accessibilityRole="button" hitSlop={8}>
                <Text style={[styles.headerButtonText, { color: palette.tealBright }]}>{t('redesign.done')}</Text>
              </Pressable>
            ) : null,
        }}
      />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        {loading ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed || !meta ? (
          <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {/* The header card ------------------------------------------------------ */}
            <View style={[styles.hero, { backgroundColor: colour }]}>
              <View style={styles.mosaic}>
                {main ? <Image source={{ uri: main.imageUrl ?? undefined }} style={{ flex: 1.6 }} contentFit="cover" /> : <View style={{ flex: 1.6 }} />}
                {side.length > 0 && (
                  <View style={{ flex: 1, gap: 2 }}>
                    {side.map((p) => (
                      <Image key={p.locationId} source={{ uri: p.imageUrl ?? undefined }} style={{ flex: 1 }} contentFit="cover" />
                    ))}
                  </View>
                )}
              </View>
              <LinearGradient colors={['transparent', colour]} style={styles.heroFade} />
              <View style={styles.heroText}>
                {editing ? (
                  <Input value={draftName} onChangeText={setDraftName} accessibilityLabel={t('redesign.listName')} placeholder={t('redesign.listName')} />
                ) : (
                  <Text style={styles.heroName}>{meta.name}</Text>
                )}
                {isOwner && !editing && (
                  <View style={styles.visibilityRow}>
                    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      {meta.isPublic ? <Path d="M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /> : <Path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" />}
                    </Svg>
                    <Text style={styles.heroSmall}>{meta.isPublic ? t('redesign.public') : t('redesign.private')}</Text>
                  </View>
                )}
                <View style={styles.ownerRow}>
                  <LetterTile name={ownerName} id={meta.ownerId} size={22} />
                  <Text style={styles.heroSmall}>{ownerName}</Text>
                </View>
                <Text style={styles.heroSmall}>{t('redesign.createdUpdated', { created: dateFmt(meta.createdAt), updated: dateFmt(meta.updatedAt) })}</Text>
                <View style={styles.pills}>
                  {pill(<PinIcon color="#FFFFFF" size={15} />, t('redesign.placesCount', { count: items.length - removing.size }))}
                  {isOwner && pill(<ShareIcon color="#FFFFFF" size={15} />, t('redesign.sharedWithN', { count: recipients.length }), () => setPeopleOpen(true))}
                  {pill(
                    <HeartIcon color={likes.likedByMe ? '#C2335C' : '#FFFFFF'} filled={likes.likedByMe} size={15} />,
                    t('redesign.likesCount', { count: likes.count }),
                    isOwner ? undefined : toggleLike,
                    likes.likedByMe
                  )}
                </View>
              </View>
            </View>

            {/* Actions --------------------------------------------------------------- */}
            {!editing && (
              <View style={styles.actions}>
                {!isOwner && (
                  <Pressable onPress={toggleSaved} accessibilityRole="button" accessibilityState={{ selected: saved }} style={[styles.action, { backgroundColor: palette.surfaceRaised, borderColor: palette.border }]}>
                    <BookmarkIcon color={saved ? palette.accent : palette.text} filled={saved} fillColor={palette.accent} size={20} />
                    <Text style={[styles.actionText, { color: palette.text }]}>{saved ? t('redesign.savedList') : t('redesign.saveList')}</Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => !requireSignIn() && setShareOpen(true)}
                  accessibilityRole="button"
                  style={[styles.action, { backgroundColor: palette.teal, borderColor: palette.teal }]}>
                  <ShareIcon color="#FFFFFF" size={20} />
                  <Text style={[styles.actionText, { color: '#FFFFFF' }]}>{t('location.share')}</Text>
                </Pressable>
              </View>
            )}

            {editing && (
              <View style={[styles.editCard, { backgroundColor: palette.surface }]}>
                <Pressable onPress={() => router.push('/(tabs)/search')} accessibilityRole="button" style={styles.editRow}>
                  <PinIcon color={palette.text} size={20} />
                  <Text style={[styles.actionText, { color: palette.text }]}>{t('redesign.addAPlace')}</Text>
                </Pressable>
                <View style={[styles.editRow, { borderTopColor: palette.hairline, borderTopWidth: 1 }]}>
                  <View style={{ flex: 1 }}>
                    <SwitchRow
                      label={t('redesign.publicList')}
                      detail={meta.isPublic ? t('redesign.everyoneInCommunity') : t('redesign.onlyYouAndShared')}
                      value={meta.isPublic}
                      onChange={(v) => void setPublic(v)}
                    />
                  </View>
                </View>
                <Pressable onPress={() => setAsk('delete')} accessibilityRole="button" style={[styles.editRow, { borderTopColor: palette.hairline, borderTopWidth: 1 }]}>
                  <TrashIcon color={palette.dangerText} size={20} />
                  <Text style={[styles.actionText, { color: palette.dangerText }]}>{t('redesign.deleteList')}</Text>
                </Pressable>
              </View>
            )}

            {/* The places -------------------------------------------------------------- */}
            <View style={{ gap: 10 }}>
              {shown.map((item) => {
                const off = removing.has(item.locationId);
                return (
                  <View key={item.locationId} style={[styles.row, { backgroundColor: tileColor(item.categorySlug ?? 'default'), opacity: off ? 0.45 : 1 }]}>
                    <Pressable
                      onPress={() => router.push({ pathname: '/location/[id]', params: { id: item.locationId } })}
                      accessibilityRole="button"
                      accessibilityLabel={item.name}
                      style={styles.rowPress}>
                      <Image source={{ uri: item.imageUrl ?? undefined }} style={styles.rowImage} contentFit="cover" />
                      <View style={styles.rowText}>
                        <Text style={styles.rowName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <View style={styles.rowMeta}>
                          <StarIcon color="#FFFFFF" size={13} />
                          <Text style={styles.rowSmall}>
                            {item.reviewCount > 0 ? `${item.avgRating.toFixed(1)} · ${t('redesign.reviewCount', { count: item.reviewCount })}` : t('redesign.noReviewsYet')}
                          </Text>
                        </View>
                        <Text style={styles.rowSmall} numberOfLines={1}>
                          {[categoryLabel(t, item.categorySlug ?? 'other', t('form.otherCategory')), item.city].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                    </Pressable>
                    {editing ? (
                      <Pressable
                        onPress={() =>
                          setRemoving((cur) => {
                            const next = new Set(cur);
                            if (next.has(item.locationId)) next.delete(item.locationId);
                            else next.add(item.locationId);
                            return next;
                          })
                        }
                        accessibilityRole="button"
                        accessibilityLabel={off ? t('redesign.undoRemoving', { name: item.name }) : t('redesign.removeFromList', { name: item.name })}
                        style={styles.rowAction}>
                        <Text style={styles.rowActionText}>{off ? t('redesign.undo') : t('common.remove')}</Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        onPress={() => openDirections(null, [item.name, item.city].filter(Boolean).join(', '))}
                        accessibilityRole="button"
                        accessibilityLabel={t('components.directions')}
                        style={styles.rowAction}>
                        <View style={styles.dirDisc}>
                          <DirectionsIcon color="#FFFFFF" size={16} />
                        </View>
                      </Pressable>
                    )}
                  </View>
                );
              })}
              {items.length === 0 && <Text style={[styles.body, styles.center, { color: palette.textMuted, paddingVertical: 24 }]}>{t('listDetail.empty')}</Text>}
            </View>
          </ScrollView>
        )}
      </SafeAreaView>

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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  headerButton: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerButtonText: { fontSize: 15, fontFamily: Fonts.semibold },
  hero: { borderRadius: 20, overflow: 'hidden' },
  mosaic: { height: 170, flexDirection: 'row', gap: 2 },
  heroFade: { position: 'absolute', left: 0, right: 0, top: 80, height: 92 },
  heroText: { padding: 16, paddingTop: 4, gap: 6 },
  heroName: { color: '#FFFFFF', fontSize: 24, lineHeight: 30, fontFamily: Fonts.bold, letterSpacing: -0.4 },
  heroSmall: { color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  visibilityRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ownerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  pill: { height: 32, paddingHorizontal: 11, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  pillText: { fontSize: 13, fontFamily: Fonts.semibold },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, height: 50, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  actionText: { fontSize: 15, fontFamily: Fonts.semibold },
  editCard: { borderRadius: 18, paddingHorizontal: 16 },
  editRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  row: { minHeight: 88, borderRadius: 16, overflow: 'hidden', flexDirection: 'row', alignItems: 'center' },
  rowPress: { flex: 1, flexDirection: 'row', alignItems: 'stretch', minHeight: 88 },
  rowImage: { width: 92 },
  rowText: { flex: 1, paddingVertical: 11, paddingHorizontal: 14, justifyContent: 'center', gap: 3 },
  rowName: { color: '#FFFFFF', fontSize: 16, lineHeight: 20, fontFamily: Fonts.bold },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rowSmall: { color: '#FFFFFF', fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  rowAction: { width: 64, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  rowActionText: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.semibold },
  dirDisc: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(16,18,22,0.5)', alignItems: 'center', justifyContent: 'center' },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  personName: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  personAction: { minHeight: 44, paddingHorizontal: 6, justifyContent: 'center' },
  link: { fontSize: 15, fontFamily: Fonts.semibold },
});
