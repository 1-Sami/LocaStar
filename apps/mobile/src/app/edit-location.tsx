import {
  ALWAYS_OPEN,
  addLocationPhoto,
  PRIVATE_PATH_PREFIX,
  privateMediaLive,
  fetchEventGuests,
  setGuestListVisible,
  setGuestsCanInvite,
  canEditAnyLocation,
  canManageOrganisation,
  cancelEvent,
  fetchCategories,
  fetchLocationById,
  fetchLocationCategoryIds,
  markReportFixed,
  setLocationCategories,
  updateLocation,
  type Category,
  type LocationKind,
  type OpeningHours,
} from '@locastar/shared';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MapPinPicker, type MapCoords } from '@/components/map-pin-picker';
import { OpeningHoursEditor } from '@/components/opening-hours-editor';
import { PhotoPicker } from '@/components/photo-picker';
import { CancelEventSheet } from '@/components/redesign/cancel-event-sheet';
import { DateOnlyField, DateTimeField, Field, Fold, Input, PickButton, Pill, SwitchRow, timeOf } from '@/components/redesign/form';
import { ChevronDownIcon, ChevronUpIcon } from '@/components/redesign/icons';
import { CategoryPicker } from '@/components/redesign/category-picker';
import { categoryTint } from '@/components/redesign/place-tile';
import { SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { usePalette } from '@/hooks/use-palette';
import { startOfLocalDay } from '@/lib/activity-dates';
import { formatCityLine, formatStreetLine, resolveCity } from '@/lib/address-format';
import { useAuth } from '@/lib/auth-context';
import { leaveCorrectedToast } from '@/lib/corrected-toast';
import { categoryLabel } from '@/lib/categories';
import { locationPhotoPath } from '@/lib/media-path';
import { uploadImageToMedia } from '@/lib/media-upload';
import { useSharedProfile } from '@/lib/profile-context';
import { supabase } from '@/lib/supabase';
import { useThemeMode } from '@/lib/theme-mode-context';

// Same shape check as the create form — deliberately loose. Anything stricter
// rejects addresses that are perfectly valid.
const EMAIL_PATTERN = /\S+@\S+\.\S+/;

/** The same cap the create form applies, so editing cannot exceed what adding allows. */
const MAX_ACTIVITY_DAYS = 120;

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function EditLocationScreen() {
  const { t, i18n } = useTranslation();
  // fixReport: opened from "Correct it" on a report; saving closes it (admin-reports).
  const { id, fixReport, toast } = useLocalSearchParams<{ id: string; fixReport?: string; toast?: string }>();
  const router = useRouter();
  const palette = usePalette();
  const { resolvedScheme } = useThemeMode();

  const { session } = useAuth();
  const { role } = useSharedProfile();
  const canEditAnyPlace = canEditAnyLocation(role);

  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [pinCoords, setPinCoords] = useState<MapCoords | null>(null);
  // Off while a finger is on the map, so dragging the pin pans the map rather
  // than scrolling the form. See MapPinPicker.onTouchingChange.
  const [mapTouched, setMapTouched] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [addressPinFailed, setAddressPinFailed] = useState(false);
  // Null until the pin actually moves. Sent only then, so simply opening this
  // screen and saving a phone number cannot blank a city that is already right.
  const [geocodedCity, setGeocodedCity] = useState<string | null>(null);
  const [geocodedCountry, setGeocodedCountry] = useState<string | null>(null);
  /*
   * Whether each address line currently holds something the person typed, so
   * the reverse-geocoder can refill the other one without clobbering it.
   *
   * One flag for both fields is what this replaces, and it read "has ever been
   * touched" rather than "holds their words". Clearing the postal code still
   * counted as an edit, so dropping the pin somewhere new left the city line
   * blank for good. Emptying a field clears its flag: there is nothing left to
   * protect, and someone who wipes a line is asking for it to be filled again.
   */
  const addressLine1Edited = useRef(false);
  const addressLine2Edited = useRef(false);
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [website, setWebsite] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [kind, setKind] = useState<LocationKind>('place');
  // Only used to work out whether this save will actually be allowed through.
  const [loadFailed, setLoadFailed] = useState(false);
  const [permissions, setPermissions] = useState<{
    createdBy: string | null;
    createdAt: string;
    claimedBy: string | null;
    isVerified: boolean;
    /** Co-hosts a private event (0176): may edit it, like the host. */
    isCohost: boolean;
    /** An organisation manages it (0182): its creator no longer edits it. */
    organisationId: string | null;
    /** The viewer is one of that organisation's people. */
    orgManages: boolean;
  } | null>(null);
  const [hours, setHours] = useState<OpeningHours>({});
  const [availableSummer, setAvailableSummer] = useState(false);
  const [availableWinter, setAvailableWinter] = useState(false);
  const [isFree, setIsFree] = useState<boolean | null>(null);
  /*
   * An event's dates, and whether it is on the public map.
   *
   * All four were set once at creation and then fixed: this screen had no
   * control for any of them, and updateLocation did not send the columns even
   * if it had. Changing your mind meant deleting the event and adding it again.
   */
  const [isPrivate, setIsPrivate] = useState<boolean | null>(null);
  /*
   * The host's two guest switches, moved here from the event's page (owner,
   * 2026-12-17: they took too much room there). Null for anyone but the host
   * of a private event — a co-host edits the event but not these (0176).
   */
  const [guestSettings, setGuestSettings] = useState<{ seeList: boolean; canInvite: boolean } | null>(null);
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [endDate, setEndDate] = useState<Date | null>(null);
  const [publishDate, setPublishDate] = useState<Date | null>(null);
  const [startTime, setStartTime] = useState<string | null>(null);
  const [endTime, setEndTime] = useState<string | null>(null);
  const [temporarilyClosed, setTemporarilyClosed] = useState(false);
  const [closedUntil, setClosedUntil] = useState<Date | null>(null);
  const [cancelledAt, setCancelledAt] = useState<string | null>(null);
  const [eventEndsAt, setEventEndsAt] = useState<number | null>(null);
  const [guestCount, setGuestCount] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [cancelVisible, setCancelVisible] = useState(false);
  // Read once: the clock may not be called while rendering.
  const [openedOn] = useState(() => startOfLocalDay(new Date()));
  const [openedAt] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  /*
   * Photos a moderator is adding to this location.
   *
   * Only moderators get this. The bulk import brought in a thousand places with
   * no picture at all — an outdoor gym, a court, a nature reserve — and until
   * now the only way to give one a photo was to be the person who created it,
   * inside a 24-hour window that has long since closed on every imported row.
   *
   * These are additions, not a replacement: existing photos are managed from
   * the location's own gallery, and nothing here removes them.
   */
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  /*
   * How many of them already went up.
   *
   * Saving can fail halfway — the location updates, the third upload times out.
   * Without this, tapping save again re-uploads the first two and attaches them
   * to the location a second time. Same reasoning as the create form.
   */
  const uploadedPhotoCount = useRef(0);

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      let cancelled = false;
      setLoading(true);
      setLoadFailed(false);
      Promise.all([fetchLocationById(supabase, id), fetchLocationCategoryIds(supabase, id), fetchCategories(supabase)])
        .then(async ([location, existingCategoryIds, categoriesResult]) => {
          // Asked before anything is shown, so a co-host never sees the
          // "you can't edit this" banner flash up first. Null on failure:
          // the save would be refused anyway, and the banner says why.
          const guestInfo =
            location?.visibility === 'private' ? await fetchEventGuests(supabase, id).catch(() => null) : null;
          const cohost = Boolean(guestInfo?.isCohost);
          const orgManages =
            location?.organisation_id && location.visibility !== 'private'
              ? await canManageOrganisation(supabase, location.organisation_id).catch(() => false)
              : false;
          if (cancelled) return;
          setCategories(categoriesResult);
          if (location) {
            setName(location.name);
            setDescription(location.description ?? '');
            setPinCoords({ latitude: location.lat, longitude: location.lng });
            // Stored as one string, joined with ', ' by add-location. Split on
            // the LAST comma so a street containing one ("Torg 1, uppg B")
            // keeps it, and the postcode/city half stays intact.
            const stored = location.address ?? '';
            const cut = stored.lastIndexOf(',');
            setAddressLine1(cut === -1 ? stored : stored.slice(0, cut).trim());
            setAddressLine2(cut === -1 ? '' : stored.slice(cut + 1).trim());
            setWebsite(location.website ?? '');
            setPhone(location.phone ?? '');
            setEmail(location.email ?? '');
            setKind(location.kind);
            setPermissions({
              createdBy: location.created_by,
              createdAt: location.created_at,
              claimedBy: location.claimed_by,
              isVerified: location.is_verified,
              isCohost: cohost,
              organisationId: location.organisation_id,
              orgManages,
            });
            // "This place has no set opening hours" is gone — Open 24/7 says the
            // same thing and says it better. Rows that still carry the old flag
            // open with 24/7 already ticked, so the meaning survives, it is
            // visible before you save, and it can be unticked like any other.
            setHours(location.hours_not_applicable ? ALWAYS_OPEN : (location.hours ?? {}));
            setAvailableSummer(location.available_summer);
            setIsFree(location.is_free);
            setAvailableWinter(location.available_winter);
            setIsPrivate(location.visibility === 'private');
            setGuestSettings(
              guestInfo?.isHost ? { seeList: guestInfo.guestsSeeList, canInvite: guestInfo.guestsCanInvite } : null
            );
            // Date and time apart, as the form asks for them. An event saved
            // before times existed reads back as 00:00 and 23:59.
            setStartDate(location.starts_at ? startOfLocalDay(new Date(location.starts_at)) : null);
            setStartTime(location.starts_at ? timeOf(new Date(location.starts_at)) : null);
            setEndDate(location.expires_at ? startOfLocalDay(new Date(location.expires_at)) : null);
            setEndTime(location.expires_at ? timeOf(new Date(location.expires_at)) : null);
            setEventEndsAt(location.expires_at ? Date.parse(location.expires_at) : null);
            setCancelledAt(location.cancelled_at);
            setGuestCount(guestInfo?.count ?? 0);
            setTemporarilyClosed(location.temporarily_closed);
            setClosedUntil(location.closed_until ? new Date(`${location.closed_until.slice(0, 10)}T12:00:00`) : null);
            setPublishDate(location.publish_at ? new Date(location.publish_at) : null);
          }
          setCategoryIds(existingCategoryIds);
        })
        .catch((err) => {
          // Every field stays at its initial empty value, so the form claims
          // the place has no name, no address and no hours. canSave already
          // refuses to write that back, but silence left a dead Save button
          // and no reason for it.
          console.error('Failed to load the location to edit', err);
          if (!cancelled) setLoadFailed(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [id])
  );

  /*
   * Everything a save would write, as one string, and the same as it was
   * when the form loaded. "Correct it" closes a report only when the save
   * changed something: saving an untouched form would otherwise close the
   * report and pay the reporter for a correction that never happened.
   */
  // Trimmed as the save trims them, so a stray space is not a correction.
  const formSignature = JSON.stringify([
    name.trim(), description.trim(), addressLine1.trim(), addressLine2.trim(), pinCoords?.latitude, pinCoords?.longitude,
    website.trim(), phone.trim(), email.trim(), hours, availableSummer, availableWinter, isFree,
    startDate?.getTime(), startTime, endDate?.getTime(), endTime, publishDate?.getTime(),
    temporarilyClosed, closedUntil?.getTime(), categoryIds, photoUris.length, guestSettings,
  ]);
  const loadedSignature = useRef<string | null>(null);
  useEffect(() => {
    if (!loading && !loadFailed && loadedSignature.current === null) loadedSignature.current = formSignature;
  }, [loading, loadFailed, formSignature]);

  const pickedSlug = categories.find((c) => c.id === categoryIds[0])?.slug ?? null;
  const selectedCategoryLabel = categories
    .filter((c) => categoryIds.includes(c.id))
    .map((c) => categoryLabel(t, c.slug, c.name))
    .join(', ');

  /**
   * Moves the pin, and rewrites the address to match where it landed.
   *
   * Only the address-to-pin direction existed here, so dragging the pin left
   * the old address sitting underneath it — the screen would happily save a
   * place whose coordinates and whose written address were in different towns,
   * and the person doing it had no way to tell.
   *
   * Same rule as the create form: an address somebody typed themselves is
   * never overwritten. The difference is that here the field starts full, of
   * the stored address, and replacing *that* is the whole point.
   *
   * There used to be a `keepAddress` parameter for when the pin moved because
   * of the address; the per-field flags cover it, and cover the cleared field
   * that flag could not.
   */
  const handlePinChange = (next: MapCoords) => {
    setPinCoords(next);
    setSaved(false);
    setGeocoding(true);
    Location.reverseGeocodeAsync(next)
      .then((results) => {
        const result = results[0];
        if (result) {
          const streetLine = formatStreetLine(result);
          const cityLine = formatCityLine(result);
          // Per line, so one typed field does not freeze the other. Never
          // clobbers an address someone typed: before the flags existed at
          // all, typing the address and then nudging the pin silently
          // replaced it with whatever the geocoder said about the new spot.
          if (streetLine && !addressLine1Edited.current) setAddressLine1(streetLine);
          if (cityLine && !addressLine2Edited.current) setAddressLine2(cityLine);
        }
        // Captured even when the address is left alone: city and country are
        // never typed, so the geocoder is the only thing that can supply them,
        // and a place dragged to another town kept the old city in the
        // database with nothing on screen admitting it.
        setGeocodedCity(result ? resolveCity(result) : null);
        setGeocodedCountry(result?.country ?? null);
      })
      .catch((err) => {
        // The typed address stays; only the lookup for the moved pin is lost.
        console.error('Reverse geocoding failed', err);
      })
      .finally(() => setGeocoding(false));
  };

  /**
   * Moves the pin to the typed address.
   *
   * Same reasoning as the create form: geom is what locates a place, the
   * address is only text beside it, and nothing connected the two. Here it
   * matters more — this screen exists to correct mistakes, and until now it
   * could fix the words while leaving the place itself in the wrong town.
   */
  const handleAddressBlur = async () => {
    if (!addressLine1Edited.current && !addressLine2Edited.current) return;
    const query = [addressLine1.trim(), addressLine2.trim()].filter(Boolean).join(', ');
    if (!query) return;
    setGeocoding(true);
    setAddressPinFailed(false);
    try {
      const [hit] = await Location.geocodeAsync(query);
      if (!hit) {
        setAddressPinFailed(true);
        return;
      }
      // What was typed is protected by its own flag, so the answer cannot
      // overwrite the question; city and country still refresh.
      handlePinChange({ latitude: hit.latitude, longitude: hit.longitude });
    } catch {
      setAddressPinFailed(true);
    } finally {
      setGeocoding(false);
    }
  };

  /**
   * Whether the database will actually accept this save.
   *
   * Worth checking here and not only on the button that got you here, because
   * the guard trigger does not raise on a write it disallows — it silently
   * reverts the columns and reports success, so without this you would be told
   * "Saved." and nothing would have changed.
   *
   * The creator used to fall out of this after 24 hours, which is exactly how
   * that silent revert was reached in normal use. The window is gone at both
   * ends now (migration 0132); what is left is the honest question of whether
   * this row is yours at all.
   */
  // A superuser or admin may edit any *public* place. Someone else's
  // private event is not theirs even when they are invited to it (0178).
  const staffMayEdit = canEditAnyPlace && !isPrivate;
  /*
   * Whoever added a place edits it for 48 hours (owner, 2026-12-25); after
   * that they claim it or send a report. The database enforces the same from
   * the redesign's release. Events stay editable until they end.
   */
  const windowClosed = Boolean(
    kind === 'place' && permissions && openedAt > Date.parse(permissions.createdAt) + 48 * 60 * 60 * 1000
  );
  const cannotEdit = Boolean(
    permissions &&
      !staffMayEdit &&
      !(session && permissions.isVerified && permissions.claimedBy === session.user.id) &&
      !(session && permissions.createdBy === session.user.id && !permissions.organisationId && !windowClosed) &&
      !permissions.orgManages &&
      !permissions.isCohost
  );

  /*
   * The host and co-hosts of a private event add photos here too (0176). A
   * private event has no reviews, which is how everyone else adds photos
   * after the fact, so without this its pictures were fixed at creation.
   */
  const canAddPhotos =
    staffMayEdit ||
    Boolean(isPrivate && permissions && (permissions.isCohost || (session && permissions.createdBy === session.user.id)));

  // A name and an address are what make a place findable, so editing must not
  // be a way to empty either. Both address halves are required, matching the
  // create form rather than a single free-text box.
  const missingName = !name.trim();
  // Optional, but has to be an address if given — same rule as the create form.
  const emailValid = email.trim() === '' || EMAIL_PATTERN.test(email.trim());
  /*
   * The event's dates, checked exactly as the create form checks them.
   *
   * Whole days rather than instants, because the pickers are date-only and two
   * dates tapped as "today" differ only by the seconds between the taps. The
   * ends of the day matter too: an hourly job deletes activities past
   * expires_at, which is how a festival once vanished at 19:12 on its last day.
   */
  const isActivity = kind === 'activity';
  let dateError: string | null = null;
  let startsAtIso: string | null = null;
  let expiresAtIso: string | null = null;
  let publishAtIso: string | undefined;

  if (isActivity) {
    // A date and a time each, exactly as the add form builds them (see there).
    const at = (day: Date, hm: string) => {
      const d = new Date(day);
      const [h, m] = hm.split(':').map(Number);
      d.setHours(h, m, 0, 0);
      return d;
    };
    const start = startDate && startTime ? at(startDate, startTime) : null;
    const end = endDate && endTime ? at(endDate, endTime) : null;
    startsAtIso = start ? start.toISOString() : null;
    if (start && end) {
      if (end.getTime() <= start.getTime()) {
        dateError = t('addLocation.endBeforeStart');
      } else if ((startOfLocalDay(end).getTime() - startOfLocalDay(start).getTime()) / (1000 * 60 * 60 * 24) > MAX_ACTIVITY_DAYS) {
        dateError = t('addLocation.tooLong', { days: MAX_ACTIVITY_DAYS });
      } else {
        expiresAtIso = end.toISOString();
      }
    }

    if (!dateError && publishDate) {
      if (endDate && startOfLocalDay(publishDate).getTime() > startOfLocalDay(endDate).getTime()) {
        dateError = t('addLocation.publishAfterEnd');
      } else {
        publishAtIso = startOfLocalDay(publishDate).toISOString();
      }
    }
  }

  const missing: string[] = [];
  if (missingName) missing.push(t('redesign.missName'));
  if (isActivity && !(startDate && startTime && endDate && endTime)) missing.push(t('redesign.missDateTime'));
  if (!addressLine1.trim()) missing.push(t('redesign.missStreet'));
  const missingText =
    missing.length > 1 ? `${missing.slice(0, -1).join(', ')} ${t('redesign.and')} ${missing[missing.length - 1]}` : (missing[0] ?? '');

  const canSave = missing.length === 0 && emailValid && !cannotEdit && !dateError && (!isActivity || Boolean(expiresAtIso));

  // Mirrors cancel_event (0193): the host of a private event; whoever added a
  // public one or manages it; while it has not ended or been cancelled.
  const canCancel = Boolean(
    isActivity &&
      !cancelledAt &&
      permissions &&
      (eventEndsAt === null || eventEndsAt > openedAt) &&
      ((session && permissions.createdBy === session.user.id) || (!isPrivate && permissions.orgManages))
  );

  const handleSave = async () => {
    if (!canSave) return;
    if (fixReport && formSignature === loadedSignature.current) {
      setError(t('redesign.correctNothingChanged'));
      return;
    }
    setSubmitting(true);
    setError(null);
    setSaved(false);
    try {
      await updateLocation(supabase, id, {
        name: name.trim(),
        description: description.trim() || null,
        address: [addressLine1.trim(), addressLine2.trim()].filter(Boolean).join(', '),
        lat: pinCoords?.latitude,
        lng: pinCoords?.longitude,
        // Only when the pin moved and the geocoder answered — see the state
        // declaration. Undefined leaves the stored value alone.
        city: geocodedCity ?? undefined,
        country: geocodedCountry ?? undefined,
        website: website.trim() || null,
        // Split by kind, matching the create form: don't start writing a phone
        // number onto an activity, or an email onto a place.
        phone: kind === 'activity' ? undefined : phone.trim() || null,
        email: email.trim() || null,
        hours: Object.keys(hours).length === 0 ? null : hours,
        // Always cleared: the flag's one meaning is now carried by 24/7 hours.
        hoursNotApplicable: false,
        availableSummer,
        availableWinter,
        isFree,
        // Events only. Sending these for a place would write dates onto
        // something that has none and take it off the public map. Visibility
        // is never sent: public or private is chosen once, on the Add tab, and
        // kept (owner, 2026-12-16).
        startsAt: isActivity ? startsAtIso : undefined,
        expiresAt: isActivity ? expiresAtIso : undefined,
        publishAt: isActivity ? publishAtIso : undefined,
        // Places only; the date is a calendar day, as the website sends it.
        temporarilyClosed: isActivity ? undefined : temporarilyClosed,
        closedUntil: isActivity ? undefined : temporarilyClosed && closedUntil ? localDay(closedUntil) : null,
      });
      // Left alone on a private event, which no longer shows the picker.
      if (!isPrivate) await setLocationCategories(supabase, id, categoryIds);
      if (guestSettings) {
        await setGuestListVisible(supabase, id, guestSettings.seeList);
        await setGuestsCanInvite(supabase, id, guestSettings.canInvite);
      }

      if (photoUris.length > 0) {
        // location_photos.user_id has to be the caller's own id — the insert
        // policy checks auth.uid() = user_id before it checks is_moderator().
        // Throwing rather than skipping: silently dropping the photos would
        // report a save that did not happen.
        if (!session) throw new Error(t('editLocation.uploadSignedOut'));

        // A private event's photos go straight to the private bucket once
        // the owner has switched it on (packages/shared/src/media.ts).
        const toPrivate = Boolean(isPrivate) && (await privateMediaLive(supabase));
        // Resume where a previous attempt stopped rather than starting over, so
        // a retry cannot attach the same picture twice.
        for (let index = uploadedPhotoCount.current; index < photoUris.length; index += 1) {
          const path = locationPhotoPath(id);
          await uploadImageToMedia(path, photoUris[index], { private: toPrivate });
          await addLocationPhoto(supabase, id, session.user.id, toPrivate ? PRIVATE_PATH_PREFIX + path : path);
          uploadedPhotoCount.current = index + 1;
        }
        // Attached now, so clear the tray — leaving them selected invites a
        // second save that would add them all again.
        setPhotoUris([]);
        uploadedPhotoCount.current = 0;
      }

      if (fixReport) {
        // After the place is saved, never before: a report closed by a save
        // that failed would pay for a correction that did not happen.
        try {
          await markReportFixed(supabase, fixReport, null);
        } catch {
          setError(t('redesign.savedReportNotClosed'));
          return;
        }
        if (toast) leaveCorrectedToast(toast);
        router.back();
        return;
      }

      setSaved(true);
    } catch {
      setError(t('editLocation.saveError'));
    } finally {
      setSubmitting(false);
    }
  };

  const kindTone = isPrivate
    ? { title: resolvedScheme === 'dark' ? '#8FAEE6' : '#34507F', border: '#6A86BB', bg: resolvedScheme === 'dark' ? '#162032' : '#E8EEF8' }
    : isActivity
      ? { title: resolvedScheme === 'dark' ? palette.accent : palette.accentText, border: palette.warnBorder, bg: palette.warnBg }
      : { title: resolvedScheme === 'dark' ? '#C980CB' : '#69316B', border: '#A65FA9', bg: resolvedScheme === 'dark' ? '#261728' : '#F5EAF5' };
  const screenOptions = {
    headerTitle: () => (
      <Text accessibilityRole="header" style={[s.headerTitle, { color: kindTone.title }]}>
        {isActivity ? t('redesign.editEvent') : t('redesign.editPlace')}
      </Text>
    ),
  };

  if (loading) {
    return (
      <View style={[s.screen, { backgroundColor: palette.background }]}>
        <Stack.Screen options={screenOptions} />
        <ActivityIndicator color={palette.textMuted} style={{ marginTop: 48 }} />
      </View>
    );
  }

  // Showing the form would be showing this place as blank. Say what happened
  // instead — the fields are empty because nothing arrived, not because the
  // location is empty.
  if (loadFailed) {
    return (
      <View style={[s.screen, { backgroundColor: palette.background }]}>
        <Stack.Screen options={screenOptions} />
        <Text style={[s.body, s.center, { color: palette.textMuted, marginTop: 48, paddingHorizontal: 24 }]}>
          {t('common.somethingWentWrong')}
        </Text>
      </View>
    );
  }

  const moreSummary = moreOpen
    ? t('redesign.canSkipAll')
    : t(isPrivate ? 'redesign.moreSummaryPrivate' : isActivity ? 'redesign.moreSummaryEvent' : 'redesign.moreSummaryPlace');
  // Any edit also clears the last save's message ("Nothing is changed yet"
  // would otherwise stay on screen while the moderator is fixing it).
  const clearSaved = () => {
    setSaved(false);
    setError(null);
  };

  return (
    <View style={[s.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={screenOptions} />
      <SafeAreaView style={s.screen} edges={['bottom']}>
        <ScrollView contentContainerStyle={s.content} scrollEnabled={!mapTouched} keyboardShouldPersistTaps="handled">
          {cannotEdit && (
            <View style={[s.notice, { borderColor: palette.danger, backgroundColor: palette.dangerBg }]}>
              <Text style={[s.body, { color: palette.text }]}>
                {windowClosed && session && permissions?.createdBy === session.user.id
                  ? t('redesign.editWindowClosed')
                  : t('editLocation.notYours')}
              </Text>
            </View>
          )}

          {/* What this is, said once at the top and not changeable here: the
              Add tab is where that was decided. */}
          <View style={[s.kindBox, { borderColor: kindTone.border, backgroundColor: kindTone.bg }]}>
            <Text style={[s.kindText, { color: palette.text }]}>
              {t(isPrivate ? 'redesign.kindPrivate' : isActivity ? 'redesign.kindEvent' : 'redesign.kindPlace')}
            </Text>
          </View>

          {/* Shut for a while: the place page says so, with the date it is
              expected back if anyone knows (0151; it was website-only). */}
          {!isActivity && (
            <View style={[s.closedCard, { backgroundColor: palette.surface }]}>
              <SwitchRow
                card
                label={t('redesign.temporarilyClosed')}
                detail={temporarilyClosed ? t('redesign.everyoneSeesThis') : t('redesign.turnOnIfClosed')}
                value={temporarilyClosed}
                onChange={(value) => {
                  setTemporarilyClosed(value);
                  clearSaved();
                }}
              />
              {temporarilyClosed && (
                <View style={s.closedDate}>
                  <DateOnlyField
                    label={t('redesign.opensAgain')}
                    optional
                    value={closedUntil}
                    onChange={(date) => {
                      setClosedUntil(date);
                      clearSaved();
                    }}
                    placeholder={t('redesign.chooseDate')}
                    minimumDate={openedOn}
                  />
                </View>
              )}
            </View>
          )}

          {/* Staff, and the host and co-hosts of a private event, add photos
              here; everyone else adds them with a review. */}
          {canAddPhotos && (
            <Field label={t('redesign.addPhotos')} help={t('common.photoRights')}>
              <PhotoPicker uris={photoUris} onChange={setPhotoUris} />
            </Field>
          )}

          <Field label={t('redesign.name')}>
            <Input
              value={name}
              onChangeText={(text) => {
                setName(text);
                clearSaved();
              }}
              placeholder={t('redesign.whatIsItCalled')}
              accessibilityLabel={t('redesign.name')}
            />
          </Field>

          {/* No category for a private event (owner, 2026-12-17); see the add screen. */}
          {!isPrivate && (
            <Field label={t('redesign.category')}>
              <PickButton
                value={selectedCategoryLabel || null}
                placeholder={t('redesign.chooseCategory')}
                onPress={() => setPickerVisible(true)}
                leading={pickedSlug ? <View style={[s.catDot, { backgroundColor: categoryTint(pickedSlug) }]} /> : undefined}
                trailing={<ChevronDownIcon color={palette.textMuted} />}
                accessibilityLabel={t('redesign.category')}
              />
            </Field>
          )}

          {isActivity && (
            <View style={s.group}>
              <DateTimeField
                label={t('redesign.starts')}
                date={startDate}
                time={startTime}
                onDate={(date) => {
                  setStartDate(date);
                  clearSaved();
                }}
                onTime={(time) => {
                  setStartTime(time);
                  clearSaved();
                }}
              />
              <DateTimeField
                label={t('redesign.ends')}
                date={endDate}
                time={endTime}
                onDate={(date) => {
                  setEndDate(date);
                  clearSaved();
                }}
                onTime={(time) => {
                  setEndTime(time);
                  clearSaved();
                }}
                minimumDate={startDate ?? undefined}
              />
              <Text style={[s.small, { marginTop: -3, color: palette.textMuted }]}>
                {isPrivate ? t('redesign.whenOverPrivate') : t('redesign.whenOverPublic')}
              </Text>
              {dateError && <Text style={[s.note, { color: palette.dangerText }]}>{dateError}</Text>}
            </View>
          )}

          {/* The pin is the location. Without this the screen could correct an
              address while leaving the place itself pinned in the wrong town,
              which is exactly how a playground in Eskilstuna ended up filed
              eighteen metres from a gym in Norsborg. */}
          <Field label={t('redesign.whereIsIt')}>
            {pinCoords && (
              <View style={s.map}>
                <MapPinPicker
                  latitude={pinCoords.latitude}
                  longitude={pinCoords.longitude}
                  onChange={(next) => {
                    handlePinChange(next);
                    clearSaved();
                  }}
                  onTouchingChange={setMapTouched}
                />
              </View>
            )}
            <Text style={[s.small, { color: palette.textMuted }]}>{geocoding ? t('form.lookingUpAddress') : t('redesign.pressMap')}</Text>
            <Input
              value={addressLine1}
              onChangeText={(text) => {
                addressLine1Edited.current = text.trim().length > 0;
                setAddressPinFailed(false);
                setAddressLine1(text);
                clearSaved();
              }}
              onBlur={handleAddressBlur}
              placeholder={t('redesign.street')}
              accessibilityLabel={t('redesign.street')}
            />
            <Input
              value={addressLine2}
              onChangeText={(text) => {
                addressLine2Edited.current = text.trim().length > 0;
                setAddressPinFailed(false);
                setAddressLine2(text);
                clearSaved();
              }}
              onBlur={handleAddressBlur}
              placeholder={t('redesign.postcode')}
              accessibilityLabel={t('redesign.postcode')}
            />
            {addressPinFailed && <Text style={[s.small, { color: palette.dangerText }]}>{t('editLocation.geocodeFailed')}</Text>}
          </Field>

          <Fold title={t('redesign.moreDetails')} subtitle={moreSummary} open={moreOpen} onToggle={() => setMoreOpen((v) => !v)}>
            {!isPrivate && (
              <View style={s.twoCols}>
                <View accessibilityRole="radiogroup" accessibilityLabel={t('redesign.season')} style={[s.group, { flex: 1, gap: 9 }]}>
                  <Text style={[s.label, { color: palette.text }]}>{t('redesign.season')}</Text>
                  <View style={s.pills}>
                    <Pill label={t('search.summer')} on={availableSummer} onPress={() => { setAvailableSummer((v) => !v); clearSaved(); }} />
                    <Pill label={t('search.winter')} on={availableWinter} onPress={() => { setAvailableWinter((v) => !v); clearSaved(); }} />
                  </View>
                </View>
                <View accessibilityRole="radiogroup" accessibilityLabel={t('redesign.price')} style={[s.group, { flex: 1, gap: 9 }]}>
                  <Text style={[s.label, { color: palette.text }]}>{t('redesign.price')}</Text>
                  <View style={s.pills}>
                    <Pill label={t('search.free')} on={isFree === true} onPress={() => { setIsFree((v) => (v === true ? null : true)); clearSaved(); }} />
                    <Pill label={t('search.paid')} on={isFree === false} onPress={() => { setIsFree((v) => (v === false ? null : false)); clearSaved(); }} />
                  </View>
                </View>
              </View>
            )}

            <Field label={t('redesign.moreInformation')}>
              <Input
                value={description}
                onChangeText={(text) => {
                  setDescription(text);
                  clearSaved();
                }}
                multiline
                placeholder={t('redesign.somethingGoodToKnow')}
                accessibilityLabel={t('redesign.moreInformation')}
              />
            </Field>

            <Field label={isActivity ? t('redesign.hoursEachDay') : t('redesign.openingHours')}>
              <OpeningHoursEditor
                hours={hours}
                onChange={(next) => {
                  setHours(next);
                  clearSaved();
                }}
              />
            </Field>

            {!isActivity && (
              <>
                <Field label={t('redesign.website')}>
                  <Input value={website} onChangeText={(v) => { setWebsite(v); clearSaved(); }} placeholder="www" autoCapitalize="none" keyboardType="url" accessibilityLabel={t('redesign.website')} />
                </Field>
                <Field label={t('redesign.phoneNumber')}>
                  <Input value={phone} onChangeText={(v) => { setPhone(v); clearSaved(); }} placeholder={t('redesign.number')} keyboardType="phone-pad" accessibilityLabel={t('redesign.phoneNumber')} />
                </Field>
              </>
            )}

            <Field label={t('redesign.contactEmail')}>
              <Input
                value={email}
                onChangeText={(v) => {
                  setEmail(v);
                  clearSaved();
                }}
                placeholder="name@mail.com"
                autoCapitalize="none"
                keyboardType="email-address"
                accessibilityLabel={t('redesign.contactEmail')}
              />
              {!emailValid && <Text style={[s.small, { color: palette.dangerText }]}>{t('form.emailInvalid')}</Text>}
            </Field>

            {isActivity && (
              <Field label={t('redesign.website')}>
                <Input value={website} onChangeText={(v) => { setWebsite(v); clearSaved(); }} placeholder="www" autoCapitalize="none" keyboardType="url" accessibilityLabel={t('redesign.website')} />
              </Field>
            )}

            {isActivity && !isPrivate && (
              <DateOnlyField
                label={t('redesign.publishOn')}
                value={publishDate}
                onChange={(date) => {
                  setPublishDate(date);
                  clearSaved();
                }}
                placeholder={t('redesign.straightAway')}
                help={t('addLocation.publishDateHint')}
              />
            )}
          </Fold>

          {/* The host's two switches, moved here from the event's page (owner,
              2026-12-17: they took too much room there). */}
          {guestSettings && (
            <View style={[s.group, { gap: 9 }]}>
              <Text style={[s.label, { color: palette.text }]}>{t('redesign.guests')}</Text>
              <View style={[s.switchCard, { backgroundColor: palette.surface }]}>
                <SwitchRow
                  card
                  label={t('redesign.guestsSeeOthers')}
                  detail={guestSettings.seeList ? t('redesign.guestsSeeOthersOn') : t('redesign.guestsSeeOthersOff')}
                  value={guestSettings.seeList}
                  onChange={(value) => {
                    setGuestSettings((cur) => (cur ? { ...cur, seeList: value } : cur));
                    clearSaved();
                  }}
                />
                <View style={[s.cardDivider, { backgroundColor: palette.hairline }]} />
                <SwitchRow
                  card
                  label={t('redesign.guestsCanInviteLabel')}
                  detail={guestSettings.canInvite ? t('redesign.guestsCanInviteOn') : t('redesign.guestsCanInviteOff')}
                  value={guestSettings.canInvite}
                  onChange={(value) => {
                    setGuestSettings((cur) => (cur ? { ...cur, canInvite: value } : cur));
                    clearSaved();
                  }}
                />
              </View>
            </View>
          )}

          <View style={s.footer}>
            {error && <Text style={[s.body, { color: palette.dangerText, alignSelf: 'stretch' }]}>{error}</Text>}
            {saved && !error && <Text style={[s.body, { color: palette.tealBright, alignSelf: 'stretch' }]}>{t('editLocation.saved')}</Text>}
            {missing.length > 0 && (
              <Text accessibilityLiveRegion="polite" style={[s.body, { color: palette.textMuted, alignSelf: 'stretch' }]}>
                {t('redesign.stillMissing')} <Text style={{ color: palette.text, fontFamily: Fonts.semibold }}>{missingText}</Text>
              </Text>
            )}
            <View style={{ alignSelf: 'stretch', gap: 9 }}>
              <SheetButton
                label={submitting ? t('editLocation.saving') : t('redesign.saveChanges')}
                enabled={canSave && !submitting}
                onPress={handleSave}
              />
              {canCancel && (
                <Pressable onPress={() => setCancelVisible(true)} accessibilityRole="button" style={s.cancelLink}>
                  <Text style={[s.cancelText, { color: palette.dangerText }]}>{t('redesign.cancelEvent')}</Text>
                </Pressable>
              )}
            </View>
            <Pressable onPress={() => setRulesOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: rulesOpen }} style={s.rules}>
              <Text style={[s.rulesText, { color: palette.text }]}>{t('redesign.rulesAndModeration')}</Text>
              {rulesOpen ? <ChevronUpIcon color={palette.textMuted} /> : <ChevronDownIcon color={palette.textMuted} />}
            </Pressable>
            {rulesOpen && (
              <Text style={[s.small, { color: palette.textMuted, alignSelf: 'stretch' }]}>
                {isActivity ? t('addLocation.disclaimerActivity') : t('addLocation.disclaimerPlace')}
              </Text>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>

      <CategoryPicker
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        categories={categories}
        selectedId={categoryIds[0] ?? null}
        onPick={(categoryId) => {
          setCategoryIds([categoryId]);
          clearSaved();
        }}
      />

      <CancelEventSheet
        visible={cancelVisible}
        onClose={() => setCancelVisible(false)}
        removedOn={new Date(openedOn.getTime() + 7 * 24 * 60 * 60 * 1000).toLocaleDateString(i18n.language === 'sv' ? 'sv-SE' : 'en-GB', {
          day: 'numeric',
          month: 'short',
        })}
        guestCount={isPrivate ? guestCount : null}
        onConfirm={async (reason) => {
          await cancelEvent(supabase, id, reason);
          setCancelledAt(new Date().toISOString());
          router.back();
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 10, paddingHorizontal: 16, paddingBottom: 32, gap: 24 },
  headerTitle: { fontSize: 24, lineHeight: 30, fontFamily: Fonts.bold, letterSpacing: -0.5 },
  notice: { borderWidth: 1.5, borderRadius: 15, padding: 14 },
  kindBox: { minHeight: 52, borderRadius: 15, borderWidth: 1.5, paddingVertical: 13, paddingHorizontal: 14, justifyContent: 'center' },
  kindText: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.bold },
  closedCard: { borderRadius: 17 },
  cancelLink: { alignSelf: 'center', height: 48, paddingHorizontal: 20, justifyContent: 'center' },
  cancelText: { fontSize: 16, fontFamily: Fonts.semibold },
  closedDate: { paddingTop: 2, paddingHorizontal: 16, paddingBottom: 16 },
  group: { gap: 14 },
  label: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 19, fontFamily: Fonts.regular },
  note: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  map: { height: 200, borderRadius: 17, overflow: 'hidden' },
  twoCols: { flexDirection: 'row', gap: 14 },
  pills: { flexDirection: 'row', gap: 7 },
  footer: { alignItems: 'center', gap: 12 },
  rules: { minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 7 },
  rulesText: { fontSize: 14, fontFamily: Fonts.medium },
  catRow: { minHeight: 52, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  catDot: { width: 14, height: 14, borderRadius: 7 },
  switchCard: { borderRadius: 17 },
  cardDivider: { height: 1, marginHorizontal: 16 },
  catName: { flex: 1, fontSize: 16 },
});
