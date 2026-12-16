import { existsSync } from "node:fs";

// Next skips .env.local when NODE_ENV=test, so load it explicitly (written by
// `npm run db:env`) before any module reads process.env at import time.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
