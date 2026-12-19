import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser, requireMember } from "@/lib/auth/session";
import { AppError, type DbErrorKind } from "@/lib/db/errors";
import { logger } from "@/lib/logger";
import { recordId } from "@/lib/validation/ids";
import { startAgentChat, AGENT_LIMITS, type AgentEvent } from "@/services/agent/chat";
import { dispatchJob } from "@/services/jobs/dispatch";

const bodySchema = z.object({
  conversationId: recordId.nullable().optional(),
  message: z.string().trim().min(1).max(AGENT_LIMITS.maxQuestionChars),
});

const STATUS: Partial<Record<DbErrorKind, number>> = {
  forbidden: 403,
  not_found: 404,
  invalid_input: 400,
  invalid_state: 409,
  rate_limited: 429,
};

const error = (status: number, message: string) =>
  NextResponse.json({ error: message }, { status });

/** Same-origin check: cookies authenticate this route, so cross-site posts are refused. */
function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Agent chat. Session-authenticated (the person's own role and workspace),
 * answers as a stream of newline-delimited JSON events (`AgentEvent`).
 */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return error(403, "Cross-origin requests are not allowed.");
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return error(415, "Send JSON.");
  if (!(await getSessionUser())) return error(401, "Sign in to use the agent.");

  let body: z.infer<typeof bodySchema>;
  try {
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) return error(400, "Type a question of up to 2,000 characters.");
    body = parsed.data;
  } catch {
    return error(400, "Send JSON.");
  }

  let run;
  try {
    const ctx = await requireMember("viewer");
    run = await startAgentChat(ctx, {
      conversationId: body.conversationId ?? null,
      message: body.message,
      onJobQueued: (jobId) => after(() => dispatchJob(jobId)),
    });
  } catch (e) {
    if (e instanceof AppError) return error(STATUS[e.kind] ?? 500, e.message);
    logger.error("agent.start_failed", { error: e });
    return error(500, "Something went wrong. Try again.");
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: AgentEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // The person disconnected; the run notices through the abort signal.
        }
      };
      try {
        await run(emit, request.signal);
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed by a disconnect.
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}
