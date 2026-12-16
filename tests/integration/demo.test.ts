import { afterAll, describe, expect, it } from "vitest";
import { purgeExpiredDemos } from "@/services/demo/demo";
import { admin, cleanup, createAnonymousUser, createUser, createWorkspaceFor } from "./helpers";

afterAll(cleanup);

const HOUR = 3600 * 1000;

describe("clone_demo_workspace", () => {
  it("uses the requested TTL and rejects out-of-range values", async () => {
    const visitor = await createAnonymousUser();
    const before = Date.now();
    const { data: ws, error } = await visitor.db.rpc("clone_demo_workspace", { p_ttl_hours: 2 });
    expect(error).toBeNull();
    const { data: row } = await admin
      .from("workspaces")
      .select("demo_expires_at")
      .eq("id", ws!)
      .single();
    const expires = new Date(row!.demo_expires_at!).getTime();
    expect(expires).toBeGreaterThan(before + 2 * HOUR - 60_000);
    expect(expires).toBeLessThan(Date.now() + 2 * HOUR + 60_000);

    for (const ttl of [0, 169]) {
      const bad = await visitor.db.rpc("clone_demo_workspace", { p_ttl_hours: ttl });
      expect(bad.error?.code).toBe("22023");
    }
  });

  it("throttles clones per user inside the database", async () => {
    const visitor = await createAnonymousUser();
    let code: string | undefined;
    for (let i = 0; i < 25 && !code; i++) {
      const { error } = await visitor.db.rpc("clone_demo_workspace", { p_ttl_hours: 1 });
      code = error?.code;
      if (code) expect(i).toBe(20); // 20 allowed per hour, the 21st is refused
    }
    expect(code).toBe("54000");
  });
});

describe("server-managed columns", () => {
  it("demo owners cannot extend, unflag or template their workspace, but can rename it", async () => {
    const visitor = await createAnonymousUser();
    const { data: ws } = await visitor.db.rpc("clone_demo_workspace");
    const attempts = [
      { is_demo: false },
      { demo_expires_at: new Date(Date.now() + 365 * 24 * HOUR).toISOString() },
      { is_template: true },
      { created_by: null },
    ];
    for (const patch of attempts) {
      const { error } = await visitor.db.from("workspaces").update(patch).eq("id", ws!);
      expect(error?.code, JSON.stringify(patch)).toBe("42501");
    }
    const { data: row } = await admin.from("workspaces").select("*").eq("id", ws!).single();
    expect(row).toMatchObject({ is_demo: true, is_template: false, created_by: visitor.id });

    const renamed = await visitor.db
      .from("workspaces")
      .update({ name: "My demo" })
      .eq("id", ws!)
      .select("name")
      .single();
    expect(renamed.data?.name).toBe("My demo");
  });

  it("notification recipients can only mark them read", async () => {
    const visitor = await createAnonymousUser();
    const { data: ws } = await visitor.db.rpc("clone_demo_workspace");
    const { data: n } = await visitor.db
      .from("notifications")
      .select("id")
      .eq("workspace_id", ws!)
      .single();
    const forged = await visitor.db
      .from("notifications")
      .update({ title: "Forged" })
      .eq("id", n!.id);
    expect(forged.error?.code).toBe("42501");
    const read = await visitor.db
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", n!.id)
      .select("read_at")
      .single();
    expect(read.data?.read_at).not.toBeNull();
  });

  it("users can edit their profile fields but not its timestamps", async () => {
    const user = await createUser("profile");
    const ok = await user.db
      .from("profiles")
      .update({ display_name: "Renamed" })
      .eq("id", user.id)
      .select("display_name")
      .single();
    expect(ok.data?.display_name).toBe("Renamed");
    const bad = await user.db
      .from("profiles")
      .update({ created_at: new Date(0).toISOString() })
      .eq("id", user.id);
    expect(bad.error?.code).toBe("42501");
  });
});

describe("purgeExpiredDemos", () => {
  it("deletes expired demos and anonymous owners, never registered accounts or live demos", async () => {
    const expiredVisitor = await createAnonymousUser();
    const liveVisitor = await createAnonymousUser();
    const registered = await createUser("demo-purge");
    const ownWorkspace = await createWorkspaceFor(registered, "Registered workspace");

    const { data: expiredWs } = await expiredVisitor.db.rpc("clone_demo_workspace");
    const { data: liveWs } = await liveVisitor.db.rpc("clone_demo_workspace");
    const { data: registeredDemo } = await registered.db.rpc("clone_demo_workspace");

    const past = new Date(Date.now() - HOUR).toISOString();
    await admin
      .from("workspaces")
      .update({ demo_expires_at: past })
      .in("id", [expiredWs!, registeredDemo!]);

    const result = await purgeExpiredDemos(admin);
    expect(result.workspaces).toBeGreaterThanOrEqual(2);

    const { data: remaining } = await admin
      .from("workspaces")
      .select("id")
      .in("id", [expiredWs!, registeredDemo!, liveWs!, ownWorkspace]);
    expect(remaining!.map((r) => r.id).sort()).toEqual([liveWs!, ownWorkspace].sort());

    expect((await admin.auth.admin.getUserById(expiredVisitor.id)).data.user).toBeNull();
    expect((await admin.auth.admin.getUserById(liveVisitor.id)).data.user).not.toBeNull();
    expect((await admin.auth.admin.getUserById(registered.id)).data.user).not.toBeNull();
    // The demo's leads went with it (cascade), the template is untouched.
    const { count } = await admin
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", expiredWs!);
    expect(count).toBe(0);
    const { count: templateLeads } = await admin
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", "00000000-0000-4000-8000-00000000d3e0");
    expect(templateLeads).toBe(50);
  });
});
