import { describe, expect, it } from 'vitest';
import { partialEnvSchema } from '@/lib/env.schema';

describe('env.schema empty string handling', () => {
  it('falls back to defaults when optional numeric or enum env vars are empty strings', () => {
    const parsed = partialEnvSchema.parse({
      VERCEL_SANDBOX_TIMEOUT_MS: '',
      LLM_PROVIDER: '',
    });

    expect(parsed.VERCEL_SANDBOX_TIMEOUT_MS).toBe(900_000);
    expect(parsed.LLM_PROVIDER).toBe('openai-compatible');
  });
});
