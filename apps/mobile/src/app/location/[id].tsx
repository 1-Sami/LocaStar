import {
  canEditAnyLocation,
  canManageOrganisation,
  deleteLocation,
  setPhotoRemoved,
  deleteLocationPhoto,
  deleteReview,
  fetchLocationById,
  isAlwaysOpen,
  isTemporarilyClosed,
  fetchLocationPhotos,
  fetchMyClaimForLocation,
  makeCoverPhoto,
  fetchProfile,
  placeholderImageUrl,
  fetchLevelsForV2,
  fetchReviews,
  fetchReviewReplies,
  type ReviewReply,
  reportLocation,
  recordPlaceEvent,
  reportReview,
  removeLocationWithReason,
  setLocationCreatorVisible,
  setReviewLiked,
  setReviewStatus,
  shareLocation,
  submitBusinessClaim,
  type BusinessClaim,
  type DayKey,
  type GalleryPhoto,
  type LevelV2,
  type LocationDetail,
  type OpeningHours,
  type RemovalReason,
  type Review,
  cancelEvent,
  leavePrivateEvent,
  setRsvp,
} from '@locastar/shared';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Image } from '@/components/media-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBlockAndReport } from '@/lib/block-and-report';
import { useBlockedUsers } from '@/lib/blocked-users-context';
import { AddToListModal } from '@/components/add-to-list-modal';
import { Seal } from '@/components/seal';
import { ShareModal } from '@/components/share-modal';
import { STAR_COLOR } from '@/components/star-rating';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ZoomableImage } from '@/components/zoomable-image';
import {
  AddressIcon,
  AddToListIcon,
  BackIcon,
  BlockIcon,
  BookmarkIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ClaimIcon,
  CloseIcon,
  ClockIcon,
  FlagIcon,
  GlobeIcon,
  HeartIcon,
  HideIcon,
  LinkIcon,
  LockIcon,
  MailIcon,
  MoreIcon,
  NavigateIcon,
  PencilIcon,
  PhoneIcon,
  PhotoIcon,
  PhotosIcon,
  RemoveNameIcon,
  ShareIcon,
  SortIcon,
  StarIcon,
  StarOutlineIcon,
  StarRow,
  TrashIcon,
  VerifiedIcon,
} from '@/components/redesign/icons';
import { CancelEventSheet } from '@/components/redesign/cancel-event-sheet';
import { ClaimSheet } from '@/components/redesign/claim-sheet';
import { GuestSection, InvitationCard, InviteSheet, roleOf, useEventGuests } from '@/components/redesign/private-event';
import { ReportSheet } from '@/components/redesign/report-sheet';
import { ReviewArticle } from '@/components/redesign/review-article';
import { Toast } from '@/components/redesign/toast';
import { ConfirmDialog, RadioRow, Sheet, SheetButton, SheetRow, SheetSection, useSheetHandoff } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useThemeMode } from '@/lib/theme-mode-context';
import { useMyRestriction } from '@/lib/restriction';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useSaves } from '@/hooks/use-saves';
import { useTheme } from '@/hooks/use-theme';
import { useUserLocation } from '@/hooks/use-user-location';
import { formatActivityRange } from '@/lib/activity-dates';
import { dailyHours, eventStatus, eventTimes, isSingleDay } from '@/lib/event-status';
import { useAuth } from '@/lib/auth-context';
import { categoryLabel, categoryLabelFromName } from '@/lib/categories';
import { confirmAsync } from '@/lib/confirm';
import { useConfirm } from '@/hooks/use-confirm';
import { useSharedProfile } from '@/lib/profile-context';
import { openDirections } from '@/lib/directions';
import { formatDistance, metresBetween } from '@/lib/distance';
import { buildLocationShareLink } from '@/lib/public-link';
import { supabase } from '@/lib/supabase';

const TEAL = '#2BA3A3';
const TEAL_TINT = 'rgba(43,163,163,0.15)';
const DIRECTIONS_TEXT = '#0B3D2E';
// Monday-first for display. The names come from days.<key> rather than living
// here, so the hours editor on the add/edit forms uses the same seven.
const HOURS_DAYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

// Sunday-first to match Date#getDay()'s 0-6 range.
const DAY_ORDER: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function getTodayKey(): DayKey {
  return DAY_ORDER[new Date().getDay()];
}

/*
 * Takes `t` rather than returning keys for the caller to resolve.
 *
 * The alternative — handing back a key plus interpolation params — spreads one
 * decision across two files and still needs the caller to know that the
 * "opens on a later day" case has a day name to translate as well as a time.
 */
function computeHoursStatus(
  hours: OpeningHours,
  t: TFunction
): { isOpen: boolean; primaryLabel: string; secondaryLabel: string } {
  // Seven full days is always-open, and the generic path would describe it as
  // "Open now · Closes 24:00" — technically derived from the data, and useless.
  if (isAlwaysOpen(hours)) {
    return { isOpen: true, primaryLabel: t('location.open24'), secondaryLabel: t('location.everyDay') };
  }

  const now = new Date();
  const todayIndex = now.getDay();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todayEntry = hours[DAY_ORDER[todayIndex]];

  if (todayEntry) {
    const [oh, om] = todayEntry.open.split(':').map(Number);
    const [ch, cm] = todayEntry.close.split(':').map(Number);
    if (nowMinutes >= oh * 60 + om && nowMinutes < ch * 60 + cm) {
      return {
        isOpen: true,
        primaryLabel: t('location.openNow'),
        secondaryLabel: t('location.closesAt', { time: todayEntry.close }),
      };
    }
  }

  for (let i = 0; i < 7; i++) {
    const idx = (todayIndex + i) % 7;
    const key = DAY_ORDER[idx];
    const entry = hours[key];
    if (!entry) continue;
    const [oh, om] = entry.open.split(':').map(Number);
    if (i === 0 && nowMinutes < oh * 60 + om) {
      return {
        isOpen: false,
        primaryLabel: t('location.closed'),
        secondaryLabel: t('location.opensAt', { time: entry.open }),
      };
    }
    if (i > 0) {
      return {
        isOpen: false,
        primaryLabel: t('location.closed'),
        secondaryLabel: t('location.opensDayAt', { day: t(`days.${key}`), time: entry.open }),
      };
    }
  }
  return {
    isOpen: false,
    primaryLabel: t('location.closed'),
    secondaryLabel: t('location.hoursUnavailable'),
  };
}

/**
 * A stored website as something openable, or null if there is nothing usable.
 *
 * People type "eskilstuna.se" as often as they paste a full URL, and a bare
 * host has no scheme for the OS to route, so the tap does nothing at all.
 */
