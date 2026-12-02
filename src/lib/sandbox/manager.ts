import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { Sandbox } from '@vercel/sandbox';
import { and, desc, eq, lt, ne, or } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { projects, snapshots } from '@/lib/db/schema';
import { getServerEnv } from '@/lib/env.server';
import { filterSnapshotFiles } from '@/lib/sandbox/file-filter';
import { BASE_TEMPLATE_FILES } from '@/lib/sandbox/template-files';
import { enforceIndexHtml, enforceViteConfig } from '@/lib/sandbox/write-guard';
import { signProjectToken } from '@/lib/security/tokens';
import type { ChangedFile } from '@/types/chat';

function readLinkedProjectIds(): { projectId?: string; teamId?: string } {
  try {
    const projectFile = path.resolve(process.cwd(), '.vercel/project.json');
    if (!fs.existsSync(projectFile)) return {};
    const parsed = JSON.parse(fs.readFileSync(projectFile, 'utf8')) as {
      projectId?: string;
      orgId?: string;
    };
    return {
      projectId: parsed.projectId,
      teamId: parsed.orgId,
    };
  } catch {
    return {};
  }
}

export function resolveSandboxAuth():
  | { token: string; projectId: string; teamId: string }
  | Record<string, never> {
  const env = getServerEnv();
  if (env.VERCEL_TOKEN) {
    const linked = readLinkedProjectIds();
    const projectId = env.VERCEL_PROJECT_ID || linked.projectId || '';
    const teamId = env.VERCEL_TEAM_ID || linked.teamId || '';
    if (!projectId || !teamId) {
      throw new Error(
        'VERCEL_TOKEN is set, but VERCEL_PROJECT_ID or VERCEL_TEAM_ID could not be resolved.'
      );
    }
    return { token: env.VERCEL_TOKEN, projectId, teamId };
  }
  return {};
}

