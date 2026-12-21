"use client";

import { useActionState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FieldError, FormMessage, SubmitButton } from "@/features/auth/form-parts";
import { COMPANY_SIZE_BANDS, ICP_LIMITS, type IdealCustomer } from "@/lib/leads/icp";
import { initialFormState, type FormState } from "@/lib/validation/form-state";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

const LISTS = [
  {
    name: "industries",
    label: "Industries",
    placeholder: "e.g. Logistics, Dental clinics, Software",
  },
  { name: "regions", label: "Regions", placeholder: "e.g. United States, Spain, Latin America" },
] as const;

/** Who the team sells to. Qualification scores profile fit against it. */
export function IdealCustomerForm({
  action,
  icp,
  canEdit,
}: {
  action: Action;
  icp: IdealCustomer;
  canEdit: boolean;
}) {
  const [state, formAction] = useActionState(action, {
    ...initialFormState,
    values: {
      industries: icp.industries.join(", "),
      regions: icp.regions.join(", "),
      notes: icp.notes,
    },
  });
  const sizeErrors = state.fieldErrors?.companySizes;
  const notesErrors = state.fieldErrors?.notes;
  return (
    <form action={formAction} className="grid gap-4">
      <FormMessage status={state.status} message={state.message} />
      {LISTS.map(({ name, label, placeholder }) => {
        const errors = state.fieldErrors?.[name];
        return (
          <div key={name} className="grid gap-1.5">
            <Label htmlFor={`icp-${name}`}>
              {label}
              <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id={`icp-${name}`}
              name={name}
              rows={2}
              defaultValue={state.values?.[name] ?? ""}
              disabled={!canEdit}
              placeholder={placeholder}
              aria-invalid={errors?.length ? true : undefined}
              aria-describedby={`icp-${name}-hint${errors?.length ? ` icp-${name}-error` : ""}`}
            />
            <p id={`icp-${name}-hint`} className="text-xs text-muted-foreground">
              Separate them with commas. Up to {ICP_LIMITS.items}.
            </p>
            <FieldError id={`icp-${name}-error`} errors={errors} />
          </div>
        );
      })}
      <fieldset
        className="grid gap-2"
        aria-describedby={`icp-sizes-hint${sizeErrors?.length ? " icp-sizes-error" : ""}`}
      >
        <legend className="mb-1 text-sm font-medium">
          Company size (employees){" "}
          <span className="font-normal text-muted-foreground">(optional)</span>
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {COMPANY_SIZE_BANDS.map((band) => (
            <div key={band} className="flex items-center gap-2">
              <Checkbox
                id={`icp-size-${band}`}
                name="companySizes"
                value={band}
                defaultChecked={icp.companySizes.includes(band)}
                disabled={!canEdit}
              />
              <Label htmlFor={`icp-size-${band}`} className="font-normal tabular-nums">
                {band}
              </Label>
            </div>
          ))}
        </div>
        <p id="icp-sizes-hint" className="text-xs text-muted-foreground">
          The research reads company size from the company&apos;s own site when it says so.
        </p>
        <FieldError id="icp-sizes-error" errors={sizeErrors} />
      </fieldset>
      <div className="grid gap-1.5">
        <Label htmlFor="icp-notes">
          Anything else <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea
          id="icp-notes"
          name="notes"
          rows={3}
          maxLength={ICP_LIMITS.notes}
          defaultValue={state.values?.notes ?? ""}
          disabled={!canEdit}
          placeholder="e.g. Teams with 5+ salespeople that already use a CRM."
          aria-invalid={notesErrors?.length ? true : undefined}
          aria-describedby={`icp-notes-hint${notesErrors?.length ? " icp-notes-error" : ""}`}
        />
        <p id="icp-notes-hint" className="text-xs text-muted-foreground">
          The AI reads this when it qualifies a lead with Claude.
        </p>
        <FieldError id="icp-notes-error" errors={notesErrors} />
      </div>
      {canEdit ? (
        <div>
          <SubmitButton pendingLabel="Saving…" className="w-auto">
            Save ideal customer
          </SubmitButton>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Only admins and owners can change this.</p>
      )}
    </form>
  );
}
