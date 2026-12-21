"use client";

import { useState } from "react";
import { Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * A chart and its table twin: every value is readable without hovering,
 * and the table is the screen-reader view.
 */
export function ChartCard({
  title,
  description,
  chart,
  table,
  empty,
  footer,
  className,
  id,
}: {
  title: string;
  description?: React.ReactNode;
  chart: React.ReactNode;
  table: React.ReactNode;
  /** Shown instead of the chart and the toggle when there is nothing to plot. */
  empty?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  id: string;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Card className={className} data-chart={id}>
      <CardHeader>
        <CardTitle>
          <h2 id={`${id}-title`}>{title}</h2>
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
        {empty ? null : (
          <CardAction>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 px-2 text-muted-foreground"
              aria-pressed={showTable}
              onClick={() => setShowTable((v) => !v)}
            >
              <Table2 className="size-3.5" aria-hidden />
              {showTable ? "Chart" : "Table"}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="grid gap-3">
        {empty ?? (
          <>
            {/* The table is always the accessible view; the drawn chart is visual only. */}
            {/* Clipped to 1px, the table's own scroll box would be an unreachable scroll area. */}
            <div className={showTable ? undefined : "sr-only [&>div]:overflow-visible"}>
              {table}
            </div>
            {showTable ? null : <div aria-hidden>{chart}</div>}
          </>
        )}
        {footer}
      </CardContent>
    </Card>
  );
}
