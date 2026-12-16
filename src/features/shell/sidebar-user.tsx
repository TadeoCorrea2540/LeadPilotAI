import Link from "next/link";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { initialsOf } from "@/lib/format/initials";

/** Profile card at the bottom of the sidebar; links to settings. */
export function SidebarUser({ name, role }: { name: string; role: Role }) {
  return (
    <Link
      href="/app/settings"
      className="flex items-center gap-2.5 rounded-md p-2 transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
    >
      <Avatar className="size-8">
        <AvatarFallback className="text-xs font-medium">{initialsOf(name)}</AvatarFallback>
      </Avatar>
      <span className="grid min-w-0 text-left">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="truncate text-xs text-muted-foreground">{ROLE_LABELS[role]}</span>
      </span>
    </Link>
  );
}
