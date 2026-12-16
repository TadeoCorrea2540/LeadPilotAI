"use client";

import { useEffect, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FlaskConical, Loader2, RotateCcw } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { resetDemoAction } from "@/app/app/actions";
import { useShell } from "./shell-context";

export function DemoBanner({
  expiresIn,
  isAnonymous,
}: {
  expiresIn: string | null;
  isAnonymous: boolean;
}) {
  const { setResetDialogOpen } = useShell();
  return (
    <div
      role="region"
      aria-label="Demo workspace"
      className="flex items-start gap-2.5 border-b border-ai/25 bg-ai-subtle px-4 py-2 text-sm text-ai-strong sm:items-center lg:px-6"
    >
      <FlaskConical className="mt-0.5 size-4 shrink-0 sm:mt-0" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="min-w-[min(100%,18rem)] flex-1">
          <span className="font-medium">Demo workspace.</span> Fictional sample data; external
          actions are simulated.
          {expiresIn && expiresIn !== "expired" ? (
            <span className="tabular-nums"> Deleted in {expiresIn}.</span>
          ) : null}
        </p>
        <div className="-ml-2 flex items-center gap-1.5 sm:ml-0">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-ai-strong hover:bg-ai/10 hover:text-ai-strong"
            onClick={() => setResetDialogOpen(true)}
          >
            <RotateCcw aria-hidden />
            Reset demo
          </Button>
          {isAnonymous ? (
            <Button size="sm" variant="outline" className="h-7" asChild>
              <Link href="/sign-up">Create account</Link>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Confirmation for "Reset demo"; opened from the banner, workspace menu or ⌘K. */
export function DemoResetDialog() {
  const { resetDialogOpen, setResetDialogOpen } = useShell();
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // resetDemoAction redirects to /app?demo=reset; confirm, then clean the URL.
  useEffect(() => {
    if (searchParams.get("demo") === "reset") {
      toast.success("Demo data restored.");
      router.replace(pathname);
    }
  }, [searchParams, router, pathname]);

  function reset() {
    startTransition(async () => {
      const result = await resetDemoAction();
      if (result && !result.ok) toast.error(result.message);
      setResetDialogOpen(false);
    });
  }

  return (
    <AlertDialog
      open={resetDialogOpen}
      onOpenChange={(open) => !pending && setResetDialogOpen(open)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reset the demo?</AlertDialogTitle>
          <AlertDialogDescription>
            Everything you changed in this demo workspace — leads, drafts, meetings — is replaced
            with the original sample data. Other visitors&apos; demos are not affected.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              reset();
            }}
            disabled={pending}
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {pending ? "Resetting…" : "Reset demo"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
