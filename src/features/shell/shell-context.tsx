"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import { NAV_ITEMS } from "./nav";

type ShellState = {
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  resetDialogOpen: boolean;
  setResetDialogOpen: (open: boolean) => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
};

const ShellContext = createContext<ShellState | null>(null);

export function useShell(): ShellState {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell must be used inside <ShellProvider>");
  return value;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/**
 * Shell-wide UI state and keyboard shortcuts:
 * ⌘K / Ctrl+K toggles the command palette, "/" opens it, and "g" followed by
 * a letter jumps to a section (g l → Leads). Letters are listed in NAV_ITEMS.
 */
export function ShellProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const pendingG = useRef<number | null>(null);

  const clearG = useCallback(() => {
    if (pendingG.current !== null) window.clearTimeout(pendingG.current);
    pendingG.current = null;
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      if (key === "k" && (event.metaKey || event.ctrlKey) && !event.altKey) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
      if (document.querySelector("[role=dialog]")) return;

      if (pendingG.current !== null) {
        clearG();
        const item = NAV_ITEMS.find((i) => i.shortcut === key);
        if (item) {
          event.preventDefault();
          router.push(item.href);
        }
        return;
      }
      if (key === "g") {
        pendingG.current = window.setTimeout(clearG, 1200);
      } else if (key === "/") {
        event.preventDefault();
        setPaletteOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      clearG();
    };
  }, [router, clearG]);

  const value = useMemo(
    () => ({
      paletteOpen,
      setPaletteOpen,
      resetDialogOpen,
      setResetDialogOpen,
      mobileNavOpen,
      setMobileNavOpen,
    }),
    [paletteOpen, resetDialogOpen, mobileNavOpen],
  );
  return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}
