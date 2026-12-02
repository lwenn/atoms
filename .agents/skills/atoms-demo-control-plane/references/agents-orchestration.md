# LLM Providers & Multi-Agent Orchestration

## Model Adapter (`src/lib/agents/model.ts` & `src/lib/agents/reasoning-fetch.ts`)

- `getAgentModel()` reads `getServerEnv()` (`server-only`):
  - `LLM_PROVIDER === 'anthropic'` -> `createAnthropic({ apiKey, baseURL })(LLM_MODEL)`
  - Default (`'openai-compatible'`) -> `createOpenAICompatible({ name: 'atoms-llm', apiKey, baseURL, fetch: reasoningCompatibleFetch })(LLM_MODEL)` so requests hit `/v1/chat/completions` cleanly (compatible with DeepSeek, Zhipu/BigModel, OpenAI-compatible gateways; avoids `/v1/responses` incompatibilities).
- **Thinking Mode (`reasoning_content`) Compatibility (`src/lib/agents/reasoning-fetch.ts`)**: `createReasoningCompatibleFetch()` wraps `fetch` with a zero-delay pass-through `TransformStream` (for SSE) and JSON inspector (for non-streaming) that caches `reasoning_content` per `tool_call.id` (bounded FIFO cache, max 500 entries) and re-injects it onto matching outgoing `assistant` `tool_calls` messages across multi-step `maxSteps` loops. Acts as a strict no-op for non-thinking models.

## Engineer Coding Loop (`src/lib/agents/engineer.ts`)

- Entry point: `runEngineerTurn(params)` executes `streamText` with `maxSteps: 24`, `maxTokens: getServerEnv().LLM_MAX_TOKENS` (default `8192`), `abortSignal`, and optional `architectContext`, `selectedElement`, and `errorContext`.
- **System Prompt Rules (`ALEX_ENGINEER_SYSTEM_PROMPT` in `src/config/agents.ts`)**:
  - Pre-seeded starter files (`package.json`, `tsconfig.json`, `tailwind.config.js`, `index.html`, `src/index.css`, `src/lib/atomsDB.ts`, `src/App.tsx`) and pre-installed deps (`vite`, `react`, `lucide-react`, `recharts`, `clsx`, `date-fns`); skip redundant `readFile` checks on boilerplate config files, keep each `writeFiles` call compact (`1-2` small files / `<=250` total lines, or `1` file for larger components), and always wire `src/App.tsx`.
  - Semantic Tailwind tokens only (`bg-background`, `text-foreground`, `bg-card`, `text-card-foreground`, `bg-primary`, `text-primary-foreground`, `bg-secondary`, `text-secondary-foreground`, `text-muted-foreground`, `border-border`, `rounded-lg`, `rounded-md`).
  - Never overwrite/delete `public/atoms-inspector.js` or `src/lib/atomsDB.ts`.
  - Use `atomsDB.collection('...')` for persistent CRUD data and React state or hash routing (`window.location.hash`) for Option B relative-path compatibility.
  - Always finish by running `verifyBuild` until `ok: true`.
- **Tool Set** (each emits `tool-step` `running` -> `done` | `error` with `durationMs`, plus a live `正在生成代码文件...` indicator on `tool-call-streaming-start` and `experimental_repairToolCall` via `repairEngineerToolCallArgs`):
  1. `writeFiles`: accepts both batch `{ files }` and single-file shorthand `{ path, content }`, normalizes inputs with `normalizeWriteFilesArgs`, validates paths with `normalizeSandboxPath`, runs `applyWriteGuard`, merges `PROTECTED_FILES` (`vite.config.ts` / `index.html` enforcement), and writes batch via `sandbox.writeFiles(...)`. Sets `hasWrittenFiles = true`.
  2. `readFile`: reads single file content via Node inside sandbox.
  3. `deleteFile`: checks `assertDeletablePath` (blocks `PROTECTED_FILES`, `vite.config.ts`, `index.html`, `package.json`) and deletes file.
  4. `runCommand`: runs command inside sandbox while appending stdout/stderr to `/tmp/atoms-terminal.log` and emitting `terminal-chunk` events.
  5. `verifyBuild`: runs `npx tsc --noEmit` and calls `ensureViteRunning(sandbox)` to verify Vite `:5173` responds HTTP `200`.
- **Stream Handling & Recovery**: Iterates `result.fullStream` for `text-delta`, `tool-call-streaming-start`, `step-finish`/`finish` (`finishReason`), and `error`; automatically runs 1 incremental recovery pass if `!hasWrittenFiles && (lastFinishReason === 'length' || silent-after-tools)`, or 1 wrap-up pass (`maxSteps: 8`) if files were written without updating `src/App.tsx` or passing `verifyBuild`.

