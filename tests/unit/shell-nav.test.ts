import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activeNavItem, breadcrumbsFor, NAV_ITEMS } from "@/features/shell/nav";

describe("NAV_ITEMS", () => {
  it("has the ten workspace sections in spec order", () => {
    expect(NAV_ITEMS.map((i) => i.label)).toEqual([
      "Overview",
      "Leads",
      "Pipeline",
      "AI Agent",
      "Workflows",
      "Email Center",
      "Calendar",
      "Integrations",
      "Activity Logs",
      "Settings",
    ]);
  });

  it("uses unique hrefs and shortcut letters", () => {
    expect(new Set(NAV_ITEMS.map((i) => i.href)).size).toBe(NAV_ITEMS.length);
    expect(new Set(NAV_ITEMS.map((i) => i.shortcut)).size).toBe(NAV_ITEMS.length);
    for (const item of NAV_ITEMS) expect(item.shortcut).toMatch(/^[a-z]$/);
  });

  it("links only to pages that exist", () => {
    for (const { href } of NAV_ITEMS) {
      const dir = href === "/app" ? "src/app/app" : `src/app${href}`;
      expect(existsSync(`${dir}/page.tsx`), href).toBe(true);
    }
  });
});

describe("activeNavItem", () => {
  it("matches the section and its sub-pages, not look-alike prefixes", () => {
    expect(activeNavItem("/app")?.label).toBe("Overview");
    expect(activeNavItem("/app/leads")?.label).toBe("Leads");
    expect(activeNavItem("/app/leads/123")?.label).toBe("Leads");
    expect(activeNavItem("/app/leadsx")?.label).toBe("Overview");
    expect(activeNavItem("/sign-in")).toBeUndefined();
  });
});

describe("breadcrumbsFor", () => {
  it("builds overview → section → sub-page trails", () => {
    expect(breadcrumbsFor("/app")).toEqual([{ label: "Overview" }]);
    expect(breadcrumbsFor("/app/email")).toEqual([
      { label: "Overview", href: "/app" },
      { label: "Email Center" },
    ]);
    expect(breadcrumbsFor("/app/settings/team-members")).toEqual([
      { label: "Overview", href: "/app" },
      { label: "Settings", href: "/app/settings" },
      { label: "Team members" },
    ]);
    expect(breadcrumbsFor("/app/workflows/email_generation")).toEqual([
      { label: "Overview", href: "/app" },
      { label: "Workflows", href: "/app/workflows" },
      { label: "Email draft generation" },
    ]);
  });

  it("labels record ids and new/edit pages", () => {
    const id = "0b9f3c8e-6a1d-4f2b-9c3e-1a2b3c4d5e6f";
    expect(breadcrumbsFor(`/app/leads/${id}/edit`)).toEqual([
      { label: "Overview", href: "/app" },
      { label: "Leads", href: "/app/leads" },
      { label: "Details", href: `/app/leads/${id}` },
      { label: "Edit" },
    ]);
    expect(breadcrumbsFor("/app/leads/new").at(-1)).toEqual({ label: "New" });
  });

  it("says so when the address is unknown", () => {
    expect(breadcrumbsFor("/app/nope")).toEqual([
      { label: "Overview", href: "/app" },
      { label: "Page not found" },
    ]);
  });
});
