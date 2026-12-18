import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  Columns3,
  Globe,
  Hourglass,
  Info,
  Mail,
  MailCheck,
  PenLine,
  Scale,
  Shuffle,
  Sparkles,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EXPLAINER_VISUALS } from "@/features/marketing/explainer-visuals";
import { HeroPreview } from "@/features/marketing/hero-preview";
import { InterfacePreviews } from "@/features/marketing/interface-previews";
import { Container, Section, StatusBadge } from "@/features/marketing/section";
import { WorkflowExplainer } from "@/features/marketing/workflow-explainer";
import {
  BENEFITS,
  CAPABILITIES,
  FAQ,
  FINAL_CTA,
  HERO,
  INTEGRATIONS,
  INTEGRATIONS_NOTE,
  PROBLEMS,
  SECTION_IDS,
  WORKFLOW_STEPS,
  type IntegrationKey,
} from "@/lib/marketing/content";

const PROBLEM_ICONS: Record<(typeof PROBLEMS)[number]["key"], LucideIcon> = {
  slow: Hourglass,
  inconsistent: Scale,
  "blank-page": PenLine,
  scattered: Shuffle,
};

const CAPABILITY_ICONS: Record<(typeof CAPABILITIES)[number]["key"], LucideIcon> = {
  qualification: Sparkles,
  drafts: MailCheck,
  pipeline: Columns3,
  workflows: Workflow,
  analytics: BarChart3,
  research: Globe,
};

const INTEGRATION_ICONS: Record<IntegrationKey, LucideIcon> = {
  gmail: Mail,
  hubspot: Users,
  calendar: CalendarDays,
  n8n: Workflow,
};

function Hero() {
  return (
    <div className="relative overflow-hidden">
      <div aria-hidden className="marketing-grid pointer-events-none absolute inset-0 -z-10" />
      <Container className="pt-16 pb-20 sm:pt-24 sm:pb-24">
        <div className="mx-auto max-w-3xl text-center">
          <a
            href={`#${SECTION_IDS.faq}`}
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <span className="size-1.5 rounded-full bg-ai" aria-hidden />
            Portfolio project · fictional demo data
            <ArrowRight className="size-3" aria-hidden />
          </a>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-6xl">
            {HERO.headline}
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-pretty text-muted-foreground">
            {HERO.copy}
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button asChild size="lg" className="h-10 px-4">
              <Link href={HERO.primaryCta.href}>
                {HERO.primaryCta.label}
                <ArrowRight data-icon="inline-end" aria-hidden />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-10 bg-card px-4">
              <a href={HERO.secondaryCta.href}>{HERO.secondaryCta.label}</a>
            </Button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            No sign-up needed. Your demo workspace is private and resets on demand.
          </p>
        </div>
        <div className="mx-auto mt-14 max-w-5xl sm:mt-16">
          <HeroPreview />
        </div>
      </Container>
    </div>
  );
}

