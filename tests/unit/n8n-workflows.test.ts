import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { N8N_JOB_WEBHOOKS, N8N_LEAD_WEBHOOK } from "@/lib/integrations/n8n/paths";
import { signedHeaders, verifySignedRequest, workspaceWebhookKey } from "@/lib/security/signature";
import { webhookLeadSchema } from "@/lib/validation/webhook-lead";
import { WORKFLOWS } from "@/lib/workflows/catalog";

const ROOT = join(__dirname, "..", "..");
const DIR = join(ROOT, "n8n", "workflows");
const require = createRequire(import.meta.url);

type N8nNode = {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
  notes?: string;
  credentials?: unknown;
};
type N8nWorkflow = {
  name: string;
  nodes: N8nNode[];
  connections: Record<string, { main: { node: string }[][] }>;
  settings: Record<string, unknown>;
};

const files = readdirSync(DIR).filter((f) => f.endsWith(".json"));
const load = (file: string): N8nWorkflow => JSON.parse(readFileSync(join(DIR, file), "utf8"));

const ALLOWED_TYPES = new Set([
  "n8n-nodes-base.webhook",
  "n8n-nodes-base.code",
  "n8n-nodes-base.if",
  "n8n-nodes-base.respondToWebhook",
  "n8n-nodes-base.httpRequest",
  "n8n-nodes-base.noOp",
  "n8n-nodes-base.stopAndError",
]);

const JOB_TYPE_OF_FILE: Record<string, keyof typeof N8N_JOB_WEBHOOKS> = {
  "b-research-qualification.json": "lead.qualify",
  "d-email-draft.json": "ai.email_draft",
  "d2-email-delivery.json": "email.send",
  "c-crm-sync.json": "crm.sync",
  "e-appointment-scheduling.json": "calendar.create",
  "f-gmail-ingestion.json": "gmail.ingest",
  "g-error-recovery.json": "recovery.sweep",
};

/** Nodes in run order: breadth-first from the trigger, outputs in order. */
function runOrder(wf: N8nWorkflow): N8nNode[] {
  const byName = new Map(wf.nodes.map((n) => [n.name, n]));
  const trigger = wf.nodes.find((n) => n.type === "n8n-nodes-base.webhook")!;
  const seen = new Set([trigger.name]);
  const queue = [trigger.name];
  const order: N8nNode[] = [];
  while (queue.length) {
    const name = queue.shift()!;
    order.push(byName.get(name)!);
    for (const output of wf.connections[name]?.main ?? []) {
      for (const edge of output) {
        if (!seen.has(edge.node)) {
          seen.add(edge.node);
          queue.push(edge.node);
        }
      }
    }
  }
  return order;
}

const stepsOf = (node: N8nNode) => {
  const match = /LeadPilot steps: (.+)$/m.exec(node.notes ?? "");
  if (!match) return null;
  return match[1] === "none" ? [] : match[1]!.split(",").map((s) => s.trim());
};

/** Runs a Code node's JavaScript the way n8n does (one call, all items). */
function runCode(
  node: N8nNode,
  input: unknown,
  env: Record<string, string>,
  executionId = "41",
  /** `$("Node")` outputs and `$prevNode`, for nodes that read them. */
  context: { nodes?: Record<string, unknown>; prevNode?: string } = {},
): Record<string, unknown> {
  const fn = new Function(
    "require",
    "$input",
    "$env",
    "$execution",
    "$",
    "$prevNode",
    String(node.parameters.jsCode),
  );
  const out = fn(
    (name: string) => {
      if (name !== "crypto") throw new Error(`Code node requires ${name}`);
      return require("node:crypto");
    },
    { first: () => ({ json: input }) },
    env,
    { id: executionId },
    (name: string) => {
      if (!context.nodes || !(name in context.nodes)) {
        throw new Error(`Node ${name} hasn't been executed`);
      }
      return { first: () => ({ json: context.nodes![name] }) };
    },
    { name: context.prevNode },
  ) as { json: Record<string, unknown> }[];
  return out[0]!.json;
}

const nodeNamed = (wf: N8nWorkflow, name: string) => wf.nodes.find((n) => n.name === name)!;

/** Lower-cased header map, as n8n's webhook node gives them. */
const lower = (headers: Record<string, string>) =>
  Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));

const SECRET_A = "a".repeat(64);
const SECRET_B = "b".repeat(64);

