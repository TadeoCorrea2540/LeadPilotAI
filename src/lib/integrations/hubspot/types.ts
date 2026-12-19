/** What the app sends to a CRM for one lead. Values are already mapped and non-empty. */
export type CrmContactInput = {
  email: string;
  /** HubSpot contact properties (internal names) → values. Only mapped, non-empty ones. */
  properties: Record<string, string>;
  /** Contact id from an earlier sync, tried first. */
  knownContactId: string | null;
  /** The lead's company, when it has one. */
  company: { name: string; domain: string | null; knownId: string | null } | null;
};

export type CrmUpsertResult = {
  provider: "hubspot" | "simulated";
  simulated: boolean;
  contactId: string;
  action: "created" | "updated";
  /** HubSpot company id the contact was associated with, if any. */
  companyId: string | null;
  companyAction: "created" | "found" | "known" | "skipped";
};

export type CrmErrorKind = "auth" | "invalid" | "conflict" | "rate_limited" | "unavailable";

/**
 * A sanitized CRM failure: the message names the HTTP status and HubSpot's
 * error category only, never the token, request body or response text.
 */
export class CrmError extends Error {
  constructor(
    readonly kind: CrmErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "CrmError";
  }

  /** Retrying may help (rate limits, outages). The upsert is idempotent by email. */
  get transient(): boolean {
    return this.kind === "rate_limited" || this.kind === "unavailable";
  }
}

export interface CrmAdapter {
  readonly name: "hubspot" | "simulated";
  readonly simulated: boolean;
  upsertContact(input: CrmContactInput): Promise<CrmUpsertResult>;
}
