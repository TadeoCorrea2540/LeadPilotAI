export const TONES = ["professional", "friendly", "concise", "consultative"] as const;
export type Tone = (typeof TONES)[number];

export function isTone(value: unknown): value is Tone {
  return typeof value === "string" && (TONES as readonly string[]).includes(value);
}

/** Labels for the UI and guidance for the drafting prompt. */
export const TONE_META: Record<Tone, { label: string; description: string; guidance: string }> = {
  professional: {
    label: "Professional",
    description: "Polished and courteous.",
    guidance:
      "Polished, courteous and clear. Full sentences, no slang, no exclamation marks. 90–160 words.",
  },
  friendly: {
    label: "Friendly",
    description: "Warm and conversational.",
    guidance:
      "Warm and conversational, like a helpful colleague. Contractions are fine; at most one exclamation mark. 80–150 words.",
  },
  concise: {
    label: "Concise",
    description: "Short and to the point.",
    guidance: "Short and direct: three to five sentences, 40–90 words. No filler or pleasantries.",
  },
  consultative: {
    label: "Consultative",
    description: "Asks about their situation first.",
    guidance:
      "Advisor-like: reflect their stated problem back, ask one thoughtful question about their current process, then propose a next step. 100–180 words.",
  },
};
