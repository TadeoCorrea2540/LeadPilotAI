"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { resolveDeliveryAction } from "@/app/app/email/actions";

/** A person settles a send whose outcome is unknown, after checking the mailbox. */
export function ResolveDelivery({ draftId }: { draftId: string }) {
  const [choice, setChoice] = useState<"sent" | "not_sent" | null>(null);
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const confirm = () =>
    startTransition(async () => {
      const result = await resolveDeliveryAction(draftId, choice === "sent", note);
      setChoice(null);
      if (!result.ok) return void toast.error(result.message);
      toast.success(result.message);
      router.replace(`/app/email?draft=${draftId}`, { scroll: false });
    });

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => setChoice("sent")}>
        <CircleCheck aria-hidden />
        It was sent
      </Button>
      <Button variant="outline" onClick={() => setChoice("not_sent")}>
        <CircleX aria-hidden />
        It was not sent
      </Button>
      <Dialog open={choice !== null} onOpenChange={(o) => !o && setChoice(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {choice === "sent" ? "Confirm the email was sent" : "Confirm the email was not sent"}
            </DialogTitle>
            <DialogDescription>
              {choice === "sent"
                ? "Only confirm after finding the message in the Sent folder. The draft is marked sent."
                : "Only confirm after checking the Sent folder. The draft moves to Failed and can be sent again."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="resolve-note">Note (optional)</Label>
            <Textarea
              id="resolve-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              placeholder="e.g. Found in Sent at 10:42."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setChoice(null)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={confirm} disabled={pending}>
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
