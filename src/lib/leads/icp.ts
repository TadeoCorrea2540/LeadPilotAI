/**
 * Ideal customer profile (Settings → Ideal customer), stored in
 * workspace_settings.icp. Qualification compares each company with it.
 * No Zod here: the settings form imports these on the client.
 */

/** Employee bands, as companies.size_band stores them. */
export const COMPANY_SIZE_BANDS = [
  "1-10",
  "11-50",
  "51-200",
  "201-500",
  "501-1000",
  "1001-5000",
  "5000+",
] as const;
export type CompanySizeBand = (typeof COMPANY_SIZE_BANDS)[number];

export const ICP_LIMITS = { items: 20, itemLength: 60, notes: 1000 } as const;

export type IdealCustomer = {
  industries: string[];
  companySizes: CompanySizeBand[];
  regions: string[];
  notes: string;
};
