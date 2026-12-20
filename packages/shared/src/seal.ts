import type { PublicMark } from "./api/profile";

/*
 * The seal on a person's picture (owner, 2026-12-19): drawn once here, as plain
 * shapes, so the app (react-native-svg) and the website (inline SVG) draw the
 * same thing. No React and no DOM, like everything in this package.
 *
 * Two seals, one frame. Both are a round tile with a gold rim on a 24-unit grid.
 *   - ambassador: a compass needle, gold to the north. Not the LocaStar logo on
 *     purpose: the owner did not want an Ambassador mistaken for staff.
 *   - staff: the LocaStar mark itself, for admins, who are LocaStar's own people.
 *
 * The gold ring goes around every picture that has a seal, small ones included
 * (owner, 2026-12-20: it was first kept to large pictures, and the reviews
 * looked unfinished without it). Small pictures get a slimmer one.
 */
export const SEAL_VIEWBOX = "0 0 24 24";
export const SEAL_GOLD = "#E8A93B";

/** From this size up (px or pt) the ring is the wide one with more air. */
export const SEAL_RING_WIDE_FROM = 72;

/** How big the seal is beside a picture of a given size. */
export function sealSizeFor(avatarSize: number): number {
  return Math.round(Math.min(32, Math.max(16, avatarSize * 0.42)));
}

export type SealShape =
  | { kind: "circle"; cx: number; cy: number; r: number; fill: string; stroke?: string; strokeWidth?: number }
  | { kind: "path"; d: string; fill: string };

const RIM = { stroke: SEAL_GOLD, strokeWidth: 1.6 };

export const AMBASSADOR_SEAL: SealShape[] = [
  { kind: "circle", cx: 12, cy: 12, r: 11, fill: "#0F3A42", ...RIM },
  { kind: "path", d: "M12 4.2 15 12H9z", fill: SEAL_GOLD },
  { kind: "path", d: "M12 19.8 15 12H9z", fill: "#CFD8D6" },
  { kind: "circle", cx: 12, cy: 12, r: 1.3, fill: "#0F3A42" },
];

export const STAFF_SEAL_TILE: SealShape = { kind: "circle", cx: 12, cy: 12, r: 11, fill: "#125F6F", ...RIM };

/*
 * The LocaStar mark, the same path data as apps/mobile/src/components/
 * locastar-logo.tsx and apps/web/public/favicon.svg, placed inside the tile:
 * the logo's own transform into its 200-unit tile, then that tile shrunk to
 * fit the 22-unit circle. The stroke is heavier than the logo's own (24.5) so
 * it does not vanish at 16px.
 */
export const STAFF_LOGO = {
  transform: "translate(12 12) scale(0.085) translate(-100 -100) translate(23.86 13.94) scale(0.2794)",
  stroke: "#F4F6F5",
  strokeWidth: 40,
  paths: [
    "M 49 48 L 49 566 L 261 566",
    "M 131 360 L 131 480 L 201 480",
    "M 466 332 A 182 192 0 1 0 163 325 L 313 568 L 418 412",
    "M 355 248 L 423 200 L 341 180 L 311 118 L 283 180 L 203 200 L 277 238 L 250 332 L 312 272 L 452 383 C 472 398 492 420 494 450 C 497 490 480 520 450 542 C 425 560 400 568 378 568",
  ],
};

/** The whole seal as an SVG string, for the website and for email. */
export function sealSvg(mark: PublicMark, size: number, attrs = ""): string {
  const shape = (s: SealShape) =>
    s.kind === "circle"
      ? `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r}" fill="${s.fill}"${
          s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.strokeWidth}"` : ""
        }/>`
      : `<path d="${s.d}" fill="${s.fill}"/>`;
  const body =
    mark === "ambassador"
      ? AMBASSADOR_SEAL.map(shape).join("")
      : shape(STAFF_SEAL_TILE) +
        `<g transform="${STAFF_LOGO.transform}" fill="none" stroke="${STAFF_LOGO.stroke}" stroke-width="${STAFF_LOGO.strokeWidth}" stroke-linecap="round" stroke-miterlimit="6">` +
        STAFF_LOGO.paths.map((d) => `<path d="${d}"/>`).join("") +
        `</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SEAL_VIEWBOX}" width="${size}" height="${size}" ${attrs}>${body}</svg>`;
}
