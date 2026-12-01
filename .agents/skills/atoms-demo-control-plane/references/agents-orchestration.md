# LLM Providers & Multi-Agent Orchestration

## Model Adapter (`src/lib/agents/model.ts`)

- `getAgentModel()` reads `getServerEnv()` (`server-only`):
  - `LLM_PROVIDER === 'anthropic'` -> `createAnthropic({ apiKey, baseURL })(LLM_MODEL)`
  - Default (`'openai-compatible'`) -> `createOpenAICompatible({ name: 'atoms-llm', apiKey, baseURL })(LLM_MODEL)` so requests hit `/v1/chat/completions` cleanly (compatible with DeepSeek, Zhipu/BigModel, OpenAI-compatible gateways; avoids `/v1/responses` incompatibilities).

## M1 Single-Agent Engineer (`src/lib/agents/engineer.ts`)

- Entry point: `runEngineerTurn(params)` executes `streamText` with `maxSteps: 10` and `abortSignal`.
- **System Prompt Rules (`ALEX_SYSTEM_PROMPT`)**:
  - Pre-installed sandbox deps: Vite 6, React 18, TypeScript, Tailwind CSS, `lucide-react`, `recharts`, `clsx`, `date-fns` (avoid redundant `npm install`).
  - Semantic Tailwind tokens only (`bg-background`, `text-foreground`, `bg-card`, `text-card-foreground`, `bg-primary`, `text-primary-foreground`, `bg-secondary`, `text-secondary-foreground`, `text-muted-foreground`, `border-border`, `rounded-lg`, `rounded-md`).
  - Never overwrite/delete `public/atoms-inspector.js` or `src/lib/atomsDB.ts`.
  - Always finish by running `verifyBuild` until `ok: true`.
- **Tool Set** (each emits `tool-step` `running` -> `done` | `error` with `durationMs`):
  1. `writeFiles`: validates paths with `normalizeSandboxPath`, runs `applyWriteGuard`, merges `PROTECTED_FILES` (`vite.config.ts` / `index.html` enforcement), and writes batch via `sandbox.writeFiles(...)`. Sets `hasWrittenFiles = true`.
  2. `readFile`: reads single file content via Node inside sandbox.
  3. `deleteFile`: checks `assertDeletablePath` (blocks `PROTECTED_FILES`, `vite.config.ts`, `index.html`, `package.json`) and deletes file.
  4. `runCommand`: runs command inside sandbox while appending stdout/stderr to `/tmp/atoms-terminal.log` and emitting `terminal-chunk` events.
  5. `verifyBuild`: runs `npx tsc --noEmit` and calls `ensureViteRunning(sandbox)` to verify Vite `:5173` responds HTTP `200`.
- **Stream Handling**: Iterates `result.fullStream` for `text-delta` and `error` events; gracefully catches `AbortError` (`abortSignal.aborted` -> `aborted: true`).

## Planned M2 Multi-Agent SOP Upgrade

- Introduce `Mike (Team Leader)`, `Emma (PM)`, `Bob (Architect)` alongside `Alex`:
  - `Plan` workflow mode: `Mike` outputs/revises structured `PlanPayload` (`features`, `routes`, `collections`) before building (`plan_create` / `plan_revise` / `plan_approve`).
  - `Team` mode: directed sequential handoff `Mike -> Emma -> Bob -> Alex`, persisting each agent's message incrementally to Neon Postgres.
  - `@Emma` / `@Bob` / `@Alex` prefix routing for single-agent turns.
  - `action: 'resolve_error'` forwarding `errorContext` from `atoms-inspector.js` directly to `Alex`.
