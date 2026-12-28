import {
  fetchHandledBusinessClaims,
  fetchHandledLocationReports,
  fetchHandledReviewReports,
  fetchOpenBusinessClaims,
  fetchProfile,
  fetchOpenLocationReports,
  fetchOpenListReports,
  fetchHandledListReports,
  resolveListReport,
  type ListReport,
  fetchOpenReviewReports,
  issueWarning,
  resolveBusinessClaim,
  releasePhotoHold,
  setPhotoRemoved,
  resolveLocationReport,
  resolveReviewReport,
  updateLocationStatus,
  updateReviewStatus,
  verifyLocationOwner,
  placeholderImageUrl,
  removeList,
  removeLocationWithReason,
  restoreLocation,
  type RemovalReason,
  type BusinessClaim,
  type LocationReport,
  type ResolutionAction,
  type ReviewReport,
} from '@locastar/shared';
import { Image } from 'expo-image';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import type { TFunction } from 'i18next';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { fitTitle } from '@/components/redesign/fit-title';
import { Field, Input } from '@/components/redesign/form';
import { ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, LockIcon } from '@/components/redesign/icons';
import { RadioRow, Sheet, SheetButton, SheetRow, useSheetHandoff } from '@/components/redesign/sheet';
import { Toast } from '@/components/redesign/toast';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { useAuth } from '@/lib/auth-context';
import { takeCorrectedToast } from '@/lib/corrected-toast';
import { supabase } from '@/lib/supabase';

/*
 * Reports (mockup: AdminReports and its sheets): places, reviews, lists and,
 * for admins, claims; each report opens a sheet of what can be done, and each
 * action asks why before it runs. New in the redesign: Mark as fixed (0192),
 * removing a place with a reason (remove_location, which gives every reporter
 * points when it no longer exists), and removing a reported list.
 */

type Tab = 'locations' | 'reviews' | 'lists' | 'claims';

const RESOLUTION_LABEL_KEYS: Record<ResolutionAction, string> = {
  dismissed: 'admin.resolvedDismissed',
  warned: 'admin.resolvedWarned',
  hidden: 'admin.resolvedHidden',
  removed: 'admin.resolvedRemoved',
  fixed: 'redesign.resolvedFixed',
};

/**
 * What the moderator chose. Reports handled before the decision was recorded
 * have no action stored, so fall back to inferring it from the content's
 * current status — which is what the screen used to do for everything.
 */
function resolutionLabel(action: ResolutionAction | null, inferred: string, t: TFunction): string {
  return action ? t(RESOLUTION_LABEL_KEYS[action]) : inferred;
}

function inferredLocationLabel(report: LocationReport, t: TFunction): string {
  if (report.locationStatus === 'flagged') return t('admin.resolvedHidden');
  if (report.locationStatus === 'removed') return t('admin.resolvedRemoved');
  return t('admin.resolvedDismissed');
}

function inferredReviewLabel(report: ReviewReport, t: TFunction): string {
  if (report.reviewStatus === 'hidden') return t('admin.resolvedHidden');
  if (report.reviewStatus === 'removed') return t('admin.resolvedRemoved');
  return t('admin.resolvedDismissed');
}

function claimActionLabel(claim: BusinessClaim, t: TFunction): string {
  return claim.status === 'approved' ? t('admin.resolvedApproved') : t('admin.resolvedRejected');
}

/**
 * How long a removed item has left before the purge takes it.
 *
 * The window lives in expired_removed_content(); this only has to say the
 * same number back. Clamped at zero because the job runs daily, so something
 * can sit a few hours past due and still be sitting there.
 */
const TRASH_RETENTION_DAYS = 30;

function daysUntilPurge(removedAt: string | null): number | null {
  if (!removedAt) return null;
  const elapsedMs = Date.now() - new Date(removedAt).getTime();
  const left = TRASH_RETENTION_DAYS - Math.floor(elapsedMs / 86_400_000);
  return Math.max(0, left);
}
/** A decision waiting on the moderator to type a reason and confirm it. */
type PendingDecision = {
  reportId: string;
  title: string;
  consequence: string;
  noteLabel: string;
  confirmLabel: string;
  destructive: boolean;
  /** The removal reasons (remove_location), for a place. */
  reasons?: boolean;
  placeholder?: string;
  /** Said once it has worked. */
  toast?: string;
  run: (note: string, reason: RemovalReason | null) => Promise<void>;
};

