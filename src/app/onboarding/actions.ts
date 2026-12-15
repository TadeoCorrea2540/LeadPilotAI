"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACTIVE_WORKSPACE_COOKIE } from "@/lib/auth/session";
import { createWorkspace } from "@/services/workspace/workspaces";
import { fieldErrorsOf, workspaceNameSchema, type FormState } from "@/lib/validation/auth";
import { userMessage } from "@/lib/db/errors";

export async function createWorkspaceAction(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = workspaceNameSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      status: "error",
      fieldErrors: fieldErrorsOf(parsed.error),
      values: { name: String(formData.get("name") ?? "") },
    };
  }
  let workspaceId: string;
  try {
    workspaceId = await createWorkspace(parsed.data.name);
  } catch (error) {
    return { status: "error", message: userMessage(error), values: { name: parsed.data.name } };
  }
  (await cookies()).set(ACTIVE_WORKSPACE_COOKIE, workspaceId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect("/app");
}
