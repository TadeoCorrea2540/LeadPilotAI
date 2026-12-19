"use client";

import { useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { syncLeadToCrmAction } from "@/app/app/leads/actions";

/** Queues a CRM sync. One request id per click keeps a double submit idempotent. */
export function CrmSyncButton({
  leadId,
  running,
  synced,
}: {
  leadId: string;
  running: boolean;
  synced: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const busy = pending || running;
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() =>
        startTransition(async () => {
          const result = await syncLeadToCrmAction(leadId, crypto.randomUUID());
          if (!result.ok) toast.error(result.message);
        })
      }
      disabled={busy}
      aria-disabled={busy}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
      {busy ? "Syncing…" : synced ? "Sync again" : "Sync to HubSpot"}
    </Button>
  );
}
