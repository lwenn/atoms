# Iframe Communication, Hardening & Verification Suite

## Cross-Origin Preview & Publish Iframes

- Workspace preview (`src/components/workspace/WorkspaceClient.tsx`) mounts cross-origin `https://sb-*.vercel.run` with `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"`.
- Public viewer (`/p/[id]` in `src/app/p/[id]/page.tsx`) loads `/api/published/[id]` in an opaque-origin iframe (`sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"`, omitting `allow-same-origin`) paired with restrictive CSP and an in-memory `Storage` shim in `preparePublishedHtml`.
- `WorkspaceClient.tsx` listens on `window.addEventListener('message', ...)`, verifies `event.data?.source === 'atoms-inspector'` and matches `new URL(previewUrl).origin` when `previewUrl` is known, and handles `ATOMS_CONSOLE_LOG`, `ATOMS_RUNTIME_ERROR`, and `ATOMS_ROUTE_CHANGE` while dispatching `ATOMS_NAVIGATE` and `ATOMS_RELOAD` via `iframeRef`.

## Unit Test Suite (`tests/` — Vitest, 14 files / 47 tests)

Run with `export PATH="/Users/makise/.local/node/bin:$PATH" && npm test`:

| File | Coverage |
| :--- | :--- |
| `tests/run-registry.test.ts` | Coalesced `run-registry` SSE replay, decoupled client disconnect (`abort` isolation), explicit `abortActiveRun`, & cleanup |
| `tests/intent-router.test.ts` | `normalizeTriageDecision`, `createInitialMachineState`, `getAllowedHandoffTargets`, `validateHandoffTransition`, `getNextCodeModeAgent`, `buildBoundedHistory`, `normalizeWriteFilesArgs`, & `repairEngineerToolCallArgs` |
| `tests/markdown-utils.test.ts` | CRLF normalization & stripping fenced plan JSON when paired with `PlanCard` |
| `tests/file-tree-utils.test.ts` | Nested folder tree building, folder-first sorting, folder expansion & descendant diff indicator |
| `tests/mention-autocomplete.test.ts` | `@` active mention detection, email exclusion, role filtering, insertion & trigger spacing |
| `tests/env-schema.test.ts` | Empty-string coercion (`emptyToUndefined`) for optional numeric/enum env vars |
| `tests/client-cookie.test.ts` | Web Crypto Edge HMAC signing/verification & tamper rejection |
| `tests/tokens.test.ts` | Node HMAC `signProjectToken` / `verifyProjectToken` & `signClientCookie` / `verifyClientCookie` |
| `tests/rate-limit.test.ts` | Sliding-window IP rate limiter (`checkRateLimit`) enforcement & window expiration |
| `tests/roles-mention.test.ts` | Leading/mid-sentence `@role` parsing, `hasRunnableAppFiles`, `sanitizeDocPath` & JSON plan card extraction |
| `tests/blob-publisher.test.ts` | Option B `stripDevInspectorScript`, `guessContentType`, and `preparePublishedHtml` (`<base>` + storage shim) |
| `tests/write-guard.test.ts` | Protected paths, path traversal rejection, Vite config & Inspector HTML enforcement |
| `tests/file-filter.test.ts` | Exclusions (`node_modules`, `.env*`, binaries), `MAX_FILE_BYTES`, `MAX_SNAPSHOT_BYTES` |
| `tests/atoms-db-fallback.test.ts` | Offline `localStorage` CRUD & `projectId` storage namespace isolation |

## Standard Verification Commands

- Unit tests: `npm test` (14 files / 47 tests)
- Typecheck: `npm run typecheck`
- Production build: `npm run build`
- Smoke infrastructure check: `npm run smoke`
