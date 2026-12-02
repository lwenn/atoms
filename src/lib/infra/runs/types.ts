import type { ChatStreamEvent } from '@/types/chat';
import type { ActiveRun } from '@/lib/agents/run-registry';

export interface RunSubscription {
  replay: ChatStreamEvent[];
  unsubscribe: () => void;
}

export interface RunStoreProvider {
  readonly name: string;
  create(projectId: string): ActiveRun;
  get(projectId: string): ActiveRun | undefined;
  pushEvent(projectId: string, event: ChatStreamEvent): void;
  complete(projectId: string): void;
  subscribe(
    projectId: string,
    onEvent: (ev: ChatStreamEvent | null) => void
  ): RunSubscription | null;
  abort(projectId: string): boolean;
}
