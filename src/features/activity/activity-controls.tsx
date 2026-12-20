"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { exportActivityAction } from "@/app/app/activity/actions";
import {
  activityQuery,
  ACTIVITY_PERIODS,
  ACTOR_TYPES,
  type ActivityFilter,
} from "@/lib/activity/filters";
import { ACTOR_LABELS } from "./labels";

/** Period and actor filters; each change navigates (filters live in the URL). */
export function ActivityFilters({ filter }: { filter: ActivityFilter }) {
  const router = useRouter();
  const go = (next: Partial<ActivityFilter>) =>
    router.push(`/app/activity${activityQuery({ ...filter, ...next, before: null })}`);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={String(filter.days)}
        onValueChange={(v) => go({ days: Number(v) as ActivityFilter["days"] })}
      >
        <SelectTrigger className="w-36" aria-label="Period">
          <SelectValue>{`Last ${filter.days} days`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {ACTIVITY_PERIODS.map((d) => (
            <SelectItem key={d} value={String(d)}>
              Last {d} days
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {filter.kind !== "runs" ? (
        <Select
          value={filter.actor ?? "any"}
          onValueChange={(v) => go({ actor: v === "any" ? null : (v as ActivityFilter["actor"]) })}
        >
          <SelectTrigger className="w-36" aria-label="Actor">
            <SelectValue>{filter.actor ? ACTOR_LABELS[filter.actor] : "Any actor"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any actor</SelectItem>
            {ACTOR_TYPES.map((a) => (
              <SelectItem key={a} value={a}>
                {ACTOR_LABELS[a]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

export function ExportActivityButton({ filter }: { filter: ActivityFilter }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      onClick={() =>
        startTransition(async () => {
          const query = Object.fromEntries(
            new URLSearchParams(activityQuery({ ...filter, before: null })).entries(),
          );
          const result = await exportActivityAction(query);
          if (!result.ok) {
            toast.error(result.message);
            return;
          }
          const url = URL.createObjectURL(
            new Blob([result.csv], { type: "text/csv;charset=utf-8" }),
          );
          const a = document.createElement("a");
          a.href = url;
          a.download = `leadpilot-activity-${new Date().toISOString().slice(0, 10)}.csv`;
          a.click();
          URL.revokeObjectURL(url);
          toast.success(`Exported ${result.rows} ${result.rows === 1 ? "entry" : "entries"}.`);
        })
      }
      disabled={pending}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
      Export CSV
    </Button>
  );
}
