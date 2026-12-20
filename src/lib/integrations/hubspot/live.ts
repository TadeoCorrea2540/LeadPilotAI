import "server-only";
import { CrmError, type CrmAdapter, type CrmContactInput, type CrmUpsertResult } from "./types";

/**
 * HubSpot CRM v3 over a private app access token. Endpoints as documented at
 * developers.hubspot.com (contacts guide, search, associations):
 *   GET   /crm/v3/objects/contacts/{email}?idProperty=email   read by email (not the search index)
 *   POST  /crm/v3/objects/contacts                            create (201)
 *   PATCH /crm/v3/objects/contacts/{id}                       update mapped properties (200)
 *   POST  /crm/v3/objects/companies/search                    find a company by domain
 *   POST  /crm/v3/objects/companies                           create a company
 *   PUT   /crm/v3/objects/contacts/{id}/associations/company/{companyId}/279
 * Scopes: crm.objects.contacts.read/write, crm.objects.companies.read/write.
 */
export const HUBSPOT_API_URL = "https://api.hubapi.com";
/** HubSpot's default contact → company association type. */
const CONTACT_TO_COMPANY = 279;
const TIMEOUT_MS = 15_000;
const ID = /^[0-9]{1,30}$/;

type Config = {
  accessToken: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

type Reply = { status: number; json: Record<string, unknown> | null };

/** HubSpot's error category ("VALIDATION_ERROR"), if it looks like one. Nothing else is echoed. */
function category(json: Record<string, unknown> | null): string | null {
  const c = json?.category;
  return typeof c === "string" && /^[A-Z_]{1,40}$/.test(c) ? c : null;
}

function failure(what: string, r: Reply): CrmError {
  const tag = [`HTTP ${r.status}`, category(r.json)].filter(Boolean).join(", ");
  if (r.status === 401 || r.status === 403)
    return new CrmError(
      "auth",
      `HubSpot refused the access token while trying to ${what} (${tag}). Check the private app token and its scopes.`,
    );
  if (r.status === 429)
    return new CrmError("rate_limited", `HubSpot rate limit reached while trying to ${what}.`);
  if (r.status >= 500 || r.status === 408 || r.status === 423)
    return new CrmError("unavailable", `HubSpot could not ${what} right now (${tag}).`);
  if (r.status === 409)
    return new CrmError(
      "conflict",
      `HubSpot reported a conflict while trying to ${what} (${tag}).`,
    );
  return new CrmError("invalid", `HubSpot rejected the request to ${what} (${tag}).`);
}

function idOf(r: Reply, what: string): string {
  const id = r.json?.id;
  if (typeof id === "string" && ID.test(id)) return id;
  throw new CrmError("invalid", `HubSpot returned an unexpected response while trying to ${what}.`);
}

export type HubSpotCrm = CrmAdapter & {
  /** Read-only token check: GET /crm/v3/objects/contacts?limit=1 (401 bad token, 403 missing scope). */
  check(): Promise<void>;
};

export function createHubSpotCrm(config: Config): HubSpotCrm {
  const base = (config.baseUrl ?? HUBSPOT_API_URL).replace(/\/$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;
  const timeoutMs = config.timeoutMs ?? TIMEOUT_MS;

  async function call(method: string, path: string, what: string, body?: unknown): Promise<Reply> {
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${config.accessToken}`,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new CrmError("unavailable", `HubSpot could not be reached to ${what}.`);
    }
    const text = await res.text().catch(() => "");
    let json: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = text ? JSON.parse(text) : null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        json = parsed as Record<string, unknown>;
    } catch {
      json = null;
    }
    return { status: res.status, json };
  }

  const ok = (r: Reply) => r.status >= 200 && r.status < 300;

  async function updateContact(id: string, properties: Record<string, string>): Promise<Reply> {
    return call("PATCH", `/crm/v3/objects/contacts/${id}`, "update the contact", { properties });
  }

  /** Finds the contact by email and updates it, or creates it. */
  async function upsertByEmail(
    input: CrmContactInput,
  ): Promise<Pick<CrmUpsertResult, "contactId" | "action">> {
    const findPath = `/crm/v3/objects/contacts/${encodeURIComponent(input.email)}?idProperty=email&properties=email`;
    const update = async (id: string) => {
      const r = await updateContact(id, input.properties);
      if (!ok(r)) throw failure("update the contact", r);
      return { contactId: id, action: "updated" as const };
    };

    const found = await call("GET", findPath, "look up the contact");
    if (ok(found)) return update(idOf(found, "look up the contact"));
    if (found.status !== 404) throw failure("look up the contact", found);

    const created = await call("POST", "/crm/v3/objects/contacts", "create the contact", {
      properties: input.properties,
    });
    if (ok(created)) return { contactId: idOf(created, "create the contact"), action: "created" };
    if (created.status === 409) {
      // Created by someone else since the lookup: update that one instead.
      const again = await call("GET", findPath, "look up the contact");
      if (ok(again)) return update(idOf(again, "look up the contact"));
    }
    throw failure("create the contact", created);
  }

  async function findOrCreateCompany(
    company: NonNullable<CrmContactInput["company"]> & { domain: string },
  ): Promise<{ id: string; action: "found" | "created" }> {
    const search = await call("POST", "/crm/v3/objects/companies/search", "find the company", {
      filterGroups: [
        { filters: [{ propertyName: "domain", operator: "EQ", value: company.domain }] },
      ],
      properties: ["domain", "name"],
      limit: 1,
    });
    if (!ok(search)) throw failure("find the company", search);
    const first = Array.isArray(search.json?.results) ? search.json.results[0] : undefined;
    const foundId = (first as { id?: unknown } | undefined)?.id;
    if (typeof foundId === "string" && ID.test(foundId)) return { id: foundId, action: "found" };

    const created = await call("POST", "/crm/v3/objects/companies", "create the company", {
      properties: { name: company.name.slice(0, 255), domain: company.domain },
    });
    if (!ok(created)) throw failure("create the company", created);
    return { id: idOf(created, "create the company"), action: "created" };
  }

  const associate = (contactId: string, companyId: string) =>
    call(
      "PUT",
      `/crm/v3/objects/contacts/${contactId}/associations/company/${companyId}/${CONTACT_TO_COMPANY}`,
      "link the contact to its company",
    );

  return {
    async check() {
      const what = "read contacts";
      const r = await call("GET", "/crm/v3/objects/contacts?limit=1", what);
      if (!ok(r)) throw failure(what, r);
    },
    name: "hubspot",
    simulated: false,
    async upsertContact(input) {
      let contact: Pick<CrmUpsertResult, "contactId" | "action"> | null = null;
      if (input.knownContactId && ID.test(input.knownContactId)) {
        const r = await updateContact(input.knownContactId, input.properties);
        if (ok(r)) contact = { contactId: input.knownContactId, action: "updated" };
        else if (r.status !== 404) throw failure("update the contact", r);
        // 404: deleted in HubSpot since the last sync; match by email instead.
      }
      contact ??= await upsertByEmail(input);

      // Companies are matched by domain only: matching by name would merge
      // different companies or create duplicates.
      const company = input.company;
      let companyId: string | null = null;
      let companyAction: CrmUpsertResult["companyAction"] = "skipped";
      if (company?.knownId && ID.test(company.knownId)) {
        const r = await associate(contact.contactId, company.knownId);
        if (ok(r)) {
          companyId = company.knownId;
          companyAction = "known";
        } else if (r.status !== 404 || !company.domain) {
          throw failure("link the contact to its company", r);
        }
      }
      if (!companyId && company?.domain) {
        const found = await findOrCreateCompany({ ...company, domain: company.domain });
        const r = await associate(contact.contactId, found.id);
        if (!ok(r)) throw failure("link the contact to its company", r);
        companyId = found.id;
        companyAction = found.action;
      }

      return {
        provider: "hubspot",
        simulated: false,
        ...contact,
        companyId,
        companyAction,
      };
    },
  };
}
