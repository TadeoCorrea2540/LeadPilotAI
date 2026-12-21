import { Suspense } from "react";
import Link from "next/link";
import { LogoMark, Logo } from "@/components/brand/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { AccountMenu } from "@/features/shell/account-menu";
import { Breadcrumbs } from "@/features/shell/breadcrumbs";
import { CommandPalette } from "@/features/shell/command-palette";
import { DemoBanner, DemoResetDialog } from "@/features/shell/demo-banner";
import { MobileNav } from "@/features/shell/mobile-nav";
import { NotificationsMenu } from "@/features/shell/notifications-menu";
import { SearchTrigger } from "@/features/shell/search-trigger";
import { ShellProvider } from "@/features/shell/shell-context";
import { SidebarFooterLinks } from "@/features/shell/sidebar-footer";
import { SidebarNav, SidebarNavLinks } from "@/features/shell/sidebar-nav";
import { SidebarUser } from "@/features/shell/sidebar-user";
import { WorkspaceSwitcher } from "@/features/shell/workspace-switcher";
import { loadShell } from "./shell-data";

/**
 * App shell. The frame (sidebar, top bar) is static and prerendered; anything
 * that depends on the session streams in through the Suspense islands below.
 */
export default function AppLayout({ children }: LayoutProps<"/app">) {
  return (
    <ShellProvider>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
          <div className="flex h-14 items-center border-b border-sidebar-border px-4">
            <Link href="/app" aria-label="LeadPilot AI overview" className="rounded-md">
              <Logo size="sm" />
            </Link>
          </div>
          <div className="flex flex-1 flex-col justify-between gap-6 overflow-y-auto p-3">
            <Suspense fallback={<SidebarNavLinks />}>
              <SidebarNav />
            </Suspense>
            <div className="grid gap-3">
              <SidebarFooterLinks />
              <div className="border-t border-sidebar-border pt-3">
                <Suspense fallback={<SidebarUserSkeleton />}>
                  <SidebarUserIsland />
                </Suspense>
              </div>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
          <Suspense fallback={null}>
            <DemoIsland />
          </Suspense>
          <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur supports-backdrop-filter:bg-background/80 sm:px-4 lg:px-6">
            <MobileNav />
            <Link href="/app" aria-label="LeadPilot AI overview" className="rounded-md lg:hidden">
              <LogoMark className="size-6" />
            </Link>
            <div className="min-w-0 flex-1">
              <Suspense fallback={null}>
                <Breadcrumbs />
              </Suspense>
            </div>
            <SearchTrigger />
            <Suspense fallback={<TopBarSkeleton />}>
              <TopBarIsland />
            </Suspense>
          </header>
          <main id="main" tabIndex={-1} className="flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
      <Toaster position="bottom-right" />
    </ShellProvider>
  );
}

async function TopBarIsland() {
  const shell = await loadShell();
  return (
    <div className="flex items-center gap-1">
      <NotificationsMenu unread={shell.notifications.unread} items={shell.notifications.items} />
      <WorkspaceSwitcher
        current={{
          id: shell.workspace.id,
          name: shell.workspace.name,
          isDemo: shell.workspace.isDemo,
          role: shell.workspace.role,
        }}
        workspaces={shell.workspaces}
        canCreate={!shell.user.isAnonymous}
      />
      <AccountMenu
        displayName={shell.user.displayName}
        email={shell.user.email}
        isAnonymous={shell.user.isAnonymous}
      />
      <CommandPalette isDemo={shell.workspace.isDemo} isAnonymous={shell.user.isAnonymous} />
    </div>
  );
}

async function DemoIsland() {
  const shell = await loadShell();
  if (!shell.workspace.isDemo) return null;
  return (
    <>
      <DemoBanner expiresIn={shell.workspace.expiresIn} isAnonymous={shell.user.isAnonymous} />
      <DemoResetDialog />
    </>
  );
}

async function SidebarUserIsland() {
  const shell = await loadShell();
  return <SidebarUser name={shell.user.displayName ?? "Account"} role={shell.workspace.role} />;
}

function TopBarSkeleton() {
  return (
    <div className="flex items-center gap-2" aria-hidden>
      <Skeleton className="size-8 rounded-md" />
      <Skeleton className="h-8 w-28 rounded-md" />
      <Skeleton className="size-8 rounded-full" />
    </div>
  );
}

function SidebarUserSkeleton() {
  return (
    <div className="flex items-center gap-2.5 p-2" aria-hidden>
      <Skeleton className="size-8 rounded-full" />
      <div className="grid flex-1 gap-1.5">
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-3 w-14" />
      </div>
    </div>
  );
}
