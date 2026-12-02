---
name: atoms-demo-control-plane
description: >-
  L2 control-plane skill for atoms-demo. Use when modifying Postgres Drizzle
  schemas, anonymous cookie or HMAC project token security, REST/SSE API routes,
  or LLM agent orchestration and tool-calling loops.
---

# Control Plane (`atoms-demo-control-plane`)

> Parent L1 skill: [atoms-demo-architecture](../atoms-demo-architecture/SKILL.md)

The Control Plane owns workspace identity, Neon Postgres persistence, REST/SSE endpoints, and AI SDK agent orchestration.

## Core Modules

- **Database**: `src/lib/db/index.ts` (lazy `@neondatabase/serverless` WebSocket `Pool` + `drizzle-orm/neon-serverless`) and `src/lib/db/schema.ts` (4 tables: `projects`, `messages`, `snapshots`, `app_records`).
- **Session & Security**:
  - `src/middleware.ts` + `src/lib/security/client-cookie.ts` (Edge-safe Web Crypto HMAC `atoms_client_id` cookie + `x-atoms-client-id` header).
  - `src/lib/security/session.ts` (`getRequestClientId`, `UnauthorizedError`).
  - `src/lib/security/tokens.ts` (Node `crypto` HMAC `signProjectToken` / `verifyProjectToken` & `signClientCookie` / `verifyClientCookie`).
  - `src/lib/security/rate-limit.ts` (`checkRateLimit` sliding-window IP limiter, `getClientIp`) and `src/lib/security/baas-auth.ts` (`BAAS_CORS_HEADERS`, `verifyBaasRequest`, `enforceBaasWriteGuards`, `flattenAppRecord`).
- **APIs & Contracts**: `src/types/chat.ts` + `src/app/api/*` (`/api/projects*` incl. `files`, `records`, `publish`, `sandbox/wake`, `sandbox/logs`; `/api/chat`, `GET /api/chat/stream`, `POST /api/chat/stop`; `/api/baas/[projectId]/[collection]` + `[recordId]`; plus planned M3 `versions`, `discover`, `remix`).
- **Config & Infra**: `src/config/agents.ts` (single source of truth for `AGENT_ROLES`, `AGENT_ROLE_LIST`, `TRIAGE_SYSTEM_PROMPT`, `MIKE_PLAN_SYSTEM_PROMPT`, `ALEX_ENGINEER_SYSTEM_PROMPT`) and `src/lib/infra/runs/` (`RunStoreProvider` + `getRunStore`).
- **Agents**: `src/lib/agents/model.ts` (`getAgentModel`), `src/lib/agents/mentions.ts` (`parseMentionTarget`, `hasRunnableAppFiles`, `sanitizeDocPath`, `normalizeTriageDecision`, `createInitialMachineState`, `getAllowedHandoffTargets`, `validateHandoffTransition`, `getNextCodeModeAgent`, `buildBoundedHistory`, `normalizeWriteFilesArgs`, `repairEngineerToolCallArgs`, `formatHandoffMessage`, `parsePlanPayloadFromText`), `src/lib/agents/router.ts` (`triageUserRequest` via structured `routeTask` tool call), `src/lib/agents/roles.ts` (`runMikePlanTurn` with `proposePlan`, `runAgentRoleTurn` with `writeDocument` / `handoffTo` / `startSandboxCoding`), `src/lib/agents/run-registry.ts` (decoupled background run registry & coalescing SSE bus), and `src/lib/agents/engineer.ts` (`runEngineerTurn` for `Alex`).

## L3 Deep-Dive References

- **DB Schema & Security**: [db-and-security.md](./references/db-and-security.md)
- **API Routes & SSE Contracts**: [api-and-sse-contracts.md](./references/api-and-sse-contracts.md)
- **LLM & Multi-Agent Orchestration**: [agents-orchestration.md](./references/agents-orchestration.md)

## Sync Rule

Whenever you edit `src/lib/db/**`, `src/middleware.ts`, `src/lib/security/**`, `src/app/api/**`, `src/types/chat.ts`, or `src/lib/agents/**`, immediately update the corresponding L3 reference file above and keep this `SKILL.md` accurate.
