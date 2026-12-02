# API Routes & SSE Stream Contracts

## Implemented Routes (M1 + M2)

| Route | Methods | Auth / Guards | Key Behavior |
| :--- | :--- | :--- | :--- |
| `/api/projects` | `GET`, `POST` | `getRequestClientId(req)` | `GET`: lists caller's projects ordered by `updatedAt` desc. `POST`: creates project (`title`, `description`, `workflowMode`, `agentMode`). |
| `/api/projects/[id]` | `GET`, `PATCH`, `DELETE` | Read: owner or `isPublished`; Write: owner only (`403`) | `GET`: returns `project`, ordered `messages`, `files`, `changedFiles`, and `latestSnapshot` metadata. `PATCH`: updates `title`/`description`. `DELETE`: deletes DB row, stops sandbox, and cleans Blob assets. |
| `/api/projects/[id]/files` | `PUT` | Owner only (`403`) | Applies `applyWriteGuard`, syncs to running sandbox (triggering HMR), and saves `Version N+1` snapshot + system message in DB transaction. |
| `/api/projects/[id]/records` | `GET`, `POST`, `PATCH`, `DELETE` | Owner only (`403`) | Powers right-pane `DatabasePanel` (list collections/records, insert, patch, delete single record or clear collection). |
| `/api/projects/[id]/publish` | `POST`, `DELETE` | `maxDuration = 180`, Owner only (`403`) | `POST`: runs Option B `vite build --base=./` + Vercel Blob upload (`503` if `BLOB_READ_WRITE_TOKEN` unset). `DELETE`: unpublishes and cleans Blobs. |
| `/api/published/[id]` | `GET` | Public when `isPublished = true` | Fetches Blob `publishedUrl` HTML, strips dev inspector, injects `<base href=".../vN/">` + opaque-origin `Storage` shim, and serves with `Content-Disposition: inline` & restrictive CSP. |
| `/api/projects/[id]/sandbox/wake` | `POST` | `maxDuration = 120`, Owner only (`403`) | Calls `ensureProjectSandbox(id, { appOrigin })` with Postgres atomic `waking` lock and injects BaaS `.env.local`. |
| `/api/projects/[id]/sandbox/logs` | `GET` | Owner only (`403`) | Reads `/tmp/atoms-terminal.log` incrementally from `?cursor=<byteOffset>`. |
| `/api/chat` | `POST` | `maxDuration = 300`, `runtime = 'nodejs'`, Owner only (`403`) | SSE multi-agent orchestration (Plan mode, Team 4-role SOP, `@role`, `resolve_error`). |
| `/api/baas/[projectId]/[collection]` | `OPTIONS`, `GET`, `POST` | `X-Atoms-App-Token` + CORS + IP rate-limit | Publicly reachable BaaS gateway with strict `projectId`-scoped HMAC auth and quotas. |
| `/api/baas/[projectId]/[collection]/[recordId]` | `OPTIONS`, `PATCH`, `DELETE` | `X-Atoms-App-Token` + CORS + IP rate-limit | Updates/deletes record scoped by `(id, projectId, collection)`. |

## `/api/chat` Execution & Concurrency Protocol (`src/app/api/chat/route.ts`)

1. **Atomic Generation Lock**: Sets `projects.generationStatus = 'running'` only if `!= 'running'` or `updatedAt < now - 300s`; returns `409` on duplicate concurrent requests.
2. **Immediate Persistence & Context**: Inserts `role: 'user'` message immediately; fetches up to 10 prior `user`/`assistant` messages + latest `snapshots.files` paths.
3. **SSE Stream & Cancellation**:
   - Emits `agent-start` within `<200ms` (`alex` in M1).
   - Emits `: heartbeat\n\n` every `15_000ms`.
   - Starts `ensureProjectSandbox(projectId)` in parallel with LLM first-token generation; emits `sandbox-ready` as soon as ready.
   - Combines `req.signal` (`Stop` button / disconnect) with `AbortSignal.timeout(260_000)` (`40s` buffer before Vercel's `300s` limit).
4. **Transactional Completion / Partial Stop**:
   - If `hasWrittenFiles` is true (even when aborted mid-turn), waits for sandbox, runs `collectProjectFiles(sandbox)` + `computeChangedFiles()`, and atomically inserts new `snapshots` (`versionNumber = currentVersion + 1`), updates `projects.currentVersion` (and auto-titles `Untitled Project`), and inserts assistant message (`toolSteps`, `relatedVersion`).
   - Emits `version-created` (on normal completion) or `stopped` (with `savedPartialVersion` if files were written).
   - `finally` always resets `generationStatus = 'idle'`.

## Shared Type Contracts (`src/types/chat.ts`)

- `ChatRequestPayload`: `{ projectId, prompt, workflowMode, agentMode, action?: 'chat' | 'plan_approve' | 'plan_revise' | 'resolve_error', targetAgent?: 'mike' | 'emma' | 'bob' | 'alex', selectedElement?, errorContext? }`
- `ChatStreamEvent`: `agent-start`, `text-delta`, `plan-card`, `tool-step`, `terminal-chunk`, `sandbox-ready`, `version-created`, `stopped`, `error`.

## Planned M3 Routes (Not Yet Implemented)

- `GET /api/projects/[id]/versions`, `GET / POST /api/projects/[id]/versions/[v]`
- `GET /api/projects/discover`, `POST /api/projects/[id]/remix`