export async function pollSandboxPreview(
  url: string,
  timeoutMs = 45_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = 0;
  let lastError = '';

  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      lastStatus = res.status;
      const body = await res.text();
      if (body.includes('Blocked request') || body.includes('is not allowed')) {
        throw new Error(`Vite host check blocked request at ${url}`);
      }
      if (res.status === 200) {
        return;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (lastError.includes('Vite host check blocked')) {
        throw err;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }

  throw new Error(
    `Timed out waiting for sandbox preview ${url} (lastStatus=${lastStatus}, lastError=${lastError})`
  );
}

export async function ensureViteRunning(sandbox: Sandbox): Promise<string> {
  const check = await sandbox.runCommand('node', [
    '-e',
    "fetch('http://127.0.0.1:5173').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))",
  ]);

  if (check.exitCode !== 0) {
    const depsCheck = await sandbox.runCommand('sh', [
      '-c',
      'test -d node_modules && echo "OK" || echo "MISSING"',
    ]);
    const depsOk = (await depsCheck.stdout()).trim() === 'OK';
    if (!depsOk) {
      const installRes = await sandbox.runCommand('npm', [
        'install',
        '--no-audit',
        '--no-fund',
      ]);
      if (installRes.exitCode !== 0) {
        throw new Error(
          `Sandbox npm install failed: ${await installRes.stderr()}`
        );
      }
    }

    await sandbox.runCommand({
      cmd: 'sh',
      args: ['-c', 'npm run dev > /tmp/atoms-terminal.log 2>&1'],
      detached: true,
    });
  }

  const previewUrl = sandbox.domain(5173);
  await pollSandboxPreview(previewUrl);
  return previewUrl;
}

export async function hydrateSandboxFiles(
  sandbox: Sandbox,
  snapshotFiles: Record<string, string>
): Promise<void> {
  const merged: Record<string, string> = {
    ...BASE_TEMPLATE_FILES,
    ...snapshotFiles,
    'public/atoms-inspector.js': BASE_TEMPLATE_FILES['public/atoms-inspector.js'],
    'src/lib/atomsDB.ts': BASE_TEMPLATE_FILES['src/lib/atomsDB.ts'],
  };

  merged['vite.config.ts'] = enforceViteConfig(
    merged['vite.config.ts'] ?? BASE_TEMPLATE_FILES['vite.config.ts']
  );
  merged['index.html'] = enforceIndexHtml(
    merged['index.html'] ?? BASE_TEMPLATE_FILES['index.html']
  );

  const writes = Object.entries(merged).map(([filePath, content]) => ({
    path: filePath,
    content,
  }));

  await sandbox.writeFiles(writes);
}

export async function injectSandboxEnv(
  sandbox: Sandbox,
  projectId: string,
  appOrigin?: string
): Promise<void> {
  const lines = [`VITE_ATOMS_PROJECT_ID=${projectId}`];
  const cleanOrigin = appOrigin?.trim().replace(/\/+$/, '');
  if (cleanOrigin) {
    const { APP_TOKEN_SECRET } = getServerEnv();
    const projectToken = signProjectToken(projectId, APP_TOKEN_SECRET);
    lines.push(`VITE_ATOMS_BAAS_URL=${cleanOrigin}/api/baas/${projectId}`);
    lines.push(`VITE_ATOMS_PROJECT_TOKEN=${projectToken}`);
  }
  await sandbox.writeFiles([
    {
      path: '.env.local',
      content: `${lines.join('\n')}\n`,
    },
  ]);
}

export async function ensureProjectSandbox(
  projectId: string,
  options?: { appOrigin?: string }
): Promise<{
  sandbox: Sandbox;
  sandboxId: string;
  previewUrl: string;
}> {
  const db = getDb();
  const env = getServerEnv();
  const authOpts = resolveSandboxAuth();
  const appOrigin = options?.appOrigin;

  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  if (!project) {
    throw new Error(`Project not found: ${projectId}`);
  }

  // Fast path: reuse running sandbox if healthy
  if (project.activeSandboxId && project.sandboxStatus === 'ready') {
    try {
      const existing = await Sandbox.get({
        sandboxId: project.activeSandboxId,
        ...authOpts,
      });
      if (existing.status === 'running') {
        if (appOrigin) {
          await injectSandboxEnv(existing, projectId, appOrigin);
        }
        const previewUrl = await ensureViteRunning(existing);
        if (previewUrl !== project.previewUrl) {
          await db
            .update(projects)
            .set({ previewUrl, sandboxUpdatedAt: new Date() })
            .where(eq(projects.id, projectId));
        }
        return {
          sandbox: existing,
          sandboxId: existing.sandboxId,
          previewUrl,
        };
      }
    } catch {
      // Fall through to atomic hydration
    }
  }

  // Acquire atomic wake lock in Postgres
  const staleBefore = new Date(Date.now() - 90_000);
  const [locked] = await db
    .update(projects)
    .set({
      sandboxStatus: 'waking',
      sandboxUpdatedAt: new Date(),
    })
    .where(
      and(
        eq(projects.id, projectId),
        or(
          ne(projects.sandboxStatus, 'waking'),
          lt(projects.sandboxUpdatedAt, staleBefore)
        )
      )
    )
    .returning();

  if (!locked) {
    // Another request is waking this project's sandbox; poll until ready
    const deadline = Date.now() + 75_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      const [curr] = await db
        .select()
        .from(projects)
        .where(eq(projects.id, projectId))
        .limit(1);
      if (curr?.sandboxStatus === 'ready' && curr.activeSandboxId && curr.previewUrl) {
        const existing = await Sandbox.get({
          sandboxId: curr.activeSandboxId,
          ...authOpts,
        });
        if (existing.status === 'running') {
          return {
            sandbox: existing,
            sandboxId: existing.sandboxId,
            previewUrl: curr.previewUrl,
          };
        }
      }
    }
    throw new Error('Timed out waiting for concurrent sandbox wake');
  }

  try {
    const [latestSnapshot] = await db
      .select()
      .from(snapshots)
      .where(eq(snapshots.projectId, projectId))
      .orderBy(desc(snapshots.versionNumber))
      .limit(1);

    const sandbox = env.VERCEL_SANDBOX_SNAPSHOT_ID
      ? await Sandbox.create({
          source: {
            type: 'snapshot',
            snapshotId: env.VERCEL_SANDBOX_SNAPSHOT_ID,
          },
          ports: [5173],
          timeout: env.VERCEL_SANDBOX_TIMEOUT_MS,
          ...authOpts,
        })
      : await Sandbox.create({
          runtime: 'node22',
          ports: [5173],
          timeout: env.VERCEL_SANDBOX_TIMEOUT_MS,
          ...authOpts,
        });

    await hydrateSandboxFiles(sandbox, latestSnapshot?.files ?? {});
    await injectSandboxEnv(sandbox, projectId, appOrigin);
    const previewUrl = await ensureViteRunning(sandbox);

    await db
      .update(projects)
      .set({
        activeSandboxId: sandbox.sandboxId,
        previewUrl,
        sandboxStatus: 'ready',
        sandboxUpdatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId));

    return {
      sandbox,
      sandboxId: sandbox.sandboxId,
      previewUrl,
    };
  } catch (err) {
    await db
      .update(projects)
      .set({
        sandboxStatus: 'idle',
        sandboxUpdatedAt: new Date(),
      })
      .where(eq(projects.id, projectId));
    throw err;
  }
}

