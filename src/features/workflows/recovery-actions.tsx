"use client";

import { useTransition } from "react";
import { Check, Loader2, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { dismissJobAction, retryJobAction } from "@/app/app/workflows/actions";

export function RecoveryActions({
  jobId,
  label,
  canRetry,
  canDismiss,
}: {
  jobId: string;
  label: string;
  canRetry: boolean;
  canDismiss: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const run = (action: typeof retryJobAction) =>
    startTransition(async () => {
      const result = await action(jobId);
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    });
  return (
    <div className="flex flex-wrap gap-2">
      {canRetry ? (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => run(retryJobAction)}
          aria-label={`Retry: ${label}`}
        >
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCw aria-hidden />}
          Retry
        </Button>
      ) : null}
      {canDismiss ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => run(dismissJobAction)}
          aria-label={`Dismiss: ${label}`}
        >
          <Check aria-hidden />
          Dismiss
        </Button>
      ) : null}
    </div>
  );
}
