import 'server-only';
import { del, list, put } from '@vercel/blob';
import { getServerEnv } from '@/lib/env.server';
import {
  guessContentType,
  stripDevInspectorScript,
} from '@/lib/publish/blob-helpers';
import { ensureProjectSandbox } from '@/lib/sandbox/manager';
import { signProjectToken } from '@/lib/security/tokens';

export { guessContentType, stripDevInspectorScript };

const MAX_DIST_BYTES = 20 * 1024 * 1024;

export class BlobNotConfiguredError extends Error {
  constructor(
    message = 'Vercel Blob 尚未配置 (缺少 BLOB_READ_WRITE_TOKEN)。请在 Vercel Storage 开通 Blob 并执行 vercel env pull .env.local。'
  ) {
    super(message);
    this.name = 'BlobNotConfiguredError';
  }
}

const COLLECT_DIST_SCRIPT = `
const fs = require('fs');
const path = require('path');
const distDir = path.resolve(process.cwd(), 'dist');
if (!fs.existsSync(distDir)) {
  process.stderr.write('dist directory not found');
  process.exit(1);
}
const out = [];
let totalBytes = 0;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(distDir, full).replace(/\\\\/g, '/');
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile()) {
      const buf = fs.readFileSync(full);
      totalBytes += buf.length;
      out.push({ path: rel, base64: buf.toString('base64') });
    }
  }
}
walk(distDir);
process.stdout.write(JSON.stringify({ totalBytes, files: out }));
`;

export async function publishProjectToBlob(params: {
  projectId: string;
  versionNumber: number;
  appOrigin: string;
}): Promise<{ publishedUrl: string; fileCount: number; totalBytes: number }> {
  const { projectId, versionNumber, appOrigin } = params;
  const env = getServerEnv();
  const blobToken = env.BLOB_READ_WRITE_TOKEN?.trim();
  if (!blobToken) {
    throw new BlobNotConfiguredError();
  }

  const { sandbox } = await ensureProjectSandbox(projectId, { appOrigin });
  const cleanOrigin = appOrigin.trim().replace(/\/+$/, '');
  const projectToken = signProjectToken(projectId, env.APP_TOKEN_SECRET);

  try {
    await sandbox.writeFiles([
      {
        path: '.env.production',
        content: [
          `VITE_ATOMS_PROJECT_ID=${projectId}`,
          `VITE_ATOMS_BAAS_URL=${cleanOrigin}/api/baas/${projectId}`,
          `VITE_ATOMS_PROJECT_TOKEN=${projectToken}`,
        ].join('\n') + '\n',
      },
    ]);

    const buildRes = await sandbox.runCommand('sh', [
      '-c',
      'npx vite build --base=./ 2>&1 | tee -a /tmp/atoms-terminal.log',
    ]);
    if (buildRes.exitCode !== 0) {
      const out = (await buildRes.stdout()).slice(0, 4000);
      throw new Error(`Vite production build failed:\n${out}`);
    }

    const collectRes = await sandbox.runCommand('node', [
      '-e',
      COLLECT_DIST_SCRIPT,
    ]);
    if (collectRes.exitCode !== 0) {
      throw new Error(
        `Failed to collect dist output: ${await collectRes.stderr()}`
      );
    }

    const collected = JSON.parse(await collectRes.stdout()) as {
      totalBytes: number;
      files: Array<{ path: string; base64: string }>;
    };

    if (collected.totalBytes > MAX_DIST_BYTES) {
      throw new Error(
        `Built static bundle (${collected.totalBytes} bytes) exceeds 20MB limit`
      );
    }

    const prefix = `published/${projectId}/v${Math.max(1, versionNumber)}`;
    let indexHtmlUrl = '';

    for (const file of collected.files) {
      const rel = file.path.replace(/^\/+/, '');
      let body: Buffer = Buffer.from(file.base64, 'base64');

      if (rel === 'index.html') {
        const cleaned = stripDevInspectorScript(body.toString('utf8'));
        body = Buffer.from(cleaned, 'utf8');
      }

      const blob = await put(`${prefix}/${rel}`, body, {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: guessContentType(rel),
        token: blobToken,
      });

      if (rel === 'index.html') {
        indexHtmlUrl = blob.url;
      }
    }

    if (!indexHtmlUrl) {
      throw new Error('Built bundle did not produce dist/index.html');
    }

    return {
      publishedUrl: indexHtmlUrl,
      fileCount: collected.files.length,
      totalBytes: collected.totalBytes,
    };
  } finally {
    await sandbox
      .runCommand('rm', ['-rf', '.env.production', 'dist'])
      .catch(() => undefined);
  }
}

export async function deletePublishedBlobsBestEffort(
  projectId: string
): Promise<void> {
  const blobToken = getServerEnv().BLOB_READ_WRITE_TOKEN?.trim();
  if (!blobToken) return;

  try {
    let cursor: string | undefined;
    do {
      const res = await list({
        prefix: `published/${projectId}/`,
        cursor,
        token: blobToken,
      });
      if (res.blobs.length > 0) {
        await del(
          res.blobs.map((b) => b.url),
          { token: blobToken }
        );
      }
      cursor = res.hasMore ? res.cursor : undefined;
    } while (cursor);
  } catch (err) {
    console.warn('[deletePublishedBlobsBestEffort]', err);
  }
}
