import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { NAV_LINKS, PORTFOLIO_NOTE, SECTION_IDS } from "@/lib/marketing/content";
import { Container } from "./section";

export const SOURCE_URL = "https://github.com/TadeoCorrea2540/LeadPilotAI";

const COLUMNS = [
  {
    title: "Product",
    links: [...NAV_LINKS, { label: "FAQ", href: `#${SECTION_IDS.faq}` }],
  },
  {
    title: "Get started",
    links: [
      { label: "Live demo", href: "/demo" },
      { label: "Create account", href: "/sign-up" },
      { label: "Sign in", href: "/sign-in" },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "Privacy", href: "/privacy" },
      { label: "Source code", href: SOURCE_URL, external: true },
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-card">
      <Container className="grid grid-cols-2 gap-10 py-14 md:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
        <div className="col-span-2 grid content-start gap-4 md:col-span-1">
          <Logo size="sm" />
          <p className="max-w-sm text-sm text-muted-foreground">{PORTFOLIO_NOTE}</p>
        </div>
        {COLUMNS.map((col) => (
          <nav key={col.title} aria-label={col.title} className="grid content-start gap-3">
            <p className="text-sm font-medium">{col.title}</p>
            <ul className="grid gap-2 text-sm">
              {col.links.map((l) => (
                <li key={l.href}>
                  {"external" in l ? (
                    <a
                      href={l.href}
                      target="_blank"
                      rel="noreferrer"
                      className="text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {l.label}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : l.href.startsWith("#") ? (
                    <a
                      href={l.href}
                      className="text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {l.label}
                    </a>
                  ) : (
                    <Link
                      href={l.href}
                      className="text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {l.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </Container>
      <div className="border-t border-border">
        <Container className="py-6">
          <p className="text-xs text-muted-foreground">
            HubSpot, Gmail, Google Calendar and n8n are trademarks of their owners. LeadPilot AI is
            not affiliated with or endorsed by them.
          </p>
        </Container>
      </div>
    </footer>
  );
}