describe("n8n workflow files", () => {
  it("exist for every catalog workflow that names one, and only those", () => {
    const named = WORKFLOWS.flatMap((w) => (w.n8nFile ? [w.n8nFile] : []));
    expect([...named].sort()).toEqual([...files].sort());
  });

  it.each(files)("%s is a well-formed, importable workflow", (file) => {
    const wf = load(file);
    expect(wf.name).toMatch(/^LeadPilot · /);
    expect(wf.settings.executionOrder).toBe("v1");
    const names = wf.nodes.map((n) => n.name);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(wf.nodes.map((n) => n.id)).size).toBe(names.length);
    for (const node of wf.nodes) {
      expect(ALLOWED_TYPES, node.name).toContain(node.type);
      expect(node.credentials, `${node.name} embeds no credentials`).toBeUndefined();
      expect(stepsOf(node), `${node.name} lists its LeadPilot steps`).not.toBeNull();
    }
    for (const [from, { main }] of Object.entries(wf.connections)) {
      expect(names).toContain(from);
      for (const output of main) for (const edge of output) expect(names).toContain(edge.node);
    }
    // Every node runs on some path from the trigger.
    expect(
      runOrder(wf)
        .map((n) => n.name)
        .sort(),
    ).toEqual([...names].sort());
  });

  it.each(files)("%s covers its catalog steps in order", (file) => {
    const workflow = WORKFLOWS.find((w) => w.n8nFile === file)!;
    const covered = runOrder(load(file)).flatMap((n) => stepsOf(n) ?? []);
    expect(covered).toEqual(workflow.nodes.map((n) => n.id));
  });

  it.each(files)("%s holds no secrets and reads only documented settings", (file) => {
    const text = readFileSync(join(DIR, file), "utf8");
    expect(text).not.toMatch(/[0-9a-f]{40,}/i);
    expect(text).not.toMatch(/"(password|apiKey|token|secret)"\s*:/i);
    const documented = readFileSync(join(ROOT, "n8n", ".env.example"), "utf8");
    const compose = readFileSync(join(ROOT, "docker-compose.yml"), "utf8");
    for (const [, name] of text.matchAll(/\$env\.([A-Z0-9_]+)/g)) {
      expect(name).toMatch(/^LEADPILOT_/);
      expect(documented.includes(`${name}=`) || compose.includes(`${name}:`), name).toBe(true);
    }
  });

  it("listen on the webhook paths the app posts to", () => {
    for (const [file, jobType] of Object.entries(JOB_TYPE_OF_FILE)) {
      const trigger = load(file).nodes.find((n) => n.type === "n8n-nodes-base.webhook")!;
      expect(trigger.parameters.path, file).toBe(N8N_JOB_WEBHOOKS[jobType]);
      expect(trigger.parameters.httpMethod).toBe("POST");
    }
    const a = load("a-lead-ingestion.json").nodes.find((n) => n.type === "n8n-nodes-base.webhook")!;
    expect(a.parameters.path).toBe(N8N_LEAD_WEBHOOK);
    // Lead sources must authenticate to n8n before n8n signs for them.
    expect(a.parameters.authentication).toBe("headerAuth");
    expect(Object.keys(JOB_TYPE_OF_FILE).length + 1).toBe(files.length);
  });

  it("call app routes that exist", () => {
    for (const file of files) {
      for (const node of load(file).nodes.filter((n) => n.type === "n8n-nodes-base.httpRequest")) {
        const url = String(node.parameters.url);
        const path = url.includes("/api/internal/n8n/jobs/run")
          ? "src/app/api/internal/n8n/jobs/run/route.ts"
          : url.includes("/api/internal/n8n/qualification/start")
            ? "src/app/api/internal/n8n/qualification/start/route.ts"
            : url.includes("/api/internal/n8n/qualification/step")
              ? "src/app/api/internal/n8n/qualification/step/route.ts"
              : url.includes("/api/webhooks/leads/")
                ? "src/app/api/webhooks/leads/[workspaceId]/route.ts"
                : null;
        expect(path, url).not.toBeNull();
        expect(existsSync(join(ROOT, path!)), path!).toBe(true);
      }
    }
  });
});

