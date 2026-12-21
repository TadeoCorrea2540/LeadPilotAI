import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, CalendarX2 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { MEETING_DOT, MEETING_STATUS, MODE_NOTE } from "@/features/calendar/labels";
import { JobPoller } from "@/features/leads/qualify-button";
import { requireMember } from "@/lib/auth/session";
import {
  CALENDAR_VIEWS,
  monthGrid,
  viewRange,
  weekDays,
  type CalendarView,
} from "@/lib/calendar/grid";
import { dateInZone, dayLabel, isDate, timeLabel, zoneAbbreviation } from "@/lib/calendar/time";
import { cn } from "@/lib/utils";
import { calendarInfo, listAppointments, type Appointment } from "@/services/calendar/scheduling";

export const metadata: Metadata = { title: "Calendar" };

type Props = { searchParams: Promise<{ view?: string | string[]; date?: string | string[] }> };

export default function CalendarPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<CalendarSkeleton />}>
      <CalendarContent searchParams={searchParams} />
    </Suspense>
  );
}

const VIEW_LABEL: Record<CalendarView, string> = { month: "Month", week: "Week", agenda: "Agenda" };

const href = (view: CalendarView, date: string) => `/app/calendar?view=${view}&date=${date}`;

function titleFor(view: CalendarView, date: string, to: string) {
  if (view === "month")
    return dayLabel(date, { weekday: undefined, day: undefined, year: "numeric", month: "long" });
  const opts = { weekday: undefined, year: "numeric" } as const;
  const from = view === "week" ? weekDays(date)[0]! : date;
  return `${dayLabel(from, { weekday: undefined })} – ${dayLabel(to, opts)}`;
}