export default function AdminReportsScreen() {
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const palette = usePalette();
  const router = useRouter();
  const handoff = useSheetHandoff();
  const [openId, setOpenId] = useState<string | null>(null);
  const [pendingNote, setPendingNote] = useState('');
  const [pendingReason, setPendingReason] = useState<RemovalReason | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  const [tab, setTab] = useState<Tab>('locations');
  const [handledExpanded, setHandledExpanded] = useState(false);

  const [openLocationReports, setOpenLocationReports] = useState<LocationReport[]>([]);
  const [handledLocationReports, setHandledLocationReports] = useState<LocationReport[]>([]);
  const [openReviewReports, setOpenReviewReports] = useState<ReviewReport[]>([]);
  const [handledReviewReports, setHandledReviewReports] = useState<ReviewReport[]>([]);
  const [openListReports, setOpenListReports] = useState<ListReport[]>([]);
  const [handledListReports, setHandledListReports] = useState<ListReport[]>([]);
  const [openClaims, setOpenClaims] = useState<BusinessClaim[]>([]);
  const [handledClaims, setHandledClaims] = useState<BusinessClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Business claims are admin-only in RLS, so superusers must not be offered
  // that tab — they'd see an empty list and their actions would silently fail.
  const [isAdmin, setIsAdmin] = useState(false);
  const [myName, setMyName] = useState<string | null>(null);

  /*
   * Whether the reporter gets points, as credit_right_report (0201) decides
   * it: not for reporting something they added themselves, not for a report
   * the moderator handles themselves, and not when the reporter's account is
   * gone. Compared by username because that is what a report row carries; who
   * resolved a report is not readable (0187). The database is what pays, so
   * a wrong guess here only misstates a sentence.
   */
  const pays = (reporter: string, author: string | null | undefined) =>
    reporter !== 'Anonymous' && reporter !== myName && reporter !== author;
  const withPoints = (text: string, reporter: string, author: string | null | undefined, key: string) =>
    pays(reporter, author) ? `${text} ${t(key, { name: reporter })}` : text;
  // Toasts end without a full stop, so the points join as a second sentence.
  const toastWithPoints = (text: string, reporter: string, author: string | null | undefined) =>
    pays(reporter, author) ? `${text}. ${t('redesign.toastGetsPoints', { name: reporter })}` : text;
  const withNoPoints = (text: string, reporter: string) =>
    reporter !== 'Anonymous' ? `${text} ${t('redesign.getsNoPoints', { name: reporter })}` : text;

  const [pending, setPendingRaw] = useState<PendingDecision | null>(null);
  // Every decision starts with an empty reason.
  const setPending = (next: PendingDecision | null) => {
    setPendingNote('');
    setPendingReason(null);
    setPendingRaw(next);
  };

  const runPendingDecision = async (note: string) => {
    if (!pending) return;
    setBusyId(pending.reportId);
    setActionError(null);
    try {
      await pending.run(note, pendingReason);
      if (pending.toast) setToast(pending.toast);
      setPending(null);
      reload();
    } catch (err) {
      // A moderation action failing quietly is the worst case here: the
      // moderator would assume it went through and move on.
      console.error('Moderation action failed', err);
      setActionError(t('admin.actionFailed'));
    } finally {
      setBusyId(null);
    }
  };

  const reload = useCallback(() => {
    setLoading(true);
    if (session) {
      fetchProfile(supabase, session.user.id)
        .then((profile) => {
          setIsAdmin(profile.role === 'admin');
          setMyName(profile.username);
        })
        .catch(() => setIsAdmin(false));
    }
    // Said here because the place was corrected on the edit screen, which
    // closed the report and came back (see correctLocation).
    const corrected = takeCorrectedToast();
    if (corrected) setToast(corrected);
    Promise.all([
      fetchOpenLocationReports(supabase),
      fetchHandledLocationReports(supabase),
      fetchOpenReviewReports(supabase),
      fetchHandledReviewReports(supabase),
      fetchOpenListReports(supabase),
      fetchHandledListReports(supabase),
      fetchOpenBusinessClaims(supabase),
      fetchHandledBusinessClaims(supabase),
    ])
      .then(([
        openLocations,
        handledLocations,
        openReviews,
        handledReviews,
        openLists,
        handledLists,
        openClaimsResult,
        handledClaimsResult,
      ]) => {
        setOpenLocationReports(openLocations);
        setHandledLocationReports(handledLocations);
        setOpenReviewReports(openReviews);
        setHandledReviewReports(handledReviews);
        setOpenListReports(openLists);
        setHandledListReports(handledLists);
        setOpenClaims(openClaimsResult);
        setHandledClaims(handledClaimsResult);
        setLoadFailed(false);
      })
      .catch((err) => {
        // Clearing the lists here would render as "All caught up", which is
        // indistinguishable from a genuinely empty queue. Say it failed.
        console.error('Failed to load reports', err);
        setLoadFailed(true);
      })
      .finally(() => {
        setLoading(false);
        setHasLoadedOnce(true);
      });
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload])
  );

  /* ---------------------------------------------------- location reports --- */

  /*
   * "Correct it" opens the place's edit form, and saving it closes the report
   * (mark_report_fixed, from edit-location). It used to be a dialog asking
   * whether it was fixed after the moderator had gone and fixed it, which let
   * a report be marked fixed with nothing changed. The reporter is told, and
   * gets the points (0201).
   */
  const correctLocation = (report: LocationReport) =>
    router.push({
      pathname: '/edit-location',
      params: {
        id: report.locationId,
        fixReport: report.id,
        toast: pays(report.reporterName, report.locationCreatorName)
          ? t('redesign.correctedToast', { name: report.reporterName })
          : t('redesign.correctedToastNoPoints'),
      },
    });

  const askRemoveList = (report: ListReport) =>
    setPending({
      reportId: report.id,
      title: t('redesign.removeListQ'),
      consequence: withPoints(
        isAdmin ? t('redesign.removeListBodyAdmin') : t('redesign.removeListBodyAmb'),
        report.reporterName, report.ownerName, 'redesign.getsPointsForHelp'
      ),
      noteLabel: t('redesign.whyQ'),
      placeholder: t('redesign.breaksRulesExample'),
      confirmLabel: t('redesign.removeListAction'),
      destructive: true,
      toast: toastWithPoints(t('redesign.listRemovedToast'), report.reporterName, report.ownerName),
      // remove_list hides it, tells those who saved it, and closes its reports.
      run: async (note) => {
        await removeList(supabase, report.listId, note || null);
      },
    });

  const askDismissLocation = (report: LocationReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.dismissReportTitle'),
      consequence: withNoPoints(
        // No creator (imported, or they left): nobody to "not tell", and the
        // shared mapper's name for them is an English "Unknown".
        report.locationCreatorId
          ? t('admin.dismissLocationBody', { location: report.locationName, creator: report.locationCreatorName })
          : t('admin.dismissLocationBodyNoCreator', { location: report.locationName }),
        report.reporterName
      ),
      noteLabel: t('admin.whyDismissing'),
      confirmLabel: t('admin.dismissReport'),
      destructive: false,
      toast: t('redesign.dismissedToast'),
      run: async (note) => {
        if (!session) return;
        if (report.photoId) {
          await releasePhotoHold(supabase, { locationPhotoId: report.photoId });
        }
        await resolveLocationReport(supabase, report.id, 'dismissed', session.user.id, 'dismissed', note);
      },
    });

  /**
   * Warn the person behind a reported item. Bans deliberately stay on the
   * People & bans screen, where duration and reason get proper input — a
   * one-tap ban from a report card is too easy to fire by accident.
   */
  const askWarnLocationAuthor = (report: LocationReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.warnPerson', { name: report.locationCreatorName }),
      consequence: withPoints(
        t('admin.warnLocationBody', { location: report.locationName }),
        report.reporterName, report.locationCreatorName, 'redesign.getsPointsForHelp'
      ),
      noteLabel: t('admin.warningNote'),
      confirmLabel: t('admin.sendWarning'),
      destructive: false,
      toast: toastWithPoints(t('redesign.warnedToast', { name: report.locationCreatorName }), report.reporterName, report.locationCreatorName),
      run: async (note) => {
        if (!session || !report.locationCreatorId) return;
        await issueWarning(supabase, {
          userId: report.locationCreatorId,
          issuedBy: session.user.id,
          reason: note,
          targetType: 'location',
          targetId: report.locationId,
        });
        await resolveLocationReport(supabase, report.id, 'actioned', session.user.id, 'warned', note);
      },
    });

  /*
   * Takes down the one photo and closes the report, leaving the listing alone.
   *
   * The point of the whole feature: a bad picture on an otherwise fine place
   * should cost that place nothing. Without this the only proportionate options
   * were to hide the entire listing or to dismiss the report and go and delete
   * the photo by hand somewhere else.
   *
   * The report is resolved after the delete, not before — the column is ON
   * DELETE SET NULL, so resolving first would leave a report that no longer
   * says which photo it was about if the delete then failed.
   */
  /*
   * Puts back something a moderator took down.
   *
   * The confirmation shown before hiding says "it is not deleted — you can
   * restore it later", and until now nothing could: updateLocationStatus and
   * updateReviewStatus were only ever called with 'flagged', 'removed' and
   * 'hidden'. A hidden review is also invisible everywhere else by definition,
   * so the report that hid it is the only route back to it — which is why this
   * lives on the handled card rather than on the content.
   *
   * The report keeps the decision it recorded at the time. Rewriting it to look
   * dismissed would erase that the content was once hidden and by whom, which
   * is the opposite of what a moderation log is for; the restore is a new event
   * on top, not a correction of the old one.
   */
  const askRestoreLocation = (report: LocationReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.restoreLocationTitle'),
      consequence: t('admin.restoreLocationBody', { location: report.locationName }),
      noteLabel: t('admin.whyRestoring'),
      confirmLabel: t('admin.restore'),
      destructive: false,
      run: async () => {
        if (!session) return;
        if (report.locationStatus === 'removed') await restoreLocation(supabase, report.locationId);
        else await updateLocationStatus(supabase, report.locationId, 'active');
      },
    });

  const askRestoreReview = (report: ReviewReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.restoreReviewTitle'),
      consequence: t('admin.restoreReviewBody', { author: report.reviewAuthorName }),
      noteLabel: t('admin.whyRestoring'),
      confirmLabel: t('admin.restore'),
      destructive: false,
      run: async () => {
        if (!session) return;
        await updateReviewStatus(supabase, report.reviewId, 'visible');
      },
    });

  /*
   * Clears the hold and closes the report: the photo was fine.
   *
   * The counterpart to Remove. A reported photo is hidden the moment the
   * report lands, so without this every report would end in deletion — there
   * would be no way to say "I looked, it is fine" and give it back.
   */
  /*
   * Takes down the one photo and closes the report, leaving the listing alone.
   *
   * The point of the whole feature: a bad picture on an otherwise fine place
   * should cost that place nothing. It goes to the thirty-day trash rather than
   * being destroyed, so a wrong call is recoverable.
   */
  const askRemoveLocationPhoto = (report: LocationReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.removePhotoTitle'),
      consequence: withPoints(
        t('admin.removePhotoBody', { location: report.locationName }),
        report.reporterName, null, 'redesign.getsPointsForHelp'
      ),
      noteLabel: t('admin.whyRemoving'),
      confirmLabel: t('admin.removePhoto'),
      destructive: true,
      toast: toastWithPoints(t('redesign.photoRemovedToast'), report.reporterName, null),
      run: async (note) => {
        if (!session || !report.photoId) return;
        await setPhotoRemoved(supabase, { locationPhotoId: report.photoId }, true);
        await resolveLocationReport(supabase, report.id, 'actioned', session.user.id, 'removed', note);
      },
    });
  const askRemoveReviewPhoto = (report: ReviewReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.removePhotoTitle'),
      consequence: withPoints(
        t('admin.removePhotoBody', { location: report.locationName }),
        report.reporterName, report.reviewAuthorName, 'redesign.getsPointsForHelp'
      ),
      noteLabel: t('admin.whyRemoving'),
      confirmLabel: t('admin.removePhoto'),
      destructive: true,
      toast: toastWithPoints(t('redesign.photoRemovedToast'), report.reporterName, report.reviewAuthorName),
      run: async (note) => {
        if (!session || !report.photoId || !report.photoPath) return;
        await setPhotoRemoved(supabase, { reviewPhotoId: report.photoId }, true);
        await resolveReviewReport(supabase, report.id, 'actioned', session.user.id, 'removed', note);
      },
    });

  const askRemoveLocation = (report: LocationReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.removeLocationTitle'),
      consequence: withPoints(
        t('admin.removeLocationBody', { location: report.locationName }),
        report.reporterName, report.locationCreatorName, 'redesign.getsPointsForHelp'
      ),
      noteLabel: t('redesign.whyQ'),
      placeholder: t('redesign.writeMoreOptional'),
      confirmLabel: t('redesign.removePlace'),
      destructive: true,
      reasons: true,
      toast: toastWithPoints(t('redesign.placeRemovedToast'), report.reporterName, report.locationCreatorName),
      // remove_location closes every open report on the place, and the trigger
      // from 0201 pays each right reporter, whatever the reason.
      run: async (note, reason) => {
        if (!session || !reason) return;
        await removeLocationWithReason(supabase, report.locationId, reason, note || null);
      },
    });

  /* ------------------------------------------------------ review reports --- */

  const askDismissReview = (report: ReviewReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.dismissReportTitle'),
      consequence: withNoPoints(t('admin.dismissReviewBody', { author: report.reviewAuthorName }), report.reporterName),
      noteLabel: t('admin.whyDismissing'),
      confirmLabel: t('admin.dismissReport'),
      destructive: false,
      toast: t('redesign.dismissedToast'),
      run: async (note) => {
        if (!session) return;
        // Undo whatever the report itself took down. A report about a photo
        // holds that photo; a report about the review hides the review.
        if (report.photoId) {
          await releasePhotoHold(supabase, { reviewPhotoId: report.photoId });
        } else if (report.reviewStatus === 'hidden') {
          await updateReviewStatus(supabase, report.reviewId, 'visible');
        }
        await resolveReviewReport(supabase, report.id, 'dismissed', session.user.id, 'dismissed', note);
      },
    });

  const askWarnReviewAuthor = (report: ReviewReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.warnPerson', { name: report.reviewAuthorName }),
      consequence: withPoints(
        t('admin.warnReviewBody', { location: report.locationName }),
        report.reporterName, report.reviewAuthorName, 'redesign.getsPointsForHelp'
      ),
      noteLabel: t('admin.warningNote'),
      confirmLabel: t('admin.sendWarning'),
      destructive: false,
      toast: toastWithPoints(t('redesign.warnedToast', { name: report.reviewAuthorName }), report.reporterName, report.reviewAuthorName),
      run: async (note) => {
        if (!session || !report.reviewAuthorId) return;
        await issueWarning(supabase, {
          userId: report.reviewAuthorId,
          issuedBy: session.user.id,
          reason: note,
          targetType: 'review',
          targetId: report.reviewId,
        });
        await resolveReviewReport(supabase, report.id, 'actioned', session.user.id, 'warned', note);
      },
    });

  const askRemoveReview = (report: ReviewReport) =>
    setPending({
      reportId: report.id,
      title: t('admin.removeReviewTitle'),
      consequence: withPoints(
        t('admin.removeReviewBody', { author: report.reviewAuthorName, location: report.locationName }),
        report.reporterName, report.reviewAuthorName, 'redesign.getsPointsForHelp'
      ),
      noteLabel: t('admin.whyRemoving'),
      confirmLabel: t('common.remove'),
      destructive: true,
      toast: toastWithPoints(t('redesign.reviewRemovedToast'), report.reporterName, report.reviewAuthorName),
      run: async (note) => {
        if (!session) return;
        await updateReviewStatus(supabase, report.reviewId, 'removed');
        await resolveReviewReport(supabase, report.id, 'actioned', session.user.id, 'removed', note);
      },
    });

  /* ------------------------------------------------------- list reports --- */

  /*
   * Dismiss or warn, and nothing else.
   *
   * The other queues can take their content down from here because a location
   * or a review is fully described by the card. A list is not — it is a name
   * over a set of places — so the delete stays on the list itself, where a
   * moderator can see what they are removing first. Warning the owner is the
   * proportionate action available here, and both land in the audit log by
   * trigger either way.
   */
  const askResolveList = (report: ListReport, action: 'dismissed' | 'warned') =>
    setPending({
      reportId: report.id,
      title:
        action === 'warned'
          ? t('admin.warnPerson', { name: report.ownerName })
          : t('admin.dismissListTitle'),
      consequence:
        action === 'warned'
          ? withPoints(t('admin.warnListBody', { list: report.listName }), report.reporterName, report.ownerName, 'redesign.getsPointsForHelp')
          : withNoPoints(t('admin.dismissListBody', { list: report.listName }), report.reporterName),
      noteLabel: action === 'warned' ? t('admin.warningNote') : t('admin.whyDismissing'),
      confirmLabel: action === 'warned' ? t('admin.sendWarning') : t('admin.legendDismiss'),
      destructive: false,
      toast:
        action === 'warned'
          ? toastWithPoints(t('redesign.warnedToast', { name: report.ownerName }), report.reporterName, report.ownerName)
          : t('redesign.dismissedToast'),
      run: async (note) => {
        if (!session) return;
        if (action === 'warned' && report.ownerId) {
          await issueWarning(supabase, {
            userId: report.ownerId,
            issuedBy: session.user.id,
            reason: note,
            targetType: 'list',
            targetId: report.listId,
          });
        }
        await resolveListReport(
          supabase,
          report.id,
          action === 'warned' ? 'actioned' : 'dismissed',
          session.user.id,
          action,
          note
        );
      },
    });

  /* ----------------------------------------------------- business claims --- */

  // Claims used to resolve straight from a plain confirm dialog, so nothing
  // recorded why a listing changed hands. They now follow the same
  // state-your-reason rule as every report action.
  const askApproveClaim = (claim: BusinessClaim) =>
    setPending({
      reportId: claim.id,
      title: t('admin.approveClaimTitle'),
      consequence: t('admin.approveClaimBody', {
        location: claim.locationName,
        claimant: claim.claimantName,
      }),
      noteLabel: t('admin.approveClaimNote'),
      confirmLabel: t('admin.approve'),
      destructive: false,
      run: async (note) => {
        await verifyLocationOwner(supabase, claim.locationId, claim.claimantId);
        await resolveBusinessClaim(supabase, claim.id, 'approved', note);
      },
    });

  const askRejectClaim = (claim: BusinessClaim) =>
    setPending({
      reportId: claim.id,
      title: t('admin.rejectClaimTitle'),
      consequence: t('admin.rejectClaimBody', {
        location: claim.locationName,
        claimant: claim.claimantName,
      }),
      noteLabel: t('admin.rejectClaimNote'),
      confirmLabel: t('admin.reject'),
      destructive: true,
      run: async (note) => {
        await resolveBusinessClaim(supabase, claim.id, 'rejected', note);
      },
    });

  // If an admin's role is revoked while the claims tab is open, fall back.
  const activeTab: Tab = tab === 'claims' && !isAdmin ? 'locations' : tab;
  /* --------------------------------------------------------------- render --- */

  type Card = {
    id: string;
    why: string;
    name: string;
    type: string;
    text: string | null;
    by: string;
    hidden: boolean;
    photoPath: string | null;
    /** The picture on the card: the reported photo, else the place's cover, else its category drawing. */
    image: string | null;
    open: () => void;
    actions: { key: string; label: string; detail: string; danger?: boolean; run: () => void }[];
  };

  const when = (iso: string) => new Date(iso).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', { day: 'numeric', month: 'short' });
  const wrongInfo = (reason: string) => /wrong|incorrect|fel/i.test(reason);

  const mediaUrl = (path: string | null) => (path ? supabase.storage.from('media').getPublicUrl(path).data.publicUrl : null);
  const cardsFor = (which: Tab): Card[] => {
    if (which === 'locations') {
      return openLocationReports.map((r) => ({
        id: r.id,
        why: r.reason,
        name: r.locationName,
        // No creator: an imported place, or one whose creator left. The shared
        // mapper's "Unknown" is English in both languages, so say nothing.
        type: r.locationCreatorId ? t('redesign.addedByName', { name: r.locationCreatorName }) : '',
        text: r.details,
        by: `${t('redesign.reportedBy', { name: r.reporterName })} · ${when(r.createdAt)}`,
        hidden: r.locationStatus === 'flagged' || Boolean(r.photoId),
        photoPath: r.photoPath,
        image: mediaUrl(r.photoPath ?? r.coverPath) ?? placeholderImageUrl(r.categorySlug),
        open: () => router.push({ pathname: '/location/[id]', params: { id: r.locationId } }),
        actions: [
          { key: 'dismiss', label: t('redesign.dismiss'), detail: r.locationStatus === 'flagged' || r.photoId ? t('redesign.dismissSeenAgain') : t('redesign.dismissClosed'), run: () => askDismissLocation(r) },
          ...(wrongInfo(r.reason) && !r.fromBlock
            ? [{
                key: 'fix',
                label: t('redesign.correctIt'),
                detail: pays(r.reporterName, r.locationCreatorName)
                  ? t('redesign.correctItDetail', { name: r.reporterName })
                  : t('redesign.correctItDetailNoPoints'),
                run: () => correctLocation(r),
              }]
            : []),
          ...(r.locationCreatorId
            ? [{ key: 'warn', label: t('redesign.warn'), detail: withPoints(t('redesign.warnDetailPlace', { name: r.locationCreatorName }), r.reporterName, r.locationCreatorName, 'redesign.getsPoints'), run: () => askWarnLocationAuthor(r) }]
            : []),
          ...(r.photoId ? [{ key: 'photo', label: t('redesign.removePhotoAction'), detail: withPoints(t('redesign.removePhotoDetail'), r.reporterName, null, 'redesign.getsPoints'), danger: true, run: () => askRemoveLocationPhoto(r) }] : []),
          ...(!r.fromBlock
            ? [{ key: 'remove', label: t('redesign.remove'), detail: withPoints(isAdmin ? t('redesign.removeDetailAdmin') : t('redesign.removeDetailAmb'), r.reporterName, r.locationCreatorName, 'redesign.getsPoints'), danger: true, run: () => askRemoveLocation(r) }]
            : []),
        ],
      }));
    }
    if (which === 'reviews') {
      return openReviewReports.map((r) => ({
        id: r.id,
        why: r.reason,
        name: t('redesign.reviewOf', { place: r.locationName }),
        type: t('redesign.byNameStars', { name: r.reviewAuthorName, count: r.reviewRating }),
        text: r.details ?? r.reviewBody,
        by: `${t('redesign.reportedBy', { name: r.reporterName })} · ${when(r.createdAt)}`,
        hidden: r.reviewStatus === 'hidden' || Boolean(r.photoId),
        photoPath: r.photoPath,
        image: mediaUrl(r.photoPath ?? r.coverPath) ?? placeholderImageUrl(r.categorySlug),
        open: () => router.push({ pathname: '/location/[id]', params: { id: r.locationId } }),
        actions: [
          { key: 'dismiss', label: t('redesign.dismiss'), detail: r.reviewStatus === 'hidden' || r.photoId ? t('redesign.dismissSeenAgain') : t('redesign.dismissClosed'), run: () => askDismissReview(r) },
          ...(r.reviewAuthorId ? [{ key: 'warn', label: t('redesign.warn'), detail: withPoints(t('redesign.warnDetailReview', { name: r.reviewAuthorName }), r.reporterName, r.reviewAuthorName, 'redesign.getsPoints'), run: () => askWarnReviewAuthor(r) }] : []),
          ...(r.photoId ? [{ key: 'photo', label: t('redesign.removePhotoAction'), detail: withPoints(t('redesign.removePhotoDetail'), r.reporterName, r.reviewAuthorName, 'redesign.getsPoints'), danger: true, run: () => askRemoveReviewPhoto(r) }] : []),
          ...(!r.fromBlock ? [{ key: 'remove', label: t('redesign.remove'), detail: withPoints(isAdmin ? t('redesign.removeDetailAdmin') : t('redesign.removeDetailAmb'), r.reporterName, r.reviewAuthorName, 'redesign.getsPoints'), danger: true, run: () => askRemoveReview(r) }] : []),
        ],
      }));
    }
    if (which === 'lists') {
      return openListReports.map((r) => ({
        id: r.id,
        why: r.reason,
        name: r.listName,
        type: t('admin.listOwner', { name: r.ownerName }),
        text: r.details,
        by: `${t('redesign.reportedBy', { name: r.reporterName })} · ${when(r.createdAt)}`,
        hidden: false,
        photoPath: null,
        image: null,
        open: () => router.push({ pathname: '/lists/[id]', params: { id: r.listId } }),
        actions: [
          { key: 'dismiss', label: t('redesign.dismiss'), detail: t('redesign.dismissClosed'), run: () => askResolveList(r, 'dismissed') },
          ...(r.ownerId ? [{ key: 'warn', label: t('redesign.warn'), detail: withPoints(t('redesign.warnDetailList', { name: r.ownerName }), r.reporterName, r.ownerName, 'redesign.getsPoints'), run: () => askResolveList(r, 'warned') }] : []),
          ...(!r.fromBlock ? [{ key: 'remove', label: t('redesign.remove'), detail: withPoints(isAdmin ? t('redesign.removeDetailAdmin') : t('redesign.removeDetailAmb'), r.reporterName, r.ownerName, 'redesign.getsPoints'), danger: true, run: () => askRemoveList(r) }] : []),
        ],
      }));
    }
    return openClaims.map((c) => ({
      id: c.id,
      why: t('redesign.claimLabel'),
      name: c.locationName,
      type: '',
      text: c.verificationNotes,
      by: `${t('redesign.claimedBy', { name: c.claimantName })} · ${when(c.createdAt)}`,
      hidden: false,
      photoPath: null,
      image: null,
      open: () => router.push({ pathname: '/location/[id]', params: { id: c.locationId } }),
      actions: [
        { key: 'approve', label: t('redesign.approve'), detail: t('redesign.approveDetail', { name: c.claimantName }), run: () => askApproveClaim(c) },
        { key: 'reject', label: t('redesign.reject'), detail: t('redesign.rejectDetail', { name: c.claimantName }), danger: true, run: () => askRejectClaim(c) },
      ],
    }));
  };

  type Done = { id: string; name: string; did: string; info: string; until: string | null; restore?: () => void };
  const doneFor = (which: Tab): Done[] => {
    const days = (removedAt: string | null) => {
      const left = daysUntilPurge(removedAt);
      return left === null ? null : t('admin.deletesInDays', { count: left });
    };
    const did = (label: string, note: string | null) => (note ? `${label}: ${note}` : label);
    if (which === 'locations')
      return handledLocationReports.map((r) => ({
        id: r.id,
        name: r.locationName,
        did: did(resolutionLabel(r.resolutionAction, inferredLocationLabel(r, t), t), r.resolutionNote),
        info: `${t('redesign.reportedBy', { name: r.reporterName })} · ${when(r.createdAt)}`,
        until: r.locationStatus !== 'active' ? days(r.removedAt) : null,
        restore: r.locationStatus !== 'active' && isAdmin ? () => askRestoreLocation(r) : undefined,
      }));
    if (which === 'reviews')
      return handledReviewReports.map((r) => ({
        id: r.id,
        name: t('redesign.reviewOf', { place: r.locationName }),
        did: did(resolutionLabel(r.resolutionAction, inferredReviewLabel(r, t), t), r.resolutionNote),
        info: `${t('redesign.reportedBy', { name: r.reporterName })} · ${when(r.createdAt)}`,
        until: r.reviewStatus !== 'visible' ? days(r.removedAt) : null,
        restore: r.reviewStatus !== 'visible' && isAdmin ? () => askRestoreReview(r) : undefined,
      }));
    if (which === 'lists')
      return handledListReports.map((r) => ({
        id: r.id,
        name: r.listName,
        did: did(resolutionLabel(r.resolutionAction, t('admin.resolvedDismissed'), t), r.resolutionNote),
        info: `${t('redesign.reportedBy', { name: r.reporterName })} · ${when(r.createdAt)}`,
        until: null,
      }));
    return handledClaims.map((c) => ({
      id: c.id,
      name: c.locationName,
      did: claimActionLabel(c, t),
      info: `${t('redesign.claimedBy', { name: c.claimantName })} · ${when(c.createdAt)}`,
      until: null,
    }));
  };

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'locations', label: t('redesign.places'), count: openLocationReports.length },
    { key: 'reviews', label: t('redesign.tabReviews'), count: openReviewReports.length },
    { key: 'lists', label: t('redesign.lists'), count: openListReports.length },
    ...(isAdmin ? [{ key: 'claims' as Tab, label: t('redesign.claims'), count: openClaims.length }] : []),
  ];
  const cards = cardsFor(activeTab);
  const done = doneFor(activeTab);
  const detail = cards.find((c) => c.id === openId) ?? null;
  const photoUrl = (path: string | null) => (path ? supabase.storage.from('media').getPublicUrl(path).data.publicUrl : null);

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={{ headerTitle: fitTitle(t('redesign.reports')) }} />
      <SafeAreaView edges={['bottom']} style={styles.screen}>
        <View style={[styles.tabs, { backgroundColor: palette.surfaceMuted }]}>
          {tabs.map((tb) => {
            const on = tb.key === activeTab;
            return (
              <Pressable
                key={tb.key}
                onPress={() => {
                  setTab(tb.key);
                  setHandledExpanded(false);
                }}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={[styles.tab, on && { backgroundColor: palette.border }]}>
                <Text style={[styles.tabCount, { color: on ? palette.text : palette.textMuted }]}>{tb.count}</Text>
                <Text style={[styles.tabLabel, { color: on ? palette.text : palette.textMuted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {tb.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {loading && !hasLoadedOnce ? (
          <ActivityIndicator color={palette.textMuted} style={{ marginTop: 40 }} />
        ) : loadFailed ? (
          <Text style={[styles.body, styles.center, { color: palette.textMuted, marginTop: 40 }]}>{t('common.somethingWentWrong')}</Text>
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {actionError && <Text style={[styles.body, { color: palette.dangerText }]}>{actionError}</Text>}
            {cards.length === 0 ? (
              <View style={styles.empty}>
                <Text style={[styles.emptyTitle, { color: palette.text }]}>{t('redesign.noOpenReports')}</Text>
                <Text style={[styles.body, { color: palette.textMuted }]}>{t('redesign.allHandled')}</Text>
              </View>
            ) : (
              cards.map((c) => (
                <Pressable key={c.id} onPress={() => setOpenId(c.id)} accessibilityRole="button" style={[styles.card, styles.reportCard, { backgroundColor: palette.surface }]}>
                  {c.image ? (
                    <Image source={{ uri: c.image }} style={styles.reportThumb} contentFit="cover" />
                  ) : (
                    <View style={[styles.reportThumb, { backgroundColor: palette.surfaceMuted }]} />
                  )}
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[styles.reportWhy, { color: palette.text }]}>{c.why}</Text>
                    <Text style={[styles.reportName, { color: palette.text }]} numberOfLines={2}>
                      {c.name}
                    </Text>
                    <Text style={[styles.reportBy, { color: palette.textMuted }]}>{c.by}</Text>
                    {c.hidden && (
                      <View style={styles.hiddenRow}>
                        <LockIcon color={palette.accentText} size={18} />
                        <Text style={[styles.reportHidden, { color: palette.accentText }]}>{t('redesign.hiddenUntilDecide')}</Text>
                      </View>
                    )}
                  </View>
                  <View style={{ alignSelf: 'center' }}>
                    <ChevronRightIcon color={palette.textMuted} size={16} />
                  </View>
                </Pressable>
              ))
            )}

            {done.length > 0 && (
              <View style={{ gap: 10 }}>
                <Pressable
                  onPress={() => setHandledExpanded((v) => !v)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: handledExpanded }}
                  style={[styles.foldHead, { borderTopColor: palette.hairline }]}>
                  <Text style={[styles.foldText, { color: palette.text }]}>{t('redesign.handledN', { count: done.length })}</Text>
                  {handledExpanded ? <ChevronUpIcon color={palette.textMuted} size={19} /> : <ChevronDownIcon color={palette.textMuted} size={19} />}
                </Pressable>
                {handledExpanded &&
                  done.map((h) => (
                    <View key={h.id} style={[styles.doneRow, { backgroundColor: palette.surface }]}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={[styles.doneName, { color: palette.text }]}>{h.name}</Text>
                        <Text style={[styles.doneDid, { color: palette.text }]}>{h.did}</Text>
                        <Text style={[styles.doneInfo, { color: palette.textMuted }]}>{h.info}</Text>
                        {h.until && <Text style={[styles.doneInfo, { color: palette.dangerText }]}>{h.until}</Text>}
                      </View>
                      {h.restore && (
                        <Pressable onPress={h.restore} accessibilityRole="button" disabled={busyId === h.id} style={styles.restore}>
                          <Text style={[styles.link, { color: palette.tealBright }]}>{t('admin.restore')}</Text>
                        </Pressable>
                      )}
                    </View>
                  ))}
              </View>
            )}
          </ScrollView>
        )}
      </SafeAreaView>

      {/* One report --------------------------------------------------------------- */}
      <Sheet
        visible={detail !== null}
        onClose={() => setOpenId(null)}
        title={activeTab === 'claims' ? t('redesign.claimLabel') : t('redesign.reportLabel')}
        onDismissed={handoff.onDismissed}
        form>
        {detail && (
          <View style={{ gap: 10 }}>
            <View style={styles.detailHead}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardName, { color: palette.text }]}>{detail.name}</Text>
                {detail.type ? <Text style={[styles.small, { color: palette.textMuted }]}>{detail.type}</Text> : null}
              </View>
              <Pressable
                onPress={() => handoff.handOff(() => setOpenId(null), detail.open)}
                accessibilityRole="button"
                style={[styles.openButton, { borderColor: palette.border }]}>
                <Text style={[styles.link, { color: palette.text }]}>{t('redesign.open')}</Text>
              </Pressable>
            </View>
            <Text style={[styles.why, { color: palette.dangerText }]}>{detail.why}</Text>
            {detail.text ? <Text style={[styles.body, { color: palette.text }]}>{t('redesign.quoted', { text: detail.text })}</Text> : null}
            {photoUrl(detail.photoPath) && <Image source={{ uri: photoUrl(detail.photoPath)! }} style={styles.reportPhoto} contentFit="cover" />}
            <Text style={[styles.small, { color: palette.textMuted }]}>{detail.by}</Text>
            {detail.hidden && (
              <View style={styles.hiddenRow}>
                <LockIcon color={palette.accentText} size={14} />
                <Text style={[styles.small, { color: palette.accentText }]}>{t('redesign.hiddenUntilDecide')}</Text>
              </View>
            )}
            <View style={{ marginTop: 4 }}>
              {detail.actions.map((a, i) => (
                <SheetRow
                  key={a.key}
                  first={i === 0}
                  danger={a.danger}
                  label={a.label}
                  detail={a.detail}
                  onPress={() => handoff.handOff(() => setOpenId(null), a.run)}
                />
              ))}
            </View>
          </View>
        )}
      </Sheet>

      {/* Why, then do it ----------------------------------------------------------- */}
      <Sheet visible={pending !== null} onClose={() => setPending(null)} title={pending?.title ?? ''} form>
        {pending && (
          <View style={{ gap: 12 }}>
            <Text style={[styles.body, { color: palette.textMuted }]}>{pending.consequence}</Text>
            {pending.reasons && (
              <View accessibilityRole="radiogroup" style={{ gap: 9 }}>
                {(['does_not_exist', 'breaks_rules', 'other'] as RemovalReason[]).map((key) => (
                  <RadioRow
                    key={key}
                    label={t(`redesign.reason_${key}`)}
                    selected={pendingReason === key}
                    onPress={() => setPendingReason(key)}
                  />
                ))}
              </View>
            )}
            <Field label={pending.noteLabel}>
              <Input
                value={pendingNote}
                onChangeText={setPendingNote}
                multiline
                placeholder={pending.placeholder}
                accessibilityLabel={pending.noteLabel}
              />
            </Field>
            <Text style={[styles.small, { color: palette.textMuted }]}>{t('redesign.savedInLog')}</Text>
            <SheetButton
              tone={pending.destructive ? 'danger' : 'primary'}
              label={pending.confirmLabel}
              enabled={
                busyId === null &&
                (pending.reasons ? Boolean(pendingReason) && (pendingReason !== 'other' || pendingNote.trim().length > 0) : pendingNote.trim().length > 0)
              }
              onPress={() => void runPendingDecision(pendingNote.trim())}
            />
          </View>
        )}
      </Sheet>

      <Toast message={toast} onHide={hideToast} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 16, marginHorizontal: 16, marginTop: 12 },
  tab: { flex: 1, height: 54, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tabCount: { fontSize: 17, lineHeight: 22, fontFamily: Fonts.bold },
  tabLabel: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.semibold },
  reportCard: { flexDirection: 'row', gap: 14, padding: 14 },
  reportThumb: { width: 64, height: 64, borderRadius: 13 },
  reportWhy: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  reportName: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  reportBy: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.regular },
  reportHidden: { fontSize: 14, lineHeight: 19, fontFamily: Fonts.semibold },
  foldText: { flex: 1, fontSize: 16, fontFamily: Fonts.semibold },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  empty: { alignItems: 'center', paddingVertical: 32, gap: 6 },
  emptyTitle: { fontSize: 18, lineHeight: 25, fontFamily: Fonts.bold },
  card: { borderRadius: 18, padding: 15, gap: 4 },
  why: { fontSize: 13, fontFamily: Fonts.semibold },
  cardName: { fontSize: 16, lineHeight: 21, fontFamily: Fonts.bold },
  hiddenRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  foldHead: { flexDirection: 'row', alignItems: 'center', height: 56, paddingHorizontal: 4, borderTopWidth: 1 },
  doneRow: { flexDirection: 'row', gap: 10, borderRadius: 18, paddingVertical: 14, paddingHorizontal: 16 },
  doneName: { fontSize: 16, lineHeight: 22, fontFamily: Fonts.bold },
  doneDid: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  doneInfo: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  restore: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: 14, fontFamily: Fonts.semibold },
  detailHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  openButton: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, justifyContent: 'center' },
  reportPhoto: { width: 120, height: 120, borderRadius: 12 },
});
