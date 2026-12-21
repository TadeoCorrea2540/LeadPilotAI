"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The dashboard charts, with Recharts (the app's largest dependency) in its own
 * chunk, so the rest of the page is interactive without waiting for it. Recharts
 * draws only in the browser, so nothing is lost by skipping the server render.
 * The box keeps the charts' height; each chart's table is in the server's HTML.
 */
const Acquisition = dynamic(() => import("./charts").then((m) => m.AcquisitionChart), {
  ssr: false,
  loading: () => <Skeleton className="size-full" />,
});
const Score = dynamic(() => import("./charts").then((m) => m.ScoreChart), {
  ssr: false,
  loading: () => <Skeleton className="size-full" />,
});

export function AcquisitionChart(props: ComponentProps<typeof Acquisition>) {
  return (
    <div className="h-60">
      <Acquisition {...props} />
    </div>
  );
}

export function ScoreChart(props: ComponentProps<typeof Score>) {
  return (
    <div className="h-60">
      <Score {...props} />
    </div>
  );
}
