"use client";

import { useEffect } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Full-page error for routes without a shell around them. */
export function ErrorScreen({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-dvh flex-1 items-start justify-center px-4 pt-[20vh] pb-16">
      <div className="grid max-w-md justify-items-center gap-3 text-center" role="alert">
        <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="text-sm text-balance text-muted-foreground">
          This page couldn&apos;t load. Try again; if it keeps happening, come back in a few
          minutes.
        </p>
        {error.digest ? (
          <p className="font-mono text-xs text-muted-foreground">Reference: {error.digest}</p>
        ) : null}
        <Button onClick={retry} variant="outline" className="mt-3">
          <RotateCw aria-hidden />
          Try again
        </Button>
      </div>
    </main>
  );
}
