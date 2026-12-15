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
  const { url, key } = requireSupabaseConfig();
  const cookieStore = await cookies();
  // Session checks compare token expiry with the current time. Under Cache
  // Components that must happen at request time, not during (runtime) prerender.
  await io();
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
