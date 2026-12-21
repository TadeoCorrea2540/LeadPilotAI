import type { Metadata } from "next";

export const metadata: Metadata = { title: "Form not available", robots: { index: false } };

/** Unknown address, or the workspace turned its form off or gave it a new address. */
export default function LeadFormNotFound() {
  return (
    <main className="mx-auto grid w-full max-w-xl gap-2 p-4 sm:p-10">
      <h1 className="text-lg font-semibold tracking-tight">This form is not available</h1>
      <p className="text-sm text-muted-foreground">
        The link may be old, or the form may have been turned off. Contact the company another way.
      </p>
    </main>
  );
}
