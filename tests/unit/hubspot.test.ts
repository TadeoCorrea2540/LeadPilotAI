import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { createHubSpotCrm } = await import("@/lib/integrations/hubspot/live");
const { simulatedCrm } = await import("@/lib/integrations/hubspot/simulated");
const { mapLeadToContact, splitName, HUBSPOT_CONTACT_PROPERTIES } =
  await import("@/lib/integrations/hubspot/mapping");
const { CrmError } = await import("@/lib/integrations/hubspot/types");

const TOKEN = "pat-na1-test-token-never-echoed";

/**
 * In-memory stand-in for the HubSpot CRM v3 endpoints the adapter uses.
 * Mirrors HubSpot's behavior that matters here: email is unique (create
 * returns 409), PATCH only changes the properties it is given.
 */
function fakeHubSpot() {
  let next = 100;
  const contacts = new Map<string, Record<string, string>>();
  const companies = new Map<string, Record<string, string>>();
  const associations = new Set<string>();
  const calls: { method: string; path: string; body: unknown; auth: string | null }[] = [];
  const failNext: { status: number; body?: unknown }[] = [];

  const json = (status: number, body: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const byEmail = (email: string) =>
    [...contacts.entries()].find(([, p]) => p.email === email.toLowerCase());

  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ method, path: url.pathname + url.search, body, auth });
    const injected = failNext.shift();
    if (injected) return json(injected.status, injected.body);

    const path = url.pathname;
    let m: RegExpMatchArray | null;
    if (method === "GET" && (m = path.match(/^\/crm\/v3\/objects\/contacts\/([^/]+)$/))) {
      const key = decodeURIComponent(m[1]!);
      const hit =
        url.searchParams.get("idProperty") === "email"
          ? byEmail(key)
          : contacts.has(key)
            ? ([key, contacts.get(key)!] as const)
            : undefined;
      return hit
        ? json(200, { id: hit[0], properties: hit[1] })
        : json(404, { category: "OBJECT_NOT_FOUND" });
    }
    if (method === "POST" && path === "/crm/v3/objects/contacts") {
      const props = (body as { properties: Record<string, string> }).properties;
      const existing = byEmail(props.email!);
      if (existing)
        return json(409, {
          category: "CONFLICT",
          message: `Contact already exists. Existing ID: ${existing[0]}`,
        });
      const id = String(next++);
      contacts.set(id, { ...props });
      return json(201, { id, properties: props });
    }
    if (method === "PATCH" && (m = path.match(/^\/crm\/v3\/objects\/contacts\/(\d+)$/))) {
      const current = contacts.get(m[1]!);
      if (!current) return json(404, { category: "OBJECT_NOT_FOUND" });
      Object.assign(current, (body as { properties: Record<string, string> }).properties);
      return json(200, { id: m[1], properties: current });
    }
    if (method === "POST" && path === "/crm/v3/objects/companies/search") {
      const domain = (body as { filterGroups: { filters: { value: string }[] }[] }).filterGroups[0]!
        .filters[0]!.value;
      const hits = [...companies.entries()].filter(([, p]) => p.domain === domain);
      return json(200, {
        total: hits.length,
        results: hits.map(([id, properties]) => ({ id, properties })),
      });
    }
    if (method === "POST" && path === "/crm/v3/objects/companies") {
      const id = String(next++);
      companies.set(id, { ...(body as { properties: Record<string, string> }).properties });
      return json(201, { id });
    }
    if (
      method === "PUT" &&
      (m = path.match(/^\/crm\/v3\/objects\/contacts\/(\d+)\/associations\/company\/(\d+)\/279$/))
    ) {
      if (!contacts.has(m[1]!) || !companies.has(m[2]!))
        return json(404, { category: "OBJECT_NOT_FOUND" });
      associations.add(`${m[1]}->${m[2]}`);
      return json(200, {});
    }
    return json(400, { category: "VALIDATION_ERROR" });
  });

  return { fetchImpl, contacts, companies, associations, calls, failNext };
}

const crmWith = (fake: ReturnType<typeof fakeHubSpot>) =>
  createHubSpotCrm({ accessToken: TOKEN, fetchImpl: fake.fetchImpl as unknown as typeof fetch });

