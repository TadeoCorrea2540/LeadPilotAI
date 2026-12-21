"use client";

import { useActionState } from "react";
import { ArrowRight } from "lucide-react";
import { startDemoAction } from "@/app/(auth)/demo/actions";
import { initialFormState } from "@/lib/validation/form-state";
import { FormMessage, SubmitButton } from "@/features/auth/form-parts";

export function StartDemoForm() {
  const [state, action] = useActionState(startDemoAction, initialFormState);
  return (
    <form action={action} className="grid gap-3">
      <FormMessage status={state.status} message={state.message} />
      <SubmitButton pendingLabel="Preparing your demo…">
        Enter the demo
        <ArrowRight aria-hidden />
      </SubmitButton>
    </form>
  );
}
