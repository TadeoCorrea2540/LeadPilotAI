"use client";

import { useActionState, useState } from "react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldError, FormMessage, SubmitButton } from "@/features/auth/form-parts";
import { TONES, TONE_META, isTone, type Tone } from "@/lib/email/tones";
import { initialFormState, type FormState } from "@/lib/validation/form-state";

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

export function EmailSettingsForm({
  action,
  offering,
  defaultTone,
  canEdit,
}: {
  action: Action;
  offering: string;
  defaultTone: Tone;
  canEdit: boolean;
}) {
  const [state, formAction] = useActionState(action, {
    ...initialFormState,
    values: { offering, defaultTone },
  });
  const [tone, setTone] = useState<Tone>(
    isTone(state.values?.defaultTone) ? state.values.defaultTone : defaultTone,
  );
  const offeringErrors = state.fieldErrors?.offering;
  return (
    <form action={formAction} className="grid gap-4">
      <FormMessage status={state.status} message={state.message} />
      <div className="grid gap-1.5">
        <Label htmlFor="offering">What you offer</Label>
        <Textarea
          id="offering"
          name="offering"
          defaultValue={state.values?.offering ?? offering}
          maxLength={1000}
          rows={4}
          disabled={!canEdit}
          aria-invalid={offeringErrors?.length ? true : undefined}
          aria-describedby={offeringErrors?.length ? "offering-error" : "offering-hint"}
          placeholder="e.g. Managed bookkeeping for clinics. Onboarding takes two weeks; pricing is per location."
        />
        <p id="offering-hint" className="text-xs text-muted-foreground">
          Drafts may describe your product only with what this says. Leave out anything you
          can&apos;t back up: numbers and claims not found here or in the lead&apos;s data are
          flagged for review.
        </p>
        <FieldError id="offering-error" errors={offeringErrors} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="defaultTone">Default tone</Label>
        <input type="hidden" name="defaultTone" value={tone} />
        <Select value={tone} onValueChange={(v) => setTone(v as Tone)} disabled={!canEdit}>
          <SelectTrigger id="defaultTone" className="w-56">
            <SelectValue>{TONE_META[tone].label}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {TONES.map((t) => (
              <SelectItem key={t} value={t}>
                {TONE_META[t].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{TONE_META[tone].description}</p>
      </div>
      {canEdit ? (
        <div>
          <SubmitButton pendingLabel="Saving…" className="w-auto">
            Save email settings
          </SubmitButton>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Only admins and owners can change these.</p>
      )}
    </form>
  );
}
