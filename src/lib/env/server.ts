import "server-only";
import { formatEnvError, serverEnvSchema, type ServerEnv } from "./schema";

let cached: ServerEnv | undefined;

/**
 * Validated server environment. Parsed once per process; throws with a readable
 * list of problems (names only — never values) when a variable is malformed.
 */
export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid server environment:\n${formatEnvError(parsed.error)}`);
  }
  cached = parsed.data;
  return cached;
}

/** Throws a descriptive error if a feature is used without its required variables. */
export function requireServerEnv<K extends keyof ServerEnv>(
  ...keys: K[]
): { [P in K]: NonNullable<ServerEnv[P]> } {
  const env = serverEnv();
  const missing = keys.filter((k) => env[k] === undefined || env[k] === "");
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
  return Object.fromEntries(keys.map((k) => [k, env[k]])) as {
    [P in K]: NonNullable<ServerEnv[P]>;
  };
}
