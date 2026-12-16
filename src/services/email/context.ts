import "server-only";
import { z } from "zod";
import type { DraftInput } from "@/lib/ai/prompts/draft/input";
import type { Tone } from "@/lib/email/tones";
import type { DbClient } from "@/lib/supabase/server";

const strings = z.array(z.string()).catch([]);

export type DraftContext = {
  input: DraftInput;
  lead: { id: string; fullName: string; email: string; archived: boolean };
  assessmentId: string | null;
};

/**
 * Loads what a draft may draw on, pinned to one workspace. Works with the
 * user's client (RLS applies) and with the worker's service-role client.
 */
export async function loadDraftContext(
  db: DbClient,
  workspaceId: string,
  leadId: string,
  tone: Tone,
): Promise<DraftContext | null> {
  const { data: lead, error } = await db
    .from("leads")
    .select(
      "id, full_name, email, job_title, company_name, message, budget_text, urgency, archived_at, company_id",
    )
    .eq("workspace_id", workspaceId)
    .eq("id", leadId)
    .maybeSingle();
  if (error) throw error;
  if (!lead) return null;

  const [company, research, assessment, settings] = await Promise.all([
    lead.company_id
      ? db
          .from("companies")
          .select("name, industry, size_band, location, description")
          .eq("workspace_id", workspaceId)
          .eq("id", lead.company_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    lead.company_id
      ? db
          .from("research_sources")
          .select("url, title, excerpt")
          .eq("workspace_id", workspaceId)
          .eq("company_id", lead.company_id)
          .order("retrieved_at", { ascending: false })
          .limit(5)
      : Promise.resolve({ data: [], error: null }),
    db
      .from("lead_assessments")
      .select("id, summary, next_action, strengths")
      .eq("workspace_id", workspaceId)
      .eq("lead_id", leadId)
      .eq("kind", "ai")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db.from("workspace_settings").select("offering").eq("workspace_id", workspaceId).maybeSingle(),
  ]);
  for (const r of [company, research, assessment, settings]) if (r.error) throw r.error;

  const c = company.data;
  const a = assessment.data;
  return {
    lead: {
      id: lead.id,
      fullName: lead.full_name,
      email: lead.email,
      archived: !!lead.archived_at,
    },
    assessmentId: a?.id ?? null,
    input: {
      tone,
      lead: {
        jobTitle: lead.job_title,
        companyName: lead.company_name,
        message: lead.message,
        budget: lead.budget_text,
        urgency: lead.urgency as DraftInput["lead"]["urgency"],
      },
      company: c
        ? {
            name: c.name,
            industry: c.industry,
            sizeBand: c.size_band,
            location: c.location,
            description: c.description,
          }
        : null,
      research: (research.data ?? []).map((r) => ({
        url: r.url,
        title: r.title,
        excerpt: r.excerpt,
      })),
      assessment: a
        ? { summary: a.summary, nextAction: a.next_action, strengths: strings.parse(a.strengths) }
        : null,
      offering: settings.data?.offering ?? "",
    },
  };
}

/** Who signs the email: the requester's display name, else the workspace name. */
export async function senderNameFor(
  db: DbClient,
  workspaceId: string,
  userId: string | null,
): Promise<string> {
  if (userId) {
    const { data } = await db
      .from("profiles")
      .select("display_name")
      .eq("id", userId)
      .maybeSingle();
    if (data?.display_name?.trim()) return data.display_name.trim();
  }
  const { data: ws } = await db.from("workspaces").select("name").eq("id", workspaceId).single();
  return ws?.name ?? "The team";
}
