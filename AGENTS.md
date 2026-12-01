# Atoms Demo Rules (`atoms-demo`)

Next.js 15 (App Router, TypeScript, Tailwind CSS v3.4) + Vercel AI SDK (`ai@^4.3`) + Neon Serverless Postgres (`Pool` + Drizzle) + Vercel Sandbox (`node22`) + Vercel Blob (Option B static publish, M2).

## Hierarchical Skills (L1 -> L2 -> L3)

- **L1** [atoms-demo-architecture](./.agents/skills/atoms-demo-architecture/SKILL.md) — 4-layer architecture, M0-M3 status, env/toolchain, routing.
  - **L2** [atoms-demo-control-plane](./.agents/skills/atoms-demo-control-plane/SKILL.md) — DB schema, HMAC cookie/tokens, REST/SSE APIs, agents.
  - **L2** [atoms-demo-sandbox-and-publish](./.agents/skills/atoms-demo-sandbox-and-publish/SKILL.md) — `SandboxManager`, guards/filters, template/inspector mirror, Option B publish & isolation.
  - **L2** [atoms-demo-workspace-ui](./.agents/skills/atoms-demo-workspace-ui/SKILL.md) — Pages, dark split-pane UI, iframe bridge, Vitest checks.

## Mandatory Skill-Sync Contract

When any change alters code structure, architecture, APIs, DB schema, env vars, sandbox/publish behavior, agents, UI flows, or milestone status, update outdated statements and document additions in the owning skill(s) before finishing (keep `SKILL.md` concise; put details in `references/`):

| Changed Path | Owning Skill & References |
| :--- | :--- |
| `docs/**`, milestone status | `atoms-demo-architecture`: `SKILL.md`, `references/milestones-and-roadmap.md` |
| `src/lib/env*.ts`, `package.json`, `next.config.ts`, `vercel.json`, `scripts/**` | `atoms-demo-architecture`: `references/env-and-local-dev.md` |
| `src/lib/db/**`, `src/middleware.ts`, `src/lib/security/**` | `atoms-demo-control-plane`: `SKILL.md`, `references/db-and-security.md` |
| `src/app/api/**`, `src/types/chat.ts` | `atoms-demo-control-plane`: `SKILL.md`, `references/api-and-sse-contracts.md` *(plus `atoms-demo-sandbox-and-publish` for `sandbox/*` or `publish`)* |
| `src/lib/agents/**` | `atoms-demo-control-plane`: `SKILL.md`, `references/agents-orchestration.md` |
| `src/lib/sandbox/**`, `sandbox-template/**`, `scripts/create-base-snapshot.ts` | `atoms-demo-sandbox-and-publish`: `SKILL.md`, `references/{sandbox-lifecycle,template-and-inspector,static-publish-option-b}.md` |
| `src/app/(pages)/**`, `src/components/**`, `tests/**` | `atoms-demo-workspace-ui`: `SKILL.md`, `references/{components-and-flows,iframe-and-testing}.md` |

## Guardrails

- Never print/commit secrets or expose `NEXT_PUBLIC_` on server vars; never inject platform secrets into sandboxes or snapshots.
- Keep `sandbox-template/template-files/*` and `src/lib/sandbox/template-files.ts` identical.
- `src/middleware.ts` (Edge) must use Web Crypto (`src/lib/security/client-cookie.ts`), never `node:crypto` or `server-only`.
- Prepend `export PATH="/Users/makise/.local/node/bin:$PATH"` for Node/npm/Vercel CLI commands.