async function CalendarContent({ searchParams }: Props) {
  const query = await searchParams;
  const ctx = await requireMember("data.view");
  const info = await calendarInfo(ctx);
  const today = dateInZone(new Date(), info.timeZone);
  const view: CalendarView = (CALENDAR_VIEWS as readonly string[]).includes(String(query.view))
    ? (query.view as CalendarView)
    : "week";
  const date = isDate(query.date) ? query.date : today;
  const range = viewRange(view, date);
  const appointments = await listAppointments(ctx, {
    from: range.from,
    to: range.to,
    timeZone: info.timeZone,
    includeInactive: view === "agenda",
  });
  const byDay = new Map<string, Appointment[]>();
  for (const a of appointments) {
    const day = dateInZone(new Date(a.startsAt), info.timeZone);
    byDay.set(day, [...(byDay.get(day) ?? []), a]);
  }
  const zone = zoneAbbreviation(new Date(), info.timeZone);

  return (
    <div>
      <JobPoller
        active={appointments.some((a) => a.status === "proposed")}
        label="Booking in progress"
      />
      <PageHeader
        title="Calendar"
        description="Meetings with leads. Book them from a lead's page; each one is confirmed by a person first."
        actions={
          <>
            {ctx.isDemo ? <Badge variant="simulated">Demo data</Badge> : null}
            <Badge
              variant={info.mode === "google" ? "info" : "simulated"}
              title={MODE_NOTE[info.mode]}
            >
              {info.mode === "google" ? "Google Calendar" : "Calendar: simulated"}
            </Badge>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="icon-sm" aria-label="Previous">
            <Link href={href(view, range.prev)}>
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <Button asChild variant="outline" size="icon-sm" aria-label="Next">
            <Link href={href(view, range.next)}>
              <ChevronRight aria-hidden />
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={href(view, today)}>Today</Link>
          </Button>
          <h2 className="ml-1 text-base font-semibold tabular-nums" data-testid="calendar-range">
            {titleFor(view, date, range.to)}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-xs text-muted-foreground" data-testid="calendar-zone">
            Times in {info.timeZone}
            {zone !== info.timeZone ? ` (${zone})` : ""}
          </p>
          <nav aria-label="Calendar view" className="flex rounded-md border border-border p-0.5">
            {CALENDAR_VIEWS.map((v) => (
              <Link
                key={v}
                href={href(v, date)}
                aria-current={v === view ? "page" : undefined}
                className={cn(
                  "rounded-sm px-2.5 py-1 text-sm",
                  v === view
                    ? "bg-muted font-medium"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {VIEW_LABEL[v]}
              </Link>
            ))}
          </nav>
        </div>
      </div>

      {view === "month" ? (
        <MonthView date={date} today={today} byDay={byDay} timeZone={info.timeZone} />
      ) : view === "week" ? (
        <WeekView date={date} today={today} byDay={byDay} timeZone={info.timeZone} />
      ) : (
        <AgendaView
          appointments={appointments}
          byDay={byDay}
          today={today}
          timeZone={info.timeZone}
        />
      )}
    </div>
  );
}

function MeetingChip({
  a,
  timeZone,
  compact = false,
}: {
  a: Appointment;
  timeZone: string;
  compact?: boolean;
}) {
  const status = MEETING_STATUS[a.status];
  return (
    <Link
      href={`/app/leads/${a.leadId}#meetings`}
      className="flex min-h-6 min-w-0 items-center gap-1.5 rounded-sm px-1 text-xs hover:bg-muted"
      title={`${a.title} · ${a.leadName} · ${status?.label ?? a.status}`}
    >
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", MEETING_DOT[a.status])} />
      <span className="shrink-0 text-muted-foreground tabular-nums">
        {timeLabel(new Date(a.startsAt), timeZone)}
      </span>
      <span className="sr-only xl:not-sr-only xl:truncate">{compact ? a.leadName : a.title}</span>
      <span className="sr-only">, {status?.label ?? a.status}</span>
    </Link>
  );
}

function MonthView({
  date,
  today,
  byDay,
  timeZone,
}: {
  date: string;
  today: string;
  byDay: Map<string, Appointment[]>;
  timeZone: string;
}) {
  const month = date.slice(0, 7);
  const weeks = monthGrid(date);
  return (
    <div className="overflow-hidden rounded-lg border border-border" data-testid="calendar-month">
      <div className="grid grid-cols-7 border-b border-border bg-muted text-xs text-muted-foreground">
        {weeks[0]!.map((d) => (
          <div key={d} className="px-2 py-1.5">
            {dayLabel(d, { month: undefined, day: undefined })}
          </div>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0]} className="grid grid-cols-7 border-b border-border last:border-b-0">
          {week.map((d) => {
            const items = byDay.get(d) ?? [];
            return (
              <div
                key={d}
                className={cn(
                  "min-h-16 border-r border-border p-1 last:border-r-0 md:min-h-24",
                  d.slice(0, 7) !== month && "bg-muted/50 text-muted-foreground",
                )}
              >
                <Link
                  href={href("agenda", d)}
                  aria-label={`${dayLabel(d)}: ${items.length} meeting${items.length === 1 ? "" : "s"}`}
                  className={cn(
                    "mb-0.5 inline-flex size-6 items-center justify-center rounded-full text-xs tabular-nums hover:bg-muted",
                    d === today && "bg-primary text-primary-foreground hover:bg-primary-hover",
                  )}
                >
                  {Number(d.slice(8))}
                </Link>
                {/* Phones: a dot per meeting; wider screens: the first ones by name. */}
                <div className="flex flex-wrap gap-0.5 md:hidden" aria-hidden>
                  {items.slice(0, 4).map((a) => (
                    <span
                      key={a.id}
                      className={cn("size-1.5 rounded-full", MEETING_DOT[a.status])}
                    />
                  ))}
                </div>
                <div className="hidden gap-0.5 md:grid">
                  {items.slice(0, 3).map((a) => (
                    <MeetingChip key={a.id} a={a} timeZone={timeZone} compact />
                  ))}
                  {items.length > 3 ? (
                    <Link
                      href={href("agenda", d)}
                      className="flex min-h-6 items-center px-1 text-xs text-muted-foreground hover:underline"
                    >
                      +{items.length - 3} more
                    </Link>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function WeekView({
  date,
  today,
  byDay,
  timeZone,
}: {
  date: string;
  today: string;
  byDay: Map<string, Appointment[]>;
  timeZone: string;
}) {
  return (
    <div
      className="grid overflow-hidden rounded-lg border border-border xl:grid-cols-7"
      data-testid="calendar-week"
    >
      {weekDays(date).map((d) => {
        const items = byDay.get(d) ?? [];
        return (
          <section
            key={d}
            aria-label={dayLabel(d)}
            className="grid content-start gap-1 border-b border-border p-2 last:border-b-0 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-x-3 sm:p-3 xl:min-h-48 xl:grid-cols-1 xl:border-r xl:border-b-0 xl:p-2 xl:last:border-r-0"
          >
            <h3
              className={cn(
                "text-xs font-medium",
                d === today ? "text-primary-strong" : "text-muted-foreground",
              )}
            >
              {dayLabel(d)}
              {d === today ? <span className="sr-only"> (today)</span> : null}
            </h3>
            <div className="grid min-w-0 content-start gap-1">
              {items.length ? (
                items.map((a) => (
                  <Link
                    key={a.id}
                    href={`/app/leads/${a.leadId}#meetings`}
                    className="grid gap-0.5 rounded-md border border-border bg-card p-2 text-xs hover:bg-muted"
                  >
                    <span className="flex items-center gap-1.5 text-muted-foreground tabular-nums">
                      <span
                        aria-hidden
                        className={cn("size-1.5 rounded-full", MEETING_DOT[a.status])}
                      />
                      {timeLabel(new Date(a.startsAt), timeZone)}–
                      {timeLabel(new Date(a.endsAt), timeZone)}
                    </span>
                    <span className="font-medium break-words">{a.title}</span>
                    <span className="text-muted-foreground">
                      {a.leadName} · {MEETING_STATUS[a.status]?.label ?? a.status}
                      {a.provider === "simulated" ? " · Simulated" : ""}
                    </span>
                  </Link>
                ))
              ) : (
                <p className="text-xs text-muted-foreground xl:sr-only">No meetings</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function AgendaView({
  appointments,
  byDay,
  today,
  timeZone,
}: {
  appointments: Appointment[];
  byDay: Map<string, Appointment[]>;
  today: string;
  timeZone: string;
}) {
  if (!appointments.length) {
    return (
      <Empty className="border border-dashed border-border" data-testid="calendar-empty">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CalendarX2 aria-hidden />
          </EmptyMedia>
          <EmptyTitle>No meetings in these two weeks</EmptyTitle>
          <EmptyDescription>
            Open a lead and choose Schedule to book a meeting in a free slot.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="grid gap-4" data-testid="calendar-agenda">
      {[...byDay.entries()].map(([day, items]) => (
        <section key={day} aria-label={dayLabel(day)} className="grid gap-2">
          <h3 className="text-sm font-medium">
            {dayLabel(day, { year: "numeric" })}
            {day === today ? <span className="ml-2 text-xs text-primary-strong">Today</span> : null}
          </h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {items.map((a) => {
              const status = MEETING_STATUS[a.status] ?? {
                label: a.status,
                variant: "neutral" as const,
              };
              return (
                <li key={a.id}>
                  <Link
                    href={`/app/leads/${a.leadId}#meetings`}
                    className="grid gap-1 p-3 text-sm hover:bg-muted sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:items-center sm:gap-4"
                  >
                    <span className="text-muted-foreground tabular-nums">
                      {timeLabel(new Date(a.startsAt), timeZone)} –{" "}
                      {timeLabel(new Date(a.endsAt), timeZone)}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium break-words">{a.title}</span>
                      <span className="block text-xs text-muted-foreground">{a.leadName}</span>
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      <Badge variant={status.variant}>{status.label}</Badge>
                      {a.provider === "simulated" ? (
                        <Badge variant="simulated">Simulated</Badge>
                      ) : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CalendarSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading calendar">
      <div className="mb-6 grid gap-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="mb-4 flex items-center gap-2">
        <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
        <Skeleton className="h-8 w-56" />
      </div>
      <Skeleton className="h-96 w-full" />
    </div>
  );
}
