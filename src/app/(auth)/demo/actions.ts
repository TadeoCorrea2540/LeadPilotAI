"use server";

import { redirect } from "next/navigation";
import { setActiveWorkspaceCookie } from "@/lib/auth/session";
import { userMessage } from "@/lib/db/errors";
import { logger } from "@/lib/logger";
import type { FormState } from "@/lib/validation/form-state";
import { startDemoSession } from "@/services/demo/demo";

export async function startDemoAction(): Promise<FormState> {
  let workspaceId: string;
  try {
    workspaceId = await startDemoSession();
  } catch (error) {
    logger.warn("demo.start_failed", { error });
    return { status: "error", message: userMessage(error) };
  }
  await setActiveWorkspaceCookie(workspaceId);
  redirect("/app");
}
