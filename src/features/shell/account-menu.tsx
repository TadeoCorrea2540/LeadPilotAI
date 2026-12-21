"use client";

import { useTransition } from "react";
import Link from "next/link";
import { BookOpen, LogOut, Settings, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOutAction } from "@/app/(auth)/actions";
import { exitDemoAction } from "@/app/app/actions";
import { initialsOf } from "@/lib/format/initials";
import { DOCS_URL } from "./nav";

export function AccountMenu({
  displayName,
  email,
  isAnonymous,
}: {
  displayName: string | null;
  email: string | null;
  isAnonymous: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const name = displayName ?? email ?? "Account";

  function exitDemo() {
    startTransition(async () => {
      const result = await exitDemoAction();
      if (result && !result.ok) toast.error(result.message);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="rounded-full"
          aria-label={`Account menu, ${initialsOf(name)}`}
        >
          <Avatar className="size-7">
            <AvatarFallback className="text-xs font-medium">{initialsOf(name)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="grid gap-0.5">
          <span className="truncate text-sm font-medium text-foreground">{name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">
            {isAnonymous ? "Anonymous demo session" : email}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/app/settings">
            <Settings aria-hidden />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={DOCS_URL} target="_blank" rel="noreferrer">
            <BookOpen aria-hidden />
            Documentation
          </a>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {isAnonymous ? (
          <>
            <DropdownMenuItem asChild>
              <Link href="/sign-up">
                <UserPlus aria-hidden />
                Create an account
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={exitDemo} disabled={pending}>
              <LogOut aria-hidden />
              Exit demo
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem
            onSelect={() => startTransition(() => signOutAction())}
            disabled={pending}
          >
            <LogOut aria-hidden />
            Sign out
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
