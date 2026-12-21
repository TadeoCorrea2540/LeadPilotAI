import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppError } from "@/lib/db/errors";
import { getIdealCustomer, updateIdealCustomer } from "@/services/workspace/icp";
import {
  addMember,
  admin,
  cleanup,
  createUser,
  createWorkspaceFor,
  ctxFor,
  type TestUser,
} from "./helpers";

/** Settings → Ideal customer: who may change it, and the shape qualification reads. */

afterAll(cleanup);

let owner: TestUser, viewer: TestUser;
let ws: string;

beforeAll(async () => {
  [owner, viewer] = await Promise.all([createUser("icp-owner"), createUser("icp-viewer")]);
  ws = await createWorkspaceFor(owner, "ICP test");
  await addMember(ws, viewer, "viewer");
});

describe("ideal customer", () => {
  it("starts empty", async () => {
    expect(await getIdealCustomer(ctxFor(owner, ws, "owner"))).toEqual({
      industries: [],
      companySizes: [],
      regions: [],
      notes: "",
    });
  });

  it("lets admins describe it, stored as qualification reads it, with an audit entry", async () => {
    const icp = {
      industries: ["Logistics", "Dental clinics"],
      companySizes: ["11-50", "51-200"] as const,
      regions: ["Spain"],
      notes: "Teams that already use a CRM.",
    };
    await updateIdealCustomer(ctxFor(owner, ws, "owner"), {
      ...icp,
      companySizes: [...icp.companySizes],
    });

    const { data } = await admin
      .from("workspace_settings")
      .select("icp")
      .eq("workspace_id", ws)
      .single();
    expect(data?.icp).toEqual({
      industries: ["Logistics", "Dental clinics"],
      company_sizes: ["11-50", "51-200"],
      regions: ["Spain"],
      notes: "Teams that already use a CRM.",
    });
    expect(await getIdealCustomer(ctxFor(viewer, ws, "viewer"))).toMatchObject({
      industries: ["Logistics", "Dental clinics"],
      companySizes: ["11-50", "51-200"],
    });
    const { data: audit } = await admin
      .from("audit_logs")
      .select("action")
      .eq("workspace_id", ws)
      .eq("action", "workspace.icp_updated");
    expect(audit).toHaveLength(1);
  });

  it("refuses viewers, in the service and in the database", async () => {
    const empty = { industries: [], companySizes: [], regions: [], notes: "" };
    await expect(updateIdealCustomer(ctxFor(viewer, ws, "viewer"), empty)).rejects.toBeInstanceOf(
      AppError,
    );
    // Even claiming a higher role, RLS leaves the row unchanged.
    await expect(updateIdealCustomer(ctxFor(viewer, ws, "owner"), empty)).rejects.toBeInstanceOf(
      AppError,
    );
    expect((await getIdealCustomer(ctxFor(owner, ws, "owner"))).industries).toHaveLength(2);
  });
});
