import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

/**
 * Architectural import boundaries (see ARCHITECTURE.md §4).
 * components → features → actions/route handlers → services → repositories | lib/*
 */
const restrict = (patterns) => ({
  "no-restricted-imports": ["error", { patterns }],
});

const ADMIN_CLIENT = {
  group: ["@/lib/supabase/admin", "@/lib/supabase/admin/*"],
  message:
    "The service-role client is only allowed in app/api/internal, app/api/webhooks, cron and demo provisioning.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  {
    files: ["src/components/**", "src/features/**"],
    rules: restrict([
      {
        group: ["@/repositories/*", "@/services/*"],
        message:
          "UI code must go through server actions or route handlers, not services/repositories.",
      },
      {
        group: ["@/lib/integrations/*", "@/lib/ai/*", "@/lib/supabase/server*"],
        message: "Provider adapters and server clients are server-only; call them from services.",
      },
      ADMIN_CLIENT,
    ]),
  },
  {
    files: ["src/services/**"],
    rules: restrict([
      {
        group: ["@/components/*", "@/features/*", "@/app/*"],
        message: "Services must not depend on UI or routes.",
      },
      ADMIN_CLIENT,
    ]),
  },
  {
    // Demo provisioning (anonymous user cleanup), the job worker (runs jobs
    // on behalf of their creator, pinned to the job's workspace) and its
    // dispatcher (reads a queued job to hand it to n8n or the worker) may use
    // the service-role client.
    files: ["src/services/demo/**", "src/services/jobs/worker.ts", "src/services/jobs/dispatch.ts"],
    rules: restrict([
      {
        group: ["@/components/*", "@/features/*", "@/app/*"],
        message: "Services must not depend on UI or routes.",
      },
    ]),
  },
  {
    files: ["src/repositories/**"],
    rules: restrict([
      {
        group: [
          "@/components/*",
          "@/features/*",
          "@/app/*",
          "@/services/*",
          "@/lib/integrations/*",
          "@/lib/ai/*",
        ],
        message: "Repositories only talk to the database.",
      },
    ]),
  },
  {
    files: ["src/lib/**"],
    ignores: ["src/lib/supabase/**"],
    rules: restrict([
      {
        group: ["@/components/*", "@/features/*", "@/app/*", "@/services/*", "@/repositories/*"],
        message: "lib/* is the bottom layer and must not import higher layers.",
      },
    ]),
  },
  {
    files: ["scripts/**"],
    rules: { "no-console": "off" },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
    "src/types/database.types.ts",
  ]),
]);

export default eslintConfig;
