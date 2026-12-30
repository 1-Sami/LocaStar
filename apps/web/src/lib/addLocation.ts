import {
  DAY_KEYS,
  fetchMyActiveBan,
  submitBusinessClaim,
  submitLocation,
  type Category,
} from '@locastar/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { AddFormCopy } from '../i18n/addForm';
import { fetchKommunNameForTown } from '@locastar/shared';
import { lookupAddressWithFallback, lookupCoordinates } from './geocode';
import {
  checkPhotos,
  dayEnd,
  dayStart,
  EMAIL,
  lookupMessage,
  MAX_EVENT_DAYS,
  readHours,
  stockholmAt,
  uploadPhotos,
} from './locationForm';

/*
 * Adding a place or an event from the website.
 *
 * The same writes the app makes — submitLocation, then the photos, then the
 * ownership claim — through the same shared functions, as the signed-in person,
 * so RLS, the ban check (`not is_banned()` on the insert policy) and every
 * trigger apply exactly as they do to the app. Nothing here is trusted that the
 * database would not also check; the validation below exists to explain a
 * refusal before it happens, not to be the only guard.
 *
 * The pin is always looked up here on the server, never taken from the form.
 * The "Check location" preview asks the same question first, and the Worker's
 * cache answers the second asking — so what someone saw is what is saved, and a
 * hand-edited hidden field cannot choose a town.
 */

export type LocationMode = 'address' | 'coords';

export type AddOutcome =
  | {
      ok: true;
      id: string;
      pinnedBy: LocationMode;
      photosFailed: boolean;
      claimFailed: boolean;
      /** False for a private event or one scheduled for later: its page is not
          public yet, and the place page reads as a signed-out visitor. */
      visibleNow: boolean;
      /** A private event: its page, with the guest list, is where the host goes next. */
      isPrivate: boolean;
      /** The publish date as typed (YYYY-MM-DD) when it is still to come. The
          stored instant is Stockholm's midnight in UTC — the evening before. */
      scheduledFor: string | null;
    }
  | { ok: false; error: string; values: Record<string, string>; photosWereSent: boolean };

/** Every text field the form has, for sending back when something is wrong. */
const ECHOED = [
  'kind', 'name', 'category', 'otherDetail', 'locmode', 'street', 'area', 'coords',
  'summer', 'winter', 'price', 'description', 'open247', 'website', 'phone', 'email',
  'startDate', 'endDate', 'publishDate', 'startTime', 'endTime', 'hoursEach', 'postcode', 'town', 'lat', 'lng', 'visibility', 'showCreator', 'isOwner', 'seeList', 'canInvite', 'publishAs',
  ...DAY_KEYS.flatMap((d) => [`${d}Open`, `${d}Close`]),
];

