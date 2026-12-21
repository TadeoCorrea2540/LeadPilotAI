"use server";

import { redirect } from "next/navigation";
import { setActiveWorkspaceCookie } from "@/lib/auth/session";
import { createWorkspace } from "@/services/workspace/workspaces";
import { fieldErrorsOf, workspaceNameSchema } from "@/lib/validation/auth";
import type { FormState } from "@/lib/validation/form-state";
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
  await setActiveWorkspaceCookie(workspaceId);
  redirect("/app");
}
