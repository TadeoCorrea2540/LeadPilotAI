"use client";

import Link from "next/link";
import { useActionState } from "react";
import { initialFormState, type FormState } from "@/lib/validation/form-state";
import { Field, FormMessage, SubmitButton } from "./form-parts";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function SignInForm({
  action,
  next,
  notice,
  done,
}: {
  action: Action;
  next: string;
  /** A problem that brought the person here (an expired link). */
  notice?: string;
  /** Something that just finished. */
  done?: string;
}) {
  const [state, formAction] = useActionState(action, initialFormState);
  return (
    <form action={formAction} className="grid gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      {state.status === "idle" && done ? <FormMessage status="success" message={done} /> : null}
      <FormMessage
        status={state.status === "idle" && notice ? "error" : state.status}
        message={state.message ?? notice}
      />
      <Field
        name="email"
        label="Work email"
        type="email"
        autoComplete="email"
        required
        state={state}
      />
      <Field
        name="password"
        label="Password"
        type="password"
        autoComplete="current-password"
        required
        state={state}
        aside={
          <Link
            href="/forgot-password"
            className="text-xs font-medium text-primary-strong hover:underline"
          >
            Forgot password?
          </Link>
        }
      />
      <SubmitButton pendingLabel="Signing in…">Sign in</SubmitButton>
    </form>
  );
}

export function SignUpForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, initialFormState);
  if (state.status === "success") return <FormMessage status="success" message={state.message} />;
  return (
    <form action={formAction} className="grid gap-4" noValidate>
      <FormMessage status={state.status} message={state.message} />
      <Field name="displayName" label="Your name" autoComplete="name" required state={state} />
      <Field
        name="email"
        label="Work email"
        type="email"
        autoComplete="email"
        required
        state={state}
      />
      <Field
        name="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        required
        state={state}
        hint="At least 8 characters, with a letter and a number."
      />
      <SubmitButton pendingLabel="Creating account…">Create account</SubmitButton>
    </form>
  );
}

export function ForgotPasswordForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, initialFormState);
  if (state.status === "success") return <FormMessage status="success" message={state.message} />;
  return (
    <form action={formAction} className="grid gap-4" noValidate>
      <FormMessage status={state.status} message={state.message} />
      <Field
        name="email"
        label="Work email"
        type="email"
        autoComplete="email"
        required
        state={state}
      />
      <SubmitButton pendingLabel="Sending link…">Send reset link</SubmitButton>
    </form>
  );
}

export function ResetPasswordForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, initialFormState);
  return (
    <form action={formAction} className="grid gap-4" noValidate>
      <FormMessage status={state.status} message={state.message} />
      <Field
        name="password"
        label="New password"
        type="password"
        autoComplete="new-password"
        required
        state={state}
        hint="At least 8 characters, with a letter and a number."
      />
      <Field
        name="confirm"
        label="Confirm new password"
        type="password"
        autoComplete="new-password"
        required
        state={state}
      />
      <SubmitButton pendingLabel="Saving…">Set new password</SubmitButton>
    </form>
  );
}

export function WorkspaceForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, initialFormState);
  return (
    <form action={formAction} className="grid gap-4" noValidate>
      <FormMessage status={state.status} message={state.message} />
      <Field
        name="name"
        label="Workspace name"
        placeholder="e.g. Acme Sales"
        autoComplete="organization"
        required
        maxLength={80}
        state={state}
        hint="Usually your company or team name. You can change it later."
      />
      <SubmitButton pendingLabel="Creating workspace…">Create workspace</SubmitButton>
    </form>
  );
}
