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
    </AuthCard>
  );
}
