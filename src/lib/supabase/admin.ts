import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { requireServerEnv } from "@/lib/env/server";
import { requireSupabaseConfig } from "./config";

/**
 * Service-role client: BYPASSES ROW LEVEL SECURITY.
 * Only for app/api/internal, app/api/webhooks, cron and demo provisioning
 * (enforced by ESLint). Never pass user-supplied workspace ids to it unchecked.
 */
export function createSupabaseAdminClient() {
  const { url } = requireSupabaseConfig();
  const { SUPABASE_SECRET_KEY } = requireServerEnv("SUPABASE_SECRET_KEY");
  return createClient<Database>(url, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
