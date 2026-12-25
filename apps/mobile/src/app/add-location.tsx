import {
  addLocationPhoto,
  canEditAnyLocation,
  fetchCategories,
  fetchMyOrganisations,
  fetchNearbyLocations,
  submitBusinessClaim,
  submitLocation,
  type Category,
  type LocationKind,
  type MyOrganisation,
  type NearbyLocation,
  type OpeningHours,
} from '@locastar/shared';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { HeaderBackButton } from '@/components/header-back-button';
import { MapPinPicker, type MapCoords } from '@/components/map-pin-picker';
import { OpeningHoursEditor } from '@/components/opening-hours-editor';
import { PhotoPicker } from '@/components/photo-picker';
import { DateOnlyField, DateTimeField, Field, Fold, Input, PickButton, Pill, RadioCard, SwitchRow, YesNo } from '@/components/redesign/form';
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, VerifiedIcon } from '@/components/redesign/icons';
import { categoryTint } from '@/components/redesign/place-tile';
import { LetterTile } from '@/components/redesign/private-event';
import { Sheet, SheetButton } from '@/components/redesign/sheet';
import { Fonts } from '@/constants/design';
import { useDiscardWarning } from '@/hooks/use-discard-warning';
import { usePalette } from '@/hooks/use-palette';
import { useUserLocation } from '@/hooks/use-user-location';
import { startOfLocalDay } from '@/lib/activity-dates';
import { formatCityLine, formatStreetLine, resolveCity } from '@/lib/address-format';
import { useAuth } from '@/lib/auth-context';
import { locationPhotoPath } from '@/lib/media-path';
import { uploadImageToMedia } from '@/lib/media-upload';
import { categoryLabel, categoryLabelFromName } from '@/lib/categories';
import { useSharedProfile } from '@/lib/profile-context';
import { writeFailureMessage } from '@/lib/restriction';
import { supabase } from '@/lib/supabase';
import { useThemeMode } from '@/lib/theme-mode-context';

// Roughly a city block. Wide enough to catch the same court pinned slightly
// differently, tight enough not to list every place in the neighbourhood.
const DUPLICATE_RADIUS_M = 200;
const EMAIL_PATTERN = /\S+@\S+\.\S+/;
const MAX_ACTIVITY_DAYS = 120;

