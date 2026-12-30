/*
 * A card shows the street on one line and the town on the next (owner,
 * 2026-12-30). The stored address is usually what OpenStreetMap or the
 * geocoder gave — "Finngatan 2, 824 71 Hudiksvall" — so the town was printed
 * twice and the postcode once, and a place with only "449 51 Ale" showed
 * "449 51 Ale" above "Ale".
 *
 * This only reads; the stored address stays whole for the place page and
 * for directions.
 */
const POSTCODE_ONLY = /^\d{3}\s?\d{2}$/;
// "582 54 Linköping", and "141 32Huddinge" (stored without the space).
const POSTCODE_TOWN = /^\d{3}\s?\d{2}\s*(\D.*)$/;

export function streetAndTown(address: string | null | undefined, city: string | null | undefined): { street: string | null; town: string | null } {
  const town = city?.trim() || null;
  let foundTown: string | null = null;
  const same = (a: string, b: string | null) => b !== null && a.localeCompare(b, 'sv', { sensitivity: 'base' }) === 0;
  const parts = (address ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => {
      if (!part || POSTCODE_ONLY.test(part)) return false;
      const m = POSTCODE_TOWN.exec(part);
      if (m) {
        foundTown ??= m[1].trim();
        return false;
      }
      return !same(part, town);
    });
  return { street: parts.join(', ') || null, town: town ?? foundTown };
}
