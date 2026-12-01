export const MAX_FILE_BYTES = 256 * 1024;
export const MAX_SNAPSHOT_BYTES = 5 * 1024 * 1024;

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.vite',
  'coverage',
  '.next',
  'tmp',
]);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.mp4',
  '.mp3',
  '.wasm',
  '.node',
  '.exe',
]);

const ENV_FILE_RE = /^\.env(\..+)?$/i;

function normalizePathForFilter(rawPath: string): string {
  return rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '');
}

export function shouldIncludeInSnapshot(
  relativePath: string,
  byteSize?: number
): boolean {
  if (!relativePath || typeof relativePath !== 'string') {
    return false;
  }
  if (relativePath.trim().startsWith('/tmp/')) {
    return false;
  }

  const normalized = normalizePathForFilter(relativePath);
  if (!normalized) {
    return false;
  }

  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      return false;
    }
    if (EXCLUDED_DIRS.has(seg)) {
      return false;
    }
    if (ENV_FILE_RE.test(seg) && seg.toLowerCase() !== '.env.example') {
      return false;
    }
  }

  const fileName = segments[segments.length - 1];
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx >= 0) {
    const ext = fileName.slice(dotIdx).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      return false;
    }
  }

  if (typeof byteSize === 'number' && byteSize > MAX_FILE_BYTES) {
    return false;
  }

  return true;
}

export interface SnapshotFilterResult {
  files: Record<string, string>;
  skipped: Array<{ path: string; reason: string }>;
  totalBytes: number;
}

export function filterSnapshotFiles(
  files: Record<string, string>,
  maxTotalBytes: number = MAX_SNAPSHOT_BYTES
): SnapshotFilterResult {
  const result: Record<string, string> = {};
  const skipped: Array<{ path: string; reason: string }> = [];
  let totalBytes = 0;

  const sortedPaths = Object.keys(files).sort();

  for (const rawPath of sortedPaths) {
    const content = files[rawPath];
    const byteSize = Buffer.byteLength(content, 'utf8');

    if (!shouldIncludeInSnapshot(rawPath, byteSize)) {
      skipped.push({
        path: rawPath,
        reason:
          byteSize > MAX_FILE_BYTES
            ? `Exceeds MAX_FILE_BYTES (${MAX_FILE_BYTES})`
            : 'Excluded path, env, or binary extension',
      });
      continue;
    }

    const normalized = normalizePathForFilter(rawPath);
    if (totalBytes + byteSize > maxTotalBytes) {
      skipped.push({
        path: normalized,
        reason: `Exceeds MAX_SNAPSHOT_BYTES (${maxTotalBytes})`,
      });
      continue;
    }

    result[normalized] = content;
    totalBytes += byteSize;
  }

  return { files: result, skipped, totalBytes };
}
