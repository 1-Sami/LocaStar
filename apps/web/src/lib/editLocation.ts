import {
  DAY_KEYS,
  deleteLocationPhoto,
  fetchMyActiveBan,
  setGuestListVisible,
  setGuestsCanInvite,
  setLocationCategories,
  updateLocation,
  type Category,
  type LocationDetail,
} from '@locastar/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { AddFormCopy, EditFormCopy } from '../i18n/addForm';
import { lookupCoordinates, parseCoordinates } from './geocode';
import {
  checkPhotos,
  dateInput,
  dayEnd,
  dayStart,
  EMAIL,
  lookupMessage,
  MAX_EVENT_DAYS,
  PLACE_MAX_PHOTOS,
  readHours,
  stockholmAt,
  uploadPhotos,
} from './locationForm';

/*
 * Editing a place or an event from the website.
 *
 * Same shape as addLocation.ts, and for the same reason: the writes go through
 * the shared functions as the signed-in person, so RLS, the ban check and the
 * guard trigger apply exactly as they do to the app. What a moderator, a verified
 * owner or a creator may actually change is decided in the database (0144) —
 * this form offers the fields, the trigger has the last word, and migration
 * 0142 records what changed on somebody else's place.
 *
 * The pin is the one field that does not simply take what was typed. It moves
 * only when the coordinates box differs from where the place already is, and
 * then the town and country are read back from the new spot rather than left
 * saying the old one.
 */

export type EditOutcome =
  | { ok: true; photosFailed: boolean; movedPin: boolean }
  | { ok: false; error: string; values: Record<string, string>; photosWereSent: boolean };

/** Every text field the form has, for sending back when something is wrong. */
const ECHOED = [
  'name', 'category', 'otherDetail', 'address', 'coords', 'summer', 'winter', 'price',
  'description', 'open247', 'hoursNa', 'closed', 'closedUntil', 'website', 'phone', 'email',
  'startDate', 'endDate', 'publishDate', 'seeList', 'canInvite', 'startTime', 'endTime', 'hoursEach', 'lat', 'lng',
  ...DAY_KEYS.flatMap((d) => [`${d}Open`, `${d}Close`]),
];

/** Five decimals is about a metre: enough to tell "unchanged" from "moved". */
const samePin = (a: { lat: number; lng: number }, lat: number | null, lng: number | null) =>
  lat !== null && lng !== null && a.lat.toFixed(5) === lat.toFixed(5) && a.lng.toFixed(5) === lng.toFixed(5);

