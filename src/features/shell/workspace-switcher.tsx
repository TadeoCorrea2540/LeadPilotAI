"use client";

import { useTransition } from "react";
import Link from "next/link";
import { Check, ChevronsUpDown, FlaskConical, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { switchWorkspaceAction } from "@/app/app/actions";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { useShell } from "./shell-context";

type WorkspaceOption = { id: string; name: string; isDemo: boolean; role: Role };

export function WorkspaceSwitcher({
  current,
  workspaces,
  canCreate,
}: {
  current: WorkspaceOption;
  workspaces: WorkspaceOption[];
  canCreate: boolean;
}) {
  const { setResetDialogOpen } = useShell();
  const [pending, startTransition] = useTransition();

  function switchTo(id: string) {
    if (id === current.id) return;
    startTransition(async () => {
      const result = await switchWorkspaceAction(id);
      if (result && !result.ok) toast.error(result.message);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-8 max-w-48 gap-1.5 px-2"
          disabled={pending}
          aria-label={`Workspace: ${current.name}. Switch workspace`}
        >
          {current.isDemo ? (
            <FlaskConical className="size-4 text-ai" aria-hidden />
          ) : (
            <span
              aria-hidden
              // Drawn with CSS: as text it would count as part of the button's visible label.
              data-initial={current.name.charAt(0).toUpperCase()}
              className="flex size-5 items-center justify-center rounded-sm bg-primary text-[10px] font-semibold text-primary-foreground before:content-[attr(data-initial)]"
            />
          )}
          <span className="hidden truncate text-sm font-medium sm:inline">{current.name}</span>
          <ChevronsUpDown className="size-3.5 text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        {workspaces.map((w) => (
          <DropdownMenuItem key={w.id} onSelect={() => switchTo(w.id)} className="gap-2">
            <span className="min-w-0 flex-1 truncate">{w.name}</span>
            {w.isDemo ? <Badge variant="simulated">Demo</Badge> : null}
            <span className="text-xs text-muted-foreground">{ROLE_LABELS[w.role]}</span>
            {w.id === current.id ? (
              <Check className="size-4" aria-label="Current workspace" />
            ) : (
              <span className="size-4" aria-hidden />
            )}
          </DropdownMenuItem>
        ))}
        {current.isDemo || canCreate ? <DropdownMenuSeparator /> : null}
        {current.isDemo ? (
          <DropdownMenuItem onSelect={() => setResetDialogOpen(true)}>
            <RotateCcw aria-hidden />
            Reset demo data
          </DropdownMenuItem>
        ) : null}
        {canCreate ? (
          <DropdownMenuItem asChild>
            <Link href="/onboarding">
              <Plus aria-hidden />
              Create workspace
            </Link>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
