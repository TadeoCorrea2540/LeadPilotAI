"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore } from "lucide-react";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { setLeadsArchivedAction } from "@/app/app/leads/actions";

export function ArchiveLeadButton({ leadId, archived }: { leadId: string; archived: boolean }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const run = () =>
    startTransition(async () => {
      const result = await setLeadsArchivedAction([leadId], !archived);
      if (!result.ok) return void toast.error(result.message);
      toast.success(result.message);
      if (!archived) router.push("/app/leads");
    });

  if (archived) {
    return (
      <Button variant="outline" onClick={run} disabled={pending}>
        <ArchiveRestore aria-hidden />
        Restore
      </Button>
    );
  }
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={pending}>
          <Archive aria-hidden />
          Archive
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Archive this lead?</AlertDialogTitle>
          <AlertDialogDescription>
            It leaves the active list and pipeline. Nothing is deleted: you can restore it from
            Archived.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={run}>Archive</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
