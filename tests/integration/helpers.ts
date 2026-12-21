import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { can, type Role } from "@/lib/auth/permissions";
import type { Ctx } from "@/lib/auth/session";
import type { Database } from "@/types/database.types";

// .env.local is loaded by tests/integration/setup-env.ts.
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_SECRET_KEY;

if (!URL || !PUBLISHABLE || !SECRET) {
  throw new Error(
    "Integration tests need the local Supabase stack: run `npm run db:start && npm run db:env`.",
  );
}
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL)) {
  throw new Error(`Refusing to run integration tests against a non-local Supabase URL (${URL}).`);
}

export type Db = SupabaseClient<Database>;
const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

/** Service-role client: bypasses RLS. Test setup and assertions only. */
export const admin: Db = createClient<Database>(URL, SECRET, options);

/** Client with no session (the `anon` role). */
export const anonymous = (): Db => createClient<Database>(URL, PUBLISHABLE, options);

export type TestUser = { id: string; email: string; db: Db };

const created: string[] = [];

export async function createUser(label: string): Promise<TestUser> {
  const email = `${label}-${randomUUID().slice(0, 8)}@example.com`;
  const password = `Pw-${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("createUser failed");
  created.push(data.user.id);
  const db = anonymous();
  const { error: signInError } = await db.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return { id: data.user.id, email, db };
}

export async function createAnonymousUser(): Promise<TestUser> {
  const db = anonymous();
  const { data, error } = await db.auth.signInAnonymously();
  if (error || !data.user) throw error ?? new Error("anonymous sign-in failed");
  created.push(data.user.id);
  return { id: data.user.id, email: "", db };
}

export async function createWorkspaceFor(user: TestUser, name: string): Promise<string> {
  const { data, error } = await user.db.rpc("create_workspace", { p_name: name });
  if (error || !data) throw error ?? new Error("create_workspace failed");
  return data;
}

export async function addMember(
  workspaceId: string,
  user: TestUser,
  role: Database["public"]["Enums"]["member_role"],
) {
  const { error } = await admin
    .from("workspace_members")
    .insert({ workspace_id: workspaceId, user_id: user.id, role });
  if (error) throw error;
}

/** The request context requireMember() would build for this person (RLS applies). */
export function ctxFor(user: TestUser, workspaceId: string, role: Role, isDemo = false): Ctx {
  return {
    supabase: user.db,
    user: { id: user.id, email: user.email, isAnonymous: false },
    workspace: {
      id: workspaceId,
      name: "Test workspace",
      slug: "test-workspace",
      isDemo,
      demoExpiresAt: null,
      role,
    },
    role,
    isDemo,
    can: (p) => can(role, p),
  };
}

/** Deletes every user created by this file, plus the workspaces they created. */
export async function cleanup() {
  if (created.length) {
    await admin.from("workspaces").delete().in("created_by", created);
  }
  for (const id of created.splice(0)) {
    await admin.auth.admin.deleteUser(id);
  }
}

/** One row in every tenant table, inserted with the service role. */
export async function seedWorkspace(workspaceId: string) {
  const one = async <R extends { data: unknown; error: unknown }>(
    p: PromiseLike<R>,
  ): Promise<NonNullable<R["data"]>> => {
    const { data, error } = await p;
    if (error || !data) throw error ?? new Error("insert failed");
    return data as NonNullable<R["data"]>;
  };
  const company = await one(
    admin
      .from("companies")
      .insert({
        workspace_id: workspaceId,
        name: "Test Co",
        domain: `t${randomUUID().slice(0, 8)}.example`,
      })
      .select()
      .single(),
  );
  const lead = await one(
    admin
      .from("leads")
      .insert({
        workspace_id: workspaceId,
        company_id: company.id,
        full_name: "Test Lead",
        email: `lead-${randomUUID().slice(0, 8)}@example.com`,
        source: "manual",
      })
      .select()
      .single(),
  );
  const scores = {
    profile_fit: { score: 24, max: 30, evidence: [] },
    purchase_intent: { score: 20, max: 25, evidence: [] },
    business_need: { score: 16, max: 20, evidence: [] },
    budget_alignment: { score: 10, max: 15, evidence: [] },
    authority: { score: 8, max: 10, evidence: [] },
  };
  const assessment = await one(
    admin
      .from("lead_assessments")
      .insert({
        workspace_id: workspaceId,
        lead_id: lead.id,
        category_scores: scores,
        total_score: 78,
        label: "warm",
        prompt_version: "test",
        model: "fixture",
        provider: "fixture",
        is_simulated: true,
      })
      .select()
      .single(),
  );
  const draft = await one(
    admin
      .from("email_drafts")
      .insert({ workspace_id: workspaceId, lead_id: lead.id, subject: "Hello", body: "Body text" })
      .select()
      .single(),
  );
  const job = await one(
    admin
      .from("automation_jobs")
      .insert({
        workspace_id: workspaceId,
        type: "lead.qualify",
        idempotency_key: `test-${randomUUID()}`,
      })
      .select()
      .single(),
  );
  const execution = await one(
    admin
      .from("workflow_executions")
      .insert({
        workspace_id: workspaceId,
        workflow_key: "crm_sync",
        driver: "inline",
        job_id: job.id,
      })
      .select()
      .single(),
  );
  const start = new Date(Date.now() + 86_400_000 * (1 + Math.floor(Math.random() * 300)));
  const rows = await Promise.all([
    admin.rpc("record_company_research", {
      p_workspace_id: workspaceId,
      p_company_id: company.id,
      p_status: "completed",
      p_findings: { summary: "Test" },
      p_skipped: [],
      p_sources: [
        {
          url: "https://t.example",
          title: "T",
          excerpt: "Test",
          content_hash: "0".repeat(64),
          retrieved_at: new Date().toISOString(),
        },
      ],
      p_prompt_version: "research/v1",
      p_model: "fixture:research",
      p_provider: "fixture",
      p_is_simulated: true,
    }),
    admin.from("lead_notes").insert({ workspace_id: workspaceId, lead_id: lead.id, body: "Note" }),
    admin
      .from("pipeline_events")
      .insert({ workspace_id: workspaceId, lead_id: lead.id, to_stage: "new" }),
    admin.from("email_approvals").insert({
      workspace_id: workspaceId,
      draft_id: draft.id,
      draft_version: 1,
      content_hash: draft.content_hash,
      recipient: lead.email,
      decision: "rejected",
    }),
    admin.from("appointments").insert({
      workspace_id: workspaceId,
      lead_id: lead.id,
      title: "Call",
      starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + 1_800_000).toISOString(),
      idempotency_key: `test-${randomUUID()}`,
    }),
    admin.from("integrations").insert({ workspace_id: workspaceId, provider: "hubspot" }),
    admin.from("execution_events").insert({
      workspace_id: workspaceId,
      execution_id: execution.id,
      sequence: 0,
      step_key: "x",
      step_type: "database",
      status: "succeeded",
    }),
    admin.from("ai_usage_events").insert({
      workspace_id: workspaceId,
      provider: "fixture",
      model: "fixture",
      request_type: "qualification",
      success: true,
      is_simulated: true,
    }),
    admin
      .from("audit_logs")
      .insert({ workspace_id: workspaceId, actor_type: "system", action: "test.seed" }),
  ]);
  for (const r of rows) if (r.error) throw r.error;
  return { company, lead, assessment, draft, job, execution };
}

/** Every table that carries workspace_id, for exhaustive isolation checks. */
export const TENANT_TABLES = [
  "workspace_members",
  "workspace_settings",
  "companies",
  "leads",
  "lead_assessments",
  "company_research",
  "research_sources",
  "lead_notes",
  "pipeline_events",
  "email_drafts",
  "email_approvals",
  "appointments",
  "integrations",
  "automation_jobs",
  "workflow_executions",
  "execution_events",
  "ai_usage_events",
  "notifications",
  "audit_logs",
  "webhook_receipts",
  "inbound_messages",
  "agent_conversations",
  "agent_messages",
  "agent_tool_calls",
] as const;
