import { z } from "zod";
import { COMPANY_SIZE_BANDS, ICP_LIMITS } from "@/lib/leads/icp";

/** "Logistics, Dental clinics" or one per line → trimmed, without repeats (any case). */
const list = (label: string) =>
  z
    .string()
    .max(ICP_LIMITS.items * (ICP_LIMITS.itemLength + 2), `List fewer ${label}.`)
    .transform((text) => {
      const seen = new Set<string>();
      return text
        .split(/[,\n]/)
        .map((item) => item.trim().replace(/\s+/g, " "))
        .filter((item) => {
          const key = item.toLowerCase();
          if (!item || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
    })
    .pipe(
      z
        .array(
          z
            .string()
            .max(ICP_LIMITS.itemLength, `Keep each one under ${ICP_LIMITS.itemLength} characters.`),
        )
        .max(ICP_LIMITS.items, `List at most ${ICP_LIMITS.items} ${label}.`),
    );

export const idealCustomerSchema = z.object({
  industries: list("industries"),
  companySizes: z
    .array(z.enum(COMPANY_SIZE_BANDS, "Unknown company size."))
    .transform((sizes) => COMPANY_SIZE_BANDS.filter((s) => sizes.includes(s))),
  regions: list("regions"),
  notes: z.string().trim().max(ICP_LIMITS.notes, `Use at most ${ICP_LIMITS.notes} characters.`),
});

export function idealCustomerInput(formData: FormData) {
  return {
    industries: String(formData.get("industries") ?? ""),
    companySizes: formData.getAll("companySizes").map(String),
    regions: String(formData.get("regions") ?? ""),
    notes: String(formData.get("notes") ?? ""),
  };
}
