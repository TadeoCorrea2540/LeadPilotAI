"use client";

import { useTransition } from "react";
import { Inbox, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { checkInboxAction } from "@/app/app/leads/import/actions";

/** Queues an inbox check; one request id per click keeps a double submit idempotent. */
export function CheckInboxButton({ running }: { running: boolean }) {
  const [pending, startTransition] = useTransition();
  const busy = pending || running;
  return (
    <Button
      onClick={() =>
        startTransition(async () => {
          const result = await checkInboxAction(crypto.randomUUID());
          if (!result.ok) toast.error(result.message);
        })
      }
      disabled={busy}
      aria-disabled={busy}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Inbox aria-hidden />}
      {busy ? "Checking…" : "Check inbox"}
    </Button>
  );
}
