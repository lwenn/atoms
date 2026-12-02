# Option B Static Publish & Multi-Layer Isolation Architecture

> Design reference: [design.md](../../../../docs/design.md) Section 3.2.5

## Implemented M2 Publish Flow (Option B: `vite build` + Vercel Blob)

Option B decouples published public apps from Vercel Sandbox so live `/p/[id]` traffic never triggers sandbox cold starts or consumes Hobby Sandbox CPU/concurrency quotas.

1. **Dependencies & Schema**:
   - `@vercel/blob` (`BLOB_READ_WRITE_TOKEN` optional env var; `BlobNotConfiguredError` maps to HTTP `503` if missing).
   - `projects` columns: `publishedUrl`, `publishedVersion`, `publishedAt`.
2. **`POST /api/projects/[id]/publish`** (`maxDuration = 180`, owner-only -> `publishProjectToBlob` in `src/lib/publish/blob-publisher.ts`):
   - Wakes & hydrates sandbox via `ensureProjectSandbox(projectId, { appOrigin })`.
   - Writes `.env.production` inside sandbox (`VITE_ATOMS_PROJECT_ID`, `VITE_ATOMS_BAAS_URL`, `VITE_ATOMS_PROJECT_TOKEN`).
   - Runs `npx vite build --base=./` so relative asset URLs resolve cleanly under Vercel Blob directory prefixes.
   - Collects `dist/**` (`MAX_DIST_BYTES = 20 MB`), strips `/atoms-inspector.js` from `index.html` (`stripDevInspectorScript` in `src/lib/publish/blob-helpers.ts`), and uploads files to `published/${projectId}/v${version}/${relPath}` (`access: 'public'`, `addRandomSuffix: false`, `allowOverwrite: true`, `guessContentType(rel)`).
   - Deletes `.env.production` and `dist/` in `finally`; persists `publishedUrl`, `publishedVersion`, `publishedAt`, `isPublished = true`.
3. **Inline HTML Proxy (`GET /api/published/[id]`)**:
   - Because Vercel Public Blob serves `text/html` with `Content-Disposition: attachment` and `Content-Security-Policy: default-src 'none'` (while `.js`/`.css` assets carry `Access-Control-Allow-Origin: *`), `/api/published/[id]` fetches the Blob `index.html`, runs `preparePublishedHtml(rawHtml, publishedUrl)` (injecting `<base href=".../vN/">` so `./assets/*` load from Blob CDN, plus an in-memory `localStorage`/`sessionStorage` shim for opaque-origin iframes), and serves it with `Content-Disposition: inline` and a restrictive CSP.
4. **Cleanup (`DELETE /api/projects/[id]/publish` & `DELETE /api/projects/[id]`)**:
   - `deletePublishedBlobsBestEffort(projectId)` lists and deletes all blobs under `published/${projectId}/`.
5. **Public Viewer (`src/app/p/[id]/page.tsx`)**:
   - Server component verifying `isPublished && publishedUrl`; renders `<iframe src="/api/published/[id]">` in an opaque-origin sandbox (`sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"`, omitting `allow-same-origin` so the published app cannot access platform cookies/DOM) with `?bare=1` standalone support and zero Sandbox wake calls.

## Four-Layer Multi-User & Multi-App Isolation Model

| Layer | Mechanism | Guarantees |
| :--- | :--- | :--- |
| **1. Workspace / User** | Signed HttpOnly `atoms_client_id` cookie (`middleware.ts`, `session.ts`) | Isolates project lists & all mutations (`403` cross-client). Upgradable by swapping `getRequestClientId()` for logged-in `userId`. |
| **2. Compute & Network** | Dedicated Vercel Sandbox MicroVM (`*.vercel.run`) per editing session | Independent processes/filesystem/ports; zero platform secrets in sandbox; optional `networkPolicy` egress controls. |
| **3. Browser & Iframe** | Opaque-origin `/p/[id]` iframe (no `allow-same-origin`) + cross-origin preview + `iframe sandbox` | Preview uses `*.vercel.run` cross-origin; `/p/[id]` uses opaque origin + CSP (`connect-src` restricted to own `/api/baas/${id}/` & Blob) preventing platform cookie/API access or top-navigation hijacking. |
| **4. Business Data (BaaS)** | Per-project `X-Atoms-App-Token` HMAC check on `/api/baas/[projectId]/*` | Strictly prevents App A from reading/writing App B's `app_records`, backed by IP sliding-window rate-limiting (`30/min`) & project row/collection quotas. *(Upgradeable to independent `*.vercel.app` origins or Neon branches later.)* |
