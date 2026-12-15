import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { listMyWorkspaces, requireUser } from "@/lib/auth/session";
import { AuthCard, AuthFormSkeleton } from "@/features/auth/auth-card";
import { WorkspaceForm } from "@/features/auth/auth-forms";
import { createWorkspaceAction } from "./actions";

export const metadata: Metadata = { title: "Create your workspace" };

export default function OnboardingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="LeadPilot AI home" className="rounded-md">
          <Logo size="sm" />
        </Link>
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[8vh] pb-16 sm:pt-[12vh]">
        <div className="w-full max-w-sm">
          <AuthCard
            title="Create your workspace"
            description="Leads, pipeline and settings live in a workspace. You'll be its owner."
          >
            <Suspense fallback={<AuthFormSkeleton fields={1} />}>
              <OnboardingGate />
            </Suspense>
          </AuthCard>
        </div>
      </main>
    </div>
  );
}

async function OnboardingGate() {
  const user = await requireUser();
  if (user.isAnonymous) redirect("/");
  if ((await listMyWorkspaces()).length > 0) redirect("/app");
  return <WorkspaceForm action={createWorkspaceAction} />;
}
