"use client";

import { Check, Copy, ExternalLink, RefreshCw } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldError, FormMessage, SubmitButton } from "@/features/auth/form-parts";
import {
  LEAD_FORM_FIELDS,
  LEAD_FORM_FIELD_META,
  LEAD_FORM_LIMITS,
  type LeadFormField,
  type LeadFormTheme,
} from "@/lib/lead-forms/fields";
import { initialFormState, type FormState } from "@/lib/validation/form-state";

type SimpleResult = { status: "success" | "error"; message: string };

export type LeadFormSettingsData = {
  enabled: boolean;
  title: string;
  intro: string;
  buttonLabel: string;
  successMessage: string;
  fields: LeadFormField[];
  theme: LeadFormTheme;
  url: string;
  embedCode: string;
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      {copied ? "Copied" : `Copy ${label}`}
    </Button>
  );
}

/** No form yet: one click creates it with sensible defaults. */
export function CreateLeadForm({
  canManage,
  create,
}: {
  canManage: boolean;
  create: () => Promise<SimpleResult>;
}) {
  const [pending, startTransition] = useTransition();
  if (!canManage) {
    return (
      <p className="text-sm text-muted-foreground">
        No website form yet. An admin or owner can create one.
      </p>
    );
  }
  return (
    <div className="grid justify-items-start gap-3">
      <p className="text-sm text-muted-foreground">
        Create a form, then paste one snippet into your site. Visitors fill it in there; each
        message arrives here as a lead and is qualified automatically.
      </p>
      <Button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await create();
            if (result.status === "error") toast.error(result.message);
          })
        }
      >
        {pending ? "Creating…" : "Create website form"}
      </Button>
    </div>
  );
}

