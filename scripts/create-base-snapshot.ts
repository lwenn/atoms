import fs from 'node:fs';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { Sandbox } from '@vercel/sandbox';
import { partialEnvSchema, type PartialEnv } from '../src/lib/env.schema';
import { BASE_TEMPLATE_FILES } from '../src/lib/sandbox/template-files';

loadEnv({ path: '.env.local' });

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

function resolveVercelAuth(env: PartialEnv):
  | { mode: 'token'; opts: { token: string; projectId: string; teamId: string } }
  | { mode: 'oidc'; opts: Record<string, never> }
  | { mode: 'incomplete'; missing: string[] }
  | { mode: 'none' } {
  if (env.VERCEL_TOKEN) {
    const linked = readLinkedProjectIds();
    const projectId = env.VERCEL_PROJECT_ID || linked.projectId || '';
    const teamId = env.VERCEL_TEAM_ID || linked.teamId || '';
    const missing: string[] = [];
    if (!projectId) missing.push('VERCEL_PROJECT_ID');
    if (!teamId) missing.push('VERCEL_TEAM_ID');
    if (missing.length > 0) {
      return { mode: 'incomplete', missing };
    }
    return {
      mode: 'token',
      opts: { token: env.VERCEL_TOKEN, projectId, teamId },
    };
  }

  if (env.VERCEL_OIDC_TOKEN) {
    return { mode: 'oidc', opts: {} };
  }

  return { mode: 'none' };
}

async function main() {
  const env = partialEnvSchema.parse(process.env);
  const auth = resolveVercelAuth(env);

  if (auth.mode === 'incomplete') {
    console.error(
      `[ERROR] VERCEL_TOKEN is set, but missing: ${auth.missing.join(', ')} (and no .vercel/project.json fallback found).`
    );
    process.exitCode = 1;
    return;
  }

  if (auth.mode === 'none') {
    console.error(
      [
        '[ERROR] Missing Vercel Sandbox credentials.',
        'Run "vercel link && vercel env pull" (populates VERCEL_OIDC_TOKEN in .env.local),',
        'or set VERCEL_TOKEN, VERCEL_PROJECT_ID, and VERCEL_TEAM_ID in .env.local.',
      ].join('\n')
    );
    process.exitCode = 1;
    return;
  }

  console.log('[INFO] Creating temporary Vercel Sandbox (node22) to build base snapshot...');
  const sandbox = await Sandbox.create({
    runtime: 'node22',
    ports: [5173],
    timeout: 10 * 60 * 1000,
    ...auth.opts,
  });

  let snapshotted = false;
  try {
    console.log(`[INFO] Sandbox created: ${sandbox.sandboxId}`);
    const files = Object.entries(BASE_TEMPLATE_FILES).map(([filePath, content]) => ({
      path: filePath,
      content,
    }));
    await sandbox.writeFiles(files);

    console.log('[INFO] Installing starter dependencies (npm install)...');
    const installRes = await sandbox.runCommand('npm', [
      'install',
      '--no-audit',
      '--no-fund',
    ]);
    if (installRes.exitCode !== 0) {
      const stderr = await installRes.stderr();
      throw new Error(`npm install failed (exit=${installRes.exitCode}): ${stderr}`);
    }

    console.log('[INFO] Taking persistent snapshot (expiration=0)...');
    const snapshot = await sandbox.snapshot({ expiration: 0 });
    snapshotted = true;

    console.log('\n[PASS] Base snapshot created successfully!');
    console.log(`VERCEL_SANDBOX_SNAPSHOT_ID=${snapshot.snapshotId}`);
    console.log(
      'Add this value to .env.local and Vercel Project Settings -> Environment Variables.'
    );
  } finally {
    if (!snapshotted) {
      await sandbox.stop().catch(() => undefined);
    }
  }
}

main().catch((err) => {
  console.error('[FAIL] Failed to create base snapshot:', err);
  process.exitCode = 1;
});
