/*
 * The picture for an event with no photo (owner, 2027-01-02: "an event
 * without a photo: show a drawing, like places have, or a calendar icon on
 * the category colour. Everywhere on the site"). Places have drawings per
 * category (packages/shared/src/placeholderImages.ts); event categories have
 * none, so an event without a photo was a big empty box.
 *
 * A calendar drawn in white over the category's colour, as a CSS background:
 * pass the result as the style of the empty picture area.
 */
import { categoryColor } from './format';

const CALENDAR =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.92"><rect x="9" y="13" width="46" height="42" rx="7"/><path d="M9 25h46M21 8v10M43 8v10"/><rect x="18" y="33" width="8" height="7" rx="1.5" fill="#ffffff" stroke="none"/><path d="M31 36.5h15M18 47h28"/></svg>'
  );

/** CSS for an empty event picture: the category colour and a calendar in the middle. */
export function eventPictureStyle(categorySlug: string | null | undefined, size = 56): string {
  return `background-color:${categoryColor(categorySlug ?? null)};background-image:url("${CALENDAR}");background-repeat:no-repeat;background-position:center;background-size:${size}px ${size}px`;
}
