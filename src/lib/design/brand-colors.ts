/**
 * Brand colors as hex, for the few contexts that cannot read CSS variables:
 * static SVG/PNG assets, <meta name="theme-color">, OG images.
 * Must match the tokens in src/app/globals.css. This file and globals.css are the
 * only places allowed to contain raw hex values (tests/unit/design-tokens-usage.test.ts).
 */
export const BRAND_HEX = {
  primary: "#2563EB",
  onPrimary: "#FFFFFF",
  ink: "#0F172A",
  inkDark: "#E6EBF2",
  ai: "#7C3AED",
  aiDark: "#A78BFA",
  backgroundLight: "#F8FAFC",
  backgroundDark: "#0A0F1A",
} as const;
