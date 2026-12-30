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
  return { street: parts.join(', ') || null, town: townCase(town ?? foundTown) };
}

/*
 * Some imported towns are stored in capitals ("SKÄRHOLMEN"). Shown as a name
 * is written — Skärholmen, Upplands-Bro, Lilla Edet — until the town-name
 * clean-up fixes the data itself (owner, 2026-12-30). A name that already has
 * small letters is left exactly as it is.
 */
export function townCase(town: string | null | undefined): string | null {
  const t = town?.trim();
  if (!t) return null;
  if (t !== t.toLocaleUpperCase('sv') || !/\p{L}{2}/u.test(t)) return t;
  return t.toLocaleLowerCase('sv').replace(/(^|[\s-])(\p{L})/gu, (m, sep, ch) => sep + ch.toLocaleUpperCase('sv'));
}

/*
 * The address line on a place page. Many imports end their address with the
 * municipality where the post town belongs ("Brunnavägen, 145 67 Botkyrka"),
 * so once a place has its own town (SCB towns, 2026-12-30) the page said
 * Botkyrka while every card said Norsborg (owner). Then the street and the
 * place's town are shown instead, without the postcode: "145 70 Fittja" would
 * be a postal address that does not exist. An address with a real post town
 * ("Dialoggatan 2, 141 75 Flemingsberg") is shown exactly as stored.
 */
export function placeAddress(
  address: string | null | undefined,
  city: string | null | undefined,
  kommunName: string | null | undefined
): string | null {
  const raw = address?.trim() || null;
  if (!raw || !city?.trim() || !kommunName) return raw;
  const same = (a: string, b: string) => a.localeCompare(b, 'sv', { sensitivity: 'base' }) === 0;
  const parts = raw.split(',').map((part) => part.trim());
  const last = parts[parts.length - 1] ?? '';
  const lastTown = POSTCODE_TOWN.exec(last)?.[1]?.trim() ?? (POSTCODE_ONLY.test(last) ? null : last);
  if (!lastTown || !same(lastTown, kommunName) || same(city.trim(), kommunName)) return raw;
  const { street } = streetAndTown(raw, kommunName);
  return [street, townCase(city)].filter(Boolean).join(', ') || raw;
}
