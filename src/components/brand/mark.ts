/**
 * Geometry of the LeadPilot AI mark — the single source for the React logo
 * components and for the generated static assets (scripts/generate-brand-assets.mts).
 *
 * Concept: a faceted navigation arrow (direction, piloting, forward progress)
 * pulling a trail of three dots that grow as they approach it — leads turning
 * into opportunities. The two facets read as a folded, "intelligent" form.
 */
import { BRAND_HEX } from "../../lib/design/brand-colors.ts";

export const MARK_VIEWBOX = "0 0 32 32";
export const TILE_RADIUS = 7;

/** Upper facet of the arrow (fully opaque). */
export const FACET_A = "M24.6 7.4 8.2 13.6 15.4 16.6Z";
/** Lower facet of the arrow (slightly translucent for depth). */
export const FACET_B = "M24.6 7.4 15.4 16.6 18.4 23.8Z";
export const FACET_B_OPACITY = 0.72;

/** Trail dots, from nearest to the arrow to furthest. */
export const TRAIL = [
  { cx: 11.5, cy: 20.5, r: 1.75, opacity: 0.9 },
  { cx: 8.2, cy: 23.8, r: 1.3, opacity: 0.6 },
  { cx: 5.7, cy: 26.3, r: 0.95, opacity: 0.35 },
] as const;

/** Standalone SVG for the app icon (tile + mark). */
export function appIconSvg(size = 32): string {
  const dots = TRAIL.map(
    (d) =>
      `<circle cx="${d.cx}" cy="${d.cy}" r="${d.r}" fill="${BRAND_HEX.onPrimary}" fill-opacity="${d.opacity}"/>`,
  ).join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${MARK_VIEWBOX}">` +
    `<rect width="32" height="32" rx="${TILE_RADIUS}" fill="${BRAND_HEX.primary}"/>` +
    `<path d="${FACET_A}" fill="${BRAND_HEX.onPrimary}"/>` +
    `<path d="${FACET_B}" fill="${BRAND_HEX.onPrimary}" fill-opacity="${FACET_B_OPACITY}"/>` +
    dots +
    `</svg>`
  );
}

/** Standalone SVG wordmark (icon + name) for docs/README; `theme` picks the text ink. */
export function wordmarkSvg(theme: "light" | "dark"): string {
  const ink = theme === "light" ? BRAND_HEX.ink : BRAND_HEX.inkDark;
  const ai = theme === "light" ? BRAND_HEX.ai : BRAND_HEX.aiDark;
  const icon = appIconSvg(32).replace("<svg ", '<svg x="0" y="0" ');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="196" height="32" viewBox="0 0 196 32">` +
    icon +
    `<text x="42" y="22.5" font-family="Geist, Inter, ui-sans-serif, system-ui, sans-serif" font-size="19" font-weight="600" letter-spacing="-0.4" fill="${ink}">LeadPilot` +
    `<tspan dx="5" font-weight="500" fill="${ai}">AI</tspan></text>` +
    `</svg>`
  );
}
