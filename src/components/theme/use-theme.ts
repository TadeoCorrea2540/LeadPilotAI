"use client";

import { useCallback, useSyncExternalStore } from "react";
import { isTheme, THEME_STORAGE_KEY, type ResolvedTheme, type Theme } from "./theme-constants";

const CHANGE_EVENT = "lp-theme-change";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function readTheme(): Theme {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isTheme(value) ? value : "system";
  } catch {
    return "system";
  }
}

function resolve(theme: Theme): ResolvedTheme {
  if (theme !== "system") return theme;
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

function apply(theme: Theme) {
  const resolved = resolve(theme);
  const root = document.documentElement;
  // Suppress transitions for one frame so colors switch at once.
  root.classList.add("[&_*]:transition-none!");
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
  requestAnimationFrame(() => root.classList.remove("[&_*]:transition-none!"));
}

function subscribe(onChange: () => void) {
  const media = window.matchMedia(DARK_QUERY);
  const onMedia = () => {
    if (readTheme() === "system") apply("system");
    onChange();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) {
      apply(readTheme());
      onChange();
    }
  };
  media.addEventListener("change", onMedia);
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    media.removeEventListener("change", onMedia);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

// Snapshot encodes both the choice and what it resolves to, as a primitive.
function getSnapshot(): string {
  const theme = readTheme();
  return `${theme}:${resolve(theme)}`;
}
const getServerSnapshot = () => "system:light";

/** Current theme choice and the light/dark value it resolves to. */
export function useTheme() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [theme, resolvedTheme] = snapshot.split(":") as [Theme, ResolvedTheme];

  const setTheme = useCallback((next: Theme) => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage unavailable (private mode): still apply for this page view.
    }
    apply(next);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return { theme, resolvedTheme, setTheme };
}
