import { createHash } from "node:crypto";
import type { EmailSender } from "./types";

/** Records a send without transmitting anything. Always labeled simulated. */
export const simulatedEmailSender: EmailSender = {
  name: "simulated",
  simulated: true,
  async send(email) {
    const id = createHash("sha256").update(email.messageId).digest("hex").slice(0, 16);
    return { provider: "simulated", providerMessageId: `sim-${id}`, simulated: true };
  },
};