function websiteHref(raw: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** The same address without the scheme or a trailing slash — a URL bar is not a label. */
function websiteText(href: string): string {
  return href.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

/*
 * Places already counted as viewed today in this app session (migration 0180).
 *
 * The screen reloads on every focus — back from the photo viewer, from writing
 * a review — and each of those is one visit, not several. Kept per app session
 * rather than stored: the numbers are indicative, and remembering on disk which
 * places someone opened is exactly what the counter was designed not to know.
 */
const viewedToday = new Set<string>();

function countView(locationId: string): void {
  const key = `${locationId}|${new Date().toDateString()}`;
  if (viewedToday.has(key)) return;
  viewedToday.add(key);
  void recordPlaceEvent(supabase, locationId, 'app_view');
}

function openUrl(url: string): void {
  // Nothing to tell the user if this fails: they tapped a link, and a device
  // with no browser or dialler for it is not something the screen can fix.
  Linking.openURL(url).catch(() => {});
}

// Long descriptions push the reviews far below the fold. Six lines is about a
// short paragraph -- enough to judge whether a place is worth reading on about.
const DESCRIPTION_LINES = 6;

const REVIEW_SORT_OPTIONS = [
  { key: 'newest', labelKey: 'location.sortNewest' },
  { key: 'highest', labelKey: 'location.sortHighest' },
  { key: 'lowest', labelKey: 'location.sortLowest' },
] as const;
type ReviewSort = (typeof REVIEW_SORT_OPTIONS)[number]['key'];

export default function LocationDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const { favoriteIds, bucketListIds, toggleFavorite, toggleBucketList } = useSaves();
  const { isModerator, role } = useSharedProfile();
  const canEditAnyPlace = canEditAnyLocation(role);
  const { coords: userCoords, usingFallback } = useUserLocation();

  const [location, setLocation] = useState<LocationDetail | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  // An organisation's public answers to reviews of a place it manages (0185).
  const [replies, setReplies] = useState<Map<string, ReviewReply>>(new Map());
  const [reviewerLevels, setReviewerLevels] = useState<Map<string, LevelV2>>(new Map());
  const [allPhotos, setAllPhotos] = useState<GalleryPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const [locationReportVisible, setLocationReportVisible] = useState(false);
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);
  const [shareVisible, setShareVisible] = useState(false);
  const [addToListVisible, setAddToListVisible] = useState(false);
  const [claimVisible, setClaimVisible] = useState(false);
  const [myClaim, setMyClaim] = useState<BusinessClaim | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const { isBlocked } = useBlockedUsers();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const blockAndReport = useBlockAndReport(confirm);
  // Read here rather than through a SafeAreaView, because the viewer's close
  // button is positioned against the picture and only needs the inset as a
  // floor — see the clamp where it is placed.
  const insets = useSafeAreaInsets();
  /*
   * Photos with a blocked uploader are filtered out here, at the single place
   * everything else reads, rather than at each render site. The hero carousel,
   * the gallery grid and the full-screen viewer all index into the same array
   * — filtering later would have left the viewer paging to an index the grid
   * no longer had.
   */
  const [heroWidth, setHeroWidth] = useState(() => Math.min(Dimensions.get('window').width, MaxContentWidth));
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [galleryVisible, setGalleryVisible] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // While a photo is zoomed in, one-finger drags move around inside it, so the
  // pager must stop turning pages. See ZoomableImage.
  const [viewerZoomed, setViewerZoomed] = useState(false);
  // Bumped after an invitation is sent, so the Guests section reloads.
  const [guestsKey, setGuestsKey] = useState(0);
  // A private event's guest list, and so who the viewer is to it. Only used to
  // offer the right buttons; the database decides.
  const guests = useEventGuests(id, Boolean(session) && location?.visibility === 'private', guestsKey);
  const eventRole = roleOf(guests.data);
  const [leaveVisible, setLeaveVisible] = useState(false);
  /*
   * The viewer looks after this place for the organisation that manages it
   * (0182): they edit its facts and photos, choose its cover and may take any
   * of its photos down. Asked only when an organisation manages the place, so
   * nearly every screen costs nothing extra. False until the answer arrives.
   */
  const orgId = location?.organisation_id ?? null;
  const signedInId = session?.user.id ?? null;
  // The answer is kept with the question it answers, so a different place or
  // account never reads a stale yes — and nothing has to reset it.
  const [orgAnswer, setOrgAnswer] = useState<{ org: string; user: string; yes: boolean } | null>(null);
  const orgManages = Boolean(
    orgId && signedInId && orgAnswer?.org === orgId && orgAnswer.user === signedInId && orgAnswer.yes
  );
  useEffect(() => {
    if (!orgId || !signedInId) return;
    let cancelled = false;
    canManageOrganisation(supabase, orgId)
      // No edit buttons is the safe failure: the database decides anyway.
      .catch(() => false)
      .then((yes) => {
        if (!cancelled) setOrgAnswer({ org: orgId, user: signedInId, yes });
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, signedInId]);
  // Up here with the rest of the state on purpose: this screen returns early
  // while loading and when the place is missing, so a hook declared beside the
  // logic that uses it further down would be called conditionally.
  const [reportingPhoto, setReportingPhoto] = useState<GalleryPhoto | null>(null);
  const photos = allPhotos.filter((photo) => !isBlocked(photo.uploaderId));
  const [viewerWidth, setViewerWidth] = useState(() => Dimensions.get('window').width);
  const [viewerHeight, setViewerHeight] = useState(() => Dimensions.get('window').height);
  const [photoSizes, setPhotoSizes] = useState<Record<string, { width: number; height: number }>>({});
  // ComponentRef: since React Native 0.87 a component's type and the instance
  // a ref holds are different types (Expo SDK 58).
  const heroScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewerScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  // Holds the tapped index between closing the gallery grid and the full
  // viewer actually opening — see openViewerFromGallery further down, which
  // reads and clears it. Declared up here for the same early-return reason
  // as the refs above it.
  const galleryViewerIndexRef = useRef<number | null>(null);
  const viewerReportRef = useRef<GalleryPhoto | null>(null);
  /*
   * Positions the viewer's ScrollView at viewerIndex — but only when the
   * viewer opens or the device rotates, never when viewerIndex changes on
   * its own. It also changes on every onScroll frame while someone is
   * mid-swipe, and this used to be a JSX contentOffset prop derived straight
   * from that live value: RN re-applies contentOffset whenever the number
   * changes, so every drag was fighting a scroll-to back toward wherever the
   * rounded index had just landed — reported on iOS as the swipe getting
   * stuck between two photos.
   *
   * viewerIndex is read here, not depended on, so a swipe-driven change at
   * an unchanged width does not retrigger this. Only the open transition
   * (viewerIndex !== null flips) and a genuine width change (rotation) do —
   * and rotation should reposition to whatever photo is *currently* on
   * screen, which reading the latest viewerIndex gives for free.
   *
   * Declared here rather than beside openViewerAt, for the same reason
   * reportingPhoto's state sits up here: this screen returns early while
   * loading and when the place is missing, so a hook declared beside the
   * logic that uses it further down would be called conditionally.
   */
  useEffect(() => {
    if (viewerIndex === null || viewerWidth <= 0) return;
    viewerScrollRef.current?.scrollTo({ x: viewerIndex * viewerWidth, y: 0, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerWidth, viewerIndex !== null]);


  const [menuVisible, setMenuVisible] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [hoursExpanded, setHoursExpanded] = useState(false);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [descriptionTruncated, setDescriptionTruncated] = useState(false);
  const [reviewSort, setReviewSort] = useState<ReviewSort>('newest');
  // The redesign's sheets (components/redesign/sheet.tsx).
  const palette = usePalette();
  const { resolvedScheme } = useThemeMode();
  const handoff = useSheetHandoff();
  const restriction = useMyRestriction(session?.user.id);
  const [reviewMenu, setReviewMenu] = useState<Review | null>(null);
  const [ownReviewMenu, setOwnReviewMenu] = useState<Review | null>(null);
  const [removeVisible, setRemoveVisible] = useState(false);
  const [removeReason, setRemoveReason] = useState<RemovalReason | null>(null);
  const [removeNote, setRemoveNote] = useState('');
  const [removeNameVisible, setRemoveNameVisible] = useState(false);
  // The title of the "your account is restricted" dialog when one is up.
  const [lockTitle, setLockTitle] = useState<string | null>(null);
  const [photoMenuOpen, setPhotoMenuOpen] = useState(false);
  // Read once: the clock may not be called during render, and a page left
  // open across the end of the 48 hours only loses the button on next open.
  const [openedAt] = useState(() => Date.now());
  const [cancelVisible, setCancelVisible] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      let cancelled = false;
      setLoading(true);
      setLoadFailed(false);
      setActivePhotoIndex(0);
      Promise.all([
        fetchLocationById(supabase, id),
        fetchReviews(supabase, id, session?.user.id),
        fetchLocationPhotos(supabase, id, isModerator),
      ])
        .then(([locationResult, reviewsResult, photosResult]) => {
          if (cancelled) return;
          setLocation(locationResult);
          if (locationResult) countView(locationResult.id);
          setReviews(reviewsResult);
          setAllPhotos(photosResult);

          // Only a place an organisation manages can have replies, so nobody
          // else pays for the request. A failure shows the reviews without them.
          if (locationResult?.organisation_id && reviewsResult.length > 0) {
            fetchReviewReplies(supabase, reviewsResult.map((review) => review.id))
              .then((found) => {
                if (!cancelled) setReplies(found);
              })
              .catch((err) => console.error('Failed to load review replies', err));
          } else {
            setReplies(new Map());
          }

          // After the reviews are on screen, not alongside them: the badges are
          // decoration on content that has already arrived, and holding the
          // whole page for them would trade something people came for against
          // something they did not.
          const authors = reviewsResult
            .map((review) => review.user_id)
            .filter((userId): userId is string => Boolean(userId));
          if (authors.length === 0) return;
          fetchLevelsForV2(supabase, authors, Date.now())
            .then((levels) => {
              if (!cancelled) setReviewerLevels(levels);
            })
            .catch((err) => {
              // A missing badge is a missing badge. Nothing else depends on it.
              console.error('Failed to load reviewer levels', err);
            });
        })
        .catch((err) => {
          // fetchLocationById returns null when the row genuinely is not there
          // or is not readable; a rejection means the request failed. Both used
          // to render "This location couldn't be found", so anyone opening a
          // shared link on a bad connection was told the place was gone.
          console.error('Failed to load the location', err);
          if (!cancelled) {
            setLocation(null);
            setReviews([]);
            setAllPhotos([]);
            setLoadFailed(true);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [id, session?.user.id, isModerator])
  );

  useFocusEffect(
    useCallback(() => {
      if (!id || !session) {
        setMyClaim(null);
        return;
      }
      let cancelled = false;
      fetchMyClaimForLocation(supabase, session.user.id, id)
        .then((claim) => {
          if (!cancelled) setMyClaim(claim);
        })
        .catch(() => {
          if (!cancelled) setMyClaim(null);
        });
      return () => {
        cancelled = true;
      };
    }, [id, session])
  );

  useFocusEffect(
    useCallback(() => {
      if (!session) {
        setIsAdmin(false);
        return;
      }
      let cancelled = false;
      fetchProfile(supabase, session.user.id)
        .then((profile) => {
          if (!cancelled) setIsAdmin(profile.role === 'admin');
        })
        .catch(() => {
          if (!cancelled) setIsAdmin(false);
        });
      return () => {
        cancelled = true;
      };
    }, [session])
  );

  if (loading) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top']}>
          <ActivityIndicator style={styles.loadingIndicator} />
        </SafeAreaView>
      </ThemedView>
    );
  }

  if (!location) {
    return (
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top']}>
          <Pressable style={styles.standaloneBackButton} onPress={() => router.back()} hitSlop={8}>
            <Ionicons name="arrow-back" size={22} color={theme.text} />
          </Pressable>
          <ThemedText type="default" themeColor="textSecondary" style={styles.centerText}>
            {loadFailed ? t('common.somethingWentWrong') : t('location.notFound')}
          </ThemedText>
        </SafeAreaView>
      </ThemedView>
    );
  }

  // Reordering is limited to moderators and the verified owner. RLS enforces
  // the same rule (0072), so this only decides whether the control is shown.
  // A superuser or admin may edit any *public* place. Someone else's
  // private event is not theirs even when they are invited to it (0178).
  const staffMayEdit = canEditAnyPlace && location.visibility !== 'private';

  const orgPowers = orgManages && location.visibility !== 'private';

  const canReorderPhotos =
    staffMayEdit ||
    orgPowers ||
    Boolean(session && location.claimed_by === session.user.id && location.is_verified);

  // Suppressed when useUserLocation is on its Stockholm fallback: that is a
  // stand-in so search has somewhere to look from, and quoting a distance
  // measured from it would be a confident, wrong number rather than none.
  const distanceLabel =
    location && userCoords && !usingFallback
      ? formatDistance(metresBetween(userCoords, { lat: location.lat, lng: location.lng }))
      : null;

  // Who may edit, matching what the database will actually allow. This used to
  // check isAdmin while the trigger checks is_moderator(), so a moderator who
  // wasn't an admin could edit through the API but saw no button.
  /*
   * There used to be a 24-hour window on this, mirroring migration 0079. Both
   * ends of it are gone (0132): what you added stays yours to correct, and the
   * trigger still pins the fields that are not yours to change — status, the
   * rating other people gave it, verification, boost.
   */
  const isCreator = Boolean(session && location.created_by === session.user.id);
  /*
   * Whoever added a place edits it for 48 hours from when it was added (owner,
   * 2026-12-25; places go live at once, without approval). After that they
   * claim it or send a report. The database enforces the same window from the
   * redesign's release. Events are edited freely until they end.
   */
  const editWindowEnds =
    location.kind === 'place' && location.created_at
      ? new Date(Date.parse(location.created_at) + 48 * 60 * 60 * 1000)
      : null;
  const withinEditWindow = !editWindowEnds || openedAt < editWindowEnds.getTime();
  const canEditLocation =
    staffMayEdit ||
    orgPowers ||
    Boolean(session && location.is_verified && location.claimed_by === session.user.id) ||
    // Once an organisation manages a place, whoever added it keeps their credit
    // but no longer edits it — the database reverts them, so no button (0182).
    (isCreator && !location.organisation_id && withinEditWindow) ||
    // A co-host edits details and photos, never deletes (0176).
    (location.visibility === 'private' && eventRole === 'cohost');

  // A private activity is the creator's own event, not part of the public map,
  // so they can remove it (0081). Public content stays admin-only: it carries
  // other people's reviews and photos.
  const ownsPrivateActivity = Boolean(
    session && location.created_by === session.user.id && location.visibility === 'private'
  );

  /*
   * An activity that has ended is the creator's to clear.
   *
   * It is nobody else's any more: a past activity is out of search and out of
   * everyone else's reach, so the reason public content is admin-only — that it
   * carries other people's reviews and photos — has expired along with it.
   */
  const ownsPastActivity = Boolean(
    session && location.created_by === session.user.id && location.status === 'past'
  );
  /*
   * Staff take-down powers on a private event exist only once it is reported
   * (0178, 0179). A moderator with no part in the event can only be looking
   * at it because of a report, so eventRole being null is that case; invited
   * as a guest or co-host, they are a guest like any other, and the database
   * refuses the moderator buttons — showing them would only produce an error.
   */
  const staffActsHere = location.visibility !== 'private' || eventRole === null;

  const websiteUrl = websiteHref(location.website);
  const websiteLabel = websiteUrl ? websiteText(websiteUrl) : null;

  const isActivity = location.kind === 'activity';
  const dateRange = isActivity
    ? formatActivityRange(location.starts_at, location.expires_at, i18n.language, t)
    : null;

  const viewerPhoto = viewerIndex !== null ? photos[viewerIndex] : null;

  /*
   * Where the picture actually is on screen, so the close button can sit on
   * its top-right corner and the counter on its bottom-right.
   *
   * contentFit="contain" letterboxes: the Image element fills the page, but
   * the picture inside it only fills one axis and is centred on the other, so
   * "the corner of the photo" is nowhere near the corner of the element. The
   * same arithmetic contain does — scale to whichever axis runs out first,
   * then halve what is left over — gives the inset on each side.
   *
   * Falls back to the full frame until onLoad reports the picture's shape,
   * which puts the controls at the screen corners for one frame rather than
   * leaving them somewhere arbitrary.
   */
  const viewerSize = viewerPhoto ? photoSizes[viewerPhoto.url] : null;
  const photoInset = (() => {
    if (!viewerSize || viewerWidth <= 0 || viewerHeight <= 0) return { x: 0, y: 0 };
    const scale = Math.min(viewerWidth / viewerSize.width, viewerHeight / viewerSize.height);
    return {
      x: Math.max(0, (viewerWidth - viewerSize.width * scale) / 2),
      y: Math.max(0, (viewerHeight - viewerSize.height * scale) / 2),
    };
  })();
  // Review photos belong to their review, not the place, so they can't lead it.
  const canPromoteCurrentPhoto = canReorderPhotos && Boolean(viewerPhoto?.photoId) && viewerIndex !== 0;

  // Only location photos can be removed from here. A review's photo belongs to
  // its review, so taking it down means acting on the review itself — deleting
  // the image alone would leave the words it illustrated sitting there.
  // An organisation's people may take down any place photo on their own
  // places, whoever took it (owner, 2026-12-17) — never a review's photo.
  // Logged, and a moderator can put it back.
  const canDeleteCurrentPhoto =
    (isModerator && staffActsHere && Boolean(viewerPhoto?.photoId || viewerPhoto?.reviewPhotoId)) ||
    (orgPowers && Boolean(viewerPhoto?.photoId));

  // Your own picture on a place, for anyone (owner, 2026-12-28; 0203). Not a
  // review's photo: that goes by editing the review. Staff already have the
  // row in their own section, so they are not offered it twice.
  const canDeleteOwnPhoto =
    !canDeleteCurrentPhoto &&
    Boolean(session && viewerPhoto?.photoId && !viewerPhoto.removedAt && viewerPhoto.uploaderId === session.user.id);

  /** Whichever kind of photo the viewer is on, shaped for the RPC. */
  const currentPhotoRef = {
    locationPhotoId: viewerPhoto?.photoId ?? null,
    reviewPhotoId: viewerPhoto?.reviewPhotoId ?? null,
  };

  /*
   * Anyone signed in can report a photo, except their own.
   *
   * Reporting your own picture does nothing you cannot already do by deleting
   * it, and it would put noise in a queue a person has to read. Signed out is
   * excluded because a report with nobody attached cannot be followed up or
   * counted against anyone abusing the button.
   */
  const canReportCurrentPhoto = Boolean(
    session && viewerPhoto && viewerPhoto.uploaderId !== session.user.id
  );

  const handleDeletePhoto = async (own = false) => {
    if (!viewerPhoto || !id) return;
    const confirmed = await confirmAsync(
      own ? t('redesign.deleteOwnPhotoTitle') : t('location.deletePhotoTitle'),
      own ? t('redesign.deleteOwnPhotoBody') : t('location.deletePhotoBody'),
      t('common.delete')
    );
    if (!confirmed) return;
    try {
      // Your own photo is deleted for good, file and all (owner, 2026-12-28):
      // the delete-account page promises that what you delete is gone, so it
      // does not go to the staff trash. Staff removals still do, so a wrong
      // call can be undone.
      if (own && viewerPhoto.photoId) await deleteLocationPhoto(supabase, viewerPhoto.photoId, viewerPhoto.storagePath);
      else await setPhotoRemoved(supabase, currentPhotoRef, true);
      const refreshed = await fetchLocationPhotos(supabase, id, isModerator);
      setAllPhotos(refreshed);
      // Close the viewer if that was the last photo, otherwise stay put and
      // let the next one slide into this index.
      setViewerIndex(refreshed.length === 0 ? null : Math.min(viewerIndex ?? 0, refreshed.length - 1));
      setActivePhotoIndex(0);
    } catch {
      // Silent for the same reason as handleMakeCover: RLS refusing is the
      // expected outcome for anyone who shouldn't be here.
    }
  };

  /*
   * Takes a photo back out of the trash.
   *
   * Deleting from here used to destroy the row and the stored file outright,
   * while deleting the same photo from the moderation queue gave thirty days to
   * change your mind — and this is the easier path to reach. Now both go to the
   * same place, and this is where it comes back from, because it is where it
   * went.
   */
  const handleRestorePhoto = async () => {
    if (!viewerPhoto || !id) return;
    try {
      await setPhotoRemoved(supabase, currentPhotoRef, false);
      setAllPhotos(await fetchLocationPhotos(supabase, id, isModerator));
    } catch {
      // Same reasoning as the others here: RLS refusing is the expected
      // outcome for anyone who should not be doing this.
    }
  };
  const handleMakeCover = async () => {
    if (!viewerPhoto?.photoId || !id) return;
    const confirmed = await confirmAsync(
      t('location.makeCoverTitle'),
      t('location.makeCoverBody'),
      t('location.makeCoverAction')
    );
    if (!confirmed) return;
    try {
      await makeCoverPhoto(supabase, id, viewerPhoto.photoId);
      const refreshed = await fetchLocationPhotos(supabase, id, isModerator);
      setAllPhotos(refreshed);
      setViewerIndex(0);
      setActivePhotoIndex(0);
    } catch {
      // Left silent on purpose: RLS refusing is the expected outcome for
      // anyone who shouldn't be here, and the control is already hidden.
    }
  };

  const isFavorite = favoriteIds.has(location.id);
  const isBucketListed = bucketListIds.has(location.id);
  const heroImages = photos.map((photo) => photo.url);
  /*
   * With no photo, the category's illustration stands in (placeholderImages.ts)
   * — a drawing, labelled as one, never a photo of somewhere else. It is not in
   * heroImages: it opens no viewer and counts as no photo.
   */
  const illustration = heroImages.length === 0 ? placeholderImageUrl(location.category_slug) : null;
  const ratingCounts = [5, 4, 3, 2, 1].map((star) => reviews.filter((r) => r.rating === star).length);
  const maxCount = Math.max(1, ...ratingCounts);
  const myReview = session ? reviews.find((r) => r.user_id === session.user.id) : undefined;
  const canClaim = !location.is_verified && myClaim?.status !== 'pending';
  /*
   * A private event is its own kind of page (owner, 2026-12-16): no rating,
   * reviews, lists, favourite or ownership claim — none of it means anything
   * among invited friends — and a Guests section where the reviews would be.
   * The bookmark stays: it is what sends an invited guest their "tomorrow"
   * and "last day" reminders.
   */
  const isPrivateEvent = location.visibility === 'private';

  // Events: the date box, the cancelled state, and when reviews are open.
  const isCancelled = isActivity && Boolean(location.cancelled_at);
  const status = isActivity ? eventStatus(location.starts_at, location.expires_at, openedAt, t) : null;
  const notStarted = status?.phase === 'upcoming';
  const oneDay = isSingleDay(location.starts_at, location.expires_at);
  const daily = isActivity ? dailyHours(location.hours, location.hours_not_applicable, location.starts_at, location.expires_at) : null;
  // The chosen start and end times when there are any, else hours that are the same each day.
  const timeText = isActivity ? (eventTimes(location.starts_at, location.expires_at) ?? daily) : null;
  const shortDate = (ms: number) =>
    new Date(ms).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'short' });
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  // Likers and bookmarkers can review an ended event for 7 days (0194).
  const reviewUntil = status?.phase === 'ended' && location.expires_at ? shortDate(Date.parse(location.expires_at) + WEEK) : null;
  const removedOn = location.cancelled_at ? shortDate(Date.parse(location.cancelled_at) + WEEK) : null;
  // Nobody reviews what has not happened, or what was called off.
  const reviewsClosed = notStarted || isCancelled;
  // Mirrors cancel_event (0193): the host of a private event; whoever added a
  // public one or manages it; and only while it is still to come or running.
  const canInvitePrivate =
    isPrivateEvent &&
    !isCancelled &&
    status?.phase !== 'ended' &&
    (eventRole === 'host' || eventRole === 'cohost' || Boolean(guests.data?.guestsCanInvite));
  const canCancelEvent =
    isActivity &&
    !isCancelled &&
    location.status === 'active' &&
    status?.phase !== 'ended' &&
    (isPrivateEvent ? isCreator : isCreator || orgPowers);
  const canShare =
    location.visibility !== 'private' || session?.user.id === location.created_by || eventRole === 'cohost';
  const canCopyLink = location.visibility !== 'private';
  const hasHours = !location.hours_not_applicable && location.hours && Object.keys(location.hours).length > 0;
  const hoursStatus = hasHours ? computeHoursStatus(location.hours!, t) : null;
  const todayKey = getTodayKey();

  /*
   * Blocked authors drop out here, before the sort, so a block empties their
   * review off the screen on the tap rather than on the next load. The place's
   * rating is deliberately left alone: it is an aggregate of what everyone
   * thought, and quietly re-scoring a location per viewer would make the same
   * page show different star counts to different people.
   */
  const visibleReviews = reviews.filter((review) => !isBlocked(review.user_id));

  const sortedReviews = [...visibleReviews].sort((a, b) => {
    if (reviewSort === 'newest') return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    if (reviewSort === 'highest') return b.rating - a.rating;
    return a.rating - b.rating;
  });

  /*
   * A photo hangs off either a review or the listing itself, and the report
   * has to name whichever it is — a review photo reported as a location photo
   * lands the moderator on the wrong thing.
   */
  const handleBlockPhotoUploader = async (photo: GalleryPhoto) => {
    if (!session || !photo.uploaderId) return;
    const closed = await blockAndReport(
      photo.uploaderId,
      photo.uploaderName,
      photo.reviewId && photo.reviewPhotoId
        ? { kind: 'reviewPhoto', reviewId: photo.reviewId, reviewPhotoId: photo.reviewPhotoId }
        : { kind: 'location', locationId: location.id },
      true
    );
    // The photo has just been filtered out from under the viewer, so leave it.
    if (closed) setViewerIndex(null);
  };

  const handleBlockReviewAuthor = async (review: Review) => {
    if (!session) {
      router.push('/sign-in');
      return;
    }
    if (!review.user_id) return;
    await blockAndReport(review.user_id, review.author_name, {
      kind: 'review',
      reviewId: review.id,
    });
  };

  const handleOpenLocationReport = () => {
    setMenuVisible(false);
    if (!session) {
      router.push('/sign-in');
      return;
    }
    setLocationReportVisible(true);
  };

  const handleOpenReviewReport = (reviewId: string) => {
    if (!session) {
      router.push('/sign-in');
      return;
    }
    setReportingReviewId(reviewId);
  };

  const handleDeleteOwnReview = async (reviewId: string) => {
    const confirmed = await confirm({
      title: t('location.deleteReviewTitle'),
      body: t('location.deleteReviewBody'),
      confirmLabel: t('common.delete'),
    });
    if (!confirmed) return;

    const previous = reviews;
    setReviews((current) => current.filter((r) => r.id !== reviewId));
    try {
      await deleteReview(supabase, reviewId);
      // The average and count live on the location row and are recalculated by
      // trigger, so re-read rather than trying to patch them here.
      const fresh = await fetchLocationById(supabase, id);
      if (fresh) setLocation(fresh);
    } catch {
      setReviews(previous);
    }
  };

  /**
   * Takes a review down as a moderator.
   *
   * 'removed' rather than a delete: it is reversible, and a trigger records it
   * in the moderation log. Deleting a harmful comment outright would also
   * destroy the evidence that it was ever posted. Only the author gets to
   * erase their own words.
   */
  const handleRemoveReview = async (reviewId: string) => {
    const confirmed = await confirm({
      title: t('location.removeReviewTitle'),
      body: t('location.removeReviewBody'),
      confirmLabel: t('location.removeAction'),
    });
    if (!confirmed) return;

    const previous = reviews;
    setReviews((current) => current.filter((r) => r.id !== reviewId));
    try {
      await setReviewStatus(supabase, reviewId, 'removed');
      const fresh = await fetchLocationById(supabase, id);
      if (fresh) setLocation(fresh);
    } catch {
      setReviews(previous);
    }
  };

  const handleToggleLike = async (review: Review) => {
    if (!session) {
      router.push('/sign-in');
      return;
    }
    const nextLiked = !review.likedByMe;
    setReviews((current) =>
      current.map((r) =>
        r.id === review.id ? { ...r, likedByMe: nextLiked, likeCount: r.likeCount + (nextLiked ? 1 : -1) } : r
      )
    );
    try {
      await setReviewLiked(supabase, review.id, session.user.id, nextLiked);
    } catch {
      setReviews((current) =>
        current.map((r) =>
          r.id === review.id ? { ...r, likedByMe: review.likedByMe, likeCount: review.likeCount } : r
        )
      );
    }
  };

  const handleOpenShare = () => {
    setMenuVisible(false);
    if (!session) {
      router.push('/sign-in');
      return;
    }
    setShareVisible(true);
  };

  const handleCopyLink = async () => {
    const link = buildLocationShareLink(location.id);
    await Clipboard.setStringAsync(link);
    setLinkCopied(true);
    setTimeout(() => {
      setLinkCopied(false);
      setMenuVisible(false);
    }, 900);
  };

  const handleOpenAddToList = () => {
    setMenuVisible(false);
    if (!session) {
      router.push('/sign-in');
      return;
    }
    setAddToListVisible(true);
  };

  const handleDeleteLocation = async () => {
    const confirmed = await confirm({
      title: location.kind === 'activity' ? t('location.deleteActivityTitle') : t('location.deletePlaceTitle'),
      body: t('location.deleteLocationBody', { name: location.name }),
      confirmLabel: t('common.delete'),
    });
    if (!confirmed) return;
    await deleteLocation(supabase, location.id);
    router.back();
  };

  const handleRemoveWithReason = async () => {
    if (!removeReason) return;
    try {
      await removeLocationWithReason(supabase, location.id, removeReason, removeNote.trim() || null);
      setRemoveVisible(false);
      router.back();
    } catch {
      Alert.alert(t('common.somethingWentWrong'));
    }
  };


  const handleOpenClaim = () => {
    setMenuVisible(false);
    if (!session) {
      router.push('/sign-in');
      return;
    }
    setClaimVisible(true);
  };

  // Full-screen viewer: opens on the tapped photo and can swipe through them all.
  const openViewerAt = (index: number) => {
    if (photos.length === 0) return;
    // Every photo opens unzoomed, so paging starts unlocked. Reset here rather
    // than on close: Modal.onDismiss only fires on iOS.
    setViewerZoomed(false);
    setViewerIndex(Math.max(0, Math.min(index, photos.length - 1)));
  };

  /*
   * Going from the gallery grid to the full viewer means closing one Modal
   * and opening another. Doing both in the same tick (setGalleryVisible(false)
   * immediately followed by openViewerAt) sometimes has the viewer's native
   * modal start presenting before the gallery's has actually finished
   * dismissing on iOS — the two are briefly stacked, and the viewer's
   * SafeAreaView reads a stale top inset of 0 for that first frame, landing
   * the close button and photo count under the status bar. onDismiss (iOS
   * only) fires once the gallery modal is truly gone, so routing through it
   * closes that race. Android's Modal doesn't expose onDismiss, but it also
   * hasn't shown this bug, so it keeps the direct open.
   */
  const openViewerFromGallery = (index: number) => {
    if (Platform.OS === 'ios') {
      galleryViewerIndexRef.current = index;
      setGalleryVisible(false);
    } else {
      setGalleryVisible(false);
      openViewerAt(index);
    }
  };
  const handleGalleryDismiss = () => {
    if (galleryViewerIndexRef.current !== null) {
      openViewerAt(galleryViewerIndexRef.current);
      galleryViewerIndexRef.current = null;
    }
  };

  /*
   * Reporting the photo you are looking at.
   *
   * The viewer is a Modal and so is the report sheet, and on iOS a Modal asked
   * to present while another one is up arrives *underneath* it: the sheet
   * opened behind the photo, so the tap looked like it had done nothing, and
   * the form was sitting there when you closed the picture. Same family as the
   * gallery-to-viewer race above, and the same cure — hand the viewer the
   * photo, close it, and open the sheet once iOS says the dismissal is done.
   *
   * Android presents the second Modal over the first, and has no onDismiss, so
   * it keeps opening the sheet directly.
   */
  const reportPhotoFromViewer = (photo: GalleryPhoto) => {
    if (Platform.OS === 'ios') {
      viewerReportRef.current = photo;
      setViewerIndex(null);
    } else {
      setReportingPhoto(photo);
    }
  };

  const handleViewerDismiss = () => {
    if (viewerReportRef.current) {
      setReportingPhoto(viewerReportRef.current);
      viewerReportRef.current = null;
    }
  };

  const handleWriteReview = () => {
    if (!session) {
      router.push('/sign-in');
      return;
    }
    router.push({
      pathname: '/write-review',
      params: {
        locationId: location.id,
        locationName: location.name,
        locationKind: location.kind,
        // For the form's header: the picture and what kind of place it is.
        image: photos[0]?.url ?? '',
        category: location.category_slug ?? '',
        ...(myReview
          ? {
              reviewId: myReview.id,
              rating: String(myReview.rating),
              title: myReview.title ?? '',
              body: myReview.body ?? '',
            }
          : {}),
      },
    });
  };

  /*
   * What the More sheet offers, and to whom (mockup: PlaceMenu, PlaceMenuAdmin,
   * PlaceMenuAmb). Removing a public place is for admins and ambassadors, with
   * a reason (0192); a private event's host still deletes their own outright.
   */
  const staffMayRemove = isModerator && location.visibility === 'public' && location.status !== 'removed';
  const reviewSortLabel = t(REVIEW_SORT_OPTIONS.find((o) => o.key === reviewSort)?.labelKey ?? 'location.sortNewest');
  const nextReviewSort = (): ReviewSort =>
    reviewSort === 'newest' ? 'highest' : reviewSort === 'highest' ? 'lowest' : 'newest';
  const closedUntilText = location.closed_until
    ? new Date(`${location.closed_until}T12:00:00Z`).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;
  const editUntilText =
    editWindowEnds && isCreator && !location.organisation_id && !staffMayEdit
      ? editWindowEnds.toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'short' })
      : null;
  const iOwnThis = Boolean(session && location.is_verified && location.claimed_by === session.user.id);
  const lockedTap = (titleKey: string) => () => {
    setMenuVisible(false);
    setLockTitle(t(titleKey));
  };
  const priceText = location.is_free === null ? null : location.is_free ? t('search.free') : t('search.paid');
  const distanceLine = [distanceLabel ? t('location.distanceAway', { distance: distanceLabel }) : null, priceText]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={[s.screen, { backgroundColor: palette.background }]}>
      <SafeAreaView style={s.safe} edges={['top']}>
        <ScrollView contentContainerStyle={s.content}>
          {/* Photos ------------------------------------------------------------ */}
          <View style={s.hero} onLayout={(e) => setHeroWidth(e.nativeEvent.layout.width)}>
            {illustration ? (
              <Image source={{ uri: illustration }} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : heroImages.length === 0 ? (
              <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.surfaceRaised }]} />
            ) : (
              <ScrollView
                ref={heroScrollRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onScroll={(e) => {
                  if (heroWidth > 0) setActivePhotoIndex(Math.round(e.nativeEvent.contentOffset.x / heroWidth));
                }}
                scrollEventThrottle={32}>
                {heroImages.map((uri, index) => (
                  <Pressable
                    key={uri}
                    onPress={() => openViewerAt(index)}
                    accessibilityRole="imagebutton"
                    accessibilityLabel={t('redesign.seePhotos')}>
                    <Image source={{ uri }} style={{ width: heroWidth, height: 226 }} contentFit="cover" />
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel={t('redesign.back')}
              style={[s.heroBack, { backgroundColor: palette.scrim }]}>
              <BackIcon color="#FFFFFF" />
            </Pressable>
            {heroImages.length > 1 && (
              <View style={s.dots} pointerEvents="none">
                {heroImages.map((uri, index) => (
                  <View key={uri} style={[s.dot, { backgroundColor: index === activePhotoIndex ? '#FFFFFF' : 'rgba(255,255,255,0.5)' }]} />
                ))}
              </View>
            )}
            {/* With one photo the mockup shows no counter (Event); the hero itself opens it. */}
            {photos.length > 1 ? (
              <Pressable onPress={() => setGalleryVisible(true)} style={[s.count, { backgroundColor: 'rgba(10,12,16,0.66)' }]}>
                <PhotosIcon color="#FFFFFF" />
                <Text style={s.countText}>
                  {activePhotoIndex + 1}/{photos.length}
                </Text>
              </Pressable>
            ) : illustration ? (
              <View style={[s.count, { backgroundColor: 'rgba(10,12,16,0.66)' }]} pointerEvents="none">
                <Text style={s.countText}>{t('location.illustration')}</Text>
              </View>
            ) : null}
          </View>

          {/* Title ------------------------------------------------------------- */}
          <View style={s.titleBlock}>
            <View style={s.chipRow}>
              <View style={s.chipLeft}>
                {location.category_label ? (
                  <View style={[s.categoryChip, { backgroundColor: palette.chipTealBg }]}>
                    <Text style={[s.categoryChipText, { color: palette.chipTealText }]}>
                      {/* By slug: the database names drift from the catalogue ("Playground" vs "Playgrounds"), and a missed name lookup showed English. */}
                      {location.category_slug ? categoryLabel(t, location.category_slug, location.category_label) : categoryLabelFromName(t, location.category_label)}
                    </Text>
                  </View>
                ) : null}
                {isPrivateEvent && (
                  // Blue with a lock, the private event's colour throughout (mockup: Private).
                  <View style={[s.categoryChip, s.privateChip, { backgroundColor: resolvedScheme === 'dark' ? '#162032' : '#E8EEF8' }]}>
                    <LockIcon color={resolvedScheme === 'dark' ? '#8FAEE6' : '#34507F'} size={16} />
                    <Text style={[s.categoryChipText, { color: resolvedScheme === 'dark' ? '#8FAEE6' : '#34507F' }]}>{t('common.private')}</Text>
                  </View>
                )}
              </View>
              {canEditLocation && !isCancelled && (
                <View style={s.editWrap}>
                  {editUntilText ? (
                    <Text style={[s.editUntil, { color: palette.textMuted }]}>
                      {t('redesign.youCanEditUntil', { date: editUntilText })}
                    </Text>
                  ) : isActivity && isCreator && !location.organisation_id && !staffMayEdit ? (
                    <Text style={[s.editUntil, { color: palette.textMuted }]}>{t('redesign.youCanEditUntilEnd')}</Text>
                  ) : null}
                  <Pressable
                    onPress={() => router.push({ pathname: '/edit-location', params: { id: location.id } })}
                    accessibilityRole="button"
                    hitSlop={6}>
                    <Text style={[s.editLink, { color: palette.tealBright }]}>{t('common.edit')}</Text>
                  </Pressable>
                </View>
              )}
            </View>

            <Text accessibilityRole="header" style={[s.name, { color: palette.text }]}>
              {location.name}
            </Text>
            {location.other_category_detail ? (
              <Text style={[s.infoText, { color: palette.textMuted }]}>{location.other_category_detail}</Text>
            ) : null}

            {!isPrivateEvent && location.organisation_name && location.organisation_slug ? (
              <Pressable
                onPress={() => openUrl(`https://locastar.se/org/${location.organisation_slug}`)}
                accessibilityRole="link"
                style={s.verifiedLine}>
                <VerifiedIcon color={palette.tealBright} />
                <Text style={[s.verifiedText, { color: palette.tealBright }]}>
                  {/* Places say "Verified · Managed by"; events only "Arranged by" (mockup: PlaceOrg, EventOrg). */}
                  {isActivity ? '' : `${t('redesign.verified')} · `}
                  <Text style={{ color: palette.text, fontFamily: Fonts.regular }}>
                    {t(isActivity ? 'redesign.arrangedBy' : 'redesign.managedBy', { organisation: location.organisation_name })}
                  </Text>
                </Text>
              </Pressable>
            ) : !isPrivateEvent && location.is_verified ? (
              <View style={s.verifiedLine}>
                <VerifiedIcon color={palette.tealBright} />
                <Text style={[s.verifiedText, { color: palette.tealBright }]}>
                  {t('redesign.verified')}
                  {iOwnThis ? (
                    <Text style={{ color: palette.textMuted, fontFamily: Fonts.regular }}> {t('redesign.youTakeCare')}</Text>
                  ) : null}
                </Text>
              </View>
            ) : null}

            {!isPrivateEvent && (
              <View style={s.ratingLine}>
                {/* No stars before the first review: five empty ones read as a bad rating (mockup: EventSoon). */}
                {location.review_count > 0 ? <StarRow rating={location.avg_rating} color={palette.accent} /> : null}
                <Text style={[s.infoText, { color: palette.textMuted }]}>
                  {location.review_count > 0
                    ? `${location.avg_rating.toFixed(1)} · ${t('redesign.reviewCount', { count: location.review_count })}`
                    : t('redesign.notRatedYet')}
                </Text>
              </View>
            )}

            {isTemporarilyClosed(location) && (
              <View accessibilityRole="alert" style={[s.closedBox, { borderColor: palette.warnBorder, backgroundColor: palette.warnBg }]}>
                <LockIcon color={palette.accentText} size={22} />
                <View style={{ gap: 2, flex: 1 }}>
                  <Text style={[s.closedTitle, { color: palette.text }]}>{t('redesign.temporarilyClosed')}</Text>
                  {closedUntilText ? (
                    <Text style={[s.closedWhen, { color: palette.accentText }]}>{t('redesign.opensDate', { date: closedUntilText })}</Text>
                  ) : null}
                </View>
              </View>
            )}

            {location.status === 'past' && isCreator && (
              <Text style={[s.infoText, { color: palette.textMuted }]}>{t('location.activityEndedOnlyYou')}</Text>
            )}
            {isCancelled ? (
              <View style={[s.eventBox, { borderColor: palette.danger, backgroundColor: palette.dangerBg }]}>
                <BlockIcon color={palette.dangerText} size={26} />
                <View style={s.eventLines}>
                  {dateRange ? <Text style={[s.eventRange, s.struck, { color: palette.text }]}>{dateRange}</Text> : null}
                  <Text style={[s.eventStatus, { color: palette.dangerText }]}>{t('redesign.cancelled')}</Text>
                  {location.cancel_reason ? (
                    <Text style={[s.eventReason, { color: palette.text }]}>{location.cancel_reason}</Text>
                  ) : null}
                  {removedOn ? (
                    <Text style={[s.eventSmall, { color: palette.textMuted }]}>{t('redesign.pageRemovedOn', { date: removedOn })}</Text>
                  ) : null}
                </View>
              </View>
            ) : dateRange ? (
              <View
                style={[
                  s.eventBox,
                  // Two lines sit centred on the icon; a third pins it to the top (mockup: EventSoon vs Event).
                  !(reviewUntil || (status?.phase === 'running' && daily && !oneDay)) && { alignItems: 'center' },
                  { borderColor: palette.warnBorder, backgroundColor: palette.warnBg },
                ]}>
                <CalendarIcon color={palette.accentText} size={26} />
                <View style={s.eventLines}>
                  {/* Before it starts the hours ride on the date line; once it
                      runs they get a line of their own (mockup). */}
                  <Text style={[s.eventRange, { color: palette.text }]}>{timeText && (notStarted || oneDay) ? `${dateRange} · ${timeText}` : dateRange}</Text>
                  {status ? <Text style={[s.eventStatus, { color: palette.accentText }]}>{status.label}</Text> : null}
                  {reviewUntil ? (
                    <Text style={[s.eventLine, { color: palette.text }]}>{t('redesign.reviewUntil', { date: reviewUntil })}</Text>
                  ) : status?.phase === 'running' && daily && !oneDay ? (
                    <Text style={[s.eventLine, { color: palette.text }]}>{t('redesign.everyDay', { time: daily })}</Text>
                  ) : null}
                </View>
              </View>
            ) : null}

            {isPrivateEvent && guests.data && !guests.data.isHost && !isCancelled && (
              <InvitationCard
                data={guests.data}
                // set_rsvp refuses once it has started (0192).
                open={!status || status.phase === 'upcoming'}
                onAnswer={async (answer) => {
                  await setRsvp(supabase, location.id, answer);
                  guests.reload();
                }}
              />
            )}

            <View style={s.infoRows}>
              {location.address ? (
                <View style={s.infoRow}>
                  <AddressIcon color={palette.textMuted} />
                  <Text style={[s.infoText, { color: palette.textMuted, flex: 1 }]}>{location.address}</Text>
                </View>
              ) : null}
              {distanceLine ? (
                <View style={s.infoRow}>
                  <NavigateIcon color={palette.textMuted} />
                  <Text style={[s.infoText, { color: palette.textMuted, flex: 1 }]}>{distanceLine}</Text>
                </View>
              ) : null}
              {websiteUrl ? (
                <Pressable
                  style={s.infoRow}
                  accessibilityRole="link"
                  onPress={() => {
                    void recordPlaceEvent(supabase, location.id, 'website');
                    openUrl(websiteUrl);
                  }}>
                  <GlobeIcon color={palette.textMuted} />
                  <Text numberOfLines={1} style={[s.infoText, s.underline, { color: palette.text, flex: 1 }]}>
                    {websiteLabel}
                  </Text>
                </Pressable>
              ) : null}
              {location.phone ? (
                <Pressable
                  style={s.infoRow}
                  accessibilityRole="link"
                  onPress={() => {
                    void recordPlaceEvent(supabase, location.id, 'phone');
                    openUrl(`tel:${location.phone}`);
                  }}>
                  <PhoneIcon color={palette.textMuted} />
                  <Text style={[s.infoText, s.underline, { color: palette.text, flex: 1 }]}>{location.phone}</Text>
                </Pressable>
              ) : null}
              {location.email ? (
                <Pressable style={s.infoRow} accessibilityRole="link" onPress={() => openUrl(`mailto:${location.email}`)}>
                  <MailIcon color={palette.textMuted} />
                  <Text numberOfLines={1} style={[s.infoText, s.underline, { color: palette.text, flex: 1 }]}>
                    {location.email}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {location.creator_visible && location.creator_username ? (
              <View style={s.addedBy}>
                <Text style={[s.addedByText, { color: palette.textMuted }]}>
                  {isCreator ? t('redesign.addedByYou') : t('redesign.addedBy', { name: location.creator_username })}
                </Text>
                {location.creator_mark && <Seal mark={location.creator_mark} size={16} />}
              </View>
            ) : null}
          </View>

          {/* Actions ----------------------------------------------------------- */}
          <View style={s.actions}>
            {!isCancelled && (
              <Pressable
                onPress={() => {
                  void recordPlaceEvent(supabase, location.id, 'directions');
                  openDirections({ lat: location.lat, lng: location.lng }, location.name);
                }}
                accessibilityRole="button"
                style={[s.directions, { backgroundColor: palette.teal }]}>
                <NavigateIcon color="#FFFFFF" size={20} strokeWidth={2} />
                <Text style={s.directionsText}>{t('components.directions')}</Text>
              </Pressable>
            )}
            {!isPrivateEvent && (
              <Pressable
                onPress={() => toggleFavorite(location.id)}
                accessibilityRole="button"
                accessibilityLabel={t('redesign.like')}
                accessibilityState={{ selected: isFavorite }}
                style={[s.square, isCancelled && s.squareWide, { borderColor: palette.border, backgroundColor: palette.surfaceRaised }]}>
                <HeartIcon color={isFavorite ? palette.like : palette.text} filled={isFavorite} size={24} />
              </Pressable>
            )}
            <Pressable
              onPress={() => toggleBucketList(location.id)}
              accessibilityRole="button"
              accessibilityLabel={t('redesign.bookmark')}
              accessibilityState={{ selected: isBucketListed }}
              style={[s.square, isCancelled && s.squareWide, { borderColor: palette.border, backgroundColor: palette.surfaceRaised }]}>
              <BookmarkIcon color={isBucketListed ? palette.accent : palette.text} filled={isBucketListed} fillColor={palette.accent} size={24} />
            </Pressable>
            <Pressable
              onPress={() => setMenuVisible(true)}
              accessibilityRole="button"
              accessibilityLabel={t('redesign.more')}
              style={[s.square, isCancelled && s.squareWide, { borderColor: palette.border, backgroundColor: palette.surfaceRaised }]}>
              <MoreIcon color={palette.text} />
            </Pressable>
          </View>

          {myClaim?.status === 'pending' && !location.is_verified && (
            <View accessibilityRole="alert" style={[s.notice, { backgroundColor: palette.noticeBg }]}>
              <ClaimIcon color={palette.accentText} size={21} />
              <Text style={[s.noticeText, { color: palette.accentText }]}>
                <Text style={{ fontFamily: Fonts.bold }}>{t('redesign.claimSent')}</Text>
                {'\n'}
                {t('redesign.claimSentBody')}
              </Text>
            </View>
          )}

          {location.description ? (
            <View style={[s.card, { borderColor: palette.border }]}>
              <Text
                style={[s.description, { color: palette.text }]}
                numberOfLines={descriptionExpanded ? undefined : DESCRIPTION_LINES}
                onTextLayout={(event) => {
                  if (!descriptionExpanded && event.nativeEvent.lines.length >= DESCRIPTION_LINES) {
                    setDescriptionTruncated(true);
                  }
                }}>
                {location.description}
              </Text>
              {descriptionTruncated && (
                <Pressable onPress={() => setDescriptionExpanded((open) => !open)} accessibilityRole="button" style={s.readMoreHit}>
                  <Text style={[s.readMore, { color: palette.tealBright }]}>
                    {descriptionExpanded ? t('redesign.readLess') : t('redesign.readMore')}
                  </Text>
                </Pressable>
              )}
            </View>
          ) : null}

          {!isTemporarilyClosed(location) && hasHours && hoursStatus && !daily && (
            <View style={[s.hoursCard, { borderColor: palette.border }]}>
              <Pressable
                onPress={() => setHoursExpanded((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: hoursExpanded }}
                style={s.hoursHead}>
                <ClockIcon color={palette.text} size={24} />
                <Text style={[s.hoursTitle, { color: palette.text }]}>{hoursStatus.primaryLabel}</Text>
                <Text style={[s.hoursSide, { color: palette.textMuted }]}>{hoursStatus.secondaryLabel}</Text>
                {hoursExpanded ? <ChevronUpIcon color={palette.textMuted} /> : <ChevronDownIcon color={palette.textMuted} />}
              </Pressable>
              {hoursExpanded && (
                <View style={s.hoursList}>
                  {HOURS_DAYS.map((day) => {
                    const entry = location.hours?.[day];
                    const today = day === todayKey;
                    const color = today ? palette.text : palette.textMuted;
                    const font = today ? Fonts.semibold : Fonts.regular;
                    return (
                      <View key={day} style={s.hoursRow}>
                        <Text style={[s.hoursDay, { color, fontFamily: font }]}>{t(`days.${day}`)}</Text>
                        <Text style={[s.hoursDay, { color, fontFamily: font }]}>
                          {entry ? `${entry.open} – ${entry.close}` : t('location.closed')}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          <View style={[s.divider, { backgroundColor: palette.hairline }]} />

          {/* Reviews, or the guest list of a private event ------------------- */}
          {isPrivateEvent && session ? (
            <GuestSection
              locationId={location.id}
              data={guests.data}
              userId={session.user.id}
              loadedAt={guests.loadedAt}
              failed={guests.failed}
              canInvite={!isCancelled && status?.phase !== 'ended'}
              eventName={location.name}
              onInvite={() => setShareVisible(true)}
              onChanged={guests.reload}
              onToast={setToast}
            />
          ) : !isPrivateEvent ? (
            <View style={s.reviews}>
              <View style={s.reviewsHead}>
                <Text accessibilityRole="header" style={[s.reviewsTitle, { color: palette.text }]}>
                  {t('location.reviews')}
                </Text>
                {/* People who manage a place do not review it (0182). */}
                {!orgPowers &&
                  !reviewsClosed &&
                  (restriction.restricted ? (
                    <Pressable
                      onPress={() => setLockTitle(t('redesign.youCantWriteReviews'))}
                      accessibilityRole="button"
                      style={[s.writeLocked, { backgroundColor: palette.surfaceMuted }]}>
                      <LockIcon color={palette.textMuted} />
                      <Text style={[s.writeText, { color: palette.textMuted }]}>
                        {myReview ? t('redesign.editYourReview') : t('redesign.writeReview')}
                      </Text>
                    </Pressable>
                  ) : (
                    <Pressable onPress={handleWriteReview} accessibilityRole="button" style={[s.write, { borderColor: palette.tealBright }]}>
                      <Text style={[s.writeText, { color: palette.tealBright }]}>
                        {myReview ? t('redesign.editYourReview') : t('redesign.writeReview')}
                      </Text>
                    </Pressable>
                  ))}
              </View>

              {reviews.length > 0 ? (
                <>
                  <View style={s.summary}>
                    <View style={s.summaryLeft}>
                      <Text style={[s.summaryNumber, { color: palette.text }]}>{location.avg_rating.toFixed(1)}</Text>
                      <StarRow rating={location.avg_rating} size={18} color={palette.accent} />
                      <Text style={[s.summaryCount, { color: palette.textMuted }]}>
                        {t('redesign.reviewCount', { count: reviews.length })}
                      </Text>
                    </View>
                    <View style={s.bars}>
                      {[5, 4, 3, 2, 1].map((star, index) => (
                        <View key={star} style={s.barRow}>
                          <View style={s.barLabel}>
                            <Text style={[s.barText, { color: palette.text }]}>{star}</Text>
                            <StarIcon color={palette.text} size={11} />
                          </View>
                          <View style={[s.barTrack, { backgroundColor: palette.track }]}>
                            <View style={[s.barFill, { width: `${(ratingCounts[index] / maxCount) * 100}%`, backgroundColor: palette.accent }]} />
                          </View>
                          <Text style={[s.barCount, { color: palette.textMuted }]}>{ratingCounts[index]}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                  {/* One review has no order to change (mockup: Event, with one). */}
                  {reviews.length > 1 && (
                  <Pressable
                    onPress={() => setReviewSort(nextReviewSort())}
                    accessibilityRole="button"
                    accessibilityLabel={t('redesign.sortedBy', { choice: reviewSortLabel })}
                    style={[s.sort, { backgroundColor: palette.surfaceMuted }]}>
                    <SortIcon color={palette.text} />
                    <Text style={[s.sortText, { color: palette.text }]}>{reviewSortLabel}</Text>
                  </Pressable>
                  )}
                  <View style={{ gap: 12 }}>
                    {sortedReviews.map((review) => (
                      <ReviewArticle
                        key={review.id}
                        review={review}
                        reply={replies.get(review.id)}
                        organisationName={location.organisation_name}
                        level={review.user_id ? (reviewerLevels.get(review.user_id) ?? null) : null}
                        onToggleLike={() => handleToggleLike(review)}
                        onMore={() =>
                          session && review.user_id === session.user.id ? setOwnReviewMenu(review) : setReviewMenu(review)
                        }
                        onOpenPhoto={(uri) => {
                          const galleryIndex = photos.findIndex((photo) => photo.url === uri);
                          openViewerAt(galleryIndex >= 0 ? galleryIndex : 0);
                        }}
                      />
                    ))}
                  </View>
                </>
              ) : (
                reviewsClosed ? (
                  <View style={s.emptyReviews}>
                    <View style={{ flexDirection: 'row', gap: 5 }}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <StarOutlineIcon key={n} color={palette.accent} size={27} />
                      ))}
                    </View>
                    <Text style={[s.emptyTitle, { color: palette.text }]}>
                      {isCancelled ? t('redesign.noReviews') : t('redesign.notStartedYet')}
                    </Text>
                    <Text style={[s.emptyBody, { color: palette.textMuted }]}>
                      {isCancelled
                        ? t('redesign.cancelledBeforeStart')
                        : location.starts_at
                          ? t('redesign.reviewFrom', { date: shortDate(Date.parse(location.starts_at)) })
                          : null}
                    </Text>
                  </View>
                ) : (
                  <Text style={[s.infoText, { color: palette.textMuted }]}>{t('redesign.beFirstToReview')}</Text>
                )
              )}
            </View>
          ) : null}

          {/* A private event's host, or the creator of one that has ended,
              still deletes it outright (0081); not a moderation removal. */}
          {(ownsPrivateActivity || ownsPastActivity || (isAdmin && isPrivateEvent && staffActsHere)) && (
            <Pressable onPress={handleDeleteLocation} accessibilityRole="button" style={s.deleteLink}>
              <Text style={[s.deleteText, { color: palette.dangerText }]}>
                {isActivity ? t('location.deleteActivityTitle') : t('location.deletePlaceTitle')}
              </Text>
            </Pressable>
          )}
        </ScrollView>
        <Toast message={toast} onHide={hideToast} />
      </SafeAreaView>

      {/* More ---------------------------------------------------------------- */}
      <Sheet
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        title={location.name}
        onDismissed={handoff.onDismissed}>
        {isPrivateEvent ? (
          <>
            {canInvitePrivate && (
              <SheetRow
                first
                icon={<ShareIcon color={palette.text} />}
                label={t('redesign.invitePeople')}
                onPress={() => handoff.handOff(() => setMenuVisible(false), () => setShareVisible(true))}
              />
            )}
            {canEditLocation && !isCancelled && (
              <SheetRow
                first={!canInvitePrivate}
                icon={<PencilIcon color={palette.text} />}
                label={t('redesign.editEvent')}
                onPress={() => {
                  setMenuVisible(false);
                  router.push({ pathname: '/edit-location', params: { id: location.id } });
                }}
              />
            )}
            {canCancelEvent && (
              <SheetRow
                danger
                icon={<BlockIcon color={palette.dangerText} />}
                label={t('redesign.cancelEvent')}
                onPress={() => handoff.handOff(() => setMenuVisible(false), () => setCancelVisible(true))}
              />
            )}
            {eventRole !== 'host' && (
              <SheetRow
                first={!canInvitePrivate && !(canEditLocation && !isCancelled)}
                icon={<FlagIcon color={palette.text} />}
                label={t('common.report')}
                onPress={() => handoff.handOff(() => setMenuVisible(false), handleOpenLocationReport)}
              />
            )}
            {(eventRole === 'guest' || eventRole === 'cohost') && (
              <SheetRow
                danger
                icon={<CloseIcon color={palette.dangerText} />}
                label={t('redesign.leaveEvent')}
                onPress={() => handoff.handOff(() => setMenuVisible(false), () => setLeaveVisible(true))}
              />
            )}
          </>
        ) : (
        <>
        <SheetRow first icon={<AddToListIcon color={palette.text} />} label={t('location.addToList')} onPress={() => handoff.handOff(() => setMenuVisible(false), handleOpenAddToList)} />
        {canShare &&
          (restriction.restricted ? (
            <SheetRow
              icon={<ShareIcon color={palette.textMuted} />}
              label={t('location.share')}
              locked
              trailing={<LockIcon color={palette.textMuted} size={18} />}
              onPress={lockedTap('redesign.youCantShare')}
            />
          ) : (
            <SheetRow icon={<ShareIcon color={palette.text} />} label={t('location.share')} onPress={() => handoff.handOff(() => setMenuVisible(false), handleOpenShare)} />
          ))}
        {canCopyLink && (
          <SheetRow
            icon={<LinkIcon color={palette.text} />}
            label={linkCopied ? t('location.linkCopied') : t('location.copyLink')}
            onPress={handleCopyLink}
          />
        )}
        {canClaim &&
          !isPrivateEvent &&
          (restriction.restricted ? (
            <SheetRow
              icon={<ClaimIcon color={palette.textMuted} />}
              label={isActivity ? t('redesign.claimThisEvent') : t('redesign.claimThisPlace')}
              locked
              trailing={<LockIcon color={palette.textMuted} size={18} />}
              onPress={lockedTap('redesign.youCantClaim')}
            />
          ) : (
            <SheetRow
              icon={<ClaimIcon color={palette.text} />}
              label={isActivity ? t('redesign.claimThisEvent') : t('redesign.claimThisPlace')}
              onPress={() => handoff.handOff(() => setMenuVisible(false), handleOpenClaim)}
            />
          ))}
        {isCreator && location.creator_visible && (
          <SheetRow
            icon={<RemoveNameIcon color={palette.text} />}
            label={t('redesign.removeMyName')}
            onPress={() => handoff.handOff(() => setMenuVisible(false), () => setRemoveNameVisible(true))}
          />
        )}
        {/* Red on a public page, as in the mockup (PlaceMenu); a private guest's stays white (PrivateGuest). */}
        <SheetRow
          danger
          icon={<FlagIcon color={palette.dangerText} />}
          label={t('common.report')}
          onPress={() => handoff.handOff(() => setMenuVisible(false), handleOpenLocationReport)}
        />
        {staffMayRemove && (
          <>
            <SheetSection label={isAdmin ? t('redesign.admin') : t('redesign.ambassador')} />
            <SheetRow
              first
              danger
              icon={<TrashIcon color={palette.dangerText} />}
              label={isActivity ? t('redesign.removeEvent') : t('redesign.removePlace')}
              onPress={() => handoff.handOff(() => setMenuVisible(false), () => setRemoveVisible(true))}
            />
          </>
        )}
        {/* Your own event comes after the staff section (mockup: EventMenu). */}
        {canCancelEvent && !isPrivateEvent && (
          <>
            <SheetSection label={t('redesign.yourEvent')} />
            <SheetRow
              first
              danger
              icon={<BlockIcon color={palette.dangerText} />}
              label={t('redesign.cancelEvent')}
              onPress={() => handoff.handOff(() => setMenuVisible(false), () => setCancelVisible(true))}
            />
          </>
        )}
        </>
        )}
      </Sheet>

      {/* Cancel an event (0193) ---------------------------------------------------- */}
      <CancelEventSheet
        visible={cancelVisible}
        onClose={() => setCancelVisible(false)}
        removedOn={shortDate(openedAt + WEEK)}
        guestCount={isPrivateEvent ? (guests.data?.count ?? 0) : null}
        onConfirm={async (reason) => {
          await cancelEvent(supabase, location.id, reason);
          setLocation((current) =>
            current ? { ...current, cancelled_at: new Date().toISOString(), cancel_reason: reason } : current
          );
          setToast(t('redesign.eventCancelledToast'));
        }}
      />

      {confirmDialog}
      <ConfirmDialog
        visible={leaveVisible}
        title={t('redesign.leaveEventQ')}
        body={t('redesign.leaveEventBody')}
        confirmLabel={t('redesign.leaveEvent')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setLeaveVisible(false)}
        onConfirm={async () => {
          setLeaveVisible(false);
          if (!session) return;
          try {
            await leavePrivateEvent(supabase, location.id, session.user.id);
            router.back();
          } catch {
            Alert.alert(t('common.somethingWentWrong'));
          }
        }}
      />

      {/* Remove, with a reason (0192) ------------------------------------------ */}
      <Sheet
        visible={removeVisible}
        onClose={() => setRemoveVisible(false)}
        title={t('redesign.removeName', { name: location.name })}
        form>
        <Text style={[s.sheetBody, { color: palette.textMuted }]}>
          {/* Four whole sentences: Swedish says "den" of a place and "det" of an
              event, so the restore clause cannot be spliced into one. */}
          {t(isActivity ? (isAdmin ? 'redesign.removeEventBodyAdmin' : 'redesign.removeEventBodyAmb') : isAdmin ? 'redesign.removePlaceBodyAdmin' : 'redesign.removePlaceBodyAmb')}
        </Text>
        <Text style={[s.sheetLabel, { color: palette.text }]}>{t('redesign.why')}</Text>
        <View style={{ gap: 9 }}>
          {(['does_not_exist', 'breaks_rules', 'other'] as const).map((reason) => (
            <RadioRow
              key={reason}
              label={t(`redesign.reason_${reason}`)}
              selected={removeReason === reason}
              onPress={() => setRemoveReason(reason)}
            />
          ))}
          <TextInput
            value={removeNote}
            onChangeText={setRemoveNote}
            placeholder={removeReason === 'other' ? t('redesign.writeWhy') : t('redesign.writeMoreOptional')}
            accessibilityLabel={removeReason === 'other' ? t('redesign.writeWhy') : t('redesign.writeMoreOptional')}
            placeholderTextColor={palette.textMuted}
            multiline
            style={[s.note, { borderColor: palette.border, backgroundColor: palette.surfaceRaised, color: palette.text }]}
          />
        </View>
        <Text style={[s.sheetHint, { color: palette.textMuted }]}>{t('redesign.savedInLog')}</Text>
        <SheetButton
          label={isActivity ? t('redesign.removeEvent') : t('redesign.removePlace')}
          tone="danger"
          enabled={Boolean(removeReason) && (removeReason !== 'other' || removeNote.trim().length > 0)}
          onPress={handleRemoveWithReason}
        />
      </Sheet>

      {/* A review: someone else's, or your own ------------------------------- */}
      <Sheet
        visible={reviewMenu !== null}
        onClose={() => setReviewMenu(null)}
        title={t('redesign.reviewBy', { name: reviewMenu?.author_name ?? '' })}
        onDismissed={handoff.onDismissed}>
        <SheetRow
          first
          icon={<FlagIcon color={palette.text} />}
          label={t('redesign.reportReview')}
          onPress={() => {
            const review = reviewMenu;
            if (review) handoff.handOff(() => setReviewMenu(null), () => handleOpenReviewReport(review.id));
          }}
        />
        {reviewMenu?.user_id ? (
          <SheetRow
            danger
            icon={<BlockIcon color={palette.dangerText} />}
            label={t('redesign.blockName', { name: reviewMenu.author_name ?? '' })}
            onPress={() => {
              const review = reviewMenu;
              if (review) handoff.handOff(() => setReviewMenu(null), () => void handleBlockReviewAuthor(review));
            }}
          />
        ) : null}
        {isModerator && staffActsHere && (
          <>
            <SheetSection label={t('redesign.adminsAndAmbassadors')} />
            <SheetRow
              first
              danger
              icon={<HideIcon color={palette.dangerText} />}
              label={t('redesign.hideReview')}
              onPress={() => {
                const review = reviewMenu;
                if (review) handoff.handOff(() => setReviewMenu(null), () => void handleRemoveReview(review.id));
              }}
            />
          </>
        )}
      </Sheet>
      <Sheet
        visible={ownReviewMenu !== null}
        onClose={() => setOwnReviewMenu(null)}
        title={t('redesign.yourReview')}
        onDismissed={handoff.onDismissed}>
        <SheetRow
          first
          icon={<PencilIcon color={palette.text} />}
          label={t('redesign.editYourReview')}
          onPress={() => handoff.handOff(() => setOwnReviewMenu(null), handleWriteReview)}
        />
        <SheetRow
          danger
          icon={<TrashIcon color={palette.dangerText} />}
          label={t('redesign.deleteYourReview')}
          onPress={() => {
            const review = ownReviewMenu;
            if (review) handoff.handOff(() => setOwnReviewMenu(null), () => void handleDeleteOwnReview(review.id));
          }}
        />
      </Sheet>

      <ConfirmDialog
        visible={removeNameVisible}
        title={t('redesign.removeYourName')}
        body={t('redesign.removeYourNameBody')}
        confirmLabel={t('redesign.removeMyName')}
        cancelLabel={t('common.cancel')}
        onCancel={() => setRemoveNameVisible(false)}
        onConfirm={async () => {
          setRemoveNameVisible(false);
          await setLocationCreatorVisible(supabase, location.id, false);
          setLocation((current) => (current ? { ...current, creator_visible: false, creator_username: null } : current));
        }}
      />

      <ConfirmDialog
        visible={lockTitle !== null}
        icon={<LockIcon color={palette.accent} size={30} />}
        title={lockTitle ?? ''}
        body={
          restriction.until
            ? t('redesign.restrictedUntil', {
                date: new Date(restriction.until).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                }),
              })
            : t('redesign.restricted')
        }
        confirmLabel={t('redesign.ok')}
        tone="primary"
        onConfirm={() => setLockTitle(null)}
        onCancel={() => setLockTitle(null)}
      />

      <ReportSheet
        visible={locationReportVisible}
        title={isActivity ? t('redesign.reportEvent') : t('redesign.reportPlace')}
        onClose={() => setLocationReportVisible(false)}
        onSubmit={async (reason, details) => {
          if (!session) return;
          await reportLocation(supabase, {
            locationId: location.id,
            reporterId: session.user.id,
            reason,
            details,
          });
        }}>
        {/* Moderators can only open a private event once it is reported (0178). */}
        {isPrivateEvent ? <Text style={[s.sheetBody, { color: palette.textMuted }]}>{t('redesign.reportPrivateNote')}</Text> : null}
      </ReportSheet>

      <ReportSheet
        visible={reportingReviewId !== null}
        title={t('redesign.reportThisReview')}
        onClose={() => setReportingReviewId(null)}
        /* The photos the review carries, shown inside the sheet. Reporting a
           review because of its picture meant describing the picture from
           memory once the sheet covered it. */
        onSubmit={async (reason, details) => {
          if (!session || !reportingReviewId) return;
          await reportReview(supabase, {
            reviewId: reportingReviewId,
            reporterId: session.user.id,
            reason,
            details,
          });
        }}
      >
        {(reviews.find((r) => r.id === reportingReviewId)?.photos.length ?? 0) > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.reportPhotoStrip}>
            {reviews
              .find((r) => r.id === reportingReviewId)
              ?.photos.map((uri, index) => (
                <Image key={index} source={{ uri }} style={styles.reportPhotoThumb} contentFit="cover" />
              ))}
          </ScrollView>
        )}
      </ReportSheet>

      {/* Reporting one photo, from the viewer it is open in.
          A photo belongs either to the place or to a review, so the report goes
          into whichever queue already owns it — carrying the photo's id so the
          moderator sees the picture instead of being told to go and find it. */}
      <ReportSheet
        visible={reportingPhoto !== null}
        title={t('redesign.reportThisPhoto')}
        onClose={() => setReportingPhoto(null)}
        onSubmit={async (reason, details) => {
          if (!session || !reportingPhoto) return;
          if (reportingPhoto.reviewId && reportingPhoto.reviewPhotoId) {
            await reportReview(supabase, {
              reviewId: reportingPhoto.reviewId,
              reporterId: session.user.id,
              reason,
              details,
              reviewPhotoId: reportingPhoto.reviewPhotoId,
            });
            return;
          }
          await reportLocation(supabase, {
            locationId: location.id,
            reporterId: session.user.id,
            reason,
            details,
            locationPhotoId: reportingPhoto.photoId,
          });
        }}
      >
        {/* The photo itself, for the same reason a reported review carries its
            pictures: the viewer has just closed, and nobody should have to
            describe a picture they can no longer see. */}
        {reportingPhoto && (
          <Image source={{ uri: reportingPhoto.url }} style={styles.reportPhotoThumb} contentFit="cover" />
        )}
      </ReportSheet>

      <ShareModal
        visible={shareVisible && !isPrivateEvent}
        onClose={() => setShareVisible(false)}
        onShare={async (recipientId, note) => {
          if (!session) return;
          await shareLocation(supabase, {
            locationId: location.id,
            senderId: session.user.id,
            recipientId,
            note,
          });
        }}
      />

      {session && isPrivateEvent && (
        <InviteSheet
          visible={shareVisible}
          onClose={() => setShareVisible(false)}
          userId={session.user.id}
          invitedIds={new Set([...(guests.data?.guests ?? []).map((g) => g.userId), location.created_by ?? ''])}
          onInvite={async (people, note) => {
            // An invitation is a share. One at a time, so a refusal (blocked,
            // already invited — 0173) stops at the person it concerns; the
            // ones before it stand, and the list reloads either way.
            try {
              for (const person of people) {
                await shareLocation(supabase, { locationId: location.id, senderId: session.user.id, recipientId: person.id, note });
              }
            } finally {
              setGuestsKey((key) => key + 1);
            }
            setToast(
              people.length > 1
                ? t('redesign.guestsInvited', { count: people.length })
                : t('redesign.guestInvited', { name: people[0].name })
            );
          }}
        />
      )}

      {session && (
        <AddToListModal
          visible={addToListVisible}
          userId={session.user.id}
          locationId={location.id}
          onClose={() => setAddToListVisible(false)}
        />
      )}

      <ClaimSheet
        visible={claimVisible}
        isEvent={isActivity}
        onClose={() => setClaimVisible(false)}
        onSubmit={async (verificationNotes) => {
          if (!session) return;
          await submitBusinessClaim(supabase, location.id, session.user.id, verificationNotes);
          setMyClaim({
            id: '',
            locationId: location.id,
            locationName: location.name,
            claimantId: session.user.id,
            claimantName: '',
            status: 'pending',
            verificationNotes,
            createdAt: new Date().toISOString(),
          });
        }}
      />

      <Modal
        visible={galleryVisible}
        animationType="slide"
        onRequestClose={() => setGalleryVisible(false)}
        onDismiss={handleGalleryDismiss}>
        <ThemedView style={styles.container}>
          <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
            <View style={styles.galleryHeader}>
              <ThemedText type="subtitle">Photos ({photos.length})</ThemedText>
              <Pressable onPress={() => setGalleryVisible(false)} hitSlop={8}>
                <Ionicons name="close" size={26} color={theme.text} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.galleryGrid}>
              {photos.map((photo, index) => (
                <Pressable
                  key={index}
                  style={styles.galleryThumbWrapper}
                  onPress={() => openViewerFromGallery(index)}>
                  <Image source={{ uri: photo.url }} style={styles.galleryThumb} contentFit="cover" />
                </Pressable>
              ))}
            </ScrollView>
          </SafeAreaView>
        </ThemedView>
      </Modal>

      <Modal
        visible={viewerIndex !== null}
        animationType="fade"
        // Android back closes the photo menu first, then the viewer.
        onRequestClose={() => (photoMenuOpen ? setPhotoMenuOpen(false) : setViewerIndex(null))}
        onDismiss={handleViewerDismiss}
        supportedOrientations={['portrait', 'landscape']}>
        {/* A Modal is its own native window, so gestures inside it need a
            root of their own; the app root does not reach in here. */}
        <GestureHandlerRootView
          style={styles.viewerRoot}
          onLayout={(e) => {
            setViewerWidth(e.nativeEvent.layout.width);
            setViewerHeight(e.nativeEvent.layout.height);
          }}>
          <ScrollView
            ref={viewerScrollRef}
            horizontal
            pagingEnabled
            scrollEnabled={!viewerZoomed}
            showsHorizontalScrollIndicator={false}
            onScroll={(e) => {
              if (viewerWidth > 0) {
                setViewerIndex(Math.round(e.nativeEvent.contentOffset.x / viewerWidth));
              }
            }}
            scrollEventThrottle={32}>
            {photos.map((photo, index) => (
              <View key={index} style={[styles.viewerPage, { width: viewerWidth }]}>
                <ZoomableImage
                  uri={photo.url}
                  pageWidth={viewerWidth}
                  pageHeight={viewerHeight}
                  aspectRatio={
                    photoSizes[photo.url] ? photoSizes[photo.url].width / photoSizes[photo.url].height : undefined
                  }
                  onZoomChange={setViewerZoomed}
                  // The picture's own shape, so the controls can sit on its
                  // corners rather than the screen's. Keyed by url because the
                  // gallery reorders when a photo is removed or promoted.
                  onLoad={(e) =>
                    setPhotoSizes((current) =>
                      current[photo.url]
                        ? current
                        : { ...current, [photo.url]: { width: e.source.width, height: e.source.height } }
                    )
                  }
                />
              </View>
            ))}
          </ScrollView>

          {/* Close on the left and More on the right, over the top of the
              picture (mockup: the photo viewer on Place). Clamped to the safe
              area so neither ends up under the notch. */}
          <View style={[s.viewerTop, { top: Math.max(photoInset.y, insets.top) + 8 }]} pointerEvents="box-none">
            <Pressable
              onPress={() => setViewerIndex(null)}
              accessibilityRole="button"
              accessibilityLabel={t('redesign.close')}
              style={[s.viewerButton, { backgroundColor: palette.scrim }]}>
              <CloseIcon color="#FFFFFF" size={21} />
            </Pressable>
            {viewerPhoto && (canPromoteCurrentPhoto || canReportCurrentPhoto || canDeleteCurrentPhoto || canDeleteOwnPhoto) && (
              <Pressable
                onPress={() => setPhotoMenuOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={t('redesign.more')}
                style={[s.viewerButton, { backgroundColor: palette.scrim }]}>
                <MoreIcon color="#FFFFFF" />
              </Pressable>
            )}
          </View>

          <SafeAreaView style={s.viewerBottom} edges={['bottom']} pointerEvents="none">
            <Text style={s.viewerCredit} numberOfLines={1}>
              {viewerPhoto?.uploaderName ? t('redesign.addedBy', { name: viewerPhoto.uploaderName }) : ''}
            </Text>
            <Text style={s.viewerCredit}>
              {(viewerIndex ?? 0) + 1}/{photos.length}
            </Text>
          </SafeAreaView>

          {/* Inside the viewer's own window: a second Modal would open behind it on iOS. */}
          <Sheet
            inline
            visible={photoMenuOpen}
            onClose={() => setPhotoMenuOpen(false)}
            title={
              viewerPhoto?.uploaderName ? t('redesign.photoBy', { name: viewerPhoto.uploaderName }) : t('redesign.photo')
            }>
            {canPromoteCurrentPhoto && !viewerPhoto?.removedAt && (
              <SheetRow
                first
                icon={<PhotoIcon color={palette.text} />}
                label={t('redesign.makeCoverPhoto')}
                onPress={() => {
                  setPhotoMenuOpen(false);
                  void handleMakeCover();
                }}
              />
            )}
            {canReportCurrentPhoto && (
              <SheetRow
                first={!canPromoteCurrentPhoto}
                icon={<FlagIcon color={palette.text} />}
                label={t('redesign.reportPhoto')}
                onPress={() => {
                  setPhotoMenuOpen(false);
                  if (viewerPhoto) reportPhotoFromViewer(viewerPhoto);
                }}
              />
            )}
            {canReportCurrentPhoto && viewerPhoto?.uploaderId && (
              <SheetRow
                danger
                icon={<BlockIcon color={palette.dangerText} />}
                label={t('redesign.blockName', { name: viewerPhoto.uploaderName ?? '' })}
                onPress={() => {
                  setPhotoMenuOpen(false);
                  void handleBlockPhotoUploader(viewerPhoto);
                }}
              />
            )}
            {canDeleteOwnPhoto && (
              <SheetRow
                first={!canPromoteCurrentPhoto}
                danger
                icon={<TrashIcon color={palette.dangerText} />}
                label={t('redesign.deletePhoto')}
                onPress={() => {
                  setPhotoMenuOpen(false);
                  void handleDeletePhoto(true);
                }}
              />
            )}
            {canDeleteCurrentPhoto && (
              <>
                {/* Organisation staff reach this too, on their own places; they
                    are neither admins nor ambassadors. */}
                <SheetSection label={isModerator ? t('redesign.adminsAndAmbassadors') : t('redesign.yourOrganisationSection')} />
                {viewerPhoto?.removedAt ? (
                  // Only a moderator ever sees a trashed photo at all.
                  <SheetRow
                    first
                    icon={<PhotoIcon color={palette.text} />}
                    label={t('admin.restore')}
                    onPress={() => {
                      setPhotoMenuOpen(false);
                      void handleRestorePhoto();
                    }}
                  />
                ) : (
                  <SheetRow
                    first
                    danger
                    icon={<TrashIcon color={palette.dangerText} />}
                    label={t('redesign.deletePhoto')}
                    onPress={() => {
                      setPhotoMenuOpen(false);
                      void handleDeletePhoto();
                    }}
                  />
                )}
              </>
            )}
          </Sheet>
        </GestureHandlerRootView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  loadingIndicator: {
    marginTop: Spacing.six,
  },
  centerText: {
    textAlign: 'center',
    marginTop: Spacing.six,
  },
  standaloneBackButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    margin: Spacing.three,
  },
  scrollContent: {
    paddingBottom: Spacing.six,
  },
  heroWrapper: {
    position: 'relative',
    marginHorizontal: Spacing.three,
    marginTop: Spacing.three,
    borderRadius: 14,
    overflow: 'hidden',
  },
  hero: {
    width: '100%',
    height: 210,
  },
  backButton: {
    position: 'absolute',
    top: Spacing.two,
    left: Spacing.two,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoDotsRow: {
    position: 'absolute',
    bottom: Spacing.two,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.half,
  },
  photoDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  photoDotActive: {
    backgroundColor: '#ffffff',
  },
  photoCountButton: {
    position: 'absolute',
    bottom: Spacing.two,
    right: Spacing.two,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half,
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
    borderRadius: Spacing.five,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  photoCountText: {
    color: '#ffffff',
  },
  closedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    borderWidth: 1,
    borderColor: 'rgba(232,169,59,0.5)',
    backgroundColor: 'rgba(232,169,59,0.12)',
    borderRadius: 10,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    marginBottom: Spacing.two,
  },
  closedText: {
    color: '#E8A93B',
  },
  illustrationTag: {
    position: 'absolute',
    bottom: Spacing.two,
    right: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: 4,
    borderRadius: Spacing.five,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  galleryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
  },
  galleryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.one,
    padding: Spacing.three,
  },
  galleryThumbWrapper: {
    width: '32%',
    aspectRatio: 1,
  },
  galleryThumb: {
    flex: 1,
    borderRadius: Spacing.one,
  },
  viewerRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  viewerPage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /*
   * Count and close grouped together on the right, not one in each corner.
   *
   * Anchored to the top of the screen rather than to the top of the photo,
   * which is what the reference drew. The photo is contain-fitted, so its top
   * edge moves with every image's aspect ratio — controls pinned to it would
   * jump up and down as you swipe through a gallery, and would need the image
   * measured on load to place at all. A fixed position that sometimes sits on
   * black and sometimes on the picture is steadier, which is why both carry
   * their own scrim below.
   */
  viewerCloseFloating: {
    position: 'absolute',
  },
  // Same scrim and radius as the close button, so the two read as a pair even
  // at opposite corners of the picture, and both stay legible over a bright
  // photo as well as over the black surround.
  viewerCount: {
    position: 'absolute',
    color: '#ffffff',
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 2,
    borderRadius: Spacing.five,
    overflow: 'hidden',
  },
  viewerCredit: {
    color: 'rgba(255,255,255,0.75)',
    textAlign: 'right',
  },
  reportPhotoStrip: {
    flexGrow: 0,
    marginBottom: Spacing.one,
  },
  reportPhotoThumb: {
    width: 96,
    height: 96,
    borderRadius: Spacing.two,
    marginRight: Spacing.two,
    backgroundColor: 'rgba(128,128,128,0.25)',
  },
  reportPhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.five,
    // Not a filled red button. Reporting is a normal thing to be able to do,
    // not a destructive action, and a solid red pill over somebody's photo
    // reads as an accusation before anyone has looked at it.
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
  },
  reportPhotoText: {
    color: '#ffffff',
  },
  /*
   * Stretch, not centre. Each row inside now decides its own alignment — the
   * credit and Make cover sit right, the bottom row pushes Delete left and the
   * report pair right — and a centred parent would have overridden all of it.
   */
  viewerFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'stretch',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four,
  },
  viewerCoverRow: {
    alignItems: 'flex-end',
  },
  viewerModRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  viewerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: Spacing.two,
  },
  viewerActionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  makeCoverButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    backgroundColor: '#F5C242',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 1,
    borderRadius: Spacing.five,
  },
  deletePhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one + 1,
    borderRadius: Spacing.five,
    backgroundColor: '#E05252',
  },
  deletePhotoText: {
    color: '#ffffff',
  },
  makeCoverText: {
    color: '#000000',
  },
  viewerCloseButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: Spacing.four,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  titleRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexShrink: 1,
  },
  categoryPill: {
    alignSelf: 'flex-start',
    backgroundColor: TEAL_TINT,
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: Spacing.five,
  },
  categoryPillText: {
    color: TEAL,
  },
  otherCategoryDetail: {
    flexShrink: 1,
  },
  editLink: {
    color: TEAL,
  },
  privateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half,
    backgroundColor: '#E8A93B',
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
    borderRadius: Spacing.five,
  },
  privateBadgeText: {
    color: '#1A1400',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    marginTop: Spacing.two,
  },
  name: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
  },
  statusLine: {
    marginTop: Spacing.one,
  },
  addedByRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  removeCreditText: {
    color: '#E05252',
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    marginTop: Spacing.two,
  },
  addressText: {
    flex: 1,
    fontSize: 14,
  },
  linkText: {
    color: '#4C8FE8',
    textDecorationLine: 'underline',
  },
  /*
   * The website reads in the page's own text colour instead of link blue: on
   * the dark theme #4C8FE8 against #0A0A0D is a dim smudge, and the address is
   * long enough that it was the hardest line on the screen to read.
   *
   * The underline stays, and is now doing all the work of saying "tappable" —
   * so it is not decoration and must not be dropped.
   */
  linkUnderline: {
    textDecorationLine: 'underline',
  },
  pastNotice: {
    marginTop: Spacing.three,
    lineHeight: 18,
  },
  dateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.three,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    // The accent is the same amber in both themes, so one tint works for both.
    backgroundColor: 'rgba(232,169,59,0.12)',
  },
  dateBannerText: {
    flex: 1,
    gap: 2,
  },
  dateRangeText: {
    fontSize: 16,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.three,
  },
  directionsButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    backgroundColor: '#14747A',
    paddingVertical: Spacing.two,
    borderRadius: Spacing.five,
  },
  directionsButtonText: {
    color: DIRECTIONS_TEXT,
  },
  squareActionButton: {
    width: 46,
    height: 46,
    borderRadius: Spacing.two,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Spacing.three,
    padding: Spacing.three,
    marginTop: Spacing.four,
  },
  readMoreText: {
    color: TEAL,
    marginTop: Spacing.two,
  },
  descriptionText: {
    lineHeight: 22,
  },
  hoursNaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  hoursRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  hoursRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  hoursRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  hoursExpandedList: {
    marginTop: Spacing.three,
    gap: Spacing.one,
  },
  hoursDisplayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  adminDeleteButton: {
    height: 44,
    borderRadius: Spacing.five,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(224,82,82,0.15)',
    marginTop: Spacing.five,
  },
  adminDeleteButtonText: {
    color: '#E05252',
  },
  divider: {
    height: 1,
    marginTop: Spacing.five,
    marginBottom: Spacing.four,
  },
  reviewsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.three,
  },
  sectionTitle: {
    fontSize: 20,
    lineHeight: 26,
  },
  writeReviewButton: {
    borderWidth: 1,
    borderColor: TEAL,
    borderRadius: Spacing.five,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
  },
  writeReviewButtonText: {
    color: TEAL,
  },
  ratingSummaryRow: {
    flexDirection: 'row',
    gap: Spacing.four,
    marginBottom: Spacing.two,
  },
  ratingSummaryLeft: {
    // No fixed width: the widest thing here used to be "N reviews" stacked
    // under the number, now it's the number and the stars sitting in one
    // row, and that row is wider than 84 ever was. Sizing to content keeps
    // it centered under itself either way rather than clipping the stars.
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.half,
  },
  ratingSummaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  ratingSummaryNumber: {
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '700',
    // No colour here on purpose. This sits on the page background, not on a
    // button or a photo, so a hardcoded white made the rating invisible in
    // light mode — white on white, with the stars beside it still showing.
    // ThemedText already falls back to theme.text, which is right in both.
  },
  breakdown: {
    flex: 1,
    gap: Spacing.one,
    justifyContent: 'center',
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  /*
   * minWidth, not width, and never allowed to wrap.
   *
   * This held "5★" in a fixed 20pt box. That fits at the smallest system font
   * and nothing above it: at Android's default the text is wider than the box,
   * so it wrapped — the digit on one line, the star underneath — and every row
   * of the histogram became two lines tall. Reported as the ratings looking
   * "off" on an S10 and an iPhone 13 while a Fold looked fine, which turned out
   * to be the Fold having been set to the smallest font.
   *
   * A fixed width for text that scales with the reader's settings is the trap.
   * minWidth keeps the five rows aligned with each other, and numberOfLines on
   * the element makes wrapping impossible whatever the font is set to.
   */
  breakdownLabel: {
    minWidth: 20,
  },
  breakdownTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  breakdownFill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: STAR_COLOR,
  },
  breakdownCount: {
    // Same reason as breakdownLabel. A place with 100+ reviews would have
    // wrapped this one even at the default font.
    minWidth: 20,
    textAlign: 'right',
  },
  sortButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half,
    alignSelf: 'flex-end',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.five,
    marginBottom: Spacing.three,
  },
  emptyReviews: {
    marginTop: Spacing.one,
  },
  reviewList: {
    gap: Spacing.three,
  },
  reviewCard: {
    gap: Spacing.one,
    padding: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: StyleSheet.hairlineWidth,
    position: 'relative',
  },
  reviewActions: {
    position: 'absolute',
    top: Spacing.two,
    right: Spacing.two,
    padding: Spacing.one,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    zIndex: 1,
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    marginBottom: Spacing.half,
    paddingRight: Spacing.four,
  },
  reviewAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  reviewAvatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewAvatarInitial: {
    color: '#ffffff',
  },
  reviewAuthorColumn: {
    flex: 1,
  },
  reviewAuthorLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  reviewTitle: {
    marginTop: Spacing.half,
  },
  reviewBody: {
    fontWeight: '400',
  },
  orgReply: {
    marginTop: Spacing.two,
    paddingLeft: Spacing.two,
    paddingVertical: Spacing.one,
    borderLeftWidth: 3,
    gap: 2,
  },
  orgReplyWho: {
    color: '#E8A93B',
  },
  reviewPhotoRow: {
    marginTop: Spacing.two,
  },
  reviewPhotoThumb: {
    width: 72,
    height: 72,
    borderRadius: Spacing.one,
    marginRight: Spacing.two,
  },
  likeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.half,
    marginTop: Spacing.one,
    alignSelf: 'flex-start',
  },
  /*
   * These two menus predate SheetRoot and never went through it, so they also
   * never got its bottom inset — on an S10 the last row of the overflow menu
   * ("Report") sat under the navigation bar. Padded here rather than moved
   * onto SheetRoot, which carries keyboard handling neither of them needs:
   * they are lists of buttons with nothing to type into.
   */
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  modalContent: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    borderTopLeftRadius: Spacing.four,
    borderTopRightRadius: Spacing.four,
    padding: Spacing.four,
    gap: Spacing.one,
  },
  modalTitle: {
    fontSize: 20,
    lineHeight: 26,
    marginBottom: Spacing.two,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.three,
  },
  menuReportText: {
    color: '#E05252',
  },
  sortOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.three,
  },
});

