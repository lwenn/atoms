import { z } from 'zod';

const emptyToUndefined = (v: unknown) =>
  typeof v === 'string' && v.trim() === '' ? undefined : v;

const sandboxTimeoutSchema = z.preprocess(
  emptyToUndefined,
  z.coerce.number().int().min(30_000).max(2_700_000).default(900_000)
);

const llmProviderSchema = z.preprocess(
  emptyToUndefined,
  z.enum(['openai-compatible', 'anthropic']).default('openai-compatible')
);

const llmMaxTokensSchema = z.preprocess(
  emptyToUndefined,
  z.coerce.number().int().min(2048).max(65536).default(8192)
);

export const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  LLM_PROVIDER: llmProviderSchema,
  LLM_API_KEY: z.string().min(1, 'LLM_API_KEY is required'),
  LLM_BASE_URL: z.string().url('LLM_BASE_URL must be a valid URL'),
  LLM_MODEL: z.string().min(1, 'LLM_MODEL is required'),
  LLM_MAX_TOKENS: llmMaxTokensSchema,

  VERCEL_OIDC_TOKEN: z.string().optional().default(''),
  VERCEL_TOKEN: z.string().optional().default(''),
  VERCEL_TEAM_ID: z.string().optional().default(''),
  VERCEL_PROJECT_ID: z.string().optional().default(''),
  VERCEL_SANDBOX_SNAPSHOT_ID: z.string().optional().default(''),
  VERCEL_SANDBOX_TIMEOUT_MS: sandboxTimeoutSchema,

  APP_TOKEN_SECRET: z
    .string()
    .min(16, 'APP_TOKEN_SECRET must be at least 16 characters'),
  CLIENT_COOKIE_SECRET: z
    .string()
    .min(16, 'CLIENT_COOKIE_SECRET must be at least 16 characters'),
  BLOB_READ_WRITE_TOKEN: z.string().optional().default(''),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export const partialEnvSchema = z.object({
  DATABASE_URL: z.string().optional().default(''),
  LLM_PROVIDER: llmProviderSchema,
  LLM_API_KEY: z.string().optional().default(''),
  LLM_BASE_URL: z.string().optional().default(''),
  LLM_MODEL: z.string().optional().default(''),
  LLM_MAX_TOKENS: llmMaxTokensSchema,

  VERCEL_OIDC_TOKEN: z.string().optional().default(''),
  VERCEL_TOKEN: z.string().optional().default(''),
  VERCEL_TEAM_ID: z.string().optional().default(''),
  VERCEL_PROJECT_ID: z.string().optional().default(''),
  VERCEL_SANDBOX_SNAPSHOT_ID: z.string().optional().default(''),
  VERCEL_SANDBOX_TIMEOUT_MS: sandboxTimeoutSchema,

  APP_TOKEN_SECRET: z.string().optional().default(''),
  CLIENT_COOKIE_SECRET: z.string().optional().default(''),
  BLOB_READ_WRITE_TOKEN: z.string().optional().default(''),
});

export type PartialEnv = z.infer<typeof partialEnvSchema>;
