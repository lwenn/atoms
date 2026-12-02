---
name: atoms-demo-sandbox-and-publish
description: >-
  L2 execution-plane and publishing skill for atoms-demo. Use when editing
  Vercel Sandbox lifecycle management, write guards, snapshot file filters,
  starter template files, atomsDB, atoms-inspector, Option B Vercel Blob
  static publishing, or multi-app isolation boundaries.
---

# Execution Plane, Sandbox & Publishing (`atoms-demo-sandbox-and-publish`)

> Parent L1 skill: [atoms-demo-architecture](../atoms-demo-architecture/SKILL.md)

This domain governs how generated apps execute inside isolated Vercel Sandbox (`node22`) MicroVMs during editing and how they publish as permanent, sandbox-free static bundles via Option B (`vite build` + Vercel Blob).

## Core Modules

- **Infra Providers**: `src/lib/infra/sandbox/` (`SandboxProvider`, `SandboxInstance`, `VercelSandboxProvider`, `getSandboxProvider` — sole `@vercel/sandbox` adapter) and `src/lib/infra/storage/` (`ArtifactStorageProvider`, `VercelBlobStorageProvider`, `getArtifactStorageProvider` — sole `@vercel/blob` adapter).
- **Sandbox Manager**: `src/lib/sandbox/manager.ts` (provider-agnostic MicroVM creation/reuse via `getSandboxProvider()`, `syncFilesToRunningSandbox`, Postgres atomic `waking` lock, hydration, `injectSandboxEnv` `.env.local` BaaS credentials, Vite `:5173` readiness polling, single-RPC snapshot capture, `readSandboxTerminalLogs`, best-effort stop).
- **Option B Static Publisher**: `src/lib/publish/blob-helpers.ts` (`stripDevInspectorScript`, `guessContentType`) & `src/lib/publish/blob-publisher.ts` (`BlobNotConfiguredError`, `publishProjectToBlob`, `deletePublishedBlobsBestEffort` via `getArtifactStorageProvider()`).
- **Safety Guards & Filtering**:
  - `src/lib/sandbox/write-guard.ts` (`PROTECTED_FILES`, `normalizeSandboxPath`, `enforceViteConfig`, `enforceIndexHtml`, `applyWriteGuard`, `assertDeletablePath`).
  - `src/lib/sandbox/file-filter.ts` (`MAX_FILE_BYTES = 256KB`, `MAX_SNAPSHOT_BYTES = 5MB`, excludes `node_modules`, `.git`, `dist`, `.vite`, `.next`, `tmp`, `.env*`, binaries).
- **Starter Template & Mirror**:
  - Source files: `sandbox-template/template-files/*`
  - Embedded string mirror: `src/lib/sandbox/template-files.ts` (`BASE_TEMPLATE_FILES`, `CANONICAL_VITE_CONFIG`, `INSPECTOR_SCRIPT_TAG`) — **MUST stay identical to `sandbox-template/template-files/*`**.
- **Snapshot Builder Script**: `scripts/create-base-snapshot.ts` (`npm run sandbox:snapshot`).

## L3 Deep-Dive References

- **Sandbox Lifecycle & Guards**: [sandbox-lifecycle.md](./references/sandbox-lifecycle.md)
- **Starter Template, `atomsDB` & Inspector Bridge**: [template-and-inspector.md](./references/template-and-inspector.md)
- **Option B Static Publish & Isolation Architecture**: [static-publish-option-b.md](./references/static-publish-option-b.md)

## Sync Rule

Whenever you update `src/lib/sandbox/**`, `sandbox-template/**`, `scripts/create-base-snapshot.ts`, or `/api/projects/[id]/(sandbox|publish)/**`, update both the template mirror (if template files changed) and the L3 reference files above.
