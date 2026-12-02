import { CANONICAL_VITE_CONFIG, INSPECTOR_SCRIPT_TAG } from './template-files';

export const PROTECTED_FILES = [
  'public/atoms-inspector.js',
  'src/lib/atomsDB.ts',
] as const;

const NON_DELETABLE_FILES = new Set<string>([
  ...PROTECTED_FILES,
  'vite.config.ts',
  'index.html',
  'package.json',
]);

const ENV_SEGMENT_RE = /^\.env(\..+)?$/i;

export function normalizeSandboxPath(rawPath: string): string {
  if (!rawPath || typeof rawPath !== 'string') {
    throw new Error('Path must be a non-empty string');
  }
  if (rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new Error(`Invalid characters in path: ${rawPath}`);
  }

  let normalized = rawPath.trim().replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  normalized = normalized.replace(/\/+/g, '/').replace(/\/+$/, '');

  if (!normalized) {
    throw new Error('Path cannot be empty');
  }

  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`Path traversal is not allowed: ${rawPath}`);
    }
  }

  if (
    segments[0] === 'node_modules' ||
    segments[0] === '.git' ||
    ENV_SEGMENT_RE.test(segments[0]) ||
    segments.some((seg) => ENV_SEGMENT_RE.test(seg) && seg.toLowerCase() !== '.env.example')
  ) {
    throw new Error(`Restricted system or env path: ${rawPath}`);
  }

  return normalized;
}

export function enforceViteConfig(content: string): string {
  const normalized = content.replace(
    /(['"])@vitejs\/plugin-react\1/g,
    "'@vitejs/plugin-react-swc'"
  );
  const hasHost = /host\s*:\s*['"]0\.0\.0\.0['"]/.test(normalized);
  const hasPort = /port\s*:\s*5173\b/.test(normalized);
  const hasAllowedHosts = /allowedHosts\s*:\s*true\b/.test(normalized);
  const hasWss = /protocol\s*:\s*['"]wss['"]/.test(normalized);
  const hasClientPort = /clientPort\s*:\s*443\b/.test(normalized);

  if (hasHost && hasPort && hasAllowedHosts && hasWss && hasClientPort) {
    return normalized;
  }

  const serverBlock = `server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    hmr: {
      protocol: 'wss',
      clientPort: 443,
    },
  }`;

  const serverRegex = /server\s*:\s*\{[\s\S]*?\n\s*\}/;
  if (serverRegex.test(normalized) && /defineConfig\s*\(\s*\{/.test(normalized)) {
    const replaced = normalized.replace(serverRegex, serverBlock);
    if (
      /allowedHosts\s*:\s*true\b/.test(replaced) &&
      /clientPort\s*:\s*443\b/.test(replaced)
    ) {
      return replaced;
    }
  }

  return CANONICAL_VITE_CONFIG;
}

export function enforceIndexHtml(content: string): string {
  // Remove any misplaced inspector script tags first so it sits cleanly at top of <head>
  const stripped = content.replace(
    /\s*<script\b[^>]*src\s*=\s*["']\/?atoms-inspector\.js["'][^>]*>\s*<\/script>/gi,
    ''
  );

  const headOpenMatch = stripped.match(/<head(?:\s[^>]*)?>/i);
  if (headOpenMatch && headOpenMatch.index !== undefined) {
    const insertPos = headOpenMatch.index + headOpenMatch[0].length;
    return (
      stripped.slice(0, insertPos) +
      `\n    ${INSPECTOR_SCRIPT_TAG}` +
      stripped.slice(insertPos)
    );
  }

  const htmlOpenMatch = stripped.match(/<html(?:\s[^>]*)?>/i);
  if (htmlOpenMatch && htmlOpenMatch.index !== undefined) {
    const insertPos = htmlOpenMatch.index + htmlOpenMatch[0].length;
    return (
      stripped.slice(0, insertPos) +
      `\n  <head>\n    ${INSPECTOR_SCRIPT_TAG}\n  </head>` +
      stripped.slice(insertPos)
    );
  }

  return `<!doctype html>
<html lang="en">
  <head>
    ${INSPECTOR_SCRIPT_TAG}
  </head>
  <body>
${stripped}
  </body>
</html>
`;
}

export interface WriteGuardResult {
  files: Array<{ path: string; content: string }>;
  blocked: Array<{ path: string; reason: string }>;
  patched: string[];
}

export function applyWriteGuard(
  files: Array<{ path: string; content: string }>
): WriteGuardResult {
  const accepted: Array<{ path: string; content: string }> = [];
  const blocked: Array<{ path: string; reason: string }> = [];
  const patched: string[] = [];

  for (const file of files) {
    let normalized: string;
    try {
      normalized = normalizeSandboxPath(file.path);
    } catch (err) {
      blocked.push({
        path: file.path,
        reason: err instanceof Error ? err.message : 'Invalid path',
      });
      continue;
    }

    if ((PROTECTED_FILES as readonly string[]).includes(normalized)) {
      blocked.push({
        path: normalized,
        reason: `Protected runtime file cannot be overwritten: ${normalized}`,
      });
      continue;
    }

    let nextContent = file.content;
    if (normalized === 'vite.config.ts' || normalized === 'vite.config.js') {
      nextContent = enforceViteConfig(file.content);
      if (nextContent !== file.content) {
        patched.push(normalized);
      }
    } else if (normalized === 'index.html') {
      nextContent = enforceIndexHtml(file.content);
      if (nextContent !== file.content) {
        patched.push(normalized);
      }
    }

    accepted.push({ path: normalized, content: nextContent });
  }

  return { files: accepted, blocked, patched };
}

export function assertDeletablePath(rawPath: string): string {
  const normalized = normalizeSandboxPath(rawPath);
  if (NON_DELETABLE_FILES.has(normalized)) {
    throw new Error(`Protected file cannot be deleted: ${normalized}`);
  }
  return normalized;
}
