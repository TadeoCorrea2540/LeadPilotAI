import { z } from "zod";
import { LEAD_FORM_FIELDS, LEAD_FORM_LIMITS, LEAD_FORM_THEMES } from "@/lib/lead-forms/fields";

const text = (max: number, empty?: string) => {
  const base = z.string().trim().max(max, `Use at most ${max} characters.`);
  return empty ? base.min(1, empty) : base;
};

/** Settings → Website form. Field order follows LEAD_FORM_FIELDS, whatever the request sent. */
export const leadFormSettingsSchema = z.object({
  enabled: z.boolean(),
  title: text(LEAD_FORM_LIMITS.title, "Enter a title."),
  intro: text(LEAD_FORM_LIMITS.intro),
  buttonLabel: text(LEAD_FORM_LIMITS.buttonLabel, "Enter the button text."),
  successMessage: text(
    LEAD_FORM_LIMITS.successMessage,
    "Enter the message people see after sending.",
  ),
  fields: z
    .array(z.enum(LEAD_FORM_FIELDS, "Unknown field."))
    .transform((list) => LEAD_FORM_FIELDS.filter((f) => list.includes(f))),
  theme: z.enum(LEAD_FORM_THEMES, "Choose a theme."),
});

export type LeadFormSettings = z.output<typeof leadFormSettingsSchema>;

/** The settings form's FormData, in the shape the schema reads. */
export function leadFormSettingsInput(formData: FormData) {
  return {
    enabled: formData.get("enabled") === "on",
    title: String(formData.get("title") ?? ""),
    intro: String(formData.get("intro") ?? ""),
    buttonLabel: String(formData.get("buttonLabel") ?? ""),
    successMessage: String(formData.get("successMessage") ?? ""),
    fields: formData.getAll("fields").map(String),
    theme: String(formData.get("theme") ?? ""),
  };
}
