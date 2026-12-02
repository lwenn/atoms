import 'server-only';
import type { SandboxProvider } from './types';
import { VercelSandboxProvider } from './vercel-sandbox-provider';

export type {
  SandboxCommandResult,
  SandboxCreateOptions,
  SandboxFileWrite,
  SandboxInstance,
  SandboxProvider,
} from './types';

let activeProvider: SandboxProvider | null = null;

export function getSandboxProvider(): SandboxProvider {
  if (!activeProvider) {
    activeProvider = new VercelSandboxProvider();
  }
  return activeProvider;
}

export function setSandboxProvider(provider: SandboxProvider | null): void {
  activeProvider = provider;
}
