"use client";

import { useActionState } from "react";
import { initialFormState, type FormState } from "@/lib/validation/auth";
import { Field, FormMessage, SubmitButton } from "@/features/auth/form-parts";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

export function ProfileForm({ action, displayName }: { action: Action; displayName: string }) {
  const [state, formAction] = useActionState(action, {
    ...initialFormState,
    values: { displayName },
  });
  return (
    <form action={formAction} className="grid max-w-md gap-4">
      <FormMessage status={state.status} message={state.message} />
      <Field name="displayName" label="Display name" state={state} autoComplete="name" required />
      <div>
        <SubmitButton pendingLabel="Saving…" className="w-auto">
          Save profile
        </SubmitButton>
      </div>
    </form>
  );
}

export function WorkspaceNameForm({
  action,
  name,
  canEdit,
}: {
  action: Action;
  name: string;
  canEdit: boolean;
}) {
  const [state, formAction] = useActionState(action, { ...initialFormState, values: { name } });
  return (
    <form action={formAction} className="grid max-w-md gap-4">
      <FormMessage status={state.status} message={state.message} />
      <Field
        name="name"
        label="Workspace name"
        state={state}
        disabled={!canEdit}
        hint={canEdit ? undefined : "Only admins and owners can rename the workspace."}
        required
      />
      {canEdit ? (
        <div>
          <SubmitButton pendingLabel="Saving…" className="w-auto">
            Rename workspace
          </SubmitButton>
        </div>
      ) : null}
    </form>
  );
}
