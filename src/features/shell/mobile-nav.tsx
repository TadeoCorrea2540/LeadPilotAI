"use client";

import { MenuIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Logo } from "@/components/brand/logo";
import { useShell } from "./shell-context";
import { SidebarNav } from "./sidebar-nav";
import { SidebarFooterLinks } from "./sidebar-footer";

/** Below the lg breakpoint the sidebar lives in a sheet opened from the top bar. */
export function MobileNav() {
  const { mobileNavOpen, setMobileNavOpen } = useShell();
  const close = () => setMobileNavOpen(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        aria-label="Open navigation"
        onClick={() => setMobileNavOpen(true)}
      >
        <MenuIcon aria-hidden />
      </Button>
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-72 gap-0 bg-sidebar p-0">
          <SheetHeader className="h-14 justify-center border-b border-sidebar-border px-4">
            <SheetTitle>
              <Logo size="sm" />
            </SheetTitle>
            <SheetDescription className="sr-only">Workspace navigation</SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col justify-between gap-6 overflow-y-auto p-3">
            <SidebarNav onNavigate={close} />
            <SidebarFooterLinks onNavigate={close} />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
