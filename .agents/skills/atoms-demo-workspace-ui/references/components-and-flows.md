# Pages, Components & UI State Flows

## Implemented M1 Pages & Components

- **Home (`src/app/page.tsx` -> `src/components/home/HomeClient.tsx`)**:
  - Renders `Sidebar` + centered Composer (`Enter` submits, `Shift+Enter` newlines) + starter prompt chips (`STARTER_CHIPS`).
  - Submits `POST /api/projects` (currently `{ title, workflowMode: 'build', agentMode: 'engineer' }`), stores `finalPrompt` in `sessionStorage` (`atoms_pending_prompt_${projectId}`), and navigates to `/project/${projectId}`.
- **Sidebar (`src/components/sidebar/Sidebar.tsx`)**:
  - Fetches `/api/projects` (`cache: 'no-store'`), reloads on `refreshTrigger` or `pathname` changes.
  - Displays relative timestamp, `v{currentVersion}` badge, and 2-click inline delete confirmation (`DELETE /api/projects/${id}`).
- **Project Workspace (`src/app/project/[id]/page.tsx` -> `src/components/workspace/WorkspaceClient.tsx`)**:
  - **Initial Load (`useEffect`)**: Fetches `/api/projects/${projectId}`. If `sessionStorage` holds `atoms_pending_prompt_${projectId}`, clears it and immediately invokes `sendPrompt(pendingPrompt)`; otherwise if `currentVersion > 0` or `messages.length > 0`, calls `wakeSandbox()` (`POST /api/projects/${projectId}/sandbox/wake`).
  - **SSE Stream Consumption**: Parses `data: ...` lines into `agent-start`, `text-delta`, `tool-step`, `sandbox-ready`, `version-created`, `stopped`, `error`; updates `StepAccordion` (`Processed N steps`) live; increments `iframeKey` on `version-created` to reload preview; handles `AbortController` via `Stop` button (`handleStop`) and syncs partial saved versions via `/api/projects/${projectId}`.
  - **Right Preview Pane**: Toolbar with sidebar collapse toggle, `desktop` / `mobile` (`390px × 844px`) viewport toggle, iframe refresh (`iframeKey++`), external open link, and live sandbox URL `<iframe>`.

## Planned M2 / M3 UI Additions (Not Yet Implemented)

- **Composer Controls**: `Build / Plan` toggle (`PlanCard` with Revise & Approve buttons), `Team / Engineer` toggle, `@role` quick-mention, `Stop` / `Revert`.
- **Right Pane Tabs**: `Preview` (add Tablet `768px` viewport, synced route bar, `Console` drawer), `Code` (`react-resizable-panels` + Monaco editor), `Database` viewer, `Terminal` logs drawer, `Design` (Visual Select-to-Edit + Semantic Theme Switcher in M3), `Versions` timeline drawer (M3).
- **Top Actions & Standalone Pages**: `Export ZIP`, `Publish` modal + Option B `/p/[id]` viewer (`sandboxed <iframe>` loading Vercel Blob CDN `publishedUrl`), `Issue Report -> Resolve` toast bar, and `/discover` gallery with `Remix`.
