"use client";

import { ErrorScreen } from "@/components/layout/error-screen";

/** Errors outside the app shell (landing, sign-in, demo, onboarding). */
export default function RootError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <ErrorScreen error={error} retry={retry} />;
}
