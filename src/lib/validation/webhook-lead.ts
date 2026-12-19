import { z } from "zod";
import { leadInputSchema, URGENCIES } from "./lead";

/**
 * Body of POST /api/webhooks/leads/{workspaceId} (documented in n8n/README.md).
 * snake_case, as most form tools send it. Unknown fields are ignored; the
 * known ones go through the same normalization as the manual lead form.
 */
export const webhookLeadSchema = z
  .object({
    external_id: z
      .string()
      .trim()
      .min(1)
      .max(255, "external_id must be at most 255 characters.")
      .optional(),
    source: z.enum(["webhook", "form"]).default("webhook"),
    full_name: z.string({ error: "full_name is required." }),
    email: z.string({ error: "email is required." }),
    job_title: z.string().optional(),
    phone: z.string().optional(),
    company_name: z.string().optional(),
    website: z.string().optional(),
    message: z.string().optional(),
    budget: z.string().optional(),
    urgency: z.enum(URGENCIES).optional(),
  })
  .transform((v, ctx) => {
    const parsed = leadInputSchema.safeParse({
      fullName: v.full_name,
      email: v.email,
      jobTitle: v.job_title,
      phone: v.phone,
      companyName: v.company_name,
      website: v.website,
      message: v.message,
      budget: v.budget,
      urgency: v.urgency,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: "custom",
          message: issue.message,
          path: [SNAKE[String(issue.path[0])] ?? String(issue.path[0])],
        });
      }
      return z.NEVER;
    }
    return { externalId: v.external_id ?? null, source: v.source, lead: parsed.data };
  });

const SNAKE: Record<string, string> = {
  fullName: "full_name",
  jobTitle: "job_title",
  companyName: "company_name",
};

export type WebhookLead = z.output<typeof webhookLeadSchema>;

/** The jsonb the `ingest_webhook_lead` RPC expects. */
export function toIngestPayload(v: WebhookLead) {
  const l = v.lead;
  return {
    external_id: v.externalId,
    source: v.source,
    full_name: l.fullName,
    email: l.email,
    job_title: l.jobTitle,
    phone: l.phone,
    company_name: l.companyName,
    company_domain: l.companyDomain,
    message: l.message,
    budget: l.budget,
    urgency: l.urgency,
  };
}
