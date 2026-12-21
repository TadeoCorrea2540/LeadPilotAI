/**
 * What a form's server action returns. Kept apart from the Zod schemas so that
 * client forms don't download Zod just to know their initial state.
 */
export type FormState = {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Partial<Record<string, string[]>>;
  values?: Record<string, string>;
};

export const initialFormState: FormState = { status: "idle" };