describe("n8n Code nodes and the app agree on signatures", () => {
  const b = load("b-research-qualification.json");
  const jobBody = JSON.stringify({
    job_id: "4f1c2d3e-0000-4000-8000-000000000001",
    job_type: "lead.qualify",
    correlation_id: null,
  });

  it("accept what the app signs and reject anything else", () => {
    const headers = lower(signedHeaders(SECRET_A, jobBody, "job:1"));
    const verify = nodeNamed(b, "Verify signature");
    const env = { LEADPILOT_APP_TO_N8N_SECRET: SECRET_A };
    const ok = runCode(verify, { headers, body: JSON.parse(jobBody) }, env);
    expect(ok).toMatchObject({ valid: true, job_id: "4f1c2d3e-0000-4000-8000-000000000001" });

    const tampered = { ...JSON.parse(jobBody), job_id: "4f1c2d3e-0000-4000-8000-000000000002" };
    expect(runCode(verify, { headers, body: tampered }, env).valid).toBe(false);
    expect(
      runCode(
        verify,
        { headers, body: JSON.parse(jobBody) },
        { LEADPILOT_APP_TO_N8N_SECRET: SECRET_B },
      ).valid,
    ).toBe(false);
    const stale = lower(signedHeaders(SECRET_A, jobBody, "job:1", Date.now() - 10 * 60_000));
    expect(runCode(verify, { headers: stale, body: JSON.parse(jobBody) }, env).valid).toBe(false);
    // An empty or short secret never validates, even with a matching signature.
    const weak = lower(signedHeaders("", jobBody, "job:1"));
    expect(runCode(verify, { headers: weak, body: JSON.parse(jobBody) }, {}).valid).toBe(false);
  });

  it("sign callbacks the app accepts, with a stable idempotency key", () => {
    // B opens a step-by-step run instead (tested below).
    for (const file of Object.keys(JOB_TYPE_OF_FILE).filter((f) => !f.startsWith("b-"))) {
      const sign = nodeNamed(load(file), "Sign callback");
      const env = { LEADPILOT_N8N_TO_APP_SECRET: SECRET_B };
      const out = runCode(sign, { job_id: "job-9" }, env, "77");
      const headers = new Headers({
        "x-lp-timestamp": String(out.timestamp),
        "x-lp-signature": String(out.signature),
        "x-lp-idempotency-key": String(out.idempotencyKey),
      });
      const check = verifySignedRequest(headers, String(out.body), SECRET_B);
      expect(check, file).toMatchObject({ ok: true, idempotencyKey: "n8n:77:job-9" });
      expect(JSON.parse(String(out.body))).toEqual({ job_id: "job-9", n8n_execution_id: "77" });
      expect(verifySignedRequest(headers, String(out.body), SECRET_A).ok).toBe(false);
    }
  });

  it("workflow A signs leads with the workspace key the app derives", () => {
    const sign = nodeNamed(load("a-lead-ingestion.json"), "Sign for LeadPilot");
    const workspaceId = "5b6c7d8e-0000-4000-8000-00000000000a";
    const key = workspaceWebhookKey(SECRET_A, workspaceId);
    const out = runCode(
      sign,
      {
        body: {
          id: "form 42",
          name: "Ada Lovelace",
          email: "ada@example.com",
          company: "Engines",
          extra: "x",
        },
      },
      { LEADPILOT_LEAD_WEBHOOK_KEY: key },
    );
    const headers = new Headers({
      "x-lp-timestamp": String(out.timestamp),
      "x-lp-signature": String(out.signature),
      "x-lp-idempotency-key": String(out.idempotencyKey),
    });
    expect(verifySignedRequest(headers, String(out.body), key).ok).toBe(true);
    expect(out.idempotencyKey).toBe("form:form-42");
    // Urgency reaches the app when it is one of its values; anything else is left out.
    for (const [sent, expected] of [
      ["High", "high"],
      ["right now", undefined],
      [undefined, undefined],
    ]) {
      const signed = runCode(
        sign,
        { body: { id: "u", name: "Ada", urgency: sent } },
        { LEADPILOT_LEAD_WEBHOOK_KEY: key },
      );
      expect(JSON.parse(String(signed.body)).urgency).toBe(expected);
    }
    // Without an id, the key comes from the n8n execution and still meets the app's rules
    // (found live: a bare "n8n:12" was too short).
    const noId = runCode(
      sign,
      { body: { name: "Bo", email: "bo@example.com" } },
      { LEADPILOT_LEAD_WEBHOOK_KEY: key },
      "7",
    );
    const noIdHeaders = new Headers({
      "x-lp-timestamp": String(noId.timestamp),
      "x-lp-signature": String(noId.signature),
      "x-lp-idempotency-key": String(noId.idempotencyKey),
    });
    expect(verifySignedRequest(noIdHeaders, String(noId.body), key)).toMatchObject({ ok: true });
    expect(JSON.parse(String(out.body))).toEqual({
      external_id: "form 42",
      source: "form",
      full_name: "Ada Lovelace",
      email: "ada@example.com",
      company_name: "Engines",
    });
  });
});

