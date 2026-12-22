import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/features/auth/auth-card";
import { SignUpForm } from "@/features/auth/auth-forms";
import { signUpAction } from "../actions";

export const metadata: Metadata = { title: "Create account" };

export default function SignUpPage() {
  return (
    <AuthCard
      title="Create your account"
      description="Set up a workspace for your sales team."
      footer={
        <span>
          Already have an account?{" "}
          <Link href="/sign-in" className="font-medium text-primary-strong hover:underline">
            Sign in
          </Link>
        </span>
      }
    >
      <SignUpForm action={signUpAction} />
      <p className="mt-4 text-xs text-muted-foreground">
        What we store and how to delete it:{" "}
        <Link href="/privacy" className="underline underline-offset-3 hover:text-foreground">
          Privacy
        </Link>
      </p>
    </AuthCard>
  );
}
