---
name: atoms-demo-workspace-ui
description: >-
  L2 frontend workspace skill for atoms-demo. Use when editing pages, dark
  split-pane React components, Sidebar, HomeClient Composer, WorkspaceClient SSE
  consumption, preview iframe controls, or Vitest tests.
---

# Workspace UI & Testing (`atoms-demo-workspace-ui`)

> Parent L1 skill: [atoms-demo-architecture](../atoms-demo-architecture/SKILL.md)

The Workspace UI implements the dark-mode split-pane Atoms experience (`#18181b` / `#1f1f23` / `#27272a` / `#3b82f6`) across the home launcher and interactive project workbench.

## Core Files

- **Pages (`src/app/`)**: `layout.tsx`, `globals.css`, `page.tsx` (Home), `project/[id]/page.tsx` (Workspace), `p/[id]/page.tsx` (Option B static-published public viewer); *(planned M3: `discover/page.tsx`)*.
- **Components (`src/components/`)**:
  - `src/components/sidebar/Sidebar.tsx`
  - `src/components/home/HomeClient.tsx` (`Build/Plan`, `Team/Engineer`, `STARTER_TEMPLATES` from `src/lib/templates/starter-templates.ts`)
  - `src/components/chat/`: `AgentBadge.tsx`, `PlanCard.tsx`, `IssueReportBar.tsx`, `MentionTextarea.tsx`, `mention-utils.ts`, `MarkdownContent.tsx`, `markdown-utils.ts`
  - `src/components/workspace/`: `WorkspaceClient.tsx`, `CodePanel.tsx` (`file-tree-utils.ts`, `monaco-config.ts`), `DatabasePanel.tsx`, `TerminalPanel.tsx`, `ConsoleDrawer.tsx`, `PublishModal.tsx`
- **Unit Tests (`tests/`)**: 13 test files (34 tests) covering intent router parsing, doc path/app detection, markdown utils, file tree utils, mention autocomplete, rate-limit, blob helpers, security, env schema, snapshot filtering, write guard, and `atomsDB` fallback/namespacing.

## L3 Deep-Dive References

- **Pages, Components & User Flows**: [components-and-flows.md](./references/components-and-flows.md)
- **Iframe Bridge, Hardening & Test Suite**: [iframe-and-testing.md](./references/iframe-and-testing.md)

## Sync Rule

Whenever you add/modify pages, components, tabs, SSE UI event handlers, iframe `sandbox` policies, or unit tests in `tests/`, update the L3 references above and keep this `SKILL.md` accurate.
