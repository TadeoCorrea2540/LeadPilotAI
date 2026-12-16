"use client";

import { useState, useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { requestDraftAction } from "@/app/app/email/actions";
import { TONES, TONE_META, type Tone } from "@/lib/email/tones";

/**
 * Tone picker + "Draft email" / "Regenerate". Regenerating an approved draft
 * asks first, because it revokes the approval.
 */
export function DraftRequest({
  leadId,
  draftId = null,
  defaultTone,
  running,
  revokesApproval = false,
}: {
  leadId: string;
  draftId?: string | null;
  defaultTone: Tone;
  running: boolean;
  revokesApproval?: boolean;
}) {
  const [tone, setTone] = useState<Tone>(defaultTone);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();
  const busy = pending || running;
  const idle = draftId ? "Regenerate" : "Draft email";

  const submit = () =>
    startTransition(async () => {
      const result = await requestDraftAction(leadId, tone, draftId, crypto.randomUUID());
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={tone} onValueChange={(v) => setTone(v as Tone)} disabled={busy}>
        <SelectTrigger className="w-40" aria-label="Tone">
          <SelectValue>{TONE_META[tone].label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {TONES.map((t) => (
            <SelectItem key={t} value={t}>
              <span className="grid">
                <span>{TONE_META[t].label}</span>
                <span className="text-xs text-muted-foreground">{TONE_META[t].description}</span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant={draftId ? "outline" : "default"}
        onClick={() => (revokesApproval ? setConfirming(true) : submit())}
        disabled={busy}
      >
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
        {busy ? "Drafting…" : idle}
      </Button>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Regenerate an approved draft?</AlertDialogTitle>
            <AlertDialogDescription>
              The new text replaces this version and revokes its approval. Someone will need to
              approve the new version before it can be sent.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={submit}>Regenerate</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
