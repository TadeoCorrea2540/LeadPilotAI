"use client";

import { ErrorScreen } from "@/components/layout/error-screen";
import { ThemeScript } from "@/components/theme/theme-script";
import "./globals.css";

/** Last resort: the root layout itself failed, so this renders its own document. */
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <title>Something went wrong · LeadPilot AI</title>
        <ThemeScript />
      </head>
      <body className="flex min-h-full flex-col">
        <ErrorScreen error={error} retry={retry} />
      </body>
    </html>
  );
}
