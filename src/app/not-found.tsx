import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

/** Unmatched URLs outside the app shell. Sent with every route, so it stays a Server Component. */
export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center px-4 sm:px-6">
        <Link href="/" aria-label="LeadPilot AI home" className="rounded-md">
          <Logo size="sm" />
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[14vh] pb-16">
        <div className="grid max-w-md justify-items-center gap-3 text-center">
          <p className="font-mono text-xs font-medium tracking-widest text-primary-strong uppercase">
            Error 404
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
          <p className="text-sm text-balance text-muted-foreground">
            The link may be old, or the address may have a typo.
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link href="/">Go to the home page</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/app">Open the app</Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
