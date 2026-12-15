import { formatEnvError, publicEnvSchema, type PublicEnv } from "./schema";

/**
 * NEXT_PUBLIC_* variables are inlined at build time only when referenced literally,
 * so each one is listed explicitly here instead of passing `process.env`.
 */
const parsed = publicEnvSchema.safeParse({
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});

if (!parsed.success) {
  throw new Error(`Invalid public environment:\n${formatEnvError(parsed.error)}`);
}

export const publicEnv: PublicEnv = parsed.data;
