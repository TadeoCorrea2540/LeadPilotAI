import {
  Activity,
  Bot,
  CalendarDays,
  Columns3,
  LayoutDashboard,
  Mail,
  Plug,
  Settings,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { WORKFLOWS } from "@/lib/workflows/catalog";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Second key of the "g <key>" navigation shortcut. */
  shortcut: string;
  description: string;
};

/** Primary navigation, in sidebar order. Every href has a page under src/app/app. */
export const NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/app",
    label: "Overview",
    icon: LayoutDashboard,
    shortcut: "o",
    description: "Pipeline health, lead quality and automation activity at a glance.",
  },
  {
    href: "/app/leads",
    label: "Leads",
    icon: Users,
    shortcut: "l",
    description: "Every inbound lead with its AI score, stage and next action.",
  },
  {
    href: "/app/pipeline",
    label: "Pipeline",
    icon: Columns3,
    shortcut: "p",
    description: "Move leads between stages on a board.",
  },
  {
    href: "/app/agent",
    label: "AI Agent",
    icon: Bot,
    shortcut: "a",
    description: "Ask questions about your pipeline and run qualification on demand.",
  },
  {
    href: "/app/workflows",
    label: "Workflows",
    icon: Workflow,
    shortcut: "w",
    description: "Automation runs, step by step, with timings and errors.",
  },
  {
    href: "/app/email",
    label: "Email Center",
    icon: Mail,
    shortcut: "e",
    description: "AI-drafted follow-ups waiting for human approval.",
  },
  {
    href: "/app/calendar",
    label: "Calendar",
    icon: CalendarDays,
    shortcut: "c",
    description: "Booked and proposed meetings with qualified leads.",
  },
  {
    href: "/app/integrations",
    label: "Integrations",
    icon: Plug,
    shortcut: "i",
    description: "CRM, email, calendar and AI provider connections.",
  },
  {
    href: "/app/activity",
    label: "Activity Logs",
    icon: Activity,
    shortcut: "y",
    description: "An audit trail of every change and automated action.",
  },
  {
    href: "/app/settings",
    label: "Settings",
    icon: Settings,
    shortcut: "s",
    description: "Your profile, workspace and team.",
  },
];

export const DOCS_URL = "https://github.com/TadeoCorrea2540/LeadPilotAI#readme";

/** The nav item a pathname belongs to (longest matching prefix). */
export function activeNavItem(pathname: string): NavItem | undefined {
  return [...NAV_ITEMS]
    .sort((a, b) => b.href.length - a.href.length)
    .find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
}

export type Crumb = { label: string; href?: string };

/** Breadcrumbs for an app pathname: workspace root, section, then sub-pages. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEGMENT_LABELS: Record<string, string> = {
  new: "New",
  edit: "Edit",
  ...Object.fromEntries(WORKFLOWS.map((w) => [w.key, w.name])),
};

/** Readable crumb for a path segment: record ids become "Details". */
function segmentLabel(segment: string): string {
  if (UUID.test(segment)) return "Details";
  return (
    SEGMENT_LABELS[segment] ?? segment.replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase())
  );
}

export function breadcrumbsFor(pathname: string): Crumb[] {
  const item = activeNavItem(pathname);
  if (pathname === "/app") return [{ label: "Overview" }];
  // Nothing but the overview matches: an unknown address under /app.
  if (!item || item.href === "/app") {
    return [{ label: "Overview", href: "/app" }, { label: "Page not found" }];
  }
  const crumbs: Crumb[] = [{ label: "Overview", href: "/app" }];
  const rest = pathname.slice(item.href.length).split("/").filter(Boolean);
  crumbs.push(rest.length ? { label: item.label, href: item.href } : { label: item.label });
  rest.forEach((segment, i) => {
    const label = segmentLabel(decodeURIComponent(segment));
    const href = `${item.href}/${rest.slice(0, i + 1).join("/")}`;
    crumbs.push(i === rest.length - 1 ? { label } : { label, href });
  });
  return crumbs;
}
