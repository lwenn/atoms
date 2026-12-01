import fs from 'node:fs';
import path from 'node:path';
import { config as loadEnv } from 'dotenv';
import { Pool, neonConfig } from '@neondatabase/serverless';
import ws from 'ws';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createAnthropic } from '@ai-sdk/anthropic';
import { generateText, tool } from 'ai';
import { z } from 'zod';
import { Sandbox } from '@vercel/sandbox';
import { partialEnvSchema, type PartialEnv } from '../src/lib/env.schema';
import { BASE_TEMPLATE_FILES } from '../src/lib/sandbox/template-files';

loadEnv({ path: '.env.local' });

const args = new Set(process.argv.slice(2));
const onlyDb = args.has('--db');
const onlyLlm = args.has('--llm');
const onlySandbox = args.has('--sandbox');
const keepSandbox = args.has('--keep');
const runAll = !onlyDb && !onlyLlm && !onlySandbox;

function logStep(tag: string, message: string) {
  console.log(`[${tag}] ${message}`);
}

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

async function checkDatabase(env: PartialEnv): Promise<'pass' | 'skip' | 'fail'> {
  if (!env.DATABASE_URL) {
    logStep('SKIP', 'DB: set DATABASE_URL in .env.local to run Postgres check');
    return 'skip';
  }

  const start = Date.now();
  neonConfig.webSocketConstructor = ws;
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    const res = await pool.query('SELECT 1 AS ok');
    if (res.rows?.[0]?.ok !== 1) {
      throw new Error('Unexpected SELECT 1 result');
    }
    logStep('PASS', `DB: Neon Postgres connected (${Date.now() - start}ms)`);
    return 'pass';
  } catch (err) {
    console.error('[FAIL] DB:', err);
    return 'fail';
  } finally {
    await pool.end().catch(() => undefined);
  }
}

async function checkLlm(env: PartialEnv): Promise<'pass' | 'skip' | 'fail'> {
  if (!env.LLM_API_KEY || !env.LLM_BASE_URL || !env.LLM_MODEL) {
    logStep(
      'SKIP',
      'LLM: set LLM_API_KEY, LLM_BASE_URL, LLM_MODEL in .env.local to run AI check'
    );
    return 'skip';
  }

  const start = Date.now();
  try {
    const model =
      env.LLM_PROVIDER === 'anthropic'
        ? createAnthropic({
            apiKey: env.LLM_API_KEY,
            baseURL: env.LLM_BASE_URL,
          })(env.LLM_MODEL)
        : createOpenAICompatible({
            name: 'atoms-llm',
            apiKey: env.LLM_API_KEY,
            baseURL: env.LLM_BASE_URL,
          })(env.LLM_MODEL);

    let pingCalled = false;
    const result = await generateText({
      model,
      maxSteps: 3,
      prompt: 'Call the ping tool with message "hello" and then reply with "OK".',
      tools: {
        ping: tool({
          description: 'Echo a ping message to verify tool calling.',
          parameters: z.object({
            message: z.string(),
          }),
          execute: async ({ message }) => {
            pingCalled = true;
            return { pong: message };
          },
        }),
      },
    });

    logStep(
      'PASS',
      `LLM: ${env.LLM_MODEL} responded (${Date.now() - start}ms, toolCalled=${pingCalled}, text="${result.text.trim().slice(0, 60)}")`
    );
    return 'pass';
  } catch (err) {
    console.error('[FAIL] LLM:', err);
    return 'fail';
  }
}

async function pollPreviewUrl(url: string, timeoutMs = 45_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = 0;
  let lastErr = '';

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
      lastErr = err instanceof Error ? err.message : String(err);
      if (lastErr.includes('Vite host check blocked')) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  throw new Error(
    `Timed out waiting for preview URL ${url} (lastStatus=${lastStatus}, lastErr=${lastErr})`
  );
}

