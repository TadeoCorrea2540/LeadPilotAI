"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Field, FieldError, FormMessage, SubmitButton } from "@/features/auth/form-parts";
import type { LeadFormState } from "@/app/app/leads/actions";
import { URGENCY_LABELS } from "./labels";

type Action = (state: LeadFormState, formData: FormData) => Promise<LeadFormState>;

export type LeadFormValues = Partial<
  Record<
    | "fullName"
    | "email"
    | "jobTitle"
    | "phone"
    | "companyName"
    | "website"
    | "message"
    | "budget"
    | "urgency",
    string
  >
>;

export function LeadForm({
  action,
  initial,
  mode,
  canQualify,
}: {
  action: Action;
  initial?: LeadFormValues;
  mode: "create" | "edit";
  canQualify: boolean;
}) {
  const [state, formAction] = useActionState<LeadFormState, FormData>(action, {
    status: "idle",
    values: initial as Record<string, string> | undefined,
  });
  const v = state.values ?? {};
  const [urgency, setUrgency] = useState(v.urgency || "unknown");
  const err = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="grid gap-6" noValidate>
      {state.duplicateOf ? (
        <div
          role="alert"
          className="rounded-md border border-warning/30 bg-warning-subtle px-3 py-2 text-sm text-warning-strong"
        >
          An active lead with this email already exists.{" "}
          <Link
            href={`/app/leads/${state.duplicateOf}`}
            className="font-medium underline underline-offset-4"
          >
            Open the existing lead
          </Link>
        </div>
      ) : (
        <FormMessage status={state.status} message={state.message} />
      )}

      <fieldset className="grid items-start gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Contact</legend>
        <Field name="fullName" label="Full name" state={state} autoComplete="off" required />
        <Field name="email" label="Email" type="email" state={state} autoComplete="off" required />
        <Field name="jobTitle" label="Job title" state={state} autoComplete="off" />
        <Field name="phone" label="Phone" type="tel" state={state} autoComplete="off" />
      </fieldset>

      <fieldset className="grid items-start gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Company</legend>
        <Field name="companyName" label="Company name" state={state} autoComplete="off" />
        <Field
          name="website"
          label="Website"
          state={state}
          placeholder="acme.com"
          hint="Used to group leads by company. Defaults to the email domain unless it's a personal mailbox."
          autoComplete="off"
        />
      </fieldset>

      <fieldset className="grid gap-4">
        <legend className="mb-2 text-sm font-medium">Inquiry</legend>
        <div className="grid gap-1.5">
          <Label htmlFor="message">Message</Label>
          <Textarea
            id="message"
            name="message"
            rows={5}
            defaultValue={v.message}
            aria-invalid={err.message?.length ? true : undefined}
            aria-describedby={err.message?.length ? "message-error" : undefined}
          />
          <FieldError id="message-error" errors={err.message} />
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field
            name="budget"
            label="Stated budget"
            state={state}
            placeholder="e.g. $1,500/month"
            autoComplete="off"
          />
          <div className="grid gap-1.5">
            <Label htmlFor="urgency">Stated urgency</Label>
            <Select name="urgency" value={urgency} onValueChange={setUrgency}>
              <SelectTrigger id="urgency" className="w-full">
                <SelectValue>{URGENCY_LABELS[urgency] ?? urgency}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {Object.entries(URGENCY_LABELS).map(([k, label]) => (
                  <SelectItem key={k} value={k}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </fieldset>

      {mode === "create" && canQualify ? (
        <div className="flex items-start gap-2">
          <Checkbox id="qualifyNow" name="qualifyNow" defaultChecked />
          <div className="grid gap-0.5">
            <Label htmlFor="qualifyNow">Qualify with AI after saving</Label>
            <p className="text-xs text-muted-foreground">
              Scores the lead in five categories with cited evidence.
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <SubmitButton
          pendingLabel={mode === "create" ? "Creating…" : "Saving…"}
          className="w-full sm:w-auto"
        >
          {mode === "create" ? "Create lead" : "Save changes"}
        </SubmitButton>
      </div>
    </form>
  );
}
