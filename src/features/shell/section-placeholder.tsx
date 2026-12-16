import { Construction } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { NAV_ITEMS } from "./nav";

/**
 * Honest placeholder for sections that are not built yet: says what the page
 * will do and in which milestone (TASKS.md), instead of showing fake data.
 */
export function SectionPlaceholder({
  href,
  milestone,
  features,
}: {
  href: string;
  milestone: string;
  features: string[];
}) {
  const item = NAV_ITEMS.find((i) => i.href === href);
  if (!item) throw new Error(`Unknown section ${href}`);
  const Icon = item.icon;
  return (
    <>
      <PageHeader title={item.label} description={item.description} />
      <Empty className="border border-border bg-card py-14">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon aria-hidden />
          </EmptyMedia>
          <EmptyTitle className="flex items-center gap-2">
            In development
            <Badge variant="neutral">
              <Construction aria-hidden />
              {milestone}
            </Badge>
          </EmptyTitle>
          <EmptyDescription>
            This section is part of the build plan and lands in milestone {milestone}. It will
            include:
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <ul className="grid gap-1.5 text-left text-sm text-muted-foreground">
            {features.map((f) => (
              <li key={f} className="flex gap-2">
                <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-border-strong" />
                {f}
              </li>
            ))}
          </ul>
        </EmptyContent>
      </Empty>
    </>
  );
}
