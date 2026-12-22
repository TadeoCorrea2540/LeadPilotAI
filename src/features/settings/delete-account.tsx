"use client";

import { useActionState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/features/auth/form-parts";
import { initialFormState, type FormState } from "@/lib/validation/form-state";

export function DeleteAccount({
  action,
  workspaces,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  /** Names of the workspaces this person owns. */
  workspaces: string[];
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">Delete account</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <DeleteAccountForm action={action} workspaces={workspaces} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Mounted with the dialog, so reopening it starts clean. */
function DeleteAccountForm({ action, workspaces }: React.ComponentProps<typeof DeleteAccount>) {
  const [state, formAction, pending] = useActionState(action, initialFormState);
  return (
    <form action={formAction} className="grid gap-4" noValidate>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete your account?</AlertDialogTitle>
        <AlertDialogDescription>
          {workspaces.length > 0
            ? "Your account and these workspaces are deleted now, with everything in them. There is no way to get them back."
            : "Your account is deleted now. There is no way to get it back."}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {workspaces.length > 0 ? (
        <ul className="grid max-h-32 gap-1 overflow-y-auto text-sm font-medium">
          {workspaces.map((name, i) => (
            <li key={i} className="truncate">
              {name}
            </li>
          ))}
        </ul>
      ) : null}
      <FormMessage status={state.status} message={state.message} />
      <Field
        name="password"
        label="Your password"
        type="password"
        autoComplete="current-password"
        required
        state={state}
      />
      <AlertDialogFooter>
        <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending ? "Deleting…" : "Delete account"}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
