import 'server-only';
import { del, list, put } from '@vercel/blob';
import { getServerEnv } from '@/lib/env.server';
import type {
  ArtifactObject,
  ArtifactPutOptions,
  ArtifactStorageProvider,
} from './types';

export class VercelBlobStorageProvider implements ArtifactStorageProvider {
  readonly name = 'vercel-blob';

  private getToken(): string {
    return getServerEnv().BLOB_READ_WRITE_TOKEN?.trim() ?? '';
  }

  isConfigured(): boolean {
    return Boolean(this.getToken());
  }

  async put(
    pathname: string,
    body: Buffer | string,
    opts: ArtifactPutOptions
  ): Promise<ArtifactObject> {
    const token = this.getToken();
    const res = await put(pathname, body, {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: opts.contentType,
      token,
    });
    return { url: res.url, pathname: res.pathname };
  }

  async list(prefix: string): Promise<ArtifactObject[]> {
    const token = this.getToken();
    if (!token) return [];
    const results: ArtifactObject[] = [];
    let cursor: string | undefined;
    do {
      const res = await list({ prefix, cursor, token });
      for (const blob of res.blobs) {
        results.push({ url: blob.url, pathname: blob.pathname });
      }
      cursor = res.hasMore ? res.cursor : undefined;
    } while (cursor);
    return results;
  }

  async deleteMany(urls: string[]): Promise<void> {
    const token = this.getToken();
    if (!token || urls.length === 0) return;
    await del(urls, { token });
  }
}
