export type WorkflowMode = 'build' | 'plan';

export type AgentMode = 'team' | 'engineer';

export type AgentName = 'mike' | 'emma' | 'bob' | 'alex';

export type SandboxStatus = 'idle' | 'waking' | 'ready';

export type GenerationStatus = 'idle' | 'running';

export interface ThemeConfig {
  palette: string;
  radius: string;
}

export interface PlanPayload {
  status: 'pending' | 'approved' | 'revised';
  title?: string;
  summary?: string;
  features: string[];
  routes: string[];
  collections: string[];
}

export interface ToolStep {
  id: string;
  tool: string;
  label: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
}

export interface ChangedFile {
  path: string;
  type: 'added' | 'modified' | 'deleted';
}

export interface SelectedElementContext {
  tagName: string;
  textSnippet: string;
  className: string;
  domPath: string;
  sourceFile?: string;
  sourceLine?: number;
}

export interface ErrorContextPayload {
  message: string;
  stack?: string;
  source?: 'vite-compile' | 'runtime';
}

export interface ChatRequestPayload {
  projectId: string;
  prompt: string;
  workflowMode?: WorkflowMode;
  agentMode: AgentMode;
  action?: 'chat' | 'plan_approve' | 'plan_revise' | 'resolve_error';
  targetAgent?: AgentName;
  selectedElement?: SelectedElementContext;
  errorContext?: ErrorContextPayload;
}

export type ChatStreamEvent =
  | { type: 'agent-start'; messageId: string; agent: AgentName }
  | { type: 'handoff'; from: AgentName; to: AgentName; reason?: string }
  | { type: 'text-delta'; messageId: string; delta: string }
  | {
      type: 'plan-card';
      messageId: string;
      plan: Pick<PlanPayload, 'features' | 'routes' | 'collections'> & {
        title?: string;
        summary?: string;
      };
    }
  | { type: 'tool-step'; messageId: string; step: ToolStep }
  | { type: 'terminal-chunk'; chunk: string }
  | { type: 'sandbox-waking' }
  | { type: 'sandbox-ready'; sandboxId: string; previewUrl: string }
  | {
      type: 'doc-created';
      path: string;
      title: string;
      versionNumber: number;
    }
  | {
      type: 'version-created';
      versionNumber: number;
      summary: string;
      changedFilesCount: number;
    }
  | { type: 'stopped'; savedPartialVersion?: number }
  | { type: 'error'; code: string; message: string };