export default function AddLocationScreen() {
  const { t } = useTranslation();
  const { kind, private: privateParam } = useLocalSearchParams<{ kind: LocationKind; private?: string }>();
  const router = useRouter();
  const palette = usePalette();
  const { resolvedScheme } = useThemeMode();
  const { session } = useAuth();
  const { coords } = useUserLocation();
  const { role, username: myName } = useSharedProfile();

  // Admins seed places nobody has photographed yet — an imported court, an
  // activity announced before there is anything to shoot. Everyone else still
  // brings a picture: an unphotographed listing from a stranger is the one we
  // can't tell apart from an invented one.
  /*
   * Added without a photo by anyone who may edit any place: a kommun's list
   * arrives as facts, and requiring a picture would stop it at the door. The
   * website has always let a moderator do this; the app asked only whether you
   * were an admin, so the same person could and could not depending on which
   * one they had open.
   */
  const photoOptional = canEditAnyLocation(role);

  const isActivity = kind === 'activity';
  /*
   * Chosen on the Add tab and final (owner, 2026-12-16): a private event is
   * its own kind of thing, not a switch on an event. The form shapes itself
   * around it from the first field — no owner question (the creator is the
   * host, and Admins cannot see an unreported private event to verify one:
   * 0167), the creator's name always shown (guests need to know who invited
   * them), and no season or price, which only exist to help search, where a
   * private event never appears.
   */
  const isPrivate = isActivity && privateParam === '1';
  /*
   * Which half of every kind-specific message to use.
   *
   * Sentences mentioning a place or an activity are written out in full for
   * both, rather than dropping a noun into a slot: Swedish attaches the
   * definite article to the noun itself — platsen, aktiviteten — so no single
   * word can be substituted and still leave a grammatical sentence.
   */
  const kindKey = isActivity ? 'activity' : 'place';

  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [name, setName] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [description, setDescription] = useState('');
  const [hours, setHours] = useState<OpeningHours>({});
  const [otherCategoryDetail, setOtherCategoryDetail] = useState('');
  const [categoryQuery, setCategoryQuery] = useState('');
  const [website, setWebsite] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const [pinCoords, setPinCoords] = useState<MapCoords | null>(null);
  // Off while a finger is on the map, so dragging the pin pans the map rather
  // than scrolling the form. See MapPinPicker.onTouchingChange.
  const [mapTouched, setMapTouched] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [addressPinFailed, setAddressPinFailed] = useState(false);
  const [nearbyExisting, setNearbyExisting] = useState<NearbyLocation[]>([]);
  const [categoriesFailed, setCategoriesFailed] = useState(false);
  const [geocodedCity, setGeocodedCity] = useState<string | null>(null);
  const [geocodedCountry, setGeocodedCountry] = useState<string | null>(null);
  const [visibleAsCreator, setVisibleAsCreator] = useState<boolean | null>(null);
  const [isOwner, setIsOwner] = useState<boolean | null>(null);
  // Staff adding one of their organisation's own places or events (0184).
  // Only the first organisation is offered: almost everyone is in one, and
  // the website's form lists them all for the rare person in several.
  const [myOrg, setMyOrg] = useState<MyOrganisation | null>(null);
  const [asOrg, setAsOrg] = useState<boolean | null>(null);
  const [availableSummer, setAvailableSummer] = useState(false);
  const [availableWinter, setAvailableWinter] = useState(false);
  // Three-valued, like the column behind it: free, costs money, or unsaid.
  const [isFree, setIsFree] = useState<boolean | null>(null);
  // A private event's guest switches, both off unless the host turns them on.
  const [guestsSeeList, setGuestsSeeList] = useState(false);
  const [guestsCanInvite, setGuestsCanInvite] = useState(false);
  const [startDate, setStartDate] = useState<Date | null>(null);
  const [endDate, setEndDate] = useState<Date | null>(null);
  const [publishDate, setPublishDate] = useState<Date | null>(null);
  const [startTime, setStartTime] = useState<string | null>(null);
  const [endTime, setEndTime] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  // Today, read once: the earliest date the pickers offer.
  const [openedOn] = useState(() => startOfLocalDay(new Date()));
  /**
   * Has this person actually started, or did the form just fill itself in?
   *
   * Deliberately ignores the pin and both address lines: the pin is set from
   * GPS on open and the address is reverse-geocoded from it, so counting either
   * would pop a "discard?" prompt at someone who opened the screen and
   * immediately changed their mind. Everything below requires a deliberate act.
   */
  const hasStarted =
    photoUris.length > 0 ||
    name.trim().length > 0 ||
    description.trim().length > 0 ||
    categoryIds.length > 0 ||
    website.trim().length > 0 ||
    phone.trim().length > 0 ||
    email.trim().length > 0 ||
    otherCategoryDetail.trim().length > 0 ||
    Object.keys(hours).length > 0 ||
    availableSummer ||
    availableWinter ||
    isFree !== null ||
    startDate !== null ||
    startTime !== null ||
    endTime !== null ||
    endDate !== null ||
    publishDate !== null ||
    visibleAsCreator !== null ||
    isOwner !== null;

  const { onBack } = useDiscardWarning(
    hasStarted,
    t(`addLocation.discardWarning.${kindKey}`)
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  // The new event, for the success screen's "Invite people" — state, not
  // the ref below, because a ref may not be read while rendering.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [claimFailed, setClaimFailed] = useState(false);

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

  // Submitting is several writes in a row, and the later ones can fail on their
  // own (a photo upload especially). Without this, retrying re-ran the whole
  // sequence and created a second copy of the location every time. Remember
  // what already landed so a retry finishes the job instead of repeating it.
  const createdLocationId = useRef<string | null>(null);
  const uploadedPhotoCount = useRef(0);

  useEffect(() => {
    fetchCategories(supabase)
      .then(setCategories)
      .catch((err) => {
        /*
         * A category is required to submit, so losing this list quietly makes
         * the form impossible to finish — and the picker said "No categories
         * match", blaming the search box for a request that never arrived.
         */
        console.error('Failed to load categories', err);
        setCategoriesFailed(true);
      });
  }, []);

  useEffect(() => {
    if (!session) return;
    fetchMyOrganisations(supabase)
      // The same rule as org_may_manage, which the insert policy asks.
      .then((orgs) => {
        const org = orgs.find((o) => o.role === 'admin' || o.plan !== 'ended') ?? null;
        setMyOrg(org);
        // Preselected, as in the mockup: someone with an organisation is
        // usually adding for it, and the other card is one tap away.
        if (org) setAsOrg((current) => current ?? true);
      })
      // Not worth a message: without it the form is the ordinary one.
      .catch((err) => console.error('Failed to load organisations', err));
  }, [session]);

  const addingAsOrg = !isPrivate && myOrg !== null && asOrg === true;

  // Nothing in the schema stops two people adding the same court, which would
  // split its reviews and rating across two listings. We can't reliably detect
  // a duplicate automatically (names vary, one park can hold several courts),
  // so show what's already nearby and let the person decide.
  //
  // Filtered to the category being added: a café and a bus stop 50m apart
  // are not the same listing, and warning about both just trains people to
  // ignore the warning. Until a category is picked there is nothing to match
  // it against, so the check stays silent rather than showing everything
  // nearby regardless of what it is.
  const checkForNearbyDuplicates = (coords: MapCoords) => {
    const categorySlugs = categories.filter((c) => categoryIds.includes(c.id)).map((c) => c.slug);
    if (categorySlugs.length === 0) {
      setNearbyExisting([]);
      return;
    }
    fetchNearbyLocations(supabase, {
      lat: coords.latitude,
      lng: coords.longitude,
      radiusM: DUPLICATE_RADIUS_M,
      categorySlugs,
    })
      .then((rows) => setNearbyExisting(rows.slice(0, 5)))
      .catch(() => setNearbyExisting([]));
  };

  /**
   * Moves the pin, and refills whichever address lines are not someone's own.
   *
   * There used to be a `keepAddress` parameter, set when the pin moved
   * *because* of a typed address so the answer would not overwrite the
   * question. The per-field flags say that more precisely — a line somebody
   * typed is left alone whatever moved the pin — so it had nothing left to do.
   */
  const handlePinChange = (next: MapCoords) => {
    setPinCoords(next);
    checkForNearbyDuplicates(next);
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
        setGeocodedCity(result ? resolveCity(result) : null);
        setGeocodedCountry(result?.country ?? null);
      })
      .catch((err) => {
        // The address fields stay as typed; only the lookup is lost.
        console.error('Reverse geocoding failed', err);
      })
      .finally(() => setGeocoding(false));
  };

  // Go through handlePinChange rather than setting the pin directly, so the
  // opening position is geocoded like any other. It used to only set the pin:
  // anyone who left it where their phone put them submitted with city and
  // country null, because those two are *only* ever filled in by the geocode —
  // there are no fields for them. That silently emptied the city line on every
  // card for locations added without touching the map.
  useEffect(() => {
    if (coords && !pinCoords) {
      handlePinChange(coords);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coords]);

  // The pin is usually placed by GPS before any category is picked, so the
  // duplicate check above skips it for lack of a category to match. Once one
  // is chosen, re-run the check at the pin's current spot rather than waiting
  // for the pin to move again.
  useEffect(() => {
    if (pinCoords) checkForNearbyDuplicates(pinCoords);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryIds]);

  /**
   * Moves the pin to the address that was typed.
   *
   * The pin is what actually locates a place — geom drives every distance
   * search and the map — while the address is only text beside it. Leave the
   * pin where the phone happened to be and type an address 70km away, and the
   * place is recorded at your feet: a playground in Eskilstuna filed 18 metres
   * from a gym in Norsborg, showing as "10 m away" to everyone nearby. The
   * Directions button still worked, because that one uses the address, which
   * is exactly why the mistake is invisible until someone searches.
   *
   * Runs on blur rather than per keystroke — a half-typed street geocodes to
   * the wrong place, and the geocoder is a network call.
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
      handlePinChange({ latitude: hit.latitude, longitude: hit.longitude });
    } catch {
      setAddressPinFailed(true);
    } finally {
      setGeocoding(false);
    }
  };

  const selectedCategoryLabel = categories
    .filter((c) => categoryIds.includes(c.id))
    .map((c) => categoryLabel(t, c.slug, c.name))
    .join(', ');
  const hasOtherCategory = categories.some((c) => categoryIds.includes(c.id) && c.slug === 'other');

  // Already-picked categories stay visible while searching, so a narrow query
  // can't hide a selection and make it look like it was lost.
  const trimmedCategoryQuery = categoryQuery.trim().toLowerCase();
  const visibleCategories = trimmedCategoryQuery
    ? categories.filter(
        (c) =>
          categoryLabel(t, c.slug, c.name).toLowerCase().includes(trimmedCategoryQuery) ||
          categoryIds.includes(c.id)
      )
    : categories;

  const toggleCategory = (categoryId: string) => {
    setCategoryIds((current) =>
      current.includes(categoryId) ? current.filter((id) => id !== categoryId) : [...current, categoryId]
    );
  };

  const hasPhoto = photoUris.length > 0;
  // Optional, but has to be an address if given: a contact nobody can reach is
  // worse than no contact at all.
  const emailValid = email.trim() === '' || EMAIL_PATTERN.test(email.trim());
  const otherCategoryValid = !hasOtherCategory || otherCategoryDetail.trim().length > 0;
  let dateError: string | null = null;
  let expiresAtIso: string | null = null;
  let startsAtIso: string | null = null;
  let publishAtIso: string | null = null;

  if (isActivity) {
    /*
     * A date and a time each (redesign, 2026-12-25). The pickers used to be
     * date-only, so both ends were pinned to the edges of the day: a raw Date
     * carries whatever the clock said while the form was open, which is how a
     * festival vanished at 19:12 on its last day (see lib/activity-dates). Now
     * the time is chosen, so it is meant — the event ends when it says, and
     * the reminders (0194) can say when it starts.
     */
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
      } else {
        const daysOut = (startOfLocalDay(end).getTime() - startOfLocalDay(start).getTime()) / (1000 * 60 * 60 * 24);
        if (daysOut > MAX_ACTIVITY_DAYS) {
          dateError = t('addLocation.tooLong', { days: MAX_ACTIVITY_DAYS });
        } else {
          expiresAtIso = end.toISOString();
        }
      }
    }

    if (!dateError && publishDate) {
      if (endDate && startOfLocalDay(publishDate).getTime() > startOfLocalDay(endDate).getTime()) {
        dateError = t('addLocation.publishAfterEnd');
      } else {
        // Start of day: publishing should happen from the beginning of the
        // chosen date, not from whenever the form happened to be open.
        publishAtIso = startOfLocalDay(publishDate).toISOString();
      }
    }
  }

  /*
   * What still stands between this form and Submit, in the words of the
   * owner's doc: "Still missing: photo, name and category". The button stays
   * grey until the list is empty, so it says why instead of just refusing.
   */
  const missing: string[] = [];
  if (!hasPhoto && !photoOptional) missing.push(t('redesign.missPhoto'));
  if (!name.trim()) missing.push(t('redesign.missName'));
  if (!isPrivate && categoryIds.length === 0) missing.push(t('redesign.missCategory'));
  if (isActivity && !(startDate && startTime && endDate && endTime)) missing.push(t('redesign.missDateTime'));
  if (!addressLine1.trim()) missing.push(t('redesign.missStreet'));
  if (!isPrivate && !addingAsOrg) {
    if (visibleAsCreator === null && isOwner === null) missing.push(t('redesign.missBothQuestions'));
    else if (visibleAsCreator === null) missing.push(t('redesign.missCreator'));
    else if (isOwner === null) missing.push(t(isActivity ? 'redesign.missOwnerEvent' : 'redesign.missOwnerPlace'));
  }
  const missingText =
    missing.length > 1 ? `${missing.slice(0, -1).join(', ')} ${t('redesign.and')} ${missing[missing.length - 1]}` : (missing[0] ?? '');

  const canSubmit =
    missing.length === 0 &&
    Boolean(
      pinCoords &&
        emailValid &&
        (isPrivate || otherCategoryValid) &&
        (isPrivate || myOrg === null || asOrg !== null) &&
        (!isActivity || (expiresAtIso && !dateError))
    ) &&
    !submitting;

  const handleSubmit = async () => {
    if (!session || !pinCoords || !canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const address = [addressLine1.trim(), addressLine2.trim()].filter(Boolean).join(', ');
      const locationId =
        createdLocationId.current ??
        (await submitLocation(supabase, {
        kind: isActivity ? 'activity' : 'place',
        name: name.trim(),
        description: description.trim() || null,
        address,
        city: geocodedCity,
        country: geocodedCountry,
        lat: pinCoords.latitude,
        lng: pinCoords.longitude,
        categoryIds: isPrivate ? [] : categoryIds,
        userId: session.user.id,
        phone: isActivity ? null : phone.trim() || null,
        website: website.trim() || null,
        email: email.trim() || null,
        hours: Object.keys(hours).length === 0 ? null : hours,
        hoursNotApplicable: false,
        creatorVisible: isPrivate || visibleAsCreator === true,
        visibility: isPrivate ? 'private' : 'public',
        startsAt: isActivity ? startsAtIso : null,
        publishAt: isActivity ? publishAtIso : null,
        expiresAt: isActivity ? expiresAtIso : null,
        otherCategoryDetail: !isPrivate && hasOtherCategory ? otherCategoryDetail.trim() : null,
        availableSummer: !isPrivate && availableSummer,
        availableWinter: !isPrivate && availableWinter,
        isFree: isPrivate ? null : isFree,
        organisationId: addingAsOrg && myOrg ? myOrg.id : null,
        ...(isPrivate ? { guestsSeeList, guestsCanInvite } : {}),
        }));
      createdLocationId.current = locationId;

      // Resume at the photo that failed rather than re-uploading the ones that
      // already went up (which would attach them to the location twice).
      for (let index = uploadedPhotoCount.current; index < photoUris.length; index += 1) {
        const path = locationPhotoPath(locationId);
        await uploadImageToMedia(path, photoUris[index]);
        await addLocationPhoto(supabase, locationId, session.user.id, path);
        uploadedPhotoCount.current = index + 1;
      }

      // Added as the organisation it is verified already; a claim would only
      // put a pointless request in the admin queue.
      if (isOwner && !isPrivate && !addingAsOrg) {
        // Previously swallowed: the person said they own the place, the claim
        // failed, and they were told everything succeeded. Report it instead —
        // the location itself is already saved, so this isn't fatal.
        try {
          await submitBusinessClaim(supabase, locationId, session.user.id, null);
        } catch (claimError) {
          console.error('Ownership claim failed', claimError);
          setClaimFailed(true);
        }
      }

      setCreatedId(locationId);
      setSubmitted(true);
    } catch (err) {
      console.error(`Failed to submit ${kindKey}`, err);
      setError(
        createdLocationId.current
          ? // Already saved, so a restriction isn't what stopped this — the
            // photos are the only outstanding part.
            t(`addLocation.photoRetry.${kindKey}`)
          : await writeFailureMessage(
              session.user.id,
              t(`addLocation.submitError.${kindKey}`),
              t
            )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const kindTone = isPrivate
    ? { title: resolvedScheme === 'dark' ? '#8FAEE6' : '#34507F', border: '#6A86BB', bg: resolvedScheme === 'dark' ? '#162032' : '#E8EEF8' }
    : isActivity
      ? { title: resolvedScheme === 'dark' ? palette.accent : palette.accentText, border: palette.warnBorder, bg: palette.warnBg }
      : { title: resolvedScheme === 'dark' ? '#C980CB' : '#69316B', border: '#A65FA9', bg: resolvedScheme === 'dark' ? '#261728' : '#F5EAF5' };
  const titleText = t(isPrivate ? 'redesign.addPrivateTitle' : isActivity ? 'redesign.addEventTitle' : 'redesign.addPlaceTitle');
  const screenOptions = {
    headerTitle: () => (
      <Text accessibilityRole="header" style={[s.headerTitle, { color: kindTone.title }]}>
        {titleText}
      </Text>
    ),
    headerLeft: () => <HeaderBackButton onPress={onBack} />,
    // A half-filled form should not be dismissable by a stray swipe.
    gestureEnabled: !hasStarted,
  };

  if (submitted) {
    return (
      <View style={[s.screen, { backgroundColor: palette.background }]}>
        <Stack.Screen options={screenOptions} />
        <SafeAreaView style={s.screen} edges={['bottom']}>
          <View style={s.confirmation}>
            <Text style={[s.confirmTitle, { color: palette.text }]}>{t('addLocation.thanks')}</Text>
            <Text style={[s.body, s.center, { color: palette.textMuted }]}>
              {/* There is no approval queue: the insert policy requires
                  status = 'active', and the read policy shows an active,
                  published location straight away. Saying it was "submitted
                  for review" and would "go live once approved" contradicted
                  both the database and the disclaimer on the form itself, and
                  left people waiting for an email that was never coming. */}
              {isPrivate
                ? t('redesign.privateCreated')
                : publishAtIso
                  ? t(`addLocation.scheduled.${kindKey}`, { date: new Date(publishAtIso).toLocaleDateString() })
                  : t(`addLocation.liveNow.${kindKey}`)}
            </Text>
            {claimFailed && (
              <Text style={[s.body, s.center, { color: palette.dangerText }]}>{t(`addLocation.claimFailed.${kindKey}`)}</Text>
            )}
            <View style={{ alignSelf: 'stretch' }}>
              {isPrivate && createdId ? (
                // Straight to the event, where Invite is: inviting is the
                // whole point of having made it.
                <SheetButton
                  label={t('redesign.invitePeople')}
                  onPress={() => router.replace({ pathname: '/location/[id]', params: { id: createdId } })}
                />
              ) : (
                <SheetButton label={t('form.done')} onPress={() => router.back()} />
              )}
            </View>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  const moreSummary = moreOpen
    ? t('redesign.canSkipAll')
    : t(isPrivate ? 'redesign.moreSummaryPrivate' : isActivity ? 'redesign.moreSummaryEvent' : 'redesign.moreSummaryPlace');

  return (
    <View style={[s.screen, { backgroundColor: palette.background }]}>
      <Stack.Screen options={screenOptions} />
      <SafeAreaView style={s.screen} edges={['bottom']}>
        <ScrollView contentContainerStyle={s.content} scrollEnabled={!mapTouched} keyboardShouldPersistTaps="handled">
          <View style={[s.kindBox, { borderColor: kindTone.border, backgroundColor: kindTone.bg }]}>
            <Text style={[s.kindText, { color: palette.text }]}>
              {t(isPrivate ? 'redesign.kindPrivate' : isActivity ? 'redesign.kindEvent' : 'redesign.kindPlace')}
            </Text>
          </View>

          {/* Asked first, because it changes the questions further down
              (0182): as the organisation it is verified at once. */}
          {!isPrivate && myOrg && (
            <View accessibilityRole="radiogroup" accessibilityLabel={t('redesign.addItAs')} style={s.group}>
              <Text style={[s.label, { color: palette.text }]}>{t('redesign.addItAs')}</Text>
              <RadioCard
                title={myOrg.name}
                subtitle={t('redesign.organisation')}
                on={asOrg === true}
                onPress={() => setAsOrg(true)}
                tile={
                  <View style={[s.orgTile, { backgroundColor: palette.teal }]}>
                    <VerifiedIcon color="#FFFFFF" size={22} />
                  </View>
                }
              />
              <RadioCard
                title={myName ?? t('guests.you')}
                subtitle={t('redesign.yourself')}
                on={asOrg === false}
                onPress={() => setAsOrg(false)}
                tile={<LetterTile name={myName ?? '?'} id={session?.user.id ?? 'me'} size={42} />}
              />
            </View>
          )}

          {/* The photo rules sit on the label above the picker, not below it:
              after the photo is chosen is too late to be told what may not be
              chosen. */}
          <Field label={photoOptional ? t('form.picturesAdmin') : t('redesign.photos')} help={t('common.photoRights')}>
            <PhotoPicker uris={photoUris} onChange={setPhotoUris} />
          </Field>

          <Field label={t('redesign.name')}>
            <Input value={name} onChangeText={setName} placeholder={t('redesign.whatIsItCalled')} accessibilityLabel={t('redesign.name')} />
          </Field>

          {/* No category for a private event (owner, 2026-12-17): it is never
              listed or searched, so its type answers nothing. */}
          {!isPrivate && (
            <Field label={t('redesign.category')}>
              <PickButton
                value={selectedCategoryLabel || null}
                placeholder={t('redesign.chooseCategory')}
                onPress={() => setPickerVisible(true)}
                trailing={<ChevronDownIcon color={palette.textMuted} />}
                accessibilityLabel={t('redesign.category')}
              />
              {hasOtherCategory && (
                <Input
                  value={otherCategoryDetail}
                  onChangeText={setOtherCategoryDetail}
                  placeholder={t(`addLocation.whatKind.${kindKey}`)}
                  accessibilityLabel={t(`addLocation.whatKind.${kindKey}`)}
                />
              )}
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
                  // Most events end the day they start; offer it rather than
                  // making the second date a second trip to the picker.
                  if (!endDate) setEndDate(date);
                }}
                onTime={setStartTime}
                minimumDate={openedOn}
              />
              <DateTimeField
                label={t('redesign.ends')}
                date={endDate}
                time={endTime}
                onDate={setEndDate}
                onTime={setEndTime}
                minimumDate={startDate ?? openedOn}
              />
              <Text style={[s.note, { color: palette.textMuted }]}>
                {isPrivate ? t('redesign.whenOverPrivate') : t('redesign.whenOverPublic')}
              </Text>
              {dateError && <Text style={[s.note, { color: palette.dangerText }]}>{dateError}</Text>}
            </View>
          )}

          <Field label={t('redesign.whereIsIt')}>
            {pinCoords ? (
              <View style={s.map}>
                <MapPinPicker
                  latitude={pinCoords.latitude}
                  longitude={pinCoords.longitude}
                  onChange={handlePinChange}
                  onTouchingChange={setMapTouched}
                />
              </View>
            ) : (
              <View style={[s.mapLoading, { backgroundColor: palette.surface }]}>
                <Text style={[s.note, { color: palette.textMuted }]}>{t('form.findingLocation')}</Text>
              </View>
            )}
            <Text style={[s.small, { color: palette.textMuted }]}>{t('redesign.pressMap')}</Text>

            {nearbyExisting.length > 0 && (
              <View style={[s.dupCard, { backgroundColor: palette.noticeBg }]}>
                <Text style={[s.dupTitle, { color: palette.accentText }]}>{t('addLocation.alreadyHere')}</Text>
                <Text style={[s.small, { color: palette.text }]}>{t('addLocation.alreadyHereBody')}</Text>
                {nearbyExisting.map((existing) => (
                  <Pressable
                    key={existing.id}
                    style={s.dupRow}
                    accessibilityRole="link"
                    onPress={() => router.push({ pathname: '/location/[id]', params: { id: existing.id } })}>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.dupName, { color: palette.text }]} numberOfLines={1}>
                        {existing.name}
                      </Text>
                      <Text style={[s.small, { color: palette.textMuted }]} numberOfLines={1}>
                        {existing.category_label ? categoryLabelFromName(t, existing.category_label) : t('form.otherCategory')} ·{' '}
                        {t('addLocation.metresAway', { metres: Math.round(existing.distance_m) })}
                      </Text>
                    </View>
                    <ChevronRightIcon color={palette.textMuted} size={16} />
                  </Pressable>
                ))}
              </View>
            )}

            <Input
              value={addressLine1}
              onChangeText={(text) => {
                // Emptied means unedited — see the flags' declaration.
                addressLine1Edited.current = text.trim().length > 0;
                setAddressPinFailed(false);
                setAddressLine1(text);
              }}
              onBlur={handleAddressBlur}
              placeholder={geocoding ? t('form.lookingUpAddress') : t('redesign.street')}
              accessibilityLabel={t('redesign.street')}
            />
            <Input
              value={addressLine2}
              onChangeText={(text) => {
                addressLine2Edited.current = text.trim().length > 0;
                setAddressPinFailed(false);
                setAddressLine2(text);
              }}
              onBlur={handleAddressBlur}
              placeholder={geocoding ? t('form.lookingUpAddress') : t('redesign.postcode')}
              accessibilityLabel={t('redesign.postcode')}
            />
            {/* Silence here would be the dangerous outcome: the pin stays where
                the phone is, the place is saved at your feet, and nothing looks
                wrong until someone searches nearby and finds it. */}
            {addressPinFailed && <Text style={[s.small, { color: palette.dangerText }]}>{t('addLocation.geocodeFailed')}</Text>}
          </Field>

          <Fold title={t('redesign.addMoreDetails')} subtitle={moreSummary} open={moreOpen} onToggle={() => setMoreOpen((v) => !v)}>
            {/* Season is two independent facts — a slope can be both — while
                free/paid is one choice, so tapping the chosen one again clears
                it back to "not said". Neither for a private event: both exist
                for search, and it never appears there. */}
            {!isPrivate && (
              <View style={s.twoCols}>
                <View accessibilityRole="radiogroup" accessibilityLabel={t('redesign.season')} style={[s.group, { flex: 1, gap: 9 }]}>
                  <Text style={[s.label, { color: palette.text }]}>{t('redesign.season')}</Text>
                  <View style={s.pills}>
                    <Pill label={t('search.summer')} on={availableSummer} onPress={() => setAvailableSummer((v) => !v)} />
                    <Pill label={t('search.winter')} on={availableWinter} onPress={() => setAvailableWinter((v) => !v)} />
                  </View>
                </View>
                <View accessibilityRole="radiogroup" accessibilityLabel={t('redesign.price')} style={[s.group, { flex: 1, gap: 9 }]}>
                  <Text style={[s.label, { color: palette.text }]}>{t('redesign.price')}</Text>
                  <View style={s.pills}>
                    <Pill label={t('search.free')} on={isFree === true} onPress={() => setIsFree((v) => (v === true ? null : true))} />
                    <Pill label={t('search.paid')} on={isFree === false} onPress={() => setIsFree((v) => (v === false ? null : false))} />
                  </View>
                </View>
              </View>
            )}

            <Field label={t('redesign.moreInformation')}>
              <Input
                value={description}
                onChangeText={setDescription}
                multiline
                placeholder={t('redesign.somethingGoodToKnow')}
                accessibilityLabel={t('redesign.moreInformation')}
              />
            </Field>

            {/* "This place has no set opening hours" used to sit here. Open 24/7
                is now a box in the editor, and blank means nobody has said. */}
            <Field label={isActivity ? t('redesign.hoursEachDay') : t('redesign.openingHours')}>
              <OpeningHoursEditor hours={hours} onChange={setHours} />
            </Field>

            {!isActivity && (
              <>
                <Field label={t('redesign.website')}>
                  <Input value={website} onChangeText={setWebsite} placeholder="www" autoCapitalize="none" keyboardType="url" accessibilityLabel={t('redesign.website')} />
                </Field>
                <Field label={t('redesign.phoneNumber')}>
                  <Input value={phone} onChangeText={setPhone} placeholder={t('redesign.number')} keyboardType="phone-pad" accessibilityLabel={t('redesign.phoneNumber')} />
                </Field>
              </>
            )}

            <Field label={t('redesign.contactEmail')}>
              <Input
                value={email}
                onChangeText={setEmail}
                placeholder="name@mail.com"
                autoCapitalize="none"
                keyboardType="email-address"
                accessibilityLabel={t('redesign.contactEmail')}
              />
              {/* A contact nobody can reach is worse than none, so this blocks Submit; say why. */}
              {!emailValid && <Text style={[s.small, { color: palette.dangerText }]}>{t('form.emailInvalid')}</Text>}
            </Field>

            {isActivity && (
              <Field label={t('redesign.website')}>
                <Input value={website} onChangeText={setWebsite} placeholder="www" autoCapitalize="none" keyboardType="url" accessibilityLabel={t('redesign.website')} />
              </Field>
            )}

            {isActivity && !isPrivate && (
              <DateOnlyField
                label={t('redesign.publishOn')}
                value={publishDate}
                onChange={setPublishDate}
                placeholder={t('redesign.straightAway')}
                minimumDate={openedOn}
                help={t('addLocation.publishDateHint')}
              />
            )}
          </Fold>

          {/* The host's two guest switches, asked here too so they need not
              go looking for them in Edit afterwards. */}
          {isPrivate && (
            <View style={s.group}>
              <Text style={[s.label, { color: palette.text }]}>{t('redesign.guests')}</Text>
              <SwitchRow
                label={t('redesign.guestsSeeOthers')}
                detail={guestsSeeList ? t('redesign.guestsSeeOthersOn') : t('redesign.guestsSeeOthersOff')}
                value={guestsSeeList}
                onChange={setGuestsSeeList}
              />
              <SwitchRow
                label={t('redesign.guestsCanInviteLabel')}
                detail={guestsCanInvite ? t('redesign.guestsCanInviteOn') : t('redesign.guestsCanInviteOff')}
                value={guestsCanInvite}
                onChange={setGuestsCanInvite}
              />
            </View>
          )}

          {/* Neither is asked for a private event: guests must see who invited
              them, and Admins cannot see an unreported private event to verify
              one (0167). Nor as the organisation, which is verified already. */}
          {!isPrivate && !addingAsOrg && (
            <>
              <YesNo label={t('redesign.showAsCreator')} value={visibleAsCreator} onChange={setVisibleAsCreator} />
              <YesNo label={t(isActivity ? 'redesign.ownTheEvent' : 'redesign.ownThePlace')} value={isOwner} onChange={setIsOwner} />
            </>
          )}

          <View style={s.footer}>
            {error && <Text style={[s.body, { color: palette.dangerText, alignSelf: 'stretch' }]}>{error}</Text>}
            {missing.length > 0 && (
              <Text accessibilityLiveRegion="polite" style={[s.body, { color: palette.textMuted, alignSelf: 'stretch' }]}>
                {t('redesign.stillMissing')} <Text style={{ color: palette.text, fontFamily: Fonts.semibold }}>{missingText}</Text>
              </Text>
            )}
            <View style={{ alignSelf: 'stretch' }}>
              <SheetButton
                label={
                  submitting
                    ? t('addLocation.submitting')
                    : t(isPrivate ? 'redesign.createPrivate' : isActivity ? 'redesign.submitEvent' : 'redesign.submitPlace')
                }
                enabled={canSubmit}
                onPress={handleSubmit}
              />
            </View>
            {/* Under the button, so it is read after deciding rather than skipped before. */}
            <Pressable
              onPress={() => setRulesOpen((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ expanded: rulesOpen }}
              style={s.rules}>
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

      <Sheet visible={pickerVisible} onClose={() => setPickerVisible(false)} title={t('redesign.category')} form>
        <View style={{ gap: 10 }}>
          <Input
            value={categoryQuery}
            onChangeText={setCategoryQuery}
            placeholder={t('form.searchCategories')}
            accessibilityLabel={t('form.searchCategories')}
            autoCorrect={false}
            autoCapitalize="none"
          />
          {categoriesFailed && categories.length === 0 ? (
            <Text style={[s.body, { color: palette.textMuted }]}>{t('common.somethingWentWrong')}</Text>
          ) : visibleCategories.length === 0 ? (
            <Text style={[s.body, { color: palette.textMuted }]}>{t('form.noCategoriesMatch')}</Text>
          ) : (
            visibleCategories.map((category) => {
              const picked = categoryIds.includes(category.id);
              return (
                <Pressable
                  key={category.id}
                  onPress={() => toggleCategory(category.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: picked }}
                  style={[s.catRow, { borderTopColor: palette.hairline }]}>
                  <View style={[s.catDot, { backgroundColor: categoryTint(category.slug) }]} />
                  <Text style={[s.catName, { color: palette.text, fontFamily: picked ? Fonts.semibold : Fonts.regular }]}>
                    {categoryLabel(t, category.slug, category.name)}
                  </Text>
                  {picked ? <CheckIcon color={palette.tealBright} size={20} /> : null}
                </Pressable>
              );
            })
          )}
          <SheetButton label={t('form.done')} onPress={() => setPickerVisible(false)} />
        </View>
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingTop: 10, paddingHorizontal: 16, paddingBottom: 32, gap: 24 },
  headerTitle: { fontSize: 20, fontFamily: Fonts.bold, letterSpacing: -0.3 },
  kindBox: { minHeight: 52, borderRadius: 15, borderWidth: 1.5, paddingVertical: 13, paddingHorizontal: 14, justifyContent: 'center' },
  kindText: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.bold },
  group: { gap: 14 },
  label: { fontSize: 15, lineHeight: 20, fontFamily: Fonts.semibold },
  body: { fontSize: 15, lineHeight: 21, fontFamily: Fonts.regular },
  small: { fontSize: 13, lineHeight: 19, fontFamily: Fonts.regular },
  note: { fontSize: 14, lineHeight: 20, fontFamily: Fonts.regular },
  center: { textAlign: 'center' },
  orgTile: { width: 42, height: 42, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  map: { height: 200, borderRadius: 17, overflow: 'hidden' },
  mapLoading: { height: 200, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  dupCard: { borderRadius: 15, padding: 14, gap: 8 },
  dupTitle: { fontSize: 15, fontFamily: Fonts.bold },
  dupRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  dupName: { fontSize: 15, fontFamily: Fonts.semibold },
  twoCols: { flexDirection: 'row', gap: 14 },
  pills: { flexDirection: 'row', gap: 7 },
  footer: { alignItems: 'center', gap: 12 },
  rules: { minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 7 },
  rulesText: { fontSize: 14, fontFamily: Fonts.medium },
  catRow: { minHeight: 52, borderTopWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  catDot: { width: 14, height: 14, borderRadius: 7 },
  catName: { flex: 1, fontSize: 16 },
  confirmation: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 14 },
  confirmTitle: { fontSize: 24, lineHeight: 30, fontFamily: Fonts.bold, textAlign: 'center' },
});
