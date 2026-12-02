import 'server-only';
import type { ArtifactStorageProvider } from './types';
import { VercelBlobStorageProvider } from './vercel-blob-provider';

export type {
  ArtifactObject,
  ArtifactPutOptions,
  ArtifactStorageProvider,
} from './types';

let activeStorageProvider: ArtifactStorageProvider | null = null;

export function getArtifactStorageProvider(): ArtifactStorageProvider {
  if (!activeStorageProvider) {
    activeStorageProvider = new VercelBlobStorageProvider();
  }
  return activeStorageProvider;
}

export function setArtifactStorageProvider(
  provider: ArtifactStorageProvider | null
): void {
  activeStorageProvider = provider;
}
