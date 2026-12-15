import { THEME_STORAGE_KEY } from "./theme-constants";

/**
 * Applies the saved theme to <html> before first paint (no flash, no hydration error).
 * Rendered from the root layout's <head>; see Next.js guide
 * "preventing-flash-before-hydration". Keep in sync with theme-store.ts.
 */
const script = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)})||"system";var d=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light"}catch(_){}})()`;

export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
