"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Save, Send, Undo2, X } from "lucide-react";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  approveDraftAction,
  rejectDraftAction,
  saveDraftAction,
  sendDraftAction,
} from "@/app/app/email/actions";

export type EditableDraft = {
  id: string;
  subject: string;
  body: string;
  version: number;
  contentHash: string;
  status: string;
  blocking: boolean;
};

type Dialogs = "save" | "reject" | "send" | null;

/**
 * Subject/body editor with the approval actions. Approve and Send act on the
 * saved version only (its version + content hash), never on unsaved edits.
 * Remount with key={id:version} to pick up a new version.
 */
export function DraftEditor({
  draft,
  recipient,
  canEdit,
  deliverySimulated,
}: {
  draft: EditableDraft;
  recipient: { name: string; email: string };
  canEdit: boolean;
  deliverySimulated: boolean;
}) {
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [reason, setReason] = useState("");
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const editable =
    canEdit && ["pending_approval", "approved", "rejected", "failed"].includes(draft.status);
  const dirty = subject !== draft.subject || body !== draft.body;
  const canApprove = canEdit && draft.status === "pending_approval" && !dirty && !draft.blocking;
  const canReject = canEdit && ["pending_approval", "approved"].includes(draft.status) && !dirty;
  const canSend = canEdit && ["approved", "failed"].includes(draft.status) && !dirty;

  const act = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    startTransition(async () => {
      const result = await fn();
      setDialog(null);
      if (!result.ok) return void toast.error(result.message);
      toast.success(result.message);
      // Follow the draft to its new tab instead of jumping to the next one.
      router.replace(`/app/email?draft=${draft.id}`, { scroll: false });
    });

  const save = () => act(() => saveDraftAction(draft.id, draft.version, subject, body));

  if (!editable) {
    return (
      <div className="grid gap-3">
        <div className="grid gap-1">
          <span className="text-xs font-medium text-muted-foreground">Subject</span>
          <p className="text-sm font-medium break-words">{draft.subject}</p>
        </div>
        <div className="grid gap-1">
          <span className="text-xs font-medium text-muted-foreground">Body</span>
          <div className="rounded-md border border-border bg-muted/40 p-3 text-sm leading-relaxed break-words whitespace-pre-wrap">
            {draft.body}
          </div>
        </div>
        {canSend ? <SendButton onClick={() => setDialog("send")} pending={pending} /> : null}
        <SendDialog
          open={dialog === "send"}
          onOpenChange={(o) => setDialog(o ? "send" : null)}
          onConfirm={() => act(() => sendDraftAction(draft.id, draft.version, draft.contentHash))}
          recipient={recipient}
          version={draft.version}
          simulated={deliverySimulated}
        />
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="draft-subject">Subject</Label>
        <Input
          id="draft-subject"
          value={subject}
          maxLength={200}
          onChange={(e) => setSubject(e.target.value)}
          disabled={pending}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="draft-body">Body</Label>
        <Textarea
          id="draft-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="min-h-72 leading-relaxed"
          maxLength={10_000}
          disabled={pending}
        />
        <p className="text-xs text-muted-foreground">
          {dirty
            ? "Unsaved changes. Saving creates a new version and checks it again; approve and send act on saved versions only."
            : `Version ${draft.version}. Plain text, sent exactly as shown.`}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {dirty ? (
          <>
            <Button
              onClick={() => (draft.status === "approved" ? setDialog("save") : save())}
              disabled={pending || !subject.trim() || !body.trim()}
            >
              <Save aria-hidden />
              Save changes
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setSubject(draft.subject);
                setBody(draft.body);
              }}
              disabled={pending}
            >
              <Undo2 aria-hidden />
              Discard
            </Button>
          </>
        ) : null}
        {draft.status === "pending_approval" ? (
          <Button
            onClick={() =>
              act(() => approveDraftAction(draft.id, draft.version, draft.contentHash))
            }
            disabled={!canApprove || pending}
            title={draft.blocking ? "Fix the flagged placeholders first" : undefined}
          >
            <Check aria-hidden />
            Approve
          </Button>
        ) : null}
        {canSend ? <SendButton onClick={() => setDialog("send")} pending={pending} /> : null}
        {canReject ? (
          <Button variant="outline" onClick={() => setDialog("reject")} disabled={pending}>
            <X aria-hidden />
            Reject
          </Button>
        ) : null}
      </div>

      <AlertDialog open={dialog === "save"} onOpenChange={(o) => setDialog(o ? "save" : null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Save and revoke the approval?</AlertDialogTitle>
            <AlertDialogDescription>
              This draft is approved as written. Saving an edit creates version {draft.version + 1}{" "}
              and revokes the approval, so it can&apos;t be sent until someone approves the new
              text.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={save}>Save new version</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={dialog === "reject"} onOpenChange={(o) => setDialog(o ? "reject" : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject this draft?</DialogTitle>
            <DialogDescription>
              It won&apos;t be sent. The reason is kept in the approval history and helps whoever
              rewrites it.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="reject-reason">Reason (optional)</Label>
            <Textarea
              id="reject-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
              placeholder="e.g. Too generic; mention their clinic network."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={pending}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => act(() => rejectDraftAction(draft.id, draft.version, reason))}
              disabled={pending}
            >
              Reject draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SendDialog
        open={dialog === "send"}
        onOpenChange={(o) => setDialog(o ? "send" : null)}
        onConfirm={() => act(() => sendDraftAction(draft.id, draft.version, draft.contentHash))}
        recipient={recipient}
        version={draft.version}
        simulated={deliverySimulated}
      />
    </div>
  );
}

function SendButton({ onClick, pending }: { onClick: () => void; pending: boolean }) {
  return (
    <Button onClick={onClick} disabled={pending}>
      <Send aria-hidden />
      Send
    </Button>
  );
}

function SendDialog({
  open,
  onOpenChange,
  onConfirm,
  recipient,
  version,
  simulated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  recipient: { name: string; email: string };
  version: number;
  simulated: boolean;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Send this email?</AlertDialogTitle>
          <AlertDialogDescription>
            Version {version} goes to {recipient.name} &lt;{recipient.email}&gt; exactly as
            approved. One email, one recipient.
            {simulated
              ? " Delivery is simulated here: nothing is transmitted, and the email is recorded and labeled as a simulated send."
              : " This sends a real email through Gmail."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            {simulated ? "Send (simulated)" : "Send email"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
