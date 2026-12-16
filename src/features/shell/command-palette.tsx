"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, LogOut, MoonIcon, RotateCcw, SunIcon, UserPlus } from "lucide-react";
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
import { DOCS_URL, NAV_ITEMS } from "./nav";
import { useShell } from "./shell-context";

/**
 * ⌘K palette: jump to any section and run shell actions. Lead and company
 * search joins here once lead pages exist (M5).
 */
export function CommandPalette({ isDemo, isAnonymous }: { isDemo: boolean; isAnonymous: boolean }) {
  const router = useRouter();
  const { paletteOpen, setPaletteOpen, setResetDialogOpen } = useShell();
  const { resolvedTheme, setTheme } = useTheme();
  const [, startTransition] = useTransition();

  function run(action: () => void) {
    setPaletteOpen(false);
    action();
  }

  return (
    <CommandDialog
      open={paletteOpen}
      onOpenChange={setPaletteOpen}
      title="Search or jump to"
      description="Go to a section or run an action"
    >
      <Command>
        <CommandInput placeholder="Search pages and actions…" />
        <CommandList>
          <CommandEmpty>No matching pages or actions.</CommandEmpty>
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
