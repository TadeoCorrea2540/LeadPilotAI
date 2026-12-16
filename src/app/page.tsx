import Link from "next/link";
import { Button } from "@/components/ui/button";

// Temporary placeholder until the marketing site lands in M10.
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="font-mono text-xs tracking-widest text-muted-foreground uppercase">
        Portfolio project · in development
      </p>
      <h1 className="text-3xl font-semibold tracking-tight">LeadPilot AI</h1>
      <p className="max-w-md text-muted-foreground">Turn every lead into an opportunity.</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link href="/demo">Explore live demo</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/sign-up">Create account</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link href="/sign-in">Sign in</Link>
        </Button>
      </div>
    </main>
  );
}
