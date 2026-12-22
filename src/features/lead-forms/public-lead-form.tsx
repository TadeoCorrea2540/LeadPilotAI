"use client";

import { CircleCheck, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  LEAD_FORM_FIELD_META,
  LEAD_FORM_HEIGHT_MESSAGE,
  LEAD_FORM_HONEYPOT,
  LEAD_FORM_URGENCY_OPTIONS,
  type LeadFormField,
  type LeadFormSubmitResult,
  type LeadFormTheme,
} from "@/lib/lead-forms/fields";
import { cn } from "@/lib/utils";

type Form = {
  title: string;
  intro: string;
  buttonLabel: string;
  successMessage: string;
  fields: LeadFormField[];
  theme: LeadFormTheme;
  workspaceName: string;
  isDemo: boolean;
  token: string;
};

type FieldName = "full_name" | "email" | LeadFormField;

/** Messages for outcomes that come back in the URL when the page posted without JavaScript. */
const STATUS_MESSAGES: Record<string, string> = {
  invalid: "Some details were missing or not valid. Check the form and send it again.",
  expired: "This form has expired. Send it again.",
  rate_limited: "Too many messages from your network. Try again later.",
  unavailable: "This form is not taking messages right now.",
};

export function PublicLeadForm({
  action,
  embed,
  initialStatus,
  form,
}: {
  action: string;
  embed: boolean;
  initialStatus: string | null;
  form: Form;
}) {
  const [phase, setPhase] = useState<"idle" | "sending" | "sent">(
    initialStatus === "sent" ? "sent" : "idle",
  );
  const [error, setError] = useState<string | null>(
    initialStatus && initialStatus !== "sent" ? (STATUS_MESSAGES[initialStatus] ?? null) : null,
  );
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldName, string>>>({});
  const doneRef = useRef<HTMLHeadingElement>(null);
  const id = useId();

  // In a frame: tell the embed script how tall the form is, so the frame fits it.
  // The form's own box, not the document: a document is never shorter than its frame.
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = pageRef.current;
    if (!embed || !page || window.parent === window) return;
    const post = () =>
      window.parent.postMessage(
        { type: LEAD_FORM_HEIGHT_MESSAGE, height: Math.ceil(page.getBoundingClientRect().height) },
        "*",
      );
    const observer = new ResizeObserver(post);
    observer.observe(page);
    post();
    return () => observer.disconnect();
  }, [embed]);

  useEffect(() => {
    if (phase === "sent") doneRef.current?.focus();
  }, [phase]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPhase("sending");
    setError(null);
    setFieldErrors({});
    const body = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string") body.append(name, value);
    }
    try {
      const response = await fetch(action, {
        method: "POST",
        headers: { accept: "application/json" },
        body,
      });
      const result = (await response.json()) as LeadFormSubmitResult;
      if (result.status === "sent") {
        setPhase("sent");
        return;
      }
      setError(result.message);
      setFieldErrors(result.fields ?? {});
    } catch {
      setError("Could not send. Check your connection and try again.");
    }
    setPhase("idle");
  }

  const names: FieldName[] = ["full_name", "email", ...form.fields];

  return (
    <div
      ref={pageRef}
      data-lead-form-page={embed ? "embed" : "page"}
      className={cn(
        form.theme === "dark" && "dark",
        embed ? "p-1" : "flex min-h-dvh items-start justify-center bg-muted px-4 py-8 sm:py-16",
      )}
      style={{ colorScheme: form.theme }}
    >
      <main
        className={cn(
          "w-full max-w-xl rounded-lg border border-border bg-card p-5 text-card-foreground sm:p-6",
          embed ? "mx-0" : "shadow-sm",
        )}
      >
        {phase === "sent" ? (
          <div className="grid justify-items-start gap-3 py-6" aria-live="polite">
            <CircleCheck className="size-8 text-success" aria-hidden />
            <h1
              ref={doneRef}
              tabIndex={-1}
              className="text-lg font-semibold tracking-tight outline-none"
            >
              Message sent
            </h1>
            <p className="text-sm whitespace-pre-line text-muted-foreground">
              {form.successMessage}
            </p>
          </div>
        ) : (
          <form
            method="post"
            action={action}
            onSubmit={onSubmit}
            noValidate={false}
            className="grid gap-4"
            aria-describedby={error ? `${id}-error` : undefined}
          >
            <div className="grid gap-1">
              <h1 className="text-lg font-semibold tracking-tight">{form.title}</h1>
              {form.intro ? (
                <p className="text-sm whitespace-pre-line text-muted-foreground">{form.intro}</p>
              ) : null}
            </div>

            {names.map((name) => {
              const meta = LEAD_FORM_FIELD_META[name];
              const required = name === "full_name" || name === "email";
              const inputId = `${id}-${name}`;
              const errorId = `${inputId}-error`;
              const problem = fieldErrors[name];
              const shared = {
                id: inputId,
                name,
                required,
                maxLength: meta.maxLength,
                autoComplete: meta.autoComplete,
                "aria-invalid": problem ? true : undefined,
                "aria-describedby": problem ? errorId : undefined,
              } as const;
              return (
                <div key={name} className="grid gap-1.5">
                  <Label htmlFor={inputId}>
                    {meta.label}
                    {required ? null : (
                      <span className="font-normal text-muted-foreground">(optional)</span>
                    )}
                  </Label>
                  {meta.type === "select" ? (
                    <Select name={name}>
                      <SelectTrigger
                        id={inputId}
                        className="w-full"
                        aria-invalid={shared["aria-invalid"]}
                        aria-describedby={shared["aria-describedby"]}
                      >
                        <SelectValue placeholder="Choose one" />
                      </SelectTrigger>
                      <SelectContent>
                        {LEAD_FORM_URGENCY_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : meta.type === "textarea" ? (
                    <Textarea {...shared} rows={4} />
                  ) : (
                    <Input
                      {...shared}
                      {...(meta.type === "website"
                        ? { type: "text", inputMode: "url" as const, spellCheck: false }
                        : { type: meta.type })}
                    />
                  )}
                  {problem ? (
                    <p id={errorId} className="text-sm text-destructive">
                      {problem}
                    </p>
                  ) : null}
                </div>
              );
            })}

            {/* People never see or reach this field; scripts that fill every input do. */}
            <div aria-hidden className="absolute -left-[10000px] h-px w-px overflow-hidden">
              <label htmlFor={`${id}-${LEAD_FORM_HONEYPOT}`}>Leave this field empty</label>
              <input
                id={`${id}-${LEAD_FORM_HONEYPOT}`}
                name={LEAD_FORM_HONEYPOT}
                type="text"
                tabIndex={-1}
                autoComplete="off"
                defaultValue=""
              />
            </div>
            <input type="hidden" name="token" value={form.token} />
            {embed ? <input type="hidden" name="embed" value="1" /> : null}

            {error ? (
              <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={phase === "sending"}>
                {phase === "sending" ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {phase === "sending" ? "Sending…" : form.buttonLabel}
              </Button>
            </div>
          </form>
        )}

        <footer className="mt-5 grid gap-1 border-t border-border pt-3 text-xs text-muted-foreground">
          {form.isDemo ? (
            <p className="flex flex-wrap items-center gap-1.5">
              <Badge variant="simulated">Demo</Badge>
              Messages go to a temporary demo workspace and are deleted when it expires.
            </p>
          ) : null}
          <p>
            Your details go to {form.workspaceName}. Form by{" "}
            <a
              href="/"
              target="_blank"
              rel="noopener"
              className="underline underline-offset-2 hover:text-foreground"
            >
              LeadPilot AI
            </a>
            .
          </p>
        </footer>
      </main>
    </div>
  );
}
