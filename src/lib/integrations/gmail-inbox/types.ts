export type InboxMessageRef = { id: string; threadId: string | null };

export type InboxMessage = {
  id: string;
  threadId: string | null;
  fromEmail: string | null;
  fromName: string | null;
  subject: string | null;
  receivedAt: Date | null;
  /** Plain-text body (HTML stripped when there is no text part), capped. */
  text: string;
};

export type InboxErrorKind = "auth" | "invalid" | "not_found" | "rate_limited" | "unavailable";

/** A sanitized mailbox failure: status and reason only, never tokens or message text. */
export class InboxError extends Error {
  constructor(
    readonly kind: InboxErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "InboxError";
  }

  get transient(): boolean {
    return this.kind === "rate_limited" || this.kind === "unavailable";
  }
}

export interface InboxAdapter {
  readonly name: "gmail" | "simulated";
  readonly simulated: boolean;
  /** The label read, as configured (only this label, never the whole inbox). */
  readonly label: string;
  /** Newest messages in the label, at most `max`. */
  listMessages(max: number): Promise<InboxMessageRef[]>;
  getMessage(id: string): Promise<InboxMessage>;
}

/** Longest body kept for extraction and the lead's message. */
export const MAX_BODY_CHARS = 8_000;
