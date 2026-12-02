export interface SandboxFileWrite {
  path: string;
  content: string | Buffer;
}

export interface SandboxCommandResult {
  exitCode: number;
  stdout(): Promise<string>;
  stderr(): Promise<string>;
}

export interface SandboxInstance {
  readonly sandboxId: string;
  readonly status: string;
  domain(port: number): string;
  writeFiles(files: SandboxFileWrite[]): Promise<void>;
  readFileToBuffer(params: { path: string }): Promise<Buffer | null>;
  runCommand(cmd: string, args?: string[]): Promise<SandboxCommandResult>;
  runDetachedCommand(cmd: string, args?: string[]): Promise<void>;
  stop(): Promise<void>;
}

export interface SandboxCreateOptions {
  runtime: 'node22';
  ports: number[];
  timeoutMs: number;
  snapshotId?: string;
}

export interface SandboxProvider {
  readonly name: string;
  get(sandboxId: string): Promise<SandboxInstance | null>;
  create(options: SandboxCreateOptions): Promise<SandboxInstance>;
}
