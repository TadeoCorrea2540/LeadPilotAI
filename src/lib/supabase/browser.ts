import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database.types";
import { requireSupabaseConfig } from "./config";

let client: ReturnType<typeof createBrowserClient<Database>> | undefined;

/** Browser client (publishable key + the user's session cookie; RLS applies). */
export function getSupabaseBrowserClient() {
  if (!client) {
    const { url, key } = requireSupabaseConfig();
    client = createBrowserClient<Database>(url, key);
  }
  return client;
}
