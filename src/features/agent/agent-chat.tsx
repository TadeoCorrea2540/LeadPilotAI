"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  Ban,
  Bot,
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  MessageSquarePlus,
  Square,
  Trash2,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { deleteConversationAction } from "@/app/app/agent/actions";
import { cn } from "@/lib/utils";
import { AgentMarkdown } from "./markdown";
import { TOOL_LABELS } from "./labels";

export type ChatRef = { id: string; name: string };
export type ChatPart =
  | { type: "text"; text: string }
  | { type: "notice"; text: string }
  | {
      type: "tool";
      id: string;
      name: string;
      status: string | null;
      summary: string | null;
      refs?: ChatRef[];
    };
export type ChatItem = { role: "user"; text: string } | { role: "assistant"; parts: ChatPart[] };
export type ChatTranscript = { id: string; title: string; isSimulated: boolean; items: ChatItem[] };
export type ChatConversation = { id: string; title: string; isSimulated: boolean };

type StreamEvent =
  | { type: "conversation"; id: string; title: string; simulated: boolean; model: string }
  | { type: "text"; delta: string }
  | { type: "tool_call"; id: string; name: string }
  | {
      type: "tool_result";
      id: string;
      name: string;
      status: string;
      summary: string;
      refs: ChatRef[];
    }
  | { type: "notice"; message: string }
  | { type: "done"; estimatedCostUsd: number | null; simulated: boolean }
  | { type: "error"; message: string };

const MAX_CHARS = 2000;

