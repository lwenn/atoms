# API Routes & SSE Stream Contracts

## Implemented Routes (M1 + M2)

| Route | Methods | Auth / Guards | Key Behavior |
| :--- | :--- | :--- | :--- |
| `/api/projects` | `GET`, `POST` | `getRequestClientId(req)` | `GET`: lists caller's projects ordered by `updatedAt` desc. `POST`: creates project (`title`, `description`, `workflowMode`, `agentMode`). |
| `/api/projects/[id]` | `GET`, `PATCH`, `DELETE` | Read: owner or `isPublished`; Write: owner only (`403`) | `GET`: returns `project`, ordered `messages`, `files` (`latestSnap?.files ?? {}`), `changedFiles`, and `latestSnapshot` metadata. `PATCH`: updates `title`/`description`. `DELETE`: deletes DB row, stops sandbox, and cleans Blob assets. |
| `/api/projects/[id]/files` | `PUT` | Owner only (`403`) | Applies `applyWriteGuard`, syncs to running sandbox (triggering HMR), and saves `Version N+1` snapshot + system message in DB transaction. |
| `/api/projects/[id]/records` | `GET`, `POST`, `PATCH`, `DELETE` | Owner only (`403`) | Powers right-pane `DatabasePanel` (list collections/records, insert, patch, delete single record or clear collection). |
| `/api/projects/[id]/publish` | `POST`, `DELETE` | `maxDuration = 180`, Owner only (`403`) | `POST`: rejects (`400`) if `!hasRunnableAppFiles`, otherwise runs Option B `vite build --base=./` + Vercel Blob upload (`503` if `BLOB_READ_WRITE_TOKEN` unset). `DELETE`: unpublishes and cleans Blobs. |
| `/api/published/[id]` | `GET` | Public when `isPublished = true` | Fetches Blob `publishedUrl` HTML, strips dev inspector, injects `<base href=".../vN/">` + opaque-origin `Storage` shim, and serves with `Content-Disposition: inline` & restrictive CSP. |
| `/api/projects/[id]/sandbox/wake` | `POST` | `maxDuration = 120`, Owner only (`403`) | Calls `ensureProjectSandbox(id, { appOrigin })` with Postgres atomic `waking` lock and injects BaaS `.env.local`. |
| `/api/projects/[id]/sandbox/logs` | `GET` | Owner only (`403`) | Reads `/tmp/atoms-terminal.log` incrementally from `?cursor=<byteOffset>`. |
| `/api/chat` | `POST` | `maxDuration = 300`, `runtime = 'nodejs'`, Owner only (`403`) | Launches detached state-machine generation in `run-registry.ts` (`after()`), streaming via `createRunSseResponse` so client disconnects do NOT abort the run. |
| `/api/chat/stream` | `GET` | `maxDuration = 300`, `runtime = 'nodejs'`, Owner only (`403`) | Re-attaches to an active run's buffered + live SSE stream (`200`), or returns `204` if no in-memory run is active. |
| `/api/chat/stop` | `POST` | `runtime = 'nodejs'`, Owner only (`403`) | Explicitly aborts an active background run via `abortActiveRun(projectId)` (or clears stale `generationStatus = 'idle'`). |
| `/api/baas/[projectId]/[collection]` | `OPTIONS`, `GET`, `POST` | `X-Atoms-App-Token` + CORS + IP rate-limit | Publicly reachable BaaS gateway with strict `projectId`-scoped HMAC auth and quotas. |
| `/api/baas/[projectId]/[collection]/[recordId]` | `OPTIONS`, `PATCH`, `DELETE` | `X-Atoms-App-Token` + CORS + IP rate-limit | Updates/deletes record scoped by `(id, projectId, collection)`. |

## `/api/chat` Execution & Concurrency Protocol (`src/app/api/chat/route.ts`)

1. **Atomic Generation Lock**: Sets `projects.generationStatus = 'running'` only if `!= 'running'` or `updatedAt < now - 300s`; returns `409` on duplicate concurrent requests.
2. **Immediate Persistence & Context**: Inserts `role: 'user'` message immediately; loads prior messages + latest `snapshots.files` paths (`hasRunnableAppFiles`, `docs/*.md`).
3. **Structured Triage, State Machine & SSE Stream**:
   - Runs `triageUserRequest()` via structured `routeTask` tool call (`entryAgent`, `mode: 'assist' | 'code' | 'plan'`, `reason`) and initializes `createInitialMachineState({ maxHops: 4 })`.
   - Emits `handoff` (and persists `role: 'system'` message) on mismatched `@mention` reassignment or downstream role transitions, `agent-start` per active role, `tool-step` for role tools (`writeDocument`, `handoffTo`, `startSandboxCoding`) & `Alex` coding tools, and `: heartbeat\n\n` every `15_000ms`.
   - **`plan` (`mike`)**: streams `runMikePlanTurn` (`proposePlan` tool), persists pending `PlanPayload`, emits `plan-card` (no sandbox).
   - **`assist` (`mike`/`emma`/`bob`/`alex`)**: runs `runAgentRoleTurn` with `writeDocument` (atomic `docs/*.md` snapshot + `doc-created`, synced to already-running sandboxes without waking stopped ones), `handoffTo` (transfers execution to downstream role with cycle/hop guards), and `startSandboxCoding` (`alex` escalation).
   - **`code` (`alex`)**: lazily calls `getOrStartSandbox()` (`sandbox-waking`), runs `runEngineerTurn`, preserves any `docsWrittenThisTurn` alongside sandbox files, commits snapshot + `version-created` (or `stopped` with `savedPartialVersion`).
   - Combines the run's internal `abortController.signal` (`POST /api/chat/stop`) with `AbortSignal.timeout(260_000)` (`40s` buffer before Vercel's `300s` limit); client HTTP `req.signal` disconnects only unsubscribe the SSE listener. `finally` resets `generationStatus = 'idle'` before `completeActiveRun(projectId)`.

## Shared Type Contracts (`src/types/chat.ts`)

- `ChatRequestPayload`: `{ projectId, prompt, workflowMode?, agentMode, action?: 'chat' | 'plan_approve' | 'plan_revise' | 'resolve_error', targetAgent?: 'mike' | 'emma' | 'bob' | 'alex', selectedElement?, errorContext? }`
- `ChatStreamEvent`: `agent-start`, `handoff`, `text-delta`, `plan-card`, `tool-step`, `terminal-chunk`, `sandbox-waking`, `sandbox-ready`, `doc-created`, `version-created`, `stopped`, `error`.

## Planned M3 Routes (Not Yet Implemented)

- `GET /api/projects/[id]/versions`, `GET / POST /api/projects/[id]/versions/[v]`
- `GET /api/projects/discover`, `POST /api/projects/[id]/remix`