const lead = {
  email: "Dana.Rivers@Northwind.example",
  fullName: "Dana Rivers Ortega",
  jobTitle: "Head of Operations",
  phone: null,
  companyName: "Northwind Logistics",
};
const company = {
  name: "Northwind Logistics",
  domain: "northwind.example",
  websiteUrl: "https://northwind.example",
  hubspotCompanyId: null,
};

describe("HubSpot field mapping", () => {
  it("maps only approved properties and leaves out empty values", () => {
    const input = mapLeadToContact(lead, company, null);
    expect(input.email).toBe("dana.rivers@northwind.example");
    expect(input.properties).toEqual({
      email: "dana.rivers@northwind.example",
      firstname: "Dana",
      lastname: "Rivers Ortega",
      jobtitle: "Head of Operations",
      company: "Northwind Logistics",
      website: "https://northwind.example",
    });
    // No phone on the lead: the key is absent, so HubSpot's value is never cleared.
    expect("phone" in input.properties).toBe(false);
    for (const key of Object.keys(input.properties))
      expect(HUBSPOT_CONTACT_PROPERTIES).toContain(key);
  });

  it("splits names without inventing a last name", () => {
    expect(splitName("Cher")).toEqual({ first: "Cher", last: null });
    expect(splitName("  Ana  María López ")).toEqual({ first: "Ana", last: "María López" });
    expect(
      "lastname" in mapLeadToContact({ ...lead, fullName: "Cher" }, null, null).properties,
    ).toBe(false);
  });
});

