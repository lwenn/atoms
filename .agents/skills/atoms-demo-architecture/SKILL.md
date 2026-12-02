---
name: atoms-demo-architecture
description: >-
  Root L1 architecture skill for atoms-demo. Use when orienting on the overall
  system design, checking current M0-M3 implementation status, running local dev/test/env
  workflows, coordinating cross-layer changes, or choosing which L2 domain skill to load.
---

# Atoms Demo Architecture (L1 Root)

`atoms-demo` is a loginless, AI-driven web app builder (`atoms.dev` clone) where user prompts drive LLM tool calls inside isolated Vercel Sandbox MicroVMs, render live Vite 6 + React 18 previews, and persist state in Neon Postgres and Vercel Blob.

## Four-Layer Architecture

1. **Workspace UI (`src/app/`, `src/components/`)**: Dark split-pane Next.js App Router frontend with home Composer, project Sidebar, SSE chat stream, and live preview `<iframe>`.
2. **Control Plane (`src/middleware.ts`, `src/app/api/`, `src/lib/agents/`, `src/lib/security/`)**: Issues signed HttpOnly `atoms_client_id` cookies, enforces project ownership, runs SSE agent orchestration (`260s` soft cutoff / `300s` route cap), and persists chat/snapshots.
3. **Execution & Static Publish Plane (`src/lib/sandbox/`, `sandbox-template/`)**: Manages per-app Vercel Sandbox (`node22`) MicroVMs with Postgres atomic wake locks, write guards, snapshot filters, and planned Option B static build publishing to Vercel Blob.
4. **Dual-Layer Persistence (`src/lib/db/`)**: Neon Serverless Postgres via WebSocket `Pool` storing platform state (`projects`, `messages`, `snapshots`) and generated-app business data (`app_records`).

## Milestone Status Summary

| Stage | Scope | Status |
| :--- | :--- | :--- |
| **M0** | Scaffold, Neon Drizzle push, `template-files`, `scripts/smoke-test.ts` (DB + LLM + Sandbox 200) | **Done** |
| **M1** | Cookie session, `SandboxManager`, `Alex` engineer loop, `/api/chat` SSE, `/api/projects*`, Home + Workspace UI, E2E live check (`deepseek`) | **Done** |
| **M2** | 4-role SOP (`Mike`/`Emma`/`Bob`/`Alex`), LLM Intent Router (`chat`/`doc`/`plan`/`code`) + `docs/*.md` unified snapshots, Cloud BaaS `/api/baas/*` + `Database` tab, `Code`/`Terminal`/`Console`, `Resolve`, Export ZIP, Option B `Publish` (`vite build` + Vercel Blob `/p/[id]` + `/api/published/[id]`) | **Done** *(unit/build, live BaaS/Records/Files, & live Option B Vercel Blob `/p/[id]` publish verified)* |
| **M3** | `Design` visual select-to-edit & theme switcher, `Versions` drawer + `Restore`/`Revert`, `/discover` + `Remix`, Vercel prod deploy | **Planned** |

## L2 Child Skills (Load Based on Area)

| Domain | L2 Skill | Use When Working On |
| :--- | :--- | :--- |
| Control Plane | [atoms-demo-control-plane](../atoms-demo-control-plane/SKILL.md) | DB schema/transactions, Edge cookie & HMAC tokens, `/api/*` REST/SSE routes, LLM models & agent orchestration |
| Sandbox & Publish | [atoms-demo-sandbox-and-publish](../atoms-demo-sandbox-and-publish/SKILL.md) | `@vercel/sandbox`, `SandboxManager`, `write-guard.ts`, `file-filter.ts`, starter template/inspector mirror, Option B Vercel Blob publishing & isolation |
| Workspace UI | [atoms-demo-workspace-ui](../atoms-demo-workspace-ui/SKILL.md) | Pages, `Sidebar`, `HomeClient`, `WorkspaceClient`, preview `<iframe>` communication, Vitest UI/core verification |

## L3 Architecture References

- **Roadmap & Implemented vs Planned Matrix**: [milestones-and-roadmap.md](./references/milestones-and-roadmap.md)
- **Env Schema, CLI Scripts & Local Toolchain**: [env-and-local-dev.md](./references/env-and-local-dev.md)

## Sync Rule Reminder

After completing any cross-layer feature, milestone shift, dependency change, or env var change, update this `SKILL.md` and the L3 references above alongside the affected L2 skill(s).
