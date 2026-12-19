"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { availabilityAction } from "@/app/app/calendar/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DURATIONS, isWeekend, WORKDAY } from "@/lib/calendar/slots";
import { timeLabel, zoneAbbreviation } from "@/lib/calendar/time";

type Availability = Extract<
  Awaited<ReturnType<typeof availabilityAction>>,
  { ok: true }
>["availability"];

export type PickedSlot = { start: string; end: string; durationMinutes: number };

const hour = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Free slots for a date and duration, fetched from the server; one can be picked. */
export function SlotPicker({
  idPrefix,
  timeZone,
  initialDate,
  initialDuration = 30,
  excludeAppointmentId,
  value,
  onChange,
}: {
  idPrefix: string;
  timeZone: string;
  initialDate: string;
  initialDuration?: number;
  excludeAppointmentId?: string;
  value: PickedSlot | null;
  onChange: (slot: PickedSlot | null) => void;
}) {
  const [date, setDate] = useState(initialDate);
  const [duration, setDuration] = useState(initialDuration);
  const [result, setResult] = useState<Availability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    startTransition(async () => {
      const r = await availabilityAction({ date, durationMinutes: duration, excludeAppointmentId });
      if (r.ok) {
        setResult(r.availability);
        setError(null);
      } else {
        setResult(null);
        setError(r.message);
      }
    });
  }, [date, duration, excludeAppointmentId]);

  const slots = result?.date === date && result.durationMinutes === duration ? result.slots : [];
  const zone = zoneAbbreviation(new Date(`${date}T12:00:00Z`), timeZone);

  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-date`}>Date</Label>
          <Input
            id={`${idPrefix}-date`}
            type="date"
            value={date}
            required
            onChange={(e) => {
              if (e.target.value) {
                setDate(e.target.value);
                onChange(null);
              }
            }}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-duration`}>Duration</Label>
          <Select
            value={String(duration)}
            onValueChange={(v) => {
              setDuration(Number(v));
              onChange(null);
            }}
          >
            <SelectTrigger id={`${idPrefix}-duration`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DURATIONS.map((d) => (
                <SelectItem key={d} value={String(d)}>
                  {d} min
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <fieldset className="grid gap-2" aria-busy={pending}>
        <legend className="mb-1 text-sm font-medium">
          Free times{" "}
          <span className="font-normal text-muted-foreground">
            ({zone === timeZone ? timeZone : `${timeZone}, ${zone}`})
          </span>
        </legend>
        {result?.warning ? (
          <p className="text-xs text-warning-strong" role="status">
            {result.warning}
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-danger-strong" role="alert">
            {error}
          </p>
        ) : pending && !slots.length ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Checking availability…
          </p>
        ) : slots.length ? (
          <div
            className="grid grid-cols-3 gap-2 sm:grid-cols-4"
            role="group"
            aria-label="Free times"
          >
            {slots.map((s) => {
              const selected = value?.start === s.start && value.durationMinutes === duration;
              return (
                <Button
                  key={s.start}
                  type="button"
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  aria-pressed={selected}
                  className="tabular-nums"
                  onClick={() => onChange({ ...s, durationMinutes: duration })}
                >
                  {timeLabel(new Date(s.start), timeZone)}
                </Button>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {isWeekend(date)
              ? `No bookable hours on weekends. Meetings are booked Monday to Friday, ${hour(WORKDAY.startMinute)}–${hour(WORKDAY.endMinute)}.`
              : "No free times left on this day. Try another date."}
          </p>
        )}
      </fieldset>
    </div>
  );
}
