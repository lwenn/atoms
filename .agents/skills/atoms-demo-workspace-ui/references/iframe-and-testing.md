# Iframe Communication, Hardening & Verification Suite

## Cross-Origin Preview Iframe

- Current M1 preview in `src/components/workspace/WorkspaceClient.tsx` mounts `<iframe key={iframeKey} src={previewUrl} title="Atoms App Preview" ... />` pointing to `https://sb-*.vercel.run`.
- **Planned M2 Security Hardening**: Add explicit `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"` to both the workspace preview `<iframe>` and `/p/[id]` public viewer `<iframe>` (prevents top-window navigation hijacking while preserving `localStorage`, scripts, forms, downloads, and dialogs).
- **Planned M2/M3 `postMessage` Bridge**: Parent listeners in `WorkspaceClient` for `atoms-inspector.js` messages (`ATOMS_CONSOLE_LOG`, `ATOMS_RUNTIME_ERROR`, `ATOMS_ROUTE_CHANGE`, `ATOMS_ELEMENT_SELECTED`) and outbound commands (`ATOMS_SET_INSPECT_MODE`, `ATOMS_PREVIEW_THEME`, `ATOMS_NAVIGATE`, `ATOMS_RELOAD`).

## Unit Test Suite (`tests/` — Vitest)

Run with `export PATH="/Users/makise/.local/node/bin:$PATH" && npm test`:

| File | Coverage |
| :--- | :--- |
| `tests/env-schema.test.ts` | Empty-string coercion (`emptyToUndefined`) for optional numeric/enum env vars |
| `tests/client-cookie.test.ts` | Web Crypto Edge HMAC signing/verification & tamper rejection |
| `tests/tokens.test.ts` | Node HMAC `signProjectToken` / `verifyProjectToken` & `signClientCookie` / `verifyClientCookie` |
| `tests/write-guard.test.ts` | Protected paths, path traversal rejection, Vite config & Inspector HTML enforcement |
| `tests/file-filter.test.ts` | Exclusions (`node_modules`, `.env*`, binaries), `MAX_FILE_BYTES`, `MAX_SNAPSHOT_BYTES` |
| `tests/atoms-db-fallback.test.ts` | Offline `localStorage` fallback CRUD in `atomsDB` |

## Standard Verification Commands

- Unit tests: `npm test` (currently 6 files / 13 tests)
- Typecheck: `npm run typecheck`
- Production build: `npm run build`
- Smoke infrastructure check: `npm run smoke`
