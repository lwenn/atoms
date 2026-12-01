# API Routes & SSE Stream Contracts

## Implemented M1 Routes

| Route | Methods | Auth / Guards | Key Behavior |
| :--- | :--- | :--- | :--- |
| `/api/projects` | `GET`, `POST` | `getRequestClientId(req)` | `GET`: lists caller's projects ordered by `updatedAt` desc. `POST`: creates project (`title`, `description`, `workflowMode`, `agentMode`). |
| `/api/projects/[id]` | `GET`, `PATCH`, `DELETE` | Read: owner or `isPublished`; Write: owner only (`403` otherwise) | `GET`: returns `project`, ordered `messages`, and `latestSnapshot` metadata (`fileCount`, excluding full `files` map). `PATCH`: updates `title`/`description`. `DELETE`: deletes DB row (cascades) and calls `stopSandboxBestEffort`. |
| `/api/projects/[id]/sandbox/wake` | `POST` | `maxDuration = 120`; currently allows owner or `isPublished` *(planned M2: owner-only once `/p/[id]` uses Blob CDN)* | Calls `ensureProjectSandbox(id)` with Postgres atomic `waking` lock and returns `{ sandboxId, previewUrl, status: 'ready' }`. |
| `/api/chat` | `POST` | `maxDuration = 300`, `runtime = 'nodejs'`, owner only (`403`) | SSE streaming orchestration (see protocol below). |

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

## Planned M2 / M3 Routes (Not Yet Implemented)

- **M2 BaaS & Publish**:
  - `POST / DELETE /api/projects/[id]/publish` (`maxDuration = 180`, Option B `vite build` + Vercel Blob upload/cleanup)
  - `GET / POST / PATCH / DELETE /api/projects/[id]/records` (`Database` tab)
  - `GET / POST / OPTIONS /api/baas/[projectId]/[collection]` & `PATCH / DELETE / OPTIONS /api/baas/[projectId]/[collection]/[recordId]`
  - `PUT /api/projects/[id]/files` (`Code` manual save + HMR), `GET /api/projects/[id]/sandbox/logs` (`?cursor=`)
- **M3 Versions & Discover**:
  - `GET /api/projects/[id]/versions`, `GET / POST /api/projects/[id]/versions/[v]`
  - `GET /api/projects/discover`, `POST /api/projects/[id]/remix`
