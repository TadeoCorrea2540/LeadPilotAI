import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CATEGORY_STEP_TYPE,
  WORKFLOWS,
  WORKFLOW_KEYS,
  isWorkflowKey,
  orchestratedByN8n,
  stepLabel,
  stepTypeOf,
  workflowName,
  workflowOf,
} from "@/lib/workflows/catalog";
import { N8N_JOB_WEBHOOKS } from "@/lib/integrations/n8n/paths";
import { columnsFor, NODE_WIDTH, serpentine } from "@/lib/workflows/layout";
import { formatDuration, nodeStates, stepStats, summarizeRuns } from "@/lib/workflows/stats";

const ROOT = join(__dirname, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function filesUnder(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    return statSync(join(ROOT, rel)).isDirectory() ? filesUnder(rel) : [rel];
  });
}

/** Latest `check (<column> in (...))` list across all migrations. */
function checkedValues(column: string): string[] {
  const sql = filesUnder("supabase/migrations")
    .sort()
    .map((f) => read(f))
    .join("\n");
  const re = new RegExp(`${column}[^;]*?check \\(${column} in \\(([^)]*)\\)`, "g");
  const matches = [...sql.matchAll(re)];
  const last = matches.at(-1)?.[1] ?? "";
  return [...last.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
}

/** Steps the app records: `exec.step("key", "type")` after each `workflowKey: "…"`. */
function recordedInCode(): Map<string, { key: string; type: string }[]> {
  const out = new Map<string, { key: string; type: string }[]>();
  // exec.step(key, type, fn) runs a step; exec.record(key, type, status, …) records one
  // whose outcome the handler decided (company research).
  const stepsIn = (src: string) =>
    [...src.matchAll(/exec\.(?:step|record)\(\s*"([a-z_]+)",\s*"([a-z_]+)"/g)].map((m) => ({
      key: m[1]!,
      type: m[2]!,
    }));
  // Workflow B's steps live in one module that both its runners use (D115):
  // count them once, for every runner that starts the workflow without its own steps.
  const shared = new Set<string>();
  for (const file of filesUnder("src/services").filter((f) => f.endsWith(".ts"))) {
    const src = read(file);
    const segments = src.split(/ExecutionRecorder\.start\(/).slice(1);
    for (const segment of segments) {
      const key = /workflowKey:\s*"([a-z_]+)"/.exec(segment)?.[1];
      if (!key) continue;
      let steps = stepsIn(segment);
      if (!steps.length && /from "\.\/steps"/.test(src)) {
        if (shared.has(key)) continue;
        shared.add(key);
        steps = stepsIn(read(join(dirname(file), "steps.ts")));
      }
      out.set(key, [...(out.get(key) ?? []), ...steps]);
    }
  }
  return out;
}

/** Distinct step sequences per workflow in the demo seed. */
function seededSteps(): Map<string, Set<string>> {
  const sql = read("supabase/seed.sql");
  const workflowOfRun = new Map<string, string>();
  for (const m of sql.matchAll(/\('([0-9a-f-]{36})', '[0-9a-f-]{36}', '([a-z_]+)', 'inline'/g)) {
    workflowOfRun.set(m[1]!, m[2]!);
  }
  const steps = new Map<string, Set<string>>();
  const eventRe =
    /\('[0-9a-f-]{36}', '[0-9a-f-]{36}', '([0-9a-f-]{36})', \d+, '([a-z_]+)', '([a-z_]+)'/g;
  for (const m of sql.matchAll(eventRe)) {
    const workflow = workflowOfRun.get(m[1]!);
    if (!workflow) continue;
    const set = steps.get(workflow) ?? new Set<string>();
    set.add(`${m[2]}:${m[3]}`);
    steps.set(workflow, set);
  }
  return steps;
}

describe("workflow catalog", () => {
  it("covers exactly the workflow keys the database accepts", () => {
    expect([...WORKFLOW_KEYS].sort()).toEqual(checkedValues("workflow_key").sort());
    expect(WORKFLOWS.map((w) => w.code)).toEqual(["A", "B", "C", "D", "D2", "E", "F", "G"]);
  });

  it("maps every category to a step type the database accepts", () => {
    const allowed = checkedValues("step_type");
    for (const type of Object.values(CATEGORY_STEP_TYPE)) expect(allowed).toContain(type);
  });

  it("has unique node ids, a trigger first, and valid hand-offs", () => {
    for (const w of WORKFLOWS) {
      const ids = w.nodes.map((n) => n.id);
      expect(new Set(ids).size, w.key).toBe(ids.length);
      expect(["trigger", "approval"], w.key).toContain(w.nodes[0]!.category);
      for (const n of w.nodes) {
        if (n.next) expect(isWorkflowKey(n.next), `${w.key}.${n.id}`).toBe(true);
        expect(n.description.length, `${w.key}.${n.id}`).toBeLessThanOrEqual(62);
      }
    }
  });

  it("matches the steps the app records, in order and with the same types", () => {
    const code = recordedInCode();
    const inApp = WORKFLOWS.filter((w) => w.implementation.kind === "app");
    expect([...code.keys()].sort()).toEqual(inApp.map((w) => w.key).sort());
    for (const w of inApp) {
      const recorded = w.nodes
        .filter((n) => n.recorded)
        .map((n) => ({ key: n.id, type: stepTypeOf(n) }));
      expect(code.get(w.key), w.key).toEqual(recorded);
    }
  });

  it("matches every step in the demo seed", () => {
    const seeded = seededSteps();
    for (const w of WORKFLOWS) {
      const known = new Set(
        w.nodes.filter((n) => n.recorded).map((n) => `${n.id}:${stepTypeOf(n)}`),
      );
      const steps = seeded.get(w.key);
      expect(steps, `${w.key} has seeded runs`).toBeDefined();
      for (const step of steps!) expect(known, `${w.key} seeds ${step}`).toContain(step);
    }
  });

  it("names workflows and steps for display", () => {
    expect(workflowName("email_delivery")).toBe("Email delivery");
    expect(workflowName("unknown_flow")).toBe("unknown flow");
    expect(stepLabel("email_generation", "save_draft")).toBe(
      workflowOf("email_generation")!.nodes.find((n) => n.id === "save_draft")!.label,
    );
    expect(stepLabel("email_generation", "mystery_step")).toBe("Mystery step");
  });
});

describe("which engine runs a workflow", () => {
  it("names n8n for every job workflow when the driver is n8n, never for lead ingestion", () => {
    const viaN8n = WORKFLOWS.filter((w) => orchestratedByN8n(w, "n8n")).map((w) => w.key);
    expect(viaN8n).toEqual(WORKFLOWS.filter((w) => w.key !== "lead_ingestion").map((w) => w.key));
    expect(viaN8n).toHaveLength(Object.keys(N8N_JOB_WEBHOOKS).length);
    expect(WORKFLOWS.some((w) => orchestratedByN8n(w, "inline"))).toBe(false);
  });
});

describe("serpentine layout", () => {
  it("fits as many columns as the width allows", () => {
    expect(columnsFor(300, 5)).toBe(1);
    expect(columnsFor(NODE_WIDTH * 3 + 56 * 2, 5)).toBe(3);
    expect(columnsFor(5000, 4)).toBe(4);
    expect(columnsFor(0, 4)).toBe(1);
  });

  it("snakes rows and links each step to the next", () => {
    const { nodes, edges } = serpentine(5, 3);
    expect(nodes.map((n) => [n.x, n.y])).toEqual([
      [0, 0],
      [288, 0],
      [576, 0],
      [576, 180],
      [288, 180],
    ]);
    expect(edges.map((e) => `${e.sourceSide}->${e.targetSide}`)).toEqual([
      "right->left",
      "right->left",
      "bottom->top",
      "left->right",
    ]);
  });

  it("stacks vertically in one column", () => {
    const { edges, height } = serpentine(3, 1);
    expect(edges.every((e) => e.sourceSide === "bottom")).toBe(true);
    expect(height).toBe(3 * 132 + 2 * 48);
  });
});

describe("run statistics", () => {
  const runs = [
    { status: "succeeded", durationMs: 100, startedAt: "2026-12-01T00:00:00Z" },
    { status: "succeeded", durationMs: 300, startedAt: "2026-12-03T00:00:00Z" },
    { status: "failed", durationMs: 200, startedAt: "2026-12-02T00:00:00Z" },
    { status: "running", durationMs: null, startedAt: "2026-12-04T00:00:00Z" },
  ];

  it("counts outcomes over finished runs only", () => {
    const s = summarizeRuns(runs);
    expect(s).toMatchObject({ runs: 4, succeeded: 2, failed: 1, running: 1, avgMs: 200 });
    expect(s.successRate).toBeCloseTo(2 / 3);
    expect(s.p95Ms).toBe(300);
    expect(s.lastRun).toEqual({ status: "running", startedAt: "2026-12-04T00:00:00Z" });
  });

  it("reports no rate or duration without finished runs", () => {
    expect(summarizeRuns([])).toMatchObject({
      runs: 0,
      successRate: null,
      avgMs: null,
      lastRun: null,
    });
  });

  const wf = workflowOf("email_delivery")!;
  const run = {
    events: [
      { stepKey: "verify_approval", status: "succeeded", durationMs: 10 },
      { stepKey: "send_email", status: "failed", durationMs: 50, error: "Timed out." },
    ],
  };

  it("aggregates per recorded step", () => {
    const stats = stepStats(wf, [run, { events: [run.events[0]!] }]);
    expect(Object.keys(stats)).toEqual(["verify_approval", "send_email", "record_delivery"]);
    expect(stats.verify_approval).toEqual({ runs: 2, failures: 0, avgMs: 10 });
    expect(stats.send_email).toEqual({ runs: 1, failures: 1, avgMs: 50 });
    expect(stats.record_delivery).toEqual({ runs: 0, failures: 0, avgMs: null });
  });

  it("marks each node's state in one run", () => {
    const states = nodeStates(wf, run);
    expect(states.send_request).toEqual({ kind: "not_recorded" });
    expect(states.send_email).toEqual({
      kind: "step",
      status: "failed",
      durationMs: 50,
      error: "Timed out.",
    });
    expect(states.record_delivery).toEqual({ kind: "not_reached" });
    expect(nodeStates(wf, null).verify_approval).toEqual({ kind: "not_reached" });
  });

  it("formats durations", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(42)).toBe("42 ms");
    expect(formatDuration(1530)).toBe("1.5 s");
    expect(formatDuration(42_000)).toBe("42 s");
    expect(formatDuration(125_000)).toBe("2 min 5 s");
    expect(formatDuration(120_000)).toBe("2 min");
  });
});
