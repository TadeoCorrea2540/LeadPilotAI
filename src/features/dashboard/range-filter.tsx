"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarRange, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type RangeContext = { pending: boolean; go: (href: string) => void };
const Ctx = createContext<RangeContext>({ pending: false, go: () => {} });

/**
 * Period changes run as a transition: the current numbers stay on screen,
 * dimmed, until the new ones are ready — no skeleton flash, no layout jump.
 */
export function RangeProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (href: string) => start(() => router.push(href, { scroll: false }));
  return <Ctx.Provider value={{ pending, go }}>{children}</Ctx.Provider>;
}

export function PendingRegion({ children }: { children: React.ReactNode }) {
  const { pending } = useContext(Ctx);
  return (
    <div
      aria-busy={pending || undefined}
      className={cn("transition-opacity duration-200", pending && "pointer-events-none opacity-60")}
    >
      {children}
    </div>
  );
}

const PRESETS = [
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "90", label: "90 days" },
] as const;

export function RangeFilter({
  current,
  fromDate,
  toDate,
  today,
  summary,
}: {
  current: string;
  fromDate: string;
  toDate: string;
  /** Latest selectable date, in the workspace time zone. */
  today: string;
  /** "Dec 10 – Dec 16 · America/New_York" */
  summary: string;
}) {
  const { go, pending } = useContext(Ctx);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(fromDate);
  const [to, setTo] = useState(toDate);
  const invalid = !from || !to || from > to || to > today;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-range={current}>
      <div
        role="group"
        aria-label="Date range"
        className="inline-flex rounded-md border border-border bg-card p-0.5"
      >
        {PRESETS.map((p) => (
          <Button
            key={p.key}
            size="sm"
            variant={current === p.key ? "secondary" : "ghost"}
            aria-pressed={current === p.key}
            className="h-7 px-2.5"
            onClick={() => go(`/app?range=${p.key}`)}
          >
            {p.label}
          </Button>
        ))}
        <Popover
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (next) {
              setFrom(fromDate);
              setTo(toDate);
            }
          }}
        >
          <PopoverTrigger asChild>
            <Button
              size="sm"
              variant={current === "custom" ? "secondary" : "ghost"}
              aria-pressed={current === "custom"}
              className="h-7 gap-1.5 px-2.5"
            >
              <CalendarRange className="size-3.5" aria-hidden />
              Custom
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72">
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (invalid) return;
                setOpen(false);
                go(`/app?range=custom&from=${from}&to=${to}`);
              }}
            >
              <p className="text-sm font-medium">Custom range</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="range-from">From</Label>
                  <Input
                    id="range-from"
                    type="date"
                    value={from}
                    max={to || today}
                    onChange={(e) => setFrom(e.target.value)}
                    required
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="range-to">To</Label>
                  <Input
                    id="range-to"
                    type="date"
                    value={to}
                    min={from}
                    max={today}
                    onChange={(e) => setTo(e.target.value)}
                    required
                  />
                </div>
              </div>
              {from && to && from > to ? (
                <p className="text-xs text-danger-strong">The start date is after the end date.</p>
              ) : null}
              <Button type="submit" size="sm" disabled={invalid}>
                <Check className="size-4" aria-hidden />
                Apply range
              </Button>
            </form>
          </PopoverContent>
        </Popover>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {pending ? "Updating…" : summary}
      </p>
    </div>
  );
}
