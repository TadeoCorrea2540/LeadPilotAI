import type { Metadata } from "next";
import {
  ArrowUpRightIcon,
  InboxIcon,
  Loader2Icon,
  PlusIcon,
  SparklesIcon,
  UsersIcon,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Toaster } from "@/components/ui/sonner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { OverlayDemos, ToastDemos } from "./demos";

export const metadata: Metadata = { title: "Design system" };

// Static class names so Tailwind can generate them.
const SWATCHES = {
  Surfaces: [
    ["background", "bg-background"],
    ["card", "bg-card"],
    ["popover", "bg-popover"],
    ["muted", "bg-muted"],
    ["accent", "bg-accent"],
    ["border", "bg-border"],
    ["border-strong", "bg-border-strong"],
    ["foreground", "bg-foreground"],
    ["muted-foreground", "bg-muted-foreground"],
  ],
  Brand: [
    ["primary", "bg-primary"],
    ["primary-hover", "bg-primary-hover"],
    ["primary-strong", "bg-primary-strong"],
    ["primary-subtle", "bg-primary-subtle"],
    ["ai", "bg-ai"],
    ["ai-strong", "bg-ai-strong"],
    ["ai-subtle", "bg-ai-subtle"],
  ],
  Status: [
    ["success", "bg-success"],
    ["success-strong", "bg-success-strong"],
    ["success-subtle", "bg-success-subtle"],
    ["warning", "bg-warning"],
    ["warning-strong", "bg-warning-strong"],
    ["warning-subtle", "bg-warning-subtle"],
    ["danger", "bg-danger"],
    ["danger-strong", "bg-danger-strong"],
    ["danger-subtle", "bg-danger-subtle"],
  ],
  "Chart (categorical, fixed order)": [
    ["chart-1", "bg-chart-1"],
    ["chart-2", "bg-chart-2"],
    ["chart-3", "bg-chart-3"],
    ["chart-4", "bg-chart-4"],
    ["chart-5", "bg-chart-5"],
  ],
} as const;