/** Share link, embed code and the form's settings. */
export function LeadFormSettings({
  form,
  canManage,
  update,
  rotate,
}: {
  form: LeadFormSettingsData;
  canManage: boolean;
  update: (state: FormState, formData: FormData) => Promise<FormState>;
  rotate: () => Promise<SimpleResult>;
}) {
  const [state, formAction] = useActionState(update, {
    ...initialFormState,
    values: {
      title: form.title,
      intro: form.intro,
      buttonLabel: form.buttonLabel,
      successMessage: form.successMessage,
    },
  });
  const [enabled, setEnabled] = useState(form.enabled);
  const [theme, setTheme] = useState<LeadFormTheme>(form.theme);
  const [confirming, setConfirming] = useState(false);
  const [rotating, startRotate] = useTransition();
  const introErrors = state.fieldErrors?.intro;
  const successErrors = state.fieldErrors?.successMessage;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {form.enabled ? (
          <Badge variant="success">Taking messages</Badge>
        ) : (
          <Badge variant="neutral">Turned off</Badge>
        )}
        <span className="text-muted-foreground">
          {form.enabled
            ? "Anyone with the link or the embedded form can send you a message."
            : "The link and the embedded form show “not available”."}
        </span>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="lead-form-url">Link</Label>
        <p id="lead-form-url-hint" className="text-xs text-muted-foreground">
          Share it anywhere: email signature, social profiles, a QR code.
        </p>
        <div className="flex flex-wrap gap-2">
          <Input
            id="lead-form-url"
            value={form.url}
            readOnly
            aria-describedby="lead-form-url-hint"
            className="min-w-0 flex-1 font-mono text-xs"
          />
          <CopyButton value={form.url} label="link" />
          <Button asChild variant="outline">
            <a href={form.url} target="_blank" rel="noopener">
              <ExternalLink aria-hidden />
              Open
            </a>
          </Button>
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="lead-form-embed">Embed code</Label>
        <p id="lead-form-embed-hint" className="text-xs text-muted-foreground">
          Paste it where the form should appear (WordPress: Custom HTML block; Wix, Squarespace,
          Webflow: Embed or Code block). It holds no secret.
        </p>
        <Textarea
          id="lead-form-embed"
          value={form.embedCode}
          readOnly
          rows={4}
          aria-describedby="lead-form-embed-hint"
          className="font-mono text-xs"
        />
        <div>
          <CopyButton value={form.embedCode} label="embed code" />
        </div>
      </div>

      <form action={formAction} className="grid gap-4 border-t border-border pt-5">
        <FormMessage status={state.status} message={state.message} />
        <fieldset disabled={!canManage} className="grid gap-4">
          <legend className="sr-only">Form settings</legend>
          <div className="flex items-center gap-3">
            <Switch
              id="lead-form-enabled"
              checked={enabled}
              onCheckedChange={setEnabled}
              aria-describedby="lead-form-enabled-hint"
            />
            {enabled ? <input type="hidden" name="enabled" value="on" /> : null}
            <div className="grid gap-0.5">
              <Label htmlFor="lead-form-enabled">Take messages</Label>
              <p id="lead-form-enabled-hint" className="text-xs text-muted-foreground">
                Turn off to pause the form without removing it from your site.
              </p>
            </div>
          </div>

          <Field
            name="title"
            label="Title"
            state={state}
            maxLength={LEAD_FORM_LIMITS.title}
            required
          />
          <div className="grid gap-1.5">
            <Label htmlFor="intro">Introduction (optional)</Label>
            <Textarea
              id="intro"
              name="intro"
              rows={2}
              maxLength={LEAD_FORM_LIMITS.intro}
              defaultValue={state.values?.intro}
              aria-invalid={introErrors?.length ? true : undefined}
              aria-describedby={introErrors?.length ? "intro-error" : undefined}
            />
            <FieldError id="intro-error" errors={introErrors} />
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Fields</legend>
            <p className="text-xs text-muted-foreground">
              Name and email are always asked. More fields give the AI more to qualify with; fewer
              fields get more people to send.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {LEAD_FORM_FIELDS.map((field) => (
                <div key={field} className="flex items-center gap-2">
                  <Checkbox
                    id={`lead-form-field-${field}`}
                    name="fields"
                    value={field}
                    defaultChecked={form.fields.includes(field)}
                  />
                  <Label htmlFor={`lead-form-field-${field}`} className="font-normal">
                    {LEAD_FORM_FIELD_META[field].label}
                  </Label>
                </div>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              name="buttonLabel"
              label="Button text"
              state={state}
              maxLength={LEAD_FORM_LIMITS.buttonLabel}
              required
            />
            <div className="grid gap-1.5">
              <Label htmlFor="lead-form-theme">Theme</Label>
              <input type="hidden" name="theme" value={theme} />
              <Select value={theme} onValueChange={(v) => setTheme(v as LeadFormTheme)}>
                <SelectTrigger id="lead-form-theme" className="w-full">
                  <SelectValue>{theme === "dark" ? "Dark" : "Light"}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="light">Light</SelectItem>
                  <SelectItem value="dark">Dark</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="successMessage">Message after sending</Label>
            <Textarea
              id="successMessage"
              name="successMessage"
              rows={2}
              maxLength={LEAD_FORM_LIMITS.successMessage}
              required
              defaultValue={state.values?.successMessage}
              aria-invalid={successErrors?.length ? true : undefined}
              aria-describedby={successErrors?.length ? "successMessage-error" : undefined}
            />
            <FieldError id="successMessage-error" errors={successErrors} />
          </div>
        </fieldset>

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <SubmitButton pendingLabel="Saving…" className="w-auto">
              Save website form
            </SubmitButton>
            <Button
              type="button"
              variant="outline"
              disabled={rotating}
              onClick={() => setConfirming(true)}
            >
              <RefreshCw aria-hidden />
              New address
            </Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Only admins and owners can change these.</p>
        )}
      </form>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Give the form a new address?</AlertDialogTitle>
            <AlertDialogDescription>
              Use this if the form gets spam. The current link and embed code stop working at once;
              paste the new embed code on your site afterwards. Leads already received stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                startRotate(async () => {
                  const result = await rotate();
                  if (result.status === "success") toast.success(result.message);
                  else toast.error(result.message);
                })
              }
            >
              Create new address
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
