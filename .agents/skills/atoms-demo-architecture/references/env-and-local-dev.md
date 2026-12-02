# Environment, Toolchain & Local Development

## Host Toolchain (macOS arm64)

- Portable **Node.js v22.14.0** (`npm 10.9.2`) and **Vercel CLI `68.0.0`** live at `/Users/makise/.local/node/bin` (not in default system PATH).
- Always run CLI commands with:
  ```bash
  export PATH="/Users/makise/.local/node/bin:$PATH"
  ```
- Vercel project link metadata is stored in `.vercel/project.json` (project name `atoms-demo`). Neon Postgres database is linked via Vercel Storage.

## NPM Scripts (`package.json`)

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `dev` | `next dev` | Start local Next.js 15 dev server (`localhost:3000`) |
| `build` | `next build` | Production build verification (App Router + Edge Middleware) |
| `start` | `next start` | Run production server locally |
| `typecheck` | `tsc --noEmit` | Strict TypeScript check (`sandbox-template/` excluded in `tsconfig.json`) |
| `test` | `vitest run` | Run unit tests in `tests/` |
| `db:push` | `drizzle-kit push` | Push `src/lib/db/schema.ts` to Neon Postgres (`drizzle.config.ts` loads `.env.local`) |
| `sandbox:snapshot` | `tsx scripts/create-base-snapshot.ts` | Build persistent Vercel Sandbox base snapshot (`node22` + preinstalled `node_modules`) |
| `smoke` | `tsx scripts/smoke-test.ts` | Live check of Neon DB, LLM tool call, and Vercel Sandbox `:5173` preview |

## Next.js Configuration (`next.config.ts`)

- `serverExternalPackages: ['ws', '@vercel/sandbox']` prevents Next.js 15 server bundling issues with WebSocket (`ws` for Neon `Pool`) and `@vercel/sandbox` tar/SDK internals.

## Environment Variable Contract (`src/lib/env.schema.ts` & `src/lib/env.server.ts`)

`src/lib/env.server.ts` enforces `import 'server-only'` and lazily caches Zod-validated env vars (`serverEnvSchema`, plus `partialEnvSchema` for partial script checks).

| Variable | Type / Rules | Purpose |
| :--- | :--- | :--- |
| `DATABASE_URL` | Required string | Neon Postgres connection string |
| `LLM_PROVIDER` | `'openai-compatible'` (default) or `'anthropic'` | Empty string normalized to undefined via `emptyToUndefined` |
| `LLM_API_KEY` | Required string | Model provider API key |
| `LLM_BASE_URL` | Required URL | Provider base endpoint (e.g., `/v1` OpenAI-compatible) |
| `LLM_MODEL` | Required string | Model ID (currently tested with DeepSeek) |
| `LLM_MAX_TOKENS` | Coerced int `2048..65536`, default `8192` | Optional per-step output token cap for Engineer turns (keeps 8K models safe by default; raise for higher-ceiling thinking models) |
| `VERCEL_OIDC_TOKEN` | Optional string | Auto-injected on Vercel prod; local dev pulls via `vercel env pull .env.local` (~12h TTL) |
| `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, `VERCEL_PROJECT_ID` | Optional strings | Explicit Sandbox auth fallback when all 3 are set |
| `VERCEL_SANDBOX_SNAPSHOT_ID` | Optional string | Cached base snapshot ID from `npm run sandbox:snapshot` |
| `VERCEL_SANDBOX_TIMEOUT_MS` | Coerced int `30000..2700000`, default `900000` (15m) | Empty string normalized to `900000` via `emptyToUndefined` |
| `APP_TOKEN_SECRET` | Required min 16 chars | HMAC-SHA256 secret for per-project `X-Atoms-App-Token` |
| `CLIENT_COOKIE_SECRET` | Required min 16 chars | HMAC-SHA256 secret for HttpOnly `atoms_client_id` cookie |
| `BLOB_READ_WRITE_TOKEN` | Optional string (required for Option B Publish) | Vercel Blob token (`@vercel/blob`) for Option B static hosting (`/api/projects/[id]/publish` returns `503` if unset) |

## Security Redlines

- Never expose secrets with `NEXT_PUBLIC_`.
- Never log or paste values from `.env.local`.
- Never inject platform secrets (`DATABASE_URL`, `LLM_API_KEY`, `VERCEL_TOKEN`, `BLOB_READ_WRITE_TOKEN`, signing secrets) into sandboxes or snapshots.