## Structured Tool Triage & Bounded Agent State Machine (`mentions.ts`, `router.ts`, `roles.ts`, `/api/chat`)

- **State Machine Primitives & History (`src/lib/agents/mentions.ts`)**: Zero keyword-regex heuristics; keeps syntax helpers (`parseMentionTarget`, `hasRunnableAppFiles`, `sanitizeDocPath`, `parsePlanPayloadFromText`, `formatHandoffMessage`) plus `buildBoundedHistory(rows, opts)` (defaults: `8` msgs, `2_500` chars/msg, `10_000` total chars) and pure transition helpers:
  - `normalizeTriageDecision(raw, fallback)` validates `{ entryAgent, mode: 'assist' | 'code' | 'plan', reason }`.
  - `createInitialMachineState({ triage, explicitTarget, agentMode, hasAppCode, hasExistingDocs, action, maxHops = 4 })` enforces `team` vs `engineer` mode invariants (unmentioned fresh `code` build in `team` mode enters `mike` rather than `alex`; unmentioned `code` build in `engineer` mode enters `alex`), builds `{ currentAgent, mode, visited, hops, maxHops }`, and sets `initialHandoff` when a mismatched `@mention` is reassigned.
  - `getAllowedHandoffTargets(state)` excludes `visited` roles (preventing self-handoffs/cycles) and returns `[]` at `maxHops`.
  - `validateHandoffTransition(state, handoff)` validates hop/cycle limits and updates `mode` (`requiresCodeBuild: true` -> `'code'`, `alex` with `requiresCodeBuild: false` -> `'assist'`).
  - `getNextCodeModeAgent(currentAgent, agentMode)` enforces downstream handoff progression (`mike -> emma -> bob -> alex` in `team` mode; `<role> -> alex` in `engineer` mode) if a non-coder finishes in `code` mode without explicitly invoking `handoffTo`.
- **Structured Tool Triage (`src/lib/agents/router.ts`)**:
  - `triageUserRequest(...)` routes UI-action fast-paths (`plan_approve`, `plan_revise`, `resolve_error`, explicit `plan` mode) deterministically, otherwise supplies last 6 history turns with speaker roles (`[assistant/<agent>]`), `agentMode`, `hasAppCode`, and `existingDocPaths` to `generateText` with `toolChoice: { type: 'tool', toolName: 'routeTask' }` (`maxTokens: 512`, `temperature: 0`), plus a safe JSON/default fallback. Prompt explicitly distinguishes `team` multi-role SOP (`mike -> emma -> bob -> alex`) vs `engineer` fast mode (`alex`).
- **Tool-Enabled Role Runner (`src/lib/agents/roles.ts`)**:
  - `ROLE_PROMPTS` enforce strict non-coding boundaries (`mike`, `emma`, `bob` must NEVER output HTML/CSS/JS/TS/React implementations under any circumstances).
  - `runMikePlanTurn(...)` mounts optional `proposePlan` tool (`maxSteps: 2`) with `parsePlanPayloadFromText` fallback and emits `{ type: 'plan-card', messageId, plan }`.
  - `runAgentRoleTurn(...)` mounts tracked `ToolSet` tools (`tool-step` events): `writeDocument` (`docs/*.md`), conditional `handoffTo` (restricted to `allowedHandoffTargets`, guided to pass cleanly to the immediate `downstreamHint` in `code` mode), and `startSandboxCoding` (for `alex` in `assist` mode). Aborts step loop cleanly right on `step-finish` once `handoffTo` or `startSandboxCoding` executes.
- **`/api/chat` Bounded Loop**:
  - Initializes state via `createInitialMachineState`; emits/saves `initialHandoff` if reassigned.
  - Loops up to `maxHops = 4`, starting `getOrStartSandbox()` in parallel whenever `state.mode === 'code'` (while remaining lazy with zero wake in `assist` / `plan` modes):
    - `mike` + `plan` -> `runMikePlanTurn`.
    - `alex` + `code` -> runs `runEngineerTurn` with awaited parallel sandbox, merges any `docsWrittenThisTurn` into sandbox + Postgres snapshot, emits `version-created`.
    - Otherwise runs `runAgentRoleTurn` with `onWriteDocument: persistDocument` (atomically commits `docs/*.md` into `snapshots.files` & syncs into already-running sandboxes without waking stopped ones), transitions on `enterCodingMode` or `handoffTo` (+ `getNextCodeModeAgent` invariant fallback in `code` mode), or exits cleanly in `assist` mode.
