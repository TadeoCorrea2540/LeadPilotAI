import {
  Bell,
  Database,
  GitBranch,
  Plug,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { NodeCategory } from "@/lib/workflows/catalog";

/**
 * Category identity: icon + label + color, never color alone. Colors come from
 * the categorical palette so green/amber/red stay reserved for run status.
 */
export const CATEGORY_META: Record<
  NodeCategory,
  { label: string; Icon: LucideIcon; stripe: string; icon: string }
> = {
  trigger: { label: "Trigger", Icon: Zap, stripe: "bg-chart-1", icon: "text-chart-1" },
  ai: { label: "AI processing", Icon: Sparkles, stripe: "bg-ai", icon: "text-ai" },
  validation: {
    label: "Validation",
    Icon: ShieldCheck,
    stripe: "bg-chart-3",
    icon: "text-chart-3",
  },
  database: {
    label: "Database",
    Icon: Database,
    stripe: "bg-muted-foreground",
    icon: "text-muted-foreground",
  },
  decision: { label: "Logic", Icon: GitBranch, stripe: "bg-chart-5", icon: "text-chart-5" },
  integration: {
    label: "Integration",
    Icon: Plug,
    stripe: "bg-chart-2",
    icon: "text-chart-2",
  },
  approval: {
    label: "Human approval",
    Icon: UserCheck,
    stripe: "bg-foreground",
    icon: "text-foreground",
  },
  notification: {
    label: "Notification",
    Icon: Bell,
    stripe: "bg-muted-foreground",
    icon: "text-muted-foreground",
  },
};

export const CATEGORY_ORDER: NodeCategory[] = [
  "trigger",
  "ai",
  "validation",
  "database",
  "decision",
  "integration",
  "approval",
  "notification",
];
