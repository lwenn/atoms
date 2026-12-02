import {
  abortActiveRun,
  completeActiveRun,
  createActiveRun,
  getActiveRun,
  pushRunEvent,
  subscribeToActiveRun,
} from '@/lib/agents/run-registry';
import type { RunStoreProvider } from './types';

export type { RunStoreProvider, RunSubscription } from './types';

const inMemoryRunStore: RunStoreProvider = {
  name: 'in-memory',
  create: createActiveRun,
  get: getActiveRun,
  pushEvent: pushRunEvent,
  complete: completeActiveRun,
  subscribe: subscribeToActiveRun,
  abort: abortActiveRun,
};

let activeRunStore: RunStoreProvider = inMemoryRunStore;

export function getRunStore(): RunStoreProvider {
  return activeRunStore;
}

export function setRunStore(store: RunStoreProvider | null): void {
  activeRunStore = store ?? inMemoryRunStore;
}