async function checkSandbox(env: PartialEnv): Promise<'pass' | 'skip' | 'fail'> {
  const auth = resolveVercelAuth(env);

  if (auth.mode === 'incomplete') {
    logStep(
      'FAIL',
      `Sandbox: VERCEL_TOKEN is set, but missing ${auth.missing.join(', ')} (and no .vercel/project.json fallback found).`
    );
    return 'fail';
  }

  if (auth.mode === 'none') {
    logStep(
      'SKIP',
      'Sandbox: run "vercel link && vercel env pull" (for VERCEL_OIDC_TOKEN) or set VERCEL_TOKEN + VERCEL_PROJECT_ID + VERCEL_TEAM_ID in .env.local'
    );
    return 'skip';
  }

  let sandbox: Sandbox | null = null;
  try {
    if (env.VERCEL_SANDBOX_SNAPSHOT_ID) {
      logStep(
        'INFO',
        `Creating Vercel Sandbox from snapshot ${env.VERCEL_SANDBOX_SNAPSHOT_ID}...`
      );
      sandbox = await Sandbox.create({
        source: { type: 'snapshot', snapshotId: env.VERCEL_SANDBOX_SNAPSHOT_ID },
        ports: [5173],
        timeout: Math.min(env.VERCEL_SANDBOX_TIMEOUT_MS, 10 * 60 * 1000),
        ...auth.opts,
      });
    } else {
      logStep('INFO', 'Creating Vercel Sandbox (runtime=node22)...');
      sandbox = await Sandbox.create({
        runtime: 'node22',
        ports: [5173],
        timeout: Math.min(env.VERCEL_SANDBOX_TIMEOUT_MS, 10 * 60 * 1000),
        ...auth.opts,
      });
    }

    const nodeCheck = await sandbox.runCommand('node', ['-v']);
    if (nodeCheck.exitCode !== 0) {
      throw new Error(`Node.js missing in sandbox: ${await nodeCheck.stderr()}`);
    }
    logStep(
      'INFO',
      `Sandbox ${sandbox.sandboxId} Node version: ${(await nodeCheck.stdout()).trim()}`
    );

    const files = Object.entries(BASE_TEMPLATE_FILES).map(([filePath, content]) => ({
      path: filePath,
      content,
    }));
    await sandbox.writeFiles(files);

    const depsCheck = await sandbox.runCommand('sh', [
      '-c',
      'test -d node_modules && echo "OK" || echo "MISSING"',
    ]);
    const depsReady = (await depsCheck.stdout()).trim() === 'OK';

    if (!depsReady) {
      logStep('INFO', 'Installing starter dependencies inside Vercel Sandbox...');
      const installRes = await sandbox.runCommand('npm', [
        'install',
        '--no-audit',
        '--no-fund',
      ]);
      if (installRes.exitCode !== 0) {
        throw new Error(`npm install failed: ${await installRes.stderr()}`);
      }
    }

    logStep('INFO', 'Starting Vite dev server on :5173 (detached)...');
    await sandbox.runCommand({
      cmd: 'sh',
      args: ['-c', 'npm run dev > /tmp/atoms-terminal.log 2>&1'],
      detached: true,
    });

    const previewUrl = sandbox.domain(5173);
    try {
      await pollPreviewUrl(previewUrl);
    } catch (pollErr) {
      const logBuf = await sandbox
        .readFileToBuffer({ path: '/tmp/atoms-terminal.log' })
        .catch(() => null);
      if (logBuf) {
        const lines = logBuf.toString('utf8').trim().split('\n').slice(-40);
        console.error('[INFO] Tail of /tmp/atoms-terminal.log:\n' + lines.join('\n'));
      }
      throw pollErr;
    }

    logStep('PASS', `Sandbox preview live & HTTP 200 verified: ${previewUrl}`);
    return 'pass';
  } catch (err) {
    console.error('[FAIL] Sandbox:', err);
    return 'fail';
  } finally {
    if (!keepSandbox && sandbox) {
      await sandbox.stop().catch(() => undefined);
      logStep('INFO', `Stopped sandbox ${sandbox.sandboxId}`);
    } else if (keepSandbox && sandbox) {
      logStep('INFO', `Kept sandbox ${sandbox.sandboxId} running (--keep)`);
    }
  }
}

async function main() {
  const env = partialEnvSchema.parse(process.env);
  const results: Array<'pass' | 'skip' | 'fail'> = [];

  if (runAll || onlyDb) results.push(await checkDatabase(env));
  if (runAll || onlyLlm) results.push(await checkLlm(env));
  if (runAll || onlySandbox) results.push(await checkSandbox(env));

  if (results.includes('fail')) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[FAIL] Unexpected smoke-test error:', err);
  process.exitCode = 1;
});