export function AgentChat({
  initial,
  conversations,
  canChat,
  simulated,
  suggestions,
}: {
  initial: ChatTranscript | null;
  conversations: ChatConversation[];
  canChat: boolean;
  simulated: boolean;
  suggestions: string[];
}) {
  const router = useRouter();
  const [conversationId, setConversationId] = useState<string | null>(initial?.id ?? null);
  const [items, setItems] = useState<ChatItem[]>(initial?.items ?? []);
  const [chatSimulated, setChatSimulated] = useState(initial?.isSimulated ?? simulated);
  const [draft, setDraft] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, startDelete] = useTransition();
  const abortRef = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  /** Set by the first question, so opening the page never scrolls it. */
  const followRef = useRef(false);

  // Opening another conversation (or "New chat") replaces what is shown, but
  // the server catching up with the conversation we are in does not.
  const initialId = initial?.id ?? null;
  const [shownInitial, setShownInitial] = useState(initialId);
  if (initialId !== shownInitial) {
    setShownInitial(initialId);
    if (initialId !== conversationId) {
      setConversationId(initialId);
      setItems(initial?.items ?? []);
      setChatSimulated(initial?.isSimulated ?? simulated);
      setError(null);
    }
  }

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
    // On phones the log grows with the page, so new messages may need the window to follow.
    if (followRef.current) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [items]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const mismatch = conversationId !== null && chatSimulated !== simulated;

  function update(fn: (parts: ChatPart[]) => ChatPart[]) {
    setItems((prev) => {
      const last = prev.at(-1);
      if (last?.role !== "assistant") return [...prev, { role: "assistant", parts: fn([]) }];
      return [...prev.slice(0, -1), { role: "assistant", parts: fn(last.parts) }];
    });
  }

  function apply(event: StreamEvent) {
    switch (event.type) {
      case "conversation":
        if (event.id !== conversationId) {
          setConversationId(event.id);
          setChatSimulated(event.simulated);
          window.history.replaceState(null, "", `/app/agent?c=${event.id}`);
        }
        break;
      case "text":
        update((parts) => {
          const last = parts.at(-1);
          if (last?.type === "text")
            return [...parts.slice(0, -1), { type: "text", text: last.text + event.delta }];
          return [...parts, { type: "text", text: event.delta }];
        });
        break;
      case "tool_call":
        update((parts) => [
          ...parts,
          { type: "tool", id: event.id, name: event.name, status: null, summary: null },
        ]);
        break;
      case "tool_result":
        update((parts) =>
          parts.map((p) =>
            p.type === "tool" && p.id === event.id
              ? { ...p, status: event.status, summary: event.summary, refs: event.refs }
              : p,
          ),
        );
        break;
      case "notice":
        update((parts) => [...parts, { type: "notice", text: event.message }]);
        break;
      case "error":
        setError(event.message);
        break;
      case "done":
        break;
    }
  }

  async function send(question: string) {
    const message = question.trim();
    if (!message || running || !canChat || mismatch) return;
    followRef.current = true;
    setError(null);
    setDraft("");
    setItems((prev) => [...prev, { role: "user", text: message }]);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId, message }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "The agent couldn't answer. Try again.");
        return;
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            apply(JSON.parse(line) as StreamEvent);
          } catch {
            // Ignore a malformed line rather than dropping the whole answer.
          }
        }
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError"))
        setError("The connection to the agent was lost. Try again.");
    } finally {
      abortRef.current = null;
      setRunning(false);
      // Usage, the tool-call log and tasks on this page changed.
      router.refresh();
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  function newChat() {
    if (running) return;
    setConversationId(null);
    setItems([]);
    setChatSimulated(simulated);
    setError(null);
    router.push("/app/agent");
  }

  function remove() {
    if (!conversationId) return;
    const id = conversationId;
    startDelete(async () => {
      const result = await deleteConversationAction(id);
      if (!result.ok) return void toast.error(result.message);
      toast.success("Conversation deleted. The tool-call log is kept.");
      newChat();
    });
  }

  const current = conversations.find((c) => c.id === conversationId);
  const known = current !== undefined;

  return (
    <section
      aria-label="Agent chat"
      className="flex min-h-[32rem] flex-col rounded-lg border border-border bg-card lg:h-[calc(100dvh-14rem)] lg:min-h-[36rem]"
      data-agent-chat
      data-simulated={chatSimulated ? "true" : "false"}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <Select
          value={known ? (conversationId ?? undefined) : undefined}
          onValueChange={(id) => router.push(`/app/agent?c=${id}`)}
          disabled={running || conversations.length === 0}
        >
          <SelectTrigger
            size="sm"
            className="w-full min-w-0 sm:w-64"
            aria-label="Open a conversation"
          >
            <SelectValue
              placeholder={
                conversationId && !known
                  ? "Current conversation"
                  : conversations.length
                    ? "Recent conversations"
                    : "No conversations yet"
              }
            >
              {current?.title}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {conversations.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={newChat} disabled={running}>
            <MessageSquarePlus aria-hidden />
            New chat
          </Button>
          {conversationId ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={running || deleting}
                  aria-label="Delete conversation"
                >
                  <Trash2 aria-hidden />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
                  <AlertDialogDescription>
                    The messages are removed for good. The log of tools the agent used stays, so
                    admins can still see what it did.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={remove}>Delete</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
        </div>
      </div>

      {chatSimulated ? (
        <p
          className="flex items-start gap-2 border-b border-dashed border-border px-4 py-2 text-xs text-muted-foreground"
          data-testid="agent-simulated-note"
        >
          <Badge variant="simulated">Simulated</Badge>
          <span>
            Answers come from a keyword planner that calls the same tools over this workspace&apos;s
            data. No language model is used.
          </span>
        </p>
      ) : null}

      <div
        ref={logRef}
        role="log"
        aria-label="Conversation"
        aria-busy={running}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto p-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
      >
        {items.length === 0 ? (
          <div className="grid h-full content-center justify-items-center gap-4 py-8 text-center">
            <Bot className="size-8 text-ai" aria-hidden />
            <div className="grid gap-1">
              <h2 className="text-base font-semibold">Ask about your leads and pipeline</h2>
              <p className="max-w-md text-sm text-muted-foreground">
                The agent reads this workspace through a few narrow tools. It can queue an email
                draft or a qualification run when you ask, but never sends or books anything.
              </p>
            </div>
            {canChat ? (
              <ul
                className="flex max-w-xl flex-wrap justify-center gap-2"
                aria-label="Suggested questions"
              >
                {suggestions.map((s) => (
                  <li key={s}>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-auto py-1.5 text-left whitespace-normal"
                      onClick={() => send(s)}
                    >
                      {s}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          <ol className="grid gap-4">
            {items.map((item, i) => (
              <li key={i} className={cn("flex", item.role === "user" && "justify-end")}>
                {item.role === "user" ? (
                  <p
                    className="max-w-[85%] rounded-lg bg-primary px-3 py-2 text-sm whitespace-pre-wrap text-primary-foreground"
                    data-role="user"
                  >
                    {item.text}
                  </p>
                ) : (
                  <AssistantMessage
                    parts={item.parts}
                    simulated={chatSimulated}
                    pending={running && i === items.length - 1}
                  />
                )}
              </li>
            ))}
            {running && items.at(-1)?.role === "user" ? (
              <li>
                <AssistantMessage parts={[]} simulated={chatSimulated} pending />
              </li>
            ) : null}
          </ol>
        )}
        <div ref={endRef} />
      </div>

      {error ? (
        <p
          role="alert"
          className="mx-3 mb-2 flex items-center gap-2 rounded-md border border-danger/25 bg-danger-subtle px-3 py-2 text-sm text-danger-strong"
        >
          <CircleAlert className="size-4 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      <form
        className="border-t border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        {!canChat ? (
          <p className="text-sm text-muted-foreground">
            Your role can see agent activity but not chat with the agent. Ask an admin for the Sales
            operator role.
          </p>
        ) : mismatch ? (
          <p className="text-sm text-muted-foreground">
            This conversation used the {chatSimulated ? "simulated" : "live"} agent, which is no
            longer active. Start a new chat to continue.
          </p>
        ) : (
          <div className="flex items-end gap-2">
            <label htmlFor="agent-question" className="sr-only">
              Ask the agent
            </label>
            <Textarea
              id="agent-question"
              value={draft}
              maxLength={MAX_CHARS}
              rows={2}
              // Read-only (not disabled) while answering, so focus stays here.
              readOnly={running}
              aria-describedby={running ? "agent-working" : undefined}
              placeholder={
                running ? "The agent is answering…" : "Ask about leads, scores or the pipeline…"
              }
              className="max-h-40 min-h-10 resize-none"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(draft);
                }
              }}
            />
            {running ? (
              <span id="agent-working" className="sr-only">
                The agent is answering. You can ask again when it finishes.
              </span>
            ) : null}
            {running ? (
              <Button type="button" variant="outline" size="icon" onClick={stop} aria-label="Stop">
                <Square aria-hidden />
              </Button>
            ) : (
              <Button type="submit" size="icon" disabled={!draft.trim()} aria-label="Send">
                <ArrowUp aria-hidden />
              </Button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}

function AssistantMessage({
  parts,
  simulated,
  pending,
}: {
  parts: ChatPart[];
  simulated: boolean;
  pending: boolean;
}) {
  return (
    <div className="grid w-full max-w-[95%] gap-2" data-role="assistant">
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Bot className="size-3.5 text-ai" aria-hidden />
        <span className="font-medium">Agent</span>
        {simulated ? <Badge variant="simulated">Simulated</Badge> : null}
        {pending ? (
          <span className="inline-flex items-center gap-1">
            <LoaderCircle className="size-3 animate-spin" aria-hidden />
            Working…
          </span>
        ) : null}
      </div>
      {parts.map((p, i) =>
        p.type === "text" ? (
          <AgentMarkdown key={i} text={p.text} />
        ) : p.type === "notice" ? (
          <p key={i} className="text-sm text-muted-foreground italic">
            {p.text}
          </p>
        ) : (
          <ToolCall key={p.id} part={p} />
        ),
      )}
    </div>
  );
}

function ToolCall({ part }: { part: Extract<ChatPart, { type: "tool" }> }) {
  const Icon =
    part.status === null
      ? LoaderCircle
      : part.status === "succeeded"
        ? CircleCheck
        : part.status === "denied"
          ? Ban
          : CircleAlert;
  return (
    <div
      className="grid gap-1 rounded-md border border-border bg-muted/50 px-3 py-2 text-xs"
      data-tool={part.name}
      data-tool-status={part.status ?? "running"}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Wrench className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="font-medium">{TOOL_LABELS[part.name] ?? "Unknown tool"}</span>
        <code className="font-mono text-muted-foreground">{part.name}</code>
        <Icon
          className={cn(
            "ml-auto size-3.5",
            part.status === null && "animate-spin text-muted-foreground",
            part.status === "succeeded" && "text-success",
            part.status === "denied" && "text-warning",
            part.status === "failed" && "text-danger",
          )}
          aria-hidden
        />
        <span className="sr-only">{part.status ?? "running"}</span>
      </div>
      {part.summary ? <p className="text-muted-foreground">{part.summary}</p> : null}
      {part.refs?.length ? (
        <ul className="flex flex-wrap gap-x-3 gap-y-1">
          {part.refs.slice(0, 6).map((r) => (
            <li key={r.id}>
              <Link
                href={`/app/leads/${r.id}`}
                className="font-medium text-primary-strong underline-offset-4 hover:underline"
              >
                {r.name}
              </Link>
            </li>
          ))}
          {part.refs.length > 6 ? (
            <li className="text-muted-foreground">+{part.refs.length - 6} more</li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
