import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { issueLeadFormToken } from "@/lib/lead-forms/token";
import { submitLeadForm } from "@/services/lead-forms/submit";
import {
  addMember,
  admin,
  anonymous,
  cleanup,
  createUser,
  createWorkspaceFor,
  type TestUser,
} from "./helpers";

/**
 * Hosted lead form: who can read and change it, what the public can see, and
 * a visitor's submission becoming a qualified lead through workflow A.
 */

afterAll(cleanup);

const MASTER = "m".repeat(64);
let owner: TestUser, viewer: TestUser, outsider: TestUser;
let ws: string;
let key: string;

beforeAll(async () => {
  [owner, viewer, outsider] = await Promise.all([
    createUser("form-owner"),
    createUser("form-viewer"),
    createUser("form-outsider"),
  ]);
  ws = await createWorkspaceFor(owner, "Form test");
  await addMember(ws, viewer, "viewer");
  await createWorkspaceFor(outsider, "Other company");
});

describe("lead_forms access", () => {
  it("lets admins create the form with server defaults, and nobody else", async () => {
    const denied = await viewer.db.from("lead_forms").insert({ workspace_id: ws });
    expect(denied.error).not.toBeNull();
    const chosenKey = await owner.db
      .from("lead_forms")
      .insert({ workspace_id: ws, public_key: "a".repeat(32) } as never);
    expect(chosenKey.error).not.toBeNull();

    const { data, error } = await owner.db
      .from("lead_forms")
      .insert({ workspace_id: ws })
      .select("public_key, enabled, fields, theme")
      .single();
    expect(error).toBeNull();
    expect(data).toMatchObject({
      enabled: true,
      fields: ["company_name", "message"],
      theme: "light",
    });
    expect(data!.public_key).toMatch(/^[0-9a-f]{32}$/);
    key = data!.public_key;
  });

  it("lets members read it, admins edit settings but never the key", async () => {
    expect(
      (await viewer.db.from("lead_forms").select("id").eq("workspace_id", ws)).data,
    ).toHaveLength(1);
    expect((await outsider.db.from("lead_forms").select("id").eq("workspace_id", ws)).data).toEqual(
      [],
    );

    const viewerEdit = await viewer.db
      .from("lead_forms")
      .update({ title: "Hacked" })
      .eq("workspace_id", ws)
      .select("id");
    expect(viewerEdit.data ?? []).toEqual([]);

    const edit = await owner.db
      .from("lead_forms")
      .update({ title: "Talk to us", fields: ["job_title", "company_name", "message"] })
      .eq("workspace_id", ws)
      .select("title");
    expect(edit.error).toBeNull();
    expect(edit.data).toEqual([{ title: "Talk to us" }]);

    const keyEdit = await owner.db
      .from("lead_forms")
      .update({ public_key: "b".repeat(32) } as never)
      .eq("workspace_id", ws);
    expect(keyEdit.error).not.toBeNull();
    const badField = await owner.db
      .from("lead_forms")
      .update({ fields: ["password"] })
      .eq("workspace_id", ws);
    expect(badField.error).not.toBeNull();
    expect(await owner.db.from("lead_forms").delete().eq("workspace_id", ws)).toMatchObject({
      error: expect.anything(),
    });
  });

  it("shows the public only the page's content, and only while the form is on", async () => {
    const { data } = await anonymous().rpc("get_public_lead_form", { p_key: key });
    expect(data).toEqual([
      expect.objectContaining({
        title: "Talk to us",
        workspace_name: "Form test",
        is_demo: false,
        fields: ["job_title", "company_name", "message"],
      }),
    ]);
    expect(Object.keys(data![0]!)).not.toContain("workspace_id");
    expect(await anonymous().from("lead_forms").select("id")).toMatchObject({ data: null });

    await owner.db.from("lead_forms").update({ enabled: false }).eq("workspace_id", ws);
    expect((await anonymous().rpc("get_public_lead_form", { p_key: key })).data).toEqual([]);
    await owner.db.from("lead_forms").update({ enabled: true }).eq("workspace_id", ws);
  });

  it("lets only admins give the form a new address", async () => {
    expect(
      (await viewer.db.rpc("rotate_lead_form_key", { p_workspace_id: ws })).error,
    ).not.toBeNull();
    expect(
      (await anonymous().rpc("rotate_lead_form_key", { p_workspace_id: ws })).error,
    ).not.toBeNull();
    const { data: fresh, error } = await owner.db.rpc("rotate_lead_form_key", {
      p_workspace_id: ws,
    });
    expect(error).toBeNull();
    expect(fresh).toMatch(/^[0-9a-f]{32}$/);
    expect(fresh).not.toBe(key);
    expect((await anonymous().rpc("get_public_lead_form", { p_key: key })).data).toEqual([]);
    key = fresh!;
  });
});

