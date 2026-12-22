import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { WrongPasswordError, deleteAccount } from "@/services/account/delete";
import {
  addMember,
  admin,
  anonymous,
  cleanup,
  createAnonymousUser,
  createUser,
  createWorkspaceFor,
  seedWorkspace,
} from "./helpers";

afterAll(cleanup);

/** A user whose password this file knows (cleanup() can't see it, so tests delete it). */
async function person() {
  const email = `del-${randomUUID().slice(0, 8)}@example.com`;
  const password = `Pw-${randomUUID()}`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  const db = anonymous();
  const signIn = await db.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return {
    id: data.user.id,
    email,
    password,
    db,
    session: { id: data.user.id, email, isAnonymous: false },
  };
}
const exists = async (id: string) => !!(await admin.auth.admin.getUserById(id)).data.user;
const workspace = async (id: string) =>
  (await admin.from("workspaces").select("id").eq("id", id)).data!.length;

describe("delete account", () => {
  it("removes the person, their workspaces and every row in them, and nobody else's", async () => {
    const a = await person();
    const other = await createUser("del-other");
    const [ws1, ws2, theirs] = [
      await createWorkspaceFor(a, "Mine 1"),
      await createWorkspaceFor(a, "Mine 2"),
      await createWorkspaceFor(other, "Theirs"),
    ];
    await seedWorkspace(ws1);
    await seedWorkspace(theirs);

    await deleteAccount(a.session, a.password);

    expect(await exists(a.id)).toBe(false);
    expect((await admin.from("profiles").select("id").eq("id", a.id)).data).toEqual([]);
    expect([await workspace(ws1), await workspace(ws2), await workspace(theirs)]).toEqual([
      0, 0, 1,
    ]);
    for (const table of [
      "leads",
      "companies",
      "email_drafts",
      "audit_logs",
      "automation_jobs",
    ] as const) {
      const gone = await admin.from(table).select("id").eq("workspace_id", ws1);
      expect(gone.data, table).toEqual([]);
    }
    expect(
      (await admin.from("leads").select("id").eq("workspace_id", theirs)).data!.length,
    ).toBeGreaterThan(0);
    const again = await anonymous().auth.signInWithPassword({
      email: a.email,
      password: a.password,
    });
    expect(again.error?.code).toBe("invalid_credentials");
  });

  it("deletes nothing on a wrong password", async () => {
    const a = await person();
    const ws = await createWorkspaceFor(a, "Kept");
    await expect(deleteAccount(a.session, "Not-the-password-1")).rejects.toThrow(
      WrongPasswordError,
    );
    expect(await exists(a.id)).toBe(true);
    expect(await workspace(ws)).toBe(1);
    await deleteAccount(a.session, a.password);
  });

  it("keeps a shared workspace, and refuses to strand its members", async () => {
    const a = await person();
    const mate = await createUser("del-mate");
    const ws = await createWorkspaceFor(a, "Shared");
    await addMember(ws, mate, "admin");
    await expect(deleteAccount(a.session, a.password)).rejects.toMatchObject({
      kind: "invalid_state",
    });
    expect([await exists(a.id), await workspace(ws)]).toEqual([true, 1]);

    await admin.from("workspace_members").update({ role: "owner" }).eq("user_id", mate.id);
    await deleteAccount(a.session, a.password);
    expect([await exists(a.id), await workspace(ws)]).toEqual([false, 1]);
    await admin.from("workspaces").delete().eq("id", ws);
  });

  it("two owners leaving at the same moment don't leave a workspace with nobody in it", async () => {
    for (let round = 0; round < 5; round++) {
      const [a, b] = [await person(), await person()];
      const ws = await createWorkspaceFor(a, "Both leave");
      await addMember(ws, b, "owner");
      // Either one may fail and retry below; what matters is that nothing is left behind.
      await Promise.allSettled([
        deleteAccount(a.session, a.password),
        deleteAccount(b.session, b.password),
      ]);
      const left = await admin.from("workspace_members").select("user_id").eq("workspace_id", ws);
      if (left.data!.length === 0) expect(await workspace(ws)).toBe(0);
      for (const p of [a, b]) if (await exists(p.id)) await deleteAccount(p.session, p.password);
      expect(await workspace(ws)).toBe(0);
    }
  });

  it("the database itself wants a fresh password sign-in and refuses demo visitors", async () => {
    const visitor = await createAnonymousUser();
    expect((await visitor.db.rpc("delete_my_account")).error?.code).toBe("42501");
    expect((await anonymous().rpc("delete_my_account")).error?.code).toBe("42501");
    await expect(
      deleteAccount({ id: visitor.id, email: null, isAnonymous: true }, "x"),
    ).rejects.toMatchObject({ kind: "forbidden" });

    // A session opened by a one-time link has no password sign-in in its token.
    const a = await person();
    const { data } = await admin.auth.admin.generateLink({ type: "magiclink", email: a.email });
    const db = anonymous();
    const otp = await db.auth.verifyOtp({
      type: "magiclink",
      token_hash: data.properties!.hashed_token,
    });
    expect(otp.error).toBeNull();
    const refused = await db.rpc("delete_my_account");
    expect(refused.error?.message).toMatch(/recent password sign-in/);
    expect(await exists(a.id)).toBe(true);
    await deleteAccount(a.session, a.password);
  });
});
