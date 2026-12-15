"use client";

import { useState } from "react";
import { ArchiveIcon, MoreHorizontalIcon, PencilIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";

export function ToastDemos() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        onClick={() =>
          toast.success("Lead saved", { description: "Marisol Ortega · Halcyon Freight" })
        }
      >
        Success toast
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.info("Qualification queued", { description: "Runs on the simulated AI provider." })
        }
      >
        Info toast
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.warning("Needs human review", { description: "Confidence below threshold." })
        }
      >
        Warning toast
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.error("HubSpot sync failed", { description: "Rate limited. Retrying in 2 min." })
        }
      >
        Error toast
      </Button>
    </div>
  );
}

export function OverlayDemos() {
  const [approved, setApproved] = useState(false);

  return (
    <div className="flex flex-wrap gap-2">
      <Dialog>
        <DialogTrigger asChild>
          <Button>Approve email…</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve this draft?</DialogTitle>
            <DialogDescription>
              Version 3 will be sent to marisol@halcyonfreight.example. Editing the draft later
              revokes this approval.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-3">
            <Switch id="confirm" checked={approved} onCheckedChange={setApproved} />
            <Label htmlFor="confirm">I reviewed the recipient and content</Label>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <DialogClose asChild>
              <Button disabled={!approved} onClick={() => toast.success("Draft approved")}>
                Approve
              </Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Sheet>
        <SheetTrigger asChild>
          <Button variant="outline">Open lead panel</Button>
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Edit lead</SheetTitle>
            <SheetDescription>Changes are saved to the activity timeline.</SheetDescription>
          </SheetHeader>
          <div className="grid gap-4 px-4">
            <div className="grid gap-1.5">
              <Label htmlFor="sheet-name">Contact name</Label>
              <Input id="sheet-name" defaultValue="Marisol Ortega" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sheet-title">Job title</Label>
              <Input id="sheet-title" defaultValue="Head of Operations" />
            </div>
          </div>
          <SheetFooter>
            <Button>Save changes</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Lead actions">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          <DropdownMenuItem>
            <SparklesIcon />
            Rerun qualification
          </DropdownMenuItem>
          <DropdownMenuItem>
            <PencilIcon />
            Edit
            <DropdownMenuShortcut>E</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive">
            <ArchiveIcon />
            Archive
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
