"use client";

import { useActionState, useState } from "react";
import { PencilLine } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldError, FormMessage, SubmitButton } from "@/features/auth/form-parts";
import type { FormState } from "@/lib/validation/form-state";

export function OverrideDialog({
  action,
  currentScore,
}: {
  action: (s: FormState, f: FormData) => Promise<FormState>;
  currentScore: number;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState<FormState, FormData>(
    async (prev, formData) => {
      const next = await action(prev, formData);
      if (next.status === "success") {
        setOpen(false);
        toast.success(next.message ?? "Score overridden.");
      }
      return next;
    },
    { status: "idle" },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <PencilLine aria-hidden />
          Override score
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Override score</DialogTitle>
          <DialogDescription>
            Sets the lead&apos;s score by hand. The AI assessment stays in the history, and the
            override is recorded in the audit log with your reason.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="grid gap-4">
          {state.status === "error" && state.message ? (
            <FormMessage status="error" message={state.message} />
          ) : null}
          <Field
            name="score"
            label="New score (0–100)"
            type="number"
            min={0}
            max={100}
            inputMode="numeric"
            state={{ ...state, values: state.values ?? { score: String(currentScore) } }}
            required
          />
          <div className="grid gap-1.5">
            <Label htmlFor="reason">Reason</Label>
            <Textarea
              id="reason"
              name="reason"
              rows={3}
              placeholder="e.g. Spoke with them on the phone: budget approved for Q1."
              defaultValue={state.values?.reason}
              aria-invalid={state.fieldErrors?.reason?.length ? true : undefined}
              aria-describedby={state.fieldErrors?.reason?.length ? "reason-error" : undefined}
              required
            />
            <FieldError id="reason-error" errors={state.fieldErrors?.reason} />
          </div>
          <SubmitButton pendingLabel="Saving…" className="w-full sm:w-auto sm:justify-self-end">
            Save override
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
