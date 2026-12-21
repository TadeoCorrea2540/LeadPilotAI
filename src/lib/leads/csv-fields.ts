/** CSV import limits and labels. No Zod here: the import page needs these in the browser. */

export const CSV_MAX_BYTES = 512 * 1024;
export const CSV_MAX_ROWS = 500;

export type LeadField =
  | "fullName"
  | "firstName"
  | "lastName"
  | "email"
  | "companyName"
  | "website"
  | "jobTitle"
  | "phone"
  | "message"
  | "budget"
  | "urgency";

export const FIELD_LABELS: Record<LeadField, string> = {
  fullName: "Name",
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  companyName: "Company",
  website: "Website",
  jobTitle: "Job title",
  phone: "Phone",
  message: "Message",
  budget: "Budget",
  urgency: "Urgency",
};
