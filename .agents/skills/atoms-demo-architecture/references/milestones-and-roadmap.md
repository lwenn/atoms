# Milestones and Roadmap (`M0` – `M3`)

> Canonical source docs: [requirements.md](../../../../docs/requirements.md) · [design.md](../../../../docs/design.md) · [implementation-plan.md](../../../../docs/implementation-plan.md) · [project-summary.md](../../../../docs/project-summary.md)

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

## M2: Full P0 + Option B Static Publish — **Done**

1. **Multi-Agent 4-Role SOP, LLM Intent Router & Unified Docs**:
   - Implemented `src/lib/agents/mentions.ts` (`parseMentionTarget` anywhere in prompt, `hasRunnableAppFiles`, `sanitizeDocPath`, `parseRouterDecision`, `parsePlanPayloadFromText`), `src/lib/agents/router.ts` (`classifyUserIntent` -> `'chat' | 'doc' | 'plan' | 'code'`), and `src/lib/agents/roles.ts` (`runMikePlanTurn`, `runRoleStreamTurn`, `runRoleDocumentTurn` writing `docs/*.md`), enhanced `engineer.ts` (`maxSteps: 12`, `architectContext`, `selectedElement`, `errorContext`, `atomsDB` & hash/state routing rules), and upgraded `/api/chat` (intent routing, `docs/*.md` persistence inside `snapshots.files`, server-driven `sandbox-waking`, `plan_approve`/`plan_revise`, `Team` 4-role SOP with `docs/*.md` auto-injection, `resolve_error`).
2. **Cloud BaaS (`atomsDB`) & Multi-Layer Isolation**:
   - Implemented `src/lib/security/rate-limit.ts`, `src/lib/security/baas-auth.ts`, `/api/baas/[projectId]/[collection]` (`OPTIONS`, `GET`, `POST`), `/api/baas/[projectId]/[collection]/[recordId]` (`OPTIONS`, `PATCH`, `DELETE`), and `/api/projects/[id]/records` (`GET`, `POST`, `PATCH`, `DELETE`).
   - Updated `SandboxManager.injectSandboxEnv` to write project-scoped `VITE_ATOMS_PROJECT_ID`, `VITE_ATOMS_BAAS_URL`, and `VITE_ATOMS_PROJECT_TOKEN` into sandbox `.env.local`.
   - Updated `atomsDB.ts` (+ `template-files.ts` mirror) to namespace offline `localStorage` keys by `projectId`, and hardened workspace + `/p/[id]` `<iframe>`s with `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"`.
3. **Whitebox Panels & Self-Healing UI**:
   - Implemented `CodePanel.tsx` (Monaco `vs-dark` + `PUT /api/projects/[id]/files`), `DatabasePanel.tsx`, `TerminalPanel.tsx` (`GET /api/projects/[id]/sandbox/logs`), `ConsoleDrawer.tsx`, `PlanCard.tsx`, `AgentBadge.tsx`, `IssueReportBar.tsx`, `STARTER_TEMPLATES`, and upgraded `HomeClient.tsx` & `WorkspaceClient.tsx` (Desktop/Tablet/Mobile viewport, synced route bar, `postMessage` bridge).
4. **Export & Option B Static Hosting Publish**:
   - Installed `@vercel/blob` and `@monaco-editor/react`; added `publishedUrl`, `publishedVersion`, `publishedAt` to `projects` (`drizzle-kit@latest` + `schemaFilter: ['public']`).
   - Implemented `src/lib/publish/blob-helpers.ts`, `src/lib/publish/blob-publisher.ts` (`publishProjectToBlob`, `deletePublishedBlobsBestEffort`), `POST / DELETE /api/projects/[id]/publish`, `PublishModal.tsx`, `src/app/p/[id]/page.tsx`, and client-side `Export ZIP` (`jszip`).
   - *Verified*: `npm test` (9 files / 20 tests), `npm run typecheck`, `npm run build`, live `/api/baas/*` + `/api/projects/[id]/records` + `/api/projects/[id]/files` checks, and live Option B `POST /api/projects/[id]/publish` -> Vercel Blob CDN HTTP `200` (dev inspector stripped) -> `/p/[id]` sandboxed iframe HTTP `200` -> `DELETE publish` & project cleanup passed.

## M3: P1 Derivative Features & Production Deployment — **Planned**

1. **Design Tab**: Visual Select-to-Edit (`ATOMS_SET_INSPECT_MODE` / `ATOMS_ELEMENT_SELECTED` React Fiber `sourceFile:sourceLine`) + Semantic Theme & Radius Switcher (`ATOMS_PREVIEW_THEME` + persist to `src/index.css` & `projects.theme_config`).
2. **Versions & Remix**: `Versions` drawer (`GET /api/projects/[id]/versions`, `GET/POST /api/projects/[id]/versions/[v]` read-only preview vs `Restore`/`Revert`) and `/discover` gallery (`GET /api/projects/discover`, `POST /api/projects/[id]/remix`).
3. **Vercel Production Deploy** — **Done** (`https://atoms-demo-five.vercel.app`, 6 app secrets synced to Production/Preview, live `GET/POST/DELETE /api/projects` & `/icon.svg` verified; optional `VERCEL_SANDBOX_SNAPSHOT_ID` still pending for faster cold boots).
