import type { LeadFormTheme } from "./fields";

const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");

/** The form's own page: share it as a link, or frame it. */
export function leadFormUrl(siteUrl: string, publicKey: string): string {
  return `${base(siteUrl)}/forms/${publicKey}`;
}

/**
 * Code to paste into any site: the form in a frame, plus a small script from
 * this app that sizes the frame to the form (without it the frame keeps the
 * fixed height). Nothing secret is in it: only the public form address.
 */
export function leadFormEmbedCode(
  siteUrl: string,
  publicKey: string,
  title: string,
  theme: LeadFormTheme = "light",
): string {
  const escape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const src = `${leadFormUrl(siteUrl, publicKey)}?embed=1`;
  return [
    `<iframe src="${src}" title="${escape(title)}" loading="lazy"`,
    `  style="width:100%;max-width:560px;height:640px;border:0;${theme === "dark" ? "color-scheme:dark;" : ""}"></iframe>`,
    `<script src="${base(siteUrl)}/embed/lead-form.js" async></script>`,
  ].join("\n");
}
