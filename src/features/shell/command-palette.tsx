"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, LogOut, MoonIcon, RotateCcw, SunIcon, User, UserPlus } from "lucide-react";
import { toast } from "sonner";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useTheme } from "@/components/theme/use-theme";
import { signOutAction } from "@/app/(auth)/actions";
import { exitDemoAction } from "@/app/app/actions";
import { searchLeadsAction } from "@/app/app/leads/actions";
import { DOCS_URL, NAV_ITEMS } from "./nav";
import { useShell } from "./shell-context";

type LeadHit = { id: string; fullName: string; email: string; company: string | null };

/** Debounced server-side lead search (name, email or company). */
function useLeadSearch(term: string, enabled: boolean): LeadHit[] {
  const [hits, setHits] = useState<{ term: string; leads: LeadHit[] }>({ term: "", leads: [] });
  const q = term.trim();
  useEffect(() => {
    if (!enabled || q.length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const leads = await searchLeadsAction(q);
      if (!cancelled) setHits({ term: q, leads });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, enabled]);
  return enabled && q.length >= 2 && hits.term === q ? hits.leads : [];
}

/** ⌘K palette: jump to any section, find a lead, run shell actions. */
export function CommandPalette({ isDemo, isAnonymous }: { isDemo: boolean; isAnonymous: boolean }) {
  const router = useRouter();
  const { paletteOpen, setPaletteOpen, setResetDialogOpen } = useShell();
  const { resolvedTheme, setTheme } = useTheme();
  const [, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const leads = useLeadSearch(search, paletteOpen);

  function run(action: () => void) {
    setPaletteOpen(false);
    setSearch("");
    action();
  }

  return (
    <CommandDialog
      open={paletteOpen}
      onOpenChange={(open) => {
        setPaletteOpen(open);
        if (!open) setSearch("");
      }}
      title="Search or jump to"
      description="Go to a section or run an action"
    >
      <Command>
        <CommandInput
          placeholder="Search leads, pages and actions…"
          value={search}
          onValueChange={setSearch}
        />
        <CommandList>
          <CommandEmpty>No matching leads, pages or actions.</CommandEmpty>
          {leads.length ? (
            <>
              <CommandGroup heading="Leads">
                {leads.map((lead) => (
                  <CommandItem
                    key={lead.id}
                    // Server results already match; include the query so cmdk keeps them.
                    value={`${search} ${lead.fullName} ${lead.email} ${lead.id}`}
                    onSelect={() => run(() => router.push(`/app/leads/${lead.id}`))}
                  >
                    <User aria-hidden />
                    <span className="truncate">{lead.fullName}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {lead.company ?? lead.email}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
            </>
          ) : null}
          <CommandGroup heading="Go to">
            {NAV_ITEMS.map(({ href, label, icon: Icon, shortcut, description }) => (
              <CommandItem
                key={href}
                value={`${label} ${description}`}
                onSelect={() => run(() => router.push(href))}
              >
                <Icon aria-hidden />
                {label}
                <CommandShortcut>G {shortcut.toUpperCase()}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Actions">
            <CommandItem
              value="Toggle theme dark light mode"
              onSelect={() => run(() => setTheme(resolvedTheme === "dark" ? "light" : "dark"))}
            >
              {resolvedTheme === "dark" ? <SunIcon aria-hidden /> : <MoonIcon aria-hidden />}
              Switch to {resolvedTheme === "dark" ? "light" : "dark"} theme
            </CommandItem>
            <CommandItem
              value="Open documentation readme"
              onSelect={() => run(() => window.open(DOCS_URL, "_blank", "noopener,noreferrer"))}
            >
              <BookOpen aria-hidden />
              Open documentation
            </CommandItem>
            {isDemo ? (
              <CommandItem
                value="Reset demo data sample"
                onSelect={() => run(() => setResetDialogOpen(true))}
              >
                <RotateCcw aria-hidden />
                Reset demo data
              </CommandItem>
            ) : null}
            {isAnonymous ? (
              <>
                <CommandItem
                  value="Create an account sign up"
                  onSelect={() => run(() => router.push("/sign-up"))}
                >
                  <UserPlus aria-hidden />
                  Create an account
                </CommandItem>
                <CommandItem
                  value="Exit demo leave sign out"
                  onSelect={() =>
                    run(() =>
                      startTransition(async () => {
                        const result = await exitDemoAction();
                        if (result && !result.ok) toast.error(result.message);
                      }),
                    )
                  }
                >
                  <LogOut aria-hidden />
                  Exit demo
                </CommandItem>
              </>
            ) : (
              <CommandItem
                value="Sign out log out"
                onSelect={() => run(() => startTransition(() => signOutAction()))}
              >
                <LogOut aria-hidden />
                Sign out
              </CommandItem>
            )}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
