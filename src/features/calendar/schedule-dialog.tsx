"use client";

import { useState, useTransition } from "react";
import { CalendarPlus } from "lucide-react";
import { toast } from "sonner";
import { requestMeetingAction } from "@/app/app/calendar/actions";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MODE_NOTE, type CalendarMode } from "./labels";
import { meetingWhen } from "./meeting-summary";
import { SlotPicker, type PickedSlot } from "./slot-picker";

/**
 * Pick a free slot, then confirm it on a second screen: the confirmation is
 * the in-app approval for creating the calendar event.
 */
export function ScheduleMeetingButton({
  leadId,
  leadName,
  timeZone,
  mode,
  initialDate,
}: {
  leadId: string;
  leadName: string;
  timeZone: string;
  mode: CalendarMode;
  initialDate: string;
}) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"pick" | "confirm">("pick");
  const [slot, setSlot] = useState<PickedSlot | null>(null);
  const [title, setTitle] = useState(`Intro call — ${leadName}`);
  const [notes, setNotes] = useState("");
  const [requestId, setRequestId] = useState("");
  const [pending, startTransition] = useTransition();

  const reset = (next: boolean) => {
    setOpen(next);
    if (next) {
      setStep("pick");
      setSlot(null);
      setRequestId(crypto.randomUUID());
    }
  };

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <CalendarPlus aria-hidden />
          Schedule
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {step === "pick" ? "Schedule a meeting" : "Confirm the meeting"}
          </DialogTitle>
          <DialogDescription>{MODE_NOTE[mode]}</DialogDescription>
        </DialogHeader>

        {step === "pick" ? (
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="meeting-title">Title</Label>
              <Input
                id="meeting-title"
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <SlotPicker
              idPrefix="meeting"
              timeZone={timeZone}
              initialDate={initialDate}
              value={slot}
              onChange={setSlot}
            />
            <div className="grid gap-1.5">
              <Label htmlFor="meeting-notes">
                Notes <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                id="meeting-notes"
                rows={2}
                maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                disabled={!slot || !title.trim()}
                onClick={() => setStep("confirm")}
              >
                Review
              </Button>
            </DialogFooter>
          </div>
        ) : slot ? (
          <div className="grid gap-4">
            <dl className="grid gap-2 rounded-md border border-border bg-muted p-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Meeting</dt>
                <dd className="font-medium">{title}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">With</dt>
                <dd>{leadName}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">When ({timeZone})</dt>
                <dd className="tabular-nums" data-testid="confirm-when">
                  {meetingWhen(slot.start, slot.end, timeZone)}
                </dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              The time is checked again before the event is created. If the calendar doesn&apos;t
              answer clearly, the meeting waits for you to check instead of being created twice.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setStep("pick")}>
                Back
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const result = await requestMeetingAction({
                      leadId,
                      title: title.trim(),
                      notes: notes.trim() || undefined,
                      start: slot.start,
                      durationMinutes: slot.durationMinutes,
                      requestId,
                    });
                    if (result.ok) {
                      toast.success(result.message);
                      setOpen(false);
                    } else {
                      toast.error(result.message);
                      setStep("pick");
                      setSlot(null);
                    }
                  })
                }
              >
                {pending ? "Booking…" : "Book meeting"}
              </Button>
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
