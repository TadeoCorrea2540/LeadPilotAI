"use client";

import { useActionState, useEffect, useRef } from "react";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { FieldError, FormMessage, SubmitButton } from "@/features/auth/form-parts";
import type { FormState } from "@/lib/validation/form-state";

export function NoteForm({
  action,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
}) {
  const [state, formAction] = useActionState<FormState, FormData>(action, { status: "idle" });
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === "success") ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={formAction} className="grid gap-2">
      <Label htmlFor="note-body" className="sr-only">
        Add a note
      </Label>
      <Textarea
        id="note-body"
        name="body"
        rows={3}
        placeholder="Add a note for your team…"
        defaultValue={state.status === "error" ? state.values?.body : undefined}
        aria-invalid={state.fieldErrors?.body?.length ? true : undefined}
        aria-describedby={state.fieldErrors?.body?.length ? "note-error" : undefined}
      />
      <FieldError id="note-error" errors={state.fieldErrors?.body} />
      {state.status === "error" && state.message ? (
        <FormMessage status="error" message={state.message} />
      ) : null}
      <SubmitButton pendingLabel="Saving…" className="w-fit">
        Add note
      </SubmitButton>
    </form>
  );
}
