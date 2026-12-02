# Sandbox Lifecycle, Hydration & Safety Guards

## Vercel Sandbox Auth & Limits (`src/lib/sandbox/manager.ts`)

- Runtime: `@vercel/sandbox` (`node22` MicroVM), port `5173`, domain `sandbox.domain(5173)` (`https://sb-*.vercel.run`).
- `resolveSandboxAuth()`:
  - If `VERCEL_TOKEN` is configured, requires `VERCEL_PROJECT_ID` and `VERCEL_TEAM_ID` (falling back to `.vercel/project.json`).
  - Otherwise returns `{}` so `@vercel/sandbox` auto-uses `VERCEL_OIDC_TOKEN` (injected automatically on Vercel prod; pulled locally to `.env.local` with 12h TTL).
- Default timeout: `VERCEL_SANDBOX_TIMEOUT_MS` (`900_000ms` = 15 min; Hobby plan cap: 45 min, 10 concurrent sandboxes, 5 CPU-hrs/mo, 420 GB-hrs/mo, 5,000 creations/mo, 15 GB snapshots).

## `ensureProjectSandbox(projectId, { appOrigin? })` & Env Injection

1. **Fast Path**: If `activeSandboxId` & `sandboxStatus === 'ready'`, calls `Sandbox.get(...)`. If `running`, re-injects `.env.local` if `appOrigin` is supplied, ensures Vite is up (`ensureViteRunning`), and updates `previewUrl` if changed.
2. **Postgres Atomic Wake Lock**: Updates `sandboxStatus = 'waking'` only when `sandboxStatus !== 'waking'` or `sandboxUpdatedAt < now - 90_000`.
   - Contenders that lose the lock poll DB every `1500ms` up to `75_000ms` until `sandboxStatus === 'ready'`, preventing duplicate sandbox storms.
3. **Create, Hydrate & Inject BaaS Env**:
   - Uses `Sandbox.create({ source: { type: 'snapshot', snapshotId }, ... })` if `VERCEL_SANDBOX_SNAPSHOT_ID` is set; otherwise creates fresh `node22` sandbox (where `ensureViteRunning` installs `node_modules`).
   - Calls `hydrateSandboxFiles(sandbox, latestSnapshot?.files ?? {})`: overlays snapshot (including any existing `docs/*.md` files alongside code) onto `BASE_TEMPLATE_FILES`, restores protected `public/atoms-inspector.js` & `src/lib/atomsDB.ts`, enforces Vite/HTML rules, and writes batch via `sandbox.writeFiles(...)`.
   - Note: Sandbox is woken ONLY on `code` intent (`/api/chat` `sandbox-waking`) or workspace reopen when `hasRunnableAppFiles(files)` is true; `chat`, `doc`, and `plan` intents never wake sandboxes.
   - Calls `injectSandboxEnv(sandbox, projectId, appOrigin)` writing `.env.local` with `VITE_ATOMS_PROJECT_ID` and (when `appOrigin` present) `VITE_ATOMS_BAAS_URL` + `VITE_ATOMS_PROJECT_TOKEN`.
   - Starts `npm run dev > /tmp/atoms-terminal.log 2>&1` (`detached: true`) and polls `sandbox.domain(5173)` up to `45_000ms` for HTTP `200` (failing fast on Vite `Blocked request` host check).

## Terminal Log Streaming (`readSandboxTerminalLogs`)

- `readSandboxTerminalLogs(sandboxId, cursor = 0)` reads `/tmp/atoms-terminal.log` from byte offset `cursor` via Node `fs.readSync` inside the sandbox and returns `{ content, nextCursor, running }`.

## Snapshot Collection & Filtering (`file-filter.ts`, `manager.ts`)

- `collectProjectFiles(sandbox)` executes a single `node -e` RPC inside the sandbox returning JSON of source files, then runs host-side `filterSnapshotFiles()` as defense-in-depth.
- Exclusions: `node_modules`, `dist`, `.git`, `.vite`, `coverage`, `.next`, `tmp`, `/tmp/*`, `.env*` (except `.env.example`), common binary extensions, files `> 256 KB`, and total snapshot cap `5 MB`.
- `computeChangedFiles(prevFiles, nextFiles)` computes deterministic `added | modified | deleted` diff list.

## Write Guard (`src/lib/sandbox/write-guard.ts`)

- `PROTECTED_FILES`: `'public/atoms-inspector.js'`, `'src/lib/atomsDB.ts'`.
- `NON_DELETABLE_FILES`: `PROTECTED_FILES` + `'vite.config.ts'`, `'index.html'`, `'package.json'`.
- `normalizeSandboxPath()`: rejects `\0`, `\`, `..`, `node_modules`, `.git`, and `.env*` (except `.env.example`).
- `enforceViteConfig()`: guarantees `host: '0.0.0.0'`, `port: 5173`, `allowedHosts: true`, `hmr: { protocol: 'wss', clientPort: 443 }` (falls back to `CANONICAL_VITE_CONFIG` if incompatible).
- `enforceIndexHtml()`: ensures `<script src="/atoms-inspector.js"></script>` stays injected inside `<head>`.

## Base Snapshot Builder (`scripts/create-base-snapshot.ts`)

- Writes `BASE_TEMPLATE_FILES`, runs `npm install --no-audit --no-fund`, calls `sandbox.snapshot({ expiration: 0 })` (stops source sandbox automatically), and prints `VERCEL_SANDBOX_SNAPSHOT_ID`.
