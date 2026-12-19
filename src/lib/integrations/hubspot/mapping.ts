import type { CrmContactInput } from "./types";

/**
 * Lead fields LeadPilot writes to HubSpot, by HubSpot's default contact
 * property names. Nothing else is ever sent, and empty values are left out so
 * a sync never clears what someone typed in HubSpot.
 */
export const HUBSPOT_CONTACT_PROPERTIES = [
  "email",
  "firstname",
  "lastname",
  "jobtitle",
  "phone",
  "company",
  "website",
] as const;

export type MappableLead = {
  email: string;
  fullName: string;
  jobTitle: string | null;
  phone: string | null;
  companyName: string | null;
};

export type MappableCompany = {
  name: string;
  domain: string | null;
  websiteUrl: string | null;
  hubspotCompanyId: string | null;
};

/** "Ana María López" → first "Ana", last "María López". One word → first name only. */
export function splitName(fullName: string): { first: string; last: string | null } {
  const parts = fullName.trim().split(/\s+/);
  const first = parts[0] ?? "";
  const last = parts.slice(1).join(" ");
  return { first, last: last || null };
}

const clean = (value: string | null | undefined, max = 255): string | null => {
  const v = value?.trim();
  return v ? v.slice(0, max) : null;
};

export function mapLeadToContact(
  lead: MappableLead,
  company: MappableCompany | null,
  knownContactId: string | null,
): CrmContactInput {
  const { first, last } = splitName(lead.fullName);
  const email = lead.email.trim().toLowerCase();
  const values: Record<(typeof HUBSPOT_CONTACT_PROPERTIES)[number], string | null> = {
    email,
    firstname: clean(first),
    lastname: clean(last),
    jobtitle: clean(lead.jobTitle),
    phone: clean(lead.phone, 64),
    company: clean(company?.name ?? lead.companyName),
    website: clean(company?.websiteUrl ?? (company?.domain ? `https://${company.domain}` : null)),
  };
  const properties: Record<string, string> = {};
  for (const key of HUBSPOT_CONTACT_PROPERTIES) {
    const v = values[key];
    if (v) properties[key] = v;
  }
  return {
    email,
    properties,
    knownContactId,
    company: company
      ? { name: company.name, domain: company.domain, knownId: company.hubspotCompanyId }
      : null,
  };
}
