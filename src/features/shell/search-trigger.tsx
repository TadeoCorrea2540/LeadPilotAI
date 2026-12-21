"use client";

import { SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { useShell } from "./shell-context";

export function SearchTrigger() {
  const { setPaletteOpen } = useShell();
  return (
    <>
      <Button
        variant="outline"
        onClick={() => setPaletteOpen(true)}
        className="hidden h-8 w-64 justify-start gap-2 px-2.5 font-normal text-muted-foreground lg:inline-flex"
      >
        <SearchIcon className="size-4" aria-hidden />
        <span className="flex-1 text-left">Search or jump to…</span>
        <KbdGroup aria-hidden>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setPaletteOpen(true)}
        className="lg:hidden"
        aria-label="Search or jump to"
      >
        <SearchIcon aria-hidden />
      </Button>
    </>
  );
}
