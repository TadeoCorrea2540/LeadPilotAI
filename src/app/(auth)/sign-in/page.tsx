import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/auth/redirects";
import { AuthCard, AuthFormSkeleton } from "@/features/auth/auth-card";
import { SignInForm } from "@/features/auth/auth-forms";
import { signInAction } from "../actions";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, string> = {
  link: "That link is invalid or has expired. Sign in, or request a new link.",
};

export default function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  return (
    <AuthCard
      title="Sign in"
      description="Welcome back to LeadPilot AI."
      footer={
        <span>
          New here?{" "}
          <Link href="/sign-up" className="font-medium text-primary-strong hover:underline">
            Create an account
          </Link>{" "}
          or{" "}
          <Link href="/demo" className="font-medium text-primary-strong hover:underline">
            try the demo
          </Link>
        </span>
      }
    >
      <Suspense fallback={<AuthFormSkeleton />}>
        <SignInFormWithParams searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function SignInFormWithParams({ searchParams }: Pick<PageProps<"/sign-in">, "searchParams">) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  const notice = typeof params.error === "string" ? NOTICES[params.error] : undefined;
  const done = params.account === "deleted" ? "Your account and its data were deleted." : undefined;
  return <SignInForm action={signInAction} next={next} notice={notice} done={done} />;
}
