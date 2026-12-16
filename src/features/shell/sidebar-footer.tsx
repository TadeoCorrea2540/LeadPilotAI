"use client";

import { BookOpen, ExternalLink } from "lucide-react";
import { DOCS_URL } from "./nav";
import { ThemeSwitch } from "./theme-switch";

export function SidebarFooterLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="grid gap-2">
      <a
        href={DOCS_URL}
        target="_blank"
        rel="noreferrer"
        onClick={onNavigate}
        className="flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium text-sidebar-foreground/80 transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <BookOpen className="size-4 text-muted-foreground" aria-hidden />
        Documentation
        <ExternalLink className="ml-auto size-3.5 text-muted-foreground" aria-hidden />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      <div className="flex items-center justify-between gap-2 px-2.5">
        <span className="text-xs text-muted-foreground">Theme</span>
        <div className="w-28">
          <ThemeSwitch />
        </div>
      </div>
    </div>
  );
}
