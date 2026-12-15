import "server-only";
import { cookies } from "next/headers";
import { io } from "next/cache";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";
import { requireSupabaseConfig } from "./config";

export type DbClient = SupabaseClient<Database>;

/**
 * Per-request client acting as the signed-in user (RLS applies). Create a new
 * one for every request; never share it across requests.
 */
export async function createSupabaseServerClient(): Promise<DbClient> {
  // Read request data first: during prerendering this suspends, so nothing
  // below (config checks, token expiry checks against the clock) runs at build time.
  const cookieStore = await cookies();
  await io();
  const { url, key } = requireSupabaseConfig();
  return createServerClient<Database>(url, key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies; src/proxy.ts refreshes the
          // session on every navigation, so this write is not needed there.
        }
      },
    },
  });
}
