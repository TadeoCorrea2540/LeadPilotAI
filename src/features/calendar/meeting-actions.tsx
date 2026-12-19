"use client";

import { useState, useTransition } from "react";
import { CalendarClock, X } from "lucide-react";
import { toast } from "sonner";
import {
  cancelMeetingAction,
  rescheduleMeetingAction,
  resolveMeetingAction,
} from "@/app/app/calendar/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { dateInZone } from "@/lib/calendar/time";
import { MODE_NOTE, type CalendarMode } from "./labels";
import { meetingWhen } from "./meeting-summary";
import { SlotPicker, type PickedSlot } from "./slot-picker";

export type MeetingForActions = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: string;
  /** The meeting has already ended (computed on the server). */
  ended: boolean;
};

type Result = { ok: boolean; message: string };
const report = (r: Result) => (r.ok ? toast.success(r.message) : toast.error(r.message));

function RescheduleDialog({
  meeting,
  timeZone,
  mode,
}: {
  meeting: MeetingForActions;
  timeZone: string;
  mode: CalendarMode;
}) {
  const [open, setOpen] = useState(false);
  const [slot, setSlot] = useState<PickedSlot | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [requestId, setRequestId] = useState("");
  const [pending, startTransition] = useTransition();
  const minutes = Math.round((Date.parse(meeting.endsAt) - Date.parse(meeting.startsAt)) / 60_000);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setSlot(null);
          setConfirming(false);
          setRequestId(crypto.randomUUID());
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <CalendarClock aria-hidden />
          Reschedule
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reschedule “{meeting.title}”</DialogTitle>
          <DialogDescription>
            Now: {meetingWhen(meeting.startsAt, meeting.endsAt, timeZone)}. {MODE_NOTE[mode]}
          </DialogDescription>
        </DialogHeader>
        {!confirming ? (
          <>
            <SlotPicker
              idPrefix={`reschedule-${meeting.id}`}
              timeZone={timeZone}
              initialDate={dateInZone(new Date(meeting.startsAt), timeZone)}
              initialDuration={[15, 30, 45, 60].includes(minutes) ? minutes : 30}
              excludeAppointmentId={meeting.id}
              value={slot}
              onChange={setSlot}
            />
            <DialogFooter>
              <Button type="button" disabled={!slot} onClick={() => setConfirming(true)}>
                Review
              </Button>
            </DialogFooter>
          </>
        ) : slot ? (
          <>
            <p className="text-sm">
              Move to{" "}
              <strong className="tabular-nums">
                {meetingWhen(slot.start, slot.end, timeZone)}
              </strong>
              ?
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
                Back
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const r = await rescheduleMeetingAction({
                      appointmentId: meeting.id,
                      start: slot.start,
                      durationMinutes: slot.durationMinutes,
                      requestId,
                    });
                    report(r);
                    if (r.ok) setOpen(false);
                    else setConfirming(false);
                  })
                }
              >
                {pending ? "Moving…" : "Move meeting"}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({ meeting, timeZone }: { meeting: MeetingForActions; timeZone: string }) {
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <X aria-hidden />
          Cancel
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel this meeting?</AlertDialogTitle>
          <AlertDialogDescription>
            {meeting.title}, {meetingWhen(meeting.startsAt, meeting.endsAt, timeZone)}. The calendar
            event is removed and the time is free again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor={`cancel-reason-${meeting.id}`}>
            Reason <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Textarea
            id={`cancel-reason-${meeting.id}`}
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep meeting</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                report(await cancelMeetingAction({ appointmentId: meeting.id, reason }));
              })
            }
          >
            Cancel meeting
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ResolveButton({ meeting, created }: { meeting: MeetingForActions; created: boolean }) {
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant={created ? "outline" : "ghost"} size="sm">
          {created ? "Event was created" : "Wasn't created"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {created ? "Mark the meeting as booked?" : "Mark the meeting as not booked?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {created
              ? "Only if you found the event in the calendar. The lead moves to Meeting scheduled."
              : "Only if the event is not in the calendar. The time becomes free again; book a new slot if you still want the meeting."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Back</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                report(await resolveMeetingAction({ appointmentId: meeting.id, created }));
              })
            }
          >
            {created ? "Mark as booked" : "Mark as not booked"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** The actions a meeting allows in its current state. */
export function MeetingActions({
  meeting,
  timeZone,
  mode,
}: {
  meeting: MeetingForActions;
  timeZone: string;
  mode: CalendarMode;
}) {
  if (meeting.status === "needs_review") {
    return (
      <div className="flex flex-wrap gap-2">
        <ResolveButton meeting={meeting} created />
        <ResolveButton meeting={meeting} created={false} />
      </div>
    );
  }
  if (meeting.status === "confirmed" || meeting.status === "rescheduled") {
    if (meeting.ended) return null;
    return (
      <div className="flex flex-wrap gap-2">
        <RescheduleDialog meeting={meeting} timeZone={timeZone} mode={mode} />
        <CancelDialog meeting={meeting} timeZone={timeZone} />
      </div>
    );
  }
  return null;
}
