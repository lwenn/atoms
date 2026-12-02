# Pages, Components & UI State Flows

## Implemented Pages & Components (M1 + M2)

- **Home (`src/app/page.tsx` -> `src/components/home/HomeClient.tsx`)**:
  - Renders `Sidebar` + centered Composer (`MentionTextarea` with `@` role autocomplete popover & `@角色` button, `Build/Plan` + `Team/Engineer` toggles, `Enter` submit, `Shift+Enter` newline) + 5 starter template cards (`STARTER_TEMPLATES` in `src/lib/templates/starter-templates.ts`).
  - Submits `POST /api/projects`, persists `{ prompt, workflowMode, agentMode }` JSON in `sessionStorage` (`atoms_pending_prompt_${projectId}`), and navigates to `/project/${projectId}`.
- **Sidebar (`src/components/sidebar/Sidebar.tsx`)**:
  - Fetches `/api/projects` (`cache: 'no-store'`), reloads on `refreshTrigger` or `pathname` changes, shows `v{currentVersion}`, relative time, and 2-click delete confirmation.
- **Public Published Viewer (`src/app/p/[id]/page.tsx`)**:
  - Server component checking `isPublished && publishedUrl` in Postgres and rendering `/api/published/${project.id}` (Blob CDN assets via `<base href>`) inside a full-screen opaque-origin sandboxed `<iframe>` (`allow-scripts allow-forms allow-popups allow-modals allow-downloads`) with `?bare=1` standalone support and zero Sandbox wake calls.
- **Project Workspace (`src/app/project/[id]/page.tsx` -> `src/components/workspace/WorkspaceClient.tsx`)**:
  - **Initial Load**: Fetches `/api/projects/${projectId}` (hydrating `project`, `messages`, `files`, `changedFiles`). Consumes `atoms_pending_prompt_${projectId}` JSON/string if present; otherwise wakes Sandbox if `currentVersion > 0` or messages exist.
  - **Chat & Multi-Agent Controls**: Renders `AgentBadge` (`mike`/`emma`/`bob`/`alex`), GFM Markdown bubbles via `MarkdownContent` + `prepareChatMarkdown` (`react-markdown` + `remark-gfm`, tables, code blocks with copy, strips redundant fenced JSON above `PlanCard`), `PlanCard` (`plan_approve` / `plan_revise`), `StepAccordion` (`Processed N steps`), `Version N` badge, `IssueReportBar` (`resolve_error`), `MentionTextarea` (`@Mike`/`@Emma`/`@Bob`/`@Alex` autocomplete popup + `@` trigger button), and `Build/Plan` + `Team/Engineer` switches + `Stop` abort.
  - **Top Toolbar & Tabs**: Switches right pane between `Preview`, `Code` (`CodePanel` with collapsible hierarchical folder tree via `file-tree-utils.ts`, Monaco `vs-dark` with TSX/JSX + Tailwind CSS diagnostics & project `extraLibs` via `monaco-config.ts`, + `PUT /api/projects/[id]/files`), `Database` (`DatabasePanel` via `/api/projects/[id]/records`), and `Terminal` (`TerminalPanel` streaming SSE chunks + polling `/api/projects/[id]/sandbox/logs`). Includes client-side `Export ZIP` (`jszip`) and `PublishModal` (`/api/projects/[id]/publish`).
  - **Preview Sub-Toolbar**: Desktop / Tablet (`768px`) / Mobile (`390×844`) viewports, synchronized route bar (`ATOMS_ROUTE_CHANGE` / `ATOMS_NAVIGATE`), Refresh (`ATOMS_RELOAD` + `iframeKey++`), `ConsoleDrawer` toggle with error badge, and external preview link.

## Planned M3 UI Additions

- `Design` tab (Visual Select-to-Edit + Semantic Theme Switcher).
- `Versions` timeline drawer (`Restore` / `Revert`) and `/discover` gallery with `Remix`.