describe("n8n fixtures", () => {
  const fixture = (name: string) =>
    JSON.parse(readFileSync(join(ROOT, "n8n", "fixtures", name), "utf8")) as Record<
      string,
      unknown
    >;

  it("are valid leads, directly or after workflow A maps a form", () => {
    expect(webhookLeadSchema.safeParse(fixture("webhook-lead.json")).success).toBe(true);
    const sign = nodeNamed(load("a-lead-ingestion.json"), "Sign for LeadPilot");
    const out = runCode(
      sign,
      { body: fixture("form-lead.json") },
      { LEADPILOT_LEAD_WEBHOOK_KEY: SECRET_A },
    );
    expect(webhookLeadSchema.safeParse(JSON.parse(String(out.body))).success).toBe(true);
    expect(fixture("job-handoff.json")).toMatchObject({ job_type: "lead.qualify" });
  });
});

describe("workflow B runs one step per node", () => {
  const b = load("b-research-qualification.json");
  const STEPS = [
    "load_lead",
    "company_research",
    "ai_qualification",
    "compute_score",
    "save_assessment",
  ];

  it("opens the run with a request the app accepts", () => {
    const out = runCode(
      nodeNamed(b, "Sign start"),
      { job_id: "job-9" },
      { LEADPILOT_N8N_TO_APP_SECRET: SECRET_B },
      "77",
    );
    const headers = new Headers({
      "x-lp-timestamp": String(out.timestamp),
      "x-lp-signature": String(out.signature),
      "x-lp-idempotency-key": String(out.idempotencyKey),
    });
    expect(verifySignedRequest(headers, String(out.body), SECRET_B)).toMatchObject({ ok: true });
    expect(JSON.parse(String(out.body))).toEqual({ job_id: "job-9", n8n_execution_id: "77" });
    expect(nodeNamed(b, "Start run").parameters.url).toContain(
      "/api/internal/n8n/qualification/start",
    );
  });

  it("calls each step in order with the run token, and sends failures to one report", () => {
    const order = runOrder(b).filter(
      (n) => n.parameters.url === nodeNamed(b, "Load lead").parameters.url,
    );
    const calls = order.filter((n) => n.name !== "Report failure");
    expect(calls.map((n) => JSON.parse(String(n.parameters.body)).step)).toEqual(STEPS);
    for (const node of calls) {
      const headers = (
        node.parameters.headerParameters as { parameters: { name: string; value: string }[] }
      ).parameters;
      expect(headers).toEqual([
        {
          name: "authorization",
          value: "={{ 'Bearer ' + $('Start run').first().json.run_token }}",
        },
      ]);
      // Success goes on, an error (after retries) goes to the failure report.
      expect(b.connections[node.name]!.main[1]!.map((e) => e.node)).toEqual(["Failure details"]);
    }
    expect(b.connections["Start run"]!.main[1]!.map((e) => e.node)).toEqual(["Failure details"]);
    expect(b.connections["Report failure"]!.main[0]!.map((e) => e.node)).toEqual(["Run failed"]);
  });

  it("reports which node stopped, with the token when the run was opened", () => {
    const details = nodeNamed(b, "Failure details");
    const opened = runCode(details, {}, {}, "5", {
      nodes: { "Start run": { run_token: "tok" } },
      prevNode: "AI qualification",
    });
    expect(opened.token).toBe("tok");
    expect(JSON.parse(String(opened.body))).toEqual({
      step: "report_failure",
      failed_node: "AI qualification",
    });
    // "Start run" itself failed: no token, and the report is harmless.
    const unopened = runCode(details, {}, {}, "5", { prevNode: "Start run" });
    expect(unopened.token).toBe("");
  });

  it("follows the app's HubSpot decision instead of making its own", () => {
    const decide = nodeNamed(b, "Goes to HubSpot?");
    expect(JSON.stringify(decide.parameters)).toContain("$json.crm_sync_queued");
    expect(b.connections["Save assessment"]!.main[0]!.map((e) => e.node)).toEqual([
      "Goes to HubSpot?",
    ]);
  });
});
