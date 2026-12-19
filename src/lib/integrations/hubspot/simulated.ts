import { createHash } from "node:crypto";
import type { CrmAdapter } from "./types";

const simId = (prefix: string, value: string) =>
  `sim-${prefix}-${createHash("sha256").update(value).digest("hex").slice(0, 10)}`;

/**
 * No network. Ids are derived from the email / domain, so a repeated sync
 * "updates" the same simulated contact. Always labeled simulated.
 */
export const simulatedCrm: CrmAdapter = {
  name: "simulated",
  simulated: true,
  async upsertContact(input) {
    const contactId = input.knownContactId ?? simId("contact", input.email);
    // Like the live adapter: companies are matched by domain only.
    const company = input.company;
    const companyId =
      company?.knownId ?? (company?.domain ? simId("company", company.domain) : null);
    return {
      provider: "simulated",
      simulated: true,
      contactId,
      action: input.knownContactId ? "updated" : "created",
      companyId,
      companyAction: !companyId ? "skipped" : company?.knownId ? "known" : "created",
    };
  },
};
