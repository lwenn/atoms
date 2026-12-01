import { config as loadEnv } from 'dotenv';
import { Sandbox } from '@vercel/sandbox';
import { partialEnvSchema, type PartialEnv } from '../src/lib/env.schema';
import { BASE_TEMPLATE_FILES } from '../src/lib/sandbox/template-files';

loadEnv({ path: '.env.local' });

function getVercelAuthOpts(env: PartialEnv) {
  if (env.VERCEL_TOKEN && env.VERCEL_PROJECT_ID && env.VERCEL_TEAM_ID) {
    return {
      token: env.VERCEL_TOKEN,
      projectId: env.VERCEL_PROJECT_ID,
      teamId: env.VERCEL_TEAM_ID,
    };
  }
  return {};
}

async function main() {
  const env = partialEnvSchema.parse(process.env);
  const hasOidc = Boolean(env.VERCEL_OIDC_TOKEN);
  const hasTokenCreds = Boolean(
    env.VERCEL_TOKEN && env.VERCEL_PROJECT_ID && env.VERCEL_TEAM_ID
  );

  if (!hasOidc && !hasTokenCreds) {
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
    ...getVercelAuthOpts(env),
  });

  let snapshotted = false;
  try {
    console.log(`[INFO] Sandbox created: ${sandbox.sandboxId}`);
    const files = Object.entries(BASE_TEMPLATE_FILES).map(([path, content]) => ({
      path,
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