describe("a visitor sends the form", () => {
  const now = () => Date.now();
  const send = (
    fields: Record<string, string>,
    opts: { publicKey?: string; age?: number } = {},
  ) => {
    const publicKey = opts.publicKey ?? key;
    const at = now();
    return submitLeadForm(
      admin,
      {
        publicKey,
        fields: {
          token: issueLeadFormToken(MASTER, publicKey, at - (opts.age ?? 5) * 1000),
          ...fields,
        },
        headers: new Headers(),
        masterSecret: MASTER,
      },
      at,
    );
  };
  const leads = async (email: string) =>
    (
      await admin
        .from("leads")
        .select("id, source, full_name, job_title, phone, message")
        .eq("workspace_id", ws)
        .eq("email_normalized", email)
    ).data ?? [];

  it("creates a form lead with its qualification job, keeping only the shown fields", async () => {
    const outcome = await send({
      full_name: "Ines Duarte",
      email: "Ines@Riverbend.example",
      job_title: "Head of Sales",
      phone: "+1 555 0100",
      message: "Can we book a demo?",
      fax_number: "",
    });
    expect(outcome).toMatchObject({ status: 200, result: { status: "sent" } });
    expect(outcome.jobId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await leads("ines@riverbend.example")).toEqual([
      expect.objectContaining({
        source: "form",
        full_name: "Ines Duarte",
        job_title: "Head of Sales",
        phone: null,
        message: "Can we book a demo?",
      }),
    ]);
    const { data: runs } = await admin
      .from("workflow_executions")
      .select("status, execution_events(step_key, detail)")
      .eq("workspace_id", ws)
      .eq("workflow_key", "lead_ingestion");
    expect(runs?.[0]?.status).toBe("succeeded");
    expect(runs?.[0]?.execution_events).toContainEqual(
      expect.objectContaining({
        step_key: "receive",
        detail: expect.objectContaining({ channel: "hosted_form" }),
      }),
    );
  });

  it("answers 'sent' for a repeat email without a second lead", async () => {
    const again = await send({ full_name: "Ines D.", email: "ines@riverbend.example" });
    expect(again.result).toEqual({ status: "sent" });
    expect(again.jobId).toBeUndefined();
    expect(await leads("ines@riverbend.example")).toHaveLength(1);
  });

  it("drops bots silently and refuses instant or forged posts", async () => {
    const bot = await send({ full_name: "Bot", email: "bot@spam.example", fax_number: "123" });
    expect(bot.result).toEqual({ status: "sent" });
    expect(await leads("bot@spam.example")).toEqual([]);

    const quick = await send({ full_name: "Quick", email: "quick@spam.example" }, { age: 0 });
    expect(quick).toMatchObject({ status: 400, result: { error: "expired" } });
    const forged = await submitLeadForm(admin, {
      publicKey: key,
      fields: {
        token: "v1.1.aaaaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        full_name: "F",
        email: "f@spam.example",
      },
      headers: new Headers(),
      masterSecret: MASTER,
    });
    expect(forged.status).toBe(400);
    expect(await leads("quick@spam.example")).toEqual([]);
  });

  it("explains invalid fields to the visitor", async () => {
    const outcome = await send({ full_name: "  ", email: "not-an-email" });
    expect(outcome).toMatchObject({
      status: 422,
      result: {
        error: "invalid",
        fields: { full_name: "Enter your name.", email: expect.any(String) },
      },
    });
  });

  it("asks when they want to start, and keeps the answer as the lead's urgency", async () => {
    await admin
      .from("lead_forms")
      .update({ fields: ["company_name", "urgency", "message"] })
      .eq("workspace_id", ws);
    const outcome = await send({
      full_name: "Tomas Vidal",
      email: "tomas@quayside.example",
      urgency: "high",
    });
    expect(outcome.result).toEqual({ status: "sent" });
    const { data } = await admin
      .from("leads")
      .select("urgency")
      .eq("workspace_id", ws)
      .eq("email_normalized", "tomas@quayside.example")
      .single();
    expect(data?.urgency).toBe("high");

    const unknownAnswer = await send({
      full_name: "Tomas Vidal",
      email: "tomas2@quayside.example",
      urgency: "yesterday",
    });
    expect(unknownAnswer).toMatchObject({
      status: 422,
      result: { error: "invalid", fields: { urgency: expect.any(String) } },
    });
  });

  it("refuses unknown, retired and turned-off forms", async () => {
    expect(
      (await send({ full_name: "A", email: "a@x.example" }, { publicKey: "0".repeat(32) })).status,
    ).toBe(404);
    expect(
      (await send({ full_name: "A", email: "a@x.example" }, { publicKey: "nope" })).status,
    ).toBe(404);
    await owner.db.from("lead_forms").update({ enabled: false }).eq("workspace_id", ws);
    expect((await send({ full_name: "A", email: "a@x.example" })).status).toBe(404);
    await owner.db.from("lead_forms").update({ enabled: true }).eq("workspace_id", ws);
  });
});
