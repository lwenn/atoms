# Database Schema & Security Isolation

## Drizzle + Neon WebSocket Pool (`src/lib/db/index.ts`)

- Uses `@neondatabase/serverless` `Pool` (`neonConfig.webSocketConstructor = ws`) with `drizzle-orm/neon-serverless` instead of `neon-http` because `/api/chat` and `Remix`/`Restore` require interactive ACID transactions (`db.transaction()`).
- Exports `getPool()`, `getDb()`, and `schema`. Protected by `import 'server-only'`.
- **PostgreSQL 18 + Neon Auth note**: Neon runs PostgreSQL 18.7 (where `NOT NULL` constraints appear in `pg_constraint` and `neon_auth` schema coexists in the DB). `drizzle.config.ts` sets `schemaFilter: ['public']` and `package.json` uses `drizzle-kit@latest` (`^0.31+`) so `npm run db:push` only manages `public.*` without hitting `drizzle-kit@0.30.6` `column "id" is in a primary key` errors.

## Schema Tables (`src/lib/db/schema.ts`)

1. **`projects`** (index: `projects_client_id_idx` on `client_id`):
   - Identity & settings: `id` (uuid PK), `clientId`, `title`, `description`, `workflowMode` (`build | plan`), `agentMode` (`team | engineer`), `themeConfig` (`{ palette, radius }`).
   - Sandbox runtime state: `activeSandboxId`, `previewUrl`, `sandboxStatus` (`idle | waking | ready`), `generationStatus` (`idle | running`), `sandboxUpdatedAt`.
   - Versioning & sharing: `currentVersion` (int default `0`), `isPublished` (bool default `false`), `publishedUrl` (text nullable), `publishedVersion` (int nullable), `publishedAt` (timestamptz nullable), `remixedFromId` (self-FK `ON DELETE SET NULL`).
2. **`messages`** (index: `messages_project_created_idx` on `(project_id, created_at)`):
   - `id`, `projectId` (`ON DELETE CASCADE`), `role` (`user | assistant | system`), `agentName` (`mike | emma | bob | alex | null`), `content`, `planPayload` (jsonb), `toolSteps` (jsonb), `relatedVersion` (int), `createdAt`.
3. **`snapshots`** (`UNIQUE(project_id, version_number)`):
   - `id`, `projectId` (`ON DELETE CASCADE`), `versionNumber`, `summary`, `changedFiles` (`ChangedFile[]`), `files` (`Record<string, string>`), `createdAt`.
4. **`appRecords`** (index: `app_records_project_collection_created_idx` on `(project_id, collection, created_at)`):
   - `id`, `projectId` (`ON DELETE CASCADE`), `collection` (`varchar(64)`), `data` (`Record<string, unknown>`), `createdAt`, `updatedAt`.

## Anonymous Session & Multi-User Isolation

- **`src/middleware.ts`** (matcher: `/((?!_next/static|_next/image|favicon.ico).*)`):
  - Reads cookie `atoms_client_id` (`CLIENT_COOKIE_NAME`) and verifies it using Web Crypto HMAC-SHA256 (`verifyClientCookieEdge`) against `CLIENT_COOKIE_SECRET`.
  - If missing/invalid, generates `crypto.randomUUID()`, signs `${clientId}.${hmac}` (`signClientIdEdge`), sets HttpOnly `SameSite=Lax` cookie (`maxAge = 1 year`, `secure` in production), and injects `x-atoms-client-id` (`CLIENT_HEADER_NAME`) onto forwarded request headers.
  - **Edge constraint**: `src/lib/security/client-cookie.ts` MUST remain pure Web Crypto (zero `node:crypto` or `server-only` imports).
- **`src/lib/security/session.ts`**:
  - `getRequestClientId(req?)` reads `x-atoms-client-id` header or falls back to verifying `atoms_client_id` from `cookies()`; throws `UnauthorizedError` (401) if absent/invalid.
  - Note: Future real auth can swap `getRequestClientId()` to return authenticated `userId` without changing downstream SQL isolation filters.

## Project BaaS Token Security & Rate Limiting (`tokens.ts`, `rate-limit.ts`, `baas-auth.ts`)

- `signProjectToken(projectId, APP_TOKEN_SECRET)` -> `HMAC-SHA256("project:" + projectId)`.
- `verifyProjectToken(projectId, token, secret)` compares hex digests with `crypto.timingSafeEqual`.
- `src/lib/security/baas-auth.ts` validates UUID `projectId`, collection name (`/^[a-zA-Z0-9_-]{1,64}$/`), `X-Atoms-App-Token` header, and project existence; `enforceBaasWriteGuards` enforces IP sliding-window writes (`<= 30/min` via `src/lib/security/rate-limit.ts`), `64 KB` payload cap, `20` collections/project, and `1,000` records/project.
