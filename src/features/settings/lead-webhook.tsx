"use client";

import { Check, Copy, Eye } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type RevealResult = { status: "success"; key: string } | { status: "error"; message: string };

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
    </Button>
  );
}

/** Endpoint and signing key of the workspace's lead webhook (workflow A). */
export function LeadWebhookDetails({
  url,
  canReveal,
  reveal,
}: {
  url: string;
  canReveal: boolean;
  reveal: () => Promise<RevealResult>;
}) {
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="lead-webhook-url">Endpoint (POST, JSON)</Label>
        <div className="flex gap-2">
          <Input id="lead-webhook-url" value={url} readOnly className="font-mono text-xs" />
          <CopyButton value={url} label="endpoint" />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor={key ? "lead-webhook-key" : undefined}>Signing key</Label>
        {key ? (
          <div className="flex gap-2">
            <Input id="lead-webhook-key" value={key} readOnly className="font-mono text-xs" />
            <CopyButton value={key} label="signing key" />
          </div>
        ) : canReveal ? (
          <div>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await reveal();
                  if (result.status === "success") {
                    setKey(result.key);
                    setError(null);
                  } else {
                    setError(result.message);
                  }
                })
              }
            >
              <Eye aria-hidden />
              {pending ? "Revealing…" : "Reveal signing key"}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Only admins and owners can see the key.</p>
        )}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Treat it like a password: anyone with it can add leads to this workspace. Each reveal is
          recorded in the activity log.
        </p>
      </div>
    </div>
  );
}
