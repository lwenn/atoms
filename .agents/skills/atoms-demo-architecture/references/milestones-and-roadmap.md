# Milestones and Roadmap (`M0` – `M3`)

> Canonical source docs: [requirements.md](../../../../docs/requirements.md) · [design.md](../../../../docs/design.md) · [implementation-plan.md](../../../../docs/implementation-plan.md)

## M0: Infrastructure & Smoke Verification — **Done**

- Next.js 15 + TypeScript + Tailwind CSS v3.4 + Vitest + Drizzle Kit setup.
- Core env validation (`src/lib/env.schema.ts`, `src/lib/env.server.ts`).
- Drizzle schema (`projects`, `messages`, `snapshots`, `app_records`) pushed to Neon Postgres (`npm run db:push`).
- Base template assets created in `sandbox-template/template-files/` and mirrored to `src/lib/sandbox/template-files.ts`.
- Live smoke test (`scripts/smoke-test.ts`, `npm run smoke`) verified DB connectivity, LLM tool call, and Vercel Sandbox `:5173` HTTP `200` preview.
- Note: `scripts/create-base-snapshot.ts` (`npm run sandbox:snapshot`) is implemented; `VERCEL_SANDBOX_SNAPSHOT_ID` can optionally be generated and cached in `.env.local` for fast boots.

## M1: Walking Skeleton (Single-Agent E2E) — **Done**

- **Session Isolation**: Edge `src/middleware.ts` + Web Crypto `src/lib/security/client-cookie.ts` + `src/lib/security/session.ts` auto-issue signed HttpOnly `atoms_client_id`.
- **Sandbox Manager**: `src/lib/sandbox/manager.ts` (`ensureProjectSandbox` with Postgres atomic `waking` lock, `hydrateSandboxFiles`, `ensureViteRunning`, single `node -e` RPC `collectProjectFiles`, `computeChangedFiles`, `stopSandboxBestEffort`), backed by `write-guard.ts` and `file-filter.ts`.
- **Single-Agent Coding Loop**: `src/lib/agents/model.ts` + `src/lib/agents/engineer.ts` (`Alex` via `streamText`, `maxSteps: 10`, tools `writeFiles`, `readFile`, `deleteFile`, `runCommand`, `verifyBuild`).
- **API Routes**:
  - `GET / POST /api/projects`
  - `GET / PATCH / DELETE /api/projects/[id]`
  - `POST /api/projects/[id]/sandbox/wake`
  - `POST /api/chat` (SSE stream: `<200ms` `agent-start`, `15s` heartbeat, `generation_status = 'running'` lock, `AbortSignal.any([req.signal, AbortSignal.timeout(260_000)])`, transactional snapshot + message save).
- **UI**: `src/app/page.tsx` (`HomeClient`), `src/components/sidebar/Sidebar.tsx`, `src/app/project/[id]/page.tsx` (`WorkspaceClient` with collapsible `Processed N steps`, `Version N` cards, `Stop`, viewport toggle, refresh/open).
- **Verified**: `npm test` (6 files / 13 tests), `npm run typecheck`, `npm run build`, and live DeepSeek E2E (`POST /api/chat` -> tool calls -> `version-created` -> live `sb-*.vercel.run` HTTP `200`). Pending optional manual test: `/api/projects/[id]/sandbox/wake` and browser UI walkthrough.

## M2: Full P0 + Option B Static Publish — **Planned**

1. **Multi-Agent 4-Role SOP & Plan Mode**:
   - Upgrade `src/lib/agents/` with `Mike (Team Leader)`, `Emma (PM)`, `Bob (Architect)`, and `Alex (Engineer)`, incremental per-role message persistence, `Build / Plan` mode (`plan_create`, `plan_revise`, `plan_approve`), `Team / Engineer` toggle, and `@role` targeted routing.
2. **Cloud BaaS (`atomsDB`) & Isolation Hardening**:
   - Implement `/api/baas/[projectId]/[collection]` (`GET`, `POST`, `OPTIONS`) and `[recordId]` (`PATCH`, `DELETE`, `OPTIONS`) using per-project HMAC `X-Atoms-App-Token` (`tokens.ts`), CORS preflight, IP rate limit (`<= 30 writes/min`), and per-project limits (20 collections, 1,000 records, 64KB max).
   - Inject project-scoped `VITE_ATOMS_BAAS_URL` and `VITE_ATOMS_PROJECT_TOKEN` into sandbox `.env.local` on hydration.
   - Update `atomsDB.ts` local storage keys to isolate by `projectId` and add explicit `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"` to preview & publish `<iframe>`s.
   - Add right-pane `Database` tab (`/api/projects/[id]/records`).
3. **Whitebox Panels & Self-Healing**:
   - `Code` tab (file tree + diff markers + Monaco editor + `PUT /api/projects/[id]/files`).
   - `Terminal` tab (`GET /api/projects/[id]/sandbox/logs`) + `Console` drawer + synchronized route bar (`postMessage` via `atoms-inspector.js`).
   - `Issue Report -> Resolve` bar catching Vite overlay & runtime errors and dispatching `resolve_error` to `Alex`.
4. **Export & Option B Static Hosting Publish**:
   - Install `@vercel/blob` (`BLOB_READ_WRITE_TOKEN`) and extend `projects` schema with `published_url`, `published_version`, `published_at`.
   - Implement `POST /api/projects/[id]/publish` (`maxDuration = 180`): temporary `.env.production`, `npx vite build --base=./`, strip dev `/atoms-inspector.js`, upload `dist/**` to Vercel Blob (`published/${projectId}/v${version}/...`), remove `.env.production` & `dist/`, persist publish metadata.
   - Implement `DELETE /api/projects/[id]/publish` and clean Blob assets on project deletion.
   - Build `/p/[id]` public page rendering `published_url` inside a sandboxed `<iframe>` (zero Sandbox wake/CPU usage) + `Export ZIP` (`jszip`) + starter templates.

## M3: P1 Derivative Features & Production Deployment — **Planned**

1. **Design Tab**: Visual Select-to-Edit (`ATOMS_SET_INSPECT_MODE` / `ATOMS_ELEMENT_SELECTED` React Fiber `sourceFile:sourceLine`) + Semantic Theme & Radius Switcher (`ATOMS_PREVIEW_THEME` + persist to `src/index.css` & `projects.theme_config`).
2. **Versions & Remix**: `Versions` drawer (`GET /api/projects/[id]/versions`, `GET/POST /api/projects/[id]/versions/[v]` read-only preview vs `Restore`/`Revert`) and `/discover` gallery (`GET /api/projects/discover`, `POST /api/projects/[id]/remix`).
3. **Vercel Production Deploy**: Sync encrypted env vars (`DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `VERCEL_SANDBOX_SNAPSHOT_ID`, `LLM_*`, `APP_TOKEN_SECRET`, `CLIENT_COOKIE_SECRET`; OIDC auto-injected) and run full online acceptance checklist.