describe("HubSpot adapter (live, against a fake API)", () => {
  it("repeated sync updates one contact instead of creating another", async () => {
    const fake = fakeHubSpot();
    const crm = crmWith(fake);
    const first = await crm.upsertContact(mapLeadToContact(lead, company, null));
    const second = await crm.upsertContact(
      mapLeadToContact(
        { ...lead, jobTitle: "COO" },
        { ...company, hubspotCompanyId: first.companyId },
        null,
      ),
    );
    expect(first).toMatchObject({ action: "created", simulated: false, companyAction: "created" });
    expect(second).toMatchObject({
      action: "updated",
      contactId: first.contactId,
      companyAction: "known",
    });
    expect(fake.contacts.size).toBe(1);
    expect(fake.companies.size).toBe(1);
    expect(fake.contacts.get(first.contactId)?.jobtitle).toBe("COO");
    expect(fake.associations).toEqual(new Set([`${first.contactId}->${first.companyId}`]));
  });

  it("leaves unmapped properties and values it doesn't send untouched", async () => {
    const fake = fakeHubSpot();
    fake.contacts.set("42", {
      email: "dana.rivers@northwind.example",
      phone: "+1 555 0100",
      hs_lead_status: "OPEN",
      favorite_color: "teal",
    });
    const r = await crmWith(fake).upsertContact(mapLeadToContact(lead, null, null));
    expect(r).toMatchObject({ contactId: "42", action: "updated", companyAction: "skipped" });
    expect(fake.contacts.get("42")).toEqual({
      email: "dana.rivers@northwind.example",
      phone: "+1 555 0100",
      hs_lead_status: "OPEN",
      favorite_color: "teal",
      firstname: "Dana",
      lastname: "Rivers Ortega",
      jobtitle: "Head of Operations",
      company: "Northwind Logistics",
    });
    const patch = fake.calls.find((c) => c.method === "PATCH");
    expect(Object.keys((patch?.body as { properties: object }).properties).sort()).toEqual([
      "company",
      "email",
      "firstname",
      "jobtitle",
      "lastname",
    ]);
  });

  it("finds an existing company by domain and never matches companies by name", async () => {
    const fake = fakeHubSpot();
    fake.companies.set("7", { name: "Northwind", domain: "northwind.example" });
    const r = await crmWith(fake).upsertContact(mapLeadToContact(lead, company, null));
    expect(r).toMatchObject({ companyId: "7", companyAction: "found" });
    expect(fake.companies.size).toBe(1);

    const noDomain = await crmWith(fake).upsertContact(
      mapLeadToContact({ ...lead, email: "kai@solo.example" }, { ...company, domain: null }, null),
    );
    expect(noDomain).toMatchObject({ companyId: null, companyAction: "skipped" });
    expect(fake.companies.size).toBe(1);
  });

  it("falls back to the email when a stored contact id was deleted in HubSpot", async () => {
    const fake = fakeHubSpot();
    const r = await crmWith(fake).upsertContact(mapLeadToContact(lead, null, "999"));
    expect(r).toMatchObject({ action: "created" });
    expect(fake.contacts.size).toBe(1);
  });

  it("ignores simulated ids from an earlier simulated sync", async () => {
    const fake = fakeHubSpot();
    const r = await crmWith(fake).upsertContact(
      mapLeadToContact(
        lead,
        { ...company, hubspotCompanyId: "sim-company-abc" },
        "sim-contact-abc",
      ),
    );
    expect(r).toMatchObject({ action: "created", companyAction: "created" });
    expect(fake.calls.some((c) => c.path.includes("sim-"))).toBe(false);
  });

  it("updates the winner when another writer creates the contact first (409)", async () => {
    const fake = fakeHubSpot();
    const crm = crmWith(fake);
    // Lookup says "not found", then someone else creates the contact before our POST.
    fake.failNext.push({ status: 404 });
    fake.contacts.set("55", { email: "dana.rivers@northwind.example" });
    const r = await crm.upsertContact(mapLeadToContact(lead, null, null));
    expect(r).toMatchObject({ contactId: "55", action: "updated" });
    expect(fake.contacts.size).toBe(1);
  });

  it("sends the token only as a bearer header to api.hubapi.com", async () => {
    const fake = fakeHubSpot();
    await crmWith(fake).upsertContact(mapLeadToContact(lead, company, null));
    const urls = fake.fetchImpl.mock.calls.map(([u]) => String(u));
    expect(urls.every((u) => u.startsWith("https://api.hubapi.com/crm/v3/"))).toBe(true);
    expect(fake.calls.every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(urls.some((u) => u.includes(TOKEN))).toBe(false);
  });
});

describe("HubSpot errors are classified and sanitized", () => {
  const secretBody = {
    category: "INVALID_AUTHENTICATION",
    message: `bad token ${TOKEN}`,
    secret: "x",
  };

  it.each([
    [401, "auth", false],
    [403, "auth", false],
    [400, "invalid", false],
    [429, "rate_limited", true],
    [500, "unavailable", true],
    [503, "unavailable", true],
  ] as const)("HTTP %i → %s", async (status, kind, transient) => {
    const fake = fakeHubSpot();
    fake.failNext.push({ status, body: secretBody });
    const error = await crmWith(fake)
      .upsertContact(mapLeadToContact(lead, null, null))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CrmError);
    expect((error as InstanceType<typeof CrmError>).kind).toBe(kind);
    expect((error as InstanceType<typeof CrmError>).transient).toBe(transient);
    const message = (error as Error).message;
    expect(message).not.toContain(TOKEN);
    expect(message).not.toContain("bad token");
    expect(message.length).toBeLessThan(200);
  });

  it("network failures are transient and say nothing about the request", async () => {
    const crm = createHubSpotCrm({
      accessToken: TOKEN,
      fetchImpl: (async () => {
        throw new TypeError(`fetch failed for ${TOKEN}`);
      }) as unknown as typeof fetch,
    });
    const error = await crm
      .upsertContact(mapLeadToContact(lead, null, null))
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: "unavailable", transient: true });
    expect((error as Error).message).not.toContain(TOKEN);
  });
});

describe("simulated CRM", () => {
  it("is labeled simulated and keeps the same contact on repeat", async () => {
    const input = mapLeadToContact(lead, company, null);
    const first = await simulatedCrm.upsertContact(input);
    const again = await simulatedCrm.upsertContact({ ...input, knownContactId: first.contactId });
    expect(first).toMatchObject({ simulated: true, provider: "simulated", action: "created" });
    expect(first.contactId).toMatch(/^sim-contact-/);
    expect(again).toMatchObject({ contactId: first.contactId, action: "updated" });
    expect(
      (await simulatedCrm.upsertContact(mapLeadToContact(lead, { ...company, domain: null }, null)))
        .companyAction,
    ).toBe("skipped");
  });
});