export async function addFromForm(args: {
  form: FormData;
  supabase: SupabaseClient;
  userId: string;
  isModerator: boolean;
  categories: Category[];
  copy: AddFormCopy;
  lang: 'en' | 'sv';
  /** Organisations this person may add places for; empty for most people. */
  organisationIds: string[];
}): Promise<AddOutcome> {
  const { form, supabase, userId, isModerator, categories, copy, lang, organisationIds } = args;

  const values: Record<string, string> = {};
  for (const key of ECHOED) values[key] = String(form.get(key) ?? '').trim();
  // The 2027 hours rows send times even for a day switched off; only the
  // days that are on count (components/v2/HoursEditor.astro).
  if (form.get('hoursV2') === '1') {
    for (const d of DAY_KEYS) {
      if (form.get(`${d}On`) !== '1') values[`${d}Open`] = values[`${d}Close`] = '';
    }
  }

  /*
   * The 2027 form asks for Postcode and Town, and Latitude and Longitude, as
   * separate boxes; the lookup still wants one line of each (geocode.ts).
   */
  if (!values.area && (values.postcode || values.town)) values.area = [values.postcode, values.town].filter(Boolean).join(' ');
  if (!values.coords && values.lat && values.lng) values.coords = `${values.lat}, ${values.lng}`;

  const photos = form.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
  const fail = (error: string): AddOutcome => ({ ok: false, error, values, photosWereSent: photos.length > 0 });

  // 'private' is its own card on the form (2026-12-16): an event, private,
  // with no season, price, owner question or "hide my name".
  const isPrivate = values.kind === 'private';
  const isEvent = values.kind === 'activity' || isPrivate;
  const category = categories.find((c) => c.id === values.category);
  const mode: LocationMode = values.locmode === 'coords' ? 'coords' : 'address';
  // Added as an organisation, the ownership question has its answer already:
  // the place is the organisation's, verified, and nobody needs to claim it.
  const organisationId = !isPrivate && values.publishAs ? values.publishAs : null;

  // ---- what the database would refuse, said first ----------------------
  if (!values.name) return fail(copy.errName);
  // A private event has no category (owner, 2026-12-17): it is never listed
  // or searched, so a type would answer nothing. Ignored if one is sent.
  if (!isPrivate && !category) return fail(copy.errCategory);
  if (!isPrivate && category?.slug === 'other' && !values.otherDetail) return fail(copy.errOtherDetail);
  if (mode === 'address' ? !values.street || !values.area : !values.coords) return fail(copy.errLocation);
  if (organisationId && !organisationIds.includes(organisationId)) return fail(copy.errPublishAs);
  if (
    !isPrivate &&
    (!['yes', 'no'].includes(values.showCreator) || (!organisationId && !['yes', 'no'].includes(values.isOwner)))
  ) {
    return fail(copy.errChoose);
  }
  if (values.email && !EMAIL.test(values.email)) return fail(copy.errEmail);

  if (photos.length === 0 && !isModerator) return fail(copy.errPhoto);
  const photoProblem = checkPhotos(photos, copy);
  if (photoProblem) return fail(photoProblem);

  // ---- event dates, the app's rules --------------------------------------
  let startsAt: string | null = null;
  let expiresAt: string | null = null;
  let publishAt: string | null = null;
  if (isEvent) {
    // A time each since the 2027 form, as in the app (0194 reminders say when
    // it starts); a date alone still means the whole day.
    startsAt = values.startDate ? (values.startTime ? stockholmAt(values.startDate, values.startTime) : dayStart(values.startDate)) : null;
    expiresAt = values.endDate ? (values.endTime ? stockholmAt(values.endDate, values.endTime) : dayEnd(values.endDate)) : null;
    if (!startsAt || !expiresAt) return fail(copy.errDatesRequired);
    if (Date.parse(expiresAt) <= Date.parse(startsAt)) return fail(copy.errEndBeforeStart);
    const days = (Date.parse(values.endDate) - Date.parse(values.startDate)) / 86_400_000;
    if (days > MAX_EVENT_DAYS) return fail(copy.errTooLong);
    if (values.publishDate) {
      if (values.publishDate > values.endDate) return fail(copy.errPublishAfterEnd);
      publishAt = dayStart(values.publishDate);
    }
  }

  // ---- the pin -------------------------------------------------------------
  const lookup = mode === 'address'
      ? await lookupAddressWithFallback(values.street, values.area, (town) => fetchKommunNameForTown(supabase, town))
      : await lookupCoordinates(values.coords);
  if (!lookup.ok) return fail(lookupMessage(lookup, copy));
  const pin = lookup.pin;

  /*
   * The address is what the person typed, as the app stores it: their words
   * rather than the geocoder's. With coordinates there is nothing typed, so it
   * is the street and town around the pin — or nothing, for a spot in a forest.
   */
  const address =
    mode === 'address'
      ? `${values.street}, ${values.area}`
      : [pin.street, pin.area].filter(Boolean).join(', ') || null;

  // ---- the row ---------------------------------------------------------------
  let id: string;
  try {
    id = await submitLocation(supabase, {
      kind: isEvent ? 'activity' : 'place',
      name: values.name,
      description: values.description || null,
      address,
      city: pin.city,
      country: pin.country,
      lat: pin.lat,
      lng: pin.lng,
      categoryIds: !isPrivate && category ? [category.id] : [],
      userId,
      phone: isEvent ? null : values.phone || null,
      website: values.website || null,
      email: values.email || null,
      // Events have hours as well as dates — a festival that runs 10–22 — and
      // the app's form has always asked for them. The website dropped them.
      hours: isEvent && values.hoursEach !== '1' ? null : readHours(values),
      hoursNotApplicable: false,
      creatorVisible: isPrivate || values.showCreator === 'yes',
      visibility: isPrivate ? 'private' : 'public',
      startsAt,
      publishAt,
      expiresAt,
      otherCategoryDetail: !isPrivate && category?.slug === 'other' ? values.otherDetail : null,
      availableSummer: !isPrivate && values.summer === '1',
      availableWinter: !isPrivate && values.winter === '1',
      isFree: isPrivate ? null : values.price === 'free' ? true : values.price === 'paid' ? false : null,
      organisationId,
      ...(isPrivate ? { guestsSeeList: values.seeList === '1', guestsCanInvite: values.canInvite === '1' } : {}),
    });
  } catch (error) {
    console.error('Adding from the website failed', error);
    /*
     * A restricted account is refused by the insert policy with the same bare
     * permission error as anything else, so ask the database whether that is
     * why — the app does the same, and "try again" is untrue for a ban.
     */
    const ban = await fetchMyActiveBan(supabase, userId).catch(() => null);
    if (ban) {
      return fail(
        ban.expiresAt
          ? copy.errRestrictedUntil.replace('{date}', new Date(ban.expiresAt).toLocaleDateString(lang === 'sv' ? 'sv-SE' : 'en-GB'))
          : copy.errRestricted,
      );
    }
    return fail(copy.errSubmit);
  }

  // ---- after the row: photos and the claim ----------------------------------
  // Neither undoes the row if it fails — the place exists either way, and the
  // person is told what is missing rather than being made to start again.
  const photosFailed = !(await uploadPhotos(supabase, id, userId, photos, isPrivate));

  let claimFailed = false;
  if (values.isOwner === 'yes' && !isPrivate && !organisationId) {
    try {
      await submitBusinessClaim(supabase, id, userId, null);
    } catch (error) {
      console.error('Ownership claim failed', error);
      claimFailed = true;
    }
  }

  const scheduledFor = publishAt && Date.parse(publishAt) > Date.now() ? values.publishDate : null;
  const visibleNow = !isPrivate && !scheduledFor;
  return { ok: true, id, pinnedBy: mode, photosFailed, claimFailed, visibleNow, scheduledFor, isPrivate };
}