const COLLECT_FILES_SCRIPT = `
const fs = require('fs');
const path = require('path');
const EXCLUDED_DIRS = new Set(['node_modules', 'dist', '.git', '.vite', 'coverage', '.next', 'tmp']);
const BINARY_EXTS = new Set(['.png','.jpg','.jpeg','.gif','.webp','.ico','.pdf','.zip','.tar','.gz','.woff','.woff2','.ttf','.eot','.mp4','.mp3','.wasm','.node','.exe']);
const ENV_RE = /^\\.env(\\..+)?$/i;
const MAX_BYTES = 256 * 1024;
const root = process.cwd();
const out = {};
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).replace(/\\\\/g, '/');
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      walk(full);
    } else if (entry.isFile()) {
      if (ENV_RE.test(entry.name) && entry.name.toLowerCase() !== '.env.example') continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTS.has(ext)) continue;
      const stat = fs.statSync(full);
      if (stat.size > MAX_BYTES) continue;
      out[rel] = fs.readFileSync(full, 'utf8');
    }
  }
}
walk(root);
process.stdout.write(JSON.stringify(out));
`;

export async function collectProjectFiles(
  sandbox: Sandbox
): Promise<Record<string, string>> {
  const res = await sandbox.runCommand('node', ['-e', COLLECT_FILES_SCRIPT]);
  if (res.exitCode !== 0) {
    throw new Error(`Failed to collect project files: ${await res.stderr()}`);
  }
  const rawJson = await res.stdout();
  const parsed = JSON.parse(rawJson) as Record<string, string>;
  const { files } = filterSnapshotFiles(parsed);
  return files;
}

export function computeChangedFiles(
  prevFiles: Record<string, string>,
  nextFiles: Record<string, string>
): ChangedFile[] {
  const changes: ChangedFile[] = [];
  const allPaths = new Set([
    ...Object.keys(prevFiles),
    ...Object.keys(nextFiles),
  ]);

  for (const filePath of Array.from(allPaths).sort()) {
    const hadPrev = Object.prototype.hasOwnProperty.call(prevFiles, filePath);
    const hasNext = Object.prototype.hasOwnProperty.call(nextFiles, filePath);
    if (!hadPrev && hasNext) {
      changes.push({ path: filePath, type: 'added' });
    } else if (hadPrev && !hasNext) {
      changes.push({ path: filePath, type: 'deleted' });
    } else if (hadPrev && hasNext && prevFiles[filePath] !== nextFiles[filePath]) {
      changes.push({ path: filePath, type: 'modified' });
    }
  }

  return changes;
}

export async function stopSandboxBestEffort(
  sandboxId: string | null | undefined
): Promise<void> {
  if (!sandboxId) return;
  try {
    const authOpts = resolveSandboxAuth();
    const sbx = await Sandbox.get({ sandboxId, ...authOpts });
    await sbx.stop();
  } catch {
    // Sandbox may already be stopped or expired
  }
}

export async function readSandboxTerminalLogs(
  sandboxId: string,
  cursor = 0
): Promise<{ content: string; nextCursor: number; running: boolean }> {
  const authOpts = resolveSandboxAuth();
  try {
    const sandbox = await Sandbox.get({ sandboxId, ...authOpts });
    if (sandbox.status !== 'running') {
      return { content: '', nextCursor: cursor, running: false };
    }
    const safeCursor = Math.max(0, Math.floor(cursor));
    const script = [
      "const fs = require('fs');",
      "const p = '/tmp/atoms-terminal.log';",
      "if (!fs.existsSync(p)) { process.stdout.write(JSON.stringify({ content: '', nextCursor: 0 })); process.exit(0); }",
      'const stat = fs.statSync(p);',
      `const start = ${safeCursor} > stat.size ? 0 : ${safeCursor};`,
      'const len = Math.max(0, stat.size - start);',
      'const buf = Buffer.alloc(len);',
      'if (len > 0) { const fd = fs.openSync(p, "r"); fs.readSync(fd, buf, 0, len, start); fs.closeSync(fd); }',
      "process.stdout.write(JSON.stringify({ content: buf.toString('utf8'), nextCursor: stat.size }));",
    ].join(' ');
    const res = await sandbox.runCommand('node', ['-e', script]);
    if (res.exitCode !== 0) {
      return { content: '', nextCursor: cursor, running: true };
    }
    const parsed = JSON.parse(await res.stdout()) as {
      content?: string;
      nextCursor?: number;
    };
    return {
      content: parsed.content ?? '',
      nextCursor: parsed.nextCursor ?? safeCursor,
      running: true,
    };
  } catch {
    return { content: '', nextCursor: cursor, running: false };
  }
}