export async function editFromForm(args: {
  form: FormData;
  supabase: SupabaseClient;
  userId: string;
  location: LocationDetail;
  categories: Category[];
  copy: AddFormCopy;
  editCopy: EditFormCopy;
  lang: 'en' | 'sv';
  /** The place's own photos now, so the form can take some away (2027 design). */
  currentPhotos?: { id: string; storagePath: string | null }[];
}): Promise<EditOutcome> {
  const { form, supabase, userId, location, categories, copy, editCopy, lang, currentPhotos = [] } = args;

  const values: Record<string, string> = {};
  for (const key of ECHOED) values[key] = String(form.get(key) ?? '').trim();
  // The 2027 hours rows send times even for a day switched off; only the
  // days that are on count (components/v2/HoursEditor.astro).
  if (form.get('hoursV2') === '1') {
    for (const d of DAY_KEYS) {
      if (form.get(`${d}On`) !== '1') values[`${d}Open`] = values[`${d}Close`] = '';
    }
  }

  // Latitude and Longitude are two boxes on the 2027 form.
  if (values.lat && values.lng) values.coords = `${values.lat}, ${values.lng}`;
  const removeIds = new Set(form.getAll('removePhoto').map(String));
  const removing = currentPhotos.filter((p) => removeIds.has(p.id));

  const photos = form.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
  const fail = (error: string): EditOutcome => ({ ok: false, error, values, photosWereSent: photos.length > 0 });

  const isEvent = location.kind === 'activity';
  const isPrivate = location.visibility === 'private';
  const category = categories.find((c) => c.id === values.category);

  if (!values.name) return fail(copy.errName);
  // A private event has no category to edit (owner, 2026-12-17); whatever an
  // older one was created with is left alone.
  if (!isPrivate && !category) return fail(copy.errCategory);
  if (!isPrivate && category?.slug === 'other' && !values.otherDetail) return fail(copy.errOtherDetail);
  if (values.email && !EMAIL.test(values.email)) return fail(copy.errEmail);

  const photoProblem = checkPhotos(photos, copy, Math.max(0, PLACE_MAX_PHOTOS - (currentPhotos.length - removing.length)));
  if (photoProblem) return fail(photoProblem);

  // ---- event dates, the app's rules --------------------------------------
  let startsAt: string | undefined;
  let expiresAt: string | undefined;
  let publishAt: string | undefined;
  if (isEvent) {
    if (!values.startDate || !values.endDate) return fail(copy.errDatesRequired);
    if (values.endDate < values.startDate) return fail(copy.errEndBeforeStart);
    const days = (Date.parse(values.endDate) - Date.parse(values.startDate)) / 86_400_000;
    if (days > MAX_EVENT_DAYS) return fail(copy.errTooLong);
    if (values.publishDate && values.publishDate > values.endDate) return fail(copy.errPublishAfterEnd);
    /*
     * The app stores a start and end TIME (the redesign); this form has date
     * boxes only. A date left as it was keeps the stored moment, time and all —
     * writing the whole day back would wipe "19:00–23:00" every time someone
     * fixed a typo here. A changed date still becomes the whole day.
     */
    startsAt = values.startTime
      ? (stockholmAt(values.startDate, values.startTime) ?? undefined)
      : location.starts_at && values.startDate === dateInput(location.starts_at)
        ? location.starts_at
        : (dayStart(values.startDate) ?? undefined);
    expiresAt = values.endTime
      ? (stockholmAt(values.endDate, values.endTime) ?? undefined)
      : location.expires_at && values.endDate === dateInput(location.expires_at)
        ? location.expires_at
        : (dayEnd(values.endDate) ?? undefined);
    publishAt = values.publishDate ? (dayStart(values.publishDate) ?? undefined) : undefined;
    if (!startsAt || !expiresAt) return fail(copy.errDatesRequired);
    if (Date.parse(expiresAt) <= Date.parse(startsAt)) return fail(copy.errEndBeforeStart);
  }

  // ---- the pin, only if it actually moved ----------------------------------
  let lat: number | undefined;
  let lng: number | undefined;
  let city: string | null | undefined;
  let country: string | null | undefined;
  let movedPin = false;

  if (values.coords) {
    const typed = parseCoordinates(values.coords);
    if (!typed) return fail(copy.errBadCoords);
    if (!samePin(typed, location.lat, location.lng)) {
      const lookup = await lookupCoordinates(values.coords);
      if (!lookup.ok) return fail(lookupMessage(lookup, copy));
      lat = lookup.pin.lat;
      lng = lookup.pin.lng;
      city = lookup.pin.city;
      country = lookup.pin.country;
      movedPin = true;
    }
  }

  // ---- the row ---------------------------------------------------------------
  try {
    await updateLocation(supabase, location.id, {
      name: values.name,
      description: values.description || null,
      address: values.address || null,
      ...(movedPin ? { lat, lng, city, country } : {}),
      website: values.website || null,
      // Offered for the kind it belongs to, and left alone for the other, so
      // editing an event cannot blank a phone number it never showed.
      // Email for both since the 2027 form (as the app); a phone only for places.
      email: values.email || null,
      ...(isEvent ? {} : { phone: values.phone || null }),
      // Hours for events too, as the app sets them. This used to write null
      // for every event, so saving one here wiped hours set in the app.
      hours: isEvent && values.hoursEach !== '1' ? null : readHours(values),
      hoursNotApplicable: isEvent ? false : values.hoursNa === '1',
      // Not offered for a private event (the form hides them, as the app's
      // create form never sets them), so stored as off and unsaid.
      availableSummer: !isPrivate && values.summer === '1',
      availableWinter: !isPrivate && values.winter === '1',
      isFree: isPrivate ? null : values.price === 'free' ? true : values.price === 'paid' ? false : null,
      ...(isEvent ? { startsAt, expiresAt, ...(publishAt ? { publishAt } : {}) } : {}),
      ...(!isPrivate && category ? { otherCategoryDetail: category.slug === 'other' ? values.otherDetail : null } : {}),
      temporarilyClosed: values.closed === '1',
      // A date only means anything while it is shut, so reopening clears it.
      closedUntil: values.closed === '1' ? (values.closedUntil || null) : null,
    });
  } catch (error) {
    console.error('Editing from the website failed', error);
    const ban = await fetchMyActiveBan(supabase, userId).catch(() => null);
    if (ban) {
      return fail(
        ban.expiresAt
          ? copy.errRestrictedUntil.replace('{date}', new Date(ban.expiresAt).toLocaleDateString(lang === 'sv' ? 'sv-SE' : 'en-GB'))
          : copy.errRestricted
      );
    }
    return fail(editCopy.errSave);
  }

  // The category is a row in another table, and only worth touching when it
  // changed: setLocationCategories deletes and re-inserts.
  if (!isPrivate && category && category.slug !== location.category_slug) {
    try {
      await setLocationCategories(supabase, location.id, [category.id]);
    } catch (error) {
      console.error('Re-tagging failed', error);
      return fail(editCopy.errCategorySave);
    }
  }

  // The host's two guest switches (moved here from the event's page,
  // 2026-12-17). Only the host is shown them; the database refuses anyone else.
  if (isPrivate && location.created_by === userId) {
    try {
      await setGuestListVisible(supabase, location.id, values.seeList === '1');
      await setGuestsCanInvite(supabase, location.id, values.canInvite === '1');
    } catch (error) {
      console.error('Saving the guest settings failed', error);
      return fail(editCopy.errSave);
    }
  }

  // Photos taken away: the database decides whose (uploader or staff); one
  // it refuses simply stays.
  let photosFailed = false;
  for (const photo of removing) {
    try {
      await deleteLocationPhoto(supabase, photo.id, photo.storagePath);
    } catch (error) {
      console.error('Removing a photo failed', error);
      photosFailed = true;
    }
  }
  photosFailed = (photos.length > 0 && !(await uploadPhotos(supabase, location.id, userId, photos, isPrivate))) || photosFailed;
  return { ok: true, photosFailed, movedPin };
}
