"use client";

import { useTransition } from "react";
import { Loader2, PlugZap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { testIntegrationAction } from "@/app/app/integrations/actions";

export function TestConnectionButton({
  provider,
  name,
  running,
}: {
  provider: string;
  name: string;
  running: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const busy = pending || running;
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() =>
        startTransition(async () => {
          const result = await testIntegrationAction(provider);
          if (!result.ok) toast.error(result.message);
        })
      }
      disabled={busy}
      aria-disabled={busy}
      aria-label={`Test connection: ${name}`}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <PlugZap aria-hidden />}
      {busy ? "Testing…" : "Test connection"}
    </Button>
  );
}
