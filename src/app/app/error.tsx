"use client";

import { useEffect } from "react";
import { CircleAlert, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

export default function AppError({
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
    <Empty className="border border-border bg-card py-14">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CircleAlert className="text-danger" aria-hidden />
        </EmptyMedia>
        <EmptyTitle className="text-base">
          <h1>This page couldn&apos;t load</h1>
        </EmptyTitle>
        <EmptyDescription>
          Something went wrong on our side. Try again; if it keeps happening, refresh the page.
          {error.digest ? (
            <span className="mt-2 block font-mono text-xs">Reference: {error.digest}</span>
          ) : null}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={retry} variant="outline">
          <RotateCw aria-hidden />
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  );
}
