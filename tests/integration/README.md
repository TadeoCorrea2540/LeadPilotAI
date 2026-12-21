Integration tests run against the local Supabase stack (Docker): `npm run db:start && npm run db:env`,
then `npm run test:integration`. They refuse any non-local URL, create their own users and
workspaces, and delete them afterwards. What each file covers: [docs/testing.md](../../docs/testing.md).
