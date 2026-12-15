import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { getSessionUser } from "@/lib/auth/session";
import { AuthCard, AuthFormSkeleton } from "@/features/auth/auth-card";
import { ResetPasswordForm } from "@/features/auth/auth-forms";
import { resetPasswordAction } from "../actions";

export const metadata: Metadata = { title: "Choose a new password" };

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a new password">
      <Suspense fallback={<AuthFormSkeleton />}>
        <ResetPasswordGate />
      </Suspense>
    </AuthCard>
  );
}

async function ResetPasswordGate() {
  const user = await getSessionUser();
  if (!user || user.isAnonymous) {
    return (
      <div className="grid gap-4 text-sm">
        <p className="text-muted-foreground">
          This page opens from the link in your password reset email. The link may have expired.
        </p>
        <Button asChild variant="outline">
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </div>
    );
  }
  return <ResetPasswordForm action={resetPasswordAction} />;
}