function Problems() {
  return (
    <Section
      eyebrow="The problem"
      title="Good leads are lost to slow, inconsistent follow-up."
      lead="Most teams don't lack leads. They lack the time to look at each one properly and answer before the moment passes."
      className="border-t border-border"
    >
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PROBLEMS.map((p) => {
          const Icon = PROBLEM_ICONS[p.key];
          return (
            <li key={p.key} className="rounded-lg border border-border bg-card p-5">
              <Icon className="size-5 text-muted-foreground" aria-hidden />
              <h3 className="mt-4 font-medium">{p.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{p.body}</p>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Product() {
  return (
    <Section
      id={SECTION_IDS.product}
      eyebrow="Product"
      title="Every decision comes with its reasons."
      lead="Scores show their evidence, drafts show their checks, and runs show every step. A closer look at the screens your team would use."
      className="border-t border-border bg-card/50"
    >
      <InterfacePreviews />
    </Section>
  );
}

function Features() {
  return (
    <Section
      id={SECTION_IDS.features}
      eyebrow="Features"
      title="AI that does the groundwork, people who make the calls."
      lead="LeadPilot AI handles the reading, scoring and first drafts, then hands every outward action to a person."
      className="border-t border-border"
    >
      <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {CAPABILITIES.map((c) => {
          const Icon = CAPABILITY_ICONS[c.key];
          return (
            <li key={c.key} className="rounded-lg border border-border bg-card p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="flex size-9 items-center justify-center rounded-lg bg-primary-subtle text-primary-strong">
                  <Icon className="size-4.5" aria-hidden />
                </span>
                <StatusBadge status={c.status} />
              </div>
              <h3 className="mt-4 font-medium">{c.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{c.body}</p>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function HowItWorks() {
  const steps = WORKFLOW_STEPS.map((s) => {
    const Visual = EXPLAINER_VISUALS[s.key];
    return {
      key: s.key,
      title: s.title,
      body: s.body,
      badge: <StatusBadge status={s.status} />,
      visual: <Visual />,
    };
  });
  return (
    <Section
      id={SECTION_IDS.howItWorks}
      eyebrow="How it works"
      title="From first message to booked meeting."
      lead="Seven steps, each recorded. The AI prepares; nothing leaves the app without a person's approval."
      className="border-t border-border"
    >
      <WorkflowExplainer steps={steps} />
    </Section>
  );
}

function Integrations() {
  return (
    <Section
      id={SECTION_IDS.integrations}
      eyebrow="Integrations"
      title="Works with the tools you already use."
      lead="Each integration sits behind its own adapter, so it can be switched on, tested and replaced without touching the rest of the app."
      className="border-t border-border bg-card/50"
    >
      <ul className="grid gap-4 md:grid-cols-2">
        {INTEGRATIONS.map((i) => {
          const Icon = INTEGRATION_ICONS[i.key];
          return (
            <li key={i.key} className="flex gap-4 rounded-lg border border-border bg-card p-5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                <Icon className="size-5 text-muted-foreground" aria-hidden />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium">{i.name}</h3>
                  <span className="text-sm text-muted-foreground">{i.role}</span>
                  {i.status.state === "available" ? (
                    <Badge variant="success" dot>
                      Built
                    </Badge>
                  ) : (
                    <StatusBadge status={i.status} />
                  )}
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{i.body}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-6 flex max-w-3xl gap-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        {INTEGRATIONS_NOTE}
      </p>
    </Section>
  );
}

function Benefits() {
  return (
    <Section
      eyebrow="Why it helps"
      title="Faster answers without giving up judgment."
      className="border-t border-border"
    >
      <ul className="grid gap-x-10 gap-y-8 md:grid-cols-2">
        {BENEFITS.map((b) => (
          <li key={b.key} className="flex gap-4">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success-strong">
              <Check className="size-4" aria-hidden />
            </span>
            <div>
              <h3 className="font-medium">{b.title}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{b.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Faq() {
  return (
    <Section
      id={SECTION_IDS.faq}
      eyebrow="FAQ"
      title="Questions, answered plainly."
      className="border-t border-border"
    >
      <div className="max-w-3xl divide-y divide-border border-y border-border">
        {FAQ.map((f) => (
          <details key={f.q} className="group py-1" name="faq">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-md py-4 font-medium [&::-webkit-details-marker]:hidden">
              {f.q}
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="pb-5 text-pretty text-muted-foreground">{f.a}</p>
          </details>
        ))}
      </div>
    </Section>
  );
}

function FinalCta() {
  return (
    <section aria-labelledby="final-cta-title" className="border-t border-border py-20 sm:py-24">
      <Container>
        <div className="rounded-xl border border-border bg-card px-6 py-14 text-center sm:px-12">
          <div>
            <h2
              id="final-cta-title"
              className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl"
            >
              {FINAL_CTA.title}
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-pretty text-muted-foreground">
              {FINAL_CTA.copy}
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" className="h-10 px-4">
                <Link href={HERO.primaryCta.href}>
                  {HERO.primaryCta.label}
                  <ArrowRight data-icon="inline-end" aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-10 bg-card px-4">
                <Link href="/sign-up">Create an account</Link>
              </Button>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

export default function LandingPage() {
  return (
    <>
      <Hero />
      <Problems />
      <Product />
      <Features />
      <HowItWorks />
      <Integrations />
      <Benefits />
      <Faq />
      <FinalCta />
    </>
  );
}
