import type { Metadata } from "next";
import { Suspense } from "react";
import { Building2, Inbox, MailCheck } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requireMember } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { getWorkspaceOverview } from "@/services/workspace/workspaces";
import { signOutAction } from "../(auth)/actions";

export const metadata: Metadata = { title: "Workspace" };

// Temporary landing page until the app shell lands in M4.
export default function AppHomePage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between border-b border-border px-4 sm:px-6">
        <Logo size="sm" />
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <form action={signOutAction}>
            <Button type="submit" variant="ghost" size="sm">
              Sign out
            </Button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        <Suspense fallback={<OverviewSkeleton />}>
          <Overview />
        </Suspense>
      </main>
    </div>
  );
}

async function Overview() {
  const ctx = await requireMember("data.view");
  const overview = await getWorkspaceOverview(ctx);
  const stats = [
    { label: "Active leads", value: overview.leads, icon: Inbox },
    { label: "Companies", value: overview.companies, icon: Building2 },
    { label: "Drafts awaiting approval", value: overview.pendingApprovals, icon: MailCheck },
  ];
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{ctx.workspace.name}</h1>
        <Badge variant="outline">{ROLE_LABELS[ctx.role]}</Badge>
        {ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map(({ label, value, icon: Icon }) => (
          <Card key={label}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Icon className="size-4" aria-hidden />
                {label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-3xl font-semibold tabular-nums">{value.toLocaleString("en-US")}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        You&apos;re signed in{ctx.user.email ? ` as ${ctx.user.email}` : ""}. The full workspace —
        leads, pipeline, approvals and analytics — is being built in the next milestones.
      </p>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="grid gap-6" aria-busy>
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28 w-full" />
        ))}
      </div>
    </div>
  );
}
