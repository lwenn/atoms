import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { Sandbox } from '@vercel/sandbox';
import { getServerEnv } from '@/lib/env.server';
import type {
  SandboxCommandResult,
  SandboxCreateOptions,
  SandboxFileWrite,
  SandboxInstance,
  SandboxProvider,
} from './types';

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

export function resolveVercelSandboxAuth():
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

function wrapVercelSandbox(raw: Sandbox): SandboxInstance {
  return {
    get sandboxId() {
      return raw.sandboxId;
    },
    get status() {
      return raw.status;
    },
    domain(port: number) {
      return raw.domain(port);
    },
    async writeFiles(files: SandboxFileWrite[]) {
      await raw.writeFiles(
        files.map((f) => ({
          path: f.path,
          content: typeof f.content === 'string' ? Buffer.from(f.content, 'utf8') : f.content,
        }))
      );
    },
    async readFileToBuffer(params: { path: string }) {
      return raw.readFileToBuffer(params);
    },
    async runCommand(cmd: string, args: string[] = []): Promise<SandboxCommandResult> {
      const res = await raw.runCommand(cmd, args);
      return {
        exitCode: res.exitCode,
        stdout: () => res.stdout(),
        stderr: () => res.stderr(),
      };
    },
    async runDetachedCommand(cmd: string, args: string[] = []): Promise<void> {
      await raw.runCommand({ cmd, args, detached: true });
    },
    async stop() {
      await raw.stop();
    },
  };
}

export class VercelSandboxProvider implements SandboxProvider {
  readonly name = 'vercel-sandbox';

  async get(sandboxId: string): Promise<SandboxInstance | null> {
    try {
      const authOpts = resolveVercelSandboxAuth();
      const sbx = await Sandbox.get({ sandboxId, ...authOpts });
      return wrapVercelSandbox(sbx);
    } catch {
      return null;
    }
  }

  async create(options: SandboxCreateOptions): Promise<SandboxInstance> {
    const authOpts = resolveVercelSandboxAuth();
    const sbx = options.snapshotId
      ? await Sandbox.create({
          source: {
            type: 'snapshot',
            snapshotId: options.snapshotId,
          },
          ports: options.ports,
          timeout: options.timeoutMs,
          ...authOpts,
        })
      : await Sandbox.create({
          runtime: options.runtime,
          ports: options.ports,
          timeout: options.timeoutMs,
          ...authOpts,
        });
    return wrapVercelSandbox(sbx);
  }
}
