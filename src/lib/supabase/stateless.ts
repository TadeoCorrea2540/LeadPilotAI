import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import type { DbClient } from "./server";
import { requireSupabaseConfig } from "./config";

/**
 * A client with no session of its own (publishable key, RLS applies). For checking a
 * password again without touching the visitor's cookies.
 */
export function createSupabaseStatelessClient(): DbClient {
  const { url, key } = requireSupabaseConfig();
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