const LEADS = [
  {
    name: "Marisol Ortega",
    company: "Halcyon Freight",
    title: "Head of Operations",
    score: 86,
    label: "Hot",
    variant: "danger",
    stage: "Qualified",
  },
  {
    name: "Theo Lindqvist",
    company: "Brightloom Studio",
    title: "Founder",
    score: 72,
    label: "Warm",
    variant: "warning",
    stage: "Contacted",
  },
  {
    name: "Priya Raman",
    company: "Cobalt Ledger",
    title: "Finance Manager",
    score: 41,
    label: "Cold",
    variant: "info",
    stage: "New",
  },
  {
    name: "Jonah Mbeki",
    company: "Fernway Clinics",
    title: "IT Coordinator",
    score: 58,
    label: "Review",
    variant: "ai",
    stage: "Researching",
  },
] as const;

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-4 border-t border-border py-8 first:border-t-0 md:grid-cols-[220px_1fr]">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export default function KitchenSinkPage() {
  return (
    <TooltipProvider>
      <div className="flex flex-1 flex-col">
        <header className="sticky top-0 z-10 border-b border-border bg-background/90 backdrop-blur-sm">
          <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:px-6">
            <Logo size="sm" />
            <Separator orientation="vertical" className="h-5!" />
            <span className="text-sm text-muted-foreground">Design system</span>
            <div className="ml-auto flex items-center gap-2">
              <Badge variant="simulated" className="hidden sm:inline-flex">
                Dev only
              </Badge>
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
          <div className="pb-6">
            <h1 className="text-2xl font-semibold tracking-tight">Components &amp; tokens</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Every primitive in both themes. Components use semantic tokens only; contrast is
              verified by <code className="font-mono text-xs">design-tokens.test.ts</code>.
            </p>
          </div>

          <Section title="Brand" description="Mark, compact icon and wordmark.">
            <div className="flex flex-wrap items-end gap-6">
              <Logo size="lg" />
              <Logo size="md" />
              <Logo size="sm" />
              <Logo compact size="lg" />
              <LogoMark variant="glyph" className="size-8 text-foreground" title="LeadPilot AI" />
              <LogoMark variant="glyph" className="size-8 text-ai" />
            </div>
          </Section>

          <Section title="Color tokens" description="Semantic names; the hex lives only in CSS.">
            <div className="grid gap-6">
              {Object.entries(SWATCHES).map(([group, items]) => (
                <div key={group}>
                  <p className="mb-2 text-xs font-medium text-muted-foreground">{group}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                    {items.map(([name, cls]) => (
                      <div key={name} className="flex items-center gap-2">
                        <span
                          className={`size-8 shrink-0 rounded-md border border-border ${cls}`}
                        />
                        <span className="truncate font-mono text-xs">{name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Typography" description="Geist Sans and Mono. Tabular numbers for data.">
            <div className="grid gap-3">
              <p className="text-2xl font-semibold tracking-tight">Page title · 24/32 semibold</p>
              <p className="text-lg font-semibold tracking-tight">Section title · 18 semibold</p>
              <p className="text-sm font-medium">Label · 14 medium</p>
              <p className="max-w-prose text-sm leading-6 text-muted-foreground">
                Body · 14/24. LeadPilot AI captures incoming leads, researches their companies and
                scores them with an explainable rubric before anyone writes a follow-up.
              </p>
              <p className="font-mono text-xs text-muted-foreground">
                Mono · 12 · corr_8f2a1c · claude-haiku-5-5
              </p>
              <div className="flex gap-8 text-sm">
                <div className="text-right tabular-nums">
                  <div>1,284</div>
                  <div>86.4%</div>
                  <div>$0.0213</div>
                </div>
                <div className="text-xs text-muted-foreground">
                  tabular-nums
                  <br />
                  keeps columns aligned
                </div>
              </div>
            </div>
          </Section>

          <Section title="Buttons">
            <div className="grid gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button>
                  <PlusIcon data-icon="inline-start" />
                  New lead
                </Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="outline">Outline</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="destructive">Archive</Button>
                <Button variant="link">
                  View docs <ArrowUpRightIcon data-icon="inline-end" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm">Small</Button>
                <Button size="default">Default</Button>
                <Button size="lg">Large</Button>
                <Button disabled>
                  <Loader2Icon className="animate-spin" data-icon="inline-start" />
                  Qualifying…
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="outline" size="icon" aria-label="Run AI qualification">
                      <SparklesIcon className="text-ai" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Run AI qualification</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </Section>

          <Section title="Form controls">
            <div className="grid max-w-xl gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="ks-email">Work email</Label>
                <Input id="ks-email" type="email" placeholder="name@company.example" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ks-company">Company</Label>
                <Input id="ks-company" defaultValue="Halcyon Freight" aria-invalid />
                <p className="text-xs text-danger-strong">
                  Possible duplicate of an existing lead.
                </p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ks-tone">Email tone</Label>
                <Select defaultValue="consultative">
                  <SelectTrigger id="ks-tone" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="professional">Professional</SelectItem>
                    <SelectItem value="friendly">Friendly</SelectItem>
                    <SelectItem value="concise">Concise</SelectItem>
                    <SelectItem value="consultative">Consultative</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ks-disabled">Disabled</Label>
                <Input id="ks-disabled" disabled defaultValue="Read only" />
              </div>
              <div className="grid gap-1.5 sm:col-span-2">
                <Label htmlFor="ks-message">Message</Label>
                <Textarea
                  id="ks-message"
                  rows={3}
                  defaultValue="We're evaluating tools to qualify inbound demo requests faster."
                />
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="ks-check" defaultChecked />
                <Label htmlFor="ks-check">Sync qualified leads to HubSpot</Label>
              </div>
              <div className="flex items-center gap-2">
                <Switch id="ks-switch" />
                <Label htmlFor="ks-switch">Require approval for every email</Label>
              </div>
            </div>
          </Section>

          <Section title="Badges" description="Color always comes with a text label.">
            <div className="flex flex-wrap gap-2">
              <Badge variant="danger" dot>
                Hot · 86
              </Badge>
              <Badge variant="warning" dot>
                Warm · 72
              </Badge>
              <Badge variant="info" dot>
                Cold · 41
              </Badge>
              <Badge variant="ai" dot>
                Needs review
              </Badge>
              <Badge variant="success" dot>
                Synced
              </Badge>
              <Badge variant="neutral" dot>
                Not synced
              </Badge>
              <Badge variant="simulated">Simulated</Badge>
              <Badge variant="outline">Webhook</Badge>
              <Badge>Default</Badge>
              <Badge variant="secondary">Secondary</Badge>
            </div>
          </Section>

          <Section title="Cards">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Card>
                <CardHeader>
                  <CardDescription>Qualified leads</CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">128</CardTitle>
                  <CardAction>
                    <Badge variant="success">+12% vs prev.</Badge>
                  </CardAction>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">Last 30 days</CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardDescription>Avg. lead score</CardDescription>
                  <CardTitle className="text-2xl font-semibold tabular-nums">67.4</CardTitle>
                  <CardAction>
                    <Badge variant="simulated">Demo data</Badge>
                  </CardAction>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">Last 30 days</CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <SparklesIcon className="size-4 text-ai" />
                    AI recommendation
                  </CardTitle>
                  <CardDescription>
                    3 hot leads have not been contacted in 48 hours.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button size="sm" variant="outline">
                    Review leads
                  </Button>
                </CardContent>
              </Card>
            </div>
          </Section>

          <Section title="Table" description="Fictional sample data.">
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Contact</TableHead>
                    <TableHead className="hidden md:table-cell">Company</TableHead>
                    <TableHead className="text-right">AI score</TableHead>
                    <TableHead>Qualification</TableHead>
                    <TableHead className="hidden sm:table-cell">Stage</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {LEADS.map((lead) => (
                    <TableRow key={lead.name}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Avatar className="size-7">
                            <AvatarFallback className="text-xs">
                              {lead.name
                                .split(" ")
                                .map((p) => p[0])
                                .join("")}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <div className="truncate font-medium">{lead.name}</div>
                            <div className="truncate text-xs text-muted-foreground">
                              {lead.title}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">{lead.company}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {lead.score}
                      </TableCell>
                      <TableCell>
                        <Badge variant={lead.variant} dot>
                          {lead.label}
                        </Badge>
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground sm:table-cell">
                        {lead.stage}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Section>

          <Section title="Tabs">
            <Tabs defaultValue="pending" className="max-w-xl">
              <TabsList>
                <TabsTrigger value="pending">Pending approval</TabsTrigger>
                <TabsTrigger value="approved">Approved</TabsTrigger>
                <TabsTrigger value="sent">Sent</TabsTrigger>
              </TabsList>
              <TabsContent value="pending" className="pt-2 text-sm text-muted-foreground">
                4 drafts wait for a human decision.
              </TabsContent>
              <TabsContent value="approved" className="pt-2 text-sm text-muted-foreground">
                Approved drafts are bound to their exact version and recipient.
              </TabsContent>
              <TabsContent value="sent" className="pt-2 text-sm text-muted-foreground">
                Sent emails keep an immutable delivery record.
              </TabsContent>
            </Tabs>
          </Section>

          <Section title="Overlays" description="Dialog, sheet, menu and toasts.">
            <div className="grid gap-4">
              <OverlayDemos />
              <ToastDemos />
            </div>
          </Section>

          <Section title="Loading & empty states">
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="grid gap-3 rounded-lg border border-border bg-card p-4">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-8 w-1/2" />
                <div className="grid gap-2">
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-5/6" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </div>
              <Empty className="border border-border bg-card">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <InboxIcon />
                  </EmptyMedia>
                  <EmptyTitle>No leads yet</EmptyTitle>
                  <EmptyDescription>
                    Create a lead manually, import a CSV, or connect the lead webhook.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <div className="flex gap-2">
                    <Button size="sm">
                      <PlusIcon data-icon="inline-start" />
                      New lead
                    </Button>
                    <Button size="sm" variant="outline">
                      <UsersIcon data-icon="inline-start" />
                      Import CSV
                    </Button>
                  </div>
                </EmptyContent>
              </Empty>
            </div>
          </Section>
        </main>
        <Toaster position="bottom-right" />
      </div>
    </TooltipProvider>
  );
}
