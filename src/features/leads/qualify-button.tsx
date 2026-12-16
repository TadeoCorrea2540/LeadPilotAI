"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { qualifyLeadAction } from "@/app/app/leads/actions";

/** Starts (or re-runs) AI qualification. One request id per click keeps a double submit idempotent. */
export function QualifyButton({
  leadId,
  running,
  hasScore,
}: {
  leadId: string;
  running: boolean;
  hasScore: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const busy = pending || running;
  return (
    <Button
      onClick={() =>
        startTransition(async () => {
          const result = await qualifyLeadAction(leadId, crypto.randomUUID());
          if (!result.ok) toast.error(result.message);
        })
      }
      disabled={busy}
      aria-disabled={busy}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
      {busy ? "Qualifying…" : hasScore ? "Re-qualify" : "Qualify with AI"}
    </Button>
  );
}

/**
 * Refreshes the page while a job for this lead is queued or running, backing
 * off to every 5 s and stopping after two minutes (the cron sweep takes over).
 */
export function JobPoller({
  active,
  label = "Qualification in progress",
}: {
  active: boolean;
  label?: string;
}) {
  const router = useRouter();
  const started = useRef<number | null>(null);
  useEffect(() => {
    if (!active) {
      started.current = null;
      return;
    }
    started.current ??= Date.now();
    const elapsed = Date.now() - started.current;
    if (elapsed > 120_000) return;
    const t = setTimeout(() => router.refresh(), elapsed < 10_000 ? 1200 : 5000);
    return () => clearTimeout(t);
  });
  return active ? (
    <p className="sr-only" role="status">
      {label}
    </p>
  ) : null;
}
