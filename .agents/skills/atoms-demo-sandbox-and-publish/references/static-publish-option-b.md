# Option B Static Publish & Multi-Layer Isolation Architecture

> Design reference: [design.md](../../../../docs/design.md) Section 3.2.5

## Planned M2 Publish Flow (Option B: `vite build` + Vercel Blob)

Option B decouples published public apps from Vercel Sandbox so live `/p/[id]` traffic never triggers sandbox cold starts or consumes Hobby Sandbox CPU/concurrency quotas.

1. **Dependencies & Schema**:
   - Add `@vercel/blob` (`BLOB_READ_WRITE_TOKEN`).
   - Add `publishedUrl`, `publishedVersion`, `publishedAt` columns to `projects`.
2. **`POST /api/projects/[id]/publish`** (`maxDuration = 180`, owner-only):
   - Ensure sandbox is awake & hydrated with latest snapshot.
   - Inject temporary `.env.production` inside sandbox containing ONLY `VITE_ATOMS_BAAS_URL` and project-scoped `VITE_ATOMS_PROJECT_TOKEN` (`HMAC-SHA256(projectId, APP_TOKEN_SECRET)`).
   - Run `npx vite build --base=./` so built asset references resolve relatively under Blob CDN directory prefixes.
   - Strip dev-only `<script src="/atoms-inspector.js"></script>` from `dist/index.html`.
   - Upload `dist/**` files to Vercel Blob under `published/${projectId}/v${version}/...` (`access: 'public'`, matching `contentType`).
   - Delete `.env.production` and `dist/` from sandbox immediately after upload.
   - Persist `publishedUrl` (index.html Blob URL), `publishedVersion`, `publishedAt`, `isPublished = true`.
3. **Cleanup (`DELETE /api/projects/[id]/publish` & `DELETE /api/projects/[id]`)**:
   - List and delete Blob objects under `published/${projectId}/` and reset publish flags when unpublishing.
4. **Public Viewer (`/p/[id]`)**:
   - Verifies `isPublished && publishedUrl` in Postgres.
   - Renders `publishedUrl` inside a full-screen sandboxed `<iframe>` (`allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads`) — zero sandbox wake call, instant CDN load, persistent Cloud BaaS data via baked-in `VITE_ATOMS_PROJECT_TOKEN`.

## Four-Layer Multi-User & Multi-App Isolation Model

| Layer | Mechanism | Guarantees & Planned Hardening |
| :--- | :--- | :--- |
| **1. Workspace / User** | Signed HttpOnly `atoms_client_id` cookie (`middleware.ts`, `session.ts`) | Isolates project lists & all mutations (`403` cross-client). Upgradable by swapping `getRequestClientId()` for logged-in `userId`. |
| **2. Compute & Network** | Dedicated Vercel Sandbox MicroVM (`*.vercel.run`) per editing session | Independent processes/filesystem/ports; zero platform secrets in sandbox; optional `networkPolicy` egress controls. |
| **3. Browser & Iframe** | Cross-origin domains (`*.vercel.run` / Blob CDN) + `iframe sandbox` *(M2)* | Cross-origin blocks reading main site's `atoms_client_id` cookie; explicit `sandbox` blocks top-navigation hijacking; M2 namespaces offline `localStorage` keys by `projectId`. |
| **4. Business Data (BaaS)** | Per-project `X-Atoms-App-Token` HMAC check on `/api/baas/[projectId]/*` *(M2)* | Strictly prevents App A from reading/writing App B's `app_records`, backed by IP rate-limiting & project row quotas. *(Upgradeable to independent `*.vercel.app` origins or Neon branches later.)* |
