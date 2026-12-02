# LLM Providers & Multi-Agent Orchestration

## Model Adapter (`src/lib/agents/model.ts`)

- `getAgentModel()` reads `getServerEnv()` (`server-only`):
  - `LLM_PROVIDER === 'anthropic'` -> `createAnthropic({ apiKey, baseURL })(LLM_MODEL)`
  - Default (`'openai-compatible'`) -> `createOpenAICompatible({ name: 'atoms-llm', apiKey, baseURL })(LLM_MODEL)` so requests hit `/v1/chat/completions` cleanly (compatible with DeepSeek, Zhipu/BigModel, OpenAI-compatible gateways; avoids `/v1/responses` incompatibilities).

## Engineer Coding Loop (`src/lib/agents/engineer.ts`)

- Entry point: `runEngineerTurn(params)` executes `streamText` with `maxSteps: 12`, `abortSignal`, and optional `architectContext`, `selectedElement`, and `errorContext`.
- **System Prompt Rules (`ALEX_SYSTEM_PROMPT`)**:
  - Pre-installed sandbox deps: Vite 6, React 18, TypeScript, Tailwind CSS, `lucide-react`, `recharts`, `clsx`, `date-fns` (avoid redundant `npm install`).
  - Semantic Tailwind tokens only (`bg-background`, `text-foreground`, `bg-card`, `text-card-foreground`, `bg-primary`, `text-primary-foreground`, `bg-secondary`, `text-secondary-foreground`, `text-muted-foreground`, `border-border`, `rounded-lg`, `rounded-md`).
  - Never overwrite/delete `public/atoms-inspector.js` or `src/lib/atomsDB.ts`.
  - Use `atomsDB.collection('...')` for persistent CRUD data and React state or hash routing (`window.location.hash`) for Option B relative-path compatibility.
  - Always finish by running `verifyBuild` until `ok: true`.
- **Tool Set** (each emits `tool-step` `running` -> `done` | `error` with `durationMs`):
  1. `writeFiles`: validates paths with `normalizeSandboxPath`, runs `applyWriteGuard`, merges `PROTECTED_FILES` (`vite.config.ts` / `index.html` enforcement), and writes batch via `sandbox.writeFiles(...)`. Sets `hasWrittenFiles = true`.
  2. `readFile`: reads single file content via Node inside sandbox.
  3. `deleteFile`: checks `assertDeletablePath` (blocks `PROTECTED_FILES`, `vite.config.ts`, `index.html`, `package.json`) and deletes file.
  4. `runCommand`: runs command inside sandbox while appending stdout/stderr to `/tmp/atoms-terminal.log` and emitting `terminal-chunk` events.
  5. `verifyBuild`: runs `npx tsc --noEmit` and calls `ensureViteRunning(sandbox)` to verify Vite `:5173` responds HTTP `200`.
- **Stream Handling**: Iterates `result.fullStream` for `text-delta` and `error` events; gracefully catches `AbortError` (`abortSignal.aborted` -> `aborted: true`).

## Multi-Agent 4-Role SOP & Plan Mode (`mentions.ts`, `roles.ts`, `/api/chat`)

- **Mentions & Plan Parsing (`src/lib/agents/mentions.ts`)**: `parseMentionTarget(prompt)` extracts leading `@Mike`/`@Emma`/`@Bob`/`@Alex`; `parsePlanPayloadFromText(rawText)` parses fenced JSON into `{ title, summary, features, routes, collections }`.
- **Planning Roles (`src/lib/agents/roles.ts`)**:
  - `runMikePlanTurn(...)`: streams Mike's overview + fenced JSON plan and emits `{ type: 'plan-card', messageId, plan }`.
  - `runRoleStreamTurn({ agent: 'mike' | 'emma' | 'bob', ... })`: focused specialist turns instructing `Bob` to output file trees, `atomsDB` collection contracts, hash/state routing, and semantic Tailwind tokens.
- **`/api/chat` Routing**:
  - `Plan` mode (`workflowMode === 'plan'`, `action !== 'plan_approve' | 'resolve_error'`): runs `runMikePlanTurn`, marks prior pending plans `revised` on revision, persists pending `planPayload`, closes without waking sandbox.
  - `plan_approve`: marks pending plan `approved`, injects approved plan JSON, and executes Build pipeline (`team` or `engineer`).
  - Targeted non-Alex `@Mike` / `@Emma` / `@Bob`: streams specialist reply and persists message without waking sandbox.
  - `Team` mode Build: wakes sandbox in parallel with `{ appOrigin }`, sequentially streams & persists `Mike -> Emma -> Bob`, then feeds accumulated blueprint to `Alex`.
  - `resolve_error` / `Engineer` / `@Alex`: passes `errorContext` or `selectedElement` directly to `Alex`.