/* The redesign's place page (mockup: Place). Colours come from usePalette(). */
const s = StyleSheet.create({
  screen: { flex: 1 },
  safe: { flex: 1 },
  content: { paddingTop: 14, paddingHorizontal: 16, paddingBottom: 30, gap: 16 },
  hero: { height: 226, borderRadius: 20, overflow: 'hidden' },
  heroBack: {
    position: 'absolute',
    left: 10,
    top: 10,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dots: { position: 'absolute', left: 0, right: 0, bottom: 14, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  count: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    height: 32,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  countText: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.semibold },
  titleBlock: { paddingTop: 4, gap: 9 },
  chipRow: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chipLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  categoryChip: { paddingHorizontal: 12, borderRadius: 14 },
  privateChip: { paddingLeft: 9, flexDirection: 'row', alignItems: 'center', gap: 6 },
  categoryChipText: { fontSize: 14, lineHeight: 28, fontFamily: Fonts.semibold },
  editWrap: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  editUntil: { fontSize: 13, fontFamily: Fonts.regular },
  editLink: { paddingVertical: 10, fontSize: 15, fontFamily: Fonts.semibold },
  name: { fontSize: 26, lineHeight: 32, fontFamily: Fonts.bold, letterSpacing: -0.52 },
  verifiedLine: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  verifiedText: { flexShrink: 1, fontSize: 15, lineHeight: 21, fontFamily: Fonts.semibold },
  ratingLine: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  closedBox: {
    marginTop: 4,
    paddingVertical: 13,
    paddingHorizontal: 15,
    borderWidth: 1.5,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  closedTitle: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  closedWhen: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold },
  infoRows: { paddingTop: 5, gap: 9 },
  infoRow: { minHeight: 24, flexDirection: 'row', alignItems: 'center', gap: 11 },
  infoText: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  underline: { textDecorationLine: 'underline' },
  addedBy: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  addedByText: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
  actions: { flexDirection: 'row', gap: 8 },
  directions: {
    flex: 1,
    minWidth: 0,
    height: 52,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  directionsText: { color: '#FFFFFF', fontSize: 16, fontFamily: Fonts.semibold },
  square: { width: 52, height: 52, borderWidth: 1, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  notice: { paddingVertical: 13, paddingHorizontal: 15, borderRadius: 16, flexDirection: 'row', gap: 11 },
  noticeText: { flex: 1, fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  card: { borderWidth: 1, borderRadius: 17, paddingVertical: 14, paddingHorizontal: 16, gap: 8 },
  description: { fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  readMoreHit: { alignSelf: 'flex-start', height: 38, marginTop: -6, marginBottom: -8, justifyContent: 'center' },
  readMore: { fontSize: 15, fontFamily: Fonts.semibold },
  hoursCard: { borderWidth: 1, borderRadius: 17 },
  hoursHead: { minHeight: 56, paddingLeft: 16, paddingRight: 15, flexDirection: 'row', alignItems: 'center', gap: 11 },
  hoursTitle: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  hoursSide: { fontSize: 15, fontFamily: Fonts.regular },
  hoursList: { paddingHorizontal: 16, paddingBottom: 13 },
  hoursRow: { flexDirection: 'row', justifyContent: 'space-between' },
  hoursDay: { fontSize: 15, lineHeight: 30 },
  divider: { height: 1, marginVertical: 6 },
  reviews: { gap: 16 },
  reviewsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  reviewsTitle: { fontSize: 21, lineHeight: 28, fontFamily: Fonts.bold, letterSpacing: -0.3 },
  write: { height: 42, paddingHorizontal: 17, borderWidth: 1.5, borderRadius: 21, justifyContent: 'center' },
  writeLocked: { height: 42, paddingLeft: 13, paddingRight: 16, borderRadius: 21, flexDirection: 'row', alignItems: 'center', gap: 7 },
  writeText: { fontSize: 15, fontFamily: Fonts.semibold },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  summaryLeft: { alignItems: 'center', gap: 5 },
  summaryNumber: { fontSize: 40, lineHeight: 44, fontFamily: Fonts.bold, letterSpacing: -1.2 },
  summaryCount: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
  bars: { flex: 1, gap: 3 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  barLabel: { width: 22, flexDirection: 'row', alignItems: 'center', gap: 3 },
  barText: { fontSize: 14, lineHeight: 21, fontFamily: Fonts.regular },
  barTrack: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4 },
  barCount: { width: 14, textAlign: 'right', fontSize: 14, fontFamily: Fonts.regular },
  sort: { alignSelf: 'flex-end', height: 40, paddingHorizontal: 15, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 7 },
  sortText: { fontSize: 14, fontFamily: Fonts.semibold },
  deleteLink: { alignSelf: 'center', paddingVertical: 12 },
  deleteText: { fontSize: 15, fontFamily: Fonts.semibold },
  eventBox: {
    marginTop: 4,
    paddingVertical: 13,
    paddingHorizontal: 15,
    borderWidth: 1.5,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  eventLines: { flex: 1, gap: 2 },
  eventRange: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  struck: { textDecorationLine: 'line-through' },
  eventStatus: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold },
  eventLine: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  eventReason: { marginTop: 5, fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  eventSmall: { marginTop: 4, fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  squareWide: { flex: 1 },
  emptyReviews: { alignItems: 'center', paddingTop: 10, paddingHorizontal: 14, paddingBottom: 4 },
  emptyTitle: { marginTop: 15, fontSize: 18, lineHeight: 25, fontFamily: Fonts.bold, textAlign: 'center' },
  emptyBody: { marginTop: 5, fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular, textAlign: 'center' },
  viewerTop: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between' },
  viewerButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  viewerBottom: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  viewerCredit: { flexShrink: 1, color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.semibold },
  sheetBody: { marginBottom: 14, fontSize: 15, lineHeight: 22, fontFamily: Fonts.regular },
  sheetLabel: { marginBottom: 9, fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold },
  sheetHint: { marginTop: 10, marginBottom: 16, fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  note: {
    height: 76,
    marginTop: 5,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 13,
    fontSize: 16,
    lineHeight: 23,
    fontFamily: Fonts.regular,
    textAlignVertical: 'top',
  },
});
