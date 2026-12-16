export type OutboundEmail = {
  to: string;
  subject: string;
  body: string;
  /** RFC 5322 Message-ID (without brackets), unique per send attempt. */
  messageId: string;
};

export type SendResult = {
  provider: "gmail" | "simulated";
  /** Provider's id for the sent message (simulated: our own). */
  providerMessageId: string;
  simulated: boolean;
};

/**
 * A send that failed. `outcomeUnknown` means the request may have reached the
 * provider (timeout, dropped connection, 5xx): the email might have been sent,
 * so it must never be retried automatically.
 */
export class EmailSendError extends Error {
  constructor(
    message: string,
    readonly outcomeUnknown: boolean,
  ) {
    super(message);
    this.name = "EmailSendError";
  }
}

export interface EmailSender {
  readonly name: "gmail" | "simulated";
  readonly simulated: boolean;
  send(email: OutboundEmail): Promise<SendResult>;
}
