import Link from "next/link";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";

export default function AppNotFound() {
  return (
    <Empty className="border border-border bg-card py-14">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Compass aria-hidden />
        </EmptyMedia>
        <EmptyTitle>Page not found</EmptyTitle>
        <EmptyDescription>
          This page doesn&apos;t exist or you don&apos;t have access to it.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild variant="outline">
          <Link href="/app">Back to overview</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
